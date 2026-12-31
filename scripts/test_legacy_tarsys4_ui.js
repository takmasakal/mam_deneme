const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Minimal DOM harness for search routing and asynchronous UI state. It does not
// claim to validate browser layout or real media playback.
class Element {
  constructor() { this.innerHTML = ''; this.listeners = {}; this.nodes = {}; this.value = ''; }
  addEventListener(name, callback, capture = false) { (this.listeners[name] ||= []).push({ callback, capture }); }
  querySelector(selector) { return this.nodes[selector] || null; }
  insertBefore(node) { this.nodes['#legacySearchTools'] = node; }
  insertAdjacentHTML(_position, value) { this.innerHTML += value; }
  async fire(name, target = this, extra = {}) {
    let stopped = false;
    const event = { target, preventDefault() {}, stopImmediatePropagation() { stopped = true; }, ...extra };
    for (const { callback } of [...(this.listeners[name] || [])].sort((a, b) => Number(b.capture) - Number(a.capture))) {
      if (stopped) break;
      await callback(event);
    }
  }
  focus() {}
}
async function run() {
  const integrationScript = fs.readFileSync('public/main-integrations.js', 'utf8');
  const playerRuntime = fs.readFileSync('public/main-player-runtime.js', 'utf8');
  const mediaViewerModule = fs.readFileSync('public/main-media-viewer.js', 'utf8');
  assert.match(playerRuntime, /const syncPlayButton = \(\) => \{\s*if \(!playBtn\) return;/);
  assert.doesNotMatch(mediaViewerModule, /const fullscreen = viewer\.querySelector\('\[data-remote-fullscreen\]'\)/);
  const playerTools = fs.readFileSync('public/main-video-tools.js', 'utf8');
  assert.match(playerTools, /const onFrameStepPreview = async \(\) => \{[\s\S]*?await mediaEl\.play\(\)/);
  assert.doesNotMatch(playerTools, /if \(remote\) return playFrameCue/);
  assert.match(integrationScript, /if \(kindOf\(item \|\| \{\}\) === 'legacy'\) \{[\s\S]*?detailsSubtitle\.hidden = true;[\s\S]*?legacyWorkspace\?\.renderDetails\(\);/);
  const integrationStyles = fs.readFileSync('public/styles/main-integrations.css', 'utf8');
  assert.match(integrationStyles, /\.remote-viewer \.custom-player-bar \.remote-frame-step\s*\{\s*width: 60px; min-width: 60px; max-width: 60px;/);
  assert.doesNotMatch(integrationStyles, /body\.legacy-tarsys4-mode \.asset-list-page-(?:btn|current|size)/);
  assert.match(integrationStyles, /body\.legacy-tarsys4-mode \.legacy-results-grid \.asset-card\s*\{[\s\S]*?rgba\(74, 92, 129, \.6\)/);
  assert.match(integrationStyles, /html\[data-theme="light"\] body\.legacy-tarsys4-mode \.legacy-results-grid \.asset-card \{ border-color: #dfe4ec; background: #f1f3f6;/);
  assert.match(integrationStyles, /body\.legacy-tarsys4-mode #panelIngest > \.ingest-panel-card \{[\s\S]*?background: linear-gradient\(180deg, #2c3140 0%, #252a36 100%\)/);
  assert.match(integrationStyles, /body\.legacy-tarsys4-mode #searchQueryInput \{[\s\S]*?background: var\(--bg\)/);
  assert.match(integrationStyles, /body\.legacy-tarsys4-mode \.integration-results-toolbar \{[^}]*flex-wrap:\s*nowrap/);
  assert.match(integrationStyles, /body\.legacy-tarsys4-mode #integrationResultsPane > \.integration-pane-heading \{ display: none; \}/);
  const form = new Element(); const query = new Element(); const clear = new Element();
  form.nodes['[name="q"]'] = query;
  form.nodes['.search-actions-row'] = new Element();
  const resultsBody = new Element(); const resultsGrid = new Element(); const detailsBody = new Element(); const languageSelect = new Element();
  resultsGrid.scrollTop = 384;
  resultsBody.nodes['.legacy-results-grid'] = resultsGrid;
  let matchScrollOptions = null;
  detailsBody.nodes['.legacy-asset-detail mark.search-hit'] = {
    scrollIntoView(options) { matchScrollOptions = options; }
  };
  languageSelect.value = 'tr';
  const classes = new Set();
  let localSearches = 0;
  form.addEventListener('submit', () => { localSearches++; });
  form.addEventListener('keydown', () => { localSearches++; });
  const requests = [];
  const pending = { current: null };
  const record = { ref: 'record-1', title: '<script>İSTANBUL</script>', media_id: 'ID1', asset_id: '1',
    mime_types: ['video/mp4'], media_formats: ['114'], duration_raw: 'unknown-unit', event_start_date_raw: 'unknown-date',
    synopsis: 'Özet', keywords: 'haber', people_count: 18,
    people_tasks: [{ name: 'ERİNÇ BAŞAR', role: 'TEKNİK YÖNETMEN' }, ...Array.from({ length: 17 }, (_, i) => ({ name: `KİŞİ ${i + 1}`, role: `GÖREV ${i + 1}` }))],
    previewUrl: '/api/integrations/legacy/media/ref/video', thumbnailUrl: '' };
  const payload = { assets: [record], pagination: { page: 0, total: 42, totalPages: 3, pageSize: 20 }, omittedCount: 0 };
  const sandbox = { window: {}, AbortController, URLSearchParams,
    document: { getElementById: (id) => ({ searchForm: form, clearSearchBtn: clear })[id],
      createElement: () => new Element(), body: { classList: { toggle: (key, value) => value ? classes.add(key) : classes.delete(key) } } },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (pending.current) return pending.current;
      return { ok: true, json: async () => payload };
    }
  };
  for (const file of ['public/main-asset-card.js', 'public/main-media-viewer.js', 'public/main-legacy-tarsys4.js']) {
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox);
  }
  sandbox.window.mediaViewer = sandbox.window.createMainMediaViewerModule({
    escapeHtml: String, t: key => key, isVideo: asset => asset.type === 'video',
    isAudio: asset => asset.type === 'audio', detailVideoPinnedRef: { get: () => false }
  }).mediaViewer;
  const sharedViewer = sandbox.window.mediaViewer;
  sandbox.window.mediaViewer = (asset, options) => asset.type === 'audio'
    ? `<div class="viewer-shell remote-viewer"><audio controls src="${asset.mediaUrl}"></audio><p data-legacy-audio-error hidden></p></div>`
    : sharedViewer(asset, options);
  const workspace = sandbox.window.createLegacyTarsys4Workspace({ languageSelect, resultsBody, detailsBody });
  workspace.sync({ id: 'legacy', type: 'tedial-legacy-tarsys4', searchFilters: ['all', 'video', 'audio', 'image'] });
  workspace.renderResults();
  assert.match(resultsBody.innerHTML, /Birinci kolondaki/);
  assert.ok(classes.has('legacy-tarsys4-mode'));
  query.value = 'İSTANBUL';
  await form.fire('keydown', query, { key: 'Enter' });
  await new Promise(setImmediate);
  assert.equal(localSearches, 0); assert.equal(requests.length, 1);
  assert.equal(new URL(requests[0].url, 'http://local').searchParams.get('q'), 'İSTANBUL');
  assert.match(resultsBody.innerHTML, /&lt;script&gt;/); assert.doesNotMatch(resultsBody.innerHTML, /<script>/);
  assert.match(resultsBody.innerHTML, /legacy-results-grid/);
  assert.match(resultsBody.innerHTML, /data-legacy-page-size/);
  assert.match(resultsBody.innerHTML, /data-legacy-page-input/);
  assert.match(resultsBody.innerHTML, /aria-label="Önceki sayfa"/);
  assert.match(resultsBody.innerHTML, /class="legacy-results-title">Tarsys4<\/h2>/);
  assert.match(resultsBody.innerHTML, /legacy-results-count">Toplam: 42<\/span>/);
  assert.equal((resultsBody.innerHTML.match(/class="asset-view-btn/g) || []).length, 2);
  assert.doesNotMatch(resultsBody.innerHTML, /TEKNİK YÖNETMEN/);
  assert.match(resultsBody.innerHTML, /legacy-result-state|legacy-results-grid/);
  await resultsBody.fire('click', { closest: (selector) => selector === '[data-legacy-ref]' ? { dataset: { legacyRef: 'record-1' } } : null });
  assert.equal(resultsGrid.scrollTop, 384);
  assert.match(detailsBody.innerHTML, /<video .*src="\/api\/integrations\/legacy\/media\/ref\/video"/);
  assert.doesNotMatch(detailsBody.innerHTML, /saveCutBtn|videoToolsBtn|videoOcrExtractBtn|videoSubtitleExtractBtn|data-remote-fullscreen/);
  for (const control of ['currentTimecode', 'playbackRateBackBtn', 'playbackRateForwardBtn', 'audioGraph',
    'customSeekRange', 'groupChannels', 'detailVideoPinBtn']) {
    assert.ok(detailsBody.innerHTML.includes(control), control);
  }
  assert.match(detailsBody.innerHTML, /id="remote-reverseFrameBtn"/);
  assert.match(detailsBody.innerHTML, /id="remote-forwardFrameBtn"/);
  assert.doesNotMatch(detailsBody.innerHTML, /class="player-controls-box control-stickbar"/);
  assert.doesNotMatch(detailsBody.innerHTML, /markInBtn|markOutBtn|goInBtn|goOutBtn|markSummary|clearMarksBtn|customMark(In|Out)Tick|cutsList|cut-box/);
  assert.equal(matchScrollOptions?.block, 'center');
  assert.equal(matchScrollOptions?.behavior, 'smooth');
  assert.match(detailsBody.innerHTML, /unknown-unit/); assert.match(detailsBody.innerHTML, /unknown-date/);
  assert.match(detailsBody.innerHTML, /Özet/);
  assert.match(detailsBody.innerHTML, /ERİNÇ BAŞAR/);
  assert.match(detailsBody.innerHTML, /TEKNİK YÖNETMEN/);
  assert.match(detailsBody.innerHTML, /18/);
  assert.match(detailsBody.innerHTML, /legacy-keywords-section/);
  assert.match(detailsBody.innerHTML, /<summary>Anahtar kelimeler<span>1<\/span><\/summary>/);
  const audioRecord = { ...record, title: 'ATATÜRK SES KAYDI', mime_types: ['WAV-mp3'], media_formats: ['186'],
    previewUrl: '', audioPreviewUrl: '/api/integrations/legacy/media/audio-ref/audio', video_preview_available: false };
  payload.assets = [audioRecord];
  await form.fire('keydown', query, { key: 'Enter' });
  await new Promise(setImmediate);
  workspace.sync({ id: 'legacy', type: 'tedial-legacy-tarsys4', searchFilters: ['all', 'video', 'audio', 'image'] });
  workspace.renderResults();
  await resultsBody.fire('click', { closest: (selector) => selector === '[data-legacy-ref]' ? { dataset: { legacyRef: audioRecord.ref } } : null });
  assert.match(detailsBody.innerHTML, /<audio controls src="\/api\/integrations\/legacy\/media\/audio-ref\/audio"><\/audio>/);
  assert.doesNotMatch(detailsBody.innerHTML, /detail-video-mode/);
  audioRecord.audioPreviewUrl = '';
  workspace.renderDetails();
  assert.match(detailsBody.innerHTML, /Ses önizlemesi mevcut değil\./);
  assert.doesNotMatch(detailsBody.innerHTML, /<audio controls/);
  query.value = 'edited but not submitted';
  await resultsBody.fire('click', { closest: (selector) => selector === '[data-legacy-page]' ? { dataset: { legacyPage: '1' } } : null });
  await new Promise(setImmediate);
  const pageRequest = new URL(requests[2].url, 'http://local');
  assert.equal(pageRequest.searchParams.get('page'), '1');
  assert.equal(pageRequest.searchParams.get('q'), 'İSTANBUL');
  const pageInput = { value: '3', closest: (selector) => selector === '[data-legacy-page-input]' ? pageInput : null };
  await resultsBody.fire('change', pageInput);
  await new Promise(setImmediate);
  assert.equal(new URL(requests[3].url, 'http://local').searchParams.get('page'), '2');
  const pageSizeSelect = { value: '50', closest: (selector) => selector === '[data-legacy-page-size]' ? pageSizeSelect : null };
  await resultsBody.fire('change', pageSizeSelect);
  await new Promise(setImmediate);
  const sizeRequest = new URL(requests[4].url, 'http://local');
  assert.equal(sizeRequest.searchParams.get('page'), '0');
  assert.equal(sizeRequest.searchParams.get('pageSize'), '50');
  languageSelect.value = 'en';
  workspace.sync({ id: 'legacy', type: 'tedial-legacy-tarsys4' }); workspace.renderDetails();
  assert.match(detailsBody.innerHTML, /Select a record/);
  let release;
  pending.current = new Promise((resolve) => { release = resolve; });
  await form.fire('submit');
  workspace.sync(null);
  assert.ok(requests.at(-1).options.signal.aborted);
  release({ ok: true, json: async () => payload });
  await new Promise(setImmediate);
  assert.equal(detailsBody.innerHTML, ''); assert.ok(!classes.has('legacy-tarsys4-mode'));
  await form.fire('submit');
  assert.equal(localSearches, 1);
  console.log('Legacy UI: first-column routing, pagination, metadata escaping, language and stale-request cancellation passed.');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
