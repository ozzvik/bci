/* crop steering, shared by the room page and the monitor screen. The host page defines R (R.grow = the grow data) and IRR (progs, lights, steer targets). */
/* ---------- crop steering: every irrigation day split into its phases, from the scale and Eldar's irrigations ----------
   P0 = lights on → the first irrigation (the morning dryback goes on) · P1 = the first irrigations until the pot is full again
   (the weight stops rising after a shot) · P2 = the rest of the day's irrigations, the dryback between them · P3 = the last irrigation
   → the first one next day (the night dryback). Every % is of the full weight of that day (field capacity = the highest weight after a shot).
   The targets per stage (generative = bigger dryback, earlier last shot; vegetative = smaller) can be changed below the chart. */
const STEER_DEF = {
  root: { p2: [2, 4], p3: [5, 8], first: 60, last: 1 },
  grow: { p2: [3, 5], p3: [8, 12], first: 60, last: 2 },
  // first weeks of flowering (stretch) in coco: the old generative targets (P2 4–8%, P3 12–18%, last 3.5 h before off) dried the coco
  // too much (4.12: yellow new growth, taco leaves, no drain till late, drain EC ×2) – conservative now
  veg: { p2: [1, 3], p3: [5, 8], first: 45, last: 2 },
  stretch: { p2: [1, 3], p3: [5, 8], first: 45, last: 2 },
  bulking: { p2: [2, 4], p3: [8, 12], first: 45, last: 1.75 },     // building the flowers: vegetative
  ripening: { p2: [4, 8], p3: [15, 20], first: 75, last: 3.5 },
  flush: { p2: [4, 8], p3: [15, 20], first: 75, last: 3.5 },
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
/* our own substrate EC sensors (the second scale station) and the second scale – shown on the chart, not used in the numbers yet */
const STEER_EC = { dev: 'M5-scale2', ids: [15, 16, 18, 20], col: ['#a3e635', '#f472b6', '#facc15', '#60a5fa'] };
STEER_EC.ids.forEach((id, i) => { SUB_NAME['ec' + id] = 'EC מצע ' + id + (id === 16 ? ' (עציץ משקל 2)' : '') + ' · שלנו'; SUB_COL['ec' + id] = STEER_EC.col[i]; });
SUB_COL.ecAvg = '#a3e635';
async function steerEcSubs(days) {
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
function steerDays(events, points, nDays, subs) {
  const dev = ((R.grow && R.grow.cycle) || {}).scale || 'M5-grow', c = (R.grow && R.grow.cycle) || store.get('cycle') || {};
  const mine = (points || []).filter((p) => p.device === dev), C = typeof tempComp === 'function' ? tempComp(mine, c).points : mine;
  const P = C.filter((p) => p.w != null && isFinite(+p.w) && +p.w > 300).map((p) => ({ t: Date.parse(p.at), w: +p.w, hasT: p.wRaw != null })).sort((a, b) => a.t - b.t);   // 0 = the scale was zeroed / lifted
  // a note "restart of the scale" (the plant on it was replaced / the pot moved): nothing measured before it counts
  // – for that scale only: a restart of scale 2 leaves the history of scale 1 alone
  const resetT = resetAt(dev);
  if (resetT) for (let i = P.length - 1; i >= 0; i--) if (P[i].t < resetT) P.splice(i, 1);
  const S = (events || []).filter((e) => IRR.progs.includes(+e.prog) && e.water > 0).map((e) => Date.parse(e.at)).sort((a, b) => a - b);
  const dev2 = c.scale2 || (dev === STEER_EC.dev ? '' : STEER_EC.dev), reset2 = dev2 ? resetAt(dev2) : 0, P2 = dev2 ? (points || []).filter((p) => p.device === dev2 && p.w != null && +p.w > 300).map((p) => ({ t: Date.parse(p.at), w: +p.w })).filter((p) => p.t >= reset2).sort((a, b) => a.t - b.t) : [];
  // a step of the scale: within 12 minutes, with no irrigation then, the weight moves more than an irrigation can move it
  // (the pot lifted or moved, the scale zeroed, water poured by hand). From that point the readings are shifted back by the
  // step, so the dryback keeps its meaning; the day is marked. The readings BEFORE the step are moved, so the newest ones stay
  // exactly what the scale shows now.
  const steps = [], nearShot = (a, b) => S.some((t) => t >= a - 5 * 60000 && t <= b + 2 * 60000), SM = subs || {};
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
  const preW = (t, from) => { const L = wIn(Math.max(t - 20 * 60000, from || 0), t - 1); let n = L.length; for (let i = 1; i < L.length; i++) if (L[i].w - midOf(L.slice(0, i).map((p) => p.w)) > 40) { n = i; break; } return midOf(L.slice(0, n).map((p) => p.w)); };
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  for (let k = nDays - 1; k >= 0; k--) {          // oldest first: today can lean on the full weight of the days before it
    const day = d0.getTime() - k * DAY, L0 = day + on * 60000, L1 = day + off * 60000 + (off <= on ? DAY : 0), N0 = L0 + DAY;
    const nextFirst = S.find((t) => t >= N0 - 2 * 3600000 && t < N0 + 12 * 3600000);
    own = shiftAfter(Math.max(N0 + 3600000, nextFirst || 0));
    const shots = S.filter((t) => t >= L0 - 2 * 3600000 && t < N0 - 2 * 3600000);
    const ph = (phaseOf(c, L0 + 6 * 3600000) || {}).ph || null, pid = ph ? ph.id : 'grow';
    const D = { L0, L1, N0, shift: own, shots, phase: ph ? ph.name : '', pid, tgt: steerTarget(pid, ph), pts: wIn(L0 - 3600000, Math.min(N0 + 3600000, Date.now())) };
    if (!shots.length || L0 > Date.now()) { out.unshift(D); continue; }
    // the weight after each shot (until the next one, 40 min at most) and just before it
    const peak = shots.map((t, i) => mx(wIn(t - 2 * 60000, Math.min(t + 40 * 60000, (shots[i + 1] || Infinity) - 60000)))), pre = shots.map((t, i) => preW(t, i ? shots[i - 1] + 12 * 60000 : 0));
    // the weight once the shot has settled: 12–22 min after it, when the drain water has run out. The peak right after a shot
    // that drains is water passing through, not water the pot keeps – the dryback between shots and the night are counted from here.
    // null = the last shot was less than 12 min ago (still draining)
    const settle = shots.map((t, i) => { const end = Math.min(t + 22 * 60000, (shots[i + 1] || Infinity) - 60000), L = wIn(t + 12 * 60000, end);
      if (!L.length) return t + 12 * 60000 > Date.now() ? null : peak[i]; const v = L.map((p) => p.w).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; });
    const top = (i) => settle[i] != null ? settle[i] : peak[i];
    // full weight = the middle of the 3 highest weights after a shot (one odd reading does not move it);
    // P1 ends at the first shot after which the pot is (almost) full again – 98% of that
    const pk = peak.filter((v) => v != null).sort((x, y) => y - x); if (!pk.length) { out.unshift(D); continue; }
    let fc = pk.length >= 3 ? pk[1] : pk[0];
    // today, while the morning irrigations are still filling the pot, its own peaks are not yet "full": the full weight of the
    // last days (without a jump of the scale) is the reference, so P1 goes on until the pot really is full again
    const prevFc = out.filter((x) => x.fc && !x.jump).slice(0, 3).map((x) => x.fcOwn + x.shift - own).sort((a, b) => a - b), ref0 = prevFc.length ? prevFc[Math.floor(prevFc.length / 2)] : null;
    D.fcOwn = fc; if (k === 0 && ref0 && ref0 > fc) { fc = ref0; D.fcRef = true; }
    // …or, when the pot never gets that full (a reference from a hand-soaked pot), at the end of the morning's quick series (shots ≤ 35 min apart)
    let k1 = peak.findIndex((v) => v != null && v >= fc * 0.98);
    if (k1 < 0) { k1 = 0; while (k1 < shots.length - 1 && shots[k1 + 1] - shots[k1] <= 35 * 60000) k1++; }
    D.fc = fc; D.p1 = { shots: k1 + 1, from: shots[0], to: shots[k1] };
    const dr = []; for (let i = k1 + 1; i < shots.length; i++) if (pre[i] != null && top(i - 1) != null) dr.push(Math.max(0, (top(i - 1) - pre[i]) / top(i - 1) * 100));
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
    D.rateDay = steerRate(shots.map((t, i) => wIn(Math.max(t + 12 * 60000, L0 + 45 * 60000), Math.min((shots[i + 1] || Infinity) - 60000, L1))), steps, fc);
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
    if (P2.length) { const in2 = (a, b) => P2.filter((p) => p.t >= a && p.t <= b), pk2 = shots.map((t, i) => { const L = in2(t + 12 * 60000, Math.min(t + 40 * 60000, (shots[i + 1] || Infinity) - 60000)); return L.length ? Math.max(...L.map((p) => p.w)) : null; }).filter((v) => v != null).sort((a, b) => b - a);
      if (pk2.length) { const f2 = pk2.length >= 3 ? pk2[1] : pk2[0]; D.pot2 = { dev: dev2, full: f2, pts: in2(L0 - 3600000, Math.min(N0 + 3600000, Date.now())).map((p) => [p.t, (f2 - p.w) / f2 * 100]) }; } }
    // the first drain of the day: the first runoff Seymour's drain trays measured after the first irrigation (S = coco, N = rockwool)
    D.drain = {}; ['S', 'N'].forEach((k) => { const f = (SM['rv' + k] || []).find((p) => p[1] > 0 && p[0] >= shots[0] && p[0] < N0 - 2 * 3600000); if (f) D.drain[k] = f[0]; });
    out.unshift(D);
  }
  return out;
}
/** what to do now (today): where the pot is, the drying speed, and the irrigation times that would bring it to the targets */
const med = (a) => { a = a.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
function steerAdvice(D) {
  // a weight of another day, in today's frame (each day is kept in its own: see D.shift in steerDays)
  const d = D[0], t = d.tgt, now = Date.now(), pts = d.pts && d.pts.length ? d.pts : null, inToday = (x, w) => w + (x.shift || 0) - (d.shift || 0), pf = D.find((x) => x.fc), prevFc = pf && inToday(pf, pf.fc);
  const fc = d.fc || prevFc; if (!fc) return null;
  // the measured drying speeds; null = not measured, and then nothing is calculated from them (no default number). The day speed is made of
  // slopes inside the gaps between shots, so a jump of the scale that day does not spoil it; the night one is end to end, so it does
  const rd = midOf(D.slice(0, 5).map((x) => x.rateDay)) || null, rn = med(D.slice(1, 6).filter((x) => !x.jump).map((x) => x.rateNight)) || null, both = rd != null && rn != null;
  // where the pot is now: against the weight right after the last irrigation (today's, or yesterday's last one)
  const yd = D.find((x, i) => i > 0 && x.lastPeak), settling = d.shots.length && d.lastPeak === null, ref = d.shots.length ? (d.lastPeak || d.lastRaw || fc) : (yd ? inToday(yd, yd.lastPeak) : fc);
  const inJump = now > d.L0 && now < d.L0 + 45 * 60000, md = (L) => { const v = L.map((p) => p.w).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const lastPt = pts ? pts[pts.length - 1] : null, wNow = pts ? (inJump && !d.shots.length ? md(pts.filter((p) => p.t >= d.L0 - 30 * 60000 && p.t < d.L0)) : md(pts.filter((p) => p.t > now - 16 * 60000))) || (lastPt && lastPt.w) : null;
  const A = { fc, ref, rd, rn, now, wNow, nowT: lastPt ? lastPt.t : now, dry: settling ? 0 : wNow != null ? Math.max(0, (ref - wNow) / ref * 100) : null, tips: [], inJump, settling };
  const p2mid = (t.p2[0] + t.p2[1]) / 2, p3mid = (t.p3[0] + t.p3[1]) / 2, darkH = (d.N0 - d.L1) / 3600000, firstH = t.first / 60;
  A.interval = rd == null ? null : Math.round(p2mid / rd * 60);   // minutes between P2 irrigations for the P2 target
  // the last irrigation = the stage's target (hours before lights off); the measured drying speed gives a second opinion (only in the tips)
  // the last shot: from the measured drying speeds (day and night) – late enough that the night ends at the P3 target; between
  // 4 h and 30 min before the lights go off. The stage's target is shown next to it.
  // Without both speeds measured: the stage's target itself.
  const hCalc = both ? Math.max(0, Math.min(8, (p3mid - rn * darkH - rd * firstH) / rd)) : null, hOff = both ? Math.max(0.5, Math.min(4, hCalc)) : t.last; A.lastCalc = both ? d.L1 - hCalc * 3600000 : null; A.lastTarget = d.L1 - t.last * 3600000;
  A.lastAt = d.L1 - hOff * 3600000; A.hOff = hOff; A.firstAt = d.L0 + t.first * 60000;
  A.nextFirstAt = d.N0 + t.first * 60000;
  A.p3proj = both ? rd * hOff + rn * darkH + rd * firstH : null;
  const sh = d.shots, lastShot = sh.length ? sh[sh.length - 1] : null;
  if (now < d.L0) A.phase = 'P3';
  else if (!sh.length) A.phase = now < d.L1 ? 'P0' : 'P3';
  else if (d.p1 && now - d.p1.to < 30 * 60000 && (d.lastPeak || 0) < fc * 0.98) A.phase = 'P1';
  else if (now < A.lastAt + 30 * 60000 && now < d.L1) A.phase = 'P2'; else A.phase = 'P3';
  // the next irrigation: when the pot will have dried the P2 target since the last one (at the measured drying speed). Until a dryback
  // is really seen (0.5%, under that it is the noise of the scale) the time is counted from the last shot, so it stays put instead of
  // sliding with the clock. null = no time to suggest: no measured speed, no new weight for 20 min, the time went by, or nothing left before the last irrigation
  A.nextAt = null;
  if (A.phase === 'P2' && lastShot && wNow != null) {
    const dryNow = A.dry || 0, left = Math.max(0, p2mid - dryNow), stale = now - A.nowT > 20 * 60000, due = !stale && !left, seen = dryNow >= 0.5;
    const est = due ? now : stale || rd == null ? null : seen ? now + left / rd * 3600000 : lastShot + A.interval * 60000, late = est != null && est < now, over = !due && est != null && !late && A.lastAt <= now;
    A.nextAt = est == null || late || over ? null : due ? now : Math.min(A.lastAt, est);
    const every = rd == null ? '' : ' · ריווח ב-P2: כל <b>' + A.interval + ' דק׳</b> (לייבוש ' + fmt(p2mid, 1) + '% בקצב ' + fmt(rd, 2) + '%/ש׳)';
    A.tips.push((stale ? 'אין משקל חדש מאז ' + hm(A.nowT) + ' – אין הצעה לשעת ההשקיה הבאה' : due ? 'הגיע זמן להשקות – הייבוש כבר ' + fmt(dryNow, 1) + '%' : est == null ? 'אין מספיק נתונים למדידת קצב הייבוש ביום – אין הצעה לשעת ההשקיה הבאה ולריווח'
      : late ? 'השעה המשוערת להשקיה הבאה (' + hm(est) + ') עברה והמשקל עוד לא ירד – אולי הייתה השקיה שעוד לא הגיעה מאלדר; אין כרגע שעה מוצעת'
      : over ? 'שעת ההשקיה האחרונה להיום (' + hm(A.lastAt) + ') עברה – אין הצעה להשקיה נוספת' : 'השקיה הבאה בערך ב-<b>' + hm(A.nextAt) + '</b>') + every);
  }
  if (A.phase === 'P0') A.tips.push(now < A.firstAt ? 'השקיה ראשונה: <b>' + hm(A.firstAt) + '</b> (' + t.first + ' דק׳ אחרי הדלקה) · ואז השקיות P1 כל 15–20 דק׳ עד שהמשקל מפסיק לעלות'
    : 'ההשקיה הראשונה תוכננה ל-' + hm(A.firstAt) + ' – <b>עוד לא הגיעה בנתונים מאלדר</b>. MyField מוריד את הנתונים מהבקר באיחור של עד כחצי שעה; אם עד ' + hm(A.firstAt + 40 * 60000) + ' לא תופיע – לבדוק בבקר שתוכנית 15 רצה');
  if (inJump) A.tips.push('<span class="muted">בשעה הראשונה אחרי הדלקת האורות הטמפרטורה קופצת והמשקל זז איתה – "עכשיו" מחושב מהמשקל של חצי השעה לפני ההדלקה</span>');
  if (A.phase === 'P1') A.tips.push('P1 – להמשיך כל 15–20 דק׳ עד שהמשקל מגיע ל-' + fmt(fc) + ' g (עכשיו ' + fmt(wNow) + ')');
  if (settling) A.tips.push('<span class="muted">ההשקיה האחרונה הייתה לפני פחות מ-12 דק׳ – מחכה שהנקז יסתיים; הייבוש נמדד מהמשקל שאחרי הנקז</span>');
  A.tips.push((both ? 'השקיה אחרונה מומלצת <b>' + hm(A.lastAt) + '</b> – לפי קצב הייבוש שנמדד (יום ' + fmt(rd, 2) + '%/ש׳, לילה ' + fmt(rn, 2) + '%/ש׳), כדי שהלילה יגיע ל-' + fmt(p3mid, 1) + '%' + (A.lastCalc > d.L1 - 0.5 * 3600000 ? ' (הלילה מתייבש מהר – גם השקיה בסוף היום לא מספיקה; להוריד ייבוש בלילה באקלים)' : '')
    : 'השקיה אחרונה: אין מספיק נתונים על קצב הייבוש ' + (rd != null ? 'בלילה' : rn != null ? 'ביום' : 'ביום ובלילה') + ', לכן אין שעה מחושבת') + ' · יעד השלב ' + hm(A.lastTarget) + ' (' + t.last + ' ש׳ לפני כיבוי)' + (lastShot && lastShot > A.lastAt + 20 * 60000 ? ' · <span style="color:var(--amber)">היום כבר הושקה ב-' + hm(lastShot) + ' – מאוחר יותר</span>' : ''));
  if (A.phase === 'P3') A.tips.push('P3 – בלי השקיות עד מחר ב-<b>' + hm(now < d.L0 ? A.firstAt : A.nextFirstAt) + '</b> · ' + (rn == null ? 'אין מספיק נתונים לצפי הייבוש בלילה' : 'צפוי ייבוש לילה ~' + fmt(Math.min(40, (d.p3 ? d.p3.pct : A.dry || 0) + rn * Math.max(0, (d.N0 - Math.max(now, d.L1)) / 3600000)), 1) + '%'));
  (D[0].steps || []).forEach((x) => A.tips.push('<span style="color:var(--amber)">ב-' + hm(x.t) + ' המשקל ' + (x.dw > 0 ? 'עלה' : 'ירד') + ' בבת אחת ב-' + fmt(Math.abs(x.dw)) + ' גרם בלי השקיה מאלדר' +
    (x.gap ? ' (בזמן הפסקה בנתונים / ריסט של התחנה)' : '') + (x.water ? ' – וגם חיישני המצע עלו: כנראה השקיה ידנית, נשאר בחישוב' : (x.checked ? ' וחיישני המצע לא זזו – נגיעה במשקל או הזזת העציץ' : ' (העציץ הוזז, המשקל אופס, או השקיה ידנית?)') + ' – תוקן אוטומטית, החישוב ממשיך מהמשקל שלפני הקפיצה') + '</span>'));
  const jd = D.slice(D[0].steps && D[0].steps.length ? 1 : 0, 3).find((x) => x.jump); if (jd) A.tips.push('<span style="color:var(--amber)">ב-' + dm(jd.L0) + ' המשקל קפץ באמצע היום (הראה 0 או הוזז) – המספרים של אותו יום פחות אמינים</span>');
  const pr = D.find((x) => x.p3 && !x.p3.ongoing);
  if (pr) { const p3 = pr.p3.pct; if (p3 < t.p3[0]) A.tips.push('הלילה האחרון ' + fmt(p3, 1) + '% – מתחת ליעד: להקדים את ההשקיה האחרונה או להוריד פתיחה בסוף היום'); else if (p3 > t.p3[1]) A.tips.push('הלילה האחרון ' + fmt(p3, 1) + '% – מעל היעד: לאחר את ההשקיה האחרונה או להגדיל אותה'); }
  return A;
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
  const W = (el.clientWidth || 360) / Z, H = (o.h || 260) / Z, L = 34, Rr = 8, T = 22, SB = 16, B = 16 + SB;
  const t0 = d.L0 - 3600000, t1 = today ? d.L1 + 3600000 : d.N0 + 3600000;
  const dry = (w) => (fc - w) / fc * 100, lastRef = d.lastPeak || fc;
  const p3a = dry(lastRef * (1 - tg.p3[0] / 100)), p3b = dry(lastRef * (1 - tg.p3[1] / 100));
  const pv = d.pts.filter((p) => p.t >= t0 && p.t <= t1).map((p) => dry(p.w));
  // the substrate sensors move in their own units: each one is scaled to the scale's dryback of that day (least squares through 0)
  const near = (t) => { let b = null; for (const p of d.pts) if (Math.abs(p.t - t) < 8 * 60000 && (!b || Math.abs(p.t - t) < Math.abs(b.t - t))) b = p; return b; }, sc = {};
  Object.keys(d.sub || {}).forEach((k) => { let xy = 0, yy = 0, n = 0; d.sub[k].pts.forEach((p) => { if (p[0] < t0 || p[0] > t1) return; const q = near(p[0]); if (!q) return; xy += dry(q.w) * p[1]; yy += p[1] * p[1]; n++; });
    sc[k] = n >= 10 && yy > 0 ? Math.max(0.05, Math.min(2, xy / yy)) : 1; });
  // lite (the monitor): our 4 EC sensors as one line (their average) – each one is still listed when hovering
  const SUBS = Object.assign({}, d.sub || {}), LY = o.lite ? { pot2: false, drain: false, ec: false } : steerLayers();   // the monitor: the pot alone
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
  if (!last) ph.push(['P0', '#94a3b8', d.L0, today ? nowT : t1, 'לפני השקיה']);
  else {
    ph.push(['P0', '#94a3b8', d.L0, d.shots[0], 'לפני השקיה']);
    const live1 = adv && adv.phase === 'P1';
    ph.push(['P1', '#3b8cff', d.shots[0], live1 ? nowT : p1end, 'מילוי']);
    if (!live1 && p3from > p1end) ph.push(['P2', '#3ddc97', p1end, adv && adv.phase === 'P2' ? nowT : p3from, 'בין השקיות']);
    if (!adv || adv.phase === 'P3') ph.push(['P3', '#9d8cff', p3from, today ? nowT : (d.nextFirst || d.N0), 'ייבוש לילה']);
  }
  const yS = H - B + 3;
  ph.forEach(([n, c, a, b, he]) => { if (!(b > a)) return; const x = X(a), w = X(b) - x; s += '<rect x="' + x.toFixed(1) + '" y="' + yS + '" width="' + Math.max(1, w).toFixed(1) + '" height="' + (SB - 3) + '" rx="3" fill="' + c + '" opacity=".85"/>' +
    (w > 22 ? '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (yS + SB - 6) + '" text-anchor="middle" style="fill:#0b1220;font-size:10px;font-weight:800">' + n + (w > 90 ? ' · ' + he : '') + '</text>' : ''); });
  // the targets: green = how dry between the day's irrigations, purple = how dry by the next morning
  const band = (a, b, va, vb, col, lab) => { a = Math.max(t0, a); b = Math.min(t1, b); if (b <= a) return; const ya = Y(va), yb = Y(vb);
    s += '<rect x="' + X(a).toFixed(1) + '" y="' + ya.toFixed(1) + '" width="' + (X(b) - X(a)).toFixed(1) + '" height="' + (yb - ya).toFixed(1) + '" fill="' + col + '" opacity=".16"/>' +
      (X(b) - X(a) > 70 ? '<text x="' + (X(a) + 4).toFixed(1) + '" y="' + (yb - 3).toFixed(1) + '" text-anchor="start" style="fill:' + col + ';font-size:10px;font-weight:700">' + lab + '</text>' : ''); };
  const p2from = d.p1 ? d.p1.to : (adv && adv.firstAt) || d.L0 + tg.first * 60000, lastAt = adv ? adv.lastAt : (last || d.L1 - tg.last * 3600000);
  band(p2from, lastAt, tg.p2[0], tg.p2[1], '#3ddc97', 'בין השקיות ' + tg.p2[0] + '–' + tg.p2[1] + '%');
  band(last && last > lastAt ? last : lastAt, today ? t1 : d.N0, p3a, p3b, '#9d8cff', 'לילה ' + tg.p3[0] + '–' + tg.p3[1] + '%');
  // notes of the room (their icon + number; the texts are listed under the chart). The icon and colour by the kind of note (app.js noteIcon)
  (typeof notesIn === 'function' ? notesIn(t0, t1, 'steer') : []).forEach((n, k) => { const ic = steerNoteIcon(n); if (n.t2) s += '<rect x="' + X(n.t).toFixed(1) + '" y="' + T + '" width="' + Math.max(1, X(n.t2) - X(n.t)).toFixed(1) + '" height="' + (H - T - B) + '" fill="' + ic.c + '" opacity=".1"/>'; const x = X(Math.max(t0, n.t)).toFixed(1); s += '<line x1="' + x + '" x2="' + x + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + ic.c + '" stroke-width="1.4" stroke-dasharray="5 3"/><text x="' + x + '" y="' + (T + 14) + '" text-anchor="middle" style="font-size:11px">' + ic.i + '<tspan style="fill:' + ic.c + ';font-size:9px;font-weight:800">' + (k + 1) + '</tspan></text>'; });
  // the axis: 0 = full
  niceTicks(Math.max(0, top), bot, 4).forEach((v) => { const y = Y(v); s += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="var(--grid,#ffffff14)"/><text x="' + (L - 4) + '" y="' + y.toFixed(1) + '" dy="3.5" text-anchor="end" style="fill:var(--muted);font-size:10px">' + v + '%</text>'; });
  s += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + Y(0).toFixed(1) + '" y2="' + Y(0).toFixed(1) + '" stroke="var(--ink,#e8eef7)" opacity=".7"/><text x="' + (L + 3) + '" y="' + (Y(0) - 3).toFixed(1) + '" style="fill:var(--ink,#e8eef7);font-size:10px;font-weight:700">מלא</text>';
  for (let t = Math.ceil(t0 / 7200000) * 7200000; t <= t1; t += (today ? 2 : 3) * 3600000) s += '<text x="' + X(t).toFixed(1) + '" y="' + (H - 2) + '" text-anchor="middle" style="fill:var(--muted);font-size:10px">' + hm(t) + '</text>';
  // the first drain of the day (Seymour's trays): a coloured line + the time at the bottom of the chart
  Object.keys(d.drain || {}).forEach((k, i) => { const t = d.drain[k]; if (t < t0 || t > t1) return; const x = X(t), col = SUB_COL[k] || '#22c3e6', y = T + 9 + i * 16;   // the first drain: a small badge at the top (ד = south, צ = north), a short tick under it
    s += '<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (y + 7) + '" y2="' + (y + 16) + '" stroke="' + col + '" stroke-width="2"/><circle cx="' + x.toFixed(1) + '" cy="' + y + '" r="7.5" fill="' + col + '"/><text x="' + x.toFixed(1) + '" y="' + (y + 3.5) + '" text-anchor="middle" style="fill:#0b1220;font-size:10px;font-weight:800">' + (k === 'S' ? 'ד' : 'צ') + '</text><title>נקז ראשון ' + (k === 'S' ? 'דרום' : 'צפון') + ' ' + hm(t) + '</title>'; });
  // the irrigations: blue drops at the top
  d.shots.concat(d.nextFirst ? [d.nextFirst] : []).forEach((t) => { if (t < t0 || t > t1) return; const x = X(t).toFixed(1); s += '<text x="' + x + '" y="' + (T - 6) + '" text-anchor="middle" style="font-size:10px">💧</text>'; });
  // the substrate sensors (thin): % below their highest reading of the day
  Object.keys(SUBS).forEach((k) => { let q = ''; SUBS[k].pts.forEach((p, i, a) => { if (p[0] < t0 || p[0] > t1) return; q += (q && p[0] - a[i - 1][0] < 30 * 60000 ? 'L' : 'M') + X(p[0]).toFixed(1) + ',' + Y(Math.min(bot, p[1] * sc[k])).toFixed(1); });
    if (q) s += '<path d="' + q + '" fill="none" stroke="' + (SUB_COL[k] || '#888') + '" stroke-width="' + (o.lite ? 1.6 : 1.4) + '" stroke-linejoin="round" opacity="' + (o.lite ? .6 : .85) + '"' + (/^ec/.test(k) ? ' stroke-dasharray="2 3"' : '') + '/>'; });
  // the second scale (its own % below its full weight of the day)
  if (d.pot2 && (!LY || LY.pot2)) { let q = ''; d.pot2.pts.forEach((p, i, a) => { if (p[0] < t0 || p[0] > t1) return; q += (q && p[0] - a[i - 1][0] < 30 * 60000 ? 'L' : 'M') + X(p[0]).toFixed(1) + ',' + Y(Math.max(top, Math.min(bot, p[1]))).toFixed(1); });
    if (q) s += '<path d="' + q + '" fill="none" stroke="var(--ink,#e8eef7)" stroke-width="1.6" stroke-dasharray="6 4" opacity=".55"/>'; }
  // the pot
  let path = ''; d.pts.forEach((p, i) => { if (p.t < t0 || p.t > t1) return; path += (path && p.t - d.pts[i - 1].t < 30 * 60000 ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(dry(p.w)).toFixed(1); });
  s += '<path d="' + path + '" fill="none" stroke="var(--ink,#e8eef7)" stroke-width="2.2" stroke-linejoin="round"/>';
  if (adv && adv.wNow != null && today) {
    const xn = X(adv.nowT), vn = dry(adv.wNow), yn = Y(vn);
    // where it goes at the measured drying speed, and the suggested times
    const proj = (until, rate) => { const te = Math.min(t1, until); if (te <= adv.nowT || rate == null) return; const ve = vn + adv.ref / fc * rate * (te - adv.nowT) / 3600000; s += '<line x1="' + xn.toFixed(1) + '" y1="' + yn.toFixed(1) + '" x2="' + X(te).toFixed(1) + '" y2="' + Y(Math.min(bot, ve)).toFixed(1) + '" stroke="var(--ink,#e8eef7)" stroke-dasharray="4 4" stroke-width="1.6" opacity=".8"/>'; };
    if (adv.phase === 'P2' && adv.nextAt) proj(adv.nextAt, adv.rd); else if (adv.phase === 'P3') proj(t1, adv.rd);
    const marks = [];
    if (adv.phase === 'P0' && adv.firstAt > adv.nowT) marks.push([adv.firstAt, '#f5b942', 'ראשונה ' + hm(adv.firstAt)]);
    if (adv.phase === 'P2' && adv.nextAt) marks.push([adv.nextAt, '#f5b942', 'הבאה ' + hm(adv.nextAt)]);
    if (adv.phase !== 'P3') marks.push([adv.lastAt, '#e879f9', 'אחרונה ' + hm(adv.lastAt)]);
    marks.forEach(([t, col, lab], mi) => { if (t < t0 || t > t1) return; const x = X(t), yb = H - B - 6 - mi * 19; s += '<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (T + 18) + '" y2="' + (yb - 11) + '" stroke="' + col + '" stroke-width="1.5" stroke-dasharray="6 3"/><rect x="' + (x - 34).toFixed(1) + '" y="' + (yb - 11) + '" width="68" height="15" rx="4" fill="' + col + '"/><text x="' + x.toFixed(1) + '" y="' + yb + '" text-anchor="middle" style="fill:#0b1220;font-size:10px;font-weight:800">' + lab + '</text>'; });
    const right = xn < W * 0.6;
    s += '<circle cx="' + xn.toFixed(1) + '" cy="' + yn.toFixed(1) + '" r="5" fill="#ff5d6c" stroke="#0b1220" stroke-width="2"/>' +
      '<text x="' + (xn + (right ? 8 : -8)).toFixed(1) + '" y="' + (yn + 16).toFixed(1) + '" text-anchor="' + (right ? 'start' : 'end') + '" style="fill:#ff5d6c;font-size:11.5px;font-weight:800;stroke:#0b1220;stroke-width:4px;paint-order:stroke">עכשיו ' + f1(Math.max(0, vn)) + '% מהמלא</text>';
  }
  s += '<line class="stx" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--ink,#e8eef7)" stroke-width="1" opacity="0" pointer-events="none"/></svg>';
  const legend = steerToggles(d, fc, LY);
  el.__st = { d, fc, L, W, Rr, t0, t1, Z, sc };
  el.__st.LY = LY;
  if (o.noChips) { el.innerHTML = s; steerHover(el); return; }
  if (!last) { el.innerHTML = s + legend + '<div class="chips" style="margin-top:6px"><span class="chip"><span>שלב</span>' + esc(d.phase || '—') + '</span><span class="chip"><span>היום</span>עוד לא היו השקיות</span></div>'; steerHover(el); steerToggleWire(el, d, adv, o); return; }
  const live = today && adv && adv.phase !== 'P3';
  el.innerHTML = s + legend + '<div class="chips" style="margin-top:6px">' +
    '<span class="chip"><span>שלב</span>' + esc(d.phase || '—') + '</span>' +
    '<span class="chip"><span>ראשונה</span>' + hm(d.shots[0]) + ' · ' + Math.round(d.first) + ' דק׳ אחרי הדלקה (יעד ' + tg.first + ')</span>' +
    ['S', 'N'].filter((k) => (d.drain || {})[k]).map((k) => '<span class="chip"><span>נקז ראשון ' + (k === 'S' ? 'דרום' : 'צפון') + '</span>' + hm(d.drain[k]) + ' · ' + Math.round((d.drain[k] - d.shots[0]) / 60000) + ' דק׳ אחרי ההשקיה הראשונה</span>').join('') +
    (d.p1 ? '<span class="chip"><span>P1</span>' + d.p1.shots + ' השקיות' + (adv && adv.phase === 'P1' ? ' עד עכשיו' : ' עד שהתמלא') + '</span>' : '') +
    '<span class="chip"><span>P2</span>' + (d.p2 && d.p2.max != null ? fmt(d.p2.max, 1) + '% (יעד ' + tg.p2[0] + '–' + tg.p2[1] + ')' : 'עוד לא') + '</span>' +
    '<span class="chip"><span>' + (live ? 'אחרונה עד עכשיו' : 'אחרונה') + '</span>' + hm(last) + (live ? '' : ' · ' + fmt(d.last, 1) + ' ש׳ לפני כיבוי (יעד ' + tg.last + ')') + '</span>' +
    '<span class="chip"><span>P3</span>' + (d.p3 ? fmt(d.p3.pct, 1) + '%' + (d.p3.ongoing ? ' עד עכשיו' : '') + ' (יעד ' + tg.p3[0] + '–' + tg.p3[1] + ')' : 'בלילה') + '</span></div>';
  steerHover(el); steerToggleWire(el, d, adv, o);
}
/* the small legend in the corner of the monitor's chart */
function steerLegend(d, SUBS) {
  const it = [['var(--ink,#e8eef7)', 'משקל 1', ''], d.pot2 ? ['var(--ink,#e8eef7)', 'משקל 2', '6 4'] : null].concat(Object.keys(SUBS).map((k) => [SUB_COL[k] || '#888', k === 'ecAvg' ? 'EC מצע שלנו (ממוצע)' : SUB_NAME[k], /^ec/.test(k) ? '2 3' : ''])).filter(Boolean);
  return '<div class="stlg">' + it.map(([c, n, da]) => '<span><svg width="18" height="6"><line x1="0" x2="18" y1="3" y2="3" stroke="' + c + '" stroke-width="' + (n === 'משקל 1' ? 3 : 2) + '"' + (da ? ' stroke-dasharray="' + da + '"' : '') + '/></svg>' + esc(n) + '</span>').join('') + '<span>💧 השקיה</span><span style="color:#3ddc97">▮ יעד יום</span><span style="color:#9d8cff">▮ יעד לילה</span></div>';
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
    const p = near(d.pts, t, (q) => q.t); if (p) out.push(row('#e8eef7', 'משקל 1', fmt(p.w) + ' g · ' + fmt(Math.max(0, (S.fc - p.w) / S.fc * 100), 1) + '%'));
    const LYh = S.LY || {};
    if (d.pot2 && LYh.pot2) { const q = near(d.pot2.pts, t, (z) => z[0]); if (q) out.push(row('#e8eef7', 'משקל 2', fmt(d.pot2.full * (1 - q[1] / 100)) + ' g · ' + fmt(Math.max(0, q[1]), 1) + '%')); }
    Object.keys(d.sub || {}).filter((k) => /^ec/.test(k) ? LYh.ec : LYh.drain).forEach((k) => { const q = near(d.sub[k].raw || [], t, (z) => z[0]); if (q) out.push(row(SUB_COL[k] || '#888', SUB_NAME[k] || k, /^ec/.test(k) ? fmt(q[1], 2) + ' mS' : fmt(q[1], 1) + '%')); });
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

/** the dryback to irrigate by – the same number on every screen: from the weight right after the last irrigation (Eldar's
    irrigations, the scale's jumps taken out), the target of the phase now, and how far below today's full weight the pot is */
function steerNow(D) {
  const A = D && D.length ? steerAdvice(D) : null, d = D && D[0]; if (!A || A.dry == null) return null;
  const tg = d.tgt, b = A.phase === 'P3' || A.phase === 'P0' ? tg.p3 : tg.p2, prev = D.find((x, i) => i && x.shots.length);
  const last = d.shots.length ? d.shots[d.shots.length - 1] : prev ? prev.shots[prev.shots.length - 1] : null;
  return { A, dry: A.dry, full: d.fc ? Math.max(0, (d.fc - A.wNow) / d.fc * 100) : null, phase: A.phase, band: b, last,
    cls: A.dry > b[1] + 3 ? 'bad' : A.dry > b[1] ? 'warn' : 'good', steps: (d.steps || []).filter((x) => !x.water).length };
}

/* the layers of the room page's chart: the pot always; the second scale, the drain sensors and our EC substrate sensors on demand */
function steerLayers() { return Object.assign({ pot2: false, drain: false, ec: false }, store.get('stLayers') || {}); }
function steerToggles(d, fc, LY) {
  const keys = Object.keys(d.sub || {}), has = { pot2: !!d.pot2, drain: keys.some((k) => !/^ec/.test(k)), ec: keys.some((k) => /^ec/.test(k)) };
  const col = (g) => { const k = keys.find((x) => (g === 'ec') === /^ec/.test(x)); return k ? SUB_COL[k] || '#888' : '#888'; };
  const T = [['pot2', 'משקל 2', 'var(--ink,#e8eef7)'], ['drain', 'חיישני נקז', col('drain')], ['ec', 'חיישני EC מצע', col('ec')]].filter((x) => has[x[0]]);
  const btn = 'font:inherit;font-size:12.5px;font-weight:700;border-radius:99px;padding:4px 11px;cursor:pointer;';
  return '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px">' +
    '<span style="font-size:12.5px;font-weight:700">━ הקו הלבן = ייבוש מאז מלא (0% = ' + fmt(fc) + ' g)</span>' +
    T.map(([k, n, c]) => { const on = LY && LY[k]; return '<button data-ly="' + k + '" style="' + btn + 'border:1px solid ' + (on ? c : 'var(--line)') + ';background:' + (on ? 'var(--card2)' : 'transparent') + ';color:' + (on ? 'var(--ink)' : 'var(--muted)') + '">' + (on ? '✓ ' : '+ ') + n + '</button>'; }).join('') +
    '</div><div class="muted small" style="margin-top:3px">💧 השקיה · <b style="color:#d89a5b">ד</b> / <b style="color:#22c3e6">צ</b> = הנקז הראשון בדרום / בצפון · ירוק = יעד ייבוש בין השקיות · סגול = יעד ייבוש בלילה · הנקודה האדומה = עכשיו</div>';
}
function steerToggleWire(el, d, adv, o) {
  el.querySelectorAll('[data-ly]').forEach((b) => { b.onclick = () => { const L = steerLayers(); L[b.dataset.ly] = !L[b.dataset.ly]; store.set('stLayers', L); steerChart(el, d, adv, o); }; });
}
