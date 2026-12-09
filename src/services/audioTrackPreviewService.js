const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');

function getAudioPreviewAssetId(url) {
  return String(url || '').match(
    /^\/uploads\/\d{4}\/\d{1,2}\/\d{1,2}\/previews\/([A-Za-z0-9_-]{8,128})-(?:a\d+-\d+-monitor-v\d+|A[1-9]\d*-stream\d+-\d+-monitor-v4)\.m4a$/
  )?.[1] || '';
}

function createAudioTrackPreviewService({
  buildArtifactPath, publicUploadUrlToAbsolutePath, getMediaAudioStreamOptions,
  generateAudioTrackPreview, saveCatalog, warn = console.warn
}) {
  const inFlight = new Map();
  let queue = Promise.resolve();

  async function hasFile(file) {
    if (!file) return false;
    const stat = await fs.stat(file).catch(() => null);
    return Boolean(stat?.isFile() && stat.size > 0);
  }

  async function ensure(row, sourcePath, track, order) {
    const stat = await fs.stat(sourcePath);
    const streamIndex = Number(track.index);
    const mtime = Math.round(stat.mtimeMs);
    const name = `${row.id}-A${order + 1}-stream${streamIndex}-${mtime}-monitor-v4.m4a`;
    const date = row.created_at || new Date();
    const preview = buildArtifactPath('proxies', name, date);
    if (await hasFile(preview.absolutePath)) return preview.publicUrl;
    const legacy = buildArtifactPath('proxies', `${row.id}-a${streamIndex}-${mtime}-monitor-v3.m4a`, date);
    if (await hasFile(legacy.absolutePath)) return legacy.publicUrl;
    const key = preview.absolutePath;
    if (inFlight.has(key)) return inFlight.get(key);
    const pending = (async () => {
      const temp = `${key}.${randomUUID()}.part.m4a`;
      try {
        await generateAudioTrackPreview(sourcePath, temp, {
          assetId: row.id, audioStreamIndex: streamIndex,
          audioCodecCopy: String(track.codec || '').toLowerCase() === 'aac'
        });
        if (!await hasFile(temp)) throw new Error('Audio preview was not produced');
        await fs.rename(temp, key);
        return preview.publicUrl;
      } finally {
        await fs.unlink(temp).catch(() => {});
      }
    })();
    inFlight.set(key, pending);
    try {
      return await pending;
    } finally {
      inFlight.delete(key);
    }
  }

  async function listPrepared(row) {
    const catalog = row.audio_preview_catalog;
    if (!catalog || catalog.mediaUrl !== row.media_url || catalog.fileHash !== row.file_hash) return [];
    if (!Array.isArray(catalog.tracks)) return [];
    return Promise.all(catalog.tracks.map(async (item) => {
      const { previewUrl, ...track } = item;
      return await hasFile(publicUploadUrlToAbsolutePath(previewUrl))
        ? { ...track, previewUrl }
        : track;
    }));
  }

  function enqueue(row, sourcePath) {
    queue = queue.then(async () => {
      const tracks = await getMediaAudioStreamOptions(sourcePath);
      if (!tracks.length) return;
      const prepared = [];
      for (const [order, track] of tracks.entries()) {
        try {
          prepared.push({ ...track, previewUrl: await ensure(row, sourcePath, track, order) });
        } catch (error) {
          warn('Background audio track preview failed', { assetId: row.id, streamIndex: track.index, error: error.message });
          prepared.push(track);
        }
      }
      await saveCatalog(row, { mediaUrl: row.media_url, fileHash: row.file_hash, tracks: prepared });
    }).catch((error) => warn('Background audio preview catalog failed', { assetId: row.id, error: error.message }));
    return queue;
  }

  return { ensure, listPrepared, enqueue };
}

module.exports = { createAudioTrackPreviewService, getAudioPreviewAssetId };
