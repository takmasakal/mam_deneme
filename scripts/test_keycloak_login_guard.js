const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function runLoginTheme(file, options = {}) {
  let now = 0;
  let submit;
  const navigations = [];
  const alerts = [];
  const url = new URL(options.url || 'https://auth.example.test/?kc_locale=tr');
  const form = {
    action: options.formAction,
    addEventListener(type, handler) {
      if (type === 'submit') submit = handler;
    }
  };
  const window = {
    location: {
      hostname: url.hostname,
      protocol: url.protocol,
      search: url.search,
      href: url.href,
      replace(target) {
        if (options.navigationFails) throw new Error('navigation failed');
        navigations.push(target);
      }
    },
    alert(message) { alerts.push(message); },
    MAM_LOGIN_START_URL: options.startUrl,
    MAM_LOGIN_STALE_MS: options.staleMs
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
    navigations, alerts,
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
  const configured = runLoginTheme(file, { startUrl: target, staleMs: 60_000 });
  assert.equal(configured.submitAt(20_000), false);
  assert.equal(configured.submitAt(120_000), true);
  assert.deepEqual(configured.navigations, [target]);

  const failed = runLoginTheme(file, { startUrl: target, navigationFails: true, staleMs: 60_000 });
  assert.equal(failed.submitAt(120_000), false);

  const expired = runLoginTheme(file, { message: 'Login timed out' });
  assert.equal(expired.submitAt(120_000), false);
  const expiredConfigured = runLoginTheme(file, { message: 'Login timed out', startUrl: target });
  assert.deepEqual(expiredConfigured.navigations, []);
  assert.equal(expiredConfigured.submitAt(1000), true);
  assert.deepEqual(expiredConfigured.navigations, [target]);
  const belgelikUrl = 'https://authbelgelik.trt.net.tr/realms/mam/protocol/openid-connect/auth?client_id=mam-web&kc_locale=tr';
  const belgelikTarget = 'https://belgelik.trt.net.tr/oauth2/start?rd=%2F';
  const live = runLoginTheme(file, { url: belgelikUrl });
  assert.equal(live.submitAt(2 * 60_000), false);
  assert.equal(live.submitAt(26 * 60_000), true);
  assert.deepEqual(live.navigations, [belgelikTarget]);
  assert.match(live.alerts[0], /Giriş yapmak çok uzun sürdü/);
  const expiredLive = runLoginTheme(file, {
    url: 'https://authbelgelik.trt.net.tr/realms/mam/login-actions/authenticate?kc_locale=tr',
    formAction: 'https://authbelgelik.trt.net.tr/realms/mam/login-actions/authenticate?client_id=mam-web',
    message: 'Giriş yapmak çok uzun sürdü. Giriş süreci baştan başlayacak.'
  });
  assert.equal(expiredLive.submitAt(1000), true);
  assert.deepEqual(expiredLive.navigations, [belgelikTarget]);
  assert.equal(expiredLive.alerts.length, 0);
  const english = runLoginTheme(file, { url: belgelikUrl.replace('kc_locale=tr', 'kc_locale=en'), message: 'You took too long to login.' });
  assert.equal(english.submitAt(1000), true);
  const otherClient = runLoginTheme(file, { url: belgelikUrl.replace('mam-web', 'account-console'), message: 'Login timed out' });
  assert.equal(otherClient.submitAt(30 * 60_000), false);
  assert.deepEqual(otherClient.navigations, []);
  const master = runLoginTheme(file, { url: belgelikUrl.replace('/realms/mam/', '/realms/master/'), message: 'Login timed out' });
  assert.equal(master.submitAt(30 * 60_000), false);
  const local = runLoginTheme(file, { url: belgelikUrl.replace('https://authbelgelik.trt.net.tr', 'http://localhost:8081'), message: 'Login timed out' });
  assert.equal(local.submitAt(1000), true);
  assert.deepEqual(local.navigations, ['http://localhost:3000/oauth2/start?rd=%2F']);
  console.log(filename + ': fresh, stale and expired login behavior OK');
}
