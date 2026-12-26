const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createSubtitleIndexService } = require('../src/services/subtitleIndexService');
const { resolveSubtitleActiveByLang } = require('../src/services/subtitleSelectionService');
const { normalizeComparableOcr } = require('../src/services/ocrService');
const { normalizeSubtitleSearchText: normalizeText, parseSubtitleCues: parseVtt } =
  require('../src/services/subtitleService').createSubtitleService({ normalizeComparableOcr });

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mam-subtitle-index-'));
const uploadsDir = path.join(tmpRoot, 'uploads');
const subtitleDir = path.join(uploadsDir, '2026', '7', '22', 'subtitles');
fs.mkdirSync(subtitleDir, { recursive: true });

const subtitleUrlTr = '/uploads/2026/7/22/subtitles/sample-tr.vtt';
const subtitlePathTr = path.join(subtitleDir, 'sample-tr.vtt');
fs.writeFileSync(subtitlePathTr, [
  'WEBVTT',
  '',
  '00:00:01.000 --> 00:00:02.500',
  'İstanbul altyazı satırı',
  '',
  '00:00:03.000 --> 00:00:04.000',
  'Ankara başka satır',
  ''
].join('\n'));
const subtitleUrlEn = '/uploads/2026/7/22/subtitles/sample-en.vtt';
const subtitlePathEn = path.join(subtitleDir, 'sample-en.vtt');
fs.writeFileSync(subtitlePathEn, [
  'WEBVTT',
  '',
  '00:00:05.000 --> 00:00:06.500',
  'The brain learns by repetition',
  ''
].join('\n'));
const subtitleUrlEnOld = '/uploads/2026/7/22/subtitles/sample-en-old.vtt';
const subtitlePathEnOld = path.join(subtitleDir, 'sample-en-old.vtt');
fs.writeFileSync(subtitlePathEnOld, [
  'WEBVTT',
  '',
  '00:00:07.000 --> 00:00:08.500',
  'Archived inactive subtitle text',
  ''
].join('\n'));

