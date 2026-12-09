const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createAudioTrackPreviewService, getAudioPreviewAssetId } = require('../src/services/audioTrackPreviewService');

async function main() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'audio-track-preview-'));
  const source = path.join(dir, 'original.mxf');
  const row = { id: 'test-asset', media_url: '/uploads/original.mxf', file_hash: 'hash' };
  const tracks = [{ index: 1, channels: 5, codec: 'pcm_s16le' }, { index: 3, channels: 2, codec: 'aac' }];
  const calls = [];
  const errors = [];
  const saved = [];
  const service = createAudioTrackPreviewService({
    buildArtifactPath: (_kind, name) => ({ absolutePath: path.join(dir, name), publicUrl: '/uploads/' + name }),
    publicUploadUrlToAbsolutePath: (url) => url ? path.join(dir, path.basename(url)) : '',
    getMediaAudioStreamOptions: async () => tracks,
    generateAudioTrackPreview: async (_source, output, options) => {
      calls.push(options);
      if (options.audioStreamIndex === 3) throw new Error('Could not encode track');
      await fs.writeFile(output, 'preview');
    },
    saveCatalog: async (_row, catalog) => saved.push(catalog),
    warn: (...args) => errors.push(args)
  });

  try {
    await fs.writeFile(source, 'original media');
    const [first, second] = await Promise.all([
      service.ensure(row, source, tracks[0], 0), service.ensure(row, source, tracks[0], 0)
    ]);
    assert.equal(first, second);
    assert.match(first, /test-asset-A1-stream1-\d+-monitor-v4\.m4a$/);
    assert.equal(calls.length, 1);
    const legacyName = `legacy-asset-a1-${Math.round((await fs.stat(source)).mtimeMs)}-monitor-v3.m4a`;
    await fs.writeFile(path.join(dir, legacyName), 'legacy preview');
    assert.equal(await service.ensure({ ...row, id: 'legacy-asset' }, source, tracks[0], 0), '/uploads/' + legacyName);
    assert.equal(calls.length, 1);
    await fs.unlink(path.join(dir, legacyName));
    const prefix = '/uploads/2026/11/20/previews/';
    assert.equal(getAudioPreviewAssetId(prefix + path.basename(first)), row.id);
    assert.equal(getAudioPreviewAssetId(prefix + 'HoghfmixLnJo1C3V0SafF-a2-1795172485028-monitor-v3.m4a'), 'HoghfmixLnJo1C3V0SafF');
    assert.equal(getAudioPreviewAssetId(prefix + 'HoghfmixLnJo1C3V0SafF-A1-stream2-1795172485028-monitor-v4.m4a'), 'HoghfmixLnJo1C3V0SafF');
    assert.equal(getAudioPreviewAssetId(prefix + 'HoghfmixLnJo1C3V0SafF-A1-stream2-1795172485028-monitor-v4.part.m4a'), '');
    await service.enqueue(row, source);
    assert.deepEqual(calls.map(({ audioStreamIndex, audioCodecCopy }) => [audioStreamIndex, audioCodecCopy]), [[1, false], [3, true]]);
    assert.equal(errors.length, 1);
    assert.equal(saved.length, 1);
    await fs.unlink(source);
    const archived = { ...row, audio_preview_catalog: saved[0] };
    const prepared = await service.listPrepared(archived);
    assert.equal(prepared[0].channels, 5);
    assert.equal(prepared[0].previewUrl, first);
    assert.equal(prepared[1].previewUrl, undefined);
    assert.deepEqual(await service.listPrepared({ ...archived, file_hash: 'new-source' }), []);
    assert.deepEqual(await service.listPrepared({ ...archived, media_url: '/uploads/replaced.mxf' }), []);
    await fs.unlink(path.join(dir, path.basename(first)));
    assert.equal((await service.listPrepared(archived))[0].previewUrl, undefined);
    assert.equal((await fs.readdir(dir)).length, 0);
    console.log('Audio track preview preparation tests passed');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
