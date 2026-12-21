const ingestForm = document.getElementById('ingestForm');
const mediaFileInput = document.getElementById('mediaFileInput');
const mediaFileBtn = document.getElementById('mediaFileBtn');
const mediaFileName = document.getElementById('mediaFileName');
const uploadProgressWrap = document.getElementById('uploadProgressWrap');
const uploadProgressBar = document.getElementById('uploadProgressBar');
const uploadProgressText = document.getElementById('uploadProgressText');
const uploadProgressSpinner = document.getElementById('uploadProgressSpinner');
const searchForm = document.getElementById('searchForm');
const assetGrid = document.getElementById('assetGrid');
const assetDetail = document.getElementById('assetDetail');
const panelIngest = document.getElementById('panelIngest');
const panelAssets = document.getElementById('panelAssets');
const assetViewThumbBtn = document.getElementById('assetViewThumbBtn');
const assetViewListBtn = document.getElementById('assetViewListBtn');
const assetsTitleToggleBtn = panelAssets?.querySelector('.panel-head h2');
const assetTypeFilters = Array.from(document.querySelectorAll('.asset-type-filter'));
const panelDetail = document.getElementById('panelDetail');
const closeDetailBtn = document.getElementById('closeDetailBtn');
const panelVideoToolsBtn = document.getElementById('panelVideoToolsBtn');
const searchQueryInput = searchForm.querySelector('[name="q"]');
const searchSuggestList = document.getElementById('searchSuggestList');
const clearSearchBtn = document.getElementById('clearSearchBtn');
const searchResultCounter = document.getElementById('searchResultCounter');
const advancedSearchBtn = document.getElementById('advancedSearchBtn');
// OCR ve Altyazi aramalari 1. kolonda birbirinden bagimsiz iki ayri kutu olarak calisir.
const ocrQueryInput = searchForm.querySelector('[name="ocrQ"]');
const ocrSuggestList = document.getElementById('ocrSuggestList');
const subtitleQueryInput = searchForm.querySelector('[name="subtitleQ"]');
const subtitleSuggestList = document.getElementById('subtitleSuggestList');
const languageSelect = document.getElementById('languageSelect');
const themeSelect = document.getElementById('themeSelect');
const currentUserBtn = document.getElementById('currentUserBtn');
const userMenu = document.getElementById('userMenu');
const adminMenuLink = document.getElementById('adminMenuLink');
const logoutBtn = document.getElementById('logoutBtn');
const layout = document.querySelector('.layout');
const splitters = Array.from(document.querySelectorAll('.panel-splitter'));
const splitterDots = Array.from(document.querySelectorAll('.splitter-dot'));
const splitterTabs = Array.from(document.querySelectorAll('.splitter-tab'));
const pageParams = new URLSearchParams(window.location.search);
const requestedToolsView = String(pageParams.get('view') || '').trim().toLowerCase();
let isAudioToolsPageMode = requestedToolsView === 'audio-tools';
let isVideoToolsPageMode = requestedToolsView === 'video-tools' || isAudioToolsPageMode;
const requestedVideoToolsAssetId = String(pageParams.get('assetId') || '').trim();
const requestedVideoToolsStartSec = Math.max(0, Number(pageParams.get('tc') || 0) || 0);
const requestedOpenAssetId = String(pageParams.get('openAsset') || '').trim();
const requestedOpenStartSec = Math.max(0, Number(pageParams.get('openTc') || 0) || 0);
const requestedRestorePanels = String(pageParams.get('restorePanels') || '').trim();

const LOCAL_PANEL_SIZE = 'mam.panel.sizes';
const LOCAL_PANEL_VIS = 'mam.panel.visibility';
const LOCAL_LANG = 'mam.lang';
const LOCAL_THEME = 'mam.theme';
const LOGIN_LANG_COOKIE = 'mam.login.lang';
const LOCAL_VIDEO_TOOLS_ORDER = 'mam.video.tools.order';
const LOCAL_ASSET_VIEW_MODE = 'mam.assets.view.mode';
const LOCAL_DETAIL_VIDEO_PIN = 'mam.detail.video.pin';
const SESSION_VIDEO_TOOLS_RETURN_SEARCH = 'mam.videoTools.returnSearch';
const selectedImageVersionIds = new Map();
document.addEventListener('mam:version-order-changed', (event) => {
  const asset = currentAssets.find((item) => String(item.id) === String(event.detail?.assetId));
  if (asset && event.detail?.thumbnailUrl) asset.thumbnailUrl = event.detail.thumbnailUrl;
  if (event.detail?.thumbnailUrl) localStorage.setItem(`mam:version-thumbnail:${event.detail.assetId}`, event.detail.thumbnailUrl);
  if (asset?.versions?.length) {
    try { const order = JSON.parse(localStorage.getItem(`mam:version-order:${asset.id}`) || '[]'); const top = [...asset.versions].sort((a,b) => (order.indexOf(a.versionId) < 0 ? 9999 : order.indexOf(a.versionId)) - (order.indexOf(b.versionId) < 0 ? 9999 : order.indexOf(b.versionId)))[0]; if (top?.snapshotThumbnailUrl) asset.thumbnailUrl = top.snapshotThumbnailUrl; } catch (_error) {}
  }
  renderAssets(currentAssets);
});
const SESSION_CURRENT_USER_LABEL = 'mam.current.user.label';
const LOCAL_PERMISSION_REFRESH = 'mam.permissions.updated';
const I18N_PATH = '/i18n.json?v=20261120-audio-track-cards';
const FALLBACK_LOGOUT_URL = '/oauth2/sign_out?rd=%2Foauth2%2Fstart%3Frd%3D%252F';
const LOGOUT_URL_TIMEOUT_MS = 1200;
const DETAIL_PANEL_BASE_MIN_PX = 377;
const USER_PERMISSION_REFRESH_INTERVAL_MS = 30000;
const DEFAULT_PLAYER_FPS = 25;
const PANELS = [
  { id: 'panelIngest', defaultSize: 1 },
  { id: 'panelAssets', defaultSize: 1.2 },
  { id: 'panelDetail', defaultSize: 1 }
];

let currentAssets = [];
let currentAssetTotal = 0;
let activePlayerCleanup = null;
let activeDetailPinCleanup = null;
let activeViewerLoadingCleanup = null;
let playerUiMode = 'vidstack';
let allowFilelessAssetCreation = false;
let subtitleStyleSettings = {
  customOverlayEnabled: true,
  bottomOffset: 56,
  fontSize: 24,
  textColor: '#ffffff',
  backgroundColor: '#000000',
  backgroundOpacity: 0.72,
  horizontalPadding: 16,
  maxWidth: 82
};

