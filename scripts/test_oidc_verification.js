const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the server's actual verifier without starting databases or background jobs.
const source = fs.readFileSync(path.join(__dirname, '../src/server.js'), 'utf8');
const names = ['trimTrailingSlashes', 'buildRealmIssuerUrl', 'buildRealmJwksUrl', 'getPreferredOidcJwksUrls',
  'decodeJwtPart', 'decodeJwt', 'getOidcJwks', 'verifyJwtSignatureWithJwk', 'validateJwtClaims', 'verifyOidcBearerToken'];
const functions = names.map((name) => {
  const match = source.match(new RegExp('(?:async )?function ' + name + '\\([^]*?\\n\\}'));
  assert.ok(match, name);
  return match[0];
}).join('\n');
const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256' };
const urls = [];
const context = vm.createContext({
  crypto, Buffer, AbortSignal, KEYCLOAK_REALM: 'mam',
  KEYCLOAK_INTERNAL_URL: 'http://keycloak:8080', KEYCLOAK_PUBLIC_URL: 'https://auth.example.test',
  oidcJwksCache: new Map(), OIDC_JWKS_CACHE_TTL_MS: 300000,
  fetch: async (url, init) => {
    urls.push(url);
    assert.equal(init.redirect, 'error');
    return { ok: true, json: async () => ({ keys: [jwk] }) };
  }
});
vm.runInContext(functions, context);
const settings = { oidcIssuerUrl: 'https://auth.example.test/realms/mam', oidcAudience: 'mam-web' };
const claims = { sub: 'member', iss: settings.oidcIssuerUrl, aud: 'mam-web', exp: Math.floor(Date.now() / 1000) + 300 };
function sign(payload, key = pair.privateKey, alg = 'RS256') {
  const signed = [ { alg, kid: 'test-key' }, payload ].map((v) => Buffer.from(JSON.stringify(v)).toString('base64url')).join('.');
  return signed + '.' + crypto.sign('RSA-SHA256', Buffer.from(signed), key).toString('base64url');
}
async function main() {
  assert.equal((await context.verifyOidcBearerToken(sign(claims), settings)).sub, 'member');
  for (const delta of [
    { exp: 1 }, { exp: undefined }, { exp: '9999999999' },
    { iss: 'https://evil.example/realms/mam' }, { iss: '' },
    { aud: 'other-client' }, { nbf: Math.floor(Date.now() / 1000) + 1000 }
  ]) await assert.rejects(() => context.verifyOidcBearerToken(sign({ ...claims, ...delta }), settings));
  const attacker = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  await assert.rejects(() => context.verifyOidcBearerToken(sign(claims, attacker.privateKey), settings));
  await assert.rejects(() => context.verifyOidcBearerToken(sign(claims, pair.privateKey, 'none'), settings));
  assert.ok(urls.every((url) => url === 'http://keycloak:8080/realms/mam/protocol/openid-connect/certs'));
  assert.ok(!source.includes('getRequestDerivedOidcSettings'));
  assert.ok(source.includes('app.use(apiAuthenticationService.authenticate)'));
  assert.ok(source.indexOf("app.use('/uploads', (req") < source.indexOf("app.use('/uploads', secureUploadAssetAccess)"));
  console.log('OIDC signature, expiry, issuer and audience regressions OK');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
