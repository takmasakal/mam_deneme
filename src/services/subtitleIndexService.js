const fs = require('fs');
const crypto = require('crypto');
const { getTechnicalInfoFingerprint } = require('./mediaFingerprint');

function createSubtitleIndexService(deps = {}) {
  const {
    pool,
    embeddedSubtitleService,
    publicUploadUrlToAbsolutePath,
    parseSubtitleCues,
    normalizeSubtitleSearchText,
    parseSubtitleTextSearchQuery,
    buildSubtitleCueSearchWhereSql,
    subtitleCueMatchesParsedQuery,
    formatTimecode,
    normalizeSubtitleLang,
    resolveSubtitleActiveByLang,
    levenshteinDistance
  } = deps;

  function tokenizeSubtitleSearchTokens(value) {
    return normalizeSubtitleSearchText(value)
      .split(/\s+/)
      .map((token) => token.trim())
      .filter((token) => token && /[\p{L}\p{N}]/u.test(token));
  }

  function subtitleTrackId(assetId, subtitleUrl) {
    return crypto.createHash('md5').update(`${assetId}\u001f${subtitleUrl}`, 'utf8').digest('hex');
  }

  function fuzzySubtitleTokenMatch(queryToken, candidateToken) {
    const query = String(queryToken || '').trim();
    const candidate = String(candidateToken || '').trim();
    if (!query || !candidate) return false;
    if (query === candidate) return true;
    if (query.charAt(0) !== candidate.charAt(0)) return false;
    const lenDiff = Math.abs(query.length - candidate.length);
    if (lenDiff > 2) return false;
    const maxAllowed = query.length >= 7 ? 2 : 1;
    return levenshteinDistance(query, candidate) <= maxAllowed;
  }

  function fuzzySubtitleTextMatch(queryText, candidateText) {
    const queryTokens = tokenizeSubtitleSearchTokens(queryText);
    const candidateTokens = tokenizeSubtitleSearchTokens(candidateText);
    if (!queryTokens.length || !candidateTokens.length) return false;
    return queryTokens.every((queryToken) => (
      candidateTokens.some((candidateToken) => fuzzySubtitleTokenMatch(queryToken, candidateToken))
    ));
  }

  function suggestSubtitleDidYouMean(cues, query) {
    const parsedQuery = parseSubtitleTextSearchQuery(query);
    if (!parsedQuery.raw || parsedQuery.hasOperators) return '';
    const sourceTokens = tokenizeSubtitleSearchTokens(parsedQuery.raw);
    if (!sourceTokens.length) return '';

    const vocab = new Set();
    (Array.isArray(cues) ? cues : []).forEach((cue) => {
      tokenizeSubtitleSearchTokens(cue?.cueText || cue?.text || '').forEach((token) => vocab.add(token));
    });
    if (!vocab.size) return '';

    let replaced = false;
    const suggestedTokens = sourceTokens.map((token) => {
      let best = token;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const candidate of vocab) {
        const lenDiff = Math.abs(candidate.length - token.length);
        if (lenDiff > 2) continue;
        if (candidate.charAt(0) !== token.charAt(0)) continue;
        const dist = levenshteinDistance(token, candidate);
        if (dist < bestDistance) {
          bestDistance = dist;
          best = candidate;
        }
        if (bestDistance === 1) break;
      }
      const maxAllowed = token.length >= 7 ? 2 : 1;
      if (best !== token && bestDistance <= maxAllowed) {
        replaced = true;
        return best;
      }
      return token;
    });

    if (!replaced) return '';
    const suggestion = suggestedTokens.join(' ').trim();
    if (!suggestion || suggestion === parsedQuery.raw) return '';
    return suggestion;
  }

  function mapSubtitleCueRow(row, query) {
    const startSec = Number(row?.start_sec ?? row?.startSec ?? 0);
    const endSec = Number(row?.end_sec ?? row?.endSec ?? startSec);
    const text = String(row?.cue_text ?? row?.cueText ?? row?.text ?? '').trim();
    return {
      seq: Number(row?.seq || 0),
      subtitleUrl: String(row?.subtitle_url ?? row?.subtitleUrl ?? '').trim(),
      startSec,
      endSec,
      startTc: formatTimecode(startSec),
      endTc: formatTimecode(endSec),
      text,
      query: String(query || '').trim()
    };
  }

  function getSubtitleItemsForAssetRow(row) {
    const dc = row?.dc_metadata && typeof row.dc_metadata === 'object' ? row.dc_metadata : {};
    const items = [];
    const seen = new Set();
    const addItem = (input = {}) => {
      const subtitleUrl = String(input.subtitleUrl || input.url || '').trim();
      if (!subtitleUrl || seen.has(subtitleUrl) || input.sourceType === 'embedded'
          || subtitleUrl.includes('/embedded-subtitle.vtt?')) return;
      seen.add(subtitleUrl);
      items.push({
        subtitleUrl,
        subtitleLang: normalizeSubtitleLang(String(input.subtitleLang || input.lang || dc.subtitleLang || '').replaceAll('_', '-')),
        subtitleLabel: String(input.subtitleLabel || input.label || '').trim()
      });
    };
    (Array.isArray(dc.subtitleItems) ? dc.subtitleItems : []).forEach(addItem);
    addItem({
      subtitleUrl: dc.subtitleUrl,
      subtitleLang: dc.subtitleLang,
      subtitleLabel: dc.subtitleLabel
    });
    if (!items.length) return [];
    const activeByLang = typeof resolveSubtitleActiveByLang === 'function'
      ? resolveSubtitleActiveByLang(dc, items)
      : {};
    const activeUrls = new Set(Object.values(activeByLang || {}).map((value) => String(value || '').trim()).filter(Boolean));
    if (!activeUrls.size) return items;
    return items.filter((item) => activeUrls.has(item.subtitleUrl));
  }

  function loadSubtitleCuesForAssetRow(row, subtitleUrl) {
    const safeUrl = String(subtitleUrl || '').trim();
    if (!safeUrl) return { subtitleUrl: '', cues: [] };
    const subtitlePath = publicUploadUrlToAbsolutePath(safeUrl);
    if (!subtitlePath || !fs.existsSync(subtitlePath)) return { subtitleUrl: safeUrl, cues: [] };
    try {
      const raw = fs.readFileSync(subtitlePath, 'utf8');
      return { subtitleUrl: safeUrl, cues: parseSubtitleCues(raw) };
    } catch (_error) {
      return { subtitleUrl: safeUrl, cues: [] };
    }
  }

  function loadActiveSubtitleCuesForAssetRow(row) {
    const dc = row?.dc_metadata && typeof row.dc_metadata === 'object' ? row.dc_metadata : {};
    const subtitleUrl = String(dc.subtitleUrl || '').trim();
    if (!subtitleUrl) return { subtitleUrl: '', cues: [] };
    return loadSubtitleCuesForAssetRow(row, subtitleUrl);
  }

  function loadAllSubtitleCuesForAssetRow(row) {
    return getSubtitleItemsForAssetRow(row)
      .map((item) => ({
        ...item,
        cues: loadSubtitleCuesForAssetRow(row, item.subtitleUrl).cues
      }))
      .filter((item) => Array.isArray(item.cues) && item.cues.length);
  }

  const pendingExtractions = new Map();

  async function indexEmbeddedTrack(assetId, item, inputPath) {
    const contents = await embeddedSubtitleService.extractToVtt({
      assetId, inputPath, streamIndex: item.sourceStreamIndex
    });
    const cues = parseSubtitleCues(contents.toString('utf8'));
    if (getTechnicalInfoFingerprint(inputPath) !== item.sourceFingerprint) return;
    // Do not hold a connection or the index lock during media extraction.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`subtitle-index:${assetId}`]);
      await client.query('DELETE FROM subtitle_tracks WHERE asset_id = $1 AND subtitle_url = $2', [assetId, item.subtitleUrl]);
      const next = await client.query('SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM asset_subtitle_cues WHERE asset_id = $1', [assetId]);
      await insertTrack(client, assetId, item, cues, next.rows[0].seq, new Date().toISOString());
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function embeddedTracksForSearch(row) {
    const items = row.dc_metadata?.embeddedSubtitleItems;
    if (!embeddedSubtitleService || !Array.isArray(items) || !items.length) return [];
    const assetId = row.id;
    const { rows } = await pool.query(
      `SELECT v.version_id, v.snapshot_source_path, v.snapshot_media_url
       FROM asset_versions v JOIN assets a ON a.id = v.asset_id
       WHERE v.asset_id = $1 AND (NULLIF(a.default_version_id, '') IS NULL OR v.version_id = a.default_version_id)
         AND COALESCE(v.action_type, '') NOT IN ('attachment', 'office_original', 'pdf_original')
       ORDER BY v.created_at, CASE WHEN v.label = 'v1' THEN 0 ELSE 1 END, v.version_id LIMIT 1`,
      [assetId]
    );
    const version = rows[0];
    if (!version) return [];
    const inputPath = String(version.snapshot_source_path || '').trim()
      || publicUploadUrlToAbsolutePath(version.snapshot_media_url || '');
    const fingerprint = getTechnicalInfoFingerprint(inputPath);
    if (!fingerprint) return [];
    const tracks = [];
    for (const item of items) {
      if (item?.sourcePlayable !== true || item.sourceVersionId !== version.version_id ||
          item.sourceFingerprint !== fingerprint || !Number.isInteger(item.sourceStreamIndex) ||
          item.sourceStreamIndex < 0 || !item.subtitleUrl) continue;
      const trackId = subtitleTrackId(assetId, item.subtitleUrl + '\u001f' + fingerprint);
      tracks.push({ ...item, trackId });
    }
    if (!tracks.length) return [];
    const cached = await pool.query('SELECT id FROM subtitle_tracks WHERE id = ANY($1::text[])', [tracks.map(t => t.trackId)]);
    const ids = new Set(cached.rows.map(t => t.id));
    for (const track of tracks) {
      const id = track.trackId;
      if (ids.has(id)) continue;
      if (!pendingExtractions.has(id)) {
        pendingExtractions.set(id, indexEmbeddedTrack(assetId, track, inputPath)
          .finally(() => pendingExtractions.delete(id)));
      }
      try {
        await pendingExtractions.get(id);
      } catch (error) {
        console.warn('Embedded subtitle indexing failed', { assetId, streamIndex: track.sourceStreamIndex, message: error.message });
      }
    }
    return tracks;
  }

  async function searchTracks(row) {
    const files = getSubtitleItemsForAssetRow(row);
    if (files.length) await ensureSubtitleCueIndexForAssetRow(row);
    return [...files.map(item => ({ ...item, trackId: subtitleTrackId(row.id, item.subtitleUrl) })),
      ...await embeddedTracksForSearch(row)];
  }

  async function searchSubtitleMatchesForAssetRow(row, query, limit = 20) {
    const assetId = String(row?.id || '').trim();
    const parsedQuery = parseSubtitleTextSearchQuery(query);
    const safeLimit = Math.max(1, Math.min(2000, Number(limit) || 20));
    if (!assetId || !parsedQuery.raw) {
      return { subtitleUrl: '', matches: [], didYouMean: '', fuzzyUsed: false, highlightQuery: String(query || '').trim() };
    }

    const subtitleItems = await searchTracks(row);
    const subtitleUrls = subtitleItems.map((item) => item.subtitleUrl).filter(Boolean);
    const subtitleTrackIds = subtitleItems.map(item => item.trackId);
    if (!subtitleUrls.length) {
      return { subtitleUrl: '', matches: [], didYouMean: '', fuzzyUsed: false, highlightQuery: String(query || '').trim() };
    }

    const subtitleWhere = buildSubtitleCueSearchWhereSql({
      normColumn: 'norm_text',
      startIndex: 3,
      parsedQuery
    });
    const result = await pool.query(
      `
        SELECT subtitle_url, seq, start_sec, end_sec, cue_text
        FROM asset_subtitle_cues
        WHERE asset_id = $1
          AND subtitle_track_id = ANY($2::text[])
          ${subtitleWhere.clauses.length ? `AND ${subtitleWhere.clauses.join(' AND ')}` : ''}
        ORDER BY start_sec ASC
        LIMIT $${subtitleWhere.nextIndex}
      `,
      [assetId, subtitleTrackIds, ...subtitleWhere.params, safeLimit]
    );
    const exactMatches = result.rows.map((item) => mapSubtitleCueRow(item, query));
    if (exactMatches.length || parsedQuery.hasOperators) {
      return {
        subtitleUrl: exactMatches[0]?.subtitleUrl || subtitleUrls[0] || '',
        matches: exactMatches,
        didYouMean: '',
        fuzzyUsed: false,
        highlightQuery: String(query || '').trim()
      };
    }

    const indexed = await pool.query(
      `SELECT subtitle_url, seq, start_sec, end_sec, cue_text FROM asset_subtitle_cues
       WHERE asset_id = $1 AND subtitle_track_id = ANY($2::text[]) ORDER BY start_sec`,
      [assetId, subtitleTrackIds]
    );
    const cues = indexed.rows.map(cue => ({ ...cue, cueText: cue.cue_text }));
    if (!cues.length) {
      return {
        subtitleUrl: subtitleUrls[0] || '',
        matches: [],
        didYouMean: '',
        fuzzyUsed: false,
        highlightQuery: String(query || '').trim()
      };
    }

    const fuzzyMatches = cues
      .filter((cue) => fuzzySubtitleTextMatch(parsedQuery.raw, cue.cueText))
      .slice(0, safeLimit)
      .map((cue) => mapSubtitleCueRow(cue, query));
    const didYouMean = suggestSubtitleDidYouMean(cues, query);
    let highlightQuery = String(query || '').trim();
    let matches = fuzzyMatches;
    let fuzzyUsed = fuzzyMatches.length > 0;

    if (didYouMean) {
      highlightQuery = didYouMean;
      const suggestedQuery = parseSubtitleTextSearchQuery(didYouMean);
      const suggestedMatches = cues
        .filter((cue) => subtitleCueMatchesParsedQuery(cue.cueText, suggestedQuery))
        .slice(0, safeLimit)
        .map((cue) => mapSubtitleCueRow(cue, didYouMean));
      if (suggestedMatches.length) {
        matches = suggestedMatches;
        fuzzyUsed = true;
      } else if (matches.length) {
        matches = matches.map((item) => ({ ...item, query: didYouMean }));
      }
    }

    return {
      subtitleUrl: matches[0]?.subtitleUrl || subtitleUrls[0] || '',
      matches,
      didYouMean,
      fuzzyUsed,
      highlightQuery
    };
  }

  async function searchSubtitleMatchesForAssetRows(rows, query, limit = 8) {
    const parsedQuery = parseSubtitleTextSearchQuery(query);
    const cap = Math.max(1, Math.min(500, Number(limit) || 8));
    const byAssetId = new Map();
    const assetRows = Array.isArray(rows) ? rows : [];
    if (!parsedQuery.raw || !assetRows.length) {
      return { byAssetId, didYouMean: '', fuzzyUsed: false, highlightQuery: String(query || '').trim() };
    }

    const urlsByAssetId = new Map();
    const trackIdsByAssetId = new Map();
    for (const row of assetRows) {
      const assetId = String(row?.id || '').trim();
      if (!assetId) continue;
      try {
        const tracks = await searchTracks(row);
        if (!tracks.length) continue;
        urlsByAssetId.set(assetId, tracks.map(item => item.subtitleUrl));
        trackIdsByAssetId.set(assetId, tracks.map(item => item.trackId));
      } catch (error) {
        console.warn(`Subtitle cue index sync skipped for asset ${assetId}: ${error?.message || error}`);
      }
    }
    if (!urlsByAssetId.size) {
      return { byAssetId, didYouMean: '', fuzzyUsed: false, highlightQuery: String(query || '').trim() };
    }

    const assetIds = Array.from(urlsByAssetId.keys());
    const activeTrackIds = Array.from(new Set(Array.from(trackIdsByAssetId.values()).flat()));
    const subtitleWhere = buildSubtitleCueSearchWhereSql({
      normColumn: 'norm_text',
      startIndex: 3,
      parsedQuery
    });
    const exactResult = await pool.query(
      `
        WITH matched AS (
          SELECT asset_id, subtitle_url, seq, start_sec, end_sec, cue_text,
                 ROW_NUMBER() OVER (PARTITION BY asset_id ORDER BY start_sec ASC) AS rn
          FROM asset_subtitle_cues
          WHERE asset_id = ANY($1::text[])
            AND subtitle_track_id = ANY($2::text[])
            ${subtitleWhere.clauses.length ? `AND ${subtitleWhere.clauses.join(' AND ')}` : ''}
        )
        SELECT asset_id, subtitle_url, seq, start_sec, end_sec, cue_text
        FROM matched
        WHERE rn <= $${subtitleWhere.nextIndex}
        ORDER BY asset_id, start_sec ASC
      `,
      [assetIds, activeTrackIds, ...subtitleWhere.params, cap]
    );

    exactResult.rows.forEach((row) => {
      const assetId = String(row.asset_id || '').trim();
      const allowedUrls = urlsByAssetId.get(assetId) || [];
      if (!allowedUrls.includes(String(row.subtitle_url || '').trim())) return;
      if (!byAssetId.has(assetId)) byAssetId.set(assetId, []);
      byAssetId.get(assetId).push(mapSubtitleCueRow(row, query));
    });

    if (byAssetId.size) {
      return { byAssetId, didYouMean: '', fuzzyUsed: false, highlightQuery: String(query || '').trim() };
    }

    const cueResult = await pool.query(
      `
        SELECT asset_id, subtitle_url, seq, start_sec, end_sec, cue_text
        FROM asset_subtitle_cues
        WHERE asset_id = ANY($1::text[])
          AND subtitle_track_id = ANY($2::text[])
        ORDER BY asset_id, start_sec ASC
      `,
      [assetIds, activeTrackIds]
    );
    const activeCues = cueResult.rows.filter((row) => {
      const assetId = String(row.asset_id || '').trim();
      return (urlsByAssetId.get(assetId) || []).includes(String(row.subtitle_url || '').trim());
    });
    if (!activeCues.length) {
      assetRows.forEach((assetRow) => {
        const assetId = String(assetRow?.id || '').trim();
        const subtitleCueGroups = loadAllSubtitleCuesForAssetRow(assetRow);
        const cues = subtitleCueGroups.flatMap((group) => (
          group.cues.map((cue) => ({ ...cue, subtitleUrl: group.subtitleUrl }))
        ));
        cues.forEach((cue) => {
          if (!assetId || (byAssetId.get(assetId) || []).length >= cap) return;
          const text = String(cue.cueText || '');
          const matched = parsedQuery.hasOperators
            ? subtitleCueMatchesParsedQuery(text, parsedQuery)
            : fuzzySubtitleTextMatch(parsedQuery.raw, text);
          if (!matched) return;
          if (!byAssetId.has(assetId)) byAssetId.set(assetId, []);
          byAssetId.get(assetId).push(mapSubtitleCueRow(cue, query));
        });
      });
      return {
        byAssetId,
        didYouMean: '',
        fuzzyUsed: byAssetId.size > 0,
        highlightQuery: String(query || '').trim()
      };
    }
    if (parsedQuery.hasOperators) {
      return { byAssetId, didYouMean: '', fuzzyUsed: false, highlightQuery: String(query || '').trim() };
    }
    const didYouMean = suggestSubtitleDidYouMean(
      activeCues.map((row) => ({ cueText: String(row.cue_text || '') })),
      query
    );
    const highlightQuery = didYouMean || String(query || '').trim();
    const suggestedQuery = didYouMean ? parseSubtitleTextSearchQuery(didYouMean) : null;

    activeCues.forEach((row) => {
      const assetId = String(row.asset_id || '').trim();
      if (!assetId || (byAssetId.get(assetId) || []).length >= cap) return;
      const text = String(row.cue_text || '');
      const matched = suggestedQuery
        ? subtitleCueMatchesParsedQuery(text, suggestedQuery)
        : fuzzySubtitleTextMatch(parsedQuery.raw, text);
      if (!matched) return;
      if (!byAssetId.has(assetId)) byAssetId.set(assetId, []);
      byAssetId.get(assetId).push(mapSubtitleCueRow(row, highlightQuery));
    });

    return {
      byAssetId,
      didYouMean,
      fuzzyUsed: byAssetId.size > 0,
      highlightQuery
    };
  }

  async function insertTrack(client, assetId, item, cues, seq, now) {
    const engine = item.trackId ? 'embedded' : 'whisper';
    const trackId = item.trackId || subtitleTrackId(assetId, item.subtitleUrl);
    const lang = normalizeSubtitleLang(item.subtitleLang);
    await client.query(
      `
        INSERT INTO subtitle_tracks (id, asset_id, subtitle_url, lang, source_engine, created_at, updated_at, search_version)
        VALUES ($1, $2, $3, $4, $5, $6, $6, 2)
        ON CONFLICT (asset_id, subtitle_url) DO UPDATE
        SET lang = EXCLUDED.lang,
            search_version = EXCLUDED.search_version,
            source_engine = EXCLUDED.source_engine,
            updated_at = EXCLUDED.updated_at
      `,
      [trackId, assetId, item.subtitleUrl, lang, engine, now]
    );
    if (!cues.length) return;
    const seqValues = cues.map((_cue, idx) => seq + idx);
    await client.query(
      `
        INSERT INTO asset_subtitle_cues (
          asset_id, subtitle_track_id, subtitle_url, seq, start_sec, end_sec,
          cue_text, norm_text, confidence, source_engine, lang, created_at
        )
        SELECT $1, $2, $3, cue.seq, cue.start_sec, cue.end_sec,
               cue.cue_text, cue.norm_text, 1, $9, $10, $11
        FROM UNNEST(
          $4::int[], $5::float8[], $6::float8[], $7::text[], $8::text[]
        ) AS cue(seq, start_sec, end_sec, cue_text, norm_text)
      `,
      [
        assetId,
        trackId,
        item.subtitleUrl,
        seqValues,
        cues.map((cue) => cue.startSec),
        cues.map((cue) => cue.endSec),
        cues.map((cue) => cue.cueText),
        cues.map((cue) => normalizeSubtitleSearchText(cue.cueText)),
        engine,
        lang,
        now
      ]
    );
  }

  async function syncSubtitleCueIndexForAssetRow(row) {
    const assetId = String(row?.id || '').trim();
    if (!assetId) return 0;
    const client = await pool.connect();
    let transactionOpen = false;
    try {
      await client.query('BEGIN');
      transactionOpen = true;
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`subtitle-index:${assetId}`]);
      const currentResult = await client.query('SELECT id, dc_metadata, created_at FROM assets WHERE id = $1', [assetId]);
      const latestRow = currentResult.rows?.[0];
      const subtitleItems = latestRow ? getSubtitleItemsForAssetRow(latestRow) : [];
      await client.query('DELETE FROM subtitle_tracks WHERE asset_id = $1', [assetId]);
      if (!subtitleItems.length) {
        await client.query('COMMIT');
        transactionOpen = false;
        return 0;
      }
      const now = new Date().toISOString();
      let indexedCount = 0;
      let seq = 1;

      for (const item of subtitleItems) {
        const subtitlePath = publicUploadUrlToAbsolutePath(item.subtitleUrl);
        if (!subtitlePath || !fs.existsSync(subtitlePath)) continue;
        const raw = fs.readFileSync(subtitlePath, 'utf8');
        const cues = parseSubtitleCues(raw);
        await insertTrack(client, assetId, item, cues, seq, now);
        seq += cues.length;
        indexedCount += cues.length;
      }
      await client.query('COMMIT');
      transactionOpen = false;
      return indexedCount;
    } catch (error) {
      if (transactionOpen) await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function ensureSubtitleCueIndexForAssetRow(row) {
    const assetId = String(row?.id || '').trim();
    if (!assetId) return 0;
    const subtitleItems = getSubtitleItemsForAssetRow(row);
    if (!subtitleItems.length) return 0;
    let totalCount = 0;
    for (const item of subtitleItems) {
      const trackId = subtitleTrackId(assetId, item.subtitleUrl);
      const existing = await pool.query(
        `SELECT COUNT(*)::int AS count,
                (SELECT search_version FROM subtitle_tracks WHERE id = $1) AS version
         FROM asset_subtitle_cues WHERE subtitle_track_id = $1`,
        [trackId]
      );
      const count = Number(existing.rows?.[0]?.count || 0);
      if (count <= 0) return syncSubtitleCueIndexForAssetRow(row);
      // Upgrade stored cues without rereading media or changing subtitle timing.
      if (Number(existing.rows[0].version) < 2) {
        const { rows } = await pool.query(
          'SELECT seq, cue_text, norm_text FROM asset_subtitle_cues WHERE subtitle_track_id = $1',
          [trackId]
        );
        const changed = rows.map(c => ({ ...c, norm: normalizeSubtitleSearchText(c.cue_text) }))
          .filter(c => c.norm !== c.norm_text);
        await pool.query(
          `WITH upgraded AS (
             UPDATE subtitle_tracks SET search_version = 2 WHERE id = $1 AND search_version < 2 RETURNING id
           )
           UPDATE asset_subtitle_cues c SET norm_text = v.norm
           FROM upgraded, UNNEST($2::int[], $3::text[], $4::text[]) AS v(seq, original, norm)
           WHERE c.subtitle_track_id = upgraded.id AND c.seq = v.seq AND c.cue_text = v.original`,
          [trackId, changed.map(c => c.seq), changed.map(c => c.cue_text), changed.map(c => c.norm)]
        );
      }
      totalCount += count;
    }
    if (totalCount > 0) return totalCount;
    return syncSubtitleCueIndexForAssetRow(row);
  }

  return {
    getSubtitleItemsForAssetRow,
    loadActiveSubtitleCuesForAssetRow,
    loadAllSubtitleCuesForAssetRow,
    searchSubtitleMatchesForAssetRow,
    searchSubtitleMatchesForAssetRows,
    syncSubtitleCueIndexForAssetRow,
    ensureSubtitleCueIndexForAssetRow
  };
}

module.exports = {
  createSubtitleIndexService
};
