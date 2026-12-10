/* =========================================================
   Daily Tracker: Android app integration (Capacitor)
   On the website this does nothing (Native.on === false).
   In the Android app, reminders are handed to Android as scheduled notifications, so they ring
   with your chosen ringtone even when the app is closed or the phone is locked.
   ========================================================= */
const Native = (() => {
  const C = window.Capacitor;
  const on = !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform() && typeof C.registerPlugin === 'function');
  if (!on) return { on: false, init() {}, plan() {}, applyRing() {}, test() {}, dismiss() {}, setTheme() {}, status: async () => null };

  document.documentElement.classList.add('native');
  const LN = C.registerPlugin('LocalNotifications');
  const RT = C.registerPlugin('Ringtone');          // our own plugin: ringtone channels + "your own sound"
  const APP = C.registerPlugin('App');
  const FS = C.registerPlugin('Filesystem');
  const SH = C.registerPlugin('Share');
  const BARS = window.capacitorExports && window.capacitorExports.SystemBars;
  const DAYS = 7, MAX = 300, ICON = { smallIcon: 'ic_stat_dt', iconColor: '#E2F163' };
  let ready = false, planTimer = 0, channel = 'dt_chime_long_v', exactOk = true;

  /* ---------- ringtone channels (Android fixes a channel's sound when it is created) ---------- */
  function channelSpec() {
    const r = S.settings.ring, len = r.keep ? 'long' : 'short', vib = r.vibrate ? 'v' : 'n';
    if (!S.settings.sound) return { id: `dt_silent_${vib}`, name: 'Reminders (no sound)', vibrate: r.vibrate };
    if (r.tone === 'custom' && r.native && r.native[len]) return { id: `dt_own_${r.native.v}_${len}_${vib}`, name: 'Reminders (your own sound)', uri: r.native[len], vibrate: r.vibrate };
    const tone = r.tone === 'custom' ? 'chime' : r.tone;
    const label = (Ring.TONES.find(t => t.id === tone) || {}).name || 'Chime';
    return { id: `dt_${tone}_${len}_${vib}`, name: `Reminders (${label})`, raw: `ring_${tone}_${len}`, vibrate: r.vibrate };
  }
  async function ensureChannel() {
    const spec = channelSpec();
    await RT.createChannel({ ...spec, alarm: true });
    const { ids } = await RT.listChannels();
    for (const id of ids || []) if (id.startsWith('dt_') && id !== spec.id) await RT.deleteChannel({ id });
    channel = spec.id;
  }

  /* ---------- what should ring over the next week ---------- */
  const at = (d, hhmm) => { const [y, m, dd] = d.split('-').map(Number), [h, mi] = String(hhmm).split(':').map(Number); return new Date(y, m - 1, dd, h, mi || 0, 0, 0).getTime(); };
  const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 2000000000) + 1; };
  function upcoming() {
    const now = Date.now() + 20000, out = [], t0 = today(), p = S.profile;
    for (let k = 0; k < DAYS; k++) {
      const d = addDays(t0, k);
      if (S.settings.remMeds) {                                   // one notification per dose time, and a nudge 30 min later
        const byTime = {};
        for (const s of medSlots(d)) if (!s.taken) (byTime[s.tm] = byTime[s.tm] || []).push(s);
        for (const [tm, slots] of Object.entries(byTime)) {
          const names = slots.map(s => s.med.name).join(', '), keys = slots.map(s => s.key), ts = at(d, tm);
          const body = slots.length === 1 ? [slots[0].med.dose, slots[0].med.note].filter(Boolean).join(' · ') : `${slots.length} medicines due`;
          const extra = { tab: 'meds', keys, day: d };
          if (ts > now) out.push({ id: hash(`med|${d}|${tm}`), at: ts, title: `💊 Time for ${names}`, body: body || 'Tap Taken once you have had it.', kind: 'med', extra });
          if (ts + 1800000 > now) out.push({ id: hash(`med2|${d}|${tm}`), at: ts + 1800000, title: `💊 Reminder: ${names}`, body: 'Not marked as taken yet.', kind: 'med', extra });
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
          out.push({ id: hash(`water|${d}|${Math.round(ts / 60000)}`), at: ts, title: '💧 Time to drink water', body: 'Have a glass of water now.', kind: 'water', extra: { tab: 'water', day: d } });
      }
      if (S.settings.remBed && p) {                               // 30 minutes before bedtime
        let ts = at(d, p.bed || '23:00') - 1800000;
        if (t2m(p.bed || '23:00') < t2m(p.wake || '07:00')) ts += 86400000;   // a bedtime after midnight belongs to the evening before
        if (ts > now && !(k === 0 && peek(d).notified.bed)) out.push({ id: hash(`bed|${d}`), at: ts, title: '🌙 Wind down', body: `Bedtime at ${p.bed}. Dim the screens and try the "Before bed" yoga or 4-7-8 breathing.`, kind: 'other', extra: { tab: 'mind' } });
      }
    }
    for (const z of S.settings.snoozed || []) {
      if (z.at < Date.now() - 600000) continue;
      const kind = z.tab === 'meds' ? 'med' : z.tab === 'water' ? 'water' : 'other';
      out.push({ id: hash(`snz|${z.at}|${z.title}`), at: Math.max(z.at, now), title: z.title, body: z.body || '', kind, extra: { tab: z.tab, keys: z.keys || (z.key ? [z.key] : []), day: z.day || today() } });
    }
    return out.sort((a, b) => a.at - b.at).slice(0, MAX);
  }

  async function plan() {
    if (!ready) return;
    const list = upcoming();
    try { exactOk = (await LN.checkExactNotificationSetting()).exact_alarm !== 'denied'; } catch (e) { exactOk = true; }
    const pending = await LN.getPending();
    const old = (pending.notifications || []).map(n => ({ id: n.id }));
    if (old.length) await LN.cancel({ notifications: old });
    if (!list.length) return;
    await LN.schedule({ notifications: list.map(x => ({
      id: x.id, title: x.title, body: x.body, largeBody: x.body,
      schedule: { at: new Date(x.at), allowWhileIdle: true },
      channelId: channel, actionTypeId: x.kind, extra: x.extra, autoCancel: true, foreground: true,
      isExactNotification: exactOk, ...ICON,
    })) });
  }
  function schedulePlan() { clearTimeout(planTimer); planTimer = setTimeout(() => plan().catch(e => console.warn('reminders', e)), 1200); }

  /* ---------- notification buttons and taps ---------- */
  function onAction(ev) {
    const n = ev.notification || {}, x = n.extra || {};
    if (ev.actionId === 'taken') {
      const d = x.day || today();
      for (const k of x.keys || []) day(d).meds[k] = Date.now();
      save(); renderAll(); toast('Marked as taken. 💪');
    } else if (ev.actionId === 'water') {
      addWater(250, today());
    } else if (ev.actionId === 'snooze') {
      S.settings.snoozed.push({ at: Date.now() + 600000, title: n.title, body: n.body, tab: x.tab, keys: x.keys, day: x.day });
      save(); toast('Snoozed for 10 minutes.');
    } else if (x.tab && !x.test) goTab(x.tab);
    schedulePlan();
  }
  // a reminder that fires while the app is open also shows the in-app pop-up (Android plays the ringtone)
  function onReceived(n) {
    const x = n.extra || {};
    showAlarm({ title: n.title, body: n.body, tab: x.test ? null : x.tab, key: (x.keys || [])[0], keys: x.keys, day: x.day, test: !!x.test, silent: true, nid: n.id });
  }
  function dismiss(id) { if (id) LN.removeDeliveredNotifications({ notifications: [{ id, title: '', body: '' }] }).catch(() => {}); }   // also stops its sound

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
    const v = Date.now().toString(36), base = file.name.replace(/\.[^.]+$/, '').replace(/[^\w .()-]+/g, '').slice(0, 40) || 'sound';
    const long = await RT.saveSound({ data: await clip(audio, 30), name: `${base} - Daily Tracker ${v}.wav`, mime: 'audio/wav' });
    const short = await RT.saveSound({ data: await clip(audio, 8), name: `${base} - Daily Tracker short ${v}.wav`, mime: 'audio/wav' });
    const old = S.settings.ring.native;
    S.settings.ring.native = { v, long: long.uri, short: short.uri };
    save();
    if (old) for (const u of [old.long, old.short]) if (u) RT.deleteSound({ uri: u }).catch(() => {});
    await applyRing();
  }
  async function removeOwnSound() {
    const old = S.settings.ring.native; S.settings.ring.native = null; save();
    if (old) for (const u of [old.long, old.short]) if (u) await RT.deleteSound({ uri: u }).catch(() => {});
    await applyRing();
  }

  async function applyRing() { if (!ready) return; try { await ensureChannel(); } catch (e) { console.warn('channel', e); } schedulePlan(); }

  async function test() {
    await ensureChannel();
    await LN.schedule({ notifications: [{ id: 999001, title: '🔔 Test reminder', body: 'This is how your reminders ring, even with the phone locked.', largeBody: 'This is how your reminders ring, even with the phone locked.',
      schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true }, channelId: channel, actionTypeId: 'other', extra: { test: true }, foreground: true, isExactNotification: exactOk, ...ICON }] });
    toast('Test reminder in 5 seconds. Lock your phone to hear it ring.', null, 5000);
  }

  async function exportBackup(json, name) {
    const res = await FS.writeFile({ path: name, data: json, directory: 'CACHE', encoding: 'utf8' });
    await SH.share({ title: 'Daily Tracker backup', files: [res.uri], dialogTitle: 'Save your backup' });
  }

  async function status() {
    const p = await LN.checkPermissions().catch(() => ({}));
    let exact = 'granted'; try { exact = (await LN.checkExactNotificationSetting()).exact_alarm; } catch (e) { /* older Android: always exact */ }
    return { display: p.display, exact };
  }
  const requestPermission = () => LN.requestPermissions();
  const openExactSettings = () => LN.changeExactNotificationSetting();

  function setTheme(theme) { if (BARS) BARS.setStyle({ style: theme === 'light' ? 'LIGHT' : 'DARK' }).catch(() => {}); }

  async function init() {
    try {
      await LN.registerActionTypes({ types: [
        { id: 'med', actions: [{ id: 'taken', title: 'Taken' }, { id: 'snooze', title: 'Snooze 10 min' }] },
        { id: 'water', actions: [{ id: 'water', title: 'Log 250 ml' }, { id: 'snooze', title: 'Snooze 10 min' }] },
        { id: 'other', actions: [{ id: 'snooze', title: 'Snooze 10 min' }] },
      ] });
      await LN.addListener('localNotificationActionPerformed', onAction);
      await LN.addListener('localNotificationReceived', onReceived);
      await APP.addListener('backButton', onBack);
      await APP.addListener('resume', () => { try { renderAll(); } catch (e) { /* ignore */ } schedulePlan(); });
      const perm = await LN.checkPermissions();
      if (perm.display !== 'granted') await LN.requestPermissions();
      await ensureChannel();
      ready = true;
      schedulePlan();
      if (typeof renderProfile === 'function') renderProfile();
    } catch (e) {
      console.warn('native init', e);
      toast('Reminders could not be set up: ' + esc(e && e.message ? e.message : String(e)));
    }
  }

  return { on: true, init, plan: schedulePlan, applyRing, test, dismiss, setOwnSound, removeOwnSound, exportBackup, status, requestPermission, openExactSettings, setTheme };
})();
