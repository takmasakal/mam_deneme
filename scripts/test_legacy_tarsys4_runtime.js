const assert = require('node:assert/strict');
const express = require('express');
const { createLegacyRuntime } = require('../src/integrations/providers/legacyTarsys4/runtime');
const { createIntegrationService } = require('../src/integrations/integrationService');
const { createLegacyTarsys4Provider } = require('../src/integrations/providers/legacyTarsys4');
const { registerIntegrationRoutes } = require('../src/integrations/routes');

// Entirely synthetic upstream: this test does not contact Tedial.
const session = '12345678-1234-1234-1234-123456789abc';
const roleRows = Array.from({ length: 18 }, (_, index) => `<V_ROL><ID>${index + 1}</ID><V_ROL_FIRST>${index === 0 ? 'ERİNÇ' : 'KİŞİ' + index}</V_ROL_FIRST><V_ROL_LAST>${index === 0 ? 'BAŞAR' : 'SOYAD' + index}</V_ROL_LAST><V_ROLE_TYPE>${index === 0 ? 'TEKNİK YÖNETMEN' : 'GÖREV' + index}</V_ROLE_TYPE></V_ROL>`).join('');
const envelope = (format = '114', page = 0, mime = 'video/mp4') => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>
<t:searchResponse xmlns:t="http://www.tedial.com/iTarsys4/"><t:result><![CDATA[<searchResults><searchResult>
<ID_SEARCH>private-search-id</ID_SEARCH><TOTAL_MATCHING>42</TOTAL_MATCHING><PAGE_NUMBER>${page}</PAGE_NUMBER><PAGE_SIZE>20</PAGE_SIZE>
<RESULTS><DOC><H0><JT><ASSET><OBJECTID>asset-1</OBJECTID></ASSET><V_INF><V_TITLE>İSTANBUL &amp; TÜRKİYE</V_TITLE></V_INF>
<V_ROLE><V_ROL_S>${roleRows}</V_ROL_S></V_ROLE>
<VERSION_S><VERSION><INSTANCE_S><INSTANCE><MEDIAFORMAT>${format}</MEDIAFORMAT><MIMETYPE>${mime}</MIMETYPE></INSTANCE></INSTANCE_S></VERSION></VERSION_S>
</JT></H0></DOC></RESULTS></searchResult></searchResults>]]></t:result></t:searchResponse></s:Body></s:Envelope>`;

async function run() {
  let clock = 0;
  let password = 'password-fixture';
  let mode = 'normal';
  let format = '114';
  let mime = 'video/mp4';
  let soapCalls = 0;
  let latestBody = '';
  let rangeSeen;
  const refreshedSession = '87654321-4321-4321-4321-cba987654321';
  const credentialStore = {
    get: async (_id, principal) => ({ username: principal + '-tedial', password }),
    save: async (_id, _principal, input) => { password = input.password; }
  };
  const integration = { id: 'legacy', type: 'tedial-legacy-tarsys4', enabled: true,
    config: { authUrl: 'http://fixture.test/AuthService', searchUrl: 'http://fixture.test/GSEService',
      mediaBaseUrl: 'http://fixture.test', repository: 'TRT1' } };
  const user = { username: 'editor', groups: ['/allowed'], allowedAssetTypes: ['video', 'audio', 'photo'] };
  const input = { term: 'İSTANBUL', media: 'all', page: 0, pageSize: 20 };
  const runtime = createLegacyRuntime({ credentialStore, sessions: { getSession: async (_integration, _user, _credentials, options) => options?.force ? refreshedSession : session }, now: () => clock,
    fetchImpl: async (url, options) => {
      const parsed = new URL(url);
      assert.equal(parsed.origin, 'http://fixture.test');
      if (parsed.pathname === '/GSEService') {
        soapCalls++; latestBody = options.body;
        assert.equal(options.redirect, 'error');
        assert.equal(options.headers.SOAPAction, '"search"');
        if (mode === 'network') throw new Error('private-session-and-endpoint');
        if (mode === 'http') return new Response('private-upstream-error', { status: 503 });
        if (mode === 'soapfault') return new Response('<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultstring>private-session</faultstring></s:Fault></s:Body></s:Envelope>');
        if (mode === 'fault') return new Response('<bad>private-password</bad>');
        const page = Number(options.body.match(/ PAGE (\d+)/)[1]);
        return new Response(envelope(format, mode === 'wrongpage' ? 9 : page, mime));
      }
      rangeSeen = options.headers.Range;
      if (mode === 'expired-session' && parsed.pathname.includes('/' + session + '/')) return new Response('private-expired-session', { status: 401 });
      if (mode === 'audio404') return new Response('private-audio-not-found', { status: 404 });
      if (mode === 'validredirect' && !parsed.pathname.startsWith('/download/')) return new Response(null, { status: 307, headers: { location: '/download/fixture.mp4' } });
      if (mode === 'redirect') return new Response(null, { status: 307, headers: { location: '/download/fixture.mp4' } });
      if (mode === 'external') return new Response(null, { status: 307, headers: { location: 'http://other.test/download/file' } });
      if (mode === 'wrongpath') return new Response(null, { status: 307, headers: { location: '/admin' } });
      if (mode === 'range416') return new Response('upstream-secret', { status: 416, headers: { 'content-range': 'bytes */10', 'content-length': '15' } });
      const audio = parsed.pathname.endsWith('/186');
      const video = parsed.pathname.endsWith('/114') || parsed.pathname.includes('/download/');
      return new Response(options.method === 'HEAD' ? null : video ? '0123456789' : 'image-fixture', {
        status: options.headers.Range ? 206 : 200,
        headers: { 'content-type': audio ? 'audio/mpeg' : video ? 'video/mp4' : 'image/jpeg', 'accept-ranges': 'bytes',
          ...(options.headers.Range ? { 'content-range': 'bytes 0-9/100' } : {}) }
      });
    }
  });
  const result = await runtime.search(integration, user, input);
  const asset = result.assets[0];
  assert.equal(asset.title, 'İSTANBUL & TÜRKİYE');
  assert.equal(asset.people_count, 18);
  assert.equal(asset.people_tasks[0].name, 'ERİNÇ BAŞAR');
  assert.equal(asset.people_tasks[0].role, 'TEKNİK YÖNETMEN');
  assert.match(asset.previewUrl, /^\/api\/integrations\/legacy\/media\/[a-f0-9]{48}\/video$/);
  assert.ok(!JSON.stringify(result).includes(session));
  assert.ok(!JSON.stringify(result).includes('private-search-id'));
  await assert.rejects(runtime.search(integration, user, { ...input, term: 'x} OR all' }), { code: 'legacy_invalid_search' });
  await assert.rejects(runtime.search(integration, user, { ...input, media: 'document' }), { status: 403 });
  assert.equal(soapCalls, 1);
  await assert.rejects(runtime.media(integration, { ...user, username: 'other' }, asset.ref, 'video'), { status: 403 });
  await assert.rejects(runtime.media(integration, { ...user, allowedAssetTypes: ['audio'] }, asset.ref, 'video'), { status: 403 });
  const response = await runtime.media(integration, user, asset.ref, 'video', { range: 'bytes=0-9' });
  assert.equal(response.status, 206); assert.equal(rangeSeen, 'bytes=0-9'); await response.body.cancel();
  await assert.rejects(runtime.media(integration, user, asset.ref, 'video', { range: 'bytes=0-1,8-9' }), { status: 400 });
  format = '186'; mime = 'WAV-mp3'; mode = 'normal';
  const audioPreviewSearch = await runtime.search(integration, { ...user, allowedAssetTypes: ['audio'] }, input);
  const audioAsset = audioPreviewSearch.assets[0];
  assert.equal(audioAsset.audio_preview_available, true);
  assert.match(audioAsset.audioPreviewUrl, /\/audio$/);
  assert.equal(audioAsset.previewUrl, '');
  await assert.rejects(runtime.media(integration, { ...user, allowedAssetTypes: ['video'] }, audioAsset.ref, 'audio'), { status: 403 });
  const audioRange = await runtime.media(integration, { ...user, allowedAssetTypes: ['audio'] }, audioAsset.ref, 'audio', { range: 'bytes=0-9' });
  assert.equal(audioRange.status, 206); assert.equal(rangeSeen, 'bytes=0-9'); await audioRange.body.cancel();
  assert.equal(new URL('http://fixture.test' + audioAsset.audioPreviewUrl).pathname.endsWith('/audio'), true);
  mode = 'validredirect';
  const audioRedirect = await runtime.media(integration, { ...user, allowedAssetTypes: ['audio'] }, audioAsset.ref, 'audio', { range: 'bytes=0-9' });
  assert.equal(audioRedirect.status, 206); assert.equal(rangeSeen, 'bytes=0-9'); await audioRedirect.body.cancel();
  mode = 'expired-session';
  const renewed = await runtime.media(integration, { ...user, allowedAssetTypes: ['audio'] }, audioAsset.ref, 'audio');
  assert.equal(renewed.status, 200); await renewed.body.cancel();
  mode = 'audio404';
  const unavailable = await runtime.media(integration, { ...user, allowedAssetTypes: ['audio'] }, audioAsset.ref, 'audio');
  assert.equal(unavailable.status, 404); assert.equal(await unavailable.text(), '');
  mode = 'range416';
  const audio416 = await runtime.media(integration, { ...user, allowedAssetTypes: ['audio'] }, audioAsset.ref, 'audio', { range: 'bytes=999-' });
  assert.equal(audio416.status, 416); await audio416.body.cancel();
  mode = 'normal'; format = '178'; mime = 'audio/wavmpeg';
  const noMp3 = await runtime.search(integration, { ...user, allowedAssetTypes: ['audio'] }, input);
  assert.equal(noMp3.assets[0].audio_preview_available, false);
  assert.equal(noMp3.assets[0].audioPreviewUrl, '');
  await assert.rejects(runtime.media(integration, { ...user, allowedAssetTypes: ['audio'] }, noMp3.assets[0].ref, 'audio'), { code: 'legacy_audio_preview_not_found' });
  mode = 'validredirect';
  const redirected = await runtime.media(integration, user, asset.ref, 'video', { range: 'bytes=0-9' });
  assert.equal(redirected.status, 206); assert.equal(rangeSeen, 'bytes=0-9'); await redirected.body.cancel();
  mode = 'external';
  await assert.rejects(runtime.media(integration, user, asset.ref, 'video'), { code: 'legacy_media_redirect_blocked' });
  mode = 'wrongpath';
  await assert.rejects(runtime.media(integration, user, asset.ref, 'video'), { code: 'legacy_media_redirect_blocked' });
  mode = 'redirect'; // Repeating redirect is bounded.
  await assert.rejects(runtime.media(integration, user, asset.ref, 'video'), { code: 'legacy_media_redirect_blocked' });
  mode = 'normal'; password = 'changed';
  await assert.rejects(runtime.media(integration, user, asset.ref, 'video'), { status: 403 });
  password = 'password-fixture';
  const audioUser = { ...user, allowedAssetTypes: ['audio'] };
  format = '186';
  const audio = await runtime.search(integration, audioUser, input);
  assert.equal(audio.assets[0].previewUrl, '');
  assert.match(latestBody, /&amp;MATCH/); assert.doesNotMatch(latestBody, /"114"/);
  await assert.rejects(runtime.media(integration, audioUser, audio.assets[0].ref, 'video'), { status: 404 });
  mode = 'fault';
  await assert.rejects(runtime.search(integration, user, input), { code: 'legacy_search_response_invalid' });
  for (const [scenario, code] of [['network', 'legacy_search_transport_failed'], ['http', 'legacy_search_http_failed'], ['soapfault', 'legacy_search_soap_fault']]) {
    mode = scenario;
    await assert.rejects(runtime.search(integration, user, input), (error) => error.code === code && error.message === code);
  }
  mode = 'wrongpage';
  await assert.rejects(runtime.search(integration, user, input), { code: 'legacy_search_response_invalid' });
  mode = 'normal'; format = '114'; mime = 'video/mp4';
  clock = 31 * 60 * 1000;
  await assert.rejects(runtime.media(integration, user, asset.ref, 'video'), { status: 410 });

  // Exercise real Express handlers over loopback, including streaming and ACL
  // changes after a successful search. No external network is used.
  let globalEnabled = true;
  let enabled = true;
  let types = ['video', 'audio', 'photo'];
  const audits = [];
  const service = createIntegrationService({ idFactory: () => 'legacy', providers: [createLegacyTarsys4Provider()], pool: {
    query: async (sql) => ({ rows: sql.includes('integration_settings') ? [{ enabled: globalEnabled }] : [{
      id: 'legacy', name: 'Legacy', type: integration.type, enabled, config: integration.config,
      allowed_users: [], allowed_groups: ['/allowed']
    }] })
  } });
  const app = express(); app.use(express.json());
  registerIntegrationRoutes(app, { service, credentialStore, legacyRuntime: runtime,
    resolveEffectivePermissions: async (req) => ({ ...user, username: req.headers['x-test-user'] || 'editor',
      groups: req.headers['x-test-user'] === 'stranger' ? [] : ['/allowed'] }),
    assetAccessService: { resolveAccessContext: async () => ({}), getAllowedAssetTypeGroups: () => types },
    recordAuditEvent: async (_req, event) => { audits.push(event); }
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const url = base + '/api/integrations/legacy/search?q=test';
    const payload = await (await fetch(url)).json();
    assert.equal(payload.assets[0].people_count, 18);
    assert.equal(payload.assets[0].people_tasks.length, 18);
    const videoUrl = base + payload.assets[0].previewUrl;
    assert.equal((await fetch(videoUrl, { headers: { Range: 'bytes=0-9' } })).status, 206);
    mode = 'range416';
    const invalid = await fetch(videoUrl, { headers: { Range: 'bytes=999-' } });
    assert.equal(invalid.status, 416); assert.equal(await invalid.text(), '');
    mode = 'normal';
    assert.equal((await fetch(videoUrl, { method: 'HEAD' })).status, 200);
    format = '186'; mime = 'WAV-mp3';
    const audioSearch = await (await fetch(base + '/api/integrations/legacy/search?q=audio&media=audio')).json();
    const audioUrl = base + audioSearch.assets[0].audioPreviewUrl;
    const audioHttp = await fetch(audioUrl, { headers: { Range: 'bytes=0-9' } });
    assert.equal(audioHttp.status, 206);
    assert.equal(audioHttp.headers.get('content-type'), 'audio/mpeg');
    assert.equal(audioHttp.headers.get('content-range'), 'bytes 0-9/100');
    await audioHttp.body.cancel();
    format = '114'; mime = 'video/mp4';
    assert.equal((await fetch(videoUrl, { headers: { 'x-test-user': 'stranger' } })).status, 403);
    types = ['audio'];
    assert.equal((await fetch(videoUrl)).status, 403);
    const available = await (await fetch(base + '/api/integrations')).json();
    assert.deepEqual(available[0].searchFilters, ['all', 'audio']);
    globalEnabled = false;
    assert.equal((await fetch(url)).status, 403); assert.equal((await fetch(videoUrl)).status, 403);
    globalEnabled = true; enabled = false;
    assert.equal((await fetch(videoUrl)).status, 403);
    enabled = true;
    assert.equal((await fetch(base + '/api/integrations/legacy/credentials', { method: 'PUT',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'personal', password: 'new-secret' }) })).status, 200);
    assert.equal(audits[0].actor, 'editor'); assert.ok(!JSON.stringify(audits).includes('new-secret'));
  } finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
  console.log('Legacy runtime: SOAP search, permission revocation, scoped references, media/Range and safe errors passed.');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
