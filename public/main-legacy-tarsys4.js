(function legacyWorkspace(global) {
  'use strict';
  global.createLegacyTarsys4Workspace = function createLegacyTarsys4Workspace({ languageSelect, resultsBody, detailsBody }) {
    const form = document.getElementById('searchForm');
    const query = form?.querySelector('[name="q"]');
    if (!form || !query) return null;
    const words = {
      tr: {
        all: 'Tümü', video: 'Video', audio: 'Ses', image: 'Görsel', media: 'Varlık türü', pageSize: 'Sayfa başına',
        start: 'Birinci kolondaki sorgu kutusundan Tarsys4 araması yapın.', empty: 'Eşleşen kayıt bulunamadı.',
        loading: 'Tarsys4 aranıyor…', previous: 'Önceki', next: 'Sonraki', page: 'Sayfa', total: 'Toplam',
        previousPage: 'Önceki sayfa', nextPage: 'Sonraki sayfa', currentPage: 'Geçerli sayfa',
        choose: 'Ayrıntılarını görmek için orta kolondan bir kayıt seçin.', account: 'Tedial hesabım', username: 'Kullanıcı adı',
        password: 'Parola', save: 'Hesabımı kaydet', saved: 'Hesabınız kaydedildi. Şimdi arama yapabilirsiniz.', renew: 'Oturumu yeniden aç', authenticated: 'Tedial oturumu açıldı. Yeniden arama yapabilirsiniz.',
        hint: 'Arama şu aşamada harf, rakam ve boşluk kabul eder. Sonuçlar salt okunurdur.',
        noPreview: 'Bu kayıt için doğrulanmış MP4 önizleme bulunmuyor.',
        audioNoPreview: 'Ses önizlemesi mevcut değil.', audioPreviewError: 'Ses önizlemesi yüklenemedi.',
        mediaError: 'Önizleme yüklenemedi. Kaydı yeniden arayın; sorun sürerse bağlantı ayarlarını kontrol edin.',
        omitted: 'Tür yetkisi veya tanınmayan format nedeniyle bu sayfada gösterilmeyen kayıtlar var.',
        fullscreen: 'Tam ekran', jumpTc: 'Zaman koduna git',
        metadata: 'Metadata', readOnly: 'Salt okunur', asset: 'Varlık', source: 'Kaynak',
        peopleEmpty: 'Bu kayıtta kişi ve görev bilgisi bulunmuyor.',
        title: 'Başlık', role: 'Görev', people: 'Kişiler / görevler', program_original_name: 'Program orijinal adı', program_name: 'Program yayın adı',
        asset_id: 'Varlık kimliği', sequence_id: 'Sekans kimliği', media_id: 'Medya kimliği', synopsis: 'Özet', keywords: 'Anahtar kelimeler',
        duration_raw: 'Süre (ham değer)', event_start_date_raw: 'Olay başlangıç tarihi (ham değer)',
        ingest_date_raw: 'Arşive giriş tarihi (ham değer)', storage_id: 'Arşiv no', project_number: 'Proje no',
        image_name: 'Görsel adı', document_name: 'Belge adı', media_formats: 'Medya formatları', mime_types: 'Dosya türleri',
        legacy_credentials_required: 'Önce kendi Tedial kullanıcı adınızı ve parolanızı kaydedin.',
        legacy_login_failed: 'Tedial oturumu açılamadı. Hesap bilgilerinizi ve bağlantıyı kontrol edin.',
        legacy_forbidden: 'Bu bağlantıya veya varlık türüne erişim izniniz yok.',
        legacy_invalid_search: 'Sorguda harf, rakam, boşluk ve kısa çizgi kullanabilirsiniz; boş sorgu gönderilemez.',
        legacy_search_not_configured: 'Yönetim → Entegrasyonlar alanında GSEService arama adresini girin.',
        legacy_search_failed: 'Tedial araması tamamlanamadı. Lütfen tekrar deneyin.',
        legacy_search_transport_failed: 'Tedial arama servisiyle bağlantı tamamlanamadı. Lütfen tekrar deneyin.',
        legacy_search_http_failed: 'Tedial arama servisi HTTP hatası döndürdü. Arama adresini kontrol edin.',
        legacy_search_response_invalid: 'Tedial arama yanıtı beklenen yapıda değil. Bağlantı ayarlarını kontrol edin.',
        legacy_search_soap_fault: 'Tedial arama isteğini reddetti (SOAP hatası). Tedial hesabını ve arşiv erişimini kontrol edin.',
        legacy_credentials_save_failed: 'Hesap kaydedilemedi. Kullanıcı adı, parola ve sunucu ayarlarını kontrol edin.',
        legacy_request_failed: 'İstek tamamlanamadı. Bağlantınızı ve yetkilerinizi kontrol edin.'
      },
      en: {
        all: 'All', video: 'Video', audio: 'Audio', image: 'Image', media: 'Asset type', pageSize: 'Per page',
        start: 'Search Tarsys4 using the query box in the first column.', empty: 'No matching records.',
        loading: 'Searching Tarsys4…', previous: 'Previous', next: 'Next', page: 'Page', total: 'Total',
        previousPage: 'Previous page', nextPage: 'Next page', currentPage: 'Current page',
        choose: 'Select a record in the middle column to see its details.', account: 'My Tedial account', username: 'Username',
        password: 'Password', save: 'Save my account', saved: 'Your account was saved. You can now search.', renew: 'Sign in again', authenticated: 'Tedial session opened. You can search again.',
        hint: 'Search currently accepts letters, numbers and spaces. Results are read only.',
        noPreview: 'No verified MP4 preview is available for this record.',
        audioNoPreview: 'Audio preview is not available.', audioPreviewError: 'Audio preview could not be loaded.',
        mediaError: 'Preview could not be loaded. Search again; if the problem continues, check the connection settings.',
        omitted: 'Some records on this page are hidden due to type permissions or unrecognized formats.',
        fullscreen: 'Fullscreen', jumpTc: 'Go to timecode',
        metadata: 'Metadata', readOnly: 'Read only', asset: 'Asset', source: 'Source',
        peopleEmpty: 'No people or role information is available for this record.',
        title: 'Title', role: 'Role', people: 'People / roles', program_original_name: 'Original programme name', program_name: 'Broadcast programme name',
        asset_id: 'Asset ID', sequence_id: 'Sequence ID', media_id: 'Media ID', synopsis: 'Summary', keywords: 'Keywords',
        duration_raw: 'Duration (raw)', event_start_date_raw: 'Event start date (raw)', ingest_date_raw: 'Ingest date (raw)',
        storage_id: 'Archive number', project_number: 'Project number', image_name: 'Image name', document_name: 'Document name',
        media_formats: 'Media formats', mime_types: 'File types',
        legacy_credentials_required: 'Save your own Tedial username and password first.',
        legacy_login_failed: 'Tedial login failed. Check your account and connection.',
        legacy_forbidden: 'You do not have access to this connection or asset type.',
        legacy_invalid_search: 'Use letters, numbers, spaces and hyphens. The query cannot be empty.',
        legacy_search_not_configured: 'Set the GSEService search URL in Administration → Integrations.',
        legacy_search_failed: 'Tedial search failed. Please retry.',
        legacy_search_transport_failed: 'The connection to the Tedial search service failed. Please retry.',
        legacy_search_http_failed: 'The Tedial search service returned an HTTP error. Check the search URL.',
        legacy_search_response_invalid: 'The Tedial search response has an unexpected structure. Check connection settings.',
        legacy_search_soap_fault: 'Tedial rejected the search request (SOAP fault). Check the Tedial account and archive access.',
        legacy_credentials_save_failed: 'Account could not be saved. Check the username, password and server settings.',
        legacy_request_failed: 'Request failed. Check your connection and permissions.'
      }
    };
    const t = (key) => words[languageSelect?.value === 'tr' ? 'tr' : 'en'][key] || words.en.legacy_request_failed;
    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const cards = global.createMainAssetCardRenderer({ escapeHtml: esc });
    const viewer = global.createReadOnlyMediaViewer({ t });
    let mediaCleanup = () => {};
    const audioFormats = new Set(['18', '41', '67', '99', '178', '186', '188', '190', '213']);
    const typeOf = (asset) => asset.mime_types.some((mime) => mime.toLowerCase().startsWith('video/')) || asset.video_preview_available ? 'video'
      : asset.mime_types.some((mime) => mime.toLowerCase().startsWith('audio/'))
        || asset.media_formats.some((format) => audioFormats.has(String(format).trim())) ? 'audio'
        : asset.mime_types.some((mime) => mime.toLowerCase().startsWith('image/')) ? 'image' : 'asset';
    function highlight(value) {
      const raw = String(value ?? '');
      const terms = lastQuery.trim().replace(/["“”]/g, '').split(/\s+/u).filter(Boolean).sort((a, b) => b.length - a.length);
      if (!terms.length) return esc(raw);
      const fold = (text) => String(text).toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}+/gu, '');
      const chars = Array.from(raw);
      let folded = '';
      const offsets = [];
      chars.forEach((char, index) => {
        const normalized = fold(char);
        for (const part of normalized) { folded += part; offsets.push(index); }
      });
      const ranges = [];
      for (const term of terms.map(fold).filter(Boolean)) {
        let from = 0;
        while (from < folded.length) {
          const at = folded.indexOf(term, from);
          if (at < 0) break;
          const range = [offsets[at], offsets[at + term.length - 1] + 1];
          if (!ranges.some(([start, end]) => range[0] < end && range[1] > start)) ranges.push(range);
          from = at + term.length;
        }
      }
      ranges.sort((a, b) => a[0] - b[0]);
      let html = '';
      let offset = 0;
      for (const [start, end] of ranges) {
        html += esc(chars.slice(offset, start).join('')) + `<mark class="search-hit">${esc(chars.slice(start, end).join(''))}</mark>`;
        offset = end;
      }
      return ranges.length ? html + esc(chars.slice(offset).join('')) : esc(raw);
    }
    let active = null;
    let assets = [];
    let pagination = null;
    let selected = '';
    let media = 'all';
    let pageSize = 20;
    let lastQuery = '';
    let busy = false;
    let searched = false;
    let error = '';
    let omittedCount = 0;
    let request = null;
    let generation = 0;
    let view = 'list';
    let localForm = null;
    const clearButton = document.getElementById('clearSearchBtn');
    const tools = document.createElement('div');
    tools.id = 'legacySearchTools';
    tools.hidden = true;
    form.insertBefore(tools, form.querySelector('.search-actions-row'));

    function renderTools() {
      // Do not retain password drafts when the source or language changes.
      const filters = active.searchFilters || ['all', 'video', 'audio', 'image'];
      if (!filters.includes(media)) media = 'all';
      tools.innerHTML = `<div class="legacy-filter-grid">
          <label>${esc(t('media'))}<select data-legacy-media>${filters.map((key) =>
            `<option value="${key}" ${key === media ? 'selected' : ''}>${esc(t(key))}</option>`).join('')}</select></label>
          <label>${esc(t('pageSize'))}<select data-legacy-size>${[20, 50, 100].map((size) => `<option ${size === pageSize ? 'selected' : ''}>${size}</option>`).join('')}</select></label>
        </div>
        <p class="legacy-search-note">${esc(t('hint'))}</p>
        <details class="legacy-account-card"><summary><span>${esc(t('account'))}</span><span class="legacy-account-chevron" aria-hidden="true">⌄</span></summary>
          <div class="legacy-account-fields">
            <label>${esc(t('username'))}<input data-legacy-username autocomplete="username" maxlength="256"></label>
            <label>${esc(t('password'))}<input data-legacy-password type="password" autocomplete="current-password" maxlength="4096"></label>
            <div class="legacy-account-actions"><button type="button" data-legacy-save>${esc(t('save'))}</button><button type="button" data-legacy-renew>${esc(t('renew'))}</button></div>
            <p data-legacy-account-status role="status" aria-live="polite"></p>
          </div>
        </details>`;
    }
    function renderResults(preserveScrollTop = null) {
      if (!active) return;
      const status = busy ? 'loading' : error || (!searched ? 'start' : !assets.length ? 'empty' : '');
      const viewControls = `<div class="asset-view-switch" role="group">
        <button type="button" class="asset-view-btn asset-view-btn-thumb ${view === 'grid' ? 'active' : ''}" data-legacy-view="grid" aria-pressed="${view === 'grid'}" title="${languageSelect?.value === 'tr' ? 'Küçük resimler' : 'Thumbnails'}" aria-label="${languageSelect?.value === 'tr' ? 'Küçük resimler' : 'Thumbnails'}"></button>
        <button type="button" class="asset-view-btn asset-view-btn-list ${view === 'list' ? 'active' : ''}" data-legacy-view="list" aria-pressed="${view === 'list'}" title="${languageSelect?.value === 'tr' ? 'Liste' : 'List'}" aria-label="${languageSelect?.value === 'tr' ? 'Liste' : 'List'}"></button></div>`;
      const toolbar = (count = '') => `<div class="integration-results-toolbar legacy-results-toolbar"><div class="legacy-results-title-count"><h2 class="legacy-results-title">Tarsys4</h2>${count}</div>${viewControls}</div>`;
      resultsBody.innerHTML = status ? `${toolbar()}<div class="legacy-result-state ${status === 'loading' ? 'is-loading' : ''}" role="${error ? 'alert' : 'status'}">
          <span class="legacy-result-state-icon" aria-hidden="true">${status === 'loading' ? '<span class="integration-spinner"></span>' : status === 'empty' ? '⌕' : '⌕'}</span>
          <h3>${esc(t(status))}</h3>
        </div>` :
        `${toolbar(`<span class="asset-meta legacy-results-count">${esc(t('total'))}: ${esc(String(pagination.total))}</span>`)}
        <div class="asset-grid legacy-results-grid ${view === 'list' ? 'list-view' : ''}">${assets.map((asset) => cards.renderReadOnly({
          ref: asset.ref, title: asset.title, titleHtml: highlight(asset.title), selected: selected === asset.ref, thumbnailUrl: asset.thumbnailUrl,
          typeLabel: t(typeOf(asset)), typeIcon: ({ video: '🎬', audio: '♫', image: '▧' })[typeOf(asset)] || '◈',
          sourceLabel: active.displayName || active.name || 'Tarsys4',
          metadata: [{ label: t('storage_id'), value: asset.storage_id }, { label: t('duration_raw'), value: asset.duration_raw }],
          tags: asset.keywords ? asset.keywords.split(/[;,\n]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 4) : []
        })).join('')}</div>`;
      if (pagination && !busy && !error) {
        const totalPages = Math.max(1, pagination.totalPages);
        const currentPage = pagination.page + 1;
        resultsBody.insertAdjacentHTML('beforeend', `${omittedCount ? `<p role="status">${esc(t('omitted'))}</p>` : ''}
          <div class="asset-list-pager" data-legacy-pager="1">
            <div class="asset-list-pager-range">${esc(String(pagination.firstRecord || 0))}-${esc(String(pagination.lastRecord || 0))} / ${esc(String(pagination.total))}</div>
            <label class="asset-list-page-size"><span>${esc(t('pageSize'))}</span><select class="asset-list-page-size-select" data-legacy-page-size aria-label="${esc(t('pageSize'))}">
              ${[20, 50, 100].map((size) => `<option value="${size}" ${size === pageSize ? 'selected' : ''}>${size}</option>`).join('')}
            </select></label>
            <div class="asset-list-page-actions">
              <button type="button" class="asset-list-page-btn" data-legacy-page="${pagination.page - 1}" ${pagination.page <= 0 ? 'disabled' : ''} aria-label="${esc(t('previousPage'))}">&lt;</button>
              <label class="asset-list-page-current"><input type="text" inputmode="numeric" pattern="[0-9]*" class="asset-list-page-input" data-legacy-page-input value="${currentPage}" aria-label="${esc(t('currentPage'))}" /><span>/ ${totalPages}</span></label>
              <button type="button" class="asset-list-page-btn" data-legacy-page="${pagination.page + 1}" ${pagination.page + 1 >= pagination.totalPages ? 'disabled' : ''} aria-label="${esc(t('nextPage'))}">&gt;</button>
            </div>
          </div>`);
      }
      if (preserveScrollTop !== null) {
        const grid = resultsBody.querySelector('.legacy-results-grid');
        if (grid) grid.scrollTop = preserveScrollTop;
      }
    }
    function renderDetails() {
      if (!active) return;
      mediaCleanup(); mediaCleanup = () => {};
      const asset = assets.find((item) => item.ref === selected);
      if (!asset) { detailsBody.innerHTML = `<div class="integration-detail-empty">${esc(t('choose'))}</div>`; return; }
      const fields = ['title', 'program_original_name', 'program_name', 'synopsis', 'keywords', 'asset_id', 'sequence_id', 'media_id',
        'storage_id', 'project_number', 'duration_raw', 'event_start_date_raw', 'ingest_date_raw', 'image_name', 'document_name', 'media_formats', 'mime_types'];
      const previewAvailable = Boolean(asset.previewUrl || asset.audioPreviewUrl);
      const unavailableMessage = typeOf(asset) === 'audio' ? t('audioNoPreview') : t('noPreview');
      detailsBody.innerHTML = `<div class="detail-video-layout legacy-asset-detail${asset.previewUrl ? ' video-detail-mode' : ''}">
        <div class="detail-video-fixed">${previewAvailable ? viewer.render(asset) :
        `<div class="viewer-shell"><div class="viewer-head"><h4 class="viewer-asset-name">${esc(asset.title)}</h4></div>${asset.thumbnailUrl ? `<img class="asset-viewer legacy-detail-thumbnail" src="${esc(asset.thumbnailUrl)}" alt="${esc(asset.title)}">` : ''}<p class="asset-meta">${esc(unavailableMessage)}</p></div>`}</div>
        <div class="detail-video-meta"><h3>${highlight(asset.title)}</h3><p>${highlight(asset.synopsis || '—')}</p>
        <div class="legacy-detail-context"><span>${esc(active.displayName || active.name || 'Tarsys4')}</span><span>${esc(t(typeOf(asset)))}</span><span>${esc(t('readOnly'))}</span></div>
        <section class="inline-grid legacy-people-tasks"><h4>${esc(t('people'))} (${asset.people_count || 0})</h4>${asset.people_tasks?.length
          ? `<div class="metadata-fieldset">${asset.people_tasks.map((person) => `<label>${highlight(person.name || person.role)}<div class="legacy-highlight-value">${highlight([person.name, person.role, person.suffix].filter(Boolean).join(' · '))}</div></label>`).join('')}</div>`
          : `<p class="asset-meta">${esc(t('peopleEmpty'))}</p>`}</section>
        <section class="inline-grid"><h4>${esc(t('metadata'))}</h4><div class="metadata-fieldset">
        ${fields.filter((field) => field !== 'keywords').map((field) => { const value = Array.isArray(asset[field]) ? asset[field].join(' · ') : asset[field] || '';
          return `<label data-legacy-field="${field}">${esc(t(field))}<div class="legacy-highlight-value">${highlight(value || '—')}</div></label>`; }).join('')}</div></section>
        ${asset.keywords ? `<section class="inline-grid legacy-keywords-section"><details><summary>${esc(t('keywords'))}<span>${asset.keywords.split(/[;,\n]/).filter((tag) => tag.trim()).length}</span></summary><div class="legacy-keywords-value" data-legacy-field="keywords">${highlight(asset.keywords)}</div></details></section>` : ''}</div></div>`;
      mediaCleanup = viewer.mount(detailsBody, asset);
      if (lastQuery.trim()) {
        detailsBody.querySelector?.('.legacy-asset-detail mark.search-hit')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      }
    }
    async function search(page = 0) {
      if (!active) return;
      request?.abort();
      const ticket = ++generation;
      request = new AbortController();
      const id = active.id;
      if (page === 0) lastQuery = query.value.trim();
      assets = []; selected = ''; pagination = null; error = ''; searched = true; busy = true;
      renderResults(); renderDetails();
      try {
        const params = new URLSearchParams({ q: lastQuery, media, page, pageSize });
        const response = await fetch(`/api/integrations/${encodeURIComponent(id)}/search?${params}`, {
          credentials: 'same-origin', cache: 'no-store', signal: request.signal
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'legacy_request_failed');
        if (ticket !== generation) return;
        assets = payload.assets; pagination = payload.pagination; omittedCount = payload.omittedCount;
      } catch (reason) {
        if (ticket !== generation || reason.name === 'AbortError') return;
        error = Object.hasOwn(words.en, reason.message) ? reason.message : 'legacy_request_failed';
        if (error === 'legacy_credentials_required') tools.querySelector('details').open = true;
      } finally {
        if (ticket === generation && active) { busy = false; renderResults(); renderDetails(); }
      }
    }
    form.addEventListener('submit', (event) => {
      if (!active) return;
      event.preventDefault(); event.stopImmediatePropagation(); search();
    }, true);
    // The local suggestion module also handles Enter. Capture its events while
    // Legacy is selected so no local search or suggestion request is initiated.
    for (const name of ['focus', 'input', 'keydown']) form.addEventListener(name, (event) => {
      if (!active || event.target !== query) return;
      event.stopImmediatePropagation();
      if (name === 'keydown' && event.key === 'Enter') { event.preventDefault(); search(); }
    }, true);
    document.getElementById('clearSearchBtn')?.addEventListener('click', (event) => {
      if (!active) return;
      event.preventDefault(); event.stopImmediatePropagation();
      query.value = ''; request?.abort(); generation++; assets = []; selected = ''; pagination = null; error = ''; busy = false; searched = false;
      renderResults(); renderDetails(); query.focus();
    }, true);
    tools.addEventListener('change', (event) => {
      if (event.target.matches('[data-legacy-media]')) media = event.target.value;
      else if (event.target.matches('[data-legacy-size]')) pageSize = Number(event.target.value);
      else return;
      if (query.value.trim()) search();
    });
    tools.addEventListener('click', async (event) => {
      const renew = event.target.closest('[data-legacy-renew]');
      if (renew && active) {
        renew.disabled = true;
        const status = tools.querySelector('[data-legacy-account-status]');
        try {
          const response = await fetch(`/api/integrations/${encodeURIComponent(active.id)}/session`, { method: 'POST', credentials: 'same-origin' });
          if (!response.ok) throw new Error('login');
          status.textContent = t('authenticated');
        } catch { status.textContent = t('legacy_login_failed'); }
        finally { renew.disabled = false; }
        return;
      }
      const button = event.target.closest('[data-legacy-save]');
      if (!button || !active) return;
      const id = active.id;
      const status = tools.querySelector('[data-legacy-account-status]');
      const password = tools.querySelector('[data-legacy-password]');
      button.disabled = true;
      try {
        const response = await fetch(`/api/integrations/${encodeURIComponent(id)}/credentials`, {
          method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: tools.querySelector('[data-legacy-username]').value, password: password.value })
        });
        password.value = '';
        if (!response.ok) throw new Error('legacy_credentials_save_failed');
        if (active?.id === id) status.textContent = t('saved');
      } catch { status.textContent = t('legacy_credentials_save_failed'); }
      finally { password.value = ''; button.disabled = false; }
    });
    resultsBody.addEventListener('click', (event) => {
      if (!active) return;
      const record = event.target.closest('[data-legacy-ref]');
      const page = event.target.closest('[data-legacy-page]');
      const mode = event.target.closest('[data-legacy-view]');
      if (record) {
        const scrollTop = resultsBody.querySelector('.legacy-results-grid')?.scrollTop ?? null;
        selected = record.dataset.legacyRef;
        renderResults(scrollTop);
        renderDetails();
      }
      else if (page && !page.disabled) search(Number(page.dataset.legacyPage));
      else if (mode) { view = mode.dataset.legacyView; renderResults(); }
    });
    resultsBody.addEventListener('change', (event) => {
      if (!active) return;
      const pageSizeSelect = event.target.closest('[data-legacy-page-size]');
      if (pageSizeSelect) {
        pageSize = Number(pageSizeSelect.value);
        const filterSize = tools.querySelector('[data-legacy-size]');
        if (filterSize) filterSize.value = String(pageSize);
        if (query.value.trim()) search(0);
        return;
      }
      const pageInput = event.target.closest('[data-legacy-page-input]');
      if (!pageInput) return;
      const requestedPage = Number.parseInt(pageInput.value, 10);
      const totalPages = Math.max(1, pagination?.totalPages || 1);
      if (Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= totalPages) search(requestedPage - 1);
      else renderResults();
    });
    resultsBody.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !active) return;
      const pageInput = event.target.closest('[data-legacy-page-input]');
      if (!pageInput) return;
      event.preventDefault();
      const requestedPage = Number.parseInt(pageInput.value, 10);
      const totalPages = Math.max(1, pagination?.totalPages || 1);
      if (Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= totalPages) search(requestedPage - 1);
      else renderResults();
    });
    resultsBody.addEventListener('error', (event) => {
      if (event.target.tagName === 'IMG') {
        const fallback = document.createElement('div');
        fallback.className = 'asset-thumb asset-thumb-file'; fallback.textContent = 'Tarsys4';
        event.target.replaceWith(fallback);
      }
    }, true);
    resultsBody.addEventListener('keydown', (event) => {
      if (!active || !['Enter', ' '].includes(event.key)) return;
      const record = event.target.closest('[data-legacy-ref]');
      if (record) {
        event.preventDefault();
        const scrollTop = resultsBody.querySelector('.legacy-results-grid')?.scrollTop ?? null;
        selected = record.dataset.legacyRef;
        renderResults(scrollTop);
        renderDetails();
      }
    });
    function sync(item) {
      const next = item?.type === 'tedial-legacy-tarsys4' ? item : null;
      if (!active && next) {
        localForm = { query: query.value, clearDisabled: clearButton?.disabled };
        if (clearButton) clearButton.disabled = false;
      } else if (active && !next && localForm) {
        query.value = localForm.query;
        if (clearButton) clearButton.disabled = localForm.clearDisabled;
        localForm = null;
      }
      if (active?.id !== next?.id) {
        mediaCleanup(); mediaCleanup = () => {};
        request?.abort(); generation++; assets = []; pagination = null; selected = ''; busy = false; searched = false; error = '';
        // Removing the player also stops its in-flight media requests.
        detailsBody.innerHTML = '';
      }
      active = next;
      tools.hidden = !active;
      document.body.classList.toggle('legacy-tarsys4-mode', Boolean(active));
      if (active) renderTools();
      else tools.innerHTML = '';
    }
    return { sync, renderResults, renderDetails };
  };
})(window);