const cues = [];
const tracks = [];
let cueInsertQueries = 0;
let assetRow;
let videoVersion = 'v1';
let extractions = 0;
let upgrades = 0;
const pool = {
  async connect() { return this; },
  release() {},
  async query(sql, params = []) {
    const compactSql = String(sql || '').replace(/\s+/g, ' ').trim();
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(compactSql) || compactSql.startsWith('SELECT pg_advisory')) return {};
    if (compactSql.startsWith('SELECT id, dc_metadata')) return { rows: [assetRow] };
    if (compactSql.startsWith('SELECT v.version_id,')) {
      return { rows: [{ version_id: videoVersion, snapshot_source_path: subtitlePathTr }] };
    }
    if (compactSql.startsWith('SELECT id FROM subtitle_tracks')) {
      return { rows: tracks.filter(t => params[0].includes(t.id)) };
    }
    if (compactSql.startsWith('SELECT COALESCE(MAX(seq)')) {
      return { rows: [{ seq: Math.max(0, ...cues.filter(c => c.asset_id === params[0]).map(c => c.seq)) + 1 }] };
    }
    if (compactSql.startsWith('DELETE FROM subtitle_tracks')) {
      const removedTrackIds = tracks.filter((row) => row.asset_id === params[0]
        && (!params[1] || row.subtitle_url === params[1])).map((row) => row.id);
      for (let idx = tracks.length - 1; idx >= 0; idx -= 1) {
        if (removedTrackIds.includes(tracks[idx].id)) tracks.splice(idx, 1);
      }
      for (let idx = cues.length - 1; idx >= 0; idx -= 1) {
        if (removedTrackIds.includes(cues[idx].subtitle_track_id)) cues.splice(idx, 1);
      }
      return { rowCount: 0, rows: [] };
    }
    if (compactSql.startsWith('INSERT INTO subtitle_tracks')) {
      tracks.push({ id: params[0], asset_id: params[1], subtitle_url: params[2], lang: params[3], version: 2 });
      return { rowCount: 1, rows: [] };
    }
    if (compactSql.startsWith('INSERT INTO asset_subtitle_cues')) {
      cueInsertQueries += 1;
      const [assetId, trackId, subtitleUrl, seqValues, starts, ends, texts, norms, sourceEngine, lang] = params;
      seqValues.forEach((seq, idx) => {
        if (cues.some((row) => row.asset_id === assetId && row.seq === seq)) {
          throw new Error(`duplicate asset_subtitle_cues primary key: ${assetId}:${seq}`);
        }
        cues.push({
          asset_id: assetId,
          subtitle_track_id: trackId,
          subtitle_url: subtitleUrl,
          seq,
          start_sec: starts[idx],
          end_sec: ends[idx],
          cue_text: texts[idx],
          norm_text: norms[idx],
          source_engine: sourceEngine,
          lang
        });
      });
      return { rowCount: seqValues.length, rows: [] };
    }
    if (compactSql.startsWith('SELECT COUNT(*)::int AS count')) {
      const rows = cues.filter(c => c.subtitle_track_id === params[0]);
      return { rows: [{ count: rows.length, version: tracks.find(t => t.id === params[0])?.version }] };
    }
    if (compactSql.startsWith('SELECT seq, cue_text')) {
      return { rows: cues.filter(c => c.subtitle_track_id === params[0]) };
    }
    if (compactSql.startsWith('WITH upgraded AS')) {
      tracks.find(t => t.id === params[0]).version = 2;
      upgrades++;
      params[1].forEach((seq, i) => {
        const cue = cues.find(c => c.subtitle_track_id === params[0] && c.seq === seq);
        assert.strictEqual(cue.cue_text, params[2][i]);
        cue.norm_text = params[3][i];
      });
      return {};
    }
    if (compactSql.includes('WITH matched AS')) {
      const [assetIds, activeTrackIds, pattern, limit] = params;
      const needle = String(pattern || '').replace(/%/g, '');
      const rows = cues
        .filter((row) => assetIds.includes(row.asset_id) && activeTrackIds.includes(row.subtitle_track_id))
        .filter((row) => row.norm_text.includes(needle))
        .slice(0, Number(limit) || 8);
      return { rowCount: rows.length, rows };
    }
    if (compactSql.startsWith('SELECT asset_id, subtitle_url, seq, start_sec, end_sec, cue_text FROM asset_subtitle_cues')) {
      const [assetIds, activeTrackIds] = params;
      const rows = cues.filter((row) => assetIds.includes(row.asset_id) && activeTrackIds.includes(row.subtitle_track_id));
      return { rowCount: rows.length, rows };
    }
    if (compactSql.startsWith('SELECT subtitle_url, seq, start_sec, end_sec, cue_text FROM asset_subtitle_cues')) {
      const [assetId, activeTrackIds, pattern, limit] = params;
      const needle = String(pattern || '').replace(/%/g, '');
      const rows = cues
        .filter((row) => row.asset_id === assetId && activeTrackIds.includes(row.subtitle_track_id))
        .filter((row) => row.norm_text.includes(needle))
        .slice(0, Number(limit) || 20);
      return { rowCount: rows.length, rows };
    }
    throw new Error(`Unexpected SQL in subtitle index test: ${compactSql}`);
  }
};

function parseSubtitleTextSearchQuery(value) {
  const raw = normalizeText(value);
  return {
    raw,
    hasOperators: false,
    mustInclude: [],
    mustIncludeExact: [],
    mustExclude: [],
    mustExcludeExact: [],
    mustExcludeLongSuffix: [],
    optional: [],
    optionalExact: []
  };
}

function buildSubtitleCueSearchWhereSql({ normColumn, startIndex, parsedQuery }) {
  return {
    clauses: [`${normColumn} LIKE $${startIndex}`],
    params: [`%${parsedQuery.raw}%`],
    nextIndex: startIndex + 1
  };
}

