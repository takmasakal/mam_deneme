const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createHash, randomUUID } = require('node:crypto');

const runFile = promisify(execFile);
const CACHE_DIR = 'audio-track-proxies';

function proxyError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function isAudioTrackProxyCachePath(relativePath) {
  try {
    return path.posix.normalize(decodeURIComponent(relativePath)).split('/').includes(CACHE_DIR);
  } catch (_error) {
    return true;
  }
}

async function fingerprint(file) {
  const stat = file && await fs.stat(file, { bigint: true }).catch(() => null);
  if (!stat?.isFile() || stat.size === 0n) return '';
  return [file, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

async function runMedia(binary, args) {
  return runFile(binary, args, { timeout: 180000, maxBuffer: 1024 * 1024 });
}

function createAudioTrackProxyService({ buildArtifactPath, run = runMedia, log = console.info }) {
  const inFlight = new Map();

  async function identify({ assetId, versionId, streamIndex, proxyPath, sourceIdentity, createdAt }) {
    const proxyFingerprint = await fingerprint(proxyPath);
    if (!proxyFingerprint) {
      throw proxyError(409, 'audio_track_video_proxy_missing', 'No video proxy for the active version. Regenerate its proxy.');
    }
    const key = createHash('sha256').update(JSON.stringify([
      assetId, versionId, streamIndex, proxyFingerprint, sourceIdentity
    ])).digest('hex');
    const previewDir = path.dirname(buildArtifactPath('proxies', 'audio-track-proxy.mp4', createdAt).absolutePath);
    const dir = path.join(previewDir, CACHE_DIR);
    const file = path.join(dir, `${key}-stream${streamIndex}.mp4`);
    return { key, file, meta: `${file}.json`, dir, proxyFingerprint, assetId, versionId, streamIndex, proxyPath };
  }

  async function cached(target) {
    if (!await fingerprint(target.file)) return null;
    try {
      const track = JSON.parse(await fs.readFile(target.meta, 'utf8'));
      return track?.index === target.streamIndex ? track : null;
    } catch (_error) {
      return null;
    }
  }

  async function probe(file) {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries',
      'stream=codec_type,codec_name,channels:format_tags', '-of', 'json', file]);
    return JSON.parse(stdout);
  }

  async function build(target, resolveAudio) {
    const input = await probe(target.proxyPath);
    const video = input.streams?.find((stream) => stream.codec_type === 'video');
    if (!video) throw proxyError(409, 'audio_track_video_proxy_missing', 'Proxy has no video stream. Regenerate its proxy.');
    // Older merged tracks cannot be separated by remuxing. Never use the proxy audio as a source.
    if (Object.values(input.format?.tags || {}).some((value) => /\bamerge\b/i.test(String(value)))) {
      throw proxyError(409, 'audio_track_legacy_proxy', 'This legacy proxy uses merged audio. Regenerate the video proxy.');
    }
    const audio = await resolveAudio();
    await fs.mkdir(target.dir, { recursive: true });
    const temp = `${target.file}.${randomUUID()}.part.mp4`;
    const tempMeta = `${temp}.json`;
    try {
      const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y',
        '-i', target.proxyPath, '-i', audio.file, '-map', '0:v:0', '-map', audio.map, '-c:v', 'copy'];
      const safeLanguage = /^[a-z]{3}$/i.test(audio.track.language || '') ? audio.track.language.toLowerCase() : 'und';
      const labels = ['-map_metadata', '-1', '-metadata:s:a:0', `language=${safeLanguage}`,
        '-disposition:a:0', 'default', '-movflags', '+faststart', temp];
      const encodeAudio = ['-c:a', 'aac', '-b:a', '256k'];
      if (audio.copyAudio) {
        try {
          await run('ffmpeg', [...args, '-c:a', 'copy', ...labels]);
        } catch (_error) {
          await run('ffmpeg', [...args, ...encodeAudio, ...labels]);
        }
      } else {
        await run('ffmpeg', [...args, ...encodeAudio, ...labels]);
      }
      const output = (await probe(temp)).streams || [];
      const selected = output.find((stream) => stream.codec_type === 'audio');
      if (output.length !== 2 || output.filter((stream) => stream.codec_type === 'video' && stream.codec_name === video.codec_name).length !== 1
        || !selected || (Number(audio.track.channels) > 0 && Number(selected.channels) !== Number(audio.track.channels))) {
        throw proxyError(422, 'audio_track_proxy_invalid', 'Output did not preserve the proxy video and selected audio layout.');
      }
      if (await fingerprint(target.proxyPath) !== target.proxyFingerprint) {
        throw proxyError(409, 'audio_track_proxy_changed', 'The main proxy changed. Request a new preview.');
      }
      const track = { ...audio.track, index: target.streamIndex };
      await fs.writeFile(tempMeta, JSON.stringify(track));
      await fs.rename(temp, target.file);
      await fs.rename(tempMeta, target.meta);
      return track;
    } finally {
      await Promise.all([temp, tempMeta].map((file) => fs.unlink(file).catch(() => {})));
    }
  }

  async function ensure(target, resolveAudio) {
    const report = (event) => log(JSON.stringify({ event, assetId: target.assetId,
      versionId: target.versionId, streamIndex: target.streamIndex }));
    const ready = await cached(target);
    if (ready) {
      report('audio-track-proxy-cache-hit');
      return { track: ready, cached: true };
    }
    const pending = inFlight.get(target.key);
    if (pending) {
      report('audio-track-proxy-cache-join');
      return { track: await pending, cached: true };
    }
    if (inFlight.size >= 2) throw proxyError(503, 'audio_track_proxy_busy', 'Audio preview is busy. Try again shortly.');
    report('audio-track-proxy-generate');
    const job = build(target, resolveAudio);
    inFlight.set(target.key, job);
    try {
      return { track: await job, cached: false };
    } finally {
      inFlight.delete(target.key);
    }
  }

  return { identify, cached, ensure };
}

module.exports = { createAudioTrackProxyService, isAudioTrackProxyCachePath, proxyError };
