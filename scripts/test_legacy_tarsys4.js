const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { buildSearchRequest } = require('../src/integrations/providers/legacyTarsys4/search');
const { parseSearchResponse } = require('../src/integrations/providers/legacyTarsys4/metadata');
const { createLegacyTarsys4Provider } = require('../src/integrations/providers/legacyTarsys4');
const { createIntegrationService } = require('../src/integrations/integrationService');
const { normalizeLegacyConfig } = require('../src/integrations/providers/legacyTarsys4/config');

// These responses are synthetic. They are not captured Tedial server responses.
const wrap = (inner, prefix = 's') => `<${prefix}:Envelope xmlns:${prefix}="http://schemas.xmlsoap.org/soap/envelope/">
  <${prefix}:Body><t:searchResponse xmlns:t="http://www.tedial.com/iTarsys4/"><t:result><![CDATA[${inner}]]></t:result></t:searchResponse></${prefix}:Body></${prefix}:Envelope>`;
const xml = `<searchResults><searchResult><ID_SEARCH>test</ID_SEARCH><TOTAL_MATCHING>1</TOTAL_MATCHING>
  <PAGE_NUMBER>0</PAGE_NUMBER><PAGE_SIZE>20</PAGE_SIZE><RESULTS><DOC><H0><JT>
  <ASSET><OBJECTID>asset-1</OBJECTID></ASSET><V_INF><V_TITLE>SUDAN ÖTE</V_TITLE><V_SUBTITLE>SUDAN ÖTE</V_SUBTITLE>
  <V_EOV_DUR>123</V_EOV_DUR><V_EV_START_DATE>unknown-date</V_EV_START_DATE></V_INF>
  <V_SPECIAL_NOTES><V_IDX_KEYW>NULL</V_IDX_KEYW></V_SPECIAL_NOTES><VERSION_S><VERSION><INSTANCE_S>
  <INSTANCE><MEDIAFORMAT>114</MEDIAFORMAT><MIMETYPE>video/mp4</MIMETYPE></INSTANCE>
  <INSTANCE><MEDIAFORMAT>51</MEDIAFORMAT><MIMETYPE>video/imx</MIMETYPE></INSTANCE>
  </INSTANCE_S></VERSION></VERSION_S></JT></H0></DOC></RESULTS></searchResult></searchResults>`;