function formatTimecode(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const hh = String(Math.floor(safe / 3600)).padStart(2, '0');
  const mm = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
  const ss = String(Math.floor(safe % 60)).padStart(2, '0');
  const ms = String(Math.floor((safe - Math.floor(safe)) * 1000)).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

function levenshteinDistance(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  const dp = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) dp[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

const service = createSubtitleIndexService({
  embeddedSubtitleService: {
    async extractToVtt({ inputPath, streamIndex }) {
      assert.strictEqual(inputPath, subtitlePathTr);
      assert.strictEqual(streamIndex, 3);
      extractions++;
      return Buffer.from('WEBVTT\n\n00:00:12.000 --> 00:00:14.000\nGrüße aus München\n');
    }
  },
  pool,
  publicUploadUrlToAbsolutePath: (url) => path.join(uploadsDir, String(url || '').replace(/^\/uploads\//, '')),
  parseSubtitleCues: parseVtt,
  normalizeSubtitleSearchText: normalizeText,
  parseSubtitleTextSearchQuery,
  buildSubtitleCueSearchWhereSql,
  subtitleCueMatchesParsedQuery: (cueText, parsedQuery) => normalizeText(cueText).includes(parsedQuery.raw),
  formatTimecode,
  normalizeSubtitleLang: (value) => String(value || 'und').trim().toLowerCase(),
  resolveSubtitleActiveByLang,
  levenshteinDistance
});

(async () => {
  const row = {
    id: 'asset-1',
    dc_metadata: {
      subtitleUrl: subtitleUrlTr,
      subtitleLang: 'tr',
      subtitleItems: [
        { subtitleUrl: subtitleUrlEnOld, subtitleLang: 'en', subtitleLabel: 'Old English' },
        { subtitleUrl: subtitleUrlEn, subtitleLang: 'en', subtitleLabel: 'English' },
        { subtitleUrl: subtitleUrlTr, subtitleLang: 'tr', subtitleLabel: 'Türkçe' }
      ],
      subtitleActiveByLang: {
        en: subtitleUrlEn,
        tr: subtitleUrlTr
      }
    }
  };

  assetRow = row;
  const indexedCount = await service.syncSubtitleCueIndexForAssetRow(row);
  assert.strictEqual(indexedCount, 3, 'Subtitle cue index should include cues from every subtitle file');
  assert.strictEqual(cues.length, 3, 'Pool should receive inserted cues for active and inactive subtitles');
  assert.strictEqual(tracks.length, 2, 'Each active subtitle file should have one track');
  assert.strictEqual(cueInsertQueries, 2, 'Cue rows should be inserted once per track, not once per cue');
  assert.ok(cues.every((cue) => cue.subtitle_track_id), 'Every cue should reference a subtitle track');

  const single = await service.searchSubtitleMatchesForAssetRow(row, 'istanbul', 20);
  assert.strictEqual(single.matches.length, 1, 'Expected one single-asset subtitle match');
  assert.strictEqual(single.matches[0].startSec, 1);
  assert.strictEqual(single.matches[0].startTc, '00:00:01.000');
  assert.strictEqual(single.matches[0].subtitleUrl, subtitleUrlTr);

  const fuzzySingle = await service.searchSubtitleMatchesForAssetRow(row, 'istambul', 20);
  assert.strictEqual(fuzzySingle.matches.length, 1, 'Expected fuzzy single-asset subtitle match');
  assert.strictEqual(fuzzySingle.subtitleUrl, subtitleUrlTr, 'Fuzzy single-asset result should expose subtitleUrl');
  assert.strictEqual(fuzzySingle.fuzzyUsed, true, 'Fuzzy single-asset path should be marked');

  const batch = await service.searchSubtitleMatchesForAssetRows([row], 'ankara', 8);
  const batchMatches = batch.byAssetId.get(row.id) || [];
  assert.strictEqual(batchMatches.length, 1, 'Expected one batch subtitle match');
  assert.strictEqual(batchMatches[0].startSec, 3);

  const englishBatch = await service.searchSubtitleMatchesForAssetRows([row], 'brain', 8);
  const englishMatches = englishBatch.byAssetId.get(row.id) || [];
  assert.strictEqual(englishMatches.length, 1, 'Inactive English subtitles should also be searchable');
  assert.strictEqual(englishMatches[0].subtitleUrl, subtitleUrlEn);
  assert.strictEqual(englishMatches[0].startSec, 5);

  const inactiveBatch = await service.searchSubtitleMatchesForAssetRows([row], 'archived', 8);
  const inactiveMatches = inactiveBatch.byAssetId.get(row.id) || [];
  assert.strictEqual(inactiveMatches.length, 0, 'Inactive subtitles for a language should not be searched');

  const languages = [
    ['de_DE', 'ger', 'Straße für Bären', 'strasse'],
    ['fra', 'fre', 'École et cœur', 'ecole']
  ];
  for (const [lang, alias, text] of languages) {
    const subtitleUrl = subtitleUrlTr.replace('sample-tr', lang);
    fs.writeFileSync(path.join(subtitleDir, lang + '.vtt'), 'WEBVTT\n\n00:00:08.000 --> 00:00:09.000\n' + text + '\n');
    row.dc_metadata.subtitleItems.push({ subtitleUrl, subtitleLang: lang }, { subtitleUrl: subtitleUrl + '.old', subtitleLang: alias });
    row.dc_metadata.subtitleActiveByLang[alias] = subtitleUrl;
  }
  await service.ensureSubtitleCueIndexForAssetRow(row);
  assert.strictEqual(tracks.length, 4);
  for (const [lang, , text, query] of languages) {
    const cue = cues.find(c => c.subtitle_url.endsWith('/' + lang + '.vtt'));
    tracks.find(t => t.id === cue.subtitle_track_id).version = 1;
    cue.norm_text = normalizeComparableOcr(text);
    for (const term of [query, text, text.normalize('NFD')]) {
      const result = await service.searchSubtitleMatchesForAssetRows([row], term, 8);
      assert.strictEqual(result.byAssetId.get(row.id)[0].subtitleUrl, cue.subtitle_url);
      assert.strictEqual(result.fuzzyUsed, false);
      assert.strictEqual((await service.searchSubtitleMatchesForAssetRow(row, term)).matches[0].startSec, 8);
    }
  }
  assert.strictEqual(upgrades, 2);

  const embeddedUrl = '/api/assets/video/embedded-subtitle.vtt?versionId=v1&streamIndex=3';
  const embedded = {
    subtitleUrl: embeddedUrl, sourceType: 'embedded', sourceVersionId: 'v1',
    sourcePlayable: true, sourceStreamIndex: 3, subtitleLang: 'deu',
    sourceFingerprint: require('../src/services/mediaFingerprint').getTechnicalInfoFingerprint(subtitlePathTr)
  };
  const video = { id: 'video', dc_metadata: {
    subtitleUrl: embeddedUrl,
    embeddedSubtitleItems: [embedded, { ...embedded, sourcePlayable: false, sourceStreamIndex: 4 }]
  } };
  const [singleHit, batchHit] = await Promise.all([
    service.searchSubtitleMatchesForAssetRow(video, 'Grüße'),
    service.searchSubtitleMatchesForAssetRows([video], 'munchen')
  ]);
  assert.strictEqual(singleHit.matches[0].startSec, 12);
  assert.strictEqual(batchHit.byAssetId.get(video.id)[0].subtitleUrl, embeddedUrl);
  assert.strictEqual((await service.searchSubtitleMatchesForAssetRow(video, 'munchenn')).matches[0].subtitleUrl, embeddedUrl);
  assert.strictEqual(extractions, 1);
  row.dc_metadata.embeddedSubtitleItems = [embedded];
  assert.strictEqual((await service.searchSubtitleMatchesForAssetRow(row, 'Grüße')).matches[0].subtitleUrl, embeddedUrl);
  assert.strictEqual((await service.searchSubtitleMatchesForAssetRow(row, 'strasse')).matches[0].startSec, 8);
  assert.strictEqual(extractions, 2);
  videoVersion = 'v2';
  assert.strictEqual((await service.searchSubtitleMatchesForAssetRows([video], 'munchen')).byAssetId.size, 0);
  videoVersion = 'v1';
  embedded.sourceFingerprint = 'stale';
  assert.strictEqual((await service.searchSubtitleMatchesForAssetRow(video, 'Grüße')).matches.length, 0);
  assert.strictEqual(extractions, 2);
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  console.log('subtitleIndexService OK');
})().catch((error) => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  console.error(error);
  process.exit(1);
});
