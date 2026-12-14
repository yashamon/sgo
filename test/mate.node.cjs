// Checkmate:   node test/mate.node.cjs [scale]
// The app's count is the engine's (engine/src/mate.rs, E.mateCheck: the page's bots, the game server's referee and the
// trainer all run it). src/mate.js (with life.js and stop.js), the JavaScript count it replaced, stays as the reference
// of these tests: 4. checks that the two agree on every position of random games.
// Sections 1 to 3 check that reference (src/mate.js, under the paper's rules, PLACE 4|16), not the app's count; 4 ties
// the two together there; 5 to 8 check the engine's count itself (5 and 6 at level 3, 7 at level 5, 7b at level 10).
// 1. Hand positions: the stop examples, a seki on the edge, a seki inside the attacker's area, a room the defender
//    lives in, a room too small for him.
// 2. Random positions (with and without q-stones): both players never checkmate at once; the attacker keeps every
//    stone of his alive set; the board after the count holds no stone of the defender's that an open region took.
// 3. Small boards without q-stones: in a closed region the defender cannot live, checked by search (the defender
//    moving alone, every position he reaches). (Open may err toward him: the fill need not be reachable.)
const fs = require('fs'), path = require('path');
const load = (f, name) => new Function(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8') + '\nreturn ' + name + ';')();
const SGOW = load('engine_wasm.js', 'SGOW'), SGOL = load('life.js', 'SGOL'), SGOP = load('puzzles.js', 'SGOP');
const SGOS = new Function('SGOL', fs.readFileSync(path.join(__dirname, '..', 'src', 'stop.js'), 'utf8') + '\nreturn SGOS;')(SGOL);
const SGOM = new Function('SGOL', 'SGOS', fs.readFileSync(path.join(__dirname, '..', 'src', 'mate.js'), 'utf8') + '\nreturn SGOM;')(SGOL, SGOS);
const ENG = SGOW.createSync(fs.readFileSync(path.join(__dirname, '..', 'src', 'wasm', 'engine.wasm'))), PLACE = 4 | 16;
let failed = 0;
const ok = (c, what) => { if (!c) { failed++; console.log('FAIL  ' + what); } };
function ofRows(rows) { // rows from the top down; the engine's point 0 is the lower left corner
  const n = rows.length, k = new Int8Array(n * n);
  rows.forEach((r, y) => { for (let x = 0; x < n; x++) k[(n - 1 - y) * n + x] = { '.': 0, B: 1, W: 2, q: 3 }[r[x]]; });
  return { n, k };
}
const game = (E, k) => ({ k: Int8Array.from(k), s: new Int16Array(E.N), next: 1, streak: 0, ended: false });
const areaOf = (E, k) => { const own = E.territory(k); let b = 0, w = 0; for (let i = 0; i < E.N; i++) { if (k[i] === 1 || own[i] === 1) b++; else if (k[i] === 2 || own[i] === 2) w++; } return b + ':' + w; };
const count = (k, c) => k.reduce((a, v) => a + (v === c ? 1 : 0), 0);
function mate(rows, c) { const { n, k } = ofRows(rows), E = ENG.SGO.make(n), r = SGOM.count(E, game(E, k), PLACE, c); r.area = areaOf(E, r.k); r.E = E; return r; }

// ---------- 1. hand positions ----------
const HAND = [
  // [name, rows, attacker, the area after the count (Black:White), checkmate]
  // the three positions of the stop draft: Black's alive corner; White's one-eyed corner; White's room on the edge
  ['corner, Black', ['.....', 'BB...', '.B...', 'BB...', '.B...'], 1, '8:17', false],
  ['one eye, Black', ['.WB..', 'WWB..', 'BBB..', 'BBBBB', '.B.B.'], 1, '25:0', true],
  ['the edge, Black', ['WWWWW', '.....', 'BBBBB', 'BBBBB', '.B.B.'], 1, '15:10', true],
  // the seki of the 7x7 check: both outer groups alive, the seki groups in the corner share A7 and B6
  ['seki on the edge, Black', ['B.WBBBB', 'B.WBB.B', 'BBWBBBB', 'WWBBBBB', '.WBBBBB', 'WWBBB.B', '.WBBBBB'], 1, '32:17', true],
  ['seki on the edge, White', ['B.WBBBB', 'B.WBB.B', 'BBWBBBB', 'WWBBBBB', '.WBBBBB', 'WWBBB.B', '.WBBBBB'], 2, '41:8', false],
  // Black alive around a 3x3 room (one interior point: no room for two eyes); inside, a black stone in the middle and a
  // white stone in the corner share two liberties: counted as a seki
  ['seki inside, Black', ['BBBBBBB', 'BW..BBB', 'B.B.BBB', 'B...BBB', 'BBBBBBB', 'B.B.B.B', 'BBBBBBB'], 1, '41:1', true],
  // a 5x3 room with a lone white stone: White, moving alone, lives in it; the room is his
  ['open room, Black', ['BBBBBBB', 'B.....B', 'B..W..B', 'B.....B', 'BBBBBBB', 'B.B.B.B', 'BBBBBBB'], 1, '34:15', true],
  // a 2x3 room: too small for two eyes; the white stone in it comes off
  ['small room, Black', ['BBBBBBB', 'BB...BB', 'BB.W.BB', 'BBBBBBB', 'BBBBBBB', 'B.B.B.B', 'BBBBBBB'], 1, '49:0', true]
];
for (const [name, rows, c, want, mates] of HAND) {
  const r = mate(rows, c);
  ok(r.area === want && (r.m > 0) === mates, 'hand, ' + name + ': ' + r.area + (r.m > 0 ? ' checkmate' : '') + ', expected ' + want + (mates ? ' checkmate' : ''));
}
{ const r = mate(HAND[5][1], 1); ok(r.kept.length === 1 && r.kept[0].why === 'seki', 'hand, seki inside: the white stone is kept as a seki'); }
// q-stones are the defender's to fill: here White, moving alone from the position below, gives up a group next to the
// q-stones (E1, a suicide), they turn black (4.4), he captures them and lives in the corner (B2 A4 C2 B4 E1 B2 C1 C2 B5;
// found by search). The count may not checkmate for Black (before q-stones were fillable it did, by 21)
{ const r = mate(['..qB.', '..q.B', 'WqBBB', 'q..BW', 'qqWW.'], 1); ok(!(r.m > 0), 'q-stones fillable: no checkmate by Black where White can still live, margin ' + r.m); }

// ---------- 2. random positions ----------
let seed = 4242; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
function sweep(n, games, turns) {
  const E = ENG.SGO.make(n); let mates = 0, slow = 0, how = {};
  for (let t = 0; t < games; t++) {
    const rng = new E.Rng(77 + t), g = E.newGame(), T = Math.round(turns * (0.5 + rnd()));
    for (let u = 0; u < T && !g.ended; u++) E.turn(g, E.randomMove(g.k, 1, rng), E.randomMove(g.k, 2, rng), PLACE);
    g.ended = false; g.streak = 0;
    const t0 = Date.now(), rb = SGOM.count(E, g, PLACE, 1), rw = SGOM.count(E, g, PLACE, 2); slow = Math.max(slow, Date.now() - t0);
    ok(!(rb.m > 0 && rw.m > 0), n + 'x' + n + ' game ' + t + ': both checkmate at once');
    if (rb.m > 0 || rw.m > 0) mates++;
    for (const r of [rb, rw]) {
      const F = SGOL.alive(g.k, E.NBR, r.by).F; let good = true;
      for (let i = 0; i < E.N; i++) if (g.k[i] === r.by && F[i] && r.k[i] !== r.by) good = false;
      ok(good, n + 'x' + n + ' game ' + t + ': the attacker ' + r.by + ' keeps his alive stones');
      r.regions.forEach((R) => { how[R.how] = (how[R.how] || 0) + 1; });
    }
    // every point the attacker counts in his own checkmate, he counts in the other's too
    const ownB = E.territory(rb.k), ownW = E.territory(rw.k); let sub = true;
    for (let i = 0; i < E.N; i++) { const inB = rb.k[i] === 1 || ownB[i] === 1, inW = rw.k[i] === 1 || ownW[i] === 1; if (inB && !inW) sub = false; }
    ok(sub, n + 'x' + n + ' game ' + t + ': Black counts more in his own checkmate than in White\'s');
  }
  console.log('random play ' + n + 'x' + n + ', about ' + turns + ' turns: ' + games + ' positions, ' + mates + ' checkmates; regions ' + JSON.stringify(how) + '; slowest pair ' + slow + ' ms');
}
const Q = +process.argv[2] || 1;
sweep(5, 300 * Q, 25); sweep(7, 200 * Q, 60); sweep(9, 200 * Q, 100); sweep(9, 100 * Q, 180); sweep(13, 40 * Q, 250); sweep(19, 20 * Q, 400);

// ---------- 3. small boards: closed means the defender cannot live, by search ----------
// the defender (White) moving alone from k: is there a position he reaches with a white stone alive inside region R
const CAP = 60000;
function canLive(E, k0, R) {
  const seen = new Set(), queue = [Int8Array.from(k0)]; let head = 0; seen.add(queue[0].join(''));
  while (head < queue.length) {
    const k = queue[head++], F = SGOL.alive(k, E.NBR, 2).F;
    if (R.some((p) => k[p] === 2 && F[p])) return true;
    for (const p of R) {
      if (k[p]) continue;
      const g = game(E, k); E.turn(g, -1, p, PLACE); const key = g.k.join('');
      if (!seen.has(key)) { seen.add(key); queue.push(g.k); }
    }
    if (seen.size > CAP) return null;
  }
  return false;
}
function small(n, games, pb, pw) {
  const E = ENG.SGO.make(n); let closed = 0, open = 0, liveOpen = 0, big = 0;
  for (let t = 0; t < games; t++) {
    const k = new Int8Array(E.N); for (let i = 0; i < E.N; i++) { const r = rnd(); k[i] = r < pb ? 1 : r < pb + pw ? 2 : 0; }
    const g = game(E, k); E.turn(g, -1, -1, PLACE); // (a pass: whatever has no liberty is settled)
    if (count(g.k, 3)) continue;
    const r = SGOM.count(E, g, PLACE, 1);
    for (const R of r.regions) {
      if (R.pts.length > 12 || R.how === 'budget') continue;
      const res = canLive(E, g.k, R.pts); if (res === null) { big++; continue; }
      if (R.how === 'closed') { closed++; ok(!res, n + 'x' + n + ' ' + Array.from(g.k).join('') + ': White lives in a closed region'); }
      else { open++; if (res) liveOpen++; }
    }
  }
  console.log('small ' + n + 'x' + n + ': ' + closed + ' closed regions, in none of which White lives moving alone (by search); ' + open + ' open ones, ' + liveOpen + ' of which he lives in moving alone' + (big ? ' (' + big + ' searches too large)' : ''));
}
small(5, 600 * Q, 0.55, 0.12); small(6, 300 * Q, 0.6, 0.1);
// 4. The engine's count (Rust) against this reference, after every turn of random games (with passes, and same-point
//    clashes for q-stones), under the rules' flags of the game's levels 1 to 3: the same winner, margin and board.
{
  let checks = 0, mates = 0, diffs = 0;
  for (const n of [5, 7, 9, 11, 13]) for (const place of [4 | 16 | 32, 4 | 16 | 32 | 64, 4 | 16 | 32 | 64 | 128]) {
    const E = ENG.SGO.make(n), rng = new E.Rng(n * 1000 + place);
    for (let gi = 0; gi < 20 * Q; gi++) {
      const g = { k: new Int8Array(E.N), s: new Int16Array(E.N), next: 1, streak: 0, ended: false, passes: 0 }, pr = (gi % 3) * 0.15;
      while (!g.ended) {
        const m0 = rng.unit() < pr ? -1 : E.randomMove(g.k, 1, rng), m1 = rng.unit() < pr ? -1 : (rng.unit() < 0.08 && m0 >= 0 ? m0 : E.randomMove(g.k, 2, rng));
        E.turn(g, m0, m1, place); if (g.ended) break;
        const a = SGOM.check(E, g, place), b = E.mateCheck(g, place); checks++;
        const same = (!a && !b) || (a && b && a.by === b.by && a.m === b.m && Array.from(a.k).join() === Array.from(b.k).join());
        if (!same && ++diffs <= 5) ok(false, n + 'x' + n + ' place ' + place + ' turn ' + g.next + ': the engine ' + JSON.stringify(b && [b.by, b.m]) + ', the reference ' + JSON.stringify(a && [a.by, a.m]) + ' on ' + Array.from(g.k).join(''));
        if (a) { mates++; break; }
      }
    }
  }
  ok(diffs === 0, diffs + ' positions where the engine and the reference differ');
  console.log('the engine\'s count against the reference: ' + checks + ' positions, ' + mates + ' checkmates, ' + diffs + ' differences');
}
// ---------- 5. a frozen zone (the rules of level 3: 244, and 256 the count's frozen zones; Lean release 1.8) ----------
// White has filled his whole area: his stones have no liberty and stand by the q-stones among them. As it stands Black
// has 41 points to 37. Without frozen zones the count gives the filled zone to White whole (not clean) and finds nothing;
// with them it counts the zone as it stands: Black by 4 (engine/src/mate.rs; Lean SgoFrozen of release 1.8). At level 4 (1012) this position is no checkmate.
{
  const E = ENG.SGO.make(9), g = E.newGame(), K = 'qXX.XXXX.OXXXX.X.XOXXX.XXXXOOqOXX.X.OOOOXXXXXOOOOOOOOOOOOOOOOXqOOOOOOXXOOOOOOXXXX';
  const S = '26 25 30 0 28 36 38 39 0 22 22 6 27 12 0 33 0 34 21 8 3 4 0 37 2 32 35 23 17 5 3 15 51 0 40 0 16 49 18 6 13 11 10 9 14 15 2 46 8 14 25 10 9 13 53 45 1 43 52 7 12 23 24 40 11 47 44 29 28 19 18 38 48 54 42 41 31 20 31 21 29'.split(' ').map(Number);
  for (let i = 0; i < 81; i++) { g.k[i] = { '.': 0, X: 1, O: 2, q: 3 }[K[i]]; g.s[i] = S[i]; }
  g.next = 57;
  ok(E.mateCheck(g, 244) === null, 'frozen zone: no checkmate without frozen zones');
  const r = E.mateCheck(g, 244 | 256);
  ok(r && r.by === 1 && r.m === 4, 'frozen zone: Black checkmates by 4 with frozen zones (got ' + (r ? r.by + ' ' + r.m : 'none') + ')');
}
// ---------- 6. a cluster (256 also takes clusters) ----------
// The q-stone E1 sits between Black's alive D1 and White's group E2 F1, which has a liberty at G2. White cannot turn it
// while Black passes: it counts for neither, not for White, and Black wins by 1 (engine/src/mate.rs; Lean SgoCluster).
{
  const E = ENG.SGO.make(9), g = E.newGame(), K = '010132222111122022110112222111011322221111222222111222221111212022211111220221010';
  const S = '0 35 0 32 33 48 20 43 40 23 19 3 14 25 8 0 12 41 47 36 0 27 31 2 7 34 35 17 18 22 0 13 29 30 1 47 21 15 21 1 7 26 29 6 38 17 31 14 15 46 5 10 23 26 11 16 2 12 48 24 9 4 27 0 3 4 5 9 20 11 10 28 36 28 0 24 19 25 0 34 0'.split(' ').map(Number);
  for (let i = 0; i < 81; i++) { g.k[i] = +K[i]; g.s[i] = S[i]; }
  g.next = 49;
  ok(E.mateCheck(g, 244) === null, 'cluster: no checkmate without frozen zones and clusters');
  const r = E.mateCheck(g, 244 | 256);
  ok(r && r.by === 1 && r.m === 1 && r.k[4] === 3, 'cluster: Black checkmates by 1, E1 still a q-stone (got ' + (r ? r.by + ' ' + r.m + ' ' + r.k[4] : 'none') + ')');
}

// ---------- 7. under the ban on suicide (level 5: 2004; Lean SgoScoreB.mate_safe_ban) ----------
// Random games on 5x5 and 6x6 at level 5. Where the engine's count says checkmate, the defender plays on alone (legal
// moves, random, a few runs), then his stones that the attacker alone, by legal moves, could capture come off (found by
// search over every position the attacker reaches): the attacker's area is then the larger. And both players are never
// checkmated at once; the attacker keeps every stone of his alive set by Benson's condition.
{
  const LV5 = 4 | 16 | 64 | 128 | 256 | 512 | 1024; let mates = 0, runs = 0, big = 0, positions = 0;
  // the attacker c alone from k, legal moves only: the defender's stones of `want` he captures somewhere (null: too large)
  function capturable(E, k0, c, want) {
    const lost = new Set(), seen = new Set([k0.join('')]), queue = [Int8Array.from(k0)]; let head = 0;
    while (head < queue.length) {
      const k = queue[head++];
      for (let p = 0; p < E.N; p++) {
        if (k[p] || E.banned(k, c, p)) continue;
        const g = { k: Int8Array.from(k), s: new Int16Array(E.N), next: 1, streak: 0, ended: false, passes: 0 };
        if (c === 1) E.turn(g, p, -1, LV5); else E.turn(g, -1, p, LV5);
        want.forEach((i) => { if (g.k[i] !== 3 - c) lost.add(i); });
        const key = g.k.join(''); if (!seen.has(key)) { seen.add(key); queue.push(g.k); }
      }
      if (seen.size > 20000) return null;
    }
    return lost;
  }
  for (const n of [5, 6]) {
    const E = ENG.SGO.make(n), rng = new E.Rng(5000 + n);
    for (let gi = 0; gi < 60 * Q; gi++) {
      const g = { k: new Int8Array(E.N), s: new Int16Array(E.N), next: 1, streak: 0, ended: false, passes: 0 };
      while (!g.ended) {
        const pick = (c) => { const m = E.randomMove(g.k, c, rng); return m >= 0 && E.banned(g.k, c, m) ? -1 : m; };
        const m0 = rng.unit() < 0.1 ? -1 : pick(1), m1 = rng.unit() < 0.1 ? -1 : (rng.unit() < 0.08 && m0 >= 0 && !E.banned(g.k, 2, m0) ? m0 : pick(2));
        E.turn(g, m0, m1, LV5); if (g.ended) break; positions++;
        const r = E.mateCheck(g, LV5); if (!r) continue;
        mates++; const c = r.by, d = 3 - c;
        const A = SGOL.alive(g.k, E.NBR, c, true).F;
        for (let i = 0; i < E.N; i++) if (A[i] && g.k[i] === c) ok(r.k[i] === c, n + 'x' + n + ': the count takes a stone of the attacker\'s alive set at ' + i);
        for (let run = 0; run < 4; run++) {
          const h = { k: Int8Array.from(g.k), s: Int16Array.from(g.s), next: g.next, streak: 0, ended: false, passes: 0 };
          const len = Math.floor(rng.unit() * 8);
          for (let u = 0; u < len; u++) { let m = E.randomMove(h.k, d, rng); if (m >= 0 && E.banned(h.k, d, m)) m = -1; if (d === 1) E.turn(h, m, -1, LV5); else E.turn(h, -1, m, LV5); h.ended = false; }
          const want = []; for (let i = 0; i < E.N; i++) if (h.k[i] === d) want.push(i);
          const lost = capturable(E, h.k, c, want); if (lost === null) { big++; continue; }
          const end = Int8Array.from(h.k); lost.forEach((i) => { end[i] = 0; });
          const [b, w] = areaOf(E, end).split(':').map(Number), mine = c === 1 ? b - w : w - b; runs++;
          ok(mine > 0, n + 'x' + n + ': a checkmate by ' + c + ' that the defender\'s run undoes: ' + Array.from(g.k).join('') + ' -> ' + Array.from(h.k).join('') + ' areas ' + b + ':' + w);
        }
        break;
      }
    }
  }
  console.log('under the ban: ' + positions + ' positions, ' + mates + ' checkmates, ' + runs + ' runs of the defender after them, the attacker\'s area the larger after each' + (big ? ' (' + big + ' searches too large)' : ''));
}

// ---------- 7b. at level 10, the game's rules now: frozen zones and clusters, and the two colors alike ----------
// Random games on 5x5 and 6x6 at level 10 (65492), with many conflicts. Where the count says checkmate only with its
// frozen zones and clusters (256), the defender plays on alone and then the attacker alone captures what he can, as in
// 7: the attacker's area is then the larger. In every position the count of the position with the colors swapped is
// the swapped one (no theorem says that both players are never checkmated at once: this is what checks it).
{
  const L10 = 4 | 16 | 64 | 128 | 256 | 512 | 1024 | 2048 | 4096 | 8192 | 16384 | 32768, NOF = L10 & ~256; let positions = 0, mates = 0, frozen = 0, runs = 0, big = 0, both = 0;
  const sw = (k) => Int8Array.from(k, (x) => (x === 1 ? 2 : x === 2 ? 1 : x));
  function capturable(E, k0, c, want) {
    const lost = new Set(), seen = new Set([k0.join('')]), queue = [Int8Array.from(k0)]; let head = 0;
    while (head < queue.length) {
      const k = queue[head++];
      for (let p = 0; p < E.N; p++) {
        if (k[p] || E.banned(k, c, p)) continue;
        const g = { k: Int8Array.from(k), s: new Int16Array(E.N), next: 1, streak: 0, ended: false, passes: 0 };
        if (c === 1) E.turn(g, p, -1, L10); else E.turn(g, -1, p, L10);
        want.forEach((i) => { if (g.k[i] !== 3 - c) lost.add(i); });
        const key = g.k.join(''); if (!seen.has(key)) { seen.add(key); queue.push(g.k); }
      }
      if (seen.size > 8000) return null;
    }
    return lost;
  }
  for (const n of [5, 6]) {
    const E = ENG.SGO.make(n), rng = new E.Rng(7100 + n);
    for (let gi = 0; gi < 40 * Q; gi++) {
      const g = { k: new Int8Array(E.N), s: new Int16Array(E.N), next: 1, streak: 0, ended: false, passes: 0 };
      for (let guard = 0; !g.ended && guard < 300; guard++) {
        const pick = (c) => { const m = E.randomMove(g.k, c, rng); return m >= 0 && E.banned(g.k, c, m) ? -1 : m; };
        const m0 = rng.unit() < 0.05 ? -1 : pick(1), m1 = rng.unit() < 0.05 ? -1 : (rng.unit() < 0.3 && m0 >= 0 && !E.banned(g.k, 2, m0) ? m0 : pick(2));
        E.turn(g, m0, m1, L10); if (g.ended) break; positions++; g.streak = 0; g.passes = 0;
        const r = E.mateCheck(g, L10), rs = E.mateCheck({ k: sw(g.k), s: Int16Array.from(g.s), next: g.next, streak: 0, ended: false, passes: 0 }, L10);
        if (r && r.by === 1 && rs && rs.by === 1) both++;
        ok((r ? 3 - r.by : 0) === (rs ? rs.by : 0) && (!r || r.m === rs.m), n + 'x' + n + ': the count of the position with the colors swapped is not the swapped count: ' + Array.from(g.k).join(''));
        if (!r) continue; mates++;
        const r0 = E.mateCheck(g, NOF); if (r0 && r0.by === r.by) continue;
        frozen++; const c = r.by, d = 3 - c;
        for (let run = 0; run < 3; run++) {
          const h = { k: Int8Array.from(g.k), s: Int16Array.from(g.s), next: g.next, streak: 0, ended: false, passes: 0 };
          const len = Math.floor(rng.unit() * 12);
          for (let u = 0; u < len; u++) { let m = E.randomMove(h.k, d, rng); if (m >= 0 && E.banned(h.k, d, m)) m = -1; if (d === 1) E.turn(h, m, -1, L10); else E.turn(h, -1, m, L10); h.ended = false; h.streak = 0; h.passes = 0; }
          const want = []; for (let i = 0; i < E.N; i++) if (h.k[i] === d) want.push(i);
          const lost = capturable(E, h.k, c, want); if (lost === null) { big++; continue; }
          const end = Int8Array.from(h.k); lost.forEach((i) => { end[i] = 0; });
          const mg = E.margin(end); runs++;
          ok((c === 1 ? mg : -mg) > 0, n + 'x' + n + ': a checkmate by frozen zones or clusters that the defender\'s run undoes: ' + Array.from(g.k).join('') + ' -> ' + Array.from(h.k).join(''));
        }
      }
    }
  }
  ok(both === 0, 'both players checkmated at once in ' + both + ' positions');
  ok(frozen > 20, 'checkmates by frozen zones or clusters seen at level 10: ' + frozen);
  console.log('level 10: ' + positions + ' positions, ' + mates + ' checkmates (' + frozen + ' by frozen zones or clusters; ' + runs + ' runs of the defender after them, the attacker\'s area the larger after each' + (big ? ', ' + big + ' searches too large' : '') + '); the colors swapped, the count swapped');
}

// 8. The record of a checkmate (src/server.js playTurn): the count's board gives the attacker's stones and the red stones
// of a zone that goes to the defender to him. They stand; the record lists them (given), apart from the defender's
// stones that come off (dead), so that the page can draw what the count counts.
{
  const SRV = new Function(fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8') + '\nreturn { playTurn: playTurn, placeOf: placeOf, SITE_RULES: SITE_RULES };')();
  const { n, k } = ofRows(['WB.BB', 'WBBB.', 'WBBBB', 'WWBWB', 'WBWWq']), E = ENG.SGO.make(n), g = E.newGame();
  for (let i = 0; i < E.N; i++) if (k[i]) { g.k[i] = k[i]; g.s[i] = 1; } g.next = 3;
  const rec = SRV.playTurn(E, g, -1, -1, SRV.placeOf('D', SRV.SITE_RULES), SRV.SITE_RULES), m = rec.mate;
  ok(m && m.by === 1 && m.margin === 3 && areaOf(E, m.k) === '14:11', 'a checkmate by Black, 14 : 11: ' + JSON.stringify(m && [m.by, m.margin, areaOf(E, m.k)]));
  ok(m && m.dead.length === 0 && JSON.stringify(m.given) === JSON.stringify([1, 4]), 'the black stone B1 and the red stone E1 stand and count for White; no stone comes off: ' + JSON.stringify(m && [m.dead, m.given]));
  console.log('the record of a checkmate: the stones given to the defender are listed');
}

console.log(failed ? failed + ' FAILED' : 'all passed');
process.exit(failed ? 1 : 0);
