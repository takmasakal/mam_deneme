(function attachMainMediaViewerModule(global) {
  function createReadOnlyMediaViewer({ t }) {
    function previewAsset(asset) {
      const isAudio = Boolean(asset.audioPreviewUrl) && !asset.previewUrl;
      const mediaUrl = isAudio ? asset.audioPreviewUrl : asset.previewUrl;
      return {
        id: 'tarsys4:' + asset.ref, type: isAudio ? 'audio' : 'video', title: asset.title,
        thumbnailUrl: asset.thumbnailUrl, mediaUrl, proxyUrl: mediaUrl, videoFrameRate: Number(asset.videoFrameRate) || 25
      };
    }

    function render(asset) {
      return global.mediaViewer(previewAsset(asset), {
        remotePreview: true, fullscreenLabel: t('fullscreen'),
        showVideoToolsButton: false, includeSubtitleTools: false, includeDetailPin: true
      });
    }

    function mount(root, asset) {
      const viewer = root.querySelector('.remote-viewer');
      if (!viewer) return () => {};
      const media = viewer.querySelector('video, audio');
      if (!media) return () => {};
      if (String(media.tagName || '').toLowerCase() === 'audio') {
        const loadingCleanup = global.initMediaViewerLoadingStates(viewer);
        const error = viewer.querySelector('[data-legacy-audio-error]');
        const onError = () => {
          if (!error) return;
          error.hidden = false;
          error.textContent = t('audioPreviewError');
        };
        const onReady = () => { if (error) error.hidden = true; };
        media.addEventListener('error', onError);
        media.addEventListener('loadedmetadata', onReady);
        return () => {
          loadingCleanup?.();
          media.removeEventListener('error', onError);
          media.removeEventListener('loadedmetadata', onReady);
          media.pause();
          media.removeAttribute('src');
          media.load();
        };
      }
      const preview = previewAsset(asset);
      const detail = viewer.closest('.legacy-asset-detail');
      const heading = root.closest('.integration-details-pane')?.querySelector('.integration-pane-heading');
      const timecode = viewer.querySelector('.viewer-tc');
      // The local asset detail panel can remain mounted behind the integration.
      for (const node of viewer.querySelectorAll('[id]')) node.id = 'remote-' + node.id;
      const cleanups = [
        global.initMediaViewerLoadingStates(viewer),
        global.initFrameControls(media, preview, viewer, { remotePreview: true }),
        global.initCustomVideoControls(media, viewer, preview),
        global.initCollapsibleSections(viewer),
        global.initDetailVideoPin(detail)
      ];
      try {
        cleanups.push(global.initAudioTools(media, preview, viewer));
      } catch (error) {
        viewer.querySelector('.audio-tools').hidden = true;
        console.warn('Audio monitor unavailable', error);
      }
      const clock = viewer.querySelector('#remote-currentTimecode');
      clock.tabIndex = 0;
      clock.setAttribute('role', 'button');
      clock.title = t('jumpTc');
      const onClockKey = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        clock.click();
      };
      clock.addEventListener('keydown', onClockKey);
      if (heading) heading.appendChild(timecode);
      return () => {
        timecode.remove();
        clock.removeEventListener('keydown', onClockKey);
        for (const cleanup of cleanups.reverse()) cleanup?.();
        media.pause();
        media.removeAttribute('src');
        media.load();
      };
    }
    return { render, mount };
  }
  global.createReadOnlyMediaViewer = createReadOnlyMediaViewer;
  function createMainMediaViewerModule(deps) {
    const {
      t,
      escapeHtml,
      currentLangRef,
      currentUserCanUsePdfAdvancedToolsRef,
      currentOfficeEditorProviderRef,
      detailVideoPinnedRef,
      isVideo,
      isAudio,
      isImage,
      isDocument,
      isPdf,
      isOfficeDocument,
      thumbFallbackForAsset,
      subtitleTrackMarkup,
      getSubtitleOverlayEnabled,
      useCustomLikeTimelineUI,
      useMpegDashPlayerUI
    } = deps || {};

function toolsSectionHeading(section, title, controls = '') {
  return `
    <div class="collapsible-head media-tools-section-head">
      <button type="button" class="media-tools-disclosure" data-tools-disclosure aria-expanded="false" aria-controls="media-tools-${section}">
        <span>${escapeHtml(title)}</span>
      </button>
      ${controls}
    </div>
  `;
}

function subtitleToolsMarkup(asset, { audio = false, includeSectionHide, toolsWorkspace }) {
  const savedLanguage = String(asset.subtitleLang || '').trim().toLowerCase();
  const languageCode = savedLanguage.split(/[-_]/)[0];
  const subtitleLanguage = ['en', 'eng'].includes(languageCode) ? 'en'
    : ['tr', 'tur'].includes(languageCode) ? 'tr'
    : savedLanguage ? 'other' : (currentLangRef.get() === 'tr' ? 'tr' : 'en');
  const otherLanguageCode = subtitleLanguage === 'other' ? languageCode : '';
  const hideControl = includeSectionHide
    ? `<label class="section-hide-toggle"><input type="checkbox" class="section-hide-check" /> ${t('hide_section')}</label>`
    : '';
  const overlayControl = `
    <label class="video-tools-check subtitle-overlay-head-check">
      <input id="subtitleOverlayCheck" type="checkbox" ${getSubtitleOverlayEnabled(asset.id, false) ? 'checked' : ''} />
      <span>${t('subtitle_overlay_enabled')}</span>
    </label>
  `;
  const fontSizeControl = audio ? `
    <span class="audio-subtitle-size-control" role="group" aria-label="${escapeHtml(t('subtitle_font_size'))}">
      <button type="button" id="audioSubtitleSizeDownBtn" aria-label="${escapeHtml(t('subtitle_font_decrease'))}">−</button>
      <span id="audioSubtitleSizeValue"></span>
      <button type="button" id="audioSubtitleSizeUpBtn" aria-label="${escapeHtml(t('subtitle_font_increase'))}">+</button>
    </span>
  ` : '';
  const status = `
    <span id="subtitleStatus" class="subtitle-status" role="status">${asset.subtitleUrl ? (toolsWorkspace ? '' : `${t('subtitle_loaded')}: ${escapeHtml(asset.subtitleLabel || asset.subtitleLang || '')}`) : t('subtitle_none')}</span>
    <span id="subtitleBusy" class="subtitle-busy hidden"><span class="spinner"></span>${t('processing')}</span>
  `;
  const savedTracks = `
    <div class="subtitle-list-wrap">
      <div class="viewer-meta media-tools-subtitle-list-head">
        <strong${toolsWorkspace ? ' id="subtitleLibraryHeading"' : ''}>${t('subtitle_list')}${toolsWorkspace ? '' : ':'}</strong>
        ${toolsWorkspace ? '<span class="media-tools-subtitle-count" data-subtitle-count></span>' : ''}
        ${toolsWorkspace ? fontSizeControl : ''}
      </div>
      <div id="subtitleItems" class="subtitle-items"></div>
    </div>
  `;
  const subtitleSearch = `
    <div class="subtitle-list-wrap">
      <div class="viewer-meta"><strong>${t('subtitle_search_results')}:</strong></div>
      <div class="subtitle-tools-row">
        <div class="search-query-wrap">
          <input id="subtitleSearchInput" class="subtitle-name-input" type="text" aria-label="${escapeHtml(t('subtitle_search_btn'))}" placeholder="${escapeHtml(t('subtitle_search_ph'))}" />
          <div id="subtitleSearchSuggest" class="search-suggest hidden"></div>
        </div>
        <button type="button" id="subtitleSearchBtn" class="subtitle-workflow-control">${t('subtitle_search_btn')}</button>
      </div>
      <div id="subtitleSearchResults" class="subtitle-items"></div>
    </div>
  `;
  const rename = `<button type="button" id="subtitleRenameBtn" class="subtitle-workflow-control">${t('subtitle_save_name')}</button>`;
  const subtitleFields = `
      <div class="tool-field subtitle-language-field">
        <label for="subtitleLangInput">${t('subtitle_lang')}</label>
        <select id="subtitleLangInput" class="subtitle-lang-input">
          <option value="en"${subtitleLanguage === 'en' ? ' selected' : ''}>${t('subtitle_lang_english')}</option>
          <option value="tr"${subtitleLanguage === 'tr' ? ' selected' : ''}>${t('subtitle_lang_turkish')}</option>
          <option value="other"${subtitleLanguage === 'other' ? ' selected' : ''}>${t('subtitle_lang_other')}</option>
        </select>
      </div>
      <div class="tool-field subtitle-lang-code-row" id="subtitleLangCodeField"${subtitleLanguage === 'other' ? '' : ' hidden'}>
        <div class="subtitle-language-code-label"><label for="subtitleLangCodeInput">${t('subtitle_language_code')}</label><span class="subtitle-lang-help-wrap"><button type="button" id="subtitleLangHintToggle" class="subtitle-lang-hint-toggle" aria-label="${escapeHtml(t('subtitle_lang_code_help'))}" aria-expanded="false">i</button><span id="subtitleLangHint" class="subtitle-lang-hint" hidden>${escapeHtml(t('subtitle_lang_other_hint'))}</span></span></div>
        <input id="subtitleLangCodeInput" class="subtitle-name-input" type="text" maxlength="12" value="${escapeHtml(otherLanguageCode)}" placeholder="${escapeHtml(t('subtitle_lang_code_placeholder'))}" autocomplete="off" />
      </div>
      <div class="tool-field subtitle-name-field"><label for="subtitleLabelInput">${t('subtitle_name')}</label><div class="subtitle-name-control-row"><input id="subtitleLabelInput" class="subtitle-name-input" type="text" maxlength="120" value="${escapeHtml(asset.subtitleLabel || '')}" />${rename}</div></div>
  `;
  const generationFields = `
      <label class="tool-field" for="subtitleModelSelect"><span>${t('subtitle_model')}</span><select id="subtitleModelSelect" class="subtitle-lang-input"><option value="small">${t('subtitle_model_small')}</option><option value="large-v3-turbo" selected>Whisper Large V3 Turbo (INT8)</option><option value="parakeet-tdt-0.6b-v3">NVIDIA Parakeet TDT 0.6B v3 (ONNX INT8)</option></select></label>
      <label class="tool-field" for="subtitleAudioStreamSelect"><span>${t('subtitle_audio_stream')}</span><select id="subtitleAudioStreamSelect" class="subtitle-lang-input"></select></label>
      <label class="tool-field" for="subtitleAudioChannelSelect"><span>${t('subtitle_audio_channel')}</span><select id="subtitleAudioChannelSelect" class="subtitle-lang-input"></select></label>
  `;
  const upload = `
    <div class="tool-file-wrap">
      <label class="localized-file-input subtitle-localized-file-input">
        <input id="subtitleFileInput" type="file" accept=".vtt,.srt,text/vtt,application/x-subrip" />
        <span class="localized-file-input-button subtitle-workflow-control">${escapeHtml(t('choose_file'))}</span>
        <span class="localized-file-input-name" data-subtitle-file-name>${escapeHtml(t('no_file_chosen'))}</span>
      </label>
      <button type="button" id="subtitleUploadBtn" class="subtitle-workflow-control">${t('subtitle_upload')}</button>
    </div>
  `;
  const correction = `<label class="video-tools-check subtitle-backend-check tool-toggle-pill" ${subtitleLanguage === 'tr' ? '' : 'hidden'}><input id="subtitleZemberekCheck" type="checkbox" checked /> ${t('subtitle_use_zemberek')}</label>`;
  const generate = `<button type="button" id="subtitleGenerateBtn" class="subtitle-workflow-control">${t('subtitle_generate')}</button>`;
  return `
    <div class="subtitle-tools collapsible-section" data-section="subtitles">
      ${toolsWorkspace ? toolsSectionHeading('subtitles', t('subtitles'), overlayControl) : `
        <div class="collapsible-head">
          <strong>${t('subtitles')}</strong>
          ${!audio ? `<div class="subtitle-head-toggles">${overlayControl}${hideControl}</div>` : hideControl}
        </div>
      `}
      <div class="collapsible-body"${toolsWorkspace ? ' id="media-tools-subtitles"' : ''}>
        ${toolsWorkspace ? `
          <div class="media-tools-subtitle-layout">
            <section class="media-tools-group media-tools-subtitle-library" aria-labelledby="subtitleLibraryHeading">
              ${savedTracks}
            </section>
            <div class="media-tools-group media-tools-subtitle-operations">
              <div class="tool-grid media-tools-subtitle-fields">
                ${subtitleFields}
              </div>
              <div class="media-tools-subtitle-workflows">
                <section class="media-tools-subtitle-workflow" aria-labelledby="subtitleGenerateHeading">
                  <h3 id="subtitleGenerateHeading">${t('subtitle_generate_from_media')}</h3>
                  <div class="tool-grid media-tools-subtitle-generation">${generationFields}</div>
                  <div class="tool-actions media-tools-subtitle-actions">
                    ${correction}
                    ${generate}
                  </div>
                </section>
                <section class="media-tools-subtitle-workflow" aria-labelledby="subtitleImportHeading">
                  <h3 id="subtitleImportHeading">${t('subtitle_import_file')}</h3>
                  ${upload}
                </section>
              </div>
              <div class="media-tools-subtitle-feedback">${status}</div>
              <div class="media-tools-subtitle-search">${subtitleSearch}</div>
            </div>
          </div>
        ` : `
          <div class="subtitle-tools-header">
            ${status}
            <span class="subtitle-current-inline"><strong>${t('subtitle_current')}:</strong> <span id="videoSubtitleCurrent">${escapeHtml(asset.subtitleLabel || asset.subtitleLang || '-')}</span></span>
            ${fontSizeControl}
          </div>
          ${savedTracks}
          ${subtitleSearch}
          <div class="subtitle-tools-layout">
            <div class="tool-grid tool-grid-subtitle">${subtitleFields}${generationFields}</div>
            <div class="tool-actions">${correction}${generate}${upload}</div>
          </div>
        `}
      </div>
    </div>
  `;
}

function clipsToolsMarkup({ audio = false, includeSectionHide = false, toolsWorkspace = false } = {}) {
  const title = t(audio ? 'audio_clips' : 'video_clips');
  return `
    <div class="cut-box collapsible-section${audio ? ' audio-clips-tools' : ''}" data-section="clips">
      ${toolsWorkspace ? toolsSectionHeading('clips', title) : `
        <div class="collapsible-head">
          <strong>${title}</strong>
          ${includeSectionHide ? `<label class="section-hide-toggle"><input type="checkbox" class="section-hide-check" /> ${t('hide_section')}</label>` : ''}
        </div>
      `}
      <div class="collapsible-body"${toolsWorkspace ? ' id="media-tools-clips"' : ''}>
        <div class="viewer-meta" id="markSummary"><span class="tc-in-label">${t('in_label')}</span>: --:--:--:-- | <span class="tc-out-label">${t('out_label')}</span>: --:--:--:-- | ${t('segment')}: --:--:--:--</div>
        <div class="media-tools-clip-controls">
          <div class="cut-label-row">
            <label for="cutLabelInput">${t('clip_name')}</label>
            <input id="cutLabelInput" type="text" placeholder="${escapeHtml(t('ph_clip_name'))}" />
          </div>
          <div class="cut-actions">
            <button type="button" id="clearMarksBtn">${t('delete_marks')}</button>
            <button type="button" id="saveCutBtn">${t('save_cut')}</button>
          </div>
        </div>
        <div id="cutsList" class="cuts-list"></div>
      </div>
    </div>
  `;
}

function mediaViewer(asset, options = {}) {
  const showVideoToolsButton = options.showVideoToolsButton !== false;
  const includeSubtitleTools = options.includeSubtitleTools !== false;
  const includeSectionHide = options.includeSectionHide === true;
  const includeClipSectionHide = options.includeClipSectionHide == null ? includeSectionHide : options.includeClipSectionHide === true;
  const includeAudioSectionHide = options.includeAudioSectionHide == null ? includeSectionHide : options.includeAudioSectionHide === true;
  const audioSideLayout = options.audioSideLayout === true;
  const audioOverlayInViewer = options.audioOverlayInViewer === true;
  const includeDetailPin = options.includeDetailPin === true;
  const detailVideoPinned = includeDetailPin && detailVideoPinnedRef.get();
  const remotePreview = options.remotePreview === true;
  const tcInControlBar = options.tcInControlBar === true;
  const toolsWorkspace = options.toolsWorkspace === true;
  const toolsPageClose = options.toolsPageClose === true;
  const imagePreviewUrl = String(options.imagePreviewUrl || '').trim();
  if (!asset.mediaUrl) return `<div class="empty">${escapeHtml(t('no_media'))}</div>`;

  const playbackSource = isVideo(asset)
    ? (asset.proxyUrl || '')
    : (isImage(asset) ? (imagePreviewUrl || asset.proxyUrl || asset.mediaUrl) : asset.mediaUrl);
  const playbackUrl = escapeHtml(playbackSource);
  const proxyStatus = escapeHtml(asset.proxyStatus || 'not_applicable');
  const audioStreamOptions = Array.isArray(asset.audioStreamOptions) ? asset.audioStreamOptions : [];
  const primaryAudioStream = audioStreamOptions[0] || null;
  const playbackAudioChannels = isVideo(asset)
    ? (primaryAudioStream ? Math.min(2, Math.max(1, Number(primaryAudioStream.channels) || 2)) : Math.min(2, Number(asset.audioChannels) || 2))
    : (Number(primaryAudioStream?.channels) || Number(asset.audioChannels) || 0);
  const audioChannelsAttr = playbackAudioChannels > 0 ? ` data-audio-channels="${playbackAudioChannels}"` : '';
  const loadingOverlay = (labelKey = 'preview_loading') => `
    <div class="viewer-loading-overlay" data-viewer-loading-overlay="1" aria-live="polite">
      <span class="viewer-loading-spinner" aria-hidden="true"></span>
      <span class="viewer-loading-text">${escapeHtml(t(labelKey))}</span>
    </div>
  `;

  if (isVideo(asset)) {
    const customMode = remotePreview || useCustomLikeTimelineUI();
    const rawProxyUrl = String(asset.proxyUrl || '').trim();
    const rawDashManifestUrl = String(asset?.dcMetadata?.dashProxyUrl || '').trim();
    const dashManifestUrl = !remotePreview && useMpegDashPlayerUI()
      ? (rawDashManifestUrl || (/\.(mpd)(?:[?#].*)?$/i.test(rawProxyUrl) ? rawProxyUrl : ''))
      : '';
    const playbackSrc = escapeHtml(dashManifestUrl || rawProxyUrl);
    const dashManifestAttr = dashManifestUrl ? ` data-dash-manifest="${escapeHtml(dashManifestUrl)}"` : '';
    const srcAttr = dashManifestUrl ? '' : ` src="${playbackSrc}"`;
    const nativeControlsAttr = customMode ? '' : ' controls';
    const showPlaybackAudio = !audioSideLayout && !toolsWorkspace && !dashManifestUrl
      && asset.canDownloadAsset && audioStreamOptions.length > 1;
    if (!asset.proxyUrl) {
      return `
        <div class="empty">${escapeHtml(t('proxy_required'))}</div>
      `;
    }
    const audioTrackRows = audioStreamOptions.length
      ? audioStreamOptions.map((track, index) => {
          const reportedLayout = String(track.layoutLabel || '');
          const layout = /^\d+(?:\.\d+)?ch$/.test(reportedLayout)
            ? reportedLayout
            : `${Number(track.channels) || 0}ch`;
          const language = String(track.language || 'und').trim().toLowerCase() || 'und';
          const detail = [String(track.codec || '').toUpperCase(), Number(track.sampleRate) > 0 ? `${Math.round(Number(track.sampleRate) / 1000)} kHz` : ''].filter(Boolean).join(' • ');
          const languageCodes = Array.from(new Set([language, 'tur', 'eng', 'deu', 'fra', 'spa', 'ita', 'ara', 'rus', 'und']));
          const languageControl = asset.canEditAudioStreamLanguage
            ? `<select class="audio-track-language-select" data-audio-track-language aria-label="${escapeHtml(t('audio_track_language'))}">${languageCodes.map((code) => `<option value="${escapeHtml(code)}"${code === language ? ' selected' : ''}>${escapeHtml(code.toUpperCase())}</option>`).join('')}</select>`
            : `<span data-audio-track-language-label>${escapeHtml(language.toUpperCase())}</span>`;
          const subtitleLanguage = ['tur', 'tr'].includes(language) ? 'tr'
            : ['eng', 'en'].includes(language) ? 'en'
            : ['deu', 'ger', 'de'].includes(language) ? 'de'
            : ['fra', 'fre', 'fr'].includes(language) ? 'fr'
            : language;
          const subtitleItems = Array.isArray(asset.subtitleItems) ? asset.subtitleItems : [];
          const hasMatchingSubtitle = subtitleItems.some((item) => {
            const itemLang = String(item?.subtitleLang || '').trim().toLowerCase().replaceAll('_', '-').split('-')[0];
            const normalizedItemLang = ({ tur: 'tr', eng: 'en', deu: 'de', ger: 'de', fra: 'fr', fre: 'fr' })[itemLang] || itemLang;
            return normalizedItemLang === subtitleLanguage;
          });
          const channelLabels = Array.isArray(track.channelLabels) && track.channelLabels.length
            ? track.channelLabels
            : Array.from({ length: Math.max(0, Number(track.channels) || 0) }, (_value, channelIndex) => `CH ${channelIndex + 1}`);
          return `
            <div class="audio-track-card${index === 0 ? ' is-monitoring' : ''}" id="videoAudioTrackCard${index}" role="button" tabindex="0" aria-pressed="${index === 0 ? 'true' : 'false'}" data-audio-track-order="${index}" data-audio-stream-index="${escapeHtml(String(track.index))}" data-audio-channel-count="${Math.max(1, Number(track.channels) || 2)}">
              <div class="audio-track-index">A${index + 1}</div>
              <div class="audio-track-info">
                <strong>${escapeHtml(track.title || `${t('audio_track')} ${index + 1}`)}</strong>
                <span class="audio-track-metadata">${languageControl}${detail ? `<span aria-hidden="true">•</span><span>${escapeHtml(detail)}</span>` : ''}</span>
                <div class="audio-track-channel-labels">${channelLabels.map((label) => `<span>${escapeHtml(label)}</span>`).join('')}</div>
              </div>
              <div class="audio-track-state">
                <div class="audio-track-layout-row">
                  ${hasMatchingSubtitle ? `<label class="audio-track-subtitle-toggle"><input type="checkbox" data-audio-track-subtitle data-subtitle-language="${escapeHtml(subtitleLanguage)}" aria-label="${escapeHtml(t('audio_track_subtitle'))}" /><span>${escapeHtml(t('audio_track_subtitle_short'))}</span></label>` : ''}
                  <span class="audio-layout-badge">${escapeHtml(layout)}</span>
                </div>
                <span class="audio-monitor-badge${index === 0 ? ' is-active' : ''}" data-audio-track-state>${escapeHtml(index === 0 ? t('audio_monitoring') : t('audio_listen'))}</span>
              </div>
            </div>
          `;
        }).join('')
      : `<div class="empty audio-track-empty">${escapeHtml(t('audio_track_metadata_unknown'))}</div>`;
    const audioTrackTabs = audioStreamOptions.length > 1
      ? audioStreamOptions.map((_track, index) => `
          <button type="button" class="audio-track-tab${index === 0 ? ' is-active' : ''}" id="videoAudioTrackTab${index}" role="tab" aria-selected="${index === 0 ? 'true' : 'false'}" aria-controls="videoAudioTrackCard${index}" tabindex="${index === 0 ? '0' : '-1'}" data-audio-track-tab="${index}">A${index + 1}</button>
        `).join('')
      : '';
    const audioToolsMarkup = `
          <div class="audio-tools collapsible-section${toolsWorkspace ? ' media-tools-audio-panel' : ''}" data-section="audio">
            ${toolsPageClose ? `<button type="button" id="leaveVideoToolsPageBtn" class="video-tools-page-close-btn" aria-label="${escapeHtml(t('close'))}" title="${escapeHtml(t('close'))}">×</button>` : ''}
            <div class="audio-tools-header collapsible-head"${audioStreamOptions.length ? ` data-audio-track-layout${audioStreamOptions.length > 1 ? ` role="button" tabindex="0" aria-expanded="false" aria-controls="videoAudioTrackList" aria-label="${escapeHtml(t('audio_expand_tracks'))}" title="${escapeHtml(t('audio_expand_tracks'))}"` : ''}` : ''}>
              <strong>${t('audio_tracks_and_channels')}</strong>
              ${audioStreamOptions.length > 1 ? '<svg class="audio-track-expand-indicator" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 3 5 5-5 5" /></svg>' : ''}
            </div>
            <div class="collapsible-body">
              <div class="audio-track-browser">
                ${audioStreamOptions.length > 1 ? `<div class="audio-track-tabs" role="tablist" aria-label="${escapeHtml(t('audio_tracks_and_channels'))}" data-audio-track-tabs>${audioTrackTabs}</div>` : ''}
                <div class="audio-track-list${audioStreamOptions.length > 1 ? ' is-tab-mode' : ' is-expanded'}" id="videoAudioTrackList" data-audio-track-list>${audioTrackRows}</div>
              </div>
              <div class="audio-graph-frame">
                <canvas id="audioGraph" class="audio-graph audio-graph-vertical" role="img" aria-label="${escapeHtml(t('audio_live_monitor'))}" width="${audioOverlayInViewer ? '180' : '320'}" height="${audioOverlayInViewer ? '220' : '320'}"></canvas>
                <div class="audio-graph-controls-box">
                  <div id="channelControls" class="channel-controls"></div>
                  <div class="audio-graph-options">
                  <label><input type="checkbox" id="groupChannels" checked /> ${t('group_channel_selection')}</label>
                  ${includeSectionHide ? `<label class="section-hide-toggle"><input type="checkbox" class="section-hide-check" /> ${t('hide_section')}</label>` : ''}
                </div>
              </div>
              </div>
            </div>
          </div>
    `;
    return `
      <div class="viewer-shell${remotePreview ? ' remote-viewer' : ''}">
      <div class="viewer-core">
        <div class="viewer-head">
          <h4 class="viewer-asset-name">${escapeHtml(asset.title)}</h4>
          ${tcInControlBar ? '' : `<div class="viewer-tc">${t('tc')}: <strong id="currentTimecode">00:00:00:00</strong> <span class="viewer-rate-group"><button type="button" id="playbackRateBackBtn" class="viewer-rate-arrow" aria-label="Reverse playback rates">◀</button><button type="button" id="playbackRateBtn" class="viewer-rate-btn" aria-label="Playback rate">1x</button><button type="button" id="playbackRateForwardBtn" class="viewer-rate-arrow" aria-label="Forward playback rates">▶</button></span></div>`}
          ${includeDetailPin ? `<button type="button" id="detailVideoPinBtn" class="viewer-pin-btn" title="${escapeHtml(detailVideoPinned ? t('unpin_video') : t('pin_video'))}" aria-label="${escapeHtml(detailVideoPinned ? t('unpin_video') : t('pin_video'))}" aria-pressed="${detailVideoPinned ? 'true' : 'false'}">📌</button>` : ''}
        </div>
        <div class="video-top-layout${audioSideLayout ? '' : ' no-audio-side'}">
          <div class="video-main-col">
            <div class="viewer-resizable video-resizable${audioOverlayInViewer ? ' video-resizable-audio-overlay' : ''}" data-viewer-loading="video">
              <video id="assetMediaEl" data-asset-id="${escapeHtml(asset.id)}" data-version-id="${escapeHtml(asset.defaultVersionId || asset.originalVersionId || '')}" class="asset-viewer"${nativeControlsAttr} preload="metadata"${srcAttr}${dashManifestAttr} poster="${escapeHtml(asset.thumbnailUrl || '')}"${audioChannelsAttr}>
                ${remotePreview ? '' : subtitleTrackMarkup(asset)}
              </video>
              ${loadingOverlay()}
              ${audioOverlayInViewer ? `<div class="video-audio-overlay-panel">${audioToolsMarkup}</div>` : ''}
            </div>
            ${customMode ? `
            <div class="custom-player-bar" id="customPlayerBar">
              <button type="button" id="customPlayPauseBtn" title="${t('play')}">▶</button>
              ${remotePreview ? `
              <button type="button" class="remote-frame-step" id="remote-reverseFrameBtn" title="${t('reverse_frame')}" aria-label="${t('reverse_frame')}">◀◀</button>
              <button type="button" class="remote-frame-step" id="remote-forwardFrameBtn" title="${t('forward_frame')}" aria-label="${t('forward_frame')}">▶▶</button>` : ''}
              <span id="customCurrentTime" class="custom-time">00:00:00</span>
              <div class="custom-seek-wrap">
                <input type="range" id="customSeekRange" class="custom-seek" min="0" max="1000" step="1" value="0" />
                ${remotePreview ? '' : `
                <span id="customMarkInTick" class="custom-seek-tick custom-seek-tick-in hidden" data-label="IN" title="IN"></span>
                <span id="customMarkOutTick" class="custom-seek-tick custom-seek-tick-out hidden" data-label="OUT" title="OUT"></span>`}
              </div>
              <span id="customDurationTime" class="custom-time">00:00:00</span>
              <div class="custom-volume-wrap" id="customVolumeWrap">
                <button type="button" id="customMuteBtn" title="Volume" aria-label="Volume">🔊</button>
                <div class="custom-volume-popover" id="customVolumePopover">
                  <input type="range" id="customVolumeRange" class="custom-volume custom-volume-vertical" min="0" max="1" step="0.01" value="1" />
                </div>
              </div>
            </div>
            ` : ''}
            ${remotePreview ? '' : `<div class="player-controls-box control-stickbar">
              ${customMode ? '' : `
              <div class="mark-rail-wrap">
                <div class="mark-rail" id="markRail">
                  <span id="markInTick" class="mark-tick mark-tick-in hidden" data-label="IN" title="IN"></span>
                  <span id="markOutTick" class="mark-tick mark-tick-out hidden" data-label="OUT" title="OUT"></span>
                </div>
              </div>
              `}
              <div class="player-toolbar-row">
                ${showPlaybackAudio ? `
                <select class="audio-track-language-select" data-playback-audio-track aria-label="${escapeHtml(t('playback_audio_language'))}">
                  <option value="">${escapeHtml(t('playback_audio_default'))}</option>
                  ${audioStreamOptions.map((track, order) => `<option value="${escapeHtml(String(track.index))}">${escapeHtml([
                    `A${order + 1}`, String(track.language || 'und').toUpperCase(), track.title
                  ].filter(Boolean).join(' - '))}</option>`).join('')}
                </select>` : ''}
                <div class="player-tools pro-tools">
                  <button type="button" id="playBtn" title="${t('play')}" aria-label="${t('play')}">▶</button>
                  ${remotePreview ? '' : `
                  <button type="button" id="reverseFrameBtn" title="${t('reverse_frame')}" aria-label="${t('reverse_frame')}">◀◀</button>
                  <button type="button" id="forwardFrameBtn" title="${t('forward_frame')}" aria-label="${t('forward_frame')}">▶▶</button>`}
                </div>
                ${remotePreview ? `<button type="button" data-remote-fullscreen title="${escapeHtml(options.fullscreenLabel)}" aria-label="${escapeHtml(options.fullscreenLabel)}">⛶</button>` : `
                <div class="timecode-bar compact-timecode control-tools">
                  <button type="button" id="markInBtn">${t('set_in')}</button>
                  <button type="button" id="markOutBtn">${t('set_out')}</button>
                  <button type="button" id="goInBtn">${t('go_in')}</button>
                  <button type="button" id="goOutBtn">${t('go_out')}</button>
                  ${tcInControlBar ? `<div class="viewer-tc viewer-tc-inline">${t('tc')}: <strong id="currentTimecode">00:00:00:00</strong> <span class="viewer-rate-group"><button type="button" id="playbackRateBackBtn" class="viewer-rate-arrow" aria-label="Reverse playback rates">◀</button><button type="button" id="playbackRateBtn" class="viewer-rate-btn" aria-label="Playback rate">1x</button><button type="button" id="playbackRateForwardBtn" class="viewer-rate-arrow" aria-label="Forward playback rates">▶</button></span></div>` : ''}
                  ${showVideoToolsButton ? `<button type="button" id="videoToolsBtn">${t('video_tools')}</button>` : ''}
                </div>`}
              </div>
            </div>`}
          </div>
          ${audioSideLayout ? `
          <div class="audio-side-col">
          ${audioOverlayInViewer ? '' : audioToolsMarkup}
          </div>
          ` : ''}
        </div>
      </div>
      <div class="viewer-extra">
        ${includeSubtitleTools ? `
        ${subtitleToolsMarkup(asset, { includeSectionHide, toolsWorkspace })}
        <div class="video-ocr-tools collapsible-section" data-section="ocr">
          ${toolsWorkspace ? toolsSectionHeading('ocr', t('video_ocr')) : `
            <div class="collapsible-head">
              <strong>${t('video_ocr')}</strong>
              ${includeSectionHide ? `<label class="section-hide-toggle"><input type="checkbox" class="section-hide-check" /> ${t('hide_section')}</label>` : ''}
            </div>
          `}
          <div class="collapsible-body"${toolsWorkspace ? ' id="media-tools-ocr"' : ''}>
            <div class="subtitle-tools-layout">
              <details class="tool-options-menu tool-options-menu-ocr"${toolsWorkspace ? ' open' : ''}>
                <summary>${t('tool_options')}</summary>
                <div class="ocr-flow-diagram">
                  <section class="ocr-flow-stage ocr-flow-stage-pre">
                    <h5>${t('ocr_stage_preprocess')}</h5>
                    <div class="ocr-flow-stage-body">
                      <label class="tool-field" for="videoOcrPresetSelect"><span>${t('video_ocr_preset')}</span><select id="videoOcrPresetSelect" class="subtitle-lang-input"><option value="general">${t('video_ocr_preset_general')}</option><option value="ticker">${t('video_ocr_preset_ticker')}</option><option value="credits">${t('video_ocr_preset_credits')}</option><option value="static">${t('video_ocr_preset_static')}</option></select></label>
                      <label class="tool-field" for="videoOcrPreprocessSelect"><span>${t('video_ocr_preprocess')}</span><select id="videoOcrPreprocessSelect" class="subtitle-lang-input"><option value="off">${t('video_ocr_preprocess_off')}</option><option value="light" selected>${t('video_ocr_preprocess_light')}</option><option value="strong">${t('video_ocr_preprocess_strong')}</option></select></label>
                      <div class="tool-option-group">
                        <label class="video-tools-check tool-toggle-pill"><input id="videoOcrBlurFilterCheck" type="checkbox" checked /> ${t('video_ocr_blur_filter')}</label>
                        <label class="tool-field tool-field-compact" for="videoOcrBlurThresholdInput"><span>${t('video_ocr_blur_threshold')}</span><input id="videoOcrBlurThresholdInput" class="subtitle-lang-input" type="number" min="0" max="300" step="1" value="80" /></label>
                      </div>
                      <div class="tool-option-group">
                        <label class="video-tools-check tool-toggle-pill"><input id="videoOcrRegionModeCheck" type="checkbox" /> ${t('video_ocr_region_mode')}</label>
                        <label class="tool-field tool-field-compact" for="videoOcrTickerHeightInput"><span>${t('video_ocr_ticker_height')}</span><input id="videoOcrTickerHeightInput" class="subtitle-lang-input" type="number" min="10" max="40" step="1" value="20" /></label>
                      </div>
                    </div>
                  </section>
                  <section class="ocr-flow-stage ocr-flow-stage-core">
                    <h5>${t('ocr_stage_process')}</h5>
                    <div class="ocr-flow-stage-body">
                      <label class="tool-field" for="videoOcrIntervalInput"><span>${t('video_ocr_interval')}</span><input id="videoOcrIntervalInput" class="subtitle-lang-input" type="number" min="1" max="30" step="1" value="4" /></label>
                      <label class="tool-field" for="videoOcrRangeModeSelect"><span>${t('video_ocr_range_mode')}</span><select id="videoOcrRangeModeSelect" class="subtitle-lang-input"><option value="full" selected>${t('video_ocr_range_full')}</option><option value="manual">${t('video_ocr_range_manual')}</option></select></label>
                      <label id="videoOcrRangeInWrap" class="tool-field hidden" for="videoOcrRangeInInput"><span>${t('video_ocr_range_in')}</span><input id="videoOcrRangeInInput" class="subtitle-name-input" type="text" maxlength="16" placeholder="00:00:00:00" value="" /></label>
                      <label id="videoOcrRangeOutWrap" class="tool-field hidden" for="videoOcrRangeOutInput"><span>${t('video_ocr_range_out')}</span><input id="videoOcrRangeOutInput" class="subtitle-name-input" type="text" maxlength="16" placeholder="00:00:10:00" value="" /></label>
                      <label class="tool-field" for="videoOcrLangInput"><span>${t('video_ocr_lang')}</span><input id="videoOcrLangInput" class="subtitle-name-input" type="text" maxlength="32" value="eng+tur" /></label>
                      <label class="tool-field" for="videoOcrEngineSelect"><span>${t('video_ocr_engine')}</span><select id="videoOcrEngineSelect" class="subtitle-lang-input"><option value="paddle">${t('video_ocr_engine_paddle')}</option></select></label>
                      <div class="tool-option-group">
                        <label class="video-tools-check tool-toggle-pill"><input id="videoOcrAdvancedCheck" type="checkbox" checked /> ${t('video_ocr_advanced')} <span class="tool-inline-help" data-tooltip="${escapeHtml(t('video_ocr_advanced_help'))}">i</span></label>
                        <label class="tool-field tool-field-compact" for="videoOcrMinDisplayInput"><span>${t('video_ocr_min_display')}</span><input id="videoOcrMinDisplayInput" class="subtitle-lang-input" type="number" min="1" max="60" step="1" value="8" /></label>
                        <label class="tool-field tool-field-compact" for="videoOcrMergeGapInput"><span>${t('video_ocr_merge_gap')}</span><input id="videoOcrMergeGapInput" class="subtitle-lang-input" type="number" min="0" max="30" step="1" value="4" /></label>
                      </div>
                    </div>
                  </section>
                  <section class="ocr-flow-stage ocr-flow-stage-post">
                    <h5>${t('ocr_stage_postprocess')}</h5>
                    <div class="ocr-flow-stage-body">
                      <div class="ocr-flow-toggles">
                        <label class="video-tools-check tool-toggle-pill"><input id="videoOcrAiCorrectCheck" type="checkbox" checked /> ${t('video_ocr_ai_correct')}</label>
                        <label class="video-tools-check tool-toggle-pill"><input id="videoOcrStaticFilterCheck" type="checkbox" checked /> ${t('video_ocr_static_filter')}</label>
                      </div>
                      <label class="tool-field tool-field-wide" for="videoOcrIgnorePhrasesInput"><span>${t('video_ocr_ignore_phrases')}</span><input id="videoOcrIgnorePhrasesInput" class="subtitle-name-input" type="text" maxlength="220" placeholder="${escapeHtml(t('video_ocr_ignore_phrases_ph'))}" /></label>
                      <label class="tool-field" for="videoOcrLabelInput"><span>${t('video_ocr_name')}</span><input id="videoOcrLabelInput" class="subtitle-name-input" type="text" maxlength="120" placeholder="${escapeHtml(t('video_ocr_name_ph'))}" value="${escapeHtml(asset.videoOcrLabel || '')}" /></label>
                    </div>
                  </section>
                </div>
              </details>
              <div class="media-tools-ocr-toolbar">
                <div class="subtitle-tools-header">
                  <span id="videoOcrStatus" class="subtitle-status" role="status"></span>
                  <span id="videoOcrBusy" class="subtitle-busy hidden"><span class="spinner"></span>${t('processing')}</span>
                </div>
                <div class="tool-actions">
                  <a id="videoOcrDownloadLink" class="subtitle-item-download-btn hidden" href="#" aria-label="${escapeHtml(t('video_ocr_download'))}" download target="_blank" rel="noreferrer">${escapeHtml(t('subtitle_download'))}</a>
                  <button type="button" id="videoOcrExtractBtn">${t('video_ocr_extract')}</button>
                </div>
              </div>
              <div class="subtitle-list-wrap">
                <div class="viewer-meta"><strong>${t('video_ocr_list')}:</strong></div>
                <div id="videoOcrItems" class="subtitle-items"></div>
              </div>
            </div>
          </div>
        </div>
        ` : ''}
        ${audioSideLayout ? '' : `
        <div class="audio-tools collapsible-section" data-section="audio">
          <div class="audio-tools-header collapsible-head">
            <strong>${t('audio_channels')}</strong>
          </div>
          <div class="collapsible-body">
            <div class="audio-graph-frame">
              <canvas id="audioGraph" class="audio-graph audio-graph-vertical" width="900" height="260"></canvas>
              <div class="audio-graph-controls-box">
                <div id="channelControls" class="channel-controls"></div>
                <div class="audio-graph-options">
                  <label><input type="checkbox" id="groupChannels" checked /> ${t('group_channel_selection')}</label>
                  ${includeAudioSectionHide ? `<label class="section-hide-toggle"><input type="checkbox" class="section-hide-check" /> ${t('hide_section')}</label>` : ''}
                </div>
              </div>
            </div>
          </div>
        </div>
        `}
        ${remotePreview ? '' : clipsToolsMarkup({ includeSectionHide: includeClipSectionHide, toolsWorkspace })}
      </div>
      </div>
    `;
  }

  if (isAudio(asset)) {
    const audioToolsMode = options.audioToolsMode === true;
    const audioTrackCards = audioStreamOptions.map((track, index) => {
      const channelLabels = Array.isArray(track.channelLabels) && track.channelLabels.length
        ? track.channelLabels
        : Array.from({ length: Math.max(0, Number(track.channels) || 0) }, (_value, channelIndex) => `CH ${channelIndex + 1}`);
      const layout = String(track.layoutLabel || `${Number(track.channels) || 0}ch`);
      const detail = [String(track.language || 'und').trim().toUpperCase(), String(track.codec || '').trim().toUpperCase(), Number(track.sampleRate) > 0 ? `${Math.round(Number(track.sampleRate) / 1000)} kHz` : ''].filter(Boolean).join(' • ');
      return `
        <div class="audio-track-card${index === 0 ? ' is-monitoring' : ''}" id="audioAssetTrackCard${index}" role="button" tabindex="0" aria-pressed="${index === 0 ? 'true' : 'false'}" data-audio-track-order="${index}" data-audio-stream-index="${escapeHtml(String(track.index))}" data-audio-channel-count="${Math.max(1, Number(track.channels) || 2)}">
          <div class="audio-track-index">A${index + 1}</div>
          <div class="audio-track-info">
            <strong>${escapeHtml(track.title || `${t('audio_track')} ${index + 1}`)}</strong>
            <span class="audio-track-metadata">${escapeHtml(detail)}</span>
            <div class="audio-track-channel-labels">${channelLabels.map((label) => `<span>${escapeHtml(label)}</span>`).join('')}</div>
          </div>
          <div class="audio-track-state">
            <span class="audio-layout-badge">${escapeHtml(layout)}</span>
            <span class="audio-monitor-badge${index === 0 ? ' is-active' : ''}" data-audio-track-state>${escapeHtml(index === 0 ? t('audio_monitoring') : t('audio_listen'))}</span>
          </div>
        </div>
      `;
    }).join('');
    return `
      ${audioToolsMode ? '<div class="video-top-layout audio-tools-top-layout"><div class="video-main-col">' : ''}
      <div class="viewer-resizable audio-viewer-resizable" data-viewer-loading="audio">
        <div class="audio-subtitle-stage" data-subtitle-overlay-host="audio" data-subtitle-overlay-scale="width" aria-live="polite"></div>
        <audio id="assetMediaEl" data-asset-id="${escapeHtml(asset.id)}" data-version-id="${escapeHtml(asset.defaultVersionId || asset.originalVersionId || '')}" class="asset-viewer${audioToolsMode ? ' audio-tools-media' : ''}"${audioToolsMode ? '' : ' controls'} src="${playbackUrl}"${audioChannelsAttr}>
          ${subtitleTrackMarkup(asset)}
        </audio>
        ${loadingOverlay()}
        ${remotePreview ? `<p class="legacy-audio-preview-error" data-legacy-audio-error role="alert" hidden>${escapeHtml(options.audioPreviewErrorLabel || t('preview_not_available'))}</p>` : ''}
      </div>
      ${audioToolsMode ? `
      <div class="custom-player-bar audio-custom-player-bar" id="customPlayerBar">
        <button type="button" id="customPlayPauseBtn" title="${t('play')}">▶</button>
        <span id="customCurrentTime" class="custom-time">00:00:00</span>
        <div class="custom-seek-wrap">
          <input type="range" id="customSeekRange" class="custom-seek" min="0" max="1000" step="1" value="0" />
          <span id="customMarkInTick" class="custom-seek-tick custom-seek-tick-in hidden" data-label="IN" title="IN"></span>
          <span id="customMarkOutTick" class="custom-seek-tick custom-seek-tick-out hidden" data-label="OUT" title="OUT"></span>
        </div>
        <span id="customDurationTime" class="custom-time">00:00:00</span>
        <div class="custom-volume-wrap" id="customVolumeWrap">
          <button type="button" id="customMuteBtn" title="Volume" aria-label="Volume">🔊</button>
          <div class="custom-volume-popover" id="customVolumePopover">
            <input type="range" id="customVolumeRange" class="custom-volume custom-volume-vertical" min="0" max="1" step="0.01" value="1" />
          </div>
        </div>
      </div>
      <div class="player-controls-box control-stickbar audio-player-controls">
        <div class="player-toolbar-row">
          <div class="player-tools pro-tools">
            <button type="button" id="playBtn" title="${t('play')}" aria-label="${t('play')}">▶</button>
            <button type="button" id="reverseFrameBtn" title="${t('reverse_frame')}" aria-label="${t('reverse_frame')}">◀◀</button>
            <button type="button" id="forwardFrameBtn" title="${t('forward_frame')}" aria-label="${t('forward_frame')}">▶▶</button>
          </div>
          <div class="timecode-bar compact-timecode control-tools">
            <button type="button" id="markInBtn">${t('set_in')}</button>
            <button type="button" id="markOutBtn">${t('set_out')}</button>
            <button type="button" id="goInBtn">${t('go_in')}</button>
            <button type="button" id="goOutBtn">${t('go_out')}</button>
            <div class="viewer-tc viewer-tc-inline">${t('tc')}: <strong id="currentTimecode">00:00:00:00</strong> <span class="viewer-rate-group"><button type="button" id="playbackRateBackBtn" class="viewer-rate-arrow" aria-label="Reverse playback rates">◀</button><button type="button" id="playbackRateBtn" class="viewer-rate-btn" aria-label="Playback rate">1x</button><button type="button" id="playbackRateForwardBtn" class="viewer-rate-arrow" aria-label="Forward playback rates">▶</button></span></div>
          </div>
        </div>
      </div>
      </div>
      <div class="audio-side-col">
      <div class="audio-tools">
        <div class="audio-tools-header">
          <strong>${t('audio_tracks_and_channels')}</strong>
        </div>
        ${audioTrackCards ? `<div class="audio-track-browser"><div class="audio-track-list is-expanded" data-audio-track-list>${audioTrackCards}</div></div>` : ''}
        <div class="audio-graph-frame">
          <canvas id="audioGraph" class="audio-graph" width="900" height="240"></canvas>
          <div class="audio-graph-controls-box">
            <div id="channelControls" class="channel-controls"></div>
            <div class="audio-graph-options">
              <label><input type="checkbox" id="groupChannels" checked /> ${t('group_channel_selection')}</label>
            </div>
          </div>
        </div>
      </div>
      </div>
      </div>
      <div class="viewer-extra audio-tools-sortable-host">
      ${includeSubtitleTools ? `
      ${subtitleToolsMarkup(asset, { audio: true, includeSectionHide, toolsWorkspace })}
      ` : ''}
      ${clipsToolsMarkup({ audio: true, toolsWorkspace })}
      </div>
      ` : ''}
    `;
  }

  if (isImage(asset)) {
    return `
      <div class="viewer-resizable image-viewer-resizable mam-fs-root" id="imageViewerFullscreenTarget" data-viewer-loading="image">
        <button type="button" id="imageOcrSettingsBtn" class="image-ocr-settings-btn" aria-label="${escapeHtml(t('photo_ocr_settings'))}" title="${escapeHtml(t('photo_ocr_settings'))}">⚙</button>
        <button type="button" id="imageFullscreenBtn" class="image-fullscreen-btn" aria-label="${escapeHtml(t('fullscreen_image'))}" title="${escapeHtml(t('fullscreen_image'))}">⛶</button>
        <img class="asset-viewer image-asset-viewer" src="${playbackUrl}" alt="${escapeHtml(asset.title)}" />
        ${loadingOverlay()}
      </div>
    `;
  }

  if (isPdf(asset)) {
    const canEditPdfAsset = Boolean(currentUserCanUsePdfAdvancedTools || (asset.canEditAssetPdf ?? asset.canEditAsset));
    const viewerSrc = `/pdf-viewer.html?file=${encodeURIComponent(String(asset.mediaUrl || '').split('#')[0])}&assetId=${encodeURIComponent(asset.id)}&lang=${encodeURIComponent(currentLang)}&pdfAdvanced=${canEditPdfAsset ? '1' : '0'}`;
    return `
      <div class="viewer-resizable pdf-viewer-resizable" data-viewer-loading="document">
        <iframe id="pdfViewerFrame" class="asset-viewer pdf-viewer-frame" src="${escapeHtml(viewerSrc)}" title="PDF Viewer" loading="lazy"></iframe>
        ${loadingOverlay()}
      </div>
    `;
  }

  if (isDocument(asset)) {
    if (isOfficeDocument(asset) && currentOfficeEditorProvider === 'none') {
      return `
        <div class="doc-native-shell">
          <strong>${escapeHtml(asset.fileName || asset.title || 'Office document')}</strong>
          <p>${escapeHtml(currentLang === 'tr'
            ? 'Office web editörü kapalı. Dosya native formatta tutuluyor; indirme ve versiyon işlemleri detay aksiyonlarından yapılır.'
            : 'Office web editor is disabled. The file is kept in its native format; use detail actions for download and versioning.')}</p>
        </div>
      `;
    }
    const viewerSrc = isOfficeDocument(asset)
      ? (currentOfficeEditorProvider === 'libreoffice'
        ? `/pdf-viewer.html?file=${encodeURIComponent(`/api/assets/${encodeURIComponent(asset.id)}/libreoffice-preview.pdf`)}&assetId=${encodeURIComponent(asset.id)}&lang=${encodeURIComponent(currentLang)}&pdfAdvanced=0&provider=libreoffice`
        : `/office-viewer.html?assetId=${encodeURIComponent(asset.id)}&lang=${encodeURIComponent(currentLang)}&v=oo-named-save-v1`)
      : `/pdf-viewer.html?file=${encodeURIComponent(String(asset.mediaUrl || '').split('#')[0])}&assetId=${encodeURIComponent(asset.id)}&lang=${encodeURIComponent(currentLang)}&pdfAdvanced=${(currentUserCanUsePdfAdvancedTools || (asset.canEditAssetPdf ?? asset.canEditAsset)) ? '1' : '0'}`;
    return `
      <div class="viewer-resizable" data-viewer-loading="document">
        <iframe id="docViewerFrame" class="asset-viewer pdf-viewer-frame" src="${escapeHtml(viewerSrc)}" title="Document Viewer" loading="lazy"></iframe>
        ${loadingOverlay()}
      </div>
    `;
  }

  return `<a href="${playbackUrl}" target="_blank" rel="noreferrer">${t('open_attached')}</a>`;
}

function initMediaViewerLoadingStates(root = document) {
  const hosts = Array.from(root.querySelectorAll?.('[data-viewer-loading]') || []);
  const cleanups = [];
  hosts.forEach((host) => {
    const target = host.querySelector('video, audio, img, iframe');
    const overlayText = host.querySelector('[data-viewer-loading-overlay="1"] .viewer-loading-text');
    if (!target) return;
    const markReady = () => {
      clearTimeout(showLoadingTimer);
      host.classList.remove('viewer-is-loading', 'viewer-load-failed');
      host.classList.remove('viewer-show-loading');
      host.classList.add('viewer-is-ready');
      host.setAttribute('aria-busy', 'false');
    };
    const markError = () => {
      clearTimeout(showLoadingTimer);
      host.classList.remove('viewer-is-loading', 'viewer-is-ready');
      host.classList.remove('viewer-show-loading');
      host.classList.add('viewer-load-failed');
      host.setAttribute('aria-busy', 'false');
      if (overlayText) overlayText.textContent = t('preview_not_available');
    };
    let showLoadingTimer = setTimeout(() => host.classList.add('viewer-show-loading'), 3000);
    host.classList.add('viewer-is-loading');
    host.classList.remove('viewer-is-ready', 'viewer-load-failed');
    host.setAttribute('aria-busy', 'true');

    const tagName = String(target.tagName || '').toLowerCase();
    if (tagName === 'img' && target.complete && target.naturalWidth > 0) {
      markReady();
      return;
    }
    if (tagName === 'img' && target.complete && target.naturalWidth <= 0) {
      markError();
      return;
    }
    if ((tagName === 'video' || tagName === 'audio') && Number(target.readyState || 0) >= 1) {
      markReady();
      return;
    }

    const readyEvents = tagName === 'iframe'
      ? ['load']
      : tagName === 'img'
        ? ['load']
        : ['loadedmetadata', 'loadeddata', 'canplay'];
    readyEvents.forEach((eventName) => target.addEventListener(eventName, markReady, { once: true }));
    target.addEventListener('error', markError, { once: true });
    cleanups.push(() => {
      clearTimeout(showLoadingTimer);
      readyEvents.forEach((eventName) => target.removeEventListener(eventName, markReady));
      target.removeEventListener('error', markError);
    });
  });
  return () => cleanups.forEach((cleanup) => cleanup());
}

function videoToolsPageMarkup(asset) {
  const audio = isAudio(asset);
  const closeInAudioPanel = Boolean(asset.proxyUrl && asset.mediaUrl);
  const toolsTitle = audio ? t('audio_tools_title') : t('video_tools_title');
  const regionLabel = asset.title ? `${toolsTitle}: ${asset.title}` : toolsTitle;
  return `
    <div class="video-tools-page-body media-tools-workspace${audio ? ' audio-tools-page-body' : ''}">
      ${closeInAudioPanel ? '' : `<button type="button" id="leaveVideoToolsPageBtn" class="video-tools-page-close-btn" aria-label="${escapeHtml(t('close'))}" title="${escapeHtml(t('close'))}">×</button>`}
      <div class="video-tools-modal video-tools-modal-large video-tools-page-shell" role="region" aria-label="${escapeHtml(regionLabel)}">
        <div class="video-tools-modal-body">
          ${mediaViewer(asset, {
            showVideoToolsButton: false,
            includeSubtitleTools: true,
            includeSectionHide: false,
            audioSideLayout: true,
            audioOverlayInViewer: false,
            tcInControlBar: true,
            toolsWorkspace: true,
            toolsPageClose: closeInAudioPanel,
            audioToolsMode: audio
          })}
        </div>
      </div>
    </div>
  `;
}


    return {
      mediaViewer,
      initMediaViewerLoadingStates,
      videoToolsPageMarkup
    };
  }

  global.createMainMediaViewerModule = createMainMediaViewerModule;
})(window);
