const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const express = require('express');
const { createAudioTrackProxyHandler, resolveAudioTrackVersion } = require('../src/routes/audioTrackProxy');
const { createAudioTrackProxyService, isAudioTrackProxyCachePath } = require('../src/services/audioTrackProxyService');
const exec = promisify(execFile);

async function main() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'audio-track-proxy-'));
  let server;
  try {
    const source = path.join(dir, 'source.mkv');
    const primary = path.join(dir, 'primary-proxy.mp4');
    const alternative = path.join(dir, 'alternative-version-proxy.mp4');
    const ffmpeg = (...args) => exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    await ffmpeg('-f', 'lavfi', '-i', 'color=size=160x90:rate=25:color=blue',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-f', 'lavfi', '-i', 'anullsrc=cl=5.0:r=48000', '-t', '1',
      '-map', '0:v', '-map', '1:a', '-map', '2:a',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', source);
    await ffmpeg('-i', source, '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy', primary);
    await fs.copyFile(primary, alternative);

    const events = [];
    let muxCalls = 0;
    let failCopy = false;
    let sourceReads = 0;
    const service = createAudioTrackProxyService({
      buildArtifactPath: (_kind, name) => ({ absolutePath: path.join(dir, 'previews', name) }),
      run: (bin, args) => {
        if (bin === 'ffmpeg') {
          muxCalls++;
          if (failCopy && args.includes('-c:a') && args[args.indexOf('-c:a') + 1] === 'copy') {
            return Promise.reject(new Error('copy not supported'));
          }
        }
        return exec(bin, args);
      },
      log: (message) => events.push(JSON.parse(message))
    });
    const original = { version_id: 'version-a', action_type: 'ingest' };
    const replacement = { version_id: 'version-b', action_type: 'manual', snapshot_media_url: alternative };
    const row = { id: 'test-asset', proxy_url: primary };
    const app = express();
    app.get('/api/assets/:assetId/audio-track-proxy/:streamIndex', createAudioTrackProxyHandler({
      loadVisibleAssetRow: async (req) => req.get('x-test-role') === 'hidden'
        ? { status: 404, error: 'Asset not found' } : { status: 200, row, accessContext: req.get('x-test-role') },
      canDownloadAsset: (_row, role) => role === 'download',
      resolveTarget: async (asset) => {
        const selection = resolveAudioTrackVersion(asset, [original, replacement]);
        return { ...selection, proxyPath: selection.proxyUrl, sourceIdentity: selection.versionId };
      },
      resolveAudio: async (_row, _version, index) => {
        sourceReads++;
        assert.equal(index, 2);
        return { file: source, map: '1:2', copyAudio: true, track: { index, channels: 5, language: 'eng', title: 'English' } };
      },
      presentTrack: (_row, _selection, track) => track,
      proxyService: service
    }));
    server = await new Promise((resolve, reject) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
      listener.once('error', reject);
    });
    const host = `http://127.0.0.1:${server.address().port}`;
    const route = '/api/assets/test-asset/audio-track-proxy/2';
    const get = (route, role = 'download', headers = {}) =>
      fetch(host + route, { headers: { 'x-test-role': role, ...headers } });
    assert.equal((await get(route, 'hidden')).status, 404);
    assert.equal((await get(route, 'view')).status, 403);
    assert.equal(muxCalls, 0);

    const [one, two] = await Promise.all([get(route), get(route)]);
    assert.equal(one.status, 200);
    assert.equal(two.status, 200);
    const [first, second] = await Promise.all([one.json(), two.json()]);
    assert.equal(first.previewUrl, second.previewUrl);
    assert.deepEqual([first.cached, second.cached].sort(), [false, true]);
    assert.equal(first.versionId, 'version-a');
    assert.equal(first.streamIndex, 2);
    assert.equal(first.language, 'eng');
    assert.equal(first.title, 'English');
    assert.equal(muxCalls, 1);
    const hit = await (await get(route)).json();
    assert.equal(hit.cached, true);
    assert.equal(muxCalls, 1);
    assert.equal(sourceReads, 1);
    assert.ok(events.some(({ event }) => event === 'audio-track-proxy-cache-hit'));
    assert.equal((await get(first.previewUrl, 'view')).status, 403);
    const range = await get(first.previewUrl, 'download', { range: 'bytes=0-127' });
    assert.equal(range.status, 206);
    assert.equal((await range.arrayBuffer()).byteLength, 128);
    assert.equal(range.headers.get('cache-control'), 'private, no-store');

    const downloaded = path.join(dir, 'downloaded.mp4');
    await fs.writeFile(downloaded, Buffer.from(await (await get(first.previewUrl)).arrayBuffer()));
    const metadata = JSON.parse((await exec('ffprobe', ['-v', 'error', '-show_entries',
      'stream=codec_type,codec_name,channels:stream_tags=language', '-of', 'json', downloaded])).stdout);
    assert.equal(metadata.streams.length, 2);
    assert.equal(metadata.streams[0].codec_name, 'h264');
    assert.equal(metadata.streams[1].channels, 5);
    assert.equal(metadata.streams[1].tags.language, 'eng');
    const videoHash = async (file) => (await exec('ffmpeg', ['-v', 'error', '-i', file,
      '-map', '0:v:0', '-c:v', 'copy', '-f', 'streamhash', '-'])).stdout.trim();
    assert.equal(await videoHash(downloaded), await videoHash(primary));
    const audioHash = async (file, map) => (await exec('ffmpeg', ['-v', 'error', '-i', file,
      '-map', map, '-c:a', 'copy', '-f', 'streamhash', '-'])).stdout.trim();
    assert.equal(await audioHash(downloaded, '0:a:0'), await audioHash(source, '0:2'));

    row.default_version_id = 'version-b';
    assert.equal((await get(first.previewUrl)).status, 409);
    failCopy = true;
    const differentVersion = await (await get(route)).json();
    assert.equal(differentVersion.versionId, 'version-b');
    assert.notEqual(differentVersion.previewUrl, first.previewUrl);
    assert.equal(differentVersion.cached, false);
    assert.equal(muxCalls, 3);
    await fs.utimes(alternative, new Date(), new Date(Date.now() + 2000));
    assert.equal((await get(differentVersion.previewUrl)).status, 409);
    failCopy = false;
    const newFingerprint = await (await get(route)).json();
    assert.notEqual(newFingerprint.previewUrl, differentVersion.previewUrl);
    assert.equal(muxCalls, 4);

    await ffmpeg('-i', source, '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy',
      '-metadata', 'comment=amerge', alternative);
    const legacy = await get(route);
    assert.equal(legacy.status, 409);
    assert.equal((await legacy.json()).code, 'audio_track_legacy_proxy');
    assert.equal(muxCalls, 4);
    assert.equal(isAudioTrackProxyCachePath('/2026/12/9/previews/audio-track-proxies/key.mp4'), true);
    assert.equal(isAudioTrackProxyCachePath('/2026/12/9/previews/audio%2dtrack-proxies/key.mp4'), true);
    assert.equal(isAudioTrackProxyCachePath('/2026/12/9/previews/normal-proxy.mp4'), false);
    console.log('Audio track proxy: permissions, range, selected 5ch audio/video hashes, cache, version, fingerprint, legacy passed');
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
