/* Recorder Pro - compact (phone/tablet portrait) mode controller: bottom sheets, mic switcher, edit mode */
'use strict';
(() => {
  const RF = window.RF;
  const { $, t, icon, esc, toast } = RF;
  const S = RF.state;

  const QUERY = '(max-width: 900px) and (orientation: portrait), (max-width: 1000px) and (max-height: 520px)';
  let micReq = 0;
  const M = (RF.mobile = {
    mq: null,
    _bound: false,
    editMode: false,
    micLoading: false,
    micLoaded: false,
    micError: '',

    isCompact() {
      return document.documentElement.classList.contains('compact');
    },

    matches() {
      try { return window.matchMedia(QUERY).matches; } catch (_) { return false; }
    },

    sync() {
      const on = this.matches();
      document.documentElement.classList.toggle('compact', on);
      if (!on) {
        this.closeSheet();
        if (this.editMode) this.setEditMode(false);
        // Safety net: make sure the tools panel lives in the dock again on desktop.
        const mount = $('#compactEditMount'), panel = $('#panel-tools'), body = $('#dockBody');
        if (mount && panel && mount.contains(panel) && body) {
          const conv = $('#panel-convert');
          body.insertBefore(panel, conv && conv.parentElement === body ? conv : null);
        }
      } else {
        this.closeMicDesktop();
        // Desktop-only popovers do not belong on the compact layout.
        if (RF.library) { RF.library.hideContextMenu(); RF.library.setStorageMenu(false); }
      }
    },

    openSheet(name) {
      if (!this.isCompact()) return;
      if (name !== 'library' && name !== 'options' && name !== 'mic') return;
      if (name === 'options' && this.editMode) this.setEditMode(false, { keepSheet: true });
      document.body.dataset.sheet = name;
      if (name === 'options' && RF.panels && RF.panels.onSheetOpen) RF.panels.onSheetOpen();
      if (name === 'library' && RF.wave) RF.wave.closeMarkerPopover();
      if (name === 'mic') { this.renderMic(); this.loadMicDevices(); }
      const active = name === 'library' ? $('#sidebar') : name === 'mic' ? $('#micSheet') : $('#dock');
      if (active) active.scrollTop = 0;
    },

    closeSheet() {
      if (document.body.dataset.sheet) delete document.body.dataset.sheet;
      this.closeMicDesktop();
    },

    toggleLibrary() {
      if (!this.isCompact()) return;
      if (document.body.dataset.sheet === 'library') this.closeSheet();
      else this.openSheet('library');
    },

    toggleOptions() {
      if (!this.isCompact()) return;
      if (document.body.dataset.sheet === 'options') this.closeSheet();
      else {
        if (RF.panels && RF.panels.ensureTab) RF.panels.ensureTab(S.tab || 'record');
        this.openSheet('options');
      }
    },

    toggleMic() {
      if (this.isCompact()) {
        if (document.body.dataset.sheet === 'mic') this.closeSheet();
        else this.openSheet('mic');
        return;
      }
      if (document.body.dataset.micOpen) this.closeMicDesktop();
      else this.openMicDesktop();
    },

    openMicDesktop() {
      if (this.isCompact()) return;
      document.body.dataset.micOpen = '1';
      if (RF.wave) RF.wave.closeMarkerPopover();
      const btn = $('#btnMicDesktop');
      if (btn) btn.setAttribute('aria-expanded', 'true');
      this.renderMic();
      this.loadMicDevices();
      const sheet = $('#micSheet');
      if (sheet) sheet.scrollTop = 0;
      const done = $('#micDone');
      if (done) setTimeout(() => { try { done.focus(); } catch (_) {} }, 50);
    },

    closeMicDesktop() {
      if (document.body.dataset.micOpen) delete document.body.dataset.micOpen;
      const btn = $('#btnMicDesktop');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    },

    /* ------------------------------ portrait edit mode ------------------------------ */
    toggleEditMode() {
      if (!this.isCompact()) return;
      this.setEditMode(!this.editMode);
    },

    setEditMode(on, opts = {}) {
      const want = !!on && this.isCompact();
      const changed = this.editMode !== want;
      this.editMode = want;
      S.editMode = want;
      document.documentElement.classList.toggle('edit-mode', want);
      if ('editMode' in document.body.dataset) document.body.dataset.editMode = want ? 'on' : 'off';
      const sec = $('#compactEdit'); if (sec) sec.hidden = !want;
      const btn = $('#mobEdit');
      if (btn) { btn.classList.toggle('active', want); btn.setAttribute('aria-pressed', want ? 'true' : 'false'); }
      const mount = $('#compactEditMount'), panel = $('#panel-tools'), body = $('#dockBody');
      if (!mount || !panel || !body) return;
      if (want) {
        if (!opts.keepSheet) this.closeSheet();
        if (RF.panels && RF.panels.ensureTab) RF.panels.ensureTab('tools');
        if (panel.parentElement !== mount) mount.appendChild(panel);
        if (RF.wave && RF.wave.updateSelectionUI) RF.wave.updateSelectionUI();
      } else {
        const conv = $('#panel-convert');
        if (panel.parentElement !== body) body.insertBefore(panel, conv && conv.parentElement === body ? conv : null);
      }
      if (changed) {
        // Re-measure the waveform canvas as the showcase shrinks or grows.
        const redraw = () => { if (RF.wave) { RF.wave.invalidatePalette(); RF.wave.drawSoon(); } };
        requestAnimationFrame(redraw);
        setTimeout(redraw, 150);
        setTimeout(redraw, 380);
      }
    },

    /* ------------------------------ library badge ------------------------------ */
    updateCount() {
      const n = (S.entries || []).length;
      const txt = n > 99 ? '99+' : String(n);
      const mb = $('#mobLibCount'); if (mb) { mb.textContent = txt; mb.hidden = n === 0; }
    },

    /* ------------------------------ microphone switcher ------------------------------ */
    updateMicButton() {
      const btn = $('#btnMicMobile');
      const desk = $('#btnMicDesktop');
      const info = S.mic || {};
      const st = S.status || {};
      const dev = st.input_device || info.active || (S.boot && (S.boot.input_hint || (S.boot.inputs || [])[0])) || '';
      const label = `${t('mic_title')}${dev ? ': ' + dev : ''}`;
      const custom = !!(info.devices && info.devices.length && info.using_default === false);
      if (btn) {
        if (btn.title !== label) btn.title = label;
        if (btn.getAttribute('aria-label') !== label) btn.setAttribute('aria-label', label);
        btn.classList.toggle('has-custom', custom);
      }
      const nameEl = $('#micPickerName');
      if (nameEl) {
        const shown = dev || t('mic_default_short');
        if (nameEl.textContent !== shown) nameEl.textContent = shown;
      }
      if (desk) {
        if (desk.title !== label) desk.title = label;
        if (desk.getAttribute('aria-label') !== label) desk.setAttribute('aria-label', label);
        desk.classList.toggle('has-custom', custom);
      }
      const tips = $('#btnMicTips');
      if (tips) {
        const tipLabel = t('mic_tips_btn');
        if (tips.title !== tipLabel) tips.title = tipLabel;
        if (tips.getAttribute('aria-label') !== tipLabel) tips.setAttribute('aria-label', tipLabel);
      }
    },

    async loadMicDevices(announce) {
      const token = ++micReq;
      this.micLoading = true;
      this.micError = '';
      this.renderMic();
      try {
        const info = await RF.invoke('list_input_devices');
        if (token !== micReq) return;
        S.mic = info || {};
        this.micLoaded = true;
        this.micLoading = false;
      } catch (e) {
        if (token !== micReq) return;
        this.micLoading = false;
        this.micError = RF.err(e);
        if (announce) toast(t('mic_scan_fail', this.micError), 'error', 4200);
      }
      this.renderMic();
      this.updateMicButton();
    },

    renderMic() {
      const cur = $('#micCurrent'), list = $('#micList');
      if (!cur && !list) return;
      const info = S.mic || {};
      const st = S.status || {};
      const live = !!(st.recording || st.previewing);
      const def = info.default_name || '';
      const active = info.active || st.input_device || (S.boot && S.boot.input_hint) || def;
      if (cur) {
        cur.innerHTML = `<div class="mic-current-label">${esc(t(live ? 'mic_in_use' : 'mic_pick'))}</div>
          <div class="mic-current-name">${esc(active || def || '-')}</div>
          ${live ? `<div class="mic-live-note">${esc(t('mic_live_note'))}</div>` : ''}`;
      }
      if (!list) return;
      if (this.micLoading && !this.micLoaded) {
        list.innerHTML = `<div class="mic-empty">${esc(t('mic_loading'))}</div>`;
        return;
      }
      if (this.micError && !this.micLoaded) {
        list.innerHTML = `<div class="mic-empty">${esc(t('mic_scan_fail', this.micError))}</div>`;
        return;
      }
      const devices = (info.devices || []).filter((n) => n && n !== def);
      const usingDefault = info.using_default !== false || !info.selected;
      const row = (value, title, sub, selected, inUse) => `<button type="button" class="mic-row${selected ? ' selected' : ''}" data-mic="${esc(value)}" aria-pressed="${selected ? 'true' : 'false'}">
        <span class="mic-row-ico">${icon('mic', 'sm')}</span>
        <span class="mic-row-copy"><span class="mic-row-name">${esc(title)}</span><span class="mic-row-sub">${esc(sub)}</span></span>
        ${inUse ? `<span class="mic-badge">${esc(t('mic_in_use'))}</span>` : ''}
        <span class="mic-row-check">${selected ? icon('check', 'sm') : ''}</span>
      </button>`;
      let html = row('', t('mic_system_default'), def || t('mic_default_short'), usingDefault, !!(active && active === def));
      for (const name of devices) {
        html += row(name, name, t('mic_title'), !usingDefault && info.selected === name, !!(active && active === name));
      }
      if (!(info.devices || []).length) html += `<div class="mic-empty">${esc(t('mic_empty'))}</div>`;
      list.innerHTML = html;
    },

    async selectMic(name) {
      try {
        const info = await RF.invoke('set_input_device', { name: name || '' });
        S.mic = info || S.mic || {};
        this.micLoaded = true;
        this.micError = '';
        if (S.settings) S.settings.pref_input_device = (info && info.using_default) ? '' : ((info && info.selected) || '');
        if (S.boot && info && info.selected) S.boot.input_hint = info.selected;
        this.renderMic();
        this.updateMicButton();
        const label = info && info.using_default ? t('mic_system_default') : ((info && info.selected) || name);
        toast(t('mic_changed', label), 'ok', 2400);
        if (RF.deck && RF.deck.refreshStatus) RF.deck.refreshStatus();
      } catch (e) {
        toast(RF.err(e), 'error', 4400);
        this.loadMicDevices(false);
      }
    },

    onOpenEntry() {
      if (this.isCompact()) this.closeSheet();
    },

    onLanguageChanged() {
      this.updateCount();
      this.updateMicButton();
      const btn = $('#mobEdit'); if (btn) btn.title = t('edit_tools');
      if (document.body.dataset.sheet === 'mic' || document.body.dataset.micOpen || S.mic) this.renderMic();
    },

    init() {
      if (this._bound) return;
      this._bound = true;
      try { this.mq = window.matchMedia(QUERY); this.mq.addEventListener('change', () => this.sync()); } catch (_) {}
      window.addEventListener('resize', RF.debounce(() => this.sync(), 80));
      window.addEventListener('orientationchange', () => setTimeout(() => this.sync(), 160));

      // Icons for the compact-only controls + the desktop microphone picker
      const setIco = (sel, name) => { const el = $(sel); if (el) el.innerHTML = RF.icon(name, 'sm'); };
      setIco('#icoMicMobile', 'mic');
      setIco('#icoMicDesktop', 'mic');
      setIco('#icoMicChev', 'chevron-down');
      setIco('#icoMicTips', 'info');
      setIco('#icoSetMobile', 'sliders');
      setIco('#icoLibClose', 'x');
      setIco('#icoMicClose', 'x');
      setIco('#icoDockClose', 'x');
      setIco('#icoMobNew', 'record');
      setIco('#icoMobLib', 'folder');
      setIco('#icoMobEdit', 'scissors');
      setIco('#icoMobOpt', 'sliders');
      RF.initIcons($('#micSheet'));
      const nice = (sel, key) => { const el = $(sel); if (el) { el.title = t(key); el.setAttribute('aria-label', t(key)); } };
      nice('#libClose', 'close_btn'); nice('#dockClose', 'close_btn');
      nice('#micClose', 'close_btn'); nice('#micDone', 'done');
      nice('#btnSettingsMobile', 'menu4');
      nice('#mobNew', 'record'); nice('#mobLibrary', 'mob_library'); nice('#mobEdit', 'edit_tools'); nice('#mobOptions', 'mob_options');
      nice('#micRescan', 'mic_rescan');
      // The microphone-effects tip targets Windows Settings, so only show it on Windows desktop.
      const tipsBtn = $('#btnMicTips');
      if (tipsBtn) tipsBtn.hidden = !RF.isWindows;
      const linuxNote = $('#micLinuxNote');
      if (linuxNote) linuxNote.hidden = !RF.isLinux;
      this.updateMicButton();

      const on = (sel, fn) => { const el = $(sel); if (el) el.addEventListener('click', fn); };
      on('#mobNew', () => { if (RF.deck) RF.deck.startRecording(); });
      on('#mobLibrary', () => this.toggleLibrary());
      on('#mobEdit', () => this.toggleEditMode());
      on('#mobOptions', () => this.toggleOptions());
      on('#compactEditDone', () => this.setEditMode(false));
      on('#btnMicMobile', () => this.toggleMic());
      on('#btnMicDesktop', () => this.toggleMic());
      on('#btnMicTips', () => { if (RF.dialogs && RF.dialogs.micTips) RF.dialogs.micTips(); });
      on('#btnSettingsMobile', () => RF.dialogs.settings('storage'));
      on('#libClose', () => this.closeSheet());
      on('#dockClose', () => this.closeSheet());
      on('#micClose', () => this.closeSheet());
      on('#micDone', () => this.closeSheet());
      on('#micRescan', () => this.loadMicDevices(true));
      on('#sheetScrim', () => this.closeSheet());
      on('#mobNew', () => { if (this.isCompact()) this.closeSheet(); });
      const micList = $('#micList');
      if (micList) micList.addEventListener('click', (ev) => {
        const row = ev.target.closest ? ev.target.closest('[data-mic]') : null;
        if (!row) return;
        this.selectMic(row.dataset.mic || '');
      });
      this.sync();
      this.updateCount();
    }
  });

  // Apply the compact class as early as possible (before first paint) to avoid layout flash.
  try { M.sync(); } catch (_) {}
})();
