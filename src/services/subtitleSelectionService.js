function subtitleLanguageKey(value) {
  const normalized = String(value || '').trim().toLowerCase().replaceAll('_', '-');
  if (!normalized) return '';
  const primary = normalized.split('-')[0];
  if (primary === 'tr' || primary === 'tur') return 'tr';
  if (primary === 'en' || primary === 'eng') return 'en';
  if (primary === 'de' || primary === 'deu' || primary === 'ger') return 'de';
  if (primary === 'fr' || primary === 'fra' || primary === 'fre') return 'fr';
  return primary.replace(/[^a-z0-9]/g, '').slice(0, 12);
}

function resolveSubtitleActiveByLang(dcMetadata = {}, subtitleItems = []) {
  const dc = dcMetadata && typeof dcMetadata === 'object' ? dcMetadata : {};
  const items = Array.isArray(subtitleItems) ? subtitleItems.filter(Boolean) : [];
  const itemByUrl = new Map();
  const activeByLang = {};

  // Preserve the existing sidecar/generated subtitle fallback behavior. Embedded
  // defaults are a fallback only when the language has no app-managed track.
  items.filter((item) => item?.sourceType !== 'embedded').forEach((item) => {
    const subtitleUrl = String(item?.subtitleUrl || '').trim();
    const langKey = subtitleLanguageKey(item?.subtitleLang);
    if (!subtitleUrl || !langKey) return;
    itemByUrl.set(subtitleUrl, item);
    // Existing assets without a language map use the newest item per language.
    activeByLang[langKey] = subtitleUrl;
  });
  items.filter((item) => item?.sourceType === 'embedded').forEach((item) => {
    const subtitleUrl = String(item?.subtitleUrl || '').trim();
    const langKey = subtitleLanguageKey(item?.subtitleLang);
    if (!subtitleUrl || !langKey) return;
    itemByUrl.set(subtitleUrl, item);
    if (!activeByLang[langKey] && item.sourceIsDefault === true && item.sourcePlayable !== false) {
      activeByLang[langKey] = subtitleUrl;
    }
  });

  const stored = dc.subtitleActiveByLang && typeof dc.subtitleActiveByLang === 'object'
    ? dc.subtitleActiveByLang
    : {};
  Object.entries(stored).forEach(([lang, value]) => {
    const langKey = subtitleLanguageKey(lang);
    const subtitleUrl = String(value || '').trim();
    const item = itemByUrl.get(subtitleUrl);
    if (!langKey || !item || subtitleLanguageKey(item.subtitleLang) !== langKey) return;
    activeByLang[langKey] = subtitleUrl;
  });

  const globalUrl = String(dc.subtitleUrl || '').trim();
  const globalItem = itemByUrl.get(globalUrl);
  const globalLang = subtitleLanguageKey(globalItem?.subtitleLang || dc.subtitleLang);
  if (globalUrl && globalLang && globalItem) activeByLang[globalLang] = globalUrl;
  return activeByLang;
}

function setActiveSubtitleForLanguage(activeByLang = {}, subtitleItem = {}) {
  const next = { ...(activeByLang && typeof activeByLang === 'object' ? activeByLang : {}) };
  const langKey = subtitleLanguageKey(subtitleItem?.subtitleLang);
  const subtitleUrl = String(subtitleItem?.subtitleUrl || '').trim();
  if (langKey && subtitleUrl) next[langKey] = subtitleUrl;
  return next;
}

function resolveSubtitleDefaultsByVersion(dc = {}, items = [], originalVersionId = String(dc.subtitleOriginalVersionId || '')) {
  const grouped = new Map();
  for (const item of items) {
    const versionId = String(item.sourceVersionId || originalVersionId).trim();
    if (!grouped.has(versionId)) grouped.set(versionId, []);
    grouped.get(versionId).push(item);
  }
  return Object.fromEntries(Array.from(grouped, ([versionId, tracks]) => {
    const saved = {
      ...(versionId && versionId === originalVersionId ? dc.subtitleDefaultsByVersion?.[''] : {}),
      ...dc.subtitleDefaultsByVersion?.[versionId]
    };
    const defaults = resolveSubtitleActiveByLang(dc, tracks);
    for (const [lang, url] of Object.entries(saved)) {
      if (tracks.some((track) => track.subtitleUrl === url && subtitleLanguageKey(track.subtitleLang) === lang)) {
        defaults[lang] = url;
      }
    }
    return [versionId, defaults];
  }));
}

function resolvePlaybackSubtitles(dc = {}, items = [], versionId = '', originalVersionId = '') {
  const defaultsByVersion = resolveSubtitleDefaultsByVersion(dc, items, originalVersionId);
  const activeByLang = Object.hasOwn(defaultsByVersion, versionId) ? defaultsByVersion[versionId] : {};
  const urls = new Set(Object.values(activeByLang));
  const tracks = items.filter((item) => String(item.sourceVersionId || originalVersionId).trim() === versionId
    && urls.has(item.subtitleUrl));
  const preferredLanguage = subtitleLanguageKey(dc.subtitleLang);
  const selected = tracks.find((item) => item.subtitleUrl === dc.subtitleUrl)
    || tracks.find((item) => subtitleLanguageKey(item.subtitleLang) === preferredLanguage)
    || tracks[0]
    || null;
  return { defaultsByVersion, activeByLang, tracks, selected };
}

function withPlaybackSubtitles(asset, versionId = '', originalVersionId = '') {
  const result = resolvePlaybackSubtitles(asset.dcMetadata || {}, asset.subtitleItems || [], versionId, originalVersionId);
  return {
    ...asset,
    subtitleDefaultsByVersion: result.defaultsByVersion,
    subtitleActiveByLang: result.activeByLang,
    playbackSubtitleItems: result.tracks,
    subtitleUrl: result.selected?.subtitleUrl || '',
    subtitleLang: result.selected?.subtitleLang || '',
    subtitleLabel: result.selected?.subtitleLabel || ''
  };
}

async function getOriginalSubtitleVersionId(db, assetId) {
  const result = await db.query(
    `SELECT version_id FROM asset_versions WHERE asset_id = $1
       AND action_type IS DISTINCT FROM 'attachment' AND action_type IS DISTINCT FROM 'office_original'
       ORDER BY created_at ASC, CASE WHEN label = 'v1' THEN 0 ELSE 1 END, version_id ASC LIMIT 1`,
    [assetId]
  );
  return String(result.rows[0]?.version_id || '');
}

function updateSubtitleDefaults(dc = {}, previousItems = [], items = [], originalVersionId = '', selected = null) {
  const defaults = resolveSubtitleDefaultsByVersion(dc, previousItems, originalVersionId);
  if (selected) {
    const versionId = String(selected.sourceVersionId || originalVersionId).trim();
    const existing = Object.hasOwn(defaults, versionId) ? defaults[versionId] : {};
    return resolveSubtitleDefaultsByVersion({
      ...dc,
      subtitleDefaultsByVersion: { ...defaults, [versionId]: setActiveSubtitleForLanguage(existing, selected) }
    }, items, originalVersionId);
  }
  return resolveSubtitleDefaultsByVersion({ ...dc, subtitleDefaultsByVersion: defaults }, items, originalVersionId);
}

module.exports = {
  subtitleLanguageKey,
  resolveSubtitleActiveByLang,
  setActiveSubtitleForLanguage,
  resolveSubtitleDefaultsByVersion,
  resolvePlaybackSubtitles,
  withPlaybackSubtitles,
  getOriginalSubtitleVersionId,
  updateSubtitleDefaults
};
