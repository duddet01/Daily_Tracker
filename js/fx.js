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

  /* ---------- logo ---------- */
  function logo(uid = 'lg', cls = '') {
    return `<svg class="logo ${cls}" viewBox="0 0 512 512" aria-label="Daily Tracker logo" role="img">
  <defs>
    <linearGradient id="${uid}-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#33294F"/><stop offset=".55" stop-color="#1E1B29"/><stop offset="1" stop-color="#121116"/></linearGradient>
    <radialGradient id="${uid}-glow" cx="256" cy="256" r="200" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#896CFE" stop-opacity=".42"/><stop offset="1" stop-color="#896CFE" stop-opacity="0"/></radialGradient>
    <linearGradient id="${uid}-ring" gradientUnits="userSpaceOnUse" x1="430" y1="110" x2="90" y2="330"><stop offset="0" stop-color="#B3A0FF"/><stop offset="1" stop-color="#E2F163"/></linearGradient>
    <filter id="${uid}-sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#6C4CF2" flood-opacity=".55"/></filter>
    <filter id="${uid}-dg" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="9"/></filter>
  </defs>
  <rect class="lg-bg" width="512" height="512" rx="116" fill="url(#${uid}-bg)"/>
  <circle cx="256" cy="256" r="200" fill="url(#${uid}-glow)"/>
  <circle cx="256" cy="256" r="172" fill="none" stroke="#FFFFFF" stroke-opacity=".07" stroke-width="32"/>
  <path class="lg-ring" pathLength="1" d="M256 84A172 172 0 1 1 92.4 202.8" fill="none" stroke="url(#${uid}-ring)" stroke-width="32" stroke-linecap="round"/>
  <g class="lg-dot"><circle cx="92.4" cy="202.8" r="22" fill="#E2F163" filter="url(#${uid}-dg)" opacity=".8"/><circle cx="92.4" cy="202.8" r="13" fill="#F7FCD0"/></g>
  <g class="lg-letters" filter="url(#${uid}-sh)"><g transform="translate(256 256) scale(.66) skewX(-12) translate(-279 -256)">
    <path fill="#FFFFFF" fill-rule="evenodd" d="M118 156H178A100 100 0 0 1 178 356H118Z M172 210H178A46 46 0 0 1 178 302H172Z"/>
    <path fill="#E2F163" d="M290 156H440V210H392V356H338V210H290Z"/>
  </g></g>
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
