/* BCI – shared code of the dashboard (index.html) and the grow-room app (grow.html).
   Reads the Tray app server (Google Apps Script). Each answer is also kept in this phone, so the page shows the last numbers at once
   and refreshes them in the background. */
const API = 'https://script.google.com/macros/s/AKfycbyOsuvirg1KZs6F2uKJ0KAy2tVHMiu-_iAiulwBLsbynybTMmjjiyhK_IptGJjPOESR/exec';
const DAY = 86400000;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k) { try { return JSON.parse(localStorage.getItem('bci.' + k)); } catch (e) { return null; } }, 
  /** true = kept. When the browser's memory is full the big copies that come again from the server make room (never a draft or a setting) */
  set(k, v) { const put = () => { try { localStorage.setItem('bci.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } }; if (put()) return true; if (SPARE.includes(k)) return false;
    return SPARE.some((x) => { try { if (localStorage.getItem('bci.' + x) == null) return false; localStorage.removeItem('bci.' + x); } catch (e) { return false; } return put(); }); } };
const SPARE = ['mplants', 'monSnap', 'monPhotos', 'growphotos', 'grow7', 'grow3', 'grow', 'leaf', 'giCache'];

async function api(query) {
  let txt = '';
  for (let a = 0; a < 3; a++) {
    try { txt = await (await fetch(API + '?' + query + '&t=' + Date.now(), { redirect: 'follow' })).text(); if (txt.trim().startsWith('{')) break; } catch (e) { if (a === 2) throw new Error('אין חיבור לשרת'); }
  }
  let j; try { j = JSON.parse(txt); } catch (e) { throw new Error('השרת החזיר שגיאה – נסה שוב'); }
  if (!j.ok) throw new Error(j.error || 'הבקשה נכשלה');
  return j;
}
async function apiPost(body) {
  const txt = await (await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })).text();
  const j = JSON.parse(txt); if (!j.ok) throw new Error(j.error || 'הבקשה נכשלה'); return j;
}
/** shows the kept answer at once (if any), then asks the server and shows the new one */
async function cached(key, query, show, onErr) {
  const old = store.get(key);
  if (old) show(old, true);
  try { const j = await api(query); store.set(key, j); show(j, false); return j; }
  catch (e) { if (onErr) onErr(e, !!old); }
}

/* ---------- numbers ---------- */
const fmt = (v, d) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 });
const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dm = (t) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' }).replace('/', '.');
const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const APP_LANG = (() => { try { return JSON.parse(localStorage.getItem('bci.lang')) || 'he'; } catch (e) { return 'he'; } })();
function ago(t) { const m = Math.round((Date.now() - t) / 60000); if (APP_LANG === 'en') return m < 1 ? 'now' : m < 60 ? m + ' min ago' : m < 48 * 60 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago';
  return m < 1 ? 'עכשיו' : m < 60 ? 'לפני ' + m + ' דק׳' : m < 48 * 60 ? 'לפני ' + Math.round(m / 60) + ' שע׳' : 'לפני ' + Math.round(m / 1440) + ' ימים'; }
function cycleDay(cycle, t) { if (!cycle || !cycle.start) return null; const s = new Date(cycle.start + 'T00:00:00').getTime(); return Math.floor((new Date(dayKey(t) + 'T00:00:00').getTime() - s) / DAY) + 1; }
const vpdOf = (t, h) => 0.6108 * Math.exp(17.27 * t / (t + 237.3)) * (1 - h / 100);
/** VPD band: below 0.8 too humid, 0.8–1.5 good (veg + flower), above 1.6 too dry */
function vpdState(v) { return v == null ? '' : v < 0.6 || v > 1.8 ? 'bad' : v < 0.8 || v > 1.5 ? 'warn' : 'good'; }

/* ---------- plant weight: irrigations, full weight, dryback (same rules as the admin page) ---------- */
function analyseWeight(points, cycle) {
  const all = points.map((p) => ({ t: new Date(p.at).getTime(), w: p.w == null ? NaN : Number(p.w) })).filter((p) => isFinite(p.t) && isFinite(p.w)).sort((a, b) => a.t - b.t);
  const sw = all.map((p) => p.w).sort((a, b) => a - b), q = (f) => sw.length ? sw[Math.min(sw.length - 1, Math.floor(f * sw.length))] : 0;
  const med = q(0.5), iqr = Math.max(q(0.75) - q(0.25), Math.abs(med) * 0.15, 50), lo0 = q(0.25) - 3 * iqr, hi0 = q(0.75) + 3 * iqr;
  let pts = all.filter((p) => p.w >= lo0 && p.w <= hi0);
  pts = pts.filter((p, i) => { if (!i || i === pts.length - 1) return true; const a = p.w - pts[i - 1].w, b = p.w - pts[i + 1].w, lim = Math.max(30, p.w * 0.015); return !(a * b > 0 && Math.abs(a) > lim && Math.abs(b) > lim && Math.abs(pts[i + 1].w - pts[i - 1].w) < lim && pts[i + 1].t - pts[i - 1].t < 20 * 60000); });
  const ev = [];
  // the hour after the lights go on or off: the temperature jumps and the load cell moves with it – a rise then is not an irrigation
  const Lc = Object.assign({ on: '06:00', off: '18:00' }, (store.get('irrcfg') || {}).lights || {}), mm = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s)); return m ? +m[1] * 60 + +m[2] : null; };
  const sw2 = [mm(Lc.on), mm(Lc.off)].filter((v) => v != null), lightJump = (t) => { const d = new Date(t), m = d.getHours() * 60 + d.getMinutes(); return sw2.some((x) => { const dm2 = (m - x + 1440) % 1440; return dm2 < 60 || dm2 > 1430; }); };
  for (let i = 1; i < pts.length; i++) {
    let lo = pts[i - 1]; for (let k = i - 1; k >= 0 && pts[i].t - pts[k].t <= 30 * 60000; k--) if (pts[k].w < lo.w) lo = pts[k];
    if (pts[i].w - lo.w > Math.max(40, lo.w * 0.01) && !lightJump(lo.t)) {
      const last = ev[ev.length - 1];
      if (last && pts[i].t - last.peakT < 45 * 60000) { if (pts[i].w > last.peak) { last.peak = pts[i].w; last.peakT = pts[i].t; } }
      else ev.push({ t: lo.t, before: lo.w, peak: pts[i].w, peakT: pts[i].t });
    }
  }
  ev.forEach((e) => { const af = pts.filter((p) => p.t >= e.peakT + 30 * 60000 && p.t <= e.peakT + 60 * 60000).map((p) => p.w).sort((a, b) => a - b); e.full = af.length ? af[Math.floor(af.length / 2)] : e.peak; e.added = e.peak - e.before; });
  const manual = cycle && +cycle.fullW > 0 ? +cycle.fullW : null;
  // "full" = the weight after the last irrigation, or the highest weight since then if the pot kept taking water (several pulses, water
  // spreading in the substrate) – so the dryback never goes below 0. The number typed in the settings only until the first irrigation is seen.
  let k = 0, f = null, since = -Infinity, runMax = -Infinity;
  pts.forEach((p) => { runMax = Math.max(runMax, p.w); while (k < ev.length && ev[k].peakT + 30 * 60000 <= p.t) { f = ev[k].full; since = -Infinity; k++; }
    if (f != null) since = Math.max(since, p.w);
    p.full = f != null ? Math.max(f, since) : (manual || runMax); p.db = p.full ? (p.full - p.w) / p.full * 100 : null; });
  return { pts, ev, dropped: all.length - pts.length };
}
function slopeGH(pts) { if (pts.length < 3) return null; const n = pts.length, mt = pts.reduce((a, p) => a + p.t, 0) / n, mw = pts.reduce((a, p) => a + p.w, 0) / n; let nu = 0, de = 0; pts.forEach((p) => { nu += (p.t - mt) * (p.w - mw); de += (p.t - mt) ** 2; }); return de ? nu / de * 3600000 : null; }
function quietPts(A, from, to) { return A.pts.filter((p) => p.t >= from && p.t <= to && !A.ev.some((e) => p.t >= e.t - 10 * 60000 && p.t <= e.peakT + 60 * 60000)); }
/* ---------- the load cell drifts with temperature ----------
   A big cell (100 kg) under a 2 kg pot moves tens of grams per °C. The drift is learned from the readings themselves:
   30-minute steps away from irrigation, weight change against temperature change (with a constant for the normal drying).
   Lights on/off make the fastest temperature changes, and the plants dry faster when it is warm, so the learned value is
   if anything a little too small (it never over-corrects). Settings: SET.fert.tcomp = 'auto' (default) | 'off' | g/°C. */
const TC_REF = 24;                                         // the corrected weight = the weight the scale would show at 24 °C
function tempLearn(rows, cycle) {
  const A = analyseWeight(rows.map((r) => r.p), cycle), bad = (t) => A.ev.some((e) => t >= e.t - 20 * 60000 && t <= e.peakT + 90 * 60000);
  const R = rows.filter((r) => isFinite(r.w) && isFinite(r.T) && !bad(r.t)), pr = [];
  for (let i = 0, j = 0; i < R.length; i++) {
    while (j < R.length && R[j].t - R[i].t < 25 * 60000) j++;
    if (j < R.length && R[j].t - R[i].t <= 35 * 60000) { const dw = R[j].w - R[i].w, dT = R[j].T - R[i].T; if (Math.abs(dw) < 150 + 80 * Math.abs(dT)) pr.push([dT, dw]); }
  }
  const fit = (P) => { const n = P.length; if (n < 20) return null; const mx = P.reduce((a, q) => a + q[0], 0) / n, my = P.reduce((a, q) => a + q[1], 0) / n; let sxy = 0, sxx = 0; P.forEach((q) => { sxy += (q[0] - mx) * (q[1] - my); sxx += (q[0] - mx) ** 2; }); return sxx > 0 ? { k: sxy / sxx, b: my - sxy / sxx * mx, sxx } : null; };
  let f = fit(pr); if (!f) return { k: 0, n: pr.length, why: 'מעט מדי נתונים' };
  const res = pr.map((q) => Math.abs(q[1] - f.b - f.k * q[0])).sort((a, b) => a - b), mad = res[Math.floor(res.length / 2)] || 1;
  const f2 = fit(pr.filter((q) => Math.abs(q[1] - f.b - f.k * q[0]) <= Math.max(15, 4 * mad))); if (f2) f = f2;
  const big = pr.filter((q) => Math.abs(q[0]) >= 1).length;               // the temperature must actually change a few times
  if (big < 4 || f.sxx < 10) return { k: 0, n: pr.length, why: 'הטמפרטורה כמעט לא השתנתה' };
  const k = Math.max(0, Math.min(150, f.k));
  return { k: k < 3 ? 0 : Math.round(k * 10) / 10, n: pr.length, why: k < 3 ? 'אין סטייה משמעותית' : '' };
}
function tempComp(points, cycle) {
  const set = (SET.fert && SET.fert.tcomp != null) ? SET.fert.tcomp : 'auto';
  const rows = points.map((p) => ({ p, t: Date.parse(p.at), w: p.w == null || p.w === '' ? NaN : +p.w, T: p.t == null || p.t === '' ? NaN : +p.t })).filter((r) => isFinite(r.t)).sort((a, b) => a.t - b.t);
  // a weight row without its own temperature takes the nearest one (up to 30 min away)
  const withT = rows.filter((r) => isFinite(r.T));
  let j = 0; rows.forEach((r) => { if (isFinite(r.T) || !withT.length) return; while (j + 1 < withT.length && Math.abs(withT[j + 1].t - r.t) <= Math.abs(withT[j].t - r.t)) j++; if (Math.abs(withT[j].t - r.t) <= 30 * 60000) r.T = withT[j].T; });
  let L = { k: 0, n: 0, why: 'כבוי' };
  if (set === 'auto') L = tempLearn(rows, cycle);
  else if (set !== 'off' && isFinite(+set) && +set > 0) L = { k: +set, n: 0, why: '', manual: true };
  if (!L.k) return { points, tc: L };
  return { points: rows.map((r) => isFinite(r.w) && isFinite(r.T) ? Object.assign({}, r.p, { w: Math.round((r.w - L.k * (r.T - TC_REF)) * 10) / 10, wRaw: r.w }) : r.p), tc: L };
}
/** everything the screens show about the plant now */
function plantNow(points, cycle) {
  // only the grow-room scale (the sheet also gets the readings of other scales, e.g. M5-scale2 in propagation)
  const dev = (cycle && cycle.scale) || 'M5-grow';
  points = points.filter((p) => !p.device || p.device === dev);
  const C = tempComp(points, cycle); points = C.points;
  const A = analyseWeight(points, cycle), lim = +(cycle && cycle.limit) || 20, out = { A, lim, tc: C.tc };
  const n = A.pts[A.pts.length - 1];
  if (n) {
    out.w = n.w; out.t = n.t; out.full = n.full; out.db = n.db;
    const sp = slopeGH(quietPts(A, n.t - 3 * 3600000, n.t)); out.speed = sp != null ? -sp : null;
    const limW = n.full ? n.full * (1 - lim / 100) : null;
    if (n.db != null && n.db >= lim) out.eta = 0;
    else if (out.speed > 1 && limW != null) out.eta = (n.w - limW) / out.speed;   // hours
    out.lastIrr = A.ev[A.ev.length - 1] || null;
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    out.todayLoss = 0; A.pts.forEach((p, i) => { if (i && p.t >= d0 && p.w < A.pts[i - 1].w && p.t - A.pts[i - 1].t < 40 * 60000) out.todayLoss += A.pts[i - 1].w - p.w; });
    out.todayIrr = A.ev.filter((e) => e.t >= d0).length;
  }
  const air = points.filter((p) => p.t != null && p.h != null).map((p) => ({ t: new Date(p.at).getTime(), temp: +p.t, rh: +p.h, vpd: vpdOf(+p.t, +p.h) })).sort((a, b) => a.t - b.t);
  out.air = air; out.airNow = air[air.length - 1] || null;
  return out;
}

/* ---------- charts (SVG) ---------- */
function niceTicks(min, max, n) { const span = max - min || 1, s0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(s0))), f = s0 / mag, step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag, out = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v); return out; }
function nightBands(t0, t1) {
  const out = [], d = new Date(t0); d.setHours(0, 0, 0, 0);
  for (let t = d.getTime() - DAY; t < t1 + DAY; t += DAY) {
    const doy = Math.floor((t - new Date(new Date(t).getFullYear(), 0, 0)) / DAY), dl = 12 + 2.1 * Math.sin(2 * Math.PI * (doy - 80) / 365), noon = 11.75 + (new Date(t).getTimezoneOffset() === -180 ? 1 : 0);
    out.push([t + (noon + dl / 2) * 3600000, t + DAY + (noon - dl / 2) * 3600000]);
  }
  return out;
}
function chart(el, o) {
  const W = el.clientWidth || 360, H = o.height || 220, L = 48, R = o.yr ? 40 : 10, T = 8, B = 22;
  const x = (t) => L + (t - o.t0) / (o.t1 - o.t0) * (W - L - R);
  const yl = (v) => T + (1 - (v - o.yl.min) / (o.yl.max - o.yl.min)) * (H - T - B);
  const yr = o.yr ? (v) => T + (1 - (v - o.yr.min) / (o.yr.max - o.yr.min)) * (H - T - B) : null;
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '">';
  nightBands(o.t0, o.t1).forEach((b) => { const a = Math.max(o.t0, b[0]), z = Math.min(o.t1, b[1]); if (z > a) s += '<rect x="' + x(a).toFixed(1) + '" y="' + T + '" width="' + (x(z) - x(a)).toFixed(1) + '" height="' + (H - T - B) + '" fill="var(--night)"/>'; });
  (o.bands || []).forEach((b) => { s += '<rect x="' + L + '" y="' + yl(b[1]).toFixed(1) + '" width="' + (W - L - R) + '" height="' + Math.max(0, yl(b[0]) - yl(b[1])).toFixed(1) + '" fill="' + b[2] + '"/>'; });
  niceTicks(o.yl.min, o.yl.max, 4).forEach((v) => { const y = yl(v).toFixed(1); s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" stroke="var(--grid)"/><text x="' + (L - 6) + '" y="' + y + '" dy="4" text-anchor="end">' + (o.yl.fmt ? o.yl.fmt(v) : fmt(v)) + '</text>'; });
  if (o.yr) niceTicks(Math.min(o.yr.min, o.yr.max), Math.max(o.yr.min, o.yr.max), 4).forEach((v) => { const t = o.yr.fmt ? o.yr.fmt(v) : fmt(v); if (t) s += '<text x="' + (W - R + 5) + '" y="' + yr(v).toFixed(1) + '" dy="4">' + t + '</text>'; });
  // time labels: every 30 min for a few hours, then 1 / 2 / 3 / 6 / 12 hours, then days
  const spanD = (o.t1 - o.t0) / DAY, spanH = spanD * 24, narrow = W < 500;
  const stepH = spanH <= (narrow ? 2.5 : 4) ? 0.5 : spanH <= (narrow ? 5 : 8) ? 1 : spanH <= (narrow ? 10 : 16) ? 2 : spanH <= (narrow ? 15 : 24) ? 3 : spanD <= 1.2 ? 6 : spanD <= 4 ? 12 : 24, every = Math.max(1, Math.ceil(spanD / (narrow ? 5 : 10)));
  const first = new Date(o.t0); first.setSeconds(0, 0);
  if (stepH < 1) first.setMinutes(Math.ceil(first.getMinutes() / 30) * 30); else { if (first.getMinutes()) first.setHours(first.getHours() + 1); first.setMinutes(0); first.setHours(Math.ceil(first.getHours() / stepH) * stepH); }
  for (let t = first.getTime(), k = 0; t <= o.t1; t += stepH * 3600000) { const d = new Date(t), mid = d.getHours() === 0; if (stepH === 24 && (k++ % every)) continue; s += '<text x="' + x(t).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + (mid || stepH === 24 ? dm(t) : hm(t)) + '</text>'; }
  (o.series || []).forEach((se) => {
    const y = se.axis === 'r' ? yr : yl; let d = '', prev = null;
    if (se.bars) { se.pts.forEach((p) => { if (p[1] == null) return; const x0 = x(p[0]), x1 = x(p[0] + se.bars) - 1, y0 = y(Math.max(0, p[1])), y1 = y(Math.min(0, p[1])); s += '<rect x="' + x0.toFixed(1) + '" y="' + y0.toFixed(1) + '" width="' + Math.max(1, x1 - x0).toFixed(1) + '" height="' + Math.max(.5, y1 - y0).toFixed(1) + '" rx="1.5" fill="' + se.color + '" opacity=".85"/>'; }); return; }
    se.pts.forEach((p) => { if (p[1] == null || !isFinite(p[1])) { prev = null; return; } const X = x(p[0]).toFixed(1), Y = y(p[1]).toFixed(1); d += (!prev || (se.gap && p[0] - prev[0] > se.gap)) ? 'M' + X + ',' + Y : se.step ? 'H' + X + 'V' + Y : 'L' + X + ',' + Y; prev = p; });
    if (se.fill && d) s += '<path d="' + d + 'V' + (H - B) + 'H' + x(se.pts.find((p) => p[1] != null)[0]).toFixed(1) + 'Z" fill="' + se.color + '" opacity=".10"/>';
    if (d) s += '<path d="' + d + '" fill="none" stroke="' + se.color + '" stroke-width="' + (se.width || 1.8) + '"' + (se.dash ? ' stroke-dasharray="' + se.dash + '"' : '') + ' stroke-linejoin="round" stroke-linecap="round"/>';
  });
  (o.markers || []).forEach((m) => { const X = x(m.t).toFixed(1); s += '<line x1="' + X + '" x2="' + X + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + m.color + '" stroke-opacity=".3"/><circle cx="' + X + '" cy="' + (T + 5) + '" r="4" fill="' + m.color + '"/>'; });
  // notes: a dashed line with the note's icon (📝 amber, 💧 drain blue, 🧪 formula purple) and its number (the list with the texts is under the chart)
  (o.notes || []).forEach((n, k) => { if (n.t2 && n.t2 > o.t0 && n.t < o.t1) { const xa = x(Math.max(o.t0, n.t)), xb = x(Math.min(o.t1, n.t2)); s += '<rect x="' + xa.toFixed(1) + '" y="' + T + '" width="' + Math.max(1, xb - xa).toFixed(1) + '" height="' + (H - T - B) + '" fill="' + noteIcon(n).c + '" opacity=".1"/>'; }
    if (n.t < o.t0 || n.t > o.t1) return; const X = x(n.t).toFixed(1), ni = noteIcon(n); s += '<line x1="' + X + '" x2="' + X + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + ni.c + '" stroke-width="1.5" stroke-dasharray="5 3"/><text x="' + X + '" y="' + (T + 12) + '" text-anchor="middle" style="font-size:12px">' + ni.i + '</text><text x="' + (+X + 9) + '" y="' + (T + 12) + '" style="fill:' + ni.c + ';font-size:10px;font-weight:800">' + (k + 1) + '</text>'; });
  s += '<line class="cx" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--muted)" stroke-dasharray="3 3" style="display:none"/><circle class="cd" r="4.5" fill="var(--card)" stroke="var(--green)" stroke-width="2" style="display:none"/>';
  s += '<rect x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + H + '" fill="transparent"/></svg>' + (o.tip ? '<div class="tip" style="display:none"></div>' : '');
  el.innerHTML = s;
  const svg = el.querySelector('svg'), hit = svg.lastChild, cx = svg.querySelector('.cx'), cd = svg.querySelector('.cd'), tip = el.querySelector('.tip');
  const toT = (ev) => { const r = svg.getBoundingClientRect(), px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) * W / r.width; return o.t0 + (px - L) / (W - L - R) * (o.t1 - o.t0); };
  if (o.onHover) {
    const mv = (ev) => { const p = o.onHover(toT(ev)); if (!p) return; const X = x(p.t); if (o.photos) hoverPhoto(el, p.t, X > W / 2 ? 'l' : 'r'); cx.setAttribute('x1', X); cx.setAttribute('x2', X); cx.style.display = ''; if (p.v != null) { cd.setAttribute('cx', X); cd.setAttribute('cy', (p.axis === 'r' ? yr : yl)(p.v)); cd.style.display = ''; } if (tip) { tip.style.display = ''; tip.innerHTML = p.html; const r = svg.getBoundingClientRect(), left = X * r.width / W; tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(0, left + 12)) + 'px'; } };
    hit.addEventListener('mousemove', mv); hit.addEventListener('touchmove', mv, { passive: true }); hit.addEventListener('touchstart', mv, { passive: true });
    const out = () => { cx.style.display = 'none'; cd.style.display = 'none'; if (tip) tip.style.display = 'none'; if (o.photos) hidePhoto(el); };
    hit.addEventListener('mouseleave', out); hit.addEventListener('touchend', () => setTimeout(out, 1800));
  }
  if (o.onClick) hit.addEventListener('click', (ev) => o.onClick(toT(ev)));
}

/* ---------- two cameras joined into one picture (the alignment is set in the admin page) ---------- */
function stGeo(st, asp) {
  const a = asp || 0.75, s = +st.s || 1, r = (+st.r || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r), bc = [st.dx + s / 2, st.dy + s * a / 2], hw = s / 2, hh = s * a / 2;
  const bC = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => [bc[0] + x * c - y * sn, bc[1] + x * sn + y * c]), aC = [[0, 0], [1, 0], [1, a], [0, a]];
  const xs = aC.concat(bC).map((p) => p[0]), ys = aC.concat(bC).map((p) => p[1]);
  let d = [bc[0] - 0.5, bc[1] - a / 2]; const L = Math.hypot(d[0], d[1]) || 1; d = [d[0] / L, d[1] / L];
  return { a, r, c, sn, bc, hw, hh, d, eA: Math.max(...aC.map((p) => p[0] * d[0] + p[1] * d[1])), eB: Math.min(...bC.map((p) => p[0] * d[0] + p[1] * d[1])), minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}
function stGain(A, B, g) {
  const small = (im) => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48; const x = cv.getContext('2d'); x.drawImage(im, 0, 0, 64, 48); return x.getImageData(0, 0, 64, 48).data; };
  const da = small(A), db = small(B), lum = (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; let sa = 0, sb = 0, n = 0;
  for (let yi = 0; yi < 48; yi++) for (let xi = 0; xi < 64; xi++) {
    const px = (xi + .5) / 64, py = (yi + .5) / 48 * g.a, t = px * g.d[0] + py * g.d[1]; if (t < g.eB || t > g.eA) continue;
    const vx = px - g.bc[0], vy = py - g.bc[1], qx = vx * g.c + vy * g.sn, qy = -vx * g.sn + vy * g.c; if (Math.abs(qx) > g.hw || Math.abs(qy) > g.hh) continue;
    sa += lum(da, (yi * 64 + xi) * 4); sb += lum(db, (Math.min(47, Math.floor((qy + g.hh) / (2 * g.hh) * 48)) * 64 + Math.min(63, Math.floor((qx + g.hw) / (2 * g.hw) * 64))) * 4); n++;
  }
  return n > 20 && sb > 0 ? Math.max(.6, Math.min(1.6, sa / sb)) : 1;
}
function joinImages(A, B, st, W) {
  const g = stGeo(st, A.height / A.width), k = W / (g.maxX - g.minX), H = Math.round((g.maxY - g.minY) * k), X = (v) => (v - g.minX) * k, Y = (v) => (v - g.minY) * k;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.drawImage(A, X(0), Y(0), k, g.a * k);
  if (B) {
    const off = document.createElement('canvas'); off.width = W; off.height = H; const o = off.getContext('2d'), gain = stGain(A, B, g);
    o.save(); o.translate(X(g.bc[0]), Y(g.bc[1])); o.rotate(g.r); if (Math.abs(gain - 1) > .02) o.filter = 'brightness(' + gain.toFixed(3) + ')'; o.drawImage(B, -g.hw * k, -g.hh * k, 2 * g.hw * k, 2 * g.hh * k); o.restore();
    if (g.eA > g.eB + .005) { const gr = o.createLinearGradient(X(g.d[0] * g.eB), Y(g.d[1] * g.eB), X(g.d[0] * g.eA), Y(g.d[1] * g.eA)); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); o.globalCompositeOperation = 'destination-in'; o.fillStyle = gr; o.fillRect(0, 0, W, H); }
    ctx.drawImage(off, 0, 0);
  }
  return cv.toDataURL('image/jpeg', .9);
}
const loadImg = (src) => new Promise((ok) => { if (!src) return ok(null); const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
/* Cameras out of use: the time of the last photo of each. They are not on the live screens; their photos stay in Drive and in the photos page
   (photos.html), and a moment up to that time still shows them. A camera that works again: take its line out. */
const CAM_OUT = { growcam1: '2026-12-25T14:58:00+02:00' };
const camOut = (c) => !!CAM_OUT[c], camsUntil = (t) => Object.keys(CAM_OUT).filter((c) => t <= Date.parse(CAM_OUT[c]));
const camName = (c) => camOut(c) ? c + ' (עד ' + dm(Date.parse(CAM_OUT[c])) + ')' : c;
/** the server's answer to growphotos with only the cameras in use */
function gpLive(j) {
  const on = (j.cams || []).map((c, i) => [c, (j.latest || [])[i] || null]).filter((x) => !camOut(x[0])), lists = {}; Object.keys(j.lists || {}).filter((c) => !camOut(c)).forEach((c) => { lists[c] = j.lists[c]; });
  return Object.assign({}, j, { cams: on.map((x) => x[0]), latest: on.map((x) => x[1]), lists, stitch: j.stitch && !camOut(j.stitch.a) && !camOut(j.stitch.b) ? j.stitch : null });
}
/** the newest photo (both cameras joined when set so) as an image URL */
async function newestPhoto(gp) {
  const L = gp.latest || [];
  if (!L[0]) return L[1] ? { src: 'data:image/jpeg;base64,' + L[1].b64, at: L[1].at, id: L[1].id } : null;
  const a = 'data:image/jpeg;base64,' + L[0].b64;
  if (!gp.stitch || !L[1]) return { src: a, at: L[0].at, id: L[0].id };
  const [A, B] = await Promise.all([loadImg(a), loadImg('data:image/jpeg;base64,' + L[1].b64)]);
  return { src: A ? joinImages(A, B, gp.stitch, A.width) : a, at: L[0].at, id: L[0].id, id2: L[1].id, stitch: gp.stitch };
}

/* ---------- small things ---------- */
const ICON = {
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
};
function tile(label, value, unit, sub, cls, extra) {
  return '<div class="tile ' + (cls || '') + '"><div class="l">' + label + '</div><div class="v">' + value + (unit ? '<small>' + unit + '</small>' : '') + '</div>' + (extra || '') + '<div class="s">' + (sub || '') + '</div></div>';
}
/* Full photo over the page. hi (optional) = async () => a sharper version (2048 px); it replaces the small one when it arrives.
   Tap the photo = zoom in there (drag / scroll to move), tap again = back; tap outside or ✕ = close. */
/** closes a window with its animation (slides down and fades), then takes it away */
function mxClose(ov) { if (!ov || ov.classList.contains('out')) return; ov.classList.add('out'); document.body.style.overflow = ''; setTimeout(() => ov.remove(), 200); }
// the cards that fold (details.dt): closing them folds with an animation too
document.addEventListener('click', (e) => { const sm = e.target.closest('details.dt > summary'); if (!sm) return; const d = sm.parentElement; if (!d.open || d.classList.contains('closing')) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return; e.preventDefault(); d.classList.add('closing'); setTimeout(() => { d.open = false; d.classList.remove('closing'); }, 160); });
function lightbox(src, cap, hi) {
  let lb = $('lb');
  if (!lb) {
    lb = document.createElement('div'); lb.id = 'lb'; lb.className = 'lightbox';
    lb.innerHTML = '<img alt=""><button class="x" aria-label="סגור">✕</button><div class="hd"></div><div class="cap"></div>';
    document.body.appendChild(lb);
    lb.addEventListener('click', (e) => { const im = lb.querySelector('img'); if (e.target === im) return lbZoom(e, lb, im); lb.classList.add('out'); setTimeout(() => { lb.classList.remove('on', 'zoom', 'out'); im.style.width = ''; }, 170); });
  }
  const tok = (lb.tok = (lb.tok || 0) + 1), im = lb.querySelector('img'), hd = lb.querySelector('.hd');
  lb.classList.remove('zoom'); im.style.width = ''; im.src = src; lb.querySelector('.cap').textContent = cap || ''; lb.classList.add('on');
  hd.textContent = hi ? 'טוען HD…' : 'הקש על התמונה להגדלה';
  if (hi) Promise.resolve().then(hi).then((s) => { if (lb.tok !== tok) return; if (s) im.src = s; hd.textContent = (s ? 'HD · ' : '') + 'הקש על התמונה להגדלה'; })
    .catch(() => { if (lb.tok === tok) hd.textContent = 'HD לא נטען · הקש להגדלה'; });
}
function lbZoom(e, lb, im) {
  if (lb.classList.contains('zoom')) { lb.classList.remove('zoom'); im.style.width = ''; return; }
  const r = im.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
  const W = Math.round(Math.min(Math.max(im.naturalWidth || 0, innerWidth * 2.5), innerWidth * 4)), H = W * (im.naturalHeight || 3) / (im.naturalWidth || 4);
  lb.classList.add('zoom'); im.style.width = W + 'px';
  lb.scrollLeft = fx * W - innerWidth / 2; lb.scrollTop = fy * H - innerHeight / 2;
}
/* the same photo at 2048 px (both cameras joined when id2 is given) */
const HD = {};
async function hdSrc(id, id2, stitch) {
  const ids = [id, id2].filter((x) => x && !HD[x]);
  if (ids.length) { const j = await apiPost({ action: 'tlframes', w: 2048, items: ids.map((x) => ({ id: x })) }); (j.frames || []).forEach((f) => { if (f.b64) HD[f.id] = 'data:image/jpeg;base64,' + f.b64; }); }
  const a = HD[id]; if (!a) return null; if (!id2 || !HD[id2] || !stitch) return a;
  const [A, B] = await Promise.all([loadImg(a), loadImg(HD[id2])]);
  return A && B ? joinImages(A, B, stitch, A.width) : a;
}
/* the app updates itself: asks for a new version when it opens, when it comes back to the screen and every 15 minutes;
   when a new version took over, the page reloads once (not while a form is being filled in) */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const up = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) up(); });
    setInterval(up, 15 * 60000); up();
  }).catch(() => {});
  let done = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (done || !had) return; done = true;
    const busy = () => (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) || document.querySelector('.pv');   /* .pv = the open photo of the monitor */
    const go = () => { if (busy()) return setTimeout(go, 5000); location.reload(); };
    go();
  });
}

