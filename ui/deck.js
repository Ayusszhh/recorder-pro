/* Recorder Pro — deck: file loading, transport state machine, status polling, recording, playback, stretch,
   incremental live waveform feed and paused-recording overwrite */
'use strict';
(() => {
  const RF = window.RF;
  const S = RF.state;
  const { $, t, icon, toast, esc, invoke } = RF;

  Object.assign(RF.CUSTOM_EN, {
    track_recording: 'Recording', track_rec: 'Recording', track_preview: 'Preview', track_paused: 'Paused',
    track_playing: 'Playing', track_ready: 'Ready', track_saving: 'Saving…', track_loading: 'Opening…', track_busy: 'Working…',
    preview_never_saves: 'not saved', preview_discarded: 'Preview discarded — nothing was saved.',
    rec_saved: 'Saved %s', split_saved: 'Part saved as %s — recording continues.', split_not_recording: 'Split is only available while recording.',
    preview_paused_toast: 'Preview paused', rec_paused_toast: 'Recording paused', rec_resumed_toast: 'Recording resumed',
    pause_recording: 'Pause recording', resume_recording: 'Resume recording', resume_preview: 'Resume preview',
    time_limit_reached: 'Time limit reached — recording stopped.', time_limit_hit_hint: 'Time limit reached',
    wait_previous: 'Please wait for the current task to finish.',
    stop_recording_first: 'Stop recording before doing that.',
    need_file: 'Select a recording first.',
    stretched_short: 'Stretch', limit_short: 'Limit', markers_n: '%d markers', marker_one: '1 marker',
    status_in: 'In', status_out: 'Out', status_ready: 'Offline engine ready', ffmpeg_missing_msg: 'FFmpeg not found — editing and playback are limited.',
    bridge_error: 'Cannot reach the Recorder Pro engine.', boot_failed: 'Startup failed', retry: 'Retry',
    op_discard: 'Discarding preview…', op_stretch: 'Rendering stretched audio…',
    rec_starting_toast: 'Starting recorder…', saved_undo: 'Saved',
    time_up_stop: 'Stopping at the time limit…'
  });

  const D = (RF.deck = {});
  const setTxt = (el, s) => { if (el && el.__txt !== s) { el.__txt = s; el.textContent = s; } };
  const isFiniteDb = (db) => db !== null && db !== undefined && isFinite(db) && db > -89.5;
  const dbToPct = (db) => {
    if (!isFiniteDb(db) || db <= -60) return 0;
    return RF.clamp(((db + 60) / 60) * 100, 0, 100);
  };
  const chLabel = (n) => {
    n = Number(n);
    if (n === 1) return t('channels_mono');
    if (n === 2) return t('channels_stereo');
    return n > 2 ? `${n} ch` : t('channels_mono');
  };
  RF.chLabel = chLabel;

  let polling = false;
  let pollSeq = 0;
  // Latest outstanding tap/seek target. Polls that were already in flight can carry a stale
  // playback position; while a seek is outstanding the local target wins.
  let seekSeq = 0, seekPending = null;
  let pollTimer = null;
  let started = false;
  const ui = {};

  /* ------------------------------ live frame feed ------------------------------ */
  let liveTimer = 0;
  let liveBusy = false;

  function resetLiveBuffer() {
    S.livePeaks = [];
    S.liveGen = 0;
    S.livePeaksLen = 0;
    S.livePeaksMs = 0;
    S.livePeaksPerf = performance.now();
    S.overwriteMs = null;
    S.liveDrag = null;
    S.liveHold = false;
    S.overwritePromise = null;
  }

  function stopLiveLoop() {
    clearTimeout(liveTimer);
    liveTimer = 0;
    liveBusy = false;
  }

  function applyLiveFrame(f) {
    if (!f) return;
    if (S.liveHold) return;
    const prevGen = S.liveGen || 0;
    if (f.reset || prevGen !== f.gen) {
      S.livePeaks = Array.isArray(f.peaks) ? f.peaks.slice() : [];
    } else if (f.peaks && f.peaks.length) {
      S.livePeaks = S.livePeaks.concat(f.peaks);
    }
    S.liveGen = f.gen || 0;
    S.livePeaksLen = S.livePeaks.length;
    S.livePeaksMs = f.elapsed_ms || 0;
    S.livePeaksPerf = performance.now();
    if (S.overwriteMs !== null && !S.liveDrag && S.overwriteMs > S.livePeaksMs) S.overwriteMs = null;
  }

  function startLiveLoop() {
    if (liveTimer) return;
    const step = async () => {
      liveTimer = 0;
      const st = S.status || {};
      if (!(st.recording || st.previewing)) { liveBusy = false; return; }
      if (!liveBusy && !S.liveHold) {
        liveBusy = true;
        try {
          const f = await invoke('get_live_frame', { from: S.livePeaks.length, gen: S.liveGen || 0 });
          applyLiveFrame(f);
        } catch (_) {}
        liveBusy = false;
      }
      const paused = !!(S.status && S.status.paused);
      liveTimer = setTimeout(step, paused ? 90 : 22);
      if (!paused && RF.wave) RF.wave.drawSoon();
    };
    liveTimer = setTimeout(step, 0);
  }
  D.startLiveLoop = () => { if (!liveTimer) startLiveLoop(); };

  /* ------------------------------ status fetching ------------------------------ */
  const isLive = (st) => !!(st && (st.recording || st.previewing));
  const isActiveStatus = (st) => !!st && (st.recording || st.previewing || st.saving || st.loading || st.stretch_busy || !!st.operation || !!(st.playback && st.playback.playing));

  async function fetchStatus() {
    const seq = ++pollSeq;
    const st = await invoke('get_status');
    if (seq < pollSeq) return S.status;
    const prev = S.status;
    if (seekPending && st && st.playback && !st.playback.playing) st.playback.position_ms = seekPending.targetMs;
    S.prevStatus = prev;
    S.status = st;
    S.statusPerfAt = performance.now();
    S.lastStatusAt = Date.now();
    applyStatus(st, prev || {});
    return st;
  }
  D.refreshStatus = () => fetchStatus().catch(() => {});

  async function pollLoop() {
    if (!polling) return;
    try {
      await fetchStatus();
    } catch (e) {
      if (!S.bridgeWarned) { S.bridgeWarned = true; toast(t('bridge_error'), 'error', 5000); }
    }
    if (!polling) return;
    const st = S.status;
    const ms = isActiveStatus(st) || S.openingFile || S.opStarting ? 50 : 180;
    clearTimeout(pollTimer);
    pollTimer = setTimeout(pollLoop, ms);
  }
  D.startPolling = () => { if (polling) return; polling = true; clearTimeout(pollTimer); pollLoop(); };
  D.stopPolling = () => { polling = false; clearTimeout(pollTimer); };

  /* ------------------------------ apply status ------------------------------ */
  function applyStatus(st, prev) {
    const live = isLive(st);
    const pb = st.playback || {};
    const prevPb = prev.playback || {};

    // ---- live waveform feed + overwrite state ----
    if (live) {
      if (!liveTimer) startLiveLoop();
    } else {
      if (liveTimer) stopLiveLoop();
      if (S.overwriteMs !== null || S.liveDrag) { S.overwriteMs = null; S.liveDrag = null; }
    }

    // ---- stretch busy transition ----
    if (!!prev.stretch_busy !== !!st.stretch_busy) {
      if (RF.panels && RF.panels.setStretchBusy) RF.panels.setStretchBusy(!!st.stretch_busy);
    }

    // ---- playback transitions ----
    if (!!prevPb.playing !== !!pb.playing) {
      if (RF.library) RF.library.setPlayingFlag(!!pb.playing);
      D.updateDeckHeader();
    }
    if (prevPb.loaded && !pb.loaded && S.activePath && !S.openingFile) {
      // playback engine got unloaded (new recording with backing track / file removed)
    }

    // ---- operation completion ----
    if (prev.operation && !st.operation) {
      if (RF.library) RF.library.refreshFiles();
    }
    if (prev.stretch_busy && !st.stretch_busy) {
      if (RF.panels && RF.panels.updateStretchEta) RF.panels.updateStretchEta();
    }

    // ---- automatic stop at time limit (enforced by client; backend only reports) ----
    if (live && !st.paused && st.time_limit_ms > 0 && !S.limitFired && !S.stopInFlight && (st.elapsed_ms || 0) >= st.time_limit_ms) {
      S.limitFired = true;
      toast(t('time_limit_reached'), 'info', 3000);
      D.stopRecording();
    }

    // ---- recovery list changed externally ----
    if (st.recovered && st.recovered.length && (!prev.recovered || prev.recovered.length !== st.recovered.length)) {
      if (RF.showRecovery) RF.showRecovery(st.recovered);
    }

    updateTransportUI(st);
    updateOpBanner(st);
    updateStatusBar(st);
    updateMeter(st, live);
    if (RF.wave) {
      RF.wave.drawSoon();
      if (RF.panels && RF.panels.updateStretchEta) RF.panels.updateStretchEta();
    }
    D.updateWaveChips();
  }

  /* ------------------------------ header / chips ------------------------------ */
  D.updateDeckHeader = () => {
    const titleEl = ui.deckTitle, subEl = ui.deckSub, badge = ui.badge;
    if (!titleEl) return;
    const st = S.status || {};
    const live = isLive(st);
    const s = S.settings || {};
    if (live || (st.saving && S.recTarget)) {
      const preview = !!(st.previewing || S.recPreview);
      const name = preview ? t('preview_title') : (S.recTarget ? RF.baseName(S.recTarget) : t('track_recording'));
      setTxt(titleEl, name);
      const codec = preview ? { label: 'WAV' } : RF.codecById(s.pref_format || 2);
      setTxt(badge, codec.label); badge.hidden = false;
      const subParts = [codec.label, `${Number(s.pref_frequency || 44100)} Hz`, chLabel(s.pref_conf || 1)];
      if (preview) subParts.push(t('preview_never_saves'));
      else if (S.recTarget) subParts.push(String(S.recTarget).replace(/[\\/][^\\/]+$/, ''));
      setTxt(subEl, subParts.join(' · '));
      return;
    }
    const e = S.activePath ? (S.entries.find((x) => x.path === S.activePath) || S.activeEntry) : null;
    if (e && S.activePath) {
      setTxt(titleEl, e.name);
      const ext = (e.ext || RF.codecExtOfPath(e.path) || '').toUpperCase();
      setTxt(badge, ext || 'AUDIO'); badge.hidden = !ext;
      const parts = [];
      if (S.durationMs) parts.push(RF.fmtTimeShort(S.durationMs));
      if (S.sampleRate) parts.push(RF.fmtHz(S.sampleRate));
      if (S.channels) parts.push(chLabel(S.channels));
      if (e.size) parts.push(RF.fmtBytes(e.size));
      if (st.playback && st.playback.ratio && Math.abs(st.playback.ratio - 1) > 0.005) parts.push(`×${Number(st.playback.ratio).toFixed(2)}`);
      setTxt(subEl, parts.join(' · '));
    } else {
      setTxt(titleEl, t('ready_to_record'));
      badge.hidden = true;
      const fmt = RF.codecLabel(s.pref_format || 2);
      const dest = RF.library && S.currentFolder ? ' · ' + RF.library.folderLabel(S.currentFolder) : '';
      setTxt(subEl, `${fmt} · ${Number(s.pref_frequency || 44100)} Hz · ${chLabel(s.pref_conf || 1)}${dest}`);
    }
  };

  D.updateWaveChips = () => {
    const host = ui.waveChips;
    if (!host) return;
    const st = S.status || {};
    const live = isLive(st);
    const s = S.settings || {};
    const parts = [];
    const chip = (text, cls) => `<span class="wave-chip ${cls || ''}">${esc(text)}</span>`;
    if (live) {
      const preview = !!st.previewing;
      const codec = preview ? { label: 'WAV' } : RF.codecById(s.pref_format || 2);
      parts.push(chip(codec.label + (preview ? ' · ' + t('preview') : ''), 'accent'));
      parts.push(chip(`${Number(s.pref_frequency || 44100)} Hz`));
      parts.push(chip(chLabel(s.pref_conf || 1)));
      if (s.effectsns) parts.push(chip(t('effect_ns')));
      if (s.effectsaec) parts.push(chip(t('effect_aec')));
      if (st.time_limit_ms) parts.push(chip(`${t('limit_short')} ${RF.fmtTimeShort(st.time_limit_ms)}`, 'warn'));
      if (st.backing_track) parts.push(chip(`${t('backing')}: ${RF.baseName(st.backing_track)}`, 'warn'));
      else if (s.backing_track) parts.push(chip(`${t('backing')}: ${RF.baseName(s.backing_track)}`, 'warn'));
    } else if (st.saving && (S.recTarget || S.recPreview)) {
      parts.push(chip(S.recPreview ? t('preview_discarded') : t('op_saving'), 'warn'));
    } else if (S.activePath && S.durationMs) {
      if (S.sampleRate) parts.push(chip(RF.fmtHz(S.sampleRate)));
      if (S.channels) parts.push(chip(chLabel(S.channels)));
      if (S.activeEntry && S.activeEntry.size) parts.push(chip(RF.fmtBytes(S.activeEntry.size)));
      const pb = st.playback || {};
      const ratio = Number(pb.ratio || 1);
      if (Math.abs(ratio - 1) > 0.005) parts.push(chip(`${t('stretched_short')} ×${ratio.toFixed(2)} · ${RF.fmtTimeShort(S.durationMs * ratio)}`, 'accent'));
      if (st.loop_sel && pb.loaded) parts.push(chip(t('loop')));
      if (S.markers.length) parts.push(chip(S.markers.length === 1 ? t('marker_one') : t('markers_n', S.markers.length)));
    }
    const key = parts.join('|');
    if (host.__key !== key) { host.__key = key; host.innerHTML = parts.join(''); }
  };

  /* ------------------------------ transport UI ------------------------------ */
  function primarySpec(st) {
    st = st || {};
    if (st.recording || st.previewing) {
      return { name: 'stop', tone: st.previewing ? 'player' : 'record', aria: t('stop'), title: st.previewing ? t('discard') + ' — ' + t('stop') : t('stop') };
    }
    if (st.saving || st.loading || st.operation || S.stopInFlight || S.opStarting) {
      return { name: st.saving ? 'stop' : (S.activePath ? 'play' : 'record'), tone: 'busy', aria: t('track_busy'), title: t('track_busy'), disabled: true };
    }
    if (S.activePath) {
      const playing = !!(st.playback && st.playback.playing);
      return { name: playing ? 'pause' : 'play', tone: 'play', aria: playing ? t('pause') : t('play'), title: playing ? t('pause') : t('play') };
    }
    return { name: 'record', tone: 'record', aria: t('record'), title: t('record') };
  }

  function updateTransportUI(st) {
    if (!ui.btnPrimary) return;
    st = st || {};
    const live = isLive(st);
    const pb = st.playback || {};
    const spec = primarySpec(st);
    const btn = ui.btnPrimary;
    if (btn.dataset.tone !== spec.tone) btn.dataset.tone = spec.tone === 'player' ? 'play' : spec.tone;
    const aria = spec.aria;
    if (btn.getAttribute('aria-label') !== aria) btn.setAttribute('aria-label', aria);
    btn.title = spec.title || aria;
    btn.disabled = !!spec.disabled;
    if (RF.morph && RF.morph._inst) RF.morph.set(spec.name); else if (RF.morph) RF.morph.set(spec.name);
    const wrap = ui.primaryWrap;
    if (wrap) {
      wrap.classList.toggle('recording', !!(st.recording && !st.paused));
      wrap.classList.toggle('previewing', !!(st.previewing && !st.paused));
      wrap.classList.toggle('playing', !!(pb.playing && !live));
      wrap.classList.toggle('busy', !!(st.saving || st.loading || st.operation || S.stopInFlight || S.opStarting));
    }
    btn.classList.toggle('recording-pulse', !!(st.recording && !st.paused));

    // secondary play / pause (recording pause or playback toggle)
    const pp = ui.btnPlayPause;
    if (pp) {
      let name, title, disabled = false;
      if (live) {
        name = st.paused ? 'play' : 'pause';
        title = st.paused ? (st.previewing ? t('resume_preview') : t('resume_recording')) : (st.previewing ? t('pause_recording').replace(/recording/i, t('preview')) : t('pause_recording'));
        if (!st.paused) title = t('pause_recording');
        disabled = !!st.saving;
      } else if (S.activePath) {
        name = pb.playing ? 'pause' : 'play';
        title = pb.playing ? t('pause') : t('play');
        disabled = !!(st.loading || S.loadingWave || st.operation || st.saving);
      } else {
        name = 'play'; title = t('play'); disabled = true;
      }
      if (pp.__icon !== name) { pp.__icon = name; RF.setIcon(pp, name, 'sm'); }
      pp.title = title; pp.setAttribute('aria-label', title);
      pp.disabled = disabled;
      pp.classList.toggle('wave', live ? !st.paused : !!pb.playing);
      pp.classList.toggle('accent', live && !st.paused && false);
    }

    const stopBtn = ui.btnStop;
    if (stopBtn) {
      const title = live ? t('stop') : t('stop');
      stopBtn.title = title; stopBtn.setAttribute('aria-label', title);
      stopBtn.disabled = !live && !(S.activePath && (pb.playing || (pb.position_ms || 0) > 0));
      stopBtn.classList.toggle('accent', live);
    }
    [ui.btnPrevMarker, ui.btnNextMarker].forEach((b) => {
      if (b) b.disabled = live || !S.activePath || !S.markers.length || !!S.loadingWave;
    });

    // wave card visual state
    if (ui.waveCard) {
      ui.waveCard.classList.toggle('is-recording', !!(st.recording && !st.paused));
      ui.waveCard.classList.toggle('is-preview', !!(st.previewing && !st.paused));
    }
    if (ui.waveStage) ui.waveStage.dataset.interactive = (S.activePath && S.durationMs && !S.loadingWave && !live) ? 'true' : 'false';

    // recording indicator pill
    const saving = !!(st.saving && (S.recTarget || S.recPreview || st.recording || st.previewing));
    const showInd = live || saving;
    if (ui.recIndicator) {
      ui.recIndicator.hidden = !showInd;
      ui.recIndicator.classList.toggle('preview', !!(st.previewing || S.recPreview));
      const txt = st.saving ? t('track_saving') : st.previewing ? (st.paused ? t('track_paused') : t('preview')) : (st.paused ? t('track_paused') : t('track_rec'));
      setTxt(ui.recIndicatorText, txt);
    }

    // status pill
    const pills = { recording: ['rec', t('track_rec')], paused: ['rec', t('track_paused')], preview: ['play', t('track_preview')], preview_paused: ['play', t('track_paused')], playing: ['play', t('track_playing')], saving: ['busy', t('track_saving')], loading: ['busy', t('track_loading')], converting: ['busy', t('track_busy')], editing: ['busy', t('track_busy')], idle: ['', t('track_ready')] };
    const modeKey = st.mode || 'idle';
    const [tone, label] = pills[modeKey] || ['', t('track_ready')];
    if (ui.statusPill) {
      if (ui.statusPill.dataset.tone !== tone) { if (tone) ui.statusPill.dataset.tone = tone; else delete ui.statusPill.dataset.tone; }
      setTxt(ui.statusPillText, label);
    }

    // transport status line
    let ts;
    if (live) ts = st.paused ? t('track_paused') : st.previewing ? t('preview') : t('track_rec');
    else if (modeKey === 'playing') ts = t('track_playing');
    else if (modeKey === 'saving') ts = t('track_saving');
    else if (st.operation) ts = t('track_busy');
    else if (st.stretch_busy || S.stretchBusyLocal) ts = t('op_stretch');
    else if (S.openingFile || st.loading) ts = t('track_loading');
    else if (modeKey === 'idle' && S.activePath && S.durationMs) ts = (pb.loaded ? t('track_ready') : t('track_stopped') || t('track_ready'));
    else ts = t('track_ready');
    setTxt(ui.transportStatus, ts);
    if (RF.panels && RF.panels.onStatus) RF.panels.onStatus(st);

    updateTransportTime(st, live);
    D.updateDeckHeader();
    D.updateWaveChips();
  }

  function updateTransportTime(st, live) {
    if (!ui.timeMain) return;
    st = st || S.status || {};
    live = live === undefined ? isLive(st) : live;
    const pb = st.playback || {};
    let main = '00:00.0', total = '00:00.0', mainCls = '';
    if (live) {
      const el = RF.wave ? RF.wave.liveElapsed(st) : (st.elapsed_ms || 0);
      main = RF.fmtTime(el, 1);
      total = st.time_limit_ms ? RF.fmtTime(st.time_limit_ms, 1) : '∞';
      mainCls = st.previewing ? 'play' : (st.paused ? '' : 'rec');
    } else if (S.activePath && S.durationMs) {
      const pos = RF.wave ? RF.wave.currentPosMs() : (pb.position_ms || 0);
      main = RF.fmtTime(pos, 1);
      total = RF.fmtTime(S.durationMs, 1);
      mainCls = pb.playing ? 'play' : '';
    }
    setTxt(ui.timeMain, main);
    setTxt(ui.timeTotal, total);
    if (ui.timeMain.__cls !== mainCls) { ui.timeMain.__cls = mainCls; ui.timeMain.className = 'time-main' + (mainCls ? ' ' + mainCls : ''); }
  }

  /* ------------------------------ op banner / statusbar / meter ------------------------------ */
  function updateOpBanner(st) {
    const banner = ui.opBanner;
    if (!banner) return;
    const op = st.operation || null;
    const saving = !!(st.saving && !isLive(st));
    const show = !!(op || saving);
    if (!show) { if (!banner.hidden) banner.hidden = true; return; }
    if (banner.hidden) banner.hidden = false;
    if (op) {
      setTxt(ui.opLabel, op.label || t('op_default'));
      const pct = RF.clamp(Math.round((Number(op.progress) || 0) * 100), 0, 100);
      ui.opFill.style.width = pct + '%';
      setTxt(ui.opPct, pct + '%');
      ui.opPct.hidden = false;
      ui.opCancel.hidden = false; ui.opCancel.disabled = false;
      banner.dataset.kind = op.kind || 'op';
      banner.dataset.indeterminate = 'false';
    } else {
      setTxt(ui.opLabel, S.recPreview ? t('op_discard') : t('op_saving'));
      ui.opFill.style.width = '100%';
      ui.opPct.hidden = true;
      ui.opCancel.hidden = true;
      banner.dataset.kind = 'saving';
      banner.dataset.indeterminate = 'true';
    }
  }

  function updateStatusBar(st) {
    if (ui.ffmpegLed) ui.ffmpegLed.classList.toggle('err', !st.ffmpeg_ok);
    let left;
    if (!st.ffmpeg_ok) left = t('ffmpeg_missing_msg');
    else if (st.operation) left = st.operation.label || t('op_default');
    else if (st.saving) left = t('op_saving');
    else if (isLive(st)) left = st.previewing ? t('preview_hint') : t('track_rec');
    else left = t('status_ready');
    setTxt(ui.statusLeftText, left);
    const inDev = st.input_device || (S.boot && S.boot.input_hint) || '';
    const outDev = st.output_device || (S.boot && S.boot.output_hint) || '';
    setTxt(ui.statusDevice, `${t('status_in')}: ${inDev || '—'} · ${t('status_out')}: ${outDev || '—'}`);
    setTxt(ui.statusCpu, `CPU ${Math.round(Number(st.cpu) || 0)}%`);
    if (RF.mobile && RF.mobile.updateMicButton) RF.mobile.updateMicButton();
  }

  let holdPct = 0, holdAt = 0;
  function updateMeter(st, live) {
    if (!ui.meter) return;
    if (live && !st.paused) {
      const pct = dbToPct(st.peak_db), rms = dbToPct(st.rms_db);
      ui.meter.classList.remove('idle');
      ui.meterPeak.style.width = pct.toFixed(1) + '%';
      ui.meterRms.style.width = rms.toFixed(1) + '%';
      const now = performance.now();
      if (pct >= holdPct || now - holdAt > 850) { holdPct = pct; holdAt = now; }
      if (ui.meterHold) ui.meterHold.style.insetInlineStart = holdPct.toFixed(1) + '%';
      setTxt(ui.meterDb, isFiniteDb(st.peak_db) ? RF.fmtDb(st.peak_db) : RF.fmtDb(null));
    } else if (!live) {
      ui.meter.classList.add('idle');
      if (holdPct > 0) {
        holdPct = 0; holdAt = 0;
        ui.meterPeak.style.width = '0%'; ui.meterRms.style.width = '0%';
        if (ui.meterHold) ui.meterHold.style.insetInlineStart = '0%';
        setTxt(ui.meterDb, RF.fmtDb(null));
      }
    }
  }

  /* ------------------------------ animation tick (every display refresh) ------------------------------ */
  function tick() {
    requestAnimationFrame(tick);
    const st = S.status;
    if (!st) return;
    const live = isLive(st);
    const playing = !!(st.playback && st.playback.playing);
    if (live || playing) {
      updateTransportTime(st, live);
      // While paused only redraw on demand (pointer scrub / status update); otherwise draw at full refresh rate.
      if ((live && !st.paused) || playing) {
        if (RF.wave) RF.wave.drawFrame();
      }
    }
  }

  /* ------------------------------ recording actions ------------------------------ */
  D.startRecording = async (preview) => {
    const st = S.status || {};
    if (st.recording || st.previewing || S.opStarting || S.stopInFlight) return;
    if (st.saving || st.loading) { toast(t('wait_previous'), 'info', 2200); return; }
    const usePreview = (preview === undefined || preview === null) ? !!S.settings.pref_preview : !!preview;
    S.opStarting = true;
    if (RF.library) RF.library.hideContextMenu();
    updateTransportUI(st);
    try {
      const res = await invoke('start_recording', { preview: usePreview });
      S.recTarget = res.target || null;
      S.recPreview = !!(res.preview || usePreview);
      S.recStartedAt = performance.now();
      S.limitFired = false;
      stopLiveLoop();
      resetLiveBuffer();
      startLiveLoop();
      if (RF.mobile && RF.mobile.closeSheet) RF.mobile.closeSheet();
      if (res.warning) toast(res.warning, 'warn', 5200);
      if (usePreview) toast(t('preview_hint'), 'info', 3600);
    } catch (e) {
      toast(RF.err(e), 'error', 5600);
    }
    S.opStarting = false;
    await D.refreshStatus();
  };

  D.togglePauseRecording = async () => {
    const st = S.status || {};
    if (!isLive(st) || S.stopInFlight) return;
    if (S.overwritePromise) { try { await S.overwritePromise; } catch (_) {} }
    try {
      const paused = await invoke('toggle_pause_recording');
      if (!paused) {
        // Resuming: the recording continues from the (possibly trimmed) end.
        S.overwriteMs = null; S.liveDrag = null;
        S.livePeaksPerf = performance.now();
        if (S.status) S.status.paused = false;
      } else {
        S.overwriteMs = null; S.liveDrag = null;
        S.livePeaksPerf = performance.now();
        if (S.status) S.status.paused = true;
      }
      updateTransportUI(S.status || st);
      if (RF.wave) RF.wave.drawSoon();
      toast(paused ? (st.previewing ? t('preview_paused_toast') : t('rec_paused_toast')) : t('rec_resumed_toast'), 'info', 1500);
    } catch (e) { toast(RF.err(e), 'error'); }
    await D.refreshStatus();
  };

  /// Called while recording is paused after the user taps/drags the live waveform.
  /// Truncates the temporary recording at `ms`; the next resume overwrites from there.
  D.overwriteRecording = async (ms) => {
    const st = S.status || {};
    if (!isLive(st) || !st.paused || S.stopInFlight) { S.overwriteMs = null; if (RF.wave) RF.wave.drawSoon(); return; }
    const cur = Math.max(0, Number(S.livePeaksMs) || Number(st.elapsed_ms) || 0);
    const pos = RF.clamp(Math.round(Number(ms) || 0), 0, Math.round(cur));
    S.liveDrag = null;
    if (pos >= cur - 20) {
      S.overwriteMs = null;
      if (RF.wave) RF.wave.drawSoon();
      return;
    }
    S.liveHold = true;
    const run = (async () => {
      try {
        const res = await invoke('overwrite_recording', { positionMs: pos });
        const newMs = Number(res && res.elapsed_ms);
        const finalMs = isFinite(newMs) ? newMs : pos;
        const oldMs = Math.max(1, cur);
        const keep = Math.max(0, Math.min(S.livePeaks.length, Math.ceil(S.livePeaks.length * (finalMs / oldMs))));
        S.livePeaks = S.livePeaks.slice(0, keep);
        S.livePeaksLen = S.livePeaks.length;
        S.livePeaksMs = finalMs;
        S.livePeaksPerf = performance.now();
        if (S.status) S.status.elapsed_ms = finalMs;
        S.overwriteMs = null; S.liveDrag = null;
        toast(t('overwrite_set', RF.fmtTime(finalMs, 1)), 'ok', 2900);
      } catch (e) {
        S.overwriteMs = null; S.liveDrag = null;
        toast(`${t('overwrite_failed')}: ${RF.err(e)}`, 'error', 5200);
      }
      S.liveHold = false;
      if (RF.wave) RF.wave.drawSoon();
      updateTransportTime(S.status);
    })();
    S.overwritePromise = run;
    await run;
    if (S.overwritePromise === run) S.overwritePromise = null;
  };

  D.stopRecording = async () => {
    const st = S.status || {};
    if (!isLive(st) || S.stopInFlight) return;
    S.stopInFlight = true;
    S.limitFired = false;
    S.overwriteMs = null; S.liveDrag = null;
    const wasPreview = !!st.previewing;
    updateTransportUI(st);
    let res = null;
    try {
      res = await invoke('stop_recording');
      if (res.warning) toast(res.warning, 'warn', 5600);
      await RF.library.refreshFiles();
      if (res.file) {
        const ent = S.entries.find((e) => e.path === res.file) || {
          path: res.file, name: RF.baseName(res.file), stem: RF.stemOf(res.file), ext: RF.codecExtOfPath(res.file),
          size: 0, modified_ms: Date.now(), duration_ms: res.duration_ms || 0, is_video: false
        };
        toast(t('rec_saved', RF.baseName(res.file)), 'ok', 3000);
        if (res.main_storage_file) toast(t('main_storage_saved', res.main_storage_file), 'ok', 4800);
        S.stopInFlight = false;
        S.recTarget = null; S.recPreview = false;
        await D.openEntry(ent);
        await D.refreshStatus();
        return;
      }
      if (wasPreview || S.recPreview) {
        toast(t('preview_discarded'), 'info', 3000);
      }
    } catch (e) {
      toast(RF.err(e), 'error', 6000);
    }
    S.stopInFlight = false;
    S.recTarget = null; S.recPreview = false;
    await D.refreshStatus();
    if (S.activePath) RF.wave.drawSoon();
  };

  D.splitRecording = async () => {
    const st = S.status || {};
    if (!st.recording || st.previewing) { toast(t('split_not_recording'), 'info', 2200); return; }
    if (S.stopInFlight) return;
    try {
      const res = await invoke('split_recording');
      S.limitFired = false;
      S.recTarget = null; // next part gets a fresh timestamp name chosen by the backend
      stopLiveLoop();
      resetLiveBuffer();
      startLiveLoop();
      if (res.warning) toast(res.warning, 'warn', 5200);
      if (res.file) toast(t('split_saved', RF.baseName(res.file)), 'ok', 2800);
      await RF.library.refreshFiles();
    } catch (e) { toast(RF.err(e), 'error', 5600); }
    await D.refreshStatus();
  };

  /* ------------------------------ playback actions ------------------------------ */
  D.openEntry = async (entry, opts = {}) => {
    if (!entry || !entry.path) return;
    const st = S.status || {};
    if (isLive(st)) { toast(t('stop_recording_first'), 'warn', 2600); return; }
    if (S.openingFile) { S.pendingEntry = { entry, opts }; return; }
    S.openingFile = true;
    if (RF.mobile && RF.mobile.onOpenEntry) RF.mobile.onOpenEntry();
    const token = ++S.activeLoadToken;
    S.activePath = entry.path;
    S.activeEntry = entry;
    S.markers = []; S.markersLoadedFor = null; S.markerSelected = null;
    S.peaks = []; S.durationMs = 0; S.sampleRate = 0; S.channels = 0;
    S.selActive = false; S.sel = { start: 0, end: 0 };
    S.zoom = 1; S.view = { start: 0, end: 1 };
    S.loadingWave = true;
    if (RF.wave) { RF.wave.closeMarkerPopover(); RF.wave.setLoading(true); RF.wave.updateSelectionUI(); RF.wave.updateZoomTag(); RF.wave.renderMarkersList(); }
    D.updateDeckHeader(); D.updateWaveChips();
    if (RF.library) { RF.library.renderFileList(); }
    try {
      try { await invoke('stop_playback'); } catch (_) {}
      const wfPromise = invoke('get_waveform', { path: entry.path });
      const mkPromise = invoke('get_markers', { path: entry.path }).catch(() => []);
      await invoke('open_file', { path: entry.path });
      const wf = await wfPromise;
      const mks = await mkPromise;
      if (token !== S.activeLoadToken) { return; }
      S.peaks = wf.peaks || [];
      S.durationMs = wf.duration_ms || 0;
      S.sampleRate = wf.sample_rate || 0;
      S.channels = wf.channels || 0;
      S.waveformKey = entry.path + '#' + token;
      S.view = { start: 0, end: Math.max(1, S.durationMs) };
      S.zoom = 1;
      S.markers = Array.isArray(mks) ? mks : [];
      S.markersLoadedFor = entry.path;
      S.selActive = false;
      S.sel = { start: 0, end: S.durationMs };
      S.loadingWave = false;
      S.openingFile = false;
      if (RF.wave) {
        RF.wave.setLoading(false);
        RF.wave.updateSelectionUI(); RF.wave.updateZoomTag(); RF.wave.renderMarkersList(); RF.wave.drawSoon();
      }
      D.updateDeckHeader(); D.updateWaveChips();
      if (RF.library) RF.library.renderFileList();
      await D.refreshStatus();
      if (opts.play) await D.playLoaded();
    } catch (e) {
      if (token === S.activeLoadToken) {
        S.loadingWave = false; S.openingFile = false;
        if (RF.wave) RF.wave.setLoading(false);
        toast(RF.err(e), 'error', 5600);
        resetActiveInternal(true, true);
      }
    }
    if (S.pendingEntry && !S.openingFile) {
      const p = S.pendingEntry; S.pendingEntry = null;
      D.openEntry(p.entry, p.opts);
    }
  };

  function resetActiveInternal(stop, keepLoadingFlag) {
    const token = ++S.activeLoadToken;
    S.activePath = null; S.activeEntry = null;
    S.durationMs = 0; S.peaks = []; S.sampleRate = 0; S.channels = 0; S.waveformKey = '';
    S.markers = []; S.markersLoadedFor = null; S.markerSelected = null;
    S.selActive = false; S.sel = { start: 0, end: 0 }; S.zoom = 1; S.view = { start: 0, end: 1 };
    S.loadingWave = false; S.stretchBusyLocal = false; S.openingFile = false;
    if (RF.wave) { RF.wave.setLoading(false); RF.wave.closeMarkerPopover(); RF.wave.updateSelectionUI(); RF.wave.updateZoomTag(); RF.wave.renderMarkersList(); RF.wave.drawSoon(); }
    if (stop) invoke('close_file').catch(() => {});
    D.updateDeckHeader(); D.updateWaveChips();
    if (RF.library) RF.library.renderFileList();
    if (!keepLoadingFlag) D.refreshStatus();
    return token;
  }
  D.resetActive = (stop = true) => {
    resetActiveInternal(stop, false);
    if (S.pendingEntry && !S.openingFile) {
      const p = S.pendingEntry; S.pendingEntry = null;
      D.openEntry(p.entry, p.opts);
    }
  };

  D.reloadWaveformForActive = async () => {
    if (!S.activePath || S.loadingWave) return;
    const path = S.activePath;
    const token = S.activeLoadToken;
    try {
      const wf = await invoke('get_waveform', { path });
      if (S.activePath !== path || token !== S.activeLoadToken) return;
      S.peaks = wf.peaks || [];
      S.durationMs = wf.duration_ms || S.durationMs;
      S.sampleRate = wf.sample_rate || S.sampleRate;
      S.channels = wf.channels || S.channels;
      S.waveformKey = path + '#r' + Date.now();
      if (S.view.end > S.durationMs + 1 || S.view.start < 0) { S.view.start = 0; S.view.end = Math.max(1, S.durationMs); S.zoom = 1; if (RF.wave) RF.wave.updateZoomTag(); }
      S.sel = S.selActive ? { start: Math.min(S.sel.start, S.durationMs), end: Math.min(S.sel.end, S.durationMs) } : { start: 0, end: S.durationMs };
      if (RF.wave) { RF.wave.updateSelectionUI(); RF.wave.renderMarkersList(); RF.wave.drawSoon(); RF.wave.pushSelection(); }
      D.updateDeckHeader(); D.updateWaveChips();
      await D.refreshStatus();
    } catch (_) {}
  };

  D.onFileModified = (path) => { if (S.activePath && path && S.activePath.toLowerCase() === path.toLowerCase()) D.reloadWaveformForActive(); };
  D.onRenamed = (oldPath, newPath) => {
    if (S.activePath && S.activePath.toLowerCase() === oldPath.toLowerCase()) {
      S.activePath = newPath;
      if (S.activeEntry) S.activeEntry = Object.assign({}, S.activeEntry, { path: newPath, name: RF.baseName(newPath), ext: RF.codecExtOfPath(newPath), stem: RF.stemOf(newPath) });
      S.markersLoadedFor = newPath;
      D.updateDeckHeader();
    }
  };

  D.syncWithEntries = () => {
    if (!S.activePath) return;
    const ent = S.entries.find((e) => e.path === S.activePath);
    if (ent) { S.activeEntry = ent; return; }
    const st = S.status || {};
    const loadedPath = st.playback && st.playback.path;
    if (loadedPath && loadedPath.toLowerCase() === S.activePath.toLowerCase()) return;
    if (S.loadingWave || S.openingFile || S.stopInFlight) return;
    resetActiveInternal(false, false);
  };

  D.playLoaded = async () => {
    const st = S.status || {};
    if (isLive(st)) return;
    if (!S.activePath) return;
    const pb = st.playback || {};
    try {
      if (!pb.loaded) {
        const ent = S.activeEntry || S.entries.find((e) => e.path === S.activePath);
        if (!ent) { toast(t('file_missing'), 'warn'); return; }
        await D.openEntry(ent, { play: true });
        return;
      }
      await invoke('play_playback');
    } catch (e) { toast(RF.err(e), 'error', 5000); }
    await D.refreshStatus();
  };

  D.pausePlayback = async () => {
    try { await invoke('pause_playback'); } catch (e) { toast(RF.err(e), 'error'); }
    await D.refreshStatus();
  };

  D.stopPlayback = async () => {
    try { await invoke('stop_playback'); } catch (_) {}
    await D.refreshStatus();
    if (RF.wave) RF.wave.drawSoon();
  };

  D.togglePlayPause = async () => {
    const st = S.status || {};
    if (isLive(st)) return;
    if (!S.activePath) return;
    const pb = st.playback || {};
    if (pb.loaded && pb.playing) await D.pausePlayback();
    else await D.playLoaded();
  };

  D.seekTo = async (ms) => {
    if (!S.activePath || !S.durationMs) return;
    const st = S.status || {};
    if (isLive(st)) return;
    const pos = RF.clamp(Math.round(ms), 0, Math.round(S.durationMs));
    // Move the cursor locally right away: tools opened immediately after a tap (e.g. Insert
    // silence) must see the tapped position even before the backend seek round-trip finishes.
    const id = ++seekSeq;
    const prev = st.playback ? st.playback.position_ms : undefined;
    seekPending = { id, targetMs: pos };
    if (st.playback) { st.playback.position_ms = pos; S.statusPerfAt = performance.now(); }
    if (RF.wave) RF.wave.drawSoon();
    updateTransportTime(S.status);
    let failed = false;
    try { await invoke('seek_playback', { positionMs: pos }); } catch (_) { failed = true; }
    if (id === seekSeq) {
      seekPending = null;
      if (failed && S.status && S.status.playback && prev !== undefined) S.status.playback.position_ms = prev;
    }
    if (RF.wave) RF.wave.drawSoon();
    updateTransportTime(S.status);
    D.refreshStatus();
  };

  D.applyStretch = async (tempo, pitch, rate, speech) => {
    const reqId = (S.stretchReqId = (S.stretchReqId || 0) + 1);
    S.stretchBusyLocal = true;
    if (RF.panels && RF.panels.updateStretchEta) RF.panels.updateStretchEta();
    if (!S.activePath) {
      try {
        S.settings = await RF.saveSettings({ tempovalue: tempo, pitchvalue: pitch, ratevalue: rate, speechvalue: speech });
      } catch (e) { toast(RF.err(e), 'error'); }
      S.stretchBusyLocal = false;
      if (RF.panels && RF.panels.updateStretchEta) RF.panels.updateStretchEta();
      return;
    }
    try {
      await invoke('set_stretch', { tempo: Number(tempo) || 0, pitch: Number(pitch) || 0, rate: Number(rate) || 0, speech: !!speech });
      S.settings.tempovalue = Number(tempo) || 0;
      S.settings.pitchvalue = Number(pitch) || 0;
      S.settings.ratevalue = Number(rate) || 0;
      S.settings.speechvalue = !!speech;
    } catch (e) {
      if (reqId === S.stretchReqId) toast(RF.err(e), 'error', 5200);
    }
    if (reqId === S.stretchReqId) {
      S.stretchBusyLocal = false;
      if (RF.panels && RF.panels.updateStretchEta) RF.panels.updateStretchEta();
      D.refreshStatus();
    }
  };

  /* ------------------------------ primary action ------------------------------ */
  async function onPrimary() {
    const st = S.status || {};
    if (st.recording || st.previewing) { await D.stopRecording(); return; }
    if (st.saving || st.loading || st.operation || S.stopInFlight || S.opStarting) return;
    if (S.activePath) {
      if (st.playback && st.playback.playing) await D.pausePlayback();
      else await D.playLoaded();
      return;
    }
    await D.startRecording();
  }

  async function onPlayPause() {
    const st = S.status || {};
    if (isLive(st)) { await D.togglePauseRecording(); return; }
    await D.togglePlayPause();
  }

  async function onStopBtn() {
    const st = S.status || {};
    if (isLive(st)) { await D.stopRecording(); return; }
    if (S.activePath) await D.stopPlayback();
  }

  D.refreshLabels = () => {
    const st = S.status || {};
    updateTransportUI(st);
    D.updateDeckHeader();
    D.updateWaveChips();
    if (RF.wave) RF.wave.renderMarkersList();
  };

  /* ------------------------------ init ------------------------------ */
  D.init = () => {
    ui.primaryWrap = $('#primaryWrap'); ui.btnPrimary = $('#btnPrimary'); ui.primaryIcon = $('#primaryIcon'); ui.btnPlayPause = $('#btnPlayPause'); ui.btnStop = $('#btnStop');
    ui.btnPrevMarker = $('#btnPrevMarker'); ui.btnNextMarker = $('#btnNextMarker');
    ui.btnMeta = $('#btnMeta'); ui.btnMore = $('#btnMore');
    ui.deckTitle = $('#deckTitle'); ui.deckSub = $('#deckSub'); ui.badge = $('#deckFormatBadge');
    ui.recIndicator = $('#recIndicator'); ui.recIndicatorText = $('#recIndicatorText');
    ui.statusPill = $('#statusPill'); ui.statusPillText = $('#statusPillText');
    ui.timeMain = $('#timeMain'); ui.timeTotal = $('#timeTotal'); ui.transportStatus = $('#transportStatus');
    ui.waveCard = $('#waveCard'); ui.waveStage = $('#waveStage'); ui.waveChips = $('#waveChips');
    ui.opBanner = $('#opBanner'); ui.opLabel = $('#opLabel'); ui.opFill = $('#opFill'); ui.opPct = $('#opPct'); ui.opCancel = $('#opCancel');
    ui.ffmpegLed = $('#ffmpegLed'); ui.statusLeftText = $('#statusLeftText'); ui.statusDevice = $('#statusDevice'); ui.statusCpu = $('#statusCpu');
    ui.meter = $('#meter'); ui.meterPeak = $('#meterPeak'); ui.meterPeakHold = $('#meterPeakHold'); ui.meterRms = $('#meterRms'); ui.meterDb = $('#meterDb');

    RF.setIcon(ui.btnStop, 'stop', 'sm');
    RF.setIcon(ui.btnPrevMarker, 'marker-prev', 'sm');
    RF.setIcon(ui.btnNextMarker, 'marker-next', 'sm');
    RF.setIcon(ui.btnMeta, 'tag', 'sm');
    RF.setIcon(ui.btnMore, 'more-h', 'sm');
    if (ui.btnPlayPause) RF.setIcon(ui.btnPlayPause, 'play', 'sm');
    if (ui.btnStop) { ui.btnStop.title = t('stop'); ui.btnStop.setAttribute('aria-label', t('stop')); }
    if (ui.btnPrevMarker) { ui.btnPrevMarker.title = t('markers'); ui.btnPrevMarker.setAttribute('aria-label', t('markers')); }
    if (ui.btnNextMarker) { ui.btnNextMarker.title = t('markers'); ui.btnNextMarker.setAttribute('aria-label', t('markers')); }
    if (ui.btnMeta) { ui.btnMeta.title = t('metadata'); ui.btnMeta.setAttribute('aria-label', t('metadata')); }
    if (ui.btnMore) { ui.btnMore.title = t('more_actions'); ui.btnMore.setAttribute('aria-label', t('more_actions')); }

    RF.morph.init(ui.primaryIcon || $('#primaryIcon'));
    resetLiveBuffer();
    S.livePeaksPerf = 0;

    ui.btnPrimary.addEventListener('click', onPrimary);
    if (ui.btnPlayPause) ui.btnPlayPause.addEventListener('click', onPlayPause);
    if (ui.btnStop) ui.btnStop.addEventListener('click', onStopBtn);
    if (ui.btnPrevMarker) ui.btnPrevMarker.addEventListener('click', () => RF.wave.jumpMarker(-1));
    if (ui.btnNextMarker) ui.btnNextMarker.addEventListener('click', () => RF.wave.jumpMarker(1));
    if (ui.btnMeta) ui.btnMeta.addEventListener('click', () => { if (S.activePath) RF.dialogs.metadata(S.activePath); });
    if (ui.btnMore) ui.btnMore.addEventListener('click', (ev) => {
      const rect = ev.currentTarget.getBoundingClientRect();
      const x = rect.left - 190, y = rect.bottom + 6;
      if (S.activeEntry) { RF.library.entryMenu(S.activeEntry, { clientX: Math.max(8, x), clientY: y }); return; }
      RF.library.showContextMenu(Math.max(8, x), y, [
        { label: t('record'), icon: 'mic', onClick: () => D.startRecording() },
        { label: t('import_media'), icon: 'import', onClick: () => RF.library.importMedia() },
        { sep: true },
        { label: t('settings_title'), icon: 'sliders', onClick: () => RF.dialogs.settings('storage') }
      ]);
    });
    if (ui.opCancel) ui.opCancel.addEventListener('click', async () => {
      ui.opCancel.disabled = true;
      try { await invoke('cancel_operation'); toast(t('op_cancel_done'), 'info', 2200); } catch (e) { toast(RF.err(e), 'error'); }
      D.refreshStatus();
    });

    if (!started) { started = true; requestAnimationFrame(tick); }
  };

  /* Called by app.js after language switches */
  D.onLanguageChanged = () => D.refreshLabels();
})();
