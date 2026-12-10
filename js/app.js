/* =========================================================
   Daily Tracker — app logic (vanilla JS, no build step)
   Data lives in localStorage under KEY.
   ========================================================= */
'use strict';

/* ---------------- utilities ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const dstr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => dstr(new Date());
const pdate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = pdate(s); d.setDate(d.getDate() + n); return dstr(d); };
const daysBetween = (a, b) => Math.round((pdate(b) - pdate(a)) / 86400000);
const r0 = n => Math.round(n || 0);
const r1 = n => Math.round((n || 0) * 10) / 10;
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const hm = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const t2m = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const m2t = m => `${pad(Math.floor(((m % 1440) + 1440) % 1440 / 60))}:${pad(((m % 60) + 60) % 60)}`;
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const fmtClock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`; };
const fmtMS = s => `${Math.floor(Math.max(0, s) / 60)}:${pad(Math.max(0, s) % 60)}`;
const fmtHrs = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${pad(m % 60)}m`; };
const fmtQ = q => (Math.round(q * 100) / 100).toString();
const sum = (arr, f = x => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = s => { const d = pdate(s); return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`; };

/* ---------------- storage ---------------- */
const KEY = 'dailyTracker.v1';
const newDay = () => ({ food: [], workouts: [], water: [], steps: 0, meds: {}, sleep: null, moods: [], mindful: [], weight: null, notified: {} });
const DEFAULT = () => ({
  profile: null,
  days: {},
  meds: [],
  sugar: { start: today(), slips: {} },
  customFoods: [],
  customWorkouts: [],
  chat: [],
  timers: { sleep: null, workout: null },
  settings: {
    theme: 'dark',
    remWater: false, remWaterEvery: 60, remMeds: true, remBed: false, sound: true, aiFood: false, lastWaterRem: 0,
    clock: (() => { try { return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 ? '12' : '24'; } catch (e) { return '24'; } })(),
    ring: { tone: 'chime', volume: 80, keep: true, vibrate: true, file: '', fileDur: 0 }, snoozed: [],
    ai: { provider: 'none', key: '', model: '', base: '' },
  },
});
function deepMerge(base, over) {
  for (const k in over) {
    const o = over[k], b = base[k];
    if (o && typeof o === 'object' && !Array.isArray(o) && b && typeof b === 'object' && !Array.isArray(b)) base[k] = deepMerge(b, o);
    else base[k] = o;
  }
  return base;
}
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return deepMerge(DEFAULT(), JSON.parse(raw)); }
  catch (e) { console.warn('load failed', e); }
  return DEFAULT();
}
let S = load();
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save — browser storage may be full.'); } if (Native.on) Native.plan(); }
/* ---------------- 12- or 24-hour clock ----------------
   Times are always stored as 24-hour "HH:MM"; only what you see follows your choice. */
const clockIs12 = () => S.settings.clock === '12';
function fmtT(t) {
  if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return t || '';
  if (!clockIs12()) return t;
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}
const hmShow = ts => fmtT(hm(ts));
// time fields show the time your way; the 24-hour value they hold is in data-t
const tval = el => el.dataset.t || el.value;
function tset(el, v) { el.dataset.t = v; el.value = fmtT(v); }
function refreshTimeInputs() { $$('input[data-pick="time"]').forEach(el => { const v = tval(el); if (v) tset(el, v); }); }
function setClockFmt(f) { if (f !== '12' && f !== '24') return; S.settings.clock = f; save(); renderAll(); }

let view = today();
function day(d = view) { if (!S.days[d]) S.days[d] = newDay(); const x = S.days[d]; for (const [k, v] of Object.entries(newDay())) if (x[k] === undefined) x[k] = v; return x; }
function peek(d = view) { return S.days[d] ? day(d) : newDay(); }

/* ---------------- calculations ---------------- */
const PACE = { deficit: { mild: -250, moderate: -500, fast: -750 }, gain: { mild: 200, moderate: 300, fast: 450 }, maintain: { mild: 0, moderate: 0, fast: 0 } };
const STEP_BASE = { '1.2': 4000, '1.375': 7000, '1.55': 10000, '1.725': 13000 };
function bmr(p) { const b = 10 * p.weight + 6.25 * p.height - 5 * p.age; return b + (p.gender === 'male' ? 5 : p.gender === 'female' ? -161 : -78); }
function exKcal(w, kg) {
  const ex = exById(w.type);
  const met = (w.met || (ex ? ex.met : 4)) * (INTENSITY[w.intensity] || 1);
  return Math.max(0, (met - 1) * 3.5 * kg / 200 * w.min); // net of resting burn (already in maintenance)
}
function stepsKcal(t) {
  if (!S.profile || !t.steps) return 0;
  const base = STEP_BASE[String(S.profile.activity)] ?? 5000;
  return Math.max(0, t.steps - base) * 0.0005 * S.profile.weight;
}
function burnOf(t) { return sum(t.workouts, w => w.kcal) + stepsKcal(t); }
function totals(t) {
  const o = { kcal: 0, p: 0, c: 0, f: 0, sugary: 0, meals: {} };
  for (const x of t.food) { o.kcal += x.kcal; o.p += x.p; o.c += x.c; o.f += x.f; if (x.sugary) o.sugary++; o.meals[x.meal] = (o.meals[x.meal] || 0) + x.kcal; }
  return o;
}
function targets(d = view) {
  const p = S.profile; if (!p) return null;
  const t = peek(d);
  const B = bmr(p), base = B * Number(p.activity), ex = burnOf(t);
  const adj = (PACE[p.goal] || PACE.maintain)[p.pace || 'moderate'];
  const floor = p.gender === 'male' ? 1500 : p.gender === 'female' ? 1200 : 1350;
  let goalBase = base + adj, floored = false;
  if (p.goal === 'deficit' && goalBase < floor) { goalBase = floor; floored = true; }
  const budget = goalBase + ex, maint = base + ex;
  const protein = p.weight * (p.goal === 'maintain' ? 1.2 : 1.8);
  const fat = budget * 0.27 / 9;
  const carbs = Math.max(0, (budget - protein * 4 - fat * 9) / 4);
  const exMin = sum(t.workouts, w => w.min);
  const water = Math.round((p.weight * 35 + exMin * 10) / 250) * 250;
  return { bmr: B, base, ex, maint, adj, budget, goalBase, floored, protein, fat, carbs, water, exMin, sleep: Number(p.sleepGoal) || 8 };
}
const waterOf = t => sum(t.water, w => w.ml);

/* ---------------- sugar streak ---------------- */
function sugarSince() {
  const slips = Object.keys(S.sugar.slips).filter(d => d <= today()).sort();
  const last = slips[slips.length - 1];
  let since = S.sugar.start;
  if (last && addDays(last, 1) > since) since = addDays(last, 1);
  return since;
}
const sugarStreak = () => Math.max(0, daysBetween(sugarSince(), today()));
function sugarBest() {
  let run = 0, best = 0, d = S.sugar.start; const end = today();
  let guard = 0;
  while (d < end && guard++ < 5000) { if (S.sugar.slips[d]) run = 0; else run++; best = Math.max(best, run); d = addDays(d, 1); }
  return best;
}
function recheckAutoSlip(d) {
  const t = peek(d);
  if (S.sugar.slips[d] === 'auto' && !t.food.some(f => f.sugary)) delete S.sugar.slips[d];
}

/* ---------------- food parser ---------------- */
const WATER_ROW = ['Water', 'water|paani|pani|plain water', 'glass', 250, 0, 0, 0, 0, 'w'];
const FILLER = new Set('i im i\'m had have has ate eat eaten drank drink took take for breakfast lunch dinner snack snacks brunch supper of some the my today morning evening night tonight also little bit just only approx approximately about around like after before post pre workout gym then at in on me we was were or is it ate a an big small large medium full homemade home made extra fresh hot cold some'.split(' '));
const SEP_SRC = '[,;\\n+&]|\\band\\b|\\bplus\\b|\\bwith\\b|\\bthen\\b|\\balso\\b|\\.(?!\\d)';
let FOODS = [], ALIASES = [];
function buildFoodIndex() {
  const custom = S.customFoods.map(c => [c.name, c.name.toLowerCase(), c.unit, c.g, c.k, c.p, c.c, c.f, c.sugary ? 's' : '', {}, true]);
  FOODS = [...custom, WATER_ROW, ...FOOD_ROWS].map(r => ({
    name: r[0], aliases: r[1].split('|').map(s => s.trim().toLowerCase()).filter(Boolean),
    unit: r[2], g: r[3], k: r[4], p: r[5], c: r[6], f: r[7], sugary: (r[8] || '').includes('s'), water: (r[8] || '').includes('w'), alt: r[9] || {}, custom: !!r[10],
  }));
  ALIASES = [];
  for (const f of FOODS) {
    const set = new Set([...f.aliases, f.name.toLowerCase()]);
    for (const a of set) ALIASES.push({ a, f, re: new RegExp('(^|[^a-z0-9])(' + escRe(a) + ')(?:e?s)?(?=[^a-z0-9]|$)', 'g') });
  }
  ALIASES.sort((x, y) => y.a.length - x.a.length); // stable: custom foods win ties
}
const singular = w => w.endsWith('sses') ? w.slice(0, -2) : (w.endsWith('s') && !w.endsWith('ss') && w.length > 2 ? w.slice(0, -1) : w);
const NO_PLURAL = new Set(['g', 'ml', 'tsp', 'tbsp', 'kg', 'l', 'oz']);
const plural = (u, q) => (q > 1 && !NO_PLURAL.has(u)) ? (u.endsWith('s') || u.endsWith('sh') || u.endsWith('ch') ? u + 'es' : u + 's') : u;
const isUnitGeneric = w => Object.prototype.hasOwnProperty.call(UNIT_GRAMS, w) || SERVING_WORDS.includes(w);
const isUnitFor = (w, f) => isUnitGeneric(w) || (f && (f.alt[singular(w)] != null || singular(w) === f.unit || w === f.unit));

function readQty(seg) {
  const toks = seg.trim().split(/\s+/).filter(Boolean);
  const nums = []; let unit = null, hasA = false, size = 1;
  for (const t of toks) {
    if (/^\d+(\.\d+)?$/.test(t)) nums.push(Number(t));
    else if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, t)) { if (t === 'a' || t === 'an') hasA = true; else nums.push(NUMBER_WORDS[t]); }
    else if (isUnitGeneric(t) || isUnitGeneric(singular(t))) unit = t;
    else if (t === 'large' || t === 'big') size = 1.3;
    else if (t === 'small') size = 0.7;
  }
  let qty = null;
  if (nums.length === 1) qty = nums[0];
  else if (nums.length > 1) { const half = nums.includes(0.5), ints = nums.filter(n => n !== 0.5); qty = (half && ints.length) ? ints[ints.length - 1] + 0.5 : nums[nums.length - 1]; }
  else if (hasA) qty = 1;
  return { qty, unit, size };
}
const MASS_UNITS = new Set(['g', 'gm', 'gms', 'gram', 'grams', 'kg', 'ml', 'l', 'litre', 'liter', 'oz']);
function servingsFor(f, qty, unit) {
  const q = qty == null ? 1 : qty;
  if (unit && MASS_UNITS.has(unit)) { const grams = q * UNIT_GRAMS[unit]; return { sv: grams / f.g, txt: `${fmtQ(q)} ${unit}` }; }
  if (!unit) {
    if (f.unit === 'g' && q >= 10) return { sv: q / f.g, txt: `${fmtQ(q)} g` };
    return { sv: q, txt: `${fmtQ(q)} ${plural(f.unit, q)}` };
  }
  const su = singular(unit);
  if (su === f.unit || unit === f.unit) return { sv: q, txt: `${fmtQ(q)} ${plural(f.unit, q)}` };
  if (f.alt[su] != null) return { sv: q * f.alt[su], txt: `${fmtQ(q)} ${plural(su, q)}` };
  if (SERVING_WORDS.includes(unit) || SERVING_WORDS.includes(su)) return { sv: q, txt: `${fmtQ(q)} ${plural(f.unit, q)}` };
  const gpu = UNIT_GRAMS[unit] ?? UNIT_GRAMS[su];
  if (gpu != null) return { sv: q * gpu / f.g, txt: `${fmtQ(q)} ${unit}` };
  return { sv: q, txt: `${fmtQ(q)} ${plural(f.unit, q)}` };
}
function makeDbItem(f, qty, unit, size = 1) {
  const { sv, txt } = servingsFor(f, qty, unit);
  const m = sv * size;
  return { kind: 'db', food: f, qty: qty == null ? 1 : qty, unit, size, name: f.name, txt: size !== 1 ? `${txt} (${size > 1 ? 'large' : 'small'})` : txt,
    kcal: f.k * m, p: f.p * m, c: f.c * m, f: f.f * m, sugary: f.sugary, water: f.water ? r0(f.g * m) : 0 };
}
function parseFoodText(raw) {
  let text = ' ' + raw.toLowerCase()
    .replace(/½/g, ' 0.5 ').replace(/¼/g, ' 0.25 ').replace(/¾/g, ' 0.75 ')
    .replace(/(\d+)\s*\/\s*(\d+)/g, (m, a, b) => ' ' + (Number(a) / Number(b)) + ' ')
    .replace(/(\d)\s*[x×]\b/g, '$1 ')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/[“”"()]/g, ' ')
    .replace(/[ \t]+/g, ' ') + ' ';
  const mask = new Array(text.length).fill(false);
  const matches = [];
  for (const { re, f } of ALIASES) {
    re.lastIndex = 0; let m;
    while ((m = re.exec(text))) {
      const s = m.index + m[1].length, e = m.index + m[0].length;
      let free = true; for (let i = s; i < e; i++) if (mask[i]) { free = false; break; }
      if (free) { for (let i = s; i < e; i++) mask[i] = true; matches.push({ s, e, f }); }
    }
  }
  matches.sort((a, b) => a.s - b.s);
  const sepRe = new RegExp(SEP_SRC);
  const items = [];
  let cursor = 0;
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const preFull = text.slice(cursor, m.s);
    const parts = preFull.split(sepRe); const pre = parts[parts.length - 1] || '';
    const nextS = i + 1 < matches.length ? matches[i + 1].s : text.length;
    const suf = text.slice(m.e, nextS);
    let consumed = m.e;
    // negations: "no sugar", "without sugar", "sugar free"
    if (/\b(no|without|zero|less|skip|skipped|avoid|avoided)\s*$/.test(pre) || /^\s*-?\s*free\b/.test(suf)) { cursor = m.e; continue; }
    let { qty, unit, size } = readQty(pre);
    if (qty == null && (i + 1 >= matches.length || sepRe.test(suf))) {
      const sm = suf.match(/^\s*[-:]?\s*(\d+(?:\.\d+)?)\s*([a-z]+)?/);
      if (sm) {
        const w = sm[2];
        const unitOk = w && isUnitFor(w, m.f);
        const restStart = sm[0].length - (w && !unitOk ? w.length : 0);
        const rest = suf.slice(restStart);
        if (unitOk || /^\s*(?:[,;\n+&.]|and\b|with\b|$)/.test(rest)) { qty = Number(sm[1]); unit = unitOk ? w : unit; consumed = m.e + restStart; }
      }
    } else if (!unit) {
      const um = suf.match(/^\s*([a-z]+)/);
      if (um && isUnitFor(um[1], m.f)) { unit = um[1]; consumed = m.e + um[0].length; }
    }
    cursor = consumed;
    items.push(makeDbItem(m.f, qty, unit, size));
  }
  // anything left over that didn't match a food
  const unknown = [];
  const sepG = new RegExp(SEP_SRC, 'g');
  const bounds = []; let pos = 0, sm2;
  while ((sm2 = sepG.exec(text))) { bounds.push([pos, sm2.index]); pos = sm2.index + sm2[0].length; if (sm2[0].length === 0) sepG.lastIndex++; }
  bounds.push([pos, text.length]);
  for (const [a, b] of bounds) {
    let covered = false; for (let i = a; i < b; i++) if (mask[i]) { covered = true; break; }
    if (covered) continue;
    const chunk = text.slice(a, b).trim();
    const words = chunk.split(/\s+/).filter(w => w && !FILLER.has(w) && !Object.prototype.hasOwnProperty.call(NUMBER_WORDS, w) && !/^\d/.test(w) && !isUnitGeneric(w) && !isUnitGeneric(singular(w)));
    if (words.join('').length >= 3) unknown.push(chunk);
  }
  return { items, unknown };
}

/* ---------------- AI ---------------- */
const PROVIDERS = {
  gemini: { model: 'gemini-flash-latest', keyNeeded: true },
  groq: { base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', keyNeeded: true },
  openrouter: { base: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct:free', keyNeeded: true },
  ollama: { base: 'http://localhost:11434/v1', model: 'llama3.2', keyNeeded: false },
  custom: { base: '', model: '', keyNeeded: false },
};
function aiReady() {
  const a = S.settings.ai; const P = PROVIDERS[a.provider];
  if (!P) return false;
  if (P.keyNeeded && !a.key) return false;
  if (a.provider === 'custom' && !a.base) return false;
  return true;
}
async function aiCall(messages, system, json = false) {
  const a = S.settings.ai, P = PROVIDERS[a.provider];
  if (a.provider === 'gemini') {
    const model = (a.model || P.model).replace(/^models\//, '');
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': a.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: Object.assign({ temperature: json ? 0.2 : 0.7 }, json ? { responseMimeType: 'application/json' } : {}),
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error?.message || `HTTP ${res.status}`);
    const out = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    if (!out) throw new Error('Empty reply from Gemini');
    return out;
  }
  const base = (a.base || P.base).replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json' };
  if (a.key) headers.Authorization = 'Bearer ' + a.key;
  if (a.provider === 'openrouter') { if (location.protocol.startsWith('http')) headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'Daily Tracker'; }
  const res = await fetch(base + '/chat/completions', {
    method: 'POST', headers,
    body: JSON.stringify({ model: a.model || P.model, messages: [{ role: 'system', content: system }, ...messages], temperature: json ? 0.2 : 0.7 }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error?.message || `HTTP ${res.status}`);
  const out = j.choices?.[0]?.message?.content;
  if (!out) throw new Error('Empty reply');
  return out;
}
async function aiListModels() {
  const a = S.settings.ai, P = PROVIDERS[a.provider];
  if (a.provider === 'gemini') {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': a.key } });
    const j = await res.json(); if (!res.ok) throw new Error(j.error?.message || res.status);
    return (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
  }
  const base = (a.base || P.base).replace(/\/+$/, '');
  const res = await fetch(base + '/models', { headers: a.key ? { Authorization: 'Bearer ' + a.key } : {} });
  const j = await res.json(); if (!res.ok) throw new Error(j.error?.message || res.status);
  let ids = (j.data || []).map(m => m.id);
  if (a.provider === 'openrouter') ids = ids.filter(id => id.endsWith(':free')).concat(ids.filter(id => !id.endsWith(':free')));
  return ids;
}
async function aiParseFood(text) {
  const sys = `You are a nutrition estimator for Indian and international home-style foods. The user describes what they ate. Return ONLY a JSON array, no prose. Each element: {"name": string, "portion": string (e.g. "2 pieces", "1 bowl (150 g)"), "kcal": number, "protein": number, "carbs": number, "fat": number, "sugary": boolean (true only for sweets, desserts, sugary drinks, added-sugar items; false for fruit), "water_ml": number (only if the item is plain drinking water, else 0)}. Use realistic Indian portion sizes when unspecified. Ignore items preceded by "no"/"without".`;
  const out = await aiCall([{ role: 'user', content: text }], sys, true);
  const s = out.indexOf('['), e = out.lastIndexOf(']');
  if (s < 0 || e < s) throw new Error('AI did not return a list');
  const arr = JSON.parse(out.slice(s, e + 1));
  return {
    items: arr.filter(x => x && x.name).map(x => ({
      kind: 'ai', name: String(x.name), txt: String(x.portion || '1 serving'), mult: 1,
      base: { kcal: +x.kcal || 0, p: +x.protein || 0, c: +x.carbs || 0, f: +x.fat || 0 },
      kcal: +x.kcal || 0, p: +x.protein || 0, c: +x.carbs || 0, f: +x.fat || 0, sugary: !!x.sugary, water: +x.water_ml || 0,
    })),
    unknown: [],
  };
}

/* ---------------- UI helpers ---------------- */
function toast(html, action = null, ms = 4000) {
  const box = $('#toasts'); while (box.children.length >= 2) box.firstChild.remove();
  const el = document.createElement('div'); el.className = 'toast'; el.style.setProperty('--dur', ms + 'ms');
  el.innerHTML = `<div style="flex:1">${html}</div>`;
  const kill = () => { if (!el.isConnected || el.classList.contains('out')) return; el.classList.add('out'); setTimeout(() => el.remove(), 300); };
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = e => { e.stopPropagation(); action.fn(); kill(); }; el.appendChild(b); }
  // swipe left or right to clear it; a tap clears it too
  let x0 = null, dx = 0, moved = false, timer = setTimeout(kill, ms);
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    x0 = e.clientX; dx = 0; moved = false; clearTimeout(timer); el.setPointerCapture && el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    if (x0 == null) return;
    dx = e.clientX - x0; if (Math.abs(dx) > 6) { moved = true; el.classList.add('dragging'); }
    el.style.transform = `translateX(${dx}px)`; el.style.opacity = String(Math.max(0, 1 - Math.abs(dx) / 260));
  });
  const release = () => {
    if (x0 == null) return; x0 = null; el.classList.remove('dragging');
    if (Math.abs(dx) > 70) {
      el.classList.add('swiped'); el.style.transform = `translateX(${dx > 0 ? 110 : -110}%)`; el.style.opacity = '0';
      setTimeout(() => el.remove(), 230);
    } else {
      el.style.transform = ''; el.style.opacity = '';
      timer = setTimeout(kill, Math.max(1500, ms / 2));        // let it be read, then go as usual
    }
  };
  el.addEventListener('pointerup', release); el.addEventListener('pointercancel', release);
  el.addEventListener('click', e => { if (moved) { e.stopPropagation(); moved = false; return; } kill(); });
  box.appendChild(el);
}
function showModal(html) { $('#modalBox').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); $('#modalBox').innerHTML = ''; }
function confirmBox(text, yesLabel, onYes) {
  showModal(`<p>${text}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-action="modal-close">Cancel</button><button class="btn danger" id="cfYes">${esc(yesLabel)}</button></div>`);
  $('#cfYes').onclick = () => { closeModal(); onYes(); };
}
let actx = null;
function tone(freq, start, dur, vol = 0.25, type = 'sine') {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    const t = actx.currentTime + start;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.05);
  } catch (e) { /* audio not available */ }
}
const beep = () => { tone(660, 0, 0.25); tone(880, 0.3, 0.3); };
const bell = () => { tone(528, 0, 3, 0.3); tone(1056, 0, 2, 0.08); tone(792, 0.02, 2.5, 0.06); };
const chime = () => tone(784, 0, 0.6, 0.2);
let swReg = null;
function notify(title, body, tab, extra = {}) {
  const visible = document.visibilityState === 'visible';
  if (S.settings.sound || extra.test) showAlarm({ title, body, tab, ...extra });
  else toast(`<b>${esc(title)}</b><br>${esc(body)}`, tab ? { label: 'Open', fn: () => goTab(tab) } : null, 12000);
  // a system notification when the app isn't on screen (or when there's no ringing pop-up)
  if ((!visible || !S.settings.sound) && !extra.test && 'Notification' in window && Notification.permission === 'granted') {
    try {
      if (swReg) swReg.showNotification(title, { body, icon: 'icons/icon-192.png', tag: title });
      else { const n = new Notification(title, { body, icon: 'icons/icon-192.png', tag: title }); n.onclick = () => { window.focus(); if (tab) goTab(tab); }; }
    } catch (e) { /* ignore */ }
  }
}