/* ================= AROYA-style pieces: recipe phases, metric tiles with a trend line, one chart of everything, side rail ================= */
const COL = { vpd: '#3ddc97', temp: '#f5b942', rh: '#22c3e6', w: '#9d8cff', irr: '#3b8cff' };
/* The recipe. A batch goes through 4 stages, each with its own start day (the count starts again at day 1 in every stage):
   rooting → veg → flowering → drying. Flowering is split by week into sub-phases. Every stage / sub-phase has targets
   (vpd, temp, rh, db = dryback %) and the fertigation program it uses (fert). All of it can be changed in the settings page. */
const STAGE_IDS = ['root', 'grow', 'flower', 'dry'];
const STAGES = [
  { id: 'root',   name: 'השרשה', en: 'Rooting', vpd: [0.4, 0.8], temp: [24, 27], rh: [75, 90], db: [5, 15],  fert: '' },
  { id: 'grow',   name: 'צימוח', en: 'Veg',     vpd: [0.8, 1.1], temp: [24, 28], rh: [60, 70], db: [10, 15], fert: 'veg' },
  { id: 'flower', name: 'הפרחה', en: 'Flower' },
  { id: 'dry',    name: 'ייבוש', en: 'Drying',  vpd: [0.8, 1.1], temp: [18, 21], rh: [55, 62], db: [0, 100], fert: '' },
];
const RECIPE = [                                     // the sub-phases of flowering, by week of flowering
  { id: 'veg',      name: 'תחילת פריחה', en: 'Early',    from: 1, to: 2,  vpd: [0.8, 1.1], temp: [24, 28], rh: [60, 70], db: [10, 15], fert: 'veg' },
  { id: 'stretch',  name: 'מתיחה',       en: 'Stretch',  from: 3, to: 3,  vpd: [1.0, 1.2], temp: [24, 28], rh: [55, 65], db: [12, 18], fert: 'stretch' },
  { id: 'bulking',  name: 'Bulking',     en: 'Bulking',  from: 4, to: 6,  vpd: [1.1, 1.4], temp: [24, 27], rh: [50, 60], db: [15, 20], fert: 'bulking' },
  { id: 'ripening', name: 'הבשלה',       en: 'Ripening', from: 7, to: 8,  vpd: [1.2, 1.5], temp: [22, 26], rh: [45, 55], db: [18, 25], fert: 'ripening' },
  { id: 'flush',    name: 'שטיפה',       en: 'Flush',    from: 9, to: 99, vpd: [1.2, 1.5], temp: [20, 25], rh: [45, 55], db: [18, 25], fert: '' },
];
const RECIPE_DEFAULT = JSON.parse(JSON.stringify({ stages: STAGES, subs: RECIPE }));
/* the app settings (settings.html), kept in this phone and refreshed from the server */
let SET = store.get('appset') || {};
/* the recipe of the settings over the built-in one. Again when a fresh copy of the settings comes from the server, so a
   phone whose kept copy is old does not name the phase by the old weeks (the survey keeps each phase as a round of its own) */
function applyRecipe() {
  const d = JSON.parse(JSON.stringify(RECIPE_DEFAULT)); STAGES.splice(0, STAGES.length, ...d.stages); RECIPE.splice(0, RECIPE.length, ...d.subs);
  const r = SET.recipe;
  if (r && Array.isArray(r.stages)) r.stages.forEach((x) => { const i = STAGES.findIndex((s) => s.id === x.id); if (i >= 0) STAGES[i] = Object.assign({}, STAGES[i], x); });
  if (r && Array.isArray(r.subs) && r.subs.length) RECIPE.splice(0, RECIPE.length, ...r.subs);
  STAGES.concat(RECIPE).forEach((s) => { const b = vpdBand(s); if (b) s.vpd = b; });
}
/** the VPD target is not set by hand – it follows the temperature and humidity targets of the stage:
    from the coolest + most humid corner (lowest VPD) to the warmest + driest one (highest VPD) */
function vpdBand(o) {
  const ok = o && o.temp && o.rh && [o.temp[0], o.temp[1], o.rh[0], o.rh[1]].every((v) => v != null && v !== '' && isFinite(v));
  return ok ? [Math.round(vpdOf(+o.temp[0], +o.rh[1]) * 100) / 100, Math.round(vpdOf(+o.temp[1], +o.rh[0]) * 100) / 100] : (o && o.vpd) || null;
}
applyRecipe();
const stageById = (id) => STAGES.find((s) => s.id === id) || RECIPE.find((s) => s.id === id) || null;
/** the start day of every stage of a cycle (flowering = cycle.start) */
const stageDates = (c) => Object.assign({ root: '', grow: '', flower: '', dry: '' }, (c && c.stages) || {}, c && c.start ? { flower: c.start } : {});
/** where the batch is today: stage, day in that stage (from 1), week, and ph = the targets in force (a flowering sub-phase, or the stage) */
function phaseOf(cycle, t) {
  const D = stageDates(cycle), today = dayKey(t || Date.now());
  let st = null; STAGE_IDS.forEach((id) => { if (D[id] && D[id] <= today) st = id; });
  if (!st) return null;
  const day = Math.floor((new Date(today + 'T00:00:00') - new Date(D[st] + 'T00:00:00')) / DAY) + 1, week = Math.floor((day - 1) / 7) + 1;
  const stage = stageById(st), ph = st === 'flower' ? (RECIPE.find((p) => week >= p.from && week <= p.to) || RECIPE[RECIPE.length - 1]) : stage;
  return { stage, day, week, ph, dates: D };
}
/** "הפרחה · יום 12 · שבוע 2" */
const phaseLabel = (po) => po ? po.stage.name + ' · יום ' + po.day + ' · שבוע ' + po.week : '';
const band = (v, b, soft) => v == null || !isFinite(v) ? 'off' : v >= b[0] && v <= b[1] ? '' : v >= b[0] - soft && v <= b[1] + soft ? 'warn' : 'bad';
const thin = (a, n) => { if (a.length <= n) return a; const s = a.length / n, o = []; for (let i = 0; i < n; i++) o.push(a[Math.floor(i * s)]); o.push(a[a.length - 1]); return o; };
const arrMin = (a) => a.reduce((m, v) => v < m ? v : m, Infinity), arrMax = (a) => a.reduce((m, v) => v > m ? v : m, -Infinity);
function spark(vals, color) {
  vals = thin((vals || []).filter((v) => v != null && isFinite(v)), 40);
  if (vals.length < 2) return '<svg class="sp" viewBox="0 0 100 22"></svg>';
  const mn = arrMin(vals), r = (arrMax(vals) - mn) || 1;
  return '<svg class="sp" viewBox="0 0 100 22" preserveAspectRatio="none"><path d="' + vals.map((v, i) => (i ? 'L' : 'M') + (i * 100 / (vals.length - 1)).toFixed(1) + ',' + (19 - (v - mn) / r * 16).toFixed(1)).join('') + '" fill="none" stroke="' + color + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>';
}
/** a metric: colour dot + name, the value now, the target, the trend of the chosen range */
function ktile(label, color, value, unit, target, vals, st, sub, m) {
  return '<div class="k ' + (st || '') + '"' + (m ? ' data-m="' + m + '" role="button" title="גרף מורחב וייצוא"' : '') + '><div class="l"><span class="dot" style="background:' + color + '"></span>' + label + '</div><div class="v">' + value + (unit ? '<small>' + unit + '</small>' : '') + '</div><div class="t">' + (target || '&nbsp;') + '</div>' + (vals ? spark(vals, color) : '') + (sub ? '<div class="s">' + sub + '</div>' : '') + '</div>';
}
const legend = (a, w, when) => '<div class="lg2">' + (when ? '<span class="when">' + when + '</span>' : '') + [['VPD', COL.vpd, a ? fmt(a.vpd, 2) : '—'], ['טמפ׳', COL.temp, a ? fmt(a.temp, 1) + '°' : '—'], ['לחות', COL.rh, a ? fmt(a.rh) + '%' : '—'], ['משקל', COL.w, w != null ? fmt(w) + 'g' : '—'], ['השקיה', COL.irr, '']].map((x) => '<span><i class="dot" style="background:' + x[1] + '"></i>' + x[0] + (x[2] ? ' <b>' + x[2] + '</b>' : '') + '</span>').join('') + '</div>';

/** One chart of everything: VPD, temperature, humidity and the plant weight on one time line (each on its own scale),
    the green band = the VPD target, blue dots = irrigations, the shaded parts = night. o: {t0,t1,air,wpts,ev,band,height} */
/** the app always shows the newest data: loads again every minute while the page is on the screen (not while a chart is being
 *  looked at or a form is being filled), and at once when the phone / tab comes back to it after more than 30 seconds */
const LIVE_MS = 60000;
function liveRefresh(ok, load) {
  let last = Date.now();
  const run = () => { if (document.hidden || busyLooking() || !ok()) return; last = Date.now(); load(); };
  setInterval(run, LIVE_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 30000) run(); });
}
/* ---------- leaf VPD from Seymour ("אינדור 1": leaf temperature + the air at the same sensor), 30-minute averages ----------
   VPD at the leaf = saturation pressure at the LEAF temperature minus the vapour pressure of the air. The leaf is usually
   cooler than the air under the lights, so the leaf VPD is lower than the air VPD - it is what the plant really feels. */
const COL_LEAF = '#7bd88f';
let LEAF = store.get('leaf') || null;                      // { pts: [{t, v, leaf, co2}], last }
const LV = { p: null, at: 0, days: 0 };
function leafData(days) {
  days = Math.max(2, Math.min(30, Math.ceil(days || 2)));
  if (!LV.p || Date.now() - LV.at > 10 * 60000 || days > LV.days) {
    LV.at = Date.now(); LV.days = days;
    LV.p = api('action=seymour&days=' + days).then((j) => {
      const pts = [];
      (j.sensors || []).forEach((x) => (x.points || []).forEach((q) => { if (q.vpdLeaf != null) pts.push({ t: Date.parse(q.at), v: q.vpdLeaf, leaf: q.leaf, co2: q.co2 }); }));
      pts.sort((a, b) => a.t - b.t);
      const L = { pts, last: pts[pts.length - 1] || null };
      try { store.set('leaf', { pts: pts.filter((p) => p.t > Date.now() - 2 * DAY), last: L.last }); } catch (e) {}
      return L;
    }).catch((e) => { LV.p = null; throw e; });
  }
  return LV.p;
}
/** loads the leaf VPD (cached 10 min) and calls redraw once when something new came */
function leafLoad(days, redraw) {
  leafData(days).then((L) => { const was = LEAF && LEAF.last ? LEAF.last.t + ':' + LEAF.pts.length : '', now = L.last ? L.last.t + ':' + L.pts.length : ''; LEAF = L; if (was !== now && redraw) redraw(); }).catch(() => {});
}
function leafTile(ph, t0) {
  const L = LEAF, a = L && L.last, fresh = a && Date.now() - a.t < 90 * 60000, pts = L ? L.pts.filter((p) => p.t >= t0) : [];
  return ktile('VPD עלה', COL_LEAF, fresh ? fmt(a.v, 2) : '—', 'kPa', ph ? ph.vpd[0] + '–' + ph.vpd[1] : '', pts.map((p) => p.v), fresh && ph ? band(a.v, ph.vpd, .15) : fresh ? '' : 'off',
    a ? 'עלה ' + fmt(a.leaf, 1) + '°' + (fresh ? '' : ' · ' + ago(a.t)) : 'אין נתון מ-Seymour');
}
/* ---------- a grid over the photo (off / 3×3 / 6×6 / 10×10, kept in this phone) ---------- */
const GRIDS = [0, 3, 6, 10];
const gridN = () => store.get('grid') || 0;
function gridBtn(btn, onChange) {
  const lab = () => { const n = gridN(); btn.textContent = n ? '▦ גריד ' + n + '×' + n : '▦ גריד'; btn.classList.toggle('primary', !!n); };
  lab(); btn.onclick = () => { const i = GRIDS.indexOf(gridN()); store.set('grid', GRIDS[(i + 1) % GRIDS.length]); lab(); if (onChange) onChange(); };
}
/** puts the grid exactly over the picture inside box (the img may be letter-boxed by object-fit: contain) */
function gridOver(box) {
  if (!box) return;
  let g = box.querySelector('.gridov'); const img = box.querySelector('img'), n = gridN();
  if (!n || !img) { if (g) g.remove(); return; }
  if (!g) { g = document.createElement('div'); g.className = 'gridov'; box.appendChild(g); }
  g._fit = () => {
    if (!img.naturalWidth || !img.isConnected) return;
    const n2 = gridN(), bw = img.clientWidth, bh = img.clientHeight, r = Math.min(bw / img.naturalWidth, bh / img.naturalHeight), w = img.naturalWidth * r, h = img.naturalHeight * r;
    const ob = box.getBoundingClientRect(), ib = img.getBoundingClientRect();
    Object.assign(g.style, { left: (ib.left - ob.left + (bw - w) / 2) + 'px', top: (ib.top - ob.top + (bh - h) / 2) + 'px', width: w + 'px', height: h + 'px', backgroundSize: (w / n2) + 'px ' + (h / n2) + 'px' });
  };
  if (img.complete) g._fit(); img.addEventListener('load', g._fit);
}
window.addEventListener('resize', () => document.querySelectorAll('.gridov').forEach((g) => g._fit && g._fit()));
/** the grid drawn on a canvas (the timelapse – so it is also in the saved video) */
function gridCanvas(x, W, H) {
  const n = gridN(); if (!n) return;
  x.save(); x.strokeStyle = 'rgba(255,255,255,.32)'; x.lineWidth = Math.max(1, W / 900);
  x.beginPath(); for (let i = 1; i < n; i++) { const a = Math.round(W * i / n) + .5, b = Math.round(H * i / n) + .5; x.moveTo(a, 0); x.lineTo(a, H); x.moveTo(0, b); x.lineTo(W, b); } x.stroke(); x.restore();
}
/** "הפרחה · Bulking · יום 30 · שבוע 5" */
const phaseText = (po) => po ? po.stage.name + (po.ph && po.ph !== po.stage ? ' · ' + po.ph.name : '') + ' · יום ' + po.day + ' · שבוע ' + po.week : '';
/* ---------- the photo of a moment: a chart shows the photo nearest to the point under the finger / mouse ---------- */
const HP = { p: null, at: 0, days: 0, fr: {}, want: 0, tm: null };
let HOVER_AT = 0;                                            // the last time a chart was touched – the auto refresh waits while someone is looking
const busyLooking = () => Date.now() - HOVER_AT < 20000;
function hpLists(t) {
  const days = Math.min(30, Math.max(7, Math.ceil((Date.now() - t) / DAY) + 1));
  if (!HP.p || Date.now() - HP.at > 5 * 60000 || days > HP.days) {
    HP.at = Date.now(); HP.days = days;
    HP.p = api('action=growphotos&days=' + days + '&w=320').then((j0) => { const j = gpLive(j0);
      Object.keys(j.lists || {}).forEach((d) => { j.lists[d] = j.lists[d].map((x) => ({ id: x.id, t: Date.parse(x.at) })); });
      return j;
    }).catch((e) => { HP.p = null; throw e; });
  }
  return HP.p;
}
function hpNear(L, t, max) { let b = null, bd = max; (L || []).forEach((x) => { const d = Math.abs(x.t - t); if (d <= bd) { bd = d; b = x; } }); return b; }
async function hpFrames(ids) {
  const need = ids.filter((id) => id && !HP.fr[id]);
  if (need.length) { const j = await apiPost({ action: 'tlframes', w: 480, items: need.map((id) => ({ id })) }); (j.frames || []).forEach((f) => { if (f.b64) HP.fr[f.id] = 'data:image/jpeg;base64,' + f.b64; }); }
  return ids.map((id) => HP.fr[id] || null);
}
/** { src, t } of the photo nearest to t (up to 90 minutes away), both cameras joined when set so */
async function photoAt(t) {
  const g = await hpLists(t), cams = g.cams || [], a = hpNear(g.lists[cams[0]], t, 90 * 60000);
  if (!a) return null;
  const b = g.stitch && cams[1] ? hpNear(g.lists[cams[1]], a.t, 10 * 60000) : null;
  const [sa, sb] = await hpFrames([a.id, b && b.id]);
  if (!sa) return null;
  if (!sb) return { src: sa, t: a.t, id: a.id };
  const [A, B] = await Promise.all([loadImg(sa), loadImg(sb)]);
  return { src: A && B ? joinImages(A, B, g.stitch, A.width) : sa, t: a.t, id: a.id, id2: b.id, stitch: g.stitch };
}
/** shows the photo of time t in a small window over the chart el (on the side away from the finger: side 'l' or 'r') */
function hoverPhoto(el, t, side) {
  HOVER_AT = Date.now(); HP.want = t; clearTimeout(HP.tm);
  let box = el.querySelector('.hpv');
  if (!box) { box = document.createElement('div'); box.className = 'hpv'; box.innerHTML = '<img alt=""><span></span>'; el.appendChild(box); }
  box.classList.toggle('l', side === 'l'); box.style.display = '';
  HP.tm = setTimeout(async () => {
    try {
      const p = await photoAt(t); if (HP.want !== t) return;
      if (!p) { box.querySelector('img').removeAttribute('src'); box.querySelector('span').textContent = 'אין תמונה סמוך לזמן הזה'; box.classList.add('none'); return; }
      box.classList.remove('none'); box.querySelector('img').src = p.src; box.querySelector('span').textContent = '📷 ' + dm(p.t) + ' ' + hm(p.t);
      box.onclick = () => lightbox(p.src, dm(p.t) + ' ' + hm(p.t), p.id ? () => hdSrc(p.id, p.id2, p.stitch) : null);
    } catch (e) { box.querySelector('span').textContent = e.message; }
  }, 180);
}
function hidePhoto(el) { clearTimeout(HP.tm); HP.want = 0; const b = el.querySelector('.hpv'); if (b) b.style.display = 'none'; }
function multiChart(el, o) {
  const W = el.clientWidth || 360, H = o.height || 190, L = 30, R = 8, T = 12, B = 18;
  const X = (t) => L + (t - o.t0) / (o.t1 - o.t0) * (W - L - R);
  const air = o.air.filter((p) => p.t >= o.t0 && p.t <= o.t1), wp = (o.wpts || []).filter((p) => p.t >= o.t0 && p.t <= o.t1);
  const rng = (a, pad, lo, hi) => { if (!a.length) return [lo != null ? lo : 0, hi != null ? hi : 1]; let mn = arrMin(a), mx = arrMax(a); if (lo != null) { mn = Math.min(mn, lo); mx = Math.max(mx, hi); } const p = ((mx - mn) || 1) * pad; return [mn - p, mx + p]; };
  const S = [
    { c: COL.temp, w: 1.4, pts: air.map((p) => [p.t, p.temp]), r: rng(air.map((p) => p.temp), .3) },
    { c: COL.rh, w: 1.4, pts: air.map((p) => [p.t, p.rh]), r: rng(air.map((p) => p.rh), .3) },
    { c: COL.w, w: 1.8, pts: wp.map((p) => [p.t, p.w]), r: rng(wp.map((p) => p.w), .12) },
    { c: COL.vpd, w: 2.1, pts: air.map((p) => [p.t, p.vpd]), r: rng(air.map((p) => p.vpd), .2, o.band ? o.band[0] : null, o.band ? o.band[1] : null) },
  ];
  const Y = (v, r) => T + (1 - (v - r[0]) / (r[1] - r[0])) * (H - T - B), rv = S[3].r;
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" style="direction:ltr">';
  nightBands(o.t0, o.t1).forEach((b) => { const a = Math.max(o.t0, b[0]), z = Math.min(o.t1, b[1]); if (z > a) s += '<rect x="' + X(a).toFixed(1) + '" y="' + T + '" width="' + (X(z) - X(a)).toFixed(1) + '" height="' + (H - T - B) + '" fill="var(--night)"/>'; });
  if (o.band) s += '<rect x="' + L + '" y="' + Y(o.band[1], rv).toFixed(1) + '" width="' + (W - L - R) + '" height="' + (Y(o.band[0], rv) - Y(o.band[1], rv)).toFixed(1) + '" fill="' + COL.vpd + '" opacity=".10"/>';
  niceTicks(rv[0], rv[1], 4).forEach((v) => { const y = Y(v, rv).toFixed(1); s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" stroke="var(--grid)"/><text x="' + (L - 5) + '" y="' + y + '" dy="3.5" text-anchor="end" style="fill:' + COL.vpd + ';opacity:.7">' + fmt(v, 1) + '</text>'; });
  const spanD = (o.t1 - o.t0) / DAY, stepH = spanD <= 1.2 ? 6 : spanD <= 2.5 ? 12 : 24, every = Math.max(1, Math.ceil(spanD / (W < 500 ? 5 : 10)));
  const first = new Date(o.t0); first.setMinutes(0, 0, 0); first.setHours(Math.ceil(first.getHours() / stepH) * stepH);
  for (let t = first.getTime(), k = 0; t <= o.t1; t += stepH * 3600000) { const d = new Date(t); if (stepH === 24 && (k++ % every)) continue; s += '<text x="' + X(t).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle">' + (d.getHours() === 0 || stepH === 24 ? dm(t) : hm(t)) + '</text>'; }
  (o.ev || []).filter((e) => e.peakT >= o.t0 && e.peakT <= o.t1).forEach((e) => { const x = X(e.peakT).toFixed(1); s += '<line x1="' + x + '" x2="' + x + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + COL.irr + '" stroke-opacity=".3" stroke-dasharray="3 3"/><circle cx="' + x + '" cy="' + (T - 4) + '" r="3.5" fill="' + COL.irr + '"/>'; });
  S.forEach((se) => { let d = '', prev = null; thin(se.pts, 600).forEach((p) => { if (p[1] == null || !isFinite(p[1])) return; d += (!prev || p[0] - prev > 45 * 60000 ? 'M' : 'L') + X(p[0]).toFixed(1) + ',' + Y(p[1], se.r).toFixed(1); prev = p[0]; }); if (d) s += '<path d="' + d + '" fill="none" stroke="' + se.c + '" stroke-width="' + se.w + '" stroke-linejoin="round"/>'; });
  s += '<line class="cx" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--muted)" stroke-dasharray="3 3" style="display:none"/><rect x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + H + '" fill="transparent"/></svg>';
  el.innerHTML = air.length || wp.length ? s : '<p class="muted small" style="padding:30px 0;text-align:center">אין נתונים בטווח הזה</p>';
  const svg = el.querySelector('svg'); if (!svg) return;
  const hit = svg.lastChild, cx = svg.querySelector('.cx');
  const near = (a, t) => { let b = null, bd = Infinity; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i].t - t); if (d < bd) { bd = d; b = a[i]; } } return bd < 60 * 60000 ? b : null; };
  // the values under the finger are shown in the legend above the chart (o.lg) – nothing floats over the lines
  const mv = (ev) => {
    const r = svg.getBoundingClientRect(), px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) * W / r.width, t = o.t0 + (px - L) / (W - L - R) * (o.t1 - o.t0), a = near(air, t), w = near(wp, t);
    if (!a && !w) return; const x = X((a || w).t);
    cx.setAttribute('x1', x); cx.setAttribute('x2', x); cx.style.display = '';
    if (o.lg) o.lg.innerHTML = legend(a, w ? w.w : null, dm((a || w).t) + ' ' + hm((a || w).t));
    if (o.photos === true) hoverPhoto(el, (a || w).t, x > W / 2 ? 'l' : 'r');
  };
  const out = () => { cx.style.display = 'none'; hidePhoto(el); if (o.lg && o.lgHtml != null) o.lg.innerHTML = o.lgHtml; };
  // pointer events = mouse, finger and pen alike; a finger may still scroll the page up/down (touch-action: pan-y)
  hit.style.touchAction = 'pan-y'; let outT;
  const go = (ev) => { clearTimeout(outT); mv(ev); };
  hit.addEventListener('pointermove', go); hit.addEventListener('pointerdown', go);
  hit.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') out(); });
  ['pointerup', 'pointercancel'].forEach((k) => hit.addEventListener(k, (ev) => { if (ev.pointerType !== 'mouse') outT = setTimeout(out, 2500); }));
}
/** the time range the charts show, kept in this phone. opts = [[hours, label], ...] */
function rangeSeg(el, opts, onChange) {
  let h = store.get('range') || 48; if (!opts.some((o) => o[0] === h)) h = 48;
  const draw = () => { el.innerHTML = opts.map((o) => '<button class="' + (o[0] === h ? 'on' : '') + '" data-h="' + o[0] + '">' + o[1] + '</button>').join(''); el.querySelectorAll('button').forEach((b) => b.onclick = () => { h = +b.dataset.h; store.set('range', h); draw(); onChange(h); }); };
  draw(); return () => h;
}
/* ---------- one measured value, big: chart for a chosen range, min / avg / max, and the numbers as a CSV file ---------- */
/* ---------- the big chart of one parameter: tap any tile → its chart (the last 2 hours first), another range or dates, CSV ----------
   Every metric: name, unit, colour, decimals, and where its points come from:
   of(P)       – from the grow data (station air + scale of the batch), or
   load(days)  – its own data (Seymour, the station sensors ...), [[t, value], ...] */
const SEY_IN1 = 'אינדור 1', SEY_DRAIN = { N: '26f18800-0021-11f1-b902-5ff1ea8c4cf9', S: '35c352f0-0021-11f1-b902-5ff1ea8c4cf9' }, SEY_CLIM = '84901ec0-122a-11f1-b902-5ff1ea8c4cf9';
const MXC = {};                                             // small cache of loaded data, 5 minutes
async function mxGet(k, f) { const c = MXC[k]; if (c && Date.now() - c.at < 5 * 60000) return c.p; const p = f(); MXC[k] = { at: Date.now(), p }; p.catch(() => delete MXC[k]); return p; }
async function seyIn1(days, k) {
  const j = await mxGet('sey' + days, () => api('action=seymour&days=' + days));
  const s = (j.sensors || []).find((x) => String(x.label).indexOf(SEY_IN1) >= 0) || (j.sensors || []).find((x) => (x.points || []).some((p) => p[k] != null));
  return s ? s.points.map((p) => [Date.parse(p.at), p[k]]) : [];
}
async function seyKeys(id, keys, days) {
  const j = await mxGet('sr' + id + keys + days, () => api('action=seyraw&id=' + id + '&keys=' + keys + '&days=' + Math.min(30, days)));
  if (!j.ok) throw new Error(j.error || 'Seymour'); return j.data || {};
}
/** the pH of the irrigation water (the drain's is drainPhOf, below). A reading with no water drawn (the north, often) is drain water left in the cup – left out */
async function seyIrrPh(k, days) {
  const d = await seyKeys(SEY_DRAIN[k], 'irrigationCyclePH,irrigationVolume', days), vol = new Map(d.irrigationVolume || []);
  return (d.irrigationCyclePH || []).filter((p) => vol.get(p[0]) >= 0.1);
}
async function stSensor(dev, id, idx, days, useCal) {
  const [j, st] = await Promise.all([mxGet('ss' + dev + days, () => api('action=sensors&days=' + Math.min(60, days) + '&device=' + encodeURIComponent(dev))), useCal ? mxGet('stations', () => api('action=stations')) : null]);
  const c = useCal && st ? (((st.stations || []).find((x) => x.id === dev) || {}).cal || {})[id] : null;
  return (j.points || []).filter((r) => String(r.id) === String(id)).map((r) => { const v = Number(r.v[idx]); return [Date.parse(r.at), c ? c.a * v + c.b : v]; });
}
/* a Seymour air sensor in the list of the stations (id SEY-…, dev = its full id in Seymour): its readings, averaged so that temperature and humidity share their times */
const seySt = (id) => (((typeof R !== 'undefined' && R.st) || store.get('stations') || {}).stations || []).find((s) => s.id === id && s.dev);
async function plantW(dev, days, k) {
  if (/^SEY-/.test(dev)) { const s = seySt(dev); if (!s) return []; const iv = days <= 3 ? 5 : 30, d = Math.min(30, days);
    const j = await mxGet('ss' + s.dev + d, () => api('action=seyraw&id=' + s.dev + '&keys=airTemperature,airHumidity&days=' + d + '&iv=' + iv));
    return ((j.data || {})[k === 't' ? 'airTemperature' : 'airHumidity'] || []).filter((p) => p[1] != null && isFinite(p[1])); }
  const j = await mxGet('pw' + days, () => api('action=plantweight&days=' + Math.min(120, days)));
  return (j.points || []).filter((p) => p.device === dev && p[k] != null).map((p) => [Date.parse(p.at), Number(p[k])]);
}
const METRICS = {
  vpd:  { name: 'VPD', unit: 'kPa', color: COL.vpd, d: 2, of: (P) => P.air.map((p) => [p.t, p.vpd]), band: 'vpd' },
  temp: { name: 'טמפרטורה', unit: '°C', color: COL.temp, d: 1, of: (P) => P.air.map((p) => [p.t, p.temp]), band: 'temp' },
  rh:   { name: 'לחות', unit: '%', color: COL.rh, d: 0, of: (P) => P.air.map((p) => [p.t, p.rh]), band: 'rh' },
  db:   { name: 'ייבוש (dryback)', unit: '%', color: COL.w, d: 1, of: (P) => P.A.pts.map((p) => [p.t, p.db]), band: 'db' },
  w:    { name: 'משקל', unit: 'g', color: COL.w, d: 0, of: (P) => P.A.pts.map((p) => [p.t, p.w]) },
  leaf: { name: 'VPD עלה · Seymour', unit: 'kPa', color: '#e879f9', d: 2, load: (d) => seyIn1(d, 'vpdLeaf'), band: 'vpd' },
  leaft:{ name: 'טמפ׳ עלה · Seymour', unit: '°C', color: '#e879f9', d: 1, load: (d) => seyIn1(d, 'leaf') },
  ppfd: { name: 'PPFD · Seymour', unit: 'µmol', color: '#f5c400', d: 0, load: (d) => seyIn1(d, 'ppfd') },
  co2:  { name: 'CO₂ · Seymour', unit: 'ppm', color: '#94a3b8', d: 0, load: (d) => seyIn1(d, 'co2') },
  br:   { name: 'יחס כחול : אדום · Seymour', unit: '', color: COL.rh, d: 2, load: async (d) => {
    const D = await seyKeys(SEY_CLIM, 'incomingPurple415nm,incomingBlue445nm,incomingCyan480nm,incomingOrange630nm,incomingRed680nm,PAR', Math.min(d, 7)), T = {};
    Object.keys(D).forEach((k) => D[k].forEach(([t, v]) => { (T[t] = T[t] || {})[k] = v; }));
    return Object.keys(T).map(Number).sort((a, b) => a - b).map((t) => { const v = T[t]; return v.PAR > 20 && v.incomingRed680nm != null ? [t, (v.incomingPurple415nm + v.incomingBlue445nm + v.incomingCyan480nm) / ((v.incomingOrange630nm + v.incomingRed680nm) || 1)] : [t, null]; });
  } },
  drainN: { name: 'EC נקז · צפון (Seymour)', unit: 'mS/cm', color: COL.rh, d: 2, dots: true, load: async (d) => (await seyKeys(SEY_DRAIN.N, 'runoffCycleEC', d)).runoffCycleEC || [] },
  drainS: { name: 'EC נקז · דרום (Seymour)', unit: 'mS/cm', color: COL.rh, d: 2, dots: true, load: async (d) => (await seyKeys(SEY_DRAIN.S, 'runoffCycleEC', d)).runoffCycleEC || [] },
  drainPhN: { name: 'pH השקיה · צפון (Seymour)', unit: 'pH', color: '#e879f9', d: 2, dots: true, load: (d) => seyIrrPh('N', d) },
  drainPhS: { name: 'pH השקיה · דרום (Seymour)', unit: 'pH', color: '#e879f9', d: 2, dots: true, load: (d) => seyIrrPh('S', d) },
  /* the pH of the drain itself: Seymour's runoffPH, one per irrigation (drainPhOf – the same as the monitor) */
  runoffPhN: { name: 'pH נקז · צפון (Seymour)', unit: 'pH', color: '#c084fc', d: 2, dots: true, load: async (d) => { const D = await seyKeys(SEY_DRAIN.N, 'runoffPH,runoffCycleEC', d); return drainPhOf(D.runoffPH, D.runoffCycleEC); } },
  runoffPhS: { name: 'pH נקז · דרום (Seymour)', unit: 'pH', color: '#c084fc', d: 2, dots: true, load: async (d) => { const D = await seyKeys(SEY_DRAIN.S, 'runoffPH,runoffCycleEC', d); return drainPhOf(D.runoffPH, D.runoffCycleEC); } },
  moistS: { name: 'לחות מצע · דרום (Seymour)', unit: '%', color: COL.rh, d: 1, load: async (d) => (await seyKeys(SEY_DRAIN.S, 'soilMoisture', d)).soilMoisture || [] },
  moistN: { name: 'לחות מצע · צפון (Seymour)', unit: '%', color: COL.rh, d: 1, load: async (d) => (await seyKeys(SEY_DRAIN.N, 'soilMoisture', d)).soilMoisture || [] },
};
/** DLI (mol/m² a day) from a PPFD sensor: PPFD × time, summed. Gaps over 15 min count as 15 min (the sensor did not send). */
function dliSum(pts, t0, t1) { let s = 0; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; if (b[0] <= t0 || a[0] >= t1) continue; const dt = Math.min(b[0] - a[0], 15 * 60000) / 1000; s += ((a[1] || 0) + (b[1] || 0)) / 2 * dt; } return s / 1e6; }
async function dliDays(dev, id, days) {
  const pts = (await stSensor(dev, id, 0, days + 1)).filter((p) => p[1] != null && isFinite(p[1])), out = [];
  if (!pts.length) return out;
  const d0 = new Date(pts[0][0]); d0.setHours(0, 0, 0, 0);
  for (let t = d0.getTime(); t < Date.now(); t += DAY) { const v = dliSum(pts, t, t + DAY); if (v > 0) out.push([t + DAY / 2, v]); }
  return out;
}
/* what Seymour measures in every room it knows: field → [name, unit, decimals, colour, group] */
const SEY_F = { vpd: ['VPD', 'kPa', 2, COL.vpd, 'אוויר'], t: ['טמפרטורה', '°C', 1, COL.temp, 'אוויר'], h: ['לחות', '%', 0, COL.rh, 'אוויר'], vpdLeaf: ['VPD עלה', 'kPa', 2, '#e879f9', 'אוויר'], leaf: ['טמפ׳ עלה', '°C', 1, '#e879f9', 'אוויר'], co2: ['CO₂', 'ppm', 0, '#94a3b8', 'אוויר'], ppfd: ['PPFD', 'µmol', 0, '#f5c400', 'קרינה'] };
/** keys made on the spot: st|device|sensorId|value#|cal(1/0)  – a station sensor;  pw|device|w/t/h/v  – a station's weight / air (v = the VPD of its air);
    sey|field|label – a room of Seymour;  sr|C/S/N|field – every reading (1–2 min) of Seymour's climate sensor / south drain / north drain */
