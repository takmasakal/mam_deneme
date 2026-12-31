const { createHash, randomBytes } = require('node:crypto');
const { buildSearchRequest, FILTERS } = require('./search');
const { parseSearchResponse } = require('./metadata');
const { postSoap, legacyRequest } = require('./soapTransport');
const { mediaServiceBase } = require('./config');

function failure(code, status = 502) {
  return Object.assign(new Error(code), { code, status });
}

function permittedFilters(user) {
  const types = user.allowedAssetTypes;
  return ['video', 'audio', 'image'].filter((type) => !Array.isArray(types) || types.includes(type === 'image' ? 'photo' : type));
}

function assetAllowed(asset, user) {
  return permittedFilters(user).some((type) => asset.media_formats.some((format) => FILTERS[type].includes(Number(format))));
}

function createLegacyRuntime({ credentialStore, sessions, fetchImpl, now = Date.now } = {}) {
  const fetchSoap = fetchImpl || postSoap;
  const fetchMedia = fetchImpl || legacyRequest;
  // References prove that this account obtained the asset through search. They
  // are not bearer credentials: routes must also authorize every media request.
  const references = new Map();
  async function context(integration, user, { forceSession = false } = {}) {
    let credentials;
    try { credentials = await credentialStore.get(integration.id, user.username); }
    catch { throw failure('legacy_credentials_required', 428); }
    let session;
    try { session = await sessions.getSession(integration, user.username, credentials, { force: forceSession }); }
    catch { throw failure('legacy_login_failed'); }
    const binding = createHash('sha256').update(JSON.stringify([
      integration.id, user.username, integration.config, credentials
    ])).digest('hex');
    return { session, binding };
  }

  async function search(integration, user, input) {
    const permitted = permittedFilters(user);
    if (!permitted.length || (input.media !== 'all' && !permitted.includes(input.media))) {
      throw failure('legacy_forbidden', 403);
    }
    // Validate before acquiring a session or sending any upstream request.
    const options = { ...input, repository: integration.config.repository, session: 'validation', allowedMedia: permitted };
    try { buildSearchRequest(options); } catch { throw failure('legacy_invalid_search', 400); }
    if (!integration.config.searchUrl) throw failure('legacy_search_not_configured', 409);
    const { session, binding } = await context(integration, user);
    let result;
    let stage = 'transport';
    try {
      const response = await fetchSoap(integration.config.searchUrl, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { 'Content-Type': 'text/xml; charset=UTF-8', SOAPAction: '"search"' },
        body: buildSearchRequest({ ...options, session })
      });
      if (!response.ok) throw failure('legacy_search_http_failed');
      stage = 'response';
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) throw failure('legacy_search_response_invalid');
        chunks.push(chunk);
      }
      result = parseSearchResponse(Buffer.concat(chunks).toString('utf8'));
      if (result.pagination.page !== input.page || (result.pagination.total && result.pagination.pageSize !== input.pageSize)) {
        throw failure('legacy_search_response_invalid');
      }
    } catch (error) {
      if (['legacy_search_http_failed', 'legacy_search_response_invalid'].includes(error.code)) throw error;
      if (error.message === 'Legacy SOAP Fault.') throw failure('legacy_search_soap_fault');
      throw failure(stage === 'transport' ? 'legacy_search_transport_failed' : 'legacy_search_response_invalid');
    }
    for (const [key, entry] of references) if (entry.expires <= now()) references.delete(key);
    const assets = result.assets.filter((asset) => assetAllowed(asset, user)).map((asset) => {
      const ref = randomBytes(24).toString('hex');
      const hasMedia = /^[A-Za-z0-9_-]{1,128}$/.test(asset.asset_id);
      if (hasMedia) {
        if (references.size >= 5000) references.delete(references.keys().next().value);
        references.set(ref, { binding, asset, expires: now() + 30 * 60 * 1000 });
      }
      const base = '/api/integrations/' + encodeURIComponent(integration.id) + '/media/' + ref;
      return { ...asset, ref, thumbnailUrl: hasMedia ? base + '/thumbnail' : '',
        previewUrl: hasMedia && asset.video_preview_available && permitted.includes('video') ? base + '/video' : '',
        audioPreviewUrl: hasMedia && asset.audio_preview_available && permitted.includes('audio') ? base + '/audio' : '' };
    });
    return { assets, pagination: result.pagination, omittedCount: result.assets.length - assets.length };
  }

  async function media(integration, user, ref, kind, { range, method = 'GET', signal } = {}) {
    if (!['thumbnail', 'video', 'audio'].includes(kind)) throw failure('legacy_media_not_found', 404);
    const entry = references.get(ref);
    if (!entry || entry.expires <= now()) {
      references.delete(ref);
      throw failure('legacy_media_expired', 410);
    }
    let mediaContext = await context(integration, user);
    const { binding } = mediaContext;
    if (entry.binding !== binding || !assetAllowed(entry.asset, user)) throw failure('legacy_forbidden', 403);
    if (kind === 'video' && (!entry.asset.video_preview_available || !permittedFilters(user).includes('video'))) {
      throw failure('legacy_media_not_found', 404);
    }
    if (kind === 'audio' && (!entry.asset.audio_preview_available || !permittedFilters(user).includes('audio'))) {
      throw failure('legacy_audio_preview_not_found', 404);
    }
    if (range && (!/^bytes=(?:\d+-\d*|-\d+)$/.test(range) || range.length > 80)) throw failure('legacy_invalid_range', 400);
    if (!integration.config.mediaBaseUrl) throw failure('legacy_media_not_configured', 409);
    const base = mediaServiceBase(integration.config.mediaBaseUrl);
    const download = integration.config.mediaDownloadUrl ? new URL(integration.config.mediaDownloadUrl) : null;
    const requestMedia = async (session) => {
      let url = new URL((kind === 'thumbnail' ? 'KeyframeService/' : 'InstanceService/') +
        encodeURIComponent(session) + '/' + encodeURIComponent(entry.asset.asset_id) +
        (kind === 'video' ? '/114' : kind === 'audio' ? '/186' : '/0'), base);
      try {
        for (let redirects = 0; redirects <= 3; redirects++) {
          // No redirect to a different origin, credentials, or arbitrary service.
          const sameArchiveHost = url.hostname.toLowerCase() === base.hostname.toLowerCase()
            && ['http:', 'https:'].includes(url.protocol);
          if (url.username || url.password || url.hash || (redirects
            ? !((sameArchiveHost || url.origin === download?.origin) && url.pathname.startsWith('/download/'))
            : url.origin !== base.origin)) throw failure('legacy_media_redirect_blocked');
          const response = await fetchMedia(url, {
            method, redirect: 'manual', signal,
            headers: { ...(range && kind !== 'thumbnail' ? { Range: range } : {}), 'Accept-Encoding': 'identity' }
          });
          if ([301, 302, 303, 307, 308].includes(response.status)) {
            const location = response.headers.get('location');
            await response.body?.cancel();
            if (!location || redirects === 3) throw failure('legacy_media_redirect_blocked');
            url = new URL(location, url);
            continue;
          }
          if (response.status === 404) {
            await response.body?.cancel();
            return new Response(null, { status: 404 });
          }
          if (response.status === 401 || response.status === 403) {
            await response.body?.cancel();
            return new Response(null, { status: response.status });
          }
          const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
          if (response.status !== 416 && (![200, 206].includes(response.status) ||
              (kind === 'thumbnail' && !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime)))) {
            await response.body?.cancel();
            throw failure('legacy_media_failed');
          }
          return response;
        }
      } catch (error) {
        if (error.code?.startsWith('legacy_')) throw error;
        throw failure('legacy_media_failed');
      }
      throw failure('legacy_media_redirect_blocked');
    };
    let response = await requestMedia(mediaContext.session);
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      mediaContext = await context(integration, user, { forceSession: true });
      if (mediaContext.binding !== binding) throw failure('legacy_forbidden', 403);
      response = await requestMedia(mediaContext.session);
    }
    return response;
  }
  return { search, media };
}
module.exports = { createLegacyRuntime, permittedFilters };
