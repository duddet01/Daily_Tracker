/* =========================================================
   Daily Tracker: Android app integration (Capacitor)
   On the website this does nothing (Native.on === false).
   In the Android app, reminders are handed to Android as alarms. When one goes off, the app's own
   Android code plays your ringtone at the alarm volume and shows a notification with buttons, even
   when the app is closed or the phone is locked.
   ========================================================= */
const Native = (() => {
  const C = window.Capacitor;
  const on = !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform() && typeof C.registerPlugin === 'function');
  if (!on) return { on: false, init() {}, plan() {}, applyRing() {}, test() {}, dismiss() {}, setTheme() {}, openSettings() {}, status: async () => null };

  document.documentElement.classList.add('native');
  const LN = C.registerPlugin('LocalNotifications');
  const RT = C.registerPlugin('Ringtone');          // the app's own Android code: alarms, ringing, "your own sound"
  const APP = C.registerPlugin('App');
  const FS = C.registerPlugin('Filesystem');
  const SH = C.registerPlugin('Share');
  const BARS = window.capacitorExports && window.capacitorExports.SystemBars;
  const DAYS = 7, MAX = 250;
  let ready = false, planTimer = 0;

  /* ---------- how reminders ring: the app plays the tone itself, at the alarm volume ---------- */
  function ringSpec() {
    const r = S.settings.ring;
    const own = r.tone === 'custom' && r.native && (r.native.long || r.native.short);
    const tone = r.tone === 'custom' ? 'chime' : r.tone;
    return { sound: !!S.settings.sound, raw: `ring_${tone}_short`, uri: own || '', seconds: r.keep ? 60 : 10, vibrate: !!r.vibrate };
  }

  /* ---------- what should ring over the next week ---------- */
  const at = (d, hhmm) => { const [y, m, dd] = d.split('-').map(Number), [h, mi] = String(hhmm).split(':').map(Number); return new Date(y, m - 1, dd, h, mi || 0, 0, 0).getTime(); };
  const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 999000000) + 1; };
  function upcoming() {
    const now = Date.now() + 20000, out = [], t0 = today(), p = S.profile;
    for (let k = 0; k < DAYS; k++) {
      const d = addDays(t0, k);
      if (S.settings.remMeds) {                                   // one reminder per dose time, and a nudge 30 min later
        const byTime = {};
        for (const s of medSlots(d)) if (!s.taken) (byTime[s.tm] = byTime[s.tm] || []).push(s);
        for (const [tm, slots] of Object.entries(byTime)) {
          const names = slots.map(s => s.med.name).join(', '), keys = slots.map(s => s.key), ts = at(d, tm);
          const body = slots.length === 1 ? [slots[0].med.dose, slots[0].med.note].filter(Boolean).join(' · ') : `${slots.length} medicines due`;
          if (ts > now) out.push({ id: hash(`med|${d}|${tm}`), at: ts, title: `💊 Time for ${names}`, body: body || 'Tap Taken once you have had it.', kind: 'med', tab: 'meds', keys, day: d, clock: true });
          if (ts + 1800000 > now) out.push({ id: hash(`med2|${d}|${tm}`), at: ts + 1800000, title: `💊 Reminder: ${names}`, body: 'Not marked as taken yet.', kind: 'med', tab: 'meds', keys, day: d, clock: true });
        }
      }
      if (S.settings.remWater && p) {                             // every N minutes while you're awake, until the day's goal
        const every = Math.max(15, Number(S.settings.remWaterEvery) || 60) * 60000;
        const wake = at(d, p.wake || '07:00'); let bed = at(d, p.bed || '23:00'); if (bed <= wake) bed += 86400000;
        let start = wake + every, skip = false;
        if (k === 0) {
          const x = peek(d); skip = waterOf(x) >= targets(d).water;
          const last = x.water.length ? x.water[x.water.length - 1].t : 0;
          start = Math.max(start, last + every, (S.settings.lastWaterRem || 0) + every, now + 60000);
        }
        if (!skip) for (let ts = start; ts < bed && out.length < MAX; ts += every)
          out.push({ id: hash(`water|${d}|${Math.round(ts / 60000)}`), at: ts, title: '💧 Time to drink water', body: 'Have a glass of water now.', kind: 'water', tab: 'water', keys: [], day: d });
      }
      if (S.settings.remBed && p) {                               // 30 minutes before bedtime
        let ts = at(d, p.bed || '23:00') - 1800000;
        if (t2m(p.bed || '23:00') < t2m(p.wake || '07:00')) ts += 86400000;   // a bedtime after midnight belongs to the evening before
        if (ts > now && !(k === 0 && peek(d).notified.bed)) out.push({ id: hash(`bed|${d}`), at: ts, title: '🌙 Wind down', body: `Bedtime at ${fmtT(p.bed)}. Dim the screens and try the "Before bed" yoga or 4-7-8 breathing.`, kind: 'other', tab: 'mind', keys: [], day: d });
      }
    }
    for (const z of S.settings.snoozed || []) {
      if (z.at < Date.now() - 600000) continue;
      const kind = z.tab === 'meds' ? 'med' : z.tab === 'water' ? 'water' : 'other';
      out.push({ id: hash(`snz|${z.at}|${z.title}`), at: Math.max(z.at, now), title: z.title, body: z.body || '', kind, tab: z.tab || '', keys: z.keys || (z.key ? [z.key] : []), day: z.day || today() });
    }
    return out.sort((a, b) => a.at - b.at).slice(0, MAX);
  }

  async function plan() {
    if (!ready) return;
    await RT.setAlarms({ alarms: upcoming(), ring: ringSpec() });
  }
  function schedulePlan() { clearTimeout(planTimer); planTimer = setTimeout(() => { planTimer = 0; plan().catch(e => console.warn('reminders', e)); }, 1200); }

  /* ---------- answers from the notification buttons (also while the app was closed) ---------- */
  async function takeActions() {
    const { actions = [] } = await RT.takeActions().catch(() => ({}));
    if (!actions.length) return;
    let tab = null; const said = [];
    for (const x of actions) {
      if (x.type === 'taken') { const d = day(x.day || today()); for (const k of x.keys || []) d.meds[k] = x.t || Date.now(); said.push('Marked as taken. 💪'); }
      else if (x.type === 'water') { const t = x.t || Date.now(); day(dstr(new Date(t))).water.push({ ml: x.ml || 250, t }); said.push(`💧 Logged ${x.ml || 250} ml`); }
      else if (x.type === 'snooze') { S.settings.snoozed.push({ at: x.at, title: x.title, body: x.body, tab: x.tab, keys: x.keys || [], day: x.day }); said.push('Snoozed for 10 minutes.'); }
      else if (x.type === 'open' && x.tab && !x.test) tab = x.tab;
    }
    // a pop-up for a reminder you already answered from the notification can go
    if (alarms.length && actions.some(x => x.type !== 'open')) { alarms = []; closeAlarm(false); }
    if (said.length) { save(); renderAll(); toast(said[said.length - 1]); }
    if (tab) goTab(tab);
    schedulePlan();
  }
  // a reminder started ringing while the app is open: show the pop-up too (the phone plays the sound)
  function onRing(a) {
    if (document.hidden) return;
    showAlarm({ title: a.title, body: a.body, tab: a.test ? null : a.tab, key: (a.keys || [])[0], keys: a.keys, day: a.day, test: !!a.test, silent: true, nid: a.id });
  }
  function dismiss(id) { if (id) RT.stopRing({ id, remove: true }).catch(() => {}); }
  /* ---------- Android back button: close what's open, then go Home, then leave ---------- */
  function onBack() {
    const visible = sel => { const el = document.querySelector(sel); return el && !el.classList.contains('hidden'); };
    if (visible('#alarm')) { closeAlarm(false); return; }
    const cal = document.querySelector('.cal-sheet [data-x]'); if (cal) { cal.click(); return; }
    if (Picker.isOpen()) { Picker.close(); return; }
    if (visible('#modal')) { closeModal(); return; }
    if (visible('#wizard')) { const back = document.querySelector('#wizard [data-action="wiz-back"]'); if (back && wiz.step > 0) back.click(); return; }
    if (currentTab !== 'dashboard') { goTab('dashboard'); return; }
    APP.minimizeApp();
  }

  /* ---------- "your own sound": trimmed copies saved where Android can play them ---------- */
  function wavBase64(samples, rate) {
    const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
    const bytes = new Uint8Array(buf); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  async function clip(audio, secs) {
    const rate = 22050, len = Math.min(audio.duration, secs), ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(len * rate)), rate);
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = audio; src.connect(g).connect(ctx.destination);
    g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(1, Math.min(.08, len / 4));
    g.gain.setValueAtTime(1, Math.max(0, len - 1.5)); g.gain.linearRampToValueAtTime(0, len);   // fade out at the end
    src.start(0);
    const out = await ctx.startRendering();
    return wavBase64(out.getChannelData(0), rate);
  }
  async function setOwnSound(file) {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const audio = await ac.decodeAudioData(await file.arrayBuffer());
    ac.close && ac.close();
    const v = Date.now().toString(36);
    const saved = await RT.saveSound({ data: await clip(audio, 30), name: `own-${v}.wav` });
    const old = S.settings.ring.native;
    S.settings.ring.native = { v, long: saved.uri, short: saved.uri };
    save();
    if (old) for (const u of new Set([old.long, old.short])) if (u) RT.deleteSound({ uri: u }).catch(() => {});
    await applyRing();
  }
  async function removeOwnSound() {
    const old = S.settings.ring.native; S.settings.ring.native = null; save();
    if (old) for (const u of new Set([old.long, old.short])) if (u) await RT.deleteSound({ uri: u }).catch(() => {});
    await applyRing();
  }

  async function applyRing() { if (ready) schedulePlan(); }

  async function test() {
    await RT.addAlarm({ ring: ringSpec(), alarm: { id: 999001, at: Date.now() + 5000, title: '🔔 Test reminder', body: 'This is how your reminders ring, even with the phone locked.', kind: 'other', tab: '', keys: [], day: today(), test: true } });
    toast('Test reminder in 5 seconds. Lock your phone to hear it ring.', null, 5000);
  }

  async function exportBackup(json, name) {
    const res = await FS.writeFile({ path: name, data: json, directory: 'CACHE', encoding: 'utf8' });
    await SH.share({ title: 'Daily Tracker backup', files: [res.uri], dialogTitle: 'Save your backup' });
  }

  async function status() { return RT.status().catch(() => null); }
  const requestPermission = () => LN.requestPermissions();
  const openSettings = which => RT.openSettings({ which }).catch(() => {});

  function setTheme(theme) { if (BARS) BARS.setStyle({ style: theme === 'light' ? 'LIGHT' : 'DARK' }).catch(() => {}); }

  // builds before this one scheduled reminders through the notifications plugin, one channel per ringtone
  async function cleanupOld() {
    try {
      const { notifications = [] } = await LN.getPending();
      if (notifications.length) await LN.cancel({ notifications: notifications.map(n => ({ id: n.id })) });
      const { ids = [] } = await RT.listChannels();
      for (const id of ids) if (id.startsWith('dt_')) await RT.deleteChannel({ id });
    } catch (e) { /* nothing to clean */ }
  }

  async function init() {
    try {
      await RT.addListener('ring', onRing);
      await RT.addListener('actions', () => takeActions());
      await APP.addListener('backButton', onBack);
      // leaving the app right after a change: set the reminders now rather than after the short wait
      await APP.addListener('pause', () => { if (planTimer) { clearTimeout(planTimer); planTimer = 0; plan().catch(() => {}); } });
      await APP.addListener('resume', () => { try { renderAll(); } catch (e) { /* ignore */ } takeActions().finally(schedulePlan); });
      ready = true;
      schedulePlan();
      const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
      const perm = await within(LN.checkPermissions().catch(() => ({})), 3000) || {};
      if (perm.display !== 'granted') await within(LN.requestPermissions().catch(() => {}), 60000);
      await within(cleanupOld(), 5000);
      await takeActions();
      schedulePlan();
      if (typeof renderProfile === 'function') renderProfile();
    } catch (e) {
      console.warn('native init', e);
      toast('Reminders could not be set up: ' + esc(e && e.message ? e.message : String(e)));
    }
  }

  return { on: true, init, plan: schedulePlan, applyRing, test, dismiss, setOwnSound, removeOwnSound, exportBackup, status, requestPermission, openSettings, setTheme };
})();