function metricOf(key, meta) {
  if (METRICS[key]) return METRICS[key];
  const p = String(key).split('|'), m = meta || {};
  if (p[0] === 'sr') return seyRawMetric(p[1], p[2]);
  if (p[0] === 'st') return { name: m.n || ('חיישן ' + p[2]) + ' · ' + p[1], unit: m.u || '', color: m.c || COL.vpd, d: m.d != null ? +m.d : 2, load: (d) => stSensor(p[1], p[2], +p[3] || 0, d, p[4] === '1') };
  if (p[0] === 'dli') return { name: 'DLI · ' + (m.n || p[1]), unit: 'mol/m²', color: '#f5c400', d: 1, dots: true, load: (d) => dliDays(p[1], p[2], d) };
  if (p[0] === 'pw') { const n = { w: ['משקל', 'g', 0, COL.w], t: ['טמפרטורה', '°C', 1, COL.temp], h: ['לחות', '%', 0, COL.rh], v: ['VPD', 'kPa', 2, COL.vpd] }[p[2]] || ['?', '', 1, COL.w], sy = seySt(p[1]); return { name: n[0] + ' · ' + (sy ? [sy.room, sy.spot].filter(Boolean).join(' · ') || sy.id : p[1]), gap: sy ? 150 * 60000 : 0, tgt: p[1] === PROP_ST ? () => { const q = propNow(store.get('hub')); return q && q.open ? q[{ t: 'temp', h: 'rh', v: 'vpd' }[p[2]]] : null; } : null, unit: n[1], color: n[3], d: n[2], load: p[2] !== 'v' ? (d) => plantW(p[1], d, p[2])
    : async (d) => { const [T, H] = await Promise.all([plantW(p[1], d, 't'), plantW(p[1], d, 'h')]), h = new Map(H); return T.filter((x) => h.has(x[0])).map((x) => [x[0], vpdOf(x[1], h.get(x[0]))]); } }; }
  if (p[0] === 'sey' && SEY_F[p[1]]) { const n = SEY_F[p[1]], lab = p.slice(2).join('|'); return { name: n[0] + ' · ' + lab + ' (Seymour)', unit: n[1], color: n[3], d: n[2], load: async (d) => { const j = await mxGet('sey' + d, () => api('action=seymour&days=' + d)), s = (j.sensors || []).find((x) => x.label === lab); return s ? s.points.map((x) => [Date.parse(x.at), x[p[1]]]) : []; } }; }
  return null;
}
/** opens the big view of a metric. ph = the targets in force (for the green band). */
/* ---------- notes on the charts: a moment and a text ("added 2 big dehumidifiers"), per room – on every chart of the room,
   or only on the chart it was written on ---------- */
const NOTES = { room: null, list: null, at: 0 };
const noteRoom = () => { try { return new URLSearchParams(location.search).get('r') || store.get('lastRoom') || ''; } catch (e) { return ''; } };
async function notesLoad(force) {
  const room = noteRoom();
  if (!force && NOTES.room === room && NOTES.list && Date.now() - NOTES.at < 2 * 60000) return NOTES.list;
  try { const j = await api('action=chartnotes&room=' + encodeURIComponent(room)); NOTES.room = room; NOTES.list = j.notes || []; NOTES.at = Date.now(); } catch (e) { NOTES.list = NOTES.list || []; }
  return NOTES.list;
}
const notesIn = (t0, t1, key) => (NOTES.list || []).filter((n) => n.t <= t1 && (n.t2 || n.t) >= t0 && (!n.keys || !n.keys.length || !key || n.keys.includes(key)));
/* the conditions in the room at a note's time (its period, or ±15 min around a single moment): air from our station,
   CO₂ and light from Seymour, and the last tank fill before it – saved with the note, so it reads later as "what was then" */
async function noteCond(t, t2) {
  const a = t2 ? Math.min(t, t2) : t - 15 * 60000, b = t2 ? Math.max(t, t2) : t + 15 * 60000, d = Math.min(30, Math.ceil((Date.now() - a) / DAY) + 1), C = {};
  const avgIn = (L) => { const v = (L || []).filter((p) => p[0] >= a && p[0] <= b && p[1] != null && isFinite(p[1])).map((p) => +p[1]); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  try { const g = await mxGet('grow' + d, () => api('action=grow&days=' + d)), P = (g.points || []).filter((p) => p.t != null && p.h != null);
    C.temp = avgIn(P.map((p) => [Date.parse(p.at), p.t])); C.rh = avgIn(P.map((p) => [Date.parse(p.at), p.h])); if (C.temp != null && C.rh != null) C.vpd = vpdOf(C.temp, C.rh); } catch (e) {}
  try { C.co2 = avgIn(await seyIn1(d, 'co2')); C.ppfd = avgIn(await seyIn1(d, 'ppfd')); } catch (e) {}
  try { const B = (await eldarLoad(d)).filter((x) => x.t <= b && x.ec >= 0.4), f = B[B.length - 1];   /* a fertigation fill (not a water-only one) */ if (f) { C.ec = f.ec; C.ph = f.ph; if (f.ppm) C.fe = f.ppm.Fe; } } catch (e) {}
  Object.keys(C).forEach((k) => { if (C[k] == null || !isFinite(C[k])) delete C[k]; else C[k] = Math.round(C[k] * 100) / 100; });
  return C;
}
const COND_TX = [['temp', '°', 1, ''], ['rh', '%', 0, ''], ['vpd', '', 2, 'VPD '], ['co2', '', 0, 'CO₂ '], ['ppfd', '', 0, 'PPFD '], ['ec', '', 2, 'EC '], ['ph', '', 2, 'pH '], ['fe', '', 2, 'Fe ']];
const condText = (c) => c ? COND_TX.filter((x) => c[x[0]] != null).map((x) => x[3] + fmt(c[x[0]], x[2]) + x[1]).join(' · ') : '';
const noteWhen = (n) => dm(n.t) + ' ' + hm(n.t) + (n.t2 ? '–' + (dayKey(n.t2) === dayKey(n.t) ? '' : dm(n.t2) + ' ') + hm(n.t2) : '');
/* the scales of the grow room. A "restart of the scale" note belongs to one of them (n.scale); an old note without it counts for the main scale */
const SCALES = [['M5-grow', 'משקל 1'], ['M5-scale2', 'משקל 2']];
const mainScale = () => (typeof R !== 'undefined' && R.grow && R.grow.cycle && R.grow.cycle.scale) || 'M5-grow';
/** the time of the last restart of this scale (0 = none): nothing it measured before counts */
const resetAt = (dev) => (NOTES.list || []).filter((n) => n.reset && n.t <= Date.now() && (n.scale || mainScale()) === dev).reduce((m, n) => Math.max(m, n.t), 0);
/* quick marks: a note whose text begins with one of these is of that kind, with its own icon and colour on the charts.
   The server keeps only the text, so the kind is read from the beginning of the text */
const NOTE_KINDS = [['drain', '💧', '#3b8cff', 'נקז ראשון דרום', ['💧', 'נקז ראשון']], ['formula', '🧪', '#9d8cff', 'שינוי נוסחת דישון', ['🧪', 'שינוי נוסחת דישון']]];
/** 'drain' | 'formula' | '' */
const noteKind = (n) => { const tx = String((n && n.text) || '').trim(), k = NOTE_KINDS.find((x) => x[4].some((p) => tx.startsWith(p))); return k ? k[0] : ''; };
/** { i: the icon, c: the colour, kind } of a note on a chart */
const noteIcon = (n) => { const k = NOTE_KINDS.find((x) => x[0] === noteKind(n)); return k ? { i: k[1], c: k[2], kind: k[0] } : { i: '📝', c: '#f5b942', kind: '' }; };
/* end quick marks */
/** the list of the notes of a chart + "add a note" (box = an element; key = this chart; redraw = draws the chart again) */
function notesBox(box, key, t0, t1, redraw) {
  const L = notesIn(t0, t1, key), pad = (n) => String(n).padStart(2, '0'), nowLocal = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  box.innerHTML = (L.length ? '<div class="small" style="margin:6px 0 4px">' + L.map((n, k) => '<div style="display:flex;gap:6px;align-items:baseline;padding:3px 0;border-bottom:1px solid var(--line)"><b style="color:' + noteIcon(n).c + '">' + noteIcon(n).i + (k + 1) + '</b><span class="muted">' + noteWhen(n) + '</span><span style="flex:1">' + (n.reset ? '⚖️ ' + (n.scale ? esc((SCALES.find((x) => x[0] === n.scale) || [0, n.scale])[1]) + ' · ' : '') : '') + esc(n.text) + (n.cond && condText(n.cond) ? '<br><span class="muted" style="font-size:11.5px">📊 ' + condText(n.cond) + '</span>' : '') + (n.keys && n.keys.length ? ' <span class="muted">(רק בגרף הזה)</span>' : '') + (n.by ? ' <span class="muted">· ' + esc(n.by) + '</span>' : '') + '</span>' +
    ((isManager() || (USER && n.by === USER.name)) ? '<button class="linkbtn" data-ndel="' + esc(n.id) + '" style="background:none;border:0;color:var(--muted);cursor:pointer" aria-label="מחק הערה">✕</button>' : '') + '</div>').join('') + '</div>' : '') +
    '<div data-nbtns style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px"><button class="btn" data-nadd>📝 הוסף הערה לגרף</button>' + NOTE_KINDS.map((x) => '<button class="btn" data-nquick="' + x[0] + '" style="border-color:' + x[2] + '">' + x[1] + ' ' + x[3] + '</button>').join('') + '</div><div data-nform hidden style="margin-top:6px;display:grid;gap:6px">' +
    '<label class="small">מתי<input type="datetime-local" data-nt style="font:inherit;color:var(--ink);background:var(--card2);border:1px solid var(--line);border-radius:8px;padding:6px;margin-inline-start:6px"></label>' +
    '<label class="small">עד (לא חובה – לפרק זמן)<input type="datetime-local" data-nt2 style="font:inherit;color:var(--ink);background:var(--card2);border:1px solid var(--line);border-radius:8px;padding:6px;margin-inline-start:6px"></label>' +
    '<textarea data-ntx rows="2" maxlength="300" placeholder="מה קרה? למשל: הוכנסו 2 יבשנים גדולים לחדר" style="font:inherit;color:var(--ink);background:var(--card2);border:1px solid var(--line);border-radius:8px;padding:6px"></textarea>' +
    '<label class="small"><input type="checkbox" data-ncond checked> 📊 לצרף את התנאים באותו זמן (טמפ׳, לחות, VPD, CO₂, PPFD, EC, pH, ברזל)</label><label class="small"><input type="checkbox" data-nonly> רק בגרף הזה (בלי סימון – יופיע בכל הגרפים של החדר)</label><label class="small"><input type="checkbox" data-nreset> ⚖️ התחלה מחדש של המשקל (הוחלף הצמח / הוזז העציץ) – מה שנמדד לפני הרגע הזה לא נכנס לחישובי הייבוש</label><label class="small" data-nscw hidden>איזה משקל?<select data-nsc style="font:inherit;color:var(--ink);background:var(--card2);border:1px solid var(--line);border-radius:8px;padding:6px;margin-inline-start:6px"><option value="">לבחור…</option>' + SCALES.map((x) => '<option value="' + x[0] + '">' + x[1] + '</option>').join('') + '</select></label><div style="display:flex;gap:6px"><button class="btn primary" data-nsave>שמור</button><button class="btn" data-ncancel>ביטול</button><span class="muted small" data-nmsg></span></div></div>';
  const q = (a) => box.querySelector('[' + a + ']');
  const open = (tx) => { q('data-nform').hidden = false; q('data-nbtns').hidden = true; q('data-nt').value = nowLocal(); const a = q('data-ntx'); if (tx != null) a.value = tx; a.focus(); try { a.setSelectionRange(a.value.length, a.value.length); } catch (e) {} };
  q('data-nadd').onclick = () => open();
  box.querySelectorAll('[data-nquick]').forEach((b) => b.onclick = () => { const k = NOTE_KINDS.find((x) => x[0] === b.dataset.nquick); open(k[1] + ' ' + k[3] + ' – '); });
  q('data-ncancel').onclick = () => { q('data-nform').hidden = true; q('data-nbtns').hidden = false; };
  q('data-nreset').onchange = () => { q('data-nscw').hidden = !q('data-nreset').checked; };
  q('data-nsave').onclick = async () => {
    const t = Date.parse(q('data-nt').value), t2v = Date.parse(q('data-nt2').value), t2 = isFinite(t2v) && t2v > t ? t2v : null, text = q('data-ntx').value.trim().replace(/\s*–$/, ''); if (!isFinite(t) || !text) { q('data-nmsg').textContent = 'צריך זמן וטקסט'; return; }
    const reset = q('data-nreset').checked, scale = reset ? q('data-nsc').value : ''; if (reset && !scale) { q('data-nmsg').textContent = 'לבחור איזה משקל'; return; }
    q('data-nmsg').textContent = q('data-ncond').checked ? 'אוסף את התנאים…' : 'שומר…';
    const cond = q('data-ncond').checked ? await noteCond(t, t2).catch(() => null) : null; q('data-nmsg').textContent = 'שומר…';
    try { await apiPost({ action: 'chartnote', room: noteRoom(), t, t2, cond, text, keys: q('data-nonly').checked ? [key] : [], reset, scale, by: USER ? USER.name : '' }); track('note', key); await notesLoad(true); redraw(); }
    catch (e) { q('data-nmsg').textContent = 'לא נשמר – ' + e.message; }
  };
  box.querySelectorAll('[data-ndel]').forEach((b) => b.onclick = async () => { if (!confirm('למחוק את ההערה?')) return; try { await apiPost({ action: 'chartnote', del: b.dataset.ndel }); await notesLoad(true); redraw(); } catch (e) { alert(e.message); } });
}
/* room = the room it was measured in, when it may not be the page's: the notes belong to the page's room, so another room's chart has none */
function openMetric(key, ph, meta, room) {
  const M = metricOf(key, meta), nt = room == null || room === noteRoom(); if (!M) return;
  track('chart', key);
  const ov = document.createElement('div'); ov.className = 'mx';
  ov.innerHTML = '<div class="mxb"><div class="mxh"><b><span class="dot" style="background:' + M.color + '"></span>' + esc(M.name) + ' <small>' + esc(M.unit) + '</small></b><span class="fl"></span><button class="icon-btn" data-x aria-label="סגור">✕</button></div>' +
    '<div class="seg rng" id="mxR"></div><div class="mxd" id="mxD" hidden><label>מ<input type="date" id="mxF"></label><label>עד<input type="date" id="mxT"></label><button class="btn" id="mxGo">הצג</button></div>' +
    '<div class="mxv" id="mxV">טוען…</div><div class="chart" id="mxC"></div><div id="mxN"></div><div class="mxs" id="mxS"></div>' +
    '<div class="links"><button class="btn primary" id="mxCsv">⬇ ייצוא CSV</button></div></div>';
  document.body.appendChild(ov); document.body.style.overflow = 'hidden';
  const close = () => mxClose(ov);
  ov.onclick = (e) => { if (e.target === ov || e.target.closest('[data-x]')) close(); };
  let pts = [], H = 2, from = null, to = null, loadedDays = 0;           // H = hours back from now; from/to = chosen dates (ms)
  const opts = [[2, '2 שע׳'], [6, '6 שע׳'], [12, '12 שע׳'], [24, '24 שע׳'], [48, 'יומיים'], [168, 'שבוע'], [720, '30 יום'], [0, '📅 תאריכים']];
  const range = () => from != null ? [from, to] : [Date.now() - H * 3600000, Date.now()];
  const seg = () => { $('mxR').innerHTML = opts.map((o) => '<button class="' + ((o[0] === 0 ? from != null : from == null && o[0] === H) ? 'on' : '') + '" data-h="' + o[0] + '">' + o[1] + '</button>').join('');
    $('mxR').querySelectorAll('button').forEach((b) => b.onclick = () => { const h = +b.dataset.h; track('range', key, b.textContent); if (!h) { $('mxD').hidden = false; return; } H = h; from = to = null; $('mxD').hidden = true; seg(); load(); }); };
  const today = dayKey(Date.now()); $('mxT').value = today; $('mxF').value = dayKey(Date.now() - 7 * DAY); $('mxF').max = $('mxT').max = today;
  $('mxGo').onclick = () => { const f = Date.parse($('mxF').value + 'T00:00'), t = Date.parse($('mxT').value + 'T23:59:59'); if (!isFinite(f) || !isFinite(t) || t <= f) return; from = f; to = Math.min(t, Date.now()); seg(); load(); };
  const draw = () => {
    const [t0, t1] = range(), P2 = pts.filter((p) => p[0] >= t0 && p[0] <= t1 && p[1] != null && isFinite(p[1])), v = P2.map((p) => p[1]);
    if (nt) notesBox($('mxN'), key, t0, t1, draw);
    if (!v.length) { $('mxC').innerHTML = ''; $('mxV').textContent = 'אין נתונים בטווח הזה'; $('mxS').innerHTML = ''; return; }
    const mn = arrMin(v), mx = arrMax(v), avg = v.reduce((a, b) => a + b, 0) / v.length, pad = (mx - mn) * 0.1 || Math.abs(mx) * 0.05 || 1, b = M.tgt ? M.tgt() : ph && M.band && ph[M.band];
    const lo = Math.min(mn, b ? b[0] : mn) - pad, hi = Math.max(mx, b ? b[1] : mx) + pad, last = P2[P2.length - 1];
    $('mxV').innerHTML = '<b>' + fmt(last[1], M.d) + '</b> ' + esc(M.unit) + ' <span class="muted small">' + dm(last[0]) + ' ' + hm(last[0]) + (from == null && Date.now() - last[0] > 30 * 60000 && !M.dots ? ' · ⚠ ' + ago(last[0]) : '') + '</span>';
    chart($('mxC'), { t0, t1, notes: nt ? notesIn(t0, t1, key) : [], height: Math.min(360, Math.max(220, window.innerHeight * 0.4)), tip: false, yl: { min: lo, max: hi, fmt: (x) => fmt(x, M.d) }, bands: b ? [[b[0], b[1], 'color-mix(in srgb, var(--green) 14%, transparent)']] : [],
      series: [{ pts: P2, color: M.color, gap: M.dots ? 4 * DAY : M.gap || 40 * 60000, width: 2 }],
      markers: M.dots ? P2.map((p) => ({ t: p[0], color: M.color })) : undefined,
      onHover: (t) => { let best = null, bd = Infinity; P2.forEach((p) => { const d = Math.abs(p[0] - t); if (d < bd) { bd = d; best = p; } }); if (!best) return null; $('mxV').innerHTML = '<b>' + fmt(best[1], M.d) + '</b> ' + esc(M.unit) + ' <span class="muted small">' + dm(best[0]) + ' ' + hm(best[0]) + '</span>'; return { t: best[0], v: best[1] }; } });
    const inB = b ? v.filter((x) => x >= b[0] && x <= b[1]).length / v.length * 100 : null;
    $('mxS').innerHTML = [['מינימום', fmt(mn, M.d)], ['ממוצע', fmt(avg, M.d)], ['מקסימום', fmt(mx, M.d)]].concat(inB != null ? [['בטווח היעד', fmt(inB) + '%']] : []).concat([['מדידות', v.length]]).map((x) => '<div><small>' + x[0] + '</small><b>' + x[1] + '</b></div>').join('');
  };
  const load = async () => {
    const [t0] = range(), days = Math.max(1, Math.ceil((Date.now() - t0) / DAY) + 1);
    if (days <= loadedDays) { draw(); return; }
    $('mxV').textContent = 'טוען…';
    try {
      if (M.load) pts = (await M.load(days)).filter((p) => p && isFinite(p[0])).sort((a, b) => a[0] - b[0]);
      else { const j = await api('action=grow&days=' + Math.min(120, days)); pts = M.of(plantNow(j.points || [], j.cycle || {})); }
      loadedDays = days; draw();
    } catch (e) { $('mxV').textContent = 'לא נטען – ' + e.message; }
  };
  $('mxCsv').onclick = () => {
    const [t0, t1] = range(), rows = pts.filter((p) => p[0] >= t0 && p[0] <= t1 && p[1] != null);
    const pad2 = (n) => String(n).padStart(2, '0'), loc = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
    const csv = '﻿' + 'time,' + M.name.replace(/,/g, ' ') + (M.unit ? ' (' + M.unit + ')' : '') + '\n' + rows.map((p) => loc(p[0]) + ',' + (+p[1]).toFixed(M.d + 1)).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'bci_' + String(key).replace(/[^\w]+/g, '_') + '_' + dayKey(t0) + '_' + dayKey(t1) + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  seg(); load(); if (nt) notesLoad().then(() => { if (pts.length) draw(); });
}
/** several metrics on one chart and one time axis. Every line is drawn on its own scale (its min..max over the range),
    the hover shows all the real values at that moment. items: [{key, meta}] */
const MULTI_COL = ['#3ddc97', '#f5b942', '#22c3e6', '#e879f9', '#ff7a00', '#9d8cff', '#e0202a', '#3b8cff', '#c6b200', '#94a3b8'];
function openMulti(items, ph) {
  const L = items.map((it, i) => { const M = metricOf(it.key, it.meta); return M ? { key: it.key, M, color: MULTI_COL[i % MULTI_COL.length], pts: [] } : null; }).filter(Boolean);
  if (!L.length) return; if (L.length === 1) return openMetric(L[0].key, ph, items[0].meta);
  track('multichart', L.map((x) => x.key).join('+'));
  const ov = document.createElement('div'); ov.className = 'mx';
  ov.innerHTML = '<div class="mxb"><div class="mxh"><b>' + L.length + ' גרפים משותפים</b><span class="fl"></span><button class="icon-btn" data-x aria-label="סגור">✕</button></div>' +
    '<div class="seg rng" id="muR"></div><div class="mxd" id="muD" hidden><label>מ<input type="date" id="muF"></label><label>עד<input type="date" id="muT"></label><button class="btn" id="muGo">הצג</button></div>' +
    '<div class="mul" id="muL"></div><div class="chart" id="muC"></div><div id="muN"></div><div class="muted small" id="muW" style="margin-top:6px">כל קו בסקאלה שלו – הגובה מראה מגמה, הערכים האמיתיים בכרטיסים למעלה</div></div>';
  document.body.appendChild(ov); document.body.style.overflow = 'hidden';
  const close = () => mxClose(ov);
  ov.onclick = (e) => { if (e.target === ov || e.target.closest('[data-x]')) close(); };
  let H = 24, from = null, to = null, loadedDays = 0;
  const opts = [[2, '2 שע׳'], [6, '6 שע׳'], [12, '12 שע׳'], [24, '24 שע׳'], [48, 'יומיים'], [168, 'שבוע'], [720, '30 יום'], [0, '📅 תאריכים']];
  const range = () => from != null ? [from, to] : [Date.now() - H * 3600000, Date.now()];
  const seg = () => { $('muR').innerHTML = opts.map((o) => '<button class="' + ((o[0] === 0 ? from != null : from == null && o[0] === H) ? 'on' : '') + '" data-h="' + o[0] + '">' + o[1] + '</button>').join('');
    $('muR').querySelectorAll('button').forEach((b) => b.onclick = () => { const h = +b.dataset.h; if (!h) { $('muD').hidden = false; return; } H = h; from = to = null; $('muD').hidden = true; seg(); load(); }); };
  const today = dayKey(Date.now()); $('muT').value = today; $('muF').value = dayKey(Date.now() - 7 * DAY); $('muF').max = $('muT').max = today;
  $('muGo').onclick = () => { const f = Date.parse($('muF').value + 'T00:00'), t = Date.parse($('muT').value + 'T23:59:59'); if (!isFinite(f) || !isFinite(t) || t <= f) return; from = f; to = Math.min(t, Date.now()); seg(); load(); };
  const near = (P, t, max) => { let b = null, bd = max; P.forEach((p) => { const d = Math.abs(p[0] - t); if (d < bd) { bd = d; b = p; } }); return b; };
  const cards = (vals, t) => { $('muL').innerHTML = L.map((x, i) => '<div class="mui"><span class="dot" style="background:' + x.color + '"></span><small>' + esc(x.M.name) + '</small><b class="num">' + (vals[i] ? fmt(vals[i][1], x.M.d) : '—') + '</b> <small>' + esc(x.M.unit) + '</small></div>').join('') +
    (t ? '<div class="mui muted small" style="align-self:center">' + dm(t) + ' ' + hm(t) + '</div>' : ''); };
  const draw = () => {
    const [t0, t1] = range(), series = [], inR = L.map((x) => x.pts.filter((p) => p[0] >= t0 && p[0] <= t1 && p[1] != null && isFinite(p[1])));
    inR.forEach((P, i) => {
      if (!P.length) return; const v = P.map((p) => p[1]), mn = arrMin(v), mx = arrMax(v), sp = mx - mn || Math.abs(mx) || 1;
      series.push({ pts: P.map((p) => [p[0], (p[1] - mn) / sp * 0.9 + 0.05]), color: L[i].color, width: 2, gap: L[i].M.dots ? 4 * DAY : L[i].M.gap || 40 * 60000 });
    });
    cards(inR.map((P) => P[P.length - 1]), null);
    if (!series.length) { $('muC').innerHTML = '<div class="msg">אין נתונים בטווח הזה</div>'; return; }
    if ($('muN')) notesBox($('muN'), 'multi', t0, t1, draw);
    chart($('muC'), { t0, t1, notes: notesIn(t0, t1, 'multi'), height: Math.min(380, Math.max(230, window.innerHeight * 0.42)), tip: false, yl: { min: 0, max: 1, fmt: () => '' }, series,
      onHover: (t) => { const vals = inR.map((P, i) => near(P, t, L[i].M.dots ? 2 * DAY : 45 * 60000)); cards(vals, t); return { t, v: 0.5 }; } });
  };
  const load = async () => {
    const [t0] = range(), days = Math.max(1, Math.ceil((Date.now() - t0) / DAY) + 1);
    if (days <= loadedDays) { draw(); return; }
    $('muC').innerHTML = '<div class="msg">טוען…</div>';
    let G = null;
    await Promise.all(L.map(async (x) => {
      try {
        if (x.M.load) x.pts = (await x.M.load(days)).filter((p) => p && isFinite(p[0])).sort((a, b) => a[0] - b[0]);
        else { G = G || api('action=grow&days=' + Math.min(120, days)); const j = await G; x.pts = x.M.of(plantNow(j.points || [], j.cycle || {})); }
      } catch (e) { x.pts = []; }
    }));
    loadedDays = days; draw();
  };
  seg(); load();
}
/** the trays of propagation: place, batch, days since sticking, weight and dryback today, rooting %. Sortable by tapping a column. */
async function openTrayList(sortBy) {
  track('traylist', sortBy || '');
  const ov = document.createElement('div'); ov.className = 'mx';
  ov.innerHTML = '<div class="mxb"><div class="mxh"><b>🌱 מגשים בריבוי</b><span class="fl"></span><button class="icon-btn" data-x aria-label="סגור">✕</button></div><div class="muted small" id="tlS">טוען…</div><div id="tlT" style="overflow-x:auto;margin-top:8px"></div></div>';
  document.body.appendChild(ov); document.body.style.overflow = 'hidden';
  ov.onclick = (e) => { if (e.target === ov || e.target.closest('[data-x]')) mxClose(ov); };
  let J; try { J = await api('action=traysnow'); } catch (e) { $('tlS').textContent = 'לא נטען – ' + e.message; return; }
  const T = J.trays || [], lim = J.limit || 20; let key = sortBy || 'db', dir = -1;
  const cols = [['place', 'מקום'], ['tray', 'מגש'], ['day', 'יום'], ['w', 'משקל'], ['db', 'ייבוש'], ['rootPct', 'השרשה'], ['batch', 'אצווה']];
  const draw = () => {
    const L = T.slice().sort((a, b) => { const x = a[key], y = b[key]; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'string' ? String(x).localeCompare(String(y), 'he', { numeric: true }) : x - y) * dir; });
    const w = T.filter((t) => t.today).length, need = T.filter((t) => t.today && t.db != null && t.db >= lim && t.irr !== 'Yes').length;
    $('tlS').textContent = w + ' מתוך ' + T.length + ' נשקלו היום' + (need ? ' · ' + need + ' מעל ' + lim + '% ייבוש' : '') + ' · לחיצה על כותרת = מיון';
    $('tlT').innerHTML = '<table class="ftab trl"><thead><tr>' + cols.map((c) => '<th data-k="' + c[0] + '" style="cursor:pointer">' + c[1] + (key === c[0] ? (dir < 0 ? ' ▾' : ' ▴') : '') + '</th>').join('') + '</tr></thead><tbody>' +
      L.map((t) => { const hot = t.db != null && t.db >= lim, irr = t.irr === 'Yes';
        return '<tr' + (t.today ? '' : ' style="opacity:.55"') + '><td>' + esc(t.place) + '</td><td class="num">' + esc(t.tray) + '</td><td class="num">' + (t.day != null ? t.day : '—') + '</td>' +
          '<td class="num">' + (t.w != null ? fmt(t.w) + ' g' : '—') + (t.today ? '' : '<br><small class="muted">' + (t.wDay ? t.wDay.slice(8, 10) + '.' + t.wDay.slice(5, 7) : 'לא נשקל') + '</small>') + '</td>' +
          '<td class="num" style="' + (hot && !irr ? 'color:var(--red);font-weight:700' : '') + '">' + (t.db != null ? fmt(t.db, 1) + '%' : '—') + (irr && t.today ? ' 💧' : '') + '</td>' +
          '<td class="num">' + (t.rootPct != null ? fmt(t.rootPct) + '%<br><small class="muted">' + t.rooted + '/' + t.counted + '</small>' : '<small class="muted">' + (t.n ? t.n + ' ייחורים' : '—') + '</small>') + '</td>' +
          '<td class="small">' + esc(String(t.batch || '').replace(/^Batch /, '')) + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<div class="muted small" style="margin-top:8px">ייבוש = מהמשקל המלא אחרי ההשקיה האחרונה · 💧 = הושקה היום · שורה חיוורת = עוד לא נשקל היום</div>';
    $('tlT').querySelectorAll('th[data-k]').forEach((th) => th.onclick = () => { if (key === th.dataset.k) dir = -dir; else { key = th.dataset.k; dir = ['place', 'tray', 'batch'].includes(key) ? 1 : -1; } draw(); });
  };
  draw();
}
/* ---------- stations: long press on a station chip = choose its room ---------- */
function stationChips(box, list, all, onSaved) {
  if (!isManager()) { box.innerHTML = ''; return; }
  box.innerHTML = list.map((s) => { const off = !s.last || Date.now() - Date.parse(s.last) > 20 * 60000;
    return '<span class="stc' + (off ? ' off' : '') + '" data-st="' + esc(s.id) + '" title="לחיצה ארוכה = שיוך לחדר">📡 ' + esc(s.dev ? [s.room, s.spot, 'Seymour'].filter(Boolean).join(' · ') : (s.spot ? s.spot + ' · ' : '') + s.id) + '</span>'; }).join('');
  box.querySelectorAll('[data-st]').forEach((el) => {
    let tm = null; const st = list.find((x) => x.id === el.dataset.st);
    const open = () => { if (navigator.vibrate) navigator.vibrate(25); roomPicker(st, all, onSaved); };
    el.addEventListener('pointerdown', () => { clearTimeout(tm); tm = setTimeout(open, 480); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => el.addEventListener(ev, () => clearTimeout(tm)));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); clearTimeout(tm); open(); });
  });
}
function roomPicker(st, all, onSaved) {
  const rooms = [...new Set((all || []).map((s) => String(s.room || '')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'he', { numeric: true }));
  const nm = (r) => /^\d+$/.test(r) ? 'חדר ' + r : r;
  const ov = document.createElement('div'); ov.className = 'mx';
  ov.innerHTML = '<div class="mxb" style="max-width:420px"><div class="mxh"><b>📡 ' + esc(st.id) + '</b><span class="fl"></span><button class="icon-btn" data-x aria-label="סגור">✕</button></div>' +
    '<div class="muted small">באיזה חדר התחנה?' + (st.room ? ' עכשיו: ' + esc(nm(st.room)) : '') + '</div><div class="rp">' +
    rooms.map((r) => '<button class="btn' + (r === st.room ? ' primary' : '') + '" data-r="' + esc(r) + '">' + esc(nm(r)) + '</button>').join('') + '</div>' +
    '<div class="rp"><input id="rpNew" placeholder="חדר חדש…"><button class="btn" id="rpAdd">הוסף</button></div>' +
    '<div class="rp"><label class="muted small">מקום בחדר <input id="rpSpot" value="' + esc(st.spot || '') + '"></label></div>' +
    '<div class="rp"><button class="btn" data-r="">בלי חדר</button><button class="btn" id="rpHide">' + (st.hidden ? 'הצג שוב' : 'הסתר תחנה') + '</button></div><div class="msg" id="rpMsg"></div></div>';
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.onclick = (e) => { if (e.target === ov || e.target.closest('[data-x]')) close(); };
  const save = async (room, hidden) => {
    ov.querySelector('#rpMsg').textContent = 'שומר…';
    try { const j = await apiPost({ action: 'savestation', id: st.id, name: st.name || '', room, spot: ov.querySelector('#rpSpot').value.trim(), hidden: hidden != null ? hidden : !!st.hidden });
      store.set('stations', j); track('stationroom', room); close(); if (onSaved) onSaved(j); }
    catch (e) { ov.querySelector('#rpMsg').textContent = 'לא נשמר – ' + e.message; }
  };
  ov.querySelectorAll('[data-r]').forEach((b) => b.onclick = () => save(b.dataset.r));
  ov.querySelector('#rpAdd').onclick = () => { const v = ov.querySelector('#rpNew').value.trim(); if (v) save(v); };
  ov.querySelector('#rpHide').onclick = () => save(st.room || '', !st.hidden);
}
/** makes the metric tiles of a box open the big view: tiles carry data-m="vpd|temp|rh|db|w" */
function metricTiles(box, ph) { window.PH_NOW = ph; box.querySelectorAll('[data-m]').forEach((el) => { el.style.cursor = 'pointer'; el.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openMetric(el.dataset.m, ph); }; }); }
/* every other tile in the app: its name tells which chart it opens (a tile can also say it itself with data-chart="key").
   Done for all pages at once – tiles drawn later are picked up as they appear. */
const TILE_CHART = { 'VPD': 'vpd', 'VPD אוויר': 'vpd', 'טמפרטורה': 'temp', 'טמפ׳': 'temp', 'טמפ׳ · לחות': 'temp', 'לחות': 'rh', 'ייבוש': 'db', 'ייבוש (דרייבק)': 'db', 'ייבוש מקס׳': 'db', 'משקל': 'w',
  'VPD עלה': 'leaf', 'טמפ׳ עלה': 'leaft', 'PPFD': 'ppfd', 'CO2': 'co2', 'CO₂': 'co2', 'כחול : אדום': 'br', 'EC נקז צפון': 'drainN', 'EC נקז דרום': 'drainS', 'לחות מצע': 'moistS' };
function tileLabel(el) { const l = el.querySelector('.l'); return l ? l.textContent.replace(/\s+/g, ' ').trim() : ''; }
function chartify(root) {
  (root || document).querySelectorAll('.tile:not([data-chart]):not([data-nochart]), .k:not([data-m]):not([data-chart]):not([data-nochart])').forEach((el) => {
    if (el.closest('[data-nochart]')) { el.dataset.nochart = '1'; return; }
    const l = tileLabel(el), tr = window.i18nTr, k = TILE_CHART[l] || (tr && TILE_CHART[Object.keys(TILE_CHART).find((x) => tr(x) === l)]); if (!k) { el.dataset.nochart = '1'; return; }
    el.dataset.chart = k;
  });
  (root || document).querySelectorAll('[data-chart]').forEach((el) => { if (!el.classList.contains('chartable')) { el.classList.add('chartable'); el.setAttribute('role', 'button'); el.title = 'גרף מורחב'; } });
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-chart]'); if (!el || e.target.closest('a,button,input,select,label')) return;
  e.preventDefault(); openMetric(el.dataset.chart, window.PH_NOW || null, { n: el.dataset.chartN, u: el.dataset.chartU, d: el.dataset.chartD, c: el.dataset.chartC });
});
(function watchTiles() {
  let q = false; const go = () => { q = false; try { chartify(document); } catch (e) {} };
  const mo = new MutationObserver(() => { if (!q) { q = true; requestAnimationFrame(go); } });
  const start = () => { mo.observe(document.body, { childList: true, subtree: true }); go(); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();

/* ---------- areas of the app (side rail on wide screens, carousel on the home page), the order / hidden ones from the settings ---------- */
const AREAS = [
  { id: 'home',  icon: '🏠', name: 'בית',    href: 'start.html', pages: ['start.html', 'index.html', ''], sub: '' },
  { id: 'mgmt',  icon: '🗂️', name: 'ניהול',  href: 'mgmt.html', pages: ['mgmt.html'], sub: 'משימות · CannaFlow', c: '#f5b942' },
  { id: 'prop',  icon: '🌱', name: 'ריבוי',  href: 'prop.html', pages: ['prop.html', 'mothers.html'], sub: 'אמהות ומגשים', c: '#3b8cff' },
  { id: 'batch', icon: '🌿', name: 'גידול',  href: 'batch.html', pages: ['batch.html', 'grow.html', 'photos.html', 'room.html'], sub: 'האצווה בחדר', c: '#3ddc97' },
  { id: 'stations', icon: '📡', name: 'תחנות', href: 'stations.html', pages: ['stations.html'], sub: 'חיישנים לפי חדר ומקום', c: '#22c3e6' },
  { id: 'inv',   icon: '📦', name: 'מלאי',   href: 'mgmt.html#inv', pages: [], sub: 'מסונכרן עם CannaFlow', c: '#9d8cff' },
  { id: 'fert',  icon: '💧', name: 'דישון',  href: 'fert.html', pages: ['fert.html'], sub: 'מחשבון ותוכניות', c: '#22c3e6' },
  { id: 'irr',   icon: '🎯', name: 'השקיה',  href: 'room.html?irr=1', pages: [], sub: 'קרופ סטירינג', c: '#22c3e6' },
  { id: 'set',   icon: '⚙️', name: 'הגדרות', href: 'settings.html', pages: ['settings.html'], sub: 'נתונים, עיצוב, גישה', c: '#7f93b5' },
];
const PAGE = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
let USER = store.get('user');                              // who uses this phone {id, name, role} – only when users are set
const hasUsers = () => !!(SET.users && SET.users.length);
const isManager = () => !hasUsers() || (USER && USER.role === 'manager');
/* the irrigation (crop steering, suggestions, changes) belongs to one user once SET.owner is set; the server checks his key at every change */
const isOwner = () => SET.owner ? !!(hasUsers() && USER && USER.id === SET.owner) : isManager();
async function ownerPost(body) {
  try { return await apiPost(Object.assign({ key: store.get('ownerKey') || '' }, body)); }
  catch (e) { if (/^רק בעל ההשקיה/.test(e.message)) { store.set('ownerKey', null); if (typeof keyBox === 'function') keyBox(); } throw e; }   // the key is not good any more (a new PIN): ask for the PIN again
}
/** may the person on this phone open this area? (workers: only the areas the manager allowed) */
function canOpen(areaId) {
  if (areaId === 'irr') return isOwner();
  if (!hasUsers() || isManager()) return true;
  if (areaId === 'set') return false;
  const allowed = SET.workerPages || ['home', 'mgmt', 'prop', 'batch'];
  return areaId === 'home' || allowed.indexOf(areaId) >= 0;
}
/** areas in the order of the settings, without the hidden ones and the ones this person may not open */
function areasList(withHome) {
  const L = (SET.layout && SET.layout.areas) || [], pos = (id) => { const i = L.findIndex((x) => x.id === id); return i < 0 ? 99 : i; };
  return AREAS.filter((a) => (withHome || a.id !== 'home') && !(L.find((x) => x.id === a.id && x.hide) && a.id !== 'set' && a.id !== 'home') && canOpen(a.id)).sort((a, b) => a.id === 'home' ? -1 : b.id === 'home' ? 1 : pos(a.id) - pos(b.id));
}
/* look: theme, main colour, text size */
function applyLook() {
  const L = SET.look || {}, r = document.documentElement;
  if (L.theme === 'dark' || L.theme === 'light') r.dataset.theme = L.theme; else delete r.dataset.theme;
  if (L.accent) { r.style.setProperty('--accent', L.accent); r.style.setProperty('--accent-d', 'color-mix(in srgb, ' + L.accent + ' 82%, #000)'); } else { r.style.removeProperty('--accent'); r.style.removeProperty('--accent-d'); }
  r.style.setProperty('--fs', { large: 1.12, xl: 1.25 }[L.size] || 1);
}
applyLook();
/* the order / hidden cards of a page: <div data-lay="home"> with children <… data-sec="room"> */
const LAYOUTS = {
  home: [['alerts', 'התראות'], ['room', 'חדר פריחה (מדדים)'], ['chart', 'גרף 48 שעות'], ['prop', 'ריבוי'], ['caro', 'אזורים (קרוסלה)']],
  grow: [['top', 'תמונה + מדדים עכשיו'], ['feed', 'דישון בפועל (אלדר)'], ['weight', 'משקל וייבוש לאורך זמן'], ['dry', 'קצב ייבוש'], ['noise', 'רעש במשקל (אבחון)'], ['air', 'טמפרטורה, לחות ו-VPD'], ['soil', 'מצע ונקז (Seymour)'], ['spec', 'ספקטרום האור'], ['days', 'טבלה לפי יום']],
  batch: [['fert', 'דישון לשלב'], ['notes', 'הערות לשלב'], ['tasks', 'משימות השלב'], ['cf', 'CannaFlow · גאנט'], ['photo', 'תמונה אחרונה'], ['links', 'קישורים']],
};
function applyLayout(root) {
  (root || document).querySelectorAll('[data-lay]').forEach((box) => {
    const L = (SET.layout && SET.layout[box.dataset.lay]) || []; if (!L.length) return;
    const kids = [...box.children].filter((k) => k.dataset.sec), pos = (id) => { const i = L.findIndex((x) => x.id === id); return i < 0 ? 99 : i; };
    kids.sort((a, b) => pos(a.dataset.sec) - pos(b.dataset.sec)).forEach((k) => { box.appendChild(k); k.classList.toggle('lay-hide', !!(L.find((x) => x.id === k.dataset.sec && x.hide))); });
  });
}
document.addEventListener('DOMContentLoaded', () => applyLayout());
if (document.readyState !== 'loading') applyLayout();
/* side rail */
(function () {
  const el = document.createElement('aside'); el.className = 'side';
  el.innerHTML = '<img src="icon-192.png" alt="">' + areasList(true).map((a) => '<a href="' + esc(a.href) + '" data-t="' + esc(a.name) + '" class="' + (a.pages.indexOf(PAGE) >= 0 ? 'on' : '') + '">' + a.icon + '</a>').join('');
  document.body.appendChild(el); document.body.classList.add('has-side');
})();
/* access: when users are set, the phone must be signed in; a worker only gets the areas allowed for workers */
function signInBox() {
  const ov = document.createElement('div'); ov.className = 'gate';
  ov.innerHTML = '<div class="gbox"><img src="icon-192.png" alt=""><h2>מי משתמש?</h2><div class="gusers">' + SET.users.map((u) => '<button data-u="' + esc(u.id) + '">' + esc(u.name) + '<small>' + (u.role === 'manager' ? 'מנהל' : 'עובד') + '</small></button>').join('') + '</div>' +
    '<div class="gpin" hidden><b id="gName"></b><input id="gPin" type="password" inputmode="numeric" autocomplete="off" placeholder="קוד" maxlength="8"><button class="btn primary" id="gGo">כניסה</button><div class="msg" id="gMsg"></div></div></div>';
  document.body.appendChild(ov); let uid = null;
  ov.querySelectorAll('[data-u]').forEach((b) => b.onclick = () => { uid = b.dataset.u; ov.querySelector('.gpin').hidden = false; $('gName').textContent = b.firstChild.textContent; $('gPin').value = ''; $('gPin').focus(); });
  const go = async () => {
    $('gMsg').textContent = 'בודק…';
    try { const r = await apiPost({ action: 'checkpin', user: uid, pin: $('gPin').value }); USER = r.user; store.set('user', USER); store.set('ownerKey', r.key || null); location.reload(); }
    catch (e) { $('gMsg').textContent = e.message || 'קוד שגוי'; }
  };
  $('gGo').onclick = go; $('gPin').onkeydown = (e) => { if (e.key === 'Enter') go(); };
}
(function gate() {
  if (!hasUsers()) return;
  if (USER && !SET.users.some((u) => u.id === USER.id)) { USER = null; store.set('user', null); }
  if (!USER) { signInBox(); return; }
  const here = AREAS.find((a) => a.pages.indexOf(PAGE) >= 0);
  const rm = PAGE === 'room.html' && canOpen('prop') && !canOpen('batch') ? new URLSearchParams(location.search).get('r') || '' : null;   // canRoom is not defined yet here: asked when the page is ready
  if (rm != null) { document.addEventListener('DOMContentLoaded', () => { if (!canRoom(rm)) location.replace('start.html'); }); return; }
  /* the page this user begins with (settings → access): once per opening of the app, the home page stays one tap away */
  const me = SET.users.find((u) => u.id === USER.id) || {}, area = me.home && AREAS.find((a) => a.id === me.home);
  try { if (area && canOpen(area.id) && PAGE === 'start.html' && !sessionStorage.getItem('bci.opened')) { sessionStorage.setItem('bci.opened', '1'); location.replace(area.href); return; } } catch (e) {}
  if (here && !canOpen(here.id)) { const first = areasList(true)[0]; location.replace(first ? first.href : 'start.html'); }
})();
function signOut() { USER = null; store.set('user', null); location.reload(); }
/* fresh settings from the server (they apply at once: look; recipe/layout/access on the next page load) */
api('action=appsettings').then((j) => { if (!j || !j.ok) return; const changed = (j.at || '') !== (SET.at || ''); SET = j; store.set('appset', j); applyLook(); if (changed) { applyRecipe(); applyLayout(); if (hasUsers() && !USER && !document.querySelector('.gate')) signInBox(); } }).catch(() => {});

/* number fields. On a phone/tablet: the app's own keypad slides up (big keys, a dot, delete, "next field", done) instead of the phone keyboard.
   On a computer: the normal keyboard; a click selects the old value so typing replaces it. */
(function () {
  const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  const SEL = 'input[type="number"]';
  // on a touch screen the field is read-only (so no phone keyboard opens at all – inputmode="none" is not kept by every phone); the keypad writes into it
  const mark = (i) => { if (!i.dataset.kp) { i.dataset.kp = i.readOnly ? 'ro' : 1; i.setAttribute('inputmode', touch ? 'none' : 'decimal'); if (touch) i.readOnly = true; } };
  const fix = (root) => { if (root.matches && root.matches(SEL)) mark(root); if (root.querySelectorAll) root.querySelectorAll(SEL).forEach(mark); };
  fix(document); new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) fix(n); }))).observe(document.body, { childList: true, subtree: true });
  if (!touch) { document.addEventListener('focusin', (e) => { const t = e.target; if (t && t.matches && t.matches(SEL)) setTimeout(() => { try { t.select(); } catch (err) {} }, 0); }); return; }

  const pad = document.createElement('div'); pad.className = 'numpad'; pad.hidden = true;
  pad.innerHTML = '<div class="np-top"><span class="np-lbl"></span><b class="np-val"></b></div><div class="np-keys">' +
    ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'del'].map((k) => '<button type="button" data-k="' + k + '">' + (k === 'del' ? '⌫' : k) + '</button>').join('') +
    '</div><div class="np-act"><button type="button" data-k="clr">נקה</button><button type="button" data-k="next">הבא ›</button><button type="button" data-k="ok" class="np-ok">✓ סיום</button></div>';
  document.body.appendChild(pad);
  let cur = null, buf = '', fresh = true;
  const lblOf = (i) => { const l = i.getAttribute('aria-label') || i.placeholder || ''; if (l) return l; const lab = i.id && document.querySelector('label[for="' + i.id + '"]'); if (lab) return lab.textContent.trim(); const row = i.closest('label, .it, .row, .el, .mt, div'); return row ? (row.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40) : ''; };
  const show = () => { pad.querySelector('.np-val').textContent = buf === '' ? '–' : buf; };
  const write = () => {
    if (!cur) return; const n = Number(buf);
    if (buf === '' || buf === '.') cur.value = ''; else if (isFinite(n)) cur.value = buf.endsWith('.') ? String(n) : buf;
    cur.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const close = () => { if (!cur) return; const c = cur; cur = null; pad.hidden = true; document.body.classList.remove('np-open'); c.dispatchEvent(new Event('change', { bubbles: true })); c.blur(); };
  const open = (i) => {
    if (cur === i) return; if (cur) { const c = cur; c.dispatchEvent(new Event('change', { bubbles: true })); }
    cur = i; buf = i.value || ''; fresh = true;
    pad.querySelector('.np-lbl').textContent = lblOf(i); show();
    pad.hidden = false; document.body.classList.add('np-open');
    setTimeout(() => i.scrollIntoView({ block: 'center', behavior: 'smooth' }), 30);
  };
  const ours = (t) => t && t.matches && t.matches(SEL) && !t.disabled && t.dataset.kp && t.dataset.kp !== 'ro';
  document.addEventListener('focusin', (e) => { if (ours(e.target)) open(e.target); });
  document.addEventListener('click', (e) => { if (ours(e.target)) open(e.target); });
  // a tap anywhere else closes the keypad – after that tap did its own job, so the page does not jump under the finger
  // (decided by where the finger went DOWN – the page may move under it while the keypad opens, and the click then lands on the page)
  let downOut = false;
  document.addEventListener('pointerdown', (e) => { downOut = !!cur && !pad.contains(e.target) && !(e.target.matches && e.target.matches(SEL)); }, true);
  document.addEventListener('click', (e) => { if (cur && downOut && !pad.contains(e.target) && !(e.target.matches && e.target.matches(SEL))) setTimeout(close, 0); downOut = false; }, true);
  document.addEventListener('focusin', (e) => { const t = e.target; if (cur && t !== cur && !(t.matches && t.matches(SEL))) setTimeout(close, 0); });   // typing in a text field
  pad.addEventListener('pointerdown', (e) => e.preventDefault());       // keep the field focused while keys are pressed
  pad.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !cur) return; const k = b.dataset.k;
    if (k === 'ok') return close();
    if (k === 'next') { const all = [...document.querySelectorAll(SEL)].filter((x) => x.offsetParent && ours(x)), j = all.indexOf(cur); const nx = all[j + 1]; if (!nx) return close(); nx.focus(); open(nx); return; }
    if (k === 'clr') buf = '';
    else if (k === 'del') buf = fresh ? '' : buf.slice(0, -1);
    else if (k === '.') { if (fresh) buf = '0.'; else if (buf.indexOf('.') < 0) buf = (buf || '0') + '.'; }
    else buf = (fresh || buf === '0') ? k : buf + k;
    fresh = false; show(); write();
    if (navigator.vibrate) try { navigator.vibrate(8); } catch (err) {}
  });
})();

