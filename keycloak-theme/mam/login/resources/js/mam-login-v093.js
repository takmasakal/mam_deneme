(function () {
  'use strict';

  const COOKIE_NAME = 'mam.login.lang';
  const THEME_COOKIE_NAME = 'belgelik.theme.handoff.v2';
  const THEME_KEY = 'mam.theme';
  const pageLoadedAt = Date.now();

  function normalize(value) {
    const lang = String(value || '').toLowerCase().split('-')[0];
    return lang === 'tr' || lang === 'en' ? lang : '';
  }

  function cookieDomain() {
    const host = String(window.location.hostname || '').toLowerCase();
    return host.endsWith('.trt.net.tr') ? '; Domain=.trt.net.tr' : '';
  }

  function persist(value) {
    const lang = normalize(value);
    if (!lang) return;
    document.cookie = COOKIE_NAME + '=' + encodeURIComponent(lang)
      + '; Path=/; Max-Age=31536000; SameSite=Lax'
      + (window.location.protocol === 'https:' ? '; Secure' : '')
      + cookieDomain();
  }

  function currentLocale() {
    const params = new URLSearchParams(window.location.search);
    return normalize(params.get('kc_locale') || params.get('ui_locales'));
  }

  function cookieLocale() {
    const match = document.cookie.match(new RegExp('(?:^|; )' + COOKIE_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)'));
    return normalize(match ? decodeURIComponent(match[1]) : '');
  }

  function ensureDefaultTurkishLocale() {
    if (currentLocale() || cookieLocale()) return false;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('kc_locale', 'tr');
      window.location.replace(url.toString());
      return true;
    } catch (_error) {
      return false;
    }
  }

  function bind() {
    if (ensureDefaultTurkishLocale()) return;
    moveHeaderIntoLoginCard();
    installNativeLocaleSelect();
    installThemeSelect();
    installThemeShortcut();

    const locale = currentLocale();
    const rememberedLocale = cookieLocale();
    if (locale) persist(locale);
    document.documentElement.lang = locale || rememberedLocale || normalize(document.documentElement.lang) || 'tr';

    document.querySelectorAll('a[href*="kc_locale="], a[href*="ui_locales="], [data-locale]').forEach(function (link) {
      link.addEventListener('click', function () {
        let value = normalize(link.getAttribute('data-locale'));
        if (!value) {
          try {
            const url = new URL(link.href, window.location.href);
            value = normalize(url.searchParams.get('kc_locale') || url.searchParams.get('ui_locales'));
          } catch (_error) {}
        }
        persist(value);
      });
    });

    installFreshLoginGuard();
  }

  function applyTheme(value) {
    const theme = value === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    setThemeStylesheet(theme);
  }

  function storedTheme() {
    const cookieMatch = document.cookie.match(new RegExp('(?:^|; )' + THEME_COOKIE_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)'));
    const cookieTheme = cookieMatch ? decodeURIComponent(cookieMatch[1]) : '';
    try {
      const localTheme = localStorage.getItem(THEME_KEY);
      if (cookieTheme === 'dark' || cookieTheme === 'light') return cookieTheme;
      return localTheme === 'light' ? 'light' : 'dark';
    } catch (_error) {
      return cookieTheme === 'light' ? 'light' : 'dark';
    }
  }

  function setThemeStylesheet(theme) {
    const id = 'mam-login-light-theme';
    const lightStylesheet = document.getElementById(id);
    if (theme !== 'light') {
      if (lightStylesheet) lightStylesheet.remove();
      return;
    }
    if (lightStylesheet) return;

    const darkStylesheet = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
      .find(function (link) { return link.href.indexOf('belgelik-login-v093.css') !== -1; });
    if (!darkStylesheet) return;

    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = darkStylesheet.href.replace('belgelik-login-v093.css', 'belgelik-login-v095-light.css');
    document.head.appendChild(link);
  }

  function setTheme(value) {
    const theme = value === 'dark' ? 'dark' : 'light';
    try { localStorage.setItem(THEME_KEY, theme); } catch (_error) {}
    document.cookie = THEME_COOKIE_NAME + '=' + theme + '; Path=/; Max-Age=31536000; SameSite=Lax'
      + (window.location.protocol === 'https:' ? '; Secure' : '') + cookieDomain();
    applyTheme(theme);
  }

  function styleBrand() {
    const brand = document.getElementById('kc-header-wrapper');
    if (!brand || brand.querySelector('.mam-brand-prefix')) return;
    brand.textContent = '';
    const prefix = document.createElement('span');
    prefix.className = 'mam-brand-prefix';
    prefix.textContent = 'Belge';
    const suffix = document.createElement('span');
    suffix.className = 'mam-brand-suffix';
    suffix.textContent = 'lik';
    brand.appendChild(prefix);
    brand.appendChild(suffix);
  }

  function installThemeSelect() {
    const locale = document.getElementById('kc-locale');
    const card = document.querySelector('.login-pf-page .card-pf') || document.querySelector('.card-pf');
    if (!card || card.querySelector('.mam-theme-control')) return;
    const language = currentLocale() || cookieLocale() || normalize(document.documentElement.lang) || 'tr';
    const themeLabel = language === 'en' ? 'Theme' : 'Tema';
    const control = document.createElement('label');
    control.className = 'mam-theme-control';
    control.setAttribute('aria-label', themeLabel);
    const select = document.createElement('select');
    select.className = 'mam-theme-select';
    select.setAttribute('aria-label', themeLabel);
    const prompt = document.createElement('option');
    prompt.value = '';
    prompt.textContent = themeLabel;
    prompt.selected = true;
    prompt.disabled = true;
    select.appendChild(prompt);
    (language === 'en' ? [['light', 'Light'], ['dark', 'Dark']] : [['light', 'Açık'], ['dark', 'Koyu']]).forEach(function (item) {
      const option = document.createElement('option');
      option.value = item[0];
      option.textContent = item[1];
      select.appendChild(option);
    });
    select.addEventListener('change', function () {
      if (select.value) setTheme(select.value);
      select.value = '';
    });
    control.appendChild(select);
    if (locale && locale.parentNode === card) locale.insertAdjacentElement('afterend', control);
    else card.insertBefore(control, card.firstChild);
    setTheme(storedTheme());
  }

  function installThemeShortcut() {
    document.addEventListener('keydown', function (event) {
      const isThemeKey = event.code === 'KeyT' || String(event.key || '').toLowerCase() === 't';
      if (!isThemeKey || !event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    }, true);
  }

  function localeLabel(value, fallback) {
    const lang = normalize(value);
    if (lang === 'tr') return 'Türkçe';
    if (lang === 'en') return 'English';
    return fallback || value || '';
  }

  function installNativeLocaleSelect() {
    const locale = document.getElementById('kc-locale');
    if (!locale || locale.querySelector('.mam-locale-select')) return;

    const links = Array.from(locale.querySelectorAll('a[href*="kc_locale="], a[href*="ui_locales="]'));
    if (!links.length) return;

    const select = document.createElement('select');
    select.className = 'mam-locale-select';
    select.setAttribute('aria-label', 'Dil seçimi');

    const activeLocale = currentLocale() || cookieLocale() || normalize(document.documentElement.lang) || 'tr';
    links.forEach(function (link) {
      let url;
      let value = normalize(link.getAttribute('data-locale'));
      try {
        url = new URL(link.href, window.location.href);
        value = value || normalize(url.searchParams.get('kc_locale') || url.searchParams.get('ui_locales'));
      } catch (_error) {
        url = null;
      }
      if (!value || select.querySelector('option[value="' + value + '"]')) return;
      const option = document.createElement('option');
      option.value = value;
      option.textContent = localeLabel(value, link.textContent.trim());
      option.dataset.href = url ? url.toString() : link.href;
      if (value === activeLocale) option.selected = true;
      select.appendChild(option);
    });

    if (!select.options.length) return;
    select.addEventListener('change', function () {
      const selected = select.options[select.selectedIndex];
      const target = selected && selected.dataset.href;
      persist(select.value);
      if (target) window.location.href = target;
    });

    locale.classList.add('mam-native-locale');
    locale.insertBefore(select, locale.firstChild);
  }

  function moveHeaderIntoLoginCard() {
    const header = document.getElementById('kc-header');
    const card = document.querySelector('.login-pf-page .card-pf') || document.querySelector('.card-pf');
    if (!header || !card) return;
    if (!card.contains(header)) {
      card.insertBefore(header, card.firstChild);
    }
    moveLocaleToCardTop(card, header);
    card.classList.add('mam-login-card-with-header');
  }

  function moveLocaleToCardTop(card, header) {
    const locale = document.getElementById('kc-locale');
    if (!locale || !card) return;
    if (card.firstChild !== locale) {
      card.insertBefore(locale, header || card.firstChild);
    }
    card.classList.add('mam-login-card-with-locale');
  }

  function freshLoginTarget(form) {
    const configured = String(window.MAM_LOGIN_START_URL || '').trim();
    if (configured) return configured;
    try {
      const loginUrl = new URL(window.location.href);
      const formUrl = form && form.action ? new URL(form.action, loginUrl) : loginUrl;
      const client = loginUrl.searchParams.get('client_id') || formUrl.searchParams.get('client_id');
      if (client !== 'mam-web' || !loginUrl.pathname.startsWith('/realms/mam/')) return '';
      if (loginUrl.hostname === 'authbelgelik.trt.net.tr' && loginUrl.protocol === 'https:') {
        return 'https://belgelik.trt.net.tr/oauth2/start?rd=%2F';
      }
      if (loginUrl.port === '8081' && /^https?:$/.test(loginUrl.protocol)) {
        loginUrl.port = '3000';
        return loginUrl.origin + '/oauth2/start?rd=%2F';
      }
    } catch (_error) {}
    return '';
  }

  function restartFreshLogin(form, warn) {
    const target = freshLoginTarget(form);
    if (!target) return false;
    try {
      if (warn) {
        const lang = normalize(document.documentElement.lang) || 'tr';
        window.alert(lang === 'en'
          ? 'Login took too long. The login process will restart.'
          : 'Giriş yapmak çok uzun sürdü. Giriş süreci baştan başlayacak.');
      }
      window.location.replace(target);
      return true;
    } catch (_error) {
      return false;
    }
  }

  function hasExpiredLoginMessage() {
    const text = String(document.body && document.body.innerText || '');
    const turkish = text.toLocaleLowerCase('tr-TR');
    return turkish.indexOf('giriş yapmak çok uzun sürdü') >= 0
      || turkish.indexOf('giriş süreci baştan başlayacak') >= 0
      || /login.{0,40}(timed out|timeout|too long)|took too long to log\s*in/i.test(text);
  }

  function installFreshLoginGuard() {
    const form = document.getElementById('kc-form-login')
      || document.querySelector('form[action*="/login-actions/"]');
    if (!form) {
      if (hasExpiredLoginMessage()) restartFreshLogin(null, false);
      return;
    }
    form.addEventListener('submit', function (event) {
      const staleMs = Math.max(60 * 1000, Number(window.MAM_LOGIN_STALE_MS) || 25 * 60 * 1000);
      const expired = hasExpiredLoginMessage();
      if (!expired && Date.now() - pageLoadedAt < staleMs) return;
      if (restartFreshLogin(form, !expired)) event.preventDefault();
    }, true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind, { once: true });
  } else {
    bind();
  }
}());

(function showMamLoginVersion() {
  function render() {
    const version = String(window.MAM_LOGIN_VERSION || '').trim();
    if (!version) return;
    const page = document.querySelector('.login-pf-page');
    if (!page || page.querySelector('.mam-login-version')) return;
    const label = document.createElement('div');
    label.className = 'mam-login-version';
    label.textContent = version;
    page.appendChild(label);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', render, { once: true });
  } else {
    render();
  }
})();
