/* crop steering, shared by the room page and the monitor screen. The host page defines R (R.grow = the grow data) and IRR (progs, lights, steer targets). */
/* ---------- crop steering: every irrigation day split into its phases, from the scale and Eldar's irrigations ----------
   P0 = lights on → the first irrigation (the morning dryback goes on) · P1 = the first irrigations until the pot is full again
   (the weight stops rising after a shot) · P2 = the rest of the day's irrigations, the dryback between them · P3 = the last irrigation
   → the first one next day (the night dryback). Every % is of the full weight of that day (field capacity = the highest weight after a shot).
   The targets per stage (generative = bigger dryback, earlier last shot; vegetative = smaller) can be changed below the chart. */
const STEER_DEF = {
  root: { p2: [2, 4], p3: [5, 8], first: 60, last: 1 },
  grow: { p2: [3, 5], p3: [8, 12], first: 60, last: 2 },
  veg: { p2: [4, 8], p3: [12, 18], first: 75, last: 3.5 },         // first weeks of flowering (stretch): generative
  stretch: { p2: [4, 8], p3: [12, 18], first: 75, last: 3.5 },
  bulking: { p2: [2, 4], p3: [8, 12], first: 45, last: 1.75 },     // building the flowers: vegetative
  ripening: { p2: [4, 8], p3: [15, 20], first: 75, last: 3.5 },
  flush: { p2: [4, 8], p3: [15, 20], first: 75, last: 3.5 },
};
const STEER_NAME = { root: 'השרשה', grow: 'צימוח' };
const lightsOf = () => Object.assign({ on: '06:00', off: '18:00' }, IRR.lights || {});
const hm2min = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : 0; };
function steerTarget(id) { return Object.assign({}, STEER_DEF[id] || STEER_DEF.grow, (IRR.steer || {})[id] || {}); }
/** the days (newest first): {L0, L1, shots, p1, fc, p2, p3, low, first, last, tgt, phase, ongoing} */
function steerDays(events, points, nDays) {
  const dev = ((R.grow && R.grow.cycle) || {}).scale || 'M5-grow', c = (R.grow && R.grow.cycle) || store.get('cycle') || {};
  const mine = (points || []).filter((p) => p.device === dev), C = typeof tempComp === 'function' ? tempComp(mine, c).points : mine;
  const P = C.filter((p) => p.w != null && isFinite(+p.w) && +p.w > 300).map((p) => ({ t: Date.parse(p.at), w: +p.w })).sort((a, b) => a.t - b.t);   // 0 = the scale was zeroed / lifted
  const S = (events || []).filter((e) => IRR.progs.includes(+e.prog) && e.water > 0).map((e) => Date.parse(e.at)).sort((a, b) => a - b);
  const Lt = lightsOf(), on = hm2min(Lt.on), off = hm2min(Lt.off), out = [];
  const wIn = (a, b) => P.filter((p) => p.t >= a && p.t <= b), mx = (L) => L.length ? Math.max(...L.map((p) => p.w)) : null, mn = (L) => L.length ? Math.min(...L.map((p) => p.w)) : null;
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  for (let k = 0; k < nDays; k++) {
    const day = d0.getTime() - k * DAY, L0 = day + on * 60000, L1 = day + off * 60000 + (off <= on ? DAY : 0), N0 = L0 + DAY;
    const shots = S.filter((t) => t >= L0 - 2 * 3600000 && t < N0 - 2 * 3600000);
    const ph = (phaseOf(c, L0 + 6 * 3600000) || {}).ph || null, pid = ph ? ph.id : 'grow';
    const D = { L0, L1, N0, shots, phase: ph ? ph.name : '', pid, tgt: steerTarget(pid), pts: wIn(L0 - 3600000, Math.min(N0 + 3600000, Date.now())) };
    if (!shots.length || L0 > Date.now()) { out.push(D); continue; }
    // the weight after each shot (until the next one, 40 min at most) and just before it
    const peak = shots.map((t, i) => mx(wIn(t - 2 * 60000, Math.min(t + 40 * 60000, (shots[i + 1] || Infinity) - 60000)))), pre = shots.map((t) => mn(wIn(t - 20 * 60000, t + 2 * 60000)));
    // full weight = the middle of the 3 highest weights after a shot (one odd reading does not move it);
    // P1 ends at the first shot after which the pot is (almost) full again – 98% of that
    const pk = peak.filter((v) => v != null).sort((x, y) => y - x); if (!pk.length) { out.push(D); continue; }
    const fc = pk[Math.min(1, pk.length - 1)] != null && pk.length >= 3 ? pk[1] : pk[0];
    let k1 = peak.findIndex((v) => v != null && v >= fc * 0.98); if (k1 < 0) k1 = shots.length - 1;
    D.fc = fc; D.p1 = { shots: k1 + 1, from: shots[0], to: shots[k1] };
    const dr = []; for (let i = k1 + 1; i < shots.length; i++) if (pre[i] != null && peak[i - 1] != null) dr.push(Math.max(0, (peak[i - 1] - pre[i]) / peak[i - 1] * 100));
    D.p2 = dr.length ? { max: Math.max(...dr), avg: dr.reduce((a, b) => a + b, 0) / dr.length, shots: shots.length - k1 - 1 } : { max: null, avg: null, shots: shots.length - k1 - 1 };
    // the night: from the last shot to the first one next morning (or to now)
    const last = shots[shots.length - 1], nextFirst = S.find((t) => t >= N0 - 2 * 3600000 && t < N0 + 12 * 3600000);
    // the end of the night: just before the first irrigation; while it has not come – the readings of the last 15 min, but not in the first 45 min
    // after the lights go on (the temperature jumps then and moves the scale): then the last 30 min before the lights went on
    const md = (L) => { const v = L.map((p) => p.w).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
    const nowT = Date.now(), inJump = nowT > N0 && nowT < N0 + 45 * 60000;
    const end = nextFirst ? mn(wIn(nextFirst - 20 * 60000, nextFirst + 2 * 60000)) : inJump ? md(wIn(N0 - 30 * 60000, N0)) : md(wIn(nowT - 16 * 60000, nowT));
    const ref = peak[peak.length - 1] || fc; D.lastPeak = ref;
    D.p3 = end != null && nowT > last + 40 * 60000 ? { pct: Math.max(0, (ref - end) / ref * 100), ongoing: !nextFirst, end } : null;
    D.first = (shots[0] - L0) / 60000; D.last = (L1 - last) / 3600000; D.nextFirst = nextFirst || null;
    // drying speed (% of full an hour): with the lights on between P2 irrigations, and in the dark
    const rd = []; for (let i = k1; i < shots.length - 1; i++) { const h = (shots[i + 1] - shots[i]) / 3600000; if (peak[i] != null && pre[i + 1] != null && h > 0.75) rd.push(Math.max(0, (peak[i] - pre[i + 1]) / peak[i] * 100 / h)); }
    D.rateDay = rd.length ? rd.sort((a, b) => a - b)[Math.floor(rd.length / 2)] : null;
    const wa = mn(wIn(Math.max(L1, last + 40 * 60000) - 10 * 60000, Math.max(L1, last + 40 * 60000) + 10 * 60000)), wb = mn(wIn(N0 - 10 * 60000, N0 + 5 * 60000)), dh = (N0 - Math.max(L1, last + 40 * 60000)) / 3600000;
    D.rateNight = wa != null && wb != null && dh > 2 ? Math.max(0, (wa - wb) / ref * 100 / dh) : null;
    // a jump of the scale (zeroed, the pot lifted) in the day makes the numbers of that day unreliable
    // (a gap in the readings – the scale showed 0 – and after it the weight moved more than an irrigation can move it)
    D.jump = P.some((p, i) => i && p.t > L0 && p.t < N0 && p.t - P[i - 1].t > 40 * 60000 && Math.abs(p.w - P[i - 1].w) > Math.max(120, ref * 0.05));
    D.low = mn(wIn(L0, Math.min(N0, Date.now())));
    out.push(D);
  }
  return out;
}
/** what to do now (today): where the pot is, the drying speed, and the irrigation times that would bring it to the targets */
const med = (a) => { a = a.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
function steerAdvice(D) {
  const d = D[0], t = d.tgt, now = Date.now(), pts = d.pts && d.pts.length ? d.pts : null, prevFc = (D.find((x) => x.fc) || {}).fc;
  const fc = d.fc || prevFc; if (!fc) return null;
  const rd = med(D.slice(0, 5).filter((x) => !x.jump).map((x) => x.rateDay)) || 0.8, rn = med(D.slice(1, 6).filter((x) => !x.jump).map((x) => x.rateNight)) || 0.35;
  // where the pot is now: against the weight right after the last irrigation (today's, or yesterday's last one)
  const yd = D.find((x, i) => i > 0 && x.lastPeak), ref = d.shots.length ? (d.lastPeak || fc) : (yd ? yd.lastPeak : fc);
  const inJump = now > d.L0 && now < d.L0 + 45 * 60000, md = (L) => { const v = L.map((p) => p.w).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const lastPt = pts ? pts[pts.length - 1] : null, wNow = pts ? (inJump && !d.shots.length ? md(pts.filter((p) => p.t >= d.L0 - 30 * 60000 && p.t < d.L0)) : md(pts.filter((p) => p.t > now - 16 * 60000))) || (lastPt && lastPt.w) : null;
  const A = { fc, ref, rd, rn, now, wNow, nowT: lastPt ? lastPt.t : now, dry: wNow != null ? Math.max(0, (ref - wNow) / ref * 100) : null, tips: [], inJump };
  const p2mid = (t.p2[0] + t.p2[1]) / 2, p3mid = (t.p3[0] + t.p3[1]) / 2, darkH = (d.N0 - d.L1) / 3600000, firstH = t.first / 60;
  A.interval = Math.round(p2mid / rd * 60);                                             // minutes between P2 irrigations for the P2 target
  const hOff = Math.max(0, Math.min(8, (p3mid - rn * darkH - rd * firstH) / rd));         // hours before lights off for the P3 target
  A.lastAt = d.L1 - hOff * 3600000; A.hOff = hOff; A.firstAt = d.L0 + t.first * 60000;
  A.nextFirstAt = d.N0 + t.first * 60000;
  A.p3proj = rd * hOff + rn * darkH + rd * firstH;
  const sh = d.shots, lastShot = sh.length ? sh[sh.length - 1] : null;
  if (now < d.L0) A.phase = 'P3';
  else if (!sh.length) A.phase = now < d.L1 ? 'P0' : 'P3';
  else if (d.p1 && now - d.p1.to < 30 * 60000 && (d.lastPeak || 0) < fc * 0.98) A.phase = 'P1';
  else if (now < A.lastAt + 30 * 60000 && now < d.L1) A.phase = 'P2'; else A.phase = 'P3';
  // the next irrigation: when the pot will have dried the P2 target since the last one (at today's drying speed)
  if (A.phase === 'P2' && lastShot && wNow != null) {
    const dryNow = A.dry || 0, left = Math.max(0, p2mid - dryNow);
    A.nextAt = Math.min(A.lastAt, now + left / rd * 3600000);
    A.tips.push((left > 0 ? 'השקיה הבאה בערך ב-<b>' + hm(A.nextAt) + '</b>' : 'הגיע זמן להשקות – הייבוש כבר ' + fmt(dryNow, 1) + '%') + ' · ריווח ב-P2: כל <b>' + A.interval + ' דק׳</b> (לייבוש ' + fmt(p2mid, 1) + '% בקצב ' + fmt(rd, 2) + '%/ש׳)');
  }
  if (A.phase === 'P0') A.tips.push(now < A.firstAt ? 'השקיה ראשונה: <b>' + hm(A.firstAt) + '</b> (' + t.first + ' דק׳ אחרי הדלקה) · ואז השקיות P1 כל 15–20 דק׳ עד שהמשקל מפסיק לעלות'
    : 'ההשקיה הראשונה תוכננה ל-' + hm(A.firstAt) + ' – <b>עוד לא הגיעה בנתונים מאלדר</b>. MyField מוריד את הנתונים מהבקר באיחור של עד כחצי שעה; אם עד ' + hm(A.firstAt + 40 * 60000) + ' לא תופיע – לבדוק בבקר שתוכנית 15 רצה');
  if (inJump) A.tips.push('<span class="muted">בשעה הראשונה אחרי הדלקת האורות הטמפרטורה קופצת והמשקל זז איתה – "עכשיו" מחושב מהמשקל של חצי השעה לפני ההדלקה</span>');
  if (A.phase === 'P1') A.tips.push('P1 – להמשיך כל 15–20 דק׳ עד שהמשקל מגיע ל-' + fmt(fc) + ' g (עכשיו ' + fmt(wNow) + ')');
  A.tips.push('השקיה אחרונה: לפי היעד של השלב <b>' + hm(d.L1 - t.last * 3600000) + '</b> (' + t.last + ' ש׳ לפני כיבוי) · לפי קצב הייבוש שנמדד <b>' + hm(A.lastAt) + '</b> – כדי שהלילה יגיע ל-' + fmt(p3mid, 1) + '% (קצב לילה ' + fmt(rn, 2) + '%/ש׳, יום ' + fmt(rd, 2) + '%/ש׳)' + (lastShot && lastShot > A.lastAt + 20 * 60000 ? ' · <span style="color:var(--amber)">היום כבר הושקה ב-' + hm(lastShot) + ' – מאוחר יותר</span>' : ''));
  if (A.phase === 'P3') A.tips.push('P3 – בלי השקיות עד מחר ב-<b>' + hm(now < d.L0 ? A.firstAt : A.nextFirstAt) + '</b> · צפוי ייבוש לילה ~' + fmt(Math.min(40, (d.p3 ? d.p3.pct : A.dry || 0) + rn * Math.max(0, (d.N0 - Math.max(now, d.L1)) / 3600000)), 1) + '%');
  const jd = D.slice(0, 3).find((x) => x.jump); if (jd) A.tips.push('<span style="color:var(--amber)">ב-' + dm(jd.L0) + ' המשקל קפץ באמצע היום (הראה 0 או הוזז) – המספרים של אותו יום פחות אמינים</span>');
  const pr = D.find((x) => x.p3 && !x.p3.ongoing);
  if (pr) { const p3 = pr.p3.pct; if (p3 < t.p3[0]) A.tips.push('הלילה האחרון ' + fmt(p3, 1) + '% – מתחת ליעד: להקדים את ההשקיה האחרונה או להוריד פתיחה בסוף היום'); else if (p3 > t.p3[1]) A.tips.push('הלילה האחרון ' + fmt(p3, 1) + '% – מעל היעד: לאחר את ההשקיה האחרונה או להגדיל אותה'); }
  return A;
}
function steerChart(el, d, adv, o) {
  o = o || {}; const Z = o.zoom || 1;   // zoom > 1 = everything (text too) bigger, for a screen read from afar
  const fcv = d.fc || (adv && adv.fc);
  if (!d.pts || d.pts.length < 3 || !fcv) { el.innerHTML = '<p class="muted small" style="padding:20px 0;text-align:center">אין מספיק נתוני משקל ליום הזה</p>'; return; }
  d = Object.assign({}, d, { fc: fcv });
  const W = (el.clientWidth || 360) / Z, H = (o.h || 250) / Z, L = 42, Rr = 10, T = 18, B = 20, t0 = d.L0 - 3600000, t1 = Math.max(d.N0 + 3600000, t0 + 6 * 3600000);
  const X = (t) => L + (t - t0) / (t1 - t0) * (W - L - Rr), tg = d.tgt;
  const lo = Math.min(...d.pts.map((p) => p.w), (d.lastPeak || d.fc) * (1 - tg.p3[1] / 100)) - 10, hi = Math.max(...d.pts.map((p) => p.w), d.fc) + 10, Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + Math.round(H * Z) + '" style="direction:ltr;display:block;width:100%">';
  const zone = (a, b, col, lab) => { a = Math.max(t0, a); b = Math.min(t1, b); if (b <= a) return; s += '<rect x="' + X(a).toFixed(1) + '" y="' + T + '" width="' + (X(b) - X(a)).toFixed(1) + '" height="' + (H - T - B) + '" fill="' + col + '" opacity=".13"/><text x="' + ((X(a) + X(b)) / 2).toFixed(1) + '" y="' + (T - 5) + '" text-anchor="middle" style="fill:' + col + ';font-weight:800;font-size:11px">' + lab + '</text>'; };
  const last = d.shots.length ? d.shots[d.shots.length - 1] : null;
  if (!last) zone(d.L0, Math.min(d.N0, Date.now()), '#94a3b8', 'P0'); else zone(d.L0, d.shots[0], '#94a3b8', 'P0');
  if (last) { if (d.p1) zone(d.p1.from, d.p1.to + 20 * 60000, '#3b8cff', 'P1'); if (d.p1) zone(d.p1.to + 20 * 60000, last + 20 * 60000, '#3ddc97', 'P2'); zone(last + 20 * 60000, d.nextFirst || Math.min(d.N0, Date.now()), '#9d8cff', 'P3');
  }
  const off = d.L1; if (off > t0 && off < t1) s += '<rect x="' + X(off).toFixed(1) + '" y="' + (H - B - 4) + '" width="' + (X(Math.min(t1, d.N0)) - X(off)).toFixed(1) + '" height="4" fill="#0006"/>';
  // the full weight and the targets: P2 = the lowest allowed between the day's irrigations, P3 = the band for the morning
  const hl = (v, col, lab, dash) => { const y = Y(v).toFixed(1); s += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + y + '" y2="' + y + '" stroke="' + col + '" stroke-dasharray="' + (dash || '') + '" opacity=".8"/><text x="' + (L + 3) + '" y="' + (+y - 3) + '" style="fill:' + col + ';font-size:10px">' + lab + '</text>'; };
  hl(d.fc, 'var(--ink)', 'מלא ' + fmt(d.fc) + ' g', '');
  hl(d.fc * (1 - tg.p2[1] / 100), '#3ddc97', 'P2 עד ' + tg.p2[1] + '%', '5 4');
  const p3ref = d.lastPeak || d.fc, y3a = Y(p3ref * (1 - tg.p3[0] / 100)), y3b = Y(p3ref * (1 - tg.p3[1] / 100)), xs = X(Math.max(t0, last || (adv && adv.lastAt) || d.L1));
  s += '<rect x="' + xs.toFixed(1) + '" y="' + y3a.toFixed(1) + '" width="' + (W - Rr - xs).toFixed(1) + '" height="' + (y3b - y3a).toFixed(1) + '" fill="#9d8cff" opacity=".22"/><text x="' + (W - Rr - 3) + '" y="' + (y3b + 11).toFixed(1) + '" text-anchor="end" style="fill:#9d8cff;font-size:10px">יעד P3 ' + tg.p3[0] + '–' + tg.p3[1] + '%</text>';
  niceTicks(lo, hi, 4).forEach((v) => { const y = Y(v); if (y < T || y > H - B) return; s += '<text x="' + (L - 4) + '" y="' + y.toFixed(1) + '" dy="3.5" text-anchor="end" style="fill:var(--muted);font-size:10px">' + fmt(v) + '</text>'; });
  for (let t = d.L0; t <= t1; t += 3 * 3600000) s += '<text x="' + X(t).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle" style="fill:var(--muted);font-size:10px">' + hm(t) + '</text>';
  let path = ''; d.pts.forEach((p, i) => { path += (i && p.t - d.pts[i - 1].t < 30 * 60000 ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(p.w).toFixed(1); });
  s += '<path d="' + path + '" fill="none" stroke="' + COL.w + '" stroke-width="2" stroke-linejoin="round"/>';
  d.shots.concat(d.nextFirst ? [d.nextFirst] : []).forEach((t) => { if (t < t0 || t > t1) return; s += '<line x1="' + X(t).toFixed(1) + '" x2="' + X(t).toFixed(1) + '" y1="' + (H - B) + '" y2="' + (H - B - 8) + '" stroke="' + COL.irr + '" stroke-width="2"/>'; });
  if (adv && adv.wNow != null) {
    // now: where the pot is; the dashed line = where it goes at today's drying speed; the marks = the suggested irrigation times
    const xn = X(adv.nowT), yn = Y(adv.wNow);
    const proj = (until, rate) => { const te = Math.min(t1, until); if (te <= adv.nowT) return; const we = adv.wNow - adv.ref * rate / 100 * (te - adv.nowT) / 3600000; s += '<line x1="' + xn.toFixed(1) + '" y1="' + yn.toFixed(1) + '" x2="' + X(te).toFixed(1) + '" y2="' + Y(Math.max(lo, we)).toFixed(1) + '" stroke="' + COL.w + '" stroke-dasharray="4 4" stroke-width="1.6" opacity=".9"/>'; };
    if (adv.phase === 'P2' && adv.nextAt) proj(adv.nextAt, adv.rd); else if (adv.phase === 'P3') proj(Math.min(d.L1, d.N0), adv.rd), proj(d.N0, adv.rn); else if (adv.phase === 'P0') proj(adv.firstAt, adv.rd);
    const mark = (t, col, lab, row) => { if (!t || t < t0 || t > t1) return; const x = X(t).toFixed(1); s += '<line x1="' + x + '" x2="' + x + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + col + '" stroke-width="1.6" stroke-dasharray="6 3"/><text x="' + (+x + 3) + '" y="' + (T + 12 + row * 12) + '" style="fill:' + col + ';font-size:10.5px;font-weight:700">' + lab + '</text>'; };
    if (adv.phase === 'P0') mark(adv.firstAt, '#f5b942', 'ראשונה ' + hm(adv.firstAt), 0);
    if (adv.nextAt && adv.phase === 'P2') mark(adv.nextAt, '#f5b942', 'הבאה ~' + hm(adv.nextAt), 0);
    mark(adv.lastAt, '#e879f9', 'אחרונה ~' + hm(adv.lastAt), 1);
    s += '<line x1="' + xn.toFixed(1) + '" x2="' + xn.toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#ff5d6c" stroke-width="1.5"/><circle cx="' + xn.toFixed(1) + '" cy="' + yn.toFixed(1) + '" r="5" fill="#ff5d6c" stroke="var(--card)" stroke-width="2"/>' +
      '<text x="' + (xn - 6).toFixed(1) + '" y="' + (yn - 9).toFixed(1) + '" text-anchor="end" style="fill:#ff5d6c;font-size:11px;font-weight:800">עכשיו ' + fmt(adv.dry, 1) + '%</text>';
  }
  s += '</svg>';
  const t = d.tgt;
  if (o.noChips) { el.innerHTML = s; return; }
  if (!last) { el.innerHTML = s + '<div class="chips" style="margin-top:6px"><span class="chip"><span>שלב</span>' + esc(d.phase || '—') + '</span><span class="chip"><span>היום</span>עוד לא היו השקיות</span></div>'; return; }
  el.innerHTML = s + '<div class="chips" style="margin-top:6px">' +
    '<span class="chip"><span>שלב</span>' + esc(d.phase || '—') + '</span>' +
    '<span class="chip"><span>ראשונה</span>' + hm(d.shots[0]) + ' · ' + Math.round(d.first) + ' דק׳ (יעד ' + t.first + ')</span>' +
    (d.p1 ? '<span class="chip"><span>P1</span>' + d.p1.shots + ' השקיות עד רוויה</span>' : '') +
    '<span class="chip"><span>P2</span>' + (d.p2 && d.p2.max != null ? fmt(d.p2.max, 1) + '% (יעד ' + t.p2[0] + '–' + t.p2[1] + ')' : '—') + '</span>' +
    '<span class="chip"><span>אחרונה</span>' + hm(last) + ' · ' + fmt(d.last, 1) + ' ש׳ לפני כיבוי (יעד ' + t.last + ')</span>' +
    '<span class="chip"><span>P3</span>' + (d.p3 ? fmt(d.p3.pct, 1) + '%' + (d.p3.ongoing ? ' עד עכשיו' : '') + ' (יעד ' + t.p3[0] + '–' + t.p3[1] + ')' : '—') + '</span></div>';
}
