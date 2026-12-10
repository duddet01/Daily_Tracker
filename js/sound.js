/* Reminder ringtones.
   Built-in tones are synthesised with the Web Audio API (no sound files needed).
   "Your own sound" is an audio file the user picks; it is kept on this device in IndexedDB
   (localStorage is too small for music), never uploaded. */
const Ring = (() => {
  const TONES = [
    { id: 'chime', name: 'Soft chime' },
    { id: 'marimba', name: 'Marimba' },
    { id: 'rise', name: 'Morning rise' },
    { id: 'bells', name: 'Bells' },
    { id: 'pulse', name: 'Gentle pulse' },
    { id: 'alarm', name: 'Classic alarm' },
  ];
  let ctx = null, out = null, loopT = 0, endT = 0, fadeT = 0, el = null, url = null, ringing = false, onStop = null;

  /* ---------- audio unlock: browsers only allow sound after the user has tapped the page once ---------- */
  function ac() {
    if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C(); out = ctx.createGain(); out.connect(ctx.destination); }
    return ctx;
  }
  function unlock() { const c = ac(); if (c && c.state === 'suspended') c.resume().catch(() => {}); }
  ['pointerdown', 'keydown', 'touchend'].forEach(ev => window.addEventListener(ev, unlock, { capture: true, passive: true }));
  const canPlay = () => !!ctx && ctx.state === 'running';

  /* ---------- synth ---------- */
  // one struck note with a few inharmonic partials (bell / marimba) or a plain wave
  function note(f, t, dur, vol, { type = 'sine', partials = [[1, 1]], attack = 0.008 } = {}) {
    for (const [mult, amp] of partials) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = f * mult;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * amp), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur * (mult > 1 ? 0.6 : 1));
      o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  const BELL = [[1, 1], [2.76, .35], [5.4, .12]], WOOD = [[1, 1], [3.99, .25], [10.1, .05]];
  // each pattern returns its length in seconds
  const PATTERNS = {
    chime: t => { note(1318.5, t, 1.6, .32, { partials: BELL }); note(987.8, t + .38, 2.2, .3, { partials: BELL }); return 2.4; },
    marimba: t => { [523.3, 659.3, 784, 1046.5, 784, 1046.5].forEach((f, i) => note(f, t + i * .14, .5, .34, { partials: WOOD })); return 1.5; },
    rise: t => { [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) => note(f, t + i * .17, 1 - i * .08, .24, { type: 'triangle' })); return 1.7; },
    bells: t => { [1046.5, 1318.5, 1568].forEach(f => note(f, t, 2.4, .2, { partials: BELL })); [784, 987.8].forEach(f => note(f, t + .55, 2, .2, { partials: BELL })); return 2.8; },
    pulse: t => { [0, .26, .52].forEach(d => note(880, t + d, .16, .26)); return 1.3; },
    alarm: t => { for (let g = 0; g < 2; g++) for (let i = 0; i < 4; i++) note(1046.5, t + g * .55 + i * .1, .07, .12, { type: 'square', attack: .004 }); return 1.25; },
  };

  /* ---------- your own sound (IndexedDB) ---------- */
  const DB = 'dailyTracker.media', ST = 'files';
  const db = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(ST, mode), s = t.objectStore(ST), q = fn(s); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  async function customUrl() {
    if (url) return url;
    const rec = await tx('readonly', s => s.get('ringtone')).catch(() => null);
    if (!rec || !rec.blob) return null;
    url = URL.createObjectURL(rec.blob); return url;
  }
  // checks the file really plays, then stores it; resolves with { name, dur }
  async function setCustom(file) {
    if (!file) throw new Error('No file chosen');
    if (file.size > 25 * 1024 * 1024) throw new Error('That file is over 25 MB. Pick a shorter clip or a smaller file.');
    const testUrl = URL.createObjectURL(file);
    const dur = await new Promise((res, rej) => {
      const a = new Audio(); const done = ok => { clearTimeout(tm); const d = a.duration; a.removeAttribute('src'); ok ? res(d) : rej(new Error('This phone can\'t play that file. Try an MP3 or M4A.')); };
      const tm = setTimeout(() => done(false), 8000);
      a.preload = 'metadata'; a.onloadedmetadata = () => done(true); a.onerror = () => done(false); a.src = testUrl;
    }).finally(() => URL.revokeObjectURL(testUrl));
    await tx('readwrite', s => s.put({ blob: file, name: file.name, type: file.type }, 'ringtone'));
    if (url) { URL.revokeObjectURL(url); url = null; }
    return { name: file.name.replace(/\.[a-z0-9]+$/i, ''), dur: isFinite(dur) ? Math.round(dur) : 0 };
  }
  async function removeCustom() { await tx('readwrite', s => s.delete('ringtone')).catch(() => {}); if (url) { URL.revokeObjectURL(url); url = null; } }

  /* ---------- play / stop ---------- */
  function stop() {
    clearTimeout(loopT); clearTimeout(endT); clearInterval(fadeT); loopT = endT = fadeT = 0;
    if (out && ctx) { const t = ctx.currentTime; out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(0, t + .15); }
    if (el) { const a = el; el = null; let v = a.volume; const f = setInterval(() => { v -= .1; if (v <= 0) { clearInterval(f); a.pause(); a.src = ''; } else a.volume = v; }, 25); }
    if (navigator.vibrate) try { navigator.vibrate(0); } catch (e) { /* ignore */ }
    const was = ringing; ringing = false;
    if (was && onStop) { const f = onStop; onStop = null; f(); }
  }
  const vib = on => { if (on && navigator.vibrate) try { navigator.vibrate([500, 250, 500, 250, 500]); } catch (e) { /* ignore */ } };

  /** opts: { tone, volume 0..1, keep (ring until stopped, max 60 s), vibrate, preview, onStop } */
  async function play(opts = {}) {
    stop();
    const { tone = 'chime', volume = .8, keep = false, vibrate = false, preview = false } = opts;
    ringing = true; onStop = opts.onStop || null;
    const maxMs = preview ? 7000 : keep ? 60000 : 9000;
    endT = setTimeout(stop, maxMs);
    if (tone === 'custom') {
      const u = await customUrl().catch(() => null);
      if (u && ringing) {
        const a = new Audio(u); a.loop = true; a.volume = preview ? volume : Math.min(volume, .15); el = a;
        try {
          await a.play();
          if (!preview) { let v = a.volume; fadeT = setInterval(() => { v = Math.min(volume, v + volume / 16); if (el === a) a.volume = v; if (v >= volume) clearInterval(fadeT); }, 250); }   // gentle start over ~4 s
          if (vibrate) { vib(true); loopT = setInterval(() => vib(true), 2500); }
          return true;
        } catch (e) { el = null; /* blocked or unplayable: fall back to a built-in tone */ }
      }
    }
    const c = ac(); if (!c) { vib(vibrate); return false; }
    if (c.state === 'suspended') { try { await c.resume(); } catch (e) { /* needs a tap first */ } }
    const pat = PATTERNS[tone] || PATTERNS.chime;
    let round = 0;
    const once = () => {
      if (!ringing) return;
      const t = c.currentTime + .05;
      out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(volume * (preview ? 1 : Math.min(1, .55 + round * .15)), t);   // starts softer, gets louder
      const len = pat(t); vib(vibrate && round % 2 === 0); round++;
      if (preview && round >= 2) { endT = setTimeout(stop, len * 1000 + 300); return; }
      if (!keep && round >= 2) { endT = setTimeout(stop, len * 1000 + 300); return; }
      loopT = setTimeout(once, (len + .7) * 1000);
    };
    once();
    return canPlay();
  }

  return { TONES, play, stop, unlock, canPlay, setCustom, removeCustom, isRinging: () => ringing };
})();