/* ---------- ringing reminder pop-up ---------- */
let alarms = [];                                    // reminders waiting for an answer, newest last
const ALARM_IC = { meds: 'pill', water: 'droplet', mind: 'moon' };
function startRing() {
  const r = S.settings.ring;
  const tone = r.tone === 'custom' && !r.file ? 'chime' : r.tone;
  $('#alarm').classList.add('ringing'); $('#alarmTap').classList.add('hidden');
  Ring.play({ tone, volume: r.volume / 100, keep: r.keep, vibrate: r.vibrate, onStop: () => $('#alarm').classList.remove('ringing') })
    .then(ok => { if (!ok && !$('#alarm').classList.contains('hidden')) $('#alarmTap').classList.remove('hidden'); });   // the browser blocked sound until a tap
}
function showAlarm(a) {
  a.title = a.title.replace(/^\p{Extended_Pictographic}️?\s*/u, '');
  alarms = alarms.filter(x => x.title !== a.title); alarms.push(a);
  renderAlarm();
  const el = $('#alarm');
  if (el.classList.contains('hidden')) { el.classList.remove('hidden', 'out'); document.body.classList.add('alarm-open'); }
  if (a.silent) $('#alarm').classList.add('ringing'); else startRing();
}
function renderAlarm() {
  const a = alarms[alarms.length - 1]; if (!a) return;
  $('#alarmIc').innerHTML = icon(a.test ? 'bell-ring' : ALARM_IC[a.tab] || 'bell-ring');
  $('#alarm').dataset.kind = a.test ? 'test' : a.tab || 'other';
  $('#alarmTitle').textContent = a.title; $('#alarmBody').textContent = a.body || '';
  $('#alarmMore').textContent = alarms.length > 1 ? `+ ${alarms.length - 1} more reminder${alarms.length > 2 ? 's' : ''}` : '';
  const main = a.tab === 'meds' && a.key ? `<button class="btn primary" data-action="alarm-taken">${icon('check')} Mark as taken</button>`
    : a.tab === 'water' ? `<button class="btn primary" data-action="alarm-water">${icon('glass-water')} Log 250 ml</button>`
    : `<button class="btn primary" data-action="alarm-stop">${icon('check')} Got it</button>`;
  $('#alarmActs').innerHTML = `${main}<div class="alarm-row">${a.test ? '' : `<button class="btn" data-action="alarm-snooze">${icon('alarm-clock')} Snooze 10 min</button>`}
    ${main.includes('alarm-stop') ? '' : `<button class="btn" data-action="alarm-stop">${icon('bell-off')} Dismiss</button>`}</div>`;
}
function closeAlarm(nextRing) {
  const gone = alarms.pop(); if (gone && gone.nid) Native.dismiss(gone.nid);
  if (alarms.length) { renderAlarm(); if (nextRing && !Ring.isRinging()) startRing(); return; }
  Ring.stop();
  const el = $('#alarm'); el.classList.add('out'); document.body.classList.remove('alarm-open');
  setTimeout(() => { if (!alarms.length) el.classList.add('hidden'); el.classList.remove('out', 'ringing'); }, 260);
}
function md(s) { // tiny markdown for coach replies
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[-*] /gm, '• ').replace(/^#{1,4} (.+)$/gm, '<b>$1</b>');
}

/* ---------------- charts ---------------- */
function niceMax(v) { if (v <= 0) return 4; const raw = v / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p * 4; }
function chart(labels, series = [], lines = [], o = {}) {
  const elW = o.el ? (document.getElementById(o.el)?.clientWidth || 0) : 0;
  const W = o.w || (elW > 200 ? Math.min(elW, 1400) : 520), H = o.h || 180, L = 38, B = 22, T = 10, R = 8;
  const vals = [...series.flatMap(s => s.values), ...lines.flatMap(l => Array.isArray(l.values) ? l.values : [l.values])].filter(v => v != null && !isNaN(v));
  const min = o.min ?? 0;
  const max = o.max ?? niceMax(Math.max(min + 1, ...vals) * 1.05);
  const n = labels.length, cw = (W - L - R) / n;
  const y = v => T + (H - T - B) * (1 - (v - min) / (max - min || 1));
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const v = min + (max - min) * i / 4, yy = y(v);
    g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" style="stroke:var(--line)" stroke-width="1"/><text x="${L - 6}" y="${yy + 3}" text-anchor="end">${v >= 1000 ? r1(v / 1000) + 'k' : r1(v)}</text>`;
  }
  const bw = Math.min(26, cw * 0.7 / Math.max(1, series.length));
  series.forEach((s, si) => s.values.forEach((v, i) => {
    if (v == null || isNaN(v)) return;
    const x = L + i * cw + (cw - bw * series.length) / 2 + si * bw;
    const yy = y(Math.max(min, v));
    g += `<rect x="${x + 1}" y="${yy}" width="${bw - 2}" height="${Math.max(0, H - B - yy)}" rx="3" style="fill:${s.color};--i:${i}"><title>${labels[i]}: ${r1(v)}</title></rect>`;
  }));
  for (const l of lines) {
    if (Array.isArray(l.values)) {
      let path = '', pen = false;
      l.values.forEach((v, i) => {
        const x = L + i * cw + cw / 2;
        if (v == null || isNaN(v)) { pen = false; return; }
        path += `${pen ? 'L' : 'M'}${x},${y(v)} `; pen = true;
        if (l.dots) g += `<circle cx="${x}" cy="${y(v)}" r="3.5" style="fill:${l.color};--i:${i}"><title>${labels[i]}: ${r1(v)}</title></circle>`;
      });
      g += `<path d="${path}" fill="none" style="stroke:${l.color}" stroke-width="2" ${l.dash ? 'stroke-dasharray="5 4"' : 'class="draw" pathLength="1"'}/>`;
    } else if (l.values != null) {
      g += `<line x1="${L}" x2="${W - R}" y1="${y(l.values)}" y2="${y(l.values)}" style="stroke:${l.color}" stroke-width="2" ${l.dash ? 'stroke-dasharray="5 4"' : ''}/>`;
    }
  }
  labels.forEach((lb, i) => { g += `<text x="${L + i * cw + cw / 2}" y="${H - 6}" text-anchor="middle">${esc(lb)}</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" role="img">${g}</svg>`;
}
function lastNDays(n, end = view) { const a = []; for (let i = n - 1; i >= 0; i--) a.push(addDays(end, -i)); return a; }
const dayLabel = d => DOW[pdate(d).getDay()].slice(0, 2) + ' ' + pdate(d).getDate();

/* ---------------- analysis & suggestions ---------------- */
function weekBalance(end = view) {
  const rows = [];
  for (const d of lastNDays(7, end)) {
    const t = peek(d); if (!t.food.length) continue;
    const T = targets(d); rows.push({ d, eaten: totals(t).kcal, maint: T.maint, bal: totals(t).kcal - T.maint });
  }
  return rows;
}
function analyze(d = view) {
  const T = targets(d); const t = peek(d); const tot = totals(t); const p = S.profile;
  const isToday = d === today(); const h = new Date().getHours();
  const inProgress = isToday && h < 21;
  const eaten = tot.kcal, bal = eaten - T.maint, left = T.budget - eaten;
  let cls = 'info', verdict = '';
  if (!t.food.length) {
    verdict = `No food logged ${isToday ? 'yet today' : 'for this day'}. Your target is ${r0(T.budget)} kcal (maintenance ≈ ${r0(T.maint)}).`;
  } else if (p.goal === 'deficit') {
    if (bal > 0) { cls = 'bad'; verdict = `Surplus of +${r0(bal)} kcal: you've eaten more than you burn today.`; }
    else if (left < 0) { cls = 'warn'; verdict = `Still in a ${r0(-bal)} kcal deficit, but ${r0(-left)} kcal over your target.`; }
    else if (!inProgress && eaten < Math.max(T.goalBase - 500, p.gender === 'male' ? 1500 : 1200)) { cls = 'warn'; verdict = `Deficit of ${r0(-bal)} kcal, which is very large. Eating this little can cost muscle and energy.`; }
    else { cls = 'good'; verdict = `✔ ${inProgress ? "So far you're" : "You're"} in a deficit of ${r0(-bal)} kcal. ${inProgress ? `${r0(left)} kcal left in your budget.` : 'Right on plan.'}`; }
  } else if (p.goal === 'gain') {
    if (left <= 150 && bal > 0) { cls = 'good'; verdict = `✔ Surplus of +${r0(bal)} kcal: good for muscle gain.`; }
    else if (bal < 0) { cls = inProgress ? 'info' : 'bad'; verdict = `${inProgress ? 'So far: ' : ''}deficit of ${r0(-bal)} kcal. Eat about ${r0(left)} kcal more to reach your surplus target.`; }
    else { cls = inProgress ? 'info' : 'warn'; verdict = `Slight surplus (+${r0(bal)} kcal). Target is +${r0(T.adj)}; ${r0(left)} kcal to go.`; }
  } else {
    if (Math.abs(bal) <= 200) { cls = 'good'; verdict = `✔ Balanced: within ${r0(Math.abs(bal))} kcal of maintenance.`; }
    else if (bal < 0) { cls = inProgress ? 'info' : 'warn'; verdict = `${inProgress ? 'So far ' : ''}${r0(-bal)} kcal below maintenance. ${inProgress ? `${r0(left)} kcal left.` : ''}`; }
    else { cls = 'warn'; verdict = `${r0(bal)} kcal above maintenance.`; }
  }
  const rows = [
    ['BMR (energy at complete rest)', `${r0(T.bmr)} kcal`],
    ['+ Daily activity', `${r0(T.base - T.bmr)} kcal`],
    ['+ Workouts & extra steps', `${r0(T.ex)} kcal`],
    ['= Maintenance today', `${r0(T.maint)} kcal`],
    [`Target for your goal (${p.goal === 'deficit' ? 'deficit' : p.goal === 'gain' ? 'surplus' : 'maintain'})`, `${r0(T.budget)} kcal`],
    ['Eaten', `${r0(eaten)} kcal`],
    ['Balance vs maintenance', `${bal > 0 ? '+' : ''}${r0(bal)} kcal`],
  ];
  const bullets = [];
  const wk = weekBalance(d);
  if (wk.length >= 2) {
    const avg = sum(wk, r => r.bal) / wk.length; const perWeek = avg * 7 / 7700;
    bullets.push(`7-day average: <b>${avg > 0 ? '+' : ''}${r0(avg)} kcal/day</b> over ${wk.length} logged days, which works out to about <b>${Math.abs(r1(perWeek))} kg/week ${perWeek < 0 ? 'loss' : 'gain'}</b> if it continues.`);
  }
  if (t.food.length) {
    const meals = ['Breakfast', 'Lunch', 'Snacks', 'Dinner'].filter(m => tot.meals[m]).map(m => `${m} ${r0(tot.meals[m])}`);
    bullets.push(`By meal: ${meals.join(' · ')} kcal.`);
    const top = [...t.food].sort((a, b) => b.kcal - a.kcal).slice(0, 3);
    bullets.push(`Biggest items: ${top.map(x => `${esc(x.name)} (${r0(x.kcal)})`).join(', ')}.`);
    const pp = tot.p / T.protein;
    bullets.push(`Protein ${r0(tot.p)} / ${r0(T.protein)} g ${pp >= 0.9 ? '✔' : `: ${r0(T.protein - tot.p)} g to go (paneer, dal, eggs, curd, chicken, soya)`}.`);
    if (tot.sugary) bullets.push(`<span style="color:var(--bad)">${tot.sugary} sugary item${tot.sugary > 1 ? 's' : ''} today, so your no-sugar streak resets.</span>`);
  }
  if (T.floored) bullets.push(`Your target is held at a safe minimum of ${r0(T.goalBase)} kcal; try a gentler pace or add more activity.`);
  bullets.push('<span class="muted">Calories are estimates (±10–20%). Watch the weekly trend more than any single day.</span>');
  verdict = verdict.charAt(0).toUpperCase() + verdict.slice(1);
  return { cls, verdict, rows, bullets };
}
function suggestions() {
  const out = []; const p = S.profile; const d = view; const t = peek(d); const T = targets(d);
  if (!p) return [{ ic: 'user', t: 'Set up your profile so the app can calculate your calorie and water targets.', tab: 'profile' }];
  const isToday = d === today(); const nm = nowMin();
  const wake = t2m(p.wake || '07:00'), bed = t2m(p.bed || '23:00');
  const span = ((bed - wake) + 1440) % 1440 || 960;
  const frac = isToday ? clamp(((nm - wake + 1440) % 1440) / span, 0, 1) : 1;
  const w = waterOf(t);
  if (w < T.water * frac - 250) out.push({ ic: 'glass-water', t: `Behind on water: <b>${w} ml</b> so far, ~${r0(T.water * frac / 250) * 250} ml expected by now.`, tab: 'water' });
  const tot = totals(t);
  if (t.food.length && tot.p < T.protein * frac * 0.8) out.push({ ic: 'egg', t: `Protein is low (<b>${r0(tot.p)} g</b>). Add curd, paneer, eggs, dal or chicken next.`, tab: 'food' });
  const wkMin = sum(lastNDays(7, d), x => sum(peek(x).workouts, w2 => w2.min));
  if (!t.workouts.length) out.push(wkMin < 150 ? { ic: 'footprints', t: `<b>${wkMin}</b> active min this week (aim 150+). A 20-min brisk walk helps.`, tab: 'workout' } : { ic: 'trophy', t: `<b>${wkMin}</b> active minutes this week, great work. A light stretch is enough today.`, tab: 'workout' });
  const sl = t.sleep;
  if (sl && sl.hours < T.sleep - 1) out.push({ ic: 'moon', t: `You slept <b>${fmtHrs(sl.hours)}</b>. No caffeine after 4 pm; aim for bed by ${m2t(bed)}.`, tab: 'sleep' });
  if (!sl && isToday) out.push({ ic: 'bed', t: 'Log last night\'s sleep.', tab: 'sleep' });
  const due = medSlots(d).filter(s => !s.taken && s.status !== 'upcoming');
  if (due.length) out.push({ ic: 'pill', t: `${due.length} dose${due.length > 1 ? 's' : ''} not marked taken: ${due.map(s => `${esc(s.med.name)} (${fmtT(s.tm)})`).join(', ')}.`, tab: 'meds' });
  const lastMood = t.moods[t.moods.length - 1];
  if (!lastMood) out.push({ ic: 'smile', t: 'Do a quick mood check-in.', tab: 'mind' });
  else if (lastMood.stress >= 7) out.push({ ic: 'wind', t: 'Stress is high. Try 3 minutes of 4-7-8 breathing.', tab: 'mind' });
  if (sugarStreak() >= 3) out.push({ ic: 'trophy', t: `<b>${sugarStreak()} days</b> sugar-free. Keep it going!`, tab: 'water' });
  if (!out.length) out.push({ ic: 'sparkles', t: 'Everything looks on track today. Nice work!', tab: 'dashboard' });
  return out;
}

/* ---------------- medicines ---------------- */
function medSlots(d = view) {
  const t = peek(d); const isToday = d === today(); const nm = nowMin(); const past = d < today();
  const out = [];
  for (const med of S.meds) {
    if (med.paused) continue;
    if (med.created && d < med.created) continue;
    for (const tm of med.times) {
      const key = `${med.id}@${tm}`; const taken = t.meds[key];
      let status = 'upcoming';
      if (taken) status = 'taken';
      else if (past || (isToday && nm > t2m(tm) + 30)) status = 'overdue';
      else if (isToday && nm >= t2m(tm) - 15) status = 'due';
      out.push({ med, tm, key, taken, status });
    }
  }
  return out.sort((a, b) => t2m(a.tm) - t2m(b.tm));
}
function adherence(end = today()) {
  let tot = 0, ok = 0;
  for (const d of lastNDays(7, end)) for (const s of medSlots(d)) { if (s.status === 'upcoming' || s.status === 'due') continue; tot++; if (s.taken) ok++; }
  return tot ? { pct: r0(ok / tot * 100), ok, tot } : null;
}

/* ---------------- rendering ---------------- */
let currentTab = 'dashboard';
function goTab(tab) {
  const changed = tab !== currentTab;
  currentTab = tab;
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.tab').forEach(s => { s.classList.toggle('active', s.id === 'tab-' + tab); s.classList.remove('enter'); });
  if (changed || !goTab.done) window.scrollTo({ top: 0 });
  goTab.done = true;
  const sec = $('#tab-' + tab);
  FX.st.entering = true;
  renderAll();
  FX.st.entering = false;
  if (sec) { void sec.offsetWidth; sec.classList.add('enter'); clearTimeout(goTab.t); goTab.t = setTimeout(() => sec.classList.remove('enter'), 1200); }
  moveNav();
  requestAnimationFrame(() => Wheel.refreshAll());
}
function moveNav() {
  const bn = $('.bottomnav'), ind = bn && bn.querySelector('.nav-ind'), act = bn && bn.querySelector('.nav-btn.active');
  if (ind) {
    if (act && act.offsetWidth) { ind.style.opacity = 1; ind.style.width = act.offsetWidth + 'px'; ind.style.transform = `translateX(${act.offsetLeft}px)`; }
    else ind.style.opacity = 0;
  }
  const side = $('.side'), si = side && side.querySelector('.nav-ind'), sa = side && side.querySelector('.nav-btn.active');
  if (si && sa && sa.offsetHeight) { si.style.opacity = 1; si.style.height = sa.offsetHeight + 'px'; si.style.transform = `translateY(${sa.offsetTop}px)`; }
}
const GOAL_LINE = { deficit: 'Every healthy choice counts today.', gain: 'Fuel up and lift heavy today.', maintain: 'Stay steady, stay strong.' };
let stripView = null;
function renderTop() {
  const t = today();
  const lbl = view === t ? 'Today · ' + shortDate(view) : view === addDays(t, -1) ? 'Yesterday · ' + shortDate(view) : view === addDays(t, 1) ? 'Tomorrow · ' + shortDate(view) : shortDate(view) + ' ' + pdate(view).getFullYear();
  $('#dateLabel').innerHTML = icon('calendar') + esc(lbl) + icon('chevron-right', 'dl-chev');
  $('#helloDate').textContent = lbl;
  updateTodayBtn();
  if (document.documentElement.dataset.theme !== S.settings.theme) Native.setTheme(S.settings.theme);
  document.documentElement.dataset.theme = S.settings.theme;
  const meta = $('meta[name="theme-color"]'); if (meta) meta.content = S.settings.theme === 'light' ? '#f5f4f0' : '#0c0c0d';
  const nm = S.profile?.name ? S.profile.name.split(' ')[0] : '';
  $('#helloName').innerHTML = nm ? `Hi, <em>${esc(nm)}</em>` : 'Hi <em>there</em>';
  $('#helloSub').textContent = S.profile ? (GOAL_LINE[S.profile.goal] || GOAL_LINE.maintain) : 'Let\'s set up your profile.';
  const medDue = medSlots(today()).some(s => s.status === 'overdue' || s.status === 'due');
  for (const el of [$('#catMeds'), $('.side .nav-btn[data-tab="meds"]')]) {
    if (!el) continue; const dot = el.querySelector('.dot');
    if (medDue && !dot) el.insertAdjacentHTML('beforeend', '<i class="dot"></i>'); else if (!medDue && dot) dot.remove();
  }
  renderStrip();
}
// what was logged on a day (used for the dots in the date strip and the calendar)
function dayFlags(d) {
  const x = S.days[d]; if (!x) return { food: false, wo: false, water: false, sleep: false, mood: false, any: false };
  const f = { food: x.food.length > 0, wo: x.workouts.length > 0, water: x.water.length > 0, sleep: !!x.sleep, mood: x.moods.length > 0 };
  f.any = f.food || f.wo || f.water || f.sleep || f.mood; return f;
}
function maxDay() {                                   // you can look ahead one month (same date next month)
  const t = pdate(today()), d = new Date(t.getFullYear(), t.getMonth() + 1, t.getDate());
  if (d.getDate() !== t.getDate()) d.setDate(0);       // 31 Jan -> 28/29 Feb
  return dstr(d);
}
function firstLoggedDay() { return Object.keys(S.days).filter(d => dayFlags(d).any).sort()[0] || null; }
function stripStart() {
  const t = today(); let start = addDays(t, -179);                 // about six months of days to scroll back through
  const first = firstLoggedDay(); if (first && first < start) start = first < addDays(t, -730) ? addDays(t, -730) : first;
  if (view < start) start = addDays(view, -14);
  return start;
}
function renderStrip() {
  const el = $('#dateStrip'), t = today(), start = stripStart(), end = maxDay();
  let fresh = false;
  if (el.dataset.end !== end || el.dataset.start !== start) {
    el.dataset.end = end; el.dataset.start = start; fresh = true;
    const n = Math.round((pdate(end) - pdate(start)) / 864e5) + 1;
    el.innerHTML = lastNDays(n, end).map(d => { const dt = pdate(d); return `<button class="day" data-action="day" data-d="${d}" title="${shortDate(d)}"><small>${DOW[dt.getDay()].slice(0, 2)}</small><b>${dt.getDate()}</b><i></i></button>`; }).join('');
  }
  $$('.day', el).forEach(b => {
    const d = b.dataset.d;
    b.classList.toggle('on', d === view); b.classList.toggle('today', d === t); b.classList.toggle('future', d > t);
    b.classList.toggle('has', dayFlags(d).any);
  });
  if (fresh) { stripView = view; requestAnimationFrame(() => { centerStrip(view, false); updateTodayBtn(); }); }
  else if (stripView !== view) { stripView = view; requestAnimationFrame(() => { if (!stripShows(view, 24)) centerStrip(view, true); setTimeout(updateTodayBtn, 600); }); }
  updateTodayBtn();
}
// is that day's tile fully on screen (with some margin)?
function stripShows(d, margin = 0) {
  const el = $('#dateStrip'), b = el.querySelector(`.day[data-d="${d}"]`); if (!b) return false;
  return b.offsetLeft >= el.scrollLeft + margin && b.offsetLeft + b.offsetWidth <= el.scrollLeft + el.clientWidth - margin;
}
function centerStrip(d, smooth) {
  const el = $('#dateStrip'), b = el.querySelector(`.day[data-d="${d}"]`); if (!b) return;
  const target = clamp(b.offsetLeft - el.clientWidth / 2 + b.offsetWidth / 2, 0, el.scrollWidth - el.clientWidth);
  if (!smooth || FX.reduced()) { el.scrollLeft = target; return; }
  // far away (weeks or months): jump most of the way, then glide the last stretch
  const far = el.clientWidth * 1.5;
  if (Math.abs(target - el.scrollLeft) > far) el.scrollLeft = target - Math.sign(target - el.scrollLeft) * far;
  el.scrollTo({ left: target, behavior: 'smooth' });
}
// "Back to today" shows when another day is picked or today has been scrolled out of sight
function updateTodayBtn() {
  const btn = $('#todayBtn'); if (!btn) return;
  btn.classList.toggle('hidden', view === today() && stripShows(today()));
}
/* ---------- month calendar (opens from the date label or the calendar button) ---------- */
const CAL_DOTS = [['food', 'Food'], ['wo', 'Workout'], ['water', 'Water'], ['sleep', 'Sleep']];
let calOpen = null;
function openCalendar() {
  if (calOpen) return;
  const t = today(), p2 = n => String(n).padStart(2, '0');
  const mAdd = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; };
  const last = maxDay(), maxM = last.slice(0, 7), first = firstLoggedDay();
  let minM = mAdd(t.slice(0, 7), -12); if (first && first.slice(0, 7) < minM) minM = first.slice(0, 7);
  let m = view.slice(0, 7);
  const root = document.createElement('div'); root.className = 'sheet cal-sheet';
  root.innerHTML = `<div class="sheet-bg"></div><div class="sheet-panel" role="dialog" aria-modal="true" aria-label="Calendar"><div class="sheet-grip"></div>
    <div class="sheet-head"><button type="button" class="sheet-link" data-x>Close</button><b>Calendar</b><button type="button" class="sheet-link ok" data-today>Today</button></div>
    <div class="cal-nav"><button type="button" class="icon-btn sm" data-m="-1" aria-label="Previous month">${icon('chevron-left')}</button>
      <div class="cal-title" aria-live="polite"></div>
      <button type="button" class="icon-btn sm" data-m="1" aria-label="Next month">${icon('chevron-right')}</button></div>
    <div class="cal-week">${DOW.map(w => `<span>${w.slice(0, 2)}</span>`).join('')}</div>
    <div class="cal-grid-wrap"><div class="cal-grid"></div></div>
    <div class="cal-foot"><span class="cal-count"></span><span class="cal-legend">${CAL_DOTS.map(([k, l]) => `<span><i class="cd-${k}"></i>${l}</span>`).join('')}</span></div>
    <div class="cal-foot cal-keys"><span class="cal-key"><b style="background:var(--lime)"></b>Today</span><span class="cal-key"><b style="background:var(--purple)"></b>Selected day</span></div></div>`;
  document.body.appendChild(root); document.body.classList.add('sheet-open');
  const grid = root.querySelector('.cal-grid');
  const render = dir => {
    const [y, mo] = m.split('-').map(Number), firstDow = new Date(y, mo - 1, 1).getDay(), n = new Date(y, mo, 0).getDate();
    let html = '', logged = 0;
    for (let i = 0; i < firstDow; i++) html += '<span class="cal-d blank"></span>';
    for (let d = 1; d <= n; d++) {
      const key = `${m}-${p2(d)}`, f = dayFlags(key), future = key > last, ahead = key > t && !future;
      if (f.any) logged++;
      const cls = ['cal-d', key === t ? 'today' : '', key === view ? 'on' : '', f.any ? 'has' : '', future ? 'future' : '', ahead ? 'ahead' : ''].join(' ');
      const dots = CAL_DOTS.filter(([k]) => f[k]).map(([k]) => `<i class="cd-${k}"></i>`).join('') || (f.mood ? '<i class="cd-mood"></i>' : '');
      html += `<button type="button" class="${cls}" data-d="${key}" ${future ? 'disabled' : ''} aria-label="${shortDate(key)}${f.any ? ', has entries' : ''}"><span>${d}</span><em>${dots}</em></button>`;
    }
    grid.innerHTML = html;
    root.querySelector('.cal-title').textContent = new Date(y, mo - 1, 1).toLocaleString('en', { month: 'long', year: 'numeric' });
    root.querySelector('.cal-count').textContent = logged ? `${logged} day${logged > 1 ? 's' : ''} logged` : 'Nothing logged this month';
    root.querySelector('[data-m="-1"]').disabled = m <= minM;
    root.querySelector('[data-m="1"]').disabled = m >= maxM;
    if (dir && !FX.reduced()) { grid.classList.remove('cal-l', 'cal-r'); void grid.offsetWidth; grid.classList.add(dir > 0 ? 'cal-l' : 'cal-r'); }
  };
  const go = dir => { const nm = mAdd(m, dir); if (nm < minM || nm > maxM) { FX.buzz(4); return; } m = nm; render(dir); FX.buzz(5); };
  const panel = root.querySelector('.sheet-panel');
  const close = () => {
    if (calOpen !== root) return; calOpen = null;
    document.removeEventListener('keydown', onKey); document.body.classList.remove('sheet-open');
    root.classList.remove('in'); root.classList.add('out'); setTimeout(() => root.remove(), 330);
  };
  const onKey = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
  document.addEventListener('keydown', onKey);
  root.querySelector('.sheet-bg').onclick = close;
  root.querySelector('[data-x]').onclick = close;
  root.querySelector('[data-today]').onclick = () => { close(); changeDay(t); };
  root.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => go(Number(b.dataset.m)); });
  grid.addEventListener('click', e => { const b = e.target.closest('.cal-d[data-d]'); if (!b || b.disabled) return; close(); changeDay(b.dataset.d); });
  // swipe the month sideways to change it, or pull the top bar down to close
  let sx = null, sy = 0;
  grid.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; });
  grid.addEventListener('pointerup', e => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { grid.dataset.swiped = '1'; go(dx < 0 ? 1 : -1); setTimeout(() => delete grid.dataset.swiped, 0); } });
  grid.addEventListener('click', e => { if (grid.dataset.swiped) e.stopImmediatePropagation(); }, true);
  root.querySelectorAll('.sheet-grip, .sheet-head').forEach(h => h.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    const y0 = e.clientY; let dy = 0; panel.style.transition = 'none';
    const mv = ev => { dy = Math.max(0, ev.clientY - y0); panel.style.transform = `translateY(${dy}px)`; };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); panel.style.transition = ''; panel.style.transform = ''; if (dy > 90) close(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  }));
  calOpen = root; render(0);
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('in')));
}
function changeDay(d) {
  if (!d || d > maxDay() || d === view) return;
  const dir = d > view ? 'fwd' : 'back';
  view = d; pending = null; renderAll();
  const sec = $('#tab-' + currentTab);
  if (sec && !FX.reduced()) { sec.classList.remove('swap-fwd', 'swap-back'); void sec.offsetWidth; sec.classList.add('swap-' + dir); setTimeout(() => sec.classList.remove('swap-' + dir), 420); }
  FX.buzz(6);
}
let quoteOffset = 0;
function renderQuote(swap) {
  const n = (Array.from(view).reduce((a, c) => a * 31 + c.charCodeAt(0), 7) + quoteOffset) % QUOTES.length;
  const [q, a] = QUOTES[Math.abs(n)];
  $('#quoteCard').innerHTML = `<div class="qi">${icon('quote')}</div><div class="qbody"><span class="tag">Thought for the day</span><div class="q ${swap ? 'swap' : ''}">${esc(q)}</div>${a ? `<div class="a">— ${esc(a)}</div>` : ''}</div><button class="icon-btn sm" data-action="next-quote" title="Another quote">${icon('refresh-cw')}</button>`;
}
function ring(eaten, budget) {
  const R = 70, C = 2 * Math.PI * R, pct = budget ? eaten / budget : 0, over = pct > 1;
  return `<svg viewBox="0 0 170 170"><circle cx="85" cy="85" r="${R}" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="14"/>
  <circle class="prog" cx="85" cy="85" r="${R}" fill="none" style="stroke:${over ? '#ff8a8a' : 'var(--lime)'}" stroke-width="14" stroke-linecap="round" data-ring="${Math.min(pct, 1)}" data-c="${C.toFixed(2)}" data-k="hero-ring" transform="rotate(-90 85 85)"/>
  <text class="rn" x="85" y="84" text-anchor="middle" fill="#fff" style="font-size:40px;font-weight:400;font-family:var(--serif)" data-num="${r0(eaten)}" data-k="hero-eaten">${r0(eaten)}</text>
  <text x="85" y="106" text-anchor="middle" fill="rgba(255,255,255,.8)" style="font-size:11px;font-weight:600;letter-spacing:.04em;font-family:var(--sans)">of ${r0(budget)} kcal</text></svg>`;
}
const barRow = (label, v, max, unit, color) => `<div class="bar-row"><span>${label}</span><div class="bar"><i style="width:${clamp(max ? v / max * 100 : 0, 0, 100)}%;background:${color}"></i></div><span>${r0(v)} / ${r0(max)} ${unit}</span></div>`;
const macRow = (label, v, max, unit) => `<div class="mac"><div class="t">${label}<span>${r0(v)} / ${r0(max)} ${unit}</span></div><div class="bar"><i data-w="${clamp(max ? v / max * 100 : 0, 0, 100).toFixed(1)}" data-k="mac-${label}"></i></div></div>`;
const VERDICT_IC = { good: 'circle-check-big', warn: 'info', bad: 'flame', info: 'info' };
const MR = 17, MC = 2 * Math.PI * MR;
function renderDashboard() {
  renderQuote();
  const p = S.profile;
  $('#suggestions').innerHTML = suggestions().map((s, i) => `<div class="prow sq" data-action="goto" data-tab="${s.tab}" style="cursor:pointer" data-row="sg-${view}-${s.ic}-${i}"><div class="pi">${icon(s.ic)}</div><div class="pm"><div class="pt" style="font-weight:500">${s.t}</div></div>${icon('chevron-right')}</div>`).join('');
  if (!p) {
    $('#calRing').innerHTML = ring(0, 0);
    $('#calStats').innerHTML = `<div style="grid-column:1/-1"><p class="band-sub">Set up your profile to get personalised calorie, protein and water targets.</p><button class="btn primary" data-action="wizard-open">${icon('sparkles')} Start setup</button></div>`;
    $('#macroBars').innerHTML = ''; $('#analysis').innerHTML = '<p class="muted">Your deficit analysis appears here once your profile is set.</p>';
    $('#miniCards').innerHTML = ''; $('#chartCal').innerHTML = '';
    return;
  }
  const t = peek(view), T = targets(view), tot = totals(t);
  $('#calRing').innerHTML = ring(tot.kcal, T.budget);
  const left = T.budget - tot.kcal;
  $('#calStats').innerHTML = `
    <div class="hstat"><div class="v" data-num="${r0(T.goalBase)}" data-k="hs-base">${r0(T.goalBase)}</div><div class="l">Base target</div></div>
    <div class="hstat"><div class="v lime" data-num="${r0(T.ex)}" data-fmt="plus" data-k="hs-burn">+${r0(T.ex)}</div><div class="l">Burned</div></div>
    <div class="hstat"><div class="v" data-num="${r0(tot.kcal)}" data-k="hs-eaten">${r0(tot.kcal)}</div><div class="l">Eaten</div></div>
    <div class="hstat"><div class="v ${left < 0 ? 'warn' : 'lime'}">${left < 0 ? '−' : ''}<span data-num="${r0(Math.abs(left))}" data-k="hs-left">${r0(Math.abs(left))}</span></div><div class="l">${left < 0 ? 'Over target' : 'Remaining'}</div></div>`;
  $('#macroBars').innerHTML = macRow('Protein', tot.p, T.protein, 'g') + macRow('Carbs', tot.c, T.carbs, 'g') + macRow('Fat', tot.f, T.fat, 'g');
  const A = analyze(view);
  $('#analysis').innerHTML = `<div class="verdict ${A.cls}">${icon(VERDICT_IC[A.cls])}<span>${A.verdict}</span></div><table class="ktable">${A.rows.map((r, i) => `<tr class="${i === A.rows.length - 1 ? 'em' : ''}"><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table><ul class="blist">${A.bullets.map(b => `<li>${b}</li>`).join('')}</ul>`;
  const w = waterOf(t); const sl = t.sleep; const ms = medSlots(view); const mt = ms.filter(s => s.taken).length;
  const lm = t.moods[t.moods.length - 1]; const st = sugarStreak();
  const mini = [
    ['water', 'droplet', `<span data-num="${(w / 1000).toFixed(2)}" data-fmt="L2" data-k="mn-water">${(w / 1000).toFixed(2)}</span> L`, `of ${(T.water / 1000).toFixed(1)} L water`, w / T.water, 'var(--water)'],
    ['workout', 'flame', `<span data-num="${r0(T.exMin)}" data-k="mn-wo">${r0(T.exMin)}</span> min`, `${r0(T.ex)} kcal burned`, T.exMin / 45, 'var(--c-burn)'],
    ['sleep', 'moon', sl ? fmtHrs(sl.hours) : '—', `sleep · goal ${T.sleep} h`, sl ? sl.hours / T.sleep : 0, 'var(--c-sleep)'],
    ['water', 'candy', `<span data-num="${st}" data-k="mn-sugar">${st}</span> day${st === 1 ? '' : 's'}`, 'sugar-free', Math.min(st / 30, 1), 'var(--lime)'],
    ['meds', 'pill', ms.length ? `${mt}/${ms.length}` : '—', ms.length ? 'doses taken' : 'no medicines', ms.length ? mt / ms.length : 0, 'var(--purple-2)'],
    ['mind', lm ? MOOD_IC[lm.mood] : 'smile', lm ? `Stress ${lm.stress}` : 'Check in', lm ? MOODS[lm.mood - 1].t + ' mood' : 'how do you feel?', lm ? (11 - lm.stress) / 10 : 0, 'var(--c-mood)'],
  ];
  $('#miniCards').innerHTML = mini.map(([tab, ic, v, l, pct, col], i) => `<div class="mini" data-action="goto" data-tab="${tab}"><div class="mring"><svg viewBox="0 0 46 46"><circle cx="23" cy="23" r="${MR}" fill="none" style="stroke:var(--card-2)" stroke-width="4"/><circle class="prog" cx="23" cy="23" r="${MR}" fill="none" style="stroke:${col}" stroke-width="4" stroke-linecap="round" data-ring="${clamp(pct || 0, 0, 1).toFixed(3)}" data-c="${MC.toFixed(2)}" data-k="mr-${i}"/></svg><div class="mi">${icon(ic)}</div></div><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
  const days = lastNDays(7);
  const eaten = days.map(d => { const x = peek(d); return x.food.length ? totals(x).kcal : null; });
  $('#chartCal').innerHTML = chart(days.map(dayLabel), [{ values: eaten, color: 'var(--purple)' }], [{ values: days.map(d => targets(d).maint), color: 'var(--muted)' }, { values: days.map(d => targets(d).budget), color: 'var(--lime)', dash: true }], { el: 'chartCal' });
}

