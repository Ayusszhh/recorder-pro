/* Recorder Pro — dialogs: rename, convert, merge/concat order, stretch export, time limit, backing track */
'use strict';
(() => {
  const RF = window.RF;
  const S = RF.state;
  const { $, t, icon, toast, esc, invoke } = RF;

  const D = (RF.dialogs = RF.dialogs || {});

  D.CODEC_FROM_EXT = { wav: 1, mp3: 2, ogg: 3, wma: 4, flac: 5, opus: 6, m4a: 7, aac: 7, mp4: 7, m4v: 7, webm: 3, mkv: 3, mka: 3 };

  D.codecFromPath = (p) => D.CODEC_FROM_EXT[RF.codecExtOfPath(p)] || 0; // 0 -> converted dialog falls back to MP3

  D.codecOptions = (selected) => RF.CODECS.map((c) => `<option value="${c.id}" ${Number(selected) === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
  D.rateOptions = (selected) => RF.RATES.map((r) => `<option value="${r}" ${Number(selected) === r ? 'selected' : ''}>${r} Hz</option>`).join('');
  D.bitrateOptions = (selected) => RF.BITRATES.map((b) => `<option value="${b}" ${Number(selected) === b ? 'selected' : ''}>${b} kbps</option>`).join('');
  D.channelOptions = (selected) => [1, 2, 0].map((c) => `<option value="${c}" ${Number(selected) === c ? 'selected' : ''}>${esc(t(c === 1 ? 'channels_mono' : c === 2 ? 'channels_stereo' : 'channels_dual'))}</option>`).join('');

  D.showError = (body, msg) => {
    if (!body) return;
    let box = body.querySelector('.form-error');
    if (!box) {
      box = document.createElement('div');
      box.className = 'callout form-error';
      body.appendChild(box);
    }
    box.hidden = !msg;
    if (msg) box.innerHTML = `<span class="c-ico">${icon('alert-triangle', 'sm')}</span><span>${esc(msg)}</span>`;
  };

  D.fileSummary = (name, meta, iconName = 'file-audio') => `<div class="dialog-file-summary">
    <span class="fs-ico">${icon(iconName, 'sm')}</span>
    <span class="fs-copy"><div class="fs-name">${esc(name)}</div><div class="fs-meta">${esc(meta || '')}</div></span>
  </div>`;

  D.editOpts = (paths, filename) => {
    const s = S.settings || {};
    const first = (paths && paths[0]) || '';
    let codec = D.codecFromPath(first);
    if (!codec) codec = Number(s.pref_edit_tool_codec || 0) || 2;
    let frequency = Number(s.pref_edit_tool_frequence || 44100);
    let config = Number(s.pref_edit_tool_config === undefined || s.pref_edit_tool_config === null ? 1 : s.pref_edit_tool_config);
    // Edits of the open file keep its sample rate and channel layout when the deck knows them,
    // so trimming or fading a 48 kHz stereo recording never silently yields 44.1 kHz mono.
    const activeMatch = !!first && !!S.activePath && first.toLowerCase() === S.activePath.toLowerCase();
    const rates = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
    if (activeMatch && rates.includes(Number(S.sampleRate))) frequency = Number(S.sampleRate);
    if (activeMatch && (S.channels === 1 || S.channels === 2)) config = S.channels === 2 ? 2 : 1;
    return {
      filename: filename && filename.trim() ? filename.trim() : null,
      codec,
      frequency,
      config,
      bitrate: Number(s.pref_edit_tool_bitrate || 128),
      quality: Number(s.pref_edit_tool_quality || 7),
      delete_original: !!s.pref_edit_tool_delete
    };
  };

  D.openOutputIfInFolder = (outputPath) => {
    const ent = S.entries.find((e) => e.path === outputPath);
    if (ent && RF.deck) RF.deck.openEntry(ent);
  };

  /* ------------------------------ generic edit runner ------------------------------ */
  D.runEdit = async (req, opts, hooks = {}) => {
    try {
      const res = await invoke('edit_file', { req, opts });
      const singleOps = ['cut', 'crop', 'stretch', 'fadein', 'fadeout', 'normalize', 'reverse', 'silence', 'cleanup'];
      const src = req.paths && req.paths[0];
      if (opts.delete_original && singleOps.includes(req.op) && src && S.activePath && src.toLowerCase() === S.activePath.toLowerCase()) {
        if (RF.deck && RF.deck.resetActive) RF.deck.resetActive(true);
      }
      await RF.library.refreshFiles();
      if (res.warning) toast(res.warning, 'warn', 5600);
      toast(t('edit_done', RF.baseName(res.output)), 'ok', 4200);
      D.openOutputIfInFolder(res.output);
      return res;
    } catch (e) {
      if (hooks.onError) hooks.onError(RF.err(e));
      throw e;
    }
  };

  D.runConvert = async (path, opts) => {
    const res = await invoke('convert_file', { path, opts });
    if (res.deleted_original && S.activePath && S.activePath.toLowerCase() === path.toLowerCase()) {
      if (RF.deck && RF.deck.resetActive) RF.deck.resetActive(true);
    }
    await RF.library.refreshFiles();
    if (res.warning) toast(res.warning, 'warn', 5600);
    toast(t('conv_done', RF.baseName(res.output)), 'ok', 4200);
    D.openOutputIfInFolder(res.output);
    return res;
  };

  /* ------------------------------ editing tool dialogs ------------------------------ */
  D.askSeconds = (opts = {}) => new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const min = opts.min === undefined ? 0 : Number(opts.min);
    const max = opts.max === undefined ? 600 : Number(opts.max);
    const allowEmpty = !!opts.allowEmpty;
    const fmtNum = (n) => String(Math.round(Number(n) * 1000) / 1000);
    RF.openModal({
      title: opts.title || '', icon: opts.icon || 'clock',
      body: `${opts.lead ? `<p class="lead">${esc(opts.lead)}</p>` : ''}
        <div class="field"><label for="secInput">${esc(opts.label || '')}</label>
          <input id="secInput" type="number" inputmode="decimal" min="${fmtNum(min)}" max="${fmtNum(max)}" step="${opts.step || 0.1}" value="${opts.value === undefined || opts.value === null ? '' : esc(String(opts.value))}" placeholder="${esc(opts.placeholder || '')}" autocomplete="off" /></div>
        <p class="note">${esc(opts.hint || '')}</p>`,
      foot: `<button class="btn ghost" data-act="cancel">${esc(t('cancel'))}</button>
             <button class="btn primary" data-act="ok">${icon(opts.icon || 'check', 'sm')}<span>${esc(opts.confirmLabel || t('apply'))}</span></button>`,
      onOpen: (body, foot, close) => {
        const input = $('#secInput', body), ok = foot.querySelector('[data-act="ok"]');
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
        const submit = () => {
          const raw = String(input.value == null ? '' : input.value).trim();
          if (!raw && allowEmpty) { finish(Number(opts.emptyValue) || 0); RF.closeModal(true); return; }
          const v = Number(raw);
          if (!raw || !isFinite(v) || v < min || v > max) {
            D.showError(body, t('duration_invalid', fmtNum(min), fmtNum(max)));
            return;
          }
          finish(Math.round(v * 1000));
          RF.closeModal(true);
        };
        ok.addEventListener('click', submit);
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } });
      },
      onClose: () => finish(null)
    });
  });

  D.fadeDialog = (op, durationMs) => {
    const isIn = op === 'fadein';
    const autoSec = Math.min(1.5, Math.max(0.05, (durationMs / 1000) * 0.25));
    const def = Math.round(autoSec * 10) / 10;
    return D.askSeconds({
      title: t(isIn ? 'fade_in' : 'fade_out'), icon: isIn ? 'fade-in' : 'fade-out',
      lead: t(isIn ? 'fade_in_hint' : 'fade_out_hint'), label: t('fade_length'),
      value: def, placeholder: t('fade_auto_ph'), hint: t('fade_auto_note'),
      min: 0.02, max: Math.max(0.02, Math.round(durationMs) / 1000), step: 0.1,
      allowEmpty: true, emptyValue: 0, confirmLabel: t('fade_apply')
    });
  };

  D.silenceDialog = (posMs, durationMs) => {
    const roundedPos = Math.max(0, Math.min(durationMs, Math.round((posMs || 0) / 10) * 10));
    return D.askSeconds({
      title: t('insert_silence'), icon: 'silence',
      lead: t('silence_at', RF.fmtTime(roundedPos, 1)), label: t('silence_length'),
      value: 1, min: 0.05, max: 3600, step: 0.1, allowEmpty: false,
      hint: t('silence_hint'), confirmLabel: t('silence_apply')
    });
  };

  D.cleanupDialog = (entry) => new Promise((resolve) => {
    let done = false, preset = 'medium';
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const choices = [['light', 'cleanup_light'], ['medium', 'cleanup_medium'], ['strong', 'cleanup_strong'], ['voice', 'cleanup_voice']];
    const describe = (id) => ({
      light: () => t('cleanup_light_desc'), medium: () => t('cleanup_medium_desc'),
      strong: () => t('cleanup_strong_desc'), voice: () => t('cleanup_voice_desc')
    }[id] || (() => t('cleanup_medium_desc')))();
    RF.openModal({
      title: t('cleanup'), icon: 'cleanup',
      body: `${entry ? D.fileSummary(entry.name, `${RF.fmtTimeShort(entry.duration_ms)} - ${(entry.ext || '').toUpperCase()}`) : ''}
        <p class="lead">${esc(t('cleanup_hint'))}</p>
        <div class="cleanup-grid" role="radiogroup" aria-label="${esc(t('cleanup'))}">
          ${choices.map(([id, key]) => `<button type="button" class="cleanup-opt${id === 'medium' ? ' on' : ''}" data-preset="${id}" role="radio" aria-checked="${id === 'medium' ? 'true' : 'false'}">
            <span class="co-name">${esc(t(key))}</span><span class="co-check">${icon('check', 'sm')}</span></button>`).join('')}
        </div>
        <p class="note" id="cleanupDesc">${esc(t('cleanup_medium_desc'))}</p>`,
      foot: `<button class="btn ghost" data-act="cancel">${esc(t('cancel'))}</button>
             <button class="btn primary" data-act="ok">${icon('cleanup', 'sm')}<span>${esc(t('cleanup_apply'))}</span></button>`,
      onOpen: (body, foot, close) => {
        const desc = $('#cleanupDesc', body);
        body.querySelectorAll('.cleanup-opt').forEach((b) => b.addEventListener('click', () => {
          preset = b.dataset.preset || 'medium';
          body.querySelectorAll('.cleanup-opt').forEach((x) => {
            const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on ? 'true' : 'false');
          });
          if (desc) desc.textContent = describe(preset);
        }));
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
        foot.querySelector('[data-act="ok"]').addEventListener('click', () => { finish(preset); RF.closeModal(true); });
      },
      onClose: () => finish(null)
    });
  });

  /* ------------------------------ rename ------------------------------ */
  D.rename = (entry) => {
    const stemLen = entry.name.length - (entry.ext ? entry.ext.length + 1 : 0);
    RF.openModal({
      title: t('rename_title'), icon: 'rename',
      body: `<div class="field"><label for="renameInput">${esc(t('rename'))}</label>
               <input id="renameInput" type="text" autocomplete="off" spellcheck="false" value="${esc(entry.name)}" /></div>
             <p class="note">${esc(t('rename_hint'))}</p>`,
      foot: `<button class="btn ghost" data-act="cancel">${esc(t('cancel'))}</button>
             <button class="btn primary" data-act="save">${icon('check', 'sm')}<span>${esc(t('rename'))}</span></button>`,
      onOpen: (body, foot, close) => {
        const input = $('#renameInput', body);
        const save = foot.querySelector('[data-act="save"]');
        setTimeout(() => { try { input.focus(); input.setSelectionRange(0, stemLen); } catch (_) {} }, 50);
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
        const submit = async () => {
          const val = input.value.trim();
          if (!val) { D.showError(body, t('file_already_exist') && 'Name cannot be empty.'); return; }
          D.showError(body, '');
          save.disabled = true;
          try {
            const newPath = await invoke('rename_file', { path: entry.path, newName: val });
            if (newPath !== entry.path) {
              if (RF.deck && RF.deck.onRenamed) RF.deck.onRenamed(entry.path, newPath);
              if (S.activePath && S.activePath.toLowerCase() === entry.path.toLowerCase()) {
                S.activePath = newPath;
                S.activeEntry = { ...entry, path: newPath, name: RF.baseName(newPath), ext: RF.codecExtOfPath(newPath), stem: RF.stemOf(newPath) };
                if (RF.deck && RF.deck.updateDeckHeader) RF.deck.updateDeckHeader();
              }
              S.markersLoadedFor = S.activePath;
              const pops = (S.settings && S.settings.pref_language) ? true : true;
              toast(t('rename_done'), 'ok');
            }
            S.settings = S.settings;
            await RF.library.refreshFiles();
            if (RF.wave && RF.wave.reloadMarkers) { RF.wave.reloadMarkers().catch(() => {}); }
            close();
          } catch (e) {
            D.showError(body, RF.err(e));
            save.disabled = false;
          }
        };
        save.addEventListener('click', submit);
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } });
      }
    });
  };

  /* ------------------------------ convert ------------------------------ */
  D.convert = (entry) => {
    const s = S.settings || {};
    const codec = RF.codecById(s.pref_convert_tool_codec || s.pref_convert_codec || 2).id;
    const rate = Number(s.pref_convert_tool_frequence || s.pref_convert_frequence || 44100);
    const conf = Number(s.pref_convert_tool_configuration !== undefined ? s.pref_convert_tool_configuration : (s.pref_convert_configuration !== undefined ? s.pref_convert_configuration : 1));
    const bitrate = Number(s.pref_convert_tool_bitrate || s.pref_convert_bitrate || 128);
    const quality = Number(s.pref_convert_tool_quality || s.pref_convert_quality || 7);
    const del = !!(s.pref_convert_tool_delete || false);
    RF.openModal({
      title: t('convert_title'), icon: 'convert', size: '',
      body: `${D.fileSummary(entry.name, `${RF.fmtTimeShort(entry.duration_ms)} · ${RF.fmtBytes(entry.size)} · ${(entry.ext || '').toUpperCase()}`)}
        <div class="form-grid">
          <div class="field span-2"><label for="cvName">${esc(t('file_new_name'))}</label>
            <input id="cvName" type="text" autocomplete="off" spellcheck="false" value="${esc(entry.stem)}" placeholder="${esc(t('conv_filename_ph'))}" /></div>
          <div class="field"><label for="cvCodec">${esc(t('format'))}</label><select id="cvCodec">${D.codecOptions(codec)}</select></div>
          <div class="field"><label for="cvRate">${esc(t('sample_rate'))}</label><select id="cvRate">${D.rateOptions(rate)}</select></div>
          <div class="field"><label for="cvChannels">${esc(t('channels'))}</label><select id="cvChannels">${D.channelOptions(conf)}</select></div>
          <div class="field" data-role="bitrate"><label for="cvBitrate">${esc(t('bitrate'))}</label><select id="cvBitrate">${D.bitrateOptions(bitrate)}</select></div>
          <div class="field" data-role="quality"><label for="cvQuality">${esc(t('quality'))} <b id="cvQualityOut">${quality}</b></label>
            <div class="inline-range"><input type="range" id="cvQuality" min="1" max="10" step="1" value="${quality}" data-default="7" /><button type="button" class="soft-btn tiny" id="cvQualityMinus">−</button><button type="button" class="soft-btn tiny" id="cvQualityPlus">+</button></div></div>
        </div>
        <label class="switch-row"><input type="checkbox" id="cvDelete" ${del ? 'checked' : ''} /><span class="switch-ui"></span>
          <span>${esc(t('convert_delete_title'))}</span></label>
        <p class="note" id="cvNote">${esc(t('conv_hint'))}</p>`,
      foot: `<button class="btn ghost" data-act="cancel">${esc(t('cancel'))}</button>
             <button class="btn primary" data-act="go">${icon('convert', 'sm')}<span>${esc(t('convert'))}</span></button>`,
      onOpen: (body, foot, close) => {
        const codecSel = $('#cvCodec', body), rateSel = $('#cvRate', body), chanSel = $('#cvChannels', body);
        const brSel = $('#cvBitrate', body), qRange = $('#cvQuality', body), qOut = $('#cvQualityOut', body), delChk = $('#cvDelete', body);
        const note = $('#cvNote', body), nameInput = $('#cvName', body);
        const sync = () => {
          const id = Number(codecSel.value);
          const isWav = id === 1, isFlac = id === 5;
          body.querySelector('[data-role="bitrate"]').style.opacity = (isWav || isFlac) ? .4 : 1;
          brSel.disabled = isWav || isFlac;
          const showQ = !(id === 1 || id === 2 || id === 4);
          body.querySelector('[data-role="quality"]').style.display = showQ ? '' : 'none';
          const ext = RF.codecById(id).ext;
          const stem = (nameInput.value || entry.stem).replace(/\.(wav|mp3|ogg|wma|flac|opus|m4a|spx|aac|mka|mp4|webm|mkv|mov|avi|wmv|m4v)$/i, '');
          $('#cvNote', body).textContent = `${t('conv_hint')} → ${stem}.${ext}`;
        };
        qRange.addEventListener('input', () => { qOut.textContent = qRange.value; RF.dialogs.paintRange(qRange); });
        $('#cvQualityMinus', body).addEventListener('click', () => { qRange.value = Math.max(1, Number(qRange.value) - 1); qRange.dispatchEvent(new Event('input')); });
        $('#cvQualityPlus', body).addEventListener('click', () => { qRange.value = Math.min(10, Number(qRange.value) + 1); qRange.dispatchEvent(new Event('input')); });
        [codecSel, nameInput].forEach((el) => el.addEventListener('input', sync));
        sync(); RF.dialogs.paintRange(qRange);
        const go = foot.querySelector('[data-act="go"]');
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
        const submit = async () => {
          D.showError(body, '');
          const opts = {
            filename: nameInput.value.trim() || null,
            codec: Number(codecSel.value), frequency: Number(rateSel.value), config: Number(chanSel.value),
            bitrate: Number(brSel.value), quality: Number(qRange.value), delete_original: !!delChk.checked
          };
          const patch = {
            pref_convert_tool_codec: opts.codec, pref_convert_tool_frequence: opts.frequency,
            pref_convert_tool_configuration: opts.config, pref_convert_tool_bitrate: opts.bitrate,
            pref_convert_tool_quality: opts.quality, pref_convert_tool_delete: opts.delete_original
          };
          try { S.settings = await RF.saveSettings(patch); } catch (_) {}
          go.disabled = true; go.dataset.busy = '1';
          go.innerHTML = `${icon('convert', 'sm')}<span>${esc(t('loading'))}</span>`;
          try {
            await D.runConvert(entry.path, opts);
            close();
          } catch (e) {
            D.showError(body, RF.err(e));
            go.disabled = false; delete go.dataset.busy;
            go.innerHTML = `${icon('convert', 'sm')}<span>${esc(t('convert'))}</span>`;
          }
        };
        go.addEventListener('click', submit);
        nameInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } });
      }
    });
  };

  /* ------------------------------ paint range helper ------------------------------ */
  D.paintRange = (el) => {
    if (!el) return;
    const min = Number(el.min || 0), max = Number(el.max || 100), val = Number(el.value);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--val', pct.toFixed(1) + '%');
  };
  D.paintRanges = (root = document) => root.querySelectorAll('input[type="range"]').forEach((el) => D.paintRange(el));

  /* ------------------------------ slider reset (double-click / double-tap) ------------------------------ */
  D.rangeDefault = (el) => {
    if (!el) return NaN;
    const attr = el.getAttribute('data-default');
    if (attr !== null && attr !== '' && isFinite(Number(attr))) return Number(attr);
    const vAttr = el.getAttribute('value');
    if (vAttr !== null && vAttr !== '' && isFinite(Number(vAttr))) return Number(vAttr);
    const min = Number(el.min || 0), max = Number(el.max || 100);
    return RF.clamp((min + max) / 2, min, max);
  };

  D.resetRange = (el) => {
    if (!el || el.disabled) return false;
    const def = D.rangeDefault(el);
    if (!isFinite(def)) return false;
    const changed = Number(el.value) !== def;
    el.value = String(def);
    D.paintRange(el);
    if (changed) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    el.classList.remove('range-reset');
    void el.offsetWidth; // restart the pulse animation
    el.classList.add('range-reset');
    clearTimeout(el.__rangeResetTimer);
    el.__rangeResetTimer = setTimeout(() => el.classList.remove('range-reset'), 460);
    return true;
  };

  D.initRangeDoubleTap = () => {
    if (D._rangeDblInit) return;
    D._rangeDblInit = true;
    const SLOP = 12;    // max movement inside one tap (px)
    const GAP = 400;    // max time between the two taps (ms)
    const DIST = 26;    // max distance between the two tap positions (px)
    const EDGE = 20;    // second tap may land just outside a slider that shifted/resized after the first tap (px)
    const lastTap = new Map();
    const lastReset = new WeakMap();
    const NO_GHOST = 'button, a, input, select, textarea, label, summary, [role="button"], [contenteditable="true"]';
    let active = null;
    const rangeOf = (target) => {
      const el = target && target.closest ? target.closest('input[type="range"]') : null;
      return el && !el.disabled ? el : null;
    };
    // A slider whose label/output changes after the first tap can shift or narrow by a few pixels,
    // so the second tap may miss it. Match such a tap to the still-pending slider if it is close.
    const shiftedRange = (ev) => {
      const now = performance.now();
      for (const [el, prev] of lastTap) {
        if (now - prev.t > GAP || !el.isConnected) { lastTap.delete(el); continue; }
        if (Math.hypot(ev.clientX - prev.x, ev.clientY - prev.y) > DIST) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (ev.clientX >= r.left - EDGE && ev.clientX <= r.right + EDGE && ev.clientY >= r.top - EDGE && ev.clientY <= r.bottom + EDGE) return el;
      }
      return null;
    };

    document.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      let el = rangeOf(ev.target);
      if (!el) {
        const tgt = ev.target && ev.target.closest ? ev.target : null;
        if (tgt && tgt.closest(NO_GHOST)) return;
        el = shiftedRange(ev);
      }
      if (!el) return;
      if (!el.title) el.title = t('slider_reset_hint');
      active = { el, id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false };
    }, true);

    document.addEventListener('pointermove', (ev) => {
      if (!active || ev.pointerId !== active.id || active.moved) return;
      if (Math.hypot(ev.clientX - active.x, ev.clientY - active.y) > SLOP) active.moved = true;
    }, true);

    const finish = (ev) => {
      if (!active || ev.pointerId !== active.id) return;
      const a = active;
      active = null;
      if (ev.type !== 'pointerup' || a.moved) return;
      const now = performance.now();
      const prev = lastTap.get(a.el);
      if (prev && now - prev.t <= GAP && Math.hypot(a.x - prev.x, a.y - prev.y) <= DIST) {
        lastTap.delete(a.el);
        lastReset.set(a.el, now);
        D.resetRange(a.el);
      } else {
        lastTap.set(a.el, { t: now, x: a.x, y: a.y });
      }
    };
    document.addEventListener('pointerup', finish, true);
    document.addEventListener('pointercancel', finish, true);

    // Fallback for environments that synthesize dblclick without a matching second pointer sequence.
    document.addEventListener('dblclick', (ev) => {
      const el = rangeOf(ev.target);
      if (!el) return;
      if (performance.now() - (lastReset.get(el) || 0) < 650) return;
      lastReset.set(el, performance.now());
      D.resetRange(el);
    }, true);
  };
  D.initRangeDoubleTap();

  /* ------------------------------ merge / concat order dialog ------------------------------ */
  D.order = (mode, initialPaths) => {
    const isMerge = mode === 'merge';
    const title = isMerge ? t('merge_title') : t('concat_title');
    let order = (initialPaths || []).slice();
    RF.openModal({
      title, icon: isMerge ? 'merge' : 'concat', size: 'wide',
      body: `<p class="note">${esc(isMerge ? t('merge_hint') : t('concat_hint'))}</p>
        <div class="order-layout">
          <div class="order-col">
            <div class="order-col-title"><span>${esc(t('files_available'))}</span><span class="order-total" data-role="avail-count"></span></div>
            <div class="order-list" id="ordAvailable" data-role="available"></div>
          </div>
          <div class="order-col">
            <div class="order-col-title"><span>${esc(t('output_order'))}</span><span class="order-total" data-role="total"></span></div>
            <div class="order-list" id="ordChosen" data-role="chosen"></div>
          </div>
        </div>
        <div class="form-grid">
          <div class="field span-2"><label for="ordName">${esc(t('output_name'))}</label>
            <input id="ordName" type="text" autocomplete="off" spellcheck="false" placeholder="${esc(t('output_name_ph'))}" /></div>
        </div>`,
      foot: `<span class="foot-info" data-role="foot-info"></span>
             <button class="btn ghost" data-act="cancel">${esc(t('cancel'))}</button>
             <button class="btn primary" data-act="go" disabled>${icon(isMerge ? 'merge' : 'concat', 'sm')}<span>${esc(isMerge ? t('merge') : t('concat'))}</span></button>`,
      onOpen: (body, foot, close) => {
        const availEl = body.querySelector('[data-role="available"]');
        const chosenEl = body.querySelector('#ordChosen');
        const totalEl = body.querySelector('[data-role="total"]');
        const availCount = body.querySelector('[data-role="avail-count"]');
        const go = foot.querySelector('[data-act="go"]');
        const nameInput = $('#ordName', body);
        const durOf = (p) => { const e = S.entries.find((x) => x.path === p); return e ? e.duration_ms : 0; };
        const totalMs = () => order.reduce((a, p) => a + durOf(p), 0);
        let dragIdx = -1;
        const render = () => {
          const avail = S.entries.filter((e) => !order.includes(e.path));
          availCount.textContent = `${S.entries.length}`;
          availEl.innerHTML = avail.length ? avail.map((e) => `<button class="order-item" data-add="${esc(e.path)}" title="${esc(t('add_to_order'))}">
              <span class="oi-name">${esc(e.name)}</span><span class="oi-dur">${RF.fmtTimeShort(e.duration_ms)}</span>
              <span class="oi-btn" aria-hidden="true">${icon('plus', 'sm')}</span></button>`).join('') : `<div class="order-empty">${esc(t('order_empty'))}</div>`;
          chosenEl.innerHTML = order.length ? order.map((p, i) => `<div class="order-item in-list" draggable="true" data-idx="${i}">
              <span class="oi-num">${i + 1}</span>
              <span class="oi-name" title="${esc(RF.baseName(p))}">${esc(RF.baseName(p))}</span>
              <span class="oi-dur">${RF.fmtTimeShort(durOf(p))}</span>
              <button class="oi-btn" data-up="${i}" title="${esc(t('order_up'))}" ${i === 0 ? 'disabled' : ''}>${icon('arrow-up', 'sm')}</button>
              <button class="oi-btn" data-down="${i}" title="${esc(t('order_down'))}" ${i === order.length - 1 ? 'disabled' : ''}>${icon('arrow-down', 'sm')}</button>
              <button class="oi-btn" data-remove="${i}" title="${esc(t('order_remove'))}">${icon('x', 'sm')}</button>
            </div>`).join('') : `<div class="order-empty">${esc(t('order_empty'))}</div>`;
          totalEl.textContent = `${t('total_length')}: ${RF.fmtTimeShort(totalMs())}`;
          go.disabled = order.length < 2;
          foot.querySelector('[data-role="foot-info"]').textContent = order.length >= 2 ? `${order.length} · ${RF.fmtTimeShort(totalMs())}` : t('need_two_files');
          D.showError(body, '');
        };
        availEl.addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-add]');
          if (!b) return;
          order.push(b.dataset.add);
          render();
        });
        chosenEl.addEventListener('click', (ev) => {
          const rm = ev.target.closest('[data-remove]');
          if (rm) { order.splice(Number(rm.dataset.remove), 1); render(); return; }
          const up = ev.target.closest('[data-up]');
          if (up) { const i = Number(up.dataset.up); if (i > 0) { [order[i - 1], order[i]] = [order[i], order[i - 1]]; render(); } return; }
          const dn = ev.target.closest('[data-down]');
          if (dn) { const i = Number(dn.dataset.down); if (i < order.length - 1) { [order[i + 1], order[i]] = [order[i], order[i + 1]]; render(); } return; }
        });
        chosenEl.addEventListener('dragstart', (ev) => {
          const item = ev.target.closest('[data-idx]');
          if (!item) return;
          dragIdx = Number(item.dataset.idx);
          ev.dataTransfer.effectAllowed = 'move';
          try { ev.dataTransfer.setData('text/plain', String(dragIdx)); } catch (_) {}
          item.style.opacity = '.45';
        });
        chosenEl.addEventListener('dragend', (ev) => { const it = ev.target.closest('[data-idx]'); if (it) it.style.opacity = ''; });
        chosenEl.addEventListener('dragover', (ev) => { if (dragIdx >= 0) ev.preventDefault(); });
        chosenEl.addEventListener('drop', (ev) => {
          ev.preventDefault();
          const item = ev.target.closest('[data-idx]');
          if (dragIdx < 0 || !item) { dragIdx = -1; return; }
          const to = Number(item.dataset.idx);
          if (to === dragIdx) { dragIdx = -1; return; }
          const [moved] = order.splice(dragIdx, 1);
          order.splice(to, 0, moved);
          dragIdx = -1;
          render();
        });
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
        go.addEventListener('click', async () => {
          if (order.length < 2) return;
          const errText = order.length < 2 ? t('need_two_files') : '';
          if (errText) { D.showError(body, errText); return; }
          const opts = D.editOpts(order, nameInput.value.trim());
          const req = { op: isMerge ? 'merge' : 'concat', paths: order.slice(), begin_ms: 0, end_ms: 0, stretch: null };
          go.disabled = true;
          const old = go.innerHTML;
          go.innerHTML = `${icon('convert', 'sm')}<span>${esc(t('loading'))}</span>`;
          try {
            await D.runEdit(req, opts, { onError: (m) => D.showError(body, m) });
            close();
          } catch (e) {
            go.disabled = order.length < 2; go.innerHTML = old;
          }
        });
        nameInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); if (!go.disabled) go.click(); } });
        render();
      }
    });
  };

  /* ------------------------------ stretch limits & summary ------------------------------ */
  D.stretchLimits = { tempo: [-90, 200], pitch: [-30, 30], rate: [-80, 200] };
  D.stretchRatios = (tempo, pitch, rate) => {
    const r = 1 + rate / 100;
    const tRatio = Math.min(50, Math.max(0.02, (1 + tempo / 100) * r));
    const pRatio = Math.min(10, Math.max(0.1, Math.pow(2, pitch / 12) * r));
    return { tempo: tRatio, pitch: pRatio, factor: 1 / tRatio };
  };
  D.stretchSummaryHtml = (durationMs, tempo, pitch, rate, speech) => {
    const r = D.stretchRatios(tempo, pitch, rate);
    const neutral = Math.abs(tempo) < 0.01 && Math.abs(pitch) < 0.01 && Math.abs(rate) < 0.01;
    return `<div class="ss-row"><span>${esc(t('tempo'))}</span><b>×${r.tempo.toFixed(3)}</b></div>
      <div class="ss-row"><span>${esc(t('pitch'))}</span><b>${pitch > 0 ? '+' : ''}${pitch} st · ×${r.pitch.toFixed(3)}</b></div>
      <div class="ss-row"><span>${esc(t('rate'))}</span><b>${rate > 0 ? '+' : ''}${rate}%</b></div>
      <div class="ss-row"><span>${esc(t('speech'))}</span><b>${speech ? t('enabled') || 'On' : t('disabled')}</b></div>
      <div class="ss-row"><span>${esc(t('stretched_length'))}</span><b>${RF.fmtTime(durationMs * r.factor, 1)}</b></div>
      ${neutral ? `<p class="note" style="margin:0">${esc(t('no_change') || 'No stretch applied — export re-encodes the original audio.')}</p>` : ''}`;
  };

  /* ------------------------------ stretch export dialog ------------------------------ */
  D.stretchExport = (entry) => {
    const s = S.settings || {};
    // Export dialog keeps its own stretch preferences (pref* keys), independent from live playback stretch.
    const pick = (k, fk) => Number(s[k] !== undefined && s[k] !== null ? s[k] : (s[fk] || 0));
    let tempo = pick('preftempovalue', 'tempovalue'), pitch = pick('prefpitchvalue', 'pitchvalue'), rate = pick('prefratevalue', 'ratevalue');
    let speech = !!(s.prefspeechvalue !== undefined ? s.prefspeechvalue : s.speechvalue);
    tempo = RF.clamp(tempo, -90, 200); pitch = RF.clamp(pitch, -30, 30); rate = RF.clamp(rate, -80, 200);
    RF.openModal({
      title: t('stretch_title'), icon: 'stretch', size: 'wide',
      body: `${D.fileSummary(entry.name, `${RF.fmtTimeShort(entry.duration_ms)} · ${RF.fmtBytes(entry.size)}`)}
        <p class="note">${esc(t('stretch_hint'))}</p>
        <div class="stretch-dialog">
          <div class="fields">
            <div class="field"><label for="seTempo"><span>${esc(t('tempo'))}</span><b id="seTempoOut"></b></label>
              <input type="range" id="seTempo" min="-90" max="200" step="1" value="${tempo}" data-default="0" /></div>
            <div class="field"><label for="sePitch"><span>${esc(t('pitch'))}</span><b id="sePitchOut"></b></label>
              <input type="range" id="sePitch" min="-30" max="30" step="1" value="${pitch}" data-default="0" /></div>
            <div class="field"><label for="seRate"><span>${esc(t('rate'))}</span><b id="seRateOut"></b></label>
              <input type="range" id="seRate" min="-80" max="200" step="1" value="${rate}" data-default="0" class="wave-range" /></div>
            <div class="toggle-row">
              <button type="button" class="toggle-chip wave ${speech ? 'on' : ''}" id="seSpeech"><span class="chip-dot"></span><span>${esc(t('speech'))}</span></button>
              <button type="button" class="link-btn" id="seReset">${icon('reset', 'sm')}<span>${esc(t('reset'))}</span></button>
              <span style="flex:1"></span>
              <span class="order-total">${esc(t('output_name'))}: <input id="seName" type="text" value="${esc(entry.stem + '_stretch')}" style="width:190px;height:30px;font-size:12px" /></span>
            </div>
          </div>
          <div class="stretch-summary" id="seSummary"></div>
        </div>`,
      foot: `<button class="btn ghost" data-act="cancel">${esc(t('cancel'))}</button>
             <button class="btn wave" data-act="preview">${icon('play', 'sm')}<span>${esc(t('stretch_preview_live'))}</span></button>
             <button class="btn primary" data-act="go">${icon('export', 'sm')}<span>${esc(t('stretch_export'))}</span></button>`,
      onOpen: (body, foot, close) => {
        const tEl = $('#seTempo', body), pEl = $('#sePitch', body), rEl = $('#seRate', body);
        const speechBtn = $('#seSpeech', body), summary = $('#seSummary', body);
        const sync = () => {
          tempo = Number(tEl.value); pitch = Number(pEl.value); rate = Number(rEl.value);
          $('#seTempoOut', body).textContent = `${tempo > 0 ? '+' : ''}${tempo}%`;
          $('#sePitchOut', body).textContent = `${pitch > 0 ? '+' : ''}${pitch} st`;
          $('#seRateOut', body).textContent = `${rate > 0 ? '+' : ''}${rate}%`;
          D.paintRange(tEl); D.paintRange(pEl); D.paintRange(rEl);
          summary.innerHTML = D.stretchSummaryHtml(entry.duration_ms, tempo, pitch, rate, speech);
        };
        [tEl, pEl, rEl].forEach((el) => el.addEventListener('input', sync));
        speechBtn.addEventListener('click', () => { speech = !speech; speechBtn.classList.toggle('on', speech); sync(); });
        $('#seReset', body).addEventListener('click', () => { tEl.value = 0; pEl.value = 0; rEl.value = 0; speech = false; speechBtn.classList.remove('on'); sync(); });
        sync();
        const go = foot.querySelector('[data-act="go"]');
        const prevBtn = foot.querySelector('[data-act="preview"]');
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
        prevBtn.addEventListener('click', async () => {
          try {
            S.settings = await RF.saveSettings({
              preftempovalue: tempo, prefpitchvalue: pitch, prefratevalue: rate, prefspeechvalue: speech,
              tempovalue: tempo, pitchvalue: pitch, ratevalue: rate, speechvalue: speech
            });
          } catch (_) {}
          if (RF.panels && RF.panels.syncStretchControls) RF.panels.syncStretchControls();
          close();
          if (RF.deck) {
            if (S.activePath !== entry.path) { const e = S.entries.find((x) => x.path === entry.path) || entry; await RF.deck.openEntry(e); }
            await RF.deck.applyStretch(tempo, pitch, rate, speech, true);
            if (RF.deck) RF.deck.playLoaded();
          }
        });
        go.addEventListener('click', async () => {
          D.showError(body, '');
          const opts = D.editOpts([entry.path], $('#seName', body).value.trim() || entry.stem + '_stretch');
          const req = { op: 'stretch', paths: [entry.path], begin_ms: 0, end_ms: 0, stretch: { tempo, pitch, rate, speech } };
          try { S.settings = await RF.saveSettings({ preftempovalue: tempo, prefpitchvalue: pitch, prefratevalue: rate, prefspeechvalue: speech }); } catch (_) {}
          go.disabled = true; prevBtn.disabled = true;
          const old = go.innerHTML;
          go.innerHTML = `${icon('stretch', 'sm')}<span>${esc(t('loading'))}</span>`;
          try {
            await D.runEdit(req, opts, { onError: (m) => D.showError(body, m) });
            close();
          } catch (e) { go.disabled = false; prevBtn.disabled = false; go.innerHTML = old; }
        });
      }
    });
  };

  /* ------------------------------ time limit dialog ------------------------------ */
  D.timeLimit = () => {
    let ms = Number(S.settings.recordingtimelimitvalue || 0);
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000);
    const presets = [{ ms: 60000, key: '1 min' }, { ms: 300000, key: '5 min' }, { ms: 600000, key: '10 min' }, { ms: 1800000, key: '30 min' }, { ms: 3600000, key: '1 h' }, { ms: 0, key: t('time_limit_none') }];
    RF.openModal({
      title: t('time_limit_title'), icon: 'clock',
      body: `<p class="note">${esc(t('time_limit_hint'))}</p>
        <div class="chips-row" id="tlPresets">${presets.map((p) => `<button type="button" class="preset-chip" data-ms="${p.ms}">${esc(p.key)}</button>`).join('')}</div>
        <div class="timelimit-inputs">
          <label>${esc(t('hours'))}<input id="tlH" type="number" min="0" max="23" step="1" value="${h}" /></label>
          <span class="tl-sep">:</span>
          <label>${esc(t('minutes'))}<input id="tlM" type="number" min="0" max="59" step="1" value="${m}" /></label>
          <span class="tl-sep">:</span>
          <label>${esc(t('seconds'))}<input id="tlS" type="number" min="0" max="59" step="1" value="${sec}" /></label>
        </div>`,
      foot: `<button class="btn ghost" data-act="cancel">${esc(t('cancel'))}</button>
             <button class="btn primary" data-act="save">${icon('check', 'sm')}<span>${esc(t('apply') || t('ok'))}</span></button>`,
      onOpen: (body, foot, close) => {
        const hEl = $('#tlH', body), mEl = $('#tlM', body), sEl = $('#tlS', body);
        const markPreset = () => {
          const cur = (RF.clamp(parseInt(hEl.value, 10) || 0, 0, 23) * 3600 + RF.clamp(parseInt(mEl.value, 10) || 0, 0, 59) * 60 + RF.clamp(parseInt(sEl.value, 10) || 0, 0, 59)) * 1000;
          body.querySelectorAll('.preset-chip').forEach((c) => c.classList.toggle('on', Number(c.dataset.ms) === cur));
        };
        body.querySelector('#tlPresets').addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-ms]');
          if (!b) return;
          const v = Number(b.dataset.ms);
          hEl.value = Math.floor(v / 3600000); mEl.value = Math.floor((v % 3600000) / 60000); sEl.value = Math.floor((v % 60000) / 1000);
          markPreset();
        });
        [hEl, mEl, sEl].forEach((el) => el.addEventListener('input', markPreset));
        markPreset();
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
        foot.querySelector('[data-act="save"]').addEventListener('click', async () => {
          const hh = RF.clamp(parseInt(hEl.value, 10) || 0, 0, 23);
          const mm = RF.clamp(parseInt(mEl.value, 10) || 0, 0, 59);
          const ss = RF.clamp(parseInt(sEl.value, 10) || 0, 0, 59);
          const total = (hh * 3600 + mm * 60 + ss) * 1000;
          try {
            S.settings = await RF.saveSettings({ recordingtimelimitvalue: total });
            if (RF.panels && RF.panels.refreshTimeLimit) RF.panels.refreshTimeLimit();
            toast(total > 0 ? t('time_limit_set_done', RF.fmtClock(total)) : t('time_limit_cleared'), 'ok');
            close();
          } catch (e) { D.showError(body, RF.err(e)); }
        });
      }
    });
  };

  /* ------------------------------ microphone tips (Windows) ------------------------------ */
  D.micTips = () => {
    RF.openModal({
      title: t('mic_tips_title'), icon: 'mic', size: '',
      body: `<p class="lead">${esc(t('mic_tips_lead'))}</p>
        <ol class="mic-tips-steps">
          <li>${esc(t('mic_tips_step1'))}</li>
          <li>${esc(t('mic_tips_step2'))}</li>
          <li>${esc(t('mic_tips_step3'))}</li>
          <li>${esc(t('mic_tips_step4'))}</li>
        </ol>
        <p class="note">${esc(t('mic_tips_note'))}</p>`,
      foot: `<button class="btn primary" data-act="ok">${icon('check', 'sm')}<span>${esc(t('mic_tips_ok'))}</span></button>`,
      onOpen: (body, foot, close) => {
        foot.querySelector('[data-act="ok"]').addEventListener('click', () => close());
      }
    });
  };

  /* ------------------------------ backing track dialog ------------------------------ */
  D.backing = async () => {
    const cur = S.settings.backing_track || '';
    RF.openModal({
      title: t('backing_dialog_title'), icon: 'music',
      body: `<p class="note">${esc(t('backing_dialog_hint'))}</p>
        <div class="dialog-file-summary" id="bkCurrent">
          <span class="fs-ico">${icon('music', 'sm')}</span>
          <span class="fs-copy"><div class="fs-name">${esc(cur ? RF.baseName(cur) : t('not_set'))}</div><div class="fs-meta">${esc(cur || t('backing_stop'))}</div></span>
        </div>
        <div class="chips-row">
          ${S.activeEntry ? `<button type="button" class="soft-btn wave" data-act="selected">${icon('waveform', 'sm')}<span>${esc(t('backing_use_file'))}</span></button>` : ''}
          ${RF.isAndroid ? '' : `<button type="button" class="soft-btn" data-act="pick">${icon('import', 'sm')}<span>${esc(t('backing_pick'))}</span></button>`}
          ${cur ? `<button type="button" class="soft-btn danger-ghost" data-act="clear">${icon('x', 'sm')}<span>${esc(t('backing_stop'))}</span></button>` : ''}
        </div>`,
      foot: `<button class="btn ghost" data-act="close">${esc(t('close_btn') || 'Close')}</button>`,
      onOpen: (body, foot, close) => {
        foot.querySelector('[data-act="close"]').addEventListener('click', () => close());
        const pickBtn = body.querySelector('[data-act="pick"]');
        const selBtn = body.querySelector('[data-act="selected"]');
        const clearBtn = body.querySelector('[data-act="clear"]');
        if (pickBtn) pickBtn.addEventListener('click', async () => {
          pickBtn.disabled = true;
          try {
            const picked = await invoke('pick_audio_file');
            if (picked) {
              const ok = await RF.library.setBacking(picked.path);
              if (ok) close();
            }
          } catch (e) { D.showError(body, RF.err(e)); }
          pickBtn.disabled = false;
        });
        if (selBtn) selBtn.addEventListener('click', async () => {
          if (!S.activeEntry) return;
          const ok = await RF.library.setBacking(S.activeEntry.path);
          if (ok) close();
        });
        if (clearBtn) clearBtn.addEventListener('click', async () => {
          const ok = await RF.library.setBacking(null);
          if (ok) close();
        });
      }
    });
  };
})();
