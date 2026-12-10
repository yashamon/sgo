// The unilateral end of the game (a draft): the play-out of the side that did not stop, computed.
// A player stops: from then on he passes. The other side moves alone for as long as he likes; then every stone of his
// that the stopper, moving alone, could capture is removed as in a capture (rule 5.3 for the q-stones next to it),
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
if (typeof module !== 'undefined' && module.exports) module.exports = SGOS;
