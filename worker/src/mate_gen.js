// Made by tools/build.py from src/life.js, stop.js and mate.js: do not edit.
// Life, as the Lean formalization of the paper defines it (SgoLife.Alive; the converse is SgoSolo.safe_iff_alive).
// A set of stones of one color (with q-stones) is alive when holes hold it up:
//   a hole is a region of the points outside the set, closed (every neighbor of its points is in the set or in the
//   hole), holding only empty points and stones of the other color, with at least one empty point;
//   every group of the set has two holes, each with all of its points next to the group;
//   a q-stone of the set has all its neighbors that are q-stones or stones of the color in the set, and is next to a
//   stone of the color in the set, or has two holes with all their points next to it.
// The theorems: the stones of an alive set are never captured while the other side moves alone (the owner passing),
// whatever the position. In a position without q-stones where every group has a liberty the converse holds: a stone
// outside every alive set is captured by the other side alone, and all such stones can be captured together.
//   SGOL.chain(k, NBR, i)   the group of the stone at i (the points of its kind joined to it)
//   SGOL.alive(k, NBR, c)   the largest alive set of color c: { F (1: in the set), H (the hole of a point, 0: none),
//                           holes (the number of holes) }
// k: the kinds of the points (0 empty, 1 black, 2 white, 3 q-stone); NBR: the neighbors of each point (the engine's).
var SGOL = (function () {
  'use strict';
  function chain(k, NBR, i) {
    var c = k[i], out = [i], seen = {}; seen[i] = 1;
    for (var u = 0; u < out.length; u++) { var nb = NBR[out[u]]; for (var j = 0; j < nb.length; j++) { var q = nb[j]; if (k[q] === c && !seen[q]) { seen[q] = 1; out.push(q); } } }
    return out;
  }
  // The largest alive set: start from every stone of the color and every q-stone, and take away what the definition
  // refuses, until nothing changes. A stone of an alive set is never taken away (its holes stay regions of the
  // points outside the larger set), and what is left is alive: so the result is the union of all alive sets.
  function alive(k, NBR, c) {
    var N = k.length, o = 3 - c, F = new Uint8Array(N), H = new Int32Array(N), i, j, u;
    var gid = new Int32Array(N), groups = []; // the groups of color c
    for (i = 0; i < N; i++) { gid[i] = -1; if (k[i] === c || k[i] === 3) F[i] = 1; }
    for (i = 0; i < N; i++) if (k[i] === c && gid[i] < 0) { var ch = chain(k, NBR, i); for (j = 0; j < ch.length; j++) gid[ch[j]] = groups.length; groups.push(ch); }
    var inF = new Uint8Array(groups.length); for (j = 0; j < groups.length; j++) inF[j] = 1;
    var nh = 0, changed = true;
    while (changed) {
      changed = false;
      // the regions of the points outside the set; a hole: empty points and stones of the other color only, one empty point at least
      for (i = 0; i < N; i++) H[i] = 0;
      nh = 0; var cnt = new Int32Array(groups.length), qcnt = new Int32Array(N);
      for (i = 0; i < N; i++) {
        if (F[i] || H[i]) continue;
        var reg = [i], lab = ++nh, ok = true, room = false; H[i] = lab;
        for (u = 0; u < reg.length; u++) {
          var p = reg[u]; if (k[p] === 0) room = true; else if (k[p] !== o) ok = false;
          var nb = NBR[p]; for (j = 0; j < nb.length; j++) { var q = nb[j]; if (!F[q] && !H[q]) { H[q] = lab; reg.push(q); } }
        }
        if (!ok || !room) { for (u = 0; u < reg.length; u++) H[reg[u]] = -1; nh--; continue; }
        // the groups next to every point of the hole, and the q-stones next to every point of it
        var gs = null, qs = null;
        for (u = 0; u < reg.length && (gs === null || gs.length || qs.length); u++) {
          var g1 = [], q1 = [], nb2 = NBR[reg[u]];
          for (j = 0; j < nb2.length; j++) { var r = nb2[j]; if (!F[r]) continue; if (k[r] === c) { if (g1.indexOf(gid[r]) < 0) g1.push(gid[r]); } else q1.push(r); }
          if (gs === null) { gs = g1; qs = q1; } else { gs = gs.filter(function (x) { return g1.indexOf(x) >= 0; }); qs = qs.filter(function (x) { return q1.indexOf(x) >= 0; }); }
        }
        for (j = 0; j < gs.length; j++) cnt[gs[j]]++;
        for (j = 0; j < qs.length; j++) qcnt[qs[j]]++;
      }
      for (i = 0; i < N; i++) if (H[i] < 0) H[i] = 0;
      for (j = 0; j < groups.length; j++) if (inF[j] && cnt[j] < 2) { inF[j] = 0; changed = true; for (u = 0; u < groups[j].length; u++) F[groups[j][u]] = 0; }
      for (i = 0; i < N; i++) {
        if (!F[i] || k[i] !== 3) continue;
        var nbq = NBR[i], closed = true, held = false;
        for (j = 0; j < nbq.length; j++) { var s = nbq[j]; if ((k[s] === 3 || k[s] === c) && !F[s]) closed = false; if (k[s] === c && F[s]) held = true; }
        if (!closed || !(held || qcnt[i] >= 2)) { F[i] = 0; changed = true; }
      }
    }
    return { F: F, H: H, holes: nh };
  }
  return { chain: chain, alive: alive };
})();
// The unilateral end of the game (a draft): the play-out of the side that did not stop, computed.
// A player stops: from then on he passes. The other side moves alone for as long as he likes; then every stone of his
// that the stopper, moving alone, could capture is removed as in a capture (rule 5.2 for the q-stones next to it),
// and the area is counted. The play-out is not played by the players: this file plays it, through the engine, so
// what it returns is a play-out the rules allow, move by move. It is the mover's best effort, not always his best:
//   1. capture. Every stone of the stopper outside his largest alive set (life.js) is attacked. In a position without
//      q-stones where every group has a liberty all of them are captured (the proof of SgoSolo.converse, made a
//      procedure): fill the liberties where a stone stands; where the last liberties are points the mover cannot
//      hold, move the empty point of such a region off the group (give the region up by a self-capture, fill it
//      again but for a point not next to the group); a group with one liberty left is captured. Elsewhere (q-stones,
//      groups standing without a liberty) an attack can fail: the group then stands.
//   2. extend. In every region left to him the mover builds what the definition of life accepts: two eyes where he
//      has no alive group yet, then every point next to his alive stones that adds to his count.
//   3. the stopper's turn, in thought: the same attack by the stopper says which stones of the mover are unsafe.
//   SGOS.stop(E, g, place, by) -> { moves: the mover's moves, in order; cut: how many of them are the capture phase;
//                                   after: the game after them; dead: the mover's unsafe stones;
//                                   k: the kinds after their removal; turned: the q-stones that took the stopper's color }
// E: the engine of the board's side (engine_wasm.js); g: the game at the stop; by: the color that stops.
var SGOS = (function () {
  'use strict';
  var L = SGOL; // life.js
  function count(k, c) { var n = 0; for (var i = 0; i < k.length; i++) if (k[i] === c) n++; return n; }
  function play(E, g, place, c, p) { E.turn(g, c === 1 ? p : -1, c === 1 ? -1 : p, place); g.ended = false; g.streak = 0; } // (the game's own endings do not apply to a play-out)
  function libs(k, NBR, ch) { var out = [], at = {}; for (var u = 0; u < ch.length; u++) { var nb = NBR[ch[u]]; for (var j = 0; j < nb.length; j++) if (!k[nb[j]] && !at[nb[j]]) { at[nb[j]] = 1; out.push(nb[j]); } } return out; }
  // One attack on the group ch of the other color, on a copy: the moves up to the first capture of any stone of that
  // color, or null when the attack gets nowhere.
  function attempt(E, g0, place, c, ch) {
    var o = 3 - c, NBR = E.NBR, g = E.copyGame(g0), moves = [], guard = 4 * E.N, x0 = ch[0], j, u;
    function tryMove(p) { var h = E.copyGame(g); play(E, h, place, c, p); return h; }
    while (guard-- > 0) {
      var k = g.k, no = count(k, o), nc = count(k, c), X = L.chain(k, NBR, x0), lb = libs(k, NBR, X), done = false, h;
      if (!lb.length) return null; // it stands without a liberty: a standoff
      for (j = 0; j < lb.length; j++) { h = tryMove(lb[j]); if (count(h.k, o) < no) { moves.push(lb[j]); return { moves: moves, g: h }; } } // a capture
      for (j = 0; j < lb.length && !done; j++) { h = tryMove(lb[j]); if (h.k[lb[j]] === c && count(h.k, c) === nc + 1 && count(h.k, o) === no) { g = h; moves.push(lb[j]); done = true; } } // a stone that stands
      if (done) continue;
      // every liberty is a point the mover cannot hold. Such a point y, with the mover's groups next to it, is a
      // region with one empty point. If a stone x of the region is not next to the group, the empty point moves to x.
      var inX = {}; for (u = 0; u < X.length; u++) inX[X[u]] = 1;
      for (j = 0; j < lb.length && !done; j++) {
        var y = lb[j], G = [y], inG = {}; inG[y] = 1;
        NBR[y].forEach(function (q) { if (k[q] === c && !inG[q]) L.chain(k, NBR, q).forEach(function (r) { if (!inG[r]) { inG[r] = 1; G.push(r); } }); });
        var far = G.filter(function (r) { return r !== y && !NBR[r].some(function (q) { return inX[q]; }); });
        if (!far.length) continue;
        h = tryMove(y); if (!G.every(function (r) { return h.k[r] === 0; }) || count(h.k, o) !== no) continue; // the region is not given up whole: no swap here
        var x = far[0], dist = {}, order = [x]; dist[x] = 0;
        for (u = 0; u < order.length; u++) NBR[order[u]].forEach(function (q) { if (inG[q] && dist[q] === undefined) { dist[q] = dist[order[u]] + 1; order.push(q); } });
        if (order.length !== G.length) continue;
        var seq = [y], fine = true, cap = null;
        for (u = order.length - 1; u >= 1 && fine; u--) { // the farthest points first: each stone placed has an empty point of the region next to it
          var p = order[u]; play(E, h, place, c, p); seq.push(p);
          if (count(h.k, o) < no) { cap = h; break; }
          if (h.k[p] !== c) fine = false;
        }
        if (cap) return { moves: moves.concat(seq), g: cap };
        if (!fine) continue;
        g = h; moves = moves.concat(seq); done = true;
      }
      if (!done) return null; // its liberties are holes of its own, or the capture is blocked
    }
    return null;
  }
  // color c moves alone and captures what it can of the other color (only the chains with a point in `mask`, when
  // given): g is played on; returns the moves
  function attack(E, g, place, c, mask) {
    var o = 3 - c, NBR = E.NBR, moves = [], guard = E.N + 4;
    while (guard-- > 0) {
      var k = g.k, F = L.alive(k, NBR, o).F, seen = new Uint8Array(E.N), targets = [], i;
      for (i = 0; i < E.N; i++) { if (k[i] !== o || seen[i]) continue; var ch = L.chain(k, NBR, i); ch.forEach(function (p) { seen[p] = 1; }); if (!F[i] && (!mask || mask[i])) targets.push({ ch: ch, n: libs(k, NBR, ch).length }); }
      targets.sort(function (a, b) { return a.n - b.n; });
      var hit = null;
      for (i = 0; i < targets.length && !hit; i++) hit = attempt(E, g, place, c, targets[i].ch);
      if (!hit) break;
      moves = moves.concat(hit.moves); g.k.set(hit.g.k); g.s.set(hit.g.s); g.next = hit.g.next;
    }
    return moves;
  }
  // the stones of color c that the other side, moving alone, captures (on a copy of g)
  function unsafe(E, g, place, c) {
    var h = E.copyGame(g), dead = []; attack(E, h, place, 3 - c);
    for (var i = 0; i < E.N; i++) if (g.k[i] === c && h.k[i] !== c) dead.push(i);
    return dead;
  }
  // what color c counts on k once its stones outside its alive set are taken off (the measure the extension climbs)
  function worth(E, k, c) {
    var F = L.alive(k, E.NBR, c).F, K = new Int8Array(k), o = 3 - c, i, alive = 0;
    for (i = 0; i < E.N; i++) if (K[i] === c) { if (F[i]) alive++; else K[i] = 0; }
    for (i = 0; i < E.N; i++) if (K[i] === 3 && E.NBR[i].some(function (q) { return k[q] === c && !F[q]; })) K[i] = o;
    var m = E.margin(K);
    return { v: c === 1 ? m : -m, alive: alive, F: F };
  }
  // color c builds in the regions left to it: the target kinds (stones added only), from the kinds k
  function target(E, k0, c) {
    var N = E.N, NBR = E.NBR, k = new Int8Array(k0), seen = new Uint8Array(N), i, u, j;
    var cur = worth(E, k, c);
    for (i = 0; i < N; i++) {
      if (seen[i] || (k[i] !== 0 && k[i] !== c)) continue;
      var G = [i]; seen[i] = 1;
      for (u = 0; u < G.length; u++) NBR[G[u]].forEach(function (q) { if (!seen[q] && (k[q] === 0 || k[q] === c)) { seen[q] = 1; G.push(q); } });
      var empt = G.filter(function (p) { return k[p] === 0; });
      if (empt.length < 2) continue;
      if (!G.some(function (p) { return k[p] === c && cur.F[p]; })) {
        // no alive group here yet: two eyes. An eye is an empty point with no stone of the other color next to it;
        // the pair that counts most is taken (the points inside the region first, and far from each other)
        var eyes = empt.filter(function (p) { return NBR[p].every(function (q) { return k[q] !== 3 - c; }); });
        eyes.sort(function (a, b) { return NBR[b].length - NBR[a].length; });
        var best = null, tries = 0, full = cur.v + 2 * N;
        for (u = 0; u < eyes.length && tries < 600 && !(best && best.v >= full); u++) for (j = eyes.length - 1; j > u && tries < 600; j--) {
          var a = eyes[u], b = eyes[j]; if (NBR[a].indexOf(b) >= 0) continue;
          tries++; var t = new Int8Array(k); empt.forEach(function (p) { if (p !== a && p !== b) t[p] = c; });
          var w = worth(E, t, c); if (!best || w.v > best.v) { best = { v: w.v, k: t, w: w }; if (G.every(function (p) { return t[p] !== c || w.F[p]; })) { full = w.v; break; } } // every stone of the region alive: no better pair
        }
        if (best && best.v > cur.v) { k = best.k; cur = best.w; }
      }
      // then every empty point where a stone is alive at once and adds to the count, until none is left
      for (var more = true; more;) {
        more = false;
        for (u = 0; u < G.length; u++) {
          var p = G[u]; if (k[p] !== 0 || !NBR[p].some(function (q) { return k[q] === c && cur.F[q]; })) continue;
          k[p] = c; var w2 = worth(E, k, c);
          if (w2.F[p] && w2.v > cur.v) { cur = w2; more = true; } else k[p] = 0;
        }
      }
    }
    return k;
  }
  // the moves that put the target's stones on the board, each one standing when it is placed; g is played on
  function build(E, g, place, c, t) {
    var NBR = E.NBR, moves = [], rest = [], i;
    for (i = 0; i < E.N; i++) if (t[i] === c && g.k[i] === 0) rest.push(i);
    while (rest.length) {
      rest.sort(function (a, b) { return NBR[b].filter(function (q) { return !g.k[q]; }).length - NBR[a].filter(function (q) { return !g.k[q]; }).length; });
      var placed = false, nc = count(g.k, c);
      for (i = 0; i < rest.length && !placed; i++) {
        var p = rest[i]; if (g.k[p]) { rest.splice(i, 1); placed = true; break; } // (taken meanwhile: a q-stone turned, a capture)
        var h = E.copyGame(g); play(E, h, place, c, p);
        if (h.k[p] === c && count(h.k, c) >= nc + 1) { g.k.set(h.k); g.s.set(h.s); g.next = h.next; moves.push(p); rest.splice(i, 1); placed = true; }
      }
      if (!placed) break; // the rest cannot be placed: left out
    }
    return moves;
  }
  function stop(E, g0, place, by) {
    var c = 3 - by, g = E.copyGame(g0); g.ended = false; g.streak = 0;
    var m1 = attack(E, g, place, c), m2 = build(E, g, place, c, target(E, g.k, c));
    var dead = unsafe(E, g, place, c), k = new Int8Array(g.k), turned = [], at = {};
    dead.forEach(function (p) { k[p] = 0; at[p] = 1; });
    for (var i = 0; i < E.N; i++) if (k[i] === 3 && E.NBR[i].some(function (q) { return at[q]; })) { k[i] = by; turned.push(i); }
    return { moves: m1.concat(m2), cut: m1.length, after: g, dead: dead, k: k, turned: turned };
  }
  return { stop: stop, attack: attack, unsafe: unsafe, target: target };
})();
// Checkmate (a draft): the end of the game by the board alone. After every turn the count below is made for each
// player as the attacker. When it wins for him, the game ends: checkmate. The count is harsh on the attacker and
// never robs the defender of what he could get if the attacker passed from now on (moving alone, the defender takes
// what he can; then every stone of his that the attacker could capture alone comes off). Both players can never
// checkmate at once: every point the attacker counts in his own checkmate he also counts in the other's.
//   1. The fortress: the stones of A, the attacker's largest alive set (life.js). The points outside them fall into
//      regions; a q-stone of A lies in a region (as in the Lean theorem SgoMate.noRobQ, which allows q-stones).
//   2. A region is open when the defender can fill it with his stones but for some interior points (all neighbors
//      in the region), the rest of the board as it is, so that a stone of his there is alive. Every point of the
//      region is his to fill, the q-stones too: moving alone he can turn a q-stone to the attacker's color by giving
//      up a group of his next to it (5.2), then capture it (a robbery found by search before this was so). The Lean
//      theorems SgoMate.noRob (no q-stones) and SgoMate.noRobQ (q-stones allowed), on a board of any size: a point
//      of an alive set the defender has after moving alone lies in an open region. Tried: two eye
//      points far apart; then every set of interior points, up to a budget; past the budget the region counts as open (which errs toward him). An open
//      region goes to the defender whole.
//   2b. A region that holds a q-stone, or a stone whose chain has no liberty, is open too ('unclean'): there a stone
//      can be safe without being alive. In a clean region play is plain Go, sealed off by the attacker's alive stones.
//   3. Any other region goes to the attacker. The defender's stones there come off, except a chain that shares an
//      empty liberty with a chain of the attacker there (a seki), and a chain that the attacker, moving alone,
//      cannot capture (a standoff). Q-stones next to the stones that come off take the attacker's color (5.2).
//   4. The area is counted as in 6.2. Checkmate needs a win: a draw is not enough.
//   SGOM.count(E, g, place, c) -> { m: the attacker's margin; k: the board after the count; regions: [{ pts, how }],
//                                   dead: the defender's stones that came off; kept: the defender's chains kept (seki,
//                                   standoff) }      how: 'pair' | 'search' | 'budget' | 'unclean' (open) | 'closed'
//   SGOM.check(E, g, place) -> null, or the count of the player who checkmates, with `by`
var SGOM = (function () {
  'use strict';
  var L = SGOL, S = SGOS; // life.js, stop.js
  var BUDGET = 12; // the most interior points searched in full (2^12 sets)
  function regionsOf(N, NBR, F) {
    var lab = new Int32Array(N).fill(-1), out = [], i, u;
    for (i = 0; i < N; i++) {
      if (F[i] || lab[i] >= 0) continue;
      var R = [i]; lab[i] = out.length;
      for (u = 0; u < R.length; u++) NBR[R[u]].forEach(function (q) { if (!F[q] && lab[q] < 0) { lab[q] = out.length; R.push(q); } });
      out.push(R);
    }
    return { R: out, lab: lab };
  }
  // the region is open: some fill (interior points Z empty, the rest of the region the defender's) has a stone of the
  // defender there in his largest alive set. Returns 'pair' | 'search' | 'budget', or null (closed)
  function open(k, NBR, R, inR, c, d) {
    var K0 = k.slice(), u, j, fill = [], cand = [];
    // every point of the region is his to fill, q-stones too: moving alone he can turn a q-stone (a group of his next
    // to it taken off, by his own suicide if need be, turns it to the attacker's color, 5.2) and then capture it
    for (u = 0; u < R.length; u++) { var x = R[u]; fill.push(x); if (NBR[x].every(function (r) { return inR[r]; })) cand.push(x); }
    function lives(Z) {
      var K = K0.slice(); for (var t = 0; t < fill.length; t++) K[fill[t]] = Z[fill[t]] ? 0 : d;
      var F = L.alive(K, NBR, d).F; for (var v = 0; v < fill.length; v++) if (!Z[fill[v]] && F[fill[v]]) return true;
      return false;
    }
    if (cand.length < 2) return null; // (an alive set needs two holes, each with an interior point)
    var tries = 0;
    for (u = 0; u < cand.length && tries < 64; u++) { // two eye points far apart
      var a = cand[u], dist = {}, order = [a]; dist[a] = 0;
      for (j = 0; j < order.length; j++) NBR[order[j]].forEach(function (r) { if (inR[r] && dist[r] === undefined) { dist[r] = dist[order[j]] + 1; order.push(r); } });
      var far = cand.filter(function (b) { return dist[b] > 1; }).sort(function (x1, x2) { return dist[x2] - dist[x1]; });
      for (j = 0; j < far.length && j < 4 && tries < 64; j++) { tries++; var Z2 = {}; Z2[a] = 1; Z2[far[j]] = 1; if (lives(Z2)) return 'pair'; }
    }
    if (cand.length > BUDGET) return 'budget'; // (errs toward the defender)
    for (var mask = 0; mask < (1 << cand.length); mask++) {
      var Z = {}, m = 0; for (j = 0; j < cand.length; j++) if (mask & (1 << j)) { Z[cand[j]] = 1; m++; }
      if (m >= 2 && lives(Z)) return 'search';
    }
    return null;
  }
  function count(E, g, place, c) {
    var N = E.N, NBR = E.NBR, k = g.k, d = 3 - c, F = L.alive(k, NBR, c).F, out = Int8Array.from(k);
    var Fs = new Uint8Array(N); for (var i0 = 0; i0 < N; i0++) Fs[i0] = F[i0] && k[i0] === c ? 1 : 0; // (the zones are cut by his alive stones: a q-stone of his alive set lies in a zone)
    var rg = regionsOf(N, NBR, Fs);
    var regions = [], closed = {}, anyClosed = false, u;
    rg.R.forEach(function (R, i) {
      var inR = {}; R.forEach(function (p) { inR[p] = 1; });
      // a zone that holds a q-stone, or a stone whose chain has no liberty, is open: the count does not judge it (there a
      // stone can be safe without being alive); in a clean zone play is plain Go (Lean SgoMateZ)
      var clean = R.every(function (p) { return k[p] !== 3 && (!k[p] || L.chain(k, NBR, p).some(function (x) { return NBR[x].some(function (y) { return !k[y]; }); })); });
      var how = clean ? open(k, NBR, R, inR, c, d) : 'unclean';
      if (how) { // the defender's, whole
        R.forEach(function (p) { out[p] = d; });
        regions.push({ pts: R, how: how });
      }
      else { regions.push({ pts: R, how: 'closed' }); if (R.some(function (p) { return k[p] === d; })) { closed[i] = 1; anyClosed = true; } }
    });
    var dead = [], kept = [];
    if (anyClosed) {
      // the attacker, moving alone, attacks the defender's chains in the closed regions; what he captures comes off
      var mask = new Uint8Array(N); for (u = 0; u < N; u++) if (closed[rg.lab[u]]) mask[u] = 1;
      var h = E.copyGame(g); h.ended = false; h.streak = 0; S.attack(E, h, place, c, mask);
      var seen = new Uint8Array(N);
      for (u = 0; u < N; u++) {
        if (!mask[u] || k[u] !== d || seen[u]) continue;
        var ch = L.chain(k, NBR, u), libs = {}, seki = false, standoff = false;
        ch.forEach(function (p) { seen[p] = 1; if (h.k[p] === d) standoff = true; NBR[p].forEach(function (q) { if (k[q] === 0) libs[q] = 1; }); });
        Object.keys(libs).forEach(function (l) { if (NBR[+l].some(function (q) { return k[q] === c && !F[q]; })) seki = true; });
        if (seki || standoff) { kept.push({ pts: ch, why: seki ? 'seki' : 'standoff' }); continue; }
        ch.forEach(function (p) { out[p] = 0; dead.push(p); });
      }
      var off = {}; dead.forEach(function (p) { off[p] = 1; });
      for (u = 0; u < N; u++) if (mask[u] && k[u] === 3 && NBR[u].some(function (q) { return off[q]; })) out[u] = c; // (5.2)
    }
    var m = E.margin(out); if (c === 2) m = -m;
    return { m: m, k: out, regions: regions, dead: dead, kept: kept, by: c };
  }
  function check(E, g, place) {
    for (var c = 1; c <= 2; c++) { var r = count(E, g, place, c); if (r.m > 0) return r; }
    return null;
  }
  return { count: count, check: check };
})();
export default SGOM;
