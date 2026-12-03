const assert = require('node:assert/strict');
const { registerOfficeRoutes } = require('../src/routes/office');

async function runCase({ visible = true, editable = false, downloadable = true, locked = false }) {
  const routes = new Map();
  const queries = [];
  let indexed = false;
  let lockChecked = false;
  const row = { id: 'asset-1', file_name: 'sample.docx', mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  const context = { username: 'reader' };
  registerOfficeRoutes({
    get() {},
    post(route, handler) { routes.set(route, handler); }
  }, {
    pool: {
      async query(sql, params) {
        queries.push(sql);
        if (sql.includes('FROM assets WHERE')) return { rows: [row] };
        if (sql.includes('SELECT * FROM asset_versions')) {
          assert.deepEqual(params, ['asset-1', 'version-1']);
          return { rows: [{
            version_id: 'version-1',
            snapshot_media_url: '/uploads/sample.docx',
            // Only existence is checked; no real media or database is modified.
            snapshot_source_path: __filename,
            snapshot_file_name: 'sample.docx'
          }] };
        }
        if (sql.includes('COUNT(*)')) return { rows: [{ c: 1 }] };
        return { rows: [] };
      }
    },
    assetAccessService: {
      resolveAccessContext: async () => context,
      canViewAsset: () => visible,
      canDownloadAsset: () => downloadable,
      canEditAssetOffice(asset, access) {
        assert.equal(asset, row);
        assert.equal(access, context);
        return editable;
      }
    },
    assetEditLockService: {
      async assertWritable() { lockChecked = true; return { ok: !locked, status: 423 }; },
      sendLocked(res) { return res.status(423).json({ error: 'Locked' }); }
    },
    isOfficeDocumentCandidate: () => true,
    indexAssetToElastic: async () => { indexed = true; },
    mapAssetRow: (asset) => asset
  });
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  await routes.get('/api/assets/:id/office-restore')({
    params: { id: 'asset-1' }, body: { versionId: 'version-1' },
    userPermissions: context
  }, res);
  return { res, queries, indexed, lockChecked };
}

async function main() {
  for (const downloadable of [true, false]) {
    const result = await runCase({ editable: false, downloadable });
    assert.equal(result.res.statusCode, 403, 'Download permission must not authorize restore');
    assert.equal(result.queries.length, 1, 'Denied users must not read snapshots or write data');
    assert.equal(result.lockChecked, false);
    assert.equal(result.indexed, false);
  }
  const hidden = await runCase({ visible: false, editable: true });
  assert.equal(hidden.res.statusCode, 404);
  assert.equal(hidden.queries.length, 1);
  const locked = await runCase({ editable: true, locked: true });
  assert.equal(locked.res.statusCode, 423);
  assert.equal(locked.queries.length, 1);
  for (const downloadable of [true, false]) {
    const allowed = await runCase({ editable: true, downloadable });
    assert.equal(allowed.res.statusCode, 200);
    assert.equal(allowed.res.body.restored, true);
    assert.equal(allowed.lockChecked, true);
    assert.equal(allowed.indexed, true);
    assert(allowed.queries.some((sql) => sql.includes('UPDATE assets')));
    assert(allowed.queries.includes('COMMIT'));
  }
  console.log('Office restore permission tests passed');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