function restoreVideoToolsReturnSearchState() {
  if (isVideoToolsPageMode || (!requestedOpenAssetId && !requestedRestorePanels)) return;
  const escapeSelector = (value) => (window.CSS && typeof window.CSS.escape === 'function'
    ? window.CSS.escape(value)
    : String(value).replace(/["\\]/g, '\\$&'));
  let snapshot = null;
  try {
    snapshot = JSON.parse(sessionStorage.getItem(SESSION_VIDEO_TOOLS_RETURN_SEARCH) || 'null');
    sessionStorage.removeItem(SESSION_VIDEO_TOOLS_RETURN_SEARCH);
  } catch (_error) {
    snapshot = null;
  }
  if (!snapshot || typeof snapshot !== 'object') return;
  if (Date.now() - Number(snapshot.savedAt || 0) > 30 * 60 * 1000) return;
  const fields = snapshot.fields && typeof snapshot.fields === 'object' ? snapshot.fields : {};
  Object.entries(fields).forEach(([name, value]) => {
    const field = searchForm?.querySelector(`[name="${escapeSelector(name)}"]`);
    if (field && 'value' in field) field.value = String(value || '');
  });
  const selectedTypes = new Map((Array.isArray(snapshot.assetTypes) ? snapshot.assetTypes : [])
    .map((item) => [String(item?.value || ''), Boolean(item?.checked)]));
  if (selectedTypes.size) {
    assetTypeFilters.forEach((input) => {
      const value = String(input.value || '');
      if (selectedTypes.has(value)) input.checked = Boolean(selectedTypes.get(value));
    });
  }
}
let detailVideoPinned = localStorage.getItem(LOCAL_DETAIL_VIDEO_PIN) !== '0';
let commonModule = null;
let detailModule = null;
let ingestModule = null;
let selectedAssetId = null;
let currentUserIsSuperAdmin = false;
let currentUserCanAccessAdmin = false;
let currentUserCanAccessS3Sharing = false;
let currentUserCanEditMetadata = false;
let currentUserCanEditOffice = false;
let currentUserCanDeleteAssets = false;
let currentUserCanUsePdfAdvancedTools = false;
let currentUserCanAccessAdvancedSearch = false;
let currentOfficeEditorProvider = 'none';
let currentUsername = '';
let currentUserIdentityCandidates = new Set();
let currentUserGroups = [];
let currentUserRoles = [];
let currentUserAllowedAssetTypes = null;
let currentUserUploadAllowedAssetTypes = null;
let currentUserPermissionSignature = '';
let currentUserRefreshInFlight = null;
let searchSuggestModule = null;
const selectedAssetIds = new Set();
let lastSelectedAssetId = null;
let currentSearchQuery = '';
let currentTagQuery = '';
let currentOcrQuery = '';
let currentSubtitleQuery = '';
let currentClipQuery = '';
let currentSearchHighlightQuery = '';
let currentSearchDidYouMean = '';
let currentSearchFuzzyUsed = false;
let currentOcrHighlightQuery = '';
let currentOcrDidYouMean = '';
let currentOcrFuzzyUsed = false;
let currentSubtitleHighlightQuery = '';
let currentSubtitleDidYouMean = '';
let currentSubtitleFuzzyUsed = false;
let searchResultCounterVisible = false;
const cutMarksByAsset = new Map();
const subtitleOverlayEnabledByAsset = new Map();
let panelSizes = Object.fromEntries(PANELS.map((p) => [p.id, p.defaultSize]));
let panelVisibility = { panelIngest: true, panelAssets: true, panelDetail: true };
let panelLayoutSyncRaf = 0;
let dynamicDetailMinPx = DETAIL_PANEL_BASE_MIN_PX;
let assetViewMode = localStorage.getItem(LOCAL_ASSET_VIEW_MODE) === 'list' ? 'list' : 'grid';
const accessScopeModule = window.createMainAccessScopeModule();

function normalizeIdentity(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return '';
  return normalized
    .replaceAll('ı', 'i')
    .replaceAll('i̇', 'i')
    .replaceAll('ş', 's')
    .replaceAll('ğ', 'g')
    .replaceAll('ü', 'u')
    .replaceAll('ö', 'o')
    .replaceAll('ç', 'c');
}

function setCurrentUserIdentityCandidates(values) {
  currentUserIdentityCandidates = new Set(
    values
      .map((value) => normalizeIdentity(value))
      .filter(Boolean)
  );
}

function currentUserOwnsAsset(asset) {
  if (!asset) return false;
  const owner = normalizeIdentity(asset.owner);
  if (!owner) return false;
  return currentUserIdentityCandidates.has(owner);
}

function currentUserCanDeleteAssetInUi(asset) {
  if (asset?.canDeleteAsset === true) return true;
  if (asset?.canDeleteAsset === false) return false;
  return Boolean(currentUserCanDeleteAssets || currentUserOwnsAsset(asset));
}

function hideSearchSuggestions() {
  return searchSuggestModule?.hideSearchSuggestions?.();
}

function hideOcrSuggestions() {
  return searchSuggestModule?.hideOcrSuggestions?.();
}

function hideSubtitleSuggestions() {
  return searchSuggestModule?.hideSubtitleSuggestions?.();
}

function queueSearchSuggestions() {
  return searchSuggestModule?.queueSearchSuggestions?.();
}

function queueOcrSuggestions() {
  return searchSuggestModule?.queueOcrSuggestions?.();
}

function queueSubtitleSuggestions() {
  return searchSuggestModule?.queueSubtitleSuggestions?.();
}

function setSearchResultCounterVisible(visible) {
  searchResultCounterVisible = Boolean(visible);
  if (!searchResultCounter) return;
  searchResultCounter.classList.toggle('hidden', !searchResultCounterVisible);
}

function updateSearchResultCounter() {
  if (!searchResultCounter) return;
  if (!searchResultCounterVisible) {
    searchResultCounter.textContent = '';
    searchResultCounter.classList.add('hidden');
    return;
  }
  const count = currentAssetTotal;
  searchResultCounter.textContent = String(count);
  searchResultCounter.classList.remove('hidden');
}


function setVideoToolsPageModeActive(active, toolsView = 'video-tools') {
  const normalizedView = String(toolsView || '').trim().toLowerCase();
  isAudioToolsPageMode = Boolean(active && normalizedView === 'audio-tools');
  isVideoToolsPageMode = Boolean(active);
  document.body.classList.toggle('video-tools-page-mode', isVideoToolsPageMode);
}

function applyVideoToolsPanelState(backPanels = '') {
  if (isVideoToolsPageMode) {
    panelVisibility.panelIngest = false;
    panelVisibility.panelAssets = false;
    panelVisibility.panelDetail = true;
  } else if (/^[01]{3}$/.test(backPanels)) {
    panelVisibility.panelIngest = backPanels[0] === '1';
    panelVisibility.panelAssets = backPanels[1] === '1';
    panelVisibility.panelDetail = backPanels[2] === '1';
    if (!panelVisibility.panelIngest && !panelVisibility.panelAssets && !panelVisibility.panelDetail) panelVisibility.panelAssets = true;
  }
  applyPanelLayout();
}

function openVideoToolsInPlace(assetId, startAtSeconds = 0, nextUrl = null, backPanels = '') {
  const id = String(assetId || '').trim();
  if (!id) return false;
  const toolsView = String(nextUrl?.searchParams?.get?.('view') || 'video-tools').trim().toLowerCase() === 'audio-tools' ? 'audio-tools' : 'video-tools';
  setVideoToolsPageModeActive(true, toolsView);
  applyVideoToolsPanelState(backPanels);
  if (nextUrl) window.history.pushState({ view: toolsView, assetId: id }, '', nextUrl.toString());
  getWorkflow()
    .then((workflow) => openAsset(id, workflow, { startAtSeconds: Math.max(0, Number(startAtSeconds) || 0), scrollToVideoTop: true }))
    .catch((error) => alert(error.message || 'Request failed'));
  return true;
}

function leaveVideoToolsInPlace(assetId = '', startAtSeconds = 0, nextUrl = null, backPanels = '') {
  const id = String(assetId || selectedAssetId || '').trim();
  if (activePlayerCleanup) {
    activePlayerCleanup();
    activePlayerCleanup = null;
  }
  if (activeViewerLoadingCleanup) {
    activeViewerLoadingCleanup();
    activeViewerLoadingCleanup = null;
  }
  if (activeDetailPinCleanup) {
    activeDetailPinCleanup();
    activeDetailPinCleanup = null;
  }
  assetDetail.classList.remove('video-tools-page-detail', 'video-detail-mode', 'audio-detail-mode', 'detail-video-pinned');
  assetDetail.innerHTML = `<div class="empty">${escapeHtml(t('loading'))}...</div>`;
  setVideoToolsPageModeActive(false);
  applyVideoToolsPanelState('111');
  if (nextUrl) {
    nextUrl.searchParams.set('restorePanels', '111');
    window.history.pushState({ view: 'detail', assetId: id }, '', nextUrl.toString());
  }
  if (id) {
    requestAnimationFrame(() => {
      getWorkflow()
        .then((workflow) => openAsset(id, workflow, { startAtSeconds: Math.max(0, Number(startAtSeconds) || 0), scrollToVideoTop: true }))
        .catch((error) => alert(error.message || 'Request failed'));
    });
  }
  return true;
}

window.addEventListener('popstate', () => {
  window.location.reload();
});

const shellModule = window.createMainShellModule({
  searchForm,
  assetTypeFilters,
  clearSearchBtn,
  ocrQueryInput,
  panelVideoToolsBtn,
  pageParams,
  isVideoToolsPageMode,
  openVideoToolsInPlace,
  leaveVideoToolsInPlace,
  panelVisibilityRef: {
    get: () => panelVisibility,
    set: (next) => { panelVisibility = next; }
  },
  subtitleOverlayEnabledByAsset,
  hideSearchSuggestions,
  hideOcrSuggestions,
  hideSubtitleSuggestions,
  loadAssets: (...args) => loadAssets(...args),
  isPanelVisible,
  escapeHtml,
  t,
  showShortcutToast,
  currentLangRef: {
    get: () => currentLang
  },
  scheduleNativeSubtitleCuePosition,
  secondsToTimecode,
  PLAYER_FPS: DEFAULT_PLAYER_FPS,
  parseTimecodeInput
});

function openVideoToolsPage(assetId, startAtSeconds = 0, toolsView = 'video-tools') {
  return shellModule.openVideoToolsPage(assetId, startAtSeconds, toolsView);
}

function leaveVideoToolsPage(returnAssetId = '', returnStartAtSeconds = 0) {
  return shellModule.leaveVideoToolsPage(returnAssetId, returnStartAtSeconds);
}

function applyVideoToolsPageLayoutMode() {
  return shellModule.applyVideoToolsPageLayoutMode();
}

function hasActiveSearchFields() {
  return shellModule.hasActiveSearchFields();
}

function updateClearSearchButtonState() {
  return shellModule.updateClearSearchButtonState();
}

async function clearSearchFields() {
  return shellModule.clearSearchFields();
}

function getActiveOcrQueryInput() {
  return shellModule.getActiveOcrQueryInput();
}

async function toggleFullscreenForElement(targetEl) {
  return shellModule.toggleFullscreenForElement(targetEl);
}

function initFullscreenOverlay(mediaEl, fullscreenTarget, asset = null) {
  return shellModule.initFullscreenOverlay(mediaEl, fullscreenTarget, asset);
}

function setPanelVideoToolsButtonState(visible, onClick = null, toolsType = 'video') {
  return shellModule.setPanelVideoToolsButtonState(visible, onClick, toolsType);
}

function syncOcrQueryInputs(source) {
  return shellModule.syncOcrQueryInputs(source);
}

function setSubtitleOverlayEnabled(assetId, enabled) {
  return shellModule.setSubtitleOverlayEnabled(assetId, enabled);
}

function showShortcutToast(message, options) {
  return shellModule.showShortcutToast(message, options);
}

const i18n = {
  en: {
    subtitle_lang_german_short: 'Ger',
    subtitle_lang_other: 'Other',
    subtitle_language_code: 'Language code',
    subtitle_lang_other_hint: 'Use de for German or fr for French. You can enter any supported language code.',
    subtitle_lang_code_placeholder: 'e.g. de',
    subtitle_lang_code_help: 'Show language code examples',
    subtitle_lang_german: 'German',
    subtitle_lang_french: 'French',
    subtitle_language_code_required: 'Enter a valid language code (for example, de or fr).',
    app_title: 'Belgelik',
    app_subtitle: 'Dalet-style MVP: ingest, metadata, versions',
    current_user: 'Current User',
    user_loading: 'Loading...',
    unknown_user: 'Unknown user',
    logout: 'Logout',
    language_label: 'Language',
    theme_label: 'Theme',
    theme_dark: 'Dark',
    theme_light: 'Light',
    admin_page: 'Admin',
    ingest_title: 'Ingest Asset',
    search_title: 'Search',
    clear_search_fields: 'Clear all search fields',
    search_upload_tag: 'SEARCH / UPLOAD',
    assets_title: 'Assets',
    asset_page_size: 'Per page',
    current_page: 'Current page',
    previous_page: 'Previous page',
    next_page: 'Next page',
    asset_detail_title: 'Detail',
    select_asset: 'Select an asset.',
    ph_title: 'Title',
    title: 'Title',
    ph_type: 'Type',
    type_video: 'Video',
    type_audio: 'Audio',
    type_document: 'Document',
    type_photo: 'Photo',
    type_other: 'Other',
    ph_owner: 'Owner',
    choose_file: 'Choose File',
    ph_tags: 'Tags (comma separated)',
    ph_duration_auto: 'Duration auto-detected',
    ph_source: 'Source path',
    ph_description: 'Description',
    description: 'Description',
    tags: 'Tags',
    ph_query: 'Query',
    ph_ocr_query: 'OCR Search',
    ph_subtitle_query: 'Subtitle Search',
    ph_tag: 'Tag',
    ph_type_simple: 'Type',
    filter_types: 'Types',
    list_view: 'List View',
    thumbnail_view: 'Thumbnail View',
    trash_scope: 'Trash',
    trash_active: 'Active assets',
    trash_only: 'Trash only',
    trash_all: 'All (active + trash)',
    btn_upload_create: 'Upload & Create Asset',
    uploading: 'Uploading',
    processing: 'Processing',
    upload_background_started: 'Upload continues in background',
    upload_navigation_warning: 'An upload is in progress. Wait for it to finish before opening the admin page.',
    upload_admin_new_tab_confirm: 'An upload is in progress. To keep it running, the admin page will open in a new tab. Continue?',
    upload_admin_opened_new_tab: 'The upload is continuing in the background. The admin page was opened in a new tab.',
    asset_uploaded: 'Asset uploaded',
    upload_finished: 'Upload finished',
    upload_failed: 'Upload failed',
    search_loading: 'Searching...',
    btn_apply_filters: 'Apply Filters',
    search_result_count: '{count} matches',
    no_assets: 'No assets found.',
    playback_source: 'Playback source',
    low_res_proxy: 'Low-res proxy',
    original_file: 'Original file',
    proxy_status: 'Proxy status',
    proxy_required: 'Proxy not ready. Video playback is available after proxy generation.',
    playback_audio_language: 'Playback audio language',
    playback_audio_default: 'Default audio',
    play: 'Play',
    playback_position: 'Playback position',
    volume: 'Volume',
    stop: 'Stop',
    pause: 'Pause',
    prev_frame: 'Prev Frame',
    next_frame: 'Next Frame',
    reverse_frame: 'Reverse Frame',
    forward_frame: 'Forward Frame',
    timecode: 'Timecode',
    tc: 'TC',
    set_in: 'Set IN',
    set_out: 'Set OUT',
    go_in: 'Go IN',
    go_out: 'Go OUT',
    clear: 'Clear',
    save_cut: 'Save Cut',
    clip_name: 'Clip Name',
    ph_clip_name: 'Enter clip name',
    delete_marks: 'Delete Marks',
    delete_cut: 'Delete Cut',
    edit_clip: 'Edit Clip',
    rename_clip_prompt: 'Enter new clip name',
    edit_in_prompt: 'Enter IN timecode (HH:MM:SS:FF)',
    edit_out_prompt: 'Enter OUT timecode (HH:MM:SS:FF)',
    invalid_timecode: 'Invalid timecode format.',
    invalid_in_out: 'OUT must be greater than or equal to IN.',
    clip_editor_title: 'Edit Clip',
    clip_editor_name: 'Clip Name',
    clip_editor_in: 'IN Timecode',
    clip_editor_out: 'OUT Timecode',
    clip_editor_cancel: 'Cancel',
    clip_editor_save: 'Save',
    jump_to_cut: 'Jump',
    play_cut: 'Play Clip',
    original_master: 'Original master',
    open_file: 'Open file',
    audio_channels: 'Audio Channels',
    group_channel_selection: 'Group channel selection',
    hide_audio_graph: 'Hide Audio Graph',
    show_audio_graph: 'Show Audio Graph',
    open_pdf: 'Open PDF',
    open_document: 'Open document file',
    open_attached: 'Open attached file',
    no_media: 'No media file attached.',
    no_description: 'No description',
    owner: 'Owner',
    type: 'Type',
    duration: 'Duration',
    file_size: 'Size',
    technical_info: 'Technical Info',
    tech_loading: 'Loading technical info...',
    tech_unavailable: 'Technical info unavailable.',
    tech_container: 'Container',
    tech_resolution: 'Resolution',
    tech_video_codec: 'Video codec',
    tech_frame_rate: 'Frame rate',
    tech_pixel_format: 'Pixel format',
    tech_audio_codec: 'Audio codec',
    tech_audio_channels: 'Audio channels',
    tech_sample_rate: 'Sample rate',
    tech_duration: 'Duration',
    tech_bitrate: 'Bitrate',
    tech_file_size: 'File size',
    status: 'Status',
    trash: 'Trash',
    in_trash: 'In Trash',
    active: 'Active',
    restore: 'Restore',
    delete_asset: 'Delete',
    delete_permanent: 'Delete Permanently',
    move_to_trash_confirm: 'Move this asset to trash?',
    move_to_trash: 'Move To Trash',
    asset_viewer: 'Asset Viewer',
    edit_metadata: 'Edit Metadata',
    save_metadata: 'Save Metadata',
    metadata_save_failed: 'Metadata save failed.',
    metadata_edit_locked: 'You do not have permission to edit metadata.',
    asset_visibility: 'Asset visibility',
    visibility_private: 'Hide',
    visibility_group: 'Owner groups',
    visibility_groups: 'Selected groups/users',
    visibility_public: 'Public',
    owner_groups: 'Owner groups',
    allowed_groups: 'Allowed groups',
    allowed_users: 'Allowed users',
    denied_groups: 'Denied groups',
    denied_users: 'Denied users',
    edit_allowed_groups: 'Editable groups',
    edit_allowed_users: 'Editable users',
    edit_denied_groups: 'Edit denied groups',
    edit_denied_users: 'Edit denied users',
    save_visibility: 'Save visibility',
    visibility_save_failed: 'Failed to save asset visibility.',
    dublin_core: 'Dublin Core Metadata',
    dc_title: 'DC Title',
    dc_creator: 'DC Creator',
    dc_subject: 'DC Subject',
    dc_description: 'DC Description',
    dc_publisher: 'DC Publisher',
    dc_contributor: 'DC Contributor',
    dc_date: 'DC Date',
    dc_type: 'DC Type',
    dc_format: 'DC Format',
    dc_identifier: 'DC Identifier',
    dc_source: 'DC Source',
    dc_language: 'DC Language',
    dc_relation: 'DC Relation',
    dc_coverage: 'DC Coverage',
    dc_rights: 'DC Rights',
    add_version: 'Add Version',
    what_changed: 'What changed',
    create_version: 'Create Version',
    preview_version: 'Preview',
    ph_inline_tags: 'tag1, tag2',
    ph_version_label: 'v2',
    versions: 'Versions',
    versions_empty: 'No versions yet.',
    attachments: 'Attachments',
    attachments_empty: 'No attachments yet.',
    version_preview_loaded: '{name} preview loaded',
    default_version: 'Default',
    make_default_version: 'Make default',
    download_attachment: 'Download',
    edit_attachment_name: 'Edit name',
    delete_attachment: 'Delete',
    version_label: 'Version',
    file_name: 'File name',
    files: 'Files',
    add_file: 'Add file',
    add_file_or_version: 'Add File / Add Version',
    upload_file: 'Upload File',
    upload_version: 'Upload Version',
    choose_file: 'Choose file',
    no_file_chosen: 'No file chosen',
    version_file_required: 'Please select a file.',
    version_added: 'Version added',
    attachment_added: 'File added',
    file_role: 'File role',
    new_version: 'New version',
    attachment_file: 'Attachment',
    restore_pdf_version: 'Restore PDF',
    restore_office_version: 'Restore Office',
    restore_pdf_original: 'Restore Original PDF',
    restore_office_original: 'Restore Original Office',
    download_pdf_original: 'Download Original PDF',
    download_office_original: 'Download Original Office',
    download_version: 'Download Version',
    restore_pdf_confirm: 'Restore this PDF version? Current PDF state will be saved as a new restore version.',
    restore_pdf_original_confirm: 'Restore the original PDF snapshot?',
    restore_office_original_confirm: 'Restore the original Office snapshot?',
    restore_pdf_unavailable: 'No snapshot',
    delete_pdf_version: 'Delete PDF Edit',
    delete_pdf_version_confirm: 'Delete this PDF edit version entry?',
    delete_version: 'Delete Version',
    delete_version_confirm: 'Delete this version entry?',
    edit_version_name: 'Rename Version',
    edit_version_name_prompt: 'New version name',
    edit_version_note_prompt: 'Version note (optional)',
    version_actor: 'By',
    version_action: 'Action',
    version_change_type: 'Change Type',
    action_ingest: 'Ingest',
    action_manual: 'Manual',
    action_office_save: 'Office Save',
    action_pdf_save: 'PDF Save',
    action_pdf_restore: 'PDF Restore',
    action_pdf_restore_original: 'PDF Original Restore',
    action_office_restore: 'Office Restore',
    action_office_restore_original: 'Office Original Restore',
    restore_office_confirm: 'Restore this Office version?',
    action_file_replace: 'File Replace',
    pdf_change_redaction: 'Redaction',
    pdf_change_text_insert: 'Text Insert',
    pdf_change_annotation: 'Annotation',
    pdf_change_mixed: 'Mixed',
    pdf_change_unknown: 'Unknown',
    multi_selected: 'Multiple assets selected',
    selected_count: 'Selected count',
    bulk_delete_selected: 'Delete Selected Permanently',
    bulk_move_to_trash: 'Move Selected To Trash',
    bulk_clear_selection: 'Clear Selection',
    bulk_delete_confirm: 'Permanently delete {count} selected assets? This cannot be undone.',
    bulk_move_to_trash_confirm: 'Move {count} selected assets to trash?',
    segment: 'DUR',
    in_label: 'IN',
    out_label: 'OUT',
    trash_confirm: 'Permanently delete this asset? This cannot be undone.',
    select_media_first: 'Select a media file to upload.',
    asset_title_required: 'Please enter an asset name.',
    fileless_asset_confirm: 'No file is selected. Create this asset using metadata only?',
    fileless_asset_creation_disabled: 'Creating an asset without a file is disabled.',
    asset_created: 'Asset created',
    upload_empty_file: 'The selected file is empty (0 KB). Please choose a complete file.',
    asset_type_upload_forbidden: 'You are not allowed to upload this asset type.',
    upload_type_mismatch: 'Selected asset type is {expected}, but the selected file looks like {actual}. Please choose a matching file or change the asset type.',
    proxy_failed: 'Proxy failed. Switched to original media.',
    proxy_fallback_status: 'fallback',
    webaudio_unavailable: 'Web Audio API is not available in this browser.',
    audiograph_unsupported: 'Audio graph is not supported in this browser.',
    channel_on: 'ON',
    channel_off: 'OFF',
    preview_loading: 'Loading preview...',
    preview_not_available: 'Preview not available.',
    preview_not_supported: 'Preview not supported for this file type.',
    preview_search_placeholder: 'Search in preview',
    preview_search_empty: 'No matches',
    preview_next: 'Next',
    preview_find: 'Find',
    preview_search_error: 'Search failed',
    preview_reset: 'Reset',
    pdf_preview_unavailable: 'PDF preview engine is unavailable.',
    generate_proxy: 'Generate Proxy',
    download_asset: 'Download',
    download_proxy: 'Download Proxy',
    video_native_audio: 'Native video audio mode is active.',
    subtitles: 'Subtitles',
    subtitle_lang: 'Language',
    subtitle_lang_turkish: 'Turkish',
    subtitle_lang_english: 'English',
    subtitle_upload_lang_confirm: 'Upload this subtitle as {lang} ({code})? To use a different language, change the selection in the Language menu.',
    subtitle_none: 'No subtitle loaded',
    subtitle_loaded: 'Subtitle loaded',
    subtitle_source_embedded: 'Embedded',
    subtitle_embedded_image_unsupported: 'Image-based subtitle (text preview unavailable)',
    subtitle_upload: 'Upload Subtitle',
    subtitle_generate: 'Generate Subtitle',
    subtitle_generate_from_media: 'Generate subtitles with AI',
    subtitle_import_file: 'Import subtitle file',
    subtitle_translate_tr: 'Translate to Turkish',
    subtitle_translate_started: 'Subtitle translation started. Please wait...',
    subtitle_translate_success: 'Subtitle translated.',
    subtitle_translate_failed: 'Subtitle translation failed.',
    subtitle_translate_source_required: 'Select or load a source subtitle first.',
    subtitle_use_whisperx: 'Use WhisperX align',
    subtitle_model: 'Model',
    subtitle_model_tiny: 'Tiny',
    subtitle_model_base: 'Base',
    subtitle_model_small: 'Small',
    subtitle_use_zemberek: 'Use Zemberek correction',
    subtitle_audio_stream: 'Audio stream',
    subtitle_audio_stream_default: 'Default stream',
    subtitle_audio_stream_select: 'Select audio stream',
    subtitle_audio_stream_required: 'Please select the audio stream for the subtitles you want to generate using the Audio stream option.',
    subtitle_audio_channel: 'Channel',
    subtitle_audio_channel_mix: 'Mix all channels',
    subtitle_upload_success: 'Subtitle uploaded.',
    subtitle_generate_success: 'Subtitle generated.',
    tool_options: 'Options',
    subtitle_file_required: 'Please choose a .srt or .vtt subtitle file first.',
    subtitle_name: 'Subtitle name',
    subtitle_save_name: 'Save name',
    subtitle_list: 'Subtitle list',
    subtitle_use: 'Use',
    subtitle_active: 'Active',
    subtitle_default_for_language: 'Default · {lang}',
    subtitle_make_default: 'Set as default for this language',
    subtitle_now_showing: 'Now showing',
    subtitle_download: 'Download',
    subtitle_remove: 'Remove',
    subtitle_remove_confirm: 'Remove this subtitle from the list?',
    subtitle_no_items: 'No subtitle items',
    subtitle_search_ph: 'Search in subtitle text',
    subtitle_search_btn: 'Search Subtitle',
    subtitle_search_empty: 'No subtitle match.',
    subtitle_did_you_mean: 'Did you mean',
    subtitle_search_results: 'Subtitle Matches',
    subtitle_jump: 'Jump',
    ocr_hit: 'OCR',
    ocr_badge: 'OCR',
    subtitle_badge: 'SUB',
    subtitle_choose_language: 'Choose subtitle language',
    subtitle_lang_turkish_short: 'Tur',
    subtitle_lang_english_short: 'Eng',
    asset_artifacts: 'Available artifacts',
    video_ocr: 'Video OCR',
    video_ocr_interval: 'Interval (sec)',
    video_ocr_range_mode: 'TC selection',
    video_ocr_range_full: 'Do not select TC',
    video_ocr_range_manual: 'Select TC',
    video_ocr_range_in: 'In TC',
    video_ocr_range_out: 'Out TC',
    video_ocr_range_invalid: 'Invalid timecode range. Example: 00:00:10:00 - 00:00:20:00',
    video_ocr_range_order: 'OUT TC must be greater than IN TC.',
    video_ocr_lang: 'OCR lang',
    video_ocr_preset: 'Preset',
    video_ocr_preset_general: 'General',
    video_ocr_preset_ticker: 'Ticker (right to left)',
    video_ocr_preset_credits: 'Credits (bottom to top)',
    video_ocr_preset_static: 'Static text',
    ocr_stage_preprocess: 'Pre-process',
    ocr_stage_process: 'Process',
    ocr_stage_postprocess: 'Post-process',
    video_ocr_engine: 'Engine',
    video_ocr_preprocess: 'Preprocess',
    video_ocr_preprocess_off: 'Off',
    video_ocr_preprocess_light: 'Light',
    video_ocr_preprocess_strong: 'Strong',
    video_ocr_blur_filter: 'Blur filter',
    video_ocr_blur_threshold: 'Blur threshold',
    video_ocr_region_mode: 'Ticker mode',
    video_ocr_ticker_height: 'Ticker height (%)',
    video_ocr_engine_paddle: 'PaddleOCR',
    video_ocr_name: 'OCR name',
    video_ocr_name_ph: 'Optional OCR file name',
    video_ocr_advanced: 'Scene-based OCR',
    video_ocr_advanced_help: 'Samples extra frames on scene changes and merges repeated text into longer time ranges.',
    video_ocr_ai_correct: 'Turkish offline correction',
    video_ocr_static_filter: 'Filter static overlays',
    video_ocr_ignore_phrases: 'Ignore phrases',
    video_ocr_ignore_phrases_ph: 'NotebookLM, watermark',
    video_ocr_min_display: 'Min visible (sec)',
    video_ocr_merge_gap: 'Merge gap (sec)',
    video_ocr_extract: 'Extract Text',
    video_ocr_running: 'OCR extraction running...',
    video_ocr_done: 'OCR extraction completed.',
    video_ocr_failed: 'OCR extraction failed.',
    video_ocr_download: 'Download OCR file',
    video_ocr_save_db: 'Save to database',
    video_ocr_saved: 'OCR result saved to database.',
    video_ocr_list: 'OCR results',
    video_ocr_no_items: 'No OCR results yet.',
    video_ocr_active: 'Active',
    video_ocr_use: 'Set active',
    video_ocr_remove: 'Delete',
    video_ocr_remove_confirm: 'Delete this OCR result?',
    ocr_lines_short: 'lines',
    ocr_segments_short: 'segments',
    hide_section: 'Hide',
    video_clips: 'Video Clips',
    audio_clips: 'Audio Clips',
    audio_tools: 'Audio Tools',
    subtitle_font_size: 'Subtitle font size',
    subtitle_font_decrease: 'Decrease subtitle font size',
    subtitle_font_increase: 'Increase subtitle font size',
    move_up: 'Up',
    move_down: 'Down',
    subtitle_rename_success: 'Subtitle name saved.',
    subtitle_job_started: 'Subtitle generation started. Please wait...',
    subtitle_job_failed: 'Subtitle generation failed.',
    subtitle_shortcut_on: 'Subtitles on',
    subtitle_shortcut_off: 'Subtitles off',
    video_tools: 'Video Tools',
    video_tools_title: 'Video Tools',
    audio_tools_title: 'Audio Tools',
    video_tools_page_back: 'Back to Main View',
    video_tools_page_subtitle: 'Focused workspace for subtitle, OCR, audio channels and clip tools.',
    pin_video: 'Pin video',
    unpin_video: 'Unpin video',
    close: 'Close',
    fullscreen_image: 'Full screen',
    photo_ocr_settings: 'Photo OCR',
    photo_ocr_attachment_source: 'Attachment OCR: {name}',
    photo_ocr_title: 'Photo OCR',
    photo_ocr_lang: 'OCR language',
    photo_ocr_label: 'OCR file name',
    photo_ocr_extract: 'Extract OCR',
    photo_ocr_running: 'Extracting photo OCR...',
    photo_ocr_queued: 'Photo OCR queued. It will continue in the background if this window closes.',
    photo_ocr_done: 'Photo OCR completed.',
    photo_ocr_failed: 'Photo OCR failed.',
    photo_ocr_loading_text: 'Loading saved OCR text…',
    photo_ocr_text_load_failed: 'Could not load saved OCR text.',
    photo_ocr_result: 'OCR result',
    photo_ocr_no_result: 'No OCR text yet.',
    fullscreen_overlay_settings: 'Overlay Settings',
    fullscreen_overlay_show_controls: 'Show controls',
    fullscreen_overlay_show_timecode: 'Show timecode',
    fullscreen_overlay_show_subtitles: 'Show subtitles',
    fullscreen_overlay_show_audio_graph: 'Show audio graph',
    subtitle_current: 'Current subtitle',
    subtitle_overlay_enabled: 'Show subtitles'
  },
  tr: {
    subtitle_lang_german_short: 'Alm',
    subtitle_lang_other: 'Diğer',
    subtitle_language_code: 'Dil kodu',
    subtitle_lang_other_hint: 'Almanca için de, Fransızca için fr yazın. Desteklenen başka bir dil kodu da girebilirsiniz.',
    subtitle_lang_code_placeholder: 'örn. de',
    subtitle_lang_code_help: 'Dil kodu örneklerini göster',
    subtitle_lang_german: 'Almanca',
    subtitle_lang_french: 'Fransızca',
    subtitle_language_code_required: 'Geçerli bir dil kodu girin (örneğin de veya fr).',
    app_title: 'Belgelik',
    app_subtitle: 'Dalet benzeri MVP: ingest, metadata, iş akışı, versiyonlar',
    current_user: 'Giriş yapan',
    user_loading: 'Yükleniyor...',
    unknown_user: 'Bilinmeyen kullanıcı',
    logout: 'Çıkış Yap',
    language_label: 'Dil',
    theme_label: 'Tema',
    theme_dark: 'Koyu',
    theme_light: 'Açık',
    admin_page: 'Yönetim',
    ingest_title: 'Varlık Yükle',
    search_title: 'Ara',
    clear_search_fields: 'Tüm arama alanlarını temizle',
    search_upload_tag: 'ARA / YUKLE',
    assets_title: 'Varlıklar',
    asset_page_size: 'Sayfa başına',
    current_page: 'Geçerli sayfa',
    previous_page: 'Önceki sayfa',
    next_page: 'Sonraki sayfa',
    asset_detail_title: 'Detay',
    select_asset: 'Bir varlık seçin.',
    ph_title: 'Başlık',
    title: 'Başlık',
    ph_type: 'Tür',
    type_video: 'Video',
    type_audio: 'Ses',
    type_document: 'Doküman',
    type_photo: 'Fotoğraf',
    type_other: 'Diğer',
    ph_owner: 'Sahip',
    choose_file: 'Dosya Seç',
    ph_tags: 'Etiketler (virgülle)',
    ph_duration_auto: 'Süre otomatik algılanır',
    ph_source: 'Kaynak yolu',
    ph_description: 'Açıklama',
    description: 'Açıklama',
    tags: 'Etiketler',
    ph_query: 'Sorgu',
    ph_ocr_query: 'OCR Arama',
    ph_subtitle_query: 'Altyazı Arama',
    ph_tag: 'Etiket',
    ph_type_simple: 'Tür',
    filter_types: 'Türler',
    list_view: 'Liste Görünümü',
    thumbnail_view: 'Küçük Görsel Görünümü',
    trash_scope: 'Çöp',
    trash_active: 'Aktif varlıklar',
    trash_only: 'Çöp kutusu',
    trash_all: 'Hepsi (aktif + çöp)',
    btn_upload_create: 'Yükle ve Oluştur',
    uploading: 'Yükleniyor',
    processing: 'İşleniyor',
    upload_background_started: 'yükleme arka planda devam ediyor',
    upload_navigation_warning: 'Yükleme devam ediyor. Yönetim sayfasını açmadan önce yüklemenin bitmesini bekleyin.',
    upload_admin_new_tab_confirm: 'Yükleme devam ediyor. Kesilmemesi için Yönetim sayfası yeni sekmede açılacak. Devam edilsin mi?',
    upload_admin_opened_new_tab: 'Yükleme arka planda devam ediyor. Yönetim sayfası yeni sekmede açıldı.',
    asset_uploaded: 'Varlık yüklendi',
    upload_finished: 'yükleme bitti',
    upload_failed: 'yükleme başarısız',
    search_loading: 'Aranıyor...',
    btn_apply_filters: 'Filtreleri Uygula',
    search_result_count: '{count} eslesme',
    no_assets: 'Varlık bulunamadı.',
    playback_source: 'Oynatma kaynağı',
    low_res_proxy: 'Düşük çözünürlük proxy',
    original_file: 'Orijinal dosya',
    proxy_status: 'Proxy durumu',
    proxy_required: 'Proxy hazır değil. Video oynatma, proxy üretimi tamamlanınca kullanılabilir.',
    playback_audio_language: 'Oynatma ses dili',
    playback_audio_default: 'Varsayılan ses',
    play: 'Oynat',
    playback_position: 'Oynatma konumu',
    volume: 'Ses düzeyi',
    stop: 'Durdur',
    pause: 'Duraklat',
    prev_frame: 'Önceki Kare',
    next_frame: 'Sonraki Kare',
    reverse_frame: 'Geri Kare',
    forward_frame: 'Ileri Kare',
    timecode: 'Zaman Kodu',
    tc: 'TC',
    set_in: 'IN İşaretle',
    set_out: 'OUT İşaretle',
    go_in: 'IN Git',
    go_out: 'OUT Git',
    clear: 'Temizle',
    save_cut: 'Kesimi Kaydet',
    clip_name: 'Klip Adi',
    ph_clip_name: 'Klip adi girin',
    delete_marks: 'İşaretleri Sil',
    delete_cut: 'Kesimi Sil',
    edit_clip: 'Klip Duzenle',
    rename_clip_prompt: 'Yeni klip adini girin',
    edit_in_prompt: 'IN zaman kodunu girin (SS:DD:SS:KK)',
    edit_out_prompt: 'OUT zaman kodunu girin (SS:DD:SS:KK)',
    invalid_timecode: 'Gecersiz zaman kodu formati.',
    invalid_in_out: 'OUT, IN degerinden kucuk olamaz.',
    clip_editor_title: 'Klip Duzenle',
    clip_editor_name: 'Klip Adi',
    clip_editor_in: 'IN Zaman Kodu',
    clip_editor_out: 'OUT Zaman Kodu',
    clip_editor_cancel: 'Iptal',
    clip_editor_save: 'Kaydet',
    jump_to_cut: 'Git',
    play_cut: 'Klip Oynat',
    original_master: 'Orijinal master',
    open_file: 'Dosyayı Aç',
    audio_channels: 'Ses Kanalları',
    group_channel_selection: 'Grup kanal seçimi',
    hide_audio_graph: 'Ses Grafiğini Gizle',
    show_audio_graph: 'Ses Grafiğini Göster',
    open_pdf: 'PDF Aç',
    open_document: 'Dokümanı Aç',
    open_attached: 'Ekli dosyayı aç',
    no_media: 'Eklenmiş medya dosyası yok.',
    no_description: 'Açıklama yok',
    owner: 'Sahip',
    type: 'Tür',
    duration: 'Süre',
    file_size: 'Boyut',
    technical_info: 'Teknik Bilgiler',
    tech_loading: 'Teknik bilgiler yükleniyor...',
    tech_unavailable: 'Teknik bilgiler alınamadı.',
    tech_container: 'Kapsayıcı',
    tech_resolution: 'Çözünürlük',
    tech_video_codec: 'Video codec',
    tech_frame_rate: 'Kare hızı',
    tech_pixel_format: 'Piksel formatı',
    tech_audio_codec: 'Ses codec',
    tech_audio_channels: 'Ses kanalı',
    tech_sample_rate: 'Örnekleme hızı',
    tech_duration: 'Süre',
    tech_bitrate: 'Bitrate',
    tech_file_size: 'Dosya boyutu',
    status: 'Durum',
    trash: 'Çöp',
    in_trash: 'Çöpte',
    active: 'Aktif',
    restore: 'Geri Yükle',
    delete_asset: 'Sil',
    delete_permanent: 'Kalıcı Sil',
    move_to_trash_confirm: 'Bu varlık çöpe taşınsın mı?',
    move_to_trash: 'Çöpe Taşı',
    asset_viewer: 'Varlık Görüntüleyici',
    edit_metadata: 'Metadata Düzenle',
    save_metadata: 'Metadata Kaydet',
    metadata_save_failed: 'Metadata kaydetme başarısız.',
    metadata_edit_locked: 'Metadata düzenleme yetkiniz yok.',
    asset_visibility: 'Varlık görünürlüğü',
    visibility_private: 'Gizle',
    visibility_group: 'Yükleyen grup',
    visibility_groups: 'Seçili grup/kullanıcı',
    visibility_public: 'Herkese açık',
    owner_groups: 'Sahip gruplar',
    allowed_groups: 'İzinli gruplar',
    allowed_users: 'İzinli kullanıcılar',
    denied_groups: 'Göremeyen gruplar',
    denied_users: 'Göremeyen kullanıcılar',
    edit_allowed_groups: 'Değiştirebilen gruplar',
    edit_allowed_users: 'Değiştirebilen kullanıcılar',
    edit_denied_groups: 'Değiştiremeyen gruplar',
    edit_denied_users: 'Değiştiremeyen kullanıcılar',
    save_visibility: 'Görünürlüğü kaydet',
    visibility_save_failed: 'Varlık görünürlüğü kaydedilemedi.',
    dublin_core: 'Dublin Core Metadata',
    dc_title: 'DC Başlık',
    dc_creator: 'DC Oluşturan',
    dc_subject: 'DC Konu',
    dc_description: 'DC Açıklama',
    dc_publisher: 'DC Yayıncı',
    dc_contributor: 'DC Katkıda Bulunan',
    dc_date: 'DC Tarih',
    dc_type: 'DC Tür',
    dc_format: 'DC Biçim',
    dc_identifier: 'DC Tanımlayıcı',
    dc_source: 'DC Kaynak',
    dc_language: 'DC Dil',
    dc_relation: 'DC İlişki',
    dc_coverage: 'DC Kapsam',
    dc_rights: 'DC Haklar',
    add_version: 'Versiyon Ekle',
    what_changed: 'Ne değişti',
    create_version: 'Versiyon Oluştur',
    preview_version: 'Önizle',
    ph_inline_tags: 'etiket1, etiket2',
    ph_version_label: 'v2',
    versions: 'Versiyonlar',
    versions_empty: 'Henüz versiyon yok.',
    attachments: 'Ek dosyalar',
    attachments_empty: 'Henüz ek dosya yok.',
    version_preview_loaded: '{name} önizlemesi yüklendi',
    default_version: 'Varsayılan',
    make_default_version: 'Varsayılan yap',
    download_attachment: 'İndir',
    edit_attachment_name: 'Adını düzenle',
    delete_attachment: 'Sil',
    version_label: 'Versiyon',
    file_name: 'Dosya adı',
    files: 'Dosyalar',
    add_file: 'Dosya ekle',
    add_file_or_version: 'Dosya Ekle / Versiyon Ekle',
    upload_file: 'Dosya Yükle',
    upload_version: 'Versiyon Yükle',
    choose_file: 'Dosya seç',
    no_file_chosen: 'Dosya seçilmedi',
    version_file_required: 'Lütfen bir dosya seçin.',
    version_added: 'Versiyon eklendi',
    attachment_added: 'Dosya eklendi',
    file_role: 'Dosya rolü',
    new_version: 'Yeni versiyon',
    attachment_file: 'Ek dosya',
    restore_pdf_version: 'PDF Geri Yükle',
    restore_office_version: 'Office Geri Yükle',
    restore_pdf_original: "Orijinal PDF'ye Dön",
    restore_office_original: "Orijinal Office'e Dön",
    download_pdf_original: "Orijinal PDF'yi İndir",
    download_office_original: "Orijinal Office'i İndir",
    download_version: 'Versiyonu İndir',
    restore_pdf_confirm: 'Bu PDF sürümüne geri dönülsün mü? Mevcut PDF durumu yeni bir restore sürümü olarak kaydedilir.',
    restore_pdf_original_confirm: 'Orijinal PDF snapshotına geri dönülsün mü?',
    restore_office_original_confirm: 'Orijinal Office snapshotına geri dönülsün mü?',
    restore_pdf_unavailable: 'Snapshot yok',
    delete_pdf_version: 'PDF Edit Sürümünü Sil',
    delete_pdf_version_confirm: 'Bu PDF edit sürüm kaydı silinsin mi?',
    delete_version: 'Versiyonu Sil',
    delete_version_confirm: 'Bu versiyon kaydı silinsin mi?',
    edit_version_name: 'Versiyon Adını Düzenle',
    edit_version_name_prompt: 'Yeni versiyon adı',
    edit_version_note_prompt: 'Versiyon notu (opsiyonel)',
    version_actor: 'Yapan',
    version_action: 'İşlem',
    version_change_type: 'Değişiklik Türü',
    action_ingest: 'Yükleme',
    action_manual: 'Manuel',
    action_office_save: 'Office Kaydetme',
    action_pdf_save: 'PDF Kaydetme',
    action_pdf_restore: 'PDF Geri Yükleme',
    action_pdf_restore_original: 'PDF Orijinaline Dönüş',
    action_office_restore: 'Office Geri Yükleme',
    action_office_restore_original: 'Office Orijinaline Dönüş',
    restore_office_confirm: 'Bu Office sürümüne geri dönülsün mü?',
    action_file_replace: 'Dosya Değiştirme',
    pdf_change_redaction: 'Karartma',
    pdf_change_text_insert: 'Yazı Ekleme',
    pdf_change_annotation: 'Not/Şekil',
    pdf_change_mixed: 'Karma',
    pdf_change_unknown: 'Bilinmiyor',
    multi_selected: 'Birden fazla varlık seçildi',
    selected_count: 'Seçili adet',
    bulk_delete_selected: 'Seçilileri Kalıcı Sil',
    bulk_move_to_trash: 'Seçilileri Çöpe Taşı',
    bulk_clear_selection: 'Seçimi Temizle',
    bulk_delete_confirm: '{count} seçili varlık kalıcı silinsin mi? Bu işlem geri alınamaz.',
    bulk_move_to_trash_confirm: '{count} seçili varlık çöpe taşınsın mı?',
    segment: 'DUR',
    in_label: 'IN',
    out_label: 'OUT',
    trash_confirm: 'Bu varlık kalıcı olarak silinecek. Geri alınamaz.',
    select_media_first: 'Yüklemek için medya dosyası seçin.',
    asset_title_required: 'Lütfen varlık adını girin.',
    fileless_asset_confirm: 'Dosya seçilmedi. Varlık yalnızca metadata ile oluşturulsun mu?',
    fileless_asset_creation_disabled: 'Dosya olmadan varlık oluşturma devre dışı.',
    asset_created: 'Varlık oluşturuldu',
    upload_empty_file: 'Seçilen dosya boş (0 KB). Lütfen tam inmiş/geçerli bir dosya seçin.',
    asset_type_upload_forbidden: 'Bu varlık türünü yükleme yetkiniz yok.',
    upload_type_mismatch: 'Seçilen varlık türü {expected}, ancak seçilen dosya {actual} gibi görünüyor. Lütfen uygun dosya seçin veya varlık türünü değiştirin.',
    proxy_failed: 'Proxy açılamadı. Orijinal medyaya geçildi.',
    proxy_fallback_status: 'yedek',
    webaudio_unavailable: 'Bu tarayıcıda Web Audio API desteklenmiyor.',
    audiograph_unsupported: 'Bu tarayıcıda ses grafiği desteklenmiyor.',
    channel_on: 'AÇIK',
    channel_off: 'KAPALI',
    preview_loading: 'Önizleme yükleniyor...',
    preview_not_available: 'Önizleme mevcut değil.',
    preview_not_supported: 'Bu dosya türü için önizleme desteklenmiyor.',
    preview_search_placeholder: 'Önizlemede ara',
    preview_search_empty: 'Eşleşme yok',
    preview_next: 'Sonraki',
    preview_find: 'Bul',
    preview_search_error: 'Arama basarisiz',
    preview_reset: 'Sifirla',
    pdf_preview_unavailable: 'PDF onizleme motoru kullanilamiyor.',
    generate_proxy: 'Proxy Oluştur',
    download_asset: 'İndir',
    download_proxy: "Proxy'yi İndir",
    video_native_audio: 'Yerel video ses modu aktif.',
    subtitles: 'Altyazı',
    subtitle_lang: 'Dil',
    subtitle_lang_turkish: 'Türkçe',
    subtitle_lang_english: 'İngilizce',
    subtitle_upload_lang_confirm: 'Bu altyazı {lang} ({code}) olarak yüklensin mi? Başka bir dil için Dil menüsündeki seçimi değiştirin.',
    subtitle_none: 'Yüklü altyazı yok',
    subtitle_loaded: 'Altyazı yüklendi',
    subtitle_source_embedded: 'Gömülü altyazı',
    subtitle_embedded_image_unsupported: 'Görüntü altyazısı (metin önizlemesi kullanılamıyor)',
    subtitle_upload: 'Altyazı Yükle',
    subtitle_generate: 'Altyazı Oluştur',
    subtitle_generate_from_media: 'YZ ile altyazı üret',
    subtitle_import_file: 'Altyazı dosyası yükle',
    subtitle_translate_tr: 'Türkçeye Çevir',
    subtitle_translate_started: 'Altyazı çevirisi başladı. Lütfen bekleyin...',
    subtitle_translate_success: 'Altyazı çevrildi.',
    subtitle_translate_failed: 'Altyazı çevirisi başarısız.',
    subtitle_translate_source_required: 'Önce kaynak altyazıyı seçin veya yükleyin.',
    subtitle_use_whisperx: 'WhisperX hizalama kullan',
    subtitle_model: 'Model',
    subtitle_model_tiny: 'Tiny',
    subtitle_model_base: 'Base',
    subtitle_model_small: 'Small',
    subtitle_use_zemberek: 'Zemberek düzeltmesi kullan',
    subtitle_audio_stream: 'Ses akışı',
    subtitle_audio_stream_default: 'Varsayılan akış',
    subtitle_audio_stream_select: 'Ses akışı seçin',
    subtitle_audio_stream_required: 'Lütfen üretmek istediğiniz altyazıya ait sesi, Ses akışı seçeneğinden belirleyin.',
    subtitle_audio_channel: 'Kanal',
    subtitle_audio_channel_mix: 'Tüm kanalları karıştır',
    subtitle_upload_success: 'Altyazı yüklendi.',
    subtitle_generate_success: 'Altyazı oluşturuldu.',
    tool_options: 'Opsiyonlar',
    subtitle_file_required: 'Önce bir .srt veya .vtt altyazı dosyası seçin.',
    subtitle_name: 'Altyazı adı',
    subtitle_save_name: 'Adı kaydet',
    subtitle_list: 'Altyazı listesi',
    subtitle_use: 'Kullan',
    subtitle_active: 'Aktif',
    subtitle_default_for_language: 'Varsayılan · {lang}',
    subtitle_make_default: 'Bu dilde varsayılan yap',
    subtitle_now_showing: 'Şu an gösteriliyor',
    subtitle_download: 'Indir',
    subtitle_remove: 'Sil',
    subtitle_remove_confirm: 'Bu altyazi listeden silinsin mi?',
    subtitle_no_items: 'Altyazı yok',
    subtitle_search_ph: 'Altyazıda ara',
    subtitle_search_btn: 'Altyazıda Ara',
    subtitle_search_empty: 'Altyazıda eşleşme yok.',
    subtitle_did_you_mean: 'Bunu mu demek istediniz',
    subtitle_search_results: 'Altyazı Eşleşmeleri',
    subtitle_jump: 'Git',
    ocr_hit: 'OCR',
    ocr_badge: 'OCR',
    subtitle_badge: 'ALTYZ',
    subtitle_choose_language: 'Altyazı dilini seç',
    subtitle_lang_turkish_short: 'Tür',
    subtitle_lang_english_short: 'İng',
    asset_artifacts: 'Mevcut çıktılar',
    video_ocr: 'Video OCR',
    video_ocr_interval: 'Aralık (sn)',
    video_ocr_range_mode: 'TC seçimi',
    video_ocr_range_full: 'TC seçme',
    video_ocr_range_manual: 'TC seç',
    video_ocr_range_in: 'In TC',
    video_ocr_range_out: 'Out TC',
    video_ocr_range_invalid: 'Geçersiz zaman aralığı. Örnek: 00:00:10:00 - 00:00:20:00',
    video_ocr_range_order: 'OUT TC, IN TC değerinden büyük olmalıdır.',
    video_ocr_lang: 'OCR dil',
    video_ocr_preset: 'Preset',
    video_ocr_preset_general: 'Genel',
    video_ocr_preset_ticker: 'Ticker (sağdan sola)',
    video_ocr_preset_credits: 'Credits (aşağıdan yukarı)',
    video_ocr_preset_static: 'Sabit yazı',
    ocr_stage_preprocess: 'Ön İşlem',
    ocr_stage_process: 'Karakter Algılama',
    ocr_stage_postprocess: 'Son İşlem',
    video_ocr_engine: 'Motor',
    video_ocr_preprocess: 'Ön işlem',
    video_ocr_preprocess_off: 'Kapalı',
    video_ocr_preprocess_light: 'Hafif',
    video_ocr_preprocess_strong: 'Güçlü',
    video_ocr_blur_filter: 'Bulanıklık filtresi',
    video_ocr_blur_threshold: 'Bulanıklık eşiği',
    video_ocr_region_mode: 'Ticker modu',
    video_ocr_ticker_height: 'Ticker yüksekliği (%)',
    video_ocr_engine_paddle: 'PaddleOCR',
    video_ocr_name: 'OCR adı',
    video_ocr_name_ph: 'Opsiyonel OCR dosya adı',
    video_ocr_advanced: 'Sahne tabanlı OCR',
    video_ocr_advanced_help: 'Sahne değişimlerinde ek kare örnekler ve tekrar eden metni daha uzun süre aralıklarında birleştirir.',
    video_ocr_ai_correct: 'Türkçe çevrimdışı düzeltme',
    video_ocr_static_filter: 'Sabit yazıları filtrele',
    video_ocr_ignore_phrases: 'Hariç kelimeler',
    video_ocr_ignore_phrases_ph: 'NotebookLM, filigran',
    video_ocr_min_display: 'Min görünme (sn)',
    video_ocr_merge_gap: 'Birleşme aralığı (sn)',
    video_ocr_extract: 'Metni Çıkar',
    video_ocr_running: 'OCR çıkarımı çalışıyor...',
    video_ocr_done: 'OCR çıkarımı tamamlandı.',
    video_ocr_failed: 'OCR çıkarımı başarısız.',
    video_ocr_download: 'OCR dosyasını indir',
    video_ocr_save_db: 'Veritabanına kaydet',
    video_ocr_saved: 'OCR sonucu veritabanına kaydedildi.',
    video_ocr_list: 'OCR sonuçları',
    video_ocr_no_items: 'Henüz OCR sonucu yok.',
    video_ocr_active: 'Aktif',
    video_ocr_use: 'Aktif yap',
    video_ocr_remove: 'Sil',
    video_ocr_remove_confirm: 'Bu OCR sonucu silinsin mi?',
    ocr_lines_short: 'satır',
    ocr_segments_short: 'segment',
    hide_section: 'Gizle',
    video_clips: 'Video Klipler',
    audio_clips: 'Ses Klipleri',
    audio_tools: 'Ses Araçları',
    subtitle_font_size: 'Altyazı yazı boyutu',
    subtitle_font_decrease: 'Altyazı yazı boyutunu küçült',
    subtitle_font_increase: 'Altyazı yazı boyutunu büyüt',
    move_up: 'Yukari',
    move_down: 'Asagi',
    subtitle_rename_success: 'Altyazı adı kaydedildi.',
    subtitle_job_started: 'Altyazı üretimi başladı. Lütfen bekleyin...',
    subtitle_job_failed: 'Altyazı üretimi başarısız.',
    subtitle_shortcut_on: 'Altyazı açık',
    subtitle_shortcut_off: 'Altyazı kapalı',
    video_tools: 'Video Araçları',
    video_tools_title: 'Video Araçları',
    audio_tools_title: 'Ses Araçları',
    video_tools_page_back: 'Ana Görünüme Dön',
    video_tools_page_subtitle: 'Altyazı, OCR, ses kanalları ve klip araçları için odaklı çalışma alanı.',
    pin_video: 'Videoyu sabitle',
    unpin_video: 'Video sabitlemeyi kaldır',
    close: 'Kapat',
    fullscreen_image: 'Tam ekran',
    photo_ocr_settings: 'Fotoğraf OCR',
    photo_ocr_attachment_source: 'Ek dosya OCR: {name}',
    photo_ocr_title: 'Fotoğraf OCR',
    photo_ocr_lang: 'OCR dil',
    photo_ocr_label: 'OCR dosya adı',
    photo_ocr_extract: 'OCR çıkar',
    photo_ocr_running: 'Fotoğraf OCR çıkarılıyor...',
    photo_ocr_queued: 'Fotoğraf OCR kuyruğa alındı. Bu pencere kapansa da arka planda sürecek.',
    photo_ocr_done: 'Fotoğraf OCR tamamlandı.',
    photo_ocr_failed: 'Fotoğraf OCR başarısız.',
    photo_ocr_loading_text: 'Kayıtlı OCR metni yükleniyor…',
    photo_ocr_text_load_failed: 'Kayıtlı OCR metni yüklenemedi.',
    photo_ocr_result: 'OCR sonucu',
    photo_ocr_no_result: 'Henüz OCR metni yok.',
    fullscreen_overlay_settings: 'Overlay Ayarları',
    fullscreen_overlay_show_controls: 'Kontrolleri göster',
    fullscreen_overlay_show_timecode: 'Timecode göster',
    fullscreen_overlay_show_subtitles: 'Altyazı göster',
    fullscreen_overlay_show_audio_graph: 'Ses grafiği göster',
    subtitle_current: 'Mevcut altyazı',
    subtitle_overlay_enabled: 'Altyazı göster'
  }
};
function readLanguageCookie() {
  const entry = document.cookie.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${LOGIN_LANG_COOKIE}=`));
  const value = entry ? decodeURIComponent(entry.slice(LOGIN_LANG_COOKIE.length + 1)).toLowerCase().split('-')[0] : '';
  return value === 'tr' || value === 'en' ? value : '';
}

function writeLanguageCookie(value) {
  const normalized = value === 'tr' ? 'tr' : 'en';
  const host = String(window.location.hostname || '').toLowerCase();
  const domain = host.endsWith('.trt.net.tr') ? '; Domain=.trt.net.tr' : '';
  document.cookie = `${LOGIN_LANG_COOKIE}=${normalized}; Path=/; Max-Age=31536000; SameSite=Lax${window.location.protocol === 'https:' ? '; Secure' : ''}${domain}`;
}

const loginLanguage = readLanguageCookie();
let currentLang = loginLanguage || localStorage.getItem(LOCAL_LANG) || 'en';
if (loginLanguage) localStorage.setItem(LOCAL_LANG, loginLanguage);

async function loadI18nFile() {
  try {
    const response = await fetch(I18N_PATH, { cache: 'no-cache' });
    if (!response.ok) return;
    const external = await response.json();
    if (!external || typeof external !== 'object') return;
    if (external.en && typeof external.en === 'object') {
      i18n.en = { ...i18n.en, ...external.en };
    }
    if (external.tr && typeof external.tr === 'object') {
      i18n.tr = { ...i18n.tr, ...external.tr };
    }
  } catch (_error) {
    // Keep bundled translations if file is missing or invalid.
  }
}

function t(key) {
  return i18n[currentLang]?.[key] || i18n.en[key] || key;
}

function toStrictBool(value, fallback = false) {
  if (value == null) return Boolean(fallback);
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const raw = String(value).trim().toLowerCase();
  if (!raw) return Boolean(fallback);
  if (['true', '1', 'yes', 'y', 'on'].includes(raw)) return true;
  if (['false', '0', 'no', 'n', 'off', 'null', 'undefined'].includes(raw)) return false;
  return Boolean(fallback);
}

function tf(key, vars = {}) {
  let text = t(key);
  Object.entries(vars).forEach(([k, v]) => {
    text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  });
  return text;
}

const technicalInfoStore = window.createMainTechnicalInfoStore(
  (asset) => api(`/api/assets/${encodeURIComponent(asset.id)}/technical${asset.defaultVersionId ? `?versionId=${encodeURIComponent(asset.defaultVersionId)}` : ''}`),
  { maxEntries: 50 }
);

commonModule = window.createMainCommonModule({
  t,
  api: (...args) => api(...args),
  currentLangRef: {
    get: () => currentLang
  },
  subtitleOverlayEnabledByAsset,
  PLAYER_FPS: DEFAULT_PLAYER_FPS,
  selectedAssetIdRef: {
    get: () => selectedAssetId
  },
  subtitleStyleRef: {
    get: () => subtitleStyleSettings
  },
  currentSubtitleQueryRef: {
    get: () => currentSubtitleQuery
  },
  technicalInfoStore
});

function escapeHtml(value) { return commonModule.escapeHtml(value); }
function escapeRegExp(value) { return commonModule.escapeRegExp(value); }
function renderPdfChangeKindLabel(version) { return commonModule.renderPdfChangeKindLabel(version); }
function cleanVersionNoteText(note) { return commonModule.cleanVersionNoteText(note); }
function findMatchRanges(text, query) { return commonModule.findMatchRanges(text, query); }
function highlightTextByRanges(text, ranges) { return commonModule.highlightTextByRanges(text, ranges); }
function serializeForm(form) { return commonModule.serializeForm(form); }
function highlightSuggestText(text, query) { return commonModule.highlightSuggestText(text, query); }
function getSubtitleOverlayEnabled(assetId, fallback = false) { return commonModule.getSubtitleOverlayEnabled(assetId, fallback); }
function normalizeActiveSubtitleAsset(asset) { return commonModule.normalizeActiveSubtitleAsset(asset); }
function syncSubtitleOverlayInOpenPlayers(asset) { return commonModule.syncSubtitleOverlayInOpenPlayers(asset); }
function initCustomSubtitleOverlay(mediaEl, asset, root = document) { return commonModule.initCustomSubtitleOverlay(mediaEl, asset, root); }
function scheduleNativeSubtitleCuePosition(mediaEl) { return commonModule.scheduleNativeSubtitleCuePosition(mediaEl); }
async function readFileAsBase64(file) { return commonModule.readFileAsBase64(file); }
function getFileExtension(asset) { return commonModule.getFileExtension(asset); }
function isVideo(asset) { return commonModule.isVideo(asset); }
function isAudio(asset) { return commonModule.isAudio(asset); }
function isImage(asset) { return commonModule.isImage(asset); }
function isPdf(asset) { return commonModule.isPdf(asset); }
function isDocument(asset) { return commonModule.isDocument(asset); }
function isOfficeDocument(asset) { return commonModule.isOfficeDocument(asset); }
function isTextPreviewable(asset) { return commonModule.isTextPreviewable(asset); }
function thumbFallbackForAsset(asset) { return commonModule.thumbFallbackForAsset(asset); }
function documentSearchControls() { return commonModule.documentSearchControls(); }
function formatDate(value) { return commonModule.formatDate(value); }
function formatDuration(seconds) { return commonModule.formatDuration(seconds); }
async function loadAssetTechnicalInfo(asset) { return commonModule.loadAssetTechnicalInfo(asset); }

function openDownloadInNewTab(downloadUrl) {
  const sourceUrl = String(downloadUrl || '').trim();
  const safeUrl = sourceUrl
    ? `${sourceUrl}${sourceUrl.includes('?') ? '&' : '?'}download=1`
    : '';
  if (!safeUrl) return;
  const link = document.createElement('a');
  link.href = safeUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute('download', '');
  document.body.appendChild(link);
  link.click();
  link.remove();
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = LOGOUT_URL_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    return await response.json().catch(() => ({}));
  } finally {
    window.clearTimeout(timer);
  }
}
function extractDcMetadataFromPayload(payload) { return commonModule.extractDcMetadataFromPayload(payload); }
function foldSearchText(value) { return commonModule.foldSearchText(value); }
function effectiveSearchHighlightClass(query, highlightQuery, fuzzyUsed = false) { return commonModule.effectiveSearchHighlightClass(query, highlightQuery, fuzzyUsed); }
function highlightMatch(value, query, markClass) { return commonModule.highlightMatch(value, query, markClass); }
function dcHighlightSnippet(asset, query) { return commonModule.dcHighlightSnippet(asset, query); }
function metadataHighlightSnippet(asset, query) { return commonModule.metadataHighlightSnippet(asset, query); }
function tagHighlightSnippet(asset, query) { return commonModule.tagHighlightSnippet(asset, query); }
function clipHighlightSnippet(asset, query) { return commonModule.clipHighlightSnippet(asset, query); }
function buildInlineFieldMatch(value, query) { return commonModule.buildInlineFieldMatch(value, query); }
function tagColorStyle(tag) { return commonModule.tagColorStyle(tag); }
function assetTagChipStyle(asset) { return commonModule.assetTagChipStyle(asset); }
function secondsToTimecode(timeSeconds, fps) { return commonModule.secondsToTimecode(timeSeconds, fps); }
function parseTimecodeInput(value, fps) { return commonModule.parseTimecodeInput(value, fps); }
function subtitleTrackMarkup(asset) { return commonModule.subtitleTrackMarkup(asset); }

const workflowStore = window.createMainWorkflowStore(
  async () => []
);
const detailRequestCoordinator = window.createMainDetailRequestCoordinator();

function getWorkflow(options = {}) {
  return workflowStore.get(options);
}

searchSuggestModule = window.createMainSearchSuggestModule({
  api,
  getWorkflow,
  t,
  escapeHtml,
  highlightMatch,
  serializeForm,
  assetTypeFilters,
  searchForm,
  searchQueryInput,
  searchSuggestList,
  ocrQueryInput,
  ocrSuggestList,
  subtitleQueryInput,
  subtitleSuggestList,
  getActiveOcrQueryInput,
  setSingleSelection,
  openAsset,
  loadAssets,
  updateClearSearchButtonState
});

function useVidstackPlayerUI() {
  return String(playerUiMode || 'vidstack') === 'vidstack';
}

function useMpegDashPlayerUI() {
  return String(playerUiMode || 'vidstack') === 'mpegdash';
}

function useCustomLikeTimelineUI() {
  return useVidstackPlayerUI() || useMpegDashPlayerUI();
}

function normalizeClientSubtitleStyle(style = {}) {
  const input = style && typeof style === 'object' ? style : {};
  const hex = (value, fallback) => (/^#[0-9a-fA-F]{6}$/.test(String(value || '').trim()) ? String(value).trim().toLowerCase() : fallback);
  const clamp = (value, min, max, fallback) => {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, num));
  };
  return {
    customOverlayEnabled: Object.prototype.hasOwnProperty.call(input, 'customOverlayEnabled') ? Boolean(input.customOverlayEnabled) : true,
    bottomOffset: clamp(input.bottomOffset, 0, 240, 56),
    fontSize: clamp(input.fontSize, 12, 64, 24),
    textColor: hex(input.textColor, '#ffffff'),
    backgroundColor: hex(input.backgroundColor, '#000000'),
    backgroundOpacity: clamp(input.backgroundOpacity, 0, 1, 0.72),
    horizontalPadding: clamp(input.horizontalPadding, 0, 80, 16),
    maxWidth: clamp(input.maxWidth, 35, 100, 82)
  };
}

function hexToRgb(value) {
  const raw = String(value || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return '0, 0, 0';
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16)
  ].join(', ');
}

function applySubtitleStyleSettings() {
  const style = normalizeClientSubtitleStyle(subtitleStyleSettings);
  subtitleStyleSettings = style;
  const root = document.documentElement;
  root.style.setProperty('--mam-subtitle-font-size', `${style.fontSize}px`);
  root.style.setProperty('--mam-subtitle-text-color', style.textColor);
  root.style.setProperty('--mam-subtitle-background', `rgba(${hexToRgb(style.backgroundColor)}, ${style.backgroundOpacity})`);
  root.style.setProperty('--mam-subtitle-horizontal-padding', `${style.horizontalPadding}px`);
  root.style.setProperty('--mam-subtitle-max-width', `${style.maxWidth}%`);
  root.style.setProperty('--mam-subtitle-bottom-offset', `${style.bottomOffset}px`);
  document.body.classList.toggle('subtitle-custom-overlay-enabled', style.customOverlayEnabled);
}

async function loadUiSettings() {
  try {
    const settings = await api('/api/ui-settings');
    const mode = String(settings?.playerUiMode || 'vidstack').trim().toLowerCase();
    playerUiMode = (mode === 'vidstack' || mode === 'mpegdash') ? mode : 'vidstack';
    allowFilelessAssetCreation = Boolean(settings?.allowFilelessAssetCreation);
    subtitleStyleSettings = normalizeClientSubtitleStyle(settings?.subtitleStyle || {});
    window.MAM_VIDEO_OCR_DEFAULTS = settings?.videoOcrDefaults && typeof settings.videoOcrDefaults === 'object'
      ? settings.videoOcrDefaults
      : { intervalSec: 4, minDisplaySec: 8, mergeGapSec: 4, engine: 'paddle' };
  } catch (_error) {
    playerUiMode = 'vidstack';
    allowFilelessAssetCreation = false;
    subtitleStyleSettings = normalizeClientSubtitleStyle({});
    window.MAM_VIDEO_OCR_DEFAULTS = { intervalSec: 4, minDisplaySec: 8, mergeGapSec: 4, engine: 'paddle' };
  }
  applySubtitleStyleSettings();
}

window.addEventListener('storage', (event) => {
  if (event.key !== 'mam_video_ocr_defaults_updated' || !event.newValue) return;
  try {
    const defaults = JSON.parse(event.newValue);
    const clamp = (value, fallback, min, max) => {
      const number = Number(value);
      return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
    };
    window.MAM_VIDEO_OCR_DEFAULTS = {
      intervalSec: clamp(defaults.intervalSec, 4, 1, 30),
      minDisplaySec: clamp(defaults.minDisplaySec, 8, 1, 60),
      mergeGapSec: clamp(defaults.mergeGapSec, 4, 0, 30),
      engine: String(defaults.engine || 'paddle')
    };
    const preset = document.getElementById('videoOcrPresetSelect');
    if (!preset || preset.value === 'general') {
      const inputs = [
        ['videoOcrIntervalInput', window.MAM_VIDEO_OCR_DEFAULTS.intervalSec],
        ['videoOcrMinDisplayInput', window.MAM_VIDEO_OCR_DEFAULTS.minDisplaySec],
        ['videoOcrMergeGapInput', window.MAM_VIDEO_OCR_DEFAULTS.mergeGapSec]
      ];
      inputs.forEach(([id, value]) => {
        const input = document.getElementById(id);
        if (input) input.value = String(value);
      });
      const engine = document.getElementById('videoOcrEngineSelect');
      if (engine && Array.from(engine.options).some((option) => option.value === window.MAM_VIDEO_OCR_DEFAULTS.engine)) {
        engine.value = window.MAM_VIDEO_OCR_DEFAULTS.engine;
      }
    }
  } catch (_error) {}
});

function applyStaticI18n() {
  document.title = t('app_title');
  document.documentElement.lang = currentLang === 'tr' ? 'tr' : 'en';
  document.body.classList.toggle('lang-tr', currentLang === 'tr');
  document.body.classList.toggle('lang-en', currentLang !== 'tr');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    const label = el.querySelector?.('.mam-action-label');
    if (label) {
      label.textContent = t(key);
    } else {
      el.textContent = t(key);
    }
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(key));
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (key) el.setAttribute('title', t(key));
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria');
    if (key) el.setAttribute('aria-label', t(key));
  });
  if (currentUserBtn) {
    const currentLabel = String(currentUserBtn.dataset.value || '').trim();
    const cachedLabel = String(sessionStorage.getItem(SESSION_CURRENT_USER_LABEL) || '').trim();
    const label = currentLabel || cachedLabel || t('user_loading');
    currentUserBtn.textContent = label;
    currentUserBtn.title = label;
  }
  if (assetViewThumbBtn) {
    assetViewThumbBtn.removeAttribute('title');
    assetViewThumbBtn.setAttribute('aria-label', t('thumbnail_view'));
    assetViewThumbBtn.dataset.tooltip = t('thumbnail_view');
  }
  if (assetViewListBtn) {
    assetViewListBtn.removeAttribute('title');
    assetViewListBtn.setAttribute('aria-label', t('list_view'));
    assetViewListBtn.dataset.tooltip = t('list_view');
  }
}

function applyAssetViewModeUI() {
  const isList = assetViewMode === 'list';
  assetGrid.classList.toggle('list-view', isList);
  assetViewListBtn?.classList.toggle('active', isList);
  assetViewThumbBtn?.classList.toggle('active', !isList);
}

function getDefaultIngestType() {
  return accessScopeModule.getDefaultIngestType({ allowedAssetTypes: currentUserUploadAllowedAssetTypes });
}

function applyCurrentUserAssetTypeScope() {
  accessScopeModule.applyAssetTypeScope({
    allowedAssetTypes: currentUserAllowedAssetTypes,
    uploadAllowedAssetTypes: currentUserUploadAllowedAssetTypes,
    ingestForm,
    assetTypeFilters
  });
}

function buildCurrentUserPermissionSignature() {
  return JSON.stringify({
    username: currentUsername,
    isSuperAdmin: currentUserIsSuperAdmin,
    canAccessAdmin: currentUserCanAccessAdmin,
    canEditMetadata: currentUserCanEditMetadata,
    canEditOffice: currentUserCanEditOffice,
    canDeleteAssets: currentUserCanDeleteAssets,
    canUsePdfAdvancedTools: currentUserCanUsePdfAdvancedTools,
    officeEditorProvider: currentOfficeEditorProvider,
    allowedAssetTypes: currentUserAllowedAssetTypes,
    uploadAllowedAssetTypes: currentUserUploadAllowedAssetTypes
  });
}

async function loadCurrentUser(options = {}) {
  if (!currentUserBtn) return false;
  const detectChanges = Boolean(options.detectChanges);
  const previousSignature = currentUserPermissionSignature || buildCurrentUserPermissionSignature();
  if (!detectChanges && !currentUserBtn.dataset.value) {
    const cachedLabel = String(sessionStorage.getItem(SESSION_CURRENT_USER_LABEL) || '').trim();
    currentUserBtn.textContent = cachedLabel || t('user_loading');
    currentUserBtn.title = cachedLabel || t('user_loading');
  }
  try {
    const me = await api('/api/me');
    window.mamSessionExpiry?.start(me.authSession || {});
    const username = String(me.username || '').trim();
    const displayName = String(me.displayName || '').trim();
    const email = String(me.email || '').trim();
    const canAccessAdmin = toStrictBool(me.canAccessAdmin, toStrictBool(me.isAdmin, false));
    currentUserCanAccessS3Sharing = toStrictBool(me.canAccessS3Sharing, canAccessAdmin);
    const isSuperAdmin = toStrictBool(me.isSuperAdmin, toStrictBool(me.baseIsSuperAdmin, false));
    const canAccessTextAdmin = toStrictBool(me.canAccessTextAdmin, canAccessAdmin);
    const canEditMetadata = toStrictBool(me.canEditMetadata, false);
    const canEditOffice = toStrictBool(me.canEditOffice, false);
    const canDeleteAssets = toStrictBool(me.canDeleteAssets, toStrictBool(me.isAdmin, false));
    const canUsePdfAdvancedTools = toStrictBool(me.canUsePdfAdvancedTools, toStrictBool(me.isAdmin, false));
    const canAccessAdvancedSearch = toStrictBool(me.canAccessAdvancedSearch, false);
    currentUserGroups = Array.isArray(me.groups) ? me.groups : [];
    currentUserRoles = Array.isArray(me.roles) ? me.roles : [];
    currentUserAllowedAssetTypes = accessScopeModule.normalizeAllowedAssetTypes(me.allowedAssetTypes || []);
    currentUserUploadAllowedAssetTypes = accessScopeModule.normalizeAllowedAssetTypes(me.uploadAllowedAssetTypes || me.allowedAssetTypes || []);
    currentUserIsSuperAdmin = isSuperAdmin;
    currentUserCanAccessAdmin = canAccessAdmin;
    currentUserCanEditMetadata = canEditMetadata;
    currentUserCanEditOffice = canEditOffice;
    currentUserCanDeleteAssets = canDeleteAssets;
    currentUserCanUsePdfAdvancedTools = canUsePdfAdvancedTools;
    currentUserCanAccessAdvancedSearch = canAccessAdvancedSearch;
    advancedSearchBtn?.classList.toggle('hidden', !canAccessAdvancedSearch);
    advancedSearchBtn?.toggleAttribute('hidden', !canAccessAdvancedSearch);
    currentOfficeEditorProvider = ['onlyoffice', 'libreoffice'].includes(String(me.officeEditorProvider || '').trim().toLowerCase())
      ? String(me.officeEditorProvider || '').trim().toLowerCase()
      : 'none';
    currentUsername = username.toLowerCase();
    advancedSearchModule?.setUserIdentity(username || email || displayName);
    setCurrentUserIdentityCandidates([
      username,
      displayName,
      email,
      email.includes('@') ? email.split('@')[0] : ''
    ]);
    const value = displayName || username || (email.includes('@') ? email.split('@')[0] : '') || t('unknown_user');
    currentUserBtn.dataset.value = value;
    currentUserBtn.textContent = value;
    currentUserBtn.title = value;
    sessionStorage.setItem(SESSION_CURRENT_USER_LABEL, value);
    if (adminMenuLink) {
      adminMenuLink.classList.toggle('hidden', !(accessScopeModule.canShowAdminMenu(me) || currentUserCanAccessS3Sharing));
    }
    applyCurrentUserAssetTypeScope();
    currentUserPermissionSignature = buildCurrentUserPermissionSignature();
    return Boolean(detectChanges && previousSignature && currentUserPermissionSignature !== previousSignature);
  } catch (error) {
    const cachedLabel = String(sessionStorage.getItem(SESSION_CURRENT_USER_LABEL) || '').trim();
    const hasLastKnownUser = Boolean(
      currentUsername
      || String(currentUserBtn.dataset.value || '').trim()
      || cachedLabel
    );
    if (hasLastKnownUser) {
      console.warn('Current user refresh failed; preserving the last verified identity.', {
        status: Number(error?.status || 0) || 0,
        message: String(error?.message || 'Request failed')
      });
      return false;
    }
    currentUserIsSuperAdmin = false;
    currentUserCanAccessAdmin = false;
    currentUserCanAccessS3Sharing = false;
    currentUserCanEditMetadata = false;
    currentUserCanEditOffice = false;
    currentUserCanDeleteAssets = false;
    currentUserCanUsePdfAdvancedTools = false;
    currentUserCanAccessAdvancedSearch = false;
    advancedSearchBtn?.classList.add('hidden');
    advancedSearchBtn?.setAttribute('hidden', '');
    currentOfficeEditorProvider = 'none';
    currentUserGroups = [];
    currentUserRoles = [];
    currentUserAllowedAssetTypes = null;
    currentUserUploadAllowedAssetTypes = null;
    currentUserBtn.dataset.value = '';
    currentUserBtn.textContent = cachedLabel || t('user_loading');
    currentUserBtn.title = cachedLabel || t('user_loading');
    setCurrentUserIdentityCandidates([]);
    if (adminMenuLink) adminMenuLink.classList.add('hidden');
    applyCurrentUserAssetTypeScope();
    currentUserPermissionSignature = buildCurrentUserPermissionSignature();
    return Boolean(detectChanges && previousSignature && currentUserPermissionSignature !== previousSignature);
  }
}

async function refreshCurrentUserPermissions(options = {}) {
  if (currentUserRefreshInFlight) return currentUserRefreshInFlight;
  currentUserRefreshInFlight = (async () => {
    const changed = await loadCurrentUser({ detectChanges: true });
    if (!changed || !options.refreshOpenAsset || !selectedAssetId) return changed;
    try {
      const workflow = await loadWorkflow();
      await openAsset(selectedAssetId, workflow);
    } catch (_error) {
      // Best effort permission UI refresh.
    }
    return changed;
  })();
  try {
    return await currentUserRefreshInFlight;
  } finally {
    currentUserRefreshInFlight = null;
  }
}

function loadPanelPrefs() {
  try {
    const sizes = JSON.parse(localStorage.getItem(LOCAL_PANEL_SIZE) || '{}');
    panelSizes = { ...panelSizes, ...sizes };
  } catch (_e) {
    // Keep defaults if local storage has invalid JSON.
  }
}

function loadPanelVisibilityPrefs() {
  try {
    const stored = JSON.parse(localStorage.getItem(LOCAL_PANEL_VIS) || '{}');
    panelVisibility = {
      panelIngest: stored.panelIngest !== false,
      panelAssets: stored.panelAssets !== false,
      panelDetail: stored.panelDetail !== false
    };
  } catch (_e) {
    panelVisibility = { panelIngest: true, panelAssets: true, panelDetail: true };
  }
}

function savePanelPrefs() {
  localStorage.setItem(LOCAL_PANEL_SIZE, JSON.stringify(panelSizes));
}

function savePanelVisibilityPrefs() {
  localStorage.setItem(LOCAL_PANEL_VIS, JSON.stringify(panelVisibility));
}

function isPanelVisible(panelId) {
  return panelVisibility[panelId] !== false;
}

function setPanelVisible(panelId, nextVisible) {
  panelVisibility[panelId] = Boolean(nextVisible);

  if (!isPanelVisible('panelIngest') && !isPanelVisible('panelAssets') && !isPanelVisible('panelDetail')) {
    panelVisibility.panelAssets = true;
  }

  applyPanelLayout();
  schedulePanelLayoutSync();
  if (!isVideoToolsPageMode) savePanelVisibilityPrefs();
}

function getEffectiveDetailMinPx() {
  return Math.max(DETAIL_PANEL_BASE_MIN_PX, Math.round(Number(dynamicDetailMinPx) || 0));
}

function ensureDetailPanelMinWidth(requiredPx) {
  const targetPx = Math.max(getEffectiveDetailMinPx(), Math.round(Number(requiredPx) || 0));
  dynamicDetailMinPx = targetPx;
  if (panelDetail) panelDetail.style.minWidth = `${targetPx}px`;
  if (!isPanelVisible('panelDetail')) return;
  const currentPx = Math.round(panelDetail.getBoundingClientRect().width || 0);
  if (currentPx >= targetPx - 1) {
    applyPanelLayout();
    return;
  }

  const assetsVisible = isPanelVisible('panelAssets');
  const ingestVisible = isPanelVisible('panelIngest');
  const donorId = assetsVisible ? 'panelAssets' : (ingestVisible ? 'panelIngest' : '');
  if (!donorId) {
    applyPanelLayout();
    return;
  }

  const donorEl = donorId === 'panelAssets' ? panelAssets : panelIngest;
  const donorStartPx = Math.round(donorEl?.getBoundingClientRect().width || 0);
  const detailStartPx = currentPx;
  const donorStartFr = Number(panelSizes[donorId]) || 1;
  const detailStartFr = Number(panelSizes.panelDetail) || 1;
  const pairWidth = donorStartPx + detailStartPx;
  const pairFr = donorStartFr + detailStartFr;
  const unitPx = pairWidth > 0 && pairFr > 0 ? (pairWidth / pairFr) : 0;
  if (!unitPx) {
    applyPanelLayout();
    return;
  }

  const needPx = Math.max(0, targetPx - detailStartPx);
  if (needPx <= 0) {
    applyPanelLayout();
    return;
  }

  const donorMinFr = donorId === 'panelIngest'
    ? Math.max(0.45, 235 / unitPx)
    : 0.45;
  const targetMinFr = Math.max(0.22, targetPx / unitPx);
  let nextDonorFr = donorStartFr - (needPx / unitPx);
  let nextDetailFr = detailStartFr + (needPx / unitPx);
  if (nextDonorFr < donorMinFr) {
    const shortage = donorMinFr - nextDonorFr;
    nextDonorFr = donorMinFr;
    nextDetailFr = Math.max(targetMinFr, nextDetailFr - shortage);
  }
  panelSizes[donorId] = nextDonorFr;
  panelSizes.panelDetail = Math.max(targetMinFr, nextDetailFr);
  applyPanelLayout();
}

function resetDetailPanelDynamicMinWidth() {
  dynamicDetailMinPx = DETAIL_PANEL_BASE_MIN_PX;
  if (panelDetail) panelDetail.style.minWidth = `${DETAIL_PANEL_BASE_MIN_PX}px`;
  applyPanelLayout();
}

function measureClipsPanelRequiredWidth(root = document) {
  const clipsSection = root.querySelector('.collapsible-section[data-section="clips"]');
  if (!clipsSection || clipsSection.classList.contains('collapsed')) return DETAIL_PANEL_BASE_MIN_PX;
  const head = clipsSection.querySelector('.collapsible-head');
  const body = clipsSection.querySelector('.collapsible-body');
  const markSummary = clipsSection.querySelector('#markSummary');
  const cutsList = clipsSection.querySelector('#cutsList');
  const labelRow = clipsSection.querySelector('.cut-label-row');
  const actionsRow = clipsSection.querySelector('.cut-actions');
  const widths = [
    clipsSection.scrollWidth,
    head?.scrollWidth || 0,
    body?.scrollWidth || 0,
    markSummary?.scrollWidth || 0,
    cutsList?.scrollWidth || 0,
    labelRow?.scrollWidth || 0,
    actionsRow?.scrollWidth || 0
  ];
  return Math.max(DETAIL_PANEL_BASE_MIN_PX, Math.ceil(Math.max(...widths) + 28));
}

function applyPanelLayout() {
  const ingest = Math.max(0.34, Number(panelSizes.panelIngest) || 1);
  const assets = Math.max(0.45, Number(panelSizes.panelAssets) || 1);
  const detail = Math.max(0.22, Number(panelSizes.panelDetail) || 1);
  const ingestVisible = isPanelVisible('panelIngest');
  const assetsVisible = isPanelVisible('panelAssets');
  const detailVisible = isPanelVisible('panelDetail');
  const detailOnlyMode = detailVisible && !ingestVisible && !assetsVisible;
  const assetsOnlyMode = assetsVisible && !ingestVisible && !detailVisible;

  if (detailOnlyMode) {
    layout.style.gridTemplateColumns = '0px 0px 0px 0px 1fr';
  } else if (assetsOnlyMode) {
    layout.style.gridTemplateColumns = '0px 0px 1fr 0px 0px';
  } else {
    layout.style.gridTemplateColumns = `${ingestVisible ? `${ingest}fr` : '0px'} ${ingestVisible && assetsVisible ? '5px' : '0px'} ${assetsVisible ? `${assets}fr` : '0px'} ${assetsVisible && detailVisible ? '5px' : '0px'} ${detailVisible ? `${detail}fr` : '0px'}`;
  }
  panelIngest.style.display = ingestVisible ? '' : 'none';
  panelAssets.style.display = assetsVisible ? '' : 'none';
  panelDetail.style.display = detailVisible ? '' : 'none';
  panelDetail.style.minWidth = detailVisible ? `${getEffectiveDetailMinPx()}px` : '0px';
  layout.classList.toggle('detail-only-mode', detailOnlyMode);

  splitterTabs.forEach((tab) => {
    const panelId = tab.dataset.showPanel;
    if (!panelId) return;
    tab.style.display = isPanelVisible(panelId) ? 'none' : 'inline-flex';
  });
}

function schedulePanelLayoutSync() {
  if (panelLayoutSyncRaf) cancelAnimationFrame(panelLayoutSyncRaf);
  panelLayoutSyncRaf = requestAnimationFrame(() => {
    panelLayoutSyncRaf = 0;
    applyPanelLayout();
  });
}

function initPanelSplitters() {
  const isMobile = () => window.matchMedia('(max-width: 760px)').matches;
  const MIN_INGEST_PX = 235;
  const MIN_ASSETS_PX = 290;
  const minSize = 0.45;
  const minDetail = 0.22;

  const clampPair = (a, b, minA = minSize, minB = minSize) => {
    if (a < minA) {
      b -= minA - a;
      a = minA;
    }
    if (b < minB) {
      a -= minB - b;
      b = minB;
    }
    return [Math.max(minA, a), Math.max(minB, b)];
  };

  splitters.forEach((splitter) => {
    splitter.addEventListener('pointerdown', (event) => {
      if (isMobile()) return;
      if (event.target.closest('.splitter-tab')) return;
      event.preventDefault();

      const kind = splitter.dataset.splitter;
      const ingestVisible = isPanelVisible('panelIngest');
      const assetsVisible = isPanelVisible('panelAssets');
      const detailVisible = isPanelVisible('panelDetail');
      const directMode = !assetsVisible && ingestVisible && detailVisible;

      if (!directMode) {
        if (kind === 'left' && !(ingestVisible && assetsVisible)) return;
        if (kind === 'right' && !(assetsVisible && detailVisible)) return;
      }

      const startX = event.clientX;
      const ingestStart = Number(panelSizes.panelIngest) || 1;
      const assetsStart = Number(panelSizes.panelAssets) || 1;
      const detailStart = Number(panelSizes.panelDetail) || 1;
      const pairWidth = directMode
        ? (panelIngest.clientWidth + panelDetail.clientWidth)
        : (kind === 'left'
          ? (panelIngest.clientWidth + panelAssets.clientWidth)
          : (panelAssets.clientWidth + panelDetail.clientWidth));
      const pairFr = directMode
        ? (ingestStart + detailStart)
        : (kind === 'left'
          ? (ingestStart + assetsStart)
          : (assetsStart + detailStart));
      const unitPx = pairWidth / pairFr;
      if (!unitPx || unitPx <= 0) return;

      const onMove = (moveEvent) => {
        const deltaPx = moveEvent.clientX - startX;
        const deltaFr = deltaPx / unitPx;

        if (directMode) {
          let nextIngest = ingestStart + deltaFr;
          let nextDetail = detailStart - deltaFr;
          const minIngest = Math.max(minSize, MIN_INGEST_PX / unitPx);
          const minDetailFr = Math.max(minDetail, getEffectiveDetailMinPx() / unitPx);
          [nextIngest, nextDetail] = clampPair(nextIngest, nextDetail, minIngest, minDetailFr);
          panelSizes.panelIngest = nextIngest;
          panelSizes.panelDetail = nextDetail;
        } else if (kind === 'left') {
          let nextIngest = ingestStart + deltaFr;
          let nextAssets = assetsStart - deltaFr;
          const minIngest = Math.max(minSize, MIN_INGEST_PX / unitPx);
          const minAssets = Math.max(minSize, MIN_ASSETS_PX / unitPx);
          [nextIngest, nextAssets] = clampPair(nextIngest, nextAssets, minIngest, minAssets);
          panelSizes.panelIngest = nextIngest;
          panelSizes.panelAssets = nextAssets;
        } else {
          let nextAssets = assetsStart + deltaFr;
          let nextDetail = detailStart - deltaFr;
          const minAssets = Math.max(minSize, MIN_ASSETS_PX / unitPx);
          const minDetailFr = Math.max(minDetail, getEffectiveDetailMinPx() / unitPx);
          [nextAssets, nextDetail] = clampPair(nextAssets, nextDetail, minAssets, minDetailFr);
          panelSizes.panelAssets = nextAssets;
          panelSizes.panelDetail = nextDetail;
        }

        applyPanelLayout();
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        document.body.style.cursor = '';
        savePanelPrefs();
      };

      document.body.style.cursor = 'col-resize';
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  });
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });

  const textBody = await response.text();
  let parsedBody = null;
  if (textBody) {
    try {
      parsedBody = JSON.parse(textBody);
    } catch (_error) {
      parsedBody = null;
    }
  }

  if (!response.ok) {
    window.mamSessionExpiry?.handle(response.status, textBody, parsedBody);
    const fallback = textBody
      ? textBody.replace(/\s+/g, ' ').trim().slice(0, 220)
      : '';
    const errMsg = parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)
      ? parsedBody.error
      : '';
    const error = new Error(errMsg || fallback || 'Request failed');
    error.status = response.status;
    error.body = parsedBody;
    throw error;
  }

  if (!textBody) return {};
  if (parsedBody !== null) return parsedBody;
  return {};
}

function explainApiError(error) {
  const message = String(error?.message || 'Request failed');
  if (/missing api token/i.test(message)) {
    return `${message}. OAuth aktifken arayuzu dogrudan app portundan acmayin; http://localhost:3000/ uzerinden girin.`;
  }
  return message;
}

function showAssetLoadError(error) {
  const message = explainApiError(error);
  assetGrid.innerHTML = `<div class="empty">${escapeHtml(message)}</div>`;
}

async function deleteApi(path) {
  const response = await fetch(path, { method: 'DELETE' });
  if (!response.ok) {
    const textBody = await response.text();
    let body = {};
    try {
      body = textBody ? JSON.parse(textBody) : {};
    } catch (_error) {}
    window.mamSessionExpiry?.handle(response.status, textBody, body);
    throw new Error(body.error || 'Request failed');
  }
}

const dialogsModule = window.createMainDialogsModule({
  t,
  escapeHtml
});

function showUploadProxyDecisionModal(error) {
  return dialogsModule.showUploadProxyDecisionModal(error);
}

function openClipEditorDialog(initial) {
  return dialogsModule.openClipEditorDialog(initial);
}

function openVersionEditDialog(initial) {
  return dialogsModule.openVersionEditDialog(initial);
}

function openVersionDeleteDialog(options) {
  return dialogsModule.openVersionDeleteDialog(options);
}

function openTimecodeJumpDialog(initialTc = '') {
  return dialogsModule.openTimecodeJumpDialog(initialTc);
}

ingestModule = window.createMainIngestModule({
  ingestForm,
  mediaFileInput,
  mediaFileBtn,
  mediaFileName,
  uploadProgressWrap,
  uploadProgressBar,
  uploadProgressText,
  uploadProgressSpinner,
  t,
  readFileAsBase64,
  showUploadProxyDecisionModal,
  showShortcutToast,
  currentAssetsRef: {
    get: () => currentAssets
  },
  allowFilelessAssetCreationRef: {
    get: () => allowFilelessAssetCreation
  },
  getDefaultIngestType,
  loadAssets: (...args) => loadAssets(...args)
});

function setUploadProgress(percent, label = '') { return ingestModule.setUploadProgress(percent, label); }
function hideUploadProgress() { return ingestModule.hideUploadProgress(); }
function uploadAssetWithProgress(payload, onProgress) { return ingestModule.uploadAssetWithProgress(payload, onProgress); }
function formatIngestWarningMessage(created) { return ingestModule.formatIngestWarningMessage(created); }
function localizeUploadWarning(warning) { return ingestModule.localizeUploadWarning(warning); }
function localizeUploadRetryHint(code, fallback = '') { return ingestModule.localizeUploadRetryHint(code, fallback); }
async function waitUntilAssetVisible(assetId, maxAttempts = 8) { return ingestModule.waitUntilAssetVisible(assetId, maxAttempts); }
async function detectDurationSeconds(file) { return ingestModule.detectDurationSeconds(file); }
function initIngestHandlers() { return ingestModule.initIngestHandlers(); }

const assetBrowserModule = window.createMainAssetBrowserModule({
  api,
  assetGrid,
  assetDetail,
  panelDetail,
  searchQueryInput,
  ocrQueryInput,
  subtitleQueryInput,
  currentUserCanDeleteAssetsRef: {
    get: () => currentUserCanDeleteAssets
  },
  currentUserCanDeleteAssetInUi,
  currentUserOwnsAsset,
  currentUserIdentityCandidatesRef: {
    get: () => currentUserIdentityCandidates
  },
  currentAssetsRef: {
    get: () => currentAssets
  },
  selectedAssetIdsRef: {
    get: () => selectedAssetIds
  },
  selectedAssetIdRef: {
    get: () => selectedAssetId,
    set: (next) => { selectedAssetId = next; }
  },
  lastSelectedAssetIdRef: {
    get: () => lastSelectedAssetId,
    set: (next) => { lastSelectedAssetId = next; }
  },
  activePlayerCleanupRef: {
    get: () => activePlayerCleanup,
    set: (next) => { activePlayerCleanup = next; }
  },
  activeDetailPinCleanupRef: {
    get: () => activeDetailPinCleanup,
    set: (next) => { activeDetailPinCleanup = next; }
  },
  searchStateRef: {
    get currentSearchDidYouMean() { return currentSearchDidYouMean; },
    get currentSearchQuery() { return currentSearchQuery; },
    get currentTagQuery() { return currentTagQuery; },
    get currentSearchFuzzyUsed() { return currentSearchFuzzyUsed; },
    get currentOcrDidYouMean() { return currentOcrDidYouMean; },
    get currentOcrQuery() { return currentOcrQuery; },
    get currentOcrFuzzyUsed() { return currentOcrFuzzyUsed; },
    get currentSearchHighlightQuery() { return currentSearchHighlightQuery; },
    get currentOcrHighlightQuery() { return currentOcrHighlightQuery; },
    get currentSubtitleQuery() { return currentSubtitleQuery; },
    get currentSubtitleDidYouMean() { return currentSubtitleDidYouMean; },
    get currentSubtitleFuzzyUsed() { return currentSubtitleFuzzyUsed; },
    get currentSubtitleHighlightQuery() { return currentSubtitleHighlightQuery; },
    get currentClipQuery() { return currentClipQuery; }
  },
  t,
  escapeHtml,
  applyAssetViewModeUI,
  highlightMatch,
  metadataHighlightSnippet,
  dcHighlightSnippet,
  tagHighlightSnippet,
  clipHighlightSnippet,
  effectiveSearchHighlightClass,
  foldSearchText,
  formatDuration,
  formatDate,
  secondsToTimecode,
  tagColorStyle,
  thumbFallbackForAsset,
  isImage,
  isVideo,
  isAudio,
  isDocument,
  PLAYER_FPS: DEFAULT_PLAYER_FPS,
  loadAssets: (...args) => loadAssets(...args),
  setPanelVideoToolsButtonState
});

function thumbnailMarkup(asset) {
  return assetBrowserModule.thumbnailMarkup(asset);
}

function assetTypeIcon(asset) {
  return assetBrowserModule.assetTypeIcon(asset);
}

function buildAssetSearchNoticeHtml() {
  return assetBrowserModule.buildAssetSearchNoticeHtml();
}

function renderAssets(assets) {
  return assetBrowserModule.renderAssets(assets);
}

function renderAssetsPage(assets, options = {}) {
  return assetBrowserModule.renderAssets(assets, options);
}

function updateAssetSelectionUi() {
  assetGrid.querySelectorAll('.asset-card').forEach((card) => {
    const id = String(card.dataset?.id || '').trim();
    card.classList.toggle('selected', Boolean(id && selectedAssetIds.has(id)));
  });
}

function setSingleSelection(assetId) {
  return assetBrowserModule.setSingleSelection(assetId);
}

function addShiftRangeSelection(assetId) {
  return assetBrowserModule.addShiftRangeSelection(assetId);
}

function toggleMultiSelection(assetId) {
  return assetBrowserModule.toggleMultiSelection(assetId);
}

function resetSelectedAssetDetailPanel() {
  detailRequestCoordinator.invalidate();
  return assetBrowserModule.resetSelectedAssetDetailPanel();
}

const mediaViewerModule = window.createMainMediaViewerModule({
  t,
  escapeHtml,
  currentLangRef: {
    get: () => currentLang
  },
  currentUserCanUsePdfAdvancedToolsRef: {
    get: () => currentUserCanUsePdfAdvancedTools
  },
  currentOfficeEditorProviderRef: {
    get: () => currentOfficeEditorProvider
  },
  detailVideoPinnedRef: {
    get: () => detailVideoPinned
  },
  isVideo: (asset) => isVideo(asset),
  isAudio: (asset) => isAudio(asset),
  isImage: (asset) => isImage(asset),
  isDocument: (asset) => isDocument(asset),
  isPdf: (asset) => isPdf(asset),
  isOfficeDocument: (asset) => isOfficeDocument(asset),
  thumbFallbackForAsset: (asset) => thumbFallbackForAsset(asset),
  subtitleTrackMarkup: (asset) => subtitleTrackMarkup(asset),
  getSubtitleOverlayEnabled,
  useCustomLikeTimelineUI,
  useMpegDashPlayerUI
});

function mediaViewer(asset, options = {}) {
  return mediaViewerModule.mediaViewer(asset, options);
}

function videoToolsPageMarkup(asset) {
  return mediaViewerModule.videoToolsPageMarkup(asset);
}

function initMediaViewerLoadingStates(root = document) {
  return mediaViewerModule.initMediaViewerLoadingStates(root);
}

detailModule = window.createMainDetailModule({
  t,
  tf,
  deleteApi,
  escapeHtml,
  isImage,
  isVideo,
  isAudio,
  isOfficeDocument,
  mediaViewer,
  tagColorStyle,
  assetTagChipStyle,
  highlightMatch,
  dcHighlightSnippet,
  buildInlineFieldMatch,
  effectiveSearchHighlightClass,
  renderPdfChangeKindLabel,
  cleanVersionNoteText,
  formatDate,
  currentUserCanUsePdfAdvancedTools: () => currentUserCanUsePdfAdvancedTools,
  currentUserCanEditOffice: () => currentUserCanEditOffice,
  currentUserIsSuperAdmin: () => currentUserIsSuperAdmin,
  currentUserCanAccessAdmin: () => currentUserCanAccessAdmin,
  currentUserCanAccessS3Sharing: () => currentUserCanAccessS3Sharing,
  currentUserCanDeleteAssets: () => currentUserCanDeleteAssets,
  currentUserCanDeleteAssetInUi,
  currentUserOwnsAsset,
  currentUserCanEditMetadata: () => currentUserCanEditMetadata,
  currentLang: () => currentLang,
  currentUsername: () => currentUsername,
  currentSearchQuery: () => currentSearchQuery,
  currentSearchHighlightQuery: () => currentSearchHighlightQuery,
  currentSearchFuzzyUsed: () => currentSearchFuzzyUsed,
  currentAssets: () => currentAssets,
  selectedAssetIds: () => selectedAssetIds,
  selectedAssetId: () => selectedAssetId,
  assetDetail: () => assetDetail,
  panelDetail: () => panelDetail,
  detailVideoPinned: () => detailVideoPinned,
  setDetailVideoPinned: (value) => { detailVideoPinned = Boolean(value); },
  setPanelVisible,
  resetDetailPanelDynamicMinWidth,
  setSingleSelection,
  renderAssets: renderAssetsPage,
  setPanelVideoToolsButtonState,
  loadAssets,
  openAsset,
  activePlayerCleanupRef: {
    get: () => activePlayerCleanup,
    set: (value) => { activePlayerCleanup = value; }
  },
  activeDetailPinCleanupRef: {
    get: () => activeDetailPinCleanup,
    set: (value) => { activeDetailPinCleanup = value; }
  }
});

function getVersionSectionAccess(asset) { return detailModule.getVersionSectionAccess(asset); }
function renderVersionRow(asset, version, access, interactive) { return detailModule.renderVersionRow(asset, version, access, interactive); }
async function refreshAssetDetail(assetId, workflow) { return detailModule.refreshAssetDetail(assetId, workflow); }
function detailMarkup(asset, workflow, options = {}) { return detailModule.detailMarkup(asset, workflow, options); }

function initDetailSubtitleLanguagePicker(asset, root = assetDetail) {
  if (!asset?.id || !(root instanceof Element)) return;
  const picker = root.querySelector('.detail-subtitle-language-picker');
  if (!picker) return;
  if (picker.__outsideCloseHandler) document.removeEventListener('click', picker.__outsideCloseHandler, true);
  picker.__outsideCloseHandler = (event) => {
    if (picker.open && !picker.contains(event.target)) picker.open = false;
  };
  document.addEventListener('click', picker.__outsideCloseHandler, true);
  const applyVisibility = (enabled) => {
    setSubtitleOverlayEnabled(asset.id, enabled);
    syncSubtitleOverlayInOpenPlayers(asset);
  };
  picker.querySelector('[data-subtitle-toggle]')?.addEventListener('click', () => {
    if (!String(asset.subtitleUrl || '').trim()) {
      const fallback = (asset.subtitleItems || []).find((item) => String(item?.subtitleUrl || '').trim());
      asset.subtitleUrl = String(asset.dcMetadata?.subtitleUrl || fallback?.subtitleUrl || '').trim();
      asset.subtitleLang = asset.subtitleLang || fallback?.subtitleLang || '';
      asset.subtitleLabel = asset.subtitleLabel || fallback?.subtitleLabel || '';
    }
    if (!asset.subtitleUrl) return;
    const next = !getSubtitleOverlayEnabled(asset.id, false);
    applyVisibility(next);
    showShortcutToast(next ? t('subtitle_shortcut_on') : t('subtitle_shortcut_off'), { type: next ? 'success' : 'error' });
  });
  picker.querySelectorAll('[data-subtitle-language-choice]').forEach((button) => {
    button.addEventListener('click', () => {
      const subtitleUrl = String(button.dataset.subtitleUrl || '').trim();
      if (!subtitleUrl) return;
      const enabled = subtitleUrl !== String(asset.subtitleUrl || '').trim()
        || !getSubtitleOverlayEnabled(asset.id, false);
      asset.subtitleUrl = subtitleUrl;
      asset.subtitleLang = String(button.dataset.subtitleLang || '').trim();
      asset.subtitleLabel = String(button.dataset.subtitleLabel || '').trim();
      const currentEl = root.querySelector('#videoSubtitleCurrent');
      if (currentEl) currentEl.textContent = asset.subtitleLabel || asset.subtitleLang || '-';
      const statusEl = root.querySelector('#subtitleStatus');
      if (statusEl) statusEl.textContent = t(enabled ? 'subtitle_shortcut_on' : 'subtitle_shortcut_off');
      applyVisibility(enabled);
      showShortcutToast(enabled ? t('subtitle_shortcut_on') : t('subtitle_shortcut_off'), { type: enabled ? 'success' : 'error' });
    });
  });
  syncSubtitleOverlayInOpenPlayers(asset);
}
async function openMultiSelectionDetail() {
  detailRequestCoordinator.invalidate();
  return detailModule.openMultiSelectionDetail();
}

const playerRuntimeModule = window.createMainPlayerRuntimeModule({
  t,
  escapeHtml,
  PLAYER_FPS: DEFAULT_PLAYER_FPS,
  useMpegDashPlayerUI,
  isVideo,
  isAudio,
  cutMarksByAsset,
  currentUserCanDeleteAssetsRef: {
    get: () => currentUserCanDeleteAssets
  },
  searchStateRef: {
    get currentSearchQuery() { return currentSearchQuery; },
    get currentSearchHighlightQuery() { return currentSearchHighlightQuery; },
    get currentSearchFuzzyUsed() { return currentSearchFuzzyUsed; }
  },
  highlightMatch,
  effectiveSearchHighlightClass,
  secondsToTimecode,
  parseTimecodeInput,
  api,
  deleteApi,
  openClipEditorDialog,
  openTimecodeJumpDialog,
  ensureDetailPanelMinWidth,
  measureClipsPanelRequiredWidth,
  initFullscreenOverlay,
  toggleFullscreenForElement,
  getSubtitleOverlayEnabled,
  setSubtitleOverlayEnabled,
  syncSubtitleOverlayInOpenPlayers,
  showShortcutToast
});

function loadDashJs() {
  return playerRuntimeModule.loadDashJs();
}

function initMpegDashPlayer(mediaEl, asset, root = document) {
  return playerRuntimeModule.initMpegDashPlayer(mediaEl, asset, root);
}

function initPlaybackRateLongPress(mediaEl, triggerBtn, backwardBtn, forwardBtn, asset = null) {
  return playerRuntimeModule.initPlaybackRateLongPress(mediaEl, triggerBtn, backwardBtn, forwardBtn, asset);
}

function initFrameControls(mediaEl, asset, root = document, options = {}) {
  return playerRuntimeModule.initFrameControls(mediaEl, asset, root, options);
}

const playerUiModule = window.createMainPlayerUiModule({
  t,
  useCustomLikeTimelineUI,
  detailVideoPinnedRef: {
    get: () => detailVideoPinned,
    set: (value) => { detailVideoPinned = Boolean(value); }
  },
  PLAYER_FPS: DEFAULT_PLAYER_FPS
});

function initDetailVideoPin(root = document) {
  return playerUiModule.initDetailVideoPin(root);
}

function initCustomVideoControls(mediaEl, root = document, asset = null) {
  return playerUiModule.initCustomVideoControls(mediaEl, root, asset);
}

const documentPreviewModule = window.createMainDocumentPreviewModule({
  api,
  t,
  escapeHtml,
  isTextPreviewable,
  findMatchRanges,
  highlightTextByRanges
});

function initDocumentPreview(asset) {
  return documentPreviewModule.initDocumentPreview(asset);
}

function initPdfSearch(asset) {
  return documentPreviewModule.initPdfSearch(asset);
}

const playerVideoToolsModule = window.createMainPlayerVideoToolsModule({
  api,
  t,
  escapeHtml,
  highlightMatch,
  highlightSuggestText,
  readFileAsBase64,
  currentUserCanDeleteAssetsRef: {
    get: () => currentUserCanDeleteAssets
  },
  subtitleOverlayEnabledByAsset,
  getSubtitleOverlayEnabled,
  setSubtitleOverlayEnabled,
  syncSubtitleOverlayInOpenPlayers,
  ensureDetailPanelMinWidth,
  resetDetailPanelDynamicMinWidth,
  measureClipsPanelRequiredWidth,
  LOCAL_VIDEO_TOOLS_ORDER
});

function initAudioTools(mediaEl, asset, root = document) {
  return playerVideoToolsModule.initAudioTools(mediaEl, asset, root);
}

function initVideoSubtitleTools(mediaEl, asset, root = document) {
  return playerVideoToolsModule.initVideoSubtitleTools(mediaEl, asset, root);
}

function initVideoOcrTools(asset, root = document) {
  return playerVideoToolsModule.initVideoOcrTools(asset, root);
}

function initCollapsibleSections(root = document) {
  return playerVideoToolsModule.initCollapsibleSections(root);
}

function initVideoToolsSorting(root = document) {
  return playerVideoToolsModule.initVideoToolsSorting(root);
}

const playerBootstrapModule = window.createMainPlayerBootstrapModule({
  api,
  t,
  escapeHtml,
  mediaViewer,
  isVideo,
  isAudio,
  useMpegDashPlayerUI,
  useCustomLikeTimelineUI,
  initMpegDashPlayer,
  initFrameControls,
  initCustomVideoControls,
  initVideoSubtitleTools,
  initVideoOcrTools,
  initCollapsibleSections,
  initVideoToolsSorting,
  initAudioTools,
  initCustomSubtitleOverlay,
  getSubtitleOverlayEnabled,
  setSubtitleOverlayEnabled,
  syncSubtitleOverlayInOpenPlayers,
  showShortcutToast,
  initMediaViewerLoadingStates
});

function openVideoToolsDialog(asset, options = {}) {
  return playerBootstrapModule.openVideoToolsDialog(asset, options);
}

function initAssetPlayer(asset, root = document, options = {}) {
  return playerBootstrapModule.initAssetPlayer(asset, root, options);
}

const assetsModule = window.createMainAssetsModule({
  api,
  escapeHtml,
  t,
  serializeForm,
  searchForm,
  assetTypeFilters,
  syncOcrQueryInputs,
  ocrQueryInput,
  renderAssets: renderAssetsPage,
  assetGrid,
  getAssetPagingRequest: (...args) => assetBrowserModule.getAssetPagingRequest(...args),
  currentAssetsRef: {
    get value() { return currentAssets; },
    set value(next) { currentAssets = next; }
  },
  selectedAssetIdsRef: {
    get value() { return selectedAssetIds; }
  },
  selectedAssetIdRef: {
    get value() { return selectedAssetId; },
    set value(next) { selectedAssetId = next; }
  },
  lastSelectedAssetIdRef: {
    get value() { return lastSelectedAssetId; },
    set value(next) { lastSelectedAssetId = next; }
  },
  searchStateRef: {
    get currentSearchQuery() { return currentSearchQuery; },
    set currentSearchQuery(next) { currentSearchQuery = next; },
    get currentTagQuery() { return currentTagQuery; },
    set currentTagQuery(next) { currentTagQuery = next; },
    get currentOcrQuery() { return currentOcrQuery; },
    set currentOcrQuery(next) { currentOcrQuery = next; },
    get currentSubtitleQuery() { return currentSubtitleQuery; },
    set currentSubtitleQuery(next) { currentSubtitleQuery = next; },
    get currentClipQuery() { return currentClipQuery; },
    set currentClipQuery(next) { currentClipQuery = next; },
    get currentSearchHighlightQuery() { return currentSearchHighlightQuery; },
    set currentSearchHighlightQuery(next) { currentSearchHighlightQuery = next; },
    get currentSearchDidYouMean() { return currentSearchDidYouMean; },
    set currentSearchDidYouMean(next) { currentSearchDidYouMean = next; },
    get currentSearchFuzzyUsed() { return currentSearchFuzzyUsed; },
    set currentSearchFuzzyUsed(next) { currentSearchFuzzyUsed = next; },
    get currentOcrHighlightQuery() { return currentOcrHighlightQuery; },
    set currentOcrHighlightQuery(next) { currentOcrHighlightQuery = next; },
    get currentOcrDidYouMean() { return currentOcrDidYouMean; },
    set currentOcrDidYouMean(next) { currentOcrDidYouMean = next; },
    get currentOcrFuzzyUsed() { return currentOcrFuzzyUsed; },
    set currentOcrFuzzyUsed(next) { currentOcrFuzzyUsed = next; },
    get currentSubtitleHighlightQuery() { return currentSubtitleHighlightQuery; },
    set currentSubtitleHighlightQuery(next) { currentSubtitleHighlightQuery = next; },
    get currentSubtitleDidYouMean() { return currentSubtitleDidYouMean; },
    set currentSubtitleDidYouMean(next) { currentSubtitleDidYouMean = next; },
    get currentSubtitleFuzzyUsed() { return currentSubtitleFuzzyUsed; },
    set currentSubtitleFuzzyUsed(next) { currentSubtitleFuzzyUsed = next; }
  }
});

async function loadWorkflow() {
  return getWorkflow();
}

async function loadAssets(options = {}) {
  const result = await assetsModule.loadAssets(options);
  currentAssetTotal = Math.max(0, Number(result?.pagination?.total) || 0);
  updateSearchResultCounter();
  return result;
}

const advancedSearchModule = typeof window.createMainAdvancedSearchModule === 'function'
  ? window.createMainAdvancedSearchModule({
    searchForm,
    assetTypeFilters,
    t,
    api,
    loadAssets,
    updateClearSearchButtonState,
    canUseAdvancedSearch: () => currentUserCanAccessAdvancedSearch,
    initialUserIdentity: ''
  })
  : null;
window.mainAdvancedSearch = advancedSearchModule;
advancedSearchModule?.init?.();

const detailVersionActionsModule = window.createMainDetailVersionActions({
  api,
  t,
  showShortcutToast,
  cleanVersionNoteText,
  openVersionDeleteDialog,
  openVersionEditDialog,
  loadAssets,
  refreshAssetDetail,
  currentLang: () => currentLang,
  canUsePdfAdvancedTools: () => currentUserCanUsePdfAdvancedTools,
  openPhotoOcrDialog,
  toggleFullscreenForElement,
  selectedImageVersionIds,
  previewMediaVersion: ({ asset, version, mediaUrl, isVideo: versionIsVideo, isAudio: versionIsAudio, mediaEl: previewMediaEl, host }) => {
    let mediaEl = previewMediaEl || host?.querySelector('#assetMediaEl');
    const expectedTag = versionIsVideo ? 'VIDEO' : versionIsAudio ? 'AUDIO' : '';
    if (!mediaUrl || !host) return false;
    let actualTag = String(mediaEl?.tagName || mediaEl?.localName || '').toUpperCase();
    const versionThumbnailUrl = String(version?.snapshotThumbnailUrl || '').trim();
    const versionId = String(version?.versionId || version?.version_id || '').trim();
    const isOriginalVersion = Boolean(versionId && versionId === String(asset?.originalVersionId || '').trim());
    const versionSubtitleItems = (Array.isArray(asset?.subtitleItems) ? asset.subtitleItems : [])
      .filter((item) => {
        const sourceVersionId = String(item?.sourceVersionId || asset?.originalVersionId || '').trim();
        return sourceVersionId === versionId && String(item?.subtitleUrl || '').trim();
      });
    const subtitleLanguageKey = (value) => {
      const primary = String(value || '').trim().toLowerCase().replaceAll('_', '-').split('-')[0];
      if (primary === 'tr' || primary === 'tur') return 'tr';
      if (primary === 'en' || primary === 'eng') return 'en';
      return primary.replace(/[^a-z0-9]/g, '').slice(0, 12);
    };
    const defaultsByVersion = asset?.subtitleDefaultsByVersion || {};
    const versionSubtitleActiveByLang = defaultsByVersion[versionId]
      || (isOriginalVersion ? defaultsByVersion[''] : null)
      || {};
    const defaultSubtitleUrls = new Set(Object.values(versionSubtitleActiveByLang));
    const playbackSubtitleItems = versionSubtitleItems.filter((item) => defaultSubtitleUrls.has(item.subtitleUrl));
    const currentSubtitleLang = subtitleLanguageKey(asset?.subtitleLang);
    const selectedVersionSubtitle = playbackSubtitleItems.find((item) => subtitleLanguageKey(item.subtitleLang) === currentSubtitleLang)
      || playbackSubtitleItems[0]
      || null;
    const assetThumbnailUrl = String(asset?.thumbnailUrl || '').trim();
    const posterUrl = versionThumbnailUrl
      || (isOriginalVersion ? String(asset?.originalThumbnailUrl || '').trim() : '')
      || assetThumbnailUrl;
    const effectiveMediaUrl = versionIsVideo && isOriginalVersion
      ? (String(asset?.originalProxyUrl || '').trim() || mediaUrl)
      : mediaUrl;
    const previewAsset = {
      ...asset,
      type: versionIsVideo ? 'video' : 'audio',
      mimeType: String(version?.snapshotMimeType || version?.mimeType || (versionIsVideo ? 'video/mp4' : 'audio/mpeg')),
      fileName: String(version?.snapshotFileName || version?.fileName || ''),
      defaultVersionId: versionId,
      subtitleUrl: String(selectedVersionSubtitle?.subtitleUrl || '').trim(),
      subtitleLang: String(selectedVersionSubtitle?.subtitleLang || '').trim(),
      subtitleLabel: String(selectedVersionSubtitle?.subtitleLabel || '').trim(),
      subtitleItems: playbackSubtitleItems,
      subtitleActiveByLang: versionSubtitleActiveByLang,
      mediaUrl: effectiveMediaUrl,
      proxyUrl: versionIsVideo ? effectiveMediaUrl : asset.proxyUrl,
      thumbnailUrl: versionIsVideo ? posterUrl : asset.thumbnailUrl
    };
    assetDetail.classList.toggle('video-detail-mode', versionIsVideo);
    assetDetail.classList.toggle('audio-detail-mode', versionIsAudio);
    panelDetail?.classList.toggle('panel-video-detail', versionIsVideo);
    if (versionIsVideo || !mediaEl || actualTag !== expectedTag) {
      activePlayerCleanup?.();
      activePlayerCleanup = null;
      activeViewerLoadingCleanup?.();
      activeViewerLoadingCleanup = null;
      activeDetailPinCleanup?.();
      activeDetailPinCleanup = null;
      host.innerHTML = mediaViewer(previewAsset, {
        showVideoToolsButton: false,
        includeSubtitleTools: false,
        includeSectionHide: true,
        includeClipSectionHide: false,
        includeAudioSectionHide: false,
        audioSideLayout: false,
        includeDetailPin: true
      });
      mediaEl = host.querySelector('#assetMediaEl');
      actualTag = String(mediaEl?.tagName || mediaEl?.localName || '').toUpperCase();
      if (!mediaEl || actualTag !== expectedTag) return false;
      activeViewerLoadingCleanup = initMediaViewerLoadingStates(host);
      if (versionIsVideo) {
        activeDetailPinCleanup = initDetailVideoPin(assetDetail);
        syncDetailHeaderTimecode(assetDetail);
      }
    }
    activePlayerCleanup?.();
    activePlayerCleanup = null;
    try { mediaEl.pause(); } catch (_error) {}
    try { mediaEl.currentTime = 0; } catch (_error) {}
    mediaEl.removeAttribute('data-dash-manifest');
    mediaEl.dataset.versionId = versionId;
    if (versionIsVideo) {
      if (posterUrl) {
        mediaEl.setAttribute('poster', posterUrl);
        mediaEl.poster = posterUrl;
      }
      else mediaEl.removeAttribute('poster');
    }
    mediaEl.removeAttribute('src');
    mediaEl.load();
    mediaEl.src = effectiveMediaUrl;
    if (versionIsVideo && posterUrl) mediaEl.poster = posterUrl;
    mediaEl.load();
    activePlayerCleanup = initAssetPlayer(previewAsset, assetDetail);
    return true;
  },
  cleanupPreview: () => {
    activePlayerCleanup?.();
    activePlayerCleanup = null;
    activeViewerLoadingCleanup?.();
    activeViewerLoadingCleanup = null;
    activeDetailPinCleanup?.();
    activeDetailPinCleanup = null;
    clearDetailHeaderTimecode();
    assetDetail.classList.remove('video-detail-mode', 'audio-detail-mode', 'detail-video-pinned');
    panelDetail?.classList.remove('panel-video-detail');
  },
  documentSearchControls,
  initDocumentPreview,
  assetDetail
});

const detailAssetActionsModule = window.createMainDetailAssetActions({
  api,
  showShortcutToast,
  t,
  serializeForm,
  extractDcMetadataFromPayload,
  readFileAsBase64,
  refreshAssetDetail,
  canEditMetadata: () => currentUserCanEditMetadata,
  canEditOffice: () => currentUserCanEditOffice,
  canUsePdfAdvancedTools: () => currentUserCanUsePdfAdvancedTools,
  canShareS3: () => currentUserCanAccessS3Sharing,
  canDeleteAsset: currentUserCanDeleteAssetInUi,
  onPermanentDeleteSuccess: async (assetId) => {
    const wasSelected = selectedAssetId === assetId;
    selectedAssetIds.delete(assetId);
    await loadAssets();
    if (wasSelected) {
      selectedAssetId = null;
      resetSelectedAssetDetailPanel();
    }
  },
  assetDetail
});

function clearDetailHeaderTimecode() {
  return detailModule.clearDetailHeaderTimecode();
}

function syncDetailHeaderTimecode(root = document) {
  return detailModule.syncDetailHeaderTimecode(root);
}

function scrollElementIntoContainerView(container, element, align = 0.38, offsetTop = 0) {
  return detailModule.scrollElementIntoContainerView(container, element, align, offsetTop);
}

function scrollDetailPanelToVideoTop(root = assetDetail) {
  return detailModule.scrollDetailPanelToVideoTop(root);
}

function seekOpenDetailMedia(assetId, startAtSeconds) {
  return detailModule.seekOpenDetailMedia(assetId, startAtSeconds);
}

function focusCutRowInDetail(root = document, cutId = '') {
  return detailModule.focusCutRowInDetail(root, cutId);
}

function latestPhotoOcrText(asset, sourceVersionId = '') {
  const dc = asset?.dcMetadata && typeof asset.dcMetadata === 'object' ? asset.dcMetadata : {};
  const items = Array.isArray(asset?.photoOcrItems) && asset.photoOcrItems.length
    ? asset.photoOcrItems
    : (Array.isArray(dc.photoOcrItems) ? dc.photoOcrItems : []);
  const sourceId = String(sourceVersionId || '').trim();
  const matchingItems = sourceId
    ? items.filter((item) => String(item?.sourceVersionId || '').trim() === sourceId)
    : items.filter((item) => !String(item?.sourceVersionId || '').trim());
  const latest = matchingItems.length ? matchingItems[matchingItems.length - 1] : null;
  const label = String(latest?.ocrLabel || (sourceId ? '' : asset?.photoOcrLabel || dc.photoOcrLabel) || '').trim();
  const url = String(latest?.ocrUrl || (sourceId ? '' : asset?.photoOcrUrl || dc.photoOcrUrl) || '').trim();
  return { label, url };
}

function openPhotoOcrDialog(asset, options = {}) {
  const sourceVersionId = String(options.sourceVersionId || '').trim();
  const sourceFileName = String(options.sourceFileName || '').trim();
  if (!asset || (!sourceVersionId && !isImage(asset))) return;
  const existing = document.getElementById('photoOcrModalBackdrop');
  if (existing) existing.remove();
  const ocrPath = `/api/assets/${encodeURIComponent(asset.id)}/photo-ocr`;
  const imgUrl = String(options.imageUrl || asset.proxyUrl || asset.mediaUrl || '').trim();
  const labelValue = `${sourceFileName || asset.title || 'photo'}-ocr`;
  const backdrop = document.createElement('div');
  backdrop.id = 'photoOcrModalBackdrop';
  backdrop.className = 'clip-modal-backdrop photo-ocr-modal-backdrop';
  backdrop.innerHTML = `
    <div class="clip-modal photo-ocr-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(t('photo_ocr_title'))}">
      <div class="photo-ocr-head">
        <h4>${escapeHtml(t('photo_ocr_title'))}</h4>
        <button type="button" class="photo-ocr-close" aria-label="${escapeHtml(t('close'))}">×</button>
      </div>
      <div class="photo-ocr-body">
        ${sourceVersionId ? `<div class="asset-meta photo-ocr-source-badge">${escapeHtml(t('photo_ocr_attachment_source').replace('{name}', sourceFileName || sourceVersionId))}</div>` : ''}
        <div class="photo-ocr-layout">
          <div class="photo-ocr-preview-wrap">
            <img class="photo-ocr-preview" src="${escapeHtml(imgUrl)}" alt="${escapeHtml(asset.title || '')}" />
          </div>
          <div class="photo-ocr-tools">
            <section class="photo-ocr-panel" aria-labelledby="photoOcrOptionsHeading">
              <h5 id="photoOcrOptionsHeading" class="photo-ocr-panel-title">${escapeHtml(t('tool_options'))}</h5>
              <div class="photo-ocr-controls">
                <label>${escapeHtml(t('photo_ocr_lang'))}<input id="photoOcrLangInput" type="text" value="eng+tur" /></label>
                <label>${escapeHtml(t('photo_ocr_label'))}<input id="photoOcrLabelInput" type="text" value="${escapeHtml(labelValue)}" /></label>
                <button type="button" id="photoOcrExtractBtn" disabled>${escapeHtml(t('photo_ocr_extract'))}</button>
              </div>
            </section>
            <section class="photo-ocr-panel" aria-labelledby="photoOcrResultHeading">
              <h5 id="photoOcrResultHeading" class="photo-ocr-panel-title">${escapeHtml(t('photo_ocr_result'))}</h5>
              <div class="photo-ocr-result">
                <div id="photoOcrStatus" role="status">${escapeHtml(t('photo_ocr_loading_text'))}</div>
                <textarea id="photoOcrResultText" aria-labelledby="photoOcrResultHeading" readonly></textarea>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.querySelector('.photo-ocr-close')?.addEventListener('click', close);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close();
  });
  const runBtn = backdrop.querySelector('#photoOcrExtractBtn');
  const status = backdrop.querySelector('#photoOcrStatus');
  const resultText = backdrop.querySelector('#photoOcrResultText');
  const labelInput = backdrop.querySelector('#photoOcrLabelInput');
  const showResult = (rawText) => {
    const text = String(rawText || '').replace(/^\[\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:[ \t]*-->[ \t]*\d{2}:\d{2}:\d{2}(?:[.,]\d+)?)?\][ \t]*/gm, '').trim();
    resultText.value = text;
    status.textContent = t(text ? 'photo_ocr_done' : 'photo_ocr_no_result');
  };

  const sourceQuery = sourceVersionId ? `?${new URLSearchParams({ sourceVersionId })}` : '';
  api(`${ocrPath}/text${sourceQuery}`)
    .then((saved) => {
      if (!backdrop.isConnected) return;
      if (saved.ocrLabel && labelInput.value === labelValue) labelInput.value = saved.ocrLabel.replace(/\.txt$/i, '');
      showResult(saved.text);
    })
    .catch(() => {
      if (backdrop.isConnected) status.textContent = t('photo_ocr_text_load_failed');
    })
    .finally(() => {
      if (backdrop.isConnected) runBtn.disabled = false;
    });

  runBtn.addEventListener('click', async () => {
    runBtn.disabled = true;
    if (status) status.textContent = t('photo_ocr_queued');
    try {
      const payload = {
        ocrLang: String(backdrop.querySelector('#photoOcrLangInput')?.value || 'eng+tur').trim() || 'eng+tur',
        ocrLabel: labelInput.value.trim(),
        ...(sourceVersionId ? { sourceVersionId } : {})
      };
      const queued = await api(`${ocrPath}/extract`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      const jobId = String(queued?.jobId || '').trim();
      if (!jobId) throw new Error('Photo OCR job was not queued');
      while (backdrop.isConnected) {
        const result = await api(`${ocrPath}/jobs/${encodeURIComponent(jobId)}`);
        if (!backdrop.isConnected) break;
        if (result.status === 'completed') {
          showResult(result.text);
          await loadAssets();
          if (backdrop.isConnected && selectedAssetId === asset.id) await openAsset(asset.id, workflow);
          break;
        }
        if (result.status === 'failed' || result.status === 'cancelled') {
          throw new Error(result.error || result.status);
        }
        if (status) status.textContent = t(result.status === 'queued' ? 'photo_ocr_queued' : 'photo_ocr_running');
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
    } catch (error) {
      if (backdrop.isConnected && status) status.textContent = `${t('photo_ocr_failed')}: ${String(error?.message || error)}`;
    } finally {
      if (backdrop.isConnected) runBtn.disabled = false;
    }
  });
}

function openOfficeLeaveDialog() {
  return dialogsModule.openOfficeLeaveDialog();
}

function currentOfficeFrame() {
  const frame = assetDetail.querySelector('#docViewerFrame');
  return frame?.getAttribute('src')?.startsWith('/office-viewer.html?') ? frame : null;
}

function currentPdfFrame() {
  const frame = assetDetail.querySelector('#pdfViewerFrame, #docViewerFrame');
  return frame?.getAttribute('src')?.startsWith('/pdf-viewer.html?') ? frame : null;
}

async function confirmOfficeDetailLeave() {
  const officeViewer = currentOfficeFrame()?.contentWindow;
  if (typeof officeViewer?.confirmOfficeLeave === 'function') return officeViewer.confirmOfficeLeave();
  const pdfViewer = currentPdfFrame()?.contentWindow;
  return typeof pdfViewer?.confirmPdfLeave === 'function' ? pdfViewer.confirmPdfLeave() : true;
}

window.addEventListener('beforeunload', (event) => {
  const officeDirty = currentOfficeFrame()?.contentWindow?.hasUnsavedOfficeChanges?.();
  const pdfDirty = currentPdfFrame()?.contentWindow?.hasUnsavedPdfChanges?.();
  if (!officeDirty && !pdfDirty) return;
  event.preventDefault();
  event.returnValue = '';
});

async function openAsset(id, workflow, options = {}) {
  if (!await confirmOfficeDetailLeave()) return null;
  const detailRequest = detailRequestCoordinator.begin(id);
  if (isVideoToolsPageMode) {
    panelVisibility.panelIngest = false;
    panelVisibility.panelAssets = false;
    panelVisibility.panelDetail = true;
  }
  setPanelVisible('panelDetail', true);

  let asset;
  try {
    asset = await api(`/api/assets/${id}`, { signal: detailRequest.signal });
  } catch (error) {
    if (detailRequest.isCancelled() || detailRequestCoordinator.isAbortError(error)) return null;
    throw error;
  }
  if (!detailRequest.isCurrent()) return null;
  detailRequestCoordinator.complete(detailRequest);

  selectedAssetId = id;
  selectedAssetIds.add(id);
  lastSelectedAssetId = id;
  normalizeActiveSubtitleAsset(asset);
  updateAssetSelectionUi();

  if (activePlayerCleanup) {
    activePlayerCleanup();
    activePlayerCleanup = null;
  }
  if (activeViewerLoadingCleanup) {
    activeViewerLoadingCleanup();
    activeViewerLoadingCleanup = null;
  }
  if (activeDetailPinCleanup) {
    activeDetailPinCleanup();
    activeDetailPinCleanup = null;
  }
  clearDetailHeaderTimecode();
  resetDetailPanelDynamicMinWidth();

  if (isVideoToolsPageMode && (isVideo(asset) || isAudio(asset))) {
    panelDetail?.classList.add('panel-video-detail');
    assetDetail.innerHTML = videoToolsPageMarkup(asset);
    assetDetail.classList.remove('empty');
    assetDetail.classList.add('video-tools-page-detail');
    activeViewerLoadingCleanup = initMediaViewerLoadingStates(assetDetail);
    activePlayerCleanup = initAssetPlayer(asset, assetDetail, {
      startAtSeconds: Number(options.startAtSeconds) || 0,
      focusCutId: String(options.focusCutId || '').trim()
    });
    const overlayCheck = assetDetail.querySelector('#subtitleOverlayCheck');
    if (overlayCheck) overlayCheck.checked = getSubtitleOverlayEnabled(asset.id, false);
    syncSubtitleOverlayInOpenPlayers(asset);
    if (options.scrollToVideoTop) scrollDetailPanelToVideoTop(assetDetail);
    const leaveBtn = document.getElementById('leaveVideoToolsPageBtn');
    leaveBtn?.addEventListener('click', () => {
      const mediaEl = assetDetail.querySelector('#assetMediaEl');
      const current = mediaEl ? Number(mediaEl.currentTime || 0) : 0;
      leaveVideoToolsPage(asset.id, current);
    });
    loadAssetTechnicalInfo(asset).catch(() => {});
    return;
  }

  let selectedImageVersionId = isImage(asset) ? String(selectedImageVersionIds.get(String(id)) || '').trim() : '';
  if (isImage(asset) && !selectedImageVersionId && Array.isArray(asset.versions) && asset.versions.length) {
    try {
      const top = asset.versions.find((version) => version.versionId === asset.defaultVersionId);
      selectedImageVersionId = String(top?.versionId || '').trim();
      if (top?.snapshotThumbnailUrl) asset.thumbnailUrl = top.snapshotThumbnailUrl;
      if (selectedImageVersionId) selectedImageVersionIds.set(String(id), selectedImageVersionId);
    } catch (_error) {}
  }
  const selectedImagePreviewUrl = selectedImageVersionId
    ? `/api/assets/${encodeURIComponent(id)}/versions/${encodeURIComponent(selectedImageVersionId)}/preview`
    : '';
  assetDetail.innerHTML = detailMarkup(asset, workflow, { imagePreviewUrl: selectedImagePreviewUrl });
  activeViewerLoadingCleanup = initMediaViewerLoadingStates(assetDetail);
  const hasPlayableVideoProxy = isVideo(asset) && Boolean(String(asset.proxyUrl || '').trim());
  const hasPlayableAudio = isAudio(asset) && Boolean(String(asset.mediaUrl || '').trim());
  const hasMediaTools = hasPlayableVideoProxy || hasPlayableAudio;
  assetDetail.classList.toggle('video-detail-mode', hasPlayableVideoProxy);
  assetDetail.classList.toggle('audio-detail-mode', hasPlayableAudio);
  panelDetail?.classList.toggle('panel-video-detail', hasPlayableVideoProxy);
  assetDetail.classList.remove('video-tools-page-detail');
  if (hasPlayableVideoProxy) syncDetailHeaderTimecode(assetDetail);
  if (hasPlayableVideoProxy) {
    activeDetailPinCleanup = initDetailVideoPin(assetDetail);
  } else {
    assetDetail.classList.remove('detail-video-pinned');
    resetDetailPanelDynamicMinWidth();
  }
  setPanelVideoToolsButtonState(hasMediaTools && !isVideoToolsPageMode, () => {
    const panelMedia = assetDetail.querySelector('#assetMediaEl');
    const panelSubtitleCheck = assetDetail.querySelector('#subtitleOverlayCheck');
    const panelTrackEnabled = panelMedia
      ? Array.from(panelMedia.textTracks || []).some((track) => (track.kind === 'subtitles' || track.kind === 'captions') && track.mode === 'showing')
        || Boolean(panelMedia.querySelector('#assetSubtitleTrack'))
      : false;
    const nextSubtitleEnabled = panelSubtitleCheck
      ? Boolean(panelSubtitleCheck.checked)
      : (panelTrackEnabled || getSubtitleOverlayEnabled(asset.id, false));
    setSubtitleOverlayEnabled(asset.id, nextSubtitleEnabled);
    if (panelMedia && typeof panelMedia.pause === 'function') {
      try { panelMedia.pause(); } catch (_error) {}
    }
    const startAtSeconds = panelMedia ? Number(panelMedia.currentTime || 0) : 0;
    openVideoToolsPage(asset.id, startAtSeconds, hasPlayableAudio ? 'audio-tools' : 'video-tools');
  }, hasPlayableAudio ? 'audio' : 'video');
  activePlayerCleanup = initAssetPlayer(asset, assetDetail, {
    startAtSeconds: Number(options.startAtSeconds) || 0,
    focusCutId: String(options.focusCutId || '').trim()
  });
  initDetailSubtitleLanguagePicker(asset, assetDetail);
  if (options.scrollToVideoTop) scrollDetailPanelToVideoTop(assetDetail);
  const focusFieldName = String(options.focusFieldName || '').trim();
  const focusTag = String(options.focusTag || '').trim();
  const focusCutId = String(options.focusCutId || '').trim();
  if (focusFieldName) {
    requestAnimationFrame(() => {
      const fieldEl = assetDetail.querySelector(`[name="${CSS.escape(focusFieldName)}"]`);
      if (!fieldEl) return;
      fieldEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      try { fieldEl.focus({ preventScroll: true }); } catch (_error) {}
    });
  }
  if (focusTag) {
    requestAnimationFrame(() => {
      const tagButton = Array.from(assetDetail.querySelectorAll('.chip-tag-filter'))
        .find((el) => String(el.textContent || '').trim().toLowerCase() === focusTag.toLowerCase());
      if (!tagButton) return;
      tagButton.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
      tagButton.classList.add('search-hit-active');
      setTimeout(() => tagButton.classList.remove('search-hit-active'), 1800);
    });
  }
  if (focusCutId) {
    focusCutRowInDetail(assetDetail, focusCutId);
  }
  const imageFullscreenBtn = document.getElementById('imageFullscreenBtn');
  const imageViewerFullscreenTarget = document.getElementById('imageViewerFullscreenTarget');
  imageViewerFullscreenTarget?.addEventListener('contextmenu', (event) => event.preventDefault());
  imageFullscreenBtn?.addEventListener('click', async () => {
    const target = document.getElementById('imageViewerFullscreenTarget') || imageFullscreenBtn.closest('.viewer-resizable');
    await toggleFullscreenForElement(target);
  });
  const imageOcrSettingsBtn = document.getElementById('imageOcrSettingsBtn');
  imageOcrSettingsBtn?.addEventListener('click', () => openPhotoOcrDialog(asset));
  loadAssetTechnicalInfo(asset).catch(() => {});
  detailAssetActionsModule.bind(assetDetail, { asset, workflow });

  detailVersionActionsModule.bind(assetDetail, { asset, workflow });
  const officeFrame = currentOfficeFrame();
  officeFrame?.addEventListener('office-version-saved', async () => {
    try {
      const latest = await api(`/api/assets/${encodeURIComponent(id)}`);
      if (currentOfficeFrame() !== officeFrame) return;
      asset.versions = latest.versions;
      asset.originalVersionId = latest.originalVersionId;
      const versionList = assetDetail.querySelector('[data-file-group="version"]');
      const access = getVersionSectionAccess(asset);
      const versions = (asset.versions || []).filter((version) => version.fileRole !== 'attachment' && version.actionType !== 'attachment');
      if (versionList) {
        versionList.innerHTML = versions.map((version) => renderVersionRow(asset, version, access, access.canManageVersions)).join('');
        detailVersionActionsModule.bind(assetDetail, { asset, workflow });
      }
    } catch (error) {
      console.warn('Could not refresh the Office version list', error);
    }
  });
  const focusVersionId = String(options.focusVersionId || '').trim();
  if (focusVersionId) {
    const row = Array.from(assetDetail.querySelectorAll('.version[data-version-id]'))
      .find((item) => item.dataset.versionId === focusVersionId);
    if (row) {
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      row.classList.add('search-hit-active');
      setTimeout(() => row.classList.remove('search-hit-active'), 1800);
    }
  }

}

async function applyTagChipFilterToggle(clickedTag) {
  const nextTag = String(clickedTag || '').trim();
  if (!nextTag) return;
  const tagInput = searchForm.querySelector('[name="tag"]');
  const queryInput = searchForm.querySelector('[name="q"]');
  const currentTag = String(tagInput?.value || '').trim();
  const isSameTag = currentTag.localeCompare(nextTag, undefined, { sensitivity: 'base' }) === 0;
  if (tagInput) tagInput.value = isSameTag ? '' : nextTag;
  if (queryInput) queryInput.value = '';
  await loadAssets();
}

assetGrid.addEventListener('click', async (event) => {
  const tagChip = event.target.closest('[data-chip-tag]');
  if (tagChip) {
    event.preventDefault();
    event.stopPropagation();
    await applyTagChipFilterToggle(tagChip.dataset.chipTag);
    return;
  }

  const mediaHitBtn = event.target.closest('[data-media-hit]');
  if (mediaHitBtn) {
    event.preventDefault();
    event.stopPropagation();
    const id = String(mediaHitBtn.dataset.id || '').trim();
    const startAtSeconds = Math.max(0, Number(mediaHitBtn.dataset.startSec || 0));
    if (!id) return;
    if (seekOpenDetailMedia(id, startAtSeconds)) return;
    setSingleSelection(id);
    const workflow = await loadWorkflow();
    await openAsset(id, workflow, { startAtSeconds, scrollToVideoTop: true });
    return;
  }

  const clipJumpBtn = event.target.closest('[data-clip-jump]');
  if (clipJumpBtn) {
    event.preventDefault();
    event.stopPropagation();
    const id = String(clipJumpBtn.dataset.id || '').trim();
    const focusCutId = String(clipJumpBtn.dataset.cutId || '').trim();
    const startAtSeconds = Math.max(0, Number(clipJumpBtn.dataset.startSec || 0));
    if (!id) return;
    setSingleSelection(id);
    const workflow = await loadWorkflow();
    await openAsset(id, workflow, { startAtSeconds, focusCutId });
    return;
  }

  const fieldJumpBtn = event.target.closest('[data-field-jump]');
  if (fieldJumpBtn) {
    event.preventDefault();
    event.stopPropagation();
    const id = String(fieldJumpBtn.dataset.id || '').trim();
    const focusFieldName = String(fieldJumpBtn.dataset.fieldName || '').trim();
    const focusTag = String(fieldJumpBtn.dataset.focusTag || '').trim();
    const focusVersionId = String(fieldJumpBtn.dataset.versionId || fieldJumpBtn.dataset.attachmentId || '').trim();
    if (!id || (!focusFieldName && !focusTag && !focusVersionId)) return;
    setSingleSelection(id);
    const workflow = await loadWorkflow();
    await openAsset(id, workflow, { focusFieldName, focusTag, focusVersionId });
    return;
  }

  const actionBtn = event.target.closest('button[data-card-action]');
  if (actionBtn) {
    const id = actionBtn.dataset.id;
    const action = actionBtn.dataset.cardAction;
    if (!id || !action) return;
    if (action === 'restore') {
      await api(`/api/assets/${id}/restore`, { method: 'POST', body: '{}' });
      await loadAssets();
      return;
    }
    if (action === 'delete') {
      const targetAsset = currentAssets.find((item) => String(item.id || '') === String(id));
      if (!currentUserCanDeleteAssets && !targetAsset?.canDeleteAsset) return;
      const ok = confirm(t('trash_confirm'));
      if (!ok) return;
      await deleteApi(`/api/assets/${id}`);
      selectedAssetIds.delete(id);
      if (selectedAssetId === id) {
        selectedAssetId = null;
        resetSelectedAssetDetailPanel();
      }
      await loadAssets();
      return;
    }
  }

  const card = event.target.closest('.asset-card');
  if (!card) return;
  const cardId = String(card.dataset.id || '').trim();
  if (!cardId || !await confirmOfficeDetailLeave()) return;

  if (event.metaKey || event.ctrlKey) {
    toggleMultiSelection(cardId);
    renderAssets(currentAssets);
    if (selectedAssetIds.size > 1) {
      await openMultiSelectionDetail();
      return;
    }
    if (selectedAssetIds.size === 1) {
      const onlySelectedId = selectedAssetId || [...selectedAssetIds][0];
      if (!onlySelectedId) return;
      const workflow = await loadWorkflow();
      openAsset(onlySelectedId, workflow).catch((err) => alert(err.message));
      return;
    }
    if (activeDetailPinCleanup) {
      activeDetailPinCleanup();
      activeDetailPinCleanup = null;
    }
    if (activePlayerCleanup) {
      activePlayerCleanup();
      activePlayerCleanup = null;
    }
    if (activeViewerLoadingCleanup) {
      activeViewerLoadingCleanup();
      activeViewerLoadingCleanup = null;
    }
    assetDetail.classList.remove('detail-video-pinned');
    assetDetail.classList.remove('video-detail-mode');
    assetDetail.textContent = t('select_asset');
    setPanelVideoToolsButtonState(false);
    return;
  }

  if (event.shiftKey) {
    addShiftRangeSelection(cardId);
    renderAssets(currentAssets);
    await openMultiSelectionDetail();
    return;
  }

  setSingleSelection(cardId);

  const workflow = await loadWorkflow();
  openAsset(cardId, workflow).catch((err) => alert(err.message));
});

assetDetail.addEventListener('click', async (event) => {
  const tagChip = event.target.closest('[data-chip-tag]');
  if (!tagChip) return;
  event.preventDefault();
  event.stopPropagation();
  await applyTagChipFilterToggle(tagChip.dataset.chipTag);
});

assetTypeFilters.forEach((input) => {
  input.addEventListener('change', () => {
    updateClearSearchButtonState();
    if (document.activeElement === searchQueryInput) queueSearchSuggestions();
    if (document.activeElement === ocrQueryInput) queueOcrSuggestions();
    loadAssets().catch((error) => alert(error.message));
  });
});

assetsTitleToggleBtn?.addEventListener('click', () => {
  const allSelected = assetTypeFilters.every((input) => input.checked);
  const nextChecked = !allSelected;
  assetTypeFilters.forEach((input) => {
    input.checked = nextChecked;
  });
  updateClearSearchButtonState();
  if (document.activeElement === searchQueryInput) queueSearchSuggestions();
  if (document.activeElement === ocrQueryInput) queueOcrSuggestions();
  loadAssets().catch((error) => alert(error.message));
});

assetViewListBtn?.addEventListener('click', () => {
  assetViewMode = 'list';
  localStorage.setItem(LOCAL_ASSET_VIEW_MODE, assetViewMode);
  renderAssets(currentAssets);
});

assetViewThumbBtn?.addEventListener('click', () => {
  assetViewMode = 'grid';
  localStorage.setItem(LOCAL_ASSET_VIEW_MODE, assetViewMode);
  renderAssets(currentAssets);
});

initIngestHandlers();
searchSuggestModule?.init?.();

searchForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  advancedSearchModule?.deactivateForDirectSearch?.();
  hideSearchSuggestions();
  hideOcrSuggestions();
  hideSubtitleSuggestions();
  setSearchResultCounterVisible(hasActiveSearchFields());
  try {
    await loadAssets();
  } catch (error) {
    showAssetLoadError(error);
  }
});

// Once the user edits a normal first-column filter, leave advanced-search
// mode so the next request reflects the visible form values.
searchForm.querySelectorAll('input:not([name="advancedSearch"]), select').forEach((field) => {
  const leaveAdvancedMode = () => {
    advancedSearchModule?.deactivateForDirectSearch?.();
    updateClearSearchButtonState();
  };
  field.addEventListener('input', leaveAdvancedMode);
  field.addEventListener('change', leaveAdvancedMode);
});

clearSearchBtn?.addEventListener('click', async () => {
  advancedSearchModule?.deactivateForDirectSearch?.();
  setSearchResultCounterVisible(false);
  try {
    await clearSearchFields();
  } catch (error) {
    showAssetLoadError(error);
  }
});

['tag', 'type'].forEach((name) => {
  const el = searchForm.querySelector(`[name="${name}"]`);
  el?.addEventListener('input', () => {
    updateClearSearchButtonState();
    if (document.activeElement === searchQueryInput) queueSearchSuggestions();
    if (getActiveOcrQueryInput() === ocrQueryInput) queueOcrSuggestions();
    if (document.activeElement === subtitleQueryInput) queueSubtitleSuggestions();
  });
});

['status', 'trash'].forEach((name) => {
  const el = searchForm.querySelector(`[name="${name}"]`);
  el?.addEventListener('change', () => {
    updateClearSearchButtonState();
    if (document.activeElement === searchQueryInput) queueSearchSuggestions();
    if (getActiveOcrQueryInput() === ocrQueryInput) queueOcrSuggestions();
    if (document.activeElement === subtitleQueryInput) queueSubtitleSuggestions();
  });
});

function applyThemePreference(value) {
  const theme = String(value || '').trim().toLowerCase() === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.themePreference = theme;
  if (themeSelect) themeSelect.value = '';
}

function readThemeCookie() {
  const match = document.cookie.match(/(?:^|; )belgelik\.theme\.handoff\.v2=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : '';
}

function persistThemeCookie(value) {
  const sharedDomain = String(window.location.hostname || '').toLowerCase().endsWith('.trt.net.tr');
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  const baseCookie = `belgelik.theme.handoff.v2=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  document.cookie = sharedDomain ? `${baseCookie}; Domain=.trt.net.tr` : baseCookie;
}

function toggleThemePreferenceShortcut() {
  const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  const next = current === 'light' ? 'dark' : 'light';
  try { localStorage.setItem(LOCAL_THEME, next); } catch (_error) {}
  persistThemeCookie(next);
  applyThemePreference(next);
}

themeSelect?.addEventListener('change', (event) => {
  if (!event.target.value) return;
  const theme = event.target.value === 'light' ? 'light' : 'dark';
  try { localStorage.setItem(LOCAL_THEME, theme); } catch (_error) {}
  persistThemeCookie(theme);
  applyThemePreference(theme);
  event.target.value = '';
});

languageSelect?.addEventListener('change', async (event) => {
  currentLang = event.target.value === 'tr' ? 'tr' : 'en';
  localStorage.setItem(LOCAL_LANG, currentLang);
  writeLanguageCookie(currentLang);
  hideSearchSuggestions();
  hideOcrSuggestions();
  hideSubtitleSuggestions();
  applyStaticI18n();
  advancedSearchModule?.refreshLanguage?.();
  try {
    await loadWorkflow();
    await loadAssets();
    if (selectedAssetIds.size > 1) {
      await openMultiSelectionDetail();
      return;
    }
    if (selectedAssetId) {
      const workflow = await loadWorkflow();
      await openAsset(selectedAssetId, workflow);
    } else {
      if (activeDetailPinCleanup) {
        activeDetailPinCleanup();
        activeDetailPinCleanup = null;
      }
      if (activeViewerLoadingCleanup) {
        activeViewerLoadingCleanup();
        activeViewerLoadingCleanup = null;
      }
      assetDetail.textContent = t('select_asset');
      assetDetail.classList.remove('video-detail-mode');
      assetDetail.classList.remove('detail-video-pinned');
      setPanelVideoToolsButtonState(false);
    }
  } finally {
    schedulePanelLayoutSync();
  }
});

const onLanguageShortcut = (event) => {
  if (event.key !== 'L' || !event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target;
  if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
  if (!languageSelect) return;
  const nextLang = languageSelect.value === 'tr' ? 'en' : 'tr';
  languageSelect.value = nextLang;
  languageSelect.dispatchEvent(new Event('change', { bubbles: true }));
  event.preventDefault();
  event.stopPropagation();
};

const onThemeShortcut = (event) => {
  const isThemeKey = event.code === 'KeyT' || String(event.key || '').toLowerCase() === 't';
  if (!isThemeKey || !event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  event.stopPropagation();
  toggleThemePreferenceShortcut();
};

document.addEventListener('keydown', onLanguageShortcut);
document.addEventListener('keydown', onThemeShortcut, true);

closeDetailBtn?.addEventListener('click', async () => {
  if (!await confirmOfficeDetailLeave()) return;
  if (currentOfficeFrame() || currentPdfFrame()) resetSelectedAssetDetailPanel();
  detailRequestCoordinator.invalidate();
  setPanelVisible('panelDetail', false);
  setPanelVideoToolsButtonState(false);
});

splitterDots.forEach((dot) => {
  dot.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const panelId = dot.dataset.hidePanel;
    if (!panelId) return;
    setPanelVisible(panelId, false);
  });
});

splitterTabs.forEach((tab) => {
  tab.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const panelId = tab.dataset.showPanel;
    if (!panelId) return;
    setPanelVisible(panelId, true);
  });
});

currentUserBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  userMenu?.classList.toggle('hidden');
});

document.addEventListener('click', (event) => {
  if (!userMenu || !currentUserBtn) return;
  if (currentUserBtn.contains(event.target)) return;
  if (userMenu.contains(event.target)) return;
  userMenu.classList.add('hidden');
});

window.addEventListener('message', async (event) => {
  if (event.origin !== window.location.origin) return;
  const type = String(event.data?.type || '').trim();
  if (type !== 'mam-pdf-saved') return;
  const assetId = String(event.data?.assetId || '').trim();
  if (!assetId || assetId !== selectedAssetId) return;
  try {
    const workflow = await loadWorkflow();
    await loadAssets();
    await openAsset(assetId, workflow);
  } catch (_error) {
    // Best effort refresh only.
  }
});

logoutBtn?.addEventListener('click', async () => {
  userMenu?.classList.add('hidden');
  sessionStorage.removeItem(SESSION_CURRENT_USER_LABEL);
  try {
    const logoutEndpoint = `/api/logout-url?ts=${Date.now()}`;
    const payload = await fetchJsonWithTimeout(logoutEndpoint, {
      credentials: 'include',
      cache: 'no-store'
    }, LOGOUT_URL_TIMEOUT_MS);
    const url = String(payload?.url || '').trim();
    window.location.assign(url || FALLBACK_LOGOUT_URL);
  } catch (_error) {
    window.location.assign(FALLBACK_LOGOUT_URL);
  }
});

