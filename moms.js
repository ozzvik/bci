/* BCI – the map of a mothers' room (room.html, a room of the kind "mom"): tables with trays, a mother on every spot, cutting rounds and reminders.
   The drawing itself is in app.js (layoutGeom, traySpots, roomMapSvg). The plants: action=mplants, saved by mplantsave / mgroupsave / mround / mrenew. */

/* ---------- the logic alone: no page and no network, so the tests run it ---------- */
const MPL = {
  num: (v) => v == null || v === '' || !isFinite(v) ? null : Number(v),
  /* the server's answer as the page uses it */
  norm(j) {
    const N = MPL.num;
    return { today: j.today || '', groups: (j.groups || []).map((g) => Object.assign({}, g, { maxRounds: N(g.maxRounds), everyDays: N(g.everyDays) })),
      plants: (j.plants || []).map((p) => Object.assign({}, p, { room: p.room || '', table: N(p.table), tray: N(p.tray), spot: N(p.spot), maxRounds: N(p.maxRounds), everyDays: N(p.everyDays), max: N(p.max), every: N(p.every), nRounds: N(p.nRounds) || 0, rounds: p.rounds || [], hidden: p.hidden || [], own: p.plantedSrc === 'group' ? '' : p.planted || '' })) };   /* own = the plant's own planting date, never the one it gets from its group */
  },
  lc: (s) => String(s == null ? '' : s).trim().toLowerCase(),
  key: (p) => p.table + '|' + p.tray + '|' + p.spot,
  cmp: (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' }),
  /* the state of a plant, as it is coloured on the map */
  state: (p) => !p ? 'empty' : p.status === 'retired' ? 'out' : p.overMax ? 'max' : p.due ? 'due' : 'ok',
  remind(plants, room) {
    const L = plants.filter((p) => p.room === room), by = (s) => L.filter((p) => MPL.state(p) === s).sort((a, b) => MPL.cmp(a.id, b.id));
    return { max: by('max'), due: by('due') };
  },
  days: (a, b) => { const t = (s) => Date.parse(String(s || '').slice(0, 10) + 'T00:00:00Z'), d = Math.round((t(b) - t(a)) / 86400000); return isFinite(d) ? d : null; },
  age(planted, today) { const d = MPL.days(planted, today); return d == null || d < 0 ? null : { w: Math.floor(d / 7), d: d % 7 }; },
  /* a round that already counts within 3 days of this date, the nearest one: the server keeps the rounds by hand apart from the automatic ones, so the same cutting could count twice */
  near: (rounds, date) => rounds.map((r) => ({ r, d: Math.abs(MPL.days(r.date, date)) })).filter((x) => x.d <= 3).sort((a, b) => a.d - b.d).map((x) => x.r)[0] || null,
  /* is there such a place in the drawing? */
  has: (L, p) => { const q = ((L.trays || {})[p.table] || [])[p.tray - 1]; return !!q && p.spot >= 1 && p.spot <= q.n && layoutGeom(L).T.some((o) => o.t === p.table); },
  /* every spot of a table in order: [{table, tray, spot}] */
  spots: (L, t) => ((L.trays || {})[t] || []).flatMap((q, i) => Array.from({ length: q.n }, (_, k) => ({ table: t, tray: i + 1, spot: k + 1 }))),
  /* the next names after "first" in the list: only mothers that have no place yet */
  next(first, known, plants, n) {
    const placed = new Set(plants.filter((p) => p.room).map((p) => MPL.lc(p.id))), out = new Set(plants.filter((p) => p.status === 'retired').map((p) => MPL.lc(p.id)));
    return [first].concat([...new Set(known)].filter((m) => MPL.cmp(m, first) > 0 && MPL.lc(m) !== MPL.lc(first) && !placed.has(MPL.lc(m)) && !out.has(MPL.lc(m))).sort(MPL.cmp)).slice(0, n);
  },
  /* a run: the names on the free spots of the table, from this spot on. taken = the keys of the spots that have a plant */
  run(L, from, names, taken) {
    const S = MPL.spots(L, from.table), i = S.findIndex((s) => s.tray === from.tray && s.spot === from.spot);
    return i < 0 ? [] : S.slice(i).filter((s) => !taken.has(MPL.key(s))).slice(0, names.length).map((s, k) => Object.assign({ id: names[k] }, s));
  },
  /* the first free number for a new table: one after the highest */
  free(L) { const T = layoutTables(L), m = T.length ? T[T.length - 1] + 1 : 1; if (m <= 999) return m; for (let i = 1; i < 1000; i++) if (!T.includes(i)) return i; return null; },
  /* another number for a table, with all that is kept by the number. false = the number is taken */
  renum(E, pl, t, n) {
    if (n === t) return true; if (!(n >= 0 && n <= 999) || n !== Math.round(n) || layoutTables(E).includes(n)) return false;
    const x = (E.extra || []).find((e) => e.t === t);
    if (x) x.t = n; else { const o = layoutGeom(E).T.find((q) => q.t === t); if (!o) return false; MPL.take(E, t); (E.extra || (E.extra = [])).push({ t: n, x: o.x, y: o.y, w: o.w, h: o.h }); }
    if (E.trays && E.trays[t]) { E.trays[n] = E.trays[t]; delete E.trays[t]; } else if (E.trays) delete E.trays[n];
    (E.marks || []).forEach((m) => { if (m.t === t) m.t = n; });
    pl.forEach((p) => { if (!p.off && p.table === t) p.table = n; }); return true;
  },
  /* a table out of the drawing (its trays and marks stay for the caller) */
  take(E, t) { const i = (E.extra || []).findIndex((e) => e.t === t); if (i >= 0) E.extra.splice(i, 1); else { (E.gone || (E.gone = [])).push(t); if (E.moved) delete E.moved[t]; } },
  del(E, t) { MPL.take(E, t); if (E.trays) delete E.trays[t]; E.marks = (E.marks || []).filter((m) => m.t !== t); },
  put(E, t, b) { const r = (v) => Math.round(v * 100) / 100, o = { x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h) }, x = (E.extra || []).find((e) => e.t === t); if (x) Object.assign(x, o); else (E.moved || (E.moved = {}))[t] = o; },
  /* the plants that would stay without a place. trays = the new trays of table t (null = no table) */
  off: (pl, L) => pl.filter((p) => !p.off && !MPL.has(L, p)),
  offOf: (pl, t, trays) => pl.filter((p) => !p.off && p.table === t && !(trays && trays[p.tray - 1] && p.spot <= trays[p.tray - 1].n)),
  /* the drawing as it is sent: a field with nothing in it is left out, so a room drawn the old way is sent the old way */
  out(E) {
    const O = JSON.parse(JSON.stringify(E)), A = layoutGeom(Object.assign({}, O, { gone: [], extra: [] })).T.map((o) => o.t), T = layoutTables(O), dup = T.filter((t, i) => i && T[i - 1] === t);
    if (dup.length) throw new Error('מספר שולחן מופיע פעמיים: ' + [...new Set(dup)].join(', '));
    if (!T.length) throw new Error('אין בחדר אף שולחן');
    O.gone = (O.gone || []).filter((t, i, a) => A.includes(t) && a.indexOf(t) === i);
    Object.keys(O.moved || {}).forEach((t) => { if (!A.includes(+t) || O.gone.includes(+t)) delete O.moved[t]; });
    Object.keys(O.trays || {}).forEach((t) => { if (!T.includes(+t) || !O.trays[t].length) delete O.trays[t]; });
    ['gone', 'extra', 'moved', 'trays'].forEach((k) => { if (!O[k] || !Object.keys(O[k]).length) delete O[k]; }); if (!layoutRot(O)) delete O.rot;
    if (!O.blocks.length && !O.extra) throw new Error('אין בחדר אף שולחן');
    return O;
  },
  /* what the server did not keep (an older server drops the new fields without a word) */
  lost(sent, got) {
    got = got || {}; const near = (a, b) => !!b && ['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) < 0.051), out = [];
    if (layoutRot(sent) !== layoutRot(got)) out.push('סיבוב החדר');
    if ((sent.extra || []).some((e) => { const g = (got.extra || []).find((z) => Number(z.t) === e.t); return !near(e, g); })) out.push('שולחנות שנוספו ביד');
    if (Object.keys(sent.moved || {}).some((t) => !near(sent.moved[t], (got.moved || {})[t]))) out.push('שולחנות שהוזזו');
    if ((sent.gone || []).some((t) => !(got.gone || []).map(Number).includes(t))) out.push('שולחנות שנמחקו');
    if (Object.keys(sent.trays || {}).some((t) => JSON.stringify(sent.trays[t].map((q) => q.n)) !== JSON.stringify(((got.trays || {})[t] || []).map((q) => q.n)))) out.push('מגשים');
    return out;
  },
  /* the calls that move the plants after the drawing was changed. Up to 200 in a call; more: first all off, then back, so no place is taken twice between calls */
  moves(pl, was) {
    const NO = { room: '', table: null, tray: null, spot: null }, W = {}; was.forEach((p) => { W[p.id] = p; });
    const C = pl.filter((p) => p.off || MPL.key(p) !== MPL.key(W[p.id])), off = (p) => Object.assign({ id: p.id }, NO), put = (p) => p.off ? off(p) : { id: p.id, room: p.room, table: p.table, tray: p.tray, spot: p.spot };
    const cut = (L) => { const o = []; for (let i = 0; i < L.length; i += 200) o.push(L.slice(i, i + 200)); return o; };
    return C.length <= 200 ? cut(C.map(put)) : cut(C.map(off)).concat(cut(C.filter((p) => !p.off).map(put)));
  },
  /* the name on a spot, in lines short enough for a circle */
  lines: (id) => String(id).replace(/\s*\(/g, '\n(').split('\n').flatMap((s) => s.length > 7 && s.indexOf('#') > 0 ? [s.slice(0, s.indexOf('#')), s.slice(s.indexOf('#'))] : [s]).map((s) => s.length > 10 ? s.slice(0, 9) + '…' : s).slice(0, 3),
  /* one table alone, turned like the room */
  one(L, t) { const o = layoutGeom(L).T.find((q) => q.t === t); return o && { path: 0, drain: 0, wall: 0.01, side: [0, 0], blocks: [], gapT: 0, aisle: 0, tw: 0.1, tl: 0.1, num: 'rtl', first: 1, rows: L.rows, row1: L.row1, labels: {}, doors: [], marks: [], rot: L.rot, trays: { [t]: (L.trays || {})[t] || [] }, extra: [{ t, x: 0.01, y: 0.01, w: o.w, h: o.h }] }; },
};

/* ---------- the page ---------- */
const MM_COL = { ok: '#3ddc97', due: '#f5b942', max: '#ff5d6c', out: '#64748b' }, MM_SIGN = { due: '✂︎', max: '!', out: '×' };
const MOM = {
  D: null, known: [], old: false, err: '', seq: 0, map: false, sel: null, pick: null, mv: null, pl: null, was: null, tab: null, size: null, undo: {},
  on: () => ((store.get('roomsReg') || []).find((x) => x.id === ROOM) || {}).type === 'mom',
  who: () => (USER && USER.name) || '',
  plants: () => (MOM.D && MOM.D.plants) || [], get: (id) => MOM.plants().find((p) => MPL.lc(p.id) === MPL.lc(id)), group: (id) => ((MOM.D && MOM.D.groups) || []).find((g) => g.id === id),
  placed: () => { const A = {}, L = MAPS.L; if (L) MOM.plants().forEach((p) => { if (p.room === ROOM && MPL.has(L, p) && !(p.status === 'retired' && A[MPL.key(p)])) A[MPL.key(p)] = p; }); return A; },

  /* ---------- the data ---------- */
  init() {
    const c = store.get('mplants'); if (c) MOM.D = MPL.norm(c);
    const go = () => { if (!MOM.on()) return; const m = store.get('momNames'); if (m) MOM.known = m; MOM.paint(); MOM.load();
      api('action=mothers&days=1').then((j) => { MOM.known = (j.mothers || []).map((x) => ({ id: x.id, strain: x.strain || '', retired: !!x.retired })); store.set('momNames', MOM.known); }).catch(() => {}); };
    const was = MOM.on(); go();
    api('action=rooms').then((j) => { store.set('roomsReg', j.rooms || []); if (MOM.on() !== was) { if (!was) go(); else MOM.paint(); } }).catch(() => {});
  },
  /* the newest plants; an answer that was asked for before something was saved is thrown away */
  async load() {
    const s = MOM.seq, map = MAPS.ready && !MAPS.ed ? layoutGet(ROOM, true) : null; let err = ''; if (map) map.catch(() => {});   // the drawing is asked together with them: another phone may have changed both
    try { const j = await api('action=mplants'); MOM.old = false; if (s === MOM.seq) MOM.take(j); }
    catch (e) { if (/unknown action/i.test(e.message)) MOM.old = true; else err = e.message; }
    if (map) try { const L = await map; if (s === MOM.seq && !MAPS.ed) { MAPS.L = L; MAPS.fresh = map; } } catch (e) { err = err || e.message; }
    MOM.err = err; MOM.paint();
  },
  take(j) { MOM.D = MPL.norm(j); store.set('mplants', { plants: j.plants, groups: j.groups, today: j.today }); },
  async post(b) { MOM.seq++; try { const j = await apiPost(Object.assign(b, { who: MOM.who() })); MOM.seq++; MOM.take(j); } catch (e) { MOM.load(); throw e; } },
  today: () => (MOM.D && MOM.D.today) || dayKey(Date.now()),
  paint() { MOM.remind(); if (MAPS.ed || !$('dMap') || !$('dMap').open || !MAPS.ready) return; mapShow(MAPS.fresh); },

  /* ---------- small texts ---------- */
  date: (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? m[3] + '.' + m[2] + '.' + m[1].slice(2) : ''; },
  age(p) { const a = MPL.age(MOM.planted(p), MOM.today()); return a ? a.w + ' שבועות ו-' + a.d + ' ימים' : 'לא הוגדר'; },
  planted: (p) => p.planted || (MOM.group(p.group) || {}).planted || '',
  at: (p) => !p.room ? 'בלי מקום' : esc(p.room) + ' · שולחן ' + p.table + ' · מגש ' + p.tray + ' · מקום ' + p.spot,
  n: (s) => '<span data-noi18n dir="auto">' + esc(s) + '</span>',
  names: (L) => L.slice(0, 12).map((p) => p.id).join(', ') + (L.length > 12 ? ' ועוד ' + (L.length - 12) : ''),
  askOff: (L) => confirm('על המקומות האלה יש צמחים (' + L.length + '): ' + MOM.names(L) + '.\nלהוריד אותם מהמפה? הם נשארים ברשימה, בלי מקום.'),

  /* ---------- the reminder at the top of the page ---------- */
  remind() {
    const b = $('mmRem'); if (!b) return; const R = MOM.on() && MOM.D && !MOM.old ? MPL.remind(MOM.plants(), ROOM) : { max: [], due: [] };
    const row = (L, c, t) => L.length ? '<div class="mm-rr"><b style="color:' + c + '">' + t + ' (' + L.length + ')</b>' + L.map((p) => '<button class="btn" data-go="' + esc(p.id) + '" data-noi18n>' + esc(p.id) + '</button>').join('') + '</div>' : '';
    b.innerHTML = R.max.length + R.due.length ? '<section class="card mm-rem">' + row(R.max, 'var(--red)', '! הגיעו למקסימום סבבים, לחדש את האמא') + row(R.due, 'var(--amber)', '✂︎ הגיע זמן ייחורים') + '</section>' : '';
    b.querySelectorAll('[data-go]').forEach((x) => { x.onclick = () => MOM.show(x.dataset.go); });
  },
  /* a plant on the map: the map opens, its table opens below it, and it has a white ring */
  show(id) {
    const p = MOM.get(id); if (!p || MAPS.ed) return; const L = MAPS.L || store.get('ly.' + ROOM);
    if (p.room !== ROOM || !L || !MPL.has(L, p)) return MOM.card(id);
    MOM.sel = p.table; MOM.pick = p.id; const d = $('dMap'); if (!d.open) d.open = true; else MOM.paint();
    setTimeout(() => { d.scrollIntoView({ block: 'start', behavior: 'smooth' }); d.querySelectorAll('.mm-map').forEach((w) => { const c = w.querySelector('.mp-s[stroke="#fff"]'); if (c) w.scrollLeft += c.getBoundingClientRect().left - w.getBoundingClientRect().left - w.clientWidth / 2; }); }, 60);
  },

  /* ---------- the map ---------- */
  cell(A, big) { return (t, tr, sp) => { const p = A[t + '|' + tr + '|' + sp], s = MPL.state(p), sel = !!p && (p.id === MOM.pick || p.id === MOM.mv);
    return !p ? { fill: '#0d121a', stroke: '#7f93b5', dash: 1, txt: big ? [String(sp)] : null, ink: '#7f93b5' } : { fill: MM_COL[s], sel, g: MM_SIGN[s], txt: big ? MPL.lines(p.id).concat(MM_SIGN[s] || []) : null }; }; },
  legend: () => '<div class="mm-leg">' + [['', 'פנוי'], ['ok', 'תקין'], ['due', 'הגיע זמן ייחורים'], ['max', 'הגיע למקסימום']].map(([k, t]) => '<span><i style="' + (k ? 'background:' + MM_COL[k] : 'border:1px dashed var(--muted)') + '">' + (MM_SIGN[k] || '') + '</i>' + t + '</span>').join('') + '</div>',
  view(b, L, fresh) {
    const A = MOM.placed(), W0 = [...b.querySelectorAll('.rm-wrap')].map((w) => w.scrollLeft), G = L ? layoutGeom(L) : null, q = encodeURIComponent(ROOM), can = MOM.D && !MOM.old, nS = L ? layoutTables(L).reduce((a, t) => a + MPL.spots(L, t).length, 0) : 0;
    const no = can ? MOM.plants().filter((p) => p.status !== 'retired' && (p.room ? p.room === ROOM && (!L || !MPL.has(L, p)) : !!p.updated)).sort((x, y) => MPL.cmp(x.id, y.id)) : [];
    if (!can) MOM.map = false; if (MOM.mv && !MOM.get(MOM.mv)) MOM.mv = null;
    b.innerHTML = '<div id="mmBar"></div>' + (L ? '<div class="rm-wrap mm-map">' + roomMapSvg(L, { maxW: Math.max(600, (b.clientWidth || 900) - 14), cell: MOM.cell(A), selT: MOM.sel }) + '</div>' +
      '<p class="muted small" style="margin:6px 2px 0">' + G.N + ' שולחנות · ' + G.W.toFixed(1) + ' × ' + G.H.toFixed(1) + ' מ׳ · ' + nS + ' מקומות במגשים, ' + Object.keys(A).length + ' עם צמח</p>' + (can ? MOM.legend() : '') : '<p class="muted" style="margin:4px 2px">החדר עוד לא שורטט. קודם מציירים שולחנות ומגשים, ואז ממפים את הצמחים.</p>') +
      (MOM.old ? '<p class="muted small">מיפוי הצמחים יופיע אחרי עדכון השרת.</p>' : MOM.err ? '<p class="muted small">הצמחים לא עודכנו – ' + esc(MOM.err) + '</p>' : '') + '<div id="mmTab"></div>' +
      (no.length ? '<details class="dt" id="mmNo"' + (MOM.noOpen ? ' open' : '') + '><summary>צמחים בלי מקום (' + no.length + ')</summary><div class="mm-rr">' + no.map((p) => '<button class="btn" data-card="' + esc(p.id) + '" data-noi18n>' + esc(p.id) + '</button>').join('') + '</div></details>' : '') +
      '<div class="rm-acts">' + (L && can ? '<button class="btn' + (MOM.map ? ' primary' : '') + '" id="mmMap">' + (MOM.map ? '✓ סיום המיפוי' : '🌱 מיפוי צמחים') + '</button>' : '') + (isManager() ? '<button class="btn" id="mapEd">✏️ ' + (L ? 'עריכת השרטוט' : 'שרטוט החדר') + '</button>' : '') + (isManager() && can ? '<button class="btn" id="mmGr">⚙ קבוצות ומחזורים</button>' : '') +
      (L ? '<a class="btn" href="mothers.html?v=survey&room=' + q + '">📋 סקר צמחים</a><a class="btn" href="mothers.html?v=rank&room=' + q + '">🏆 דירוג ומפה</a>' : '') + '</div>';
    MOM.bar(); if (L) { b.querySelector('.rm-wrap').onclick = (e) => MOM.tap(e); MOM.table(A); b.querySelectorAll('.rm-wrap').forEach((w, i) => { if (W0[i]) w.scrollLeft = W0[i]; }); }
    if ($('mmNo')) $('mmNo').ontoggle = () => { MOM.noOpen = $('mmNo').open; };
    b.querySelectorAll('[data-card]').forEach((x) => { x.onclick = () => MOM.card(x.dataset.card); });
    if ($('mmMap')) $('mmMap').onclick = () => { MOM.map = !MOM.map; MOM.mv = null; MOM.paint(); }; if ($('mmGr')) $('mmGr').onclick = () => MOM.groups();
  },
  bar(msg, wait) {
    const b = $('mmBar'); if (!b) return; b.innerHTML = MOM.mv ? '<div class="mm-bar">לאן להעביר את ' + MOM.n(MOM.mv) + '? לחיצה על מקום פנוי מעבירה, על מקום תפוס מחליפה. <button class="btn" id="mmMvX">ביטול</button></div>' : MOM.map ? '<div class="mm-bar">מצב מיפוי: לחיצה על מקום פנוי כדי לשים בו אמא.</div>' : '';
    if (msg) { const m = document.createElement('div'); m.className = wait ? 'msg' : 'msg err'; m.textContent = msg; b.appendChild(m); }
    if ($('mmMvX')) $('mmMvX').onclick = () => { MOM.mv = null; MOM.paint(); };
  },
  /* a tap on the room: a spot that is too small for a finger opens its table, where the spots are big */
  tap(e) {
    const s = e.target.closest('.mp-s'), t = e.target.closest('[data-t]'), tb = s ? +s.dataset.s.split('|')[0] : t ? +t.dataset.t : null; if (tb == null) return;
    const small = s && s.getBoundingClientRect().width < (e.pointerType === 'mouse' ? 8 : 30);
    if (!s || small) { MOM.sel = tb; MOM.pick = null; MOM.paint(); const x = $('mmTab'); if (x) x.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    MOM.spot(s.dataset.s);
  },
  spot(k) {
    const [table, tray, spot] = k.split('|').map(Number), p = MOM.placed()[k]; MOM.sel = table;
    if (MOM.mv) return MOM.moveTo({ table, tray, spot }, p);
    if (p) { MOM.pick = p.id; MOM.paint(); return MOM.card(p.id); }
    MOM.pick = null; MOM.paint(); if (MOM.map) MOM.choose({ table, tray, spot });
  },
  async moveTo(to, q) {
    const p = MOM.get(MOM.mv); if (!p || (q && q.id === p.id)) { MOM.mv = null; return MOM.paint(); }
    const here = p.room === ROOM && MPL.has(MAPS.L, p) ? { room: p.room, table: p.table, tray: p.tray, spot: p.spot } : { room: '', table: null, tray: null, spot: null };
    if (q && !confirm(here.room ? 'להחליף בין ' + p.id + ' לבין ' + q.id + '?' : 'לשים את ' + p.id + ' במקום ' + q.id + '? ' + q.id + ' נשאר ברשימה, בלי מקום.')) return;
    MOM.bar('שומר…', true);
    try { await MOM.post({ action: 'mplantsave', plants: [Object.assign({ id: p.id, room: ROOM }, to)].concat(q ? [Object.assign({ id: q.id }, here)] : []) }); MOM.mv = null; MOM.pick = p.id; MOM.paint(); } catch (e) { MOM.bar('לא נשמר – ' + e.message); }
  },
  /* the chosen table, big enough for a finger */
  table(A) {
    const b = $('mmTab'), L = MAPS.L, t = MOM.sel, one = t == null ? null : MPL.one(L, t); if (!one) { b.innerHTML = ''; return; }
    const K = one.trays[t], S = traySpots(one.extra[0], K).spots, u = S.length ? Math.min(400, 25 / Math.min(...S.map((s) => s.r))) : 0, p = MOM.pick && MOM.get(MOM.pick), n = MPL.spots(L, t);
    b.innerHTML = '<div class="rm-sec">שולחן ' + t + ' · ' + K.length + ' מגשים · ' + n.filter((s) => A[MPL.key(s)]).length + ' מתוך ' + n.length + ' מקומות עם צמח <button class="btn" id="mmTabX" aria-label="סגירה">✕</button></div>' +
      (p ? '<div class="mm-bar">' + MOM.n(p.id) + ' · ' + MOM.at(p) + ' <button class="btn" id="mmPk">כרטיס הצמח</button></div>' : '') +
      (S.length ? '<div class="rm-wrap mm-map">' + roomMapSvg(one, { u, cell: MOM.cell(A, true), trayNo: true, bare: true }) + '</div>' : '<p class="muted small">אין מגשים על השולחן. כמה מגשים וכמה צמחים בכל מגש קובעים בעריכת השרטוט.</p>');
    $('mmTabX').onclick = () => { MOM.sel = MOM.pick = null; MOM.paint(); }; if ($('mmPk')) $('mmPk').onclick = () => MOM.card(p.id);
    b.onclick = (e) => { const s = e.target.closest('.mp-s'); if (s) MOM.spot(s.dataset.s); };
  },

  /* ---------- sheets ---------- */
  sheet(html) { MOM.close(); const o = document.createElement('div'); o.className = 'mm-ov'; o.id = 'mmOv'; o.innerHTML = '<div class="in"><button class="btn mm-x" id="mmX" aria-label="סגירה">✕</button>' + html + '<div class="msg" id="mmMsg"></div></div>'; document.body.appendChild(o); $('mmX').onclick = MOM.close; return o; },
  close() { const o = $('mmOv'); if (o) o.remove(); },
  /* a button that saves: closed while it works, and what went wrong under it */
  async act(btn, f, after) { btn.disabled = true; const m = $('mmMsg'); if (m) { m.className = 'msg'; m.textContent = 'שומר…'; } try { await f(); MOM.paint(); after(); } catch (e) { btn.disabled = false; if (m) { m.className = 'msg err'; m.textContent = 'לא נשמר – ' + e.message; m.scrollIntoView({ block: 'nearest' }); } } },
  grSel: (id, v) => '<label>קבוצה<select id="' + id + '"><option value="">בלי קבוצה</option>' + ((MOM.D || {}).groups || []).map((g) => '<option value="' + esc(g.id) + '" data-noi18n' + (g.id === v ? ' selected' : '') + '>' + esc(g.name) + '</option>').join('') + '</select></label>',
  fld: (id, type, v, l, ph) => '<label>' + l + '<input id="' + id + '" type="' + type + '" value="' + esc(v == null ? '' : v) + '"' + (type === 'number' ? ' min="1" step="1"' : '') + (ph ? ' placeholder="' + ph + '"' : '') + '></label>',
  int: (id) => { const v = $(id).value.trim(); return v === '' ? null : Math.max(1, Math.round(+v || 1)); },

  /* a mother for a free spot: the known names, the ones without a place first */
  choose(at) {
    MOM.sheet('<h3>שולחן ' + at.table + ' · מגש ' + at.tray + ' · מקום ' + at.spot + '</h3><input id="mmQ" class="mm-q" type="search" placeholder="חיפוש אמא, או שם חדש" autocomplete="off"><div class="mm-list" id="mmL"></div>');
    const K = {}; MOM.known.filter((m) => !m.retired).forEach((m) => { K[MPL.lc(m.id)] = { id: m.id, strain: m.strain }; });
    MOM.plants().forEach((p) => { if (p.status === 'retired') delete K[MPL.lc(p.id)]; else K[MPL.lc(p.id)] = Object.assign({ strain: '' }, K[MPL.lc(p.id)], { id: p.id, p }); });
    const all = Object.values(K).sort((a, b) => !!(a.p && a.p.room) - !!(b.p && b.p.room) || MPL.cmp(a.id, b.id));
    const draw = () => { const q = $('mmQ').value.trim(), L = all.filter((m) => MPL.lc(m.id + ' ' + m.strain).includes(MPL.lc(q)));
      $('mmL').innerHTML = (q && !all.some((m) => MPL.lc(m.id) === MPL.lc(q)) ? '<button data-new="1">➕ שם חדש: ' + MOM.n(q) + '</button>' : '') + L.slice(0, 150).map((m) => '<button data-id="' + esc(m.id) + '">' + MOM.n(m.id) + (m.p && m.p.room ? '<small>' + MOM.at(m.p) + '</small>' : '') + '</button>').join('') + (L.length > 150 ? '<p class="muted small">יש עוד, לחפש לפי שם</p>' : '');
      $('mmL').querySelectorAll('button').forEach((x) => { x.onclick = () => MOM.place(at, x.dataset.new ? q : x.dataset.id, all.map((m) => m.id)); }); };
    $('mmQ').oninput = draw; draw();
  },
  /* the details of the chosen mother, and how many spots to fill with the next names */
  place(at, id, known) {
    const p = MOM.get(id) || {}, taken = new Set(Object.keys(MOM.placed())), free = MPL.run(MAPS.L, at, MPL.spots(MAPS.L, at.table).map(() => ''), taken), onTray = free.filter((s) => s.tray === at.tray).length, names = MPL.next(id, known, MOM.plants(), Math.min(200, free.length));
    MOM.sheet('<h3>' + MOM.n(id) + '</h3><p class="muted small">שולחן ' + at.table + ' · מגש ' + at.tray + ' · מקום ' + at.spot + (p.room ? '<br>עכשיו ב-' + MOM.at(p) + ', ויעבור לכאן' : '') + '</p><div class="rm-f">' + MOM.fld('mmD', 'date', p.own, 'תאריך שתילה') + MOM.grSel('mmG', p.group) + MOM.fld('mmN', 'text', p.note, 'הערה') + '</div>' +
      '<div class="rm-sec">מילוי ברצף עם השמות הבאים</div><div class="mm-rr">' + MOM.fld('mmC', 'number', 1, 'כמה מקומות') + '<button class="btn" data-c="' + onTray + '">עד סוף המגש (' + onTray + ')</button><button class="btn" data-c="' + free.length + '">עד סוף השולחן (' + free.length + ')</button></div><div class="mm-pre" id="mmP"></div>' +
      '<div class="rm-acts"><button class="btn primary" id="mmOk">שמור</button><button class="btn" id="mmBk">חזרה לרשימה</button></div>');
    const run = () => MPL.run(MAPS.L, at, names.slice(0, MOM.int('mmC') || 1), taken);
    const pre = () => { const R = run(), c = MOM.int('mmC') || 1; $('mmP').innerHTML = R.length < 2 && c < 2 ? '' : R.map((r) => '<span>מגש ' + r.tray + ' מקום ' + r.spot + ': ' + MOM.n(r.id) + '</span>').join('') + (R.length < c ? '<p class="muted small">יש רק ' + R.length + ' שמות בלי מקום בהמשך הרשימה, או מקומות פנויים בשולחן</p>' : '') + '<p class="muted small">התאריך והקבוצה חלים על כולם, ההערה רק על הראשון.</p>'; };
    $('mmC').oninput = $('mmC').onchange = pre; document.querySelectorAll('#mmOv [data-c]').forEach((b) => { b.onclick = () => { $('mmC').value = b.dataset.c; pre(); }; }); pre();
    $('mmBk').onclick = () => MOM.choose(at);
    $('mmOk').onclick = () => { const d = $('mmD').value, g = $('mmG').value, n = $('mmN').value.trim();
      const L = run().map((r, i) => { const x = Object.assign({ room: ROOM }, r), q = i ? MOM.get(r.id) || {} : p; if (d ? d !== (q.own || '') : !i && q.own) x.planted = d || null; if (g ? g !== (q.group || '') : !i && q.group) x.group = g || null; if (!i && n !== (p.note || '')) x.note = n || null; return x; });
      MOM.act($('mmOk'), () => MOM.post({ action: 'mplantsave', plants: L }), () => { MOM.close(); MOM.pick = null; }); };
  },

  /* ---------- the card of a plant ---------- */
  card(id) {
    const p = MOM.get(id); if (!p) return; const g = MOM.group(p.group), s = MPL.state(p), mgr = isManager(), here = p.room === ROOM, no = '<span class="muted">לא הוגדר</span>', back = p.hidden.concat((MOM.undo[p.id] || []).filter((u) => !p.rounds.concat(p.hidden).some((r) => r.rid === u.rid)));
    const R = p.rounds.map((r) => Object.assign({}, r)).concat(back.map((u) => Object.assign({}, u, { del: true }))).sort((a, b) => String(b.date).localeCompare(String(a.date))), last = R.find((r) => !r.del);
    const row = (k, v) => '<div class="mm-k"><span>' + k + '</span><b>' + v + '</b></div>', cnt = (r) => r.count == null || r.count === '' ? '' : ' · ' + r.count + ' ייחורים';
    const T = { ok: 'תקין', due: 'הגיע זמן ייחורים', max: 'הגיע למקסימום סבבים, לחדש את האמא', out: 'לא פעיל' };
    MOM.sheet('<h3>' + MOM.n(p.id) + '</h3><p class="small" style="color:' + MM_COL[s] + ';font-weight:700">' + (MM_SIGN[s] || '✓') + ' ' + T[s] + '</p><p class="muted small">' + MOM.at(p) + '</p>' +
      row('קבוצה', g ? MOM.n(g.name) + (g.strain ? ' · ' + MOM.n(g.strain) : '') : 'בלי קבוצה') + row('נשתל', MOM.planted(p) ? MOM.date(MOM.planted(p)) + (p.own ? '' : ' (לפי הקבוצה)') : no) + row('גיל', MOM.planted(p) ? MOM.age(p) : no) +
      row('הסבב האחרון', last ? MOM.date(last.date) + cnt(last) : p.lastCut ? MOM.date(p.lastCut) : 'עוד לא היה') + row('סבבים עד עכשיו', p.max == null ? p.nRounds + ' (מקסימום: ' + no + ')' : p.nRounds + ' מתוך ' + p.max) + row('הסבב הבא צפוי', p.nextCut ? MOM.date(p.nextCut) : p.every == null ? '<span class="muted">לא הוגדר כל כמה ימים</span>' : !last && !p.lastCut ? 'אחרי הסבב הראשון' : '—') + (p.note ? row('הערה', MOM.n(p.note)) : '') +
      '<div class="rm-acts">' + (MOM.old ? '' : '<button class="btn" id="mmMv">' + (here ? '↔ העברה או החלפה' : '📍 לשים במפה') + '</button>' + (here ? '<button class="btn" id="mmOff">להוריד מהמפה</button>' : '')) + '<a class="btn" href="mothers.html?m=' + encodeURIComponent(p.id) + '">🌿 לכרטיס בדף האמהות</a></div>' +
      '<details class="dt" open><summary>סבבי ייחורים</summary><div class="mm-rl">' + (R.length ? R.map((r) => '<div' + (r.del ? ' class="del"' : '') + '><span>' + MOM.date(r.date) + cnt(r) + ' <small class="muted">' + (/man|hand/i.test(r.src || '') ? 'הוסף ביד' : 'ממגשי הריבוי') + (r.del ? ' · הוסר' : '') + '</small></span>' + (r.rid ? '<button class="btn" data-rid="' + esc(r.rid) + '" data-d="' + (r.del ? '' : 1) + '">' + (r.del ? 'להחזיר' : 'להסיר') + '</button>' : '') + '</div>').join('') : '<p class="muted small">עוד לא נרשמו סבבים</p>') + '</div>' +
      '<div class="rm-f rm-l">' + MOM.fld('mmRd', 'date', MOM.today(), 'סבב מתאריך') + MOM.fld('mmRc', 'number', '', 'כמה ייחורים', 'לא חובה') + '<button class="btn" id="mmRa">➕ להוסיף סבב</button></div></details>' +
      '<details class="dt"><summary>עריכת פרטים</summary><div class="rm-f">' + MOM.fld('mmD', 'date', p.own, 'תאריך שתילה') + MOM.grSel('mmG', p.group) + MOM.fld('mmN', 'text', p.note, 'הערה') + (mgr ? MOM.fld('mmMx', 'number', p.maxRounds, 'מקסימום סבבים לצמח', g && g.maxRounds != null ? 'לפי הקבוצה: ' + g.maxRounds : 'לא הוגדר') + MOM.fld('mmEv', 'number', p.everyDays, 'ימים בין סבבים לצמח', g && g.everyDays != null ? 'לפי הקבוצה: ' + g.everyDays : 'לא הוגדר') : '') + '</div><div class="rm-acts"><button class="btn primary" id="mmSv">שמור</button></div></details>' +
      '<details class="dt"><summary>האמא חודשה</summary><p class="muted small">צמח חדש באותו שם ובאותו מקום: ספירת הסבבים מתחילה מהתחלה.</p><div class="rm-f rm-l">' + MOM.fld('mmRn', 'date', MOM.today(), 'נשתלה מחדש בתאריך') + '<button class="btn" id="mmRk">🔄 האמא חודשה</button></div></details>');
    const again = () => MOM.card(id), one = (o) => MOM.post({ action: 'mplantsave', plants: [Object.assign({ id: p.id }, o)] });
    if ($('mmMv')) $('mmMv').onclick = () => { if (!MAPS.L) { $('mmMsg').textContent = 'החדר עוד לא שורטט'; return; } MOM.close(); MOM.mv = p.id; if (!$('dMap').open) $('dMap').open = true; else MOM.paint(); $('dMap').scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    if ($('mmOff')) $('mmOff').onclick = () => { if (confirm('להוריד את ' + p.id + ' מהמפה? הצמח נשאר ברשימה, בלי מקום.')) MOM.act($('mmOff'), () => one({ room: '', table: null, tray: null, spot: null }), () => { MOM.pick = null; MOM.close(); MOM.paint(); }); };
    document.querySelectorAll('#mmOv [data-rid]').forEach((b) => { b.onclick = () => { const r = R.find((x) => String(x.rid) === b.dataset.rid), del = !!b.dataset.d;
      MOM.act(b, () => MOM.post({ action: 'mround', rid: r.rid, del }), () => { const U = (MOM.undo[p.id] || []).filter((x) => x.rid !== r.rid); if (del) U.push(r); MOM.undo[p.id] = U; again(); }); }; });   /* what was removed can be brought back while the page is open, the automatic ones always (hidden) */
    $('mmRa').onclick = () => { const date = $('mmRd').value, count = MOM.int('mmRc'); if (!date) { $('mmMsg').textContent = 'חסר תאריך'; return; } const was = MPL.near(p.rounds, date); if (was && !confirm('כבר נספר סבב ב-' + MOM.date(was.date) + cnt(was) + '. להוסיף עוד אחד?')) return; MOM.act($('mmRa'), () => MOM.post(Object.assign({ action: 'mround', mother: p.id, date }, count == null ? {} : { count })), again); };
    $('mmSv').onclick = () => { const o = {}, set = (k, v, w) => { if ((v === '' ? null : v) !== (w === '' || w == null ? null : w)) o[k] = v === '' ? null : v; };
      set('planted', $('mmD').value, p.own); set('group', $('mmG').value, p.group); set('note', $('mmN').value.trim(), p.note); if (mgr) { set('maxRounds', MOM.int('mmMx'), p.maxRounds); set('everyDays', MOM.int('mmEv'), p.everyDays); }
      if (!Object.keys(o).length) { $('mmMsg').textContent = 'אין מה לשמור'; return; } MOM.act($('mmSv'), () => one(o), again); };
    $('mmRk').onclick = () => { const planted = $('mmRn').value; if (!planted) { $('mmMsg').textContent = 'חסר תאריך'; return; } if (confirm('לרשום ש-' + p.id + ' חודשה? ספירת הסבבים מתחילה מהתחלה.')) MOM.act($('mmRk'), () => MOM.post({ action: 'mrenew', id: p.id, planted }), () => { delete MOM.undo[p.id]; again(); }); };
  },

  /* ---------- the groups: for managers ---------- */
  groups(id) {
    const G = (MOM.D || {}).groups || [], g = id === '' ? {} : G.find((x) => x.id === id), f = (v) => v == null ? 'לא הוגדר' : v;
    if (!g) { MOM.sheet('<h3>קבוצות ומחזורים</h3><p class="muted small">לכל קבוצת אמהות: כמה סבבי ייחורים לכל היותר, וכל כמה ימים. מספר שנקבע לצמח עצמו (בכרטיס שלו) קודם לקבוצה.</p><div class="mm-list">' + G.map((x) => '<button data-g="' + esc(x.id) + '"><b>' + MOM.n(x.name) + '</b><small>מקסימום סבבים: ' + f(x.maxRounds) + ' · ימים בין סבבים: ' + f(x.everyDays) + ' · ' + MOM.plants().filter((p) => p.group === x.id).length + ' צמחים</small></button>').join('') + '</div><div class="rm-acts"><button class="btn primary" id="mmNg">➕ קבוצה חדשה</button></div>');
      document.querySelectorAll('#mmOv [data-g]').forEach((b) => { b.onclick = () => MOM.groups(b.dataset.g); }); $('mmNg').onclick = () => MOM.groups(''); return; }
    MOM.sheet('<h3>' + (g.id ? MOM.n(g.name) : 'קבוצה חדשה') + '</h3><div class="rm-f">' + MOM.fld('mgN', 'text', g.name, 'שם הקבוצה') + MOM.fld('mgS', 'text', g.strain, 'זן') + MOM.fld('mgD', 'date', g.planted, 'תאריך שתילה') + MOM.fld('mgM', 'number', g.maxRounds, 'מקסימום סבבים', 'לא הוגדר') + MOM.fld('mgE', 'number', g.everyDays, 'ימים בין סבבים', 'לא הוגדר') + MOM.fld('mgT', 'text', g.note, 'הערה') + '</div>' +
      '<div class="rm-acts"><button class="btn primary" id="mgOk">שמור</button><button class="btn" id="mgBk">חזרה לקבוצות</button>' + (g.id ? '<button class="btn" id="mgX">🗑 מחיקת הקבוצה</button>' : '') + '</div>');
    $('mgBk').onclick = () => MOM.groups();
    $('mgOk').onclick = () => { const name = $('mgN').value.trim(); if (!name) { $('mmMsg').textContent = 'חסר שם לקבוצה'; return; }
      const o = { name, strain: $('mgS').value.trim() || null, planted: $('mgD').value || null, maxRounds: MOM.int('mgM'), everyDays: MOM.int('mgE'), note: $('mgT').value.trim() || null }; if (g.id) o.id = g.id; MOM.act($('mgOk'), () => MOM.post({ action: 'mgroupsave', group: o }), () => MOM.groups()); };
    if ($('mgX')) $('mgX').onclick = () => { const n = MOM.plants().filter((p) => p.group === g.id).length; if (confirm('למחוק את הקבוצה ' + g.name + '? ' + (n ? n + ' צמחים יישארו בלי קבוצה, ובלי המספרים שלה.' : 'אין בה צמחים.'))) MOM.act($('mgX'), () => MOM.post({ action: 'mgroupsave', group: { id: g.id, del: true } }), () => MOM.groups()); };
  },

  /* ---------- the skeleton, in the editor of the drawing (mapEdit in room.html). MAPS.ed = the drawing being edited, MOM.pl = the room's plants as they will stand ---------- */
  async edit() {   // before the editing: the newest plants, so nobody is dropped without a question
    await MOM.load(); if (MOM.err) throw new Error(MOM.err); MOM.tab = null; MOM.size = null; MOM.mv = null;
    MOM.was = MOM.plants().filter((p) => p.room === ROOM && MAPS.L && MPL.has(MAPS.L, p)).map((p) => ({ id: p.id, room: p.room, table: p.table, tray: p.tray, spot: p.spot })); MOM.pl = MOM.was.map((p) => Object.assign({}, p));
  },
  tools: () => '<div class="rm-acts"><button class="btn" id="mmRot">↻ לסובב את החדר ב-90°</button><button class="btn" id="mmBlank">חדר ריק, שולחנות ביד</button></div><p class="muted small">לחיצה על מקום ריק מוסיפה שולחן. לחיצה על שולחן בוחרת אותו, ואז אפשר לגרור אותו, לשנות גודל ומספר, לקבוע מגשים או למחוק.</p><div id="mmEd"></div>',
  cellE: () => { const A = {}; MOM.pl.forEach((p) => { if (!p.off) A[MPL.key(p)] = MOM.get(p.id); }); return MOM.cell(A); },
  wire(E, prev) {
    const w = $('mapPrev'), again = () => mapEdit(), frame = () => layoutFrame(E, { maxW: Math.max(600, ($('mapBox').clientWidth || 900) - 14) });
    $('mmRot').onclick = () => { E.rot = (layoutRot(E) + 90) % 360; prev(); };
    $('mmBlank').onclick = () => { if (layoutTables(E).length && !confirm('להוריד את כל השולחנות מהשרטוט ולהתחיל מחדר ריק?')) return; const L = MOM.pl.filter((p) => !p.off); if (L.length && !MOM.askOff(L)) return; L.forEach((p) => { p.off = 1; });
      Object.assign(E, { blocks: [], extra: [], moved: {}, gone: [], trays: {}, marks: [], side: [4 - E.wall, 4 - E.wall], tl: Math.max(0.2, 6 - 2 * E.wall - E.path - E.drain) }); MOM.tab = null; again(); };
    /* a point of the picture → meters, and the table there (the chosen one first) */
    const pos = (e) => { const r = w.querySelector('svg').getBoundingClientRect(); return frame().back(e.clientX - r.left, e.clientY - r.top); };
    const hit = (m) => { const T = layoutGeom(E).T.filter((o) => m[0] >= o.x && m[0] <= o.x + o.w && m[1] >= o.y && m[1] <= o.y + o.h); return T.find((o) => o.t === MOM.tab) || T[T.length - 1]; };
    let d = null;
    w.addEventListener('touchstart', (e) => { const o = e.touches.length === 1 && w.querySelector('svg') && hit(pos(e.touches[0])); if (o && o.t === MOM.tab) e.preventDefault(); }, { passive: false });   // the finger drags the chosen table, not the page
    w.onpointerdown = (e) => { if (e.button || !e.isPrimary || !w.querySelector('svg') || !e.target.closest('svg')) return; const m = pos(e), o = hit(m); d = { m, x: e.clientX, y: e.clientY, o: o && o.t === MOM.tab ? Object.assign({}, o) : null, on: false }; if (d.o) { e.preventDefault(); try { w.setPointerCapture(e.pointerId); } catch (x) {} } };
    w.onpointermove = (e) => { if (!d) return; if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return; d.on = true; if (!d.o) return;
      const m = pos(e), s = (v) => Math.round(v * 20) / 20; MPL.put(E, d.o.t, { x: Math.max(E.wall, Math.min(60, s(d.o.x + m[0] - d.m[0]))), y: Math.max(E.wall, Math.min(60, s(d.o.y + m[1] - d.m[1]))), w: d.o.w, h: d.o.h }); prev(); };
    w.onpointercancel = () => { d = null; };
    w.onpointerup = () => { const c = d; d = null; if (!c || c.on) return; const o = hit(c.m); if (o) { MOM.tab = o.t; MOM.tabEd(E, prev); return prev(); } MOM.add(E, c.m, prev); };
    MOM.tabEd(E, prev);
  },
  /* a new table where the room was tapped, in the size of the last one */
  add(E, m, prev) {
    const G = layoutGeom(E), n = MPL.free(E); if (m[0] < 0 || m[1] < 0 || m[0] > G.W || m[1] > G.H) return; if ((E.extra || []).length >= 60 || n == null) { $('mapMsg').textContent = 'אפשר עד 60 שולחנות ביד בחדר'; return; }
    const l = (E.extra || []).slice(-1)[0], z = MOM.size || (l ? { w: l.w, h: l.h } : E.blocks.length ? { w: E.tw, h: E.tl } : { w: 1.2, h: 2.4 }), w = Math.min(z.w, G.W - 2 * E.wall), h = Math.min(z.h, G.H - 2 * E.wall), s = (v, hi) => Math.max(E.wall, Math.min(hi, Math.round(v * 20) / 20));
    (E.extra || (E.extra = [])).push({ t: n, x: 0, y: 0, w: 1, h: 1 }); MPL.put(E, n, { x: s(m[0] - w / 2, G.W - E.wall - w), y: s(m[1] - h / 2, G.H - E.wall - h), w, h });
    MOM.tab = n; MOM.tabEd(E, prev); prev();
  },
  /* the trays of some tables; whoever loses the place is asked about first */
  trays(E, T, arr) { const L = T.flatMap((t) => MPL.offOf(MOM.pl, t, arr)); if (L.length && !MOM.askOff(L)) return false; L.forEach((p) => { p.off = 1; }); T.forEach((t) => { (E.trays || (E.trays = {}))[t] = arr.map((q) => ({ n: q.n })); }); return true; },
  /* the panel of the chosen table. The fields stay in place while they are filled (the keypad of the phone goes from one to the next); only the list of trays is drawn again */
  tabEd(E, prev) {
    const b = $('mmEd'), msg = $('mapMsg'), box = document.createElement('div'), at = (id) => box.querySelector('#' + id);   /* only the fields of this panel: the keypad may report a number after another table's panel was opened */
    let t = MOM.tab; const now = () => layoutGeom(E).T.find((q) => q.t === t), o = now(); if (!o) { MOM.tab = null; b.innerHTML = ''; return; }
    const K = () => (E.trays || {})[t] || [], lim = (v, hi) => Math.max(0, Math.min(hi, Math.round(+v) || 0)), shut = () => { MOM.tab = null; b.innerHTML = ''; prev(); }, say = (x) => { msg.textContent = x; }, same = () => { const k = K(); return k.length && k.every((q) => q.n === k[0].n) ? k[0].n : ''; };
    b.replaceChildren(box); box.innerHTML = '<div class="mm-ed"><div class="rm-sec"><span id="meN">שולחן ' + t + '</span> <button class="btn" id="meDel">🗑 למחוק את השולחן</button><button class="btn" id="meX">✓ סיום</button></div><div class="rm-f">' + '<label>מספר השולחן<input type="number" id="meT" min="0" max="999" step="1" value="' + t + '"></label><label>רוחב (מ׳)<input type="number" id="meW" min="0.2" step="0.05" value="' + o.w + '"></label><label>אורך (מ׳)<input type="number" id="meH" min="0.2" step="0.05" value="' + o.h + '"></label></div>' +
      '<div class="rm-sec">מגשים על השולחן</div><div class="rm-f"><label>כמה מגשים<input type="number" id="meC" min="0" max="40" step="1"></label><label>צמחים במגש, אותו מספר לכולם<input type="number" id="meA" min="1" max="60" step="1"></label></div><div id="meL"></div></div>';
    const list = () => { const k = K(), others = layoutTables(E).filter((x) => x !== t); at('meC').value = k.length; at('meA').value = same();
      at('meL').innerHTML = (k.length ? '<div class="mm-tr">' + k.map((q, i) => '<label>מגש ' + (i + 1) + '<input type="number" data-n="' + i + '" min="1" max="60" step="1" value="' + q.n + '"></label>').join('') + '</div>' : '') +
        (k.length && others.length ? '<div class="rm-sec">להעתיק את המגשים לשולחנות</div><div class="mm-rr">' + others.map((x) => '<label class="mm-c"><input type="checkbox" value="' + x + '"> ' + x + '</label>').join('') + '<button class="btn" id="meAll">לסמן הכול</button><button class="btn" id="meCp">להעתיק למסומנים</button></div>' : '');
      at('meL').querySelectorAll('[data-n]').forEach((x) => { x.onchange = () => set(K().map((q, i) => ({ n: i === +x.dataset.n ? lim(x.value, 60) || 1 : q.n }))); });
      if (at('meAll')) { const C = () => [...at('meL').querySelectorAll('[type=checkbox]')]; at('meAll').onclick = () => { const on = C().some((x) => !x.checked); C().forEach((x) => { x.checked = on; }); };
        at('meCp').onclick = () => { const T = C().filter((x) => x.checked).map((x) => +x.value); if (!T.length) return say('לא סומנו שולחנות'); if (MOM.trays(E, T, K())) { prev(); say('המגשים הועתקו ל-' + T.length + ' שולחנות. נשמר עם השרטוט.'); } }; } };
    /* asked once the number is finished, not at every digit; after a "no" the fields go back */
    const set = (arr) => { const n0 = K().length; if (JSON.stringify(arr) !== JSON.stringify(K())) MOM.trays(E, [t], arr); const k = K(); if (k.length !== n0) list(); else { at('meC').value = k.length; at('meA').value = same(); at('meL').querySelectorAll('[data-n]').forEach((x) => { x.value = k[+x.dataset.n].n; }); } prev(); };
    const size = () => { const z = now(), f = (id, d) => Math.max(0.2, Math.min(50, +at(id).value || d)), w = f('meW', z.w), h = f('meH', z.h); at('meW').value = w; at('meH').value = h; if (w === z.w && h === z.h) return; MPL.put(E, t, { x: z.x, y: z.y, w, h }); MOM.size = { w, h }; prev(); };
    at('meW').onchange = at('meH').onchange = size;
    at('meT').onchange = () => { const v = at('meT').value.trim(), n = v === '' ? NaN : +v; if (n === t) return; if (!MPL.renum(E, MOM.pl, t, n)) { say('המספר ' + v + ' תפוס או לא תקין'); at('meT').value = t; return; } say(''); if (box.isConnected) MOM.tab = n; t = n; at('meN').textContent = 'שולחן ' + n; list(); prev(); };
    at('meDel').onclick = () => { const L = MPL.offOf(MOM.pl, t, null); if (L.length && !MOM.askOff(L)) return; L.forEach((p) => { p.off = 1; }); MPL.del(E, t); shut(); };
    at('meX').onclick = shut;
    at('meC').onchange = () => { const k = K(), n = lim(at('meC').value, 40), d = k.length ? k[k.length - 1].n : lim(at('meA').value, 60) || 1; set(Array.from({ length: n }, (_, i) => ({ n: k[i] ? k[i].n : d }))); };
    at('meA').onchange = () => { const n = lim(at('meA').value, 60); if (n && K().length) set(K().map(() => ({ n }))); };
    list();
  },
  /* the drawing, and after it the plants whose table got another number or that lost their place. false = the user said no */
  async save(E) {
    await new Promise((r) => setTimeout(r, 30));   // the keypad gives its last number only after the tap on the button
    const O = MPL.out(E), L = MPL.off(MOM.pl, O); if (L.length) { if (!MOM.askOff(L)) return false; L.forEach((p) => { p.off = 1; }); }
    MOM.seq++; const j = await apiPost({ action: 'roomlayout', r: ROOM, layout: O, who: MOM.who() }), bad = MPL.lost(O, j.layout);
    if (bad.length) throw new Error('השרת עוד לא שומר: ' + bad.join(', ') + '. השינויים עדיין כאן, ואפשר לשמור שוב אחרי עדכון השרת.');
    try { await MOM.movePl(); } catch (e) { throw new Error('השרטוט נשמר, אבל הצמחים עוד לא הוזזו. לשמור שוב. (' + e.message + ')'); }
    return j.layout;
  },
  async movePl() { for (const c of MPL.moves(MOM.pl, MOM.was)) await MOM.post({ action: 'mplantsave', plants: c }); MOM.was = MOM.pl.filter((p) => !p.off).map((p) => Object.assign({}, p)); MOM.pl = MOM.was.map((p) => Object.assign({}, p)); },
  /* the drawing is deleted / the room gets another name */
  async dropAll() { MOM.pl.forEach((p) => { p.off = 1; }); await MOM.movePl(); },
  async rename(nn) { await MOM.load(); if (MOM.err) throw new Error(MOM.err); if (MOM.old) return; const L = MOM.plants().filter((p) => p.room === ROOM).map((p) => ({ id: p.id, room: nn })); for (let i = 0; i < L.length; i += 200) await MOM.post({ action: 'mplantsave', plants: L.slice(i, i + 200) }); },
};
