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
  setValue(v, smooth = false) {
    const i = this.findIndex(v);
    if (performance.now() - (this.lastScroll || 0) < 350) return;   // don't fight the user's finger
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
  function open({ title = '', cols = [], onDone, note = '' }) {
    close(true);
    const root = document.createElement('div'); root.className = 'sheet';
    root.innerHTML = `<div class="sheet-bg"></div><div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${escH(title)}"><div class="sheet-grip"></div>
      <div class="sheet-head"><button type="button" class="sheet-link" data-x>Cancel</button><b>${escH(title)}</b><button type="button" class="sheet-link ok" data-ok>Done</button></div>
      <div class="sheet-cols"><div class="sheet-hl"></div>${cols.map((c, i) => c.sep != null ? `<div class="sheet-sep">${escH(c.sep)}</div>` : `<div class="sheet-col" data-c="${i}" style="flex:${c.flex || 1}"></div>`).join('')}</div>
      ${note ? `<p class="sheet-note">${escH(note)}</p>` : ''}
      <button type="button" class="btn primary block sheet-done" data-ok>Done</button></div>`;
    document.body.appendChild(root);
    document.body.classList.add('sheet-open');
    const wheels = [];
    cols.forEach((c, i) => {
      if (c.sep != null) return;
      c._w = new Wheel(root.querySelector(`.sheet-col[data-c="${i}"]`), { items: c.items, value: c.value, size: 44, visible: 5, hl: false, label: c.label || title, onChange: c.onChange });
      wheels.push(c._w);
    });
    requestAnimationFrame(() => requestAnimationFrame(() => { root.classList.add('in'); wheels.forEach(w => w.refresh()); }));
    const finish = ok => {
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
      const y0 = e.clientY; let dy = 0; panel.style.transition = 'none';
      const mv = ev => { dy = Math.max(0, ev.clientY - y0); panel.style.transform = `translateY(${dy}px)`; };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
        panel.style.transition = ''; panel.style.transform = '';
        if (dy > 90) finish(false);
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    }));
    cur = { root, finish, wheels };
    setTimeout(() => { if (wheels[0]) wheels[0].el.focus({ preventScroll: true }); }, 380);
    return cur;
  }
  function close(instant) {
    if (!cur) return;
    const { root, wheels } = cur; cur = null;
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
  });

  function number({ title, min, max, step = 1, value, unit = '', note, onDone }) {
    const v0 = value == null || value === '' || isNaN(value) ? min : Number(value);
    if (Math.abs(step - 0.1) < 1e-9) {
      const iv = Math.floor(v0 + 1e-9), dv = Math.round((v0 - iv) * 10) % 10;
      return open({ title, note, cols: [{ items: Wheel.range(Math.floor(min), Math.floor(max)), value: iv, flex: 1.4 }, { sep: '.' }, { items: Wheel.range(0, 9), value: dv, flex: .8 }, ...(unit ? [{ sep: unit }] : [])],
        onDone: ([a, b]) => onDone(Math.round((a + b / 10) * 10) / 10) });
    }
    const dec = (String(step).split('.')[1] || '').length;
    const fmt = x => dec ? x.toFixed(dec) : (Math.abs(x) >= 10000 ? x.toLocaleString('en-IN') : String(x));
    return open({ title, note, cols: [{ items: Wheel.range(min, max, step, fmt), value: v0, flex: 2 }, ...(unit ? [{ sep: unit }] : [])], onDone: ([a]) => onDone(a) });
  }
  function list({ title, values, value, unit = '', fmt = v => String(v), onDone }) {
    return open({ title, cols: [{ items: values.map(v => ({ v, label: fmt(v) })), value, flex: 2 }, ...(unit ? [{ sep: unit }] : [])], onDone: ([a]) => onDone(a) });
  }
  function time({ title, value, onDone }) {
    const [h, m] = String(value || '07:00').split(':').map(Number);
    return open({ title, cols: [{ items: Wheel.range(0, 23, 1, p2), value: h || 0 }, { sep: ':' }, { items: Wheel.range(0, 59, 1, p2), value: m || 0 }],
      onDone: ([a, b]) => onDone(`${p2(a)}:${p2(b)}`) });
  }
  function date({ title, value, min, max, onDone }) {
    const [y, mo, d] = String(value).split('-').map(Number);
    const y0 = Number(String(min).slice(0, 4)), y1 = Number(String(max).slice(0, 4));
    return open({ title, cols: [{ items: Wheel.range(1, 31, 1, p2), value: d }, { items: MON.map((m, i) => ({ v: i + 1, label: m })), value: mo, flex: 1.3 }, { items: Wheel.range(y0, y1), value: y, flex: 1.3 }],
      onDone: ([dd, mm, yy]) => {
        const last = new Date(yy, mm, 0).getDate();
        let s = `${yy}-${p2(mm)}-${p2(Math.min(dd, last))}`;
        if (s < min) s = min; if (s > max) s = max;
        onDone(s);
      } });
  }
  function options({ title, items, value, onDone }) {
    return open({ title, cols: [{ items, value }], onDone: ([a]) => onDone(a) });
  }
  return { open, close, number, list, time, date, options, isOpen: () => !!cur };
})();