function startCurrentUserPermissionRefresh() {
  window.addEventListener('storage', (event) => {
    if (event.key !== LOCAL_PERMISSION_REFRESH) return;
    refreshCurrentUserPermissions({ refreshOpenAsset: true }).catch(() => {});
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    refreshCurrentUserPermissions().catch(() => {});
  });
  window.setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    refreshCurrentUserPermissions().catch(() => {});
  }, USER_PERMISSION_REFRESH_INTERVAL_MS);
}

function prepareInitialShell() {
    applyVideoToolsPageLayoutMode();
    restoreVideoToolsReturnSearchState();
    let themePreference = 'dark';
    try { themePreference = readThemeCookie() || localStorage.getItem(LOCAL_THEME) || 'dark'; } catch (_error) {}
    applyThemePreference(themePreference);
    currentLang = currentLang === 'tr' ? 'tr' : 'en';
    if (languageSelect) languageSelect.value = currentLang;
    applyStaticI18n();
    loadPanelPrefs();
    loadPanelVisibilityPrefs();
    if (!isVideoToolsPageMode && /^[01]{3}$/.test(requestedRestorePanels)) {
      panelVisibility.panelIngest = requestedRestorePanels[0] === '1';
      panelVisibility.panelAssets = requestedRestorePanels[1] === '1';
      panelVisibility.panelDetail = requestedRestorePanels[2] === '1';
      if (!panelVisibility.panelIngest && !panelVisibility.panelAssets && !panelVisibility.panelDetail) {
        panelVisibility.panelAssets = true;
      }
      savePanelVisibilityPrefs();
    }
    if (isVideoToolsPageMode) {
      panelVisibility.panelIngest = false;
      panelVisibility.panelAssets = false;
      panelVisibility.panelDetail = true;
    }
    applyPanelLayout();
    initPanelSplitters();
    updateClearSearchButtonState();
}

