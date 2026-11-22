const { createProcessingJob, PROCESSING_TASKS } = require('./processingJobContract');

function createEmbeddedSubtitleService(options = {}) {
  const mediaOperations = options.mediaOperationsService;
  const storage = options.processingStorageService;
  const fs = options.fs || require('fs');
  const path = options.path || require('path');
  const nanoid = options.nanoid || (() => require('nanoid').nanoid());
  const application = String(options.application || '').trim().toLowerCase();
  if (!mediaOperations || typeof mediaOperations.execute !== 'function') throw new Error('Embedded subtitles require Media Operations');
  if (!storage || typeof storage.toReference !== 'function' || typeof storage.resolve !== 'function') throw new Error('Embedded subtitles require processing storage');
  if (!application) throw new Error('Embedded subtitle application is required');

  function createJob({ task, assetId, inputPath, output, options: jobOptions = {}, jobId = nanoid() }) {
    if (!fs.existsSync(inputPath)) throw new Error('Embedded subtitle input file was not found');
    return createProcessingJob({
      jobId,
      application,
      task,
      assetId,
      input: storage.toReference(inputPath, 'primary'),
      ...(output ? { output } : {}),
      options: jobOptions
    });
  }

  async function scan({ assetId, inputPath }) {
    const job = createJob({ task: PROCESSING_TASKS.VIDEO_SUBTITLE_PROBE, assetId, inputPath });
    const execution = await mediaOperations.execute(job);
    const streams = execution?.result?.streams;
    return Array.isArray(streams) ? streams : [];
  }

  async function extractToVtt({ assetId, inputPath, streamIndex }) {
    const index = Number(streamIndex);
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid embedded subtitle stream index');
    const jobId = nanoid();
    const output = storage.toReference(
      path.join(storage.getRoot('scratch'), 'embedded-subtitles', jobId, 'subtitle.vtt'),
      'scratch'
    );
    const job = createJob({
      jobId,
      task: PROCESSING_TASKS.VIDEO_SUBTITLE_EXTRACT,
      assetId,
      inputPath,
      output,
      options: { streamIndex: index }
    });
    let outputPath = '';
    try {
      const execution = await mediaOperations.execute(job);
      outputPath = storage.resolve(execution?.output || output);
      if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size <= 0) throw new Error('Embedded subtitle extraction produced an empty file');
      return fs.readFileSync(outputPath);
    } finally {
      const jobDir = storage.resolve({ storage: 'scratch', relativePath: `embedded-subtitles/${jobId}` });
      try { fs.rmSync(jobDir, { recursive: true, force: true }); } catch (_error) {}
    }
  }

  return Object.freeze({ scan, extractToVtt });
}

module.exports = { createEmbeddedSubtitleService };
