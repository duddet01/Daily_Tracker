/* =========================================================
   Daily Tracker: scroll-wheel pickers
   - Wheel: native scroll-snap wheel with a 3D drum effect
     (variants: 'drum' vertical, 'ruler' horizontal ticks,
      'num' horizontal big numbers)
   - Picker: bottom sheet with one or more wheels
   Works with touch (native momentum), mouse wheel, mouse drag,
   clicking an item and the keyboard (arrow keys).
   ========================================================= */
'use strict';
class Wheel {
  constructor(el, o = {}) {
    this.el = el;
    this.o = Object.assign({ axis: 'y', size: 44, visible: 5, variant: 'drum', items: [], value: null, onChange: null, onSettle: null, hl: true, label: '' }, o);
    this.items = this.o.items;
    this.idx = this.findIndex(this.o.value);
    this.user = false;
    this.build();
    Wheel.all.add(this);
  }
  findIndex(v) {
    let i = this.items.findIndex(it => String(it.v) === String(v));
    if (i < 0 && v != null && v !== '' && !isNaN(v)) {
      let best = 0, bd = Infinity;
      this.items.forEach((it, k) => { const d = Math.abs(Number(it.v) - Number(v)); if (d < bd) { bd = d; best = k; } });
      i = best;
    }
    return Math.max(0, i);
  }
  get value() { return this.items[this.idx] ? this.items[this.idx].v : null; }
  pos() { return (this.o.axis === 'y' ? this.sc.scrollTop : this.sc.scrollLeft) / this.o.size; }
  nearest() { return Math.max(0, Math.min(this.items.length - 1, Math.round(this.pos()))); }
  build() {
    const o = this.o, el = this.el;
    el.classList.add('wheel', 'wheel-' + o.axis, 'wv-' + o.variant);
    el.style.setProperty('--size', o.size + 'px');
    el.style.setProperty('--vis', o.visible);
    el.tabIndex = 0; el.setAttribute('role', 'listbox'); if (o.label) el.setAttribute('aria-label', o.label);
    const itemHTML = (it, i) => o.variant === 'ruler'
      ? `<div class="wh-item${it.major ? ' major' : it.mid ? ' mid' : ''}" data-i="${i}" role="option"><i></i>${it.major ? `<span>${it.label}</span>` : ''}</div>`
      : `<div class="wh-item" data-i="${i}" role="option"><span class="wl">${it.label}</span></div>`;
    el.innerHTML = `${o.hl ? '<div class="wh-hl"></div>' : ''}<div class="wh-scroll"><div class="wh-pad"></div>${this.items.map(itemHTML).join('')}<div class="wh-pad"></div></div>`;
    this.sc = el.querySelector('.wh-scroll');
    this.els = [...this.sc.querySelectorAll('.wh-item')];
    this.lastRange = [0, -1];
    this.els[this.idx] && this.els[this.idx].classList.add('sel');
    const sc = this.sc;
    sc.addEventListener('scroll', () => this.onScroll(), { passive: true });
    sc.addEventListener('scrollend', () => this.settle());
    sc.addEventListener('touchstart', () => { this.user = true; }, { passive: true });
    sc.addEventListener('wheel', e => {
      this.user = true;
      if (o.axis === 'x' && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        const n = Math.max(1, Math.round(Math.abs(e.deltaY) / 60));
        this.scrollToIndex(Math.max(0, Math.min(this.items.length - 1, this.idx + Math.sign(e.deltaY) * n)), true);
      }
    }, { passive: false });
    // mouse drag (touch uses native scrolling with momentum)
    sc.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const start = o.axis === 'y' ? e.clientY : e.clientX;
      const s0 = o.axis === 'y' ? sc.scrollTop : sc.scrollLeft;
      let moved = false; this.user = true;
      const mv = ev => {
        const d = (o.axis === 'y' ? ev.clientY : ev.clientX) - start;
        if (!moved && Math.abs(d) > 3) { moved = true; sc.style.scrollSnapType = 'none'; el.classList.add('dragging'); }
        if (moved) { if (o.axis === 'y') sc.scrollTop = s0 - d; else sc.scrollLeft = s0 - d; }
      };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
        if (moved) {
          sc.style.scrollSnapType = ''; el.classList.remove('dragging');
          this.dragMoved = true; setTimeout(() => { this.dragMoved = false; }, 60);
          this.scrollToIndex(this.nearest(), true);
        }
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
    sc.addEventListener('click', e => {
      if (this.dragMoved) return;
      const it = e.target.closest('.wh-item'); if (!it) return;
      this.user = true; this.scrollToIndex(Number(it.dataset.i), true);
    });
    el.addEventListener('keydown', e => {
      const map = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 5, PageUp: -5 };
      let d = map[e.key];
      if (e.key === 'Home') d = -this.idx; if (e.key === 'End') d = this.items.length - 1 - this.idx;
      if (d == null) return;
      e.preventDefault(); this.user = true;
      this.scrollToIndex(Math.max(0, Math.min(this.items.length - 1, this.idx + d)), true);
    });
    requestAnimationFrame(() => this.refresh());
  }
  scrollToIndex(i, smooth) {
    const t = i * this.o.size;
    const beh = smooth && !(window.FX && FX.reduced()) ? 'smooth' : 'auto';
    if (this.o.axis === 'y') this.sc.scrollTo({ top: t, behavior: beh }); else this.sc.scrollTo({ left: t, behavior: beh });
    if (beh === 'auto') this.update();
  }
  onScroll() {
    this.lastScroll = performance.now();
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.update(); });
    clearTimeout(this.tm); this.tm = setTimeout(() => this.settle(), 160);
  }
  update() {
    const o = this.o, n = this.items.length; if (!n) return;
    const p = this.pos(), i = Math.max(0, Math.min(n - 1, Math.round(p)));
    if (o.variant === 'drum' || o.variant === 'num') {
      const span = o.visible + 1;
      const lo = Math.max(0, Math.floor(p) - span), hi = Math.min(n - 1, Math.ceil(p) + span);
      // transforms go on the inner label so scroll-snap still measures the untouched item boxes
      for (let k = this.lastRange[0]; k <= this.lastRange[1]; k++) {
        if (k < lo || k > hi) { const e = this.els[k] && this.els[k].firstElementChild; if (e) { e.style.transform = ''; e.style.opacity = ''; } }
      }
      for (let k = lo; k <= hi; k++) {
        const e = this.els[k].firstElementChild, d = k - p, ad = Math.abs(d);
        if (o.variant === 'drum') {
          const a = Math.max(-80, Math.min(80, d * 21));
          const shift = (2.73 * Math.sin(a * Math.PI / 180) - d) * o.size;     // squeeze items onto a cylinder
          e.style.transform = `translateY(${shift.toFixed(1)}px) perspective(600px) rotateX(${(-a).toFixed(1)}deg)`;
          e.style.opacity = Math.max(.1, 1 - ad * .27).toFixed(2);
        } else {
          const s = Math.max(.5, 1 - Math.min(ad, 3) * .17);
          e.style.transform = `scale(${s.toFixed(3)})`;
          e.style.opacity = Math.max(.18, 1 - ad * .26).toFixed(2);
        }
      }
      this.lastRange = [lo, hi];
    } else if (o.variant === 'ruler') {
      // numbers fade and shrink as they slide under the pointer (the big number above shows the value)
      const lo = Math.max(0, Math.floor(p) - 4), hi = Math.min(n - 1, Math.ceil(p) + 4);
      for (let k = this.lastRange[0]; k <= this.lastRange[1]; k++) {
        if (k < lo || k > hi) { const e = this.els[k] && this.els[k].querySelector('span'); if (e) { e.style.opacity = ''; e.style.transform = ''; } }
      }
      for (let k = lo; k <= hi; k++) {
        const e = this.els[k].querySelector('span'); if (!e) continue;
        const f = Math.max(0, Math.min(1, (Math.abs(k - p) - 0.9) / 1.6));
        e.style.opacity = f.toFixed(2); e.style.transform = `scale(${(0.7 + 0.3 * f).toFixed(3)})`;
      }
      this.lastRange = [lo, hi];
    }
    if (i !== this.idx) {
      this.els[this.idx] && this.els[this.idx].classList.remove('sel');
      this.idx = i; this.els[i] && this.els[i].classList.add('sel');
      if (this.user && window.FX) FX.buzz(4);
      if (o.onChange) o.onChange(this.items[i].v, this.items[i], this);
    }
  }
  settle() {
    if (this.el.classList.contains('dragging')) return;
    const p = this.pos(), i = this.nearest();
    if (Math.abs(p - i) > 0.04) { this.scrollToIndex(i, true); return; }
    const wasUser = this.user; this.user = false;
    if (wasUser && this.o.onSettle) this.o.onSettle(this.value, this);
  }
  /** set the value from code (e.g. after a render) */
  setValue(v, smooth = false, force = false) {
    const i = this.findIndex(v);
    if (!force && performance.now() - (this.lastScroll || 0) < 350) return;   // don't fight the user's finger
    if (i === this.idx && Math.abs(this.pos() - i) < .05) return;
    this.els[this.idx] && this.els[this.idx].classList.remove('sel');
    this.idx = i; this.els[i] && this.els[i].classList.add('sel');
    if (this.el.offsetParent !== null) this.scrollToIndex(i, smooth);
  }
  /** re-align after the wheel becomes visible */
  refresh() {
    if (!this.el.isConnected || this.el.offsetParent === null) return;
    const target = this.idx * this.o.size;
    const cur = this.o.axis === 'y' ? this.sc.scrollTop : this.sc.scrollLeft;
    if (Math.abs(cur - target) > 1) { if (this.o.axis === 'y') this.sc.scrollTop = target; else this.sc.scrollLeft = target; }
    this.update();
  }
  static gc() { for (const w of Wheel.all) if (!w.el.isConnected) Wheel.all.delete(w); }
  static refreshAll() { Wheel.gc(); for (const w of Wheel.all) w.refresh(); }
  static range(min, max, step = 1, fmt = v => String(v)) {
    const dec = (String(step).split('.')[1] || '').length, out = [];
    for (let v = min; v <= max + 1e-9; v += step) { const val = Number(v.toFixed(dec)); out.push({ v: val, label: fmt(val) }); }
    return out;
  }
  static ruler(min, max, step = 1, major = 10, mid = 5, fmt = v => String(v)) {
    return Wheel.range(min, max, step).map(it => ({ v: it.v, label: fmt(it.v), major: Math.abs(it.v % major) < 1e-9, mid: Math.abs(it.v % mid) < 1e-9 }));
  }
}
Wheel.all = new Set();

