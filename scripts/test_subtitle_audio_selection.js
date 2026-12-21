const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const { registerTextProcessingRoutes } = require(path.join(root, 'src/routes/textProcessing.js'));
const serverSource = fs.readFileSync(path.join(root, 'src/server.js'), 'utf8');
const indexHelper = serverSource.match(/function normalizeOptionalMediaIndex\(value\) \{[\s\S]*?\n\}/)[0];
const normalizeOptionalMediaIndex = vm.runInNewContext(`(${indexHelper})`);

async function request(streams, body, language) {
  let handler;
  let queued;
  const app = {
    post(route, fn) { if (route === '/api/assets/:id/subtitles/generate') handler = fn; },
    get() {}, patch() {}, delete() {}
  };
  registerTextProcessingRoutes(app, {
    pool: { query: async (sql) => ({ rows: sql.includes('SELECT * FROM assets')
      ? [{ id: 'asset', mime_type: 'video/mp4' }] : [] }) },
    assetAccessService: { resolveAccessContext: async () => ({}), canViewAsset: () => true },
    getAssetFamily: () => 'video', isVideoCandidate: () => true,
    normalizeSubtitleLang: (lang) => lang,
    normalizeSubtitleBackend: (value) => value,
    normalizeOptionalMediaIndex,
    resolvePlaybackInputPath: () => '/source.mp4',
    getMediaAudioStreamOptions: async (input) => { assert.equal(input, '/source.mp4'); return streams; },
    queueSubtitleGenerationJob: (_row, options) => {
      queued = options;
      return { jobId: 'job', status: 'queued' };
    }
  });
  const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } };
  await handler({ params: { id: 'asset' }, body, headers: { 'accept-language': language } }, res);
  return { ...res, queued };
}

async function main() {
  const streams = [{ index: 1 }, { index: 5 }];
  for (const value of [null, undefined, '']) {
    const result = await request(streams, { lang: 'tr', audioStreamIndex: value }, 'tr-TR');
    assert.equal(result.code, 400);
    assert.equal(result.data.code, 'subtitle_audio_stream_required');
    assert.match(result.data.error, /Ses akışı/);
    assert.equal(result.queued, undefined);
  }
  const english = await request(streams, { lang: 'tr', audioStreamIndex: null }, 'en');
  assert.match(english.data.error, /Audio stream/);
  const selected = await request(streams, { audioStreamIndex: 5, audioChannelIndex: null }, 'tr');
  assert.equal(selected.code, 202);
  assert.equal(selected.queued.audioStreamIndex, 5);
  assert.equal(selected.queued.audioChannelIndex, null);
  const single = await request([{ index: 0 }], { audioStreamIndex: null, audioChannelIndex: '' }, 'en');
  assert.equal(single.code, 202);
  assert.equal(single.queued.audioStreamIndex, null);
  assert.equal(single.queued.audioChannelIndex, null);
  const zero = await request([{ index: 0 }], { audioStreamIndex: 0 }, 'en');
  assert.equal(zero.queued.audioStreamIndex, 0);

  const frontend = fs.readFileSync(path.join(root, 'public/main-video-tools.js'), 'utf8');
  const generate = frontend.match(/const onGenerate = async \(\) => \{[\s\S]*?\n  \};/)[0];
  const alerts = [];
  let focused = false;
  await vm.runInNewContext(`${generate}; onGenerate();`, {
    getSelectedAudioStream: () => null,
    getAudioStreamOptions: () => streams,
    t: (key) => key,
    alert: (message) => alerts.push(message),
    audioStreamSelect: { focus() { focused = true; } }
  });
  assert.deepEqual(alerts, ['subtitle_audio_stream_required']);
  assert.equal(focused, true);
  console.log(`Subtitle audio selection checks passed: ${root}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
