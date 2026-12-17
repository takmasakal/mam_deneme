const assert = require('assert');
const { createMainAssetCardRenderer } = require('../public/main-asset-card');

function createRenderer(counters) {
  const escapeHtml = (value) => String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  const counted = (name, result = '') => (...args) => {
    counters[name] = (counters[name] || 0) + 1;
    counters[`${name}Args`] = args;
    return typeof result === 'function' ? result(...args) : result;
  };
  return createMainAssetCardRenderer({
    escapeHtml,
    t: (key) => key,
    highlightMatch: counted('highlight', (value, query) => (
      query && String(value).toLowerCase().includes(String(query).toLowerCase())
        ? `<mark>${escapeHtml(value)}</mark>`
        : escapeHtml(value)
    )),
    metadataHighlightSnippet: counted('metadata', 'metadata-hit'),
    dcHighlightSnippet: counted('dc', 'dc-hit'),
    tagHighlightSnippet: counted('tag', 'tag-hit'),
    clipHighlightSnippet: counted('clip', 'clip-hit'),
    effectiveSearchHighlightClass: () => 'search-hit',
    foldSearchText: (value) => String(value || '').toLowerCase(),
    workflowLabel: (value) => value,
    formatDuration: (value) => `${value}s`,
    formatDate: (value) => value,
    tagColorStyle: () => '',
    isVideo: (asset) => asset.type === 'Video',
    isAudio: (asset) => asset.type === 'Audio',
    thumbnailMarkup: () => '<img class="asset-thumb">',
    assetTypeIcon: () => 'TYPE',
    renderAssetHitList: counted('hit-list', ''),
    renderAssetHitPager: counted('hit-pager', ''),
    acceptedDidYouMeanHighlightClass: (_type, _query, fallback) => fallback,
    currentUserCanDeleteAssetInUi: () => false,
    currentUserCanDeleteAssetsRef: { get: () => false },
    selectedAssetIdsRef: { get: () => new Set() }
  });
}

const asset = {
  id: 'asset-1',
  title: 'Sample',
  type: 'Document',
  owner: 'owner',
  status: 'Ingested',
  createdAt: 'created',
  updatedAt: 'updated',
  tags: ['tag']
};

{
  const counters = {};
  const html = createRenderer(counters).render(asset, {});
  assert.match(html, /Sample/);
  assert.doesNotMatch(html, /Ingested/);
  assert.doesNotMatch(html, /<mark>/);
  assert.strictEqual(counters.metadata || 0, 0);
  assert.strictEqual(counters.dc || 0, 0);
  assert.strictEqual(counters.tag || 0, 0);
  assert.strictEqual(counters.clip || 0, 0);
  assert.strictEqual(counters['hit-list'] || 0, 0);
  assert.strictEqual(counters['hit-pager'] || 0, 0);
}

{
  const counters = {};
  const html = createRenderer(counters).render(asset, {
    currentClipQuery: 'omuz'
  });
  assert.match(html, /clip-hit/);
  assert.strictEqual(counters.clip, 1);
  assert.strictEqual(counters.clipArgs[1], 'omuz');
  assert.doesNotMatch(html, /<mark>/);
}

{
  const counters = {};
  const html = createRenderer(counters).render(asset, {
    currentSearchQuery: 'sample'
  });
  assert.match(html, /<mark>Sample<\/mark>/);
  assert.ok(counters.highlight >= 4);
  assert.strictEqual(counters.metadata, 1);
  assert.strictEqual(counters.dc, 1);
  assert.strictEqual(counters.tag, 1);
  assert.strictEqual(counters.clip, 1);
}

{
  const counters = {};
  const html = createRenderer(counters).render({
    ...asset,
    type: 'Video',
    durationSeconds: 90,
    fileSizeBytes: 5 * 1024 * 1024
  }, {});
  assert.match(html, /duration: 90s \| file_size: 5\.00 MB/);
}

{
  const renderer = createRenderer({});
  const withAttachment = { ...asset, attachmentSearchItems: [{ versionId: 'attachment-42', label: 'Ek rapor', note: '<script>rapor</script>', fileName: 'rapor.pdf' }] };
  const html = renderer.render(withAttachment, { currentSearchQuery: 'rapor' });
  assert.match(html, /Ek dosya · Ek rapor · Ad:/);
  assert.match(html, /data-field-jump="1" data-id="asset-1" data-attachment-id="attachment-42"/);
  assert.match(html, /Açıklama:.*<mark>&lt;script&gt;rapor&lt;\/script&gt;<\/mark>/);
  assert.match(html, /Dosya adı:.*<mark>rapor.pdf<\/mark>/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(renderer.render(withAttachment, {}), /Ek dosya ·/);
}
{
  const renderer = createRenderer({});
  const withVersion = { ...asset, versionSearchItems: [{ versionId: 'version-2', label: 'Master edit', note: '<em>Review edit</em>' }] };
  const titleHit = renderer.render(withVersion, { currentSearchQuery: 'Master' });
  assert.match(titleHit, /versions · title:.*<mark>Master edit<\/mark>/);
  assert.match(titleHit, /data-field-jump="1" data-id="asset-1" data-version-id="version-2"/);
  const noteHit = renderer.render(withVersion, { currentSearchQuery: 'Review' });
  assert.match(noteHit, /versions · description:.*<mark>&lt;em&gt;Review edit&lt;\/em&gt;<\/mark>/);
  assert.match(noteHit, /data-field-jump="1" data-id="asset-1" data-version-id="version-2"/);
  assert.doesNotMatch(noteHit, /<em>/);
  assert.doesNotMatch(renderer.render(withVersion, {}), /versions ·/);
}
console.log('mainAssetCard tests passed');
