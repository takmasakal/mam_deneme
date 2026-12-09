const { proxyError } = require('../services/audioTrackProxyService');

function resolveAudioTrackVersion(row, versions) {
  const allowed = versions.filter((entry) => !['attachment', 'office_original', 'pdf_original'].includes(entry.action_type));
  const original = allowed[0];
  const active = row.default_version_id ? allowed.find((entry) => entry.version_id === row.default_version_id) : original;
  if (row.default_version_id && !active) throw proxyError(409, 'audio_track_version_missing', 'Active video version was not found.');
  const useOriginal = !active || active === original || (
    active.snapshot_source_path && active.snapshot_source_path === row.source_path
    && active.snapshot_media_url === row.media_url
  );
  return {
    versionId: active?.version_id || 'original',
    useOriginal,
    version: active,
    mimeType: useOriginal ? row.mime_type : active.snapshot_mime_type,
    fileName: useOriginal ? row.file_name : active.snapshot_file_name,
    proxyUrl: useOriginal ? row.proxy_url : active.snapshot_media_url
  };
}

function createAudioTrackProxyHandler({ loadVisibleAssetRow, canDownloadAsset, resolveTarget, resolveAudio, presentTrack, proxyService }) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const { assetId } = req.params;
      const streamIndex = Number(req.params.streamIndex);
      if (!/^\d+$/.test(req.params.streamIndex) || !Number.isSafeInteger(streamIndex)) {
        return res.status(400).json({ code: 'audio_track_bad_index', error: 'Invalid audio stream index.' });
      }
      const loaded = await loadVisibleAssetRow(req, assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      const { row, accessContext } = loaded;
      if (!canDownloadAsset(row, accessContext)) return res.status(403).json({ error: 'Forbidden' });
      const selection = await resolveTarget(row);
      const target = await proxyService.identify({ ...selection, assetId, streamIndex, createdAt: row.created_at });
      if (req.query.file !== undefined) {
        // Recheck the active version and fingerprint for each authenticated media request.
        if (req.query.file !== target.key) throw proxyError(409, 'audio_track_proxy_changed', 'Preview is outdated. Request a new preview.');
        if (!await proxyService.cached(target)) throw proxyError(404, 'audio_track_proxy_not_ready', 'Preview is not available. Request a new preview.');
        return res.type('video/mp4').sendFile(target.file, { cacheControl: false }, (error) => {
          if (error && !res.headersSent) res.status(error.status || 500).end();
        });
      }
      if (req.method === 'HEAD') return res.status(405).end();
      const result = await proxyService.ensure(target, () => resolveAudio(row, selection, streamIndex));
      const track = presentTrack(row, selection, result.track);
      const endpoint = `/api/assets/${encodeURIComponent(assetId)}/audio-track-proxy/${streamIndex}`;
      return res.json({ assetId, versionId: target.versionId, streamIndex, language: track.language || 'und',
        title: track.title || '', previewUrl: `${endpoint}?file=${target.key}`, cached: result.cached });
    } catch (error) {
      const status = Number(error.status);
      if ([400, 404, 409, 422, 503].includes(status)) return res.status(status).json({ code: error.code, error: error.message });
      console.warn('Audio track proxy generation failed', { assetId: req.params.assetId, code: error.code });
      return res.status(502).json({ code: 'audio_track_proxy_failed', error: 'Could not create this audio preview. Check the active version and regenerate its proxy if needed.' });
    }
  };
}

module.exports = { createAudioTrackProxyHandler, resolveAudioTrackVersion };
