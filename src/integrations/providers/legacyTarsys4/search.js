const TYPE = 'tedial-legacy-tarsys4';
const FILTERS = Object.freeze({
  all: [],
  video: [51, 85, 114],
  audio: [18, 41, 67, 99, 178, 186, 188, 190, 213],
  image: [56, 6, 194, 195, 196, 215, 216, 222]
});
const FIELDS = [
  'ASSET/OBJECTID', 'SEQUENCE/OBJECTID', 'SYSTEM/TITLE', 'SYSTEM/MEDIAID', 'SYSTEM/INGESTDATE',
  'V_INF/V_TITLE', 'V_INF/V_SUBTITLE', 'V_INF/V_EV_START_DATE', 'V_INF/V_EOV_DUR',
  'V_INF/V_STORAGE_ID', 'V_INF/V_PROJ_NUM', 'V_INF/V_SYNOPS',
  'V_SPECIAL_NOTES/V_IDX_KEYW',
  'IMAGES_INF/IMG_PRG_SUMMARY', 'IMAGES_INF/IMG_NAME', 'DOCUMENT_INF/DOC_NAME', 'DOCUMENT_INF/DOC_DESC',
  'VERSION_S/VERSION/INSTANCE_S/INSTANCE/MIMETYPE', 'VERSION_S/VERSION/INSTANCE_S/INSTANCE/MEDIAFORMAT'
];
function xmlEscape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
function buildSearchRequest({ term, media = 'all', page = 0, pageSize = 20, repository, session, allowedMedia }) {
  term = String(term || '').trim();
  // Words, numbers and balanced straight/curly quotes are safe for the
  // recovered WIDE expression. Other TQL operators stay blocked until tested.
  const safeWords = '[\\p{L}\\p{N}\\p{M} -]+';
  const quotedTerm = new RegExp('^(?:"' + safeWords + '"|“' + safeWords + '”)$', 'u').test(term);
  const plainTerm = new RegExp('^' + safeWords + '$', 'u').test(term);
  if (!term || term.length > 500 || (!plainTerm && !quotedTerm)) {
    throw new Error('Legacy search accepts letters, numbers, spaces, hyphens, and one balanced quoted phrase.');
  }
  media = String(media).toLowerCase();
  if (!Object.hasOwn(FILTERS, media)) throw new Error('Unsupported Legacy media filter.');
  if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new Error('Invalid Legacy pagination.');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(String(repository || ''))) throw new Error('Invalid Legacy repository.');
  if (!/^[A-Za-z0-9-]{1,128}$/.test(String(session || ''))) throw new Error('Invalid Legacy session.');
  let tql = '[TODOS] &WIDE{+' + term + '}';
  const codes = media === 'all' && allowedMedia && allowedMedia.length < 3
    ? [...new Set(allowedMedia.flatMap((type) => FILTERS[type] || []))] : FILTERS[media];
  if (codes.length) {
    tql += ' AND [[JT_INSTANCE_MEDIAFORMAT]] &MATCH{' + codes.map((code) => '"' + code + '"').join(' OR ') + '}';
  }
  tql += ' LIMIT ' + pageSize + ' PAGE ' + page + ' #' + repository;
  const template = FIELDS.map((field) => '<td:dynamicTemplate>//JT/' + field + '</td:dynamicTemplate>').join('');
  return '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:td="http://www.tedial.com/iTarsys4/">' +
    '<soap:Header/><soap:Body><td:search><td:session>' + xmlEscape(session) + '</td:session><td:tql>' +
    xmlEscape(tql) + '</td:tql>' + template +
    '<td:staticTemplate>PT_JTARSYS_TRT1_GENERAL</td:staticTemplate><td:trLang>TR_TR</td:trLang></td:search></soap:Body></soap:Envelope>';
}
module.exports = { TYPE, FILTERS, buildSearchRequest };
