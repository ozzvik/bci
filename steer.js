/* crop steering, shared by the room page and the monitor screen. The host page defines R (R.grow = the grow data) and IRR (progs, lights, steer targets). */
/* ---------- crop steering: every irrigation day split into its phases, from the scale and Eldar's irrigations ----------
   P0 = lights on → the first irrigation (the morning dryback goes on) · P1 = the first irrigations until the pot is full again
   (the weight stops rising after a shot) · P2 = the rest of the day's irrigations, the dryback between them · P3 = the last irrigation
   → the first one next day (the night dryback). Every % is of the full weight of that day (field capacity = the weight after a shot once the drain has run out).
   The targets per stage (generative = bigger dryback, earlier last shot; vegetative = smaller) can be changed below the chart. */
/* The water of a shot runs through the pot and the drain is out ~10–12 min after the shot starts (measured on both scales, 17–26.12.2026, ~90 shots:
   from 12 min on the weight falls in a straight line). So: full, dryback and spacing are counted from 12 min after the shot, never from
   its peak; every reading is moved to its moment (the drain's end / the shot itself) at the day's own drying speed. */
const STEER_SET = 12;
/* the drying speed is not the same all day (17 nights, 5–25.12.2026, part of the day's own speed): from the lights on to the first shot 0.68,
   from the last shot to the lights off 0.89. With these the night came out 1.7 points off on average in the last 9 nights, and 2.7 without */
const STEER_PART = { am: 0.68, pm: 0.89 };
const STEER_DEF = {
  root: { p2: [2, 4], p3: [5, 8], first: 60, last: 1 },
  grow: { p2: [3, 5], p3: [8, 12], first: 60, last: 2 },
  // first weeks of flowering (stretch) in coco: the old generative targets (P2 4–8%, P3 12–18%, last 3.5 h before off) dried the coco
  // too much (4.12: yellow new growth, taco leaves, no drain till late, drain EC ×2) – conservative now
  veg: { p2: [1, 3], p3: [5, 8], first: 45, last: 2 },
  stretch: { p2: [1, 3], p3: [5, 8], first: 45, last: 2 },
  bulking: { p2: [2, 4], p3: [8, 12], first: 45, last: 1.75 },     // building the flowers: vegetative
  ripening: { p2: [4, 8], p3: [15, 20], first: 75, last: 3.5, ecFree: true },     // ecFree: the EC may rise here, no warning (steerEcUp)
  flush: { p2: [4, 8], p3: [15, 20], first: 75, last: 3.5, ecFree: true },
};
const STEER_NAME = { root: 'השרשה', grow: 'צימוח' };
/* how each stage is steered (shown next to the targets, so the screen says what the numbers are for) */
const STEER_MODE = {
  root: ['שורשים', 'מצע לח כל הזמן, ייבוש קטן'],
  grow: ['וגטטיבי', 'ייבוש קטן, השקיות לאורך כל היום'],
  veg: ['מעבר לפריחה', 'מתון – לא לייבש את הקוקוס'],
  stretch: ['גנרטיבי מתון', 'ייבוש בינוני בלילה, ראשונה 45 דק׳ אחרי הדלקה – בלי לייבש את הקוקוס'],
  bulking: ['וגטטיבי – בניית תפרחת', 'השקיות קטנות ותכופות, ייבוש קטן בין השקיות, אחרונה קרוב לכיבוי, נקז כל יום (EC במצע יציב)'],
  ripening: ['גנרטיבי', 'ייבוש גדול, אחרונה מוקדמת, ה-EC במצע מותר לעלות'],
  flush: ['שטיפה', 'מים בלבד, ייבוש גדול'],
};
/** the stage in force now and the next one of flowering: { cur: {id, name, mode, note, tgt}, next: {id, name, inDays, tgt} | null } */
function steerPhaseInfo(cycle) {
  const po = typeof phaseOf === 'function' ? phaseOf(cycle) : null; if (!po) return null;
  const ph = po.ph, id = ph.id, M = STEER_MODE[id] || STEER_MODE[STEER_WEEK(ph.from || 1)] || ['', ''], cur = { id, name: ph.name, mode: M[0], note: M[1], tgt: steerTarget(id, ph), week: po.week, day: po.day };
  let next = null;
  if (po.stage.id === 'flower') { const i = RECIPE.indexOf(ph), n = RECIPE[i + 1]; if (n && n.from) { const inDays = (n.from - 1) * 7 + 1 - po.day; next = { id: n.id, name: n.name, inDays, mode: (STEER_MODE[n.id] || STEER_MODE[STEER_WEEK(n.from)] || [''])[0], tgt: steerTarget(n.id, n) }; } }
  return { cur, next };
}
const lightsOf = () => Object.assign({ on: '06:00', off: '18:00' }, IRR.lights || {});
const hm2min = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : 0; };
// a sub-phase added in the settings (its own id) takes the targets of the standard phase of the same weeks of flowering
const STEER_WEEK = (w) => w <= 3 ? 'stretch' : w <= 6 ? 'bulking' : 'ripening';
function steerTarget(id, ph) { const base = STEER_DEF[id] || (ph && ph.from ? STEER_DEF[STEER_WEEK(ph.from)] : STEER_DEF.grow); return Object.assign({ guess: !STEER_DEF[id] }, base, (IRR.steer || {})[id] || {}); }
/** the days (newest first): {L0, L1, shots, p1, fc, p2, p3, low, first, last, tgt, phase, ongoing} */
/** subs (optional) = the substrate moisture sensors of Seymour: { S: [[t, %]], N: [[t, %]] } (S = south / coco, N = north / rockwool) */
const SUB_NAME = { S: 'חיישן נקז דרום', N: 'חיישן נקז צפון' }, SUB_COL = { S: '#d89a5b', N: '#22c3e6' };
/* our own substrate EC sensors (the second scale station) – shown on the chart, not used in the numbers */
const STEER_EC = { dev: 'M5-scale2', ids: [15, 16, 18, 20], col: ['#a3e635', '#f472b6', '#facc15', '#60a5fa'] };
STEER_EC.ids.forEach((id, i) => { SUB_NAME['ec' + id] = 'EC מצע ' + id + (id === 16 ? ' (עציץ משקל 2)' : '') + ' · שלנו'; SUB_COL['ec' + id] = STEER_EC.col[i]; });
SUB_COL.ecAvg = '#a3e635';
/* …and the room's air temperature (Seymour, one reading per 5 min) as `air`: the temperature compensation of a scale with no air
   sensor of its own, or whose sensor went silent (steerPrep) */
async function steerEcSubs(days) {
  const air = typeof seyKeys === 'function' && typeof SEY_CLIM !== 'undefined' ? seyKeys(SEY_CLIM, 'airTemperature', days).then((d) => { const m = new Map();
    (d.airTemperature || []).forEach((x) => { if (isFinite(x[0]) && isFinite(x[1])) m.set(Math.round(x[0] / 300000), x); }); return [...m.values()].sort((a, b) => a[0] - b[0]); }).catch(() => []) : Promise.resolve([]);
  const o = await steerEcOnly(days); o.air = await air; return o;
}
async function steerEcOnly(days) {
  try { const j = await api('action=sensors&days=' + Math.min(60, days) + '&device=' + STEER_EC.dev), o = {};
    (j.points || []).forEach((p) => { if (STEER_EC.ids.indexOf(+p.id) < 0) return; const v = Number(p.v[0]); if (!(v > 0.05)) return; (o['ec' + p.id] = o['ec' + p.id] || []).push([Date.parse(p.at), v]); });
    Object.keys(o).forEach((k) => o[k].sort((a, b) => a[0] - b[0])); return o; } catch (e) { return {}; }
}
/** the drying speed with the lights on, % of full an hour; null = not enough to call it measured.
    gaps = the settled readings after each shot (from 12 min after it, when the drain has run out, to the next shot or the lights off).
    One 45-min gap dries ~1% and the scale's noise is about the same, so a single gap says nothing. Every two readings 15–30 min
    apart in the same gap give a slope, and the median of all the slopes of the day is the speed: noise and one odd gap do not move it,
    and 30 min at most keeps the long stretch after the last shot from outweighing the rest. A pair across a step of the scale is skipped.
    Measured = 2 settled hours at least (4 gaps of 45 min), and 2/3 of the slopes show drying (less than that is noise around zero). */
function steerRate(gaps, steps, fc) {
  const M = 60000, sl = []; let span = 0;
  gaps.forEach((L) => { const n0 = sl.length;
    L.forEach((a, i) => { for (let j = i + 1; j < L.length && L[j].t - a.t <= 30.5 * M; j++) { const b = L[j]; if (b.t - a.t >= 14.5 * M && !steps.some((x) => x.t > a.t && x.t <= b.t)) sl.push((a.w - b.w) / fc * 100 / (b.t - a.t) * 3600000); } });
    if (sl.length > n0) span += L[L.length - 1].t - L[0].t; });
  return span >= 2 * 3600000 && sl.filter((v) => v > 0).length >= sl.length * 2 / 3 ? midOf(sl) : null;
}
/* the true median (the mean of the two middle values when their number is even) */
const midOf = (a) => { a = a.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y); const n = a.length; return n ? (a[n >> 1] + a[(n - 1) >> 1]) / 2 : null; };
/* ---------- the two scales (Oz 19.12: both enter the dryback, each one checked all the time) ----------
   Each scale is read on its own: its own steps, its own restart notes (resetAt), its own temperature compensation, and every % of
   its OWN full weight (two plants: grams are never averaged). Every day (today: the last 12 h) each scale is checked; a scale that
   fails is left out of the numbers, and the screen says which one and why. The healthy scales are joined into one virtual pot
   (steerJoin): the mean of their weights as a part of their own full weight, so the dryback of the joined pot is the mean of their
   drybacks. One scale left: its own numbers.
   None left: no advice (said in words). The limits, from the live data of 10–19.12.2026:
   · stale: no reading for 15 min (3 readings) while the other scale reports – out.
   · noise: the median distance of a reading from the mean of its two neighbours (away from shots and the lights switching), in %
     of the full weight. Scale 2 0.02–0.1% (0.7–3.8 g), scale 1 0.1–0.28% (3–9.5 g, by day). The "now" weight is the median of ~3
     readings, so at 0.6% its error is about ±0.4% – a fifth of the P2 band: over 0.6% (2× the worst day seen) the scale is out,
     over 0.25% it is named.
   · steps: 3 jumps or more with no irrigation in the day (one or two are taken out by the step logic and named) – out.
   · irrigations: most shots of the day into a pot dried 1.5% or more (3 at least) leave no rise of 0.4% of the full weight (and 2× the noise) – out.
     (Live 10–19.12: scale 2 rises 60–200 g; scale 1 10–50 g on a full pot in P1, 0–3 of 10–16 shots a day flat.)
   · coverage: readings for less than 60% of the day – out.
   · temperature: no air temperature at all (neither the station's nor the room's Seymour) – named: no compensation.
   · the scales disagree: both healthy, and the day (or night) drying speed of one is 2× the other's or more – not averaged (Oz
     19.12): the quieter scale of that day (the lower noise) alone; the warning names the one left out, both speeds and both noises. */
const STEER_OK = { stale: 15, noise: 0.6, noiseWarn: 0.25, steps: 3, rise: 0.4, cover: 0.6, ratio: 3 };
/* how much of the room each scale stands for (Oz 30.12). Pot 1: table 4, the west end by the standing dehumidifiers. Pot 2: table 10, the east end; the ceiling dehumidifiers
   are over all of the room, and the air in the middle is nearer to the east (VPD 1.08-1.32 there, 1.51 at pot 1). A third for the west is an estimate, not measured */
const STEER_ROOM = { 'M5-grow': 1, 'M5-scale2': 2 };
/** the mean of L by how much each scale stands for; dev(x) = its scale, a scale that is not in the list = 1 */
const steerMean = (L, val, dev) => { let a = 0, n = 0; L.forEach((x) => { const w = STEER_ROOM[dev(x)] || 1; a += w * val(x); n += w; }); return a / n; };
const steerScaleName = (dev) => (typeof SCALES !== 'undefined' && (SCALES.find((x) => x[0] === dev) || [])[1]) || dev;
/* the room's air temperature (Seymour) for the readings of a scale that has none of its own: the nearest reading 10 min away at most,
   moved by the usual difference between the station's own sensor and Seymour (when the scale has its own sensor at other times) */
function steerAir(mine, air) {
  const own = (p) => p.t != null && p.t !== '' && isFinite(+p.t), nOwn = mine.filter(own).length;
  const A = (air || []).filter((x) => x && isFinite(x[0]) && isFinite(x[1])).slice().sort((a, b) => a[0] - b[0]);
  if (!A.length || nOwn === mine.length) return { pts: mine, own: nOwn, sey: 0 };
  const near = (t) => { let lo = 0, hi = A.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (A[m][0] < t) lo = m + 1; else hi = m; }
    let b = null; [lo - 1, lo].forEach((i) => { if (A[i] && Math.abs(A[i][0] - t) <= 10 * 60000 && (!b || Math.abs(A[i][0] - t) < Math.abs(b[0] - t))) b = A[i]; }); return b ? b[1] : null; };
  const dif = []; mine.forEach((p) => { if (!own(p)) return; const v = near(Date.parse(p.at)); if (v != null) dif.push(+p.t - v); });
  const off = dif.length >= 12 ? midOf(dif) : 0; let sey = 0;
  const pts = mine.map((p) => { if (own(p)) return p; const v = near(Date.parse(p.at)); if (v == null) return p; sey++; return Object.assign({}, p, { t: Math.round((v + off) * 100) / 100, tSey: true }); });
  return { pts, own: nOwn, sey, off };
}
/* the readings of one scale, ready for the dryback: temperature-compensated, 0 / lifted left out, cut at its last restart note */
function steerPrep(dev, points, c, subs) {
  const air = steerAir((points || []).filter((p) => p.device === dev), (subs || {}).air), TC = typeof tempComp === 'function' ? tempComp(air.pts, c) : { points: air.pts, tc: null };
  // ts = where the temperature came from: o = the station's own sensor, s = Seymour; hasT = compensated with its own sensor (a change of it marks a restart)
  const P = TC.points.filter((p) => p.w != null && isFinite(+p.w) && +p.w > 300).map((p) => ({ t: Date.parse(p.at), w: +p.w, hasT: p.wRaw != null && !p.tSey, ts: p.t == null || p.t === '' || !isFinite(+p.t) ? '' : p.tSey ? 's' : 'o' })).sort((a, b) => a.t - b.t);   // 0 = the scale was zeroed / lifted
  // a note "restart of the scale" (the plant on it was replaced / the pot moved): nothing measured before it counts
  // – for that scale only: a restart of scale 2 leaves the history of scale 1 alone
  const resetT = resetAt(dev);
  if (resetT) for (let i = P.length - 1; i >= 0; i--) if (P[i].t < resetT) P.splice(i, 1);
  return { P, tc: TC.tc, air };
}
/** the health of one scale on each day (today: the last 12 h): { ok, why: [reasons it is out], warn: [named, still in], noise (g), stale } */
function steerHealth(r, S) {
  const now = Date.now(), P = r.P, last = P.length ? P[P.length - 1].t : null, Lq = lightsOf(), sw = [hm2min(Lq.on), hm2min(Lq.off)];
  const lightHour = (t) => { const d = new Date(t), m = d.getHours() * 60 + d.getMinutes(); return sw.some((x) => { const q = (m - x + 1440) % 1440; return q < 60 || q > 1380; }); };
  const fcAll = midOf(r.days.map((d) => d.fc)) || (P.length ? Math.max(...P.map((p) => p.w)) : null);
  return r.days.map((d, k) => {
    // (from its first reading on: the start of the data or a restart note is not a gap)
    const a = Math.max(k ? d.L0 - 3600000 : now - 12 * 3600000, P.length ? P[0].t : 0), b = Math.min(d.N0, now), L = P.filter((p) => p.t >= a && p.t <= b), fc = d.fc || fcAll, why = [], warn = [];
    const h = { ok: false, why, warn, noise: null, stale: !k && (last == null || now - last > STEER_OK.stale * 60000), last };
    if (d.L0 - 3600000 > now) { h.ok = true; return h; }                    // a day still to come
    if (b <= a) { why.push('אין קריאות'); return h; }                       // before its first reading (or its restart note)
    if (!L.length || !fc) { why.push('אין קריאות'); return h; }
    const cover = Math.min(1, L.length / ((b - a) / 300000)); if (cover < STEER_OK.cover) why.push('קריאות רק ב-' + Math.round(cover * 100) + '% מהזמן');
    // noise: a reading against the mean of its two neighbours (the drying in 10 min is a straight line, it cancels out)
    const quiet = (t) => !S.some((s) => t >= s - 5 * 60000 && t <= s + 45 * 60000) && !lightHour(t), res = [];
    for (let i = 1; i < L.length - 1; i++) if (L[i + 1].t - L[i - 1].t <= 12 * 60000 && quiet(L[i].t)) res.push(Math.abs(L[i].w - (L[i - 1].w + L[i + 1].w) / 2));
    h.noise = res.length >= 12 ? midOf(res) : null; const nP = h.noise != null ? h.noise / fc * 100 : null;
    if (nP > STEER_OK.noise) why.push('רעש ' + fmt(h.noise) + ' g בין קריאות (' + fmt(nP, 2) + '% מהמלא, מותר עד ' + STEER_OK.noise + '%)');
    else if (nP > STEER_OK.noiseWarn) warn.push('רעש ' + fmt(h.noise) + ' g בין קריאות');
    // jumps with no irrigation (the step logic takes each one out; many in a day = the scale is not reliable)
    const st = r.steps.filter((x) => !x.water && x.t >= a && x.t <= b);
    if (st.length >= STEER_OK.steps) why.push(st.length + ' קפיצות בלי השקיה'); else if (st.length) warn.push(st.length === 1 ? 'קפיצה אחת בלי השקיה (תוקנה)' : st.length + ' קפיצות בלי השקיה (תוקנו)');
    // every irrigation should show on the scale
    // P is in today's frame (the steps after the day are in it): the day's full weight in that frame = D.fc + D.shift
    const fcP = d.fc ? d.fc + (d.shift || 0) : fc, md = (x, y) => midOf(P.filter((p) => p.t >= x && p.t <= y).map((p) => p.w)), sh = S.filter((s) => s >= a && s <= b - 15 * 60000);
    // (only a shot into a pot that had dried 1.5% at least: on a full pot – P1 – the water mostly runs through)
    const rise = sh.map((s, i) => { const pre = md(s - 20 * 60000, s - 1), L2 = P.filter((p) => p.t >= s && p.t <= Math.min(s + 15 * 60000, (sh[i + 1] || Infinity) - 60000)); return pre != null && pre <= fcP * 0.985 && L2.length ? Math.max(...L2.map((p) => p.w)) - pre : null; }).filter((v) => v != null);
    const flat = rise.filter((v) => v < Math.max(STEER_OK.rise / 100 * fc, 2 * (h.noise || 0))).length;
    if (rise.length >= 3 && flat > rise.length / 2) why.push(flat + ' מתוך ' + rise.length + ' השקיות לא נראו במשקל');
    else if (flat && rise.length >= 3) warn.push(flat + ' מתוך ' + rise.length + ' השקיות לא נראו במשקל');
    // the temperature for the compensation
    const nT = L.filter((p) => p.ts).length, nS = L.filter((p) => p.ts === 's').length;
    if (!nT) warn.push('אין טמפרטורה – בלי פיצוי טמפרטורה'); else if (nS && r.tc && r.tc.k) warn.push('טמפ׳ לפיצוי מ-Seymour (' + Math.round(nS / L.length * 100) + '% מהקריאות)');
    h.ok = !why.length; return h;
  });
}
/* the virtual pot of the healthy scales: at every reading, the mean of their weights as a part of their own full weight of that
   day (×the main scale's usual full weight, so its numbers read like grams of a pot). An irrigation day runs from its first shot to
   the next day's first shot: the scales taken in and their full weights change only there, where the water comes in, so the line
   never jumps in the middle of a dryback (the change is lost in the rise of the shot). A scale with no reading in a 5-min slot
   keeps its last one for 15 min, so the mean does not jump between the scales when one reading is late. */
