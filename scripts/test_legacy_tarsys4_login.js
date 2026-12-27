const assert = require('node:assert/strict');
const { createLegacySessionManager, buildLoginRequest } = require('../src/integrations/providers/legacyTarsys4/session');
const { parseLoginResponse } = require('../src/integrations/providers/legacyTarsys4/metadata');
const { createIntegrationCredentialStore } = require('../src/integrations/credentialStore');

// Synthetic WSDL-shaped response, not evidence of a successful live login.
const token = '12345678-1234-1234-1234-123456789abc';
const response = `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>
  <t:loginResponse xmlns:t="http://www.tedial.com/iTarsys4/"><t:session>${token}</t:session></t:loginResponse>
  </s:Body></s:Envelope>`;
async function run() {
  assert.equal(parseLoginResponse(response), token);
  assert.match(buildLoginRequest('test&user', '<password>'), /test&amp;user/);
  assert.match(buildLoginRequest('test&user', '<password>'), /&lt;password&gt;/);
  assert.throws(() => parseLoginResponse(response.replace(token, 'not-a-uuid')));
  let calls = 0;
  const sessions = createLegacySessionManager({ fetchImpl: async (url, options) => {
    calls++;
    assert.equal(url, 'http://example.test/AuthService');
    assert.equal(options.headers.SOAPAction, '"login"');
    assert.equal(options.redirect, 'error');
    return new Response(response);
  } });
  const integration = { id: 'legacy', config: { authUrl: 'http://example.test/AuthService' } };
  const credentials = { username: 'tedial', password: 'test-password' };
  assert.deepEqual(await Promise.all([
    sessions.getSession(integration, 'editor', credentials),
    sessions.getSession(integration, 'editor', credentials)
  ]), [token, token]);
  assert.equal(calls, 1);
  await sessions.getSession(integration, 'other', credentials);
  assert.equal(calls, 2);
  await sessions.getSession(integration, 'editor', { ...credentials, password: 'changed' });
  assert.equal(calls, 3);
  const previousKey = process.env.S3_SHARE_CREDENTIALS_KEY;
  process.env.S3_SHARE_CREDENTIALS_KEY = '01'.repeat(32);
  let encrypted;
  const store = createIntegrationCredentialStore({ pool: { query: async (sql, values) => {
    assert.equal(values[0], 'legacy');
    assert.equal(values[1], 'editor');
    if (sql.startsWith('INSERT')) encrypted = values[2];
    return { rows: encrypted ? [{ encrypted_credentials: encrypted }] : [] };
  } } });
  try {
    await store.save('legacy', 'editor', credentials);
    assert.ok(!encrypted.includes('test-password'));
    assert.deepEqual(await store.get('legacy', 'editor'), credentials);
  } finally {
    if (previousKey === undefined) delete process.env.S3_SHARE_CREDENTIALS_KEY;
    else process.env.S3_SHARE_CREDENTIALS_KEY = previousKey;
  }
  const failing = createLegacySessionManager({ fetchImpl: async () => { throw new Error('http://host/session-secret'); } });
  await assert.rejects(failing.getSession(integration, 'editor', credentials), (error) => !error.message.includes('session-secret'));
  console.log('Legacy login, scoped session and encrypted credential tests passed.');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