/* ---------- usage tracking (only to the own server / sheet "App_Usage"): which pages, how long, which charts / ranges / buttons.
   Nothing is typed text – only names of pages, buttons and charts. Sent in small batches every minute and when leaving. ---------- */
const UT = { q: [], vis: document.visibilityState === 'visible' ? Date.now() : 0, sec: 0, page: (location.pathname.split('/').pop() || 'index.html').replace('.html', '') };
function track(e, k, v) { try { UT.q.push({ t: Date.now(), p: UT.page, e, k: String(k || '').slice(0, 80), v: v == null ? '' : String(v).slice(0, 40) }); if (UT.q.length > 150) UT.q.splice(0, UT.q.length - 150); } catch (x) {} }
function utWho() { let d = store.get('dev'); if (!d) { d = 'dev-' + Math.random().toString(36).slice(2, 8); store.set('dev', d); } return (typeof USER !== 'undefined' && USER && USER.name ? USER.name + ' · ' : '') + d + (window.innerWidth < 700 ? ' · טלפון' : ' · מחשב'); }
function utFlush(leaving) {
  if (UT.vis) { UT.sec += (Date.now() - UT.vis) / 1000; UT.vis = leaving ? 0 : Date.now(); }
  if (leaving && UT.sec >= 2) { track('time', '', Math.round(UT.sec)); UT.sec = 0; }
  if (!UT.q.length || typeof API === 'undefined' || !API) return;
  const body = JSON.stringify({ action: 'usage', who: utWho(), ev: UT.q.splice(0, UT.q.length) });
  try { if (leaving && navigator.sendBeacon && navigator.sendBeacon(API, new Blob([body], { type: 'text/plain;charset=utf-8' }))) return; } catch (x) {}
  fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, keepalive: true, redirect: 'follow' }).catch(() => {});
}
track('view', window.innerWidth < 700 ? 'טלפון' : 'מחשב', window.innerWidth);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') utFlush(true); else UT.vis = Date.now(); });
window.addEventListener('pagehide', () => utFlush(true));
setInterval(() => { if (UT.q.length) utFlush(false); }, 60000);
// every button / link / tab pressed: its visible name (not what was typed)
document.addEventListener('click', (e) => {
  const el = e.target.closest('button, a, [role="button"], .tile[data-chart], .k[data-m]'); if (!el || el.closest('#mxR')) return;
  const name = (el.getAttribute('aria-label') || (el.querySelector && el.querySelector('.l') ? el.querySelector('.l').textContent : el.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (name) track(el.tagName === 'A' ? 'link' : 'press', name);
}, true);

/* ---------- export of everything collected, for analysis: one ZIP = bci_data.csv (long table) + context.json + README.txt ----------
   Long table = one row per reading: time, source, device, metric, value, unit – easy to filter / pivot in any tool. */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
/** a ZIP of [{name, text}] – compressed (deflate) where the browser can, otherwise stored */
async function makeZip(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  const d = new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)), dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate());
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    let body = data, method = 0;
    if (typeof CompressionStream !== 'undefined') { try { body = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); method = 8; } catch (e) { body = data; method = 0; } }
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true);
    h.setUint32(14, crc, true); h.setUint32(18, body.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, body);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true);
    c.setUint32(16, crc, true); c.setUint32(20, body.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    cen.push(new Uint8Array(c.buffer), name); off += 30 + name.length + body.length;
  }
  const cs = cen.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
const SENSOR_NAMES = { 40: ['tank_ec', 'tank_ph', 'v2', 'v3'], 1: ['ppfd', 'lux', 'full', 'ir'], 12: ['ec_raw', 'ec_temp', 'v2', 'v3'], 14: ['ec_raw', 'ec_temp', 'v2', 'v3'] };
const SENSOR_UNITS = { ppfd: 'µmol/m²/s', lux: 'lux', ec_raw: 'raw', ec_temp: '°C', ec_cal: 'mS/cm', tank_ec: 'mS/cm', tank_ph: 'pH' };
async function exportAll(days, say, ai) {
  days = Math.max(1, Math.min(30, days)); say = say || (() => {});
  const t0 = Date.now() - days * DAY, rows = [], warn = [];
  const pad2 = (n) => String(n).padStart(2, '0'), loc = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  const add = (t, src, dev, m, v, u) => { if (t < t0 || v == null || v === '' || (typeof v === 'number' && !isFinite(v))) return; rows.push([loc(t), new Date(t).toISOString(), src, dev, m, typeof v === 'number' ? +v.toFixed(4) : v, u || '']); };
  const safe = async (name, f) => { try { return await f(); } catch (e) { warn.push(name + ': ' + e.message); return null; } };
  // 1. station scales + air (every device)
  say('משקל ואוויר מהתחנות…');
  const pw = await safe('plantweight', () => api('action=plantweight&days=' + days));
  ((pw && pw.points) || []).forEach((p) => { const t = Date.parse(p.at), dv = p.device;
    add(t, 'station', dv, 'weight', p.w, 'g'); add(t, 'station', dv, 'weight_sd_5min', p.sd, 'g'); add(t, 'station', dv, 'weight_jitter', p.j, 'g'); add(t, 'station', dv, 'weight_spikes', p.sp, 'count');
    add(t, 'station', dv, 'air_temp', p.t, '°C'); add(t, 'station', dv, 'air_rh', p.h, '%'); if (p.t != null && p.h != null) add(t, 'station', dv, 'air_vpd', vpdOf(p.t, p.h), 'kPa'); });
  // irrigations found by the app from the weight (the grow scale)
  const gr = await safe('grow', () => api('action=grow&days=' + days));
  let P = null; if (gr) { try { P = plantNow(gr.points || [], gr.cycle || {}); (P.A.ev || []).forEach((e) => add(e.t, 'app', (gr.cycle || {}).scale || 'M5-grow', 'irrigation_detected', e.peak != null && e.before != null ? e.peak - e.before : 1, e.peak != null ? 'g' : 'event')); } catch (e) { warn.push('irrigations: ' + e.message); } }
  // 2. station RS485 / WiFi sensors (EC, light)
  say('חיישני תחנות (EC, קרינה)…');
  const st = await safe('stations', () => api('action=stations')), stations = (st && st.stations) || [];
  for (const s of stations) {
    if (!Object.keys(s.sensors || {}).length) continue;
    const j = await safe('sensors ' + s.id, () => api('action=sensors&days=' + Math.min(60, days) + '&device=' + encodeURIComponent(s.id)));
    ((j && j.points) || []).forEach((r) => { const t = Date.parse(r.at), nm = SENSOR_NAMES[r.id] || ['v0', 'v1', 'v2', 'v3'];
      r.v.forEach((v, i) => { if (nm[i] === 'v2' || nm[i] === 'v3') return; add(t, 'sensor', s.id + '#' + r.id, nm[i], Number(v), SENSOR_UNITS[nm[i]] || ''); });
      const c = (s.cal || {})[r.id]; if (c && /^ec/.test(nm[0])) add(t, 'sensor', s.id + '#' + r.id, 'ec_cal', c.a * Number(r.v[0]) + (c.b || 0), 'mS/cm'); });
  }
  // 3. events logged by the devices
  const ev = await safe('events', () => api('action=events&days=' + Math.min(60, days)));
  ((ev && ev.events) || []).forEach((e) => add(Date.parse(e.at), 'event', e.device, 'event', String(e.event).replace(/[\r\n,]+/g, ' '), ''));
  // 4. Seymour: the configured climate sensors (averaged by the server)
  say('Seymour – אקלים…');
  const sy = await safe('seymour', () => api('action=seymour&days=' + days));
  ((sy && sy.sensors) || []).forEach((s) => (s.points || []).forEach((p) => { const t = Date.parse(p.at), dv = s.label;
    add(t, 'seymour', dv, 'air_temp', p.t, '°C'); add(t, 'seymour', dv, 'air_rh', p.h, '%'); add(t, 'seymour', dv, 'air_vpd', p.vpd, 'kPa'); add(t, 'seymour', dv, 'ppfd', p.ppfd, 'µmol/m²/s');
    add(t, 'seymour', dv, 'leaf_temp', p.leaf, '°C'); add(t, 'seymour', dv, 'leaf_vpd', p.vpdLeaf, 'kPa'); add(t, 'seymour', dv, 'co2', p.co2, 'ppm'); }));
  // 5. Seymour runoff + substrate (north / south) and the light spectrum – every reading up to 7 days, 10-minute averages beyond
  const iv = days > 7 ? 10 : 0, raw = (id, keys, ivv) => api('action=seyraw&id=' + id + '&keys=' + keys + '&days=' + days + '&iv=' + ivv);
  const putRaw = (D, dev, units) => Object.keys(D || {}).forEach((k) => (D[k] || []).forEach(([t, v]) => add(t, 'seymour', dev, k, v, units[k] || '')));
  const U = { runoffCycleEC: 'mS/cm', runoffCycleVolume: 'L', irrigationCycleEC: 'mS/cm', irrigationCyclePH: 'pH', irrigationVolume: 'L', irrigationCycleMinutes: 'min', soilMoisture: '%', soilPoreWaterEC: 'mS/cm', soilBulkEC: 'mS/cm', soilTemperature: '°C', PAR: 'µmol/m²/s', DLI: 'mol/m²/d' };
  for (const [side, id] of Object.entries(SEY_DRAIN)) {
    say('Seymour – נקז ומצע ' + (side === 'N' ? 'צפון' : 'דרום') + '…');
    const a = await safe('drain ' + side, () => raw(id, 'runoffCycleEC,runoffCycleVolume,irrigationCycleEC,irrigationCyclePH,irrigationVolume,irrigationCycleMinutes', 0)); if (a && a.ok) putRaw(a.data, 'אינדור 1 - נגר ' + (side === 'N' ? 'צפון' : 'דרום'), U);
    const b = await safe('soil ' + side, () => raw(id, 'soilMoisture,soilPoreWaterEC,soilBulkEC,soilTemperature', iv)); if (b && b.ok) putRaw(b.data, 'אינדור 1 - נגר ' + (side === 'N' ? 'צפון' : 'דרום'), U);
  }
  say('Seymour – ספקטרום…');
  const sp = await safe('spectrum', () => raw(SEY_CLIM, 'incomingPurple415nm,incomingBlue445nm,incomingCyan480nm,incomingGreen515nm,incomingLime555nm,incomingYellow590nm,incomingOrange630nm,incomingRed680nm', Math.max(iv, 10)));
  if (sp && sp.ok) putRaw(sp.data, 'אינדור 1 - אקלים', {});
  const sp2 = await safe('spectrum2', () => raw(SEY_CLIM, 'incomingNIR,incomingClear,PAR,DLI', Math.max(iv, 10)));
  if (sp2 && sp2.ok) putRaw(sp2.data, 'אינדור 1 - אקלים', U);
  // 6. context: the cycle, batches, targets, calibrations, usage
  say('הקשר: מחזור, יעדים, כיולים…');
  const [bt, ap, us] = await Promise.all([safe('batches', () => api('action=batches')), safe('appsettings', () => api('action=appsettings')), safe('usage', () => api('action=usagereport&days=' + Math.min(90, days)))]);
  rows.sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
  const q = (v) => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = '﻿' + 'time_local,time_utc,source,device,metric,value,unit\n' + rows.map((r) => r.map(q).join(',')).join('\n');
  const metrics = {}; rows.forEach((r) => { const k = r[2] + ' | ' + r[3] + ' | ' + r[4]; const m = metrics[k] || (metrics[k] = { unit: r[6], n: 0, first: r[0], last: r[0] }); m.n++; m.last = r[0]; });
  const context = {
    exported: new Date().toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, days, rows: rows.length, warnings: warn,
    cycle: gr ? gr.cycle : null, batches: bt ? bt.list : null, recipe: ap ? ap.recipe : null,
    stations: stations.map((s) => ({ id: s.id, name: s.name, room: s.room, spot: s.spot, calibration: s.cal, sensors: Object.keys(s.sensors || {}) })),
    seymour_devices: { 'אינדור 1 - אקלים': SEY_CLIM, 'אינדור 1 - נגר צפון': SEY_DRAIN.N, 'אינדור 1 - נגר דרום': SEY_DRAIN.S },
    metrics,
    notes: [
      'station M5-grow: the scale of the grow room (5-min averages). weight_sd_5min includes real change; weight_jitter = reading-to-reading noise (electrical); weight_spikes = broken readings.',
      'M5-grow air_temp/air_rh come from a sensor on the station; in the export of 23-30.11 it read ~1.2 °C above the Seymour LEAF temperature in light hours (before ~27.11 it heated up to +9 °C at light-on).',
      'The weight of GROW1 rises when the light comes on (radiant heat on the load cell), not only from water.',
      'sensor M5-scale2#14 = Culception EC probe in the substrate: a BULK EC reading that follows substrate moisture; ec_cal = calibration in liquid (Bluelab), not valid for substrate.',
      'sensor PAR-B0A9#1 = TSL2591 light board, ppfd = lux x factor (not calibrated against Seymour yet unless a factor was set).',
      'Seymour runoffCycleEC / runoffCycleVolume = the drain of one irrigation. irrigationCycleEC/PH = the irrigation water; with irrigationVolume under 0.1 L nothing was drawn and they are drain water left in the cup. soil* = substrate sensors next to the runoff stations.',
      'Spectrum channels are relative counts of the Seymour sensor, not absolute energy.',
      'irrigation_detected = irrigations found by the app from jumps in the weight (value = grams added: peak minus the weight before).',
    ],
    usage: us || null,
  };
  const readme = 'BCI export · ' + loc(Date.now()) + ' · ' + days + ' days\n\n' +
    'bci_data.csv – one row per reading: time_local, time_utc, source (station / sensor / seymour / app / event), device, metric, value, unit.\n' +
    'context.json – the grow cycle and stage dates, batches, stage targets, calibrations, the list of metrics (count, first, last), notes on what each sensor really measures, app usage.\n\n' +
    'To analyse with Claude: upload this ZIP to the chat and say what you want to know.\n' + (warn.length ? '\nNot exported (errors): ' + warn.join(' | ') + '\n' : '');
  say('בונה קובץ…');
  if (ai) {
    // for Gemini / ChatGPT: one small table – a row every 15 minutes (the average of each measurement), a column per measurement – and the context as plain text
    const B = {}, cols = {}, bucket = (iso) => { const t = Date.parse(iso); return Math.floor(t / 900000) * 900000; };
    rows.forEach((r) => { if (typeof r[5] !== 'number') return; const c = r[3] + ' · ' + r[4] + (r[6] ? ' (' + r[6] + ')' : ''); cols[c] = 1; const b = bucket(r[1]), x = (B[b] = B[b] || {}), y = x[c] || (x[c] = [0, 0]); y[0] += r[5]; y[1]++; });
    const C = Object.keys(cols).sort(), T = Object.keys(B).map(Number).sort((a, b) => a - b);
    const csv2 = '\ufeff' + ['time'].concat(C).map(q).join(',') + '\n' + T.map((t) => [loc(t)].concat(C.map((c) => { const y = B[t][c]; return y ? +(y[0] / y[1]).toFixed(3) : ''; })).map(q).join(',')).join('\n');
    const txt = readme.replace(/bci_data\.csv[^\n]*\n/, 'bci_15min.csv – a row every 15 minutes (local time), a column per measurement (device · metric (unit)), the average of the readings in those 15 minutes. Empty = no reading.\n')
      .replace(/context\.json[^\n]*\n/, '').replace('To analyse with Claude: upload this ZIP to the chat and say what you want to know.', 'Upload this file and bci_15min.csv together and ask your question.') +
      '\n--- context ---\n' + JSON.stringify(Object.assign({}, context, { metrics: undefined, usage: undefined }), null, 1);
    return { files: [{ name: 'bci_15min_' + dayKey(t0) + '_' + dayKey(Date.now()) + '.csv', blob: new Blob([csv2], { type: 'text/csv;charset=utf-8' }) }, { name: 'bci_context_' + dayKey(Date.now()) + '.txt', blob: new Blob([txt], { type: 'text/plain;charset=utf-8' }) }],
      rows: T.length, cols: C.length, warn };
  }
  return { blob: await makeZip([{ name: 'bci_data.csv', text: csv }, { name: 'context.json', text: JSON.stringify(context, null, 1) }, { name: 'README.txt', text: readme }]), rows: rows.length, warn, name: 'bci_export_' + dayKey(t0) + '_' + dayKey(Date.now()) + '.zip' };
}