function steerJoin(runs, sets, days, S) {
  const B = 300000, own = (r) => r.days.map((d) => d.fc || null), Kv = midOf(own(runs[0])) || Math.max(...runs[0].P.map((p) => p.w));
  // P is in today's frame (the steps after a day are in it); the day's own weights (what the scale showed then) = P − D.shift, against
  // its own full weight D.fc – the scale's own numbers. A day with no full weight: the usual one, in P's frame
  const part = runs.map((r) => { const all = midOf(r.days.map((d) => d.fc ? d.fc + (d.shift || 0) : null)) || Math.max(...r.P.map((p) => p.w));
    return (w, k) => { const d = r.days[k]; return d.fc ? (w - (d.shift || 0)) / d.fc : w / all; }; });
  const start = days.map((d) => S.find((t) => t >= d.L0 - 2 * 3600000 && t < d.N0 - 2 * 3600000) || d.L0);
  const dayOf = (t) => { for (let k = 0; k < days.length; k++) if (t >= start[k] - 60000) return k; return days.length - 1; };   // the shot itself (±1 min) opens the day
  const bins = runs.map((r) => { const m = new Map(); r.P.forEach((p) => m.set(Math.round(p.t / B), p)); return m; });
  const keys = [...new Set([].concat(...bins.map((m) => [...m.keys()])))].sort((a, b) => a - b), seen = runs.map(() => null), out = [];
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  keys.forEach((b) => {
    const now = runs.map((r, i) => { const p = bins[i].get(b); if (p) seen[i] = p; return p; }), t0 = Math.round(mean(now.filter(Boolean).map((p) => p.t))), k = dayOf(t0), lev = [];
    let any = false; runs.forEach((r, i) => { if (!sets[k].includes(r)) return; const p = now[i] || (seen[i] && t0 - seen[i].t <= 15 * 60000 ? seen[i] : null); if (!p) return; if (now[i]) any = true; lev.push([part[i](p.w, k), r.dev]); });
    if (any) out.push({ t: t0, w: Kv * steerMean(lev, (x) => x[0], (x) => x[1]), hasT: true });
  });
  return out;
}
/* ---------- the drain EC is rising (Oz 23.12: a warning only, the targets do not move) ----------
   The dryback alone says "dries slowly, space the irrigations out" also while salts build up in the pot, and then fewer irrigations and
   less drain push the EC further up (22.12.2026). So the drain EC of Seymour (runoffCycleEC, one value per irrigation) is followed on
   each side on its own: S = 3 coco pots, N = 3 rockwool pots of table 1 only.
   Rising = the median of the newest day (3 drains at least; early in the day that is yesterday) is 15% or more above the lowest of the
   3 measured days before it, and has not come down from the day before (3% slack). Live 29.11–22.12: a day outside the marked ones moves up to 14%;
   it marks 3–4.12, 16–18.12 and 21–22.12. The mornings run higher than the rest of the day, so today is set against the same hours of the days
   before (Oz 27.12; a day with under 3 drains by then: its first 3). A warning only: no number of the suggestion moves with it. Not a ratio to the irrigation water: Seymour's own reading of it is drain water in the north. */
const STEER_EC_UP = { n: 3, days: 3, up: 0.15, slack: 0.03 };
const STEER_DRAIN = { S: 'דרום (קוקוס)', N: 'צפון (צמר סלעים, שולחן 1 בלבד)' };
/** the rise was measured on a day before today: the warning says so (Oz 31.12) */
const steerEcOld = (up, now) => !!(up && up.length) && up.every((x) => x.at < new Date(now).setHours(0, 0, 0, 0));
/** subs.dcS / subs.dcN = [[t, EC]] of the drain → [{ k, from, to, since, at }] for the sides that rise (since / at = the days compared) */
function steerEcUp(subs) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const out = [];
  ['S', 'N'].forEach((k) => {
    const by = new Map(); ((subs || {})['dc' + k] || []).forEach((p) => { if (!(+p[1] > 0)) return; const q = new Date(p[0]).setHours(0, 0, 0, 0); by.set(q, (by.get(q) || []).concat([[p[0] - q, +p[1]]])); });
    const N = STEER_EC_UP.n, full = [...by].filter((x) => x[1].length >= N).sort((a, b) => a[0] - b[0]), nw = full[full.length - 1]; full.forEach((x) => x[1].sort((a, b) => a[0] - b[0]));
    const till = nw && nw[0] === +d0 ? nw[1][nw[1].length - 1][0] + 30 * 60000 : Infinity;   // the hour of today's newest drain
    const L = full.map((x) => { const e = x[1].filter((p) => p[0] <= till); return { t: x[0], v: midOf((e.length >= N ? e : x[1].slice(0, N)).map((p) => p[1])) }; }), c = L.pop();
    if (!c || !L.length || d0 - c.t > 1.5 * DAY) return;                                  // nothing new since yesterday: no saying
    const pr = L.filter((x) => c.t - x.t < (STEER_EC_UP.days + 1.5) * DAY).slice(-STEER_EC_UP.days); if (!pr.length) return;
    const lo = pr.reduce((a, x) => x.v < a.v ? x : a);
    if (c.v >= lo.v * (1 + STEER_EC_UP.up) && c.v >= pr[pr.length - 1].v * (1 - STEER_EC_UP.slack)) out.push({ k, from: lo.v, to: c.v, since: lo.t, at: c.t });
  });
  return out;
}
/** the usual minutes between the P2 irrigations of the last 3 days before today; null = not known */
function steerUsualGap(D) { const g = []; D.slice(1).filter((x) => x.p1 && x.shots.length).slice(0, 3).forEach((x) => { const L = x.shots.filter((t) => t >= x.p1.to); for (let i = 1; i < L.length; i++) g.push((L[i] - L[i - 1]) / 60000); }); return midOf(g); }
function steerDays(events, points, nDays, subs) { const D = steerDaysOf(events, points, nDays, subs); if (D[0]) D[0].ecUp = steerEcUp(subs);
  // the drain EC of each day, for the line on the chart (steerDrainEc): { S: [[t, EC]], N: … }
  D.forEach((d) => { d.dc = {}; ['S', 'N'].forEach((k) => { const L = ((subs || {})['dc' + k] || []).filter((p) => +p[1] > 0 && p[0] >= d.L0 - 3600000 && p[0] <= d.N0); if (L.length) d.dc[k] = L; }); });
  return D; }
/* an irrigation stopped by hand (Oz 26.12, 14:45: 0.03 m³ instead of 0.31) leaves a line in Eldar with hardly any water: less than a quarter of the usual
   (the median of the events given, 5 at least) is not an irrigation. It is judged 15 min after its start (or when a later one came): till then it may still be running, and counts. */
const STEER_CANCEL = { part: 0.25, n: 5, min: 15 };
/** the events that are real irrigations; off = true: the cancelled ones instead */
function steerReal(events, off) {
  const L = (events || []).filter((e) => IRR.progs.includes(+e.prog) && e.water > 0), usual = L.length >= STEER_CANCEL.n ? midOf(L.map((e) => +e.water)) : 0, run = Math.max(0, ...L.map((e) => Date.parse(e.at))),
    full = new Set(L.filter((e) => e.water >= usual * STEER_CANCEL.part || Date.parse(e.at) === run && Date.now() - run < STEER_CANCEL.min * 60000).map((e) => Date.parse(e.at)));
  return L.filter((e) => full.has(Date.parse(e.at)) !== !!off);
}
function steerDaysOf(events, points, nDays, subs) { const D = steerDaysReal(steerReal(events), points, nDays, subs), C = [...new Set(steerReal(events, true).map((e) => Date.parse(e.at)))].sort((a, b) => a - b);
  D.forEach((d) => { d.off = C.filter((t) => t >= d.L0 - 2 * 3600000 && t < d.N0 - 2 * 3600000); }); return D; }
/* ---------- a scale taken out by hand until its pot is full again (Oz 28.12: the dripper of pot 1 was clogged, it lacked a litre, the rest of the room did not) ----------
   from = the first day left out; full = its weight when full, before that (g; 25-26.12: 3,641-3,650). Back = after `n` irrigations in a row, 45 min apart at least, it settled
   at `part` of that or more: a pot watered by hand whose dripper is still clogged dries about 3% between two irrigations and does not pass. It joins the numbers from the
   next day on, so they do not jump within a day. While it is out, a rise with no irrigation is water poured by hand, not a jump of the scale. To take a scale out: a line here */
const STEER_OUT = {};
/* a scale that was moved or calibrated: its older readings are of another scale, and are not read at all (Oz 29.12: pot 1 lifted, the bolts tightened; back in the numbers 30.12) */
const STEER_SINCE = { 'M5-grow': '2026-12-29T13:20:00+02:00' };
/** when the pot was full again (the time of the shot), or null. P = its readings as they came */
function steerBack(o, P, S) {
  if (o.hold) return null;   // hold = never back by itself (Oz 29.12: calibrated 28.12, `full` is of the old scale): only by a change of this line
  const from = Date.parse(o.from); let k = 0, last = 0;
  for (const [i, t] of S.entries()) { if (t < from || t - last < 45 * 60000) continue;
    const w = midOf(P.filter((p) => p.t >= t + STEER_SET * 60000 && p.t <= Math.min(t + 25 * 60000, (S[i + 1] || Infinity) - 60000)).map((p) => p.w)); if (w == null) continue;
    last = t; k = w >= o.full * o.part ? k + 1 : 0; if (k >= o.n) return t; }
  return null;
}
function steerDaysReal(events, points, nDays, subs) {
  const c = (R.grow && R.grow.cycle) || store.get('cycle') || {}, dev = c.scale || 'M5-grow', dev2 = c.scale2 || (dev === STEER_EC.dev ? '' : STEER_EC.dev);
  const S = (events || []).filter((e) => IRR.progs.includes(+e.prog) && e.water > 0).map((e) => Date.parse(e.at)).sort((a, b) => a - b);
  const ml = steerMl(events), fl = IRR.flow || {}, fac = fl.scale > 0 && fl.avg > 0 ? fl.scale / fl.avg : 1;   // fac: the drippers of the main scale's pot against a regular pot's
  const runs = [dev, dev2].filter(Boolean).map((d) => { const pr = steerPrep(d, STEER_SINCE[d] ? (points || []).filter((p) => p.device !== d || Date.parse(p.at) >= Date.parse(STEER_SINCE[d])) : points, c, subs); const o = STEER_OUT[d], back = o ? steerBack(o, pr.P, S) : null; return pr.P.length ? Object.assign(steerOne(pr.P, S, subs, nDays, c, (t) => (ml.get(t) || 0) * (d === dev ? fac : 1), o ? [Date.parse(o.from), back || Infinity] : null), { out: o ? { why: o.why, from: Date.parse(o.skip || o.from), back } : null, dev: d, fac: d === dev ? fac : 1, name: steerScaleName(d), tc: pr.tc, air: pr.air }) : null; }).filter(Boolean);
  if (!runs.length) return steerOne([], S, subs, nDays, c).days;
  runs.forEach((r) => { steerDrains(r); r.health = steerHealth(r, S);
    if (r.out) r.days.forEach((d, k) => { if (d.N0 > r.out.from && !(r.out.back && d.L0 > r.out.back)) { r.health[k].ok = false; r.health[k].why.unshift(r.out.why); } }); });
  // today: a silent scale is out only while another one still reports (all silent: the advice itself says there is no new weight)
  const fresh = runs.filter((r) => !r.health[0].stale);
  if (fresh.length) runs.forEach((r) => { const h = r.health[0]; if (h.stale && h.ok) { h.ok = false; h.why.push('אין קריאה מאז ' + (h.last ? hm(h.last) : '—')); } });
  const days0 = runs[0].days, has = (r, k) => (r.days[k].pts || []).length > 0, okOf = (k) => runs.filter((r) => r.health[k].ok && has(r, k));
  // the scales disagree: both healthy, and one dries 3× as fast as the other or more (it was 2×; Oz 30.12: pot 1 stands on the west side by the row of dehumidifiers, pot 2 at the east wall: 2.2× there is real) (the day, else the night). Then they are not
  // averaged (Oz 19.12): the quieter scale that day (the lower noise) carries the numbers alone; the other one is named
  const noiseOf = (r, k) => r.health[k].noise == null ? Infinity : r.health[k].noise;
  const dis = days0.map((d, k) => { const ok = okOf(k); if (ok.length < 2) return null;
    for (const f of ['rateDay', 'rateNight']) { const v = ok.map((r) => r.days[k][f]); if (v.some((x) => x == null || !(x > 0.05))) continue; const hi = Math.max(...v), lo = Math.min(...v); if (hi / lo < STEER_OK.ratio) continue;
      const keep = ok.slice().sort((a, b) => noiseOf(a, k) - noiseOf(b, k))[0], drop = ok.filter((r) => r !== keep);
      return { f, ratio: hi / lo, v: ok.map((r) => [r.name, r.days[k][f]]), keep: keep.dev, keepName: keep.name, drop: drop.map((r) => r.dev), dropName: drop.map((r) => r.name), noise: ok.map((r) => [r.name, r.health[k].noise]) }; }
    return null; });
  const sets = days0.map((d, k) => { const ok = okOf(k); return dis[k] ? ok.filter((r) => r.dev === dis[k].keep) : ok.length ? ok : runs.filter((r) => has(r, k)); });
  // one healthy scale on every day that has one: its own numbers (a day with none healthy is marked noScale anyway); none ever: the one with readings
  const good = [...new Set([].concat(...sets.map((L, k) => L.filter((r) => r.health[k].ok && has(r, k)))))], all = [...new Set([].concat(...sets))];
  const base = good.length === 1 ? good[0] : !good.length && all.length <= 1 ? all[0] || runs[0] : null;
  const out = base ? base.days : steerOne(steerJoin(runs, sets, days0, S), S, subs, nDays, c).days;
  out.forEach((D, k) => {
    D.virt = !base; D.used = sets[k].filter((r) => r.health[k].ok).map((r) => r.dev); D.noScale = !D.used.length && runs.some((r) => has(r, k));
    D.scales = runs.map((r) => { const x = r.days[k], f = x.fc || midOf(r.days.map((y) => y.fc)), h = r.health[k];
      return { dev: r.dev, name: r.name, out: r.out, ok: h.ok, why: h.why, warn: h.warn, noise: h.noise, used: D.used.includes(r.dev), full: f, rateDay: x.rateDay, rateNight: x.rateNight, p2: x.p2, p3: x.p3, steps: x.steps || [], tc: r.tc, wat: x.wat || [], share: r.share,
        pts: f ? (x.pts || []).map((p) => [p.t, (f - p.w) / f * 100, p.w]) : [] }; });
    D.wat = steerWatJoin(runs.filter((r) => D.used.includes(r.dev)).map((r) => (r.days[k].wat || []).map((x) => Object.assign({ dev: r.dev }, x))));
    if (!base) D.steps = [].concat(...D.scales.filter((s) => s.used).map((s) => s.steps.map((x) => Object.assign({ dev: s.dev }, x))));
    if (dis[k]) D.disagree = dis[k];
  });
  out.forEach((D) => { D.ml = D.shots.map((t) => ml.get(t) || 0); });   // what each shot brought to a regular pot
  return out;
}
/* ---------- the drain of every shot, from the scale (Oz 26.12) ----------
   Came in = the line's water in Eldar ÷ the pots. Kept = how much the scale went up once the drain ran out (the drying meanwhile taken off).
   Drain = came in − kept. Two shots so close that the first one is still draining (P1 → P2, 3 min apart) are one.
   Not every pot gets the average: a dry pot keeps nearly all of its water, so what the shots into a dry pot (5% or more below full) keep
   shows how much this pot really gets (live 19–26.12: scale 2 ~97% of the average, scale 1 ~80%). That is the pot's share, 100% at most. */
const STEER_WAT = { dry: 5, n: 3, q: 0.75 };
/** the water of each shot, ml per pot: Map(time → ml) */
function steerMl(events) { const m = new Map(), pots = +IRR.pots > 0 ? +IRR.pots : 1290; (events || []).forEach((e) => { if (!IRR.progs.includes(+e.prog) || !(e.water > 0)) return; const t = Date.parse(e.at); m.set(t, Math.max(m.get(t) || 0, e.water * 1e6 / pots)); }); return m; }
/** each day's wat = [{ t, ml (came in), kept, drain }] of one scale, from the raw shots of steerOne */
function steerDrains(r) {
  const all = [].concat(...r.days.map((d) => d.wat || [])), dryK = all.filter((x) => x.dry >= STEER_WAT.dry && x.kept > 0.3 * x.ml && x.kept < 1.2 * x.ml).map((x) => x.kept / x.ml).sort((a, b) => a - b);
  r.share = dryK.length >= STEER_WAT.n ? Math.min(1, dryK[Math.floor((dryK.length - 1) * STEER_WAT.q)]) : 1;
  r.days.forEach((d) => { d.wat = (d.wat || []).filter((x) => x.kept <= 1.2 * x.ml).map((x) => { const ml = x.ml * r.share, kept = Math.max(0, Math.min(ml, x.kept)); return { t: x.t, ml, kept, drain: ml - kept, raw: x.ml / (r.fac || 1), def: d.fc - x.pre, dry: x.dry }; }); });
}
/** the same shot on the scales in the numbers: their mean */
function steerWatJoin(L) {
  const m = new Map(); L.forEach((a) => a.forEach((x) => m.set(x.t, (m.get(x.t) || []).concat(x))));
  return [...m].sort((a, b) => a[0] - b[0]).map(([t, v]) => { const f = (k) => steerMean(v, (x) => x[k], (x) => x.dev); return { t, ml: f('ml'), kept: f('kept'), drain: f('drain'), raw: f('raw'), dry: f('dry') }; });
}
/** the drain of a day (or of some of its shots): { ml, pct (of the water that came in), n, avg }; null = not measured.
    avg = the % of an average pot: the whole water of the line per pot (raw), less what the scale pots kept – as if it dries like them */
function steerDrainSum(wat) { const L = wat || [], ml = L.reduce((a, x) => a + x.drain, 0), tot = L.reduce((a, x) => a + x.ml, 0); const raw = L.reduce((a, x) => a + (x.raw || x.ml), 0); return L.length && tot > 0 ? { ml, pct: ml / tot * 100, n: L.length, avg: Math.max(0, (raw - (tot - ml)) / raw * 100) } : null; }
/* a pot is full when at least half of a shot runs out of it. Shots into a pot that was still filling read 0-31% (scale 2, 16-27.12.2026: 0-14, then 69-96 from
   the shot that filled it), so half is well clear of the noise. Shots under 17 min apart are one, as in steerOne. */
