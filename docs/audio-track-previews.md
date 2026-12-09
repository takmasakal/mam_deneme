# Audio track previews

For new video and audio uploads with a retained original, Belgelik prepares one
M4A per source audio stream in the background after creating the asset. The MP4
video proxy is unchanged. AAC streams are copied; other codecs are encoded as
AAC without forcing stereo. The queue in the app is sequential and not
persistent across process restarts. A failed preview does not fail the upload.

New files use `<asset-id>-A1-stream2-<mtime>-monitor-v4.m4a`: `A1` is
the player label and `stream2` the original container index. Existing
`-a2-...-monitor-v3.m4a` files remain readable and are reused without renaming
or re-encoding.

## Mobile API

- Fetch `GET /api/assets/:id` with the same Bearer authentication used to load
  the asset. Each available item in `audioStreamOptions` may have an
  `index`, `channels`, `language`, and optional `previewUrl`.
- Resolve the relative `previewUrl` against the Belgelik base URL and send the
  same Bearer authorization on media requests, including range requests.
- `index` is the original container stream index, not the display ordinal.
- A missing URL can mean generation is pending, failed, or predates this
  feature. Refresh asset detail or use
  `POST /api/assets/:id/audio-tracks/:streamIndex/preview`. That endpoint
  returns a ready URL or generates it on demand if the original is online.

## Video with a selected audio track

`GET /api/assets/:assetId/audio-track-proxy/:streamIndex` requires both view
and download permission. It resolves the active version, stream-copies the
video from its proxy, and adds exactly one independent audio stream. AAC is
copied when possible; otherwise only the audio is encoded. Proxies explicitly
marked as amerge are rejected. Unmarked proxy audio is never used as the
selected audio source.

The JSON response contains `assetId`, `versionId`, `streamIndex`, `language`,
`title`, `previewUrl`, and `cached`. Use the same authorization to load
`previewUrl`. The endpoint checks permissions again and supports Range
requests. Direct access to the cache under
`uploads/<year>/<month>/<day>/previews/audio-track-proxies/` is blocked.

Changing the version or main proxy makes an old media URL return `409`.
Request the JSON endpoint again to obtain a new URL. Obsolete files are not
removed automatically. A metadata cache hit emits
`audio-track-proxy-cache-hit` without invoking FFmpeg.

On mobile, show the selector only when `audioStreamOptions.length > 1`
and the user has download permission. The app and the main proxy are
unchanged during upload.

Existing assets are not automatically backfilled. Before moving an original
offline, verify all expected tracks have playable previews. For new video,
test the asset detail and track playback with the original temporarily offline.
