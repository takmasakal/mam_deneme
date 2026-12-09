const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function main() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/main-player-bootstrap.js'), 'utf8'),
    { window, setTimeout, clearTimeout });
  const select = new EventTarget();
  const defaultUrl = '/uploads/original-proxy.mp4';
  const previewUrl = '/api/assets/test/audio-track-proxy/6?file=fake';
  const media = Object.assign(new EventTarget(), {
    src: defaultUrl, dataset: {}, currentTime: 26, playbackRate: 1.5, duration: 100, paused: false,
    getAttribute() { return this.src; },
    load() { this.paused = true; queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata'))); },
    async play() { this.paused = false; }
  });
  const noop = () => () => {};
  const toasts = [];
  const player = window.createMainPlayerBootstrapModule({
    api: async (url) => {
      if (url.endsWith('/7')) throw new Error('Track unavailable');
      assert.equal(url, '/api/assets/test/audio-track-proxy/6');
      return { previewUrl };
    },
    t: (key) => key, isVideo: () => true, isAudio: () => false,
    useMpegDashPlayerUI: () => false, useCustomLikeTimelineUI: () => false,
    initFrameControls: noop, initVideoSubtitleTools: noop, initVideoOcrTools: noop,
    initCollapsibleSections: noop, initVideoToolsSorting: noop, initAudioTools: noop,
    showShortcutToast: (text) => toasts.push(text)
  });
  const teardown = player.initAssetPlayer({ id: 'test' }, {
    querySelector: (query) => query === '#assetMediaEl' ? media : select
  });
  async function choose(value) {
    select.value = value;
    select.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(select.disabled, false);
  }
  await choose('6');
  assert.equal(media.src, previewUrl);
  assert.equal(media.currentTime, 26);
  assert.equal(media.playbackRate, 1.5);
  assert.equal(media.paused, false);
  await choose('7');
  assert.equal(select.value, '6');
  assert.equal(media.src, previewUrl);
  assert.deepEqual(toasts, ['Track unavailable']);
  await choose('');
  assert.equal(media.src, defaultUrl);
  teardown();
  console.log('Web audio selection preserves position, playback and fallback');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
