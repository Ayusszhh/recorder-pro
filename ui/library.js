/* Recorder Pro — library: folders, file list, selection, clipboard, context menu, basic file ops */
'use strict';
(() => {
  const RF = window.RF;
  const S = RF.state;
  const { $, $$, t, icon, toast, esc, invoke } = RF;

  const lib = (RF.library = {});
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  lib.folderLabel = (f) => {
    if (!f) return '';
    if (f.kind === 'internal' || f.kind === 'external' || f.kind === 'music' || f.kind === 'recordings') return t('storage_short_' + f.kind);
    return f.name;
  };
  lib.folderIcon = (kind) => ({ internal: 'internal', external: 'external', music: 'music', recordings: 'recordings' }[kind] || 'folder');

  lib.visibleEntries = () => {
    const q = (S.query || '').trim().toLowerCase();
    let list = S.entries.slice();
    if (q) list = list.filter((e) => e.name.toLowerCase().includes(q) || (e.stem || '').toLowerCase().includes(q));
    const dir = S.sort.endsWith('_asc') ? 1 : -1;
    const key = S.sort.replace(/_(asc|desc)$/, '');
    list.sort((a, b) => {
      if (key === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) * dir;
      if (key === 'size') return (a.size - b.size) * dir;
      return ((a.modified_ms - b.modified_ms) || a.name.localeCompare(b.name)) * dir;
    });
    return list;
  };

  /* ------------------------------ storage switcher ------------------------------ */
  lib.renderStorage = () => {
    const f = S.currentFolder;
    $('#storageIcon').innerHTML = icon(lib.folderIcon(f ? f.kind : 'music'), 'lg');
    $('#storageName').textContent = f ? lib.folderLabel(f) : t('storage_short_music');
    $('#storagePath').textContent = f ? f.path : '—';
    $('#storagePath').title = f ? f.path : '';
    lib.renderStorageMenu();
  };

  lib.renderStorageMenu = () => {
    const menu = $('#storageMenu');
    const items = S.folders.filter((f) => f.kind !== 'main').map((f) => {
      const active = S.currentFolder && f.id === S.currentFolder.id;
      return `<button class="storage-option ${active ? 'active' : ''}" data-folder-id="${esc(f.id)}" role="option" aria-selected="${active}">
        <span class="st-ico">${icon(lib.folderIcon(f.kind), 'sm')}</span>
        <span class="st-copy">
          <span class="st-name">${esc(lib.folderLabel(f))}${f.kind === 'custom' ? `<span class="storage-tag">${esc(t('folder_name'))}</span>` : ''}</span>
          <span class="st-path">${esc(f.path)}</span>
        </span>
        ${f.removable ? `<span class="st-remove" data-remove-folder="${esc(f.id)}" role="button" title="${esc(t('delete'))}">${icon('x', 'sm')}</span>` : ''}
      </button>`;
    }).join('');
    const mainHtml = RF.isAndroid ? (() => {
      const cur = lib.mainStorage();
      const mainActive = S.currentFolder && S.currentFolder.kind === 'main';
      return `<div class="storage-sep"></div>
      <button class="storage-option main-storage-option${cur.uri ? ' has-folder' : ''}${mainActive ? ' active' : ''}" data-main-storage role="button" aria-selected="${mainActive ? 'true' : 'false'}">
        <span class="st-ico">${icon('folder', 'sm')}</span>
        <span class="st-copy">
          <span class="st-name">${esc(t('main_storage_card'))}${cur.uri ? '' : `<span class="storage-tag">${esc(t('main_storage_not_set'))}</span>`}</span>
          <span class="st-path">${esc(cur.uri ? (cur.path || cur.name) : t('main_storage_choose_short'))}</span>
        </span>
      </button>`;
    })() : '';
    menu.innerHTML = items + mainHtml + `<div class="storage-sep"></div>
      <button class="storage-add" data-add-folder>${icon('plus', 'sm')}<span>${esc(t('new_folder'))}</span></button>
      <button class="storage-add" data-consolidate style="color:var(--ink-2)">${icon('import', 'sm')}<span>${esc(t('set_consolidate'))}</span></button>`;
  };

  lib.setStorageMenu = (open) => {
    const menu = $('#storageMenu');
    const btn = $('#storageBtn');
    if (open) lib.renderStorageMenu();
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  lib.selectFolder = async (folderId) => {
    if (S.status && (S.status.recording || S.status.previewing || S.status.saving)) {
      toast(t('stop_recording_first') || 'Stop recording before changing folders.', 'warn');
      return;
    }
    try {
      const f = await invoke('select_folder', { folderId });
      S.currentFolder = f;
      S.settings.pref_limit_to_sdcard_new = ({ internal: 1, external: 2, music: 3, recordings: 4 })[f.kind] || S.settings.pref_limit_to_sdcard_new;
      if (f.kind === 'main') S.settings.pref_main_auto = true;
      else if (S.settings.pref_main_tree) S.settings.pref_main_auto = false;
      if (S.mainStorage) S.mainStorage.auto = S.settings.pref_main_auto !== false;
      lib.setStorageMenu(false);
      await lib.refreshFiles();
      if (RF.panels && RF.panels.syncLocationSelect) RF.panels.syncLocationSelect();
    } catch (e) { toast(RF.err(e), 'error'); }
  };

  lib.addFolder = async () => {
    try {
      const f = await invoke('add_folder');
      if (!f) return;
      lib.setStorageMenu(false);
      const boot = await invoke('get_bootstrap');
      S.folders = boot.folders; S.currentFolder = boot.current_folder; S.settings = boot.settings;
      S.sort = S.settings.pref_sort || S.sort;
      await lib.refreshFiles();
      lib.renderStorage();
      toast(t('folder_added'), 'ok');
      if (RF.panels && RF.panels.syncLocationSelect) RF.panels.syncLocationSelect();
    } catch (e) { toast(RF.err(e), 'error'); }
  };

  lib.removeFolder = async (folderId) => {
    try {
      const folders = await invoke('remove_folder', { folderId });
      S.folders = folders;
      const boot = await invoke('get_bootstrap');
      S.folders = boot.folders; S.currentFolder = boot.current_folder; S.settings = boot.settings;
      lib.renderStorage();
      await lib.refreshFiles();
      toast(t('folder_removed'), 'info');
      if (RF.panels && RF.panels.syncLocationSelect) RF.panels.syncLocationSelect();
    } catch (e) { toast(RF.err(e), 'error'); }
  };

  lib.consolidate = async (silent) => {
    try {
      const res = await invoke('consolidate_private_recordings');
      if (res.errors && res.errors.length) toast(t('set_consolidated_err', res.moved, res.errors.length), 'warn');
      else if (!silent) toast(t('set_consolidated', res.moved), 'ok');
      await lib.refreshFiles();
      return res;
    } catch (e) { if (!silent) toast(RF.err(e), 'error'); }
  };

  /* ------------------------------ Android main storage (shared folder) ------------------------------ */
  const applyMainInfo = (info) => {
    if (!info) return;
    const auto = info.auto !== false;
    S.mainStorage = {
      uri: info.uri || '', name: info.name || '', path: info.path || '', fs: info.fs || '',
      auto, access: !!info.access, direct: !!info.direct,
    };
    if (!S.settings) S.settings = {};
    S.settings.pref_main_tree = info.uri || '';
    S.settings.pref_main_name = info.name || '';
    S.settings.pref_main_path = info.path || '';
    S.settings.pref_main_fs = info.fs || '';
    S.settings.pref_main_auto = auto;
  };
  lib.applyMainInfo = applyMainInfo;
  lib.mainStorage = () => {
    if (S.mainStorage) return S.mainStorage;
    const s = S.settings || {};
    const uri = s.pref_main_tree || '';
    const fsPath = s.pref_main_fs || '';
    return { uri, name: s.pref_main_name || '', path: s.pref_main_path || '', fs: fsPath, auto: s.pref_main_auto !== false, access: false, direct: false };
  };
  // True when the path already lives inside the chosen main storage folder.
  lib.inMainStorage = (path) => {
    const base = String(lib.mainStorage().fs || '').replace(/\/+$/, '');
    if (!base || !path) return false;
    const p = String(path).replace(/\\/g, '/').replace(/\/+$/, '');
    return p === base || p.startsWith(base + '/');
  };
  // Re-reads the main storage state from the backend (also syncs the folder after access is granted).
  lib.refreshMainStorage = async () => {
    if (!RF.isAndroid) return null;
    try {
      const info = await invoke('get_main_storage');
      applyMainInfo(info);
      return info;
    } catch (_) { return null; }
  };
  // Pulls folders + current folder + settings after the backend changed them (folder added/removed).
  const reloadAfterMainChange = async () => {
    try {
      const boot = await invoke('get_bootstrap');
      S.folders = boot.folders;
      S.currentFolder = boot.current_folder;
      S.settings = boot.settings;
      const ms = S.mainStorage;
      if (ms) applyMainInfo(Object.assign({}, ms, { auto: S.settings.pref_main_auto !== false }));
      lib.renderStorage();
      await lib.refreshFiles();
      if (RF.panels && RF.panels.syncFromSettings) RF.panels.syncFromSettings();
    } catch (_) {}
  };

  // Opens the Android folder picker and waits (polling get_main_storage) until it returns.
  lib.chooseMainStorage = async () => {
    if (lib._msPicking) return { ok: false, cancelled: true };
    if (S.status && (S.status.recording || S.status.previewing || S.status.saving)) {
      toast(t('stop_recording_first') || 'Stop recording before changing folders.', 'warn', 2800);
      return { ok: false, cancelled: true };
    }
    lib._msPicking = true;
    try {
      await invoke('pick_main_storage_folder');
    } catch (e) {
      lib._msPicking = false;
      toast(RF.err(e), 'error', 5200);
      return { ok: false, error: RF.err(e) };
    }
    try {
      for (let i = 0; i < 2600; i++) {
        await sleep(350);
        let info = null;
        try { info = await invoke('get_main_storage'); } catch (_) { continue; }
        if (info) applyMainInfo(info);
        if (!info || info.picking) continue;
        lib._msPicking = false;
        const pk = info.pick || null;
        if (pk && pk.status === 'chosen') {
          applyMainInfo(info);
          toast(t('main_storage_set', info.path || info.name || pk.name || ''), 'ok', 4800);
          await reloadAfterMainChange();
          return { ok: true, info };
        }
        if (pk && pk.status === 'error') {
          toast(t('main_storage_pick_fail', pk.error || ''), 'error', 5600);
          return { ok: false, error: pk.error };
        }
        return { ok: false, cancelled: true };
      }
      lib._msPicking = false;
      return { ok: false, error: 'timeout' };
    } catch (e) {
      lib._msPicking = false;
      return { ok: false, error: RF.err(e) };
    }
  };

  lib.clearMainStorage = async () => {
    try {
      const info = await invoke('clear_main_storage');
      applyMainInfo(info);
      toast(t('main_storage_removed'), 'info', 3200);
      await reloadAfterMainChange();
      return info;
    } catch (e) { toast(RF.err(e), 'error'); return null; }
  };

  lib.exportToMain = async (path, opts = {}) => {
    if (lib.inMainStorage(path)) {
      if (!opts.silent) toast(t('main_storage_already', RF.baseName(path)), 'info', 3600);
      return null;
    }
    try {
      const res = await invoke('export_to_main_storage', { path });
      if (!opts.silent) toast(t('main_storage_copied', res.display_path || res.name), 'ok', 4400);
      return res;
    } catch (e) {
      if (!opts.silent) toast(RF.err(e), 'error', 5200);
      return null;
    }
  };

  // Copies every file of the current library folder into the chosen main storage folder.
  lib.exportAllToMain = async () => {
    if (!lib.mainStorage().uri) { toast(t('main_storage_none'), 'info', 4200); return null; }
    if (S.currentFolder && S.currentFolder.kind === 'main') { toast(t('main_storage_all_here'), 'info', 3200); return { ok: 0, failed: 0, errors: [] }; }
    const entries = (S.entries || []).slice();
    if (!entries.length) { toast(t('main_storage_none_copied'), 'info', 3000); return { ok: 0, failed: 0, errors: [] }; }
    let ok = 0; const errors = [];
    for (const e of entries) {
      try { await invoke('export_to_main_storage', { path: e.path }); ok++; }
      catch (err) { errors.push(RF.err(err)); }
    }
    if (errors.length) toast(t('main_storage_copy_partial', ok, errors.length, errors[0]), 'warn', 5800);
    else toast(t('main_storage_copied_n', ok), 'ok', 3800);
    return { ok, failed: errors.length, errors };
  };

  /* ------------------------------ file list ------------------------------ */
  lib.refreshFiles = async () => {
    try {
      const res = await invoke('list_files');
      S.folders = res.folders || S.folders;
      if (res.folder) S.currentFolder = res.folder;
      else if (res.current_path) {
        const found = (res.folders || []).find((f) => f.path === res.current_path);
        if (found) S.currentFolder = found;
      }
      if (res.sort) S.sort = res.sort;
      S.entries = res.entries || [];
      if (S.activePath) S.activeEntry = S.entries.find((e) => e.path === S.activePath) || S.activeEntry;
      // prune selection to existing entries
      const valid = new Set(S.entries.map((e) => e.path));
      for (const p of Array.from(S.selected)) if (!valid.has(p)) S.selected.delete(p);
      if (RF.deck && RF.deck.syncWithEntries) RF.deck.syncWithEntries();
      lib.renderStorage();
      lib.renderFileList();
      lib.updateSelectionBar();
      if (RF.deck && RF.deck.updateDeckHeader) RF.deck.updateDeckHeader();
    } catch (e) {
      toast(RF.err(e), 'error');
    }
  };

  lib.sortLabel = (id) => {
    const date = t('sort_date'), name = t('sort_name'), size = t('sort_size');
    switch (id) {
      case 'date_desc': return `${date} ↓`;
      case 'date_asc': return `${date} ↑`;
      case 'name_asc': return `${name} A–Z`;
      case 'name_desc': return `${name} Z–A`;
      case 'size_desc': return `${size} ↓`;
      case 'size_asc': return `${size} ↑`;
      default: return t(id);
    }
  };
  lib.syncSortSelect = () => {
    const sel = $('#sortSelect');
    sel.innerHTML = RF.SORTS.map((s) => `<option value="${s.id}" title="${esc(t(s.key))}">${esc(lib.sortLabel(s.id))}</option>`).join('');
    sel.value = S.sort;
  };

  lib.renderFileList = () => {
    const host = $('#fileList');
    const entries = lib.visibleEntries();
    const st = S.status;
    const playingPath = st && st.playback && st.playback.playing ? (S.activePath || '') : '';
    const empty = entries.length === 0;
    if (RF.mobile) RF.mobile.updateCount();
    $('#emptyState').hidden = !empty;
    if (empty) {
      const searching = !!(S.query || '').trim();
      $('#emptyTitle').textContent = searching ? t('empty_search_title') : t('empty_title');
      $('#emptyText').textContent = searching ? t('empty_search_text') : t('empty_text');
      $('#emptyArt').innerHTML = icon(searching ? 'search' : 'waveform', 'lg');
      host.innerHTML = '';
      return;
    }
    const frag = document.createDocumentFragment();
    entries.forEach((e, idx) => {
      const active = e.path === S.activePath;
      const playing = active && playingPath === e.path;
      const selected = S.selected.has(e.path);
      const row = document.createElement('div');
      row.className = 'file-item' + (active ? ' active' : '') + (playing ? ' playing' : '');
      row.dataset.path = e.path;
      row.dataset.ext = e.ext;
      row.setAttribute('role', 'option');
      row.setAttribute('tabindex', '0');
      row.setAttribute('aria-selected', active ? 'true' : 'false');
      row.style.animationDelay = Math.min(idx * 18, 180) + 'ms';
      const d = new Date(e.modified_ms);
      const dateShort = `${RF.pad2(d.getMonth() + 1)}-${RF.pad2(d.getDate())} ${RF.pad2(d.getHours())}:${RF.pad2(d.getMinutes())}`;
      const glyph = playing
        ? `<span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`
        : (e.is_video ? icon('film', 'sm') : `<span class="fmt-glyph">${esc((e.ext || '?').toUpperCase().slice(0, 4))}</span>`);
      row.innerHTML = `${S.selectMode ? `<span class="file-check ${selected ? 'on' : ''}">${icon('check', 'sm')}</span>` : ''}
        <span class="file-cover">${glyph}</span>
        <span class="file-info">
          <span class="file-name" title="${esc(e.name)}">${esc(e.name)}</span>
          <span class="file-meta">
            <span class="dur">${RF.fmtTimeShort(e.duration_ms)}</span>
            <span class="dot"></span><span>${RF.fmtBytes(e.size)}</span>
            <span class="dot"></span><span title="${esc(RF.fmtDate(e.modified_ms))}">${dateShort}</span>
            ${e.is_video ? '<span class="vbadge">video</span>' : ''}
          </span>
        </span>
        <button class="file-more" data-more tabindex="-1" title="${esc(t('more_actions'))}" aria-label="${esc(t('more_actions'))}">${icon('more', 'sm')}</button>`;
      frag.appendChild(row);
    });
    host.innerHTML = '';
    host.appendChild(frag);
    host.setAttribute('aria-label', t('select_recordings'));
  };

  lib.setPlayingFlag = (playing) => {
    const rows = $$('#fileList .file-item');
    rows.forEach((row) => {
      const isActive = row.dataset.path === S.activePath;
      row.classList.toggle('playing', !!(playing && isActive));
      if (isActive) {
        const cover = row.querySelector('.file-cover');
        if (cover) {
          const ext = row.dataset.ext || '';
          cover.innerHTML = playing
            ? `<span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`
            : (row.querySelector('.file-info') && S.activeEntry && S.activeEntry.is_video ? icon('film', 'sm') : `<span class="fmt-glyph">${esc(ext.toUpperCase().slice(0, 4))}</span>`);
        }
      }
    });
  };

  lib.syncWithEntries = () => {
    // Active entry may have disappeared (deleted/moved externally)
    if (S.activePath && !S.entries.some((e) => e.path === S.activePath)) {
      const stillLoaded = S.status && S.status.playback && S.status.playback.path && S.status.playback.path === S.activePath;
      if (!stillLoaded && S.lastStatusAt && Date.now() - S.lastStatusAt < 5000) {
        // keep for now; deck decides
      }
    }
  };

  /* ------------------------------ selection mode ------------------------------ */
  lib.setSelectMode = (on, silent) => {
    S.selectMode = !!on;
    if (!on) S.selected.clear();
    const btn = $('#selectModeBtn');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('active', !!on);
    lib.updateSelectionBar();
    lib.renderFileList();
    if (on && S.tab !== 'tools' && !silent) {
      // no automatic tab change; selection actions live in sidebar
    }
  };

  lib.toggleSelected = (path) => {
    if (S.selected.has(path)) S.selected.delete(path); else S.selected.add(path);
    lib.updateSelectionBar();
    lib.renderFileList();
  };

  lib.selectedPaths = () => lib.visibleEntries().filter((e) => S.selected.has(e.path)).map((e) => e.path);

  lib.updateSelectionBar = () => {
    const bar = $('#selectionBar');
    const n = S.selected.size;
    bar.hidden = !(S.selectMode && n > 0) && !(S.selectMode && true);
    // show bar whenever in select mode so actions are discoverable
    bar.hidden = !S.selectMode;
    $('#selectionCount').textContent = n > 0 ? t('select_count', n) : t('tap_to_select');
    const disabled = n === 0;
    ['selConcat', 'selMerge', 'selCopy', 'selCut', 'selDelete'].forEach((id) => {
      const b = document.getElementById(id);
      if (!b) return;
      b.disabled = disabled || ((id === 'selConcat' || id === 'selMerge') && n < 2);
    });
    const map = { selConcat: ['concat', 'concat'], selMerge: ['merge', 'merge'], selCopy: ['copy', 'copy_files'], selCut: ['scissors', 'cut_files'], selDelete: ['trash', 'delete'], selDone: ['check', 'ok'] };
    for (const [id, [ic, labelKey]] of Object.entries(map)) {
      const b = document.getElementById(id);
      if (b) { b.innerHTML = icon(ic, 'sm') + `<span>${esc(t(labelKey))}</span>`; b.title = t(labelKey); }
    }
  };

  /* ------------------------------ clipboard ------------------------------ */
  lib.setClipboard = (paths, cut) => {
    S.clipboard = { paths: paths.slice(), cut: !!cut };
    lib.updateClipboardBar();
    if (paths.length) toast(cut ? t('cut_done', paths.length) : t('copy_done', paths.length), 'ok');
  };
  lib.clearClipboard = () => {
    S.clipboard = { paths: [], cut: false };
    lib.updateClipboardBar();
  };
  lib.updateClipboardBar = () => {
    const bar = $('#clipboardBar');
    const n = S.clipboard.paths.length;
    bar.hidden = n === 0;
    if (!n) return;
    $('#clipboardIcon').innerHTML = icon(S.clipboard.cut ? 'scissors' : 'clipboard', 'sm');
    $('#clipboardText').textContent = S.clipboard.cut ? t('clipboard_cut', n) : t('clipboard_n', n);
    $('#pasteBtn').textContent = t('paste');
    $('#clearClipboardBtn').innerHTML = icon('x', 'sm');
    $('#clearClipboardBtn').title = t('clipboard_clear');
  };
  lib.paste = async () => {
    const clip = S.clipboard;
    if (!clip.paths.length) { toast(t('paste_empty'), 'info'); return; }
    const dest = S.currentFolder ? S.currentFolder.path : null;
    try {
      const res = await invoke('paste_files', { paths: clip.paths.slice(), cut: clip.cut, destDir: dest });
      const copied = res.copied || [];
      const errors = res.errors || [];
      if (copied.length) toast(clip.cut ? t('paste_done_moved', copied.length) : t('paste_done', copied.length), 'ok');
      if (errors.length) toast(t('paste_partial', copied.length, errors.length, errors[0]), 'warn', 5200);
      if (clip.cut) {
        // Active file may have been moved
        const activeMoved = S.activePath && clip.paths.some((p) => p.toLowerCase() === S.activePath.toLowerCase());
        if (activeMoved && copied.length) {
          const oldBase = RF.baseName(S.activePath);
          const match = copied.find((p) => RF.baseName(p).toLowerCase() === oldBase.toLowerCase());
          if (match) {
            if (RF.deck && RF.deck.resetActive) RF.deck.resetActive(true);
            S.pendingOpen = match;
          } else if (RF.deck && RF.deck.resetActive) RF.deck.resetActive(true);
        }
        if (errors.length === 0) lib.clearClipboard();
        else S.clipboard = { paths: clip.paths.filter((p) => errors.some((e) => e.includes(RF.baseName(p)))), cut: true };
      }
      lib.updateClipboardBar();
      await lib.refreshFiles();
      if (S.pendingOpen) { const p = S.pendingOpen; S.pendingOpen = null; const ent = S.entries.find((e) => e.path === p); if (ent && RF.deck) RF.deck.openEntry(ent); }
    } catch (e) { toast(RF.err(e), 'error', 5000); }
  };

  /* ------------------------------ context menu ------------------------------ */
  lib.hideContextMenu = () => { const m = $('#contextMenu'); m.hidden = true; m.innerHTML = ''; };
  lib.showContextMenu = (x, y, items) => {
    const m = $('#contextMenu');
    m.innerHTML = '';
    items.forEach((it) => {
      if (it.sep) { const d = document.createElement('div'); d.className = 'ctx-sep'; m.appendChild(d); return; }
      if (it.labelOnly) { const d = document.createElement('div'); d.className = 'ctx-label'; d.textContent = it.labelOnly; m.appendChild(d); return; }
      const b = document.createElement('button');
      b.className = 'ctx-item' + (it.danger ? ' danger' : '');
      b.innerHTML = `<span class="ctx-ico">${icon(it.icon || 'info', 'sm')}</span><span>${esc(it.label)}</span>${it.key ? `<span class="ctx-key">${esc(it.key)}</span>` : ''}`;
      if (it.disabled) b.disabled = true;
      b.addEventListener('click', () => { lib.hideContextMenu(); if (it.onClick) it.onClick(); });
      m.appendChild(b);
    });
    m.hidden = false;
    const r = m.getBoundingClientRect();
    const px = Math.max(8, Math.min(x, window.innerWidth - r.width - 8));
    const py = Math.max(8, Math.min(y, window.innerHeight - r.height - 8));
    m.style.left = px + 'px';
    m.style.top = py + 'px';
  };

  lib.entryMenu = (entry, event) => {
    const x = event ? event.clientX : 120, y = event ? event.clientY : 120;
    const canPaste = S.clipboard.paths.length > 0;
    lib.showContextMenu(x, y, [
      { label: t('play'), icon: 'play', onClick: () => { if (RF.deck) RF.deck.openEntry(entry, { play: true }); } },
      ...(RF.isAndroid ? [
        { label: t('open_with'), icon: 'popout', onClick: () => lib.openWith(entry.path) },
        ...(lib.mainStorage().uri && !lib.inMainStorage(entry.path) ? [
          { label: t('export_main_storage'), icon: 'folder', onClick: () => lib.exportToMain(entry.path) },
        ] : []),
      ] : []),
      { label: t('rename'), icon: 'rename', onClick: () => RF.dialogs.rename(entry) },
      { label: t('metadata'), icon: 'tag', onClick: () => RF.dialogs.metadata(entry.path) },
      { label: t('convert'), icon: 'convert', onClick: () => RF.dialogs.convert(entry) },
      { sep: true },
      { label: t('time_stretching'), icon: 'stretch', onClick: () => RF.dialogs.stretchExport(entry) },
      { label: t('copy_files'), icon: 'copy', onClick: () => lib.setClipboard([entry.path], false) },
      { label: t('cut_files'), icon: 'scissors', onClick: () => lib.setClipboard([entry.path], true) },
      { label: t('paste'), icon: 'clipboard', disabled: !canPaste, onClick: () => lib.paste() },
      { sep: true },
      { label: t('ringtone_short'), icon: 'bell', onClick: () => lib.ringtone(entry.path) },
      { label: t('use_backing'), icon: 'music', onClick: () => lib.setBacking(entry.path) },
      { label: t('copy_path'), icon: 'copy', onClick: () => lib.shareFile(entry.path) },
      ...(RF.isAndroid ? [] : [{ label: t('show_in_folder'), icon: 'folder-open', onClick: () => lib.reveal(entry.path) }]),
      { sep: true },
      { label: t('delete'), icon: 'trash', danger: true, onClick: () => lib.deletePaths([entry.path]) }
    ]);
  };

  /* ------------------------------ basic ops ------------------------------ */
  lib.shareFile = async (path) => {
    try { await invoke('share_file', { path }); toast(t('share_done'), 'ok'); }
    catch (e) { toast(RF.err(e), 'error'); }
  };
  // Opens the recording in another installed app (Android "Open with" chooser).
  lib.openWith = async (path) => {
    if (!path) return;
    try {
      const st = S.status || {};
      if (st.playback && st.playback.playing && RF.deck && RF.deck.pausePlayback) {
        try { await RF.deck.pausePlayback(); } catch (_) {}
      }
      await invoke('open_file_with', { path });
    } catch (e) { toast(RF.err(e), 'error', 5600); }
  };
  lib.reveal = async (path) => {
    try { await invoke('reveal_in_folder', { path }); }
    catch (e) { toast(RF.err(e) + ' — ' + t('reveal_failed'), 'error'); }
  };
  lib.importMedia = async () => {
    try {
      const res = await invoke('import_media');
      const copied = res.copied || [], failed = res.failed || [];
      if (copied.length) toast(t('import_done', copied.length), 'ok');
      if (failed.length) toast(t('import_partial', copied.length, failed.length) + ': ' + failed[0], 'warn', 5200);
      if (!copied.length && !failed.length) toast(t('import_none'), 'info');
      await lib.refreshFiles();
      if (copied.length === 1 && !S.activePath && RF.deck) {
        const ent = S.entries.find((e) => e.path === copied[0]);
        if (ent) RF.deck.openEntry(ent);
      }
    } catch (e) { toast(RF.err(e), 'error'); }
  };
  lib.ringtone = async (path) => {
    try {
      const out = await invoke('export_ringtone', { path });
      toast(t('ringtone_done', out), 'ok', 4800);
      await lib.refreshFiles();
    } catch (e) { toast(RF.err(e), 'error', 5200); }
  };
  lib.setBacking = async (path) => {
    if (S.status && (S.status.recording || S.status.previewing)) { toast(t('backing_locked') || 'Stop recording before changing the backing track.', 'warn'); return false; }
    try {
      await invoke('set_backing_track', { path: path || null });
      S.settings.backing_track = path || '';
      if (RF.panels && RF.panels.refreshBacking) RF.panels.refreshBacking();
      if (path) toast(t('backing_set_done') || 'Backing track set', 'ok'); else toast(t('backing_clear_done'), 'ok');
      return true;
    } catch (e) { toast(RF.err(e), 'error'); return false; }
  };

  lib.deletePaths = async (paths) => {
    paths = Array.from(new Set(paths || []));
    if (!paths.length) return;
    const single = paths.length === 1;
    const name = single ? RF.baseName(paths[0]) : '';
    const ok = await RF.confirm({
      title: single ? t('delete_title') : t('delete_many_title'),
      html: esc(single ? t('delete_confirm', name) : t('delete_many_confirm', paths.length)),
      confirmLabel: t('delete'), icon: 'trash', tone: 'danger'
    });
    if (!ok) return;
    let deleted = 0; const errs = [];
    for (const p of paths) {
      try { await invoke('delete_file', { path: p }); deleted++; }
      catch (e) { errs.push(RF.err(e)); }
    }
    const activeGone = S.activePath && paths.some((p) => p.toLowerCase() === S.activePath.toLowerCase()) && !errs.length;
    if (activeGone && RF.deck && RF.deck.resetActive) RF.deck.resetActive(true);
    S.selected.clear();
    if (errs.length) toast(t('delete_partial', deleted, errs.length) + ': ' + errs[0], 'error', 5600);
    else toast(single ? t('deleted') : t('deleted_n', deleted), 'ok');
    await lib.refreshFiles();
    lib.updateSelectionBar();
  };

  /* ------------------------------ init ------------------------------ */
  lib.init = () => {
    lib.syncSortSelect();
    lib.updateClipboardBar();

    $('#storageBtn').addEventListener('click', () => {
      const open = $('#storageMenu').hidden;
      lib.setStorageMenu(open);
    });
    $('#storageMenu').addEventListener('click', (ev) => {
      const rm = ev.target.closest('[data-remove-folder]');
      if (rm) {
        ev.stopPropagation();
        lib.removeFolder(rm.dataset.removeFolder);
        return;
      }
      if (ev.target.closest('[data-add-folder]')) { lib.addFolder(); return; }
      if (ev.target.closest('[data-main-storage]')) {
        lib.setStorageMenu(false);
        const ms = lib.mainStorage();
        if (ms.uri && S.folders.some((f) => f.kind === 'main')) lib.selectFolder('main');
        else if (ms.uri) RF.dialogs.settings('storage');
        else lib.chooseMainStorage();
        return;
      }
      if (ev.target.closest('[data-consolidate]')) { lib.setStorageMenu(false); lib.consolidate(false); return; }
      const opt = ev.target.closest('[data-folder-id]');
      if (opt) lib.selectFolder(opt.dataset.folderId);
    });

    const search = $('#searchInput');
    search.placeholder = t('search_placeholder');
    search.setAttribute('aria-label', t('search_placeholder'));
    search.addEventListener('input', RF.debounce(() => {
      S.query = search.value || '';
      $('#searchClear').hidden = !S.query;
      lib.renderFileList();
      lib.updateSelectionBar();
    }, 90));
    $('#searchClear').innerHTML = icon('x', 'sm');
    $('#searchClear').addEventListener('click', () => {
      search.value = ''; S.query = ''; $('#searchClear').hidden = true; lib.renderFileList(); search.focus();
    });

    $('#sortSelect').addEventListener('change', async (ev) => {
      S.sort = ev.target.value;
      lib.renderFileList();
      try { await RF.setSetting('pref_sort', S.sort); } catch (_) {}
    });
    $('#selectModeBtn').addEventListener('click', () => lib.setSelectMode(!S.selectMode));
    $('#pasteBtn').addEventListener('click', () => lib.paste());
    $('#clearClipboardBtn').addEventListener('click', () => lib.clearClipboard());
    $('#importBtn').addEventListener('click', () => lib.importMedia());
    $('#addFolderBtn').addEventListener('click', () => lib.addFolder());
    const settingsBtn = $('#settingsBtn');
    if (settingsBtn) settingsBtn.addEventListener('click', () => RF.dialogs.settings('storage'));

    $('#selDone').addEventListener('click', () => lib.setSelectMode(false));
    $('#selCopy').addEventListener('click', () => { const p = lib.selectedPaths(); if (p.length) { lib.setClipboard(p, false); } });
    $('#selCut').addEventListener('click', () => { const p = lib.selectedPaths(); if (p.length) { lib.setClipboard(p, true); } });
    $('#selDelete').addEventListener('click', () => { const p = lib.selectedPaths(); if (p.length) lib.deletePaths(p); });
    $('#selMerge').addEventListener('click', () => { const p = lib.selectedPaths(); if (p.length >= 2) RF.dialogs.order('merge', p); });
    $('#selConcat').addEventListener('click', () => { const p = lib.selectedPaths(); if (p.length >= 2) RF.dialogs.order('concat', p); });

    const list = $('#fileList');
    list.addEventListener('click', (ev) => {
      const more = ev.target.closest('[data-more]');
      const row = ev.target.closest('.file-item');
      if (!row) return;
      const path = row.dataset.path;
      const entry = S.entries.find((e) => e.path === path);
      if (!entry) return;
      if (more) { ev.stopPropagation(); const r = more.getBoundingClientRect(); lib.entryMenu(entry, { clientX: r.left - 170, clientY: r.bottom + 4 }); return; }
      if (S.selectMode) { lib.toggleSelected(path); return; }
      if (path === S.activePath && RF.deck) { RF.deck.togglePlayPause(); return; }
      if (RF.deck) RF.deck.openEntry(entry);
    });
    list.addEventListener('dblclick', (ev) => {
      if (S.selectMode) return;
      const row = ev.target.closest('.file-item');
      if (!row) return;
      const entry = S.entries.find((e) => e.path === row.dataset.path);
      if (entry && RF.deck) RF.deck.openEntry(entry, { play: true });
    });
    list.addEventListener('contextmenu', (ev) => {
      const row = ev.target.closest('.file-item');
      if (!row) return;
      ev.preventDefault();
      const entry = S.entries.find((e) => e.path === row.dataset.path);
      if (entry) lib.entryMenu(entry, ev);
    });
    list.addEventListener('keydown', (ev) => {
      const row = ev.target.closest('.file-item');
      if (!row) return;
      const entry = S.entries.find((e) => e.path === row.dataset.path);
      if (!entry) return;
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        if (S.selectMode) lib.toggleSelected(entry.path);
        else if (entry.path === S.activePath && RF.deck) RF.deck.togglePlayPause();
        else if (RF.deck) RF.deck.openEntry(entry);
      } else if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
        ev.preventDefault();
        const r = row.getBoundingClientRect();
        lib.entryMenu(entry, { clientX: r.left + 60, clientY: r.top + 30 });
      }
    });

    // close popovers/menus on outside click
    document.addEventListener('mousedown', (ev) => {
      if (!ev.target.closest('.storage-wrap')) lib.setStorageMenu(false);
      if (!ev.target.closest('#contextMenu')) lib.hideContextMenu();
    });
    window.addEventListener('blur', () => { lib.hideContextMenu(); lib.setStorageMenu(false); });
  };
})();
