/* Recorder Pro — inline SVG icon set + morphing transport icon engine */
'use strict';
(() => {
  const RF = (window.RF = window.RF || {});

  const P = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5 21 21"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-up': '<path d="m6 15 6-6 6 6"/>',
    'chevron-left': '<path d="m15 6-6 6 6 6"/>',
    'chevron-right': '<path d="m9 6 6 6-6 6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m4.5 12.5 5 5 10-11"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    'folder-open': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1"/><path d="M3 9h18l-2.2 9.2a2 2 0 0 1-2 1.6H5a2 2 0 0 1-2-1.7z"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/>',
    play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l13-7.5a1 1 0 0 0 0-1.72l-13-7.5A1 1 0 0 0 7 4.5z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4" width="4.4" height="16" rx="1.3" fill="currentColor" stroke="none"/><rect x="13.6" y="4" width="4.4" height="16" rx="1.3" fill="currentColor" stroke="none"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2.2" fill="currentColor" stroke="none"/>',
    record: '<circle cx="12" cy="12" r="6.2" fill="currentColor" stroke="none"/>',
    'skip-back': '<path d="M19 20 9 12l10-8z" fill="currentColor" stroke="none"/><path d="M5 5v14"/>',
    'skip-forward': '<path d="m5 4 10 8-10 8z" fill="currentColor" stroke="none"/><path d="M19 5v14"/>',
    'marker-prev': '<path d="M6 5v14"/><path d="m19 6-9 6 9 6z" fill="currentColor" stroke="none"/>',
    'marker-next': '<path d="M18 5v14"/><path d="m5 6 9 6-9 6z" fill="currentColor" stroke="none"/>',
    convert: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>',
    scissors: '<circle cx="6" cy="6" r="2.6"/><circle cx="6" cy="18" r="2.6"/><path d="M8.2 7.6 20 18M8.2 16.4 20 6"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/>',
    merge: '<path d="M6 3v5a5 5 0 0 0 5 5h2a5 5 0 0 1 5 5v3"/><path d="M18 3v5a5 5 0 0 1-5 5"/><path d="m15 18 3 3 3-3"/>',
    concat: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2"/>',
    stretch: '<path d="M2 12h20"/><path d="M6 8v8M10 5v14M14 8v8M18 10v4"/>',
    'fade-in': '<path d="M3 19h18"/><path d="M3 19C8 19 12 5 21 5"/><path d="M21 5v14" opacity=".35"/>',
    'fade-out': '<path d="M3 5h18"/><path d="M3 5c9 0 13 14 18 14"/><path d="M3 5v14" opacity=".35"/>',
    normalize: '<path d="M4 15V9M8 19V5M12 8v8M16 18V6M20 14v-4"/><path d="M3 4h18" opacity=".35"/>',
    reverse: '<path d="M20 12H6"/><path d="m10 7-5 5 5 5"/><path d="M4 4v16" opacity=".35"/>',
    silence: '<path d="M2 12h4M18 12h4"/><path d="M7 9v6M9.5 7v10M12 9v6M14.5 7v10M17 9v6" opacity=".45"/>',
    cleanup: '<path d="m5 20 9-9"/><path d="m12 9 3 3"/><path d="M17 3v4M15 5h4M6 4v3M4.5 5.5h3M19 13v3M17.5 14.5h3"/>',
    tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.4" fill="currentColor" stroke="none"/>',
    rename: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    trash: '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>',
    more: '<circle cx="12" cy="5" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.7" fill="currentColor" stroke="none"/>',
    'more-h': '<circle cx="5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h8M16 18h4"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>',
    import: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor" stroke="none"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
    loop: '<path d="m17 2 4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
    invert: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" stroke="none"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    split: '<path d="M12 3v18"/><path d="m8 9-3 3 3 3M16 9l3 3-3 3"/>',
    internal: '<rect x="7" y="2" width="10" height="20" rx="2.4"/><path d="M11 18.5h2"/>',
    external: '<path d="M6 2h9l4 4v16H6z"/><path d="M15 2v4h4M10 5v3M13 5v3M9 12h6M9 16h4"/>',
    recordings: '<path d="M4 12v2M8 8v10M12 4v16M16 9v8M20 11v4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r="1" fill="currentColor" stroke="none"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 2.5 4.2 5.5 4.2 9s-1.4 6.5-4.2 9c-2.8-2.5-4.2-5.5-4.2-9S9.2 5.5 12 3z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
    moon: '<path d="M20.5 13.2A8.6 8.6 0 1 1 10.8 3.5a7 7 0 0 0 9.7 9.7z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>',
    'file-audio': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M10.5 16.5v-4l4-1v4"/><circle cx="9.2" cy="16.5" r="1.3"/><circle cx="13.2" cy="15.5" r="1.3"/>',
    film: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/>',
    'alert-triangle': '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4.5"/><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"/>',
    'alert-circle': '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><circle cx="12" cy="16.5" r="1" fill="currentColor" stroke="none"/>',
    'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8 12.2 2.8 2.8L16 9.5"/>',
    'x-circle': '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11h14V9"/>',
    'arrow-up': '<path d="M12 19V5M6 11l6-6 6 6"/>',
    'arrow-down': '<path d="M12 5v14M6 13l6 6 6-6"/>',
    'arrow-start': '<path d="M5 5v14M19 6l-9 6 9 6z" fill="currentColor" stroke="none"/>',
    'arrow-end': '<path d="M19 5v14M5 6l9 6-9 6z" fill="currentColor" stroke="none"/>',
    waveform: '<path d="M3 12h2M7 8v8M11 5v14M15 8v8M19 12h2"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M7 3v6h9V3M7 21v-7h10v7"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 12 10 5 10-5M2 17l10 5 10-5"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9 2h6M12 2v3"/>',
    keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16.5h8"/>',
    palette: '<path d="M12 2a10 10 0 1 0 0 20c1.7 0 2.5-1.2 2.5-2.2 0-1.7-1.2-2.1-1.2-3.3 0-1.1.9-2 2.2-2H17a5 5 0 0 0 5-5c0-4.2-4.5-7.5-10-7.5z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor" stroke="none"/><circle cx="10.5" cy="6.6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="7.6" r="1.2" fill="currentColor" stroke="none"/>',
    speaker: '<rect x="5" y="2" width="14" height="20" rx="2.5"/><circle cx="12" cy="14" r="3.2"/><circle cx="12" cy="6.5" r="1" fill="currentColor" stroke="none"/>',
    disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
    bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6zM6 12h9a4 4 0 0 1 0 8H6z"/>',
    popout: '<path d="M14 3h7v7M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
    'volume-x': '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor" stroke="none"/><path d="m16 9 6 6M22 9l-6 6"/>',
    grip: '<circle cx="9" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.4" fill="currentColor" stroke="none"/>'
  };

  RF.ICON_PATHS = P;

  RF.icon = (name, cls = '', extra = '') => {
    const inner = P[name] || P.info;
    return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${inner}</svg>`;
  };

  RF.setIcon = (target, name, cls = '') => {
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) return;
    el.innerHTML = RF.icon(name, cls);
  };

  RF.initIcons = (root = document) => {
    root.querySelectorAll('[data-icon]').forEach((el) => {
      if (!el.dataset.iconReady) {
        el.innerHTML = RF.icon(el.dataset.icon);
        el.dataset.iconReady = '1';
      }
    });
  };

  /* ---------------- Morphing primary icon ----------------
     play  = two quads forming a triangle
     pause = two quads (bars)
     record = circle (rounded rect, big radius)
     stop   = square (rounded rect, small radius)
     Geometry is interpolated with requestAnimationFrame. */
  const lerp = (a, b, t) => a + (b - a) * t;
  const FLAT = {
    play: { left: [[7, 4], [13.6, 8.4], [13.6, 15.6], [7, 20]], right: [[13.6, 8.4], [20, 12], [13.6, 15.6], [13.6, 12]] },
    pause: { left: [[5, 4], [10, 4], [10, 20], [5, 20]], right: [[14, 4], [19, 4], [19, 20], [14, 20]] }
  };
  const RECT = {
    record: [5, 5, 14, 14, 7, 7],
    stop: [6.6, 6.6, 10.8, 10.8, 2.3, 2.3]
  };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const flat = (pts) => pts.map((p) => p.join(',')).join(' ');
  const round3 = (n) => Math.round(n * 100) / 100;

  class MorphIcon {
    constructor(host) {
      this.host = host;
      this.state = 'record';
      this.family = 'rect';
      this.left = FLAT.play.left.map((p) => p.slice());
      this.right = FLAT.play.right.map((p) => p.slice());
      this.rect = RECT.record.slice();
      this.raf = 0;
      host.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">
        <g class="m-flat"><polygon class="m-left"/><polygon class="m-right"/></g>
        <rect class="m-rect" rx="5"/>
      </svg>`;
      this.gFlat = host.querySelector('.m-flat');
      this.gRect = host.querySelector('.m-rect');
      this.rectEl = host.querySelector('.m-rect');
      this.leftEl = host.querySelector('.m-left');
      this.rightEl = host.querySelector('.m-right');
      this.fade = { flat: 0, rect: 1 };
      this.apply();
    }
    targetFor(name) {
      if (name === 'play' || name === 'pause') return { family: 'flat', geo: FLAT[name] };
      return { family: 'rect', geo: RECT[name === 'stop' ? 'stop' : 'record'] };
    }
    set(name) {
      if (name !== 'play' && name !== 'pause' && name !== 'stop') name = 'record';
      if (name === this.state) return;
      this.state = name;
      const tgt = this.targetFor(name);
      const fromFlat = { l: this.left.map((p) => p.slice()), r: this.right.map((p) => p.slice()) };
      const fromRect = this.rect.slice();
      const fromFade = { ...this.fade };
      const toFlat = tgt.family === 'flat';
      const start = performance.now();
      const dur = 300;
      cancelAnimationFrame(this.raf);
      const tick = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const k = ease(t);
        if (toFlat) {
          const tl = tgt.geo.left, tr = tgt.geo.right;
          this.left = tl.map((p, i) => [lerp(fromFlat.l[i][0], p[0], k), lerp(fromFlat.l[i][1], p[1], k)]);
          this.right = tr.map((p, i) => [lerp(fromFlat.r[i][0], p[0], k), lerp(fromFlat.r[i][1], p[1], k)]);
          this.fade.flat = lerp(fromFade.flat, 1, k);
          this.fade.rect = lerp(fromFade.rect, 0, k);
        } else {
          const tr = tgt.geo;
          this.rect = fromRect.map((v, i) => lerp(v, tr[i], k));
          this.fade.flat = lerp(fromFade.flat, 0, k);
          this.fade.rect = lerp(fromFade.rect, 1, k);
        }
        this.apply();
        if (t < 1) this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    }
    apply() {
      this.leftEl.setAttribute('points', flat(this.left));
      this.rightEl.setAttribute('points', flat(this.right));
      const [x, y, w, h, rx, ry] = this.rect;
      this.rectEl.setAttribute('x', round3(x));
      this.rectEl.setAttribute('y', round3(y));
      this.rectEl.setAttribute('width', round3(w));
      this.rectEl.setAttribute('height', round3(h));
      this.rectEl.setAttribute('rx', round3(rx));
      this.rectEl.setAttribute('ry', round3(ry));
      this.gFlat.style.opacity = this.fade.flat.toFixed(3);
      this.gRect.style.opacity = this.fade.rect.toFixed(3);
    }
  }

  RF.morph = {
    _inst: null,
    init(host) {
      this._inst = new MorphIcon(host);
      return this._inst;
    },
    set(name) {
      if (this._inst) this._inst.set(name);
    }
  };
})();
