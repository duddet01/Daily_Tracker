/* =========================================================
   Daily Tracker: motion & feedback
   Count-ups, animated bars/rings, ripples, confetti, floating
   labels, haptics, splash screen and the logo.
   Everything respects "reduce motion" in the OS settings.
   ========================================================= */
'use strict';
const FX = (() => {
  const mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const reduced = () => mq.matches;
  const prev = new Map();        // data-k -> last value shown
  const seenRows = new Set();
  let firstPass = true;
  const st = { entering: true };
  const ease = t => 1 - Math.pow(1 - t, 3);
  const clamp01 = v => Math.min(1, Math.max(0, v));

  /* ---------- numbers ---------- */
  function fmt(v, f) {
    switch (f) {
      case 'plus': return '+' + Math.round(v);
      case 'L2': return v.toFixed(2);
      case 'L1': return v.toFixed(1);
      case 'd1': return (Math.round(v * 10) / 10).toString();
      case 'k': return Math.round(v).toLocaleString('en-IN');
      default: return String(Math.round(v));
    }
  }
  function startOf(k, to) {
    if (st.entering) return 0;
    return prev.has(k) ? prev.get(k) : to;
  }
  function countUp(el) {
    const k = el.dataset.k, to = Number(el.dataset.num), f = el.dataset.fmt || 'int';
    if (!k || isNaN(to)) return;
    const from = startOf(k, to);
    prev.set(k, to);
    if (reduced() || from === to || !visible(el)) { el.textContent = fmt(to, f); return; }
    const t0 = performance.now(), dur = 750;
    const step = now => {
      const p = clamp01((now - t0) / dur);
      el.textContent = fmt(from + (to - from) * ease(p), f);
      if (p < 1 && el.isConnected) requestAnimationFrame(step);
    };
    el.textContent = fmt(from, f);
    requestAnimationFrame(step);
  }
  const visible = el => el.offsetParent !== null || (el.ownerSVGElement && el.ownerSVGElement.getBoundingClientRect().width > 0);

  /* ---------- bars & rings (animate from previous value) ---------- */
  function bar(el) {
    const k = el.dataset.k, to = Math.max(0, Math.min(100, Number(el.dataset.w) || 0));
    const from = k ? startOf(k, to) : to;
    if (k) prev.set(k, to);
    if (reduced() || from === to || !visible(el)) { el.style.width = to + '%'; return; }
    el.style.transition = 'none'; el.style.width = from + '%';
    el.getBoundingClientRect();
    el.style.transition = '';
    requestAnimationFrame(() => { el.style.width = to + '%'; });
  }
  function ring(el) {
    const k = el.dataset.k, c = Number(el.dataset.c), to = clamp01(Number(el.dataset.ring) || 0);
    const from = k ? startOf(k, to) : to;
    if (k) prev.set(k, to);
    el.style.strokeDasharray = `${c} ${c}`;
    if (reduced() || from === to || !visible(el)) { el.style.strokeDashoffset = c * (1 - to); return; }
    el.style.transition = 'none'; el.style.strokeDashoffset = c * (1 - from);
    el.getBoundingClientRect();
    el.style.transition = '';
    requestAnimationFrame(() => { el.style.strokeDashoffset = c * (1 - to); });
  }
  function rows(root) {
    root.querySelectorAll('[data-row]').forEach(el => {
      const id = el.dataset.row;
      if (!firstPass && !st.entering && !seenRows.has(id) && !reduced()) el.classList.add('pop');
      seenRows.add(id);
    });
  }
  /** run after every render */
  function settle(root = document) {
    root.querySelectorAll('[data-num]').forEach(countUp);
    root.querySelectorAll('[data-w]').forEach(bar);
    root.querySelectorAll('[data-ring]').forEach(ring);
    rows(root);
    firstPass = false;
  }

  /* ---------- removal ---------- */
  function leave(el, done) {
    if (!el || reduced()) { done(); return; }
    const h = el.getBoundingClientRect().height;
    el.style.height = h + 'px';
    el.classList.add('leaving');
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.height = '0px'; }));
    setTimeout(done, 300);
  }

  /* ---------- ripples on tap ---------- */
  const RIPPLE = '.btn, .chip, .tile, .opt, .seg button, .cat, .nav-btn, .prow[data-action], .mini, .round, .play-btn, .send, .icon-btn, .day, .pick, .moods button, .gender .gc';
  function initRipples() {
    document.addEventListener('pointerdown', e => {
      if (reduced() || e.button > 0) return;
      const t = e.target.closest(RIPPLE); if (!t || t.disabled) return;
      const host = t.matches('.gender .gc') ? t : t;
      const r = host.getBoundingClientRect(); const s = Math.max(r.width, r.height) * 2.2;
      const sp = document.createElement('span'); sp.className = 'ripple';
      sp.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
      host.appendChild(sp); setTimeout(() => sp.remove(), 650);
    }, { passive: true });
  }

  /* ---------- haptics ---------- */
  function buzz(ms = 8) { try { if (!reduced() && navigator.vibrate) navigator.vibrate(ms); } catch (_) { /* unsupported */ } }

  /* ---------- floating label ("+250 ml") ---------- */
  function floatText(text, x, y, cls = '') {
    if (reduced()) return;
    const d = document.createElement('div'); d.className = 'floater ' + cls; d.textContent = text;
    d.style.left = x + 'px'; d.style.top = y + 'px';
    document.body.appendChild(d); setTimeout(() => d.remove(), 1100);
  }
  function floatFrom(el, text, cls) {
    if (!el) return; const r = el.getBoundingClientRect();
    floatText(text, r.left + r.width / 2, r.top, cls);
  }

  /* ---------- confetti (tiny canvas engine) ---------- */
  const COLORS = ['#E2F163', '#896CFE', '#B3A0FF', '#FFFFFF', '#6EC6FF', '#FF9F5A'];
  function confetti(o = {}) {
    if (reduced()) return;
    const cv = document.createElement('canvas'); cv.className = 'confetti';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = innerWidth, H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    document.body.appendChild(cv);
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const n = o.n || 120, ox = o.x ?? W / 2, oy = o.y ?? H * 0.35, spread = o.spread ?? 1;
    const P = Array.from({ length: n }, () => {
      const a = (-Math.PI / 2) + (Math.random() - .5) * Math.PI * 1.1 * spread, v = 6 + Math.random() * 9;
      return { x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 4 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - .5) * .4,
        c: COLORS[(Math.random() * COLORS.length) | 0], shape: Math.random() < .35 ? 1 : 0, life: 0 };
    });
    const t0 = performance.now();
    const frame = now => {
      const t = now - t0; ctx.clearRect(0, 0, W, H);
      for (const p of P) {
        p.vy += .32; p.vx *= .985; p.vy *= .985; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save(); ctx.globalAlpha = Math.max(0, 1 - t / 2400); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
        if (p.shape) { ctx.beginPath(); ctx.arc(0, 0, p.r * .55, 0, 6.283); ctx.fill(); } else ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
        ctx.restore();
      }
      if (t < 2400) requestAnimationFrame(frame); else cv.remove();
    };
    requestAnimationFrame(frame);
    buzz(20);
  }
  function burstFrom(el, n = 60) {
    if (!el) return confetti({ n });
    const r = el.getBoundingClientRect();
    confetti({ x: r.left + r.width / 2, y: r.top + r.height / 2, n, spread: .8 });
  }

  /* ---------- logo (lime tile, dark "DT" with a purple offset shadow and speed lines) ---------- */
  const LG_D = 'M118 156H178A100 100 0 0 1 178 356H118Z M172 210H178A46 46 0 0 1 178 302H172Z';
  const LG_T = 'M290 156H440V210H392V356H338V210H290Z';
  function logo(uid = 'lg', cls = '') {
    return `<svg class="logo ${cls}" viewBox="0 0 512 512" aria-label="Daily Tracker logo" role="img">
  <defs>
    <linearGradient id="${uid}-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2FA8C"/><stop offset=".55" stop-color="#E2F163"/><stop offset="1" stop-color="#C9DF3A"/></linearGradient>
    <radialGradient id="${uid}-glow" cx=".25" cy=".15" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="${uid}-shine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".65"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <clipPath id="${uid}-clip"><rect width="512" height="512" rx="116"/></clipPath>
  </defs>
  <g class="lg-tile"><rect width="512" height="512" rx="116" fill="url(#${uid}-bg)"/><rect width="512" height="512" rx="116" fill="url(#${uid}-glow)"/></g>
  <g clip-path="url(#${uid}-clip)"><g transform="skewX(-18)"><rect class="lg-shine" x="-220" y="0" width="130" height="512" fill="url(#${uid}-shine)"/></g></g>
  <g transform="translate(272 256) scale(.78) skewX(-12) translate(-279 -256)">
    <g class="lg-shadow"><g fill="#896CFE" transform="translate(10 11)"><path fill-rule="evenodd" d="${LG_D}"/><path d="${LG_T}"/></g></g>
    <g class="lg-letters" fill="#1C1C1E"><path fill-rule="evenodd" d="${LG_D}"/><path d="${LG_T}"/></g>
  </g>
  <g class="lg-speed" fill="none" stroke="#896CFE" stroke-width="16" stroke-linecap="round">
    <path class="lg-sp" pathLength="1" d="M112 222H70"/><path class="lg-sp" pathLength="1" d="M108 256H56"/><path class="lg-sp" pathLength="1" d="M104 290H76"/>
  </g>
</svg>`;
  }

  /* ---------- splash ---------- */
  function splash() {
    const el = document.getElementById('splash'); if (!el) return;
    if (reduced()) { el.remove(); return; }
    el.querySelector('.splash-logo').innerHTML = logo('sp', 'anim');
    const close = () => { if (!el.isConnected) return; el.classList.add('out'); setTimeout(() => el.remove(), 600); };
    el.addEventListener('click', close);
    setTimeout(close, 1500);
  }

  return { st, settle, leave, initRipples, buzz, floatText, floatFrom, confetti, burstFrom, logo, splash, reduced, prev };
})();