/* ---------- real dosing from the Eldar controller → PPM per element ----------
   The Eldar 303 events (sent by eldar_upload.py) carry, for every tank fill, the water (m³) and the amount each fertilizer pump
   (1..6) gave. Pump → concentrate tank (A..E, ACID) and the amount unit are set here (or in SET.fert.eldar).
   L/m³ of each tank = amount × unit ÷ water; PPM = the dosing calculator's forward() with the tanks defined there. */
const ELDAR = Object.assign({ map: { A: 5, B: 1, C: 6, D: 2, E: 3, ACID: 4 }, unit: 0.01, progs: [10, 19] }, (typeof SET !== 'undefined' && SET.fert && SET.fert.eldar) || {});
const PPM_ELEMS = ['N', 'P', 'K', 'Ca', 'Mg', 'S', 'Fe', 'Mn', 'Zn', 'B', 'Cu', 'Mo'];
const PPM_COL = { N: '#3b8cff', P: '#f5b942', K: '#e0202a', Ca: '#9aa4b2', Mg: '#3ddc97', S: '#c6b200', Fe: '#a0522d', Mn: '#9d8cff', Zn: '#22c3e6', B: '#ff7a00', Cu: '#d2691e', Mo: '#e879f9' };
let FERT_READY = null;
function fertReady() { if (!FERT_READY) FERT_READY = (typeof loadFert === 'function' ? loadFert() : Promise.resolve()).catch(() => {}); return FERT_READY; }
/** tank fills with their PPM: [{t, water, inj:{A..}, ppm:{N..}, ecCalc, ec, ph, reqph}] – small doses with no water right after a fill join that fill */
function eldarBatches(events) {
  const out = []; const ev = (events || []).map((e) => Object.assign({}, e, { t: Date.parse(e.at) })).sort((a, b) => a.t - b.t);
  // a fill = program ending in 0 with water (10, 60, 90…); the program after it (11, 61, 91…) is the mixing: its small doses join the fill,
  // and its EC / pH (the last reading of the mixing) are the fill's – the solution is mixed by then. The reading at the fill itself is kept as ec0 / ph0.
  ev.forEach((e) => {
    const f = e.f || [], any = f.some((x) => x > 0), last = out[out.length - 1];
    if (!(e.water > 0)) {
      const mix = last && e.t - last.t < 90 * 60000 && e.t >= last.t && (Math.floor(e.prog / 10) === Math.floor(last.prog / 10) || e.t - last.t < 20 * 60000);
      if (!mix) return;
      if (any) f.forEach((x, i) => { last.amt[i] += x || 0; });
      if (e.prog % 10 === 1 && (e.ec > 0 || e.ph > 0)) { if (e.ec > 0) last.ec = e.ec; if (e.ph > 0) last.ph = e.ph; last.mixAt = e.t; }
      return;
    }
    if (!any) return;
    out.push({ t: e.t, water: e.water, amt: f.map((x) => x || 0), ec: e.ec > 0 ? e.ec : null, ph: e.ph > 0 ? e.ph : null, ec0: e.ec > 0 ? e.ec : null, ph0: e.ph > 0 ? e.ph : null, reqph: e.reqph, prog: e.prog });
  });
  const stocks = typeof STOCKS !== 'undefined' ? STOCKS : [];
  out.forEach((b) => {
    b.inj = {}; Object.keys(ELDAR.map).forEach((sid) => { b.inj[sid] = (b.amt[ELDAR.map[sid] - 1] || 0) * ELDAR.unit / b.water; });
    if (typeof forward === 'function' && stocks.length) { const r = forward(stocks, b.inj); b.ppm = r.ppm; b.ecCalc = r.ec; } else b.ppm = {};
  });
  // the EC from the doses by the ions (each ion's meq × its conductance × 0.83 – checked against the fertilizer calculator's 1.95);
  // the source water is reverse osmosis. Not calibrated on Eldar's own reading, so a wrong sensor or a stock that is off shows as a gap.
  out.forEach((b) => { const e = ecIonicC(b.ppm); if (e != null) b.ecCalc = e; });
  return out;
}
function ecIonicC(p) {
  if (!p) return null; const g = (k) => +p[k] || 0, nh4 = g('NH4'), no3 = Math.max(0, g('N') - nh4);
  if (!(g('K') || g('Ca') || g('Mg') || no3)) return null;
  const s = nh4 / 14.007 * 73.5 + g('K') / 39.098 * 73.5 + g('Ca') / 20.04 * 59.5 + g('Mg') / 12.152 * 53 + no3 / 14.007 * 71.4 + g('P') / 30.974 * 36 + g('S') / 16.03 * 80 + g('Cl') / 35.45 * 76.3;
  return s / 1000 * 0.83;
}
let ELDAR_AL = [], ELDAR_PLAN = false;
async function eldarLoad(days) {
  const [j] = await Promise.all([mxGet('eldar' + days, () => api('action=eldar&days=' + Math.min(120, days))), fertReady()]);
  ELDAR_AL = j.alerts || []; ELDAR_PLAN = !!j.plan;
  const pr = ELDAR.progs || [0, 999];                               // the fill programs of this room (10-19 = indoor); other rooms' fills are left out
  // Eldar's EC sensor reads off: × the factor set from a hand measurement (room → irrigation); ecRaw = what Eldar read
  const f = (j.irr && j.irr.ecf && j.irr.ecf.f) || 1;
  /* left out before the fills are built, so the mixing of another tank (61…) does not join our fill */
  return eldarBatches((j.events || []).filter((e) => e.prog >= pr[0] && e.prog <= pr[1])).map((b) => { if (f !== 1 && b.ec != null) { b.ecRaw = b.ec; b.ec = Math.round(b.ec * f * 100) / 100; } return b; });
}
/* the dosing plan the server checks every new fill against: g of every element per litre of every tank, the pump map, and for every
   phase of the batch with the sensors its dates, planned L/m3 (the batch's own values, else the program) and ppm targets.
   Sent when it changed, or once a day. */
async function feedPlanPush(cycle) {
  try {
    await fertReady(); if (typeof STOCKS === 'undefined' || typeof gPerL !== 'function') return;
    const bt = await api('action=batch').catch(() => null), own = (bt && bt.fert) || {}, D = stageDates(cycle || {});
    const add = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return dayKey(x.getTime()); };
    const tl = [], put = (p, from, to) => {
      if (!from || (to && to < from)) return;
      const pid = p.fert != null ? p.fert : p.id, pr = pid ? (PROGRAMS || []).find((x) => x.id === pid) || (PROGRAMS || []).find((x) => String(x.name || '').trim().toLowerCase() === String(pid).toLowerCase()) : null, o = own[p.id];
      tl.push({ id: p.id, name: p.name, from, to: to || null, inj: (o && o.inj) || (pr && pr.inj) || null, targets: (pr && pr.targets) || null });
    };
    const nextOf = (id) => { for (let i = STAGE_IDS.indexOf(id) + 1; i < STAGE_IDS.length; i++) if (D[STAGE_IDS[i]]) return add(D[STAGE_IDS[i]], -1); return null; };
    if (D.root) put(stageById('root'), D.root, nextOf('root'));
    if (D.grow) put(stageById('grow'), D.grow, nextOf('grow'));
    if (D.flower) { const end = nextOf('flower'); RECIPE.forEach((p) => { let to = add(D.flower, Math.min(p.to, 200) * 7 - 1); if (end && to > end) to = end; put(p, add(D.flower, (p.from - 1) * 7), to); }); }
    if (D.dry) put(stageById('dry'), D.dry, null);
    const gpl = {}; STOCKS.forEach((s) => { const g = {}; PPM_ELEMS.concat(['Cl']).forEach((e) => { const v = gPerL(s, e); if (v) g[e] = +v.toFixed(4); }); gpl[s.id] = g; });
    const plan = { map: ELDAR.map, unit: ELDAR.unit, progs: ELDAR.progs, ecDiv: EC_DIV, ecWater: EC_WATER, tol: (SET.fert && SET.fert.tol) || { inj: 0.15, ppm: 0.2, ec: 0.3, ph: 0.5 }, gpl, timeline: tl };
    const h = JSON.stringify(plan), last = store.get('feedplan') || {};
    if (last.h === h && Date.now() - (last.at || 0) < DAY) return;
    await apiPost({ action: 'feedplan', plan }); store.set('feedplan', { h, at: Date.now() });
  } catch (e) { /* next time */ }
}
PPM_ELEMS.forEach((e) => { METRICS['ppm_' + e] = { name: e + ' – דישון בפועל (אלדר)', unit: 'ppm', color: PPM_COL[e], d: e === 'N' || e === 'P' || e === 'K' || e === 'Ca' || e === 'Mg' || e === 'S' ? 0 : 2, dots: true, load: async (d) => (await eldarLoad(d)).map((b) => [b.t, b.ppm[e]]) }; });
METRICS.ppm_NH4 = { name: 'NH4 (חנקן אמוני, חלק מה-N) – דישון בפועל (אלדר)', unit: 'ppm', color: '#8ab4ff', d: 1, dots: true, load: async (d) => (await eldarLoad(d)).map((b) => [b.t, b.ppm.NH4]) };
METRICS.ppm_Cl = { name: 'Cl – דישון בפועל (אלדר)', unit: 'ppm', color: '#22c3e6', d: 0, dots: true, load: async (d) => (await eldarLoad(d)).map((b) => [b.t, b.ppm.Cl]) };
METRICS.ec_fill = { name: 'EC מילוי – נמדד באלדר', unit: 'mS/cm', color: COL.vpd, d: 2, dots: true, load: async (d) => (await eldarLoad(d)).map((b) => [b.t, b.ec]) };
METRICS.ec_fillcalc = { name: 'EC מילוי – מחושב מהמינונים', unit: 'mS/cm', color: COL.temp, d: 2, dots: true, load: async (d) => (await eldarLoad(d)).map((b) => [b.t, b.ecCalc]) };
METRICS.ph_fill = { name: 'pH מילוי – נמדד באלדר', unit: 'pH', color: COL.rh, d: 2, dots: true, load: async (d) => (await eldarLoad(d)).map((b) => [b.t, b.ph]) };
/* ================= the metrics of a room: one list for the room page and for the search (here and on the home page) =================
   The page defines R = { st: stations, grow, vals / at: the latest Seymour + Eldar values and their times, dli, irr, steer, sey } and IRR.
   The irrigation parts also need steer.js, the feeding parts fert.js (metricsLoad brings them when the page has not). */
const RM_OFF = 20;                                         // minutes without data = the station is off
/* the irrigation tank: EC and pH of the PHEC-B2, sent by firmware/tank/tank_upload.py from the office PC as sensor 40 of the station TANK.
   v2, v3 are only padding (the sheet keeps 4 values). ec / ph = the limits that colour the tiles – the same as in the service's config.json. from = its first reading (22.12.2026 06:53) */
/* ---------- the propagation room: the targets by day after cutting (temperature + humidity are written in the settings, the VPD follows) ---------- */
const PROP_ST = 'SEY-1d997ea0', DOME = { 'Closed': 'פרופוגטור סגור', '1 vent': 'פתח אחד פתוח', '2 vents': 'שני פתחים פתוחים', 'Lid open': 'מכסה פתוח' };
/** a stage {from, dome, temp, rh} with what is still fine around it: ±1°, ±3% humidity, and the VPD between those corners. open = the cuttings feel the air of the room */
const propBands = (s) => { const temp = [s.temp - 1, s.temp + 1], rh = [s.rh - 3, Math.min(100, s.rh + 3)]; return { s, temp, rh, vpd: vpdBand({ temp, rh }), mid: vpdOf(s.temp, s.rh), open: s.dome === 'Lid open' }; };
/** the stage in force: of the youngest batch in the room (day 0 = the day of the cutting). null = no active batch, or no targets */
function propNow(hub) {
  const p = (hub && hub.prop) || {}, S = (p.stages || []).slice().sort((a, b) => a.from - b.from), B = (p.batches || []).filter((b) => b.first); if (!S.length || !B.length) return null;
  const b = B.reduce((a, x) => x.first > a.first ? x : a), day = Math.max(0, Math.round((Date.parse(dayKey(Date.now())) - Date.parse(b.first)) / DAY));
  return Object.assign({ day, batch: b.name }, propBands(S.filter((x) => x.from <= day).pop() || S[0]));
}
/** a value of the room against the target: [the line under it, its colour]. In a closed propagator the sensor of the room does not measure the cuttings: no colour */
const propCheck = (q, k, v) => { if (!q) return ['', '']; const d = k === 'vpd' ? 2 : 0, u = k === 'temp' ? '°' : k === 'rh' ? '%' : ''; return ['יעד ' + fmt(k === 'vpd' ? q.mid : q.s[k], k === 'temp' ? 1 : d) + u + (q.open ? '' : ' בפרופוגטור'), v != null ? inBand(+(+v).toFixed(k === 'temp' ? 1 : d), q[k], k === 'vpd' ? .1 : k === 'temp' ? 1 : 3) : '']; };
/* what a room is: chosen in ⚙ rooms, else by its name. [icon, name], in the order of the home page */
const ROOM_KIND = { prop: ['🌱', 'חדר ייחורים'], mom: ['🌿', 'חדר אמהות'], grow: ['🌸', 'חדר גידול'], dry: ['🍂', 'חדר ייבוש'], other: ['🏠', 'חדר'] };
const roomKind = (r) => ((store.get('roomsReg') || []).find((x) => x.id === r) || {}).type || (/^משרשה/.test(r) ? 'prop' : /^אמהות/.test(r) ? 'mom' : /^ייבוש/.test(r) ? 'dry' : '');
/** may this person open this room? The propagation area has the cuttings and the mothers' rooms, the growing area has them all */
const canRoom = (r) => canOpen('batch') || (canOpen('prop') && ['prop', 'mom'].includes(roomKind(r)));
const TANK = { dev: 'TANK', id: 40, from: Date.parse('2026-12-22T04:53:00Z'), g: 'מיכל השקיה', ec: [1.0, 2.7], ph: [5.0, 6.1] };
const RM_SENSOR = {
  1:  [['PPFD', 0, 'µmol', 0, 'קרינה']],
  12: [['EC', 0, 'mS/cm', 2, 'מצע ונקז', true], ['טמפ׳ מצע', 1, '°C', 1, 'מצע ונקז']],
  14: [['EC', 0, 'mS/cm', 2, 'מצע ונקז', true], ['טמפ׳ מצע', 1, '°C', 1, 'מצע ונקז']],
  [TANK.id]: [['EC מיכל', 0, 'mS/cm', 2, TANK.g], ['pH מיכל', 1, '', 2, TANK.g]],
};
/** the two tiles of the tank. x = its last reading (none = nothing in the last 3 days). An old one is marked, never coloured as a current one */
function tankTiles(add, s, x, grow) {
  const now = Date.now(), t = x ? Date.parse(x.at) : NaN, old = !(now - t <= RM_OFF * 60000), when = (a) => (dayKey(a) === dayKey(now) ? '' : dm(a) + ' ') + hm(a);
  RM_SENSOR[TANK.id].forEach(([lab, i, unit, d, g]) => {
    const k = i ? 'ph' : 'ec', v = x ? Number(x.v[i]) : NaN, f = k + '_fill', fill = grow && R.vals[f] != null ? 'מילוי אלדר ' + fmt(R.vals[f], d) + (R.at[f] ? ' (' + when(R.at[f]) + ')' : '') : '';
    add(g, 'st|' + s.id + '|' + TANK.id + '|' + i + '|0', lab, fmt(v, d), unit, [isFinite(t) ? (old ? '⚠ לא עדכני · ' : '') + 'נמדד ' + when(t) : '⚠ לא מדווח', fill].filter(Boolean).join(' · '),
      old ? 'off old' : inBand(v, TANK[k], 0), { n: lab, u: unit, d }, { t: isFinite(t) ? t : null, old });
  });
}
/** the stations of a room, and the room of the batch (its scale is the batch's scale) */
const roomStations = (room) => ((R.st && R.st.stations) || []).filter((s) => !s.hidden && String(s.room || '') === room);
function growRoomOf() { const c = (R.grow && R.grow.cycle) || store.get('cycle') || {}, s = ((R.st && R.st.stations) || []).find((x) => !x.hidden && x.id === c.scale); return s ? String(s.room || '') : null; }
/* the latest values of the Seymour / Eldar rubrics (each from its own chart loader) */
const RM_VALS = ['leaf', 'leaft', 'co2', 'ppfd', 'br', 'drainS', 'drainN', 'drainPhS', 'drainPhN', 'runoffPhS', 'runoffPhN', 'moistS', 'moistN', 'ppm_N', 'ppm_NH4', 'ppm_P', 'ppm_K', 'ppm_Ca', 'ppm_Mg', 'ppm_S', 'ec_fill', 'ph_fill'];
async function roomVals(keys, each) {
  await Promise.all(keys.map(async (k) => {
    try { const M = METRICS[k], days = /^(ppm_|ec_|ph_)/.test(k) ? 4 : /^(drain|runoff)/.test(k) ? 3 : 1, pts = (await M.load(days)).filter((p) => p[1] != null && isFinite(p[1]));
      R.vals[k] = pts.length ? pts[pts.length - 1][1] : null; R.at[k] = pts.length ? pts[pts.length - 1][0] : null; } catch (e) { R.vals[k] = null; }
    each();
  }));
}
/* ---------- irrigation check: every irrigation of the room in Eldar (programs 15-17) against the scale.
   Expected per pot = the line's water ÷ the pots on the line (1 g = 1 ml). Stayed = the highest weight in the 25 min after the irrigation
   (until the next one) minus the lowest in the 20 min before it. What did not stay is (about) the drain – the drain starts a little later,
   so the weight still shows most of what came in when the substrate is dry, and little when it is already wet. ---------- */
const IRR_LOW = 10;                                     // % – below it the water (almost) did not reach the pot on the scale
function irrCalc(events, points, dev) {
  // the weight corrected for the temperature (the load cell drifts with it), and the air temperature – to flag the irrigations the drift spoils
  const mine = (points || []).filter((p) => p.device === dev), C = typeof tempComp === 'function' ? tempComp(mine, (R.grow && R.grow.cycle) || {}).points : mine;
  const P = C.filter((p) => p.w != null && isFinite(+p.w)).map((p) => ({ t: Date.parse(p.at), w: +p.w, T: p.t != null ? +p.t : NaN })).sort((a, b) => a.t - b.t);
  const E = (events || []).filter((e) => IRR.progs.includes(+e.prog) && e.water > 0).map((e) => ({ t: Date.parse(e.at), prog: +e.prog, water: +e.water })).sort((a, b) => a.t - b.t);
  // the pot on the scale may get more or less than the average pot: its drippers measured (ml / min) against a regular pot's
  const fl = IRR.flow || {}, fac = fl.scale > 0 && fl.avg > 0 ? fl.scale / fl.avg : 1;
  // a "restart of the scale" note (another plant on it): the weights before it are not compared with the ones after
  const resetT = resetAt(dev);
  return E.map((e, i) => {
    const prev = i ? E[i - 1].t : -Infinity, next = i < E.length - 1 ? E[i + 1].t : Infinity, exp = e.water * 1e6 / (IRR.pots || 1), expS = exp * fac;   // water is in m³ → ml per pot
    if (resetT && e.t - 20 * 60000 < resetT) return Object.assign(e, { exp, expS, gain: null, ret: null });
    const b = P.filter((p) => p.t >= Math.max(prev + 5 * 60000, e.t - 20 * 60000) && p.t <= e.t + 2 * 60000), a = P.filter((p) => p.t >= e.t - 5 * 60000 && p.t <= Math.min(e.t + 25 * 60000, next + 2 * 60000));
    const pend = next === Infinity && Date.now() - e.t < 25 * 60000;
    if (pend || !b.length || !a.length) return Object.assign(e, { exp, expS, gain: null, ret: null, pend });
    const gain = Math.max(...a.map((p) => p.w)) - Math.min(...b.map((p) => p.w)), TT = b.concat(a).map((p) => p.T).filter(isFinite);
    const dT = TT.length ? Math.max(...TT) - Math.min(...TT) : 0;             // over ~1 °C in the window: the drift is as big as the water – not reliable
    return Object.assign(e, { exp, expS, gain, ret: Math.max(0, gain / expS * 100), dT, unsure: dT > 1 });
  });
}
/** the notes of the grow room, also when the page shows another room (a "restart of the scale" note cuts the readings) */
async function growNotes() {
  const g = growRoomOf(); if (g == null || g === noteRoom()) return (await notesLoad()).slice();
  return (await mxGet('notes' + g, () => api('action=chartnotes&room=' + encodeURIComponent(g))).catch(() => ({}))).notes || [];
}
const withNotes = (L, f) => { const o = NOTES.list; NOTES.list = L; try { return f(); } finally { NOTES.list = o; } };
async function irrData(days) {
  const [e, p] = await Promise.all([mxGet('eldar' + days, () => api('action=eldar&days=' + days)), mxGet('pw' + days, () => api('action=plantweight&days=' + days))]);
  if (e.irr) { IRR = Object.assign({ pots: 1290, progs: [15, 16, 17] }, e.irr); store.set('irrcfg', IRR); }
  return withNotes(await growNotes(), () => irrCalc(e.events, p.points, ((R.grow && R.grow.cycle) || {}).scale || 'M5-grow'));
}
/* ---------- the same irrigation in the three sources: the tank (PHEC-B2), Eldar's last fill, and Seymour at the pot and in the drain. Display only, nothing is corrected. ---------- */
const CMP_LAG = 45, CMP_SETTLE = 15;                    // minutes: the latest a Seymour cycle comes after its shot (up to 40 seen); a fill or a transfer closer than this to the shot = the tank is still mixing
const cmpMed = (a) => { const b = a.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y), m = b.length >> 1; return b.length ? (b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2) : null; };
/** the Seymour cycles of one side: [{t, drain: {ec, ph}, irr: {ok, ec, ph}}]. The drain is reported first and the irrigation sample of the same cycle after it (seen: north 1-4 min, south 3-18; join = the most allowed),
    so the two are joined before they are matched: a shot that comes between them must not split them. ok = at least 0.1 L was drawn (seyRawPts) */
function seyCycles(d, join) {
  const pos = (v) => typeof v === 'number' && isFinite(v) && v > 0 ? v : null, ec = new Map(seyRawPts('irrigationCycleEC', d)), ph = new Map(seyRawPts('irrigationCyclePH', d)), dph = new Map(seyRawPts('runoffPH', d));
  const L = (d.runoffCycleEC || []).filter((p) => pos(p[1])).map(([t, v]) => ({ t, drain: { t, ec: v, ph: pos(dph.get(t)) } })).sort((a, b) => a.t - b.t), out = L.slice();
  [...new Set((d.irrigationVolume || []).concat(d.irrigationCycleEC || []).map((p) => p[0]))].sort((a, b) => a - b).forEach((t) => {
    const e = pos(ec.get(t)), h = pos(ph.get(t)), irr = { t, ok: e != null || h != null, ec: e, ph: h }, c = L.filter((x) => x.t <= t && t - x.t <= join * 60000).pop();
    if (c && !c.irr) c.irr = irr; else out.push({ t, irr });
  });
  return out.sort((a, b) => a.t - b.t);
}
/** each cycle goes to the latest shot before it, and a shot keeps one irrigation sample (the first; a real one before an empty one) with the drain of its own cycle.
    Only when that cycle has none, the first drain of the shot is shown, and then there is no ratio (same = both are of one cycle) */
