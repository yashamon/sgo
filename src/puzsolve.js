// The forced puzzles (src/puzzles.js, kinds 'capture' and 'live'): the user is Black; White answers every move with
// its best answer (it defends its group, or attacks Black's). Both move at once, as in a game: a move solves only if it works whatever White plays on that
// turn, the same point included (a conflict: rule 2.2). The turns are the site's rules without checkmate (the ban on
// suicide, 1.5: neither side plays one; the decoherence, 5.1; the simplified captures, rule 4). Life is by Benson's
// condition (src/life.js with `benson`: life under the ban). The search is over the points of the puzzle (P.region; else every empty point).
//   moves(E, z, g, c): the points of the region color c may play (empty, and no suicide)
//   win(E, z, g, d): Black can force the goal within d turns from g
//   value(E, z, g, d): the fewest turns in which Black forces the goal (Infinity: not within d)
//   reply(E, z, g, m, left): White's best answer to Black's move m, with `left` turns left (this one included):
//     the answer after which Black needs the most turns, or cannot force the goal at all; of equal answers the one
//     that keeps the most white stones (no needless self-capture), then the earlier point of the region, a pass last
//   firsts(E, z, g, d): Black's first moves that force the goal within d turns
// z = SGOPS.setup(E, P): { k, targets, region } for a puzzle P; goal(z, k) says whether the goal is reached.
var SGOPS = (function () {
  'use strict';
  var PLACE = 4 | 16 | 64 | 512 | 1024 | 2048 | 4096 | 8192 | 16384 | 32768, COLS = 'ABCDEFGHJKLMNOPQRST'; // (512: the simplified captures; 1024: the ban on suicide; 2048: the single stage; 4096: the suicidal capture on groups of trappers; 8192: the plain capture leaving out the capturer's stone of this turn; 16384: red stones blocking only by the Ko clause; 32768: the capture at a conflict)
  function pt(n, c) { return (+c.slice(1) - 1) * n + COLS.indexOf(c[0]); }
  function setup(E, P, SGOL) {
    var n = P.rows.length, k = new Int8Array(n * n), at = {}, i;
    P.rows.forEach(function (r, y) { for (var x = 0; x < n; x++) k[(n - 1 - y) * n + x] = Math.max(0, '.BWq'.indexOf(r[x])); });
    (P.mark || []).forEach(function (c) { SGOL.chain(k, E.NBR, pt(n, c)).forEach(function (p) { at[p] = 1; }); });
    var region = P.region ? P.region.map(function (c) { return pt(n, c); }) : [];
    if (!P.region) for (i = 0; i < n * n; i++) if (!k[i]) region.push(i);
    return { P: P, n: n, k: k, targets: Object.keys(at).map(Number), region: region, L: SGOL };
  }
  function goal(z, k, NBR) {
    if (z.P.kind === 'capture') return z.targets.every(function (p) { return k[p] !== 2; });
    var F = z.L.alive(k, NBR, 1, true).F;
    return z.targets.every(function (p) { return k[p] === 1 && F[p]; });
  }
  function step(E, g, m, r) { var h = E.copyGame(g); h.ended = false; h.streak = 0; E.turn(h, m, r, PLACE); h.ended = false; h.streak = 0; return h; }
  function key(g) { return g.k.join('') + '|' + g.s.join(',') + '|' + g.next; }
  function empties(z, g) { return z.region.filter(function (p) { return !g.k[p]; }); }
  function moves(E, z, g, c) { return empties(z, g).filter(function (p) { return !E.banned(g.k, c, p); }); }
  function win(E, z, g, d, memo) {
    memo = memo || {};
    if (goal(z, g.k, E.NBR)) return true;
    if (d <= 0) return false;
    var kk = d + ':' + key(g); if (kk in memo) return memo[kk];
    var ms = moves(E, z, g, 1), rs = moves(E, z, g, 2).concat([-1]), res = false;
    for (var a = 0; a < ms.length && !res; a++) {
      var ok = true;
      for (var b = 0; b < rs.length && ok; b++) if (!win(E, z, step(E, g, ms[a], rs[b]), d - 1, memo)) ok = false;
      if (ok) res = true;
    }
    memo[kk] = res; return res;
  }
  function value(E, z, g, d, memo) { memo = memo || {}; for (var j = 0; j <= d; j++) if (win(E, z, g, j, memo)) return j; return Infinity; }
  function reply(E, z, g, m, left) {
    var memo = {}, rs = moves(E, z, g, 2).concat([-1]), best = -1, bestV = -1, bestW = -1;
    for (var b = 0; b < rs.length; b++) {
      var h = step(E, g, m, rs[b]), v = value(E, z, h, left - 1, memo), w = 0;
      for (var p = 0; p < h.k.length; p++) if (h.k[p] === 2) w++;
      if (v > bestV || (v === bestV && w > bestW)) { bestV = v; bestW = w; best = rs[b]; }
    }
    return best;
  }
  function firsts(E, z, g, d) {
    var memo = {}, out = [], ms = moves(E, z, g, 1), rs = moves(E, z, g, 2).concat([-1]);
    if (d <= 0) return out;
    ms.forEach(function (m) { if (rs.every(function (r) { return win(E, z, step(E, g, m, r), d - 1, memo); })) out.push(m); });
    return out;
  }
  return { PLACE: PLACE, pt: pt, setup: setup, goal: goal, step: step, moves: moves, win: win, value: value, reply: reply, firsts: firsts };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SGOPS;
