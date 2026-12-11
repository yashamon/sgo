// The life module (src/life.js) against the Lean examples and against a complete search:   node test/life.node.cjs
// 1. The examples of SgoLife.lean and SgoLifeEx.lean: the alive ones are alive, the refused ones are not.
// 2. Random positions: the set the module returns meets the definition, checked word for word (as aliveB of
//    SgoLife.lean does), for both colors, with and without q-stones. So its stones are safe (SgoLife.alive_white_run).
// 3. Random positions without q-stones where every group has a liberty, on 4x4 to 6x6: every black stone outside the
//    set is captured by White alone (Black passing), by moves of the engine found by search (SgoSolo.safe_iff_alive).
// 3b. Life under the ban on suicide (rule 1.4; `benson`: Benson's condition, Lean SgoAliveB/SgoAliveGB): the set meets its
//    definition word for word, and in positions without q-stones where every group has a liberty every black stone
//    outside it is captured by White alone under the ban (SgoBenson.ban_converse); its own stones never are (life).
// 4. The puzzles (src/puzzles.js; played under the ban, life by Benson's condition): the solution given solves it in the stated number of moves, no shorter one (a forced
//    puzzle: forced in that many turns against White's best defense, a single key move, the main line as stored)
//    exists (every sequence of fewer moves is tried), and the safe groups of a judge puzzle are the alive ones, the
//    others being captured by the other side alone.
const fs = require('fs'), path = require('path');
const load = (f, name) => new Function(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8') + '\nreturn ' + name + ';')();
const SGOW = load('engine_wasm.js', 'SGOW'), SGOL = load('life.js', 'SGOL'), SGOP = load('puzzles.js', 'SGOP');
const SGOPS = load('puzsolve.js', 'SGOPS');
const ENG = SGOW.createSync(fs.readFileSync(path.join(__dirname, '..', 'src', 'wasm', 'engine.wasm'))), PLACE = 4 | 16;
let failed = 0;
const ok = (c, what) => { if (!c) { failed++; console.log('FAIL  ' + what); } };
// rows from the top of the diagram down; the engine's point 0 is the lower left corner
function ofRows(rows) {
  const n = rows.length, k = new Int8Array(n * n);
  rows.forEach((r, y) => { for (let x = 0; x < n; x++) k[(n - 1 - y) * n + x] = { '.': 0, B: 1, W: 2, q: 3 }[r[x]]; });
  return { n, k };
}
function aliveStones(k, n, c) { const E = ENG.SGO.make(n), a = SGOL.alive(k, E.NBR, c); let s = 0; for (let i = 0; i < k.length; i++) if (a.F[i] && k[i] === c) s++; return s; }
const count = (k, c) => k.reduce((a, v) => a + (v === c ? 1 : 0), 0);

const EX = [
  ['crossB', ['.B.', 'BBB', '.B.'], true], ['crossQ', ['.B.', 'BqB', '.B.'], true],
  ['twoRooms', ['..BW.', 'BBBW.', '..BW.', 'BBBW.', 'WWWW.'], true], ['twoRoomsW', ['W.BW.', 'BBBW.', '..BW.', 'BBBW.', 'WWWW.'], true],
  ['twoHalves', ['.BW..', 'BBW..', 'qW...', 'BBW..', '.BW..'], false], ['bentThree', ['..BW.', '.BBW.', 'BBWW.', '.BW..', 'BBW..'], false],
  ['twoRings', ['.......', 'WWWWWWW', 'BBBWBBB', 'B.BqB.B', 'BBBWBBB', 'WWWWWWW', '.......'], false],
  ['plusAndEye', ['BBBBBBB', 'BB.BBBB', 'B...B.B', 'BB.BBBB', 'BBBBBBB', 'WWWWWWW', '.......'], false]
];
for (const [name, rows, yes] of EX) {
  const { n, k } = ofRows(rows), a = aliveStones(k, n, 1), b = count(k, 1);
  ok(yes ? a === b : a === 0, name + ': ' + a + ' of ' + b + ' black stones alive, expected ' + (yes ? 'all' : 'none'));
}
console.log('examples: ' + EX.length);

// the definition, word for word (as aliveB in SgoLife.lean checks it), on a set F with hole labels H of color c;
// with `benson`, Benson's condition (SgoAliveB.AliveB): only the empty points of a hole must touch the group or q-stone,
// and every group of the other color in a hole has a liberty
function certified(E, k, c, F, H, benson) {
  const N = E.N, o = 3 - c, NB = E.NBR, labs = new Set(); let good = true;
  const say = (cond) => { if (!cond) good = false; };
  for (let e = 0; e < N; e++) {
    if (F[e]) { say(k[e] === c || k[e] === 3); say(!H[e]); continue; }
    if (!H[e]) continue;
    labs.add(H[e]); say(k[e] === 0 || k[e] === o);
    NB[e].forEach((q) => say(F[q] || H[q] === H[e]));
  }
  const cells = (a) => [...Array(N).keys()].filter((e) => H[e] === a);
  for (const a of labs) say(cells(a).some((e) => k[e] === 0));
  for (let i = 0; i < N; i++) {
    if (!F[i]) continue;
    if (k[i] === c) {
      const ch = SGOL.chain(k, NB, i); ch.forEach((p) => say(F[p]));
      say([...labs].filter((a) => cells(a).every((e) => (benson && k[e] !== 0) || NB[e].some((p) => ch.indexOf(p) >= 0))).length >= 2);
    } else {
      NB[i].forEach((j) => { if (k[j] === 3 || k[j] === c) say(F[j]); });
      say(NB[i].some((j) => F[j] && k[j] === c) || [...labs].filter((a) => cells(a).every((e) => (benson && k[e] !== 0) || NB[e].indexOf(i) >= 0)).length >= 2);
    }
  }
  if (benson) for (let e = 0; e < N; e++) if (H[e] && k[e] === o) say(SGOL.chain(k, NB, e).some((p) => NB[p].some((q) => k[q] === 0)));
  return good;
}
// White alone (Black passing), by the engine, breadth first, until every stone of `want` was lost somewhere:
// true when all were; false when every position White can reach was visited first; null when the search grew too large
const CAP = 300000;
function capturesAll(E, k0, want, place = PLACE) {
  const N = E.N, seen = new Set(), queue = [Int8Array.from(k0)], lost = new Uint8Array(N); let left = want.length, head = 0;
  if (!left) return true;
  seen.add(queue[0].join(''));
  while (head < queue.length) {
    const k = queue[head++];
    for (let p = 0; p < N; p++) {
      if (k[p]) continue;
      const g = { k: Int8Array.from(k), s: new Int16Array(N), next: 1, streak: 0, ended: false };
      E.turn(g, -1, p, place);
      for (let u = 0; u < want.length; u++) { const i = want[u]; if (!lost[i] && g.k[i] !== 1) { lost[i] = 1; if (!--left) return true; } }
      const key = g.k.join(''); if (!seen.has(key)) { seen.add(key); queue.push(g.k); }
    }
    if (seen.size > CAP) return null;
  }
  return false;
}
let seed = 12345; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
function legal(E, k) { // every group has a liberty
  const seen = new Uint8Array(E.N);
  for (let i = 0; i < E.N; i++) { if (!k[i] || k[i] === 3 || seen[i]) continue; const ch = SGOL.chain(k, E.NBR, i); let lib = false; ch.forEach((p) => { seen[p] = 1; E.NBR[p].forEach((q) => { if (!k[q]) lib = true; }); }); if (!lib) return false; }
  return true;
}
function sweep(n, games, pb, pw, pq) {
  const E = ENG.SGO.make(n); let pos = 0, stones = 0, aliveS = 0, large = 0;
  for (let t = 0; t < games; t++) {
    const k = new Int8Array(E.N); for (let i = 0; i < E.N; i++) { const r = rnd(); k[i] = r < pb ? 1 : r < pb + pw ? 2 : r < pb + pw + pq ? 3 : 0; }
    if (!count(k, 1)) continue;
    for (const c of [1, 2]) { const a = SGOL.alive(k, E.NBR, c); ok(certified(E, k, c, a.F, a.H), n + 'x' + n + ' ' + Array.from(k).join('') + ': the set of color ' + c + ' fails the definition'); }
    if (pq || !legal(E, k)) { pos++; continue; } // with q-stones, or a group without a liberty: the definition only
    const a = SGOL.alive(k, E.NBR, 1), want = []; for (let i = 0; i < E.N; i++) if (k[i] === 1) { stones++; if (a.F[i]) aliveS++; else want.push(i); }
    const r = capturesAll(E, k, want); pos++;
    if (r === null) large++; else ok(r, n + 'x' + n + ' ' + Array.from(k).join('') + ': a black stone outside the alive set is never captured');
  }
  console.log(n + 'x' + n + (pq ? ' with q-stones' : '') + ': ' + pos + ' positions' + (pq ? ', the sets meet the definition' : ', ' + stones + ' black stones, ' + aliveS + ' alive; every other one is captured by White alone' + (large ? ' (' + large + ' searches too large, left open)' : '')));
}
const Q = +process.argv[2] || 1;
sweep(4, 4000 * Q, 0.45, 0.25, 0); sweep(4, 3000 * Q, 0.6, 0.2, 0); sweep(5, 3000 * Q, 0.5, 0.25, 0); sweep(6, 1500 * Q, 0.5, 0.28, 0);
sweep(5, 3000 * Q, 0.45, 0.2, 0.08); sweep(9, 400 * Q, 0.45, 0.2, 0.05);
// 3b. under the ban
const BAN = 4 | 16 | 1024;
function sweepB(n, games, pb, pw, pq) {
  const E = ENG.SGO.make(n); let pos = 0, stones = 0, aliveS = 0, large = 0, more = 0;
  for (let t = 0; t < games; t++) {
    const k = new Int8Array(E.N); for (let i = 0; i < E.N; i++) { const r = rnd(); k[i] = r < pb ? 1 : r < pb + pw ? 2 : r < pb + pw + pq ? 3 : 0; }
    if (!count(k, 1)) continue;
    for (const c of [1, 2]) { const a = SGOL.alive(k, E.NBR, c, true); ok(certified(E, k, c, a.F, a.H, true), n + 'x' + n + ' ' + Array.from(k).join('') + ': the Benson set of color ' + c + ' fails the definition'); }
    if (pq || !legal(E, k)) { pos++; continue; }
    const a = SGOL.alive(k, E.NBR, 1, true), th = SGOL.alive(k, E.NBR, 1), want = [];
    for (let i = 0; i < E.N; i++) if (k[i] === 1) { stones++; if (a.F[i]) aliveS++; else want.push(i); if (a.F[i] && !th.F[i]) more++; ok(!th.F[i] || a.F[i], n + 'x' + n + ' ' + Array.from(k).join('') + ': a stone alive by the thin condition is alive by Benson\'s'); }
    const r = capturesAll(E, k, want, BAN); pos++;
    if (r === null) large++; else ok(r, n + 'x' + n + ' ' + Array.from(k).join('') + ': under the ban, a black stone outside the Benson set is never captured');
  }
  console.log(n + 'x' + n + (pq ? ' with q-stones' : '') + ' under the ban: ' + pos + ' positions' + (pq ? ', the sets meet the definition' : ', ' + stones + ' black stones, ' + aliveS + ' alive by Benson (' + more + ' of them not by the thin condition); every other one is captured by White alone' + (large ? ' (' + large + ' searches too large, left open)' : '')));
}
sweepB(4, 3000 * Q, 0.45, 0.25, 0); sweepB(5, 2000 * Q, 0.5, 0.25, 0); sweepB(6, 1000 * Q, 0.5, 0.28, 0); sweepB(5, 2000 * Q, 0.45, 0.2, 0.08);

// ---------- the puzzles (played under the site's rules: the ban on suicide of 1.4 and the decoherence of 5.1; life by Benson's condition) ----------
const SITE = SGOPS.PLACE;
const COLS = 'ABCDEFGHJKLMNOPQRST', pt = (n, c) => (+c.slice(1) - 1) * n + COLS.indexOf(c[0]);
// color c moves alone from k0 (the other passes); the least number of moves, up to max, after which goal(k) holds; -1: none
function least(E, k0, c, goal, max) {
  if (goal(k0)) return 0;
  let frontier = [Int8Array.from(k0)]; const seen = new Set([frontier[0].join('')]);
  for (let d = 1; d <= max; d++) {
    const next = [];
    for (const k of frontier) for (let p = 0; p < E.N; p++) {
      if (k[p]) continue;
      const g = { k: Int8Array.from(k), s: new Int16Array(E.N), next: 1, streak: 0, ended: false };
      E.turn(g, c === 1 ? p : -1, c === 1 ? -1 : p, SITE);
      if (goal(g.k)) return d;
      const key = g.k.join(''); if (!seen.has(key)) { seen.add(key); next.push(g.k); }
    }
    frontier = next;
  }
  return -1;
}
const swap = (k) => Int8Array.from(k, (v) => (v === 1 ? 2 : v === 2 ? 1 : v));
for (const P of SGOP) {
  const { n, k } = ofRows(P.rows), E = ENG.SGO.make(n), name = 'puzzle ' + P.id + ': ';
  ok(P.rows.every((r) => r.length === n) && [5, 7, 9].indexOf(n) >= 0, name + 'a square board of side 5, 7 or 9');
  if (P.kind === 'judge') {
    const safe = new Uint8Array(E.N); P.safe.forEach((c) => SGOL.chain(k, E.NBR, pt(n, c)).forEach((p) => { safe[p] = 1; }));
    for (const c of [1, 2]) {
      const a = SGOL.alive(k, E.NBR, c, true), rest = [];
      for (let i = 0; i < E.N; i++) if (k[i] === c) { ok(!!a.F[i] === !!safe[i], name + 'the stone at ' + i + ' is ' + (a.F[i] ? 'alive' : 'not alive')); if (!a.F[i]) rest.push(i); }
      // the stones outside the alive set: captured by the other side alone (the search plays White, so Black's turn is the swapped board)
      const r = capturesAll(E, c === 1 ? k : swap(k), rest, SITE);
      ok(r === true, name + 'every stone of color ' + c + ' outside the alive set is captured by the other side alone');
    }
    continue;
  }
  if (P.forced) { // White defends: the goal is forced in exactly `moves` turns, the key move is the only one, and the
    // main line is the one White's best defense gives
    const z = SGOPS.setup(E, P, SGOL), g0 = E.newGame(); g0.k.set(z.k);
    ok(SGOPS.value(E, z, g0, P.moves) === P.moves, name + 'forced in ' + P.moves + ' turns, not fewer');
    const f = SGOPS.firsts(E, z, g0, P.moves);
    ok(f.length === 1 && f[0] === pt(n, P.sol[0]), name + 'the key move ' + P.sol[0] + ' is the only one');
    let g = g0;
    P.line.forEach(([b, w], j) => { const r = SGOPS.reply(E, z, g, pt(n, b), P.moves - j);
      ok(r === (w === 'pass' ? -1 : pt(n, w)), name + 'turn ' + (j + 1) + ': White answers ' + b + ' with ' + w); g = SGOPS.step(E, g, pt(n, b), r); });
    ok(SGOPS.goal(z, g.k, E.NBR), name + 'the main line reaches the goal');
    continue;
  }
  const marks = new Uint8Array(E.N); (P.mark || []).forEach((c) => SGOL.chain(k, E.NBR, pt(n, c)).forEach((p) => { marks[p] = 1; }));
  const goal = P.kind === 'capture' ? (kk) => { for (let i = 0; i < E.N; i++) if (marks[i] && kk[i] === 2) return false; return true; }
    : (kk) => { const a = SGOL.alive(kk, E.NBR, 1, true); let any = false; for (let i = 0; i < E.N; i++) { if (marks[i] && !a.F[i]) return false; if (kk[i] === 1 && a.F[i]) any = true; } return P.mark.length ? true : any; };
  ok((P.mark || []).every((c) => k[pt(n, c)] === (P.kind === 'capture' ? 2 : 1)), name + 'the marks are on ' + (P.kind === 'capture' ? 'white' : 'black') + ' stones');
  const g = { k: Int8Array.from(k), s: new Int16Array(E.N), next: 1, streak: 0, ended: false }; let early = false;
  let banned = false;
  P.sol.forEach((c, j) => { if (E.banned(g.k, 1, pt(n, c))) banned = true; E.turn(g, pt(n, c), -1, SITE); g.ended = false; g.streak = 0; if (j < P.sol.length - 1 && goal(g.k)) early = true; });
  ok(P.sol.length === P.moves && goal(g.k) && !early && !banned, name + 'its solution solves it in ' + P.moves + ' moves, none of them a suicide');
  ok(least(E, k, 1, goal, P.moves - 1) === -1, name + 'no solution in fewer than ' + P.moves + ' moves');
}
// 5. The sheet of alive sets that Lean checks (sgolean TestAlive.lean: SgoAliveG.aliveG, proved the largest alive set):
//    the module returns the same set of each color on every position.
{ let k = 0;
  fs.readFileSync(path.join(__dirname, '..', 'engine', 'tests', 'data', 'alive_sheet.txt'), 'utf8').split('\n').forEach((l) => {
    if (!l || l[0] === '#') return;
    const [n, ks, wb, ww] = l.split('\t'), E = ENG.SGO.make(+n), kk = Int8Array.from(ks, (ch) => '.bwr'.indexOf(ch));
    [[1, wb], [2, ww]].forEach(([c, want]) => { const a = SGOL.alive(kk, E.NBR, c); ok(Array.from(a.F, (x) => (x ? '1' : '0')).join('') === want, ks + ': the alive set of color ' + c + ' differs from Lean\'s'); });
    k++; });
  ok(k === 222, 'the alive sheet has 222 positions'); console.log('alive sets checked against the Lean sheet: ' + k); }
console.log('puzzles: ' + SGOP.length);
console.log(failed ? failed + ' FAILED' : 'all passed');
process.exit(failed ? 1 : 0);
