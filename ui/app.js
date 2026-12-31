/* Recorder Pro — app: boot, wiring, recovery, keyboard shortcuts, global error handling */
'use strict';
(() => {
  const RF = window.RF;
  const S = RF.state;
  const { $, $$, t, icon, toast, esc, invoke } = RF;

  Object.assign(RF.CUSTOM_EN, {
    boot_loading: 'Starting…', boot_error: 'Could not start the engine.',
    recover_found_1: '1 recording was recovered after an unexpected shutdown:', recover_found_n: '%d recordings were recovered after an unexpected shutdown:',
    recover_moved: 'They were rescued from the temporary cache and moved to the private folder.',
    recover_open_private: 'Open private folder'
  });

  /* ------------------------------ recovery modal ------------------------------ */
  RF.showRecovery = (files) => {
    if (!files || !files.length) return;
    const sig = files.join('|');
    if (S.lastRecoveredShown === sig && S.modalOpen) return;
    S.lastRecoveredShown = sig;
    const list = files.slice(0, 8).map((f) => `<li><code>${esc(RF.baseName(f))}</code></li>`).join('');
    const more = files.length > 8 ? `<li class="note">+${files.length - 8}…</li>` : '';
    RF.closeModal(true);
    RF.openModal({
      title: files.length === 1 ? t('recover_title') : t('recover_title_n', files.length),
      icon: 'shield',
      body: `<p class="lead">${esc(t('recover_moved'))}</p>
        <ul class="recover-list">${list}${more}</ul>`,
      foot: `<button class="btn ghost" data-act="dismiss">${esc(t('recover_dismiss'))}</button>
             <button class="btn primary" data-act="open">${icon('folder-open', 'sm')}<span>${esc(t('recover_open'))}</span></button>`,
      onClose: () => { invoke('clear_recovered').catch(() => {}); },
      onOpen: (body, foot, close) => {
        foot.querySelector('[data-act="dismiss"]').addEventListener('click', () => { invoke('clear_recovered').catch(() => {}); close(); });
        foot.querySelector('[data-act="open"]').addEventListener('click', async () => {
          invoke('clear_recovered').catch(() => {});
          close();
          const internal = S.folders.find((f) => f.kind === 'internal') || S.folders[0];
          if (internal && RF.library) await RF.library.selectFolder(internal.id);
        });
      }
    });
  };

  /* ------------------------------ language hook ------------------------------ */
  RF.onLanguageChanged = () => {
    if (RF.library) {
      RF.library.syncSortSelect();
      RF.library.renderStorage();
      RF.library.updateSelectionBar();
      RF.library.updateClipboardBar();
      RF.library.renderFileList();
    }
    if (RF.deck) RF.deck.refreshLabels();
    if (RF.panels) RF.panels.onLanguageChanged();
    if (RF.mobile) RF.mobile.onLanguageChanged();
    applyStaticTooltips();
  };

  function applyStaticTooltips() {
    const map = {
      '#btnMeta': 'metadata', '#btnMore': 'more_actions', '#btnStop': 'stop', '#btnPrevMarker': 'markers', '#btnNextMarker': 'markers',
      '#clearClipboardBtn': 'clipboard_clear', '#opCancel': 'cancel'
    };
    Object.entries(map).forEach(([sel, key]) => { const el = $(sel); if (el && el.tagName === 'BUTTON') el.title = t(key); });
    const addMk = $('#addMarkerBtn'); if (addMk) addMk.title = t('add_marker');
    const imp = $('#importBtn'); if (imp) imp.title = t('import_media');
    const af = $('#addFolderBtn'); if (af) af.title = t('new_folder');
    const sb = $('#settingsBtn'); if (sb) sb.title = t('settings_title');
  }

  /* ------------------------------ keyboard shortcuts ------------------------------ */
  function isTyping(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') return !['range', 'checkbox', 'radio', 'button', 'submit'].includes((el.type || 'text').toLowerCase());
    return false;
  }

  function onKeyDown(ev) {
    const st = S.status || {};
    const live = !!(st.recording || st.previewing);
    if (ev.key === 'Escape') {
      if (S.modalOpen) { ev.preventDefault(); RF.closeModal(); return; }
      const ctx = $('#contextMenu'); if (ctx && !ctx.hidden) { RF.library.hideContextMenu(); return; }
      const sm = $('#storageMenu'); if (sm && !sm.hidden) { RF.library.setStorageMenu(false); return; }
      const pop = $('#markerPopover'); if (pop && !pop.hidden) { RF.wave.closeMarkerPopover(); return; }
      if (document.body.dataset.sheet) { ev.preventDefault(); RF.mobile.closeSheet(); return; }
      if (document.body.dataset.micOpen) { ev.preventDefault(); RF.mobile.closeMicDesktop(); return; }
      if (live) { if (st.previewing) { ev.preventDefault(); RF.deck.stopRecording(); } return; }
      if (RF.state.drag) { RF.state.drag = null; return; }
      if (st.playback && (st.playback.playing || (st.playback.position_ms || 0) > 0)) { ev.preventDefault(); RF.deck.stopPlayback(); return; }
      if (S.selActive) { ev.preventDefault(); RF.wave.clearSelection(); return; }
      return;
    }
    if (S.modalOpen || isTyping(document.activeElement)) return;
    if (document.body.dataset.micOpen) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

    switch (ev.key) {
      case ' ':
        ev.preventDefault();
        if (ev.repeat) return;
        if (live) RF.deck.togglePauseRecording();
        else if (S.activePath) RF.deck.togglePlayPause();
        else RF.deck.startRecording();
        break;
      case 'r': case 'R':
        ev.preventDefault();
        if (ev.repeat) return;
        if (live) RF.deck.stopRecording(); else RF.deck.startRecording();
        break;
      case 's': case 'S':
        if (st.recording && !st.previewing && !ev.repeat) { ev.preventDefault(); RF.deck.splitRecording(); }
        break;
      case 'm': case 'M':
        if (S.activePath && !live && S.durationMs && !ev.repeat) { ev.preventDefault(); RF.wave.addMarkerAt(RF.wave.currentPosMs()); }
        break;
      case 'ArrowLeft':
        if (S.activePath && !live) { ev.preventDefault(); RF.deck.seekTo((RF.wave.currentPosMs() || 0) - (ev.shiftKey ? 5000 : 1000)); }
        break;
      case 'ArrowRight':
        if (S.activePath && !live) { ev.preventDefault(); RF.deck.seekTo((RF.wave.currentPosMs() || 0) + (ev.shiftKey ? 5000 : 1000)); }
        break;
      case 'Home':
        if (S.activePath && !live) { ev.preventDefault(); RF.deck.seekTo(0); }
        break;
      case 'End':
        if (S.activePath && !live) { ev.preventDefault(); RF.deck.seekTo(S.durationMs); }
        break;
      case 'Delete':
        if (S.selectMode && S.selected.size) { ev.preventDefault(); RF.library.deletePaths(RF.library.selectedPaths()); }
        break;
      default: break;
    }
  }

  /* ------------------------------ Android / mobile adaptations ------------------------------ */
  function applyPlatformUI() {
    if (!RF.isAndroid) return;
    // These actions depend on desktop OS dialogs / shell integration.
    ['#importBtn', '#addFolderBtn'].forEach((sel) => {
      const el = $(sel); if (el) el.style.display = 'none';
    });
    const foot = $('.sidebar-foot'); if (foot) foot.classList.add('solo');
    // "Show in folder" is desktop-only; on Android the same tile opens the recording in another
    // installed app (music player, file manager…) through the system "Open with" chooser.
    $$('#toolGrid [data-action="reveal"]').forEach((el) => {
      el.style.display = '';
      el.dataset.action = 'openwith';
      const ic = el.querySelector('.tool-ico'); if (ic) ic.innerHTML = icon('popout', 'sm');
      const lbl = el.querySelector('span:last-child');
      if (lbl) { lbl.dataset.i18n = 'open_with'; lbl.textContent = t('open_with'); }
      el.dataset.i18nTitle = 'open_with_hint';
      el.title = t('open_with_hint');
      el.setAttribute('aria-label', t('open_with'));
    });
    const mp = $('#mtPick'); // metadata dialog is built on demand; flag handled in metadata.js
    if (mp) mp.style.display = 'none';
  }

  /* ------------------------------ global wiring ------------------------------ */
  function bindGlobalUI() {
    applyPlatformUI();
    const mc = $('#modalClose');
    if (mc) mc.addEventListener('click', () => RF.closeModal());
    const mb = $('#modalBackdrop');
    if (mb) mb.addEventListener('mousedown', (ev) => { if (ev.target === mb) RF.closeModal(); });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('focus', () => { if (S.booted && RF.deck) RF.deck.refreshStatus(); });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && S.booted && RF.deck) RF.deck.refreshStatus();
    });

    let lastErrAt = 0, lastErrMsg = '';
    const reportError = (msg) => {
      const now = Date.now();
      if (msg === lastErrMsg && now - lastErrAt < 5000) return;
      lastErrAt = now; lastErrMsg = msg;
      if (RF.toast) RF.toast(msg, 'error', 5200);
    };
    window.addEventListener('error', (ev) => {
      if (ev && ev.message) reportError(ev.message);
    });
    window.addEventListener('unhandledrejection', (ev) => {
      const r = ev && ev.reason;
      if (r && r.message) reportError(r.message);
    });
    applyStaticTooltips();
  }

  /* ------------------------------ boot ------------------------------ */
  // On Android the WebView can finish loading a moment before the Rust setup has managed the
  // app state (device scanning happens first). Retry the first command instead of failing boot.
  async function bootstrapWithRetry(bootSub) {
    let lastErr = null;
    for (let i = 0; i < 120; i++) {
      try { return await invoke('get_bootstrap'); }
      catch (e) {
        lastErr = e;
        if (!/not managed/i.test(String(RF.err(e) || ''))) throw e;
        if (bootSub) bootSub.textContent = t('boot_loading');
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    throw lastErr;
  }

  async function boot() {
    const bootSub = $('#bootSub');
    if (bootSub) bootSub.textContent = t('boot_loading');

    // Theme hook: invalidate waveform palette + redraw whenever applied
    const baseApplyTheme = RF.applyTheme;
    RF.applyTheme = () => {
      baseApplyTheme();
      if (RF.wave) { RF.wave.invalidatePalette(); RF.wave.drawSoon(); }
    };

    try {
      RF.library.init();
      RF.wave.init();
      RF.deck.init();
      RF.panels.init();
      if (RF.mobile) RF.mobile.init();
      bindGlobalUI();
    } catch (e) {
      console.error('init failed', e);
      toast(`${t('boot_failed')}: ${RF.err(e)}`, 'error', 7000);
      return;
    }

    try {
      const b = await bootstrapWithRetry(bootSub);
      S.boot = b;
      S.settings = b.settings || {};
      S.folders = b.folders || [];
      S.currentFolder = b.current_folder || null;
      S.sort = S.settings.pref_sort || 'date_desc';
      if ($('#versionBadge') && b.app_version) $('#versionBadge').textContent = 'v' + b.app_version;
      S.lang = Number(S.settings.pref_language || 1);
      S.theme = Number(S.settings.pref_theme || 1);
      RF.applyTheme();
      RF.applyLanguage();

      // Sync runtime settings with backend (volume, loop/invert, backing track)
      invoke('set_volume', { value: Number(S.settings.volumevalue === undefined ? 100 : S.settings.volumevalue) }).catch(() => {});
      invoke('set_playback_loop', { loopSel: !!S.settings.loopvalue, invert: !!S.settings.invertvalue }).catch(() => {});
      if (S.settings.backing_track) invoke('set_backing_track', { path: S.settings.backing_track }).catch(() => {});

      RF.library.syncSortSelect();
      if (RF.mobile && RF.mobile.loadMicDevices) RF.mobile.loadMicDevices(false);
      await RF.library.refreshFiles();
      S.booted = true;
      const app = $('#app'); if (app) app.dataset.boot = 'ready';
      RF.deck.startPolling();

      const first = RF.library.visibleEntries()[0];
      if (first) await RF.deck.openEntry(first);
      else RF.deck.refreshStatus();

      if (b.recovered && b.recovered.length) RF.showRecovery(b.recovered);
      if (!b.ffmpeg_ok) toast(t('ffmpeg_missing_msg'), 'error', 6000);

      const splash = $('#bootSplash');
      if (splash) { splash.classList.add('gone'); setTimeout(() => { try { splash.remove(); } catch (_) {} }, 480); }
    } catch (e) {
      console.error('boot failed', e);
      const app = $('#app'); if (app) app.dataset.boot = 'error';
      if (bootSub) bootSub.textContent = `${t('boot_failed')}: ${RF.err(e)}`;
      toast(`${t('boot_failed')}: ${RF.err(e)}`, 'error', 7000);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