/* ---- food tab ---- */
let pending = null;
const FOOD_IC = [
  [/ice cream|kulfi|gelato/, 'ice-cream-cone'], [/cola|soft drink|energy drink|packaged juice|milkshake|lassi|nimbu|sugarcane/, 'cup-soda'],
  [/chai|tea|coffee/, 'coffee'], [/water/, 'glass-water'], [/milk|buttermilk|chaas/, 'milk'], [/beer|wine|spirit|whisky/, 'wine'],
  [/egg|omelette|bhurji/, 'egg'], [/chicken|mutton|tandoori|biryani|momos \(chicken|tikka/, 'drumstick'], [/fish|prawn/, 'fish'],
  [/salad|sprout|cucumber|carrot|tomato/, 'salad'], [/soup|rasam|sambar/, 'soup'], [/orange|mosambi|lemon/, 'citrus'],
  [/banana|apple|mango|papaya|melon|grape|guava|pomegranate|pineapple|pear|chikoo|kiwi|berr|date|fruit/, 'apple'],
  [/almond|cashew|walnut|peanut|nuts|seed|makhana|chana \(roasted|roasted chana/, 'nut'], [/pizza/, 'pizza'],
  [/sandwich|burger|roll|shawarma|toast|bread|pav/, 'sandwich'], [/cookie|biscuit|cake|pastry|brownie|donut/, 'cookie'],
  [/gulab|rasgulla|rasmalai|jalebi|ladoo|barfi|mithai|kheer|halwa|chocolate|candy|sugar|jaggery|honey|jam/, 'candy'],
];
function foodIcon(name) { const n = name.toLowerCase(); for (const [re, ic] of FOOD_IC) if (re.test(n)) return ic; return 'utensils'; }
function qtyLabel(it) { return it.kind === 'ai' ? `×${fmtQ(it.mult)}` : fmtQ(it.qty); }
function renderFoodPreview() {
  const el = $('#foodPreview');
  if (!pending) { el.innerHTML = ''; return; }
  if (pending.loading) { el.innerHTML = `<div class="preview"><h3>${icon('sparkles')} Asking AI…</h3><div class="shimmer"></div><div class="shimmer" style="width:80%"></div><div class="shimmer" style="width:60%"></div></div>`; return; }
  const items = pending.items;
  const tot = { kcal: sum(items, i => i.kcal), p: sum(items, i => i.p) };
  el.innerHTML = `<div class="preview"><h3>${icon('sparkles')} Here's what I found</h3><div class="rows">
    ${items.length ? items.map((it, i) => `<div class="prow" data-row="pv-${pending.id}-${i}"><div class="pi ${it.sugary ? 'red' : ''}">${icon(it.water ? 'glass-water' : foodIcon(it.name))}</div>
      <div class="pm"><div class="pt">${esc(it.name)}${it.sugary ? '<span class="tg s">sugary</span>' : ''}${it.kind === 'ai' ? '<span class="tg ai">AI</span>' : ''}${it.water ? '<span class="tg ai">water</span>' : ''}</div>
      <div class="ps">${esc(it.txt)} · P ${r1(it.p)} · C ${r1(it.c)} · F ${r1(it.f)}</div></div>
      <button class="q qbtn" data-action="qty-pick" data-i="${i}" title="Change quantity">${qtyLabel(it)}</button>
      <div class="pk">${it.water ? it.water + ' ml' : r0(it.kcal) + '<small>kcal</small>'}</div>
      <button class="x" data-action="preview-del" data-i="${i}" title="Remove">${icon('x')}</button></div>`).join('') : '<div class="empty">No foods recognised.</div>'}</div>
    ${pending.unknown.length ? `<div class="unknown">Not recognised: ${pending.unknown.map(u => `<b>${esc(u)}</b> <button class="btn sm ghost" data-action="unknown-custom" data-name="${esc(u)}">add manually</button>`).join(' ')}${aiReady() ? '' : '<br><span class="muted">Tip: connect a free AI in Profile to recognise any food.</span>'}</div>` : ''}
    <div class="row between wrap"><span class="total">${r0(tot.kcal)} kcal · ${r0(tot.p)} g protein</span>
    <span class="row" style="margin:0"><button class="btn ghost sm" data-action="preview-cancel">Cancel</button><button class="btn primary sm" data-action="preview-add" ${items.length ? '' : 'disabled'}>${icon('plus')} Add to ${esc(pending.meal)}</button></span></div></div>`;
}
const MEALS = [['Breakfast', 'sunrise'], ['Lunch', 'sun'], ['Snacks', 'cookie'], ['Dinner', 'moon']];
function renderFood() {
  const t = peek(view);
  $('#aiFoodToggleWrap').classList.toggle('hidden', !aiReady());
  $('#aiFoodToggle').checked = !!S.settings.aiFood;
  const ms = $('#mealSel').value;
  $('#mealChips').innerHTML = MEALS.map(([m, ic]) => `<button class="chip ${m === ms ? 'on' : ''}" data-action="meal-pick" data-m="${m}">${icon(ic)} ${m}</button>`).join('');
  const tot = totals(t);
  $('#foodTotal').textContent = t.food.length ? `${r0(tot.kcal)} kcal · P ${r0(tot.p)} g` : '';
  if (!t.food.length) { $('#foodLog').innerHTML = `<div class="empty">${icon('utensils')}<br>Nothing logged yet. Tell me what you ate above.</div>`; return; }
  let h = '';
  for (const [meal] of MEALS) {
    const list = t.food.filter(f => f.meal === meal); if (!list.length) continue;
    h += `<div class="meal-h"><span>${meal}</span><b><span data-num="${r0(sum(list, f => f.kcal))}" data-k="meal-${meal}">${r0(sum(list, f => f.kcal))}</span> kcal</b></div><div class="rows">` +
      list.map(f => `<div class="prow" data-row="f-${f.id}"><div class="pi ${f.sugary ? 'red' : ''}">${icon(foodIcon(f.name))}</div><div class="pm"><div class="pt">${esc(f.name)}${f.sugary ? '<span class="tg s">sugary</span>' : ''}${f.src === 'ai' ? '<span class="tg ai">AI</span>' : ''}</div>
      <div class="ps">${esc(f.txt)} · P ${r1(f.p)} · C ${r1(f.c)} · F ${r1(f.f)} · ${hmShow(f.time)}</div></div><div class="pk">${r0(f.kcal)}<small>kcal</small></div>
      <button class="x" data-action="del-food" data-id="${f.id}" title="Delete">${icon('x')}</button></div>`).join('') + '</div>';
  }
  $('#foodLog').innerHTML = h;
}
function defaultMeal() { const h = new Date().getHours(); return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 19 ? 'Snacks' : 'Dinner'; }

/* ---- workout tab ---- */
const WO_QUICK = ['walk', 'brisk', 'run', 'weights', 'yoga', 'cycle', 'hiit', 'rope', 'dance', 'badminton', 'cricket', 'swim'];
const WO_SHORT = { walk: 'Walk', brisk: 'Brisk walk', run: 'Run', weights: 'Gym', yoga: 'Yoga', cycle: 'Cycle', hiit: 'HIIT', rope: 'Skipping', dance: 'Dance', badminton: 'Badminton', cricket: 'Cricket', swim: 'Swim' };
function woIcon(type, name = '') {
  if (!EXERCISES.some(e => e.id === type)) { const ex = exById(type); type = (ex ? ex.name : name || '').toLowerCase(); type = (woMatches(type)[0] || { id: type }).id + ' ' + type; }
  if (/ball|kabaddi|kho|hockey|golf|squash|sport/.test(type)) return 'trophy';
  if (/walk|brisk|treadmill|run|stairs/.test(type)) return 'footprints';
  if (/hike/.test(type)) return 'mountain';
  if (/cycle|spin/.test(type)) return 'bike';
  if (/swim/.test(type)) return 'waves';
  if (/weights|calisthenics/.test(type)) return 'dumbbell';
  if (/hiit|rope|aerobics|martial/.test(type)) return 'flame';
  if (/yoga|pilates|stretch/.test(type)) return 'flower-2';
  if (/dance/.test(type)) return 'music';
  if (/badminton|cricket|football|basketball|tennis|tt|volleyball/.test(type)) return 'trophy';
  if (/housework/.test(type)) return 'house';
  return 'activity';
}
/* ---- find any workout: the built-in list first (with everyday names), then the AI coach ---- */
const WO_SYN = {
  weights: ['gym', 'lifting', 'weightlifting', 'strength training', 'bench press', 'deadlift', 'bodybuilding', 'dumbbells'],
  run: ['jog', 'jogging', 'running', 'sprint', 'sprints', 'marathon'], walk: ['walking', 'stroll', 'morning walk', 'evening walk'],
  brisk: ['power walk', 'fast walk'], cycle: ['cycling', 'bike', 'biking', 'bicycle'], spin: ['spinning', 'spin class', 'exercise bike'],
  swim: ['swimming', 'laps'], calisthenics: ['push ups', 'pushups', 'pull ups', 'pullups', 'squats', 'bodyweight', 'plank', 'planks'],
  hiit: ['crossfit', 'tabata', 'circuit', 'bootcamp', 'burpees'], rope: ['skipping', 'jump rope', 'jumping rope'],
  stairs: ['stair', 'stairmaster'], elliptical: ['cross trainer', 'crosstrainer'], rowing: ['row', 'rower'],
  yoga: ['asanas', 'hatha', 'yin yoga'], poweryoga: ['surya namaskar', 'sun salutation', 'vinyasa', 'ashtanga'], pilates: ['reformer'],
  stretch: ['stretching', 'mobility', 'foam rolling', 'warm up', 'cool down'],
  dance: ['zumba', 'garba', 'bhangra', 'dandiya', 'salsa', 'hip hop', 'bollywood'], aerobics: ['step aerobics', 'aqua aerobics'],
  badminton: ['shuttle'], cricket: ['nets', 'batting', 'bowling'], football: ['soccer', 'futsal'], basketball: ['hoops'],
  tennis: ['lawn tennis'], tt: ['ping pong', 'table-tennis'], hike: ['hiking', 'trek', 'trekking'],
  martial: ['boxing', 'kickboxing', 'karate', 'taekwondo', 'mma', 'judo', 'kung fu', 'muay thai', 'sparring'],
  housework: ['cleaning', 'mopping', 'sweeping', 'gardening', 'chores'],
};
const allWorkouts = () => EXERCISES.concat(S.customWorkouts || []);
const exById = id => allWorkouts().find(e => e.id === id);
const woNorm = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
// best matches first: { id, score } (3 = name or everyday name, 2 = starts like one, 1 = shares a word)
function woMatches(q) {
  q = woNorm(q); if (!q) return [];
  const out = [];
  for (const e of allWorkouts()) {
    const names = [woNorm(e.name), ...(WO_SYN[e.id] || [])].concat(woNorm(e.name).split(' / '));
    let sc = 0;
    for (const n of names) {
      if (!n) continue;
      if (n === q || (q.length >= 3 && (` ${n} `.includes(` ${q} `) || ` ${q} `.includes(` ${n} `)))) sc = Math.max(sc, 3);
      else if (q.length >= 3 && n.startsWith(q)) sc = Math.max(sc, 2);
      else if (q.split(' ').some(w => w.length >= 4 && n.split(' ').some(x => x.startsWith(w)))) sc = Math.max(sc, 1);
    }
    if (sc && e.id !== 'other') out.push({ id: e.id, score: sc });
  }
  return out.sort((a, b) => b.score - a.score);
}
// "45 min pickleball, hard" -> { q: 'pickleball', min: 45, intensity: 'vigorous' }
function parseWoText(raw) {
  let t = ' ' + String(raw).toLowerCase() + ' ', min = null, intensity = null;
  t = t.replace(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b(?:\s*(\d+)\s*(?:m|min|mins|minutes)\b)?/, (m, h, mm) => { min = Math.round(Number(h) * 60 + Number(mm || 0)); return ' '; });
  t = t.replace(/(\d+)\s*(?:m|min|mins|minute|minutes)\b/, (m, mm) => { if (min == null) min = Number(mm); return ' '; });
  t = t.replace(/\b(easy|light|slow|gentle|relaxed)\b/, () => { intensity = 'light'; return ' '; })
    .replace(/\b(hard|intense|vigorous|fast|heavy|tough)\b/, () => { intensity = 'vigorous'; return ' '; })
    .replace(/\b(moderate|medium|normal)\b/, () => { intensity = 'moderate'; return ' '; });
  const q = woNorm(t.replace(/\b(i|did|played|play|went|for|of|a|an|the|some|session|today|workout)\b/g, ' '));
  return { q, min: min && min > 0 ? Math.min(240, min) : null, intensity };
}
async function aiWorkout(text) {
  const sys = 'You estimate the energy cost of physical activities. The user describes one activity, maybe with a duration or effort. Return ONLY a JSON object, no prose: {"name": short English name in Title Case, "met": number (MET for a typical moderate effort of this activity, from the Compendium of Physical Activities), "minutes": number or null (only if the user gave a duration), "intensity": "light" | "moderate" | "vigorous" | null (only if the user described the effort)}. If it is not a physical activity, return {"name": null}.';
  const out = await aiCall([{ role: 'user', content: text }], sys, true);
  const a = out.indexOf('{'), b = out.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('the AI did not answer in the expected format');
  const j = JSON.parse(out.slice(a, b + 1));
  if (!j.name) throw new Error('that doesn\'t look like a workout');
  const met = Number(j.met);
  if (!(met >= 1 && met <= 20)) throw new Error('the AI gave an odd estimate');
  return { name: String(j.name).slice(0, 40), met: Math.round(met * 10) / 10, minutes: Number(j.minutes) > 0 ? Number(j.minutes) : null, intensity: INTENSITY[j.intensity] ? j.intensity : null };
}
function addCustomWo(name, met) {
  S.customWorkouts = S.customWorkouts || [];
  const have = S.customWorkouts.find(c => woNorm(c.name) === woNorm(name));
  if (have) { have.met = met; return have; }
  const c = { id: 'c_' + uid(), name: name.replace(/^./, x => x.toUpperCase()), met };
  S.customWorkouts.push(c); return c;
}
function fillWoTypes() {
  const cur = $('#woType').value;
  $('#woType').innerHTML = EXERCISES.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')
    + (S.customWorkouts || []).map(e => `<option value="${e.id}">${esc(e.name)} (yours)</option>`).join('');
  if (cur && exById(cur)) $('#woType').value = cur;
}
function chooseWo(id, p = {}) {
  fillWoTypes(); $('#woType').value = id;
  if (p.intensity) $('#woInt').value = p.intensity;
  $('#woSearch').value = ''; $('#woFound').innerHTML = '';
  renderWorkout(); syncPicks();
  if (p.min) setWoMin(p.min, true);
  FX.buzz(8);
}
function woSuggest() {
  const raw = $('#woSearch').value, p = parseWoText(raw), box = $('#woFound');
  if (!p.q) { box.innerHTML = ''; return; }
  const m = woMatches(p.q).slice(0, 4);
  box.innerHTML = m.map(x => { const e = exById(x.id); return `<button class="chip" data-action="wo-pick" data-id="${x.id}">${icon(woIcon(x.id))} ${esc(e.name)}</button>`; }).join('')
    + (m.length && m[0].score >= 3 ? '' : aiReady() ? `<button class="chip ai" data-action="wo-find" data-ai="1">${icon('sparkles')} Ask AI about “${esc(p.q)}”</button>` : '');
}
function woOffline(q) {
  $('#woFound').innerHTML = `<div class="wo-hint">“${esc(q)}” isn't in the list. How hard is it?</div>`
    + [['Easy', 3.5], ['Moderate', 5], ['Hard', 7.5]].map(([l, met]) => `<button class="chip" data-action="wo-custom" data-name="${esc(q)}" data-met="${met}">${l} · MET ${met}</button>`).join('')
    + `<div class="wo-hint muted-on-band">Tip: connect a free AI in Profile and it will estimate any workout for you.</div>`;
}

function setWoMin(v, smooth) {
  v = clamp(Math.round(Number(v) || 0), 1, 240);
  $('#woMin').value = v; $('#woMinBig').textContent = v;
  if (woWheel) woWheel.setValue(v, smooth);
  updateWoEstimate();
}
function renderWorkout() {
  const t = peek(view);
  const ty = $('#woType').value, it = $('#woInt').value;
  const sel = !WO_QUICK.includes(ty) && exById(ty);           // a chosen activity that has no quick chip still shows as one
  $('#woChips').innerHTML = (sel ? `<button class="chip on" data-action="wo-type" data-id="${ty}">${icon(woIcon(ty))} ${esc(sel.name.length > 22 ? sel.name.slice(0, 21) + '…' : sel.name)}</button>` : '')
    + WO_QUICK.map(id => `<button class="chip ${id === ty ? 'on' : ''}" data-action="wo-type" data-id="${id}">${icon(woIcon(id))} ${WO_SHORT[id]}</button>`).join('');
  $('#woIntSeg').innerHTML = ['light', 'moderate', 'vigorous'].map(k => `<button class="${k === it ? 'on' : ''}" data-action="wo-int" data-k="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('');
  $('#woMinBig').textContent = $('#woMin').value;
  if (woWheel) woWheel.setValue(Number($('#woMin').value));
  updateWoEstimate();
  $('#stepsIn').value = t.steps ? String(t.steps) : '';
  if (S.profile) {
    const base = STEP_BASE[String(S.profile.activity)] ?? 5000;
    $('#stepsInfo').textContent = t.steps ? `${t.steps.toLocaleString()} steps → ~${r0(stepsKcal(t))} extra kcal (steps above your usual ~${base.toLocaleString()} count).` : `Steps above your usual ~${base.toLocaleString()} (from your activity level) count as extra burn.`;
  }
  const tot = burnOf(t);
  $('#woTotal').textContent = t.workouts.length || t.steps ? `${r0(sum(t.workouts, w => w.min))} min · ${r0(tot)} kcal` : '';
  $('#woLog').innerHTML = t.workouts.length ? '<div class="rows">' + t.workouts.map(w => `<div class="prow" data-row="w-${w.id}"><div class="pi">${icon(woIcon(w.type, w.name))}</div><div class="pm"><div class="pt">${esc(w.name)}</div><div class="ps">${icon('timer', 'tiny')} ${w.min} min · ${w.intensity}${w.note ? ' · ' + esc(w.note) : ''} · ${hmShow(w.time)}</div></div><div class="pk">${r0(w.kcal)}<small>kcal</small></div><button class="x" data-action="del-workout" data-id="${w.id}">${icon('x')}</button></div>`).join('') + '</div>' : `<div class="empty">${icon('dumbbell')}<br>No workouts logged yet.</div>`;
  const days = lastNDays(7);
  $('#chartWo').innerHTML = chart(days.map(dayLabel), [{ values: days.map(d => sum(peek(d).workouts, w => w.min)), color: 'var(--purple)' }], [], { el: 'chartWo', h: 150 });
}
function updateWoEstimate() {
  const min = Number($('#woMin').value) || 0;
  if (!S.profile) { $('#woEst').textContent = 'Set your weight in Profile for calorie estimates.'; return; }
  const k = exKcal({ type: $('#woType').value, intensity: $('#woInt').value, min }, S.profile.weight);
  const ex = exById($('#woType').value) || EXERCISES[EXERCISES.length - 1];
  $('#woEst').innerHTML = min ? `${icon('flame', 'tiny')} ≈ <b>${r0(k)} kcal</b> extra burned · ${esc(ex.name)} · MET ${r1(ex.met * INTENSITY[$('#woInt').value])}` : `Scroll the ruler to set minutes. ${esc(ex.name)}: MET ${ex.met}.`;
}

/* ---- water & sugar ---- */
function renderWater() {
  const t = peek(view); const T = targets(view); const goal = T ? T.water : 2500; const w = waterOf(t);
  $('#bottleFill').style.height = clamp(w / goal * 100, 0, 100) + '%';
  $('#bottleText').innerHTML = `<span><span data-num="${(w / 1000).toFixed(2)}" data-fmt="L2" data-k="bottle">${(w / 1000).toFixed(2)}</span> L</span><small>of ${(goal / 1000).toFixed(2)} L</small>`;
  const leftG = Math.max(0, Math.ceil((goal - w) / 250));
  $('#waterInfo').textContent = (w >= goal ? 'Goal reached! ' : `${leftG} more glass${leftG === 1 ? '' : 'es'} to go. `) + `Goal = 35 ml × body weight + extra for workouts.` + (t.water.length ? ` Last drink at ${hmShow(t.water[t.water.length - 1].t)}.` : '');
  const days = lastNDays(7);
  $('#chartWater').innerHTML = chart(days.map(dayLabel), [{ values: days.map(d => waterOf(peek(d))), color: 'var(--water)' }], [{ values: goal, color: 'var(--lime)', dash: true }], { el: 'chartWater', h: 140 });
  const st = sugarStreak(), best = Math.max(sugarBest(), st);
  $('#sugarStreak').innerHTML = `<div class="trophy">${icon('trophy')}</div><div><div class="n" data-num="${st}" data-k="streak">${st}</div><div class="l">day${st === 1 ? '' : 's'} without sugary snacks${S.sugar.slips[today()] ? ' (reset today)' : ''}</div><div class="b">Best: ${best} days · since ${shortDate(sugarSince() > today() ? today() : sugarSince())}</div></div>`;
  const cal = lastNDays(28, today());
  $('#sugarCalendar').innerHTML = cal.map(d => `<div class="${S.sugar.slips[d] ? 'slip' : d < S.sugar.start ? 'future' : ''} ${d === today() ? 'today' : ''}" title="${shortDate(d)}${S.sugar.slips[d] ? ': had sugar' : ''}"></div>`).join('');
  $('#sugarSince').value = S.sugar.start;
  $('#sugarSince').dataset.max = today();
  $('#remWater').checked = S.settings.remWater; $('#remWaterEvery').value = String(S.settings.remWaterEvery);
}

/* ---- meds ---- */
let justTaken = null;
let medEditId = null;
function medEditDone() {
  medEditId = null;
  ['medName', 'medDose', 'medTimes', 'medNote'].forEach(id => { $('#' + id).value = ''; });
  $('#medFormTitle').textContent = 'Add a medicine or supplement'; $('#medSave').innerHTML = `${icon('plus')} Add`; $('#medCancel').classList.add('hidden');
  $('#medFormTitle').closest('.band').classList.remove('editing');
  renderMedTimes();
}
function renderMedTimes() {
  const times = $('#medTimes').value.split(',').map(s => s.trim()).filter(Boolean);
  $('#medTimeChips').innerHTML = times.map(tm => `<button class="chip on" data-action="med-time-del" data-t="${tm}" title="Remove">${icon('alarm-clock')} ${fmtT(tm)} ${icon('x')}</button>`).join('') +
    `<button class="chip" data-action="med-time-add">${icon('plus')} ${times.length ? 'Add another time' : 'Add a time'}</button>`;
}
function renderMeds() {
  const slots = medSlots(view);
  $('#medToday').innerHTML = slots.length ? '<div class="rows">' + slots.map(s => `<div class="prow ${s.status} ${justTaken === s.key ? 'just' : ''}" data-row="md-${view}-${s.key}"><div class="pi">${icon(s.taken ? 'check' : 'pill')}</div><div class="pm"><div class="pt">${esc(s.med.name)} <span style="font-weight:500;color:var(--row-muted)">${esc(s.med.dose || '')}</span></div><div class="ps">${icon('alarm-clock', 'tiny')} ${fmtT(s.tm)}${s.med.note ? ' · ' + esc(s.med.note) : ''}${s.taken ? ` · taken ${hmShow(s.taken)}` : s.status === 'overdue' ? ' · overdue' : s.status === 'due' ? ' · due now' : ''}</div></div>
    ${s.taken ? `<button class="btn sm act done" data-action="med-untake" data-key="${s.key}">Undo</button>` : `<button class="btn sm primary act" data-action="med-take" data-key="${s.key}">${icon('check')} Take</button>`}</div>`).join('') + '</div>' : `<div class="empty">${icon('pill')}<br>No medicines scheduled. Add one to get reminders.</div>`;
  justTaken = null;
  $('#medList').innerHTML = S.meds.length ? '<div class="rows">' + S.meds.map(m => `<div class="prow" data-row="ml-${m.id}"><div class="pi ${m.paused ? '' : 'lime'}">${icon('alarm-clock')}</div><div class="pm"><div class="pt">${esc(m.name)} <span style="font-weight:500;color:var(--row-muted)">${esc(m.dose || '')}</span></div><div class="ps">${m.times.map(fmtT).join(', ')}${m.note ? ' · ' + esc(m.note) : ''}${m.paused ? ' · paused' : ''}</div></div>
    <button class="x" data-action="med-edit" data-id="${m.id}" title="Edit" aria-label="Edit ${esc(m.name)}">${icon('pencil-line')}</button><button class="btn sm act done" data-action="med-pause" data-id="${m.id}">${m.paused ? 'Resume' : 'Pause'}</button><button class="x" data-action="med-del" data-id="${m.id}">${icon('trash-2')}</button></div>`).join('') + '</div>' : '<div class="empty">Your medicines and supplements will appear here.</div>';
  const a = adherence();
  $('#medAdherence').textContent = a ? `${a.pct}% taken · 7 days` : '';
  $('#remMeds').checked = S.settings.remMeds;
  renderMedTimes();
}

/* ---- sleep ---- */
let sleepQ = 3;
function renderStars() { $('#sleepQuality').innerHTML = [1, 2, 3, 4, 5].map(i => `<button type="button" class="${i <= sleepQ ? 'on' : ''}" data-action="sleep-q" data-q="${i}" title="${i}/5">${icon('star')}</button>`).join(''); }
function renderSleep() {
  renderStars();
  const t = peek(view); const goal = S.profile ? Number(S.profile.sleepGoal) || 8 : 8;
  const days = lastNDays(7); const hrs = days.map(d => peek(d).sleep?.hours ?? null);
  const logged = hrs.filter(h => h != null);
  const avg = logged.length ? sum(logged) / logged.length : null;
  const debt = sum(logged, h => Math.max(0, goal - h));
  const sl = t.sleep;
  const tips = [];
  if (avg != null && avg < goal - 0.5) tips.push(['clock', 'Go to bed 20–30 min earlier for a week; small shifts stick better than big ones.']);
  if (sl && sl.quality && sl.quality <= 2) tips.push(['moon', 'Poor quality: keep the room dark and cool, and stop screens 30–45 min before bed.']);
  const beds = days.map(d => peek(d).sleep?.bed).filter(Boolean).map(b => { const m = t2m(b); return m < 720 ? m + 1440 : m; });
  if (beds.length >= 3) { const mean = sum(beds) / beds.length; const sd = Math.sqrt(sum(beds, b => (b - mean) ** 2) / beds.length); if (sd > 60) tips.push(['calendar', `Your bedtime varies by ±${r0(sd)} min. A consistent schedule improves sleep quality.`]); }
  if (!tips.length) tips.push(['sunrise', 'Morning sunlight, no caffeine after 4 pm, and a regular wind-down routine help most.']);
  $('#sleepSummary').innerHTML = `<div class="stat-grid">
      <div class="sstat"><div class="v">${sl ? fmtHrs(sl.hours) : '—'}</div><div class="l">${view === today() ? 'Last night' : 'This night'}${sl?.quality ? ' · ' + sl.quality + '/5' : ''}</div></div>
      <div class="sstat"><div class="v">${avg != null ? fmtHrs(avg) : '—'}</div><div class="l">7-day average</div></div>
      <div class="sstat"><div class="v" style="color:${debt > 3 ? 'var(--bad)' : 'inherit'}">${fmtHrs(debt)}</div><div class="l">Sleep debt (week)</div></div>
      <div class="sstat"><div class="v">${sl ? `${fmtT(sl.bed)}–${fmtT(sl.wake)}` : '—'}</div><div class="l">Bed – wake${sl ? ` · <a href="#" data-action="sleep-del" style="color:var(--bad)">delete</a>` : ''}</div></div>
    </div><div class="tips">${tips.map(([ic, x]) => `<div class="prow sq"><div class="pi">${icon(ic === 'clock' ? 'alarm-clock' : ic)}</div><div class="pm"><div class="pt" style="font-weight:500">${x}</div></div></div>`).join('')}</div>`;
  $('#chartSleep').innerHTML = chart(days.map(dayLabel), [{ values: hrs, color: 'var(--c-sleep)' }], [{ values: goal, color: 'var(--lime)', dash: true }], { el: 'chartSleep', h: 150, max: 12 });
  $('#remBed').checked = S.settings.remBed;
  if (S.profile && !$('#sleepBed').dataset.touched) { tset($('#sleepBed'), S.profile.bed || '23:00'); tset($('#sleepWake'), S.profile.wake || '07:00'); }
  updateSleepTimerUI();
}
function updateSleepTimerUI() {
  const st = S.timers.sleep;
  $('#sleepBtn').innerHTML = st ? `${icon('sunrise')} I woke up` : `${icon('moon')} Going to sleep`;
  $('#sleepWatch').textContent = st ? fmtClock(Date.now() - st) : '—';
  $('#sleepBand').classList.toggle('sleeping', !!st);
}

/* ---- mind ---- */
let moodPick = 3, breathKey = 'box', yogaKey = null;
const MOOD_IC = { 1: 'frown', 2: 'annoyed', 3: 'meh', 4: 'smile', 5: 'laugh' };
function renderMind() {
  if (stressWheel) stressWheel.setValue(Number($('#stressIn').value));
  $('#moodPick').innerHTML = MOODS.map(m => `<button class="${m.v === moodPick ? 'on' : ''}" data-action="mood-pick" data-v="${m.v}" title="${m.t}">${icon(MOOD_IC[m.v])}</button>`).join('');
  if (!$('#moodLbl')) $('#moodPick').insertAdjacentHTML('afterend', '<div class="mood-lbl" id="moodLbl"></div>');
  $('#moodLbl').textContent = MOODS[moodPick - 1].t;
  $('#breathPick').innerHTML = Object.entries(BREATHING).map(([k, b]) => `<button class="chip ${k === breathKey ? 'on' : ''}" data-action="breath-pick" data-k="${k}">${esc(b.name)}</button>`).join('');
  if (!breath.running) $('#breathNote').textContent = BREATHING[breathKey].note;
  $('#yogaPick').innerHTML = Object.entries(YOGA_FLOWS).map(([k, f]) => `<button class="chip ${k === yogaKey ? 'on' : ''}" data-action="yoga-pick" data-k="${k}">${esc(f.name)}</button>`).join('');
  if (!yoga.running) renderYogaIdle();
  $('#pranayama').innerHTML = PRANAYAMA.map(([n, d, x]) => `<div class="pr"><b>${esc(n)}</b> <span class="muted">· ${d}</span><div class="small muted">${esc(x)}</div></div>`).join('');
  const t = peek(view);
  $('#mindAdvice').innerHTML = mindAdvice();
  const days = lastNDays(7);
  const avg = (d, k) => { const m = peek(d).moods; return m.length ? sum(m, x => x[k]) / m.length : null; };
  $('#chartMood').innerHTML = chart(days.map(dayLabel), [{ values: days.map(d => avg(d, 'stress')), color: 'var(--bad)' }, { values: days.map(d => { const v = avg(d, 'mood'); return v == null ? null : v * 2; }), color: 'var(--c-mood)' }], [], { el: 'chartMood', h: 170, max: 10 });
  const wkMind = sum(days, d => sum(peek(d).mindful, m => m.min));
  $('#mindfulTotal').textContent = `${r0(wkMind)} mindful min this week`;
  const entries = [...t.moods.map(m => ({ t: m.time, ic: MOOD_IC[m.mood], h: `${MOODS[m.mood - 1].t} mood · stress ${m.stress}/10`, s: [m.note, m.gratitude ? 'Grateful for: ' + m.gratitude : ''].filter(Boolean).map(esc).join(' · ') })),
    ...t.mindful.map(m => ({ t: m.time, ic: 'flower-2', h: `${esc(m.type)}`, s: `${r1(m.min)} min` }))].sort((a, b) => a.t - b.t);
  $('#mindLog').innerHTML = entries.length ? '<div class="sec"><h2>Today\'s entries</h2></div><div class="rows">' + entries.map(e => `<div class="prow sq"><div class="pi">${icon(e.ic)}</div><div class="pm"><div class="pt">${e.h}</div><div class="ps">${hmShow(e.t)}${e.s ? ' · ' + e.s : ''}</div></div></div>`).join('') + '</div>' : '';
}
function mindAdvice() {
  const t = peek(view); const m = t.moods[t.moods.length - 1];
  if (!m) return '<div class="box">Check in once or twice a day. Noticing how you feel is the first step to managing stress.</div>';
  let tips;
  if (m.stress >= 7) tips = ['Try <b>4-7-8 breathing</b> for 3 minutes right now (on the right).', 'Do the <b>Stress relief</b> yoga flow below. Legs-up-the-wall is especially calming.', 'Step outside for a 10-minute walk, and cut down on caffeine today.', 'Write down the one thing worrying you most and one small next step.'];
  else if (m.stress >= 4) tips = ['A 5–10 minute <b>meditation</b> can take the edge off.', 'Try <b>box breathing</b> between tasks.', 'Take a short movement break every hour.'];
  else tips = ['You\'re in a good place. A gratitude note keeps it going.', 'Morning yoga or Surya Namaskar keeps energy steady.'];
  if (m.mood <= 2) tips.push('Reach out to a friend or family member. Even a short chat helps.');
  // persistent high stress / low mood over recent days
  const recent = lastNDays(7, today()).map(d => peek(d).moods).filter(x => x.length);
  const heavy = recent.filter(ms => sum(ms, x => x.stress) / ms.length >= 8 || sum(ms, x => x.mood) / ms.length <= 1.5).length;
  const warn = heavy >= 3 ? `<div class="box warn" style="margin-top:8px">You've had several tough days recently. Talking to someone can really help: a friend, a counsellor, or <b>Tele-MANAS (14416)</b>, India's free 24×7 mental-health helpline.</div>` : '';
  return `<div class="box"><ul style="margin:0;padding-left:18px">${tips.map(x => `<li>${x}</li>`).join('')}</ul></div>${warn}`;
}
function logMindful(type, min) {
  if (min < 0.5) return;
  day(today()).mindful.push({ type, min: r1(min), time: Date.now() }); save(); renderAll();
  toast(`🧘 Logged ${r1(min)} min of ${esc(type)}. Well done.`);
}

/* breathing */
const breath = { running: false, timer: null, tick: null, endAt: 0, start: 0 };
function breathStart() {
  const b = BREATHING[breathKey]; breath.running = true; breath.start = Date.now(); $('#breathBand').classList.add('breathing');
  breath.endAt = Date.now() + Number($('#breathMin').value) * 60000;
  $('#breathBtn').textContent = 'Stop'; $('#breathNote').textContent = b.note;
  const circle = $('#breathCircle'); let idx = 0;
  const step = () => {
    if (!breath.running) return;
    if (Date.now() >= breath.endAt && idx % b.steps.length === 0) { breathStop(true); return; }
    const [label, secs] = b.steps[idx % b.steps.length];
    circle.style.transitionDuration = secs + 's';
    if (label.startsWith('Breathe in')) circle.style.transform = 'scale(1.8)';
    else if (label.startsWith('Breathe out')) circle.style.transform = 'scale(1)';
    let leftS = secs; $('#breathText').textContent = `${label} · ${leftS}`;
    clearInterval(breath.tick);
    breath.tick = setInterval(() => { leftS--; if (leftS > 0) $('#breathText').textContent = `${label} · ${leftS}`; }, 1000);
    idx++; breath.timer = setTimeout(step, secs * 1000);
  };
  step();
}
function breathStop(done) {
  breath.running = false; clearTimeout(breath.timer); clearInterval(breath.tick); $('#breathBand').classList.remove('breathing');
  const c = $('#breathCircle'); c.style.transitionDuration = '1s'; c.style.transform = 'scale(1)';
  $('#breathText').textContent = done ? 'Well done 🌿' : 'Pick an exercise'; $('#breathBtn').textContent = 'Start';
  if (done) chime();
  logMindful(BREATHING[breathKey].name, (Date.now() - breath.start) / 60000);
}

/* meditation */
const medi = { running: false, end: 0, start: 0 };
function meditateToggle() {
  if (medi.running) { medi.running = false; $('#meditateBtn').textContent = 'Start'; $('#medWatch').textContent = fmtMS(Number($('#medMin').value) * 60); logMindful('Meditation', (Date.now() - medi.start) / 60000); return; }
  medi.running = true; medi.start = Date.now(); medi.end = Date.now() + Number($('#medMin').value) * 60000;
  $('#meditateBtn').textContent = 'Stop'; chime();
}
function meditateTick() {
  if (!medi.running) return;
  const left = Math.ceil((medi.end - Date.now()) / 1000);
  $('#medWatch').textContent = fmtMS(left);
  if (left <= 0) { medi.running = false; bell(); $('#meditateBtn').textContent = 'Start'; $('#medWatch').textContent = 'Done 🔔'; logMindful('Meditation', (Date.now() - medi.start) / 60000); }
}

/* yoga */
const yoga = { running: false, paused: false, i: 0, left: 0, start: 0 };
function renderYogaIdle() {
  if (!yogaKey) { $('#yogaPlayer').innerHTML = '<p class="muted small">Pick a flow to see the poses and start a guided session with timers.</p>'; return; }
  const f = YOGA_FLOWS[yogaKey];
  $('#yogaPlayer').innerHTML = `<ol>${f.poses.map(p => `<li>${esc(p[0])} <span>· ${fmtMS(p[1])}</span></li>`).join('')}</ol><button class="btn primary" data-action="yoga-start">${icon('play')} Start guided flow</button>`;
}
function renderYogaRun() {
  const f = YOGA_FLOWS[yogaKey]; const p = f.poses[yoga.i];
  $('#yogaPlayer').innerHTML = `<div class="pose"><div class="small" style="opacity:.8">Pose ${yoga.i + 1} of ${f.poses.length}</div><div class="name">${esc(p[0])}</div><div class="stopwatch">${fmtMS(yoga.left)}</div><div class="tip">${esc(p[2])}</div></div>
  <div class="row"><button class="btn sm" data-action="yoga-pause">${icon(yoga.paused ? 'play' : 'pause')} ${yoga.paused ? 'Resume' : 'Pause'}</button><button class="btn sm" data-action="yoga-next">${icon('skip-forward')} Next</button><button class="btn sm ghost" data-action="yoga-stop">Stop</button></div>
  <ol>${f.poses.map((q, i) => `<li class="${i < yoga.i ? 'done' : i === yoga.i ? 'cur' : ''}">${esc(q[0])}</li>`).join('')}</ol>`;
}
function yogaStart() { yoga.running = true; yoga.paused = false; yoga.i = 0; yoga.left = YOGA_FLOWS[yogaKey].poses[0][1]; yoga.start = Date.now(); yoga.active = 0; chime(); renderYogaRun(); }
function yogaNext() {
  const f = YOGA_FLOWS[yogaKey]; yoga.i++;
  if (yoga.i >= f.poses.length) { yogaFinish(true); return; }
  yoga.left = f.poses[yoga.i][1]; chime(); renderYogaRun();
}
function yogaFinish(done) { yoga.running = false; if (done) bell(); logMindful('Yoga: ' + YOGA_FLOWS[yogaKey].name, yoga.active / 60); renderYogaIdle(); }
function yogaTick() {
  if (!yoga.running || yoga.paused) return;
  yoga.left--; yoga.active++;
  if (yoga.left <= 0) yogaNext(); else { const sw = $('#yogaPlayer .stopwatch'); if (sw) sw.textContent = fmtMS(yoga.left); }
}

/* ---- coach ---- */
const MEAL_IDEAS = [
  ['2 roti + 1 bowl dal + salad', 380, 17, 'vegan'], ['1 bowl rajma + 1 bowl rice + cucumber', 420, 14, 'vegan'],
  ['Paneer bhurji (100 g paneer) + 2 roti', 520, 26, 'veg'], ['2 moong dal chilla + 1 bowl curd', 330, 19, 'veg'],
  ['Grilled chicken (150 g) + sautéed veggies + 1 roti', 430, 49, 'nonveg'], ['Egg bhurji (3 eggs) + 1 roti + salad', 420, 24, 'egg'],
  ['Chana salad: boiled chana, onion, tomato, lemon', 280, 14, 'vegan'], ['Sprouts bowl + 1 glass buttermilk', 150, 9, 'veg'],
  ['Greek yogurt (200 g) + fruit + 1 tbsp seeds', 320, 20, 'veg'], ['Tofu stir-fry (150 g) + 1 bowl brown rice', 400, 20, 'vegan'],
  ['Fish curry + 1 bowl rice', 445, 28, 'nonveg'], ['Soya chunk curry (50 g dry) + 1 roti', 330, 29, 'vegan'],
  ['Vegetable khichdi + 1 bowl curd', 320, 13, 'veg'], ['3 idli + sambar', 280, 11, 'vegan'],
  ['Whey shake (1 scoop in water) + banana', 225, 25, 'veg'], ['2 boiled eggs + 1 fruit', 250, 13, 'egg'],
  ['Roasted chana (handful) + buttermilk', 150, 8, 'veg'], ['Chicken tikka (6 pcs) + mint chutney + salad', 340, 44, 'nonveg'],
  ['Palak paneer + 2 roti', 460, 18, 'veg'], ['Oats with milk + 8 almonds', 320, 13, 'veg'],
];
const DIET_OK = { any: ['vegan', 'veg', 'egg', 'nonveg'], veg: ['vegan', 'veg'], jain: ['vegan', 'veg'], egg: ['vegan', 'veg', 'egg'], vegan: ['vegan'] };
function mealIdeas(maxK) {
  const ok = DIET_OK[S.profile?.diet || 'any'];
  return MEAL_IDEAS.filter(m => ok.includes(m[3]) && m[1] <= maxK).sort((a, b) => b[2] / b[1] - a[2] / a[1]).slice(0, 4);
}
function summaryText(d = view) {
  const p = S.profile; if (!p) return 'No profile set.';
  const t = peek(d), T = targets(d), tot = totals(t);
  const wk = weekBalance(d);
  const sl = t.sleep, lm = t.moods[t.moods.length - 1];
  return [
    `Profile: ${p.name || 'user'}, ${p.gender}, ${p.age} y, ${p.height} cm, ${p.weight} kg (target ${p.target || '-'} kg), activity factor ${p.activity}, goal ${p.goal} (${p.pace}), diet ${p.diet || 'any'}.`,
    `Targets for ${d}: BMR ${r0(T.bmr)}, maintenance ${r0(T.maint)} kcal, calorie target ${r0(T.budget)} kcal, protein ${r0(T.protein)} g, water ${T.water} ml, sleep ${T.sleep} h.`,
    `Eaten: ${r0(tot.kcal)} kcal, P ${r0(tot.p)} g, C ${r0(tot.c)} g, F ${r0(tot.f)} g. Foods: ${t.food.map(f => `${f.name} (${f.txt}, ${r0(f.kcal)} kcal, ${f.meal})`).join('; ') || 'none'}.`,
    `Workouts: ${t.workouts.map(w => `${w.name} ${w.min} min ${w.intensity} (${r0(w.kcal)} kcal)`).join('; ') || 'none'}. Steps ${t.steps || 0}.`,
    `Water ${waterOf(t)} ml. Sleep: ${sl ? `${r1(sl.hours)} h, quality ${sl.quality || '-'}/5` : 'not logged'}. Mood: ${lm ? `${MOODS[lm.mood - 1].t}, stress ${lm.stress}/10` : 'not logged'}. Sugar-free streak ${sugarStreak()} days.`,
    `Medicines today: ${medSlots(d).map(s => `${s.med.name} ${s.tm} ${s.status}`).join('; ') || 'none'}.`,
    `Last 7 days calorie balance vs maintenance: ${wk.map(r => `${r.d}: ${r0(r.bal)}`).join(', ') || 'no data'}.`,
    `Current local time: ${hm(Date.now())}.`,
  ].join('\n');
}
function offlineCoach(q) {
  q = q.toLowerCase();
  const p = S.profile; if (!p) return 'Set up your profile first (Profile tab) so I can give you personalised numbers.';
  const t = peek(view), T = targets(view), tot = totals(t); const left = T.budget - tot.kcal;
  const has = re => re.test(q);
  if (has(/dinner|lunch|breakfast|eat|meal|hungry|snack|food|recipe|cook/)) {
    const ideas = mealIdeas(Math.max(150, left));
    return `You have **${r0(Math.max(0, left))} kcal** left today and need **${r0(Math.max(0, T.protein - tot.p))} g** more protein.\n\nIdeas that fit (${p.diet === 'any' ? 'all diets' : p.diet}):\n` +
      (ideas.length ? ideas.map(m => `- ${m[0]}: ~${m[1]} kcal, ${m[2]} g protein`).join('\n') : '- A bowl of salad or sprouts, or a glass of buttermilk: under 150 kcal.') +
      (left < 150 ? '\n\nYou\'re close to your target. If you\'re hungry, go for high-volume, low-calorie food like salad, soup or cucumber.' : '');
  }
  if (has(/deficit|calorie|surplus|weight|lose|loss|fat|gain|maint/)) {
    const A = analyze(view);
    return `${A.verdict.replace(/<[^>]+>/g, '')}\n\n- Maintenance today: ${r0(T.maint)} kcal\n- Target: ${r0(T.budget)} kcal\n- Eaten: ${r0(tot.kcal)} kcal\n\n${A.bullets.slice(0, 2).map(b => '- ' + b.replace(/<[^>]+>/g, '')).join('\n')}`;
  }
  if (has(/protein/)) return `Protein: **${r0(tot.p)} / ${r0(T.protein)} g**.\nGood sources: paneer (18 g/100 g), soya chunks (26 g/50 g), eggs (6 g each), chicken breast (31 g/100 g), dal (8 g/bowl), Greek yogurt or hung curd (9 g/100 g), sprouts (7 g/bowl), whey (24 g/scoop).`;
  if (has(/water|hydrat|thirst/)) return `Water: **${waterOf(t)} / ${T.water} ml**. Keep a bottle on your desk, drink a glass with every meal, and turn on reminders in the Water tab.`;
  if (has(/sleep|tired|insomnia|nap|rest/)) { const sl = t.sleep; return `${sl ? `Last night: **${fmtHrs(sl.hours)}**. ` : ''}Your goal is ${T.sleep} h.\n- Keep the same wake time every day, weekends too\n- No caffeine after 4 pm; light dinner 2–3 h before bed\n- Dim screens 30–45 min before bed; try the 4-7-8 breath or the "Before bed" yoga flow in Mind`; }
  if (has(/stress|anxi|sad|overwhelm|mood|depress|panic|worried|lonely|angry/)) return `I'm sorry it's a hard time. A few things that help quickly:\n- 3 minutes of **4-7-8 breathing** (Mind tab)\n- A 10-minute walk outside\n- Write down what's on your mind and one small next step\n- Talk to someone you trust\n\nIf it feels heavy or keeps going, please reach out to a professional. In India, **Tele-MANAS (14416)** is free and 24×7.`;
  if (has(/workout|exercise|gym|train|plan|cardio|muscle|run|walk/)) {
    const wkMin = sum(lastNDays(7), d => sum(peek(d).workouts, w => w.min));
    const plan = p.goal === 'gain' ? '- 4 strength days a week (push / pull / legs / upper), 6–12 reps close to failure, add weight each week\n- 2 light cardio sessions (20–30 min)\n- Sleep 8 h and hit your protein'
      : p.goal === 'deficit' ? '- 3 full-body strength sessions a week (to keep muscle while cutting)\n- 150+ min brisk walking or cycling a week\n- 8–10k steps a day'
        : '- 2–3 strength sessions + 150 min moderate cardio a week\n- Yoga or mobility once or twice a week';
    return `This week: **${wkMin} active minutes** (WHO recommends 150+).\n\nSuggested routine for your goal:\n${plan}`;
  }
  if (has(/sugar|sweet|craving|dessert|chocolate|mithai/)) return `Sugar-free streak: **${sugarStreak()} days** (best ${Math.max(sugarBest(), sugarStreak())}).\nCraving tips: eat fruit (banana, dates or apple), have protein with each meal, drink water first, and wait 10 minutes. Cravings usually pass.`;
  if (has(/med|tablet|pill|dose|supplement/)) { const s = medSlots(view); return s.length ? `Today's doses:\n${s.map(x => `- ${fmtT(x.tm)} ${x.med.name}: ${x.status}`).join('\n')}` : 'No medicines set up. Add them in the Medicines tab to get reminders.'; }
  const A = analyze(view);
  return `Here's your day so far:\n- ${A.verdict.replace(/<[^>]+>/g, '')}\n- Water ${waterOf(t)}/${T.water} ml\n- Active ${r0(T.exMin)} min\n- Sugar-free ${sugarStreak()} days\n\nAsk me about meals, protein, workouts, sleep, stress or your deficit. For open-ended questions, connect a free AI in Profile.`;
}
function renderCoach() {
  $('#coachMode').textContent = aiReady() ? `AI · ${S.settings.ai.provider} · ${S.settings.ai.model || PROVIDERS[S.settings.ai.provider].model}` : 'Offline coach · connect a free AI in Profile';
  const msgs = S.chat.length ? S.chat : [{ role: 'assistant', content: `Hi${S.profile?.name ? ' ' + S.profile.name.split(' ')[0] : ''}! I'm your coach. I can see today's food, workouts, water, sleep and mood. Ask me things like "what should I eat for dinner?" or "am I in a deficit?".` }];
  $('#chat').innerHTML = msgs.map((m, i) => `<div class="msg ${m.role === 'user' ? 'user' : 'bot'}" data-row="c-${i}-${m.content.length}">${m.role === 'user' ? esc(m.content) : md(m.content)}</div>`).join('') + (chatBusy ? '<div class="msg bot typing pop"><span class="typing-dots"><i></i><i></i><i></i></span></div>' : '');
  FX.settle($('#chat'));
  $('#chat').scrollTo({ top: 1e9, behavior: FX.reduced() ? 'auto' : 'smooth' });
  const chips = ['Am I in a calorie deficit today?', 'Suggest a high-protein dinner within my calories', 'Plan my workouts for this week', "I'm feeling stressed", 'How can I sleep better?'];
  $('#coachChips').innerHTML = chips.map(c => `<button class="chip" data-action="chat-chip" data-q="${esc(c)}">${esc(c)}</button>`).join('');
}
let chatBusy = false;
async function chatSend(q) {
  q = (q || '').trim(); if (!q || chatBusy) return;
  S.chat.push({ role: 'user', content: q }); $('#chatIn').value = '';
  if (aiReady()) {
    chatBusy = true; renderCoach();
    const sys = `You are a warm, practical health and fitness coach inside the user's "Daily Tracker" app. Use the user's data below to give specific, numeric, actionable advice. Keep replies under 180 words unless asked for detail. Prefer Indian food examples and respect the user's diet. Never recommend eating below 1200 kcal (women) or 1500 kcal (men), crash diets, or skipping prescribed medicines; for symptoms, medicine questions or medical issues, advise seeing a doctor. If the user seems in distress, be kind and mention Tele-MANAS (14416, India, free, 24x7). Use simple markdown (bold, bullet lists).\n\nUSER DATA:\n${summaryText(view)}`;
    try { const out = await aiCall(S.chat.slice(-12).map(m => ({ role: m.role, content: m.content })), sys); S.chat.push({ role: 'assistant', content: out.trim() }); }
    catch (e) { S.chat.push({ role: 'assistant', content: `⚠ AI error: ${e.message}\n\nOffline answer:\n${offlineCoach(q)}` }); }
    chatBusy = false;
  } else S.chat.push({ role: 'assistant', content: offlineCoach(q) });
  S.chat = S.chat.slice(-40); save(); renderCoach();
}

/* ---- profile ---- */
let pfDirty = false, aiDirty = false;   // unsaved edits in the profile or AI forms survive re-renders (keyboard, app switch)
const PF = { pName: 'name', pGender: 'gender', pAge: 'age', pHeight: 'height', pWeight: 'weight', pTarget: 'target', pActivity: 'activity', pGoal: 'goal', pPace: 'pace', pWake: 'wake', pBed: 'bed', pSleepGoal: 'sleepGoal', pDiet: 'diet' };
function renderProfile() {
  const p = S.profile || {};
  if (!pfDirty) for (const [id, k] of Object.entries(PF)) if (p[k] != null && document.activeElement !== $('#' + id)) { const el = $('#' + id); if (el.dataset.pick === 'time') tset(el, p[k]); else el.value = p[k]; }
  const a = S.settings.ai;
  if (!aiDirty) { $('#aiProvider').value = a.provider; $('#aiKey').value = a.key; $('#aiModel').value = a.model; $('#aiBase').value = a.base; }
  aiFieldHints();
  $('#remSound').checked = S.settings.sound;
  $('#clockSel').value = S.settings.clock;
  renderRing();
  if (Native.on) Native.status().then(st => {
    if (!st) return;
    // phones that close apps in the background unless you allow it
    const strict = /xiaomi|redmi|poco|oppo|realme|vivo|iqoo|oneplus|huawei|honor|meizu|asus|tecno|infinix|itel|lenovo|motorola|samsung/i.test(st.maker || '');
    const row = (ok, text, fix) => `<div class="chk ${ok ? 'ok' : 'bad'}">${icon(ok ? 'circle-check-big' : 'info')}<span>${text}</span>${!ok && fix ? fix : ''}</div>`;
    const btn = (label, action, which) => `<button class="link" data-action="${action}"${which ? ` data-which="${which}"` : ''}>${label}</button>`;
    const vol = st.alarmMax ? Math.round(st.alarmVolume / st.alarmMax * 100) : null;
    $('#notifStatus').innerHTML = `<div class="chk-title">Reminder check</div>`
      + row(st.notifications && st.channel, st.notifications && st.channel ? 'Notifications are on' : 'Notifications are off, so you won\'t see reminders', st.notifications ? btn('Turn on', 'open-settings', 'notifications') : btn('Allow', 'enable-notif'))
      + row(st.exact, st.exact ? 'Rings on the exact minute' : 'Exact timing is off: reminders may be late and quieter', btn('Turn on', 'open-settings', 'exact'))
      + row(st.battery, st.battery ? 'Battery saving won\'t stop reminders' : 'Battery saving can delay or silence reminders', btn('Allow', 'open-settings', 'battery'))
      + (vol == null ? '' : row(vol > 0, vol > 0 ? `Alarm volume ${vol}%` : 'Alarm volume is off, so reminders will be silent', ''))
      + remRows(st)
      + (strict ? `<div class="chk tip">${icon('info')}<span>${/samsung/i.test(st.maker || '')
        ? `On Samsung phones, open ${btn('App settings', 'open-settings', 'app')} → Battery → <b>Unrestricted</b>, and make sure Daily Tracker isn't listed under Settings → Battery → Background usage limits → <b>Sleeping apps</b>.`
        : `On ${esc((st.maker || '').replace(/^./, c => c.toUpperCase()))} phones, also open ${btn('App settings', 'open-settings', 'app')}, turn on <b>Autostart</b> (if you see it) and set battery use to <b>No restrictions</b>.`}</span></div>` : '')
      + remNext(st) + remHistory(st);
  });
  else $('#notifStatus').textContent = !('Notification' in window) ? 'This browser does not support notifications; you\'ll get in-app pop-ups.' : `Notification permission: ${Notification.permission}.`;
  if (!S.profile) { $('#profileNumbers').innerHTML = `<p class="band-sub">Fill in your details to see BMI, BMR, maintenance calories and targets.</p><button class="btn primary" data-action="wizard-open">${icon('sparkles')} Guided setup</button>`; $('#chartWeight').innerHTML = ''; return; }
  $('#wtIn').dataset.def = p.weight || 60;
  const T = targets(view); const hM = p.height / 100; const bmi = p.weight / (hM * hM);
  const cat = bmi < 18.5 ? 'Underweight' : bmi < 23 ? 'Healthy' : bmi < 25 ? 'Healthy (≥23 is overweight on the Asian cut-off)' : bmi < 30 ? 'Overweight' : 'Obese';
  const lo = 18.5 * hM * hM, hi = 24.9 * hM * hM;
  let eta = '';
  if (p.target && T.adj && Math.sign(p.target - p.weight) === Math.sign(T.goalBase - T.base) && p.target !== p.weight) {
    const weeks = Math.abs(p.target - p.weight) * 7700 / Math.abs(T.goalBase - T.base) / 7; eta = `<div class="num"><div class="v">~${r0(weeks)} wk</div><div class="l">to reach ${p.target} kg</div></div>`;
  }
  $('#profileNumbers').innerHTML = `<div class="numgrid">
    <div class="num lime"><div class="v"><span data-num="${r0(T.goalBase)}" data-k="pn-target">${r0(T.goalBase)}</span> kcal</div><div class="l">Daily target ${T.adj ? `(${T.adj > 0 ? '+' : ''}${T.adj})` : ''}</div></div>
    <div class="num"><div class="v">${r1(bmi)}</div><div class="l">BMI · ${cat}</div></div>
    <div class="num"><div class="v" data-num="${r0(T.bmr)}" data-k="pn-bmr">${r0(T.bmr)}</div><div class="l">BMR kcal</div></div>
    <div class="num"><div class="v" data-num="${r0(T.base)}" data-k="pn-base">${r0(T.base)}</div><div class="l">Maintenance kcal</div></div>
    <div class="num"><div class="v">${r0(T.protein)} g</div><div class="l">Protein target</div></div>
    <div class="num"><div class="v">${(T.water / 1000).toFixed(1)} L</div><div class="l">Water target</div></div>
    <div class="num"><div class="v">${r0(lo)}–${r0(hi)} kg</div><div class="l">Healthy weight range</div></div>${eta}</div>
    <p class="numnote">Workout calories are added on top of your target on days you exercise.${T.floored ? ' Your target is held at a safe minimum.' : ''}</p>`;
  const days = lastNDays(30, today()); const wts = days.map(d => S.days[d]?.weight ?? null);
  const have = wts.filter(x => x != null);
  $('#chartWeight').innerHTML = have.length ? chart(days.map((d, i) => i % 5 === 4 ? String(pdate(d).getDate()) : ''), [], [{ values: wts, color: 'var(--purple)', dots: true }].concat(p.target ? [{ values: Number(p.target), color: 'var(--lime)', dash: true }] : []), { el: 'chartWeight', h: 150, min: Math.floor(Math.min(...have, p.target || 999) - 2), max: Math.ceil(Math.max(...have, p.target || 0) + 2) }) : '<p class="muted small">Log your weight now and then to see the trend.</p>';
}
function aiFieldHints() {
  const pv = $('#aiProvider').value; const P = PROVIDERS[pv];
  $('#aiModel').placeholder = P ? (P.model || 'model name') : '';
  $('#aiBase').placeholder = P ? (P.base || 'https://…/v1') : '';
  $('#aiBase').closest('label').classList.toggle('hidden', pv === 'gemini' || pv === 'none');
  $('#aiKey').closest('label').classList.toggle('hidden', pv === 'none' || pv === 'ollama');
  $('#aiModel').closest('label').classList.toggle('hidden', pv === 'none');
}

function renderAll() {
  refreshTimeInputs();
  renderTop(); renderDashboard(); renderFood(); renderFoodPreview(); renderWorkout(); renderWater(); renderMeds(); renderSleep(); renderMind(); renderProfile();
  if (currentTab === 'coach') renderCoach();
  FX.settle();
  syncPicks();
}

/* ---------------- actions ---------------- */
function renderRing() {
  const r = S.settings.ring, own = r.tone === 'custom' && r.file;
  $('#ringOpts').classList.toggle('off', !S.settings.sound);
  const dur = r.fileDur ? ` · ${Math.floor(r.fileDur / 60)}:${String(r.fileDur % 60).padStart(2, '0')}` : '';
  $('#ringTones').innerHTML = Ring.TONES.map(t => `<button class="tone ${r.tone === t.id ? 'on' : ''}" data-action="ring-tone" data-t="${t.id}" aria-pressed="${r.tone === t.id}"><span class="tp">${icon('play')}</span>${esc(t.name)}</button>`).join('')
    + `<button class="tone own ${own ? 'on' : ''}" data-action="ring-own" aria-pressed="${!!own}"><span class="tp">${icon('music')}</span><span class="tn">${r.file ? esc(r.file) + `<small>${dur}</small>` : 'Your own sound…'}</span></button>`
    + (r.file ? `<div class="own-acts"><button class="link" data-action="ring-own-pick">${icon('file-audio')} Choose another file</button><button class="link danger" data-action="ring-own-remove">${icon('trash-2')} Remove</button></div>` : '');
  $('#ringVol').value = r.volume; $('#ringVolVal').textContent = r.volume + '%';
  $('#ringKeep').checked = r.keep; $('#ringVib').checked = r.vibrate;
}
function previewRing(tone) {
  const r = S.settings.ring;
  if (Ring.isRinging() && $('#ringTones').dataset.playing === tone) { Ring.stop(); return; }
  $('#ringTones').dataset.playing = tone;
  Ring.play({ tone, volume: r.volume / 100, preview: true, onStop: () => { delete $('#ringTones').dataset.playing; $$('#ringTones .tone').forEach(b => b.classList.remove('playing')); } });
  $$('#ringTones .tone').forEach(b => b.classList.toggle('playing', (b.dataset.t || 'custom') === tone));
}
function addWater(ml, d = view) {
  if (!(ml > 0)) return;
  const T0 = targets(d), before = waterOf(peek(d));
  day(d).water.push({ ml: r0(ml), t: Date.now() }); save(); renderAll();
  const b = $('#bottle'); if (b && !FX.reduced()) { b.classList.remove('splash-anim'); void b.offsetWidth; b.classList.add('splash-anim'); }
  FX.buzz(10);
  if (T0 && before + ml >= T0.water && before < T0.water) { toast('🎉 Water goal reached for today!'); FX.confetti({ n: 110 }); } else toast(`💧 +${r0(ml)} ml`);
}
function markSugar(d, how) {
  const prev = S.sugar.slips[d];
  if (prev === 'manual' || (prev && how === 'auto')) return;
  S.sugar.slips[d] = how; save();
  if (how === 'manual') toast('Streak reset. Tomorrow is a fresh start 💪', { label: 'Undo', fn: () => { if (prev) S.sugar.slips[d] = prev; else delete S.sugar.slips[d]; save(); renderAll(); } }, 6000);
}
const ACTIONS = {
  'meal-pick': el => { $('#mealSel').value = el.dataset.m; renderFood(); if (pending) { pending.meal = el.dataset.m; renderFoodPreview(); } },
  'wo-type': el => { $('#woType').value = el.dataset.id; renderWorkout(); },
  'wo-pick': el => { const p = parseWoText($('#woSearch').value); chooseWo(el.dataset.id, p); },
  'wo-find': async el => {
    const raw = $('#woSearch').value.trim(); if (!raw) { toast('Type a workout first, e.g. pickleball or 45 min garba'); $('#woSearch').focus(); return; }
    const p = parseWoText(raw), m = woMatches(p.q);
    if (!(el && el.dataset.ai) && m.length && m[0].score >= 2) { chooseWo(m[0].id, p); toast(`${esc(exById(m[0].id).name)} selected`); return; }
    if (!aiReady()) { if (m.length) { chooseWo(m[0].id, p); return; } woOffline(p.q || raw); return; }
    $('#woFound').innerHTML = `<div class="wo-hint">${icon('sparkles')} Asking the AI about “${esc(raw)}”…</div>`;
    try {
      const r = await aiWorkout(raw);
      const c = addCustomWo(r.name, r.met); save();
      chooseWo(c.id, { min: p.min || r.minutes, intensity: p.intensity || r.intensity });
      toast(`✨ ${esc(c.name)}: MET ${c.met}. Saved to your activities.`);
    } catch (e) {
      toast(`AI couldn't estimate it (${esc(e.message)}). Pick how hard it was instead.`);
      woOffline(p.q || raw);
    }
  },
  'wo-custom': el => {
    const c = addCustomWo(el.dataset.name, Number(el.dataset.met)); save();
    chooseWo(c.id, parseWoText($('#woSearch').value));
    toast(`${esc(c.name)} added to your activities`);
  },
  'wo-int': el => { $('#woInt').value = el.dataset.k; renderWorkout(); },
  'wo-min': el => setWoMin((Number($('#woMin').value) || 0) + Number(el.dataset.d), true),
  'wizard-open': () => wizardOpen(),
  'wiz-skip': () => wizardClose(),
  'wiz-back': () => { if (wiz.step > 0) { wiz.step--; renderWizard('back'); } },
  'wiz-next': () => { if (wiz.step < WIZ_STEPS.length - 1) { wiz.step++; renderWizard('fwd'); FX.buzz(6); } else wizardFinish(); },
  'wiz-set': el => { wiz.d[el.dataset.k] = el.dataset.v; renderWizard(); },
  'wiz-bump': el => { const k = el.dataset.k; const v = clamp(Math.round((Number(wiz.d[k]) + Number(el.dataset.d)) * 10) / 10, Number(el.dataset.min), Number(el.dataset.max)); wiz.d[k] = v; const r = $(`#wizInner input[data-wk="${k}"]`); if (r) r.value = v; const sp = $(`#wizInner [data-wv="${k}"]`); if (sp) sp.textContent = v; },
  'goto': el => goTab(el.dataset.tab),
  'prev-day': () => changeDay(addDays(view, -1)),
  'next-day': () => changeDay(addDays(view, 1)),
  'ring-tone': el => { S.settings.ring.tone = el.dataset.t; save(); renderRing(); previewRing(el.dataset.t); Native.applyRing(); },
  'ring-own': () => { if (!S.settings.ring.file) { $('#ringFile').click(); return; } S.settings.ring.tone = 'custom'; save(); renderRing(); previewRing('custom'); Native.applyRing(); },
  'ring-own-pick': () => $('#ringFile').click(),
  'ring-own-remove': async () => { await Ring.removeCustom(); if (Native.on) await Native.removeOwnSound().catch(() => {}); Object.assign(S.settings.ring, { file: '', fileDur: 0 }); if (S.settings.ring.tone === 'custom') S.settings.ring.tone = 'chime'; save(); Ring.stop(); renderRing(); toast('Your own sound was removed.'); },
  'ring-test': () => { if (Native.on) { Native.test().catch(e => toast(esc(e.message || String(e)))); return; } Ring.stop(); setTimeout(() => notify('🔔 Test reminder', 'This is how your reminders will look and sound.', null, { test: true }), 150); },
  'alarm-stop': () => closeAlarm(false),
  'alarm-snooze': () => { const a = alarms[alarms.length - 1]; if (a) { S.settings.snoozed.push({ at: Date.now() + 10 * 60000, title: a.title, body: a.body, tab: a.tab, key: a.key, keys: a.keys, day: a.day }); save(); toast('Snoozed for 10 minutes.'); } closeAlarm(false); },
  'alarm-taken': () => { const a = alarms[alarms.length - 1]; const keys = a ? (a.keys && a.keys.length ? a.keys : a.key ? [a.key] : []) : []; if (keys.length) { const d = day(a.day || today()); for (const k of keys) d.meds[k] = Date.now(); save(); renderAll(); FX.buzz(12); toast('Marked as taken. 💪'); } closeAlarm(false); },
  'alarm-water': () => { addWater(250, today()); closeAlarm(false); },
  'go-today': () => { const t = today(); if (view !== t) changeDay(t); else centerStrip(t, true); setTimeout(updateTodayBtn, 600); },
  'open-cal': () => openCalendar(),
  'day': el => changeDay(el.dataset.d),
  'pick': el => openPickFor(el),
  'toggle-theme': () => { S.settings.theme = S.settings.theme === 'dark' ? 'light' : 'dark'; save(); renderAll(); },
  'next-quote': () => { quoteOffset++; renderQuote(true); },
  'modal-close': () => closeModal(),

  // food
  'parse-food': async () => {
    const txt = $('#foodPrompt').value.trim(); if (!txt) { toast('Type what you ate first.'); return; }
    const meal = $('#mealSel').value;
    let res;
    if (aiReady() && S.settings.aiFood) {
      pending = { loading: true, items: [], unknown: [], meal }; renderFoodPreview();
      try { res = await aiParseFood(txt); } catch (e) { toast('AI failed (' + esc(e.message) + '); used the built-in database instead.'); res = parseFoodText(txt); }
    } else {
      res = parseFoodText(txt);
      if (res.unknown.length && aiReady()) {
        pending = { loading: true, items: [], unknown: [], meal }; renderFoodPreview();
        try { const r2 = await aiParseFood(res.unknown.join(', ')); res.items.push(...r2.items); res.unknown = []; } catch (e) { /* keep unknowns */ }
      }
    }
    pending = { ...res, meal, id: uid() }; renderFoodPreview();
  },
  'preview-del': el => FX.leave(el.closest('.prow'), () => { if (!pending) return; pending.items.splice(Number(el.dataset.i), 1); renderFoodPreview(); }),
  'qty-pick': el => {
    if (!pending) return; const i = Number(el.dataset.i), it = pending.items[i]; if (!it) return;
    const grams = it.kind === 'db' && (MASS_UNITS.has(it.unit) || (!it.unit && it.food.unit === 'g' && it.qty >= 10));
    const values = grams ? Wheel.range(10, 1000, 10).map(x => x.v) : [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30];
    const unit = grams ? (it.unit === 'ml' || it.unit === 'l' ? 'ml' : 'g') : it.kind === 'ai' ? '× portion' : (it.kind === 'db' && it.food.unit === 'g' && !it.unit) ? '× 100 g' : plural(singular(it.unit || it.food.unit), 2);
    Picker.list({ title: it.name, values, value: it.kind === 'ai' ? it.mult : it.qty, unit, fmt: v => fmtQ(v), onDone: v => {
      if (it.kind === 'ai') { it.mult = v; it.kcal = it.base.kcal * v; it.p = it.base.p * v; it.c = it.base.c * v; it.f = it.base.f * v; if (it.water) it.water = r0((it.baseWater ??= it.water) * v); }
      else pending.items[i] = makeDbItem(it.food, v, grams ? (it.unit || 'g') : it.unit, it.size);
      renderFoodPreview(); FX.buzz(8);
    } });
  },
  'preview-cancel': () => { pending = null; renderFoodPreview(); },
  'preview-add': () => {
    if (!pending) return;
    const t = day(view); let sugary = false, water = 0, n = 0;
    for (const it of pending.items) {
      if (it.water) { water += it.water; continue; }
      t.food.push({ id: uid(), meal: pending.meal, name: it.name, txt: it.txt, kcal: r1(it.kcal), p: r1(it.p), c: r1(it.c), f: r1(it.f), sugary: !!it.sugary, src: it.kind, time: Date.now() });
      if (it.sugary) sugary = true; n++;
    }
    if (water) t.water.push({ ml: water, t: Date.now() });
    if (sugary) markSugar(view, 'auto');
    pending = null; $('#foodPrompt').value = ''; save(); renderAll();
    toast(`✅ Added ${n} item${n === 1 ? '' : 's'}${water ? ` and ${water} ml water` : ''}${sugary ? '. Sugary item logged, so your streak resets' : ''}.`);
  },
  'unknown-custom': el => { $('#cfName').value = el.dataset.name; $('#cfKcal').focus(); },
  'del-food': el => FX.leave(el.closest('.prow'), () => {
    const t = day(view); const i = t.food.findIndex(f => f.id === el.dataset.id); if (i < 0) return;
    const [removed] = t.food.splice(i, 1); recheckAutoSlip(view); save(); renderAll();
    toast(`Deleted ${esc(removed.name)}`, { label: 'Undo', fn: () => { t.food.splice(i, 0, removed); if (removed.sugary) markSugar(view, 'auto'); save(); renderAll(); } });
  }),
  'add-custom-food': () => {
    const name = $('#cfName').value.trim(), k = Number($('#cfKcal').value);
    if (!name || !(k >= 0) || $('#cfKcal').value === '') { toast('Enter a name and calories.'); return; }
    const unit = ($('#cfUnit').value.trim() || 'serving').toLowerCase();
    const c = { name, unit, g: UNIT_GRAMS[unit] || 100, k, p: Number($('#cfP').value) || 0, c: Number($('#cfC').value) || 0, f: Number($('#cfF').value) || 0, sugary: $('#cfSugar').checked };
    if ($('#cfSave').checked) { S.customFoods = S.customFoods.filter(x => x.name.toLowerCase() !== name.toLowerCase()); S.customFoods.push(c); buildFoodIndex(); }
    day(view).food.push({ id: uid(), meal: $('#mealSel').value, name, txt: `1 ${unit}`, kcal: k, p: c.p, c: c.c, f: c.f, sugary: c.sugary, src: 'custom', time: Date.now() });
    if (c.sugary) markSugar(view, 'auto');
    ['cfName', 'cfKcal', 'cfP', 'cfC', 'cfF'].forEach(id => { $('#' + id).value = ''; }); $('#cfSugar').checked = false;
    if (pending) { pending.unknown = pending.unknown.filter(u => u !== name.toLowerCase()); }
    save(); renderAll(); toast(`✅ Added ${esc(name)}${$('#cfSave').checked ? ' (saved for next time)' : ''}`);
  },

  // workouts
  'add-workout': () => {
    if (!S.profile) { toast('Set up your profile first.'); goTab('profile'); return; }
    const min = Number($('#woMin').value); if (!(min > 0)) { toast('Enter workout minutes.'); return; }
    const type = $('#woType').value, intensity = $('#woInt').value; const ex = exById(type) || EXERCISES[EXERCISES.length - 1];
    const w = { id: uid(), type, name: ex.name, met: ex.met, min, intensity, note: $('#woNote').value.trim(), time: Date.now() };
    w.kcal = r0(exKcal(w, S.profile.weight));
    day(view).workouts.push(w); $('#woNote').value = ''; save(); renderAll();
    FX.burstFrom($('[data-action="add-workout"]'), 50);
    toast(`🏋️ ${esc(ex.name)}: ${min} min, ~${w.kcal} kcal`);
  },
  'del-workout': el => FX.leave(el.closest('.prow'), () => { const t = day(view); t.workouts = t.workouts.filter(w => w.id !== el.dataset.id); save(); renderAll(); }),
  'save-steps': () => { day(view).steps = Math.max(0, r0(Number($('#stepsIn').value))); save(); renderAll(); toast('👣 Steps saved'); },
  'workout-timer': () => {
    if (S.timers.workout) {
      const min = Math.max(1, Math.round((Date.now() - S.timers.workout) / 60000));
      S.timers.workout = null; save(); setWoMin(min, true); updateTimers();
      toast(`⏱ ${min} min recorded. Pick the type and tap "Add workout".`);
    } else { S.timers.workout = Date.now(); save(); updateTimers(); toast('⏱ Workout timer started. You can leave this page; it keeps counting.'); }
  },

  // water & sugar
  'water': el => { FX.floatFrom(el, '+' + el.dataset.ml + ' ml', 'water'); addWater(Number(el.dataset.ml)); },
  'water-custom': el => Picker.number({ title: 'Add water', min: 50, max: 2000, step: 50, value: 300, unit: 'ml', onDone: v => { FX.floatFrom(el, '+' + v + ' ml', 'water'); addWater(v); } }),
  'water-undo': () => { const t = day(view); if (t.water.length) { const w = t.water.pop(); save(); renderAll(); toast(`Removed ${w.ml} ml`); } },
  'sugar-slip': () => { markSugar(view, 'manual'); renderAll(); const st = $('#sugarStreak'); if (st && !FX.reduced()) { st.classList.remove('shake'); void st.offsetWidth; st.classList.add('shake'); } FX.buzz(30); },
  'sugar-set-start': () => { const v = $('#sugarSince').value; if (v && v <= today()) { S.sugar.start = v; save(); renderAll(); toast('Streak start date updated'); } },

  // meds
  'add-med': () => {
    const name = $('#medName').value.trim();
    const times = $('#medTimes').value.split(/[,\s]+/).map(s => s.trim()).filter(Boolean).map(s => { const m = s.match(/^(\d{1,2})(?::|\.)?(\d{2})?\s*(am|pm)?$/i); if (!m) return null; let h = Number(m[1]); const mi = Number(m[2] || 0); if (m[3]) { const pm = m[3].toLowerCase() === 'pm'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; } return h < 24 && mi < 60 ? `${pad(h)}:${pad(mi)}` : null; });
    if (!name || !times.length || times.includes(null)) { toast('Add a name and at least one reminder time.'); return; }
    const newTimes = [...new Set(times)].sort();
    const editing = medEditId && S.meds.find(m => m.id === medEditId);
    if (editing) {
      // a dose already ticked off today stays ticked when its time moves
      const gone = editing.times.filter(t => !newTimes.includes(t)), added = newTimes.filter(t => !editing.times.includes(t));
      const d = peek(today());
      gone.forEach((t, i) => { const was = d.meds[`${editing.id}@${t}`]; if (was && added[i]) { delete d.meds[`${editing.id}@${t}`]; d.meds[`${editing.id}@${added[i]}`] = was; } });
      Object.assign(editing, { name, dose: $('#medDose').value.trim(), times: newTimes, note: $('#medNote').value.trim() });
      medEditDone(); save(); renderAll(); toast(`💊 ${esc(name)} updated`);
      return;
    }
    S.meds.push({ id: uid(), name, dose: $('#medDose').value.trim(), times: newTimes, note: $('#medNote').value.trim(), created: today() });
    ['medName', 'medDose', 'medTimes', 'medNote'].forEach(id => { $('#' + id).value = ''; }); save(); renderAll(); toast(`💊 ${esc(name)} added`);
    askNotifOnce();
  },
  'med-edit': el => {
    const m = S.meds.find(x => x.id === el.dataset.id); if (!m) return;
    medEditId = m.id;
    $('#medName').value = m.name; $('#medDose').value = m.dose || ''; $('#medNote').value = m.note || ''; $('#medTimes').value = m.times.join(',');
    $('#medFormTitle').textContent = `Edit ${m.name}`; $('#medSave').innerHTML = `${icon('check')} Save changes`; $('#medCancel').classList.remove('hidden');
    renderMedTimes();
    const band = $('#medFormTitle').closest('.band'); band.classList.add('editing'); band.scrollIntoView({ behavior: FX.reduced() ? 'auto' : 'smooth', block: 'center' });
  },
  'med-edit-cancel': () => medEditDone(),
  'med-take': el => {
    justTaken = el.dataset.key; day(view).meds[el.dataset.key] = Date.now(); save(); renderAll(); FX.buzz(12);
    const all = medSlots(view); if (all.length > 1 && all.every(x => x.taken)) { FX.confetti({ n: 90 }); toast('All of today\'s doses taken. 💪'); }
  },
  'med-time-add': () => Picker.time({ title: 'Reminder time', value: '08:00', onDone: v => {
    const cur = $('#medTimes').value.split(',').map(x => x.trim()).filter(Boolean); if (!cur.includes(v)) cur.push(v); cur.sort();
    $('#medTimes').value = cur.join(','); renderMedTimes();
  } }),
  'med-time-del': el => { $('#medTimes').value = $('#medTimes').value.split(',').map(x => x.trim()).filter(x => x && x !== el.dataset.t).join(','); renderMedTimes(); },
  'med-untake': el => { delete day(view).meds[el.dataset.key]; save(); renderAll(); },
  'med-pause': el => { const m = S.meds.find(x => x.id === el.dataset.id); if (m) { m.paused = !m.paused; save(); renderAll(); } },
  'med-del': el => { const m = S.meds.find(x => x.id === el.dataset.id); if (!m) return; const row = el.closest('.prow'); confirmBox(`Delete <b>${esc(m.name)}</b> from your list?`, 'Delete', () => FX.leave(row, () => { S.meds = S.meds.filter(x => x.id !== m.id); if (medEditId === m.id) medEditDone(); save(); renderAll(); })); },

  // sleep
  'sleep-toggle': () => {
    if (!S.timers.sleep) { S.timers.sleep = Date.now(); save(); updateTimers(); updateSleepTimerUI(); toast('🌙 Sleep timer started. Good night!'); return; }
    const start = S.timers.sleep, end = Date.now(); const hours = (end - start) / 3600000;
    S.timers.sleep = null; save(); updateTimers(); updateSleepTimerUI();
    if (hours < 0.25) { toast('Less than 15 min, so this wasn\'t saved as sleep.'); return; }
    const d = dstr(new Date(end));
    showModal(`<h3>Good morning ☀️</h3><p>You slept <b>${fmtHrs(hours)}</b> (${hmShow(start)} → ${hmShow(end)}). How well did you sleep?</p><div class="stars" id="wakeStars">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-q="${i}">${icon('star')}</button>`).join('')}</div><div class="row" style="justify-content:flex-end"><button class="btn primary" id="wakeSave">Save</button></div>`);
    let q = 3; const paint = () => $$('#wakeStars button').forEach(b => b.classList.toggle('on', Number(b.dataset.q) <= q)); paint();
    $$('#wakeStars button').forEach(b => b.onclick = () => { q = Number(b.dataset.q); paint(); });
    $('#wakeSave').onclick = () => { day(d).sleep = { bed: hm(start), wake: hm(end), hours: Math.round(hours * 100) / 100, quality: q, source: 'timer' }; save(); closeModal(); renderAll(); toast('😴 Sleep saved'); };
  },
  'sleep-manual': () => {
    const bed = tval($('#sleepBed')), wake = tval($('#sleepWake')); if (!bed || !wake) return;
    const mins = ((t2m(wake) - t2m(bed)) + 1440) % 1440;
    if (mins < 15) { toast('Check the times: that\'s less than 15 minutes.'); return; }
    day(view).sleep = { bed, wake, hours: Math.round(mins / 60 * 100) / 100, quality: sleepQ, source: 'manual' }; save(); renderAll();
    toast(`😴 Saved ${fmtHrs(mins / 60)} for ${shortDate(view)}`);
  },
  'sleep-q': el => { sleepQ = Number(el.dataset.q); renderStars(); },
  'sleep-del': () => { day(view).sleep = null; save(); renderAll(); },

  // mind
  'mood-pick': el => { moodPick = Number(el.dataset.v); renderMind(); },
  'save-mood': () => {
    day(view).moods.push({ mood: moodPick, stress: Number($('#stressIn').value), note: $('#moodNote').value.trim(), gratitude: $('#gratitude').value.trim(), time: Date.now() });
    $('#moodNote').value = ''; $('#gratitude').value = ''; save(); renderAll(); toast('🧘 Check-in saved');
  },
  'breath-pick': el => { if (breath.running) return; breathKey = el.dataset.k; renderMind(); },
  'breath-toggle': () => { if (breath.running) breathStop(false); else breathStart(); },
  'meditate-toggle': () => meditateToggle(),
  'yoga-pick': el => { if (yoga.running) return; yogaKey = el.dataset.k; renderMind(); },
  'yoga-start': () => yogaStart(),
  'yoga-pause': () => { yoga.paused = !yoga.paused; renderYogaRun(); },
  'yoga-next': () => yogaNext(),
  'yoga-stop': () => yogaFinish(false),

  // coach
  'chat-send': () => chatSend($('#chatIn').value),
  'chat-chip': el => chatSend(el.dataset.q),
  'chat-clear': () => { S.chat = []; save(); renderCoach(); },

  // profile
  'save-profile': () => {
    const p = {};
    for (const [id, k] of Object.entries(PF)) p[k] = tval($('#' + id));
    for (const k of ['age', 'height', 'weight', 'target', 'sleepGoal']) p[k] = p[k] === '' ? null : Number(p[k]);
    if (!(p.age >= 13 && p.age <= 100) || !(p.height >= 100 && p.height <= 250) || !(p.weight >= 25 && p.weight <= 300)) { toast('Please enter a valid age (13–100), height (cm) and weight (kg).'); return; }
    p.activity = Number(p.activity);
    const first = !S.profile;
    S.profile = p; if (S.days[today()]) { /* keep */ }
    if (!day(today()).weight) day(today()).weight = p.weight;
    pfDirty = false; save(); renderAll(); toast('✅ Profile saved. Targets updated.');
    if (first) goTab('dashboard');
  },
  'log-weight': () => {
    const w = Number($('#wtIn').value); if (!(w >= 25 && w <= 300)) { toast('Enter a weight in kg'); return; }
    day(view).weight = w; if (view === today() && S.profile) S.profile.weight = w; $('#wtIn').value = ''; save(); renderAll(); toast(`⚖️ ${w} kg logged`);
  },
  'save-ai': () => {
    S.settings.ai = { provider: $('#aiProvider').value, key: $('#aiKey').value.trim(), model: $('#aiModel').value.trim(), base: $('#aiBase').value.trim() };
    aiDirty = false; save(); renderAll(); $('#aiStatus').textContent = aiReady() ? '✅ Saved. Try "Test connection".' : (S.settings.ai.provider === 'none' ? 'Using the offline coach.' : '⚠ Missing API key or base URL.');
  },
  'test-ai': async () => {
    ACTIONS['save-ai']();
    if (!aiReady()) return;
    $('#aiStatus').textContent = '⏳ Testing…';
    try { const out = await aiCall([{ role: 'user', content: 'Reply with exactly: OK' }], 'You are a test endpoint.'); $('#aiStatus').textContent = `✅ Connected. Model replied: "${out.trim().slice(0, 60)}"`; }
    catch (e) { $('#aiStatus').textContent = `❌ ${e.message}. Check the key/model, or tap "Fetch models".`; }
  },
  'ai-models': async () => {
    S.settings.ai.provider = $('#aiProvider').value; S.settings.ai.key = $('#aiKey').value.trim(); S.settings.ai.base = $('#aiBase').value.trim();
    if (!aiReady()) { $('#aiStatus').textContent = 'Enter your API key first.'; return; }
    $('#aiStatus').textContent = '⏳ Fetching models…';
    try { const ids = await aiListModels(); $('#aiModelList').innerHTML = ids.map(i => `<option value="${esc(i)}">`).join(''); $('#aiStatus').textContent = `Found ${ids.length} models. Click the Model box to pick one${S.settings.ai.provider === 'gemini' ? ' (a "flash" model is fast and free)' : S.settings.ai.provider === 'openrouter' ? ' (":free" models cost nothing)' : ''}.`; }
    catch (e) { $('#aiStatus').textContent = `❌ ${e.message}`; }
  },
  'enable-notif': async () => {
    if (Native.on) { await Native.requestPermission().catch(() => {}); renderProfile(); Native.applyRing(); return; }
    if (!('Notification' in window)) { toast('Notifications are not supported here; in-app pop-ups will be used.'); return; }
    const r = await Notification.requestPermission(); renderProfile();
    if (r === 'granted') notify('Notifications on', 'You\'ll get water, medicine and bedtime reminders.');
  },
  'export': () => {
    if (Native.on) { Native.exportBackup(JSON.stringify(S, null, 2), `daily-tracker-backup-${today()}.json`).catch(e => toast(esc(e.message || 'Could not export.'))); return; }
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `daily-tracker-backup-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  'open-settings': async el => { await Native.openSettings(el.dataset.which); },
  'rem-on': el => {
    const k = el.dataset.k; S.settings[k] = true;
    if (k === 'remWater') S.settings.lastWaterRem = Date.now();
    save(); renderAll();
    toast(k === 'remWater' ? `💧 Water reminders every ${S.settings.remWaterEvery} min while you're awake` : k === 'remBed' ? '🌙 Bedtime reminder on' : '💊 Medicine reminders on');
  },
  'reset': () => confirmBox('Delete <b>all</b> your data from this browser? This can\'t be undone. Export a backup first if you might need it.', 'Delete everything', () => { localStorage.removeItem(KEY); S = DEFAULT(); buildFoodIndex(); view = today(); renderAll(); goTab('profile'); }),
};
let askedNotif = false;
function askNotifOnce() {
  if (askedNotif || !('Notification' in window) || Notification.permission !== 'default') return;
  askedNotif = true; toast('Want reminders as system notifications?', { label: 'Allow', fn: () => ACTIONS['enable-notif']() }, 10000);
}

/* ---------------- timers & reminders ---------------- */
function updateTimers() {
  const w = S.timers.workout, s = S.timers.sleep;
  $('#pillWorkout').classList.toggle('hidden', !w); $('#pillSleep').classList.toggle('hidden', !s);
  if (w) { const txt = fmtClock(Date.now() - w); $('#pillWorkout span').textContent = txt; $('#woWatch').textContent = txt; } else $('#woWatch').textContent = '0:00:00';
  const b = $('#woStartBtn');
  if (b.dataset.state !== (w ? 'run' : 'idle')) { b.dataset.state = w ? 'run' : 'idle'; b.innerHTML = icon(w ? 'square' : 'play'); b.classList.toggle('running', !!w); }
  if (s) { $('#pillSleep span').textContent = fmtClock(Date.now() - s); if (currentTab === 'sleep') $('#sleepWatch').textContent = fmtClock(Date.now() - s); }
}
let lastToday = today();
function checkReminders() {
  if (Native.on) return;                      // the Android app schedules reminders with the phone instead
  const d = today(); const t = day(d); const nm = nowMin(); const p = S.profile; const now = Date.now();
  // snoozed reminders that are due again
  const due = (S.settings.snoozed || []).filter(x => x.at <= now);
  if (due.length) { S.settings.snoozed = S.settings.snoozed.filter(x => x.at > now); save(); due.forEach(x => notify(x.title, x.body, x.tab, { key: x.key })); }
  // medicines
  if (S.settings.remMeds) for (const s of medSlots(d)) {
    const due = t2m(s.tm);
    if (!s.taken && nm >= due && nm - due <= 120 && !t.notified['med' + s.key]) { t.notified['med' + s.key] = now; save(); notify(`💊 Time for ${s.med.name}`, `${s.med.dose || ''} ${s.med.note ? '· ' + s.med.note : ''}`.trim() || 'Mark it as taken in the app.', 'meds', { key: s.key }); renderAll(); }
    else if (!s.taken && nm - due >= 30 && nm - due <= 120 && t.notified['med' + s.key] && !t.notified['med2' + s.key]) { t.notified['med2' + s.key] = now; save(); notify(`💊 Reminder: ${s.med.name}`, 'Not marked as taken yet.', 'meds', { key: s.key }); }
  }
  if (!p) return;
  const wake = t2m(p.wake || '07:00'), bed = t2m(p.bed || '23:00');
  const awake = wake < bed ? (nm >= wake && nm < bed) : (nm >= wake || nm < bed);
  // water
  if (S.settings.remWater && awake && !S.timers.sleep) {
    const T = targets(d); const w = waterOf(t);
    const lastDrink = t.water.length ? t.water[t.water.length - 1].t : 0;
    const every = Number(S.settings.remWaterEvery) * 60000;
    if (w < T.water && now - Math.max(lastDrink, S.settings.lastWaterRem || 0, startedAt) >= every) {
      S.settings.lastWaterRem = now; save();
      notify('💧 Time to drink water', `${w} / ${T.water} ml so far today. Have a glass now.`, 'water');
    }
  }
  // bedtime
  if (S.settings.remBed && !t.notified.bed) {
    const before = (bed - 30 + 1440) % 1440;
    const diff = (nm - before + 1440) % 1440;
    if (diff <= 10) { t.notified.bed = now; save(); notify('🌙 Wind down', `Bedtime at ${fmtT(p.bed)}. Dim the screens and try the "Before bed" yoga or 4-7-8 breathing.`, 'mind'); }
  }
}
const startedAt = Date.now();
function tick() {
  updateTimers(); meditateTick(); yogaTick();
  const t = today();
  if (t !== lastToday) { if (view === lastToday) view = t; lastToday = t; renderAll(); }
}

/* ---------------- setup wizard ---------------- */
const WIZ_STEPS = ['welcome', 'gender', 'age', 'height', 'weight', 'goal', 'activity', 'about'];
const ACT_OPTS = [['1.2', 'Mostly sitting', 'Study, desk job, little walking'], ['1.375', 'Lightly active', 'Some walking during the day'], ['1.55', 'Moderately active', 'On my feet most of the day'], ['1.725', 'Very active', 'Physical job or very active lifestyle']];
const GOAL_OPTS = [['deficit', 'Lose fat', 'Calorie deficit'], ['maintain', 'Maintain weight', 'Stay where I am'], ['gain', 'Build muscle', 'Calorie surplus']];
const DIET_OPTS = [['any', 'No restriction'], ['veg', 'Vegetarian'], ['egg', 'Eggetarian'], ['vegan', 'Vegan'], ['jain', 'Jain']];
const wiz = { step: 0, d: {} };
function wizardOpen() {
  const p = S.profile || {};
  wiz.step = S.profile ? 1 : 0;
  wiz.d = { name: p.name || '', gender: p.gender || null, age: p.age || 22, height: p.height || 165, weight: p.weight || 60, target: p.target || '', goal: p.goal || 'deficit', pace: p.pace || 'moderate', activity: String(p.activity || '1.2'), diet: p.diet || 'any', wake: p.wake || '07:00', bed: p.bed || '23:00', sleepGoal: p.sleepGoal || 8 };
  $('#wizard').classList.remove('hidden'); document.body.style.overflow = 'hidden'; renderWizard('fwd');
}
function wizardClose() { $('#wizard').classList.add('hidden'); document.body.style.overflow = ''; }
const ruler = (k, min, max, step, unit) => `<div class="wiz-big"><span data-wv="${k}">${wiz.d[k]}</span><small>${unit}</small></div>
  <div class="wiz-steps"><button class="round" style="background:var(--purple)" data-action="wiz-bump" data-k="${k}" data-d="${-step}" data-min="${min}" data-max="${max}">−</button>
  <div class="ruler" style="width:240px"><input type="range" data-wk="${k}" min="${min}" max="${max}" step="${step}" value="${wiz.d[k]}" /><div class="rl"><span>${min}</span><span>${Math.round((min + max) / 2)}</span><span>${max}</span></div></div>
  <button class="round" style="background:var(--purple)" data-action="wiz-bump" data-k="${k}" data-d="${step}" data-min="${min}" data-max="${max}">+</button></div>`;
function renderWizard(dir = '') {
  const s = WIZ_STEPS[wiz.step], d = wiz.d;
  let title = '', strip = '', body = '', next = 'Continue', canNext = true;
  if (s === 'welcome') {
    body = `<div class="wiz-logo">${FX.logo('wz', 'anim')}</div><div class="wiz-title" style="margin-top:10px">Welcome to Daily Tracker</div>
      <div class="opt-list" style="max-width:330px">${[['utensils', 'Track calories by just typing what you ate'], ['dumbbell', 'Log workouts and see calories burned'], ['droplet', 'Water, sugar streak and medicine reminders'], ['moon', 'Sleep, mood and stress, with guided breathing']].map(([ic, t]) => `<div class="prow sq"><div class="pi">${icon(ic)}</div><div class="pm"><div class="pt" style="font-weight:500">${t}</div></div></div>`).join('')}</div>`;
    next = 'Get started';
  } else if (s === 'gender') {
    title = 'What\'s your gender?'; strip = 'Used to estimate how many calories your body burns.';
    body = `<button class="gender ${d.gender === 'male' ? 'on' : ''}" data-action="wiz-set" data-k="gender" data-v="male"><span class="gc">♂</span>Male</button>
      <button class="gender ${d.gender === 'female' ? 'on' : ''}" data-action="wiz-set" data-k="gender" data-v="female"><span class="gc">♀</span>Female</button>
      <button class="wiz-other ${d.gender === 'other' ? 'on' : ''}" data-action="wiz-set" data-k="gender" data-v="other">Other / prefer not to say</button>`;
    canNext = !!d.gender;
  } else if (s === 'age') {
    title = 'How old are you?'; strip = 'Your metabolism changes with age.';
    body = `<div class="wiz-typed" data-tf="age"><div class="wiz-wheels"><div class="big" data-mount="age"></div><span class="unit">years</span></div></div>`;
  } else if (s === 'height') {
    title = 'What is your height?'; strip = 'In centimetres (5 ft 7 in ≈ 170 cm).';
    body = `<div class="wiz-typed" data-tf="height"><div class="ruler-box light" style="width:100%"><div data-mount="height"></div></div></div>`;
  } else if (s === 'weight') {
    title = 'What is your weight?'; strip = 'You can log changes later in Profile.';
    body = `<div class="wiz-typed" data-tf="weight"><div class="wiz-wheels"><div class="big" data-mount="wInt" style="flex:1.3"></div><span class="unit">.</span><div class="big" data-mount="wDec" style="flex:.8"></div><span class="unit">kg</span></div></div>`;
  } else if (s === 'goal') {
    title = 'What is your goal?'; strip = 'This sets your daily calorie target.';
    body = `<div class="opt-list">${GOAL_OPTS.map(([v, t, sub]) => `<button class="opt ${d.goal === v ? 'on' : ''}" data-action="wiz-set" data-k="goal" data-v="${v}">${t}<small>${sub}</small></button>`).join('')}</div>
      ${d.goal !== 'maintain' ? `<div style="width:100%"><div class="muted small center" style="margin-bottom:6px">Pace</div><div class="seg">${[['mild', 'Gentle'], ['moderate', 'Moderate'], ['fast', 'Faster']].map(([v, t]) => `<button class="${d.pace === v ? 'on' : ''}" data-action="wiz-set" data-k="pace" data-v="${v}">${t}</button>`).join('')}</div></div>
      <input class="wiz-input" readonly data-action="pick" data-pick="number" data-min="30" data-max="200" data-step="0.1" data-unit="kg" data-title="Target weight" data-def="${d.weight}" placeholder="Target weight (optional), tap to pick" data-wi="target" value="${d.target}" />` : ''}`;
  } else if (s === 'activity') {
    title = 'Physical activity level'; strip = 'Your everyday movement, not counting workouts (you log those separately).';
    body = `<div class="opt-list">${ACT_OPTS.map(([v, t, sub]) => `<button class="opt ${d.activity === v ? 'on' : ''}" data-action="wiz-set" data-k="activity" data-v="${v}">${t}<small>${sub}</small></button>`).join('')}</div>`;
  } else if (s === 'about') {
    title = 'Almost done'; strip = 'A few last details to personalise your coach.';
    body = `<input class="wiz-input" placeholder="Your first name" data-wi="name" value="${esc(d.name)}" />
      <div class="chips center">${DIET_OPTS.map(([v, t]) => `<button class="chip ${d.diet === v ? 'on' : ''}" data-action="wiz-set" data-k="diet" data-v="${v}">${t}</button>`).join('')}</div>
      <div class="form-grid" style="width:100%;max-width:320px"><label>Usually wake up<input readonly data-action="pick" data-pick="time" data-title="Usually wake up" data-wi="wake" data-t="${d.wake}" value="${fmtT(d.wake)}" /></label><label>Usually sleep<input readonly data-action="pick" data-pick="time" data-title="Usually sleep" data-wi="bed" data-t="${d.bed}" value="${fmtT(d.bed)}" /></label></div>`;
    next = 'Start tracking';
  }
  const dots = WIZ_STEPS.slice(1).map((_, i) => `<i class="${i < wiz.step ? 'on' : ''}"></i>`).join('');
  const inner = $('#wizInner');
  inner.innerHTML = `<div class="wiz-top">${wiz.step > 0 ? `<button class="wiz-back" data-action="wiz-back">${icon('chevron-left')} Back</button>` : '<span></span>'}${wiz.step > 0 ? `<div class="wiz-dots">${dots}</div>` : ''}<button class="wiz-back" data-action="wiz-skip">${S.profile ? 'Close' : 'Skip'}</button></div>
    ${title ? `<div class="wiz-title">${title}</div>` : ''}${strip ? `<div class="wiz-strip">${strip}</div>` : ''}
    <div class="wiz-body">${body}</div>
    <div class="wiz-foot"><button class="btn ${s === 'welcome' || s === 'about' ? 'primary' : 'dark'} big" data-action="wiz-next" ${canNext ? '' : 'disabled'}>${next}</button></div>`;
  inner.className = 'wiz-inner' + (dir ? ' ' + dir : '');
  mountWizWheels();
}
function mountWizWheels() {
  const d = wiz.d, m = k => $(`#wizInner [data-mount="${k}"]`), box = k => $(`#wizInner [data-tf="${k}"]`);
  let tf = null; const sync = () => tf && tf.showWheel();
  // a typed whole number in [lo, hi]
  const whole = (lo, hi, unit, set) => ({ unit, mode: 'numeric', placeholder: `${lo}–${hi}`, bad: `Enter a number from ${lo} to ${hi}`,
    format: ([a]) => String(a), onLive: p => set(p.value),
    parse: s => { const x = Math.round(Picker.parseNum(s, false)); return x >= lo && x <= hi ? { cols: [x], value: x, text: String(x) } : null; } });
  const typeOn = (k, cfg, wheels) => {
    tf = Picker.attachType(box(k), cfg, wheels);
    tf.input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); tf.input.blur(); } });
  };
  if (m('age')) {
    const w = new Wheel(m('age'), { items: Wheel.range(13, 90), value: d.age, size: 56, visible: 5, label: 'Age', onChange: v => { wiz.d.age = v; sync(); } });
    typeOn('age', whole(13, 90, 'years', v => { wiz.d.age = v; }), [w]);
  }
  if (m('height')) {
    const w = new Wheel(m('height'), { axis: 'x', variant: 'ruler', size: 12, items: Wheel.ruler(120, 220), value: d.height, label: 'Height in cm', onChange: v => { wiz.d.height = v; sync(); } });
    typeOn('height', whole(120, 220, 'cm', v => { wiz.d.height = v; }), [w]);
  }
  if (m('wInt')) {
    const w0 = Number(d.weight) || 60, i0 = Math.floor(w0), d0 = Math.round((w0 - i0) * 10) % 10;
    const a = new Wheel(m('wInt'), { items: Wheel.range(30, 160), value: i0, size: 56, label: 'Weight, whole kg', onChange: v => { const dec = Math.round((Number(wiz.d.weight) % 1) * 10) % 10; wiz.d.weight = Math.round((v + dec / 10) * 10) / 10; sync(); } });
    const b = new Wheel(m('wDec'), { items: Wheel.range(0, 9), value: d0, size: 56, label: 'Weight, tenths of a kg', onChange: v => { wiz.d.weight = Math.round((Math.floor(Number(wiz.d.weight)) + v / 10) * 10) / 10; sync(); } });
    const show = x => String(Math.round(x * 10) / 10);
    typeOn('weight', { unit: 'kg', mode: 'decimal', placeholder: '30–160', bad: 'Enter a weight from 30 to 160.9 kg',
      format: ([i, f]) => show(i + f / 10), onLive: p => { wiz.d.weight = p.value; },
      parse: s => { const x = Math.round(Picker.parseNum(s, true) * 10) / 10; if (!(x >= 30 && x < 161)) return null; const i = Math.floor(x + 1e-9); return { cols: [i, Math.round((x - i) * 10) % 10], value: x, text: show(x) }; } }, [a, b]);
  }
}
function wizardFinish() {
  const d = wiz.d;
  const p = { name: d.name.trim(), gender: d.gender || 'other', age: Number(d.age), height: Number(d.height), weight: Number(d.weight), target: d.target === '' ? null : Number(d.target),
    activity: Number(d.activity), goal: d.goal, pace: d.goal === 'maintain' ? 'moderate' : d.pace, wake: d.wake, bed: d.bed, sleepGoal: Number(d.sleepGoal) || 8, diet: d.diet };
  S.profile = p; if (!day(today()).weight) day(today()).weight = p.weight;
  save(); wizardClose(); goTab('dashboard');
  FX.confetti({ n: 160 });
  toast(`All set${p.name ? ', ' + esc(p.name) : ''}! Your daily target is ${r0(targets(today()).goalBase)} kcal.`, null, 6000);
}

