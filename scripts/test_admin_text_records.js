const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
const selection = require('../src/services/subtitleSelectionService');

function route(method, name, context) {
  const start = source.indexOf(`app.${method}('${name}', async`);
  assert.notEqual(start, -1);
  const end = source.indexOf('\n});', start);
  let handler;
  vm.runInNewContext(source.slice(start, end + 4), {
    ...context,
    app: { [method](_url, callback) { handler = callback; } }
  });
  return handler;
}

function harness(row, options = {}) {
  const statements = [];
  let dc = row.dc_metadata;
  const files = new Set(options.files || []);
  const context = {
    ...selection,
    requireTextAdminRequest: async () => ({}),
    canTextAdminViewAsset: () => !options.denied,
    pool: {
      async query(sql, args) {
        statements.push({ sql, args });
        if (sql.startsWith('SELECT * FROM assets')) return { rowCount: 1, rows: [{ ...row, dc_metadata: dc }] };
        if (sql.includes('FROM asset_versions')) return { rows: [{ version_id: 'v1' }] };
        if (sql.startsWith('UPDATE assets')) {
          dc = JSON.parse(args[1]);
          return { rows: [{ ...row, dc_metadata: dc }] };
        }
        return { rows: [] };
      }
    },
    fs: { existsSync: file => files.has(file) },
    resolveSubtitleFilePath: url => url,
    cleanupAssetFiles(paths) {
      if (options.diskError) return { removed: [], failed: [{ message: 'denied' }] };
      return { removed: paths.filter(file => files.delete(file)), failed: [] };
    },
    console: { error() {} },
    normalizeSubtitleLang: value => value,
    sanitizeSubtitleItems: items => Array.isArray(items) ? items : [],
    getSubtitleItemsFromDc: value => value.subtitleItems,
    getOcrKind: item => item.ocrKind,
    getOcrItemsForKind: (value, kind) => [...value[kind + 'OcrItems']],
    getOcrItemsFromDc: value => [...value.videoOcrItems, ...value.photoOcrItems],
    applyOcrKindToDc(value, kind, items, activeUrl) {
      return { ...value, [kind + 'OcrItems']: items, [kind + 'OcrUrl']: activeUrl };
    },
    syncSubtitleCueIndexForAssetRow: async () => {}
  };
  return { context, statements, files, dc: () => dc };
}

async function call(handler, body) {
  const result = { status: 200 };
  await handler({ body }, {
    status(code) { result.status = code; return this; },
    json(payload) { result.payload = payload; return this; }
  });
  return result;
}

(async () => {
  const ocr = {
    id: 'asset',
    dc_metadata: {
      videoOcrItems: [{ id: 'a', ocrKind: 'video', ocrUrl: '/a' }, { id: 'b', ocrKind: 'video', ocrUrl: '/b' }],
      photoOcrItems: [], videoOcrUrl: '/a', photoOcrUrl: '/photo'
    }
  };
  const h = harness(ocr, { files: ['/a', '/b'] });
  const patchOcr = route('patch', '/api/admin/ocr-records', h.context);
  assert.equal((await call(patchOcr, { assetId: 'asset', itemId: 'b', ocrLabel: 'New' })).status, 200);
  assert.equal(h.dc().videoOcrUrl, '/a');
  assert.equal((await call(patchOcr, { assetId: 'asset', itemId: 'b', ocrLabel: 'New', setActive: true })).status, 200);
  assert.equal(h.dc().videoOcrUrl, '/a');
  assert.equal(h.dc().photoOcrUrl, '/photo');
  assert.equal(h.dc().videoOcrItems[1].ocrLabel, 'New');

  const subtitles = {
    id: 'asset',
    dc_metadata: {
      subtitleItems: [{ id: 's1', subtitleUrl: '/s1', subtitleLang: 'en' }, { id: 's2', subtitleUrl: '/s2', subtitleLang: 'en' }],
      subtitleUrl: '/s1', subtitleLang: 'en', subtitleDefaultsByVersion: { v1: { en: '/s1' } }
    }
  };
  const del = harness(subtitles, { files: ['/s1', '/s2'] });
  const activation = harness(subtitles);
  assert.equal((await call(route('patch', '/api/admin/subtitle-records', activation.context), {
    assetId: 'asset', itemId: 's2', subtitleLabel: 'New subtitle', subtitleLang: 'en', setActive: true
  })).status, 200);
  assert.equal(activation.dc().subtitleUrl, '/s2');
  assert.equal(activation.dc().subtitleDefaultsByVersion.v1.en, '/s2');
  const deleteSubtitle = route('delete', '/api/admin/subtitle-records', del.context);
  const result = await call(deleteSubtitle, { assetId: 'asset', itemId: 's1', deleteFile: false });
  assert.equal(result.status, 200);
  assert.equal(result.payload.removedFile, true);
  assert.equal(del.files.has('/s1'), false);
  assert.equal(del.files.has('/s2'), true);
  assert.equal(del.dc().subtitleUrl, '/s2');
  assert.equal(del.dc().subtitleDefaultsByVersion.v1.en, '/s2');
  assert(del.statements.some(({ sql }) => sql.startsWith('DELETE FROM asset_subtitle_cues')));
  assert(del.statements.some(({ sql }) => sql.startsWith('DELETE FROM subtitle_tracks')));

  const failure = harness(subtitles, { files: ['/s1', '/s2'], diskError: true });
  assert.equal((await call(route('delete', '/api/admin/subtitle-records', failure.context), { assetId: 'asset', itemId: 's1' })).status, 500);
  assert.equal(failure.dc().subtitleItems.length, 2);
  assert(failure.files.has('/s1'));
  const denied = harness(subtitles, { files: ['/s1'], denied: true });
  assert.equal((await call(route('delete', '/api/admin/subtitle-records', denied.context), { assetId: 'asset', itemId: 's1' })).status, 404);
  assert(denied.files.has('/s1'));
  const rows = { ocr: { innerHTML: '' }, subtitle: { innerHTML: '' } };
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/admin-records.js'), 'utf8'), { window, URLSearchParams });
  const i18n = require('../public/i18n.json');
  const module = window.createAdminRecordsModule({
    ocrRecordsRows: rows.ocr,
    subtitleRecordsRows: rows.subtitle,
    escapeHtml: String,
    t: key => i18n.tr[key] || key,
    api: async url => ({
      records: url.includes('ocr-records')
        ? [{ assetId: 'asset', itemId: 'a', ocrLabel: 'OCR' }]
        : [{ assetId: 'asset', itemId: 's1', subtitleLabel: 'Subtitle' }]
    })
  });
  await module.loadOcrRecords();
  await module.loadSubtitleRecords();
  const buttons = html => Array.from(html.matchAll(/<button[^>]*class="([^"]+)"[^>]*>/g), match => match[1]);
  assert.deepEqual(buttons(rows.ocr.innerHTML), ['ocr-content-btn', 'ocr-save-btn', 'ocr-delete-btn']);
  assert.deepEqual(buttons(rows.subtitle.innerHTML), ['subtitle-content-btn', 'subtitle-save-btn', 'subtitle-set-active-btn', 'subtitle-delete-btn']);
  assert.match(rows.subtitle.innerHTML, /class="subtitle-delete-btn">Sil<\/button>/);
  console.log('Admin record buttons, OCR save and subtitle activation/deletion tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