/* ---------- bottom-sheet picker ---------- */
const Picker = (() => {
  let cur = null;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p2 = n => String(n).padStart(2, '0');
  const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plain = html => { const t = document.createElement('textarea'); t.innerHTML = html; return t.value; };
  const pencil = () => (typeof icon === 'function' ? icon('pencil-line', 'st-ic') : '');
  /* the "type it" field shown above the wheels. cfg: { mode, unit, hint, placeholder, parse(str) -> {cols, value, text} | null,
     format(colValues) -> str, done(value), strict (default true), auto(str) -> reformatted str while typing } */
  function typeFieldHTML(cfg) {
    return `<label class="sheet-type"><span class="st-icw" aria-hidden="true">${pencil()}</span>
      <input class="st-in" type="text" inputmode="${cfg.mode || 'text'}" enterkeyhint="done" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
        placeholder="${escH(cfg.placeholder || 'Type here')}" aria-label="Type a value${cfg.unit ? ' in ' + escH(cfg.unit) : ''}" />
      ${cfg.unit ? `<span class="st-unit">${escH(cfg.unit)}</span>` : ''}</label>
      <p class="sheet-hint" aria-live="polite"></p>`;
  }
  // wires a type field to one or more wheels; returns { input, check() -> parsed | null | false }
  function bindTypeField(wrap, cfg, wheels) {
    const field = wrap.querySelector('.sheet-type'), input = wrap.querySelector('.st-in'), hint = wrap.querySelector('.sheet-hint');
    const hint0 = hint.textContent;
    const vals = () => wheels.map(w => w.value);
    const showWheel = () => { if (document.activeElement !== input && wheels.every(w => w)) { input.value = cfg.format(vals()); setBad(false); } };
    const setBad = (bad, msg) => { field.classList.toggle('bad', bad); hint.textContent = bad ? (msg || cfg.bad || hint0) : hint0; if (bad) { field.classList.remove('shake'); void field.offsetWidth; field.classList.add('shake'); } };
    input.value = cfg.format(vals());
    // select the current value on focus so typing replaces it (re-select after the tap, unless typing already began)
    input.addEventListener('focus', () => { const v0 = input.value; input.select(); setTimeout(() => { if (input.value === v0 && document.activeElement === input) input.select(); }, 0); });
    input.addEventListener('input', () => {
      if (cfg.auto) { const v = cfg.auto(input.value); if (v !== input.value) input.value = v; }
      const p = input.value.trim() ? cfg.parse(input.value) : null;
      if (p) { p.cols.forEach((v, i) => wheels[i] && wheels[i].setValue(v, true, true)); setBad(false); if (cfg.onLive) cfg.onLive(p); }
      else if (field.classList.contains('bad')) setBad(false);
    });
    input.addEventListener('blur', () => {
      const raw = input.value.trim(); if (!raw) { showWheel(); return; }
      const p = cfg.parse(raw);
      if (p) input.value = p.text ?? cfg.format(p.cols);
      else if (cfg.strict !== false) setBad(true); else showWheel();
    });
    return {
      input, showWheel,
      // the typed value if it is valid; null if the field was left empty; false if invalid (error shown)
      check() {
        const raw = input.value.trim(); if (!raw) return null;
        const p = cfg.parse(raw); if (p) return p;
        if (cfg.strict === false) return null;
        setBad(true); input.focus(); return false;
      }
    };
  }

  function open({ title = '', cols = [], onDone, note = '', type = null, top = '', instant = false }) {
    close(true);
    const root = document.createElement('div'); root.className = 'sheet' + (instant ? ' in' : '');
    root.innerHTML = `<div class="sheet-bg"></div><div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${escH(title)}"><div class="sheet-grip"></div>
      <div class="sheet-head"><button type="button" class="sheet-link" data-x>Cancel</button><b>${escH(title)}</b><button type="button" class="sheet-link ok" data-ok>Done</button></div>
      ${top}${type ? typeFieldHTML(type) : ''}
      <div class="sheet-cols"><div class="sheet-hl"></div>${cols.map((c, i) => c.sep != null ? `<div class="sheet-sep">${escH(c.sep)}</div>` : `<div class="sheet-col" data-c="${i}" style="flex:${c.flex || 1}"></div>`).join('')}</div>
      ${note ? `<p class="sheet-note">${escH(note)}</p>` : ''}
      <button type="button" class="btn primary block sheet-done" data-ok>Done</button></div>`;
    document.body.appendChild(root);
    document.body.classList.add('sheet-open');
    const wheels = []; let tf = null;
    cols.forEach((c, i) => {
      if (c.sep != null) return;
      c._w = new Wheel(root.querySelector(`.sheet-col[data-c="${i}"]`), { items: c.items, value: c.value, size: 44, visible: 5, hl: false, label: c.label || title,
        onChange: (...a) => { if (c.onChange) c.onChange(...a); if (tf) tf.showWheel(); } });
      wheels.push(c._w);
    });
    if (type) tf = bindTypeField(root.querySelector('.sheet-panel'), type, wheels);
    requestAnimationFrame(() => requestAnimationFrame(() => { root.classList.add('in'); wheels.forEach(w => w.refresh()); }));
    const finish = ok => {
      if (ok && tf) {
        const p = tf.check();
        if (p === false) { if (window.FX) FX.buzz(30); return; }          // typed something invalid: keep the sheet open
        if (p) { close(); if (type.done) type.done(p.value); return; }
      }
      const vals = cols.filter(c => c._w).map(c => c._w.value);
      close();
      if (ok && onDone) onDone(vals);
    };
    root.querySelectorAll('[data-x]').forEach(b => { b.onclick = () => finish(false); });
    root.querySelector('.sheet-bg').onclick = () => finish(false);
    root.querySelectorAll('[data-ok]').forEach(b => { b.onclick = () => finish(true); });
    // swipe the handle / title bar down to dismiss
    const panel = root.querySelector('.sheet-panel');
    root.querySelectorAll('.sheet-grip, .sheet-head').forEach(h => h.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      const y0 = e.clientY; let dy = 0; panel.style.transition = 'none';
      const mv = ev => { dy = Math.max(0, ev.clientY - y0); panel.style.transform = `translateY(${dy}px)`; };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
        panel.style.transition = ''; panel.style.transform = '';
        if (dy > 90) finish(false);
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    }));
    // keep the sheet above the on-screen keyboard while typing
    const vv = window.visualViewport;
    const fit = () => { if (vv) root.style.setProperty('--kb', Math.max(0, window.innerHeight - vv.height - vv.offsetTop) + 'px'); };
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
    const unfit = () => { if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); } };
    cur = { root, finish, wheels, input: tf && tf.input, unfit };
    setTimeout(() => { if (cur && cur.root === root && wheels[0] && document.activeElement !== (tf && tf.input)) wheels[0].el.focus({ preventScroll: true }); }, 380);
    return cur;
  }
  function close(instant) {
    if (!cur) return;
    const { root, wheels, unfit } = cur; cur = null;
    if (unfit) unfit();
    if (document.activeElement && root.contains(document.activeElement)) document.activeElement.blur();
    document.body.classList.remove('sheet-open');
    wheels.forEach(w => Wheel.all.delete(w));
    if (instant) { root.remove(); return; }
    root.classList.remove('in'); root.classList.add('out');
    setTimeout(() => root.remove(), 330);
  }
  document.addEventListener('keydown', e => {
    if (!cur) return;
    if (e.key === 'Escape') cur.finish(false);
    else if (e.key === 'Enter') { e.preventDefault(); cur.finish(true); }
    // just start typing: keys go to the type field even while a wheel has focus
    else if (cur.input && document.activeElement !== cur.input && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
      cur.input.focus(); cur.input.value = '';
    }
  });

  /* ---- parsers for typed values ---- */
  const num = (s, commaDecimal) => {
    let t = String(s).trim().replace(/\s+/g, '');
    t = commaDecimal ? t.replace(',', '.') : t.replace(/,/g, '');
    if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(t)) return NaN;
    return parseFloat(t);
  };
  const decs = step => (String(step).split('.')[1] || '').length;
  const nearestOf = (arr, x) => arr.reduce((b, v) => Math.abs(v - x) < Math.abs(b - x) ? v : b, arr[0]);
  function parseTime(s) {
    let t = String(s).toLowerCase().replace(/\s+/g, '');
    const ap = (t.match(/(am|pm|a|p)$/) || [])[1]; if (ap) t = t.slice(0, -ap.length);
    let h, m;
    const sep = t.match(/^(\d{1,2})[:.h](\d{1,2})$/);
    if (sep) { h = +sep[1]; m = +sep[2]; }
    else if (/^\d{1,4}$/.test(t)) { if (t.length <= 2) { h = +t; m = 0; } else { h = +t.slice(0, -2); m = +t.slice(-2); } }
    else return null;
    if (ap) { if (h < 1 || h > 12) return null; h = h % 12 + (ap[0] === 'p' ? 12 : 0); }
    if (h > 23 || m > 59) return null;
    return { cols: [h, m], value: `${p2(h)}:${p2(m)}`, text: `${p2(h)}:${p2(m)}` };
  }
  const autoTime = v => /[a-z]/i.test(v) ? v : (d => d.length > 2 ? d.slice(0, -2) + ':' + d.slice(-2) : d)(v.replace(/\D/g, '').slice(0, 4));
  function parseDate(s, min, max) {
    const t = String(s).trim().toLowerCase(); let d, mo, y;
    let m1 = t.match(/^(\d{1,2})[\/.\- ](\d{1,2})[\/.\- ](\d{2,4})$/), m2 = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), m3 = t.match(/^(\d{1,2})\s*([a-z]{3,})\.?\s*(\d{2,4})?$/);
    if (m2) { y = +m2[1]; mo = +m2[2]; d = +m2[3]; }
    else if (m1) { d = +m1[1]; mo = +m1[2]; y = +m1[3]; }
    else if (m3) { d = +m3[1]; mo = MON.findIndex(x => m3[2].startsWith(x.toLowerCase())) + 1; y = m3[3] ? +m3[3] : Number(String(max).slice(0, 4)); }
    else return null;
    if (y < 100) y += 2000;
    if (!mo || mo > 12 || d < 1 || d > new Date(y, mo, 0).getDate()) return null;
    const iso = `${y}-${p2(mo)}-${p2(d)}`; if (iso < min || iso > max) return null;
    return { cols: [d, mo, y], value: iso, text: `${p2(d)}/${p2(mo)}/${y}` };
  }
  const autoDate = v => /[a-z]/i.test(v) ? v : (d => [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join('/'))(v.replace(/\D/g, '').slice(0, 8));
  const nice = iso => { const [y, m, d] = iso.split('-'); return `${+d} ${MON[+m - 1]} ${y}`; };

  function number({ title, min, max, step = 1, value, unit = '', note, onDone }) {
    const v0 = value == null || value === '' || isNaN(value) ? min : Number(value);
    const dp = Math.max(decs(step), step < 1 ? 1 : 0), comma = step < 1;
    const fmt = x => dp ? Number(x).toFixed(dp) : (Math.abs(x) >= 10000 ? Number(x).toLocaleString('en-IN') : String(x));
    const show = x => dp ? String(Math.round(x * 10 ** dp) / 10 ** dp) : String(x);
    const type = { unit, mode: dp ? 'decimal' : 'numeric', placeholder: `${show(min)}–${show(max)}`, bad: `Enter a number from ${fmt(min)} to ${fmt(max)}`,
      done: v => onDone(v) };
    if (Math.abs(step - 0.1) < 1e-9) {
      const iv = Math.floor(v0 + 1e-9), dv = Math.round((v0 - iv) * 10) % 10;
      Object.assign(type, {
        format: ([a, b]) => show(a + b / 10),
        parse: s => { const x = Math.round(num(s, true) * 10) / 10; if (!(x >= min && x <= max)) return null; const a = Math.floor(x + 1e-9); return { cols: [a, Math.round((x - a) * 10) % 10], value: x, text: show(x) }; } });
      return open({ title, note, type, cols: [{ items: Wheel.range(Math.floor(min), Math.floor(max)), value: iv, flex: 1.4 }, { sep: '.' }, { items: Wheel.range(0, 9), value: dv, flex: .8 }, ...(unit ? [{ sep: unit }] : [])],
        onDone: ([a, b]) => onDone(Math.round((a + b / 10) * 10) / 10) });
    }
    const grid = Wheel.range(min, max, step, fmt);
    Object.assign(type, {
      format: ([a]) => show(a),
      // a typed value is kept as typed (e.g. 9137 steps); the wheel just shows the nearest step
      parse: s => { const x = Math.round(num(s, comma) * 10 ** dp) / 10 ** dp; if (!(x >= min && x <= max)) return null; return { cols: [nearestOf(grid.map(g => g.v), x)], value: x, text: show(x) }; } });
    return open({ title, note, type, cols: [{ items: grid, value: v0, flex: 2 }, ...(unit ? [{ sep: unit }] : [])], onDone: ([a]) => onDone(a) });
  }
  function list({ title, values, value, unit = '', fmt = v => String(v), onDone }) {
    const lo = Math.min(...values), hi = Math.max(...values);
    const type = { unit, mode: 'decimal', placeholder: `${fmt(lo)}–${fmt(hi)}`, bad: `Enter a number from ${fmt(lo)} to ${fmt(hi)}`, done: v => onDone(v),
      format: ([a]) => fmt(a),
      parse: s => { const x = Math.round(num(s, true) * 100) / 100; if (!(x > 0 && x >= lo && x <= hi)) return null; return { cols: [nearestOf(values, x)], value: x, text: fmt(x) }; } };
    return open({ title, type, cols: [{ items: values.map(v => ({ v, label: fmt(v) })), value, flex: 2 }, ...(unit ? [{ sep: unit }] : [])], onDone: ([a]) => onDone(a) });
  }
  /* time: 12-hour (with AM/PM) or 24-hour wheels; the switch at the top changes it everywhere.
     Always hands back 24-hour "HH:MM". */
  const is12 = () => (typeof clockIs12 === 'function' ? clockIs12() : false);
  const show12 = (h, m) => `${h % 12 || 12}:${p2(m)} ${h < 12 ? 'AM' : 'PM'}`;
  function time({ title, value, onDone, instant = false }) {
    const [h, m] = String(value || '07:00').split(':').map(n => Number(n) || 0);
    const f12 = is12();
    const top = `<div class="sheet-clock" role="group" aria-label="Clock format">
      <button type="button" data-clk="12" class="${f12 ? 'on' : ''}" aria-pressed="${f12}">12-hour</button>
      <button type="button" data-clk="24" class="${f12 ? '' : 'on'}" aria-pressed="${!f12}">24-hour</button></div>`;
    let sheet;
    const now24 = () => {                       // the time the wheels show right now, as 24-hour HH:MM
      const v = sheet.wheels.map(w => w.value);
      if (!f12) return `${p2(v[0])}:${p2(v[1])}`;
      return `${p2(v[0] % 12 + (v[2] === 'PM' ? 12 : 0))}:${p2(v[1])}`;
    };
    if (f12) {
      const type = { mode: 'text', placeholder: 'e.g. 7:30 pm', bad: 'Type a time like 7:30 pm or 19:30', auto: autoTime, done: v => onDone(v),
        format: ([a, b, c]) => `${a}:${p2(b)} ${c}`,
        parse: str => {
          const hasAp = /[ap]\.?m?\.?$/i.test(str.trim());
          const r = parseTime(str.replace(/\./g, '')); if (!r) return null;
          let [H, M] = r.cols;
          // "7:30" without am/pm keeps the AM/PM the wheel already shows
          if (!hasAp && H >= 1 && H <= 12 && sheet && sheet.wheels[2] && sheet.wheels[2].value === 'PM' && H < 12) H += 12;
          const v = `${p2(H)}:${p2(M)}`;
          return { cols: [H % 12 || 12, M, H < 12 ? 'AM' : 'PM'], value: v, text: show12(H, M) };
        } };
      sheet = open({ title, top, type, instant, cols: [{ items: Wheel.range(1, 12), value: h % 12 || 12 }, { sep: ':' }, { items: Wheel.range(0, 59, 1, p2), value: m }, { items: [{ v: 'AM', label: 'AM' }, { v: 'PM', label: 'PM' }], value: h < 12 ? 'AM' : 'PM', flex: .9 }],
        onDone: ([a, b, c]) => onDone(`${p2(a % 12 + (c === 'PM' ? 12 : 0))}:${p2(b)}`) });
    } else {
      const type = { mode: 'numeric', placeholder: 'HH:MM', bad: 'Type a time like 07:30 or 22:15', auto: autoTime,
        format: ([a, b]) => `${p2(a)}:${p2(b)}`, parse: parseTime, done: v => onDone(v) };
      sheet = open({ title, top, type, instant, cols: [{ items: Wheel.range(0, 23, 1, p2), value: h }, { sep: ':' }, { items: Wheel.range(0, 59, 1, p2), value: m }],
        onDone: ([a, b]) => onDone(`${p2(a)}:${p2(b)}`) });
    }
    sheet.root.querySelectorAll('[data-clk]').forEach(b => {
      b.onclick = () => {
        if ((b.dataset.clk === '12') === f12) return;
        const keep = now24();
        if (typeof setClockFmt === 'function') setClockFmt(b.dataset.clk);
        time({ title, value: keep, onDone, instant: true });
      };
    });
    return sheet;
  }
  function date({ title, value, min, max, onDone }) {
    const [y, mo, d] = String(value).split('-').map(Number);
    const y0 = Number(String(min).slice(0, 4)), y1 = Number(String(max).slice(0, 4));
    const type = { mode: 'numeric', placeholder: 'DD/MM/YYYY', bad: `Pick a date from ${nice(min)} to ${nice(max)}`, auto: autoDate,
      format: ([dd, mm, yy]) => `${p2(Math.min(dd, new Date(yy, mm, 0).getDate()))}/${p2(mm)}/${yy}`, parse: s => parseDate(s, min, max), done: v => onDone(v) };
    return open({ title, type, cols: [{ items: Wheel.range(1, 31, 1, p2), value: d }, { items: MON.map((m, i) => ({ v: i + 1, label: m })), value: mo, flex: 1.3 }, { items: Wheel.range(y0, y1), value: y, flex: 1.3 }],
      onDone: ([dd, mm, yy]) => {
        const last = new Date(yy, mm, 0).getDate();
        let s = `${yy}-${p2(mm)}-${p2(Math.min(dd, last))}`;
        if (s < min) s = min; if (s > max) s = max;
        onDone(s);
      } });
  }
  function options({ title, items, value, onDone }) {
    const labels = items.map(it => plain(it.label));
    const find = s => { const q = s.trim().toLowerCase(); if (!q) return -1; let i = labels.findIndex(l => l.toLowerCase().startsWith(q)); if (i < 0) i = labels.findIndex(l => l.toLowerCase().includes(q)); return i; };
    const type = { mode: 'text', placeholder: 'Type to search', strict: false, done: v => onDone(v),
      format: ([a]) => labels[items.findIndex(it => it.v === a)] || '',
      parse: s => { const i = find(s); return i < 0 ? null : { cols: [items[i].v], value: items[i].v, text: labels[i] }; } };
    return open({ title, type, cols: [{ items, value }], onDone: ([a]) => onDone(a) });
  }
  /* inline wheels outside a sheet (setup wizard) get the same type field */
  function attachType(container, cfg, wheels) { container.insertAdjacentHTML('afterbegin', typeFieldHTML(cfg)); return bindTypeField(container, cfg, wheels); }
  return { open, close, number, list, time, date, options, attachType, parseNum: num, isOpen: () => !!cur };
})();
