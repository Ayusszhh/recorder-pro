/* Recorder Pro — waveform renderer: smooth 120 Hz live canvas, cached static layers for files,
   overview mini-map, selection, markers, pointer/wheel interactions, paused-recording overwrite scrub. */
'use strict';
(() => {
  const RF = window.RF;
  const S = RF.state;
  const { $, t, toast, esc } = RF;

  Object.assign(RF.CUSTOM_EN, {
    paused_overwrite_hint: 'Paused — tap or drag on the waveform to continue from that point',
    overwrite_from: 'Overwrite from',
    overwrite_set: 'Recording trimmed — press resume to overwrite from %s',
    overwrite_at_end: 'Already at the end of the recording',
    overwrite_failed: 'Could not move the overwrite point'
  });

  const W = (RF.wave = {});
  const GRID_STEPS = [100, 200, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000, 900000, 1800000, 3600000];
  let palCache = null, palKey = '';
  let hintText = null;
  let saveTimer = 0, saveErrAt = 0;
  let panDrag = null;
  const cache = { mainKey: '', main: null, ovKey: '', ov: null };

  W.invalidatePalette = () => { palCache = null; cache.mainKey = ''; cache.ovKey = ''; };

  function hexA(hex, a) {
    hex = String(hex || '').trim();
    if (hex.startsWith('#')) {
      let h = hex.slice(1);
      if (h.length === 3) h = h.split('').map((c) => c + c).join('');
      if (h.length >= 6) {
        const n = parseInt(h.slice(0, 6), 16);
        if (!isNaN(n)) return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
      }
    }
    if (hex.startsWith('rgb')) return hex;
    return hex;
  }

  W.palette = () => {
    const de = document.documentElement;
    const theme = de.dataset.theme || 'console';
    const scheme = de.dataset.scheme || 'dark';
    const palId = theme + ':' + scheme;
    if (palCache && palKey === palId) return palCache;
    const cs = getComputedStyle(de);
    const g = (n, fb) => (cs.getPropertyValue(n) || fb).trim();
    const p = {
      id: palId,
      wave: g('--wave', '#4be3b0'), wave2: g('--wave-2', '#37c9e0'),
      waveInk: g('--wave-ink', '#04251c'),
      accent: g('--accent', '#ff5b45'), accent2: g('--accent-2', '#ff8b5e'),
      amber: g('--amber', '#f6b94b'), ink: g('--ink', '#eef4f0'), ink2: g('--ink-2', '#bcc9c4'),
      muted: g('--muted', '#84948f'), faint: g('--faint', '#5d6d68'),
      panel: g('--panel-solid', '#11181b'), bg: g('--bg', '#090d0f'),
      waveSoft: g('--wave-soft', 'rgba(75,227,176,.13)'), accentSoft: g('--accent-soft', 'rgba(255,91,69,.14)'),
      isLight: scheme === 'light'
    };
    p.grid = p.isLight ? hexA(p.ink, 0.09) : hexA('#ffffff', 0.065);
    p.label = p.muted;
    p.shade = p.isLight ? hexA(p.ink, 0.075) : hexA('#000000', 0.45);
    p.pillBg = p.isLight ? hexA('#ffffff', 0.88) : hexA('#0b1215', 0.84);
    palCache = p; palKey = palId;
    return p;
  };

  /* ------------------------------ time helpers ------------------------------ */
  function isLiveStatus(st) {
    if (!st) return false;
    return st.mode === 'recording' || st.mode === 'preview' || st.mode === 'preview_paused' || st.mode === 'paused';
  }
  W.isLive = () => isLiveStatus(S.status);

  W.liveElapsed = (st) => {
    st = st || S.status;
    if (!st) return 0;
    const active = st.mode === 'recording' || st.mode === 'preview';
    if (S.livePeaksPerf) {
      const base = Number(S.livePeaksMs) || 0;
      if (active && !st.paused) return base + Math.min(160, Math.max(0, performance.now() - S.livePeaksPerf));
      return base;
    }
    const base = Number(st.elapsed_ms) || 0;
    if (active && !st.paused) {
      const dt = Math.max(0, performance.now() - (S.statusPerfAt || performance.now()));
      return base + Math.min(400, dt);
    }
    return base;
  };

  W.currentPosMs = () => {
    const st = S.status;
    if (!st) return 0;
    if (isLiveStatus(st)) return W.liveElapsed(st);
    const pb = st.playback;
    if (!pb || !pb.loaded || pb.backing) return 0;
    let pos = pb.position_ms || 0;
    if (pb.playing) {
      const dt = Math.max(0, performance.now() - (S.statusPerfAt || performance.now()));
      pos += Math.min(dt, 300);
    }
    const dur = S.durationMs || pb.duration_ms || 0;
    pos = RF.clamp(pos, 0, dur);
    if (pb.playing && pb.loop_sel && S.selActive && pb.sel_end_ms > pb.sel_start_ms) {
      if (pb.invert) {
        if (pos > pb.sel_start_ms && pos < pb.sel_end_ms) pos = pb.sel_end_ms < dur ? pb.sel_end_ms : pos;
      } else if (pos > pb.sel_end_ms) {
        pos = pb.sel_start_ms + ((pos - pb.sel_start_ms) % (pb.sel_end_ms - pb.sel_start_ms));
      }
    }
    return pos;
  };

  function fitCanvas(canvas) {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h, ctx, dpr };
  }

  const LAYOUT = (w, h) => {
    const padX = 8, top = 8, bottomLabel = 20;
    const plotBottom = Math.max(top + 24, h - bottomLabel);
    return { padX, top, plotBottom, cy: (top + plotBottom) / 2, half: Math.max(8, (plotBottom - top) / 2 - 2), plotW: Math.max(10, w - padX * 2) };
  };
  W.layoutFor = (w, h = 220) => LAYOUT(w, h);

  function fileView() {
    const dur = S.durationMs || 0;
    if (S.view.end <= S.view.start || S.view.end > dur + 1 || S.view.start < 0) {
      S.view.start = 0; S.view.end = Math.max(1, dur); S.zoom = 1;
    }
    return { live: false, start: S.view.start, end: S.view.end, dur, elapsed: 0, peaks: S.peaks || [] };
  }

  function livePeaksNow(st) {
    if (S.livePeaks && S.livePeaks.length) return S.livePeaks;
    if (st && st.live_peaks && st.live_peaks.length) return st.live_peaks;
    return S.livePeaks || [];
  }

  function liveScaleMs(plotW) { return RF.clamp(plotW * 30, 9000, 18000); }

  function liveView(st, w) {
    st = st || S.status || {};
    const L = LAYOUT(w, 220);
    const el = W.liveElapsed(st);
    const win = liveScaleMs(L.plotW);
    const start = el <= win ? 0 : el - win;
    const end = el <= win ? win : el;
    const peaks = livePeaksNow(st);
    const peakDur = Math.max(0, Number(S.livePeaksMs) || 0) || Math.max(0, Number(st.elapsed_ms) || 0) || (peaks.length ? el : 0);
    return { live: true, start, end, dur: peakDur, elapsed: el, peaks, win };
  }

  function viewFor(w) {
    const st = S.status;
    if (isLiveStatus(st)) return liveView(st, w);
    return fileView();
  }

  function timeToX(ms, view, L) { return L.padX + ((ms - view.start) / Math.max(1, view.end - view.start)) * L.plotW; }
  function xToTime(x, view, L) { return view.start + RF.clamp((x - L.padX) / L.plotW, 0, 1) * (view.end - view.start); }
  W.timeToX = (ms) => { const c = $('#waveCanvas'); const r = c.getBoundingClientRect(); const L = LAYOUT(r.width, r.height); return timeToX(ms, fileView(), L); };
  W.xToTimeRatio = (ms) => { const v = fileView(); return (ms - v.start) / Math.max(1, v.end - v.start); };

  /* ------------------------------ static drawing helpers ------------------------------ */
  function makeLayer(w, h, dpr) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * dpr));
    const cx = c.getContext('2d');
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, cx };
  }

  function drawGrid(ctx, view, L, w, h, pal) {
    const span = Math.max(1, view.end - view.start);
    const step = GRID_STEPS.find((g) => span / g <= 7) || 3600000;
    ctx.save();
    ctx.font = '500 10px "Cascadia Mono", Consolas, ui-monospace, monospace';
    ctx.textBaseline = 'alphabetic';
    const first = Math.ceil((view.start + 0.001) / step) * step;
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    for (let tt = first; tt <= view.end + 1; tt += step) {
      const x = Math.round(timeToX(tt, view, L)) + 0.5;
      if (x < L.padX - 1 || x > L.padX + L.plotW + 1) continue;
      ctx.beginPath(); ctx.moveTo(x, L.top); ctx.lineTo(x, L.plotBottom); ctx.stroke();
      const label = RF.fmtTime(tt, step < 1000 ? 1 : 0);
      ctx.fillStyle = pal.label;
      const tw = ctx.measureText(label).width;
      let tx = x - tw / 2;
      if (tx < L.padX) tx = L.padX;
      if (tx + tw > w - 4) tx = w - 4 - tw;
      ctx.fillText(label, tx, h - 5);
    }
    ctx.restore();
  }

  /* Rounded bars into an offscreen layer (file mode & overview). */
  function drawBarsLayer(ctx, view, L, pal, mode, opts = {}) {
    const peaks = view.peaks || [];
    const n = peaks.length;
    const colStep = opts.colStep || 3, bw = opts.bw || 1.9, radius = opts.radius || 1.6;
    const dur = Math.max(1, view.dur || (view.end - view.start));
    const span = Math.max(1, view.end - view.start);
    if (!n) {
      if (mode === 'normal') {
        ctx.save();
        ctx.strokeStyle = hexA(pal.wave, 0.28); ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(L.padX, L.cy + 0.5); ctx.lineTo(L.padX + L.plotW, L.cy + 0.5); ctx.stroke();
        ctx.restore();
      }
      return;
    }
    const grad = ctx.createLinearGradient(L.padX, 0, L.padX + L.plotW, 0);
    if (mode === 'played') { grad.addColorStop(0, pal.accent2); grad.addColorStop(1, pal.accent); }
    else { grad.addColorStop(0, pal.wave); grad.addColorStop(1, pal.wave2); }
    ctx.fillStyle = grad;
    const canRound = typeof ctx.roundRect === 'function';
    ctx.save();
    for (let x = L.padX; x < L.padX + L.plotW; x += colStep) {
      const t0 = view.start + ((x - L.padX) / L.plotW) * span;
      const t1 = view.start + ((x - L.padX + colStep) / L.plotW) * span;
      if (t1 <= 0 || t0 >= dur) continue;
      const c0 = Math.max(0, t0), c1 = Math.min(dur, t1);
      let i0 = Math.floor((c0 / dur) * n), i1 = Math.ceil((c1 / dur) * n);
      if (i1 <= i0) i1 = i0 + 1;
      i0 = RF.clamp(i0, 0, n - 1); i1 = RF.clamp(i1, i0 + 1, n);
      let pk = 0;
      for (let i = i0; i < i1; i++) if (peaks[i] > pk) pk = peaks[i];
      const amp = Math.pow(RF.clamp(pk, 0, 1), 0.6);
      const hb = Math.max(1.25, amp * L.half * 0.95);
      if (canRound && opts.round !== false) {
        ctx.beginPath();
        ctx.roundRect(x, L.cy - hb, bw, hb * 2, Math.min(radius, bw / 2));
        ctx.fill();
      } else {
        ctx.fillRect(x, L.cy - hb, bw, hb * 2);
      }
    }
    ctx.restore();
  }

  /* Flat, fast live bars (no roundRect): drawn every animation frame. */
  function drawBarsLive(ctx, view, L, pal, tone) {
    const peaks = view.peaks || [];
    const n = peaks.length;
    if (!n) return;
    const colStep = 3, bw = 2;
    const dur = Math.max(1, view.dur || 1);
    const span = Math.max(1, view.end - view.start);
    const grad = ctx.createLinearGradient(L.padX, 0, L.padX + L.plotW, 0);
    if (tone === 'rec') { grad.addColorStop(0, pal.accent2); grad.addColorStop(1, pal.accent); }
    else { grad.addColorStop(0, pal.wave); grad.addColorStop(1, pal.wave2); }
    ctx.save();
    ctx.fillStyle = grad;
    for (let x = L.padX; x < L.padX + L.plotW; x += colStep) {
      const t0 = view.start + ((x - L.padX) / L.plotW) * span;
      const t1 = view.start + ((x - L.padX + colStep) / L.plotW) * span;
      if (t1 <= 0 || t0 >= dur) continue;
      const c0 = Math.max(0, t0), c1 = Math.min(dur, t1);
      let i0 = Math.floor((c0 / dur) * n), i1 = Math.ceil((c1 / dur) * n);
      if (i1 <= i0) i1 = i0 + 1;
      i0 = RF.clamp(i0, 0, n - 1); i1 = RF.clamp(i1, i0 + 1, n);
      let pk = 0;
      for (let i = i0; i < i1; i++) if (peaks[i] > pk) pk = peaks[i];
      const amp = Math.pow(RF.clamp(pk, 0, 1), 0.6);
      const hb = Math.max(1.25, amp * L.half * 0.95);
      ctx.fillRect(x, L.cy - hb, bw, hb * 2);
    }
    ctx.restore();
  }

  function drawMarkers(ctx, view, L, pal) {
    const active = S.markers || [];
    if (!active.length) return;
    ctx.save();
    const topY = L.top + 3;
    for (const m of active) {
      if (m.time_ms < view.start - 50 || m.time_ms > view.end + 50) continue;
      const x = timeToX(m.time_ms, view, L);
      if (x < L.padX - 1 || x > L.padX + L.plotW + 1) continue;
      const selected = S.markerSelected === m.id;
      ctx.strokeStyle = hexA(pal.amber, selected ? 0.98 : 0.72);
      ctx.lineWidth = selected ? 1.8 : 1.2;
      ctx.beginPath(); ctx.moveTo(x, topY + 6); ctx.lineTo(x, L.plotBottom); ctx.stroke();
      const r = selected ? 6 : 4.6;
      ctx.fillStyle = pal.amber;
      ctx.beginPath();
      ctx.moveTo(x, topY - r + 1); ctx.lineTo(x + r, topY + 5); ctx.lineTo(x, topY + r + 5); ctx.lineTo(x - r, topY + 5); ctx.closePath();
      ctx.fill();
      if (selected) {
        ctx.strokeStyle = pal.panel; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.strokeStyle = hexA(pal.amber, 0.55); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x, topY + 5, r + 4.5, 0, Math.PI * 2); ctx.stroke();
      }
      const label = (m.text || '').trim();
      if (label) {
        ctx.font = '600 10.5px "Segoe UI Variable Text", "Segoe UI", sans-serif';
        let text = label;
        const maxW = 118;
        if (ctx.measureText(text).width > maxW) {
          while (text.length > 2 && ctx.measureText(text + '…').width > maxW) text = text.slice(0, -1);
          text += '…';
        }
        const tw = ctx.measureText(text).width;
        const ph = 17, pw = tw + 12;
        let px = x + 9;
        if (px + pw > L.padX + L.plotW) px = x - 9 - pw;
        px = RF.clamp(px, L.padX, L.padX + L.plotW - pw);
        const py = topY + 4;
        ctx.fillStyle = pal.pillBg;
        ctx.strokeStyle = hexA(pal.amber, 0.45);
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') ctx.roundRect(px, py, pw, ph, 6); else ctx.rect(px, py, pw, ph);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = selected ? pal.ink : pal.ink2;
        ctx.textBaseline = 'middle';
        ctx.fillText(text, px + 6, py + ph / 2 + 0.5);
      }
    }
    ctx.restore();
  }

  function drawPlayhead(ctx, view, L, pal, pos, tone) {
    const x = timeToX(pos, view, L);
    if (x < L.padX - 1.5 || x > L.padX + L.plotW + 1.5) return;
    const px = RF.clamp(x, L.padX, L.padX + L.plotW);
    const col = tone === 'rec' ? pal.accent : tone === 'preview' ? pal.wave : pal.ink;
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, L.top); ctx.lineTo(px, L.plotBottom); ctx.stroke();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(px, L.top); ctx.lineTo(px + 5, L.top + 5); ctx.lineTo(px, L.top + 10); ctx.lineTo(px - 5, L.top + 5); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawSelectionFill(ctx, view, L, pal) {
    if (!S.selActive) return;
    const x1 = RF.clamp(timeToX(S.sel.start, view, L), L.padX, L.padX + L.plotW);
    const x2 = RF.clamp(timeToX(S.sel.end, view, L), L.padX, L.padX + L.plotW);
    if (x2 - x1 < 1) return;
    const pb = (S.status && S.status.playback) || {};
    const loop = !!pb.loop_sel, invert = !!pb.invert;
    ctx.save();
    if (invert) {
      ctx.fillStyle = pal.shade;
      ctx.fillRect(L.padX, L.top, x1 - L.padX, L.plotBottom - L.top);
      ctx.fillRect(x2, L.top, L.padX + L.plotW - x2, L.plotBottom - L.top);
      ctx.fillStyle = hexA(pal.accent, 0.07);
      ctx.fillRect(x1, L.top, x2 - x1, L.plotBottom - L.top);
    } else {
      ctx.fillStyle = pal.waveSoft;
      ctx.fillRect(x1, L.top, x2 - x1, L.plotBottom - L.top);
      if (loop) { ctx.fillStyle = hexA(pal.wave, 0.10); ctx.fillRect(x1, L.top, x2 - x1, L.plotBottom - L.top); }
    }
    ctx.restore();
  }

  function drawSelectionEdges(ctx, view, L, pal) {
    if (!S.selActive) return;
    const x1 = RF.clamp(timeToX(S.sel.start, view, L), L.padX, L.padX + L.plotW);
    const x2 = RF.clamp(timeToX(S.sel.end, view, L), L.padX, L.padX + L.plotW);
    if (x2 - x1 < 1) return;
    const pb = (S.status && S.status.playback) || {};
    const loop = !!pb.loop_sel, invert = !!pb.invert;
    ctx.save();
    ctx.strokeStyle = invert ? pal.accent : pal.wave;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x1 + 0.5, L.top - 1); ctx.lineTo(x1 + 0.5, L.plotBottom + 1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2 - 0.5, L.top - 1); ctx.lineTo(x2 - 0.5, L.plotBottom + 1); ctx.stroke();
    const grip = (gx) => {
      ctx.fillStyle = invert ? pal.accent : pal.wave;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(gx - 3.5, L.cy - 16, 7, 32, 3.5); else ctx.rect(gx - 3.5, L.cy - 16, 7, 32);
      ctx.fill();
      ctx.fillStyle = pal.panel;
      ctx.fillRect(gx - 0.75, L.cy - 8, 1.5, 16);
    };
    grip(x1); grip(x2);
    if (loop || invert) {
      const tag = invert ? 'INV' : 'LOOP';
      ctx.font = '700 9px "Cascadia Mono", Consolas, monospace';
      const tw = ctx.measureText(tag).width + 10;
      const tx = RF.clamp((x1 + x2) / 2 - tw / 2, L.padX, L.padX + L.plotW - tw);
      ctx.fillStyle = invert ? pal.accent : pal.wave;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(tx, L.top + 2, tw, 15, 4); else ctx.rect(tx, L.top + 2, tw, 15);
      ctx.fill();
      ctx.fillStyle = invert ? '#fff5f1' : pal.waveInk;
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, tx + 5, L.top + 10);
    }
    ctx.restore();
  }

  function drawOverwriteOverlay(ctx, view, L, pal, w, ms) {
    const x = RF.clamp(timeToX(ms, view, L), L.padX, L.padX + L.plotW);
    ctx.save();
    ctx.fillStyle = hexA(pal.amber, pal.isLight ? 0.14 : 0.10);
    ctx.fillRect(x, L.top, L.padX + L.plotW - x, L.plotBottom - L.top);
    ctx.strokeStyle = pal.amber; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, L.top); ctx.lineTo(x, L.plotBottom); ctx.stroke();
    ctx.fillStyle = pal.amber;
    ctx.beginPath(); ctx.moveTo(x, L.top); ctx.lineTo(x + 5, L.top + 5); ctx.lineTo(x, L.top + 10); ctx.lineTo(x - 5, L.top + 5); ctx.closePath(); ctx.fill();
    const label = `${t('overwrite_from')} ${RF.fmtTime(ms, 1)}`;
    ctx.font = '600 11px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
    const tw = ctx.measureText(label).width;
    const ph = 20, pw = tw + 14;
    let px = x + 8;
    if (px + pw > L.padX + L.plotW) px = x - 8 - pw;
    px = RF.clamp(px, L.padX, Math.max(L.padX, L.padX + L.plotW - pw));
    const py = L.top + 4;
    ctx.fillStyle = pal.pillBg;
    ctx.strokeStyle = hexA(pal.amber, 0.7); ctx.lineWidth = 1;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(px, py, pw, ph, 6); else ctx.rect(px, py, pw, ph);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.ink; ctx.textBaseline = 'middle';
    ctx.fillText(label, px + 7, py + ph / 2 + 0.5);
    ctx.restore();
  }

  function buildMainCache(key, w, h, dpr, pal, view, L) {
    const grid = makeLayer(w, h, dpr); drawGrid(grid.cx, view, L, w, h, pal);
    const normal = makeLayer(w, h, dpr); drawBarsLayer(normal.cx, view, L, pal, 'normal');
    const played = makeLayer(w, h, dpr); drawBarsLayer(played.cx, view, L, pal, 'played');
    cache.main = { grid, normal, played };
    cache.mainKey = key;
  }

  /* ------------------------------ main canvas ------------------------------ */
  W.drawMain = () => {
    const canvas = $('#waveCanvas');
    if (!canvas) return;
    const { w, h, ctx, dpr } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const pal = W.palette();
    const st = S.status || {};
    const live = isLiveStatus(st);
    const L = LAYOUT(w, h);
    const loading = !!S.loadingWave;
    if ($('#waveLoading')) $('#waveLoading').hidden = !loading;

    const hintEl = $('#waveHint');
    let showHint = false, hTxt = '', hOver = false;
    if (live) {
      if (st.paused) { showHint = true; hTxt = t('paused_overwrite_hint'); hOver = true; }
    } else if (!loading && !S.activePath) {
      showHint = true; hTxt = t('wave_hint_idle');
    }
    if (hintEl) {
      hintEl.hidden = !showHint;
      if (showHint) {
        if (hintText !== hTxt) { hintText = hTxt; hintEl.textContent = hTxt; }
        hintEl.classList.toggle('overwrite', hOver);
      }
    }
    if (loading) return;

    if (live) {
      const view = liveView(st, w);
      const preview = !!(st.previewing || st.mode === 'preview' || st.mode === 'preview_paused');
      const tone = preview ? 'preview' : 'rec';
      drawGrid(ctx, view, L, w, h, pal);
      drawBarsLive(ctx, view, L, pal, tone);
      if (st.paused && S.overwriteMs !== null && S.overwriteMs !== undefined) {
        drawOverwriteOverlay(ctx, view, L, pal, w, S.overwriteMs);
      }
      drawPlayhead(ctx, view, L, pal, view.elapsed, tone);
      return;
    }

    if (!S.activePath || !S.durationMs) {
      ctx.save();
      ctx.strokeStyle = hexA(pal.wave, 0.22);
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(L.padX, L.cy + 0.5); ctx.lineTo(L.padX + L.plotW, L.cy + 0.5); ctx.stroke();
      ctx.strokeStyle = pal.grid;
      for (let x = L.padX; x <= L.padX + L.plotW; x += 24) {
        const big = Math.round((x - L.padX) / 24) % 4 === 0;
        ctx.beginPath(); ctx.moveTo(x + 0.5, L.cy + (big ? -5 : -3)); ctx.lineTo(x + 0.5, L.cy + (big ? 5 : 3)); ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const view = fileView();
    const key = [S.waveformKey || S.activePath, S.peaks.length, Math.round(S.durationMs), view.start.toFixed(2), view.end.toFixed(2), w, h, dpr, pal.id].join('|');
    if (cache.mainKey !== key || !cache.main) buildMainCache(key, w, h, dpr, pal, view, L);
    const layer = cache.main;
    ctx.drawImage(layer.grid.c, 0, 0, w, h);
    if (S.selActive) drawSelectionFill(ctx, view, L, pal);
    ctx.drawImage(layer.normal.c, 0, 0, w, h);
    const pos = W.currentPosMs();
    if (pos > view.start) {
      const px = timeToX(pos, view, L);
      const cw = RF.clamp(px - L.padX, 0, L.plotW);
      if (cw > 0.5) {
        ctx.save();
        ctx.beginPath(); ctx.rect(L.padX, 0, cw + 0.5, h); ctx.clip();
        ctx.drawImage(layer.played.c, 0, 0, w, h);
        ctx.restore();
      }
    }
    if (S.selActive) drawSelectionEdges(ctx, view, L, pal);
    drawMarkers(ctx, view, L, pal);
    drawPlayhead(ctx, view, L, pal, pos, 'file');
  };

  /* ------------------------------ overview canvas ------------------------------ */
  function buildOverviewCache(key, w, h, dpr, pal, dur) {
    const padX = 3, plotW = Math.max(4, w - padX * 2), cy = h / 2, half = Math.max(4, h / 2 - 3);
    const L = { padX, top: 2, plotBottom: h - 2, cy, half, plotW };
    const view = { live: false, start: 0, end: dur, dur, peaks: S.peaks || [] };
    const normal = makeLayer(w, h, dpr); drawBarsLayer(normal.cx, view, L, pal, 'normal', { colStep: 2, bw: 1.35, radius: 1 });
    const played = makeLayer(w, h, dpr); drawBarsLayer(played.cx, view, L, pal, 'played', { colStep: 2, bw: 1.35, radius: 1 });
    cache.ov = { normal, played, L };
    cache.ovKey = key;
  }

  W.drawOverview = () => {
    const canvas = $('#overviewCanvas');
    if (!canvas) return;
    const { w, h, ctx, dpr } = fitCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const pal = W.palette();
    const st = S.status || {};
    const live = isLiveStatus(st);
    const padX = 3, plotW = Math.max(4, w - padX * 2), cy = h / 2, half = Math.max(4, h / 2 - 3);
    const L = { padX, top: 2, plotBottom: h - 2, cy, half, plotW };
    if (live) {
      const peaks = livePeaksNow(st);
      if (!peaks.length) return;
      const el = Math.max(400, W.liveElapsed(st));
      const view = { live: true, start: 0, end: el, dur: Math.max(1, S.livePeaksMs || el), peaks };
      drawBarsLive(ctx, view, L, pal, (st.previewing || st.mode === 'preview' || st.mode === 'preview_paused') ? 'preview' : 'rec');
      return;
    }
    if (!S.activePath || !S.durationMs || !S.peaks || !S.peaks.length) {
      ctx.save(); ctx.strokeStyle = hexA(pal.wave, 0.18); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padX, cy + 0.5); ctx.lineTo(padX + plotW, cy + 0.5); ctx.stroke(); ctx.restore();
      return;
    }
    const dur = S.durationMs;
    const key = [S.waveformKey || S.activePath, S.peaks.length, Math.round(dur), w, h, dpr, pal.id].join('|');
    if (cache.ovKey !== key || !cache.ov) buildOverviewCache(key, w, h, dpr, pal, dur);
    const ov = cache.ov;
    ctx.drawImage(ov.normal.c, 0, 0, w, h);
    const pos = W.currentPosMs();
    if (pos > 0) {
      const px = padX + RF.clamp(pos / dur, 0, 1) * plotW;
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, px, h); ctx.clip();
      ctx.drawImage(ov.played.c, 0, 0, w, h);
      ctx.restore();
    }
    ctx.save();
    if (S.zoom > 1.001) {
      const v = fileView();
      const x1 = padX + RF.clamp(v.start / dur, 0, 1) * plotW;
      const x2 = padX + RF.clamp(v.end / dur, 0, 1) * plotW;
      ctx.fillStyle = pal.shade;
      ctx.fillRect(padX, 0, Math.max(0, x1 - padX), h);
      ctx.fillRect(x2, 0, Math.max(0, padX + plotW - x2), h);
      ctx.fillStyle = pal.waveSoft;
      ctx.fillRect(x1, 0, Math.max(2, x2 - x1), h);
      ctx.strokeStyle = pal.wave; ctx.lineWidth = 1.3;
      ctx.strokeRect(x1 + 0.5, 0.75, Math.max(1.5, x2 - x1 - 1), h - 1.5);
      if (typeof ctx.roundRect === 'function') {
        ctx.fillStyle = pal.wave;
        ctx.beginPath(); ctx.roundRect(x1 - 2.5, h / 2 - 7, 5, 14, 2.5); ctx.fill();
        ctx.beginPath(); ctx.roundRect(x2 - 2.5, h / 2 - 7, 5, 14, 2.5); ctx.fill();
      }
    } else {
      ctx.strokeStyle = hexA(pal.wave, 0.22); ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
    }
    const px = padX + RF.clamp(pos / dur, 0, 1) * plotW;
    ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(px, 1); ctx.lineTo(px, h - 1); ctx.stroke();
    ctx.restore();
  };

  W.drawFrame = () => {
    try { W.drawMain(); W.drawOverview(); } catch (e) { console.error(e); }
  };
  W.drawSoon = () => {
    if (W._raf) return;
    W._raf = requestAnimationFrame(() => { W._raf = 0; W.drawFrame(); });
  };

  W.setLoading = (on) => { S.loadingWave = !!on; W.drawSoon(); };

  /* ------------------------------ zoom / view ------------------------------ */
  W.updateZoomTag = () => {
    const el = $('#zoomTag');
    if (!el) return;
    el.textContent = (S.activePath && S.durationMs) ? `${Math.round(S.zoom * 100)}%` : '—';
  };

  W.fitView = () => {
    const dur = S.durationMs || 0;
    S.zoom = 1; S.view.start = 0; S.view.end = Math.max(1, dur);
    W.updateZoomTag(); W.drawSoon();
  };

  W.setZoom = (newZoom, anchorMs, anchorRatio) => {
    const dur = S.durationMs || 0;
    if (!S.activePath || !dur) return;
    newZoom = RF.clamp(newZoom, 1, 300);
    if (newZoom <= 1.01) { W.fitView(); return; }
    const v = fileView();
    const curDur = Math.max(1, v.end - v.start);
    const anchor = anchorMs === undefined ? (v.start + v.end) / 2 : anchorMs;
    const ratio = anchorRatio === undefined ? RF.clamp((anchor - v.start) / curDur, 0, 1) : anchorRatio;
    const newDur = dur / newZoom;
    let ns = anchor - ratio * newDur;
    ns = RF.clamp(ns, 0, Math.max(0, dur - newDur));
    S.zoom = newZoom; S.view.start = ns; S.view.end = ns + newDur;
    W.updateZoomTag(); W.drawSoon();
  };

  /* ------------------------------ selection ------------------------------ */
  W.pushSelection = () => {
    if (!S.activePath || !S.durationMs) return;
    const dur = S.durationMs;
    const s = S.selActive ? Math.round(Math.max(0, Math.min(dur, S.sel.start))) : 0;
    const e = S.selActive ? Math.round(Math.max(0, Math.min(dur, S.sel.end))) : dur;
    RF.invoke('set_playback_selection', { startMs: s, endMs: e }).catch(() => {});
  };

  W.updateSelectionUI = () => {
    const dur = S.durationMs || 0;
    const has = !!S.activePath && dur > 0;
    const st = has ? (S.selActive ? S.sel.start : 0) : 0;
    const en = has ? (S.selActive ? S.sel.end : dur) : 0;
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setTxt('selStartOut', RF.fmtTime(st, 1));
    setTxt('selEndOut', RF.fmtTime(en, 1));
    setTxt('selLenOut', RF.fmtTime(Math.max(0, en - st), 1));
    ['nudgeStartMinus', 'nudgeStartPlus', 'nudgeEndMinus', 'nudgeEndPlus', 'clearSelBtn'].forEach((id) => {
      const b = document.getElementById(id); if (b) b.disabled = !has;
    });
    if (RF.deck && RF.deck.updateWaveChips) RF.deck.updateWaveChips();
  };

  W.setSelection = (start, end, opts = {}) => {
    const dur = S.durationMs || 0;
    if (!dur) return;
    start = RF.clamp(Math.round(start), 0, dur);
    end = RF.clamp(Math.round(end), 0, dur);
    if (start > end) [start, end] = [end, start];
    if (end - start < 20) { S.selActive = false; S.sel = { start: 0, end: dur }; }
    else { S.selActive = true; S.sel = { start, end }; }
    W.updateSelectionUI();
    if (opts.push !== false) W.pushSelection();
    W.renderMarkersList(); W.drawSoon();
  };

  W.clearSelection = () => {
    if (!S.durationMs) return;
    S.selActive = false; S.sel = { start: 0, end: S.durationMs };
    W.pushSelection(); W.updateSelectionUI(); W.drawSoon();
  };

  W.nudge = (edge, delta) => {
    if (!S.activePath || !S.durationMs) return;
    let s = S.selActive ? S.sel.start : 0;
    let e = S.selActive ? S.sel.end : S.durationMs;
    const minLen = 50;
    if (edge === 'start') s = RF.clamp(s + delta, 0, e - minLen);
    else e = RF.clamp(e + delta, s + minLen, S.durationMs);
    if (e - s < minLen) return;
    W.setSelection(s, e);
  };

  /* ------------------------------ markers ------------------------------ */
  W.renderMarkersList = () => {
    const host = $('#markerList');
    if (!host) return;
    if (!S.activePath || !S.durationMs) { host.innerHTML = `<div class="marker-empty">${esc(t('marker_empty'))}</div>`; return; }
    const sorted = S.markers.slice().sort((a, b) => a.time_ms - b.time_ms);
    if (!sorted.length) { host.innerHTML = `<div class="marker-empty">${esc(t('marker_empty'))}</div>`; return; }
    host.innerHTML = sorted.map((m) => {
      const sel = S.markerSelected === m.id;
      const label = (m.text || '').trim() || t('marker_fallback');
      return `<button type="button" class="marker-item ${sel ? 'selected' : ''}" data-marker-id="${esc(m.id)}" title="${esc(t('marker_at', RF.fmtTime(m.time_ms, 1)) + (m.text ? ' — ' + m.text : ''))}">
        <span class="m-time">${RF.fmtTime(m.time_ms, 1)}</span><span class="m-text">${esc(label)}</span></button>`;
    }).join('');
  };

  W.saveMarkers = (immediate = false) => {
    if (!S.activePath || S.markersLoadedFor !== S.activePath) return;
    const path = S.activePath;
    const doSave = async () => {
      if (S.activePath !== path) return;
      const payload = S.markers.map((m) => ({
        id: String(m.id), time_ms: Math.round(RF.clamp(m.time_ms, 0, S.durationMs || m.time_ms)),
        vertical: Number(m.vertical) || 0.5, text: String(m.text || ''), movable: m.movable !== false
      }));
      try { await RF.invoke('save_markers', { path, markers: payload }); }
      catch (e) { if (Date.now() - saveErrAt > 4000) { saveErrAt = Date.now(); toast(RF.err(e), 'error'); } }
    };
    if (immediate) { clearTimeout(saveTimer); return doSave(); }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(doSave, 380);
  };

  W.closeMarkerPopover = () => {
    const pop = $('#markerPopover');
    if (pop) pop.hidden = true;
    S.markerSelected = null;
    W.renderMarkersList(); W.drawSoon();
  };

  W.positionMarkerPopover = (m) => {
    const pop = $('#markerPopover');
    const card = $('#waveCard');
    if (pop.hidden || !m) return;
    const cr = card.getBoundingClientRect();
    const stage = $('#waveStage').getBoundingClientRect();
    const xInStage = W.timeToX(m.time_ms);
    const stageLeftInCard = stage.left - cr.left, stageTopInCard = stage.top - cr.top;
    const pw = pop.offsetWidth || 238;
    const left = RF.clamp(stageLeftInCard + xInStage - pw / 2, 10, cr.width - pw - 10);
    const top = Math.max(34, stageTopInCard + 30);
    pop.style.left = left.toFixed(0) + 'px';
    pop.style.top = top.toFixed(0) + 'px';
  };

  W.openMarkerPopover = (id) => {
    const m = S.markers.find((x) => x.id === id);
    if (!m) return;
    S.markerSelected = id;
    const pop = $('#markerPopover');
    pop.hidden = false;
    pop.innerHTML = `<div class="mp-head"><span id="mpTime">${RF.fmtTime(m.time_ms, 1)}</span><span>${esc(t('marker_fallback'))}</span></div>
      <input type="text" id="mpText" maxlength="120" placeholder="${esc(t('marker_placeholder'))}" value="${esc(m.text || '')}" />
      <div class="mp-nudge">
        <button type="button" class="soft-btn tiny" data-nudge="-1000">−1s</button>
        <button type="button" class="soft-btn tiny" data-nudge="-100">−0.1s</button>
        <button type="button" class="soft-btn tiny" data-nudge="100">+0.1s</button>
        <button type="button" class="soft-btn tiny" data-nudge="1000">+1s</button>
      </div>
      <div class="mp-row">
        <button type="button" class="soft-btn tiny danger-ghost" id="mpDelete">${RF.icon('trash', 'sm')}<span>${esc(t('marker_delete'))}</span></button>
        <span style="flex:1"></span>
        <button type="button" class="btn small primary" id="mpDone">${esc(t('ok'))}</button>
      </div>`;
    W.positionMarkerPopover(m);
    const input = $('#mpText', pop);
    input.addEventListener('input', () => { m.text = input.value; W.renderMarkersList(); W.saveMarkers(); W.drawSoon(); });
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); W.closeMarkerPopover(); } ev.stopPropagation(); });
    pop.querySelectorAll('[data-nudge]').forEach((b) => b.addEventListener('click', () => {
      m.time_ms = RF.clamp(Math.round((m.time_ms + Number(b.dataset.nudge)) / 10) * 10, 0, S.durationMs);
      const tm = $('#mpTime', pop); if (tm) tm.textContent = RF.fmtTime(m.time_ms, 1);
      W.positionMarkerPopover(m); W.renderMarkersList(); W.saveMarkers(); W.drawSoon();
    }));
    $('#mpDelete', pop).addEventListener('click', () => {
      const idx = S.markers.findIndex((x) => x.id === id);
      if (idx >= 0) S.markers.splice(idx, 1);
      W.closeMarkerPopover(); W.saveMarkers(true); toast(t('marker_removed'), 'info', 1800);
    });
    $('#mpDone', pop).addEventListener('click', () => W.closeMarkerPopover());
    W.renderMarkersList(); W.drawSoon();
    setTimeout(() => { try { input.focus(); input.select(); } catch (_) {} }, 30);
  };

  W.addMarkerAt = (ms, text = '') => {
    if (!S.activePath || !S.durationMs || W.isLive() || S.loadingWave) return;
    const tm = RF.clamp(Math.round(ms / 10) * 10, 0, Math.round(S.durationMs));
    const m = { id: 'mk_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6), time_ms: tm, vertical: 0.5, text: text || '', movable: true };
    S.markers.push(m);
    S.markers.sort((a, b) => a.time_ms - b.time_ms);
    W.saveMarkers(true);
    if (RF.panels && RF.panels.ensureTab) RF.panels.ensureTab('play');
    W.openMarkerPopover(m.id);
    toast(t('marker_added'), 'ok', 1800);
  };

  W.jumpMarker = (dir) => {
    if (!S.markers.length || !S.activePath) return;
    const pos = W.currentPosMs();
    const sorted = S.markers.slice().sort((a, b) => a.time_ms - b.time_ms);
    let target = null;
    if (dir < 0) {
      for (let i = sorted.length - 1; i >= 0; i--) if (sorted[i].time_ms < pos - 25) { target = sorted[i]; break; }
      if (!target) target = sorted[sorted.length - 1];
    } else {
      for (let i = 0; i < sorted.length; i++) if (sorted[i].time_ms > pos + 25) { target = sorted[i]; break; }
      if (!target) target = sorted[0];
    }
    if (!target) return;
    S.markerSelected = target.id;
    W.renderMarkersList();
    if (RF.deck) RF.deck.seekTo(target.time_ms);
    W.drawSoon();
  };

  W.reloadMarkers = async () => {
    if (!S.activePath) return;
    const path = S.activePath;
    try {
      const list = await RF.invoke('get_markers', { path });
      if (S.activePath !== path) return;
      S.markers = Array.isArray(list) ? list : [];
      S.markersLoadedFor = path;
      if (!S.markers.some((m) => m.id === S.markerSelected)) { S.markerSelected = null; W.closeMarkerPopover(); }
      W.renderMarkersList(); W.drawSoon();
    } catch (_) {}
  };

  /* ------------------------------ pointer interactions ------------------------------ */
  function localPos(ev) {
    const c = $('#waveCanvas');
    const r = c.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top, w: r.width, h: r.height };
  }

  function markerAt(pos, view, L) {
    if (!S.markers.length) return null;
    if (pos.y > L.top + 30) return null;
    let best = null, bestD = 9.5;
    for (const m of S.markers) {
      const x = timeToX(m.time_ms, view, L);
      const d = Math.abs(x - pos.x);
      if (d <= bestD) { best = m; bestD = d; }
    }
    return best;
  }

  function hitSelection(pos, view, L) {
    if (!S.selActive) return null;
    const x1 = timeToX(S.sel.start, view, L), x2 = timeToX(S.sel.end, view, L);
    if (Math.abs(pos.x - x1) <= 7) return 'start';
    if (Math.abs(pos.x - x2) <= 7) return 'end';
    if (pos.x > x1 && pos.x < x2) return 'inside';
    return null;
  }

  function onDown(ev) {
    if (ev.button !== 0) return;
    const st = S.status || {};
    const live = isLiveStatus(st);
    const pos = localPos(ev);
    const L = LAYOUT(pos.w, pos.h);
    if (live) {
      if (!st.paused || S.loadingWave) return;
      const v = liveView(st, pos.w);
      const maxMs = Math.max(0, S.livePeaksMs || st.elapsed_ms || 0);
      const ms = RF.clamp(xToTime(pos.x, v, L), 0, maxMs);
      S.liveDrag = { x0: pos.x, anchorMs: ms, curMs: ms, moved: false };
      S.overwriteMs = ms;
      ev.preventDefault();
      W.drawSoon();
      return;
    }
    if (!S.activePath || !S.durationMs || S.loadingWave) return;
    const v = fileView();
    const ms = xToTime(pos.x, v, L);
    const mk = markerAt(pos, v, L);
    if (mk) {
      S.drag = { kind: 'marker', id: mk.id, x0: pos.x, origMs: mk.time_ms, anchorMs: ms, moved: false };
      W.openMarkerPopover(mk.id);
      ev.preventDefault();
      return;
    }
    const selHit = hitSelection(pos, v, L);
    if (selHit === 'start' || selHit === 'end') {
      S.drag = { kind: 'handle', edge: selHit, x0: pos.x, orig: { ...S.sel }, moved: false, anchorMs: ms };
    } else if (selHit === 'inside') {
      S.drag = { kind: 'move-sel', x0: pos.x, orig: { ...S.sel }, moved: false, anchorMs: ms };
    } else {
      S.drag = { kind: 'select', x0: pos.x, anchorMs: ms, moved: false, wasSel: S.selActive };
    }
    ev.preventDefault();
  }

  function onMove(ev) {
    const pos = localPos(ev);
    const stage = $('#waveStage');
    const hover = $('#hoverTime');
    const st = S.status || {};
    const live = isLiveStatus(st);

    if (S.liveDrag) {
      const v = liveView(st, pos.w);
      const L = LAYOUT(pos.w, pos.h);
      const maxMs = Math.max(0, S.livePeaksMs || st.elapsed_ms || 0);
      if (Math.abs(pos.x - S.liveDrag.x0) > 1.2) S.liveDrag.moved = true;
      S.liveDrag.curMs = RF.clamp(xToTime(pos.x, v, L), 0, maxMs);
      S.overwriteMs = S.liveDrag.curMs;
      if (hover) hover.hidden = true;
      W.drawSoon();
      return;
    }
    if (S.drag) {
      const drag = S.drag;
      const v = fileView();
      const L = LAYOUT(pos.w, pos.h);
      if (drag.kind === 'marker') {
        if (Math.abs(pos.x - drag.x0) > 1.2) drag.moved = true;
        if (drag.moved) {
          const m = S.markers.find((x) => x.id === drag.id);
          if (m) {
            const msPerPx = (v.end - v.start) / L.plotW;
            m.time_ms = RF.clamp(Math.round((drag.origMs + (pos.x - drag.x0) * msPerPx) / 10) * 10, 0, S.durationMs);
            const tm = $('#mpTime'); if (tm) tm.textContent = RF.fmtTime(m.time_ms, 1);
            W.positionMarkerPopover(m); W.drawSoon();
          }
        }
        return;
      }
      if (drag.kind === 'select') {
        if (Math.abs(pos.x - drag.x0) > 2.5) drag.moved = true;
        if (drag.moved) {
          const ms = xToTime(pos.x, v, L);
          let a = Math.min(drag.anchorMs, ms), b = Math.max(drag.anchorMs, ms);
          S.selActive = true;
          S.sel = { start: RF.clamp(a, 0, S.durationMs), end: RF.clamp(b, 0, S.durationMs) };
          W.updateSelectionUI(); W.drawSoon();
        }
        return;
      }
      if (drag.kind === 'handle') {
        drag.moved = true;
        const ms = RF.clamp(xToTime(pos.x, v, L), 0, S.durationMs);
        const minLen = 50;
        let s = drag.orig.start, e = drag.orig.end;
        if (drag.edge === 'start') s = RF.clamp(ms, 0, e - minLen); else e = RF.clamp(ms, s + minLen, S.durationMs);
        S.sel = { start: s, end: e }; W.updateSelectionUI(); W.drawSoon();
        return;
      }
      if (drag.kind === 'move-sel') {
        if (Math.abs(pos.x - drag.x0) > 2) drag.moved = true;
        if (drag.moved) {
          const ms = xToTime(pos.x, v, L);
          const delta = ms - drag.anchorMs;
          const width = drag.orig.end - drag.orig.start;
          const ns = RF.clamp(drag.orig.start + delta, 0, S.durationMs - width);
          S.sel = { start: ns, end: ns + width }; W.updateSelectionUI(); W.drawSoon();
        }
        return;
      }
      return;
    }

    // hover feedback
    const interactive = live ? st.paused : (!!S.activePath && !!S.durationMs && !S.loadingWave);
    if (interactive && pos.x >= 0 && pos.x <= pos.w && pos.y >= 0 && pos.y <= pos.h) {
      if (live) {
        if (hover) hover.hidden = true;
        stage.dataset.cursor = 'ew';
        return;
      }
      const v = fileView();
      const L = LAYOUT(pos.w, pos.h);
      const ms = xToTime(pos.x, v, L);
      if (hover) {
        hover.hidden = false;
        const txt = RF.fmtTime(ms, 1);
        if (hover.textContent !== txt) hover.textContent = txt;
        hover.style.left = RF.clamp(pos.x, 34, pos.w - 34) + 'px';
      }
      const mk = markerAt(pos, v, L);
      const sh = hitSelection(pos, v, L);
      stage.dataset.cursor = mk ? 'pointer' : (sh === 'start' || sh === 'end') ? 'ew' : sh === 'inside' ? 'move' : '';
    } else if (hover) hover.hidden = true;
  }

  function finishDrag(ev, cancelled) {
    if (S.liveDrag) {
      const d = S.liveDrag;
      S.liveDrag = null;
      const st = S.status || {};
      const live = isLiveStatus(st);
      if (cancelled || !live || !st.paused) { S.overwriteMs = null; W.drawSoon(); return; }
      S.overwriteMs = d.curMs;
      W.drawSoon();
      if (RF.deck && RF.deck.overwriteRecording) RF.deck.overwriteRecording(d.curMs);
      return;
    }
    const drag = S.drag;
    S.drag = null;
    if (!drag) return;
    if (cancelled) { W.drawSoon(); return; }
    if (drag.kind === 'marker') {
      if (drag.moved) { S.markers.sort((a, b) => a.time_ms - b.time_ms); W.saveMarkers(true); W.renderMarkersList(); }
      W.drawSoon();
      return;
    }
    if (drag.kind === 'select') {
      if (drag.moved) {
        if (S.sel.end - S.sel.start < 50) { S.selActive = false; S.sel = { start: 0, end: S.durationMs }; }
        W.updateSelectionUI(); W.pushSelection(); W.drawSoon();
      } else {
        if (drag.wasSel) { S.selActive = false; S.sel = { start: 0, end: S.durationMs }; W.updateSelectionUI(); W.pushSelection(); }
        if (RF.deck) RF.deck.seekTo(drag.anchorMs);
        W.drawSoon();
      }
      return;
    }
    if (drag.kind === 'handle' || drag.kind === 'move-sel') {
      if (drag.moved) {
        if (S.sel.end - S.sel.start < 50) { S.selActive = false; S.sel = { start: 0, end: S.durationMs }; }
        W.updateSelectionUI(); W.pushSelection(); W.drawSoon();
      } else if (drag.anchorMs !== undefined) {
        if (RF.deck) RF.deck.seekTo(drag.anchorMs);
        W.drawSoon();
      }
    }
  }

  function onOverviewDown(ev) {
    if (ev.button !== 0) return;
    if (!S.activePath || !S.durationMs || S.loadingWave || isLiveStatus(S.status) || S.zoom <= 1.001) return;
    const c = $('#overviewCanvas');
    const r = c.getBoundingClientRect();
    const x = RF.clamp((ev.clientX - r.left - 3) / Math.max(1, r.width - 6), 0, 1);
    const t = x * S.durationMs;
    const v = fileView();
    let off = t - v.start;
    if (off < 0 || off > v.end - v.start) off = (v.end - v.start) / 2;
    panDrag = { off };
    ev.preventDefault();
  }
  function onOverviewMove(ev) {
    if (!panDrag) return;
    const c = $('#overviewCanvas');
    const r = c.getBoundingClientRect();
    const x = RF.clamp((ev.clientX - r.left - 3) / Math.max(1, r.width - 6), 0, 1);
    const t = x * S.durationMs;
    const v = fileView();
    const dur = v.end - v.start;
    const ns = RF.clamp(t - panDrag.off, 0, Math.max(0, S.durationMs - dur));
    S.view.start = ns; S.view.end = ns + dur;
    W.drawSoon();
  }
  function onOverviewUp() { if (panDrag) panDrag = null; }

  W.init = () => {
    const stage = $('#waveStage');
    const canvas = $('#waveCanvas');
    const overview = $('#overviewCanvas');

    stage.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', (ev) => finishDrag(ev, false));
    window.addEventListener('pointercancel', (ev) => finishDrag(ev, true));
    canvas.addEventListener('pointerleave', () => {
      const h = $('#hoverTime'); if (h) h.hidden = true;
      const s = $('#waveStage'); if (s && !S.drag && !S.liveDrag) s.dataset.cursor = '';
    });
    canvas.addEventListener('dblclick', (ev) => {
      if (!S.activePath || !S.durationMs || S.loadingWave || isLiveStatus(S.status)) return;
      const pos = localPos(ev);
      const v = fileView();
      const L = LAYOUT(pos.w, pos.h);
      if (markerAt(pos, v, L)) return;
      W.addMarkerAt(xToTime(pos.x, v, L));
    });

    stage.addEventListener('wheel', (ev) => {
      if (!S.activePath || !S.durationMs || S.loadingWave || isLiveStatus(S.status)) return;
      ev.preventDefault();
      const dur = S.durationMs;
      const v = fileView();
      if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
        const delta = (Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY);
        const shift = (delta / 600) * (v.end - v.start);
        const width = v.end - v.start;
        const ns = RF.clamp(v.start + shift, 0, Math.max(0, dur - width));
        S.view.start = ns; S.view.end = ns + width;
        W.drawSoon();
        return;
      }
      const r = canvas.getBoundingClientRect();
      const L = LAYOUT(r.width, r.height);
      const localX = ev.clientX - r.left;
      const anchor = xToTime(localX, v, L);
      const ratio = RF.clamp((anchor - v.start) / Math.max(1, v.end - v.start), 0, 1);
      let factor = RF.clamp(Math.exp(-ev.deltaY * 0.0016), 0.5, 2);
      let nz = S.zoom * factor;
      if (ev.ctrlKey && Math.abs(ev.deltaY) < 1) nz = S.zoom * 1.02;
      nz = RF.clamp(nz, 1, 300);
      if (nz <= 1.02) { W.fitView(); return; }
      W.setZoom(nz, anchor, ratio);
    }, { passive: false });

    overview.addEventListener('pointerdown', onOverviewDown);
    window.addEventListener('pointermove', onOverviewMove);
    window.addEventListener('pointerup', onOverviewUp);
    overview.addEventListener('dblclick', () => { if (S.zoom > 1.001) W.fitView(); });

    const list = $('#markerList');
    if (list) {
      list.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-marker-id]');
        if (!b) return;
        const m = S.markers.find((x) => x.id === b.dataset.markerId);
        if (!m) return;
        if (RF.deck) RF.deck.seekTo(m.time_ms);
        W.openMarkerPopover(m.id);
      });
    }

    document.addEventListener('pointerdown', (ev) => {
      const pop = $('#markerPopover');
      if (!pop || pop.hidden) return;
      if (ev.target.closest('#markerPopover') || ev.target.closest('#waveCanvas') || ev.target.closest('#markerList')) return;
      W.closeMarkerPopover();
    });

    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => { cache.mainKey = ''; cache.ovKey = ''; W.drawSoon(); });
      ro.observe(stage);
      ro.observe(overview);
    }
    window.addEventListener('resize', () => { cache.mainKey = ''; cache.ovKey = ''; W.drawSoon(); });
  };
})();
