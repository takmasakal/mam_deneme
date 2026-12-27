(function mainIntegrations(global) {
  'use strict';

  const brandButton = document.getElementById('appBrandButton');
  const languageSelect = document.getElementById('languageSelect');
  const uploadTypeSelect = document.querySelector('#ingestForm select[name="type"]');
  const navPane = document.getElementById('integrationNavPane');
  const sourceCards = document.getElementById('integrationSourceCards');
  const resultsPane = document.getElementById('integrationResultsPane');
  const resultsTitle = document.getElementById('integrationResultsTitle');
  const resultsSubtitle = document.getElementById('integrationResultsSubtitle');
  const resultsBody = document.getElementById('integrationResultsBody');
  const detailsPane = document.getElementById('integrationDetailsPane');
  const detailsTitle = document.getElementById('integrationDetailsTitle');
  const detailsSubtitle = document.getElementById('integrationDetailsSubtitle');
  const detailsBody = document.getElementById('integrationDetailsBody');
  if (!brandButton || !navPane || !sourceCards || !resultsPane || !resultsBody || !detailsPane || !detailsBody) return;
  const legacyWorkspace = global.createLegacyTarsys4Workspace?.({ languageSelect, resultsBody, detailsBody });

  const copy = {
    en: {
      connections: 'Connections', chooseConnection: 'Select an available connection.', sasContext: 'SAS preview selected · MetMAM search and upload tools remain available below.', radioContext: 'e-Radyo preview selected · MetMAM search and upload tools remain available below.', preview: 'Preview', connected: 'Connected',
      sasDescription: 'SAS catalog', radioDescription: 'Radio programmes · Audio only', allTypes: 'Video · Audio · Document · Photo · Other', audioOnly: 'Audio only',
      openSas: 'Open SAS catalog', openRadio: 'Browse radio programmes',
      sasTitle: 'SAS catalog', radioTitle: 'Radio programmes', sasResultsSubtitle: 'Media records available to your account', radioResultsSubtitle: 'Audio programmes available to your account',
      sasEmptyTitle: 'SAS records will appear here', sasEmptyText: 'When SAS data is connected, matching values will populate the existing MetMAM asset fields. Any extra fields without a match will remain blank.',
      radioEmptyTitle: 'Radio programmes will appear here', radioEmptyText: 'This list is limited to radio programmes and audio assets. No programme data is available in the preview yet.',
      detailsTitle: 'Asset details', detailsSubtitle: 'Select a record from the middle column.', detailsEmptyTitle: 'No record selected', detailsEmptyText: 'Choose an available record to see its details here.',
      previewNotice: 'Preview mode · No external service is being contacted.', loading: 'Loading connections…', unavailable: 'No connections are available for your account.',
      loadError: 'Connections could not be loaded.', refresh: 'Refresh', closeConnections: 'Return to MetMAM', openConnections: 'Open connections'
    },
    tr: {
      connections: 'Bağlantılar', chooseConnection: 'Kullanılabilir bir bağlantı seçin.', sasContext: 'SAS önizlemesi seçili · MetMAM arama ve yükleme alanları aşağıda kullanılabilir.', radioContext: 'e-Radyo önizlemesi seçili · MetMAM arama ve yükleme alanları aşağıda kullanılabilir.', preview: 'Önizleme', connected: 'Bağlı',
      sasDescription: 'SAS kataloğu', radioDescription: 'Radyo programları · Yalnızca ses', allTypes: 'Video · Ses · Doküman · Fotoğraf · Diğer', audioOnly: 'Yalnızca ses',
      openSas: 'SAS kataloğunu aç', openRadio: 'Radyo programlarını görüntüle',
      sasTitle: 'SAS kataloğu', radioTitle: 'Radyo programları', sasResultsSubtitle: 'Hesabınızda kullanılabilen medya kayıtları', radioResultsSubtitle: 'Hesabınızda kullanılabilen ses programları',
      sasEmptyTitle: 'SAS kayıtları burada görünecek', sasEmptyText: 'SAS verileri bağlandığında eşleşen değerler mevcut MetMAM varlık alanlarına yerleşecek. Eşleşmeyen ek alanlar boş kalacak.',
      radioEmptyTitle: 'Radyo programları burada görünecek', radioEmptyText: 'Bu liste yalnızca radyo programları ve ses varlıklarını kapsar. Önizlemede henüz program verisi yok.',
      detailsTitle: 'Varlık ayrıntıları', detailsSubtitle: 'Orta sütundan bir kayıt seçin.', detailsEmptyTitle: 'Kayıt seçilmedi', detailsEmptyText: 'Ayrıntılarını görmek için kullanılabilir bir kayıt seçin.',
      previewNotice: 'Önizleme modu · Dış servise bağlantı kurulmaz.', loading: 'Bağlantılar yükleniyor…', unavailable: 'Hesabınız için kullanılabilir bağlantı yok.',
      loadError: 'Bağlantılar yüklenemedi.', refresh: 'Yenile', closeConnections: 'MetMAM’a dön', openConnections: 'Bağlantıları aç'
    }
  };

  let integrations = [];
  let selectedId = '';
  let workspaceOpen = false;
  let selectorVisible = false;
  let loading = false;
  let loadFailed = false;
  let previousUploadType = null;
  const defaultBrandMarkup = brandButton.innerHTML;
  const lang = () => languageSelect?.value === 'tr' ? 'tr' : 'en';
  const t = (key) => copy[lang()][key] || key;
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  const kindOf = (item) => {
    if (item.type === 'tedial-legacy-tarsys4') return 'legacy';
    const identity = `${item.type || ''} ${item.name || ''} ${item.displayName || ''}`.toLowerCase();
    if (/\bsas\b|belgelik/.test(identity)) return 'sas';
    if (/e-radyo|e-radio|radio|radyo|midas/.test(identity)) return 'radio';
    return 'generic';
  };
  const labelOf = (item) => kindOf(item) === 'sas' ? 'SAS' : kindOf(item) === 'radio' ? 'e-Radyo' : (item.displayName || item.name || item.type || 'Connection');
  const sortIntegrations = (items) => [...items].sort((a, b) => {
    const order = { sas: 0, radio: 1, generic: 2 };
    return (order[kindOf(a)] ?? 2) - (order[kindOf(b)] ?? 2) || labelOf(a).localeCompare(labelOf(b));
  });
  const iconOf = (kind) => kind === 'radio'
    ? '<svg viewBox="0 0 24 24"><path d="M12 5v14M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.5 5.5a9 9 0 0 0 0 13M18.5 5.5a9 9 0 0 1 0 13"/></svg>'
    : kind === 'sas' ? 'S' : 'M';

  function selectedIntegration() {
    return integrations.find((item) => String(item.id || `${kindOf(item)}-${labelOf(item)}`) === selectedId) || null;
  }

  function syncUploadType() {
    if (!uploadTypeSelect) return;
    const radioSelected = workspaceOpen && kindOf(selectedIntegration() || {}) === 'radio';
    const audioOption = Array.from(uploadTypeSelect.options).find((option) => String(option.value).toLowerCase() === 'audio');

    if (radioSelected) {
      if (previousUploadType === null) {
        previousUploadType = {
          value: uploadTypeSelect.value,
          optionStates: new Map(Array.from(uploadTypeSelect.options, (option) => [option, { hidden: option.hidden, disabled: option.disabled }]))
        };
      }
      Array.from(uploadTypeSelect.options).forEach((option) => {
        const isAudio = String(option.value).toLowerCase() === 'audio';
        option.hidden = !isAudio;
        option.disabled = !isAudio;
      });
      if (audioOption && uploadTypeSelect.value !== audioOption.value) {
        uploadTypeSelect.value = audioOption.value;
        uploadTypeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    if (previousUploadType !== null) {
      previousUploadType.optionStates.forEach((state, option) => {
        if (option.parentElement === uploadTypeSelect) {
          option.hidden = state.hidden;
          option.disabled = state.disabled;
        }
      });
      const restoreOption = Array.from(uploadTypeSelect.options).find((option) => option.value === previousUploadType.value);
      if (restoreOption) uploadTypeSelect.value = restoreOption.value;
      uploadTypeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      previousUploadType = null;
    }
  }

  function updateBrand() {
    const selected = workspaceOpen ? selectedIntegration() : null;
    const label = workspaceOpen ? `${t('closeConnections')}${selected ? ` — ${labelOf(selected)}` : ''}` : t('openConnections');
    brandButton.disabled = integrations.length === 0 && !loadFailed;
    brandButton.setAttribute('aria-label', `${label} — MetMAM`);
    brandButton.setAttribute('aria-expanded', String(workspaceOpen));
    brandButton.title = label;
    brandButton.innerHTML = selected ? escapeHtml(labelOf(selected)) : defaultBrandMarkup;
    brandButton.classList.toggle('is-integration-brand', Boolean(selected));
  }

  async function fetchConnections() {
    const response = await fetch('/api/integrations', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const payload = await response.json().catch(() => []);
    if (!response.ok) throw new Error(payload?.error || t('loadError'));
    integrations = sortIntegrations(Array.isArray(payload) ? payload : []);
    loadFailed = false;
    updateBrand();
    return integrations;
  }

  function renderSources() {
    if (loading) {
      sourceCards.innerHTML = `<div class="integration-column-state" role="status"><span class="integration-spinner" aria-hidden="true"></span>${escapeHtml(t('loading'))}</div>`;
      return;
    }
    if (loadFailed || !integrations.length) {
      sourceCards.innerHTML = `<div class="integration-column-state" role="status">${escapeHtml(loadFailed ? t('loadError') : t('unavailable'))}</div>`;
      return;
    }
    sourceCards.innerHTML = integrations.map((item) => {
      const kind = kindOf(item);
      const id = String(item.id || `${kind}-${labelOf(item)}`);
      const active = id === selectedId;
      const scope = kind === 'legacy' ? 'All · Video · Audio · Image' : kind === 'radio' ? t('audioOnly') : t('allTypes');
      const description = kind === 'sas' ? t('sasDescription') : kind === 'radio' ? t('radioDescription') : labelOf(item);
      const action = kind === 'sas' ? t('openSas') : kind === 'radio' ? t('openRadio') : labelOf(item);
      const status = item.type === 'tedial-legacy-tarsys4'
        ? (lang() === 'tr' ? 'Kullanıcı hesabı ile erişim' : 'Personal account access')
        : item.previewMode ? t('preview') : t('connected');
      return `<button class="integration-source-card ${active ? 'is-selected' : ''}" type="button" data-source-id="${escapeHtml(id)}" aria-pressed="${active}">
        <span class="integration-source-icon" aria-hidden="true">${iconOf(kind)}</span>
        <span class="integration-source-content"><strong>${escapeHtml(labelOf(item))}</strong><span class="integration-source-description">${escapeHtml(description)}</span><span class="integration-source-scope">${escapeHtml(scope)}</span></span>
        <span class="integration-source-status ${kind === 'legacy' || item.previewMode ? 'is-preview' : 'is-connected'}"><i aria-hidden="true"></i>${escapeHtml(status)}</span>
        <span class="integration-source-action">${escapeHtml(action)} <span aria-hidden="true">→</span></span>
      </button>`;
    }).join('');
  }

  function renderResults() {
    const item = selectedIntegration();
    if (!item) {
      resultsTitle.textContent = t('connections');
      resultsSubtitle.textContent = t('chooseConnection');
      resultsSubtitle.hidden = false;
      resultsBody.innerHTML = `<div class="integration-column-state"><span class="integration-column-icon" aria-hidden="true">↖</span><h3>${escapeHtml(t('chooseConnection'))}</h3></div>`;
      return;
    }
    const kind = kindOf(item);
    if (kind === 'legacy') {
      resultsTitle.textContent = labelOf(item);
      resultsSubtitle.textContent = '';
      resultsSubtitle.hidden = true;
      legacyWorkspace?.renderResults();
      return;
    }
    const radio = kind === 'radio';
    resultsTitle.textContent = radio ? t('radioTitle') : kind === 'sas' ? t('sasTitle') : labelOf(item);
    resultsSubtitle.textContent = radio ? t('radioResultsSubtitle') : t('sasResultsSubtitle');
    resultsSubtitle.hidden = false;
    const title = radio ? t('radioEmptyTitle') : t('sasEmptyTitle');
    const description = radio ? t('radioEmptyText') : t('sasEmptyText');
    resultsBody.innerHTML = `<div class="integration-results-toolbar"><span class="integration-result-type">${escapeHtml(radio ? t('audioOnly') : t('allTypes'))}</span><button type="button" class="integration-refresh-btn" data-refresh-connections>${escapeHtml(t('refresh'))}</button></div>
      <div class="integration-record-empty"><span class="integration-record-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><path d="M8 9h8M8 12h8M8 15h5"/></svg></span><h3>${escapeHtml(title)}</h3><p>${escapeHtml(description)}</p></div>`;
  }

  function renderDetails() {
    const item = selectedIntegration();
    detailsTitle.textContent = t('detailsTitle');
    if (kindOf(item || {}) === 'legacy') {
      detailsSubtitle.textContent = '';
      detailsSubtitle.hidden = true;
      legacyWorkspace?.renderDetails();
      return;
    }
    detailsSubtitle.hidden = false;
    detailsSubtitle.textContent = t('detailsSubtitle');
    const itemName = item ? labelOf(item) : '';
    detailsBody.innerHTML = `<div class="integration-detail-empty"><span class="integration-detail-mark" aria-hidden="true">${item ? iconOf(kindOf(item)) : '·'}</span><h3>${escapeHtml(t('detailsEmptyTitle'))}</h3><p>${escapeHtml(item ? `${itemName} · ${t('detailsEmptyText')}` : t('detailsEmptyText'))}</p></div>`;
  }

  function render() {
    legacyWorkspace?.sync(workspaceOpen ? selectedIntegration() : null);
    updateBrand();
    syncUploadType();
    navPane.setAttribute('aria-label', t('connections'));
    document.body.classList.toggle('integration-source-selected', workspaceOpen && Boolean(selectedId) && !selectorVisible);
    navPane.hidden = !workspaceOpen || !selectorVisible;
    resultsPane.hidden = !workspaceOpen;
    detailsPane.hidden = !workspaceOpen;
    renderSources();
    renderResults();
    renderDetails();
  }

  function setWorkspaceOpen(next) {
    workspaceOpen = Boolean(next) && integrations.length > 0;
    if (!workspaceOpen) selectorVisible = false;
    else if (!selectedId) selectorVisible = true;
    document.body.classList.toggle('integration-workspace-mode', workspaceOpen);
    document.body.classList.toggle('integration-source-selected', workspaceOpen && Boolean(selectedId) && !selectorVisible);
    navPane.hidden = !workspaceOpen || !selectorVisible;
    resultsPane.hidden = !workspaceOpen;
    detailsPane.hidden = !workspaceOpen;
    render();
  }

  brandButton.addEventListener('click', () => {
    if (!workspaceOpen) {
      selectorVisible = true;
      setWorkspaceOpen(true);
      return;
    }
    setWorkspaceOpen(false);
  });
  sourceCards.addEventListener('click', (event) => {
    const button = event.target.closest('[data-source-id]');
    if (!button) return;
    selectedId = button.dataset.sourceId;
    selectorVisible = false;
    render();
  });
  resultsBody.addEventListener('click', async (event) => {
    const refreshButton = event.target.closest('[data-refresh-connections]');
    if (!refreshButton) return;
    refreshButton.disabled = true;
    loading = true;
    renderSources();
    try { await fetchConnections(); }
    catch (_error) { loadFailed = true; integrations = []; workspaceOpen = false; selectorVisible = false; document.body.classList.remove('integration-workspace-mode', 'integration-source-selected'); }
    loading = false;
    if (integrations.length && !integrations.some((item) => String(item.id || `${kindOf(item)}-${labelOf(item)}`) === selectedId)) selectedId = '';
    setWorkspaceOpen(workspaceOpen);
  });
  languageSelect?.addEventListener('change', () => { if (workspaceOpen) render(); else updateBrand(); });

  fetchConnections().then(() => { if (workspaceOpen) render(); }).catch(() => {
    loadFailed = true;
    updateBrand();
  });
})(window);
