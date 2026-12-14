// The tutorial (src/lessons.js) on the engine, under the game's rules (level 10):   node test/lessons.node.cjs [-v]
// Every lesson is replayed step by step, as the page plays it (src/page/08t-tutorial.js): each accepted move of a step
// is legal and not a suicide, White's scripted answer is a move he may choose, and after the turn
//   - the rules the banner names for the turn (the engine's events, as src/page/12-rules.js reads them) are the ones the
//     step's text names (expect.rules), and the points named in expect.k hold what it says;
//   - a step's claim holds over every move White could have played on that turn, not only the scripted one:
//     'captured X' (no white stone at X), 'connected X Y' (X and Y in one black group), 'alive X' (the black group of X
//     alive by Benson's condition, src/life.js under the ban), 'libs X n' (the black group of X has at least n liberties),
//     'mate' (Black checkmates: 6.4, the engine's count), 'notwhite X' (X does not hold a white stone); expect.also: turns the
//     text says would have gone otherwise ([Black, White, point, what it would hold, the liberties of its group]);
//   - a tryBan step names a point where Black's stone would be a suicide; a mate step ends in Black's checkmate (6.4);
//   - a ring marks where the step asks you to play, nothing else.
// The path through a lesson is the first accepted move of each step.
const fs = require('fs'), path = require('path');
const load = (f, name) => new Function(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8') + '\nreturn ' + name + ';')();
const SGOW = load('engine_wasm.js', 'SGOW'), SGOL = load('life.js', 'SGOL'), SGOT = load('lessons.js', 'SGOT'), SGOPS = load('puzsolve.js', 'SGOPS');
const SRV = new Function(fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8') + '\nreturn { playTurn: playTurn, placeOf: placeOf };')();
const ENG = SGOW.createSync(fs.readFileSync(path.join(__dirname, '..', 'src', 'wasm', 'engine.wasm')));
const LEVEL = 10, PLACE = SGOPS.PLACE, COLS = 'ABCDEFGHJKLMNOPQRST', verbose = process.argv.includes('-v');
let failed = 0, checked = 0;
const ok = (c, what) => { checked++; if (!c) { failed++; console.log('FAIL  ' + what); } };
const pt = (n, c) => c === 'pass' ? -1 : (+c.slice(1) - 1) * n + COLS.indexOf(c[0]);
const nm = (n, i) => i < 0 ? 'pass' : COLS[i % n] + (((i / n) | 0) + 1);
function position(rows) {
  const n = rows.length, E = ENG.SGO.make(n), g = E.newGame();
  rows.forEach((r, y) => { for (let x = 0; x < n; x++) { const v = '.BWq'.indexOf(r[x]); if (v < 0) throw new Error('bad row ' + r); g.k[(n - 1 - y) * n + x] = v; } });
  return { n, E, g };
}
// the rules the banner names for a turn (src/page/12-rules.js firedLines, the numbers only)
function rulesOf(rec) {
  const out = [];
  if (rec.banned) rec.banned.forEach((m) => { if (m >= 0) out.push('1.5'); });
  let redT = -1; // the red stone placed this turn, while it is red: with it every capture of a group trapped on this turn is one by 4.2
  (rec.fired || []).forEach((e) => {
    if (e.e === 'conflict') { if (e.k === 3) redT = e.i; out.push(e.why === 'trap' ? '2.2a' : e.why === 'one' ? '2.2b' : e.why === 'clause' ? '2.2' : '2.2c'); }
    else if (e.e === 'cap') out.push(e.how === 6 || ((e.how === 3 || e.how === 5) && redT >= 0) ? '4.2' : e.how === 3 ? '4.1a' : e.how === 5 ? '4.1b' : '4.3');
    else if (e.e === 'q') { out.push(e.st === 0 ? '5.1' : '4.4'); if (e.st > 0 && e.i === redT && e.k !== 3) redT = -1; }
    // (a group trapped on this turn that stays trapped: the banner says what blocked it, with no rule number)
    else if (e.e === 'left') out.push('4.3');
  });
  if (rec.mate) out.push('6.4');
  return out.filter((r, i) => out.indexOf(r) === i);
}
function libs(E, k, cells) { const s = new Set(); cells.forEach((p) => E.NBR[p].forEach((q) => { if (!k[q]) s.add(q); })); return s.size; }
function claimHolds(E, n, k, claim, rec) {
  const a = claim.split(' '), p = (c) => pt(n, c);
  if (a[0] === 'mate') return !!rec.mate && rec.mate.by === 1;
  if (a[0] === 'captured') return k[p(a[1])] !== 2;
  if (a[0] === 'connected') return k[p(a[1])] === 1 && SGOL.chain(k, E.NBR, p(a[1])).includes(p(a[2]));
  if (a[0] === 'alive') return k[p(a[1])] === 1 && !!SGOL.alive(k, E.NBR, 1, true).F[p(a[1])];
  if (a[0] === 'notwhite') return k[p(a[1])] !== 2;
  if (a[0] === 'libs') return k[p(a[1])] === 1 && libs(E, k, SGOL.chain(k, E.NBR, p(a[1]))) >= +a[2];
  throw new Error('unknown claim ' + claim);
}
// Black forces life of the group at X (Benson) within d turns, his moves in the region working whatever White plays there;
// White forces its capture likewise (the puzzles' search, src/puzsolve.js, with these goals)
function forcer(E, region, target, black) {
  const memo = new Map(), step = (g, a, b) => { const h = E.copyGame(g); h.ended = false; h.streak = 0; E.turn(h, a, b, PLACE); h.ended = false; h.streak = 0; return h; };
  const goal = (k) => black ? k[target] === 1 && !!SGOL.alive(k, E.NBR, 1, true).F[target] : k[target] !== 1;
  const mv = (g, c) => region.filter((p) => !g.k[p] && !E.banned(g.k, c, p));
  const win = (g, d) => { if (goal(g.k)) return true; if (d <= 0 || (black && g.k[target] !== 1)) return false;
    const kk = d + '|' + g.k.join('') + g.s.join(','); if (memo.has(kk)) return memo.get(kk);
    const me = mv(g, black ? 1 : 2), them = mv(g, black ? 2 : 1).concat([-1]); let res = false;
    for (const a of me) { if (them.every((b) => win(black ? step(g, a, b) : step(g, b, a), d - 1))) { res = true; break; } }
    memo.set(kk, res); return res; };
  return win;
}
function replyTo(st, m) { const w = st.white === undefined ? 'pass' : st.white; return typeof w === 'string' ? w : (w[m] || w['*'] || 'pass'); }
function rows(E, n, k) { const o = []; for (let y = n - 1; y >= 0; y--) { let s = ''; for (let x = 0; x < n; x++) s += '.BWq'[k[y * n + x]]; o.push(s); } return o.join(' '); }

const ids = new Set();
SGOT.forEach((L, li) => {
  const tag = 'lesson ' + (li + 1) + ' (' + L.id + ')';
  ok(!ids.has(L.id), tag + ': a unique id'); ids.add(L.id);
  ok(L.part === 'rules' || L.part === 'strategy', tag + ': its part');
  let cur = position(L.rows);
  L.steps.forEach((st, si) => {
    const where = tag + ' step ' + (si + 1);
    ['say', 'ok', 'hint'].forEach((f) => { if (st[f] !== undefined) ok(typeof st[f] === 'string' && st[f].length > 0 && !/placeholder/.test(st[f]), where + ': ' + f + ' is text'); });
    if (st.rows) { ok(st.rows.length === cur.n, where + ': the board keeps its size'); const nx = position(st.rows); nx.g.next = cur.g.next; cur = nx; }
    const { n, E, g } = cur;
    (st.ring || []).concat(st.dots || []).forEach((c) => ok(pt(n, c) >= 0 && pt(n, c) < n * n, where + ': ' + c + ' is a point'));
    (st.ring || []).forEach((c) => ok((st.play || []).includes(c) || st.tryBan === c, where + ': the ring at ' + c + ' marks where the step asks you to play'));
    if (st.tryBan) { ok(!!st.ok && !st.play, where + ': a tryBan step explains, and asks for nothing else'); ok(!g.k[pt(n, st.tryBan)] && E.banned(g.k, 1, pt(n, st.tryBan)), where + ': Black at ' + st.tryBan + ' is a suicide'); return; }
    if (!st.play) { ok(!st.white && !st.expect, where + ': a step to read'); return; }
    if (st.mate) ok(si === L.steps.length - 1, where + ': a checkmate ends the lesson: its step is the last');
    ok(!!st.ok && !!st.hint, where + ': ok and hint');
    let moves = st.play;
    if (moves[0] === '*') { moves = []; for (let i = 0; i < n * n; i++) if (!g.k[i] && !E.banned(g.k, 1, i) && !(st.not || []).includes(nm(n, i))) moves.push(nm(n, i)); }
    ok(moves.length > 0, where + ': some move is accepted');
    let next = null;
    moves.forEach((mc, mi) => {
      const m = pt(n, mc), r = pt(n, replyTo(st, mc));
      if (m >= 0) ok(!g.k[m] && !E.banned(g.k, 1, m), where + ': Black ' + mc + ' is legal');
      ok(r < 0 || !g.k[r], where + ': White ' + nm(n, r) + ' is on an empty point');
      const h = E.copyGame(g), rec = SRV.playTurn(E, h, m, r, PLACE, st.mate ? LEVEL : 0), got = rulesOf(rec);
      if (verbose && mi === 0) console.log(where + ': ' + mc + '/' + nm(n, r) + ' -> ' + (got.join(' ') || '-') + ' | ' + rows(E, n, h.k));
      if (!st.mate) ok(!h.ended, where + ': the game goes on');
      else ok(!!rec.mate && rec.mate.by === 1, where + ': Black checkmates (6.4)');
      const ex = st.expect || {};
      if (ex.rules) ok(JSON.stringify(got.slice().sort()) === JSON.stringify(ex.rules.slice().sort()), where + ' (' + mc + '/' + nm(n, r) + '): the rules ' + got.join(' ') + ', expected ' + ex.rules.join(' '));
      if (ex.k) Object.keys(ex.k).forEach((c) => ok('.BWq'[h.k[pt(n, c)]] === ex.k[c], where + ' (' + mc + '): ' + c + ' holds ' + ex.k[c] + ', not ' + '.BWq'[h.k[pt(n, c)]]));
      if (ex.claim) {
        const bad = [];
        for (let w = -1; w < n * n; w++) { if (w >= 0 && (g.k[w] || E.banned(g.k, 2, w))) continue; const h2 = E.copyGame(g), rec2 = SRV.playTurn(E, h2, m, w, PLACE, st.mate ? LEVEL : 0); if (!claimHolds(E, n, h2.k, ex.claim, rec2)) bad.push(nm(n, w)); }
        ok(!bad.length, where + ' (' + mc + '): "' + ex.claim + '" whatever White plays; it fails after White ' + bad.join(' '));
      }
      if (ex.forced && mi === 0) { const [x, d] = ex.forced.split(' '), R = ex.region.map((c) => pt(n, c)), h4 = E.copyGame(h); h4.ended = false;
        ok(forcer(E, R, pt(n, x), true)(h4, +d), where + ': from here Black forces the life of ' + x + ' within ' + d + ' turns, whatever White plays'); }
      if (ex.forcedAfter && mi === 0) { const [b, w, x, d] = ex.forcedAfter, R = ex.region.map((c) => pt(n, c)), h6 = E.copyGame(g); SRV.playTurn(E, h6, pt(n, b), pt(n, w), PLACE, 0); h6.ended = false;
        ok(forcer(E, R, pt(n, x), true)(h6, d), where + ': after ' + b + '/' + w + ' Black forces the life of ' + x + ' within ' + d + ' turns'); }
      if (ex.guess && mi === 0) { const [b, w, x, d] = ex.guess, R = ex.region.map((c) => pt(n, c)), h5 = E.copyGame(g); SRV.playTurn(E, h5, pt(n, b), pt(n, w), PLACE, 0); h5.ended = false;
        ok(!forcer(E, R, pt(n, x), true)(h5, d) && !forcer(E, R, pt(n, x), false)(h5, d), where + ': after ' + b + '/' + w + ' neither side forces ' + x + ' within ' + d + ' turns'); }
      if (ex.kill && mi === 0) { const [b, w, x, d] = ex.kill, R = ex.region.map((c) => pt(n, c)), h7 = E.copyGame(g); SRV.playTurn(E, h7, pt(n, b), pt(n, w), PLACE, 0); h7.ended = false;
        ok(forcer(E, R, pt(n, x), false)(h7, d) && !forcer(E, R, pt(n, x), false)(h7, d - 1), where + ': after ' + b + '/' + w + ' White forces the capture of ' + x + ' in ' + d + ' turns, not fewer'); }
      (ex.also || []).forEach(([b, w, at, v, l]) => { if (mi) return; const h3 = E.copyGame(g); SRV.playTurn(E, h3, pt(n, b), pt(n, w), PLACE, 0); ok('.BWq'[h3.k[pt(n, at)]] === v, where + ': had it been ' + b + '/' + w + ', ' + at + ' would hold ' + v);
        if (l !== undefined) ok(libs(E, h3.k, SGOL.chain(h3.k, E.NBR, pt(n, at))) === l, where + ': had it been ' + b + '/' + w + ', the group of ' + at + ' would have ' + l + ' liberties'); });
      if (mi === 0) { h.ended = false; h.streak = 0; h.passes = 0; next = h; }
    });
    cur = { n, E, g: next };
  });
});
console.log(failed ? failed + ' of ' + checked + ' checks failed' : 'all ' + checked + ' checks passed (' + SGOT.length + ' lessons)');
process.exit(failed ? 1 : 0);