/* ---------------- Android Reminder check: what will ring, and what happened ---------------- */
function whenLabel(ts) {
  const d = dstr(new Date(ts)), t = today();
  const dl = d === t ? 'Today' : d === addDays(t, 1) ? 'Tomorrow' : new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return `${dl} ${hmShow(ts)}`;
}
function remRows(st) {
  const row = (ok, text, fix) => `<div class="chk ${ok ? 'ok' : 'bad'}">${icon(ok ? 'circle-check-big' : 'info')}<span>${text}</span>${fix || ''}</div>`;
  const on = k => `<button class="link" data-action="rem-on" data-k="${k}">Turn on</button>`;
  const meds = S.meds.filter(m => !m.paused).length, p = S.profile;
  const hours = p ? `${fmtT(p.wake || '07:00')}–${fmtT(p.bed || '23:00')}` : '';
  return `<div class="chk-title">What rings</div>`
    + row(S.settings.remMeds && meds, !S.settings.remMeds ? 'Medicine reminders are off' : meds ? `Medicines: ${meds} on your list` : 'Medicine reminders are on, but no medicines are added yet', !S.settings.remMeds ? on('remMeds') : meds ? '' : '<button class="link" data-action="goto" data-tab="meds">Add one</button>')
    + row(S.settings.remWater && p, !S.settings.remWater ? 'Water reminders are off' : p ? `Water: every ${S.settings.remWaterEvery} min, ${hours} only` : 'Water reminders need your profile (wake and bed times)', !S.settings.remWater ? on('remWater') : '')
    + row(S.settings.remBed && p, !S.settings.remBed ? 'Bedtime reminder is off' : p ? `Bedtime: 30 min before ${fmtT(p.bed || '23:00')}` : 'The bedtime reminder needs your profile', !S.settings.remBed ? on('remBed') : '');
}
function remNext(st) {
  const next = st.next || [];
  if (!st.scheduled) return `<div class="chk bad">${icon('info')}<span>Nothing is set to ring in the coming days.</span></div>`;
  return `<div class="chk-title">Coming up <span class="chk-count">${st.scheduled} set</span></div>`
    + next.map(n => `<div class="chk next">${icon('alarm-clock')}<span><b>${esc(whenLabel(n.at))}</b> · ${esc(String(n.title || '').replace(/^\p{Extended_Pictographic}️?\s*/u, ''))}</span></div>`).join('');
}
function remHistory(st) {
  const h = (st.history || []).slice(-12).reverse();
  if (!h.length) return '';
  return `<details class="chk-log"><summary>Recent activity</summary>${h.map(x => `<div><span>${esc(whenLabel(x.t))}</span> ${esc(x.m)}</div>`).join('')}</details>`;
}

