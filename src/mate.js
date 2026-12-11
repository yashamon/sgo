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
//      up a group of his next to it (4.5), then capture it (a robbery found by search before this was so). The Lean
//      theorems SgoMate.noRob (no q-stones) and SgoMate.noRobQ (q-stones allowed), on a board of any size: a point
//      of an alive set the defender has after moving alone lies in an open region. Tried: two eye
//      points far apart; then every set of interior points, up to a budget; past the budget the region counts as open (which errs toward him). An open
//      region goes to the defender whole.
//   2b. A region that holds a q-stone, or a stone whose chain has no liberty, is open too ('unclean'): there a stone
//      can be safe without being alive. In a clean region play is plain Go, sealed off by the attacker's alive stones.
//   3. Any other region goes to the attacker. The defender's stones there come off, except a chain that shares an
//      empty liberty with a chain of the attacker there (a seki), and a chain that the attacker, moving alone,
//      cannot capture (a standoff). Q-stones next to the stones that come off take the attacker's color (4.5).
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
    // to it taken off, by his own suicide if need be, turns it to the attacker's color, 4.5) and then capture it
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
      for (u = 0; u < N; u++) if (mask[u] && k[u] === 3 && NBR[u].some(function (q) { return off[q]; })) out[u] = c; // (4.5)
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
if (typeof module !== 'undefined' && module.exports) module.exports = SGOM;
