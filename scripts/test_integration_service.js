const assert = require('assert');
const { createIntegrationService } = require('../src/integrations/integrationService');

const rows = [];
let globalEnabled = false;
const pool = {
  async query(sql, params = []) {
    const text = String(sql).replace(/\s+/g, ' ').trim();
    if (text.includes('CREATE TABLE IF NOT EXISTS integration_settings')) return { rows: [] };
    if (text.startsWith('SELECT * FROM integration_settings')) return { rows: [{ enabled: globalEnabled }] };
    if (text.startsWith('UPDATE integration_settings')) { globalEnabled = Boolean(params[0]); return { rows: [{ enabled: globalEnabled, updated_by: params[1] }] }; }
    if (text.startsWith('SELECT * FROM integrations ORDER BY')) return { rows: [...rows] };
    if (text.startsWith('SELECT * FROM integrations WHERE id = $1')) return { rows: rows.filter((row) => row.id === params[0]) };
    if (text.startsWith('INSERT INTO integrations')) {
      const row = { id: params[0], name: params[1], type: params[2], enabled: params[3], config: JSON.parse(params[4]), allowed_users: params[5], allowed_groups: params[6], created_at: params[7], updated_at: params[7], updated_by: params[8] };
      rows.push(row); return { rows: [row] };
    }
    throw new Error(`Unexpected query: ${text}`);
  }
};

(async () => {
  let sequence = 0;
  const service = createIntegrationService({
    pool,
    idFactory: () => `integration-${++sequence}`,
    providers: [{ type: 'sas', async testConnection() { return { connected: false }; } }],
    fallbackProvider: { async testConnection() { return { connected: false, status: 'adapter_required' }; } }
  });
  await service.ensureSchema();
  const created = await service.create({ name: 'SAS Haber', type: 'sas', enabled: true, allowedUsers: ['Editor'], allowedGroups: ['/News'] }, 'admin');
  assert.deepStrictEqual(created.allowedUsers, ['editor']);
  assert.deepStrictEqual(created.allowedGroups, ['/news']);
  assert.deepStrictEqual(await service.listAvailableForUser({ username: 'editor', groups: [] }), [], 'global switch must gate every integration');
  await service.setGlobalEnabled(true, 'admin');
  assert.strictEqual((await service.listAvailableForUser({ username: 'editor', groups: [] })).length, 1, 'direct user grant must allow access');
  assert.strictEqual((await service.listAvailableForUser({ username: 'other', groups: ['/news'] })).length, 1, 'group grant must allow access');
  assert.strictEqual((await service.listAvailableForUser({ username: 'other', groups: [] })).length, 0, 'unlisted principal must be denied');
  const radio = await service.create({ localizedNames: { tr: 'E-Radyo' }, type: 'e-radyo', enabled: false, config: { connectionMode: 'microservice', baseUrl: 'http://e-radio-adapter:8080/', authMode: 'api_key', secretEnv: 'E_RADIO_API_KEY' } }, 'admin');
  assert.strictEqual(radio.localizedNames.tr, 'E-Radyo', 'localized Turkish name must be persisted');
  assert.strictEqual(radio.config.connectionMode, 'microservice', 'microservice connections must be supported');
  assert.strictEqual(radio.config.baseUrl, 'http://e-radio-adapter:8080', 'connection URLs must be normalized');
  assert.strictEqual((await service.testConnection(radio.id)).status, 'adapter_required', 'unknown providers must be saved before an adapter exists');
  console.log('integration service tests passed');
})().catch((error) => { console.error(error); process.exit(1); });