/* ---------------- pickers & wheels wiring ---------------- */
let woWheel = null, stressWheel = null;
const PICKS = [];
function enhanceSelects() {
  $$('select[data-wheel]').forEach(sel => {
    if (sel.dataset.enhanced) return; sel.dataset.enhanced = '1';
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'pick' + (sel.dataset.inline !== undefined ? ' pick-inline' : '') + (sel.classList.contains('on-band') ? ' on-band' : '');
    b.setAttribute('aria-label', (sel.dataset.title || 'Choose') + ': change');
    sel.after(b); sel.classList.add('hidden');
    b.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      Picker.options({ title: sel.dataset.title || '', items: [...sel.options].map(o => ({ v: o.value, label: esc(o.textContent) })), value: sel.value,
        onDone: v => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); syncPicks(); FX.buzz(8); } });
    });
    PICKS.push([sel, b]);
  });
  syncPicks();
}
function syncPicks() { for (const [sel, b] of PICKS) { const o = sel.options[sel.selectedIndex]; const t = o ? o.textContent : ''; if (b.textContent !== t) b.textContent = t; } }
function openPickFor(el) {
  const t = el.dataset.pick, title = el.dataset.title || '';
  const done = v => {
    if (t === 'time') tset(el, String(v)); else el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    FX.buzz(8);
    if (el.dataset.after && ACTIONS[el.dataset.after]) ACTIONS[el.dataset.after](el);
  };
  if (t === 'time') return Picker.time({ title, value: tval(el) || el.dataset.def || '07:00', onDone: done });
  if (t === 'date') return Picker.date({ title, value: el.value || today(), min: el.dataset.min || addDays(today(), -1095), max: el.dataset.max || today(), onDone: done });
  const v = el.value === '' ? Number(el.dataset.def ?? el.dataset.min) : Number(el.value);
  return Picker.number({ title, min: Number(el.dataset.min), max: Number(el.dataset.max), step: Number(el.dataset.step) || 1, unit: el.dataset.unit || '', value: v, onDone: done });
}
const stressColor = v => v <= 3 ? '#B9E769' : v <= 6 ? '#E2F163' : v <= 8 ? '#FFC46B' : '#FF8A8A';
function buildWheels() {
  woWheel = new Wheel($('#woRuler'), { axis: 'x', variant: 'ruler', size: 12, items: Wheel.ruler(1, 240, 1, 10, 5), value: Number($('#woMin').value) || 30, label: 'Workout minutes',
    onChange: v => { $('#woMin').value = v; $('#woMinBig').textContent = v; updateWoEstimate(); } });
  stressWheel = new Wheel($('#stressWheel'), { axis: 'x', variant: 'num', size: 58, items: Wheel.range(1, 10), value: Number($('#stressIn').value) || 5, label: 'Stress level',
    onChange: v => { $('#stressIn').value = v; $('#stressVal').textContent = v; $('#stressWheel').style.setProperty('--hlc', stressColor(v)); } });
  $('#stressWheel').style.setProperty('--hlc', stressColor(Number($('#stressIn').value) || 5));
}

