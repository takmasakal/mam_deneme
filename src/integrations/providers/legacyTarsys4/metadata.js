const { SaxesParser } = require('saxes');
const SOAP = 'http://schemas.xmlsoap.org/soap/envelope/';
const TEDIAL = 'http://www.tedial.com/iTarsys4/';

function parseXml(xml) {
  if (typeof xml !== 'string' || Buffer.byteLength(xml) > 8 * 1024 * 1024) throw new Error('Invalid Legacy XML size.');
  const stack = [];
  let root;
  let count = 0;
  const parser = new SaxesParser({ xmlns: true });
  parser.on('doctype', () => { throw new Error('Legacy XML DTD is forbidden.'); });
  parser.on('error', () => { throw new Error('Malformed Legacy XML.'); });
  parser.on('opentag', (tag) => {
    if (stack.length >= 64 || ++count > 100000) throw new Error('Legacy XML complexity limit exceeded.');
    const node = { name: tag.local, uri: tag.uri, text: '', children: [] };
    if (stack.length) stack[stack.length - 1].children.push(node);
    else root = node;
    stack.push(node);
  });
  const appendText = (text) => {
    if (stack.length) stack[stack.length - 1].text += text;
  };
  parser.on('text', appendText);
  parser.on('cdata', appendText);
  parser.on('closetag', () => stack.pop());
  parser.write(xml).close();
  if (!root) throw new Error('Empty Legacy XML.');
  return root;
}
function child(node, name, uri) {
  return node?.children.find((item) => item.name === name && (uri === undefined || item.uri === uri));
}
function path(node, ...names) {
  return names.reduce((current, name) => child(current, name), node);
}
function value(node) {
  const text = (node?.text || '').trim();
  return /^NULL$/i.test(text) ? '' : text;
}
function mapAsset(doc) {
  const jt = path(doc, 'H0', 'JT');
  const field = (...names) => value(path(jt, ...names));
  const instances = (child(jt, 'VERSION_S')?.children || [])
    .filter((item) => item.name === 'VERSION')
    .flatMap((version) => child(version, 'INSTANCE_S')?.children || [])
    .filter((item) => item.name === 'INSTANCE')
    .map((instance) => ({ format: value(child(instance, 'MEDIAFORMAT')), mime: value(child(instance, 'MIMETYPE')) }))
    .filter((instance) => instance.format || instance.mime);
  const programOriginalName = field('V_INF', 'V_TITLE');
  const programName = field('V_INF', 'V_SUBTITLE');
  const programSynopsis = field('V_INF', 'V_SYNOPS');
  const imageSynopsis = field('IMAGES_INF', 'IMG_PRG_SUMMARY');
  const documentDescription = field('DOCUMENT_INF', 'DOC_DESC');
  const roleRoot = child(jt, 'V_ROLE');
  const roleContainer = child(roleRoot, 'V_ROL_S');
  // XML-to-object parsers often expose one V_ROL as an object and multiple
  // V_ROL elements as an array. The SAX tree keeps both cases as repeated
  // direct children of V_ROL_S, so map those rows directly.
  const peopleTasks = (roleContainer?.children || []).filter((item) => item.name === 'V_ROL').map((item) => {
    const firstName = value(child(item, 'V_ROL_FIRST'));
    const middleName = value(child(item, 'V_ROL_MIDDLE'));
    const lastName = value(child(item, 'V_ROL_LAST'));
    const role = value(child(item, 'V_ROLE_TYPE'));
    const suffix = value(child(item, 'V_ROL_SUFFIX'));
    return { id: value(child(item, 'ID')), first_name: firstName, middle_name: middleName, last_name: lastName,
      name: [firstName, middleName, lastName].filter(Boolean).join(' '), role, suffix };
  }).filter((item) => item.name || item.role);
  const mediaFormats = [...new Set(instances.map((item) => item.format).filter(Boolean))];
  return {
    asset_id: field('ASSET', 'OBJECTID'),
    sequence_id: field('SEQUENCE', 'OBJECTID'),
    title: programOriginalName || programName || field('SYSTEM', 'TITLE') || field('IMAGES_INF', 'IMG_NAME') ||
      field('DOCUMENT_INF', 'DOC_NAME') || field('SYSTEM', 'MEDIAID') || 'Başlık yok',
    program_original_name: programOriginalName,
    program_name: programName,
    media_id: field('SYSTEM', 'MEDIAID'),
    keywords: field('V_SPECIAL_NOTES', 'V_IDX_KEYW'),
    synopsis: programSynopsis || imageSynopsis || documentDescription,
    people_tasks: peopleTasks,
    people_count: peopleTasks.length,
    program_synopsis: programSynopsis,
    image_synopsis: imageSynopsis,
    document_description: documentDescription,
    image_name: field('IMAGES_INF', 'IMG_NAME'),
    document_name: field('DOCUMENT_INF', 'DOC_NAME'),
    duration_raw: field('V_INF', 'V_EOV_DUR'),
    event_start_date_raw: field('V_INF', 'V_EV_START_DATE'),
    ingest_date_raw: field('SYSTEM', 'INGESTDATE'),
    storage_id: field('V_INF', 'V_STORAGE_ID'),
    project_number: field('V_INF', 'V_PROJ_NUM'),
    instances,
    media_formats: mediaFormats,
    mime_types: [...new Set(instances.map((item) => item.mime).filter(Boolean))],
    video_preview_available: mediaFormats.some((format) => String(format).trim() === '114'),
    audio_preview_available: mediaFormats.some((format) => String(format).trim() === '186')
  };
}
function parseSearchResponse(xml) {
  const envelope = parseXml(xml);
  if (envelope.name !== 'Envelope' || envelope.uri !== SOAP) throw new Error('Invalid Legacy SOAP envelope.');
  const body = child(envelope, 'Body', SOAP);
  if (child(body, 'Fault', SOAP)) throw new Error('Legacy SOAP Fault.');
  const response = child(body, 'searchResponse', TEDIAL);
  const inner = value(child(response, 'result', TEDIAL));
  if (!inner) throw new Error('Missing Legacy search response.');
  const innerRoot = parseXml(inner);
  if (innerRoot.name !== 'searchResults') throw new Error('Invalid Legacy search results.');
  const result = child(innerRoot, 'searchResult');
  if (!result) throw new Error('Missing Legacy search result.');
  const number = (name) => {
    const text = value(child(result, name));
    const parsed = Number(text);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(parsed)) throw new Error('Invalid Legacy pagination metadata.');
    return parsed;
  };
  const total = number('TOTAL_MATCHING');
  const page = number('PAGE_NUMBER');
  const pageSize = number('PAGE_SIZE');
  if (total && !pageSize) throw new Error('Invalid Legacy page size.');
  const assets = (child(result, 'RESULTS')?.children || []).filter((item) => item.name === 'DOC').map(mapAsset);
  if (assets.length > pageSize || assets.length > total) throw new Error('Inconsistent Legacy pagination.');
  return {
    searchId: value(child(result, 'ID_SEARCH')),
    assets,
    pagination: {
      total, page, pageSize, totalPages: pageSize ? Math.ceil(total / pageSize) : 0,
      firstRecord: assets.length ? page * pageSize + 1 : 0,
      lastRecord: assets.length ? Math.min(page * pageSize + assets.length, total) : 0
    }
  };
}
function parseLoginResponse(xml) {
  const envelope = parseXml(xml);
  if (envelope.name !== 'Envelope' || envelope.uri !== SOAP) throw new Error('Invalid Legacy SOAP envelope.');
  const body = child(envelope, 'Body', SOAP);
  if (child(body, 'Fault', SOAP)) throw new Error('Tedial login rejected (SOAP Fault).');
  const session = value(child(child(body, 'loginResponse', TEDIAL), 'session', TEDIAL));
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(session)) {
    throw new Error('Tedial login response does not contain a valid session UUID.');
  }
  return session;
}
module.exports = { parseSearchResponse, parseLoginResponse };
