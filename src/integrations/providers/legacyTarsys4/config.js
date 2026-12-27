function mediaServiceBase(value) {
  const url = new URL(value);
  url.pathname = url.pathname.replace(/\/(?:InstanceService|KeyframeService)\/?$/i, '/');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

function normalizeLegacyConfig(input = {}) {
  const endpoint = (value) => {
    const text = String(value || '').trim();
    if (!text) return '';
    let url;
    try { url = new URL(text); } catch { throw new Error('Invalid Legacy service URL.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error('Legacy service URL must use HTTP(S) without credentials, query or fragment.');
    }
    return url.toString().replace(/\/$/, '');
  };
  const repository = String(input.repository || 'TRT1').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(repository)) throw new Error('Invalid Legacy repository.');
  const accountMode = input.accountMode || 'undecided';
  if (!['undecided', 'shared', 'per_user'].includes(accountMode)) throw new Error('Invalid Legacy account mode.');
  const mediaBaseUrl = endpoint(input.mediaBaseUrl);
  const mediaDownloadUrl = endpoint(input.mediaDownloadUrl);
  if (mediaDownloadUrl && new URL(mediaDownloadUrl).pathname !== '/download') {
    throw new Error('Legacy download URL must end with /download/.');
  }
  return {
    repository,
    accountMode,
    authUrl: endpoint(input.authUrl),
    searchUrl: endpoint(input.searchUrl),
    mediaBaseUrl: mediaBaseUrl ? mediaServiceBase(mediaBaseUrl).toString().replace(/\/$/, '') : '',
    mediaDownloadUrl
  };
}
module.exports = { normalizeLegacyConfig, mediaServiceBase };
