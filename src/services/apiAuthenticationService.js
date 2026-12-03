const crypto = require('node:crypto');

function createApiAuthenticationService({
  getSettings,
  verifyBearer,
  apiTokenUsername = '',
  oauthAuthUrl = 'http://oauth2-proxy:4180/oauth2/auth',
  fetchImpl = fetch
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
    try {
      const settings = await getSettings();
      const authorization = String(req.headers?.authorization || '').trim();
      const match = /^Bearer\s+(\S+)$/i.exec(authorization);
      const bearer = match?.[1] || '';
      const apiKey = String(req.headers?.['x-api-token'] || req.headers?.['x-mam-api-token'] || '').trim();
      const opaqueBearer = bearer && !bearer.includes('.') ? bearer : '';
      if (apiKey || opaqueBearer) {
        const given = Buffer.from(apiKey || opaqueBearer);
        const expected = Buffer.from(String(settings.apiToken || ''));
        if (!settings.apiTokenEnabled || !expected.length || expected.length !== given.length
          || !crypto.timingSafeEqual(expected, given)) {
          return reject(res, 401, 'Invalid API token');
        }
        if (!apiTokenUsername.trim()) return reject(res, 503, 'API token user is not configured');
        req.__mamApiTokenUsername = apiTokenUsername.trim();
        req.__mamVerifiedAuth = { kind: 'api-key' };
        return next();
      }
      if (authorization) {
        if (!bearer || !settings.oidcBearerEnabled) return reject(res, 401, 'Invalid bearer token');
        let payload;
        try {
          payload = await verifyBearer(bearer, settings);
        } catch (_error) {
          return reject(res, 401, 'Invalid or expired bearer token');
        }
        if (!String(payload?.sub || '').trim()) return reject(res, 401, 'Invalid bearer identity');
        req.__mamVerifiedAuth = { kind: 'oidc', payload };
        return next();
      }

      // Ask the fixed internal proxy to validate the session. Never trust caller identity headers.
      const cookie = String(req.headers?.cookie || '').trim();
      if (!cookie) return reject(res, 401, 'Authentication required');
      let response;
      try {
        response = await fetchImpl(oauthAuthUrl, {
          headers: { cookie }, redirect: 'manual', signal: AbortSignal.timeout(5000)
        });
      } catch (_error) {
        return reject(res, 503, 'Authentication service unavailable');
      }
      if (response.status !== 202) {
        return reject(res, response.status >= 500 ? 503 : 401, 'Authentication required');
      }
      const headers = {};
      for (const suffix of ['user', 'email', 'preferred-username', 'groups']) {
        const name = `x-auth-request-${suffix}`;
        headers[name] = response.headers.get(name) || '';
      }
      if (!headers['x-auth-request-user']) return reject(res, 401, 'Authentication required');
      req.__mamVerifiedAuth = { kind: 'session', headers };
      return next();
    } catch (_error) {
      return reject(res, 503, 'Authentication service unavailable');
    }
  }

  return { authenticate };
}

module.exports = { createApiAuthenticationService };