async function loadCurrentUserAndStartRefresh() {
    await loadCurrentUser();
    startCurrentUserPermissionRefresh();
}

async function openInitialView(workflow) {
    applyAssetViewModeUI();
    if (isVideoToolsPageMode) {
      const targetId = requestedVideoToolsAssetId
        || String(currentAssets.find((item) => isAudioToolsPageMode ? isAudio(item) : isVideo(item))?.id || '').trim();
      if (targetId) {
        await openAsset(targetId, workflow, { startAtSeconds: requestedVideoToolsStartSec });
      } else {
        assetDetail.innerHTML = `<div class="empty">${escapeHtml(t('no_assets'))}</div>`;
      }
    } else if (requestedOpenAssetId) {
      await openAsset(requestedOpenAssetId, workflow, { startAtSeconds: requestedOpenStartSec });
      const clean = new URL(window.location.href);
      clean.searchParams.delete('openAsset');
      clean.searchParams.delete('openTc');
      clean.searchParams.delete('restorePanels');
      window.history.replaceState({}, '', clean.toString());
    } else if (requestedRestorePanels) {
      const clean = new URL(window.location.href);
      clean.searchParams.delete('restorePanels');
      window.history.replaceState({}, '', clean.toString());
    }
}

const bootstrapModule = window.createMainBootstrapModule({
  loadI18nFile,
  loadUiSettings,
  prepareShell: prepareInitialShell,
  loadCurrentUser: loadCurrentUserAndStartRefresh,
  loadWorkflow,
  loadAssets,
  openInitialView
});

(async () => {
  try {
    await bootstrapModule.run();
  } catch (error) {
    alert(error.message);
  }
})();
