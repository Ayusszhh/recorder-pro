/* Recorder Pro — dock panels: Record / Play / Edit / Convert bindings */
'use strict';
(() => {
  const RF = window.RF;
  const S = RF.state;
  const { $, $$, t, icon, toast, esc, invoke } = RF;

  Object.assign(RF.CUSTOM_EN, {
    rec_section: 'Recording format', quality_n: '%d / 10', seconds_short: '%d s', need_selection: 'Drag on the waveform to select a range first.',
    select_range_first: 'Select a range on the waveform first.', tool_no_file: 'Open a recording to use this tool.',
    tab_switched: '', stretch_none: '—', stretch_eta: 'Stretched length: %s', stretch_busy_eta: 'Rendering stretched preview…',
    convert_go_busy: 'Converting…', convert_note_target: 'Target: %s', tool_ready: 'Select a tool',
    loop_hint: 'Loop on selection', invert_hint: 'Invert selection', speech_short: 'Speech', apply_stretch: 'Apply stretch',
    volume_n: '%d%%', gain_db_n: '%s dB', preview_on_toast: 'Preview mode on — recordings will not be saved.', 
    new_recording: 'New recording', recording_now: 'Recording…', split_now: 'Split at cursor', tools_title: 'Editing tools'
  });

  const P = (RF.panels = {});
  let stretchTimer = 0;
  let stretchRemoteBusy = false;
  let volTimer = 0;
  let gainTimer = 0;
  let convertBusy = false;

  const s = () => S.settings || {};
  const paint = (el) => { if (el && RF.dialogs) RF.dialogs.paintRange(el); };
  const setTxt = (el, v) => { if (el && el.textContent !== String(v)) el.textContent = String(v); };
  const signed = (v, suffix = '') => `${v > 0 ? '+' : ''}${v}${suffix}`;

  /* ------------------------------ record panel ------------------------------ */
  function codecOptions(selected) {
    return RF.CODECS.map((c) => `<option value="${c.id}" ${Number(selected) === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
  }
  function rateOptions(selected) {
    return RF.RATES.map((r) => `<option value="${r}" ${Number(selected) === r ? 'selected' : ''}>${r} Hz</option>`).join('');
  }
  function channelOptions(selected) {
    return [1, 2, 0].map((c) => `<option value="${c}" ${Number(selected) === c ? 'selected' : ''}>${esc(t(c === 1 ? 'channels_mono' : c === 2 ? 'channels_stereo' : 'channels_dual'))}</option>`).join('');
  }
  function bitrateOptions(selected) {
    return RF.BITRATES.map((b) => `<option value="${b}" ${Number(selected) === b ? 'selected' : ''}>${b} kbps</option>`).join('');
  }

  function updateRecCodecUI() {
    const codec = Number($('#recFormat').value || 2);
    const bitrateField = $('#recBitrateField'), qualityField = $('#recQualityField');
    const noBitrate = codec === 1 || codec === 5;
    const showQuality = codec === 3 || codec === 6 || codec === 7;
    if (bitrateField) { bitrateField.style.opacity = noBitrate ? '.45' : '1'; const sel = $('#recBitrate'); if (sel) sel.disabled = noBitrate; }
    if (qualityField) qualityField.style.display = showQuality ? '' : 'none';
    const fmt = RF.codecById(codec);
    const field = $('#recFormat');
    if (field) field.title = fmt.label;
  }

  function syncRecordUI() {
    const cur = s();
    const fmt = $('#recFormat');
    if (fmt) {
      const fmtId = RF.codecById(cur.pref_format).id;
      fmt.innerHTML = codecOptions(fmtId);
      fmt.value = String(fmtId);
    }
    const rate = $('#recRate');
    if (rate) { rate.innerHTML = rateOptions(Number(cur.pref_frequency || 44100)); rate.value = String(Number(cur.pref_frequency || 44100)); }
    const ch = $('#recChannels');
    if (ch) {
      const conf = cur.pref_conf === undefined ? 1 : Number(cur.pref_conf);
      ch.innerHTML = channelOptions(conf); ch.value = String(conf);
    }
    const br = $('#recBitrate');
    if (br) { br.innerHTML = bitrateOptions(Number(cur.pref_bitrate || 128)); br.value = String(Number(cur.pref_bitrate || 128)); }
    const q = $('#recQuality');
    if (q) { q.value = String(RF.clamp(Number(cur.pref_quality || 7), 1, 10)); paint(q); setTxt($('#recQualityOut'), `${q.value} / 10`); }
    updateRecCodecUI();

    const gain = RF.clamp(Number(cur.gainvalue || 0), -20, 20);
    const gs = $('#gainSlider');
    if (gs) { gs.value = String(Math.round(gain * 2 + 40)); paint(gs); }
    updateGainLabel(gain);

    $$('#recToggles .toggle-chip').forEach((chip) => {
      const key = chip.dataset.key;
      let on = false;
      if (key === 'pref_agc') on = !!(cur.pref_agc || cur.effectsagc);
      else if (key === 'pref_fullwakelock') on = !!cur.pref_fullwakelock;
      else on = !!cur[key];
      chip.classList.toggle('on', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const skipOn = !!cur.skipsilencevalue;
    const grid = $('#skipGrid');
    if (grid) grid.hidden = !skipOn;
    const th = RF.clamp(Math.round(Number(cur.skipsilencethresholdvalue === undefined ? -15 : cur.skipsilencethresholdvalue)) + 120, 0, 120);
    const st = $('#skipThreshold');
    if (st) { st.value = String(th); paint(st); setTxt($('#skipThresholdOut'), `${th - 120} dB`); }
    const sb = $('#skipBefore'), sa = $('#skipAfter');
    if (sb) { sb.value = String(RF.clamp(Number(cur.skipsilencebeforevalue === undefined ? 2 : cur.skipsilencebeforevalue), 0, 10)); paint(sb); setTxt($('#skipBeforeOut'), t('seconds_short', sb.value)); }
    if (sa) { sa.value = String(RF.clamp(Number(cur.skipsilenceaftervalue === undefined ? 2 : cur.skipsilenceaftervalue), 0, 10)); paint(sa); setTxt($('#skipAfterOut'), t('seconds_short', sa.value)); }

    const gLabel = $('#gainLabel');
    if (gLabel) gLabel.textContent = t('gain_software_label') || t('gain_software');
  }

  function updateGainLabel(db) {
    setTxt($('#gainValue'), `${db > 0 ? '+' : ''}${Number(db).toFixed(2)} dB`);
  }

  async function onRecFormatChange() {
    const codec = Number($('#recFormat').value);
    updateRecCodecUI();
    try { S.settings = await RF.saveSettings({ pref_format: codec }); } catch (e) { toast(RF.err(e), 'error'); }
    if (RF.deck) { RF.deck.updateDeckHeader(); RF.deck.updateWaveChips(); }
    if (RF.panels.updateConvertNote) updateConvertNote();
  }

  /* ------------------------------ play panel ------------------------------ */
  function updateVolumeLabel(v) { setTxt($('#volumeValue'), `${Math.round(v)}%`); }

  function syncPlayUI() {
    const cur = s();
    const vol = RF.clamp(Number(cur.volumevalue === undefined ? 100 : cur.volumevalue), 0, 100);
    const vs = $('#volumeSlider');
    if (vs) { vs.value = String(Math.round(vol)); paint(vs); }
    updateVolumeLabel(vol);
    ['loopvalue', 'invertvalue'].forEach((key) => {
      const chip = $(`.toggle-chip[data-key="${key}"]`);
      if (chip) { chip.classList.add('wave'); chip.classList.toggle('on', !!cur[key]); chip.setAttribute('aria-pressed', cur[key] ? 'true' : 'false'); }
    });
    syncStretchControls();
  }

  function syncStretchControls() {
    const cur = s();
    const tv = RF.clamp(Math.round(Number(cur.tempovalue || 0)), -90, 200);
    const pv = RF.clamp(Math.round(Number(cur.pitchvalue || 0)), -30, 30);
    const rv = RF.clamp(Math.round(Number(cur.ratevalue || 0)), -80, 200);
    const te = $('#tempoSlider'), pe = $('#pitchSlider'), re = $('#rateSlider');
    if (te) { te.value = String(tv); paint(te); }
    if (pe) { pe.value = String(pv); paint(pe); }
    if (re) { re.value = String(rv); paint(re); }
    setTxt($('#tempoOut'), signed(tv, '%'));
    setTxt($('#pitchOut'), signed(pv, ' st'));
    setTxt($('#rateOut'), signed(rv, '%'));
    const sp = $('#speechToggle');
    if (sp) { sp.classList.add('wave'); sp.classList.toggle('on', !!cur.speechvalue); sp.setAttribute('aria-pressed', cur.speechvalue ? 'true' : 'false'); }
    P.updateStretchEta();
  }

  function stretchValues() {
    return {
      tempo: Number(($('#tempoSlider') || {}).value || 0),
      pitch: Number(($('#pitchSlider') || {}).value || 0),
      rate: Number(($('#rateSlider') || {}).value || 0),
      speech: !!($('#speechToggle') && $('#speechToggle').classList.contains('on'))
    };
  }

  P.updateStretchEta = () => {
    const el = $('#stretchEta');
    const block = document.querySelector('.stretch-block');
    const busyLocal = !!S.stretchBusyLocal;
    const busyRemote = !!(stretchRemoteBusy || (S.status && S.status.stretch_busy));
    if (block) block.classList.toggle('busy', busyLocal || busyRemote);
    if (!el) return;
    if (busyLocal || busyRemote) { setTxt(el, t('stretch_busy_eta')); el.title = t('stretch_busy_eta'); return; }
    if (S.activePath && S.durationMs) {
      const v = stretchValues();
      const r = RF.dialogs.stretchRatios(v.tempo, v.pitch, v.rate);
      const txt = `${t('stretched_length')}: ${RF.fmtTime(S.durationMs * r.factor, 1)}`;
      setTxt(el, txt); el.title = txt;
    } else {
      setTxt(el, '—'); el.title = t('stretch_eta', '—');
    }
  };

  P.setStretchBusy = (busy) => { stretchRemoteBusy = !!busy; P.updateStretchEta(); };

  function updateStretchLabels() {
    const v = stretchValues();
    setTxt($('#tempoOut'), signed(v.tempo, '%'));
    setTxt($('#pitchOut'), signed(v.pitch, ' st'));
    setTxt($('#rateOut'), signed(v.rate, '%'));
    [['#tempoSlider'], ['#pitchSlider'], ['#rateSlider']].forEach(([id]) => paint($(id)));
    P.updateStretchEta();
  }

  function scheduleStretch(immediate) {
    clearTimeout(stretchTimer);
    const run = () => { const v = stretchValues(); if (RF.deck) RF.deck.applyStretch(v.tempo, v.pitch, v.rate, v.speech); };
    if (immediate) run(); else stretchTimer = setTimeout(run, 260);
  }

  /* ------------------------------ convert panel ------------------------------ */
  function convertValues() {
    return {
      codec: Number($('#convCodec').value || 2),
      frequency: Number($('#convRate').value || 44100),
      config: Number($('#convChannels').value),
      bitrate: Number($('#convBitrate').value || 128),
      quality: Number($('#convQuality').value || 7),
      delete_original: !!($('#convDelete') && $('#convDelete').checked),
      filename: ($('#convFilename') && $('#convFilename').value.trim()) || null
    };
  }

  function updateConvertVisibility() {
    const codec = Number(($('#convCodec') || {}).value || 2);
    const brField = $('#convBitrateField'), qField = $('#convQualityField');
    const noBitrate = codec === 1 || codec === 5;
    const showQuality = codec === 3 || codec === 6 || codec === 7;
    if (brField) { brField.style.opacity = noBitrate ? '.45' : '1'; const sel = $('#convBitrate'); if (sel) sel.disabled = noBitrate; }
    if (qField) qField.style.display = showQuality ? '' : 'none';
    updateConvertNote();
  }

  function updateConvertNote() {
    const note = $('#convNote');
    if (!note) return;
    const v = convertValues();
    const c = RF.codecById(v.codec);
    const name = (v.filename || (S.activeEntry ? S.activeEntry.stem : '') || 'audio').replace(/\.(wav|mp3|ogg|wma|flac|opus|m4a|spx|aac|mka|mp4|webm|mkv|mov|avi|wmv|m4v)$/i, '');
    let txt = `${name}.${c.ext} · ${v.frequency} Hz · ${v.config === 1 ? t('channels_mono') : t('channels_stereo')}`;
    if (v.codec === 1 || v.codec === 5) { /* lossless */ }
    note.textContent = txt;
    const fmt = $('#convCodec'); if (fmt) fmt.title = c.label;
  }

  function syncConvertPanel() {
    const cur = s();
    const codec = RF.codecById(cur.pref_convert_tool_codec || 2).id;
    const rate = Number(cur.pref_convert_tool_frequence || 44100);
    const conf = cur.pref_convert_tool_configuration === undefined ? 1 : Number(cur.pref_convert_tool_configuration);
    const br = Number(cur.pref_convert_tool_bitrate || 128);
    const q = RF.clamp(Number(cur.pref_convert_tool_quality || 7), 1, 10);
    const set = (id, html, val) => { const el = document.getElementById(id); if (!el) return; el.innerHTML = html; el.value = String(val); };
    set('convCodec', codecOptions(codec), codec);
    set('convRate', rateOptions(rate), rate);
    set('convChannels', channelOptions(conf), conf);
    set('convBitrate', bitrateOptions(br), br);
    const qEl = $('#convQuality');
    if (qEl) { qEl.value = String(q); paint(qEl); setTxt($('#convQualityOut'), `${q} / 10`); }
    const del = $('#convDelete');
    if (del) del.checked = !!cur.pref_convert_tool_delete;
    updateConvertVisibility();
  }

  async function saveConvertSettings() {
    const v = convertValues();
    const patch = {
      pref_convert_tool_codec: v.codec, pref_convert_tool_frequence: v.frequency,
      pref_convert_tool_configuration: v.config, pref_convert_tool_bitrate: v.bitrate,
      pref_convert_tool_quality: v.quality, pref_convert_tool_delete: v.delete_original
    };
    try { S.settings = await RF.saveSettings(patch); } catch (e) { toast(RF.err(e), 'error'); }
  }

  async function onConvertGo() {
    if (convertBusy) return;
    if (!S.activeEntry || !S.activePath) { toast(t('tool_no_file'), 'info', 2400); return; }
    const st = S.status || {};
    if (st.recording || st.previewing || st.saving || st.operation) { toast(t('wait_previous'), 'info', 2200); return; }
    const btn = $('#btnConvertGo');
    const v = convertValues();
    try { await RF.saveSettings({ pref_convert_tool_codec: v.codec, pref_convert_tool_frequence: v.frequency, pref_convert_tool_configuration: v.config, pref_convert_tool_bitrate: v.bitrate, pref_convert_tool_quality: v.quality, pref_convert_tool_delete: v.delete_original }); } catch (_) {}
    convertBusy = true;
    const old = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `${icon('convert', 'sm')}<span>${esc(t('loading'))}</span>`;
    try {
      await RF.dialogs.runConvert(S.activePath, {
        filename: v.filename, codec: v.codec, frequency: v.frequency, config: v.config,
        bitrate: v.bitrate, quality: v.quality, delete_original: v.delete_original
      });
    } catch (e) { toast(RF.err(e), 'error', 5600); }
    convertBusy = false;
    btn.disabled = false;
    btn.innerHTML = old;
  }

  /* ------------------------------ tools ------------------------------ */
  function currentPathsFor(mode) {
    if (S.selectMode) {
      const sel = RF.library.selectedPaths();
      if (sel.length >= 2) return sel;
    }
    return S.activePath ? [S.activePath] : [];
  }

  async function runSelectionOp(op) {
    if (!S.activePath || !S.durationMs) { toast(t('tool_no_file'), 'info', 2200); return; }
    if (!S.selActive || S.sel.end - S.sel.start < 60) { toast(t('select_range_first'), 'warn', 3000); return; }
    const st = S.status || {};
    if (st.recording || st.previewing || st.saving || st.operation) { toast(t('wait_previous'), 'info', 2200); return; }
    const begin = Math.round(S.sel.start), end = Math.round(S.sel.end);
    const entry = S.activeEntry || S.entries.find((e) => e.path === S.activePath);
    const stem = (entry ? entry.stem : RF.stemOf(S.activePath));
    const opts = RF.dialogs.editOpts([S.activePath], `${stem}_${op}`);
    const req = { op, paths: [S.activePath], begin_ms: begin, end_ms: end, stretch: null, duration_ms: 0, preset: null };
    try { await RF.dialogs.runEdit(req, opts); } catch (e) { toast(RF.err(e), 'error', 5600); }
    await RF.deck.refreshStatus();
  }

  // Whole-file utilities that work without a selection: fades, normalize, reverse, cleanup,
  // and insert-silence (which uses the cursor as its insertion point). Never deletes the original.
  async function runQuickOp(op, extra = {}) {
    if (!S.activePath || !S.durationMs) { toast(t('tool_no_file'), 'info', 2200); return; }
    const st = S.status || {};
    if (st.recording || st.previewing || st.saving || st.operation) { toast(t('wait_previous'), 'info', 2200); return; }
    const entry = S.activeEntry || S.entries.find((e) => e.path === S.activePath);
    const stem = entry ? entry.stem : RF.stemOf(S.activePath);
    const opts = RF.dialogs.editOpts([S.activePath], `${stem}_${op}`);
    opts.delete_original = false;
    const req = {
      op, paths: [S.activePath], begin_ms: Math.max(0, Math.round(extra.begin_ms || 0)), end_ms: 0, stretch: null,
      duration_ms: Math.max(0, Math.round(extra.duration_ms || 0)), preset: extra.preset || null
    };
    try { await RF.dialogs.runEdit(req, opts); } catch (e) { toast(RF.err(e), 'error', 5600); }
    await RF.deck.refreshStatus();
  }

  async function onTool(action) {
    const st = S.status || {};
    if (st.recording || st.previewing) { toast(t('stop_recording_first'), 'warn', 2400); return; }
    const entry = S.activeEntry || (S.activePath ? S.entries.find((e) => e.path === S.activePath) : null);
    const needActive = () => { if (!S.activePath) { toast(t('tool_no_file'), 'info', 2200); return false; } return true; };
    switch (action) {
      case 'convert':
        if (RF.mobile && RF.mobile.isCompact()) {
          if (RF.mobile.setEditMode) RF.mobile.setEditMode(false);
          if (P.ensureTab) P.ensureTab('convert');
          if (RF.mobile.openSheet) RF.mobile.openSheet('options');
        } else {
          if (P.ensureTab) P.ensureTab('convert');
          if (entry) updateConvertNote();
        }
        break;
      case 'crop': await runSelectionOp('crop'); break;
      case 'cut': await runSelectionOp('cut'); break;
      case 'fadein':
      case 'fadeout': {
        if (!needActive()) break;
        if (!S.durationMs) { toast(t('tool_no_file'), 'info', 2200); break; }
        const ms = await RF.dialogs.fadeDialog(action, S.durationMs);
        if (ms === null) break;
        await runQuickOp(action, { duration_ms: ms });
        break;
      }
      case 'normalize': await runQuickOp('normalize'); break;
      case 'reverse': await runQuickOp('reverse'); break;
      case 'silence': {
        if (!needActive()) break;
        if (!S.durationMs) { toast(t('tool_no_file'), 'info', 2200); break; }
        const pos = Math.round(RF.wave && RF.wave.currentPosMs ? RF.wave.currentPosMs() : 0);
        const ms = await RF.dialogs.silenceDialog(pos, S.durationMs);
        if (ms === null) break;
        await runQuickOp('silence', { begin_ms: pos, duration_ms: ms });
        break;
      }
      case 'cleanup': {
        if (!needActive()) break;
        const preset = await RF.dialogs.cleanupDialog(entry);
        if (!preset) break;
        await runQuickOp('cleanup', { preset });
        break;
      }
      case 'merge': {
        const paths = currentPathsFor('merge');
        if (!paths.length) { toast(t('tool_no_file'), 'info', 2200); break; }
        RF.dialogs.order('merge', paths);
        break;
      }
      case 'concat': {
        const paths = currentPathsFor('concat');
        if (!paths.length) { toast(t('tool_no_file'), 'info', 2200); break; }
        RF.dialogs.order('concat', paths);
        break;
      }
      case 'stretch':
        if (!needActive()) break;
        if (entry) RF.dialogs.stretchExport(entry);
        break;
      case 'metadata': if (needActive()) RF.dialogs.metadata(S.activePath); break;
      case 'rename': if (needActive() && entry) RF.dialogs.rename(entry); break;
      case 'ringtone': if (needActive()) RF.library.ringtone(S.activePath); break;
      case 'share': if (needActive()) RF.library.shareFile(S.activePath); break;
      case 'backing':
        if (!needActive()) break;
        if (S.status && (S.status.recording || S.status.previewing)) { toast(t('stop_recording_first'), 'warn'); break; }
        RF.library.setBacking(S.activePath);
        break;
      case 'reveal': if (needActive()) RF.library.reveal(S.activePath); break;
      case 'openwith': if (needActive()) RF.library.openWith(S.activePath); break;
      default: break;
    }
  }

  /* ------------------------------ misc refresh ------------------------------ */
  P.refreshTimeLimit = () => {
    const ms = Number(s().recordingtimelimitvalue || 0);
    const el = $('#timeLimitText');
    if (el) el.textContent = ms > 0 ? t('time_limit_set', RF.fmtClock(ms)) : t('time_limit_none');
    const b = $('#timeLimitBtn'); if (b) b.title = el ? el.textContent : '';
  };

  P.refreshBacking = () => {
    const cur = s().backing_track || '';
    const el = $('#backingText');
    if (el) el.textContent = cur ? t('backing_set', RF.baseName(cur)) : t('backing_none');
    const btn = $('#backingClear');
    if (btn) btn.hidden = !cur;
    const b = $('#backingBtn'); if (b) b.title = cur || t('backing_dialog_title');
    if (RF.deck) RF.deck.updateWaveChips();
  };

  P.onStatus = (st) => {
    st = st || {};
    const live = !!(st.recording || st.previewing);
    const busy = !!(st.saving || st.loading || st.operation || S.stopInFlight || S.opStarting);
    const split = $('#splitBtn');
    if (split) { split.hidden = !(st.recording && !st.previewing); split.disabled = !!(st.saving || S.stopInFlight); }
    const nr = $('#newRecBtn');
    if (nr) nr.disabled = live || busy;
    const bb = $('#backingBtn'), bc = $('#backingClear');
    if (bb) bb.disabled = live;
    if (bc) bc.disabled = live;
  };

  P.ensureTab = (tab) => {
    const tabs = $$('.dock-tab');
    if (!tabs.some((b) => b.dataset.tab === tab)) return;
    S.tab = tab;
    tabs.forEach((b) => { const on = b.dataset.tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    $$('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === tab));
    const dock = $('#dock');
    if (dock && dock.classList.contains('collapsed')) { dock.classList.remove('collapsed'); const c = $('#dockCollapse'); if (c) c.setAttribute('aria-expanded', 'true'); }
    if (tab === 'play' && RF.wave) { RF.wave.renderMarkersList(); P.updateStretchEta(); }
    if (tab === 'tools' && RF.wave) RF.wave.updateSelectionUI();
    if (tab === 'convert') updateConvertVisibility();
    const body = $('#dockBody'); if (body) body.scrollTop = 0;
  };

  P.syncFromSettings = () => {
    syncRecordUI();
    syncPlayUI();
  };

  /* Called when the options bottom sheet opens in compact mode. */
  P.onSheetOpen = () => {
    const body = $('#dockBody');
    if (body) body.scrollTop = 0;
    if (RF.dialogs && RF.dialogs.paintRanges) RF.dialogs.paintRanges($('#dock'));
    P.updateStretchEta();
    if (S.tab === 'play' && RF.wave) RF.wave.renderMarkersList();
    if (S.tab === 'tools' && RF.wave) RF.wave.updateSelectionUI();
    if (S.tab === 'convert') updateConvertVisibility();
  };

  P.onLanguageChanged = () => {
    syncRecordUI();
    syncPlayUI();
    syncConvertPanel();
    P.refreshTimeLimit();
    P.refreshBacking();
  };

  /* ------------------------------ init ------------------------------ */
  P.init = () => {
    // icons
    RF.setIcon('#searchIcon', 'search', 'sm');
    RF.setIcon('#storageChev', 'chevron-down', 'sm');
    RF.setIcon('#searchClear', 'x', 'sm');
    RF.setIcon('#selectModeBtn', 'check-circle', 'sm');
    RF.setIcon('#importIcon', 'import', 'sm');
    RF.setIcon('#addFolderIcon', 'plus', 'sm');
    RF.setIcon('#settingsIcon', 'sliders', 'sm');
    RF.setIcon('#dockCollapse', 'chevron-down', 'sm');
    RF.setIcon('#bootMark', 'waveform', 'lg');
    if ($('#modalClose')) RF.setIcon('#modalClose', 'x', 'sm');
    ['#skipGrid'].forEach(() => {});

    // static icons inside dynamically used buttons
    RF.initIcons();

    // dock tabs
    $$('.dock-tab').forEach((b) => b.addEventListener('click', () => {
      P.ensureTab(b.dataset.tab);
      if (RF.mobile && RF.mobile.isCompact()) RF.mobile.openSheet('options');
    }));
    const collapse = $('#dockCollapse');
    if (collapse) collapse.addEventListener('click', () => {
      const dock = $('#dock');
      const collapsed = dock.classList.toggle('collapsed');
      collapse.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      setTimeout(() => { if (RF.wave) RF.wave.drawSoon(); }, 240);
    });

    /* ---------- Record panel ---------- */
    const recFormat = $('#recFormat');
    if (recFormat) recFormat.addEventListener('change', onRecFormatChange);
    const recRate = $('#recRate');
    if (recRate) recRate.addEventListener('change', async () => {
      try { S.settings = await RF.saveSettings({ pref_frequency: Number(recRate.value) }); } catch (e) { toast(RF.err(e), 'error'); }
      if (RF.deck) RF.deck.updateDeckHeader();
    });
    const recCh = $('#recChannels');
    if (recCh) recCh.addEventListener('change', async () => {
      try { S.settings = await RF.saveSettings({ pref_conf: Number(recCh.value) }); } catch (e) { toast(RF.err(e), 'error'); }
      if (RF.deck) RF.deck.updateDeckHeader();
    });
    const recBr = $('#recBitrate');
    if (recBr) recBr.addEventListener('change', async () => {
      try { S.settings = await RF.saveSettings({ pref_bitrate: Number(recBr.value) }); } catch (e) { toast(RF.err(e), 'error'); }
    });
    const recQ = $('#recQuality');
    if (recQ) {
      recQ.addEventListener('input', () => { paint(recQ); setTxt($('#recQualityOut'), `${recQ.value} / 10`); });
      recQ.addEventListener('change', async () => {
        try { S.settings = await RF.saveSettings({ pref_quality: Number(recQ.value) }); } catch (e) { toast(RF.err(e), 'error'); }
      });
    }

    const gain = $('#gainSlider');
    if (gain) {
      gain.addEventListener('input', () => {
        const db = (Number(gain.value) - 40) / 2;
        paint(gain); updateGainLabel(db);
        clearTimeout(gainTimer);
        gainTimer = setTimeout(async () => {
          try { S.settings = await RF.saveSettings({ gainvalue: db }); } catch (e) { toast(RF.err(e), 'error'); }
        }, 90);
      });
      gain.addEventListener('change', async () => {
        clearTimeout(gainTimer);
        const db = (Number(gain.value) - 40) / 2;
        try { S.settings = await RF.saveSettings({ gainvalue: db }); } catch (e) { toast(RF.err(e), 'error'); }
      });
    }

    const toggles = $('#recToggles');
    if (toggles) toggles.addEventListener('click', async (ev) => {
      const chip = ev.target.closest('.toggle-chip');
      if (!chip) return;
      const key = chip.dataset.key;
      if (!key) return;
      const cur = s();
      let next;
      if (key === 'pref_agc') next = !(cur.pref_agc || cur.effectsagc);
      else next = !cur[key];
      const patch = {};
      patch[key] = next;
      if (key === 'pref_agc') { patch.pref_agc = next; patch.effectsagc = next; }
      if (key === 'pref_preview' && next) toast(t('preview_on_toast'), 'info', 3000);
      if (key === 'skipsilencevalue' && next && RF.panels.ensureTab) { /* grid stays in record tab */ }
      Object.assign(S.settings, patch);
      chip.classList.toggle('on', next);
      chip.setAttribute('aria-pressed', next ? 'true' : 'false');
      if (key === 'skipsilencevalue') { const grid = $('#skipGrid'); if (grid) grid.hidden = !next; }
      try { S.settings = await RF.saveSettings(patch); } catch (e) { toast(RF.err(e), 'error'); }
      if (RF.deck) RF.deck.updateWaveChips();
    });

    // skip silence sliders
    const skipT = $('#skipThreshold'), skipB = $('#skipBefore'), skipA = $('#skipAfter');
    let skipTimer = 0;
    const saveSkip = (patch) => { clearTimeout(skipTimer); skipTimer = setTimeout(async () => { try { S.settings = await RF.saveSettings(patch); } catch (e) { toast(RF.err(e), 'error'); } }, 110); };
    if (skipT) skipT.addEventListener('input', () => {
      paint(skipT);
      const db = Number(skipT.value) - 120;
      setTxt($('#skipThresholdOut'), `${db} dB`);
      saveSkip({ skipsilencethresholdvalue: db });
    });
    if (skipT) skipT.addEventListener('change', async () => { clearTimeout(skipTimer); try { S.settings = await RF.saveSettings({ skipsilencethresholdvalue: Number(skipT.value) - 120 }); } catch (_) {} });
    if (skipB) {
      skipB.addEventListener('input', () => { paint(skipB); setTxt($('#skipBeforeOut'), t('seconds_short', skipB.value)); saveSkip({ skipsilencebeforevalue: Number(skipB.value) }); });
      skipB.addEventListener('change', async () => { clearTimeout(skipTimer); try { S.settings = await RF.saveSettings({ skipsilencebeforevalue: Number(skipB.value) }); } catch (_) {} });
    }
    if (skipA) {
      skipA.addEventListener('input', () => { paint(skipA); setTxt($('#skipAfterOut'), t('seconds_short', skipA.value)); saveSkip({ skipsilenceaftervalue: Number(skipA.value) }); });
      skipA.addEventListener('change', async () => { clearTimeout(skipTimer); try { S.settings = await RF.saveSettings({ skipsilenceaftervalue: Number(skipA.value) }); } catch (_) {} });
    }

    const tl = $('#timeLimitBtn'); if (tl) tl.addEventListener('click', () => RF.dialogs.timeLimit());
    const bb = $('#backingBtn'); if (bb) bb.addEventListener('click', () => RF.dialogs.backing());
    const bc = $('#backingClear'); if (bc) bc.addEventListener('click', () => RF.library.setBacking(null));
    const split = $('#splitBtn'); if (split) split.addEventListener('click', () => RF.deck.splitRecording());
    const newRec = $('#newRecBtn'); if (newRec) newRec.addEventListener('click', () => RF.deck.startRecording());

    /* ---------- Play panel ---------- */
    const vol = $('#volumeSlider');
    if (vol) {
      vol.addEventListener('input', () => {
        const v = Number(vol.value);
        paint(vol); updateVolumeLabel(v);
        S.settings.volumevalue = v;
        clearTimeout(volTimer);
        volTimer = setTimeout(() => { invoke('set_volume', { value: v }).catch(() => {}); }, 50);
      });
      vol.addEventListener('change', () => {
        clearTimeout(volTimer);
        const v = Number(vol.value);
        invoke('set_volume', { value: v }).catch(() => {});
      });
    }

    const playToggles = $('#panel-play');
    if (playToggles) playToggles.addEventListener('click', async (ev) => {
      const chip = ev.target.closest('.toggle-chip[data-key]');
      if (chip) {
        const key = chip.dataset.key;
        if (key !== 'loopvalue' && key !== 'invertvalue') return;
        const next = !chip.classList.contains('on');
        chip.classList.toggle('on', next);
        chip.setAttribute('aria-pressed', next ? 'true' : 'false');
        S.settings[key] = next;
        try {
          await invoke('set_playback_loop', { loopSel: !!S.settings.loopvalue, invert: !!S.settings.invertvalue });
        } catch (e) { toast(RF.err(e), 'error'); }
        if (RF.wave) { RF.wave.drawSoon(); if (S.activePath && S.selActive) RF.wave.pushSelection(); }
        if (RF.deck) RF.deck.updateWaveChips();
        return;
      }
      const sp = ev.target.closest('#speechToggle');
      if (sp) {
        const on = !sp.classList.contains('on');
        sp.classList.toggle('on', on);
        sp.setAttribute('aria-pressed', on ? 'true' : 'false');
        P.updateStretchEta();
        scheduleStretch(true);
      }
    });

    ['#tempoSlider', '#pitchSlider', '#rateSlider'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', () => { updateStretchLabels(); scheduleStretch(false); });
      el.addEventListener('change', () => { updateStretchLabels(); scheduleStretch(true); });
    });

    const sr = $('#stretchReset');
    if (sr) sr.addEventListener('click', () => {
      const te = $('#tempoSlider'), pe = $('#pitchSlider'), re = $('#rateSlider'), sp = $('#speechToggle');
      if (te) te.value = '0';
      if (pe) pe.value = '0';
      if (re) re.value = '0';
      if (sp) { sp.classList.remove('on'); sp.setAttribute('aria-pressed', 'false'); }
      updateStretchLabels();
      scheduleStretch(true);
      toast(t('stretch_reset_done'), 'info', 1800);
    });

    const addMk = $('#addMarkerBtn');
    if (addMk) addMk.addEventListener('click', () => {
      if (!S.activePath || !S.durationMs) { toast(t('tool_no_file'), 'info', 2000); return; }
      const pos = RF.wave ? RF.wave.currentPosMs() : 0;
      RF.wave.addMarkerAt(pos);
    });

    /* ---------- Tools panel ---------- */
    const grid = $('#toolGrid');
    if (grid) grid.addEventListener('click', (ev) => {
      const tile = ev.target.closest('[data-action]');
      if (tile) onTool(tile.dataset.action);
    });
    const wire = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    wire('nudgeStartMinus', () => RF.wave.nudge('start', -100));
    wire('nudgeStartPlus', () => RF.wave.nudge('start', 100));
    wire('nudgeEndMinus', () => RF.wave.nudge('end', -100));
    wire('nudgeEndPlus', () => RF.wave.nudge('end', 100));
    wire('clearSelBtn', () => RF.wave.clearSelection());

    /* ---------- Convert panel ---------- */
    const convBits = ['#convCodec', '#convRate', '#convChannels', '#convBitrate', '#convQuality', '#convDelete', '#convFilename'];
    convBits.forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', () => { if (id === '#convQuality') { paint(el); setTxt($('#convQualityOut'), `${el.value} / 10`); } updateConvertNote(); });
      el.addEventListener('change', async () => { if (el.type === 'checkbox' || el.tagName === 'SELECT' || id === '#convQuality') await saveConvertSettings(); updateConvertVisibility(); });
    });
    const cgo = $('#btnConvertGo');
    if (cgo) cgo.addEventListener('click', onConvertGo);

    // initial sync
    syncRecordUI();
    syncPlayUI();
    syncConvertPanel();
    P.refreshTimeLimit();
    P.refreshBacking();
  };
})();