function seyMatch(shots, cycles) {
  const M = shots.map(() => ({}));
  cycles.forEach((c) => {
    let i = -1; shots.forEach((s, k) => { if (s.t <= c.t) i = k; }); if (i < 0 || c.t - shots[i].t > CMP_LAG * 60000) return;
    const m = M[i]; if (c.drain && !m.first) m.first = c.drain; if (c.irr && (!m.irr || (!m.irr.ok && c.irr.ok))) { m.irr = c.irr; m.own = c.drain; }
  });
  return M.map((m) => ({ irr: m.irr, drain: m.own || m.first, same: !!m.own }));
}
/** one row per shot. tank = [[t, ec, ph]], sey = {S, N} = the raw answers of Seymour, f = the factor of Eldar's EC (from a hand measurement, as everywhere in the app) */
function irrCompare(events, tank, sey, f, now) {
  const EV = (events || []).map((e) => Object.assign({}, e, { t: Date.parse(e.at), prog: +e.prog })).sort((a, b) => a.t - b.t), pr = ELDAR.progs || [0, 999];
  const shots = EV.filter((e) => IRR.progs.includes(e.prog) && e.water > 0), own = EV.filter((e) => e.prog >= pr[0] && e.prog <= pr[1] && !IRR.progs.includes(e.prog));
  const m = { S: seyMatch(shots, seyCycles(sey.S || {}, 20)), N: seyMatch(shots, seyCycles(sey.N || {}, 6)) };
  return shots.map((s, i) => {
    const T = (tank || []).filter((p) => p[0] >= s.t - 15 * 60000 && p[0] <= s.t + 5 * 60000), r = { t: s.t, prog: s.prog, pend: now - s.t < CMP_LAG * 60000 };
    r.tank = { ec: cmpMed(T.map((p) => p[1]).filter((v) => v > 0)), ph: cmpMed(T.map((p) => p[2]).filter((v) => v > 0)) };
    const B = own.filter((e) => e.t <= s.t), k = B.map((e) => e.prog % 10 === 0 && e.water > 0).lastIndexOf(true);
    if (k >= 0) {   // after the mixing (11), and the fill itself (10) only when there is no such reading yet
      const L = B.slice(k), mix = L.filter((e) => e.prog % 10 === 1 && (e.ec > 0 || e.ph > 0)).pop(), x = mix || L[0];
      r.fill = { t: L[0].t, mixed: !!mix, ec: x.ec > 0 ? x.ec * (f || 1) : null, ph: x.ph > 0 ? x.ph : null };
      r.unsettled = L.some((e) => [0, 2, 3].includes(e.prog % 10) && s.t - e.t < CMP_SETTLE * 60000);
    }
    ['S', 'N'].forEach((q) => { const c = m[q][i]; r[q] = { irr: c.irr || null, drain: c.drain || null, ratio: c.irr && c.irr.ok && c.irr.ec && c.same ? c.drain.ec / c.irr.ec : null }; });
    return r;
  });
}
/** the median gaps between the sources, only of shots that have both sides, and none under 3 pairs. A shot on a tank that had not settled is left out: its readings are not of one water */
function irrCompareSum(all) {
  const rows = all.filter((r) => !r.unsettled);
  const gap = (a, b) => { const o = {}; ['ec', 'ph'].forEach((k) => { const L = rows.filter((r) => a(r) && b(r) && a(r)[k] != null && b(r)[k] != null).map((r) => a(r)[k] - b(r)[k]); o[k] = L.length >= 3 ? { v: cmpMed(L), n: L.length } : null; }); return o; };
  const tk = (r) => r.tank, sy = (q) => (r) => r[q].irr && r[q].irr.ok ? r[q].irr : null;
  return { eldar: gap(tk, (r) => r.fill), S: gap(sy('S'), tk), N: gap(sy('N'), tk) };
}
async function irrCompareLoad(days) {
  const get = (q) => seyKeys(SEY_DRAIN[q], SEY_REQ.cyc, days).catch(() => null), tk = (i) => stSensor(TANK.dev, TANK.id, i, days).catch(() => null);
  /* two days more of Eldar, for the fill before the first irrigation of the days */
  const [e, S, N, ec, ph] = await Promise.all([mxGet('eldar' + (days + 2), () => api('action=eldar&days=' + (days + 2))), get('S'), get('N'), tk(0), tk(1)]);
  if (e.irr) { IRR = Object.assign({ pots: 1290, progs: [15, 16, 17] }, e.irr); store.set('irrcfg', IRR); }
  const now = Date.now(), H = new Map(ph || []), f = (e.irr && e.irr.ecf && e.irr.ecf.f) || 1;
  return { off: { S: !S, N: !N }, rows: irrCompare(e.events, (ec || []).map(([t, v]) => [t, v, H.get(t)]), { S, N }, f, now).filter((r) => now - r.t <= days * DAY), fail: [!S && 'Seymour דרום', !N && 'Seymour צפון', !(ec && ph) && 'המיכל'].filter(Boolean) };
}
METRICS.irr_ret = { name: 'נשאר במצע אחרי השקיה (משקל ÷ אלדר)', unit: '%', color: COL.w, d: 0, dots: true, load: async (d) => (await irrData(d)).filter((x) => x.ret != null && !x.unsure).map((x) => [x.t, x.ret]) };
METRICS.irr_drain = { name: 'נקז משוער (100% פחות מה שנשאר)', unit: '%', color: COL.rh, d: 0, dots: true, load: async (d) => (await irrData(d)).filter((x) => x.ret != null && !x.unsure).map((x) => [x.t, Math.max(0, 100 - x.ret)]) };
METRICS.irr_first = { name: 'נקז בכל השקיה, לפי המשקלים (חצי ומעלה = העציץ מלא)', unit: '%', color: COL.rh, d: 0, dots: true, load: async (d) => [].concat(...(await steerFetch()).map((x) => (x.wat || []).map((w) => [w.t, w.drain / w.ml * 100]))).filter((x) => x[0] >= Date.now() - d * DAY).sort((a, b) => a[0] - b[0]) };
METRICS.irr_day = { name: 'מים לעציץ ביום (אלדר)', unit: 'ל׳', color: COL.rh, d: 2, dots: true, load: async (d) => { const D = {}; (await irrData(d)).forEach((x) => { const k = new Date(x.t).setHours(12, 0, 0, 0); D[k] = (D[k] || 0) + x.exp / 1000; }); return Object.keys(D).map(Number).sort().map((k) => [k, D[k]]); } };
METRICS.noise = { name: 'רעש חשמלי במשקל (קפיצה בין קריאות)', unit: 'g', color: '#94a3b8', d: 1, load: (d) => plantW(((R.grow && R.grow.cycle) || {}).scale || 'M5-grow', d, 'j') };
const inBand = (v, b, soft) => v == null ? '' : v >= b[0] && v <= b[1] ? 'good' : v >= b[0] - soft && v <= b[1] + soft ? 'warn' : 'bad';
/** the irrigation days of the grow room (steer.js) */
async function steerFetch() {
  const sub = (k) => mxGet('smr' + k + '9', () => seyKeys(SEY_DRAIN[k], 'soilMoisture,runoffVolume,runoffCycleEC', 9)).catch(() => ({}));   // the moisture + the drain (for the first-drain mark)
  const [e, p, sS, sN, ec] = await Promise.all([mxGet('eldar9', () => api('action=eldar&days=9')), mxGet('pw9', () => api('action=plantweight&days=9')), sub('S'), sub('N'), steerEcSubs(9)]);
  if (e.irr) { IRR = Object.assign({ pots: 1290, progs: [15, 16, 17] }, e.irr); store.set('irrcfg', IRR); }
  return withNotes(await growNotes(), () => steerDays(e.events, p.points, 8, Object.assign({ S: sS.soilMoisture || [], N: sN.soilMoisture || [], rvS: sS.runoffVolume || [], rvN: sN.runoffVolume || [], dcS: sS.runoffCycleEC || [], dcN: sN.runoffCycleEC || [] }, ec)));
}
/** the rubrics of the group "השקיה" */
function steerRubrics(add) {
  if (!isOwner()) return;   // the phases against their targets: only in the owner's phones
  const D = R.steer; if (!D) { add('השקיה', 'steer|p3', 'ייבוש לילה P3', '…', '%', 'crop steering', ''); return; }
  const today = D[0], night = D.find((d) => d.p3 && !d.p3.ongoing) || null, t = today.tgt;
  add('השקיה', 'steer|p3', 'ייבוש לילה P3', night ? fmt(night.p3.pct, 1) : '—', '%', night ? 'יעד ' + night.tgt.p3[0] + '–' + night.tgt.p3[1] + ' · הלילה של ' + dm(night.L0) : 'יעד ' + t.p3[0] + '–' + t.p3[1] + ' · אין עדיין לילה מלא', night ? inBand(night.p3.pct, night.tgt.p3, 2) : '');
  add('השקיה', 'steer|p2', 'ייבוש P2', today.p2 && today.p2.max != null ? fmt(today.p2.max, 1) : '—', '%', 'יעד ' + t.p2[0] + '–' + t.p2[1] + ' · היום, בין השקיות', today.p2 && today.p2.max != null ? inBand(today.p2.max, t.p2, 1) : '');
  add('השקיה', 'steer|p1', 'P1 עד רוויה', today.p1 ? String(today.p1.shots) : '—', today.p1 ? 'השקיות' : '', today.p1 ? hm(today.p1.from) + '–' + hm(today.p1.to) + ' · ראשונה ' + Math.round(today.first) + ' דק׳ אחרי הדלקה (יעד ' + t.first + ')' : 'עוד לא היו השקיות היום', '');
  add('השקיה', 'steer|last', 'השקיה אחרונה', today.shots.length ? hm(today.shots[today.shots.length - 1]) : '—', '', today.shots.length ? fmt(today.last, 1) + ' ש׳ לפני כיבוי · יעד ' + t.last : '', today.shots.length && today.last != null ? (Math.abs(today.last - t.last) <= 0.5 ? 'good' : Math.abs(today.last - t.last) <= 1.5 ? 'warn' : 'bad') : '');
  // the scale against the substrate sensors of Seymour: do they move together? (a jump of the scale, a sensor out of the substrate…)
  const mt = steerMatch(D), rs = [mt.S, mt.N].filter((v) => v != null), rmin = rs.length ? Math.min(...rs) : null;
  add('תקינות', 'steer|match', 'התאמה משקל–מצע', rmin != null ? fmt(rmin, 2) : '—', '', rs.length ? ['S', 'N'].filter((k) => mt[k] != null).map((k) => (k === 'S' ? 'דרום ' : 'צפון ') + fmt(mt[k], 2)).join(' · ') + ' · 24 ש׳ (1 = יחד)' : 'אין נתוני מצע', rmin == null ? '' : rmin >= 0.7 ? 'good' : rmin >= 0.4 ? 'warn' : 'bad');
}
/** every rubric of a room: {g: group, key, label, value, unit, sub, cls, meta, t: when it was measured, old: it is not a current value, tgt: target}.
    all = also what only the search shows (the VPD of every station, the trace elements, the calculated EC) */
function roomMetrics(room, all) {
  const out = [], grow = room === growRoomOf(), now = Date.now(), c = (R.grow && R.grow.cycle) || {}, P = R.grow ? plantNow(R.grow.points || [], c) : null, ph = (phaseOf(c) || {}).ph;
  const add = (g, key, label, value, unit, sub, cls, meta, x) => out.push(Object.assign({ g, key, label, value, unit, sub, cls, meta }, x));
  const air = P && P.airNow ? { t: P.airNow.t, old: now - P.airNow.t >= 30 * 60000 } : { old: true }, wt = P && P.t ? { t: P.t, old: now - P.t >= 30 * 60000 } : { old: true };
  if (grow && P) {
    const a = P.airNow, fresh = a && Date.now() - a.t < 30 * 60000;
    add('אוויר', 'vpd', 'VPD', fresh ? fmt(a.vpd, 2) : '—', 'kPa', ph ? 'יעד ' + ph.vpd[0] + '–' + ph.vpd[1] : '', fresh && ph ? band(a.vpd, ph.vpd, .15) : fresh ? '' : 'off', null, air);
    add('אוויר', 'temp', 'טמפרטורה', fresh ? fmt(a.temp, 1) : '—', '°C', ph ? 'יעד ' + ph.temp[0] + '–' + ph.temp[1] : '', fresh && ph ? band(a.temp, ph.temp, 1.5) : '', null, air);
    add('אוויר', 'rh', 'לחות', fresh ? fmt(a.rh) : '—', '%', ph ? 'יעד ' + ph.rh[0] + '–' + ph.rh[1] : '', fresh && ph ? band(a.rh, ph.rh, 5) : '', null, air);
    const SN = R.steer ? steerNow(R.steer) : null;   // the same dryback as the crop steering, the monitor and the batch page
    if (SN) add('צמח ומשקל', 'steer|dry', 'ייבוש מההשקיה האחרונה', fmt(SN.dry, 1), '%', 'יעד ' + SN.band[0] + '–' + SN.band[1] + ' (' + SN.phase + ')' + (SN.full != null ? ' · מהמלא ' + fmt(SN.full, 1) + '%' : '') + (SN.last ? ' · השקיה ' + hm(SN.last) : '') + (SN.steps ? ' · ⚠ קפיצה במשקל תוקנה' : ''), SN.cls, null, wt);
    else add('צמח ומשקל', 'db', 'ייבוש', P.db != null ? fmt(P.db, 1) : '—', '%', ph ? 'יעד ' + ph.db[0] + '–' + ph.db[1] : '', P.db != null && P.db >= P.lim ? 'bad' : '', null, wt);
    add('צמח ומשקל', 'w', 'משקל', P.w != null ? fmt(P.w) : '—', 'g', P.t ? ago(P.t) : '', '', null, wt);
  }
  roomStations(room).forEach((s) => {
    const nm = s.name && s.name !== s.id ? s.name : s.id, where = s.spot || nm, off = !s.last || Date.now() - Date.parse(s.last) > RM_OFF * 60000, at = (x) => { const t = Date.parse(x || s.last); return { t: isFinite(t) ? t : null, old: !(now - t <= RM_OFF * 60000) }; };
    const scale = grow && s.id === c.scale;
    if (!scale && s.w != null) add('צמח ומשקל', 'pw|' + s.id + '|w', 'משקל', fmt(s.w), 'g', where, off ? 'off' : '', null, at(s.wAt));
    if (s.dev) {                                             // an air sensor of Seymour; in the propagation room against the targets of the day
      const q = s.id === PROP_ST ? propNow(store.get('hub')) : null, v = s.t != null ? vpdOf(+s.t, +s.h) : null, has = v != null;
      [['v', 'VPD', 'kPa', 2, v, 'vpd'], ['t', 'טמפרטורה', '°C', 1, s.t, 'temp'], ['h', 'לחות', '%', 0, s.h, 'rh']].forEach(([k, lab, unit, d, x, g]) => { const c = propCheck(q, g, x);
        add('אוויר', 'pw|' + s.id + '|' + k, lab, has ? fmt(x, d) : '—', unit, [off ? '⚠ לא מדווח' + (s.last ? ' · ' + ago(Date.parse(s.last)) : '') : c[0], s.spot, 'Seymour'].filter(Boolean).join(' · '), off ? 'off' : c[1], null, at(s.airAt)); });
      return;
    }
    if (!scale && s.t != null) {
      add('אוויר', 'pw|' + s.id + '|t', 'טמפרטורה', fmt(s.t, 1), '°C', where, off ? 'off' : '', null, at(s.airAt));
      add('אוויר', 'pw|' + s.id + '|h', 'לחות', fmt(s.h), '%', where, off ? 'off' : '', null, at(s.airAt));
      if (all && s.h != null) add('אוויר', 'pw|' + s.id + '|v', 'VPD', fmt(vpdOf(+s.t, +s.h), 2), 'kPa', where, off ? 'off' : '', null, at(s.airAt));
    }
    if (s.id === TANK.dev) return tankTiles(add, s, (s.sensors || {})[TANK.id], grow);
    Object.keys(s.sensors || {}).sort((a, b) => a - b).forEach((id) => {
      const x = s.sensors[id], def = RM_SENSOR[id], cal = (s.cal || {})[id];
      (def || [['מכשיר ' + id, 0, '', 2, 'אחר']]).forEach(([lab, idx, unit, d, g, isEc]) => {
        let v = Number(x.v[idx]); const useCal = isEc && cal;
        if (useCal) v = Math.max(0, cal.a * v + (cal.b || 0));
        add(g, 'st|' + s.id + '|' + id + '|' + idx + '|' + (useCal ? 1 : 0), lab, fmt(v, d), isEc && !useCal ? 'גולמי' : unit, where + (isEc && !useCal ? ' · לא מכויל' : ''), off ? 'off' : '',
          { n: lab + ' · ' + where, u: isEc && !useCal ? 'גולמי' : unit, d }, at(x.at));
      });
      if (String(id) === '1') { const k = 'dli|' + s.id + '|1', sum = R.dli[k]; add('קרינה', k, 'DLI', sum != null ? fmt(sum, 1) : '…', 'mol/m²', '24 שעות אחרונות · ' + where, '', { n: where, u: 'mol/m²', d: 1 }, at(x.at)); }
    });
  });
  if (grow) {
    const sy = (k, g, label, unit, d, sub) => { const at = R.at[k], old = at && Date.now() - at > 6 * 3600000, M = METRICS[k], lim = M.dots ? 24 * 3600000 : 60 * 60000;
      add(g, k, label, R.vals[k] != null ? fmt(R.vals[k], d) : k in R.vals ? '—' : '…', unit, sub + (at && /^(ppm_|ec_fill|ph_fill|drain|runoff)/.test(k) ? ' · ' + dm(at) + ' ' + hm(at) : ''), old && /^(ppm_|ec_fill|ph_fill)/.test(k) ? 'warn' : '', null, { t: at || null, old: !(at && now - at <= lim), tgt: M.band && ph ? ph[M.band] : null }); };
    sy('leaf', 'אוויר', 'VPD עלה', 'kPa', 2, 'Seymour');
    sy('leaft', 'אוויר', 'טמפ׳ עלה', '°C', 1, 'Seymour');
    sy('co2', 'אוויר', 'CO₂', 'ppm', 0, 'Seymour');
    sy('ppfd', 'קרינה', 'PPFD', 'µmol', 0, 'Seymour');
    sy('br', 'קרינה', 'כחול : אדום', '', 2, 'Seymour');
    sy('drainS', 'מצע ונקז', 'EC נקז דרום', 'mS/cm', 2, 'Seymour');
    sy('drainN', 'מצע ונקז', 'EC נקז צפון', 'mS/cm', 2, 'Seymour');
    sy('drainPhS', 'מצע ונקז', 'pH השקיה דרום', '', 2, 'Seymour');
    sy('drainPhN', 'מצע ונקז', 'pH השקיה צפון', '', 2, 'Seymour');
    sy('runoffPhS', 'מצע ונקז', 'pH נקז דרום', '', 2, 'Seymour');
    sy('runoffPhN', 'מצע ונקז', 'pH נקז צפון', '', 2, 'Seymour');
    sy('moistS', 'מצע ונקז', 'לחות מצע דרום', '%', 1, 'Seymour');
    sy('moistN', 'מצע ונקז', 'לחות מצע צפון', '%', 1, 'Seymour');
    ['N', 'P', 'K', 'Ca', 'Mg', 'S'].forEach((e) => sy('ppm_' + e, 'דישון', e, 'ppm', 0, 'מילוי'));
    sy('ppm_NH4', 'דישון', 'NH4', 'ppm', 1, 'חלק מה-N · מילוי');
    sy('ec_fill', 'דישון', 'EC מילוי', 'mS/cm', 2, 'אלדר · אחרי ערבוב');
    sy('ph_fill', 'דישון', 'pH מילוי', '', 2, 'אלדר · אחרי ערבוב');
    if (all) { ['Fe', 'Mn', 'Zn', 'B', 'Cu', 'Mo'].forEach((e) => sy('ppm_' + e, 'דישון', e, 'ppm', 2, 'מילוי')); sy('ec_fillcalc', 'דישון', 'EC מילוי מחושב', 'mS/cm', 2, 'מהמינונים'); }
    // irrigation: how much of what Eldar gave stayed in the pot on the scale
    const I = R.irr, done = I ? I.rows.filter((x) => x.ret != null && !x.unsure) : [], last = done[done.length - 1], d0 = new Date().setHours(0, 0, 0, 0), today = I ? I.rows.filter((x) => x.t >= d0) : [];
    add('השקיה', 'irr_ret', 'נשאר במצע', last ? fmt(last.ret) : I ? '—' : '…', '%', last ? 'השקיה ' + hm(last.t) + ' · ' + fmt(Math.max(0, last.gain)) + ' מתוך ' + fmt(last.exp) + ' מ״ל' + (I.rows.length && I.rows[I.rows.length - 1].unsure ? ' · האחרונה לא נמדדה (טמפ׳ השתנתה)' : '') : I && I.rows.length ? 'השקיות היום לא נמדדו – הטמפ׳ השתנתה מהר' : 'השקיה אחרונה', last && last.ret < IRR_LOW ? 'bad' : '');
    add('השקיה', 'irr_drain', 'נקז משוער', last ? fmt(Math.max(0, 100 - last.ret)) : I ? '—' : '…', '%', 'מה שלא נשאר במצע · ' + (last ? hm(last.t) : ''), '');
    { const dd = R.steer && steerDayDrain(R.steer[0]), L = dd ? dd.scales.filter((x) => x.fill) : [], F = L.filter((x) => x.fill.t);   // the same calculation as the daily summary on Telegram
      add('השקיה', 'irr_first', 'העציצים התמלאו היום', !R.steer ? '…' : !L.length ? '—' : F.length === L.length ? hm(Math.max(...F.map((x) => x.fill.t))) : F.length ? F.length + '/' + L.length : 'עוד לא', '',
        !R.steer ? '' : !dd ? 'עוד לא היו השקיות היום' : !L.length ? 'לא נמדד' : L.map((x) => x.name + ': ' + (x.fill.t ? hm(x.fill.t) : 'עוד לא')).join(' · '), !L.length ? '' : F.length === L.length ? 'good' : 'warn'); }
    steerRubrics(add);
    add('השקיה', 'irr_day', 'השקיות היום', I ? String(today.length) : '…', '', I ? fmt(today.reduce((a, x) => a + x.exp, 0) / 1000, 2) + ' ל׳ לעציץ · אלדר' : '', '');
    // electrical noise of the scale: the jitter between readings that follow each other (g) and the broken readings (spikes)
    const np = ((R.grow && R.grow.points) || []).filter((p) => p.device === (c.scale || 'M5-grow') && p.j != null), nl = np[np.length - 1];
    if (nl) add('תקינות', 'noise', 'רעש חשמלי', fmt(+nl.j, 1), 'g', 'משקל · ' + (+nl.sp ? +nl.sp + ' קפיצות ב-5 דק׳' : 'בלי קפיצות') + ' · ' + hm(Date.parse(nl.at)), +nl.j > 10 || +nl.sp > 3 ? 'bad' : +nl.j > 6 || +nl.sp > 0 ? 'warn' : '', null, { t: Date.parse(nl.at), old: now - Date.parse(nl.at) > 30 * 60000 });
  }
  return out;
}
/* ---------- the search of metrics: "VPD" → every VPD of every room, with the value now and its target ----------
   A metric has tags; a tag has the words people type for it, in both languages. No page and no network in msNorm / msTags / msFind (tests). */
const MS_WORDS = {
  vpd: ['vpd', 'vapor pressure deficit', 'vapour pressure deficit', 'גירעון לחץ אדים'], temp: ['טמפ', 'טמפרטורה', 'חום', 'temp', 'temperature'],
  rh: ['לחות', 'לחות יחסית', 'לחות אוויר', 'rh', 'humidity', 'relative humidity'], moist: ['לחות', 'לחות מצע', 'רטיבות', 'moisture', 'vwc'],
  co2: ['co2', 'פחמן דו חמצני', 'carbon dioxide'], air: ['אוויר', 'אקלים', 'air', 'climate'], leaf: ['עלה', 'עלים', 'leaf'],
  ec: ['ec', 'מוליכות', 'conductivity'], ph: ['ph', 'חומציות', 'acidity'], drain: ['נקז', 'drain', 'drainage', 'runoff'], substrate: ['מצע', 'substrate', 'soil', 'media'],
  ppfd: ['ppfd', 'par'], dli: ['dli'], light: ['אור', 'תאורה', 'קרינה', 'light'], spectrum: ['ספקטרום', 'כחול', 'אדום', 'spectrum', 'blue', 'red'],
  weight: ['משקל', 'weight', 'scale'], dry: ['ייבוש', 'דרייבק', 'dryback', 'dry back', 'drying'], irr: ['השקיה', 'השקיות', 'מים', 'irrigation', 'water'], noise: ['רעש', 'noise'],
  fert: ['דישון', 'דשן', 'מילוי', 'מיכל', 'fertilizer', 'feeding', 'fill', 'tank'], tank: ['מיכל', 'מיכל השקיה', 'tank', 'irrigation tank', 'water tank'],
  N: ['n', 'npk', 'חנקן', 'nitrogen'], P: ['p', 'npk', 'זרחן', 'phosphorus'], K: ['k', 'npk', 'אשלגן', 'potassium'], Ca: ['ca', 'סידן', 'calcium'], Mg: ['mg', 'מגנזיום', 'magnesium'], S: ['s', 'גופרית', 'sulfur', 'sulphur'],
  NH4: ['nh4', 'אמון', 'אמוניום', 'ammonium'], Fe: ['fe', 'ברזל', 'iron'], Mn: ['mn', 'מנגן', 'manganese'], Zn: ['zn', 'אבץ', 'zinc'], B: ['b', 'בור', 'boron'], Cu: ['cu', 'נחושת', 'copper'], Mo: ['mo', 'מוליבדן', 'molybdenum'],
};
const MS_TAGS = { vpd: 'vpd air', temp: 'temp air', rh: 'rh air', leaf: 'vpd leaf', leaft: 'temp leaf', co2: 'co2 air', ppfd: 'ppfd light', br: 'spectrum light', db: 'dry weight', w: 'weight', noise: 'noise weight',
  drainS: 'ec drain', drainN: 'ec drain', drainPhS: 'ph irr', drainPhN: 'ph irr', runoffPhS: 'ph drain', runoffPhN: 'ph drain', moistS: 'moist substrate', moistN: 'moist substrate', ec_fill: 'ec fert', ec_fillcalc: 'ec fert', ph_fill: 'ph fert', ppm_NH4: 'NH4 N fert',
  irr_ret: 'irr substrate', irr_drain: 'irr drain', irr_first: 'irr drain', irr_day: 'irr', 'steer|dry': 'dry weight irr', 'steer|p3': 'dry irr', 'steer|p2': 'dry irr', 'steer|p1': 'irr', 'steer|last': 'irr', 'steer|match': 'weight substrate' };
const MS_FIELD = { t: 'temp air', h: 'rh air', v: 'vpd air', w: 'weight', vpd: 'vpd air', ppfd: 'ppfd light', leaf: 'temp leaf', co2: 'co2 air', vpdLeaf: 'vpd leaf' };
const msNorm = (s) => String(s == null ? '' : s).toLowerCase().replace(/₂/g, '2').replace(/[׳״'"`´’]/g, '').replace(/[^\p{L}\p{N}.]+/gu, ' ').trim();
/** the tags of a metric, from its key (st|… sensors: from their name) */
function msTags(x) {
  const k = String(x.key), p = k.split('|');
  if (MS_TAGS[k]) return MS_TAGS[k].split(' ');
  if (p[0] === 'ppm_' + k.slice(4)) return [k.slice(4), 'fert'];
  if (p[0] === 'pw') return (MS_FIELD[p[2]] || '').split(' '); if (p[0] === 'sey') return (MS_FIELD[p[1]] || '').split(' ');
  if (p[0] === 'dli') return ['dli', 'light']; if (p[0] === 'st' && p[2] === String(TANK.id)) return [p[3] === '1' ? 'ph' : 'ec', 'tank'];
  const w = ' ' + msNorm(x.label) + ' '; return Object.keys(MS_WORDS).filter((t) => t.length > 1 && t !== 'rh' && MS_WORDS[t].some((s) => s.length > 1 && w.includes(' ' + s + ' ')));
}
/** the metrics that fit every word of the query. A whole known word ("pH", "K") means only its tag; a part of a word ("hum") fits what starts with it */
function msFind(L, query) {
  const q = msNorm(query).replace(/^n p k$/, 'npk').split(' ').filter((w) => w && !/^(כל|מדד|מדדי|מדדים|all|metrics?)$/.test(w)), U = [];
  if (!q.length) return [];
  for (let i = 0; i < q.length;) {
    let n = Math.min(3, q.length - i), tags = [];
    for (; n; n--) { const s = q.slice(i, i + n).join(' '); tags = Object.keys(MS_WORDS).filter((t) => MS_WORDS[t].includes(s)); if (tags.length) break; }
    const w = q.slice(i, i + (n || 1)).join(' '), exact = tags.length > 0;
    if (!exact && w.length > 1) tags = Object.keys(MS_WORDS).filter((t) => MS_WORDS[t].some((s) => s.startsWith(w)));
    U.push({ w, tags, exact }); i += n || 1;
  }
  return L.filter((x) => { const T = msTags(x), W = msNorm([x.label, x.sub, x.unit, x.room, x.more].join(' ')).split(' ');
    return U.every((u) => u.tags.some((t) => T.includes(t)) || W.some((w) => w === u.w || (!u.exact && u.w.length > 1 && w.startsWith(u.w)))); });
}
/** what the search says about the value: {v: value, note, old} – a value that is not from now is never shown as current */
function msState(x, loading, now) {
  const when = (t) => (dayKey(t) === dayKey(now) ? '' : dm(t) + ' ') + hm(t), tg = x.tgt && !/יעד/.test(x.sub || '') ? 'יעד ' + x.tgt[0] + '–' + x.tgt[1] : '', J = (...a) => a.filter(Boolean).join(' · ');
  if (x.value === '…' && loading) return { v: '…', note: J('טוען…', tg), old: true };
  if (x.value === '…' || x.value === '—') return { v: '—', note: J(x.t ? 'לא מדווח מאז ' + when(x.t) : 'אין נתון', tg || x.sub), old: true };
  if (x.old) return { v: x.value, note: /^⚠/.test(x.sub || '') ? x.sub : J('⚠ לא עדכני', x.t ? 'נמדד ' + when(x.t) : 'זמן המדידה לא ידוע', tg || x.sub), old: true };
  return { v: x.value, note: J(tg, x.sub, x.t && !String(x.sub || '').includes(hm(x.t)) ? when(x.t) : ''), old: false };
}
/** every metric of every room: the stations, the grow room with Seymour + Eldar, and the other rooms Seymour measures */
function allMetrics() {
  const L = [], rooms = [...new Set(((R.st && R.st.stations) || []).filter((s) => !s.hidden && s.room).map((s) => String(s.room)))];
  rooms.forEach((room) => roomMetrics(room, true).forEach((x) => { const p = x.key.split('|'), ec = p[0] === 'st' && typeof STEER_EC !== 'undefined' && p[1] === STEER_EC.dev && STEER_EC.ids.includes(+p[2]) && p[3] === '0';
    L.push(Object.assign(x, { room }, ec ? { label: 'EC מצע ' + p[2], meta: Object.assign({}, x.meta, { n: 'EC מצע ' + p[2] }) } : {})); }));   // our substrate EC sensors, as on the crop-steering chart
  if (!((R.st && R.st.stations) || []).some((s) => s.dev)) (R.sey || []).filter((s) => String(s.label).indexOf(SEY_IN1) < 0).forEach((s) => Object.keys(SEY_F).forEach((f) => {
    const P = (s.points || []).filter((p) => p[f] != null && isFinite(p[f])), l = P[P.length - 1], F = SEY_F[f]; if (!l) return;
    const t = Date.parse(l.at); L.push({ g: F[4], key: 'sey|' + f + '|' + s.label, label: F[0], value: fmt(+l[f], F[2]), unit: F[1], sub: 'Seymour', cls: '', room: String(s.label).split(' - ')[0], t, old: Date.now() - t > 60 * 60000 }); }));
  return L;
}
const needJs = (src, have) => have ? null : new Promise((ok) => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = ok; document.head.appendChild(s); });
/* the values that do not come with the stations – asked only once somebody searches, and again after 4 minutes */
const MS = { at: 0, busy: false, draw: () => {} };
async function metricsLoad() {
  if (MS.busy || !R.st || !R.grow || Date.now() - MS.at < 4 * 60000) return; MS.at = Date.now(); MS.busy = true;
  const D = () => MS.draw(), grow = growRoomOf() != null, quiet = (p) => Promise.resolve(p).catch(() => {});
  await Promise.all([needJs('fert.js', typeof forward === 'function'), needJs('steer.js', typeof steerDays === 'function')]);
  await Promise.all([quiet(mxGet('sey1', () => api('action=seymour&days=1')).then((j) => { R.sey = j.sensors || []; D(); }))].concat(!grow ? [] : [
    roomVals(RM_VALS.concat(['ppm_Fe', 'ppm_Mn', 'ppm_Zn', 'ppm_B', 'ppm_Cu', 'ppm_Mo', 'ec_fillcalc']), D),
    quiet(irrData(1).then((rows) => { R.irr = { rows }; D(); })), quiet(steerFetch().then((d) => { R.steer = d; D(); }))]).concat(
    R.st.stations.filter((s) => !s.hidden && s.sensors && s.sensors[1]).map((s) => quiet(stSensor(s.id, 1, 0, 2).then((P) => { P = P.filter((p) => p[1] != null && isFinite(p[1])); R.dli['dli|' + s.id + '|1'] = P.length ? dliSum(P, Date.now() - DAY, Date.now()) : null; D(); })))));
  MS.busy = false; D();
}
/** the search line. o: {room: this page's room (its results come first), steer(room): opens the crop steering of a room} */
function metricSearch(box, o) {
  box.innerHTML = '<div class="ms"><span aria-hidden="true">🔎</span><input id="msQ" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="חיפוש מדד: VPD, לחות, נקז, EC…" aria-label="חיפוש מדד"><button id="msX" aria-label="ניקוי החיפוש" hidden>✕</button></div><div id="msR"></div>';
  const q = $('msQ'), res = $('msR'); let rows = [], was = '', tm = null;
  MS.draw = () => {
    const txt = q.value.trim(); $('msX').hidden = !q.value; let h = '';
    if (txt) {
      metricsLoad(); const all = allMetrics(), wait = MS.busy || !R.st || !R.grow, g = growRoomOf(), tr = window.i18nTr; if (tr) all.forEach((x) => { x.more = tr(x.label + ' ' + x.room); });
      rows = msFind(all, txt); const rank = (r) => r === o.room ? 0 : r === g ? 1 : 2, rooms = [...new Set(rows.map((x) => x.room))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'he', { numeric: true }));
      h = rooms.map((r) => '<h3>' + esc(/^\d+$/.test(r) ? 'חדר ' + r : r) + '</h3>' + rows.map((x, i) => { if (x.room !== r) return ''; const s = msState(x, wait, Date.now());
        return '<button class="msr' + (s.old ? ' old' : x.cls ? ' ' + x.cls : '') + '" data-i="' + i + '"><span class="n">' + esc(x.label) + '</span><b class="num">' + esc(s.v) + (x.unit && s.v !== '—' ? ' <small>' + esc(x.unit) + '</small>' : '') + '</b><small class="s">' + esc(s.note) + '</small></button>'; }).join('')).join('') +
        (wait ? '<p class="muted small">טוען מדדים נוספים…</p>' : rows.length ? '' : '<p class="muted small">לא נמצא מדד בשם הזה</p>');
    }
    if (h !== was) { const f = document.activeElement && document.activeElement.dataset && res.contains(document.activeElement) ? document.activeElement.dataset.i : null; res.innerHTML = was = h; if (f != null && res.querySelector('[data-i="' + f + '"]')) res.querySelector('[data-i="' + f + '"]').focus(); }
  };
  q.oninput = () => { clearTimeout(tm); tm = setTimeout(MS.draw, 150); };
  q.onkeydown = (e) => { if (e.key === 'Escape') $('msX').onclick(); };
  $('msX').onclick = () => { q.value = ''; MS.draw(); q.focus(); };
  res.onclick = (e) => { const b = e.target.closest('[data-i]'), x = b && rows[+b.dataset.i]; if (!x) return; track('search', x.key);
    if (/^steer\|/.test(x.key)) return o.steer(x.room);
    openMetric(x.key, x.room === growRoomOf() ? (phaseOf((R.grow && R.grow.cycle) || {}) || {}).ph || null : null, x.meta, x.room); };
}
/* ---------- what to show: a checkbox per group and per metric (room page, monitor). Kept as {group: true, "group|key": true} = hidden ---------- */
const VIS = {
  shown: (H, g, k) => !H[g] && !H[g + '|' + k],
  state: (H, g, K) => { const n = K.filter((k) => VIS.shown(H, g, k)).length; return !n ? 'none' : n === K.length ? 'all' : 'some'; },
  /** one metric of group g (K = the metrics of the group now). Shown inside a hidden group = the group opens with it alone */
  item(H, g, K, k, on) { H = Object.assign({}, H); if (on && H[g]) { delete H[g]; K.forEach((x) => { H[g + '|' + x] = true; }); } if (on) delete H[g + '|' + k]; else H[g + '|' + k] = true; return H; },
  /** a whole group. A hidden group comes back as it was; a group shown in part is shown whole */
  group(H, g, K, on) { H = Object.assign({}, H); const was = H[g]; delete H[g]; if (!on) H[g] = true; else if (!was || VIS.state(H, g, K) === 'none') K.forEach((k) => { delete H[g + '|' + k]; }); return H; },
  none: (groups) => Object.fromEntries(groups.map((g) => [g, true])),
};
/** the list of checkboxes. G: [{g, name, col, items: [{key, html}]}]; o: {groups: every group there is, get(): hidden, set(hidden), arrows(gi, i)?: the buttons of a line} */
function pickDraw(el, G, o) {
  const H = o.get(), box = (id, on) => '<input type="checkbox" data-pk="' + id + '"' + (on ? ' checked' : '') + '>', ar = o.arrows || (() => ''), keys = (x) => x.items.map((i) => i.key), f = el.contains(document.activeElement) ? document.activeElement.dataset : null;
  el.innerHTML = '<div class="links" style="margin:0"><button class="btn" data-pall="1">☑ הכול</button><button class="btn" data-pall="">☐ כלום</button></div>' +
    G.map((x, gi) => '<div class="ar g" style="--gc:' + x.col + '"><label>' + box(gi, VIS.state(H, x.g, keys(x)) === 'all') + '<span>' + x.name + '</span></label>' + ar(gi) + '</div>' +
      x.items.map((it, i) => { const on = VIS.shown(H, x.g, it.key); return '<div class="ar t' + (on ? '' : ' off') + '"><label>' + box(gi + '|' + i, on) + '<span>' + it.html + '</span></label>' + ar(gi, i) + '</div>'; }).join('')).join('');
  el.querySelectorAll('[data-pk]').forEach((b) => { const [gi, i] = b.dataset.pk.split('|'), x = G[+gi], K = keys(x); if (i == null) b.indeterminate = VIS.state(H, x.g, K) === 'some';
    b.onchange = () => o.set(i == null ? VIS.group(o.get(), x.g, K, b.checked) : VIS.item(o.get(), x.g, K, x.items[+i].key, b.checked)); });
  el.querySelectorAll('[data-pall]').forEach((b) => { b.onclick = () => o.set(b.dataset.pall ? {} : VIS.none(o.groups)); });
  if (f) { const n = [...el.querySelectorAll('input, button')].find((e) => JSON.stringify(e.dataset) === JSON.stringify(f)); if (n) n.focus(); }   // the list is drawn again after every press: the keyboard stays where it was
}
/* ---------- the monitor: every metric of the grow room, and its value at the moment of a photo ---------- */
/* the readings of Seymour as they came (the action seymour gives 30-min averages): field → [name, unit, decimals, colour, request, dots].
   One request brings all the fields of its kind. dots = one value per irrigation, not a continuous sensor */
