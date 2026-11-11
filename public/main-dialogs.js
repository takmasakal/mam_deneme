(function attachMainDialogsModule(global) {
  function createMainDialogsModule(deps) {
    const {
      t,
      escapeHtml
    } = deps || {};

function showUploadProxyDecisionModal(error) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    const detail = t('upload_proxy_confirm_detail');
    // Basit confirm yerine üç farklı sonucu net ayıran özel modal kullanıyoruz.
    backdrop.className = 'clip-modal-backdrop';
    backdrop.innerHTML = `
      <div class="clip-modal upload-decision-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(t('upload_proxy_confirm_title'))}">
        <h4>${escapeHtml(t('upload_proxy_confirm_title'))}</h4>
        <div class="upload-decision-copy">
          <p>${escapeHtml(detail)}</p>
          <p>${escapeHtml(t('upload_proxy_confirm_message'))}</p>
        </div>
        <div class="clip-modal-actions upload-decision-actions">
          <button type="button" class="upload-decision-primary" data-choice="silent">${escapeHtml(t('upload_proxy_confirm_silent'))}</button>
          <button type="button" class="upload-decision-secondary" data-choice="metadata">${escapeHtml(t('upload_proxy_confirm_metadata_only'))}</button>
          <button type="button" class="upload-decision-cancel" data-choice="cancel">${escapeHtml(t('upload_proxy_confirm_cancel'))}</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const close = (choice) => {
      backdrop.remove();
      resolve(choice);
    };

    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) close('cancel');
    });
    backdrop.querySelectorAll('[data-choice]').forEach((button) => {
      button.addEventListener('click', () => close(String(button.dataset.choice || 'cancel')));
    });
  });
}

function openClipEditorDialog(initial) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'clip-modal-backdrop';
    overlay.innerHTML = `
      <div class="clip-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(t('clip_editor_title'))}">
        <h4>${escapeHtml(t('clip_editor_title'))}</h4>
        <label>${escapeHtml(t('clip_editor_name'))}
          <input id="clipEditorName" type="text" value="${escapeHtml(initial.label || '')}" />
        </label>
        <label>${escapeHtml(t('clip_editor_in'))}
          <input id="clipEditorIn" type="text" value="${escapeHtml(initial.inTc || '')}" />
        </label>
        <label>${escapeHtml(t('clip_editor_out'))}
          <input id="clipEditorOut" type="text" value="${escapeHtml(initial.outTc || '')}" />
        </label>
        <div class="clip-modal-actions">
          <button type="button" id="clipEditorCancel">${escapeHtml(t('clip_editor_cancel'))}</button>
          <button type="button" id="clipEditorSave">${escapeHtml(t('clip_editor_save'))}</button>
        </div>
      </div>
    `;

    const close = (result) => {
      overlay.remove();
      resolve(result);
    };

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close(null);
    });

    document.body.appendChild(overlay);
    const nameInput = overlay.querySelector('#clipEditorName');
    const inInput = overlay.querySelector('#clipEditorIn');
    const outInput = overlay.querySelector('#clipEditorOut');
    overlay.querySelector('#clipEditorCancel')?.addEventListener('click', () => close(null));
    overlay.querySelector('#clipEditorSave')?.addEventListener('click', () => {
      close({
        label: String(nameInput?.value || '').trim(),
        inTc: String(inInput?.value || '').trim(),
        outTc: String(outInput?.value || '').trim()
      });
    });
    nameInput?.focus();
  });
}

function openVersionEditDialog(initial) {
  const tr = document.documentElement.lang === 'tr';
  const title = initial.create
    ? (tr ? 'Versiyon oluştur' : 'Create version')
    : initial.attachment ? 'Adını düzenle' : t('edit_version_name');
  const description = tr
    ? 'Bu sürüme açıklayıcı bir ad verin. Not eklemek isteğe bağlıdır.'
    : 'Give this version a clear name. A note is optional.';
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'clip-modal-backdrop office-version-backdrop';
    overlay.innerHTML = `
      <div class="clip-modal office-version-modal" role="dialog" aria-modal="true" aria-labelledby="versionEditorTitle" aria-describedby="versionEditorDescription">
        <div class="office-version-heading">
          <span class="office-version-icon" aria-hidden="true">${initial.create ? '+' : '✎'}</span>
          <h4 id="versionEditorTitle">${escapeHtml(title)}</h4>
        </div>
        <p class="office-version-description" id="versionEditorDescription">${escapeHtml(description)}</p>
        <label>${escapeHtml(initial.attachment ? 'Dosya adı' : t('edit_version_name_prompt'))}
          <input id="versionEditorName" type="text" value="${escapeHtml(initial.label || '')}" />
        </label>
        <label>${escapeHtml(initial.attachment ? 'Not' : t('edit_version_note_prompt'))}
          <input id="versionEditorNote" type="text" value="${escapeHtml(initial.note || '')}" />
        </label>
        <div class="clip-modal-actions office-version-actions">
          <button type="button" class="office-version-cancel" id="versionEditorCancel">${escapeHtml(t('clip_editor_cancel'))}</button>
          <button type="button" class="office-version-save" id="versionEditorSave">${escapeHtml(t('clip_editor_save'))}</button>
        </div>
      </div>
    `;

    const close = (result) => {
      overlay.remove();
      resolve(result);
    };

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close(null);
    });

    document.body.appendChild(overlay);
    const nameInput = overlay.querySelector('#versionEditorName');
    const noteInput = overlay.querySelector('#versionEditorNote');
    overlay.querySelector('#versionEditorCancel')?.addEventListener('click', () => close(null));
    overlay.querySelector('#versionEditorSave')?.addEventListener('click', () => {
      if (initial.create && !nameInput.value.trim()) {
        nameInput.setCustomValidity(document.documentElement.lang === 'tr' ? 'Versiyon adını girin.' : 'Enter a version name.');
        nameInput.reportValidity();
        return;
      }
      close({
        label: String(nameInput?.value || '').trim(),
        note: String(noteInput?.value || '').trim()
      });
    });
    nameInput?.focus();
    nameInput?.select?.();
    nameInput?.addEventListener('input', () => nameInput.setCustomValidity(''));
  });
}

function openOfficeLeaveDialog() {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    const previouslyFocused = document.activeElement;
    overlay.className = 'clip-modal-backdrop office-leave-backdrop';
    const tr = document.documentElement.lang === 'tr';
    overlay.innerHTML = `
      <div class="clip-modal office-leave-modal" role="dialog" aria-modal="true" aria-labelledby="officeLeaveQuestion" aria-describedby="officeLeaveDescription">
        <div class="office-leave-heading">
          <span class="office-leave-icon" aria-hidden="true">!</span>
          <h4 id="officeLeaveQuestion">${tr ? 'Kaydedilmemiş değişiklikler' : 'Unsaved changes'}</h4>
        </div>
        <p id="officeLeaveDescription">${tr ? 'Başka bir varlığı açmadan önce son düzenlemelerinizi yeni bir sürüm olarak kaydedebilir veya değişiklikleri silebilirsiniz.' : 'Save your latest edits as a version before opening another asset, or discard them.'}</p>
        <div class="clip-modal-actions office-leave-actions">
          <button type="button" class="office-leave-keep" data-choice="cancel">${tr ? 'Düzenlemeye devam et' : 'Keep editing'}</button>
          <button type="button" class="office-leave-discard" data-choice="no">${tr ? 'Değişiklikleri at' : 'Discard changes'}</button>
          <button type="button" class="office-leave-save" data-choice="yes">${tr ? 'Sürüm olarak kaydet' : 'Save as version'}</button>
        </div>
      </div>`;

    const close = (choice) => {
      overlay.remove();
      previouslyFocused?.focus?.({ preventScroll: true });
      resolve(choice === 'cancel' ? null : choice === 'yes');
    };
    overlay.querySelectorAll('[data-choice]').forEach((button) => {
      button.addEventListener('click', () => close(button.dataset.choice));
    });
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close('cancel');
        return;
      }
      if (event.key !== 'Tab') return;
      const buttons = Array.from(overlay.querySelectorAll('button:not(:disabled)'));
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    document.body.appendChild(overlay);
    overlay.querySelector('[data-choice="cancel"]').focus();
  });
}

function openVersionDeleteDialog(options = {}) {
  const title = options.attachment ? 'Sil' : t('delete_version');
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'clip-modal-backdrop';
    overlay.innerHTML = `
      <div class="clip-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <h4>${escapeHtml(title)}</h4>
        <p>${escapeHtml(options.attachment ? 'Ek dosya silinsin mi?' : t('delete_version_confirm'))}</p>
        <div class="clip-modal-actions">
          <button type="button" id="versionDeleteCancel">${escapeHtml(t('clip_editor_cancel'))}</button>
          <button type="button" id="versionDeleteConfirm" class="danger">${escapeHtml(title)}</button>
        </div>
      </div>
    `;

    const close = (result) => {
      overlay.remove();
      resolve(result);
    };

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close(false);
    });

    document.body.appendChild(overlay);
    overlay.querySelector('#versionDeleteCancel')?.addEventListener('click', () => close(false));
    overlay.querySelector('#versionDeleteConfirm')?.addEventListener('click', () => close(true));
  });
}

function openTimecodeJumpDialog(initialTc = '') {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'clip-modal-backdrop';
    overlay.innerHTML = `
      <div class="clip-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(t('tc'))}">
        <h4>${escapeHtml(t('tc'))}</h4>
        <label>${escapeHtml(t('tc'))}
          <input id="timecodeJumpInput" type="text" value="${escapeHtml(initialTc || '')}" />
        </label>
        <div class="clip-modal-actions">
          <button type="button" id="timecodeJumpCancel">${escapeHtml(t('clip_editor_cancel'))}</button>
          <button type="button" id="timecodeJumpGo">${escapeHtml(t('jump_to_cut'))}</button>
        </div>
      </div>
    `;

    const close = (result) => {
      overlay.remove();
      resolve(result);
    };

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close(null);
    });

    document.body.appendChild(overlay);
    const input = overlay.querySelector('#timecodeJumpInput');
    overlay.querySelector('#timecodeJumpCancel')?.addEventListener('click', () => close(null));
    overlay.querySelector('#timecodeJumpGo')?.addEventListener('click', () => close(String(input?.value || '').trim()));
    input?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        close(String(input?.value || '').trim());
      }
    });
    input?.focus();
    input?.select?.();
  });
}

    return {
      showUploadProxyDecisionModal,
      openClipEditorDialog,
      openVersionEditDialog,
      openOfficeLeaveDialog,
      openVersionDeleteDialog,
      openTimecodeJumpDialog
    };
  }

  global.createMainDialogsModule = createMainDialogsModule;
})(window);