async function run() {
  const reference = path.join(__dirname, '../LegacyTarsys4_Codex_v2/postman');
  for (const media of ['All', 'Video', 'Audio', 'Image']) {
    const values = { session_token: 'test-session', search_term: 'GÜNLÜK HABERLER', repository_id: 'TRT1', page_number: '0', page_size: '20', media_type: media };
    const variables = {};
    vm.runInNewContext(fs.readFileSync(path.join(reference, 'basicSearchMediaFilter_BeforeRequest.js'), 'utf8'), {
      pm: { environment: { get: (key) => values[key] }, variables: { set: (key, value) => { variables[key] = value; } } },
      console: { log() {} }
    });
    const expected = fs.readFileSync(path.join(reference, 'basicSearchMediaFilter_Body.xml'), 'utf8')
      .replace('{{session_token}}', values.session_token).replace('{{request_tql}}', variables.request_tql);
    const actual = buildSearchRequest({ term: values.search_term, media, repository: 'TRT1', session: values.session_token });
    const normalize = (text) => text.replace(/>\s+</g, '><').replace(/\n\s+xmlns:/g, ' xmlns:').trim();
    const normalizedActual = normalize(actual);
    assert.equal(normalizedActual, normalize(expected));
  }
  assert.throws(() => buildSearchRequest({ term: 'x} OR anything', repository: 'TRT1', session: 'test' }));
  for (const term of ['atatürk -kasım', '4', '"Atatürk"']) {
    assert.doesNotThrow(() => buildSearchRequest({ term, repository: 'TRT1', session: 'test' }));
  }
  assert.throws(() => buildSearchRequest({ term: 'x', media: 'document', repository: 'TRT1', session: 'test' }));
  const result = parseSearchResponse(wrap(xml));
  const asset = result.assets[0];
  assert.equal(asset.program_original_name, asset.program_name);
  assert.equal(asset.program_name, 'SUDAN ÖTE');
  assert.equal(asset.duration_raw, '123');
  assert.equal(asset.keywords, '');
  assert.equal(asset.video_preview_available, true);
  assert.equal(result.pagination.totalPages, 1);
  const roleRows = Array.from({ length: 18 }, (_, index) => `<V_ROL><ID>${index + 1}</ID><V_ROL_FIRST>${index === 0 ? 'ERİNÇ' : 'KİŞİ' + index}</V_ROL_FIRST><V_ROL_LAST>${index === 0 ? 'BAŞAR' : 'SOYAD' + index}</V_ROL_LAST><V_ROLE_TYPE>${index === 0 ? 'TEKNİK YÖNETMEN' : 'GÖREV' + index}</V_ROLE_TYPE></V_ROL>`).join('');
  const withRoles = xml.replace('</JT>', `<V_ROLE><V_ROL_S>${roleRows}</V_ROL_S></V_ROLE></JT>`);
  const roleAsset = parseSearchResponse(wrap(withRoles)).assets[0];
  assert.equal(roleAsset.people_count, 18);
  assert.equal(roleAsset.people_tasks[0].name, 'ERİNÇ BAŞAR');
  assert.equal(roleAsset.people_tasks[0].role, 'TEKNİK YÖNETMEN');
  const singletonRoles = xml.replace('</JT>', '<V_ROLE><V_ROL_S><V_ROL><ID>single</ID><V_ROL_FIRST>ERİNÇ</V_ROL_FIRST><V_ROL_LAST>BAŞAR</V_ROL_LAST><V_ROLE_TYPE>TEKNİK YÖNETMEN</V_ROLE_TYPE></V_ROL></V_ROL_S></V_ROLE></JT>');
  assert.equal(parseSearchResponse(wrap(singletonRoles)).assets[0].people_count, 1);
  assert.deepEqual(parseSearchResponse(wrap(xml, 'another')), result);
  assert.throws(() => parseSearchResponse(wrap(xml.replace('<searchResults>', '<!DOCTYPE searchResults><searchResults>'))), /DTD/);
  assert.throws(() => parseSearchResponse('<broken>'), /Malformed/);
  const fault = '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultstring>session-secret</faultstring></s:Fault></s:Body></s:Envelope>';
  assert.throws(() => parseSearchResponse(fault), (error) => error.message === 'Legacy SOAP Fault.');
  const empty = xml.replace(/<RESULTS>[\s\S]*<\/RESULTS>/, '<RESULTS/>').replace('<TOTAL_MATCHING>1', '<TOTAL_MATCHING>0');
  assert.equal(parseSearchResponse(wrap(empty)).pagination.firstRecord, 0);
  assert.equal(parseSearchResponse(wrap(empty)).assets.length, 0);
  const provider = createLegacyTarsys4Provider();
  assert.equal(normalizeLegacyConfig().accountMode, 'undecided');
  assert.equal(normalizeLegacyConfig().repository, 'TRT1');
  assert.throws(() => normalizeLegacyConfig({ authUrl: 'http://user:secret@example.test/AuthService' }));
  assert.throws(() => normalizeLegacyConfig({ repository: 'TRT1 OR other' }));
  assert.equal((await provider.testConnection()).connected, false);
  let enabled = true;
  const pool = { query: async (sql) => ({ rows: sql.includes('integration_settings') ? [{ enabled }] : [
    { id: 'legacy', name: 'SAS Legacy', type: provider.type, enabled: true, allowed_users: ['editor'], allowed_groups: [] }
  ] }) };
  const service = createIntegrationService({ pool, idFactory: () => 'test', providers: [provider] });
  const available = await service.listAvailableForUser({ username: 'editor' });
  assert.equal(available[0].name, 'SAS Legacy');
  assert.equal(available[0].previewMode, false);
  assert.deepEqual(available[0].mediaTypes, ['video', 'audio', 'photo']);
  assert.deepEqual(await service.listAvailableForUser({ username: 'other' }), []);
  enabled = false;
  assert.deepEqual(await service.listAvailableForUser({ username: 'editor', isSuperAdmin: true }), []);
  const multiple = xml.replace('<TOTAL_MATCHING>1', '<TOTAL_MATCHING>2')
    .replace('</DOC>', '</DOC>' + xml.match(/<DOC>[\s\S]*<\/DOC>/)[0]);
  assert.equal(parseSearchResponse(wrap(multiple)).assets.length, 2);
  const withoutProxy = xml.replace('<MEDIAFORMAT>114</MEDIAFORMAT>', '<MEDIAFORMAT>85</MEDIAFORMAT>');
  assert.equal(parseSearchResponse(wrap(withoutProxy)).assets[0].video_preview_available, false);
  assert.throws(() => parseSearchResponse(wrap(xml.replace('<PAGE_NUMBER>0', '<PAGE_NUMBER>-1'))));
  console.log('Legacy Tarsys4 offline contract, XML and access tests passed.');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