const SEY_REQ = { air: 'airTemperature,airHumidity,VPD,CO2,leafTemperature', par: 'PAR', cyc: 'runoffPH,runoffCycleEC,runoffCycleVolume,irrigationCycleEC,irrigationCyclePH,irrigationVolume,irrigationCycleMinutes', soil: 'soilMoisture,soilPoreWaterEC,soilBulkEC,soilTemperature' };
const SEY_RAW_C = { airTemperature: ['טמפרטורה', '°C', 1, COL.temp, 'air'], airHumidity: ['לחות', '%', 0, COL.rh, 'air'], VPD: ['VPD', 'kPa', 2, COL.vpd, 'air'], leafTemperature: ['טמפ׳ עלה', '°C', 1, '#e879f9', 'air'], vpdLeaf: ['VPD עלה', 'kPa', 2, '#e879f9', 'air'], CO2: ['CO₂', 'ppm', 0, '#94a3b8', 'air'], PAR: ['PPFD', 'µmol', 0, '#f5c400', 'par'], DLI: ['DLI', 'mol', 1, '#f5c400', 'par'] };
const SEY_RAW_D = { runoffCycleEC: ['EC נקז', 'mS', 2, COL.rh, 'cyc', 1], runoffPH: ['pH נקז', '', 2, '#e879f9', 'cyc', 1], runoffCycleVolume: ['נפח נקז', 'L', 2, '#3b8cff', 'cyc', 1], irrigationCycleEC: ['EC השקיה', 'mS', 2, COL.vpd, 'cyc', 1], irrigationCyclePH: ['pH השקיה', '', 2, '#e879f9', 'cyc', 1], irrigationVolume: ['נפח השקיה', 'L', 2, '#3b8cff', 'cyc', 1], irrigationCycleMinutes: ['דקות השקיה', 'דק׳', 1, '#3b8cff', 'cyc', 1],
  soilMoisture: ['לחות מצע', '%', 1, COL.rh, 'soil'], soilPoreWaterEC: ['EC מי נקבוביות', 'mS', 2, COL.vpd, 'soil'], soilBulkEC: ['EC מצע כולל', 'mS', 2, COL.vpd, 'soil'], soilTemperature: ['טמפ׳ מצע', '°C', 1, COL.temp, 'soil'] };
const num1 = (p) => p && p[1] != null && isFinite(p[1]);
/** the pH of the drain, one per irrigation: while it drains runoffPH comes about once a minute – the last one (2 min back at most) when the cycle closed (its EC) */
function drainPhOf(ph, cyc) { return (cyc || []).map(([t]) => { const b = (ph || []).filter((p) => num1(p) && p[1] > 0 && p[0] <= t && t - p[0] <= 2 * 60000).sort((x, y) => x[0] - y[0]).pop(); return b ? [t, b[1]] : null; }).filter(Boolean); }
/** the readings of one field out of the answer of its request */
function seyRawPts(f, d) {
  if (f === 'DLI') return d.PAR || [];
  if (f === 'runoffPH') return drainPhOf(d.runoffPH, d.runoffCycleEC);
  if (f === 'irrigationCyclePH' || f === 'irrigationCycleEC') { const v = new Map(d.irrigationVolume || []); return (d[f] || []).filter((p) => v.get(p[0]) >= 0.1); }   // under 0.1 L = drain water left in the cup
  if (f === 'vpdLeaf') { const A = new Map(d.airTemperature || []), H = new Map(d.airHumidity || []); return (d.leafTemperature || []).filter((p) => num1(p) && A.get(p[0]) != null && H.get(p[0]) != null).map((p) => [p[0], Math.max(0, vpdOf(p[1], 0) - vpdOf(A.get(p[0]), 0) * H.get(p[0]) / 100)]); }
  return d[f] || [];
}
function seyRawMetric(dev, f) {
  const n = (dev === 'C' ? SEY_RAW_C : SEY_RAW_D)[f], id = dev === 'C' ? SEY_CLIM : SEY_DRAIN[dev]; if (!n || !id) return null;
  return Object.assign({ name: n[0] + (dev === 'S' ? ' דרום' : dev === 'N' ? ' צפון' : '') + ' (Seymour)', unit: n[1], d: n[2], color: n[3], dots: !!n[5], load: async (d) => seyRawPts(f, await seyKeys(id, SEY_REQ[n[4]], d)) }, f === 'DLI' ? { at: dliAt } : {});
}
const AT_NEAR = 10 * 60000, AT_SAME = 3 * 60000;
/** the value of a metric at the moment t: {v, t: when it was really measured} or null = nothing was measured then.
    Continuous = the nearest reading, near at most away (10 min). One per irrigation / fill (dots) = the last one at or before t, M.lim back at most (a day) */
function valueAt(M, pts, t, near) {
  if (!pts) return null; if (M.at) return M.at(pts, t, near);
  let b = null; const max = M.dots ? M.lim || DAY : near || AT_NEAR;
  pts.forEach((p) => { if (!num1(p)) return; const d = M.dots ? t - p[0] : Math.abs(t - p[0]); if (d >= 0 && d <= max && (!b || d < b.d)) b = { v: +p[1], t: p[0], d }; });
  return b && { v: b.v, t: b.t };
}
/** the light of the 24 hours up to t – only when the sensor reported around t and the readings reach back all 24 hours */
function dliAt(pts, t, near) { const r = valueAt({}, pts, t, near); return r && pts[0][0] <= t - DAY + 30 * 60000 && { v: dliSum(pts.filter(num1), t - DAY, t), t: r.t } || null; }
/** the time to write next to a value: always for one per irrigation / fill, else only when it is not from the same moment ('' = the same) */
const atWhen = (M, r, t) => !r || (!M.dots && Math.abs(r.t - t) <= AT_SAME) ? '' : (dayKey(r.t) === dayKey(t) ? '' : dm(r.t) + ' ') + hm(r.t);
/** the dryback since the last irrigation at the moment t, the way steerNow counts it now. D = steerDays: its weights are already corrected */
function dryAt(D, t, near) {
  if (!D || !D.length) return null; const W = new Map(); D.slice().reverse().forEach((d) => (d.pts || []).forEach((p) => W.set(p.t, p.w + (d.shift || 0))));   /* d.shift: the steps found after the day, so the joined line is in today's scale */
  const P = [...W].sort((a, b) => a[0] - b[0]), md = (a, b) => { const v = P.filter((p) => p[0] >= a && p[0] <= b).map((p) => p[1]).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
  const S = [].concat(...D.map((d) => d.shots || [])).filter((s) => s <= t).sort((a, b) => a - b), s = S[S.length - 1], r = valueAt({}, P, t, near); if (!s || !r) return null;
  if (t < s + 12 * 60000) return { v: 0, t: r.t };                          /* still draining */
  const all = [].concat(...D.map((d) => d.shots || [])).filter((x) => x > s), next = Math.min(Infinity, ...all) - 60000;
  const top = md(s + 12 * 60000, Math.min(s + 22 * 60000, next)), pk = P.filter((p) => p[0] >= s - 2 * 60000 && p[0] <= Math.min(s + 40 * 60000, next)).map((p) => p[1]), ref = top != null ? top : pk.length ? Math.max(...pk) : null;
  const d = D.find((x) => t > x.L0 && t < x.L0 + 45 * 60000 && s < x.L0 - 2 * 3600000);   /* the lights just went on: the temperature moves the scale – the weight before it */
  const w = (d && md(d.L0 - 30 * 60000, d.L0 - 1)) || md(t - 16 * 60000, t) || r.v;
  return ref ? { v: Math.max(0, (ref - w) / ref * 100), t: r.t } : null;
}
/** the metrics the monitor can add to its first tiles, in groups: [{g, name, col, opt: 1, items: [{key, name, src, M, days}]}].
    S = the stations of the room; keep = keys chosen before: a sensor that went silent stays in the list */
function monGroups(S, keep) {
  const G = [], grp = (g, name, col, items) => { if (items.length) G.push({ g, name, col, opt: 1, items: items.filter((i) => i.M) }); }, sr = (dev, f, side) => { const n = (dev === 'C' ? SEY_RAW_C : SEY_RAW_D)[f]; return { key: 'sr|' + dev + '|' + f, name: n[0] + (side || ''), src: 'Seymour', M: metricOf('sr|' + dev + '|' + f) }; };
  grp('seyC', 'אקלים וקרינה · Seymour', COL.vpd, ['airTemperature', 'airHumidity', 'VPD', 'leafTemperature', 'vpdLeaf', 'PAR', 'DLI'].map((f) => sr('C', f)).concat([{ key: 'br', name: 'כחול : אדום', src: 'Seymour', M: METRICS.br }]));
  grp('seyS', 'נקז דרום · Seymour', '#d89a5b', Object.keys(SEY_RAW_D).map((f) => sr('S', f, ' דרום')));
  grp('seyN', 'נקז צפון · Seymour', '#22c3e6', Object.keys(SEY_RAW_D).map((f) => sr('N', f, ' צפון')));
  /* the tank's EC and pH are first tiles of the monitor, so they are not in this list a second time */
  const own = [], ec = typeof STEER_EC !== 'undefined' ? STEER_EC : { ids: [] }, scale = (id) => (SCALES.find((x) => x[0] === id) || [])[1], put = (key, name, src, M) => { if (!key.startsWith('st|' + TANK.dev + '|' + TANK.id + '|') && !own.some((i) => i.key === key)) own.push({ key, name, src, M }); };
  const sens = (s, id, src) => { const sub = s.id === ec.dev && ec.ids.includes(+id), def = sub ? [['EC מצע ' + id, 0, 'mS', 2, '', true], ['טמפ׳ מצע ' + id, 1, '°C', 1]] : String(id) === '1' ? [['PPFD', 0, 'µmol', 0], ['LUX', 1, 'lux', 0]] : (RM_SENSOR[id] || [['מכשיר ' + id, 0, '', 2]]).map((x) => [x[0] + (x[5] ? ' ' + id : ''), x[1], x[2], x[3], '', x[5]]);
    def.forEach(([n, i, u, d, , isEc]) => { const cal = isEc && (s.cal || {})[id], M = metricOf('st|' + s.id + '|' + id + '|' + i + '|' + (cal ? 1 : 0), { n: n + ' · ' + src, u: isEc && !cal && !sub ? 'גולמי' : u, d, c: i || !isEc ? COL.temp : COL.vpd }), load = M.load;
      put('st|' + s.id + '|' + id + '|' + i, n, src, sub && !i ? Object.assign({}, M, { load: async (dd) => (await load(dd)).filter((p) => p[1] > 0.05) }) : M); }); };   /* 0 = the sensor did not answer (as on the crop-steering chart) */
  (S || []).forEach((s) => { const src = scale(s.id) || s.name || s.id, light = /^PAR/i.test(s.id);
    if (s.w != null || scale(s.id)) put('pw|' + s.id + '|w', 'משקל', src, metricOf('pw|' + s.id + '|w'));
    if (s.t != null) [['t', 'טמפרטורה'], ['h', 'לחות'], ['v', 'VPD']].forEach(([k, n]) => put('pw|' + s.id + '|' + k, n, 'תחנת ' + src, metricOf('pw|' + s.id + '|' + k)));
    const ids = Object.keys(s.sensors || {}); (ids.length ? ids : light ? ['1'] : []).sort((a, b) => a - b).forEach((id) => sens(s, id, src)); });
  (keep || []).forEach((k) => { const p = k.split('|'), s = (S || []).find((x) => x.id === p[1]) || { id: p[1] }; if (own.some((i) => i.key === k)) return; const src = scale(p[1]) || s.name || p[1];
    if (p[0] === 'st') sens(s, p[2], src); else if (p[0] === 'pw') put(k, { w: 'משקל', t: 'טמפרטורה', h: 'לחות', v: 'VPD' }[p[2]] || k, src, metricOf(k)); });
  grp('own', 'התחנות שלנו', COL.w, own);
  const F = 4 * DAY, fill = (k, name) => ({ key: k, name, src: 'אלדר · מילוי', days: 4, M: Object.assign({}, METRICS[k], { lim: F }) });   /* a tank is filled once in 1–3 days */
  grp('fill', 'מילוי המיכל · אלדר', '#9d8cff', [Object.assign(fill('ec_fillcalc', 'EC מילוי מחושב'), { M: Object.assign({}, METRICS.ec_fillcalc, { lim: F, unit: 'mS' }) })].concat(PPM_ELEMS.filter((e) => e !== 'Fe').map((e) => fill('ppm_' + e, e + ' מילוי')), [fill('ppm_NH4', 'NH4 מילוי')]));
  const ev = async (d) => { const j = await mxGet('eldar' + d, () => api('action=eldar&days=' + d)); return (j.events || []).filter((e) => IRR.progs.includes(+e.prog) && e.water > 0).map((e) => [Date.parse(e.at), +e.water]).sort((a, b) => a[0] - b[0]); };
  const pot = (v) => v * 1e6 / (IRR.pots || 1), day = (f) => (pts, t) => { const L = pts.filter((p) => p[0] <= t && p[0] >= new Date(t).setHours(0, 0, 0, 0)); return L.length ? { v: f(L), t: L[L.length - 1][0] } : null; };
  const el = (k, name, unit, d, x) => ({ key: 'el|' + k, name, src: 'אלדר', M: Object.assign({ name, unit, d, color: COL.irr, dots: true, load: ev }, x) });
  grp('elirr', 'השקיה · אלדר', COL.irr, [el('water', 'מים בהשקיה', 'L', 0, { load: async (d) => (await ev(d)).map((p) => [p[0], p[1] * 1000]) }), el('pot', 'מים לעציץ בהשקיה', 'מ״ל', 0, { load: async (d) => (await ev(d)).map((p) => [p[0], pot(p[1])]) }),
    el('n', 'השקיות היום', '', 0, { at: day((L) => L.length) }), el('day', 'מים לעציץ היום', 'ל׳', 2, { at: day((L) => L.reduce((s, p) => s + pot(p[1]) / 1000, 0)) }),
    { key: 'irr_ret', name: 'נשאר במצע', src: 'משקל ÷ אלדר', M: METRICS.irr_ret }, { key: 'irr_drain', name: 'נקז משוער', src: 'משקל ÷ אלדר', M: METRICS.irr_drain }]);
  return G;
}
/* metrics that are OFF until somebody picks them (groups with opt). The kept choice: hide = the first tiles that were taken off
   (absent = shown, as always), on = the others that were picked (absent = off). VIS and pickDraw work on one map of what is hidden: */
const OPT = {
  hidden(p, G) { const H = Object.assign({}, p.hide), on = p.on || {}; G.forEach((x) => { if (x.opt) x.items.forEach((i) => { if (!on[i.key]) H[x.g + '|' + i.key] = true; }); }); return H; },
  /** back to what is kept. A chosen metric that is not in the list now (its station did not load) stays chosen – unless everything was taken off */
  keep(H, G, p) { const hide = {}, on = {}, opt = G.filter((x) => x.opt), here = new Set([].concat(...opt.map((x) => x.items.map((i) => i.key)))), isOpt = (k) => opt.some((x) => k === x.g || k.startsWith(x.g + '|'));
    const none = G.every((x) => H[x.g]); Object.keys(H).forEach((k) => { if (H[k] && !isOpt(k)) hide[k] = true; });
    Object.keys(p.on || {}).forEach((k) => { if (!here.has(k) && !none) on[k] = true; }); opt.forEach((x) => x.items.forEach((i) => { if (VIS.shown(H, x.g, i.key)) on[i.key] = true; }));
    return Object.assign({}, p, { hide, on }); },
};
/* a floating shortcut to the monitor screen on every page (not on the monitor itself); on the side away from the working hand */
function monFab() {
  if (/monitor\.html$/.test(location.pathname) || !document.body) return;
  let a = document.getElementById('monFab');
  if (!a) { a = document.createElement('a'); a.id = 'monFab'; a.href = 'monitor.html'; a.title = 'מוניטור'; a.textContent = '📺';
    a.style.cssText = 'position:fixed;z-index:58;bottom:calc(14px + env(safe-area-inset-bottom));width:48px;height:48px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:22px;text-decoration:none;background:#1b2636;border:1px solid #33465f;box-shadow:0 6px 18px #0009;opacity:.92';
    document.body.appendChild(a); }
  const r = (store.get('hand') || 'r') === 'r'; a.style.left = r ? '14px' : ''; a.style.right = r ? '' : '14px';
}
if (document.readyState !== 'loading') monFab(); else document.addEventListener('DOMContentLoaded', monFab);

/* ---------- English: the Hebrew texts of every page are translated on the page itself from a dictionary (from the server, kept in
   the phone), also everything drawn later (a watcher on the page). The button EN / עב in the top bar switches; the choice is per phone. ---------- */
function i18nRun(D) {
  if (window.__i18n) return; window.__i18n = 1;
  D = Object.assign({ 'במקום': 'instead of', 'אינדור': 'Indoor', 'בבוקר': 'in the morning', 'בערב': 'in the evening', 'העציץ שעל': 'the pot on', 'במגש סימור יש': 'the Seymour tray has', 'סימור': 'Seymour', 'להפעיל': 'run', 'בהפרש': 'spaced', 'להוסיף': 'add', 'שלי': 'my', 'היעד': 'target', 'גיורא': 'Giora', 'אליאור': 'Elior', 'עוז': 'Oz', 'אין קשר': 'No contact',
    'חיפוש מדד: VPD, לחות, נקז, EC…': 'Search a metric: VPD, humidity, drain, EC…', 'חיפוש מדד': 'Search a metric', 'ניקוי החיפוש': 'Clear the search', 'טוען מדדים נוספים…': 'Loading more metrics…', 'לא נמצא מדד בשם הזה': 'No metric with this name', 'אין נתון': 'no reading', 'לא עדכני': 'not current', 'נמדד': 'measured', 'לא מדווח מאז': 'not reporting since', 'זמן המדידה לא ידוע': 'time of reading unknown', 'מהמינונים': 'from the doses', 'מחושב': 'calculated', 'משרשה': 'Rooting room',
    'הכול': 'All', 'כלום': 'None', 'להזיז · סימון = מוצג. הסידור שלך בלבד – כל משתמש מסדר לעצמו, והוא נשמר גם בטלפון אחר שתיכנס ממנו.': 'move · ticked = shown. Your own arrangement only – every user has one, and it is kept for the next phone you sign in from.',
    'כל המדדים מוסתרים. לבחירה: 🧩 סידור': 'All the metrics are hidden. To choose: 🧩 Layout', 'מה להציג במוניטור': 'What the monitor shows', 'הבחירה משותפת לכל המסכים. מדד מוסתר שיוצא מהיעד עדיין מופיע בשורת ההתראות.': 'One choice for all the screens. A hidden metric that leaves its target still shows in the alert line.', 'נשמר לכל המסכים': 'Saved for all the screens', 'האריח מוסתר': 'hidden tile', 'השקיה וייבוש': 'Irrigation and dryback',
    'מה להציג על התמונה': 'What to show on the photo', 'הבחירה משותפת לכל המסכים, ונפרדת מהאריחים. הערכים הם משעת הצילום.': 'One choice for all the screens, apart from the tiles. The values are from the time of the photo.', 'לא נבחרו נתונים': 'No values chosen', 'מה להציג': 'What to show', 'נתונים': 'Values', 'טוען HD': 'Loading HD', 'HD לא נטען': 'HD did not load', 'לא נטען': 'not loaded', 'אין נתון': 'no reading', 'לא מדווח': 'not reporting', 'מאז': 'since', 'הגדלת התמונה': 'Enlarge the photo', 'תמונה מוגדלת': 'Enlarged photo', 'שעת הצילום': 'Time of the photo',
    'ממוצע התחנה ו-Seymour': 'average of the station and Seymour', 'החיישן שלנו, ובלעדיו Seymour': 'our sensor, without it Seymour', 'אקלים וקרינה': 'Climate and light', 'נקז דרום': 'South drain', 'נקז צפון': 'North drain', 'התחנות שלנו': 'Our stations', 'מילוי המיכל': 'Tank fill', 'אלדר': 'Eldar', 'אלדר, מהמינונים': 'Eldar, from the doses', 'דרום': 'south', 'צפון': 'north', 'תחנת': 'station', 'משקל 1': 'Scale 1', 'משקל 2': 'Scale 2', 'קרינה שלי': 'my light sensor',
    'טמפ׳ עלה': 'Leaf temp', 'VPD עלה': 'Leaf VPD', 'כחול : אדום': 'Blue : red', 'EC נקז': 'Drain EC', 'pH נקז': 'Drain pH', 'נפח נקז': 'Drain volume', 'EC השקיה': 'Irrigation EC', 'pH השקיה': 'Irrigation pH', 'נפח השקיה': 'Irrigation volume', 'דקות השקיה': 'Irrigation minutes', 'לחות מצע': 'Substrate moisture', 'EC מי נקבוביות': 'Pore-water EC', 'EC מצע כולל': 'Substrate bulk EC', 'EC מצע': 'Substrate EC', 'טמפ׳ מצע': 'Substrate temp', 'מכשיר': 'device', 'גולמי': 'raw', 'דק׳': 'min',
    'EC מילוי מחושב': 'Fill EC calculated', 'השוואת מדידות': 'Compare readings', 'מילוי': 'fill', 'מיכל השקיה': 'Irrigation tank', 'EC מיכל': 'Tank EC', 'pH מיכל': 'Tank pH', 'ישן': 'old', 'מיכל · אלדר · Seymour – לפי השקיה': 'Tank · Eldar · Seymour – by irrigation', 'מאלדר – מילוי אחרון': 'From Eldar – last fill', 'השקיה דרום': 'Irrigation south', 'השקיה צפון': 'Irrigation north', 'נקז ÷ השקיה דרום': 'Drain ÷ irrigation south', 'נקז ÷ השקיה צפון': 'Drain ÷ irrigation north', 'לא נדגם': 'not sampled', 'עוד לא התייצב': 'not settled yet', 'לפני ערבול': 'before mixing',
    'בכל תא EC, ומתחתיו pH. מיכל = החציון מרבע שעה לפני ההשקיה עד 5 דקות אחריה.': 'In every cell the EC, and the pH under it. Tank = the median from 15 minutes before the irrigation to 5 minutes after it.', 'עוד לא התייצב = מילוי או העברה פחות מרבע שעה לפני ההשקיה.': 'Not settled yet = a fill or a transfer less than 15 minutes before the irrigation.', 'לא נדגם = Seymour לא שאב מים (פחות מ-0.1 ליטר) או לא דיווח.': 'Not sampled = Seymour drew no water (under 0.1 liter) or did not report.', 'נקז ÷ השקיה: שניהם מ-Seymour, באותו צד.': 'Drain ÷ irrigation: both from Seymour, on the same side.',
    'פער חציוני, 7 ימים': 'Median gap, 7 days', 'מיכל פחות אלדר': 'Tank minus Eldar', 'Seymour דרום פחות מיכל': 'Seymour south minus tank', 'Seymour צפון פחות מיכל': 'Seymour north minus tank', 'זוגות': 'pairs', 'עוד אין 3 השקיות עם קריאה מהמיכל ומהמקור השני': 'There are not yet 3 irrigations with a reading from the tank and from the other source', 'לא נטען': 'Not loaded', 'המיכל': 'the tank', 'אין השקיות מאלדר ב-3 הימים האחרונים': 'No irrigations from Eldar in the last 3 days', 'מילוי אלדר': 'Eldar fill', 'מים בהשקיה': 'Water per irrigation', 'מים לעציץ בהשקיה': 'Water per pot, last irrigation', 'השקיות היום': 'Irrigations today', 'מים לעציץ היום': 'Water per pot today', 'נשאר במצע': 'Stayed in the substrate', 'נקז משוער': 'Estimated drain', 'מ״ל': 'ml', 'ל׳': 'L',
    /* the photo compare (photos.html) */
    'השוואה': 'Compare', 'השווה': 'Compare', 'B = אותה שעה אתמול': 'B = same hour yesterday', 'B = אותה שעה לפני שבוע': 'B = same hour a week ago', 'זה לצד זה': 'Side by side', 'מחוון': 'Slider', 'בלי זום': 'No zoom',
    'הקרובה ביותר שיש (ביקשת': 'the nearest there is (you asked for', 'אין תמונה סמוך לזמן הזה': 'No photo near this time',
    'זום וגרירה בתמונה אחת מזיזים גם את השנייה לאותו מקום: צביטה בטלפון, גלגלת וגרירה במחשב, לחיצה כפולה מגדילה / מחזירה. ב"מחוון" גוררים את הקו הלבן. growcam1: הזווית קבועה מ-17.12, משם אותו פריים בדיוק.': 'Zooming or dragging one photo moves the other to the same place: pinch on a phone, wheel and drag on a computer, a double click zooms in / back. In "Slider" drag the white line. growcam1: the angle is fixed since 17.12, from then on exactly the same frame.',
    /* the map of a mothers' room (moms.js) */
    'מספר שולחן מופיע פעמיים': 'A table number appears twice', 'אין בחדר אף שולחן': 'There is no table in the room', 'סיבוב החדר': 'the turn of the room', 'שולחנות שנוספו ביד': 'tables added by hand', 'שולחנות שהוזזו': 'moved tables', 'שולחנות שנמחקו': 'deleted tables', 'שבועות ו-': 'weeks and ', 'לא הוגדר': 'not set', 'בלי מקום': 'no place', 'שביל': 'path', 'כבר נספר סבב ב-': 'A round already counts on ', 'להוסיף עוד אחד?': 'Add another one?', 'הצמחים לא עברו לשם החדש': 'The plants did not move to the new name', 'על המקומות האלה יש צמחים': 'There are plants on these spots', 'להוריד אותם מהמפה? הם נשארים ברשימה, בלי מקום.': 'Take them off the map? They stay in the list, without a place.', 'הגיעו למקסימום סבבים, לחדש את האמא': 'Reached the maximum rounds, renew the mother', 'הגיע זמן ייחורים': 'Cutting due', 'פנוי': 'free', 'תקין': 'fine', 'הגיע למקסימום': 'reached the maximum', 'הגיע למקסימום סבבים, לחדש את האמא': 'Reached the maximum rounds, renew the mother', 'לא פעיל': 'not active', 'מקומות במגשים,': 'spots on trays,', 'עם צמח': 'with a plant', 'החדר עוד לא שורטט. קודם מציירים שולחנות ומגשים, ואז ממפים את הצמחים.': 'The room is not drawn yet. First draw tables and trays, then map the plants.', 'מיפוי הצמחים יופיע אחרי עדכון השרת.': 'The map of the plants will show after the server is updated.', 'הצמחים לא עודכנו': 'The plants were not updated', 'צמחים בלי מקום': 'Plants without a place', 'סיום המיפוי': 'Finish mapping', 'מיפוי צמחים': 'Map plants', 'קבוצות ומחזורים': 'Groups and rounds', 'לאן להעביר את': 'Where to move', 'לחיצה על מקום פנוי מעבירה, על מקום תפוס מחליפה.': 'A tap on a free spot moves it, on a taken spot swaps.', 'מצב מיפוי: לחיצה על מקום פנוי כדי לשים בו אמא.': 'Mapping: tap a free spot to put a mother on it.', 'להחליף בין': 'Swap', 'לבין': 'and', 'לשים את': 'Put', 'נשאר ברשימה, בלי מקום.': 'stays in the list, without a place.', 'מקומות עם צמח': 'spots with a plant', 'סגירה': 'Close', 'כרטיס הצמח': 'Plant card', 'אין מגשים על השולחן. כמה מגשים וכמה צמחים בכל מגש קובעים בעריכת השרטוט.': 'No trays on this table. How many trays, and how many plants on each, is set when editing the drawing.', 'קבוצה': 'Group', 'בלי קבוצה': 'No group', 'חיפוש אמא, או שם חדש': 'Search a mother, or a new name', 'שם חדש': 'New name', 'יש עוד, לחפש לפי שם': 'There are more, search by name', ', ויעבור לכאן': ', and will move here', 'מילוי ברצף עם השמות הבאים': 'Fill a run with the next names', 'כמה מקומות': 'How many spots', 'עד סוף המגש': 'To the end of the tray', 'עד סוף השולחן': 'To the end of the table', 'חזרה לרשימה': 'Back to the list', 'יש רק': 'Only', 'שמות בלי מקום בהמשך הרשימה, או מקומות פנויים בשולחן': 'names without a place further in the list, or free spots on the table', 'התאריך והקבוצה חלים על כולם, ההערה רק על הראשון.': 'The date and the group apply to all, the note only to the first.', 'נשתל': 'Planted', '(לפי הקבוצה)': '(by the group)', 'לפי הקבוצה': 'by the group', 'גיל': 'Age', 'הסבב האחרון': 'Last round', 'עוד לא היה': 'none yet', 'סבבים עד עכשיו': 'Rounds so far', 'הסבב הבא צפוי': 'Next round expected', 'לא הוגדר כל כמה ימים': 'days between rounds not set', 'אחרי הסבב הראשון': 'after the first round', 'העברה או החלפה': 'Move or swap', 'לשים במפה': 'Put on the map', 'להוריד מהמפה': 'Take off the map', 'לכרטיס בדף האמהות': 'Card on the mothers page', 'סבבי ייחורים': 'Cutting rounds', 'הוסף ביד': 'added by hand', 'ממגשי הריבוי': 'from the propagation trays', 'הוסר': 'removed', 'להחזיר': 'Bring back', 'להסיר': 'Remove', 'עוד לא נרשמו סבבים': 'No rounds recorded yet', 'סבב מתאריך': 'Round on', 'כמה ייחורים': 'How many cuttings', 'לא חובה': 'optional', 'להוסיף סבב': 'Add a round', 'עריכת פרטים': 'Edit details', 'מקסימום סבבים לצמח': 'Maximum rounds, this plant', 'ימים בין סבבים לצמח': 'Days between rounds, this plant', 'האמא חודשה': 'The mother was renewed', 'צמח חדש באותו שם ובאותו מקום: ספירת הסבבים מתחילה מהתחלה.': 'A new plant with the same name in the same place: the count of rounds starts again.', 'נשתלה מחדש בתאריך': 'Replanted on', 'החדר עוד לא שורטט': 'The room is not drawn yet', 'להוריד את': 'Take', 'מהמפה? הצמח נשאר ברשימה, בלי מקום.': 'off the map? The plant stays in the list, without a place.', 'אין מה לשמור': 'Nothing to save', 'לרשום ש-': 'Record that ', 'חודשה? ספירת הסבבים מתחילה מהתחלה.': 'was renewed? The count of rounds starts again.', 'לכל קבוצת אמהות: כמה סבבי ייחורים לכל היותר, וכל כמה ימים. מספר שנקבע לצמח עצמו (בכרטיס שלו) קודם לקבוצה.': 'For every group of mothers: how many cutting rounds at most, and every how many days. A number set for the plant itself (on its card) comes before the group.', 'מקסימום סבבים': 'Maximum rounds', 'ימים בין סבבים': 'Days between rounds', 'קבוצה חדשה': 'New group', 'שם הקבוצה': 'Group name', 'חזרה לקבוצות': 'Back to the groups', 'מחיקת הקבוצה': 'Delete the group', 'חסר שם לקבוצה': 'The group needs a name', 'למחוק את הקבוצה': 'Delete the group', 'צמחים יישארו בלי קבוצה, ובלי המספרים שלה.': 'plants will stay without a group, and without its numbers.', 'אין בה צמחים.': 'It has no plants.', 'לסובב את החדר ב-90°': 'Turn the room by 90°', 'חדר ריק, שולחנות ביד': 'Empty room, tables by hand', 'לחיצה על מקום ריק מוסיפה שולחן. לחיצה על שולחן בוחרת אותו, ואז אפשר לגרור אותו, לשנות גודל ומספר, לקבוע מגשים או למחוק.': 'A tap on an empty place adds a table. A tap on a table chooses it; then drag it, change its size and number, set its trays or delete it.', 'להוריד את כל השולחנות מהשרטוט ולהתחיל מחדר ריק?': 'Take all the tables out of the drawing and start from an empty room?', 'אפשר עד 60 שולחנות ביד בחדר': 'Up to 60 tables by hand in a room', 'עוד אין שולחנות': 'no tables yet', 'למחוק את השולחן': 'Delete the table', 'מספר השולחן': 'Table number', 'אורך (מ׳)': 'Length (m)', 'רוחב (מ׳)': 'Width (m)', 'מגשים על השולחן': 'Trays on the table', 'כמה מגשים': 'How many trays', 'צמחים במגש, אותו מספר לכולם': 'Plants on a tray, the same for all', 'להעתיק את המגשים לשולחנות': 'Copy the trays to tables', 'לסמן הכול': 'Mark all', 'להעתיק למסומנים': 'Copy to the marked', 'לא סומנו שולחנות': 'No tables marked', 'המגשים הועתקו ל-': 'The trays were copied to ', 'שולחנות. נשמר עם השרטוט.': 'tables. Saved together with the drawing.', 'המספר': 'The number', 'תפוס או לא תקין': 'is taken or not valid', 'השרת עוד לא שומר': 'The server does not keep yet', 'השינויים עדיין כאן, ואפשר לשמור שוב אחרי עדכון השרת.': 'The changes are still here, and can be saved again after the server is updated.', 'השרטוט נשמר, אבל הצמחים עוד לא הוזזו. לשמור שוב.': 'The drawing was saved, but the plants were not moved yet. Save again.', 'רוחב החדר (מ׳)': 'Room width (m)', 'אורך החדר (מ׳)': 'Room length (m)' }, D);
  /* a key that begins / ends with a Hebrew letter is a whole word (one that begins with a comma may come right after a word); one letter: not in an abbreviation (ד׳) */
  const he = /[\u05D0-\u05EA]/, H = '\\u05D0-\\u05EA', Q = '׳״\'', keys = Object.keys(D).sort((a, b) => b.length - a.length), any = (K) => K.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (k.length < 2 ? '(?![' + H + Q + '])' : he.test(k[k.length - 1]) ? '(?![' + H + '])' : '')).join('|') || '(?!)';
  const re = new RegExp('(?<![' + H + '])(?:' + any(keys.filter((k) => he.test(k[0]) && k.length > 1)) + ')|(?<![' + H + Q + '"])(?:' + any(keys.filter((k) => k.length < 2)) + ')|' + any(keys.filter((k) => !he.test(k[0]))), 'g');
  const tr = (s) => s && he.test(s) ? s.replace(re, (m) => D[m]) : s;
  const fix = (n) => { const p = n.parentNode; if (!p || /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName) || p.isContentEditable || (p.closest && p.closest('[data-noi18n]'))) return; const v = tr(n.nodeValue); if (v === n.nodeValue) return;
    if (p.nodeName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', p.value);   /* the value that is saved stays as it was, only what is shown changes */
    n.nodeValue = v; };
  const attr = (el, a) => { const v = el.getAttribute && el.getAttribute(a), t = tr(v); if (t !== v) el.setAttribute(a, t); }, ATTR = ['placeholder', 'title', 'aria-label'];
  const walk = (root) => { if (root.nodeType === 3) return fix(root); const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) fix(n);
    (root.querySelectorAll ? [root, ...root.querySelectorAll('[placeholder],[title],[aria-label]')] : []).forEach((el) => ATTR.forEach((a) => attr(el, a))); };
  walk(document.body); document.title = tr(document.title);
  const mo = new MutationObserver((ms) => ms.forEach((m) => { if (m.type === 'characterData') fix(m.target); else if (m.type === 'attributes') attr(m.target, m.attributeName); else m.addedNodes.forEach(walk); }));
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTR });
  const tt = document.querySelector('title'); if (tt) mo.observe(tt, { childList: true });   /* a page that names itself later */
  ['alert', 'confirm', 'prompt'].forEach((f) => { const o = window[f].bind(window); window[f] = (msg, ...r) => o(tr(String(msg == null ? '' : msg)), ...r); });
  window.i18nTr = tr;
}
function i18nStart() {
  // the button in the top bar (the mother-plants page has its own)
  const top = document.querySelector('header.top'); if (top && !document.getElementById('lang') && !document.getElementById('langBtn')) {
    const b = document.createElement('button'); b.className = 'icon-btn'; b.id = 'langBtn'; b.textContent = APP_LANG === 'en' ? 'עב' : 'EN'; b.style.cssText = 'font-weight:800;font-size:14px'; b.dataset.noi18n = '1';
    b.onclick = () => { store.set('lang', APP_LANG === 'en' ? 'he' : 'en'); location.reload(); };
    const r = top.querySelector('#refresh'); if (r) r.parentNode.insertBefore(b, r); else top.appendChild(b); }
  if (APP_LANG !== 'en') return;
  document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr';
  const c = store.get('i18n'); if (c && c.d) i18nRun(c.d);
  api('action=i18n').then((j) => { if (!c || c.v !== j.v) { const kept = store.set('i18n', { v: j.v, d: j.d }); if (!window.__i18n) i18nRun(j.d); else if (kept) location.reload(); /* not kept = the next load would find the old one again and reload without end */ } }).catch(() => {});
}
if (document.readyState !== 'loading') i18nStart(); else document.addEventListener('DOMContentLoaded', i18nStart);

