/* Recorder Pro — settings modal */
'use strict';
(() => {
  const RF = window.RF;
  const S = RF.state;
  const { $, $$, t, icon, toast, esc, invoke } = RF;
  const D = (RF.dialogs = RF.dialogs || {});

  const TABS = [
    { id: 'storage', icon: 'folder', key: 'pref_header_general_storage' },
    { id: 'audio', icon: 'mic', key: 'pref_header_general_audio' },
    { id: 'conversion', icon: 'convert', key: 'pref_header_general_conversion' },
    { id: 'interface', icon: 'palette', key: 'pref_header_general_interface' },
    { id: 'others', icon: 'sliders', key: 'pref_header_general_others' },
    { id: 'about', icon: 'info', key: 'set_about' }
  ];
  const LANG_SHORT = { 1: 'DEF', 2: 'FR', 3: 'UK', 4: 'DE', 5: 'RU', 6: '简中', 7: 'TR', 8: 'HU', 9: 'IT', 10: '繁中', 11: 'FI', 12: 'ES', 13: 'PT', 14: 'PL', 15: 'CA', 16: 'AR', 17: 'US', 18: 'ID', 19: 'KO', 20: 'BR', 21: 'FA' };

  const sw = (id, key, checked, disabled, wave) => `<label class="switch-row ${wave ? 'wave' : ''}"><input type="checkbox" id="${id}" data-setting="${key}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} /><span class="switch-ui"></span></label>`;
  const row = (title, desc, control, extra = '') => `<div class="set-row ${extra}"><div class="copy"><div class="t">${esc(title)}</div>${desc ? `<div class="d">${esc(desc)}</div>` : ''}</div><div class="control">${control}</div></div>`;
  const group = (title, inner) => `<div class="set-group">${title ? `<div class="set-group-title">${esc(title)}</div>` : ''}${inner}</div>`;

  function mainStorageGroup() {
    if (!RF.isAndroid) return '';
    const s = S.settings || {};
    const uri = s.pref_main_tree || '';
    const name = s.pref_main_name || '';
    const path = s.pref_main_path || '';
    const auto = s.pref_main_auto !== false;
    const ms = RF.library.mainStorage();
    const fs = s.pref_main_fs || ms.fs || '';
    const access = !!ms.access;
    const direct = !!ms.direct || (uri && fs && access);
    const activeDirect = direct && auto;
    let note = 'main_storage_desc';
    if (uri) note = direct ? 'main_storage_desc_direct' : (fs ? 'main_storage_desc_need_access' : 'main_storage_desc_copy');
    const accessRow = (uri && fs && !access)
      ? `<div class="ms-access-row"><div class="copy"><div class="t">${esc(t('ms_access_title'))}</div><div class="d">${esc(t('ms_access_desc'))}</div></div><button type="button" class="soft-btn accent" id="msAccess">${icon('folder', 'sm')}<span>${esc(t('ms_access_btn'))}</span></button></div>`
      : '';
    const directBadge = activeDirect
      ? `<div class="ms-direct-note">${icon('check', 'sm')}<span>${esc(t('ms_direct_active'))}</span></div>`
      : '';
    const inMain = S.currentFolder && S.currentFolder.kind === 'main';
    const showCopyAll = uri && !(direct && inMain);
    return `<div id="mainStorageGroup">${group(t('main_storage_title'), `
      <div class="set-row stack"><div class="copy"><div class="t">${esc(t('main_storage_title'))}</div><div class="d">${esc(t(note))}</div></div>
        <div class="main-storage-box">
          <div class="ms-current${uri ? '' : ' none'}">
            <span class="ms-ico">${icon('folder', 'sm')}</span>
            <span class="ms-copy"><b>${esc(uri ? (name || t('main_storage_card')) : t('ms_not_set'))}</b><small>${esc(uri ? (path || uri) : t('ms_not_set_desc'))}</small></span>
          </div>
          <div class="chips-row">
            <button type="button" class="soft-btn accent" id="msChoose">${icon('folder', 'sm')}<span>${esc(t(uri ? 'ms_change_folder' : 'ms_choose_folder'))}</span></button>
            ${uri ? `<button type="button" class="soft-btn" id="msClear">${icon('x', 'sm')}<span>${esc(t('ms_remove'))}</span></button>` : ''}
          </div>
          ${accessRow}
          ${directBadge}
          <div class="ms-auto-row">
            <div class="copy"><div class="t">${esc(t('ms_auto_title'))}</div><div class="d">${esc(t(direct ? 'ms_auto_desc_direct' : 'ms_auto_desc'))}</div></div>
            ${sw('msAuto', 'pref_main_auto', auto, false, true)}
          </div>
          ${showCopyAll ? `<div class="chips-row"><button type="button" class="soft-btn" id="msCopyAll">${icon('copy', 'sm')}<span>${esc(t('ms_copy_all'))}</span></button></div>` : ''}
        </div>
      </div>`)}</div>`;
  }

  function rerenderMainStorage(body) {
    const host = $('#mainStorageGroup', body);
    if (!host) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = mainStorageGroup();
    if (tmp.firstElementChild) host.replaceWith(tmp.firstElementChild);
  }

  function panelStorage() {
    const s = S.settings;
    const loc = Number(s.pref_limit_to_sdcard_new || 3);
    const curIsMain = !!(S.currentFolder && S.currentFolder.kind === 'main');
    const hasMain = !!(S.folders || []).some((f) => f.kind === 'main');
    const ms = RF.isAndroid ? RF.library.mainStorage() : null;
    const locOpts = [['1', 'internal'], ['2', 'external'], ['3', 'music'], ['4', 'recordings']].map(([v, k]) => `<option value="${v}" ${!curIsMain && loc === Number(v) ? 'selected' : ''}>${esc(t('storage_short_' + k))}</option>`).join('')
      + (hasMain ? `<option value="main" ${curIsMain ? 'selected' : ''}>${esc(t('main_storage_card'))}${ms && ms.path ? ` (${esc(ms.path)})` : ''}</option>` : '');
    return `${mainStorageGroup()}${group(t('limit_to_sdcard_title'), row(t('limit_to_sdcard_title'), t('limit_to_sdcard_label'), `<select id="stLocation" data-location>${locOpts}</select>`))}
      ${group(t('set_folders'), `
        <div class="set-row stack"><div class="copy"><div class="t">${esc(t('set_folders'))}</div><div class="d">${esc(t('set_folders_desc'))}</div></div>
          <div id="stFolderList" style="display:flex;flex-direction:column;gap:6px"></div>
          <div class="chips-row">${RF.isAndroid ? '' : `<button type="button" class="soft-btn accent" id="stAddFolder">${icon('plus', 'sm')}<span>${esc(t('set_add_folder'))}</span></button>`}</div>
        </div>`)}
      ${group(t('set_consolidate'), row(t('set_consolidate'), `${t('set_consolidate_desc')} (${S.boot ? S.boot.app_data : ''})`, `<button type="button" class="soft-btn" id="stConsolidate">${icon('import', 'sm')}<span>${esc(t('set_consolidate_btn'))}</span></button>`))}`;
  }

  function renderFolderList(body) {
    const host = $('#stFolderList', body);
    if (!host) return;
    host.innerHTML = S.folders.map((f) => `<div class="folder-row">
        <span class="fr-ico">${icon(RF.library.folderIcon(f.kind), 'sm')}</span>
        <span class="fr-copy"><div class="fr-name">${esc(RF.library.folderLabel(f))}${S.currentFolder && S.currentFolder.id === f.id ? ` <span class="storage-tag">${esc(t('current') || 'current')}</span>` : ''}</div><div class="fr-path">${esc(f.path)}</div></span>
        ${f.removable ? `<button type="button" class="icon-btn small" data-rm-folder="${esc(f.id)}" title="${esc(t('set_remove_folder'))}">${icon('trash', 'sm')}</button>` : ''}
      </div>`).join('');
  }

  function panelAudio() {
    const s = S.settings;
    const nf = Number(s.pref_recording_name_format || 0);
    const opts = RF.NAME_FORMATS.map((p, i) => `<option value="${i}" ${nf === i ? 'selected' : ''}>${esc(RF.sampleNameFormat(i))}  ·  ${esc(p)}</option>`).join('');
    return `${group(t('set_audio'), `
        ${row(t('recording_name_format_title'), t('set_name_format_desc'), `<select data-setting="pref_recording_name_format" data-type="num">${opts}</select>`)}
        ${row(t('set_preview_mode'), t('set_preview_mode_desc'), sw('stPreview', 'pref_preview', !!s.pref_preview, false, true))}
        ${row(t('effect_agc'), t('set_agc_pref_desc'), sw('stAgc', 'pref_agc', !!s.pref_agc, false, true))}
        ${row(t('set_write_meta'), t('set_write_meta_desc'), sw('stMeta', 'pref_metadata', !!s.pref_metadata, false, true))}`)}
      ${group(t('set_metadata_defaults'), `
        <div class="set-row stack"><div class="copy"><div class="t">${esc(t('set_metadata_defaults'))}</div><div class="d">${esc(t('set_metadata_defaults_hint'))}</div></div>
          <div class="set-sub">
            <div class="field"><label for="stArtist">${esc(t('set_meta_artist'))}</label><input id="stArtist" type="text" data-setting="pref_metadata_artist" value="${esc(s.pref_metadata_artist || '')}" /></div>
            <div class="field"><label for="stAlbum">${esc(t('set_meta_album'))}</label><input id="stAlbum" type="text" data-setting="pref_metadata_album" value="${esc(s.pref_metadata_album || '')}" /></div>
            <div class="field" style="grid-column:span 2"><label for="stComment">${esc(t('set_meta_comment'))}</label><input id="stComment" type="text" data-setting="pref_metadata_comment" value="${esc(s.pref_metadata_comment || '')}" /></div>
          </div>
        </div>`)}`;
  }

  function panelConversion() {
    const s = S.settings;
    const codec = RF.codecById(s.pref_convert_codec || 2).id, rate = Number(s.pref_convert_frequence || 44100);
    const conf = Number(s.pref_convert_configuration === undefined ? 1 : s.pref_convert_configuration);
    const br = Number(s.pref_convert_bitrate || 128), q = Number(s.pref_convert_quality || 7);
    return `${group(t('set_conversion'), `
        ${row(t('convert_auto_title'), t('set_convert_auto_desc'), sw('stAutoConv', 'pref_auto_convert', !!s.pref_auto_convert, false, true))}
        ${row(t('convert_delete_title'), t('set_convert_delete_desc'), sw('stConvDel', 'pref_convert_delete', !!s.pref_convert_delete, false, true))}
      `)}
      ${group(t('set_convert_fmt'), `
        <div class="set-row stack"><div class="copy"><div class="t">${esc(t('convert_title'))}</div><div class="d">${esc(t('set_convert_fmt_desc'))}</div></div>
          <div class="set-sub">
            <div class="field"><label for="stConvCodec">${esc(t('format'))}</label><select id="stConvCodec" data-setting="pref_convert_codec" data-type="num">${D.codecOptions(codec)}</select></div>
            <div class="field"><label for="stConvRate">${esc(t('sample_rate'))}</label><select id="stConvRate" data-setting="pref_convert_frequence" data-type="num">${D.rateOptions(rate)}</select></div>
            <div class="field"><label for="stConvChan">${esc(t('channels'))}</label><select id="stConvChan" data-setting="pref_convert_configuration" data-type="num">${D.channelOptions(conf)}</select></div>
            <div class="field"><label for="stConvBr">${esc(t('bitrate'))}</label><select id="stConvBr" data-setting="pref_convert_bitrate" data-type="num">${D.bitrateOptions(br)}</select></div>
            <div class="field" style="grid-column:span 2"><label for="stConvQ">${esc(t('quality'))} <b id="stConvQOut">${q}</b></label>
              <div class="inline-range"><input type="range" id="stConvQ" min="1" max="10" step="1" value="${q}" data-default="7" data-setting="pref_convert_quality" data-type="num" /><output>${q} / 10</output></div></div>
          </div>
        </div>`)}`;
  }

  function panelInterface() {
    const s = S.settings;
    const theme = Number(s.pref_theme || 1);
    const langCards = (RF.I18N.langs || []).map((l) => {
      const on = Number(s.pref_language || 1) === l.value;
      return `<button type="button" class="lang-card ${on ? 'on' : ''}" data-lang="${l.value}" title="${esc(t(l.labelKey))}">
        <span class="lc-flag">${esc(LANG_SHORT[l.value] || l.value)}</span><span class="lc-native">${esc(l.native)}</span></button>`;
    }).join('');
    const themeCards = RF.THEMES.map((th) => `<button type="button" class="theme-card ${theme === th.id ? 'on' : ''}" data-theme-pick="${th.id}" title="${esc(t(th.nameKey))} · ${esc(th.scheme === 'light' ? t('theme_light') : t('theme_dark'))}" aria-pressed="${theme === th.id ? 'true' : 'false'}">
        <span class="tc-swatch" data-swatch="${esc(th.key)}"><span class="sw-wave"></span><span class="sw-dot"></span></span>
        <span class="tc-name">${esc(t(th.nameKey))}</span>
        <span class="tc-scheme">${esc(th.scheme === 'light' ? t('theme_light') : t('theme_dark'))}</span>
      </button>`).join('');
    return `${group(t('theme_title'), `
        <div class="set-row stack"><div class="copy"><div class="t">${esc(t('theme_title'))}</div><div class="d">${esc(t('set_theme_desc'))}</div></div>
          <div class="theme-grid">${themeCards}</div>
        </div>`)}
      ${group(t('locale_title'), `
        <div class="set-row stack"><div class="copy"><div class="t">${esc(t('locale_title'))}</div><div class="d">${esc(t('locale_label'))}</div></div>
          <div class="lang-grid">${langCards}</div>
        </div>`)}
      ${group(t('set_interface'), `
        ${row(t('show_wave_title'), t('set_show_wav_desc'), sw('stShowWav', 'pref_show_wav', !!s.pref_show_wav, false, true))}
        ${row(t('vibrate_title'), t('vibrate_label') + ' — Android only.', `<label class="switch-row"><input type="checkbox" ${s.pref_vibrate ? 'checked' : ''} disabled /><span class="switch-ui"></span></label>`)}
        ${row(t('show_notif_title'), t('set_notif_desc') + ' — Android only.', `<label class="switch-row"><input type="checkbox" ${s.pref_notif ? 'checked' : ''} disabled /><span class="switch-ui"></span></label>`)}`)}`;
  }

  function panelOthers() {
    const s = S.settings;
    return `${group(t('set_others'), `
        ${row(t('full_wakelock_enabled_title'), t('set_keep_awake_desc'), sw('stWake', 'pref_fullwakelock', !!s.pref_fullwakelock, false, true))}
        ${row(t('force_hardware_frequency_compat_title'), t('set_compat_desc'), sw('stCompat', 'pref_force_hardware_frequency_compat', s.pref_force_hardware_frequency_compat !== false, false, true))}
        ${row(t('set_media_button'), t('set_media_button_desc') + ' — Android only.', `<span class="wave-chip">N/A</span>`)}
      `)}
      ${group(t('set_shortcuts'), `
        <div class="set-row"><div class="copy"><div class="t">${esc(t('set_shortcuts'))}</div><div class="d">${esc(t('set_shortcuts_desc'))}</div></div>
          <div class="control" style="gap:5px;flex-wrap:wrap;justify-content:flex-end">
            <span class="wave-chip">Space</span><span class="wave-chip">R</span><span class="wave-chip">Esc</span><span class="wave-chip">S</span><span class="wave-chip">← →</span><span class="wave-chip">M</span>
          </div></div>`)}`;
  }

  function panelAbout() {
    const boot = S.boot || {};
    const ver = boot.app_version || '1.1.2';
    return `<div class="about-hero">
        <span class="ah-logo" aria-hidden="true"><svg viewBox="20 20 216 216" width="52" height="52"><path fill="var(--accent)" fill-rule="evenodd" d="M 80 20 H 176 A 60 60 0 0 1 236 80 V 176 A 60 60 0 0 1 176 236 H 80 A 60 60 0 0 1 20 176 V 80 A 60 60 0 0 1 80 20 Z M 46 116 A 10 10 0 0 1 66 116 V 140 A 10 10 0 0 1 46 140 Z M 82 98 A 10 10 0 0 1 102 98 V 158 A 10 10 0 0 1 82 158 Z M 118 70 A 10 10 0 0 1 138 70 V 186 A 10 10 0 0 1 118 186 Z M 154 88 A 10 10 0 0 1 174 88 V 168 A 10 10 0 0 1 154 168 Z M 190 108 A 10 10 0 0 1 210 108 V 148 A 10 10 0 0 1 190 148 Z"/></svg></span>
        <div><h3>Recorder Pro</h3><p>${esc(t('about_tagline'))} · v${esc(ver)}</p></div>
      </div>
      <div class="set-group"><div class="set-group-title">${esc(t('set_about'))}</div><div style="padding:4px 13px 10px">
        <div class="about-list">
          <div class="al-row"><span>${esc(t('about_version'))}</span><span><code>${esc(ver)}</code></span></div>
          <div class="al-row"><span>${esc(t('about_engine'))}</span><span>${esc(t('about_engine_val'))}</span></div>
          <div class="al-row"><span>${esc(t('about_license'))}</span><span>${esc(t('about_license_val'))}</span></div>
          <div class="al-row"><span>${esc(t('about_platform'))}</span><span>${esc(RF.isAndroid ? 'Android · Rust · Tauri 2 · WebView' : (RF.isLinux ? 'Linux desktop · Tauri 2 + WebKitGTK' : t('about_platform_val')))}</span></div>
          <div class="al-row"><span>FFmpeg</span><span><code>${boot.ffmpeg_ok ? (t('ffmpeg_ok') || 'bundled · OK') : (t('ffmpeg_missing') || 'not found')}</code></span></div>
          <div class="al-row"><span>${esc(t('set_folders'))} · data</span><span><code>${esc(boot.app_data || '')}</code></span></div>
        </div></div></div>
      <p class="note">${esc(t('about_credit'))}</p>`;
  }

  const PANELS = { storage: panelStorage, audio: panelAudio, conversion: panelConversion, interface: panelInterface, others: panelOthers, about: panelAbout };

  D.settings = (tab = 'storage') => {
    const activeTab = TABS.some((x) => x.id === tab) ? tab : 'storage';
    // #modalBody is shared by every modal and stays in the DOM, so listeners attached to it
    // must be removed when the settings modal closes; otherwise each reopen stacks another
    // copy and every click/change fires several times.
    let settingsAbort = null;
    RF.openModal({
      title: t('menu4') || t('settings_title'), icon: 'sliders', size: 'xl', bodyClass: 'settings-body',
      body: `<div class="settings-layout">
          <nav class="settings-nav" id="settingsNav" aria-label="${esc(t('settings_title'))}">
            ${TABS.map((tb) => `<button type="button" class="settings-tab ${tb.id === activeTab ? 'active' : ''}" data-tab="${tb.id}"><span class="stg-ico">${icon(tb.icon, 'sm')}</span><span>${esc(t(tb.key))}</span></button>`).join('')}
          </nav>
          <div class="settings-scroll" id="settingsScroll">
            ${TABS.map((tb) => `<section class="settings-panel ${tb.id === activeTab ? 'active' : ''}" data-panel="${tb.id}">${PANELS[tb.id]()}</section>`).join('')}
          </div>
        </div>`,
      foot: `<span class="foot-info">${esc(t('settings_autosave') || 'Settings are saved automatically.')}</span>
             <button class="btn primary" data-act="done">${icon('check', 'sm')}<span>${esc(t('done') || 'Done')}</span></button>`,
      onOpen: (body, foot, close) => {
        if (settingsAbort) { try { settingsAbort.abort(); } catch (_) {} }
        settingsAbort = new AbortController();
        const bodyEvents = { signal: settingsAbort.signal };
        const scroll = $('#settingsScroll', body);
        const nav = $('#settingsNav', body);
        const switchTab = (id) => {
          body.querySelectorAll('.settings-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === id));
          body.querySelectorAll('.settings-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === id));
          scroll.scrollTop = 0;
        };
        nav.addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-tab]');
          if (b) switchTab(b.dataset.tab);
        });
        foot.querySelector('[data-act="done"]').addEventListener('click', () => close());

        // Paint ranges
        D.paintRanges(body);
        renderFolderList(body);

        const syncLocSelect = () => {
          const sel = $('#stLocation', body);
          if (!sel) return;
          const cur = S.currentFolder;
          const ms = RF.library.mainStorage();
          let opt = sel.querySelector('option[value="main"]');
          if (ms && ms.uri && (S.folders || []).some((f) => f.kind === 'main')) {
            if (!opt) { opt = document.createElement('option'); opt.value = 'main'; sel.appendChild(opt); }
            opt.textContent = `${t('main_storage_card')}${ms.path ? ` (${ms.path})` : ''}`;
          } else if (opt) opt.remove();
          sel.value = (cur && cur.kind === 'main') ? 'main' : String((S.settings && S.settings.pref_limit_to_sdcard_new) || 3);
        };
        const syncMainUi = async () => {
          if (!RF.isAndroid) return;
          try {
            const boot = await invoke('get_bootstrap');
            S.folders = boot.folders; S.currentFolder = boot.current_folder; S.settings = boot.settings;
            await RF.library.refreshMainStorage();
            RF.library.renderStorage();
            await RF.library.refreshFiles();
            renderFolderList(body); rerenderMainStorage(body); syncLocSelect();
            if (RF.panels && RF.panels.syncFromSettings) RF.panels.syncFromSettings();
          } catch (_) {}
        };
        if (RF.isAndroid) {
          syncMainUi();
          window.addEventListener('focus', () => { syncMainUi(); }, { signal: settingsAbort.signal });
          document.addEventListener('visibilitychange', () => { if (!document.hidden) syncMainUi(); }, { signal: settingsAbort.signal });
        }

        // range live labels
        body.addEventListener('input', (ev) => {
          const el = ev.target;
          if (el.matches('input[type="range"][data-setting]')) {
            D.paintRange(el);
            if (el.id === 'stConvQ') {
              $('#stConvQOut', body).textContent = el.value;
              const out = el.parentElement.querySelector('output'); if (out) out.textContent = `${el.value} / 10`;
            }
          }
        }, bodyEvents);

        const saveOne = async (el) => {
          const key = el.dataset.setting;
          if (!key) return;
          let val;
          if (el.type === 'checkbox') val = el.checked;
          else if (el.dataset.type === 'num') val = Number(el.value);
          else val = el.value;
          try {
            S.settings = await RF.saveSettings({ [key]: val });
            if (key === 'pref_main_auto') { await syncMainUi(); return; }
            // propagate to dock/panels
            if (RF.panels && RF.panels.syncFromSettings) RF.panels.syncFromSettings();
          } catch (e) { toast(RF.err(e), 'error'); }
        };

        body.addEventListener('change', async (ev) => {
          const el = ev.target;
          if (el.matches('[data-setting]')) {
            await saveOne(el);
            if (el.dataset.setting === 'pref_metadata') { /* no-op */ }
            return;
          }
          if (el.id === 'stLocation') {
            try {
              if (el.value === 'main') {
                await invoke('select_folder', { folderId: 'main' });
              } else {
                await RF.saveSettings({ pref_limit_to_sdcard_new: Number(el.value) });
                await invoke('go_home_folder');
              }
              const boot = await invoke('get_bootstrap');
              S.settings = boot.settings; S.folders = boot.folders; S.currentFolder = boot.current_folder;
              await RF.library.refreshMainStorage();
              RF.library.renderStorage();
              await RF.library.refreshFiles();
              renderFolderList(body); rerenderMainStorage(body); syncLocSelect();
              if (RF.panels && RF.panels.syncFromSettings) RF.panels.syncFromSettings();
            } catch (e) { toast(RF.err(e), 'error'); }
            return;
          }
        }, bodyEvents);

        body.addEventListener('click', async (ev) => {
          const rm = ev.target.closest('[data-rm-folder]');
          if (rm) {
            try {
              const folders = await invoke('remove_folder', { folderId: rm.dataset.rmFolder });
              S.folders = folders;
              const boot = await invoke('get_bootstrap');
              S.folders = boot.folders; S.currentFolder = boot.current_folder; S.settings = boot.settings;
              RF.library.renderStorage();
              await RF.library.refreshFiles();
              renderFolderList(body);
              if (RF.panels && RF.panels.syncFromSettings) RF.panels.syncFromSettings();
              toast(t('folder_removed'), 'info');
            } catch (e) { toast(RF.err(e), 'error'); }
            return;
          }
          if (ev.target.closest('#msAccess')) {
            try { await invoke('open_all_files_access_settings'); } catch (e) { toast(RF.err(e), 'error'); }
            return;
          }
          if (ev.target.closest('#msChoose')) {
            const btn = ev.target.closest('#msChoose');
            btn.disabled = true;
            await RF.library.chooseMainStorage();
            await syncMainUi();
            return;
          }
          if (ev.target.closest('#msClear')) {
            const btn = ev.target.closest('#msClear');
            btn.disabled = true;
            await RF.library.clearMainStorage();
            await syncMainUi();
            return;
          }
          if (ev.target.closest('#msCopyAll')) {
            const btn = ev.target.closest('#msCopyAll');
            const label = btn.querySelector('span');
            const old = label ? label.textContent : '';
            btn.disabled = true;
            if (label) label.textContent = t('ms_copying');
            await RF.library.exportAllToMain();
            btn.disabled = false;
            if (label) label.textContent = old;
            return;
          }
          if (ev.target.closest('#stAddFolder')) {
            try {
              const f = await invoke('add_folder');
              if (f) {
                const boot = await invoke('get_bootstrap');
                S.folders = boot.folders; S.currentFolder = boot.current_folder; S.settings = boot.settings;
                RF.library.renderStorage();
                await RF.library.refreshFiles();
                renderFolderList(body);
                if (RF.panels && RF.panels.syncFromSettings) RF.panels.syncFromSettings();
                toast(t('folder_added'), 'ok');
              }
            } catch (e) { toast(RF.err(e), 'error'); }
            return;
          }
          if (ev.target.closest('#stConsolidate')) {
            const btn = ev.target.closest('#stConsolidate');
            btn.disabled = true;
            const res = await RF.library.consolidate(true);
            btn.disabled = false;
            if (res) {
              if (res.errors && res.errors.length) toast(t('set_consolidated_err', res.moved, res.errors.length), 'warn');
              else toast(t('set_consolidated', res.moved), 'ok');
            }
            return;
          }
          const tp = ev.target.closest('[data-theme-pick]');
          if (tp) {
            const v = Number(tp.dataset.themePick);
            S.settings.pref_theme = v;
            RF.applyTheme();
            body.querySelectorAll('[data-theme-pick]').forEach((b) => b.classList.toggle('on', Number(b.dataset.themePick) === v));
            try { await RF.saveSettings({ pref_theme: v }); } catch (e) { toast(RF.err(e), 'error'); }
            return;
          }
          const lc = ev.target.closest('[data-lang]');
          if (lc) {
            const v = Number(lc.dataset.lang);
            S.settings.pref_language = v;
            try { await RF.saveSettings({ pref_language: v }); } catch (e) { toast(RF.err(e), 'error'); }
            RF.applyLanguage();
            // Rebuild modal in the new language, staying on Interface
            RF.closeModal(true);
            D.settings('interface');
            return;
          }
        }, bodyEvents);
      },
      onClose: () => {
        if (settingsAbort) { try { settingsAbort.abort(); } catch (_) {} settingsAbort = null; }
      }
    });
  };
})();
