const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function runLoginTheme(file, options = {}) {
  let now = 0;
  let submit;
  const navigations = [];
  const form = {
    addEventListener(type, handler) {
      if (type === 'submit') submit = handler;
    }
  };
  const window = {
    location: {
      hostname: 'auth.example.test',
      protocol: 'https:',
      search: '?kc_locale=tr',
      href: 'https://auth.example.test/?kc_locale=tr',
      replace(target) {
        if (options.navigationFails) throw new Error('navigation failed');
        navigations.push(target);
      }
    },
    MAM_LOGIN_START_URL: options.startUrl
  };
  const document = {
    readyState: 'complete',
    body: { innerText: options.message || '' },
    cookie: '',
    documentElement: { lang: 'tr', dataset: {} },
    getElementById(id) { return id === 'kc-form-login' ? form : null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    window, document, URL, URLSearchParams, Date: { now: () => now }
  });
  return {
    navigations,
    submitAt(ms) {
      assert.equal(typeof submit, 'function');
      now = ms;
      let prevented = false;
      submit({ preventDefault() { prevented = true; } });
      return prevented;
    }
  };
}

const themeDir = path.join(__dirname, '../keycloak-theme/mam/login/resources/js');
for (const filename of ['mam-login.js', 'mam-login-v093.js']) {
  const file = path.join(themeDir, filename);
  const noTarget = runLoginTheme(file);
  assert.equal(noTarget.submitAt(20_000), false);
  assert.equal(noTarget.submitAt(120_000), false);
  assert.deepEqual(noTarget.navigations, []);

  const target = 'https://app.example.test/oauth2/start?rd=%2F';
  const configured = runLoginTheme(file, { startUrl: target });
  assert.equal(configured.submitAt(20_000), false);
  assert.equal(configured.submitAt(120_000), true);
  assert.deepEqual(configured.navigations, [target]);

  const failed = runLoginTheme(file, { startUrl: target, navigationFails: true });
  assert.equal(failed.submitAt(120_000), false);

  const expired = runLoginTheme(file, { message: 'Login timed out' });
  assert.equal(expired.submitAt(120_000), false);
  const expiredConfigured = runLoginTheme(file, { message: 'Login timed out', startUrl: target });
  assert.deepEqual(expiredConfigured.navigations, [target]);
  console.log(filename + ': fresh, stale and expired login behavior OK');
}
