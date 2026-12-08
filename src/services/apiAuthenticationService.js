const crypto = require('node:crypto');

const bearerReasons = new Map([
  ['Token expired', 'bearer_expired_or_missing_exp'],
  ['Token not active yet', 'bearer_not_yet_valid'],
  ['Invalid token issuer', 'bearer_issuer_mismatch'],
  ['Invalid token audience', 'bearer_audience_mismatch'],
  ['Invalid bearer token format', 'bearer_invalid_format'],
  ['Unsupported token algorithm', 'bearer_unsupported_algorithm'],
  ['Missing token key id', 'bearer_missing_key_id'],
  ['OIDC JWKS URL is not configured', 'jwks_not_configured'],
  ['Token signing key not found', 'jwks_key_not_found'],
  ['Invalid bearer token signature', 'bearer_invalid_signature']
]);
const diagnosticPaths = new Set(['/api/me', '/api/assets', '/api/assets/suggest']);

function createApiAuthenticationService({
  getSettings,
  verifyBearer,
  apiTokenUsername = '',
  oauthAuthUrl = 'http://oauth2-proxy:4180/oauth2/auth',
  fetchImpl = fetch,
  logDiagnostic = null
}) {
  function reject(res, status, error) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(status).json({ error });
  }

  function hasOwnAuthentication(req) {
    if (req.method === 'GET' && req.path === '/api/logout-url') return true;
    if (['GET', 'HEAD'].includes(req.method) && /^\/api\/assets\/[^/]+\/office-document$/.test(req.path)) return true;
    return req.method === 'POST' && /^\/api\/assets\/[^/]+\/office-callback$/.test(req.path);
  }

  async function authenticate(req, res, next) {
    if (req.__mamVerifiedAuth) return next();
    delete req.__mamApiTokenUsername;
    // Express routing is case-insensitive by default; the guard must cover the same paths.
    const isUpload = String(req.baseUrl || '').toLowerCase() === '/uploads';
    if (!isUpload && (!req.path.toLowerCase().startsWith('/api/') || hasOwnAuthentication(req))) return next();
    const authorization = String(req.headers?.authorization || '').trim();
    const bearer = /^Bearer\s+(\S+)$/i.exec(authorization)?.[1] || '';
    const apiKey = String(req.headers?.['x-api-token'] || req.headers?.['x-mam-api-token'] || '').trim();
    const cookie = String(req.headers?.cookie || '').trim();
    function deny(status, message, reason) {
      const path = req.path.toLowerCase();
      if (logDiagnostic && req.method === 'GET' && diagnosticPaths.has(path)) {
        logDiagnostic({ event: 'api-auth-diagnostic', path, status, reason,
          authorizationPresent: Boolean(authorization), bearerPresent: Boolean(bearer),
          apiKeyPresent: Boolean(apiKey), cookiePresent: Boolean(cookie) });
      }
      return reject(res, status, message);
    }
    try {
      const settings = await getSettings();
      const opaqueBearer = bearer && !bearer.includes('.') ? bearer : '';
      if (apiKey || opaqueBearer) {
        const given = Buffer.from(apiKey || opaqueBearer);
        const expected = Buffer.from(String(settings.apiToken || ''));
        if (!settings.apiTokenEnabled || !expected.length || expected.length !== given.length
          || !crypto.timingSafeEqual(expected, given)) {
          return deny(401, 'Invalid API token', settings.apiTokenEnabled ? 'api_key_rejected' : 'api_key_disabled');
        }
        if (!apiTokenUsername.trim()) return deny(503, 'API token user is not configured', 'api_key_user_missing');
        req.__mamApiTokenUsername = apiTokenUsername.trim();
        req.__mamVerifiedAuth = { kind: 'api-key' };
        return next();
      }
      if (authorization) {
        if (!bearer || !settings.oidcBearerEnabled) {
          return deny(401, 'Invalid bearer token', bearer ? 'bearer_disabled' : 'authorization_invalid_format');
        }
        let payload;
        try {
          payload = await verifyBearer(bearer, settings);
        } catch (error) {
          return deny(401, 'Invalid or expired bearer token',
            bearerReasons.get(error?.message) || 'bearer_verification_error');
        }
        if (!String(payload?.sub || '').trim()) return deny(401, 'Invalid bearer identity', 'bearer_missing_subject');
        req.__mamVerifiedAuth = { kind: 'oidc', payload };
        return next();
      }

      // Ask the fixed internal proxy to validate the session. Never trust caller identity headers.
      if (!cookie) return deny(401, 'Authentication required', 'credentials_missing');
      let response;
      try {
        response = await fetchImpl(oauthAuthUrl, {
          headers: { cookie }, redirect: 'manual', signal: AbortSignal.timeout(5000)
        });
      } catch (_error) {
        return deny(503, 'Authentication service unavailable', 'session_check_failed');
      }
      if (response.status !== 202) {
        return deny(response.status >= 500 ? 503 : 401, 'Authentication required', 'session_rejected');
      }
      const headers = {};
      for (const suffix of ['user', 'email', 'preferred-username', 'groups']) {
        const name = `x-auth-request-${suffix}`;
        headers[name] = response.headers.get(name) || '';
      }
      if (!headers['x-auth-request-user']) return deny(401, 'Authentication required', 'session_identity_missing');
      req.__mamVerifiedAuth = { kind: 'session', headers };
      return next();
    } catch (_error) {
      return deny(503, 'Authentication service unavailable', 'auth_service_error');
    }
  }

  return { authenticate };
}

module.exports = { createApiAuthenticationService };
