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
//   SGOL.alive(k, NBR, c, true)  the same by Benson's condition, life under the ban on suicide (rule 1.4; Lean
//                           SgoAliveB.AliveB, SgoAliveGB.aliveGB): only the EMPTY points of a hole must be next to the
//                           group (or q-stone), and each group of the other color in a hole has a liberty. Under the ban
//                           its stones are never captured by the other side alone, and in a position where every group
//                           has a liberty every other stone is (SgoBenson.ban_converse).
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
  function alive(k, NBR, c, benson) {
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
        if (ok && benson) for (u = 0; u < reg.length && ok; u++) if (k[reg[u]] === o) { // (Benson: the other color's groups in the hole keep a liberty)
          var oc = chain(k, NBR, reg[u]); if (!oc.some(function (p2) { return NBR[p2].some(function (q2) { return k[q2] === 0; }); })) ok = false; }
        if (!ok || !room) { for (u = 0; u < reg.length; u++) H[reg[u]] = -1; nh--; continue; }
        // the groups next to every point of the hole, and the q-stones next to every point of it
        var gs = null, qs = null;
        for (u = 0; u < reg.length && (gs === null || gs.length || qs.length); u++) {
          if (benson && k[reg[u]] !== 0) continue; // (Benson: the empty points only)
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
if (typeof module !== 'undefined' && module.exports) module.exports = SGOL;
