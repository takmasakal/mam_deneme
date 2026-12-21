const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const template = fs.readFileSync(path.join(__dirname, '../deploy/oauth2-proxy-templates/error.html'), 'utf8');
const script = template.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>/)[1];

function renderRetry(options = {}) {
  const fields = {
    ProxyPrefix: '/oauth2', StatusCode: 403,
    Message: 'Login Failed: Unable to find a valid CSRF token. Please try again.',
    Redirect: '/', ...options.fields
  };
  const rendered = script.replace(/\{\{\.(\w+)\}\}/g, (_, key) => JSON.stringify(fields[key]));
  const classes = new Set();
  const navigations = [];
  const store = new Map(options.previous ? [['mam_oauth_csrf_retry_at', String(options.previous)]] : []);
  const now = 120000;
  const document = { title: '403 Forbidden', documentElement: { classList: {
    add: (value) => classes.add(value), remove: (value) => classes.delete(value)
  } } };
  vm.runInNewContext(rendered, {
    document, URL, Date: { now: () => now },
    sessionStorage: {
      getItem(key) { if (options.storageFails) throw Error('storage blocked'); return store.get(key); },
      setItem(key, value) { store.set(key, value); }
    },
    window: { location: { origin: 'https://belgelik.trt.net.tr', pathname: options.pathname || '/oauth2/callback',
      replace(target) { if (options.navigationFails) throw Error('navigation failed'); navigations.push(target); } } }
  });
  return { classes, navigations, store };
}

const retry = renderRetry();
assert.deepEqual(retry.navigations, ['/oauth2/start?rd=%2F']);
assert(retry.classes.has('oauth-csrf-retrying'));
assert.equal(retry.store.get('mam_oauth_csrf_retry_at'), '120000');
assert.match(template, /\.oauth-csrf-retrying \.error-box, \.oauth-csrf-retrying footer \{ display: none; \}/);

for (const options of [
  { previous: 100000 }, { pathname: '/api/assets' }, { fields: { StatusCode: 500 } },
  { fields: { Message: 'Permission denied' } }, { storageFails: true }, { navigationFails: true }
]) {
  const result = renderRetry(options);
  assert.deepEqual(result.navigations, []);
  assert(!result.classes.has('oauth-csrf-retrying'));
}
assert.deepEqual(renderRetry({ fields: { Redirect: '/?view=video-tools' } }).navigations,
  ['/oauth2/start?rd=%2F%3Fview%3Dvideo-tools']);
for (const redirect of ['https://example.org/', '//example.org/', '/oauth2/callback?code=secret']) {
  assert.deepEqual(renderRetry({ fields: { Redirect: redirect } }).navigations, ['/oauth2/start?rd=%2F']);
}
console.log('CSRF callback recovery and genuine error visibility checks passed');
