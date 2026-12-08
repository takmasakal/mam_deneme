const assert = require('node:assert/strict');
const { createApiAuthenticationService } = require('../src/services/apiAuthenticationService');
const { createAuthContextService } = require('../src/services/authContextService');
async function run(headers = {}, options = {}, request = {}) {
  const calls = [];
  const settings = { apiTokenEnabled: false, apiToken: 'test-key', oidcBearerEnabled: true, ...options.settings };
  const service = createApiAuthenticationService({
    getSettings: async () => settings,
    apiTokenUsername: options.username ?? 'belgelik-api',
    logDiagnostic: options.logDiagnostic,
    verifyBearer: async (token, actualSettings) => {
      assert.equal(actualSettings, settings);
      if (options.verificationError) throw new Error(options.verificationError);
      if (token !== 'valid.signed.token') throw new Error('invalid signature');
      return options.payload ?? { sub: 'subject', preferred_username: 'member', groups: ['/staff'] };
    },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (options.networkError) throw new Error('unavailable');
      return new Response(null, { status: options.sessionStatus || 401, headers: options.sessionHeaders || {} });
    }
  });
  const req = { path: '/api/assets', method: 'GET', headers, ...request };
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let passed = false;
  await service.authenticate(req, res, () => { passed = true; });
  if (!passed) assert.equal(res.headers['Cache-Control'], 'no-store');
  return { req, res, passed, calls };
}
async function main() {
  for (const apiTokenEnabled of [false, true]) {
    assert.equal((await run({}, { settings: { apiTokenEnabled } })).res.statusCode, 401);
    assert.equal((await run({ 'x-forwarded-user': 'admin', 'x-auth-request-user': 'admin', 'x-forwarded-groups': '/superadmin' }, { settings: { apiTokenEnabled } })).passed, false);
  }
  for (const authorization of ['Bearer bad.signature.token', 'Basic dGVzdA==', 'Bearer', 'Bearer bad-key']) {
    assert.equal((await run({ authorization })).res.statusCode, 401);
  }
  const valid = await run({ authorization: 'Bearer valid.signed.token', 'x-forwarded-user': 'admin', 'x-forwarded-host': 'evil.example' });
  assert.equal(valid.passed, true);
  assert.equal(createAuthContextService().buildUserContextFromRequest(valid.req).username, 'member');
  assert.equal((await run({ authorization: 'Bearer valid.signed.token' }, { payload: {} })).res.statusCode, 401);
  assert.equal((await run({ authorization: 'Bearer valid.signed.token' }, { settings: { oidcBearerEnabled: false } })).res.statusCode, 401);
  for (const headers of [{ 'x-api-token': 'test-key' }, { 'x-mam-api-token': 'test-key' }, { authorization: 'Bearer test-key' }]) {
    assert.equal((await run(headers)).res.statusCode, 401);
    const key = await run(headers, { settings: { apiTokenEnabled: true } });
    assert.equal(key.passed, true);
    assert.equal(createAuthContextService().buildUserContextFromRequest(key.req).username, 'belgelik-api');
    assert.equal((await run(headers, { settings: { apiTokenEnabled: true }, username: '' })).res.statusCode, 503);
  }
  const session = await run({ cookie: 'session=test', 'x-auth-request-user': 'admin' }, {
    sessionStatus: 202, sessionHeaders: { 'x-auth-request-user': 'member' }
  });
  assert.equal(session.passed, true);
  assert.equal(session.calls[0].url, 'http://oauth2-proxy:4180/oauth2/auth');
  assert.deepEqual(session.calls[0].init.headers, { cookie: 'session=test' });
  assert.equal(session.calls[0].init.redirect, 'manual');
  assert.equal(createAuthContextService().buildUserContextFromRequest(session.req).username, 'member');
  for (const status of [200, 302, 401, 403, 500]) assert.equal((await run({ cookie: 'test' }, { sessionStatus: status })).passed, false);
  assert.equal((await run({ cookie: 'test' }, { sessionStatus: 202 })).passed, false);
  assert.equal((await run({ cookie: 'test' }, { networkError: true })).res.statusCode, 503);
  for (const [method, path] of [['GET', '/api/logout-url'], ['GET', '/api/assets/a/office-document'], ['HEAD', '/api/assets/a/office-document'], ['POST', '/api/assets/a/office-callback']]) {
    assert.equal((await run({}, {}, { method, path })).passed, true);
  }
  for (const [method, path] of [['POST', '/api/logout-url'], ['POST', '/api/assets/a/office-document'], ['GET', '/api/assets/a/office-callback'], ['GET', '/api/assets/a/office-config']]) {
    assert.equal((await run({}, {}, { method, path })).res.statusCode, 401);
  }
  assert.equal((await run({}, {}, { path: '/video.mp4', baseUrl: '/uploads' })).res.statusCode, 401);
  assert.equal((await run({}, {}, { path: '/video.mp4', baseUrl: '/Uploads' })).res.statusCode, 401);
  assert.equal((await run({}, {}, { path: '/API/assets' })).res.statusCode, 401);
  assert.equal((await run({ authorization: 'Bearer valid.signed.token' }, {}, { path: '/video.mp4', baseUrl: '/uploads' })).passed, true);
  const diagnostics = [];
  const logDiagnostic = (entry) => diagnostics.push(entry);
  await run({}, { logDiagnostic }, { path: '/api/me' });
  await run({ authorization: 'Bearer sensitive.jwt.value', cookie: 'private-cookie' },
    { logDiagnostic, verificationError: 'Invalid token issuer' });
  await run({ authorization: 'Bearer sensitive.jwt.value' },
    { logDiagnostic, verificationError: 'failure with private-key-or-url' });
  await run({}, { logDiagnostic }, { path: '/api/assets/private-asset-id' });
  await run({ authorization: 'Bearer valid.signed.token' }, { logDiagnostic });
  assert.deepEqual(diagnostics, [
    { event: 'api-auth-diagnostic', path: '/api/me', status: 401, reason: 'credentials_missing',
      authorizationPresent: false, bearerPresent: false, apiKeyPresent: false, cookiePresent: false },
    { event: 'api-auth-diagnostic', path: '/api/assets', status: 401, reason: 'bearer_issuer_mismatch',
      authorizationPresent: true, bearerPresent: true, apiKeyPresent: false, cookiePresent: true },
    { event: 'api-auth-diagnostic', path: '/api/assets', status: 401, reason: 'bearer_verification_error',
      authorizationPresent: true, bearerPresent: true, apiKeyPresent: false, cookiePresent: false }
  ]);
  console.log('API authentication regressions OK');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
