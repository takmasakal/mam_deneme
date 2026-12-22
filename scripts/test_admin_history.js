const assert = require('node:assert/strict');
const { registerAdminRoutes } = require('../src/routes/admin');

async function test() {
  const writes = [];
  const routes = {};
  const cache = { value: {}, expiresAt: 123 };
  let cleared = 0;
  const app = new Proxy({}, { get: () => (path, handler) => { routes[path] = handler; } });
  registerAdminRoutes(app, {
    assetAccessService: {},
    resolveEffectivePermissions: async req => req.permissions,
    systemHealthCache: cache,
    pool: { query: async (sql, params) => { writes.push(params[0]); return { rows: [] }; } },
    clearRuntimeErrorLogs: () => { cleared++; },
    recordAuditEvent: async (_, event) => writes.push(event.action)
  });
  async function clear(scope, permissions) {
    const res = { code: 200, status(n) { this.code = n; return this; }, json() {} };
    await routes['/api/admin/history/:scope/clear']({ params: { scope }, permissions }, res);
    return res.code;
  }
  const root = { isSuperAdmin: true };
  for (const scope of ['jobs', 'errors']) {
    assert.equal(await clear(scope, { canAccessAdmin: true, isAdmin: true }), 403);
  }
  assert.equal(await clear('audit', root), 400);
  assert.deepEqual(writes, []);
  assert.equal(await clear('jobs', root), 200);
  assert.equal(cleared, 0);
  assert.equal(cache.value, null);
  assert.equal(await clear('errors', root), 200);
  assert.equal(cleared, 1);
  assert.deepEqual(writes, ['history_jobs', 'admin.history.clear', 'history_errors', 'admin.history.clear']);
  console.log('Admin history permissions and clear scopes passed');
}

test().catch(error => { console.error(error); process.exitCode = 1; });