/* ---------------- init ---------------- */
function init() {
  hydrateIcons();
  $('#brandLogo').innerHTML = FX.logo('bl', 'idle'); $('#hdrLogo').innerHTML = FX.logo('hl', 'idle');
  buildFoodIndex();
  fillWoTypes();
  $('#mealSel').value = defaultMeal();
  enhanceSelects(); buildWheels(); FX.initRipples();
  // swipeable chip rows: mouse wheel scrolls sideways on laptops, and the edge fade hides at the end
  const strip = $('#dateStrip');
  let wTarget = null, wRaf = 0;
  const wStop = () => { if (wRaf) cancelAnimationFrame(wRaf); wRaf = 0; wTarget = null; };
  strip.addEventListener('wheel', e => {
    if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;            // trackpad sideways swipe: leave it to the browser
    const max = strip.scrollWidth - strip.clientWidth, base = wTarget ?? strip.scrollLeft;
    const next = clamp(base + e.deltaY * (e.deltaMode === 1 ? 40 : 1), 0, max);
    if (next === base) return;                                        // already at an end: let the page scroll
    e.preventDefault(); wTarget = next;
    if (!wRaf) {
      const step = () => {
        const d = wTarget - strip.scrollLeft;
        if (Math.abs(d) < 1) { strip.scrollLeft = wTarget; wStop(); return; }
        strip.scrollLeft += Math.abs(d * .2) < 1 ? Math.sign(d) : d * .2; wRaf = requestAnimationFrame(step);
      };
      wRaf = requestAnimationFrame(step);
    }
  }, { passive: false });
  strip.addEventListener('pointerdown', wStop);
  let sRaf = 0; strip.addEventListener('scroll', () => { if (!sRaf) sRaf = requestAnimationFrame(() => { sRaf = 0; updateTodayBtn(); }); }, { passive: true });
  let drag = null;
  strip.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button !== 0) return; drag = { x: e.clientX, l: strip.scrollLeft, moved: false }; });
  window.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 5) { drag.moved = true; strip.classList.add('dragging'); } if (drag.moved) strip.scrollLeft = drag.l - dx; });
  window.addEventListener('pointerup', () => { if (!drag) return; const moved = drag.moved; drag = null; strip.classList.remove('dragging'); if (moved) { strip.dataset.dragged = '1'; setTimeout(() => delete strip.dataset.dragged, 0); } });
  strip.addEventListener('click', e => { if (strip.dataset.dragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  $$('.chips.scroll').forEach(row => {
    const edge = () => row.classList.toggle('at-end', row.scrollLeft + row.clientWidth >= row.scrollWidth - 4);
    row.addEventListener('scroll', edge, { passive: true });
    row.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && row.scrollWidth > row.clientWidth) { row.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    new ResizeObserver(edge).observe(row); new MutationObserver(edge).observe(row, { childList: true });
  });
  document.addEventListener('click', e => {
    const nav = e.target.closest('.nav-btn'); if (nav) { goTab(nav.dataset.tab); return; }
    const el = e.target.closest('[data-action]'); if (!el) return;
    const fn = ACTIONS[el.dataset.action]; if (fn) { e.preventDefault(); fn(el); }
  });
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  $('#woType').addEventListener('change', () => renderWorkout());
  $('#woSearch').addEventListener('input', woSuggest);
  $('#woSearch').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ACTIONS['wo-find'](); } });
  $('#medMin').addEventListener('change', () => { if (!medi.running) $('#medWatch').textContent = fmtMS(Number($('#medMin').value) * 60); });
  document.addEventListener('keydown', e => { if (e.target.matches && e.target.matches('input[data-pick]') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openPickFor(e.target); } });
  $('#dateLabel').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCalendar(); } });
  const onScroll = () => document.body.classList.toggle('scrolled', window.scrollY > 14);
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  $('#stressIn').addEventListener('input', e => { $('#stressVal').textContent = e.target.value; });
  $('#foodPrompt').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ACTIONS['parse-food'](); });
  $('#chatIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ACTIONS['chat-send'](); } });
  $('#foodPreview').addEventListener('input', e => {
    const inp = e.target.closest('input.q'); if (!inp || !pending) return;
    const i = Number(inp.dataset.pi), it = pending.items[i], v = Number(inp.value); if (!(v >= 0)) return;
    if (it.kind === 'ai') { it.mult = v; it.kcal = it.base.kcal * v; it.p = it.base.p * v; it.c = it.base.c * v; it.f = it.base.f * v; if (it.water) it.water = r0((it.baseWater ??= it.water) * v); }
    else pending.items[i] = makeDbItem(it.food, v, it.unit, it.size);
    const keep = document.activeElement === inp; renderFoodPreview();
    if (keep) { const ni = $(`#foodPreview input.q[data-pi="${i}"]`); if (ni) { ni.focus(); const L = ni.value.length; try { ni.setSelectionRange(L, L); } catch (_) { /* number inputs */ } } }
  });
  $('#wizInner').addEventListener('input', e => {
    const k = e.target.dataset.wk || e.target.dataset.wi; if (!k) return;
    wiz.d[k] = tval(e.target);
    if (e.target.dataset.wk) { const sp = $(`#wizInner [data-wv="${k}"]`); if (sp) sp.textContent = e.target.value; }
  });
  $('#clockSel').addEventListener('change', e => setClockFmt(e.target.value));
  $('#aiFoodToggle').addEventListener('change', e => { S.settings.aiFood = e.target.checked; save(); });
  $('#aiProvider').addEventListener('change', () => {
    aiDirty = true;
    // a different provider needs its own model and address: clear the old ones instead of carrying them over
    const pv = $('#aiProvider').value, a = S.settings.ai;
    if (pv !== a.provider) { $('#aiModel').value = ''; $('#aiBase').value = ''; $('#aiModelList').innerHTML = ''; $('#aiKey').value = ''; }
    else { $('#aiModel').value = a.model; $('#aiBase').value = a.base; $('#aiKey').value = a.key; }
    $('#aiStatus').textContent = pv === 'none' ? '' : 'Not saved yet. Fill in the fields, then tap Save.';
    aiFieldHints();
  });
  ['aiKey', 'aiModel', 'aiBase'].forEach(id => $('#' + id).addEventListener('input', () => { aiDirty = true; }));
  Object.keys(PF).forEach(id => { const el = $('#' + id); el.addEventListener('input', () => { pfDirty = true; }); el.addEventListener('change', () => { pfDirty = true; }); });
  $('#remWater').addEventListener('change', e => { S.settings.remWater = e.target.checked; S.settings.lastWaterRem = Date.now(); save(); if (e.target.checked) { toast(`💧 Water reminders every ${S.settings.remWaterEvery} min`); askNotifOnce(); } });
  $('#remWaterEvery').addEventListener('change', e => { S.settings.remWaterEvery = Number(e.target.value); save(); });
  $('#remMeds').addEventListener('change', e => { S.settings.remMeds = e.target.checked; save(); });
  $('#remBed').addEventListener('change', e => { S.settings.remBed = e.target.checked; save(); if (e.target.checked) askNotifOnce(); });
  $('#remSound').addEventListener('change', e => { S.settings.sound = e.target.checked; save(); renderRing(); Native.applyRing(); });
  $('#ringVol').addEventListener('input', e => { S.settings.ring.volume = Number(e.target.value); $('#ringVolVal').textContent = e.target.value + '%'; });
  $('#ringVol').addEventListener('change', () => { save(); previewRing(S.settings.ring.tone === 'custom' && !S.settings.ring.file ? 'chime' : S.settings.ring.tone); });
  $('#ringKeep').addEventListener('change', e => { S.settings.ring.keep = e.target.checked; save(); Native.applyRing(); });
  $('#ringVib').addEventListener('change', e => { S.settings.ring.vibrate = e.target.checked; save(); Native.applyRing(); if (e.target.checked) FX.buzz(200); });
  $('#ringFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    toast('Loading your sound…', null, 2500);
    try { const info = await Ring.setCustom(f); Object.assign(S.settings.ring, { tone: 'custom', file: info.name, fileDur: info.dur }); save(); if (Native.on) await Native.setOwnSound(f); renderRing(); toast(`Ringtone set: ${esc(info.name)}`); previewRing('custom'); }
    catch (err) { toast(esc(err.message || 'Could not use that file.')); }
  });
  ['sleepBed', 'sleepWake'].forEach(id => $('#' + id).addEventListener('input', e => { e.target.dataset.touched = '1'; }));
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || typeof data !== 'object' || !('days' in data)) throw new Error('not a Daily Tracker backup');
      confirmBox('Replace your current data with this backup?', 'Import', () => { S = deepMerge(DEFAULT(), data); save(); buildFoodIndex(); renderAll(); toast('✅ Backup imported'); });
    } catch (err) { toast('Import failed: ' + esc(err.message)); }
    e.target.value = '';
  });
  renderAll(); FX.st.entering = false; moveNav();
  if (!S.profile) wizardOpen();
  FX.splash();
  Native.init();
  setTimeout(() => { if ($('#wizard').classList.contains('hidden')) goTab(currentTab); }, FX.reduced() ? 0 : 1250);
  let rz, lastW = window.innerWidth;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { moveNav(); if (window.innerWidth === lastW) return; lastW = window.innerWidth; renderAll(); Wheel.refreshAll(); }, 200); });
  setInterval(tick, 1000);
  setInterval(checkReminders, 30000); setTimeout(checkReminders, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { Ring.unlock(); renderAll(); checkReminders(); } });
  $('#alarmTap').addEventListener('click', () => { Ring.unlock(); startRing(); });
  if (!Native.on && 'serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => { });
}
document.addEventListener('DOMContentLoaded', init);