/* ---------- room maps: a room is drawn from its layout (meters): the work path on top, the tables in blocks left → right,
   the drain below, doors and marks. The grow room "Indoor" as its drawing; any other room from the quick builder. ---------- */
const LAYOUT_INDOOR = { v: 1, path: 1.4, drain: 0.5, wall: 0.1, side: [0.8, 0.8], blocks: [6, 6, 6], aisle: 1.4, gapT: 0, tw: 1.64, tl: 7.5, num: 'rtl', first: 1, rows: 4, row1: 'right',
  labels: { top: 'שביל תפעולי · מערב (כניסה)', bottom: 'ניקוז · מזרח', left: 'דרום', right: 'צפון' },
  doors: [{ side: 'left', at: 0.35, w: 0.9 }, { side: 'right', at: 0.2, w: 1.3 }],
  marks: [{ t: 6, y: 0.4, l: 'נקז' }, { t: 16, y: 0.44, l: 'נקז' }, { t: 7, y: 0.8, l: 'אינדור 1' }, { t: 10, y: 0.04, l: '' }, { t: 14, y: 0.52, l: '' }, { t: 15, y: 0.76, l: '' }, { t: 8, y: 0.8, l: '' }, { t: 5, y: 0.52, l: '' }, { t: 1, y: 0.52, l: '' }] };
const LAYOUT_NEW = { v: 1, path: 1.2, drain: 0, wall: 0.1, side: [0.6, 0.6], blocks: [4], aisle: 1, gapT: 0.6, tw: 1.2, tl: 4, num: 'rtl', first: 1, rows: 2, row1: 'right', labels: { top: 'שביל · כניסה', bottom: '', left: '', right: '' }, doors: [], marks: [] };
/* the tables of a layout: [{t, x, y, w, h}] in meters, and the room's size. Always of the room as it was drawn, before it is turned (rot).
   By hand: extra = added tables, moved = tables of the blocks that were moved or resized, gone = tables of the blocks that were taken out;
   the room grows to hold a table that was put past its edge */
function layoutGeom(L) {
  const N = L.blocks.reduce((a, b) => a + b, 0), A = []; let x = L.wall + L.side[0], k = 0;
  L.blocks.forEach((n, bi) => { for (let i = 0; i < n; i++) { A.push({ k, x, y: L.wall + L.path, w: L.tw, h: L.tl }); x += L.tw + (i < n - 1 ? L.gapT : 0); k++; } if (bi < L.blocks.length - 1) x += L.aisle; });
  A.forEach((o) => { o.t = L.num === 'ltr' ? L.first + o.k : L.first + (N - 1 - o.k); });
  const mv = L.moved || {}, gone = new Set(L.gone || []), T = A.filter((o) => !gone.has(o.t));
  T.forEach((o) => { const m = mv[o.t]; if (m) Object.assign(o, { x: m.x, y: m.y, w: m.w, h: m.h, hand: 1 }); });
  (L.extra || []).forEach((e) => T.push({ k: k++, x: e.x, y: e.y, w: e.w, h: e.h, t: e.t, hand: 2 }));
  let W = x + L.side[1] + L.wall, H = L.wall * 2 + L.path + L.tl + L.drain;
  T.forEach((o) => { if (o.hand) { W = Math.max(W, o.x + o.w + L.wall); H = Math.max(H, o.y + o.h + L.wall); } });
  return { T, N: T.length, W, H };
}
const layoutTables = (L) => layoutGeom(L).T.map((o) => o.t).sort((a, b) => a - b);
/* the turn of the room, clockwise; where a side of the drawing is after it */
const layoutRot = (L) => [90, 180, 270].includes(L.rot) ? L.rot : 0;
const layoutSide = (L, side) => { const S = ['top', 'right', 'bottom', 'left']; return S[(S.indexOf(side) + layoutRot(L) / 90) % 4]; };
/* the trays of a table: equal parts along its long side, in order; on each the plants in a grid, as square as the tray allows.
   → {trays: [{tr, x, y, w, h}], spots: [{tr, sp, x, y, r}]} in meters, like the table */
function traySpots(tb, trays) {
  const out = { trays: [], spots: [] }, K = trays || [], up = tb.h >= tb.w, A = (up ? tb.h : tb.w) / (K.length || 1), C = up ? tb.w : tb.h;
  K.forEach((q, i) => {
    out.trays.push(up ? { tr: i + 1, x: tb.x, y: tb.y + i * A, w: C, h: A } : { tr: i + 1, x: tb.x + i * A, y: tb.y, w: A, h: C });
    const n = q.n; let c = 1, d = 0; for (let j = 1; j <= n; j++) { const v = Math.min(C * 0.94 / j, A * 0.9 / Math.ceil(n / j)); if (v > d + 1e-9) { d = v; c = j; } }
    const rows = Math.ceil(n / c);
    for (let k = 0; k < n; k++) { const a = C * (0.03 + 0.94 * (k % c + 0.5) / c), b = A * (i + 0.05 + 0.9 * (Math.floor(k / c) + 0.5) / rows); out.spots.push({ tr: i + 1, sp: k + 1, x: tb.x + (up ? a : b), y: tb.y + (up ? b : a), r: d * 0.44 }); }
  });
  return out;
}
/* the drawing's frame: meters → pixels, and the turn. at / box take pixels of the drawing as it is not turned; back = a pixel of the picture → meters in the room */
function layoutFrame(L, o) {
  const G = layoutGeom(L), rot = layoutRot(L), q = rot % 180, u = o.u || Math.max(14, Math.min(70, (o.maxW || 1000) / (q ? G.H : G.W))), gw = G.W * u, gh = G.H * u, lb = L.labels || {};
  const top = rot === 180 && o.under ? 36 : 22, bot = rot === 0 ? (o.under ? 20 : 6) : rot === 180 ? 20 : lb.left || lb.right ? 22 : 6;   /* turned: room for the numbers and the texts that stood above and below the tables */
  const num = 24, und = o.under ? 44 : 0, ml = rot === 90 ? und : rot === 270 ? num : 0, mr = rot === 90 ? num : rot === 270 ? und : 0;
  return { G, u, rot, top, W: ml + (q ? gh : gw) + mr, H: (q ? gw : gh) + top + bot, rw: q ? gh : gw, rh: q ? gw : gh, ml,
    at: (x, y) => rot === 0 ? [x, y] : rot === 90 ? [ml + gh - (y - top), top + x] : rot === 180 ? [gw - x, top + gh - (y - top)] : [ml + y - top, top + gw - x],
    box: (x, y, w, h) => rot === 0 ? [x, y, w, h] : rot === 90 ? [ml + gh - (y - top) - h, top + x, h, w] : rot === 180 ? [gw - x - w, top + gh - (y - top) - h, w, h] : [ml + y - top, top + gw - x - w, h, w],
    back: (x, y) => { const a = x - ml, b = y - top; return (rot === 0 ? [a, b] : rot === 90 ? [b, gh - a] : rot === 180 ? [gw - a, gh - b] : [gw - b, a]).map((v) => v / u); } };
}
/* the map as SVG. o: {plants:[{t, r, x 0..1, n, fill, j, sel}], under:{t: [text, color]}, maxW px, u px per meter,
   cell: (t, tray, spot) → {fill, stroke, dash, sel, g: sign, txt: [lines], ink} = the trays with their plants, trayNo, bare = no wall} */
function roomMapSvg(L, o) {
  o = o || {}; const F = layoutFrame(L, o), { G, u, W, H, top, rot, at, box } = F;
  const wl = Math.max(2, L.wall * u * 2), lb = L.labels || {}, q = rot % 180, rect = (b, rest) => '<rect x="' + b[0].toFixed(1) + '" y="' + b[1].toFixed(1) + '" width="' + b[2].toFixed(1) + '" height="' + b[3].toFixed(1) + '" ' + rest + '/>';
  let s = '<svg class="an-room" viewBox="0 0 ' + W.toFixed(0) + ' ' + H.toFixed(0) + '" width="' + W.toFixed(0) + '" height="' + H.toFixed(0) + '" xmlns="http://www.w3.org/2000/svg" font-family="Heebo, sans-serif" style="direction:ltr">';
  s += '<rect x="' + F.ml + '" y="' + top + '" width="' + F.rw.toFixed(1) + '" height="' + F.rh.toFixed(1) + '" fill="#0d121a" stroke="' + (o.bare ? 'none' : '#c2414e') + '" stroke-width="' + wl + '"/>';
  /* a text in the middle of a strip of the room; when the strip stands upright the text stays level, a word under a word */
  const strip = (y, dy, t, col, fs, wide) => { if (!q) { const p = at(G.W * u / 2, y); return '<text x="' + p[0].toFixed(0) + '" y="' + (p[1] + dy).toFixed(0) + '" fill="' + col + '" font-size="' + fs + '" text-anchor="middle">' + esc(t) + '</text>'; }
    const p = at(G.W * u / 2, y), K = t.length * fs * 0.55 <= wide ? [t] : t.split(/\s+/).filter((w) => w && w !== '·'), f = Math.max(8, Math.min(fs, wide / (Math.max(1, ...K.map((w) => w.length)) * 0.55)));
    return K.map((w, i) => '<text x="' + p[0].toFixed(0) + '" y="' + (p[1] + dy + (i - (K.length - 1) / 2) * (f + 2)).toFixed(0) + '" fill="' + col + '" font-size="' + f.toFixed(0) + '" text-anchor="middle">' + esc(w) + '</text>').join(''); };
  if (L.path > 0) s += rect(box(L.wall * u, top + L.wall * u, (G.W - 2 * L.wall) * u, L.path * u), 'fill="#1b2230"') + (lb.top ? strip(top + (L.wall + L.path / 2) * u, 5, lb.top, '#9fb0c8', 13, L.path * u) : '');
  if (L.drain > 0 && lb.bottom) s += strip(top + (G.H - L.wall - L.drain / 2) * u, 4, lb.bottom, '#6b7a90', 11, L.drain * u);
  ['left', 'right'].forEach((k) => { if (!lb[k]) return; const v = layoutSide(L, k), mid = (F.ml + F.rw / 2).toFixed(0), n = esc(lb[k]), [x, y, a, t] = v === 'left' ? [4, 15, '', '← ' + n] : v === 'right' ? [(W - 4).toFixed(0), 15, 'end', n + ' →'] : v === 'top' ? [mid, 15, 'middle', '↑ ' + n] : [mid, (H - 6).toFixed(0), 'middle', '↓ ' + n];
    s += '<text x="' + x + '" y="' + y + '" fill="#9fb0c8" font-size="13" font-weight="700"' + (a ? ' text-anchor="' + a + '"' : '') + '>' + t + '</text>'; });
  (L.doors || []).forEach((d) => { const v = d.side === 'left' || d.side === 'right'; const x = d.side === 'left' ? 0 : d.side === 'right' ? G.W * u - wl : d.at * u, y = d.side === 'top' ? top : d.side === 'bottom' ? top + G.H * u - wl : top + d.at * u;
    s += rect(box(x, y, v ? wl : d.w * u, v ? d.w * u : wl), 'fill="#f5d90a"'); });
  const byT = {}; (o.plants || []).forEach((p) => { (byT[p.t] || (byT[p.t] = [])).push(p); });
  G.T.forEach((tb) => { const x = tb.x * u, y = top + tb.y * u, w = tb.w * u, h = tb.h * u, P = byT[tb.t] || [], B = box(x, y, w, h), fs = Math.min(14, Math.max(9, w * 0.5));
    s += '<rect class="rm-t" data-t="' + tb.t + '" x="' + B[0].toFixed(1) + '" y="' + B[1].toFixed(1) + '" width="' + B[2].toFixed(1) + '" height="' + B[3].toFixed(1) + '" rx="3" fill="' + (P.length || !o.plants ? '#121925' : '#0f141c') + '" stroke="' + (o.selT === tb.t ? '#3b8cff' : '#33415a') + '"' + (o.selT === tb.t ? ' stroke-width="2.5"' : '') + '/>';
    /* the number: on the side of the path, the side it has when the room is not turned */
    const [nx, ny, na] = rot === 90 ? [B[0] + B[2] + 4, B[1] + B[3] / 2 + fs * 0.35, 'start'] : rot === 180 ? [B[0] + B[2] / 2, B[1] + B[3] + fs + 1, 'middle'] : rot === 270 ? [B[0] - 4, B[1] + B[3] / 2 + fs * 0.35, 'end'] : [x + w / 2, y - 4, 'middle'];
    s += '<text x="' + nx.toFixed(1) + '" y="' + ny.toFixed(1) + '" fill="#3ddc97" font-size="' + fs.toFixed(0) + '" font-weight="800" text-anchor="' + na + '">' + tb.t + '</text>';
    if (o.plants && !P.length) { const cx = B[0] + B[2] / 2, cy = B[1] + B[3] / 2; s += '<text x="' + cx.toFixed(1) + '" y="' + cy.toFixed(1) + '" fill="#4b5870" font-size="10" text-anchor="middle"' + (q ? '' : ' transform="rotate(-90 ' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ')"') + '>' + (o.emptyTxt || 'לא נסקר') + '</text>'; }
    P.forEach((p) => { const c = L.row1 === 'left' ? p.r : L.rows - 1 - p.r, [cx, cy] = at(x + (c + 0.5) * w / L.rows, y + p.x * h), rr = Math.max(1.5, Math.min(w / L.rows / 2 - 0.6, h / Math.max(1, p.n) / 2 - 0.6));
      s += '<circle class="an-p" data-j="' + p.j + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + rr.toFixed(1) + '" fill="' + p.fill + '"' + (p.sel ? ' stroke="#fff" stroke-width="2"' : '') + '/>'; });
    if (o.cell) { const K = traySpots(tb, (L.trays || {})[tb.t]);
      K.trays.forEach((r) => { const b = box(r.x * u + 1.5, top + r.y * u + 1.5, r.w * u - 3, r.h * u - 3); s += rect(b.map((v) => Math.max(0, v)), 'class="mp-tr" data-t="' + tb.t + '" rx="3" fill="#182234" stroke="#2a3850"') + (o.trayNo ? '<text x="' + (b[0] + 4).toFixed(1) + '" y="' + (b[1] + 11).toFixed(1) + '" fill="#9fb0c8" font-size="10">' + r.tr + '</text>' : ''); });
      K.spots.forEach((p) => { const c = o.cell(tb.t, p.tr, p.sp), [cx, cy] = at(p.x * u, top + p.y * u), r = Math.max(1.5, p.r * u), tx = c.txt && c.txt.length ? c.txt : c.g && r > 4 ? [c.g] : [], f = c.txt && c.txt.length ? Math.min(13, r * 2 / (Math.max(...tx.map((z) => z.length)) * 0.62)) : r * 1.5;
        s += '<circle class="mp-s" data-s="' + tb.t + '|' + p.tr + '|' + p.sp + '" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + c.fill + '" stroke="' + (c.sel ? '#fff' : c.stroke || 'none') + '" stroke-width="' + (c.sel ? 2.5 : 1) + '"' + (c.dash && !c.sel ? ' stroke-dasharray="3 2"' : '') + '/>' +
          tx.map((z, i) => '<text class="mp-x" x="' + cx.toFixed(1) + '" y="' + (cy + f * 0.35 + (i - (tx.length - 1) / 2) * f).toFixed(1) + '" fill="' + (c.ink || '#0b1220') + '" font-size="' + f.toFixed(1) + '" font-weight="700" text-anchor="middle">' + esc(z) + '</text>').join(''); }); }
    /* the text under a table: at the bottom of the picture, or next to a table that was put by hand (another may stand below it) */
    const un = o.under && o.under[tb.t]; if (un) { const [ux, uy, ua] = rot === 90 ? [B[0] - 4, B[1] + B[3] / 2 + 4, 'end'] : rot === 180 ? [B[0] + B[2] / 2, B[1] - 4, 'middle'] : rot === 270 ? [B[0] + B[2] + 4, B[1] + B[3] / 2 + 4, 'start'] : [x + w / 2, tb.hand ? Math.min(H - 6, y + h + 11) : H - 6, 'middle'];
      s += '<text x="' + ux.toFixed(1) + '" y="' + uy.toFixed(0) + '" fill="' + (un[1] || '#9fb0c8') + '" font-size="11" text-anchor="' + ua + '">' + esc(un[0]) + '</text>'; }
  });
  (L.marks || []).forEach((m) => { const tb = G.T.find((z) => z.t === m.t); if (!tb) return; const [x, y] = at((tb.x + tb.w / 2) * u, top + (tb.y + m.y * tb.h) * u);
    s += m.l ? '<rect x="' + (x - 24).toFixed(1) + '" y="' + (y - 8).toFixed(1) + '" width="48" height="15" rx="4" fill="#0b1220cc" stroke="#9fb0c8"/><text x="' + x.toFixed(1) + '" y="' + (y + 3.5).toFixed(1) + '" fill="#e8eef7" font-size="10" text-anchor="middle">' + esc(m.l) + '</text>'
      : '<text x="' + x.toFixed(1) + '" y="' + (y + 5).toFixed(1) + '" fill="#fff" font-size="15" font-weight="800" text-anchor="middle" opacity=".85">✕</text>'; });
  return s + '</svg>';
}
/* a room's layout: kept in the phone, the newest from the server behind it; none yet → null */
async function layoutGet(room, fresh) {
  const k = 'ly.' + room, c = store.get(k);
  if (c && !fresh) {   /* a kept "no drawing" is asked again: it may have been drawn since, on another phone */ api('action=roomlayout&r=' + encodeURIComponent(room)).then((j) => store.set(k, j.layout || 0)).catch(() => {}); return c; }
  const j = await api('action=roomlayout&r=' + encodeURIComponent(room)); store.set(k, j.layout || 0); return j.layout || null;
}
/* ---------- the main menu: a drawer from the side, on every page. Opens with ☰ or a swipe from the edge; closes with a swipe, ✕, a tap outside or the phone's back button ---------- */
(function () {
  const top = document.querySelector('header.top'); if (!top || document.getElementById('dwBtn')) return;
  const b = document.createElement('button'); b.className = 'icon-btn'; b.id = 'dwBtn'; b.setAttribute('aria-label', 'תפריט'); b.textContent = '☰'; top.prepend(b);
  const ov = document.createElement('div'); ov.className = 'dw'; ov.innerHTML = '<nav aria-label="תפריט"></nav>'; document.body.appendChild(ov); const nav = ov.firstChild;
  const row = (href, i, n, on, x) => '<a href="' + esc(href) + '"' + (on ? ' class="on"' : '') + '><span>' + i + '</span>' + esc(n) + (x || '') + '</a>', here = new URLSearchParams(location.search), irr = PAGE === 'room.html' && here.has('irr');
  function draw() {
    const S = ((store.get('stations') || {}).stations || []).filter((s) => !s.hidden && s.room), ord = Object.keys(ROOM_KIND), at = (r) => { const i = ord.indexOf(roomKind(r)); return i < 0 ? 9 : i; };
    const rooms = [...new Set(S.map((s) => String(s.room)).concat((store.get('roomsReg') || []).map((x) => x.id)))].filter(canRoom).sort((x, y) => at(x) - at(y) || x.localeCompare(y, 'he', { numeric: true }));
    const off = (r) => S.some((s) => String(s.room) === r && !(Date.now() - Date.parse(s.last) < 60 * 60000)), work = areasList(false).filter((x) => x.id !== 'set' && x.id !== 'stations');
    nav.innerHTML = '<div class="dh"><img src="icon-192.png" alt=""><b>' + esc(USER && USER.name || 'BCI') + '</b><button class="icon-btn" data-x aria-label="סגור">✕</button></div>' + row('start.html', '🏠', 'בית', PAGE === 'start.html') +
      (rooms.length ? '<h4>חדרים</h4>' + rooms.map((r) => row('room.html?r=' + encodeURIComponent(r), (ROOM_KIND[roomKind(r)] || ROOM_KIND.other)[0], /^\d+$/.test(r) ? 'חדר ' + r : r, PAGE === 'room.html' && !irr && here.get('r') === r, off(r) ? '<i title="תחנה לא מדווחת"></i>' : '')).join('') : '') +
      '<h4>עבודה</h4>' + work.map((x) => row(x.href, x.icon, x.name, x.id === 'irr' ? irr : x.id !== 'batch' && PAGE !== 'mothers.html' ? x.pages.includes(PAGE) : PAGE === 'batch.html')).join('') + (canOpen('prop') ? row('mothers.html', '🌿', 'צמחי אם', PAGE === 'mothers.html') + row('start.html#trays', '🧺', 'מגשים') : '') + (canOpen('batch') ? row('photos.html', '📷', 'תמונות', PAGE === 'photos.html') + row('monitor.html', '📺', 'מוניטור') : '') +
      '<h4>הגדרות</h4>' + (canOpen('set') ? row('settings.html', '⚙️', 'הגדרות', PAGE === 'settings.html') : '') + (canOpen('stations') ? row('stations.html', '📡', 'תחנות', PAGE === 'stations.html') : '') + (isManager() ? row('start.html#alarms', '🚨', 'התראות') : '') + row('help.html', '❔', 'מדריך', PAGE === 'help.html') + ($('langBtn') ? '<a href="#" data-lang><span>🌐</span><em data-noi18n="1">' + $('langBtn').textContent + '</em></a>' : '');
  }
  const show = (on) => { if (on) draw(); ov.classList.toggle('on', on); }, isOn = () => ov.classList.contains('on');
  const open = () => { if (isOn()) return; history.pushState(Object.assign({}, history.state, { dw: 1 }), ''); show(true); }, close = () => { if (isOn()) history.back(); };
  if ((history.state || {}).dw) history.replaceState(Object.assign({}, history.state, { dw: 0 }), '');
  addEventListener('popstate', (e) => show(!!(e.state || {}).dw));
  b.onclick = open;
  ov.onclick = (e) => { if (e.target.closest('[data-lang]')) { e.preventDefault(); $('langBtn').click(); return; } const l = e.target.closest('a[href]'); if (l) { e.preventDefault(); show(false); location.replace(l.href); return; }   /* the entry of the open menu is replaced, so back does not return to it */ if (e.target === ov || e.target.closest('[data-x]')) close(); };
  // the swipe: from the edge the menu is on. Not on the survey page, where fingers drag on the map
  let t0 = null; const rtl = () => getComputedStyle(document.documentElement).direction === 'rtl';
  addEventListener('touchstart', (e) => { const t = e.touches[0]; t0 = null; if (e.touches.length > 1) return; const edge = rtl() ? innerWidth - t.clientX : t.clientX; if (isOn() || (edge < 32 && PAGE !== 'mothers.html' && !document.querySelector('.mx, .gate, .lightbox.on'))) t0 = [t.clientX, t.clientY]; }, { passive: true });
  addEventListener('touchend', (e) => { if (!t0) return; const t = e.changedTouches[0], dx = (t.clientX - t0[0]) * (rtl() ? -1 : 1), dy = Math.abs(t.clientY - t0[1]); t0 = null; if (dy > Math.abs(dx)) return; if (dx > 45) open(); else if (dx < -45) close(); }, { passive: true });
})();
