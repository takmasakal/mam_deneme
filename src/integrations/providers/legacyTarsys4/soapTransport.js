const http = require('node:http');
const https = require('node:https');
const { Readable } = require('node:stream');

// Legacy GSEService does not reliably interoperate with the shared fetch
// connection pool. SOAP uses a fresh HTTP/1.1 connection and explicit UTF-8
// byte length. Redirects are never followed; TLS verification stays enabled.
function legacyRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
      reject(new Error('Invalid SOAP endpoint.'));
      return;
    }
    const method = options.method || 'GET';
    if (!['GET', 'HEAD', 'POST'].includes(method)) { reject(new Error('Unsupported Legacy method.')); return; }
    const body = method === 'POST' ? Buffer.from(String(options.body || ''), 'utf8') : null;
    const transport = target.protocol === 'https:' ? https : http;
    const request = transport.request(target, {
      method, agent: false, signal: options.signal,
      headers: { ...options.headers, Connection: 'close', 'Accept-Encoding': 'identity', ...(body ? { 'Content-Length': body.length } : {}) }
    }, (incoming) => {
      try {
        const headers = new Headers();
        for (const [key, value] of Object.entries(incoming.headers)) {
          if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
        }
        const empty = method === 'HEAD' || [204, 205, 304].includes(incoming.statusCode);
        if (empty) incoming.resume();
        resolve(new Response(empty ? null : Readable.toWeb(incoming), { status: incoming.statusCode, headers }));
      } catch (error) { incoming.destroy(); reject(error); }
    });
    request.once('error', reject);
    request.end(body);
  });
}
function postSoap(url, options = {}) { return legacyRequest(url, { ...options, method: 'POST' }); }
module.exports = { postSoap, legacyRequest };
