const fs = require('fs');
const path = require('path');
const {
  resolveSubtitleActiveByLang,
  setActiveSubtitleForLanguage,
  getOriginalSubtitleVersionId,
  updateSubtitleDefaults
} = require('../services/subtitleSelectionService');

function inferSubtitleLangFromText(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
    .replaceAll('_', '-')
    .replaceAll('.', '-');
  if (!normalized) return '';
  if (/(^|[-\s])(tr|tur|turkce|türkçe|turkish)([-\s]|$)/u.test(normalized)) return 'tr';
  if (/(^|[-\s])(en|eng|english|ingilizce|ingilizce|i̇ngilizce)([-\s]|$)/u.test(normalized)) return 'en';
  return '';
}

function registerTextProcessingRoutes(app, deps) {
  const {
    pool,
    requireAssetDelete,
    isVideoCandidate,
    sanitizeFileName,
    convertSrtToVtt,
    normalizeVttContent,
    buildArtifactPath,
    saveAssetSubtitleMetadata,
    normalizeSubtitleLang,
    mapAssetRow,
    WHISPER_MODEL,
    normalizeSubtitleBackend,
    normalizeOptionalMediaIndex,
    getMediaAudioStreamOptions,
    resolvePlaybackInputPath,
    aiExecutionService,
    queueSubtitleGenerationJob,
    queueSubtitleTranslationJob,
    subtitleJobs,
    getMediaProcessingJobById,
    mapSubtitleJobFromDbRow,
    mapVideoOcrJobFromDbRow,
    queueVideoOcrJob,
    queuePhotoOcrJob,
    extractPhotoOcrToText,
    videoOcrJobs,
    photoOcrJobs,
    getLatestVideoOcrJobForAsset,
    getLatestMediaProcessingJobForAsset,
    sanitizeVideoOcrItems,
    sanitizePhotoOcrItems,
    sanitizeSubtitleItems,
    saveAssetVideoOcrMetadata,
    saveAssetPhotoOcrMetadata,
    publicUploadUrlToAbsolutePath,
    isUploadArtifactPath,
    safeRmDir,
    cleanupAssetFiles,
    syncSubtitleCueIndexForAssetRow,
    searchSubtitleMatchesForAssetRow,
    searchOcrMatchesForAssetRow,
    formatTimecode,
    normalizeOcrPreset,
    normalizeOcrEngine,
    assetAccessService,
    resolveEffectivePermissions,
    getAdminSettings,
    nanoid
  } = deps;
  const aiExecution = aiExecutionService || {
    queueSubtitleGeneration: queueSubtitleGenerationJob,
    queueSubtitleTranslation: queueSubtitleTranslationJob,
    queueVideoOcr: queueVideoOcrJob,
    extractPhotoOcr: extractPhotoOcrToText
  };

  async function loadVisibleAssetRow(req, assetId) {
    const accessContext = await assetAccessService.resolveAccessContext(req, resolveEffectivePermissions);
    const assetResult = await pool.query('SELECT * FROM assets WHERE id = $1', [assetId]);
    const row = assetResult.rows[0] || null;
    if (!row) return { status: 404, error: 'Asset not found', row: null, accessContext };
    if (!assetAccessService.canViewAsset(row, accessContext)) {
      return { status: 404, error: 'Asset not found', row: null, accessContext };
    }
    return { status: 200, row, accessContext };
  }

  function paginateMatches(matches, offset, limit) {
    const safeOffset = Math.max(0, Number(offset) || 0);
    const safeLimit = Math.max(1, Math.min(50, Number(limit) || 30));
    const list = Array.isArray(matches) ? matches : [];
    const visible = list.slice(safeOffset, safeOffset + safeLimit);
    return {
      visible,
      page: {
        offset: safeOffset,
        limit: safeLimit,
        count: visible.length,
        hasPrev: safeOffset > 0,
        hasNext: list.length > safeOffset + safeLimit,
        prevOffset: Math.max(0, safeOffset - safeLimit),
        nextOffset: safeOffset + safeLimit
      }
    };
  }

  function isPhotoCandidate(row) {
    const mime = String(row?.mime_type || '').toLowerCase();
    const type = String(row?.type || '').toLowerCase();
    const ext = path.extname(String(row?.file_name || '')).toLowerCase().replace(/^\./, '');
    return mime.startsWith('image/')
      || type === 'photo'
      || type === 'image'
      || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'heic', 'heif'].includes(ext);
  }

  function isSubtitleMediaCandidate(row) {
    if (isVideoCandidate({ mimeType: row?.mime_type, fileName: row?.file_name, declaredType: row?.type })) return true;
    const mime = String(row?.mime_type || '').trim().toLowerCase();
    const type = String(row?.type || '').trim().toLowerCase();
    const ext = path.extname(String(row?.file_name || '')).toLowerCase();
    return mime.startsWith('audio/')
      || type === 'audio'
      || type === 'sound'
      || ['.mp3', '.wav', '.flac', '.aac', '.m4a', '.ogg', '.oga', '.opus', '.wma'].includes(ext);
  }

  function resolvePhotoOcrInputPath(row) {
    const candidates = [
      String(row?.proxy_url || '').trim(),
      String(row?.thumbnail_url || '').trim(),
      String(row?.media_url || '').trim()
    ];
    for (const url of candidates) {
      const filePath = publicUploadUrlToAbsolutePath(url);
      if (filePath && fs.existsSync(filePath)) return filePath;
    }
    return '';
  }

  app.post('/api/assets/:id/subtitles', async (req, res) => {
    try {
      const { fileName, fileData, lang } = req.body || {};
      if (!fileName || !fileData) {
        return res.status(400).json({ error: 'fileName and fileData are required' });
      }
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) {
        return res.status(loaded.status).json({ error: loaded.error });
      }
      const row = loaded.row;
      if (!isSubtitleMediaCandidate(row)) {
        return res.status(400).json({ error: 'Subtitles are supported only for video or audio assets' });
      }
  
      const safeName = sanitizeFileName(fileName);
      const ext = path.extname(safeName).toLowerCase();
      if (ext !== '.vtt' && ext !== '.srt') {
        return res.status(400).json({ error: 'Only .vtt or .srt subtitle files are supported' });
      }
  
      let rawText = '';
      try {
        rawText = Buffer.from(String(fileData), 'base64').toString('utf8');
      } catch (_error) {
        return res.status(400).json({ error: 'Could not decode subtitle file' });
      }
  
      const subtitleVtt = ext === '.srt' ? convertSrtToVtt(rawText) : normalizeVttContent(rawText);
      const base = path.basename(safeName, ext) || 'subtitle';
      const storedName = `${Date.now()}-${nanoid()}-${sanitizeFileName(base)}.vtt`;
      const subtitleOut = buildArtifactPath('subtitles', storedName, row.created_at);
      fs.writeFileSync(subtitleOut.absolutePath, subtitleVtt, 'utf8');
  
      const subtitleUrl = subtitleOut.publicUrl;
      const requestedLang = String(lang || '').trim();
      const effectiveLang = normalizeSubtitleLang(requestedLang || inferSubtitleLangFromText(safeName) || 'tr');
      const updatedRow = await saveAssetSubtitleMetadata(
        req.params.id,
        row,
        subtitleUrl,
        effectiveLang,
        safeName,
        String(req.body?.sourceVersionId || row.default_version_id || '').trim()
      );
      return res.json({
        subtitleUrl,
        subtitleLang: effectiveLang,
        subtitleLabel: safeName,
        asset: mapAssetRow(updatedRow)
      });
    } catch (error) {
      console.error(`Failed to upload subtitle for asset ${req.params.id}: ${error?.message || error}`);
      return res.status(500).json({ error: 'Failed to upload subtitle' });
    }
  });
  
  app.post('/api/assets/:id/subtitles/generate', async (req, res) => {
    try {
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) {
        return res.status(loaded.status).json({ error: loaded.error });
      }
      const row = loaded.row;
      if (!isSubtitleMediaCandidate(row)) {
        return res.status(400).json({ error: 'Subtitles are supported only for video or audio assets' });
      }
  
      const subtitleLang = normalizeSubtitleLang(req.body?.lang);
      const subtitleLabel = String(req.body?.label || 'auto-whisper').trim() || 'auto-whisper';
      const model = String(req.body?.model || WHISPER_MODEL || 'small').trim() || 'small';
      const audioStreamIndex = normalizeOptionalMediaIndex(req.body?.audioStreamIndex);
      const audioChannelIndex = normalizeOptionalMediaIndex(req.body?.audioChannelIndex);
      const turkishAiCorrect = req.body?.turkishAiCorrect;
      const useZemberekLexicon = req.body?.useZemberekLexicon;
      const subtitleBackend = normalizeSubtitleBackend(
        req.body?.subtitleBackend || (req.body?.useWhisperX ? 'whisperx' : 'whisper')
      );
      let sourceVersionId = String(req.body?.sourceVersionId || row.default_version_id || '').trim();
      if (!sourceVersionId) {
        const originalResult = await pool.query(
          `SELECT version_id FROM asset_versions WHERE asset_id = $1 AND action_type <> 'attachment'
           ORDER BY created_at ASC, CASE WHEN label = 'v1' THEN 0 ELSE 1 END, version_id ASC LIMIT 1`,
          [row.id]
        );
        sourceVersionId = String(originalResult.rows?.[0]?.version_id || '').trim();
      }
      let inputPath = '';
      if (sourceVersionId) {
        const versionResult = await pool.query(
          `SELECT snapshot_source_path, snapshot_media_url, snapshot_mime_type
           FROM asset_versions WHERE asset_id = $1 AND version_id = $2 LIMIT 1`,
          [row.id, sourceVersionId]
        );
        const version = versionResult.rows?.[0];
        if (!version) return res.status(404).json({ error: 'Selected media version was not found' });
        const versionMime = String(version.snapshot_mime_type || '').toLowerCase();
        if (!versionMime.startsWith('video/') && !versionMime.startsWith('audio/')) {
          return res.status(400).json({ error: 'Selected version is not audio or video' });
        }
        inputPath = String(version.snapshot_source_path || '').trim();
        if (!inputPath || !fs.existsSync(inputPath)) inputPath = publicUploadUrlToAbsolutePath(version.snapshot_media_url);
        if (!inputPath || !fs.existsSync(inputPath)) {
          return res.status(404).json({ error: 'Selected media version file is missing' });
        }
      }
      if (audioStreamIndex == null) {
        const streams = await getMediaAudioStreamOptions(inputPath || resolvePlaybackInputPath(row));
        if (streams.length > 1) {
          const turkish = /^tr\b/i.test(String(req.headers?.['accept-language'] || ''));
          return res.status(400).json({
            code: 'subtitle_audio_stream_required',
            error: turkish
              ? 'Lütfen üretmek istediğiniz altyazıya ait sesi, Ses akışı seçeneğinden belirleyin.'
              : 'Please select the audio stream for the subtitles you want to generate using the Audio stream option.'
          });
        }
      }
      const job = aiExecution.queueSubtitleGeneration(row, {
        lang: subtitleLang,
        label: subtitleLabel,
        model,
        audioStreamIndex,
        audioChannelIndex,
        turkishAiCorrect,
        useZemberekLexicon,
        subtitleBackend,
        sourceVersionId,
        inputPath
      });
      return res.status(202).json({
        jobId: job.jobId,
        status: job.status,
        subtitleLang,
        subtitleLabel,
        model,
        audioStreamIndex,
        audioChannelIndex,
        turkishAiCorrect: job.turkishAiCorrect,
        useZemberekLexicon: Boolean(job.useZemberekLexicon),
        subtitleBackend: normalizeSubtitleBackend(job.subtitleBackend || job.subtitleBackendRequested),
        warning: String(job.warning || '')
      });
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to generate subtitle' });
    }
  });

  app.post('/api/assets/:id/subtitles/translate', async (req, res) => {
    try {
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) {
        return res.status(loaded.status).json({ error: loaded.error });
      }
      const row = loaded.row;
      if (!isSubtitleMediaCandidate(row)) {
        return res.status(400).json({ error: 'Subtitle translation is supported only for video or audio assets' });
      }
      if (typeof queueSubtitleTranslationJob !== 'function') {
        return res.status(500).json({ error: 'Subtitle translation service is not available' });
      }
      const settings = typeof getAdminSettings === 'function' ? await getAdminSettings() : {};
      const modelConfig = settings?.aiModels?.subtitleTranslation || {};
      if (modelConfig.enabled === false) {
        return res.status(400).json({ error: 'Subtitle translation model is disabled' });
      }
      const job = aiExecution.queueSubtitleTranslation(row, {
        sourceSubtitleUrl: req.body?.subtitleUrl,
        targetLang: req.body?.targetLang || 'tr',
        label: req.body?.label,
        batchSize: req.body?.batchSize,
        modelConfig
      });
      return res.status(202).json({
        jobId: job.jobId,
        status: job.status,
        sourceSubtitleUrl: job.sourceSubtitleUrl || '',
        subtitleLang: job.subtitleLang || 'tr',
        subtitleLabel: job.subtitleLabel || '',
        model: job.model || '',
        subtitleBackend: normalizeSubtitleBackend(job.subtitleBackend || job.subtitleBackendRequested),
        warning: String(job.warning || '')
      });
    } catch (error) {
      return res.status(500).json({ error: String(error?.message || 'Failed to translate subtitle') });
    }
  });
  
  app.get('/api/subtitle-jobs/:jobId', async (req, res) => {
    const job = subtitleJobs.get(String(req.params.jobId || '').trim());
    if (job) {
      const loaded = await loadVisibleAssetRow(req, job.assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      return res.json({
        jobId: job.jobId,
        assetId: job.assetId,
        status: job.status,
        subtitleUrl: job.subtitleUrl || '',
        subtitleLang: job.subtitleLang || '',
        subtitleLabel: job.subtitleLabel || '',
        model: job.model || '',
        turkishAiCorrect: Boolean(job.turkishAiCorrect),
        useZemberekLexicon: Boolean(job.useZemberekLexicon),
        subtitleBackend: normalizeSubtitleBackend(job.subtitleBackend || job.subtitleBackendRequested),
        warning: String(job.warning || ''),
        asset: job.asset || null,
        error: job.error || '',
        startedAt: job.startedAt,
        updatedAt: job.updatedAt,
        finishedAt: job.finishedAt || ''
      });
    }
    try {
      const persisted = await getMediaProcessingJobById(req.params.jobId, 'subtitle');
      if (!persisted) return res.status(404).json({ error: 'Subtitle job not found' });
      const mapped = mapSubtitleJobFromDbRow(persisted);
      const loaded = await loadVisibleAssetRow(req, mapped.assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      return res.json(mapped);
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to load subtitle job' });
    }
  });

  app.get('/api/assets/:id/photo-ocr/text', async (req, res) => {
    try {
      res.set('Cache-Control', 'private, no-store');
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });

      const sourceVersionId = String(req.query.sourceVersionId || '').trim();
      const dc = loaded.row.dc_metadata || {};
      const items = sanitizePhotoOcrItems(dc.photoOcrItems);
      const latest = items.findLast((item) => item.sourceVersionId === sourceVersionId);
      const legacy = !sourceVersionId && !items.length;
      const ocrUrl = latest?.ocrUrl || (legacy ? String(dc.photoOcrUrl || '').trim() : '');
      if (!ocrUrl) return res.json({ text: '', ocrLabel: '' });

      const filePath = publicUploadUrlToAbsolutePath(ocrUrl);
      if (!isUploadArtifactPath(filePath, 'ocr') || path.extname(filePath).toLowerCase() !== '.txt') {
        return res.status(404).json({ error: 'Photo OCR text file not found' });
      }
      const text = await fs.promises.readFile(filePath, 'utf8');
      return res.json({ text, ocrLabel: latest?.ocrLabel || String(dc.photoOcrLabel || '').trim() });
    } catch (error) {
      if (error?.code === 'ENOENT') return res.status(404).json({ error: 'Photo OCR text file not found' });
      return res.status(500).json({ error: 'Failed to load photo OCR text' });
    }
  });

  app.post('/api/assets/:id/photo-ocr/extract', async (req, res) => {
    try {
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) {
        return res.status(loaded.status).json({ error: loaded.error });
      }
      const row = loaded.row;
      const sourceVersionId = String(req.body?.sourceVersionId || '').trim();
      let photoInputPath = '';
      let sourceFileName = '';
      let sourceType = '';
      if (sourceVersionId) {
        const versionResult = await pool.query(
          `SELECT version_id, action_type, snapshot_source_path, snapshot_media_url,
                  snapshot_mime_type, snapshot_file_name
           FROM asset_versions WHERE asset_id = $1 AND version_id = $2`,
          [req.params.id, sourceVersionId]
        );
        const version = versionResult.rows[0];
        if (!version || String(version.action_type || '').toLowerCase() !== 'attachment') {
          return res.status(404).json({ error: 'Image attachment not found' });
        }
        if (!String(version.snapshot_mime_type || '').toLowerCase().startsWith('image/')) {
          return res.status(400).json({ error: 'Photo OCR is supported only for image attachments' });
        }
        sourceFileName = String(version.snapshot_file_name || '').trim();
        sourceType = 'attachment';
        photoInputPath = String(version.snapshot_source_path || '').trim();
        if (!photoInputPath || !fs.existsSync(photoInputPath)) {
          const resolved = publicUploadUrlToAbsolutePath(String(version.snapshot_media_url || '').trim());
          photoInputPath = resolved && fs.existsSync(resolved) ? resolved : '';
        }
      } else if (!isPhotoCandidate(row)) {
        return res.status(400).json({ error: 'Photo OCR is supported only for image assets' });
      }
      if (typeof extractPhotoOcrToText !== 'function' || typeof saveAssetPhotoOcrMetadata !== 'function') {
        return res.status(500).json({ error: 'Photo OCR service is not available' });
      }

      const inputPath = photoInputPath || resolvePhotoOcrInputPath(row);
      if (!inputPath) return res.status(404).json({ error: 'Photo source file not found' });

      if (typeof queuePhotoOcrJob !== 'function') {
        return res.status(500).json({ error: 'Photo OCR job queue is not available' });
      }
      const job = queuePhotoOcrJob(row, {
        inputPath,
        ocrLang: String(req.body?.ocrLang || 'eng+tur').trim() || 'eng+tur',
        ocrLabel: String(req.body?.ocrLabel || '').trim(),
        sourceVersionId,
        sourceType,
        sourceFileName: sourceFileName || String(row.file_name || row.title || 'photo')
      });
      return res.status(202).json({
        ok: true,
        jobId: job.jobId,
        assetId: job.assetId,
        status: job.status,
        progress: job.progress,
        progressPhase: job.progressPhase
      });
    } catch (error) {
      return res.status(500).json({ error: String(error?.message || 'Photo OCR extraction failed').slice(0, 900) });
    }
  });

  app.get('/api/assets/:id/photo-ocr/jobs/:jobId', async (req, res) => {
    try {
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      const jobId = String(req.params.jobId || '').trim();
      const memoryJob = photoOcrJobs?.get(jobId);
      const persisted = memoryJob ? null : await getMediaProcessingJobById(jobId, 'photo_ocr');
      if (memoryJob && String(memoryJob.assetId) !== String(req.params.id)) {
        return res.status(404).json({ error: 'Photo OCR job not found' });
      }
      if (!memoryJob && (!persisted || String(persisted.asset_id || '') !== String(req.params.id))) {
        return res.status(404).json({ error: 'Photo OCR job not found' });
      }
      const resultPayload = persisted?.result_payload && typeof persisted.result_payload === 'object'
        ? persisted.result_payload
        : {};
      const status = String(memoryJob?.status || persisted?.status || 'queued');
      const ocrUrl = String(memoryJob?.resultUrl || resultPayload.resultUrl || '').trim();
      let text = '';
      if (status === 'completed' && ocrUrl) {
        const resultPath = memoryJob?.resultPath || publicUploadUrlToAbsolutePath(ocrUrl);
        try { if (resultPath) text = fs.readFileSync(resultPath, 'utf8'); } catch (_error) {}
      }
      return res.json({
        jobId,
        assetId: String(req.params.id),
        status,
        progress: Number(memoryJob?.progress ?? persisted?.progress ?? 0),
        progressPhase: String(memoryJob?.progressPhase || resultPayload.progressPhase || ''),
        error: String(memoryJob?.error || persisted?.error_text || ''),
        ocrUrl,
        ocrLabel: String(memoryJob?.ocrLabel || resultPayload.ocrLabel || ''),
        ocrEngine: String(memoryJob?.ocrEngine || resultPayload.ocrEngine || ''),
        lineCount: Number(memoryJob?.lineCount ?? resultPayload.lineCount ?? 0),
        segmentCount: Number(memoryJob?.segmentCount ?? resultPayload.segmentCount ?? 0),
        text,
        asset: status === 'completed' ? mapAssetRow(loaded.row) : undefined
      });
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to load photo OCR job' });
    }
  });
  
  app.post('/api/assets/:id/video-ocr/extract', async (req, res) => {
    try {
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) {
        return res.status(loaded.status).json({ error: loaded.error });
      }
      const row = loaded.row;
      if (!isVideoCandidate({ mimeType: row.mime_type, fileName: row.file_name, declaredType: row.type })) {
        return res.status(400).json({ error: 'OCR extraction is supported only for video assets' });
      }
      const rawOcrStartSec = req.body?.ocrStartSec;
      const rawOcrEndSec = req.body?.ocrEndSec;
      const ocrStartSec = rawOcrStartSec !== null && rawOcrStartSec !== undefined && String(rawOcrStartSec).trim() !== '' && Number.isFinite(Number(rawOcrStartSec))
        ? Math.max(0, Number(rawOcrStartSec))
        : null;
      const ocrEndSec = rawOcrEndSec !== null && rawOcrEndSec !== undefined && String(rawOcrEndSec).trim() !== '' && Number.isFinite(Number(rawOcrEndSec))
        ? Math.max(0, Number(rawOcrEndSec))
        : null;
      if ((ocrStartSec === null) !== (ocrEndSec === null)
        || (ocrStartSec !== null && ocrEndSec !== null && ocrEndSec <= ocrStartSec)) {
        return res.status(400).json({ error: "OCR range is invalid. 'ocrEndSec' must be greater than 'ocrStartSec'." });
      }
  
      const sourceVersionId = String(req.body?.sourceVersionId || row.default_version_id || '').trim();
      let inputPath = '';
      if (sourceVersionId) {
        const versionResult = await pool.query(
          `SELECT snapshot_source_path, snapshot_media_url, snapshot_mime_type
           FROM asset_versions WHERE asset_id = $1 AND version_id = $2 LIMIT 1`,
          [row.id, sourceVersionId]
        );
        const version = versionResult.rows?.[0];
        if (!version) return res.status(404).json({ error: 'Selected media version was not found' });
        if (!String(version.snapshot_mime_type || '').toLowerCase().startsWith('video/')) {
          return res.status(400).json({ error: 'Selected version is not a video' });
        }
        inputPath = String(version.snapshot_source_path || '').trim();
        if (!inputPath || !fs.existsSync(inputPath)) inputPath = publicUploadUrlToAbsolutePath(version.snapshot_media_url);
        if (!inputPath || !fs.existsSync(inputPath)) return res.status(404).json({ error: 'Selected media version file is missing' });
      }
      const job = aiExecution.queueVideoOcr(row, {
        sourceVersionId,
        inputPath,
        intervalSec: req.body?.intervalSec,
        ocrLang: req.body?.ocrLang,
        ocrPreset: req.body?.ocrPreset,
        ocrLabel: req.body?.ocrLabel,
        ocrEngine: req.body?.ocrEngine,
        advancedMode: req.body?.advancedMode,
        turkishAiCorrect: req.body?.turkishAiCorrect,
        useZemberekLexicon: req.body?.useZemberekLexicon,
        preprocessProfile: req.body?.preprocessProfile,
        enableBlurFilter: req.body?.enableBlurFilter,
        blurThreshold: req.body?.blurThreshold,
        enableRegionMode: req.body?.enableRegionMode,
        tickerHeightPct: req.body?.tickerHeightPct,
        ignoreStaticOverlays: req.body?.ignoreStaticOverlays,
        ignorePhrases: req.body?.ignorePhrases,
        minDisplaySec: req.body?.minDisplaySec,
        mergeGapSec: req.body?.mergeGapSec,
        ocrStartSec,
        ocrEndSec,
        enableSceneSampling: req.body?.enableSceneSampling,
        sceneThreshold: req.body?.sceneThreshold,
        maxSceneFrames: req.body?.maxSceneFrames,
        sceneMinGapSec: req.body?.sceneMinGapSec
      });
      return res.status(202).json({
        jobId: job.jobId,
        status: job.status,
        intervalSec: job.intervalSec,
        ocrLang: job.ocrLang,
        ocrPreset: job.ocrPreset,
        ocrLabel: job.ocrLabel,
        ocrEngine: job.ocrEngine,
        mode: job.mode,
        advancedMode: job.advancedMode,
        turkishAiCorrect: job.turkishAiCorrect,
        useZemberekLexicon: Boolean(job.useZemberekLexicon),
        preprocessProfile: job.preprocessProfile,
        enableBlurFilter: job.enableBlurFilter,
        blurThreshold: job.blurThreshold,
        enableRegionMode: job.enableRegionMode,
        tickerHeightPct: job.tickerHeightPct,
        ignoreStaticOverlays: job.ignoreStaticOverlays,
        ignorePhrases: job.ignorePhrases,
        minDisplaySec: job.minDisplaySec,
        mergeGapSec: job.mergeGapSec,
        ocrStartSec: job.ocrStartSec,
        ocrEndSec: job.ocrEndSec,
        enableSceneSampling: job.enableSceneSampling,
        sceneThreshold: job.sceneThreshold,
        maxSceneFrames: job.maxSceneFrames,
        sceneMinGapSec: job.sceneMinGapSec
      });
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to queue video OCR extraction' });
    }
  });
  
  app.get('/api/video-ocr-jobs/:jobId', async (req, res) => {
    const job = videoOcrJobs.get(String(req.params.jobId || '').trim());
    if (job) {
      const loaded = await loadVisibleAssetRow(req, job.assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      return res.json({
        jobId: job.jobId,
        assetId: job.assetId,
        status: job.status,
        intervalSec: job.intervalSec,
        ocrLang: job.ocrLang,
        ocrPreset: job.ocrPreset,
        ocrEngine: job.ocrEngine,
        requestedEngine: job.requestedEngine,
        resultUrl: job.resultUrl || '',
        downloadUrl: job.resultUrl ? `/api/video-ocr-jobs/${encodeURIComponent(job.jobId)}/download` : '',
        resultLabel: job.resultLabel || '',
        lineCount: Number(job.lineCount || 0),
        segmentCount: Number(job.segmentCount || 0),
        mode: String(job.mode || 'basic'),
        advancedMode: Boolean(job.advancedMode),
        turkishAiCorrect: Boolean(job.turkishAiCorrect),
        useZemberekLexicon: Boolean(job.useZemberekLexicon),
        preprocessProfile: String(job.preprocessProfile || 'light'),
        enableBlurFilter: Boolean(job.enableBlurFilter),
        blurThreshold: Number(job.blurThreshold || 0),
        enableRegionMode: Boolean(job.enableRegionMode),
        tickerHeightPct: Number(job.tickerHeightPct || 0),
        ignoreStaticOverlays: Boolean(job.ignoreStaticOverlays),
        ignorePhrases: String(job.ignorePhrases || ''),
        detectedStaticPhrases: Array.isArray(job.detectedStaticPhrases) ? job.detectedStaticPhrases : [],
        skippedBlur: Number(job.skippedBlur || 0),
        sceneFrameCount: Number(job.sceneFrameCount || 0),
        droppedSceneFrames: Number(job.droppedSceneFrames || 0),
        patchedPeriodicFrames: Number(job.patchedPeriodicFrames || 0),
        keptSceneFrames: Number(job.keptSceneFrames || 0),
        minDisplaySec: Number(job.minDisplaySec || 0),
        mergeGapSec: Number(job.mergeGapSec || 0),
        enableSceneSampling: Boolean(job.enableSceneSampling),
        sceneThreshold: Number(job.sceneThreshold || 0),
        maxSceneFrames: Number(job.maxSceneFrames || 0),
        sceneMinGapSec: Number(job.sceneMinGapSec || 0),
        warning: job.warning || '',
        error: job.error || '',
        startedAt: job.startedAt,
        updatedAt: job.updatedAt,
        finishedAt: job.finishedAt || ''
      });
    }
    try {
      const persisted = await getMediaProcessingJobById(req.params.jobId, 'video_ocr');
      if (!persisted) return res.status(404).json({ error: 'Video OCR job not found' });
      const mapped = mapVideoOcrJobFromDbRow(persisted);
      const loaded = await loadVisibleAssetRow(req, mapped.assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      return res.json(mapped);
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to load video OCR job' });
    }
  });
  
  app.get('/api/assets/:id/video-ocr/latest', async (req, res) => {
    try {
      const assetId = String(req.params.id || '').trim();
      if (!assetId) return res.status(400).json({ error: 'Asset id is required' });
      const latest = getLatestVideoOcrJobForAsset(assetId);
      if (latest) {
        return res.json({
          source: 'memory',
          jobId: latest.jobId,
          assetId: latest.assetId,
          status: latest.status,
          intervalSec: latest.intervalSec,
          ocrLang: latest.ocrLang,
          ocrPreset: latest.ocrPreset,
          ocrEngine: latest.ocrEngine,
          requestedEngine: latest.requestedEngine,
          resultUrl: latest.resultUrl || '',
          downloadUrl: latest.resultUrl ? `/api/video-ocr-jobs/${encodeURIComponent(latest.jobId)}/download` : '',
          resultLabel: latest.resultLabel || '',
          lineCount: Number(latest.lineCount || 0),
          segmentCount: Number(latest.segmentCount || 0),
          mode: String(latest.mode || 'basic'),
          advancedMode: Boolean(latest.advancedMode),
          turkishAiCorrect: Boolean(latest.turkishAiCorrect),
          useZemberekLexicon: Boolean(latest.useZemberekLexicon),
          preprocessProfile: String(latest.preprocessProfile || 'light'),
          enableBlurFilter: Boolean(latest.enableBlurFilter),
          blurThreshold: Number(latest.blurThreshold || 0),
          enableRegionMode: Boolean(latest.enableRegionMode),
          tickerHeightPct: Number(latest.tickerHeightPct || 0),
          ignoreStaticOverlays: Boolean(latest.ignoreStaticOverlays),
          ignorePhrases: String(latest.ignorePhrases || ''),
          skippedBlur: Number(latest.skippedBlur || 0),
          sceneFrameCount: Number(latest.sceneFrameCount || 0),
          droppedSceneFrames: Number(latest.droppedSceneFrames || 0),
          patchedPeriodicFrames: Number(latest.patchedPeriodicFrames || 0),
          keptSceneFrames: Number(latest.keptSceneFrames || 0),
          minDisplaySec: Number(latest.minDisplaySec || 0),
          mergeGapSec: Number(latest.mergeGapSec || 0),
          enableSceneSampling: Boolean(latest.enableSceneSampling),
          sceneThreshold: Number(latest.sceneThreshold || 0),
          maxSceneFrames: Number(latest.maxSceneFrames || 0),
          sceneMinGapSec: Number(latest.sceneMinGapSec || 0),
          warning: latest.warning || '',
          error: latest.error || '',
          startedAt: latest.startedAt,
          updatedAt: latest.updatedAt,
          finishedAt: latest.finishedAt || ''
        });
      }
  
      // Job persistence was added after the older dc_metadata OCR fields. If the
      // table/migration is unavailable, keep the endpoint usable from metadata.
      let persistedLatest = null;
      try {
        persistedLatest = await getLatestMediaProcessingJobForAsset(assetId, 'video_ocr');
      } catch (error) {
        console.error('video-ocr-latest-persistence-error', {
          assetId,
          message: String(error?.message || error).slice(0, 500)
        });
      }
      if (persistedLatest) {
        const mapped = mapVideoOcrJobFromDbRow(persistedLatest);
        return res.json({
          source: 'db_job',
          ...mapped
        });
      }
  
      const loaded = await loadVisibleAssetRow(req, assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      const row = loaded.row;
      const dc = row.dc_metadata && typeof row.dc_metadata === 'object' ? row.dc_metadata : {};
      const items = sanitizeVideoOcrItems(dc.videoOcrItems);
      if (!items.length) return res.status(404).json({ error: 'Video OCR job not found' });
      const last = items[items.length - 1];
      return res.json({
        source: 'db',
        jobId: '',
        assetId,
        status: 'completed',
        ocrEngine: last.ocrEngine,
        resultUrl: last.ocrUrl,
        downloadUrl: '',
        resultLabel: last.ocrLabel,
        lineCount: Number(last.lineCount || 0),
        segmentCount: Number(last.segmentCount || 0),
        mode: '',
        warning: '',
        error: '',
        startedAt: '',
        updatedAt: String(last.createdAt || ''),
        finishedAt: String(last.createdAt || ''),
        saved: true
      });
    } catch (error) {
      console.error('video-ocr-latest-error', {
        assetId: String(req.params.id || '').trim(),
        requestId: String(req.id || req.headers?.['x-request-id'] || '').trim(),
        message: String(error?.message || error).slice(0, 700),
        stack: String(error?.stack || '').split('\n').slice(0, 4).join('\n')
      });
      return res.status(500).json({ error: 'Failed to load latest OCR job' });
    }
  });

  app.get('/api/assets/:id/video-ocr/search', async (req, res) => {
    try {
      const assetId = String(req.params.id || '').trim();
      const query = String(req.query.q || '').trim();
      const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 30));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      if (!assetId) return res.status(400).json({ error: 'Asset id is required' });
      if (!query) return res.status(400).json({ error: 'q is required' });

      const loaded = await loadVisibleAssetRow(req, assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      const row = loaded.row;
      const hasOcrSources = Boolean(
        String(row.dc_metadata?.videoOcrUrl || row.dc_metadata?.photoOcrUrl || '').trim()
        || (Array.isArray(row.dc_metadata?.videoOcrItems) && row.dc_metadata.videoOcrItems.length)
        || (Array.isArray(row.dc_metadata?.photoOcrItems) && row.dc_metadata.photoOcrItems.length)
      );
      if (!isVideoCandidate({ mimeType: row.mime_type, fileName: row.file_name, declaredType: row.type }) && !hasOcrSources) {
        return res.status(400).json({ error: 'OCR search is supported only for video assets or assets with image OCR attachments' });
      }

      const search = await searchOcrMatchesForAssetRow(row, query, offset + limit + 1);
      const allMatches = Array.isArray(search.matches) ? search.matches : [];
      const { visible, page } = paginateMatches(allMatches, offset, limit);
      return res.json({
        query,
        ocrUrl: search.ocrUrl || '',
        matches: visible,
        page: { ...page, query: String(search.highlightQuery || query).trim() || query },
        didYouMean: String(search.didYouMean || '').trim(),
        fuzzyUsed: Boolean(search.fuzzyUsed),
        highlightQuery: String(search.highlightQuery || query).trim() || query
      });
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to search OCR matches' });
    }
  });
  
  app.post('/api/assets/:id/video-ocr/save', async (req, res) => {
    try {
      const assetId = String(req.params.id || '').trim();
      if (!assetId) return res.status(400).json({ error: 'Asset id is required' });
      const loaded = await loadVisibleAssetRow(req, assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      const row = loaded.row;
      if (!isVideoCandidate({ mimeType: row.mime_type, fileName: row.file_name, declaredType: row.type })) {
        return res.status(400).json({ error: 'OCR save is supported only for video assets' });
      }
      const requestedJobId = String(req.body?.jobId || '').trim();
      let job = requestedJobId ? videoOcrJobs.get(requestedJobId) : getLatestVideoOcrJobForAsset(assetId);
      if (!job) {
        const persisted = requestedJobId
          ? await getMediaProcessingJobById(requestedJobId, 'video_ocr')
          : await getLatestMediaProcessingJobForAsset(assetId, 'video_ocr');
        if (persisted && String(persisted.asset_id || '') === assetId) {
          const mapped = mapVideoOcrJobFromDbRow(persisted);
          job = {
            jobId: mapped.jobId,
            assetId: mapped.assetId,
            status: mapped.status,
            resultUrl: mapped.resultUrl,
            resultLabel: mapped.resultLabel,
            lineCount: mapped.lineCount,
            segmentCount: mapped.segmentCount,
            ocrEngine: mapped.ocrEngine,
            requestedEngine: mapped.requestedEngine,
            ocrLang: mapped.ocrLang
          };
        }
      }
      if (!job || String(job.assetId || '') !== assetId) {
        return res.status(404).json({ error: 'Video OCR job not found for this asset' });
      }
      if (String(job.status || '') !== 'completed') {
        return res.status(409).json({ error: 'OCR job is not completed yet' });
      }
      if (!String(job.resultUrl || '').trim()) {
        return res.status(409).json({ error: 'OCR output file is not ready yet' });
      }
  
      const saved = await saveAssetVideoOcrMetadata(assetId, row, job);
      return res.json({
        ok: true,
        savedItem: saved.item,
        asset: mapAssetRow(saved.row)
      });
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to save OCR result to database' });
    }
  });

  app.patch('/api/assets/:id/video-ocr', async (req, res) => {
    try {
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      const row = loaded.row;
      if (!isVideoCandidate({ mimeType: row.mime_type, fileName: row.file_name, declaredType: row.type })) {
        return res.status(400).json({ error: 'OCR selection is supported only for video assets' });
      }
      const itemId = String(req.body?.itemId || '').trim();
      if (!itemId) return res.status(400).json({ error: 'itemId is required' });
      const dc = row.dc_metadata && typeof row.dc_metadata === 'object' ? row.dc_metadata : {};
      const items = sanitizeVideoOcrItems(dc.videoOcrItems);
      const selected = items.find((item) => String(item.id || '') === itemId);
      if (!selected) return res.status(404).json({ error: 'OCR item not found' });
      const updatedDc = {
        ...dc,
        videoOcrUrl: String(selected.ocrUrl || '').trim(),
        videoOcrLabel: String(selected.ocrLabel || '').trim(),
        videoOcrEngine: String(selected.ocrEngine || '').trim(),
        videoOcrLineCount: Math.max(0, Number(selected.lineCount) || 0),
        videoOcrSegmentCount: Math.max(0, Number(selected.segmentCount) || 0),
        videoOcrItems: items
      };
      const updated = await pool.query(
        'UPDATE assets SET dc_metadata = $2::jsonb WHERE id = $1 RETURNING *',
        [req.params.id, JSON.stringify(updatedDc)]
      );
      return res.json({ ok: true, asset: mapAssetRow(updated.rows[0]) });
    } catch (error) {
      console.error(`Failed to activate OCR for asset ${req.params.id}: ${error?.message || error}`);
      return res.status(500).json({ error: 'Failed to activate OCR result' });
    }
  });

  app.delete('/api/assets/:id/video-ocr', requireAssetDelete, async (req, res) => {
    try {
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      const row = loaded.row;
      if (!isVideoCandidate({ mimeType: row.mime_type, fileName: row.file_name, declaredType: row.type })) {
        return res.status(400).json({ error: 'OCR removal is supported only for video assets' });
      }
      const itemId = String(req.body?.itemId || '').trim();
      if (!itemId) return res.status(400).json({ error: 'itemId is required' });
      const dc = row.dc_metadata && typeof row.dc_metadata === 'object' ? row.dc_metadata : {};
      const items = sanitizeVideoOcrItems(dc.videoOcrItems);
      const target = items.find((item) => String(item.id || '') === itemId);
      if (!target) return res.status(404).json({ error: 'OCR item not found' });
      const nextItems = items.filter((item) => String(item.id || '') !== itemId);
      const previousActive = String(dc.videoOcrUrl || '').trim();
      const nextActive = nextItems.find((item) => String(item.ocrUrl || '').trim() === previousActive)
        || nextItems[nextItems.length - 1]
        || null;
      const updatedDc = {
        ...dc,
        videoOcrUrl: nextActive ? String(nextActive.ocrUrl || '').trim() : '',
        videoOcrLabel: nextActive ? String(nextActive.ocrLabel || '').trim() : '',
        videoOcrEngine: nextActive ? String(nextActive.ocrEngine || '').trim() : '',
        videoOcrLineCount: nextActive ? Math.max(0, Number(nextActive.lineCount) || 0) : 0,
        videoOcrSegmentCount: nextActive ? Math.max(0, Number(nextActive.segmentCount) || 0) : 0,
        videoOcrItems: nextItems
      };
      const updated = await pool.query(
        'UPDATE assets SET dc_metadata = $2::jsonb, updated_at = $3 WHERE id = $1 RETURNING *',
        [req.params.id, JSON.stringify(updatedDc), new Date().toISOString()]
      );
      const targetUrl = String(target.ocrUrl || '').trim();
      await pool.query(
        'DELETE FROM asset_ocr_segments WHERE asset_id = $1 AND ocr_url = $2',
        [req.params.id, targetUrl]
      );
      await pool.query(
        `DELETE FROM media_processing_jobs
         WHERE asset_id = $1
           AND job_type = 'video_ocr'
           AND COALESCE(result_payload->>'resultUrl', '') = $2`,
        [req.params.id, targetUrl]
      );
      for (const [jobId, job] of videoOcrJobs.entries()) {
        if (String(job?.assetId || '') === String(req.params.id) && String(job?.resultUrl || '').trim() === targetUrl) {
          videoOcrJobs.delete(jobId);
        }
      }
      const filePath = publicUploadUrlToAbsolutePath(targetUrl);
      const cleanup = filePath ? cleanupAssetFiles([filePath]) : { removed: [], failed: [] };
      if (cleanup.failed.length) {
        console.error(`Failed to delete OCR file for asset ${req.params.id}: ${cleanup.failed[0]?.message || 'unlink failed'}`);
        return res.status(500).json({ error: 'OCR record was removed but its disk file could not be deleted' });
      }
      return res.json({ ok: true, removed: target.ocrUrl || '', asset: mapAssetRow(updated.rows[0]) });
    } catch (error) {
      console.error(`Failed to remove OCR for asset ${req.params.id}: ${error?.message || error}`);
      return res.status(500).json({ error: 'Failed to remove OCR result' });
    }
  });
  
  app.get('/api/video-ocr-jobs/:jobId/download', async (req, res) => {
    const jobId = String(req.params.jobId || '').trim();
    const inMemory = videoOcrJobs.get(jobId);
    const serve = async (jobLike) => {
      const assetId = String(jobLike.assetId || jobLike.asset_id || '').trim();
      if (assetId) {
        const loaded = await loadVisibleAssetRow(req, assetId);
        if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      }
      if (String(jobLike.status || '') !== 'completed') {
        return res.status(409).json({ error: 'OCR file is not ready yet' });
      }
      const filePath = String(jobLike.resultPath || '').trim() || publicUploadUrlToAbsolutePath(jobLike.resultUrl);
      if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'OCR file not found' });
      }
      const fileName = String(jobLike.resultLabel || path.basename(filePath) || 'video-ocr.txt').trim() || 'video-ocr.txt';
      return res.download(filePath, fileName, (error) => {
        if (error) return;
        if (inMemory) {
          safeRmDir(inMemory.frameDir);
          inMemory.frameDir = '';
          inMemory.updatedAt = new Date().toISOString();
        }
      });
    };
    if (inMemory) return serve(inMemory);
    try {
      const row = await getMediaProcessingJobById(jobId, 'video_ocr');
      if (!row) return res.status(404).json({ error: 'Video OCR job not found' });
      const mapped = mapVideoOcrJobFromDbRow(row);
      return serve({
        assetId: mapped.assetId,
        status: mapped.status,
        resultUrl: mapped.resultUrl,
        resultPath: '',
        resultLabel: mapped.resultLabel
      });
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to load OCR job download info' });
    }
  });
  
  app.patch('/api/assets/:id/subtitles', async (req, res) => {
    try {
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) {
        return res.status(loaded.status).json({ error: loaded.error });
      }
      const row = loaded.row;
      if (!isSubtitleMediaCandidate(row)) {
        return res.status(400).json({ error: 'Subtitles are supported only for video or audio assets' });
      }
  
      const dc = row.dc_metadata && typeof row.dc_metadata === 'object' ? row.dc_metadata : {};
      const storedItems = sanitizeSubtitleItems(dc.subtitleItems);
      const embeddedItems = sanitizeSubtitleItems(dc.embeddedSubtitleItems);
      const items = [...storedItems, ...embeddedItems];
      const requestedUrl = String(req.body?.subtitleUrl || '').trim();
      const subtitleUrl = requestedUrl || String(dc.subtitleUrl || '').trim();
      if (!subtitleUrl) return res.status(400).json({ error: 'No subtitle found for this asset' });
      const selected = items.find((item) => item.subtitleUrl === subtitleUrl);
      if (!selected) return res.status(400).json({ error: 'Subtitle item not found' });
      if (selected.sourceType === 'embedded' && selected.sourcePlayable === false) return res.status(415).json({ error: 'This embedded subtitle format cannot be displayed as text yet' });

      const subtitleLang = normalizeSubtitleLang(req.body?.lang || selected.subtitleLang || 'tr');
      const subtitleLabel = String(req.body?.label || selected.subtitleLabel || '').trim() || 'subtitle';
      const makeDefault = req.body?.setDefault === true;
      const originalVersionId = await getOriginalSubtitleVersionId(pool, req.params.id);
      const updatedItems = items.map((item) => {
        if (item.subtitleUrl !== subtitleUrl) return item;
        return {
          ...item,
          subtitleLang,
          subtitleLabel
        };
      });
      const updatedDc = {
        ...dc,
        subtitleUrl,
        subtitleLang,
        subtitleLabel,
        subtitleItems: updatedItems.filter((item) => item.sourceType !== 'embedded'),
        embeddedSubtitleItems: updatedItems.filter((item) => item.sourceType === 'embedded'),
        subtitleOriginalVersionId: originalVersionId,
        subtitleDefaultsByVersion: updateSubtitleDefaults(
          dc,
          items,
          updatedItems,
          originalVersionId,
          makeDefault ? updatedItems.find((item) => item.subtitleUrl === subtitleUrl) : null
        ),
        subtitleActiveByLang: setActiveSubtitleForLanguage(
          resolveSubtitleActiveByLang(dc, updatedItems),
          updatedItems.find((item) => item.subtitleUrl === subtitleUrl)
        )
      };
      const updatedResult = await pool.query(
        `
          UPDATE assets
          SET dc_metadata = $2::jsonb
          WHERE id = $1
          RETURNING *
        `,
        [req.params.id, JSON.stringify(updatedDc)]
      );
      const updatedRow = updatedResult.rows[0];
      // Activating or renaming a track does not change its indexed language.
      if (subtitleLang !== normalizeSubtitleLang(selected.subtitleLang)) {
        try {
          await pool.query(
            `
              UPDATE subtitle_tracks
              SET lang = $3,
                  updated_at = NOW()
              WHERE asset_id = $1
                AND subtitle_url = $2
            `,
            [req.params.id, subtitleUrl, subtitleLang]
          );
          await pool.query(
            `
              UPDATE asset_subtitle_cues
              SET lang = $3
              WHERE subtitle_track_id = (
                SELECT id FROM subtitle_tracks
                WHERE asset_id = $1 AND subtitle_url = $2
              )
            `,
            [req.params.id, subtitleUrl, subtitleLang]
          );
        } catch (_error) {}
      }
      return res.json({
        subtitleUrl,
        subtitleLang,
        subtitleLabel,
        asset: mapAssetRow(updatedRow)
      });
    } catch (error) {
      console.error(`Failed to update subtitle metadata for asset ${req.params.id}: ${error?.message || error}`);
      return res.status(500).json({ error: 'Failed to update subtitle metadata' });
    }
  });
  
  app.delete('/api/assets/:id/subtitles', requireAssetDelete, async (req, res) => {
    try {
      const loaded = await loadVisibleAssetRow(req, req.params.id);
      if (loaded.status !== 200) {
        return res.status(loaded.status).json({ error: loaded.error });
      }
      const row = loaded.row;
      if (!isSubtitleMediaCandidate(row)) {
        return res.status(400).json({ error: 'Subtitles are supported only for video or audio assets' });
      }
  
      const dc = row.dc_metadata && typeof row.dc_metadata === 'object' ? row.dc_metadata : {};
      const subtitleUrl = String(req.body?.subtitleUrl || '').trim();
      if (!subtitleUrl) return res.status(400).json({ error: 'subtitleUrl is required' });
  
      const items = sanitizeSubtitleItems(dc.subtitleItems);
      const exists = items.some((item) => item.subtitleUrl === subtitleUrl);
      if (!exists) return res.status(404).json({ error: 'Subtitle item not found' });
  
      const nextItems = items.filter((item) => item.subtitleUrl !== subtitleUrl);
      const originalVersionId = await getOriginalSubtitleVersionId(pool, req.params.id);
      let nextActive = String(dc.subtitleUrl || '').trim();
      if (nextActive === subtitleUrl) {
        nextActive = nextItems.length ? nextItems[nextItems.length - 1].subtitleUrl : '';
      }
      const activeItem = nextItems.find((item) => item.subtitleUrl === nextActive);
      const nextLang = activeItem ? normalizeSubtitleLang(activeItem.subtitleLang) : '';
      const nextLabel = activeItem ? String(activeItem.subtitleLabel || '').trim() : '';
  
      const updatedDc = {
        ...dc,
        subtitleUrl: nextActive,
        subtitleLang: nextLang,
        subtitleLabel: nextLabel,
        subtitleItems: nextItems,
        subtitleOriginalVersionId: originalVersionId,
        subtitleDefaultsByVersion: updateSubtitleDefaults(dc, items, nextItems, originalVersionId),
        subtitleActiveByLang: resolveSubtitleActiveByLang({
          ...dc,
          subtitleUrl: nextActive,
          subtitleLang: nextLang
        }, nextItems)
      };
      const updatedResult = await pool.query(
        `
          UPDATE assets
          SET dc_metadata = $2::jsonb,
              updated_at = $3
          WHERE id = $1
          RETURNING *
        `,
        [req.params.id, JSON.stringify(updatedDc), new Date().toISOString()]
      );
      try {
        await syncSubtitleCueIndexForAssetRow(updatedResult.rows[0]);
      } catch (_error) {}
  
      let removedFile = false;
      const filePath = publicUploadUrlToAbsolutePath(subtitleUrl);
      if (filePath && typeof cleanupAssetFiles === 'function') {
        const cleanup = cleanupAssetFiles([filePath]);
        removedFile = Array.isArray(cleanup?.removed) && cleanup.removed.length > 0;
      }
  
      return res.json({
        removed: subtitleUrl,
        removedFile,
        subtitleCuesCleared: !nextActive,
        asset: mapAssetRow(updatedResult.rows[0])
      });
    } catch (error) {
      console.error(`Failed to remove subtitle for asset ${req.params.id}: ${error?.message || error}`);
      return res.status(500).json({ error: 'Failed to remove subtitle' });
    }
  });
  
  app.get('/api/assets/:id/subtitles/search', async (req, res) => {
    try {
      const assetId = String(req.params.id || '').trim();
      const query = String(req.query.q || '').trim();
      const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 30));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      if (!assetId) return res.status(400).json({ error: 'Asset id is required' });
      if (!query) return res.status(400).json({ error: 'q is required' });
      if (query.length < 1) return res.json({ query, total: 0, matches: [], didYouMean: '', fuzzyUsed: false });
  
      const loaded = await loadVisibleAssetRow(req, assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      const row = loaded.row;
      if (!isSubtitleMediaCandidate(row)) {
        return res.status(400).json({ error: 'Subtitle search is supported only for video or audio assets' });
      }
      const dc = row.dc_metadata && typeof row.dc_metadata === 'object' ? row.dc_metadata : {};
      const subtitleUrl = String(dc.subtitleUrl || '').trim();
      if (!subtitleUrl) return res.status(400).json({ error: 'No active subtitle for this asset' });
  
      const subtitleSearch = await searchSubtitleMatchesForAssetRow(row, query, offset + limit + 1);
      const matches = Array.isArray(subtitleSearch.matches) ? subtitleSearch.matches : [];
      const paged = paginateMatches(matches, offset, limit);
      return res.json({
        query,
        total: matches.length,
        subtitleUrl: subtitleSearch.subtitleUrl || subtitleUrl,
        matches: paged.visible,
        page: {
          ...paged.page,
          query: String(subtitleSearch.highlightQuery || query).trim() || query
        },
        didYouMean: String(subtitleSearch.didYouMean || '').trim(),
        fuzzyUsed: Boolean(subtitleSearch.fuzzyUsed),
        highlightQuery: String(subtitleSearch.highlightQuery || query).trim() || query
      });
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to search subtitles' });
    }
  });
  
  app.get('/api/assets/:id/subtitles/suggest', async (req, res) => {
    try {
      const assetId = String(req.params.id || '').trim();
      const query = String(req.query.q || '').trim();
      const limit = Math.max(1, Math.min(20, Number(req.query.limit) || 8));
      if (!assetId) return res.status(400).json({ error: 'Asset id is required' });
      if (query.length < 3) return res.json([]);
  
      const loaded = await loadVisibleAssetRow(req, assetId);
      if (loaded.status !== 200) return res.status(loaded.status).json({ error: loaded.error });
      const row = loaded.row;
      const subtitleSearch = await searchSubtitleMatchesForAssetRow(row, query, limit);
      const matches = Array.isArray(subtitleSearch.matches) ? subtitleSearch.matches : [];
      return res.json(matches.slice(0, limit).map((item) => ({
        seq: Number(item.seq || 0),
        subtitleUrl: String(item.subtitleUrl || '').trim(),
        startSec: Number(item.startSec || 0),
        endSec: Number(item.endSec || 0),
        startTc: String(item.startTc || formatTimecode(Number(item.startSec || 0))),
        text: String(item.text || '')
      })));
    } catch (_error) {
      return res.status(500).json({ error: 'Failed to suggest subtitle matches' });
    }
  });
}

module.exports = {
  registerTextProcessingRoutes
};