const STEER_FILL = 50;
/** the shot that filled the pot: { t }, { none: true, n } = every shot was measured and none did, null = a shot before it was not measured, so the hour is not known */
function steerFill(shots, wat) {
  const W = new Map((wat || []).map((x) => [x.t, x])), H = (shots || []).filter((t, i) => (!i || t - shots[i - 1] >= (STEER_SET + 5) * 60000) && (W.has(t) || Date.now() - t > 25 * 60000)); if (!H.length) return null;
  for (const t of H) { const x = W.get(t); if (!x) return null; if (x.drain / x.ml * 100 >= STEER_FILL) return { t }; }
  return { none: true, n: H.length };
}
/** what drained on a day, for the daily summary, the drain alert and the room page: { pct, avg, n } of the pots in the numbers together, and each healthy scale on its own */
function steerDayDrain(d) {
  if (!d || !d.shots.length) return null; const s = steerDrainSum(d.wat), one = (x) => { const q = steerDrainSum(x.wat); return { dev: x.dev, name: x.name, used: x.used, pct: q && q.pct, n: q ? q.n : 0, max: q ? Math.max(...x.wat.map((w) => w.drain / w.ml * 100)) : null, fill: steerFill(d.shots, x.wat) }; };
  return { L0: d.L0, pct: s && s.pct, avg: s && s.avg, n: s ? s.n : 0, shots: d.shots.length, scales: (d.scales || []).filter((x) => x.ok && x.wat.length).map(one) };
}
/** the irrigation days of one scale (its readings P from steerPrep): { days, steps, P }. mlAt(t) = the water of the shot at t, ml per pot */
function steerOne(P, S, subs, nDays, c, mlAt, hand) {
  const SM = subs || {};
  // a step of the scale: within 12 minutes, with no irrigation then, the weight moves more than an irrigation can move it
  // (the pot lifted or moved, the scale zeroed, water poured by hand). From that point the readings are shifted back by the
  // step, so the dryback keeps its meaning; the day is marked. The readings BEFORE the step are moved, so the newest ones stay
  // exactly what the scale shows now.
  const steps = [], nearShot = (a, b) => S.some((t) => t >= a - 5 * 60000 && t <= b + 2 * 60000);
  // did the substrate sensors get water then too? (then the jump is real water – poured by hand – not the scale)
  const subRise = (a, b) => ['S', 'N'].some((k) => { const L = (SM[k] || []).filter((p) => p[0] >= a - 10 * 60000 && p[0] <= b + 20 * 60000); if (L.length < 2) return false;
    const pre = L.filter((p) => p[0] <= a), v0 = pre.length ? pre[pre.length - 1][1] : L[0][1]; return Math.max(...L.map((p) => p[1])) - v0 > 0.5; });
  const subSeen = (a, b) => ['S', 'N'].some((k) => (SM[k] || []).some((p) => p[0] >= a - 10 * 60000 && p[0] <= b + 20 * 60000));
  // the level before (median of 3 readings) against the level after (median of the next 3): a single odd reading does not count.
  // How big a step must be: 70 g normally (more than an irrigation adds to this pot); 40 g across a gap in the readings or where
  // the air sensor drops out / comes back (a restart, a touched station); 150 g in the hour after the lights go on / off (the
  // temperature moves the load cell then). Not a step: an irrigation then, or the water running out in the 45 min after one.
  const medW = (a) => { const v = a.map((p) => p.w).sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
  const Lq = lightsOf(), sw = [hm2min(Lq.on), hm2min(Lq.off)], lightHour = (t) => { const d = new Date(t), m = d.getHours() * 60 + d.getMinutes(); return sw.some((x) => { const q = (m - x + 1440) % 1440; return q < 60 || q > 1430; }); };
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], gap = b.t - a.t > 8 * 60000, tChange = a.hasT !== b.hasT;
    if (b.t - a.t > 3 * 3600000) continue;                     // a long outage: no telling what happened
    const before = medW(P.slice(Math.max(0, i - 2), i + 1)), after = medW(P.slice(i + 1, i + 4)), dw = after - before;
    const thr = gap || tChange ? 40 : lightHour(b.t) ? 150 : 70;
    if (Math.abs(dw) <= thr || nearShot(a.t - 5 * 60000, b.t + 5 * 60000)) continue;
    if (dw < 0 && S.some((t) => t <= b.t && t > b.t - 45 * 60000)) continue;
    if (hand && b.t >= hand[0] && b.t <= hand[1]) { if (dw > 0) steps.push({ t: b.t, dw, water: true }); continue; }   // the pot is being filled by hand
    if (dw > 0 && subRise(a.t, b.t)) { steps.push({ t: b.t, dw, water: true }); continue; }   // real water (by hand): kept
    steps.push({ t: b.t, dw, checked: subSeen(a.t, b.t), gap: gap || tChange });
    for (let k = 0; k <= i; k++) P[k].w += dw;
    // a reading half-way between the two levels (the step took two readings) is dropped
    if (P[i + 2] && Math.abs(P[i + 1].w - after) > thr / 2 && Math.abs(P[i + 2].w - after) <= thr / 2) P.splice(i + 1, 1);
  }
  const Lt = lightsOf(), on = hm2min(Lt.on), off = hm2min(Lt.off), out = [];
  // every day is read in its own frame: the shifts of the steps found after its end are taken off again, so the full weight
  // and every % of a past day stay what they were when the day ended (a step found today does not change them). The steps of
  // the day itself stay in (the dryback in grams goes on across them). D.shift = what to add to bring the day to today's frame.
  let own = 0; const shiftAfter = (t) => steps.filter((x) => !x.water && x.t > t).reduce((a, x) => a + x.dw, 0);
  const wIn = (a, b) => P.filter((p) => p.t >= a && p.t <= b).map((p) => own ? { t: p.t, w: p.w - own, hasT: p.hasT } : p), mx = (L) => L.length ? Math.max(...L.map((p) => p.w)) : null, mn = (L) => L.length ? Math.min(...L.map((p) => p.w)) : null;
  // the weight before a shot: the median of the readings of the 20 min before it (not after it – and from the first rise of more than
  // 40 g above the median of the readings before it on, the water is already there – also when it arrives over two readings: Eldar's
  // time comes a few minutes late, now and then ~10; one noisy reading is not 40 g off a median). A median, not the lowest
  // reading: the lowest one of 4–5 noisy readings sits ~1.2 σ low, and one odd reading (the lights-on swing) would be the result.
  // rg (g/h) = the drying speed: each reading is moved on to the shot itself
  const preW = (t, from, rg) => { const L = wIn(Math.max(t - 20 * 60000, from || 0), t - 1); let n = L.length; for (let i = 1; i < L.length; i++) if (L[i].w - midOf(L.slice(0, i).map((p) => p.w)) > 40) { n = i; break; } return midOf(L.slice(0, n).map((p) => p.w - (rg || 0) * (t - p.t) / 3600000)); };
  let rg0 = 0;
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  for (let k = nDays - 1; k >= 0; k--) {          // oldest first: today can lean on the full weight of the days before it
    const day = d0.getTime() - k * DAY, L0 = day + on * 60000, L1 = day + off * 60000 + (off <= on ? DAY : 0), N0 = L0 + DAY;
    const nextFirst = S.find((t) => t >= N0 - 2 * 3600000 && t < N0 + 12 * 3600000);
    own = shiftAfter(Math.max(N0 + 3600000, nextFirst || 0));
    const shots = S.filter((t) => t >= L0 - 2 * 3600000 && t < N0 - 2 * 3600000);
    const ph = (phaseOf(c, L0 + 6 * 3600000) || {}).ph || null, pid = ph ? ph.id : 'grow';
    const D = { L0, L1, N0, shift: own, shots, phase: ph ? ph.name : '', pid, tgt: steerTarget(pid, ph), pts: wIn(L0 - 3600000, Math.min(N0 + 3600000, Date.now())) };
    if (!shots.length || L0 > Date.now()) { out.unshift(D); continue; }
    // the day's drying speed in g/h (early in the day: the last one measured), see steerRate
    const rgDay = steerRate(shots.map((t, i) => wIn(Math.max(t + STEER_SET * 60000, L0 + 45 * 60000), Math.min((shots[i + 1] || Infinity) - 60000, L1))), steps, 100); if (rgDay != null) rg0 = Math.max(0, rgDay);
    // the weight after each shot (until the next one, 40 min at most) and just before it
    const peak = shots.map((t, i) => mx(wIn(t - 2 * 60000, Math.min(t + 40 * 60000, (shots[i + 1] || Infinity) - 60000)))), pre = shots.map((t, i) => preW(t, i ? shots[i - 1] + STEER_SET * 60000 : 0, rg0));
    // the weight at the moment the drain ran out (12 min after the shot), from the readings 12–22 min after it. The peak right after a
    // shot is water passing through, not water the pot keeps. null = the last shot was less than 12 min ago (still draining);
    // real[i] = false: no reading between the drain's end and the next shot
    const real = [], settle = shots.map((t, i) => { const t1 = t + STEER_SET * 60000, L = wIn(t1, Math.min(t + 22 * 60000, (shots[i + 1] || Infinity) - 60000)); real[i] = L.length > 0;
      return L.length ? midOf(L.map((p) => p.w + rg0 * (p.t - t1) / 3600000)) : t1 > Date.now() ? null : peak[i]; });
    const top = (i) => settle[i] != null ? settle[i] : peak[i];
    // what each shot brought and what the pot kept (steerDrains makes the drain of it); shots 17 min apart or less are one
    D.wat = []; if (mlAt) { let g = 0; shots.forEach((t, i) => { if (shots[i + 1] - t < (STEER_SET + 5) * 60000) return; const f = g; g = i + 1; if (!real[i] || pre[f] == null || steps.some((x) => x.t > shots[f] - 20 * 60000 && x.t < t + 22 * 60000)) return;
      const ml = shots.slice(f, i + 1).reduce((q, x) => q + mlAt(x), 0); if (ml >= 40) D.wat.push({ t: shots[f], ml, kept: settle[i] - pre[f] + rg0 * (t - shots[f] + STEER_SET * 60000) / 3600000, pre: pre[f] }); }); }
    // full weight = the middle of the 3 highest weights after the drain ran out (one odd reading does not move it);
    // P1 ends at the first shot after which the pot is (almost) full again – 98% of that
    const sk = settle.filter((v, i) => real[i]), pk = (sk.length ? sk : peak.filter((v) => v != null)).sort((x, y) => y - x); if (!pk.length) { out.unshift(D); continue; }
    let fc = pk.length >= 3 ? pk[1] : pk[0];
    // today, while the morning irrigations are still filling the pot, its own peaks are not yet "full": the full weight of the
    // last days (without a jump of the scale) is the reference, so P1 goes on until the pot really is full again
    const prevFc = out.filter((x) => x.fc && !x.jump).slice(0, 3).map((x) => x.fcOwn + x.shift - own).sort((a, b) => a - b), ref0 = prevFc.length ? prevFc[Math.floor(prevFc.length / 2)] : null;
    D.fcOwn = fc; if (k === 0 && ref0 && ref0 > fc) { fc = ref0; D.fcRef = true; }
    // …or, when the pot never gets that full (a reference from a hand-soaked pot), at the end of the morning's quick series (shots ≤ 35 min apart)
    let k1 = shots.findIndex((t, i) => (sk.length ? real[i] : peak[i] != null) && top(i) >= fc * 0.98);
    if (k1 < 0) { k1 = 0; while (k1 < shots.length - 1 && shots[k1 + 1] - shots[k1] <= 35 * 60000) k1++; }
    D.wat.forEach((x) => { x.dry = (fc - x.pre) / fc * 100; });
    D.fc = fc; D.p1 = { shots: k1 + 1, from: shots[0], to: shots[k1] };
    const dr = []; for (let i = k1 + 1; i < shots.length; i++) if (pre[i] != null && (sk.length ? real[i - 1] : top(i - 1) != null)) dr.push(Math.max(0, (top(i - 1) - pre[i]) / top(i - 1) * 100));
    D.p2 = dr.length ? { max: Math.max(...dr), avg: dr.reduce((a, b) => a + b, 0) / dr.length, shots: shots.length - k1 - 1 } : { max: null, avg: null, shots: shots.length - k1 - 1 };
    // the night: from the last shot to the first one next morning (or to now)
    const last = shots[shots.length - 1];
    // the end of the night: just before the first irrigation; while it has not come – the readings of the last 15 min, but not in the first 45 min
    // after the lights go on (the temperature jumps then and moves the scale): then the last 30 min before the lights went on
    const md = (L) => { const v = L.map((p) => p.w).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
    const nowT = Date.now(), inJump = nowT > N0 && nowT < N0 + 45 * 60000;
    const end = nextFirst ? preW(nextFirst, last + 12 * 60000) : inJump ? md(wIn(N0 - 30 * 60000, N0)) : md(wIn(nowT - 16 * 60000, nowT));
    const sl = settle[settle.length - 1], ref = sl != null ? sl : peak[peak.length - 1] || fc; D.lastPeak = sl === null ? null : ref; D.lastRaw = peak[peak.length - 1];
    D.p3 = end != null && nowT > last + 40 * 60000 ? { pct: Math.max(0, (ref - end) / ref * 100), ongoing: !nextFirst, end } : null;
    D.first = (shots[0] - L0) / 60000; D.last = (L1 - last) / 3600000; D.nextFirst = nextFirst || null;
    // drying speed (% of full an hour), with the lights on: see steerRate. In the dark: from the lights off to the lights on
    D.rateDay = rgDay == null ? null : rgDay * 100 / fc;
    const wa = midOf(wIn(Math.max(L1, last + 40 * 60000) - 10 * 60000, Math.max(L1, last + 40 * 60000) + 10 * 60000).map((p) => p.w)), wb = midOf(wIn(N0 - 20 * 60000, N0 - 1).map((p) => p.w)), dh = (N0 - Math.max(L1, last + 40 * 60000)) / 3600000;
    D.rateNight = wa != null && wb != null && dh > 2 ? Math.max(0, (wa - wb) / ref * 100 / dh) : null;
    // a jump of the scale (zeroed, the pot lifted) in the day makes the numbers of that day unreliable
    // (a gap in the readings – the scale showed 0 – and after it the weight moved more than an irrigation can move it)
    D.steps = steps.filter((x) => x.t > L0 - 3600000 && x.t < N0);
    // the substrate sensors of that day: % below their highest reading of the day (the same idea as the dryback of the scale)
    D.sub = {}; ['S', 'N'].concat(Object.keys(SM).filter((k) => /^ec\d+$/.test(k))).forEach((k) => { const L = (SM[k] || []).filter((p) => p[0] >= L0 - 3600000 && p[0] <= Math.min(N0 + 3600000, Date.now()) && p[1] > 0); if (L.length < 5) return;
      const top = Math.max(...L.filter((p) => p[0] >= L0 && p[0] <= N0).map((p) => p[1]).concat([0])) || Math.max(...L.map((p) => p[1])); D.sub[k] = { top, raw: L, pts: L.map((p) => [p[0], (top - p[1]) / top * 100]) }; });
    D.jump = D.steps.some((x) => !x.water) || P.some((p, i) => i && p.t > L0 && p.t < N0 && p.t - P[i - 1].t > 40 * 60000 && Math.abs(p.w - P[i - 1].w) > Math.max(120, ref * 0.05) && !S.some((t) => t > P[i - 1].t - 5 * 60000 && t < p.t));   // a gap in the data with irrigations in it is water, not a jump
    D.low = mn(wIn(L0, Math.min(N0, Date.now())));
    // the first drain of the day: the first runoff Seymour's drain trays measured after the first irrigation (S = coco, N = rockwool)
    D.drain = {}; ['S', 'N'].forEach((k) => { const f = (SM['rv' + k] || []).find((p) => p[1] > 0 && p[0] >= shots[0] && p[0] < N0 - 2 * 3600000); if (f) D.drain[k] = f[0]; });
    out.unshift(D);
  }
  return { days: out, steps, P };
}
/** what to do now (today): where the pot is, the drying speed, and the irrigation times that would bring it to the targets */
const med = (a) => { a = a.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
/** the dryback of a night, %: from the last shot (hOff hours before the lights go off) to the first one of the morning */
const steerNight = (rd, rn, hOff, darkH, firstH) => rd * STEER_PART.pm * Math.max(0, hOff - STEER_SET / 60) + rn * darkH + rd * STEER_PART.am * firstH;
/* ---------- the plan of a whole day (Oz 26.12: how long, how many in P1 and P2, how far apart) ----------
   The pot keeps what it is short of and the rest drains (328 shots, 5–26.12.2026: a pot short of 40–130 g kept 0.96–1.1 of that), so the
   water is a sum: what the pots lose ÷ (1 − the drain wanted).
   P1 = the night's loss, in shots of 5% of the coco (225 ml) at most, 20 min apart. P2 = from the end of P1 to the last irrigation, spaced by
   the middle of the stage's target. Length = the ml ÷ the dripper's ml a minute (measured by hand, IRR.flow.avg).
   Drain wanted: Oz's choice on the card. 50% for now is a step down from the ~60% an average pot got, not the aim (Oz 26.12: down in steps, watching
   the drain EC); the days so far had 27–65% and the drain EC did not follow it; under 27% was not tried with this feed. A rising drain EC is said
   on the card and changes nothing in the plan: Oz decides (27.12). */
/* P1 stops when the pots are full: only the spare a pot that gets 78% of the average needs to fill too (p1); the rest of the day's drain comes in P2 (Oz 26.12) */
const STEER_PLAN = { gap: 20, p1: 22, max: 0.05, drain: 50, opts: [20, 30, 40, 50], flow: 70 };
/* ---------- how much of the water the pots really take (Oz 27.12) ----------
   The plan took the drain wanted as what will drain: 20% wanted = 80% stays. A pot does not take that much, also a dry one: some of a shot runs through.
   20-27.12.2026, part of the line's water that stayed: 5% or more below full 0.64-0.76, in P2 at 2.5% or more below full ~0.6. With 20% wanted the pots
   got less than they lost, and were 2.3% below full after the first irrigations and 7.4% after the last. So the part that stays is measured, and the
   plan never counts on more. p1 = shots of the morning, p2 = the rest of the day, only
   those into a pot that lacked at least `room` of the shot (a nearly full pot drains the rest whatever it can take, that says nothing); the middle of the last 5 days that ended (today too,
   after the lights off), so it does not move in the day. Too few in P2: `rest` of what P1 showed (27.12: 0.62 against 0.76); none at all: the careful `def`, never the drain wanted alone.
   P2 is never taken as more than `rest` of P1, and gets `spare` more than the loss worked out: made on the evening of 26.12 the plan without them was still short on 27.12
   (the pots lost 2.7% an hour and not the 2.2% of the days before). Too much water only drains; too little dries the pots. */
const STEER_UP = { spare: 1.1, room: 0.75, n: 4, days: 5, min: 0.35, def: 0.65, rest: 0.82 };
/** the shots of a day that show what the pot can take */
const steerRoom = (d, F) => d.noScale || !d.p1 ? [] : (d.wat || []).filter((x) => x.raw > 0 && x.dry / 100 * F >= STEER_UP.room * x.raw);
function steerUptake(D, A) {
  const k = A.now < D[0].L1 ? 1 : 0, F = steerPot(D, A), a = [], b = []; D.slice(k, k + STEER_UP.days).forEach((d) => steerRoom(d, F).forEach((x) => (x.t <= d.p1.to ? a : b).push(x.kept / x.raw)));
  const f = (L) => L.length >= STEER_UP.n ? Math.max(STEER_UP.min, Math.min(1, midOf(L))) : null; const p1 = f(a), p2 = f(b); return { p1: p1 || p2 || STEER_UP.def, p2: p1 ? Math.min(p2 || 1, p1 * STEER_UP.rest) : p2 || STEER_UP.def };
}
/** how far below full the pot stayed after each shot, once the drain ran out: [[t, %]] (the readings 12-22 min after it) */
function steerAfter(d, fc) {
  return d.shots.map((t, i) => { const w = midOf((d.pts || []).filter((p) => p.t >= t + STEER_SET * 60000 && p.t <= Math.min(t + 25 * 60000, (d.shots[i + 1] || Infinity) - 60000)).map((p) => p.w)); return w == null || !(fc > 0) ? null : [t, Math.max(0, (fc - w) / fc * 100)]; }).filter(Boolean);
}
/** the pot does not come back to full in P2: { from, to } (% below full after a shot, the best one of the day and the last), or null. 22-26.12.2026: 2.4% at most */
const STEER_SINK = { low: 3, up: 1.5 };
function steerSink(D, A) {
  const d = D[0]; if (A.phase !== 'P2' || !d.p1) return null; const L = steerAfter(d, A.fc).filter((x) => x[0] >= d.p1.to); if (L.length < 3) return null;
  const to = L[L.length - 1][1], from = Math.min(...L.map((x) => x[1])); return to >= STEER_SINK.low && to - from >= STEER_SINK.up ? { from, to } : null;
}
/** the two pots are far from each other now, in points below their own full: { dry, dryPct, wet, wetPct } or null */
const STEER_APART = 8;
function steerApart(d) {
  const L = ((d && d.scales) || []).filter((x) => x.ok && x.pts.length >= 3).map((x) => ({ n: x.name, v: midOf(x.pts.slice(-3).map((p) => p[1])) })).sort((a, b) => b.v - a.v); if (L.length < 2) return null;
  const a = L[0], b = L[L.length - 1]; return a.v - b.v >= STEER_APART ? { dry: a.n, dryPct: a.v, wet: b.n, wetPct: Math.max(0, b.v) } : null;
}
const steerApartText = (x) => x.dry + ' ' + fmt(x.dryPct, 1) + '% מתחת למלא, ' + x.wet + ' ' + fmt(x.wetPct, 1) + '%';
/* ---------- the control (Oz 27.12: "never again irrigate by wrong numbers") ----------
   Every time the numbers are worked out they are checked against the weight itself, by a sum of its own (not the plan's): the water that will stay =
   the water suggested x the part that really stayed on the last days (all the shots of the mornings together, and all those of the rest of the day); it must cover what the pots are short of
   now + what they lose till the last irrigation. Under 95% of that (the plan itself aims at 110%) the numbers are not shown at all (block). The rest are warnings beside the numbers.
   { block: [text], warn: [text], cover (the part covered, null = not checked) } */
const STEER_CHECK = { cover: 0.95, miss: 4, n: 4 };
function steerCheck(D, A) {
  const d = D[0], M = 60000, H = 60 * M, g = A.go, block = [], warn = [], F = steerPot(D, A) / 100; let cover = null;
  if (g && g.min && A.rd != null && A.rn != null) {
    const part = (am) => { const Q = [].concat(...D.slice(0, 6).map((x) => steerRoom(x, F * 100).filter((q) => (q.t <= x.p1.to) === am))); return Q.length >= STEER_CHECK.n ? Q.reduce((a, x) => a + x.kept, 0) / Q.reduce((a, x) => a + x.raw, 0) : null; },
      am = part(true), pm = part(false), st1 = am || pm || STEER_UP.def, st2 = pm || (am ? am * STEER_UP.rest : STEER_UP.def), ml = (p) => p.n * p.min * steerFlow();
    if (g.part === 'plan' && A.wNow != null) { const on = A.now < d.L0 ? d.L0 : d.shots.length || A.now > d.L1 ? d.N0 : A.now, lit = Math.max(0, Math.min(d.L1, on) - Math.max(A.now, d.L0)) / H, dark = Math.max(0, on - Math.max(A.now, A.now < d.L0 ? A.now : d.L1)) / H;
      const need = Math.max(0, (A.fc - A.wNow) / A.fc * 100) + A.rd * STEER_PART.pm * lit + A.rn * dark + A.rd * STEER_PART.am * Math.max(0, g.at - on) / H + A.rd * (g.last - g.at) / H; cover = (ml(g) * st1 + ml(g.p2) * st2) / (need * F); }
    else if (g.part === 'P2') cover = g.min * steerFlow() * st2 / (A.rd * g.every / 60 * F);
    if (cover != null && cover < STEER_CHECK.cover) block.push('המים המוצעים מכסים רק ' + fmt(cover * 100) + '% ממה שהעציצים מאבדים');
  }
  if (A.none) block.push('אין משקל תקין'); else if (A.now - A.nowT > 20 * M) block.push('אין משקל חדש מאז ' + hm(A.nowT));
  if (A.sink) warn.push('העציץ לא חוזר למלא: ' + fmt(A.sink.to, 1) + '% מתחת אחרי ההשקיה');
  if (A.apart) warn.push('העציצים רחוקים זה מזה: ' + steerApartText(A.apart) + '. לבדוק טפטפת ומשקל');
  if (!A.none) { const out = (d.scales || []).filter((x) => !x.used).map((x) => x.name); if (out.length) warn.push(out.join(', ') + ' לא בחישוב, אין השוואה בין המשקלים');
    (d.scales || []).filter((x) => x.out && x.out.back && !x.used && x.pts.length).forEach((x) => warn.push(x.name + ' מלא שוב, נכנס לחישוב מחר')); }
  // the morning against what the evening before said
  const y = D[1], S = d.shots, ya = y && y.fc && y.shots.length ? steerAfter(y, y.fc) : [], w0 = S.length ? midOf((d.pts || []).filter((p) => p.t >= S[0] - 20 * M && p.t < S[0] - M).map((p) => p.w)) : null;
  if (ya.length && w0 != null && A.rd != null && A.rn != null && ya[ya.length - 1][0] === y.shots[y.shots.length - 1]) { const real = (A.fc - w0) / A.fc * 100, said = ya[ya.length - 1][1] + steerNight(A.rd, A.rn, (y.L1 - y.shots[y.shots.length - 1]) / H, (y.N0 - y.L1) / H, (S[0] - d.L0) / H);
    if (real - said > STEER_CHECK.miss) warn.push('הבוקר העציץ היה יבש מהצפי: ' + fmt(real, 1) + '% במקום ' + fmt(said, 1) + '%'); }
  return { block, warn, cover };
}
/** the control line under the suggestion: always there, also when all is well */
function steerCheckHtml(A) {
  const c = A && A.check; if (!c) return ''; const L = c.block.length ? c.block : c.warn;
  return '<div class="w stck" style="color:' + (c.block.length ? 'var(--red,#ff5d6c)' : L.length ? 'var(--amber,#f5b942)' : 'var(--green,#3ddc97)') + ';font-weight:700">' + (c.block.length ? '⛔ בקרה: ' : L.length ? '⚠ בקרה: ' : '✓ בקרה: תקין') + L.map(esc).join(' · ') + '</div>';
}
/** the same control for the server, from what was measured alone (no targets there): { sink, apart, none } of today */
function steerGuard(D) {
  const d = D && D[0]; if (!d || !d.shots.length) return null; const fc = d.fc || (D.find((x) => x.fc) || {}).fc, now = Date.now(); if (!fc) return null;
  return { none: !!d.noScale, sink: d.noScale || now > d.L1 ? null : steerSink(D, { phase: 'P2', fc }), apart: d.noScale || now - d.shots[0] < 90 * 60000 ? null : steerApart(d),
    back: (d.scales || []).filter((x) => x.out && x.out.back && now - x.out.back < 36 * 3600000).map((x) => ({ dev: x.dev, name: x.name, t: x.out.back, from: x.out.from })) };
}
const steerDrainWant = () => STEER_PLAN.opts.includes(+IRR.drain) ? +IRR.drain : STEER_PLAN.drain;   // kept on the server with the irrigation settings: the same on every screen
/* the full weight of the pots for the length: the middle of the last 3 days that ended, so it does not move within the day */
const steerPot = (D, A) => { const f = (d) => { const u = (d.scales || []).filter((x) => x.used && x.full > 0); return u.length ? steerMean(u, (x) => x.full, (x) => x.dev) : null; }, k = A.now < D[0].L1 ? 1 : 0; return midOf(D.slice(k, k + 3).map(f)) || f(D[0]) || A.fc; };
const steerFlow = () => IRR.flow && +IRR.flow.avg > 0 ? +IRR.flow.avg : STEER_PLAN.flow;   // ml a minute of a dripper
/** { day, p1: {at, n, every, ml, min}, p2: {…, dry}, total (ml a pot), drain (%), night (%), ec } of the next whole day: today until its first shot, then tomorrow; null = not measured.
    keep = the part of the water of P1 / P2 that stays. now = true: the numbers of today itself while it runs, from how dry the pots were before its first shot */
function steerPlan(D, A, want, now) {
  const d = D && D[0]; if (!d || !A || A.none || A.rd == null || A.rn == null) return null;
  const t = d.tgt, M = 60000, F = steerPot(D, A), today = !d.shots.length && A.now < d.L1 - 6 * 3600000, sh = today ? 0 : DAY;
  const darkH = (d.N0 - d.L1) / 3600000, firstH = t.first / 60, at = Math.max(d.L0 + sh + t.first * M, today ? A.now : 0), last = d.L1 + sh - A.hOff * 3600000, lastNow = d.shots.length ? Math.max(d.shots[d.shots.length - 1], A.phase === 'P3' ? 0 : A.lastAt) : A.lastAt;
  // how dry the pots are at the first shot, % of full
  const lit = (a) => Math.max(0, (at - Math.max(a, d.L0)) / 3600000), def0 = today && A.wNow != null ? Math.max(0, (A.fc - A.wNow) / A.fc * 100) + A.rn * Math.max(0, (d.L0 - A.now) / 3600000) + A.rd * STEER_PART.am * lit(A.now) : null;
  // the night starts from where the last shot left the pot, not from full (Oz 27.12: 7.4% below full were left out). Not while P1 still fills it (Oz 31.12: tomorrow's plan went from 4 shots to 7 at 07:00)
  const aft = d.shots.length && A.phase !== 'P1' ? steerAfter(d, A.fc) : [], left = aft.length ? aft[aft.length - 1][1] : 0, w0 = now && d.shots.length ? midOf((d.pts || []).filter((p) => p.t >= d.shots[0] - 20 * M && p.t < d.shots[0] - M).map((p) => p.w)) : null;
  const def = def0 != null ? def0 : w0 != null ? Math.max(0, (A.fc - w0) / A.fc * 100) : (now ? 0 : left) + steerNight(A.rd, A.rn, (d.L1 - lastNow) / 3600000, darkH, firstH);
  const ec = !!(A.ecUp && A.ecUp.length), dr = want / 100, flow = steerFlow(), g = F / 100;
  const max = STEER_PLAN.max * STEER_SUB_ML, up = steerUptake(D, A), e1 = Math.min(1 - Math.min(dr, STEER_PLAN.p1 / 100), up.p1), e2 = up.p2 / STEER_UP.spare; let n1 = 0, k1, ml1; do { n1++; k1 = (def + A.rd * (n1 - 1) * STEER_PLAN.gap / 60) * g; ml1 = k1 / e1 / n1; } while (ml1 > max && n1 < 15);
  const end = at + (n1 - 1) * STEER_PLAN.gap * M, iv = A.interval; if (last - end < 30 * M) return null;
  const n2 = Math.max(1, Math.round((last - end) / M / iv)), ev = Math.round((last - end) / M / n2 / 5) * 5, loss = A.rd * ev / 60 * g, ml2 = Math.max(((k1 + n2 * loss) / (1 - dr) - n1 * ml1) / n2, loss / Math.max(e2, 0.01)), total = n1 * ml1 + n2 * ml2, len = (ml) => Math.round(ml / flow * 12) / 12;   // to 5 seconds
  return { day: d.L0 + sh, p1: { at, n: n1, every: STEER_PLAN.gap, ml: ml1, min: len(ml1) }, p2: { at: end + ev * M, n: n2, every: ev, ml: ml2, min: len(ml2), dry: A.rd * Math.max(0, ev - STEER_SET) / 60 }, last: end + n2 * ev * M, total, drain: (1 - (k1 + n2 * loss) / total) * 100, want, def, keep: { p1: e1, p2: loss / ml2 }, night: steerNight(A.rd, A.rn, (d.L1 + sh - end - n2 * ev * M) / 3600000, darkH, firstH), flow, ec };
}
/** the same numbers of the last whole day as it was given; P1 = the first shots 10–35 min apart */
function steerGiven(D, A) {
  const d = D.find((x, i) => (i || A.phase === 'P3' && A.now > x.L1) && x.shots.length > 2 && x.ml); if (!d) return null; const S = d.shots, M = 60000; let k = 0; while (k < S.length - 1 && S[k + 1] - S[k] >= 10 * M && S[k + 1] - S[k] <= 35 * M) k++;
  const f = (a, b) => { const L = S.slice(a, b), m = d.ml.slice(a, b), g = L.slice(1).map((t, i) => (t - L[i]) / M); return L.length ? { at: L[0], n: L.length, every: midOf(g), ml: m.reduce((x, y) => x + y, 0) / m.length } : null; }, w = steerDrainSum(d.wat);
  return { day: d.L0, p1: f(0, k + 1), p2: f(k + 1), total: d.ml.reduce((x, y) => x + y, 0), drain: w && w.avg };
}
const minSec = (m) => { const s = Math.round(m * 60); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function steerPlanCard(D, A) {
  const want = steerDrainWant(), P = steerPlan(D, A, want); if (!A) return '';
  if (A.check && A.check.block.length) return '<div class="card" style="margin:8px 0;padding:10px 12px"><b>תוכנית השקיה</b> ' + steerCheckHtml(A) + '</div>';
  if (!P) return '<div class="card" style="margin:8px 0;padding:10px 12px"><b>תוכנית השקיה</b> <span class="muted small">אין מספיק נתונים</span></div>';
  const G = steerGiven(D, A), dn = (t) => dayKey(t) === dayKey(A.now) ? 'היום' : dayKey(t) === dayKey(A.now - 86400000) ? 'אתמול' : dm(t), m3 = (ml) => fmt(ml * (+IRR.pots || 1290) / 1e6, 2);
  // each part of the day: what is suggested, and under it what was given on the last whole day
  const line = (c, l, v) => '<tr class="' + c + '"><td>' + l + '</td>' + v.map((x) => '<td>' + x + '</td>').join('') + '</tr>';
  const part = (n, p, g) => '<tr class="h"><td colspan="6">' + n + '</td></tr>' + line('rec', 'מומלץ', [hm(p.at), p.n, p.every, minSec(p.min), m3(p.ml)]) + (g ? line('was', dn(G.day), [hm(g.at), g.n, g.every != null ? Math.round(g.every) : '—', minSec(g.ml / P.flow), m3(g.ml)]) : '');
  const sum = (l, v, w) => '<div><span>' + l + '</span><b>' + v + '</b>' + (w ? '<span>' + dn(G.day) + ' ' + w + '</span>' : '') + '</div>';
  return '<div class="card stplan" id="steerPlan"><div class="t"><b>' + (dayKey(P.day) === dayKey(A.now) ? 'תוכנית להיום' : 'תוכנית למחר') + '</b> <span>' + dm(P.day) + '</span></div>' +
    '<div class="dr"><span>נקז רצוי</span><div class="seg">' + STEER_PLAN.opts.map((v) => '<button data-dr="' + v + '"' + (typeof isOwner === 'function' && !isOwner() ? ' disabled' : '') + ' class="' + (v === want ? 'on' : '') + '">' + v + '%</button>').join('') + '</div></div>' +
    '<table><thead><tr><th></th><th>התחלה</th><th>השקיות</th><th>כל (דק׳)</th><th>משך</th><th>מ״ק</th></tr></thead><tbody>' + part('בוקר · P1', P.p1, G && G.p1) + part('המשך היום · P2', P.p2, G && G.p2) + '</tbody></table>' +
    '<div class="sum">' + sum('מים לעציץ', fmt(P.total / 1000, 1) + ' ל׳', G && fmt(G.total / 1000, 1)) + sum('נקז', fmt(P.drain) + '%', G && G.drain != null && '~' + fmt(G.drain) + '%') + sum('ייבוש בלילה', '~' + fmt(P.night, 1) + '%') + '</div>' +
    (P.ec ? '<div class="stw">' + (steerEcOld(A.ecUp, A.now) ? '⚠ EC בנקז עלה אתמול – המספרים לא השתנו. להוסיף מים: לבחור נקז גבוה יותר' : '⚠ EC בנקז עולה – המספרים לא השתנו. להוסיף מים: לבחור נקז גבוה יותר') + '</div>' : '') +
    (P.drain > want + 5 ? '<div class="stw">הנקז הצפוי גבוה מהרצוי: העציצים קולטים רק ~' + fmt(P.keep.p2 * 100) + '% מהמים</div>' : '') + (A.apart ? '<div class="stw">⚠ העציצים רחוקים זה מזה: ' + esc(steerApartText(A.apart)) + '. לבדוק טפטפת ומשקל</div>' : '') + '</div>';
}
/* ---------- the suggestion of the moment (Oz 26.12: one line, the most urgent first, the same on the chart, the monitor and the lock screen) ----------
   Only a suggestion: nothing is sent to Eldar. Eldar's irrigations arrive up to ~30 min late, so a missing one is said 40 min after its time.
   full: one shot that drains 50% is not enough (20–21.12 the first shot of the day did), the weight must be at 98% too. */
const STEER_SAY = { soon: 15, miss: 40, drain: 60, full: 50, quick: 35, eve: 90 };
/** when the next irrigation was to come by today's own spacing and by the hours of the last day, the later of the two; null = none left today */
function steerExpect(D, A) {
  const d = D[0], M = 60000, S = d.shots.concat(d.off || []).sort((a, b) => a - b), y = D.find((x, i) => i && x.shots.length); if (!y) return null;   // one cancelled by hand is not missing
  const Y = y.shots.map((t) => t - y.L0 + d.L0); if (!S.length) return Math.max(A.firstAt, Y[0]);
  const last = S[S.length - 1], yn = Y.find((t) => t > last + 10 * M); if (!yn) return null;
  const g = S.slice(1).map((t, i) => (t - S[i]) / M).filter((v) => v > STEER_SAY.quick).slice(-3), gap = g.length ? Math.max(...g) : A.usual;
  return gap ? Math.max(yn, last + gap * M) : yn;
}
/** the shot that filled the pot in the morning's quick series; quick = the series is still on (45 min) */
function steerFull(D, A) {
  const d = D[0], M = 60000, S = d.shots, last = S[S.length - 1], quick = !!last && (A.phase === 'P1' || A.phase === 'P2') && A.now - last < 45 * M && S.every((t, i) => !i || t - S[i - 1] <= STEER_SAY.quick * M);
  return { quick, full: quick ? (d.wat || []).filter((x) => x.drain / x.ml * 100 >= STEER_SAY.full && midOf((d.pts || []).filter((p) => p.t >= x.t + STEER_SET * M && p.t <= x.t + 25 * M).map((p) => p.w)) >= A.fc * 0.98).pop() : null };
}
const steerDone = (D, A) => { const S = D[0].shots, last = S[S.length - 1]; return A.phase === 'P2' && !!last && (A.why === 'over' || A.now > A.lastAt + 15 * 60000 || last > A.lastAt - Math.max(30, (A.every || A.interval || 0) / 2) * 60000); };
/* the spacing of today's P2 (Oz 27.12: set once when P1 ends, the same till the evening): from the last shot of the morning's quick series to the
   last irrigation in equal parts, as close as it goes to the spacing of the target. Made only of what does not move in the day (the speeds of the
   days that ended, the hours of the morning's shots), so every screen gets the same number at every hour. */
function steerEvery(d, A) {
  if (!A.interval) return null; const S = d.shots, M = 60000, r5 = (v) => Math.max(5, Math.round(v / 5) * 5); if (!S.length) return r5(A.interval);
  let k = 0; while (k < S.length - 1 && S[k + 1] - S[k] <= STEER_SAY.quick * M) k++;
  const left = (A.lastAt - S[k]) / M; return left < 30 ? r5(A.interval) : r5(left / Math.max(1, Math.round(left / A.interval)));
}
/* ---------- one set of numbers for every screen (Oz 26.12): when, how long, how many are left and how far apart ----------
   In the day: what is left of today, from the weight now. From the evening to the first shot: the plan of the next day (p2 = its second part).
   The length = what the pots lose between two irrigations ÷ the part of a P2 shot that stays in the plan (keep), so it is the plan's own length for the same spacing.
   The spacing (steerEvery) and the length stay the same all day; only the hour of the next one and how many are left change (Oz 27.12). */
/** { part ('P1' | 'P2' | 'plan'), at, min, n, every, last, p2 } or null = nothing to suggest */
function steerGo(D, A) {
  const d = D && D[0], M = 60000; if (!d || !A || A.none || A.now - A.nowT > 20 * M) return null;
  const live = A.phase === 'P1' || A.phase === 'P2', P = steerPlan(D, A, steerDrainWant(), live); if (!P && A.phase !== 'P2') return null;   // (no plan yet, a new scale: in P2 the time and the spacing are known without it)
  if (A.phase !== 'P1' && A.phase !== 'P2') return { part: 'plan', at: P.p1.at, min: P.p1.min, n: P.p1.n, every: P.p1.every, last: P.last, p2: P.p2, day: P.day };
  const S = d.shots, last = S[S.length - 1], q = steerFull(D, A), F = steerPot(D, A);
  if (!P && q.quick && !q.full) return null;
  if (q.quick && !q.full && S.length < P.p1.n + 2 && !(S.length >= P.p1.n && d.lastPeak >= A.fc * 0.98)) {   // P1: until the pot is full, two more than planned at most. The time went by = Eldar's line may be late: no time
    const at = last + STEER_PLAN.gap * M, n = Math.max(1, Math.min(P.p1.n, Math.ceil(Math.max(0, (A.fc - (A.wNow || A.fc)) / A.fc) * F / (P.p1.ml * P.keep.p1))));
    return at < A.now - 2 * M ? null : { part: 'P1', at, min: P.p1.min, n, every: STEER_PLAN.gap, last: at + (n - 1) * STEER_PLAN.gap * M, p2: null }; }
  if (steerDone(D, A) || !A.interval) return null;
  const every = A.every || Math.round(A.interval / 5) * 5, at = A.due ? A.now : A.nextAt; if (!at) return null;
  const left = Math.max(0, (A.lastAt - at) / M), k0 = Math.floor(left / every), k = k0 + (left - k0 * every >= Math.max(30, every / 2) ? 1 : 0);   // one more at the last hour, when the rest is long enough (steerDone)
  let min = P ? Math.max(0.5, Math.round(A.rd * every / 60 * F / 100 / P.keep.p2 / P.flow * 12) / 12) : null;
  /* the pot does not come back to full: from here on the length is what it loses today and what it is short of, by what it really took today; 1.5 times the usual at most */
  const sink = P && steerSink(D, A); if (sink) { const T = (d.wat || []).filter((x) => x.t > d.p1.to && x.raw > 0), e = Math.max(STEER_UP.min, Math.min(P.keep.p2, midOf(T.map((x) => x.kept / x.raw)) || 1)), rd = Math.max(A.rd, d.rateDay || 0);
    min = Math.round(Math.max(min, Math.min(min * 1.5, (rd * every / 60 + sink.to / (k + 1)) * F / 100 / e / P.flow)) * 12) / 12; }
  return { part: 'P2', at, min: min, n: k + 1, every, last: k ? Math.min(A.lastAt, at + k * every * M) : at, p2: null };
}
/* ---------- when the drain starts, by the weight (Oz 30.12) ----------
   Water starts to run out of the pot in the shot that brings it back to full. Known: the first shot of today after which the pot was within `near` % of full.
   Not yet: from how dry it was after the last shot that settled (before the first one: now), each shot adds the part of its water that a dry pot really kept on
   the last days (steerUptake), less the drying in between. Its water: as the last shot of today, before it the plan's. It is the pot on the scale, not the room.
   { t, done } or null = no weight, or it does not get full in the irrigations that are left */
const STEER_RUN = { near: 1, more: 2 };
function steerRunoff(D, A) {
  const d = D && D[0], M = 60000; if (!d || !A || A.none || d.noScale || !(A.fc > 0) || A.now > d.L1) return null;
  const S = d.shots, aft = steerAfter(d, A.fc), hit = aft.find((x) => x[1] <= STEER_RUN.near); if (hit) return { t: hit[0], done: true };
  if (A.rd == null || A.now - A.nowT > 20 * M) return null;
  const b = aft[aft.length - 1], w0 = !b && S.length ? midOf((d.pts || []).filter((p) => p.t >= S[0] - 20 * M && p.t < S[0] - M).map((p) => p.w)) : A.wNow; if (!b && w0 == null) return null;
  let dry = b ? b[1] : Math.max(0, (A.fc - w0) / A.fc * 100), t = b ? b[0] : S.length ? S[0] : A.now;
  const g = A.go, L = S.map((x, i) => [x, (d.ml || [])[i]]).filter((x) => !b || x[0] > b[0]), last = S[S.length - 1], ml = S.length && (d.ml || [])[S.length - 1] || (g && g.min ? g.min * steerFlow() : 0), run = (p, more) => { for (let i = 0; i < p.n + (more || 0); i++) L.push([p.at + i * p.every * M, ml || p.min * steerFlow()]); };
  if (g && g.part === 'plan') { if (g.day === d.L0) { run(g); run(g.p2); } } else if (g) run(g, g.part === 'P1' ? STEER_RUN.more : 0); else if (A.phase === 'P1' && last) run({ at: Math.max(A.now, last + STEER_PLAN.gap * M), n: 1, every: STEER_PLAN.gap }, STEER_RUN.more);
  const F = steerPot(D, A), e = steerUptake(D, A).p1;
  for (const [at, m] of L) { if (!(m > 0)) return null; dry += A.rd * Math.max(0, at - t) / 3600000 - m * e / F * 100; t = at; if (dry <= STEER_RUN.near) return { t, done: false }; }
  return null;
}
/** the same for each scale in the numbers, by its own weight, full weight and drying speed (Oz 31.12: the mean said 07:28, and pot 1 was still 17% short): [{ t, done, name }] */
function steerRunoffs(D, A) {
  const d = D && D[0], U = d && !A.none ? (d.scales || []).filter((x) => x.used && x.full > 0 && x.pts.length) : []; if (U.length < 2) { const r = steerRunoff(D, A); return r ? [r] : []; }
  return U.map((x) => {
    const E = D.map((y) => { const z = (y.scales || []).find((q) => q.dev === x.dev); return Object.assign({}, y, z ? { pts: z.pts.map((p) => ({ t: p[0], w: p[2] })), fc: z.full, scales: [z], wat: z.wat || [], noScale: !z.used } : { pts: [], scales: [], wat: [], noScale: true }); });
    const p = E[0].pts, nowT = p[p.length - 1].t, sp = D.slice(1).concat(d).map((y) => (y.scales || []).find((q) => q.dev === x.dev)).find((q) => q && q.used && q.rateDay != null);
    const r = sp && steerRunoff(E, Object.assign({}, A, { fc: x.full, nowT, wNow: midOf(p.filter((q) => q.t > nowT - 16 * 60000).map((q) => q.w)), rd: sp.rateDay })); return r && Object.assign(r, { name: x.name }); }).filter(Boolean).sort((a, b) => a.t - b.t);
}
/** the same numbers as [label, value] pairs; time = with the hour (when the line does not say it already). min null = no plan yet to take a length from */
function steerCells(A, time) {
  const g = A && A.go; if (!g) return [];
  if (g.part === 'plan') { const v = (p) => p.n + ' השקיות של ' + minSec(p.min) + ', כל ' + p.every + ' דק׳'; return [['P1', v(g)], ['P2', v(g.p2)], ['אחרונה', hm(g.last)]]; }
  return (time ? [['הבאה', g.at <= A.now + 60000 ? 'עכשיו' : hm(g.at)]] : []).concat(g.min ? [['משך', minSec(g.min)]] : [], [[g.part === 'P1' ? 'נשארו ב-P1' : 'נשארו', g.n > 1 ? '' + g.n : '1, אחרונה']], g.n > 1 ? [['כל', g.every + ' דק׳']] : []);
}
/** { k, lvl ('act' | 'warn' | 'info'), text, cells (the numbers), num (the same as one text), why, at } or null; steerAdvice puts it in A.say */
function steerSuggest(D, A) {
  const d = D && D[0]; if (!d || !A) return null;
  const M = 60000, now = A.now, S = d.shots, last = S[S.length - 1], g = A.go, say = (k, lvl, text, cells, why, at) => ({ k, lvl, text, cells: cells || [], num: (cells || []).map((x) => x.join(' ')).join(' · '), why: why || '', at: at || null });
  if (now - A.nowT > 20 * M) return null;                                      // no new weight: nothing to say from it
  const dryT = A.phase === 'P1' ? (A.wNow != null && A.fc > 0 ? fmt(Math.max(0, (A.fc - A.wNow) / A.fc * 100), 1) + '% מתחת למלא' : '') : A.dry != null && !A.settling ? 'ייבוש ' + fmt(A.dry, 1) + '%' : '', day = A.phase === 'P1' || A.phase === 'P2', L = d.wat || [], pc = (x) => x.drain / x.ml * 100;
  const ex = now > d.L0 && now < d.L1 ? steerExpect(D, A) : null;
  if (ex && ex <= A.lastAt + 10 * M && A.nowT - ex >= STEER_SAY.miss * M) {     // after the last one suggested for today none is missing, and when the weight went up the water came and only Eldar's line is late
    const w0 = midOf((d.pts || []).filter((p) => p.t >= ex - 10 * M).map((p) => p.w).sort((a, b) => a - b).slice(0, 3));
    if (w0 == null || A.wNow == null || A.wNow < w0 * 1.006) return say('miss', 'warn', 'הייתה צפויה השקיה ב-' + hm(ex) + ' ולא הגיעה. לבדוק באלדר', steerCells(A, 1), dryT, ex);
  }
  if (A.none) return null;
  const q = steerFull(D, A); if (q.full) return say('full', 'act', 'העציץ מלא, לעבור ל-P2', steerCells(A, 1), 'נקז ' + fmt(pc(q.full)) + '%');
  if (g && g.part === 'P1') return say('next', 'info', 'P1 · השקיה הבאה ב-' + hm(g.at), steerCells(A), dryT, g.at);
  const night = (at) => A.rd != null && A.rn != null ? 'צפי לילה ' + fmt(steerNight(A.rd, A.rn, (d.L1 - at) / 3600000, (d.N0 - d.L1) / 3600000, d.tgt.first / 60)) + '%' : '';
  if (steerDone(D, A)) return say('end', 'info', 'לא להשקות עוד היום', [], night(last));
  if (A.due) return say('due', 'act', 'להשקות עכשיו', steerCells(A), dryT, now);
  if (g && day && g.at - now <= STEER_SAY.soon * M) return say('soon', 'act', 'להשקות ב-' + hm(g.at), steerCells(A), dryT, g.at);
  if (A.sink) return say('sink', 'warn', 'העציץ לא חוזר למלא: ' + fmt(A.sink.to, 1) + '% מתחת אחרי ההשקיה. להאריך השקיות', steerCells(A, 1), 'הכי מלא היום ' + fmt(A.sink.from, 1) + '%', g && g.at);
  const up = A.ecUp || [];
  if (g && A.phase === 'P2' && !up.length) {
    const gapOf = (x) => { const i = S.indexOf(x.t); return i > 0 ? (x.t - S[i - 1]) / M : 0; };
    const T = L.filter((x) => gapOf(x) > STEER_SAY.quick && !S.some((t) => t > x.t && t - x.t < 17 * M)).slice(-2);   // (two shots measured as one have no length to compare)
    if (T.length === 2 && last - T[1].t < 20 * M && T.every((x) => pc(x) > STEER_SAY.drain)) {
      // said only when the suggested numbers give less water an hour than now
      const was = (T[0].raw + T[1].raw) / 2 / steerFlow(), gap = Math.round((gapOf(T[0]) + gapOf(T[1])) / 2); if (g.min && g.min / g.every < was / gap * 0.9) return say('drain', 'warn', 'נקז ' + fmt((pc(T[0]) + pc(T[1])) / 2) + '% פעמיים ברצף', steerCells(A, 1), 'עכשיו ' + minSec(was) + ', כל ' + gap + ' דק׳'); } }
  if (up.length && day) return say('ec', 'warn', steerEcOld(up, now) ? 'EC בנקז עלה אתמול. להחליט אם להוסיף מים' : 'EC בנקז עולה. להחליט אם להוסיף מים', steerCells(A, 1), up.map((x) => (x.k === 'S' ? 'דרום' : 'שולחן 1') + ' ' + fmt(x.to, 2)).join(' · '));
  if (day) return g ? say(g.n > 1 ? 'next' : 'last', 'info', 'השקיה הבאה ב-' + hm(g.at), steerCells(A), now > A.lastAt - STEER_SAY.eve * M ? night(g.last) : dryT, g.at) : null;
  if (!g) return null;                                                          // the evening, the night and the morning: the plan of the next day
  return say('plan', 'info', (dayKey(g.day) === dayKey(now) ? 'היום' : 'מחר') + ' מ-' + hm(g.at), steerCells(A), '', g.at);
}
/** the line itself (the room page and the monitor); '' = nothing to suggest */
function steerSayHtml(A) {
  const s = A && A.say; if (!s) return ''; const c = { act: 'var(--green,#3ddc97)', warn: 'var(--amber,#f5b942)', info: 'var(--blue,#6cb0ff)' }[s.lvl];
  return '<div class="stsay" data-k="' + s.k + '" style="border-inline-start:5px solid ' + c + '"><div class="t"><span>💡 הצעה</span> <b style="color:' + c + '">' + s.text + '</b></div>' +
    (s.cells.length ? '<div class="g">' + s.cells.map((x) => '<div><span>' + x[0] + '</span> <b>' + x[1] + '</b></div>').join('') + '</div>' : '') +
    '<div class="w"><span>' + (s.why ? s.why + ' · ' : '') + 'עודכן ' + hm(A.nowT) + '</span></div>' + (s.k === 'block' ? '' : steerCheckHtml(A)) + '</div>';
}
function steerAdvice(D) { const A = steerAdviceOf(D); if (!A) return A;
  A.sink = A.none ? null : steerSink(D, A); A.apart = A.none || A.phase !== 'P2' ? null : steerApart(D[0]);
  if (A.apart) A.tips.unshift('<span style="color:var(--amber)"><b>⚠ העציצים רחוקים זה מזה</b>: ' + esc(steerApartText(A.apart)) + '. לבדוק טפטפת ומשקל</span>');
  A.go = steerGo(D, A); A.check = steerCheck(D, A);
  if (A.go && A.check.block.length) { A.go = null; A.nextAt = null; A.due = false; }   // wrong numbers are not shown on any screen
  A.run = steerRunoffs(D, A);
  A.say = steerSuggest(D, A); if (A.check.block.length && !(A.say && A.say.k === 'miss')) A.say = { k: 'block', lvl: 'warn', text: 'ההמלצה נחסמה, להשקות לפי שיקול דעתך', cells: [], num: '', why: A.check.block.join(' · '), at: null };
  const d = D[0], c = (d.off || []).slice(-1)[0];
  if (A.say && A.say.k !== 'plan' && c && !(d.shots[d.shots.length - 1] > c)) A.say.why += (A.say.why ? ' · ' : '') + hm(c) + ' בוטלה';   // until the next real one
  return A; }
function steerAdviceOf(D) {
  // a weight of another day, in today's frame (each day is kept in its own: see D.shift in steerDays)
  const d = D[0], t = d.tgt, now = Date.now(), pts = d.pts && d.pts.length ? d.pts : null, inToday = (x, w) => w + (x.shift || 0) - (d.shift || 0), pf = D.find((x) => x.fc), prevFc = pf && inToday(pf, pf.fc);
  const fc = d.fc || prevFc; if (!fc) return null;
  // the measured drying speeds; null = not measured, and then nothing is calculated from them (no default number). The day speed is made of
  // slopes inside the gaps between shots, so a jump of the scale that day does not spoil it; the night one is end to end, so it does
  // the day's speed comes from the days that ended (today joins at the lights off), so the numbers do not move while the day is measured (Oz 27.12);
  // today's own weight still decides the next hour. No such day yet: today's own speed
  const rds = (L) => L.filter((x) => !x.noScale && x.rateDay != null).map((x) => x.rateDay), k0 = now < d.L1 ? 1 : 0, RD0 = rds(D.slice(k0, k0 + 5)), RD = RD0.length ? RD0 : rds(D.slice(0, 1)), RN = D.slice(1, 6).filter((x) => !x.jump && !x.noScale && x.rateNight != null).map((x) => x.rateNight), mN = med(RN),
    // the day: half the newest of them, half the median of 5; the night: the newest one, unless it is far (1.4×) from the median – what came closest on all the days so far
    rd = RD.length ? (RD[0] + midOf(RD)) / 2 || null : null, rn = RN.length ? (RN[0] > mN * 1.4 || RN[0] < mN / 1.4 ? mN : RN[0]) || null : null, both = rd != null && rn != null;
  // where the pot is now: against the weight right after the last irrigation (today's, or yesterday's last one)
  const yd = D.find((x, i) => i > 0 && x.lastPeak), settling = d.shots.length && d.lastPeak === null, ref = d.shots.length ? (d.lastPeak || d.lastRaw || fc) : (yd ? inToday(yd, yd.lastPeak) : fc);
  const inJump = now > d.L0 && now < d.L0 + 45 * 60000, md = (L) => { const v = L.map((p) => p.w).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const lastPt = pts ? pts[pts.length - 1] : null, wNow = pts ? (inJump && !d.shots.length ? md(pts.filter((p) => p.t >= d.L0 - 30 * 60000 && p.t < d.L0)) : md(pts.filter((p) => p.t > now - 16 * 60000))) || (lastPt && lastPt.w) : null;
  const A = { fc, ref, rd, rn, now, wNow, nowT: lastPt ? lastPt.t : now, dry: settling ? 0 : wNow != null ? Math.max(0, (ref - wNow) / ref * 100) : null, tips: [], inJump, settling };
  const p2mid = (t.p2[0] + t.p2[1]) / 2, p3mid = (t.p3[0] + t.p3[1]) / 2, darkH = (d.N0 - d.L1) / 3600000, firstH = t.first / 60;
  A.interval = rd == null ? null : Math.round(STEER_SET + p2mid / rd * 60);   // minutes between P2 irrigations for the P2 target: the drain runs out, then the pot dries
  // the last irrigation = the stage's target (hours before lights off); the measured drying speed gives a second opinion (only in the tips)
  // the last shot: from the measured drying speeds (day and night) – late enough that the night ends at the P3 target; between
  // 4 h and 30 min before the lights go off. The stage's target is shown next to it.
  // Without both speeds measured: the stage's target itself.
  const hCalc = both ? Math.max(0, Math.min(8, (p3mid - rn * darkH - rd * STEER_PART.am * firstH) / (rd * STEER_PART.pm) + STEER_SET / 60)) : null, hOff = both ? Math.max(0.5, Math.min(4, hCalc)) : t.last; A.lastCalc = both ? d.L1 - hCalc * 3600000 : null; A.lastTarget = d.L1 - t.last * 3600000;
  A.lastAt = d.L1 - hOff * 3600000; A.hOff = hOff; A.firstAt = d.L0 + t.first * 60000;
  A.nextFirstAt = d.N0 + t.first * 60000;
  A.p3proj = both ? steerNight(rd, rn, hOff, darkH, firstH) : null;
  const sh = d.shots, lastShot = sh.length ? sh[sh.length - 1] : null;
  if (now < d.L0) A.phase = 'P3';
  else if (!sh.length) A.phase = now < d.L1 ? 'P0' : 'P3';
  else if (d.p1 && now - d.p1.to < 30 * 60000 && (d.lastPeak || 0) < fc * 0.98) A.phase = 'P1';
  else if (now < A.lastAt + 30 * 60000 && now < d.L1) A.phase = 'P2'; else A.phase = 'P3';
  // the next irrigation: the last one + the spacing of the day. The weight moves it only in steps of 15 min, when the pot will reach the P2 target
  // 15 min or more away from what the drying speed said (Oz 27.12), and only once a dryback is really seen (0.5%, under that it is the noise of the
  // scale); a pot that dried to the target, or a time that came while the weight agrees = now. null = no time to suggest: no measured speed, no new weight for 20 min, the time went by, or nothing left before the last irrigation
  A.nextAt = null; A.ecUp = t.ecFree ? [] : d.ecUp || []; A.due = false; A.why = ''; A.usual = steerUsualGap(D); A.every = steerEvery(d, A);
  if (A.phase === 'P2' && lastShot && wNow != null) {
    const dryNow = A.dry || 0, left = Math.max(0, p2mid - dryNow), stale = now - A.nowT > 20 * 60000, seen = dryNow >= 0.5, Q = 15 * 60000, base = A.every ? lastShot + A.every * 60000 : null;
    const off = seen && rd != null ? Math.trunc((now + left / rd * 3600000 - lastShot - A.interval * 60000) / Q) * Q : 0, est0 = stale || base == null ? null : base + off, due = !stale && (!left || seen && est0 != null && est0 <= now && A.lastAt > now);
    const est = due ? now : est0, late = est != null && est < now, over = !due && est != null && !late && A.lastAt <= now;
    A.nextAt = est == null || late || over ? null : due ? now : Math.min(A.lastAt, est); A.due = due; A.why = stale ? 'stale' : due ? '' : est == null ? 'rate' : late ? 'late' : over ? 'over' : '';
    const every = rd == null ? '' : ' · ריווח ב-P2: כל <b>' + A.every + ' דק׳</b> (לייבוש ' + fmt(p2mid, 1) + '% בקצב ' + fmt(rd, 2) + '%/ש׳)';
    A.tips.push((stale ? 'אין משקל חדש מאז ' + hm(A.nowT) + ' – אין הצעה לשעת ההשקיה הבאה' : due ? 'הגיע זמן להשקות – הייבוש כבר ' + fmt(dryNow, 1) + '%' : est == null ? 'אין מספיק נתונים למדידת קצב הייבוש ביום – אין הצעה לשעת ההשקיה הבאה ולריווח'
      : late ? 'השעה המשוערת להשקיה הבאה (' + hm(est) + ') עברה והמשקל עוד לא ירד – אולי הייתה השקיה שעוד לא הגיעה מאלדר; אין כרגע שעה מוצעת'
      : over ? 'שעת ההשקיה האחרונה להיום (' + hm(A.lastAt) + ') עברה – אין הצעה להשקיה נוספת' : 'השקיה הבאה בערך ב-<b>' + hm(A.nextAt) + '</b>') + every);
  }
  if (A.phase === 'P0') A.tips.push(now < A.firstAt ? 'השקיה ראשונה: <b>' + hm(A.firstAt) + '</b> (' + t.first + ' דק׳ אחרי הדלקה) · ואז השקיות P1 כל 15–20 דק׳ עד שהמשקל מפסיק לעלות'
    : 'ההשקיה הראשונה תוכננה ל-' + hm(A.firstAt) + ' – <b>עוד לא הגיעה בנתונים מאלדר</b>. MyField מוריד את הנתונים מהבקר באיחור של עד כחצי שעה; אם עד ' + hm(A.firstAt + 40 * 60000) + ' לא תופיע – לבדוק בבקר שתוכנית 15 רצה');
  if (inJump) A.tips.push('<span class="muted">בשעה הראשונה אחרי הדלקת האורות הטמפרטורה קופצת והמשקל זז איתה – "עכשיו" מחושב מהמשקל של חצי השעה לפני ההדלקה</span>');
  if (A.phase === 'P1') A.tips.push(d.virt ? 'P1 – להמשיך כל 15–20 דק׳ עד שהעציצים מתמלאים שוב' + (wNow != null ? ' (עכשיו ' + fmt(Math.max(0, (fc - wNow) / fc * 100), 1) + '% מתחת למלא)' : '')
    : 'P1 – להמשיך כל 15–20 דק׳ עד שהמשקל מגיע ל-' + fmt(fc) + ' g (עכשיו ' + fmt(wNow) + ')');
  if (settling) A.tips.push('<span class="muted">ההשקיה האחרונה הייתה לפני פחות מ-12 דק׳ – מחכה שהנקז יסתיים; הייבוש נמדד מהמשקל שאחרי הנקז</span>');
  A.tips.push((both ? 'השקיה אחרונה מומלצת <b>' + hm(A.lastAt) + '</b> – לפי קצב הייבוש שנמדד (יום ' + fmt(rd, 2) + '%/ש׳, לילה ' + fmt(rn, 2) + '%/ש׳), כדי שהלילה יגיע ל-' + fmt(p3mid, 1) + '%' + (A.lastCalc > d.L1 - 0.5 * 3600000 ? ' (הלילה מתייבש מהר – גם השקיה בסוף היום לא מספיקה; להוריד ייבוש בלילה באקלים)' : '')
    : 'השקיה אחרונה: אין מספיק נתונים על קצב הייבוש ' + (rd != null ? 'בלילה' : rn != null ? 'ביום' : 'ביום ובלילה') + ', לכן אין שעה מחושבת') + ' · יעד השלב ' + hm(A.lastTarget) + ' (' + t.last + ' ש׳ לפני כיבוי)' + (lastShot && lastShot > A.lastAt + 20 * 60000 ? ' · <span style="color:var(--amber)">היום כבר הושקה ב-' + hm(lastShot) + ' – מאוחר יותר</span>' : ''));
  if (A.phase === 'P3') A.tips.push('P3 – בלי השקיות עד מחר ב-<b>' + hm(now < d.L0 ? A.firstAt : A.nextFirstAt) + '</b> · ' + (rn == null ? 'אין מספיק נתונים לצפי הייבוש בלילה' : 'צפוי ייבוש לילה ~' + fmt(Math.min(40, (d.p3 ? d.p3.pct : A.dry || 0) + rn * Math.max(0, (d.N0 - Math.max(now, d.L1)) / 3600000)), 1) + '%'));
  const many = (d.scales || []).length > 1, base = many && !d.virt ? (d.scales.find((x) => x.used) || {}).dev : '';
  (D[0].steps || []).forEach((x) => A.tips.push('<span style="color:var(--amber)">' + (many && (x.dev || base) ? esc(steerScaleName(x.dev || base)) + ': ' : '') + 'ב-' + hm(x.t) + ' המשקל ' + (x.dw > 0 ? 'עלה' : 'ירד') + ' בבת אחת ב-' + fmt(Math.abs(x.dw)) + ' גרם בלי השקיה מאלדר' +
    (x.gap ? ' (בזמן הפסקה בנתונים / ריסט של התחנה)' : '') + (x.water ? ' – וגם חיישני המצע עלו: כנראה השקיה ידנית, נשאר בחישוב' : (x.checked ? ' וחיישני המצע לא זזו – נגיעה במשקל או הזזת העציץ' : ' (העציץ הוזז, המשקל אופס, או השקיה ידנית?)') + ' – תוקן אוטומטית, החישוב ממשיך מהמשקל שלפני הקפיצה') + '</span>'));
  const jd = D.slice(D[0].steps && D[0].steps.length ? 1 : 0, 3).find((x) => x.jump); if (jd) A.tips.push('<span style="color:var(--amber)">ב-' + dm(jd.L0) + ' המשקל קפץ באמצע היום (הראה 0 או הוזז) – המספרים של אותו יום פחות אמינים</span>');
  const pr = D.find((x) => x.p3 && !x.p3.ongoing);
  if (pr) { const p3 = pr.p3.pct; if (p3 < t.p3[0]) A.tips.push('הלילה האחרון ' + fmt(p3, 1) + '% – מתחת ליעד: להקדים את ההשקיה האחרונה או להוריד פתיחה בסוף היום'); else if (p3 > t.p3[1]) A.tips.push('הלילה האחרון ' + fmt(p3, 1) + '% – מעל היעד: לאחר את ההשקיה האחרונה או להגדיל אותה'); }
  A.tips.unshift(...steerScaleTips(D));
  // no healthy scale today: no dryback and no times from it – only the stage's own targets
  if (d.noScale) { Object.assign(A, { none: true, due: false, why: 'none', dry: null, wNow: null, rd: null, rn: null, interval: null, nextAt: null, lastCalc: null, p3proj: null, lastAt: A.lastTarget, hOff: t.last });
    A.tips = steerScaleTips(D).concat(['השקיה ראשונה לפי יעד השלב ' + hm(now < d.L0 ? A.firstAt : A.phase === 'P3' ? A.nextFirstAt : A.firstAt) + ' · אחרונה לפי יעד השלב ' + hm(A.lastTarget) + ' (' + t.last + ' ש׳ לפני כיבוי)']); }
  A.tips.unshift(...A.ecUp.map((x) => '<span style="color:var(--amber)"><b>⚠ EC עולה בנקז ' + STEER_DRAIN[x.k] + '</b>: מ-' + fmt(x.from, 2) + ' ב-' + dm(x.since) + ' ל-' + fmt(x.to, 2) + ' ב-' + dm(x.at) + ' – לשמור על ההשקיות והנקז</span>'));
  return A;
}
/** what the screen says about the scales: which ones the numbers come from, which one is out and why, and when they disagree */
function steerScaleTips(D) {
  const d = D && D[0], L = (d && d.scales) || [], out = []; if (!L.length) return out;
  const nm = (x) => esc(x.name), used = L.filter((x) => x.used);
  if (d.noScale) out.push('<span style="color:var(--red,#ff5d6c)"><b>⚠ אין משקל תקין – אין הצעה לייבוש ולשעות ההשקיה מהמשקל</b></span>');
  else if (L.length > 1 || used.length !== L.length) out.push('⚖️ החישוב לפי: <b>' + used.map(nm).join(' + ') + '</b>' + (used.length > 1 ? ' (ממוצע של הייבוש של כל אחד, באחוזים מהמלא שלו)' : ' בלבד'));
  L.filter((x) => !x.ok).forEach((x) => out.push('<span style="color:var(--amber)">⚠ ' + nm(x) + ' לא נכנס לחישוב: ' + x.why.map(esc).join(' · ') + '</span>'));
  L.filter((x) => x.ok && x.warn.length).forEach((x) => out.push('<span class="muted">' + nm(x) + ': ' + x.warn.map(esc).join(' · ') + '</span>'));
  const dd = d.disagree ? d : D[1] && D[1].disagree ? D[1] : null;
  if (dd) { const g = dd.disagree, nz = g.noise.map((v) => esc(v[0]) + ' ' + fmt(v[1], 1)).join(' מול ');
    out.push('<span style="color:var(--amber)">⚠ המשקלים לא מסכימים (פי ' + fmt(g.ratio, 1) + ')' + (dd === d ? '' : ' ב-' + dm(dd.L0)) + ' – החישוב לפי ' + esc(g.keepName) + ' (רעש נמוך יותר)' +
      ': קצב הייבוש ' + (g.f === 'rateDay' ? 'ביום' : 'בלילה') + ' ' + g.v.map((v) => esc(v[0]) + ' ' + fmt(v[1], 2)).join(' מול ') + ' %/ש׳, רעש ' + nz + ' g · ' + g.dropName.map(esc).join(', ') + ' לא בחישוב' + (dd === d ? '' : ' באותו יום') + '</span>'); }
  return out;
}
/* the icon and colour of a note: app.js noteIcon when the page has it, else the plain note */
const steerNoteIcon = (n) => typeof noteIcon === 'function' ? noteIcon(n) : { i: '📝', c: '#f5b942' };
/** the chart of one day, in % of dryness: 0 = the pot full (top), the further down the drier. Lit hours only for today (until
    the lights go off + 1 h), the whole night for the days before. The coloured strip below = the phase at every hour. */
function steerChart(el, d, adv, o) {
  o = o || {}; const Z = o.zoom || 1;   // zoom > 1 = everything (text too) bigger, for a screen read from afar
  const fc = d.fc || (adv && adv.fc);
  if (!d.pts || d.pts.length < 3 || !fc) { el.innerHTML = '<p class="muted small" style="padding:20px 0;text-align:center">אין מספיק נתוני משקל ליום הזה</p>'; return; }
  const today = d.N0 > Date.now(), tg = d.tgt, last = d.shots.length ? d.shots[d.shots.length - 1] : null;
  const W = (el.clientWidth || 360) / Z, H0 = (o.h || 260) / Z, L = 34, Rr = 8, T = 22, SB = 16;
  const LY = o.lite ? { each: false, drain: false, ec: false } : steerLayers();   // the monitor: the pot alone
  const wat = LY.wat ? (d.wat || []) : [], LANE = wat.length ? 46 : 0, H = H0 + LANE, B = 16 + SB + LANE;   // LANE = the water of each shot, under the phases
  const t0 = d.L0 - 3600000, t1 = today ? d.L1 + 3600000 : d.N0 + 3600000;
  const dry = (w) => (fc - w) / fc * 100, lastRef = d.lastPeak || fc;
  const p3a = dry(lastRef * (1 - tg.p3[0] / 100)), p3b = dry(lastRef * (1 - tg.p3[1] / 100));
  const pv = d.pts.filter((p) => p.t >= t0 && p.t <= t1).map((p) => dry(p.w));
  // the substrate sensors move in their own units: each one is scaled to the scale's dryback of that day (least squares through 0)
  const near = (t) => { let b = null; for (const p of d.pts) if (Math.abs(p.t - t) < 8 * 60000 && (!b || Math.abs(p.t - t) < Math.abs(b.t - t))) b = p; return b; }, sc = {};
  Object.keys(d.sub || {}).forEach((k) => { let xy = 0, yy = 0, n = 0; d.sub[k].pts.forEach((p) => { if (p[0] < t0 || p[0] > t1) return; const q = near(p[0]); if (!q) return; xy += dry(q.w) * p[1]; yy += p[1] * p[1]; n++; });
    sc[k] = n >= 10 && yy > 0 ? Math.max(0.05, Math.min(2, xy / yy)) : 1; });
  // lite (the monitor): our 4 EC sensors as one line (their average) – each one is still listed when hovering
  const SUBS = Object.assign({}, d.sub || {});
  // the room page: only the pot by default – the substrate sensors and the second scale are layers you turn on under the chart
  if (LY) Object.keys(SUBS).forEach((k) => { if (/^ec/.test(k) ? !LY.ec : !LY.drain) delete SUBS[k]; });
  if (o.lite) { const ek = Object.keys(SUBS).filter((k) => /^ec/.test(k)); if (ek.length > 1) { const B = {}; ek.forEach((k) => SUBS[k].pts.forEach((p) => { const b = Math.round(p[0] / 300000); (B[b] = B[b] || []).push(p[1] * sc[k]); }));
    SUBS.ecAvg = { pts: Object.keys(B).map(Number).sort((a, b) => a - b).map((b) => [b * 300000, B[b].reduce((x, y) => x + y, 0) / B[b].length]) }; sc.ecAvg = 1; ek.forEach((k) => delete SUBS[k]); } }
  const sv = []; Object.keys(SUBS).forEach((k) => SUBS[k].pts.forEach((p) => { if (p[0] >= t0 && p[0] <= t1) sv.push(p[1] * (sc[k] || 1)); }));
  const top = Math.min(-1, ...pv), bot = Math.min(40, Math.max(tg.p2[1] + 2, Math.min(p3b + 1, 30), ...pv, ...sv)) + 1;
  const X = (t) => L + (Math.max(t0, Math.min(t1, t)) - t0) / (t1 - t0) * (W - L - Rr), Y = (v) => T + (v - top) / (bot - top) * (H - T - B);
  const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + Math.round(H * Z) + '" style="direction:ltr;display:block;width:100%">';
  // the dark hours
  [[t0, d.L0], [d.L1, t1]].forEach(([a, b]) => { if (b > a) s += '<rect x="' + X(a).toFixed(1) + '" y="' + T + '" width="' + (X(b) - X(a)).toFixed(1) + '" height="' + (H - T - B) + '" fill="#000" opacity=".22"/>'; });
  // the phases: the strip under the chart
  const ph = [], p1end = d.p1 ? d.p1.to + 20 * 60000 : null, p3from = last ? last + 20 * 60000 : null, nowT = Math.min(Date.now(), t1);
  if (!last) ph.push(['P0', '#94a3b8', d.L0, today ? nowT : t1]);
  else {
    ph.push(['P0', '#94a3b8', d.L0, d.shots[0]]);
    const live1 = adv && adv.phase === 'P1';
    ph.push(['P1', '#3b8cff', d.shots[0], live1 ? nowT : p1end]);
    if (!live1 && p3from > p1end) ph.push(['P2', '#3ddc97', p1end, adv && adv.phase === 'P2' ? nowT : p3from]);
    if (!adv || adv.phase === 'P3') ph.push(['P3', '#9d8cff', p3from, today ? nowT : (d.nextFirst || d.N0)]);
  }
  const yS = H - B + 3;
  ph.forEach(([n, c, a, b]) => { if (!(b > a)) return; const x = X(a), w = X(b) - x; s += '<rect x="' + x.toFixed(1) + '" y="' + yS + '" width="' + Math.max(1, w).toFixed(1) + '" height="' + (SB - 3) + '" rx="3" fill="' + c + '" opacity=".85"/>' +
    (w > 22 ? '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (yS + SB - 6) + '" text-anchor="middle" style="fill:#0b1220;font-size:10px;font-weight:800">' + n + '</text>' : ''); });
  // the targets: green = how dry between the day's irrigations, purple = how dry by the next morning
  const band = (a, b, va, vb, col, lab) => { a = Math.max(t0, a); b = Math.min(t1, b); if (b <= a) return; const ya = Y(va), yb = Y(vb);
    s += '<rect x="' + X(a).toFixed(1) + '" y="' + ya.toFixed(1) + '" width="' + (X(b) - X(a)).toFixed(1) + '" height="' + (yb - ya).toFixed(1) + '" fill="' + col + '" opacity=".16"/>' +
      (X(b) - X(a) > 70 ? '<text x="' + (X(a) + 4).toFixed(1) + '" y="' + (yb - 3).toFixed(1) + '" text-anchor="start" style="fill:' + col + ';font-size:10px;font-weight:700">' + lab + '</text>' : ''); };
  const p2from = d.p1 ? d.p1.to : (adv && adv.firstAt) || d.L0 + tg.first * 60000, lastAt = adv ? adv.lastAt : (last || d.L1 - tg.last * 3600000);
  /* the target is the dryback from one shot to the next; a pot that comes back to full after each one stays between 0 and its upper end */
  band(p2from, lastAt, 0, tg.p2[1], '#3ddc97', 'P2: מלא עד ' + tg.p2[1] + '%');
  band(last && last > lastAt ? last : lastAt, today ? t1 : d.N0, p3a, p3b, '#9d8cff', 'לילה ' + tg.p3[0] + '–' + tg.p3[1] + '%');
  // notes of the room (their icon + number; the texts are listed under the chart). The icon and colour by the kind of note (app.js noteIcon)
  (typeof notesIn === 'function' ? notesIn(t0, t1, 'steer') : []).forEach((n, k) => { const ic = steerNoteIcon(n); if (n.t2) s += '<rect x="' + X(n.t).toFixed(1) + '" y="' + T + '" width="' + Math.max(1, X(n.t2) - X(n.t)).toFixed(1) + '" height="' + (H - T - B) + '" fill="' + ic.c + '" opacity=".1"/>'; const x = X(Math.max(t0, n.t)).toFixed(1); s += '<line x1="' + x + '" x2="' + x + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + ic.c + '" stroke-width="1.4" stroke-dasharray="5 3"/><text x="' + x + '" y="' + (T + 14) + '" text-anchor="middle" style="font-size:11px">' + ic.i + '<tspan style="fill:' + ic.c + ';font-size:9px;font-weight:800">' + (k + 1) + '</tspan></text>'; });
  // the axis: 0 = full
  niceTicks(Math.max(0, top), bot, 4).forEach((v) => { const y = Y(v); s += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="var(--grid,#ffffff14)"/><text x="' + (L - 4) + '" y="' + y.toFixed(1) + '" dy="3.5" text-anchor="end" style="fill:var(--muted);font-size:10px">' + v + '%</text>'; });
  s += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + Y(0).toFixed(1) + '" y2="' + Y(0).toFixed(1) + '" stroke="var(--ink,#e8eef7)"opacity=".7"/>';
  for (let t = Math.ceil(t0 / 7200000) * 7200000; t <= t1; t += (today ? 2 : 3) * 3600000) s += '<text x="' + X(t).toFixed(1) + '" y="' + (H - 2) + '" text-anchor="middle" style="fill:var(--muted);font-size:10px">' + hm(t) + '</text>';
  // the first drain of the day (Seymour's trays): a coloured line + the time at the bottom of the chart
  if (LY.drain) Object.keys(d.drain || {}).forEach((k, i) => { const t = d.drain[k]; if (t < t0 || t > t1) return; const x = X(t), col = SUB_COL[k] || '#22c3e6', y = T + 9 + i * 16;   // the first drain: a small badge at the top (ד = south, צ = north), a short tick under it
    s += '<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (y + 7) + '" y2="' + (y + 16) + '" stroke="' + col + '" stroke-width="2"/><circle cx="' + x.toFixed(1) + '" cy="' + y + '" r="7.5" fill="' + col + '"/><text x="' + x.toFixed(1) + '" y="' + (y + 3.5) + '" text-anchor="middle" style="fill:#0b1220;font-size:10px;font-weight:800">' + (k === 'S' ? 'ד' : 'צ') + '</text><title>נקז ראשון ' + (k === 'S' ? 'דרום' : 'צפון') + ' ' + hm(t) + '</title>'; });
  // the water of each shot: the whole bar = what came in, the full part = what drained (its % written where there is room, the ml on hover)
  if (wat.length) { const y1 = H - 15, hMax = LANE - 17, ref = 1.6 * midOf(wat.map((x) => x.ml)), Yw = (v) => Math.min(1, v / ref) * hMax; let lx = -99, labs = '';
    s += '<text x="' + (L - 4) + '" y="' + (y1 - 8) + '" text-anchor="end" style="fill:' + STEER_WCOL + ';font-size:10px;font-weight:700">נקז</text>';
    wat.forEach((x, i) => { if (x.t < t0 || x.t > t1) return; const bw = Math.max(4, Math.min(16, ((wat[i + 1] || { t: x.t + 3600000 }).t - x.t) / (t1 - t0) * (W - L - Rr) * 0.7)), xx = X(x.t) - bw / 2, h = Yw(x.ml), hd = x.drain > 0 ? Math.max(1, h * x.drain / x.ml) : 0;
      s += '<rect class="stwat" x="' + xx.toFixed(1) + '" y="' + (y1 - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2" fill="' + STEER_WCOL + '" opacity=".22"/><rect x="' + xx.toFixed(1) + '" y="' + (y1 - hd).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hd.toFixed(1) + '" rx="2" fill="' + STEER_WCOL + '"/>';
      if (X(x.t) - lx >= 24) { lx = X(x.t); labs += '<text x="' + lx.toFixed(1) + '" y="' + (y1 - h - 2.5).toFixed(1) + '" text-anchor="middle" style="fill:' + STEER_WCOL + ';font-size:9.5px;font-weight:700;stroke:#0b1220;stroke-width:3px;paint-order:stroke">' + fmt(x.drain / x.ml * 100) + '%</text>'; } }); s += labs; }
  // the irrigations: blue drops at the top
  d.shots.concat(d.nextFirst ? [d.nextFirst] : []).forEach((t) => { if (t < t0 || t > t1) return; const x = X(t).toFixed(1); s += '<text x="' + x + '" y="' + (T - 6) + '" text-anchor="middle" style="font-size:10px">💧</text>'; });
  (d.off || []).forEach((t) => { if (t >= t0 && t <= t1) s += '<text class="stoff" x="' + X(t).toFixed(1) + '" y="' + (T - 6) + '" text-anchor="middle" style="fill:var(--muted);font-size:11px;font-weight:800">✕<title>' + hm(t) + ' בוטלה</title></text>'; });
  // the substrate sensors (thin): % below their highest reading of the day
  Object.keys(SUBS).forEach((k) => { let q = ''; SUBS[k].pts.forEach((p, i, a) => { if (p[0] < t0 || p[0] > t1) return; q += (q && p[0] - a[i - 1][0] < 30 * 60000 ? 'L' : 'M') + X(p[0]).toFixed(1) + ',' + Y(Math.min(bot, p[1] * sc[k])).toFixed(1); });
    if (q) s += '<path d="' + q + '" fill="none" stroke="' + (SUB_COL[k] || '#888') + '" stroke-width="' + (o.lite ? 1.6 : 1.4) + '" stroke-linejoin="round" opacity="' + (o.lite ? .6 : .85) + '"' + (/^ec/.test(k) ? ' stroke-dasharray="2 3"' : '') + '/>'; });
  // the second scale (its own % below its full weight of the day)
  // each scale on its own (its own % below its own full weight of the day); one that is out of the numbers: dotted and faint
  steerEach(d).forEach((x) => { if (LY && !LY.each) return; let q = ''; x.pts.forEach((p, i, a) => { if (p[0] < t0 || p[0] > t1) return; q += (q && p[0] - a[i - 1][0] < 30 * 60000 ? 'L' : 'M') + X(p[0]).toFixed(1) + ',' + Y(Math.max(top, Math.min(bot, p[1]))).toFixed(1); });
    if (q) s += '<path d="' + q + '" fill="none" stroke="' + x.col + '" stroke-width="1.6" stroke-dasharray="' + (x.used ? '6 4' : '2 3') + '" opacity="' + (x.used ? .8 : .45) + '"/>'; });
  // the pot
  let path = ''; d.pts.forEach((p, i) => { if (p.t < t0 || p.t > t1) return; path += (path && p.t - d.pts[i - 1].t < 30 * 60000 ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(dry(p.w)).toFixed(1); });
  s += '<path d="' + path + '" fill="none" stroke="var(--ink,#e8eef7)" stroke-width="2.2" stroke-linejoin="round"/>';
  // the drain EC (Seymour): a dot per drain, on a scale of its own (up = saltier, 1 mS at least from the bottom to the top), the last value written
  if (LY.dc) { const DL = steerDrainEc(d, t0, t1), all = DL.flatMap((x) => x.pts.map((p) => +p[1])), mid = (Math.max(...all) + Math.min(...all)) / 2, span = Math.max(1, (Math.max(...all) - Math.min(...all)) * 1.2), Ye = (v) => H - B - 12 - (v - (mid - span / 2)) / span * (H - T - B - 44);
    DL.forEach((x) => { const P = x.pts, xy = (p) => X(p[0]).toFixed(1) + ',' + Ye(+p[1]).toFixed(1);
      s += '<path class="stdc" d="M' + P.map(xy).join('L') + '" fill="none" stroke="' + x.col + '" stroke-width="1.8" stroke-linejoin="round"/>' + P.map((p) => '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Ye(+p[1]).toFixed(1) + '" r="3" fill="' + x.col + '" stroke="#0b1220"/>').join('') +
        P.slice(-1).map((p) => '<text x="' + X(p[0]).toFixed(1) + '" y="' + (Ye(+p[1]) + (DL.some((y) => y !== x && +y.pts[y.pts.length - 1][1] > +p[1]) ? 15 : -7)).toFixed(1) + '" text-anchor="middle" style="fill:' + x.col + ';font-size:10.5px;font-weight:800;stroke:#0b1220;stroke-width:3px;paint-order:stroke">' + fmt(+p[1], 2) + '</text>').join(''); }); }
  // the two rates: from 0 at the bottom to the highest of the day at 3/4 of the height; the highest is written at the bottom left
  const rate = (P, col, u, row, draw) => { if (!P.length) return; const mx = Math.max(...P.map((p) => p.v), 0.001), Yr = (v) => H - B - 4 - Math.max(0, v) / mx * (H - T - B) * 0.72, hi = Math.max(...P.map((p) => p.v));
    s += draw(Yr) + '<text x="' + (L + 6) + '" y="' + (H - B - 24 - row * 14) + '" style="fill:' + col + ';font-size:10.5px;font-weight:800;stroke:#0b1220;stroke-width:3px;paint-order:stroke">max ' + fmt(hi) + ' ' + u + '</text>'; };
  if (LY.loss) { const P = steerLoss(d); rate(P.map((p) => ({ t: (p[0] + p[1]) / 2, v: p[2] })), STEER_RCOL.loss, 'g/h', 0, (Yr) => P.map((p) => '<line class="stloss" x1="' + X(p[0]).toFixed(1) + '" x2="' + X(p[1]).toFixed(1) + '" y1="' + Yr(p[2]).toFixed(1) + '" y2="' + Yr(p[2]).toFixed(1) + '" stroke="' + STEER_RCOL.loss + '" stroke-width="4" stroke-linecap="round" opacity=".9"/>').join('')); }
  if (LY.eat) { const P = steerEatPts(t0, t1); rate(P.map((p) => ({ t: p[0], v: p[1] })), STEER_RCOL.eat, 'ppm/h', 1, (Yr) => '<path class="steat" d="' + P.map((p, i) => (i && p[0] - P[i - 1][0] < 3 * 3600000 ? 'L' : 'M') + X(p[0]).toFixed(1) + ',' + Yr(p[1]).toFixed(1)).join('') + '" fill="none" stroke="' + STEER_RCOL.eat + '" stroke-width="2"/>' + P.map((p) => '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Yr(p[1]).toFixed(1) + '" r="3" fill="' + STEER_RCOL.eat + '" stroke="#0b1220"/>').join('')); }
  if (adv && adv.wNow != null && today) {
    const xn = X(adv.nowT), vn = dry(adv.wNow), yn = Y(vn);
    // where it goes at the measured drying speed, and the suggested times
    const proj = (until, rate) => { const te = Math.min(t1, until); if (te <= adv.nowT || rate == null) return; const ve = vn + adv.ref / fc * rate * (te - adv.nowT) / 3600000; s += '<line x1="' + xn.toFixed(1) + '" y1="' + yn.toFixed(1) + '" x2="' + X(te).toFixed(1) + '" y2="' + Y(Math.min(bot, ve)).toFixed(1) + '" stroke="var(--ink,#e8eef7)" stroke-dasharray="4 4" stroke-width="1.6" opacity=".8"/>'; };
    if (o.plain) { /* measured only: no suggested times (the screen in the room) */ } else if (adv.phase === 'P2' && adv.nextAt) proj(adv.nextAt, adv.rd); else if (adv.phase === 'P3') proj(t1, adv.rd);
    const marks = [];
    if (adv.phase === 'P0' && adv.firstAt > adv.nowT) marks.push([adv.firstAt, '#f5b942', 'ראשונה ' + hm(adv.firstAt)]);
    const go = adv.go && adv.go.part !== 'plan' ? adv.go : null, nx = go ? go.at : adv.phase === 'P2' && adv.nextAt, end = adv.go && adv.go.part !== 'P1' ? adv.go.last : adv.lastAt;
    if (nx) marks.push([nx, '#f5b942', 'הבאה ' + hm(nx)]);
    if (adv.phase !== 'P3' && !(adv.say && adv.say.k === 'end')) marks.push([end, '#e879f9', 'אחרונה ' + hm(end)]);
    if (adv.say && adv.say.k === 'miss') marks.push([adv.say.at, '#ff5d6c', 'חסרה ' + hm(adv.say.at)]);
    if (o.plain) marks.length = 0;
    // when the drain starts by the weight (Oz 30.12), on the monitor too: measured or expected, not a suggestion. Dashed = expected, whole = the pot got full
    (adv.run || []).forEach((ro) => marks.push([ro.t, STEER_WCOL, ro.name ? ro.name + ' ' + (ro.done ? 'נקז מ-' : 'נקז צפוי ') + hm(ro.t) : (ro.done ? 'נקז מ-' : 'נקז צפוי ') + hm(ro.t), ro.done]));
    marks.forEach(([t, col, lab, whole], mi) => { if (t < t0 || t > t1) return; const x = X(t), yb = H - B - 6 - mi * 19; s += '<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (T + 18) + '" y2="' + (yb - 11) + '" stroke="' + col + '" stroke-width="1.5"' + (whole ? '' : ' stroke-dasharray="6 3"') + '/><rect x="' + (x - (lab.length > 15 ? 62 : lab.length > 12 ? 41 : 34)).toFixed(1) + '" y="' + (yb - 11) + '" width="' + (lab.length > 15 ? 124 : lab.length > 12 ? 82 : 68) + '" height="15" rx="4" fill="' + col + '"/><text x="' + x.toFixed(1) + '" y="' + yb + '" text-anchor="middle" style="fill:#0b1220;font-size:10px;font-weight:800">' + lab + '</text>'; });
    // the colour of now: green inside the target drawn on the chart, amber above it, red 3 points above it; no colour while the pot fills up or after an irrigation
    const p2 = adv.phase === 'P2', v0 = p2 ? vn : adv.dry, col = adv.phase === 'P1' || adv.settling || v0 == null ? '#e8eef7' : { good: '#3ddc97', warn: '#f5b942', bad: '#ff5d6c' }[steerCls(v0, p2 ? tg.p2 : tg.p3)];
    const right = xn < W * 0.6;
    s += '<circle cx="' + xn.toFixed(1) + '" cy="' + yn.toFixed(1) + '" r="5" fill="' + col + '" stroke="#0b1220" stroke-width="2"/>' +
      '<text x="' + (xn + (right ? 8 : -8)).toFixed(1) + '" y="' + (yn + 16).toFixed(1) + '" text-anchor="' + (right ? 'start' : 'end') + '" style="fill:' + col + ';font-size:11.5px;font-weight:800;stroke:#0b1220;stroke-width:4px;paint-order:stroke">עכשיו ' + f1(Math.max(0, vn)) + '% מהמלא</text>';
  }
  // the scales: one out of the numbers, none healthy, or the two disagree – written on the chart (the monitor shows no tips)
  const outS = (d.scales || []).filter((x) => !x.used && x.pts.length), warnS = d.noScale ? '⚠ אין משקל תקין' : d.disagree ? '⚠ המשקלים לא מסכימים – לפי ' + d.disagree.keepName : outS.length ? '⚠ ' + outS.map((x) => x.name).join(', ') + ' לא בחישוב' : '';   /* two pots far apart: said by the control line above the chart, not here again */
  if (warnS) s += '<text x="' + (W - Rr - 4) + '" y="' + (T + 12) + '" text-anchor="end" style="fill:#f5b942;font-size:11px;font-weight:800;stroke:#0b1220;stroke-width:3px;paint-order:stroke">' + esc(warnS) + '</text>';
  s += '<line class="stx" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--ink,#e8eef7)" stroke-width="1" opacity="0" pointer-events="none"/></svg>';
  const legend = steerToggles(d, LY);
  el.__st = { d, fc, L, W, Rr, t0, t1, Z, sc };
  el.__st.LY = LY;
  if (o.noChips) { el.innerHTML = s; steerHover(el); return; }
  el.innerHTML = s + legend; steerHover(el); steerToggleWire(el, d, adv, o);
}
/* ---------- in plain words (Oz 21.12: the percentages alone are hard to read) ----------
   The water the pot lost = its % × the full weight of the scales in the numbers. In points of substrate moisture (how AROYA counts
   it: 5–10 vegetative, 15–30 generative) = that water ÷ the coco in the pot, 4.5 L (Oz 21.12). Only shown: no target and no
   suggested time is calculated from these. */
const STEER_SUB_ML = 4500;
/** { ml, pt } of a dryback of pct % on the day d; null when there is no full weight */
function steerWater(d, pct) {
  const u = ((d && d.scales) || []).filter((x) => x.used && x.full > 0), full = u.length ? steerMean(u, (x) => x.full, (x) => x.dev) : d && d.fc;
  if (pct == null || !isFinite(pct) || !(full > 0)) return null;
  const ml = pct / 100 * full; return { ml, pt: ml / STEER_SUB_ML * 100 };
}
/* the last night that ended and the time between the day's irrigations: [the day it is taken from (null = no number), its %, its target] */
function steerPlain(D, sel) {
  const d = D && D[sel || 0], n = sel ? d : D && D[1];   // today: the night that ended this morning; a day before: the night after it
  return { night: n && n.p3 && !n.p3.ongoing && !n.noScale ? [n, n.p3.pct, n.tgt.p3] : [null], day: d && d.p2 && d.p2.avg != null && !d.noScale ? [d, d.p2.avg, d.tgt.p2] : [null] };
}
const STEER_WORD = ['נשאר רטוב מהיעד', 'ביעד', 'התייבש יותר מהיעד'], steerSide = (pct, band) => pct < band[0] ? 0 : pct > band[1] ? 2 : 1, ml10 = (w) => fmt(Math.round(w.ml / 10) * 10);
/** the same two for the monitor: one line each (the verdict and the water lost) over a bar from wet to dry. alert = the night blinks */
function steerMini(D, alert) {
  if (!D || !D[0]) return '';
  const P = steerPlain(D, 0), one = (icon, title, L, bl) => { const x = L[0], pct = L[1], band = L[2];
    if (!x) return '<div><div class="l">' + icon + ' ' + title + ' <span>עוד אין מספיק נתונים</span></div></div>';
    const k = steerSide(pct, band), col = ['#6cb0ff', '#3ddc97', '#f5b942'][k], w = steerWater(x, pct), max = Math.max(band[1] * 1.6, pct * 1.1), at = (v) => (v / max * 100).toFixed(1) + '%';
    return '<div><div class="l' + (bl ? ' blinkr' : '') + '">' + icon + ' ' + title + ' <b style="color:' + col + '">' + STEER_WORD[k] + '</b> ' +
      (w ? '<span><b>' + ml10(w) + '</b> מ״ל מים (' + ml10(steerWater(x, band[0])) + '–' + ml10(steerWater(x, band[1])) + ')</span>' : '<span>' + fmt(pct, 1) + '%</span>') + '</div>' +
      '<div class="b"><span>רטוב</span><div class="g"><i style="right:' + at(band[0]) + ';width:' + at(band[1] - band[0]) + '"></i><u style="right:' + at(pct) + ';background:' + col + '"></u></div><span>יבש</span></div></div>'; };
  return one('🌙', 'בלילה האחרון', P.night, alert) + one('☀️', 'בין השקיות', P.day);
}
/* ---------- the decision panel (Oz 26.12: fewer words, a tool to time the irrigations by) ----------
   Today: the next irrigation in big, and the few numbers it is decided by. A day before: the same numbers of that day. */
function steerHero(D, A) {
  const d = D[0], now = A.now, inMin = (t) => { const m = Math.round((t - now) / 60000); return m >= 60 ? 'בעוד ' + Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ' ש׳' : 'בעוד ' + Math.max(0, m) + ' דק׳'; };
  const g = A.go; if (g && g.part !== 'plan') return [g.part === 'P1' ? 'P1 · השקיה הבאה' : 'השקיה הבאה', g.at <= now + 60000 ? 'עכשיו' : hm(g.at), g.at <= now + 60000 ? (g.part === 'P1' ? '' : 'התייבש ' + fmt(A.dry, 1) + '%') : inMin(g.at), A.due ? 'amber' : g.part === 'P1' ? 'blue' : 'green'];
  if (A.say && A.say.k === 'end') return ['היום', 'אין עוד השקיות', A.say.why, 'violet'];
  if (A.phase === 'P1') return ['P1 · מילוי', 'כל 15–20 דק׳', A.wNow != null ? fmt(Math.max(0, (A.fc - A.wNow) / A.fc * 100), 1) + '% מתחת למלא' : '', 'blue'];
  if (A.phase === 'P0') return now < A.firstAt ? ['השקיה ראשונה', hm(A.firstAt), inMin(A.firstAt), 'blue'] : ['השקיה ראשונה', hm(A.firstAt), 'עוד לא הגיעה מאלדר', 'amber'];
  if (A.phase === 'P3') { const t = now < d.L0 ? A.firstAt : A.nextFirstAt; return ['השקיה ראשונה' + (now < d.L0 ? '' : ' מחר'), hm(t), inMin(t), 'violet']; }
  if (A.due) return ['השקיה הבאה', 'עכשיו', 'התייבש ' + fmt(A.dry, 1) + '%', 'amber'];
  if (A.nextAt) return ['השקיה הבאה', hm(A.nextAt), inMin(A.nextAt), 'green'];
  return ['השקיה הבאה', '—', { none: 'אין משקל תקין', stale: 'אין משקל חדש מאז ' + hm(A.nowT), rate: 'אין מספיק נתונים', late: 'השעה עברה, המשקל לא ירד', over: 'אחרי האחרונה להיום' }[A.why] || '', A.why === 'over' ? 'violet' : 'amber'];
}
function steerPanel(D, sel, A) {
  const d = D && D[sel || 0]; if (!d) return '';
  const COLS = ['var(--blue)', 'var(--green)', 'var(--amber)'], P = steerPlain(D, sel), dr = steerDrainSum(d.wat), tg = d.tgt;
  const tile = (l, v, sub, col, bar) => '<div class="stt"><div class="l">' + l + '</div><div class="v"' + (col ? ' style="color:' + col + '"' : '') + '>' + v + '</div>' + (bar || '') + '<div class="s">' + (sub || '') + '</div></div>';
  // wet → dry, the green part = the target
  const bar = (pct, b, col) => { const max = Math.max(b[1] * 1.6, pct * 1.1), at = (v) => (v / max * 100).toFixed(1) + '%'; return '<div class="g"><i style="right:' + at(b[0]) + ';width:' + at(b[1] - b[0]) + '"></i><u style="right:' + at(pct) + ';background:' + col + '"></u></div>'; };
  const dryT = (l, pct, b, word) => { if (pct == null) return tile(l, '—', 'יעד ' + b[0] + '–' + b[1] + '%'); const k = steerSide(pct, b), w = steerWater(d, pct); return tile(l, fmt(pct, 1) + '%', 'יעד ' + b[0] + '–' + b[1] + '%' + (w ? ' · ' + ml10(w) + ' מ״ל' : ''), word ? COLS[k] : pct > b[1] ? COLS[2] : '', bar(pct, b, COLS[k])); };
  const T = []; let hero = '';
  if (A) { const h = steerHero(D, A), day = A.phase === 'P1' || A.phase === 'P2', C = { green: 'var(--green)', amber: 'var(--amber)', blue: 'var(--blue)', violet: 'var(--violet)' }[h[3]];
    hero = '<div class="sth" style="border-color:' + C + '"><div class="l">' + h[0] + '</div><div class="v" style="color:' + C + '">' + h[1] + '</div><div class="s">' + h[2] + '</div></div>';
    const bf = A.wNow != null && A.fc > 0 ? fmt(Math.max(0, (A.fc - A.wNow) / A.fc * 100), 1) + '%' : null;
    if (bf) T.push(tile('מתחת למלא', bf, 'עכשיו'));
    if (A.phase !== 'P1') T.push(dryT('ייבוש מאז ההשקיה', A.settling ? null : A.dry, day ? tg.p2 : tg.p3));
    const g = A.go, two = (f) => g.p2 ? f(g) + ' / ' + f(g.p2) : f(g), p12 = g && g.p2 ? 'P1 / P2' : g ? g.part : '';
    if (g) { T.push(tile('משך השקיה', two((p) => p.min ? minSec(p.min) : '—'), p12)); T.push(tile(g.p2 ? 'מספר השקיות' : 'השקיות שנשארו', two((p) => p.n), p12)); T.push(tile('כל (דק׳)', two((p) => p.every), p12 + (A.usual ? ' · בימים האחרונים ' + Math.round(A.usual) : ''))); }
    else T.push(tile('ריווח', A.every || A.interval ? (A.every || A.interval) + ' דק׳' : '—', A.usual ? 'בימים האחרונים ' + Math.round(A.usual) : ''));
    T.push(tile(g && g.p2 && A.phase === 'P3' && A.now > d.L0 ? 'אחרונה מחר' : 'אחרונה להיום', hm(g && g.part !== 'P1' ? g.last : A.lastAt), 'יעד השלב ' + hm(A.lastTarget)));
  } else { T.push(dryT('בין השקיות', P.day[0] ? P.day[1] : null, tg.p2, 1)); T.push(tile('השקיות', String(d.shots.length), d.shots.length ? hm(d.shots[0]) + '–' + hm(d.shots[d.shots.length - 1]) : '')); }
  T.push(tile(A ? 'נקז היום' : 'נקז', dr ? '~' + fmt(dr.pct) + '%' : '—', dr ? 'עציץ ממוצע ~' + fmt(dr.avg) + '%' : '', dr ? STEER_WCOL : ''));
  T.push(dryT(A ? 'לילה אחרון' : 'לילה', P.night[0] ? P.night[1] : null, P.night[2] || tg.p3, 1));
  const ec = A && A.ecUp && A.ecUp.length ? '<div class="stw">' + (steerEcOld(A.ecUp, A.now) ? '⚠ EC בנקז עלה אתמול:' : '⚠ EC בנקז עולה:') + ' ' + A.ecUp.map((x) => (x.k === 'S' ? 'דרום' : 'שולחן 1') + ' ' + fmt(x.from, 2) + ' ← ' + fmt(x.to, 2)).join(' · ') + '</div>' : '';
  return '<style>.stp{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.stp>div{background:var(--card2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;flex:1 1 104px}.stp .sth{flex:1 1 100%;border-width:2px;display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px}.stp .l{font-size:12.5px;color:var(--muted);font-weight:700}.stp .v{font-size:20px;font-weight:800;line-height:1.3}.stp .sth .v{font-size:34px;line-height:1.1}.stp .sth .l,.stp .sth .s{font-size:15px}.stp .s{font-size:11.5px;color:var(--muted)}' +
    '.stp .g{position:relative;height:6px;border-radius:9px;background:var(--line);margin:4px 0}.stp .g i{position:absolute;top:0;bottom:0;background:var(--green);opacity:.5}.stp .g u{position:absolute;top:-3px;width:4px;height:12px;margin-right:-2px;border-radius:2px}.stw{color:var(--amber);font-weight:700;font-size:13px;margin:6px 0}</style>' + ec + '<div class="stp">' + hero + T.join('') + '</div>';
}
/* the small legend in the corner of the monitor's chart */
function steerLegend(d, SUBS) {
  const it = [['var(--ink,#e8eef7)', steerMainName(d), '']].concat(steerEach(d).map((x) => [x.col, x.name, x.used ? '6 4' : '2 3'])).concat(Object.keys(SUBS).map((k) => [SUB_COL[k] || '#888', k === 'ecAvg' ? 'EC מצע שלנו (ממוצע)' : SUB_NAME[k], /^ec/.test(k) ? '2 3' : ''])).filter(Boolean);
  return '<div class="stlg">' + it.map(([c, n, da]) => '<span><svg width="18" height="6"><line x1="0" x2="18" y1="3" y2="3" stroke="' + c + '" stroke-width="' + (n === steerMainName(d) ? 3 : 2) + '"' + (da ? ' stroke-dasharray="' + da + '"' : '') + '/></svg>' + esc(n) + '</span>').join('') + '<span>💧 השקיה</span><span style="color:#3ddc97">▮ יעד יום</span><span style="color:#9d8cff">▮ יעד לילה</span></div>';
}
/* hovering / touching the chart: a line at that time and every value then – the scales in grams and % below full, the drain
   trays' moisture and our EC sensors in their own units (not the scaled lines) */
function steerHover(el) {
  const S = el.__st, svg = el.querySelector('svg'); if (!S || !svg) return;
  if (!document.getElementById('stcss')) { const st = document.createElement('style'); st.id = 'stcss';
    st.textContent = '.sttip{position:absolute;z-index:30;pointer-events:none;background:#111a29f2;border:1px solid #2a3a52;border-radius:8px;padding:6px 9px;font-size:12px;color:#c9d6e8;box-shadow:0 6px 18px #0009;min-width:170px;direction:rtl}.sttip b{color:#e8eef7}.sttip div{display:flex;justify-content:space-between;gap:12px;line-height:1.55}.sttip i{font-style:normal;width:9px;height:9px;border-radius:2px;display:inline-block;margin-inline-end:5px}.stlg{position:absolute;top:24px;left:40px;direction:rtl;display:flex;flex-wrap:wrap;gap:3px 10px;font-size:11px;color:#9fb0c8;background:#0b1220b3;padding:2px 6px;border-radius:6px;pointer-events:none;max-width:46%}.stlg span{display:inline-flex;align-items:center;gap:4px}';
    document.head.appendChild(st); }
  el.style.position = 'relative';
  let tip = el.querySelector('.sttip'); if (!tip) { tip = document.createElement('div'); tip.className = 'sttip'; tip.hidden = true; el.appendChild(tip); }
  const xl = svg.querySelector('.stx'), d = S.d;
  const near = (L, t, f) => { let b = null, bd = 16 * 60000; for (const p of L) { const q = Math.abs(f(p) - t); if (q < bd) { bd = q; b = p; } } return b; };
  const row = (c, n, v) => '<div><span><i style="background:' + c + '"></i>' + n + '</span><b>' + v + '</b></div>';
  const show = (cx) => {
    const r = svg.getBoundingClientRect(), x = (cx - r.left) / r.width * S.W; if (x < S.L || x > S.W - S.Rr) { tip.hidden = true; xl.setAttribute('opacity', 0); return; }
    const t = S.t0 + (x - S.L) / (S.W - S.L - S.Rr) * (S.t1 - S.t0), out = [];
    const p = near(d.pts, t, (q) => q.t); if (p) out.push(row('#e8eef7', esc(steerMainName(d)), (d.virt ? '' : fmt(p.w) + ' g · ') + fmt(Math.max(0, (S.fc - p.w) / S.fc * 100), 1) + '%'));
    const wt = p && steerWater(d, Math.max(0, (S.fc - p.w) / S.fc * 100)); if (wt) out.push(row('#3b8cff', 'חסר מים', fmt(Math.round(wt.ml / 10) * 10) + ' מ״ל · ' + fmt(wt.pt, 1) + ' נק׳ לחות'));
    const LYh = S.LY || {};
    if (LYh.each) steerEach(d).forEach((x) => { const q = near(x.pts, t, (z) => z[0]); if (q) out.push(row(x.col, esc(x.name) + (x.used ? '' : ' (לא בחישוב)'), fmt(q[2]) + ' g · ' + fmt(Math.max(0, q[1]), 1) + '%')); });
    Object.keys(d.sub || {}).filter((k) => /^ec/.test(k) ? LYh.ec : LYh.drain).forEach((k) => { const q = near(d.sub[k].raw || [], t, (z) => z[0]); if (q) out.push(row(SUB_COL[k] || '#888', SUB_NAME[k] || k, /^ec/.test(k) ? fmt(q[1], 2) + ' mS' : fmt(q[1], 1) + '%')); });
    if (LYh.dc) steerDrainEc(d, S.t0, S.t1).forEach((x) => { const q = near(x.pts, t, (z) => z[0]); if (q) out.push(row(x.col, x.k === 'S' ? 'EC נקז דרום' : 'EC נקז שולחן 1', fmt(+q[1], 2) + ' mS')); });
    if (LYh.eat) { const q = near(steerEatPts(S.t0, S.t1), t, (z) => z[0]); if (q) out.push(row(STEER_RCOL.eat, 'קצב אכילת CO₂', fmt(q[1]) + ' ppm/h')); }
    if (LYh.loss) { const q = steerLoss(d).find((z) => t >= z[0] && t <= z[1]); if (q) out.push(row(STEER_RCOL.loss, 'קצב ירידת המשקל', fmt(q[2]) + ' g/h')); }
    const wq = LYh.wat && near(d.wat || [], t, (z) => z.t); if (wq && Math.abs(wq.t - t) < 10 * 60000) out.push(row(STEER_WCOL, 'נקז', '~' + fmt(wq.drain / wq.ml * 100) + '% · ' + ml10({ ml: wq.drain }) + ' מתוך ' + ml10(wq) + ' מ״ל'));
    const sh = d.shots.filter((z) => Math.abs(z - t) < 6 * 60000); if (sh.length) out.push('<div><span>💧 השקיה</span><b>' + hm(sh[0]) + '</b></div>');
    (typeof notesIn === 'function' ? notesIn(t - 6 * 60000, t + 6 * 60000, 'steer') : []).slice(0, 2).forEach((n) => { const ic = steerNoteIcon(n); out.push('<div style="display:block;max-width:240px;white-space:normal"><span style="color:' + ic.c + '">' + ic.i + ' ' + esc(n.text) + '</span>' + (n.cond && typeof condText === 'function' ? '<br><span style="font-size:11px">' + condText(n.cond) + '</span>' : '') + '</div>'); });
    if (!out.length) { tip.hidden = true; xl.setAttribute('opacity', 0); return; }
    xl.setAttribute('x1', x.toFixed(1)); xl.setAttribute('x2', x.toFixed(1)); xl.setAttribute('opacity', .5);
    tip.innerHTML = '<div style="margin-bottom:3px"><b>' + hm(t) + '</b></div>' + out.join(''); tip.hidden = false;
    const er = el.getBoundingClientRect(), px = cx - er.left, w = tip.offsetWidth; tip.style.left = Math.max(0, Math.min(er.width - w, px > er.width / 2 ? px - w - 14 : px + 14)) + 'px'; tip.style.top = '24px';
  };
  svg.onmousemove = (e) => show(e.clientX); svg.onmouseleave = () => { tip.hidden = true; xl.setAttribute('opacity', 0); };
  svg.ontouchstart = svg.ontouchmove = (e) => { if (e.touches[0]) show(e.touches[0].clientX); };
  svg.ontouchend = () => setTimeout(() => { tip.hidden = true; xl.setAttribute('opacity', 0); }, 2500);
}

/** how well the scale and each substrate sensor move together over the last 24 hours: r (1 = together, 0 = no relation) */
function steerMatch(D) {
  const pts = (D || []).slice(0, 2).flatMap((d) => d.pts || []).filter((p) => p.t > Date.now() - DAY), out = {};
  ['S', 'N'].forEach((k) => {
    const L = (D || []).slice(0, 2).flatMap((d) => (d.sub && d.sub[k] ? d.sub[k].raw || [] : [])); if (!L.length || pts.length < 20) return;
    const xs = [], ys = []; pts.forEach((p) => { let b = null; for (const q of L) if (Math.abs(q[0] - p.t) < 8 * 60000 && (!b || Math.abs(q[0] - p.t) < Math.abs(b[0] - p.t))) b = q; if (b) { xs.push(p.w); ys.push(b[1]); } });
    if (xs.length < 20) return; const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n; let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
    out[k] = sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
  });
  return out;
}

/** a dryback against its target: red only when it is 3 points or more drier */
const steerCls = (v, b) => v > b[1] + 3 ? 'bad' : v > b[1] ? 'warn' : 'good';
/** the dryback to irrigate by – the same number on every screen: from the weight right after the last irrigation (Eldar's
    irrigations, the scale's jumps taken out), the target of the phase now, and how far below today's full weight the pot is */
function steerNow(D) {
  const A = D && D.length ? steerAdvice(D) : null, d = D && D[0]; if (!A || A.dry == null) return null;
  const tg = d.tgt, b = A.phase === 'P3' || A.phase === 'P0' ? tg.p3 : tg.p2, prev = D.find((x, i) => i && x.shots.length);
  const last = d.shots.length ? d.shots[d.shots.length - 1] : prev ? prev.shots[prev.shots.length - 1] : null;
  return { A, dry: A.dry, full: d.fc ? Math.max(0, (d.fc - A.wNow) / d.fc * 100) : null, phase: A.phase, band: b, last,
    cls: steerCls(A.dry, b), steps: (d.steps || []).filter((x) => !x.water).length };
}

/* the scales drawn on their own next to the line of the numbers: when there are two, or the one with readings is out */
const STEER_SCOL = ['#93c5fd', '#fdba74'];
function steerEach(d) { const L = d.scales || []; return L.length > 1 || L.some((x) => !x.used) ? L.map((x, i) => Object.assign({ col: STEER_SCOL[i % 2] }, x)).filter((x) => x.pts.length) : []; }
/* the name of the thick line: the scale it is, or the mean of the scales in the numbers */
function steerMainName(d) { const u = (d.scales || []).filter((x) => x.used); return u.length > 1 ? 'ממוצע ' + u.map((x) => x.name + (STEER_ROOM[x.dev] ? ' ' + Math.round(100 * STEER_ROOM[x.dev] / u.reduce((a, y) => a + (STEER_ROOM[y.dev] || 1), 0)) + '%' : '')).join(' + ') : u.length ? u[0].name : (d.scales || []).length ? 'משקל (לא תקין)' : 'משקל 1'; }
/* the drain EC inside the hours of the chart, a line for each side that has any */
const STEER_WCOL = '#38bdf8';   /* the drain of each shot, from the scale */
const STEER_DCOL = { S: '#fb923c', N: '#22d3ee' };
function steerDrainEc(d, a, b) { return ['S', 'N'].map((k) => ({ k, col: STEER_DCOL[k], pts: ((d.dc || {})[k] || []).filter((p) => p[0] >= a && p[0] <= b) })).filter((x) => x.pts.length); }
/* two layers of rates on the weight's chart, each on a scale of its own: how fast the plants take up CO2 (the windows of the room page: w = [{t, t2, k}],
   load() brings them; a page that has none shows no button) and how fast the weight falls between irrigations */
const STEER_EAT = { w: null, load: null, busy: false, err: false }, STEER_RCOL = { eat: '#4ade80', loss: '#c4b5fd' };
/** the CO2 uptake inside the hours of the chart: [t, the median of 3 neighbours, the window itself] – one window alone is mostly noise */
function steerEatPts(a, b) { const W = (STEER_EAT.w || []).filter((w) => w.t >= a && w.t <= b);
  return W.map((w, i) => { const L = W.slice(Math.max(0, i - 1), i + 2).filter((x) => Math.abs(x.t - w.t) < 3 * 3600000).map((x) => x.k).sort((x, y) => x - y); return [(w.t + w.t2) / 2, L.length === 2 ? (L[0] + L[1]) / 2 : L[L.length >> 1], w.k]; }); }
/** the weight's fall, g an hour, in each quiet stretch in the light: from 20 min after an irrigation (it still drains) to the next one, 20 min and 4 readings at least: [from, to, g/h] */
function steerLoss(d) {
  const M = 60000, S = (d.shots || []).filter((t) => t < d.L1), out = []; if (!d.fc || !d.pts) return out;
  [d.L0 + 25 * M].concat(S).forEach((t, i) => { const a = Math.max(t + 20 * M, d.L0 + 45 * M), b = Math.min((i < S.length ? S[i] : Infinity) - M, d.L1), P = d.pts.filter((p) => p.t >= a && p.t <= b && !(d.steps || []).some((x) => x.t > a && x.t < b));
    if (P.length < 4 || P[P.length - 1].t - P[0].t < 20 * M) return; const n = P.length, mt = P.reduce((x, p) => x + p.t, 0) / n, mw = P.reduce((x, p) => x + p.w, 0) / n; let u = 0, v = 0; P.forEach((p) => { u += (p.t - mt) * (p.w - mw); v += (p.t - mt) ** 2; });
    out.push([P[0].t, P[n - 1].t, -u / v * 3600000]); });
  return out;
}
/* the layers of the room page's chart: the pot always; the second scale, the drain sensors and our EC substrate sensors on demand */
function steerLayers() { return Object.assign({ each: false, wat: true, dc: true, drain: false, ec: false, eat: false, loss: false }, store.get('stLayers') || {}); }
function steerToggles(d, LY) {
  const keys = Object.keys(d.sub || {}), has = { each: steerEach(d).length > 0, wat: (d.wat || []).length > 0, dc: Object.keys(d.dc || {}).length > 0, drain: keys.some((k) => !/^ec/.test(k)), ec: keys.some((k) => /^ec/.test(k)), eat: !!STEER_EAT.load, loss: steerLoss(d).length > 0 };
  const col = (g) => { const k = keys.find((x) => (g === 'ec') === /^ec/.test(x)); return k ? SUB_COL[k] || '#888' : '#888'; };
  const dot = (c, n) => ' <b style="color:' + c + '">● ' + n + '</b>', eatS = STEER_EAT.w ? (steerEatPts(d.L0, d.L1).length ? '' : ' – אין מדידות') : STEER_EAT.err ? ' – לא נטען' : ' – טוען…';
  const T = [['wat', 'נקז', STEER_WCOL], ['dc', 'EC נקז', STEER_DCOL.S, dot(STEER_DCOL.S, 'דרום') + dot(STEER_DCOL.N, 'שולחן 1')], ['each', 'כל משקל', 'var(--ink,#e8eef7)'], ['drain', 'חיישני נקז', col('drain')], ['ec', 'EC מצע', col('ec')], ['eat', 'אכילת CO₂', STEER_RCOL.eat, eatS], ['loss', 'ירידת משקל', STEER_RCOL.loss]].filter((x) => has[x[0]]);
  const btn = 'font:inherit;font-size:12.5px;font-weight:700;border-radius:99px;padding:4px 11px;cursor:pointer;';
  return '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px">' +
    T.map(([k, n, c, more]) => { const on = LY && LY[k]; return '<button data-ly="' + k + '" style="' + btn + 'border:1px solid ' + (on ? c : 'var(--line)') + ';background:' + (on ? 'var(--card2)' : 'transparent') + ';color:' + (on ? 'var(--ink)' : 'var(--muted)') + '">' + n + (on && more ? more : '') + '</button>'; }).join('') +
    '<span class="muted small">━ ' + esc(steerMainName(d)) + '</span></div>';
}
function steerToggleWire(el, d, adv, o) {
  el.querySelectorAll('[data-ly]').forEach((b) => { b.onclick = () => { const L = steerLayers(); L[b.dataset.ly] = !L[b.dataset.ly]; store.set('stLayers', L); STEER_EAT.err = false; steerChart(el, d, adv, o); }; });
  /* the CO2 uptake is brought only when its layer is on, once; then the chart is drawn again if it is still on the page */
  if (STEER_EAT.load && !STEER_EAT.w && !STEER_EAT.busy && !STEER_EAT.err && steerLayers().eat) { STEER_EAT.busy = true;
    STEER_EAT.load().catch(() => { STEER_EAT.err = true; }).then(() => { STEER_EAT.busy = false; if (typeof steerCard === 'function') steerCard(); }); }
}
