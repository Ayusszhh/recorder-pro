/* Recorder Pro — metadata (tags + cover art) dialog */
'use strict';
(() => {
  const RF = window.RF;
  const S = RF.state;
  const { $, t, icon, toast, esc, invoke } = RF;
  const D = (RF.dialogs = RF.dialogs || {});

  D.metadata = async (path) => {
    RF.openModal({
      title: t('metadata_title'), icon: 'tag', size: 'wide', dismissible: true,
      body: `<div class="meta-loading">${icon('clock', 'lg')}<p class="note">${esc(t('reading_metadata'))}</p></div>`,
      foot: `<button class="btn ghost" data-act="cancel">${esc(t('cancel'))}</button>`,
      onOpen: (body, foot, close) => {
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
      }
    });
    let info;
    try {
      info = await invoke('read_metadata', { path });
    } catch (e) {
      const body = $('#modalBody');
      if (body) body.innerHTML = `<div class="callout"><span class="c-ico">${icon('alert-triangle', 'sm')}</span><span>${esc(RF.err(e))}</span></div>`;
      return;
    }
    if (!S.modalOpen) return;
    const s = S.settings || {};
    const stem = RF.stemOf(path);
    let coverMode = info.cover_data_url ? 'keep' : 'keep';
    let coverPath = null;
    let coverUrl = info.cover_data_url || null;
    let initialCover = info.cover_data_url || null;

    RF.openModal({
      title: t('metadata_title'), icon: 'tag', size: 'wide',
      body: `${D.fileSummary(info.file_name, `${RF.fmtTimeShort(info.duration_ms)} · ${RF.fmtBytes(info.size)} · ${(RF.codecExtOfPath(path) || '').toUpperCase()}`)}
        <div class="meta-layout">
          <div class="meta-cover-col">
            <div class="meta-cover" id="mtCover"></div>
            <div class="meta-cover-actions">
              ${RF.isAndroid ? '' : `<button type="button" class="soft-btn" id="mtPick">${icon('image', 'sm')}<span>${esc(t('cover_pick'))}</span></button>`}
              <button type="button" class="soft-btn danger-ghost" id="mtRemove">${icon('x', 'sm')}<span>${esc(t('cover_remove'))}</span></button>
            </div>
          </div>
          <div class="meta-fields">
            <div class="field"><label for="mtTitle">${esc(t('tag_title'))}</label><input id="mtTitle" type="text" value="${esc(info.title || '')}" /></div>
            <div class="field"><label for="mtArtist">${esc(t('tag_artist'))}</label><input id="mtArtist" type="text" value="${esc(info.artist || '')}" /></div>
            <div class="field"><label for="mtAlbum">${esc(t('tag_album'))}</label><input id="mtAlbum" type="text" value="${esc(info.album || '')}" /></div>
            <div class="field"><label for="mtComment">${esc(t('tag_comment'))}</label><textarea id="mtComment" rows="2">${esc(info.comment || '')}</textarea></div>
            <div class="chips-row">
              <button type="button" class="soft-btn tiny" id="mtDefaults">${icon('reset', 'sm')}<span>${esc(t('metadata_defaults'))}</span></button>
            </div>
          </div>
        </div>
        <p class="note">${esc(t('metadata_hint'))}</p>`,
      foot: `<span class="foot-info">${esc(t('default_cover'))}: ${info.cover_data_url ? '✓' : '—'}</span>
             <button class="btn ghost" data-act="cancel">${esc(t('cancel'))}</button>
             <button class="btn primary" data-act="save">${icon('save', 'sm')}<span>${esc(t('write_metadata'))}</span></button>`,
      onOpen: (body, foot, close) => {
        const coverEl = $('#mtCover', body);
        const renderCover = () => {
          if (coverUrl) {
            coverEl.innerHTML = `<img src="${coverUrl}" alt="cover" />`;
          } else {
            coverEl.innerHTML = `<span class="mc-empty">${icon('image', 'lg')}<span>${esc(t('cover_none'))}</span></span>`;
          }
        };
        renderCover();
        const pickBtn = $('#mtPick', body);
        if (pickBtn) pickBtn.addEventListener('click', async () => {
          try {
            const picked = await invoke('pick_image_file');
            if (picked) {
              coverMode = 'replace'; coverPath = picked.path; coverUrl = picked.data_url;
              renderCover();
            }
          } catch (e) { D.showError(body, RF.err(e)); }
        });
        $('#mtRemove', body).addEventListener('click', () => {
          coverMode = 'remove'; coverPath = null; coverUrl = null;
          renderCover();
        });
        $('#mtDefaults', body).addEventListener('click', () => {
          $('#mtTitle', body).value = stem;
          $('#mtArtist', body).value = s.pref_metadata_artist || '';
          $('#mtAlbum', body).value = s.pref_metadata_album || '';
          $('#mtComment', body).value = s.pref_metadata_comment || '';
        });
        // double-click cover toggles restore of the existing cover after removal
        coverEl.addEventListener('dblclick', () => {
          if (!coverUrl && initialCover) { coverMode = 'keep'; coverPath = null; coverUrl = initialCover; renderCover(); }
        });
        const save = foot.querySelector('[data-act="save"]');
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
        save.addEventListener('click', async () => {
          D.showError(body, '');
          const data = {
            title: $('#mtTitle', body).value.trim(),
            artist: $('#mtArtist', body).value.trim(),
            album: $('#mtAlbum', body).value.trim(),
            comment: $('#mtComment', body).value.trim(),
            cover_mode: coverMode,
            cover_path: coverPath
          };
          save.disabled = true;
          const old = save.innerHTML;
          save.innerHTML = `${icon('save', 'sm')}<span>${esc(t('writing_metadata'))}</span>`;
          try {
            await invoke('save_metadata', { path, data });
            toast(t('metadata_saved'), 'ok');
            close();
            await RF.library.refreshFiles();
            if (S.activePath && S.activePath.toLowerCase() === path.toLowerCase() && RF.deck && RF.deck.onFileModified) RF.deck.onFileModified(path);
          } catch (e) {
            D.showError(body, RF.err(e));
            save.disabled = false; save.innerHTML = old;
          }
        });
      }
    });
  };
})();
