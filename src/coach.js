// The coach of assisted mode, in its own worker: it never proposes a move during play.  For a move the player is
// considering it reports the winning chance against the best move's (without naming it), the opponent's likely moves
// this turn, and what the rules would do to each pair.  After a game it reviews every turn.  Its net (g60 of the 9×9 line, g60-9n, on 9x9) runs here
// in WebAssembly, or on the page's GPU ('geval' messages, as the game server's).
// The end-game judgment by the net: the position is played on to its end by the net with search, as its agents play
// (a larger Search is this net with more search). Neither side passes while it has a move of the count (countMoves: the playout
// policy's moves, never into a player's own single eye), so dead stones do get taken. A side's move is the most visited of those moves; where
// the search visited none of them (the net would pass), the one its policy rates highest; after a turn that changed
// nothing the moves are drawn by the visits, so that the two sides do not meet on one point for ever.
// Returns the final owner of each point (Black +1, White -1, nobody 0), in the form of the engine's ownership().
//   net.search(g, sims) -> Promise of { polB, polW } (visit shares over the points and the pass), or null when stopped
//   net.logits(g) -> Promise of the policy logits (Black's N + 1, then White's)
//   opt: sims (a turn, at the start), ms (when given, the simulations follow this device: about ms a turn, between
//   min and max), progress(turns played), draw (one move in four is drawn by the visits: a second playout differs)
// The moves of the count's playouts. The playout policy lets a player fill its own single eye where the stone
// connects a chain in atari there to a chain with another liberty. A count credits no group with one eye: one eye
// is no life (two are: the genus two condition), so in these playouts no player plays a point whose neighbors are
// all its own stones.
function countMoves(S, k, c) {
  return S.policyMoves(k, c).filter(function (p) { var nb = S.NBR[p]; for (var i = 0; i < nb.length; i++) if (k[nb[i]] !== c) return true; return false; });
}
// A playout's horizon: the game has no turn cap (S.CAP is the trainer's), so the playouts stop there, or as many turns
// again past it (as the engine's own, play.rs)
function horizon(S, g0) { return g0.next <= S.CAP ? S.CAP : g0.next + S.CAP; }
async function netJudge(S, net, g0, place, rng, opt) {
  var N = S.N, NA = N + 1, h = S.copyGame(g0), sims = opt.sims || 32, turns = 0, lim = horizon(S, g0);
  h.ended = h.next > lim; h.streak = 0; h.passes = 0;
  while (!h.ended && h.next <= lim) {
    var cand = [countMoves(S, h.k, S.B), countMoves(S, h.k, S.W)], mv = [-1, -1];
    if (cand[0].length || cand[1].length) {
      var t0 = Date.now(), r = await net.search(h, sims), lg = null, ci;
      if (!r) return null;
      for (ci = 0; ci < 2; ci++) {
        var c = cand[ci], pol = ci ? r.polW : r.polB, best = -1, tot = 0, j;
        if (!c.length) continue;
        for (j = 0; j < c.length; j++) { tot += pol[c[j]]; if (best < 0 || pol[c[j]] > pol[best]) best = c[j]; }
        if (!(tot > 0)) { // no visit on a move: the policy's choice
          if (!lg) lg = await net.logits(h);
          for (best = c[0], j = 1; j < c.length; j++) if (lg[ci * NA + c[j]] > lg[ci * NA + best]) best = c[j];
        } else if (h.streak > 0 || (opt.draw && rng.below(4) === 0)) { var u = rng.unit() * tot; for (j = 0; j < c.length; j++) { u -= pol[c[j]]; if (u < 0) { best = c[j]; break; } } }
        mv[ci] = best;
      }
      if (opt.ms) sims = Math.max(opt.min || 16, Math.min(opt.max || 160, Math.round(opt.ms / Math.max((Date.now() - t0) / sims, 0.05))));
    }
    S.turn(h, mv[0], mv[1], place); turns++;
    if (opt.progress) opt.progress(turns);
  }
  var t = S.territory(h.k), own = new Float32Array(N);
  for (var p = 0; p < N; p++) { var k = h.k[p]; own[p] = k === S.B || t[p] === S.B ? 1 : k === S.W || t[p] === S.W ? -1 : 0; }
  return own;
}
// The same judgment by the net's policy alone, without search: n playouts at once. Each side plays the playout move
// its policy rates highest (in all but the first playout, one time in six the second highest); after a turn that
// changed nothing the moves are drawn by the policy. Returns the mean final owner of each point.
// evaluate(x, k) -> Promise of { logits, value } for k positions.
async function policyJudge(S, ZS, evaluate, g0, place, rng, n) {
  var N = S.N, NA = N + 1, F = ZS.NF * N, games = [], own = new Float32Array(N), j, lim = horizon(S, g0);
  for (j = 0; j < n; j++) { var h0 = S.copyGame(g0); h0.ended = h0.next > lim; h0.streak = 0; h0.passes = 0; games.push(h0); }
  for (;;) {
    var live = games.filter(function (h) { return !h.ended && h.next <= lim; }); if (!live.length) break;
    var xs = new Float32Array(live.length * F); live.forEach(function (h, i) { ZS.features(S, h, xs, i * F); });
    var ev = await evaluate(xs, live.length);
    live.forEach(function (h, i) {
      var first = h === games[0], stuck = h.streak > 0, mv = [S.B, S.W].map(function (c, ci) {
        var cand = countMoves(S, h.k, c); if (!cand.length) return -1;
        var base = i * 2 * NA + ci * NA, best = -1, second = -1;
        cand.forEach(function (a) { var l = ev.logits[base + a];
          if (best < 0 || l > ev.logits[base + best]) { second = best; best = a; } else if (second < 0 || l > ev.logits[base + second]) second = a; });
        if (stuck) { var mx = ev.logits[base + best], w = cand.map(function (a) { return Math.exp(ev.logits[base + a] - mx); }), tot = 0, u, q;
          w.forEach(function (x) { tot += x; }); u = rng.unit() * tot; for (q = 0; q < cand.length; q++) { u -= w[q]; if (u < 0) return cand[q]; } return best; }
        return !first && second >= 0 && rng.below(6) === 0 ? second : best; });
      S.turn(h, mv[0], mv[1], place);
    });
  }
  games.forEach(function (h) { var t = S.territory(h.k); for (var p = 0; p < N; p++) { var k = h.k[p]; own[p] += k === S.B || t[p] === S.B ? 1 : k === S.W || t[p] === S.W ? -1 : 0; } });
  for (j = 0; j < N; j++) own[j] /= n;
  return own;
}
function makeCoach(post) {
  // the engine and the sizes of the board side of the net loaded ('load' names the side: 9 when it does not)
  var ROOT = SGO, S = SGO, N = 81, F = 22 * 81, NA2 = 164;
  function setSide(side) { S = ROOT.make(side); N = S.N; F = ZS.NF * N; NA2 = 2 * (N + 1); }
  var Z = { wasm: null, net: null, name: null, side: 9, ready: null, gpu: false, seq: 0, wait: {} };
  function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
  function evaluate(x, k) {
    // positions of another board side than the net's now: a net for another side was loaded while this search ran
    // (the coach holds one net): the request fails, and the page asks again
    if (x.length !== k * F) return Promise.reject(new Error('The coach changed its net: asked again.'));
    if (Z.gpu) return new Promise(function (res, rej) { var id = ++Z.seq; Z.wait[id] = function (m) { if (m.err) rej(new Error(m.err)); else res(m); };
      post({ type: 'geval', seq: id, name: Z.name, side: Z.side, x: x.slice(0, k * F), nb: k }); });
    var L = new Float32Array(k * NA2), V = new Float32Array(k);
    for (var s = 0; s < k; s += 16) { var nb = Math.min(16, k - s), r = Z.net.run(x.subarray(s * F, (s + nb) * F), nb); L.set(r.logits, s * NA2); V.set(r.value, s); }
    return Promise.resolve({ logits: L, value: V });
  }
  // the position after `upto` turns; resumes: the turn counts after which play went on (a count resumed, or a sandbox
  // where both passed), where the game the engine ended goes on
  function stateAt(history, upto, place, resumes) {
    var g = S.newGame(), rs = resumes || [];
    for (var i = 0; i < upto && !g.ended; i++) { S.turn(g, history[i][0], history[i][1], place); if (rs.indexOf(i + 1) >= 0) { g.ended = false; g.streak = 0; g.passes = 0; } }
    return g;
  }
  async function search(g, sims, place, rng, force) {
    var s = new ZS.Search(S, place, rng), t0 = Date.now();
    if (force) { s.forceC = force.c; s.forceA = force.a < 0 ? N : force.a; }
    return s.run(g, sims, function (x, k) {
      var p = evaluate(x, k);
      if (Date.now() - t0 > 40) { t0 = Date.now(); return p.then(function (v) { return tick().then(function () { return v; }); }); }
      return p;
    }, 8);
  }
  // per root action of player c: the move (-1 = pass), visits, mean value from c's side
  function stats(r, c) {
    var nd = r.root, out = [], Nv = c ? nd.N1 : nd.N0, W = c ? nd.W1 : nd.W0;
    for (var i = 0; i < nd.L; i++) out.push({ a: nd.legal[i] === N ? -1 : nd.legal[i], n: Nv[i], q: Nv[i] ? W[i] / Nv[i] : null });
    return out;
  }
  function byA(list, a) { for (var i = 0; i < list.length; i++) if (list[i].a === a) return list[i]; return null; }
  function bestOf(list) { var b = list[0]; list.forEach(function (x) { if (x.n > b.n) b = x; }); return b; }
  // the value of move a for player c: from the first search when it was visited enough, else from a search with a fixed
  async function moveValue(g, r, c, a, sims, place, rng) {
    var e = byA(stats(r, c), a);
    if (e && e.n >= 8) return e.q;
    var r2 = await search(g, Math.max(48, sims >> 1), place, rng, { c: c, a: a });
    var e2 = byA(stats(r2, c), a); return e2 && e2.n ? e2.q : null;
  }
  async function advise(msg) {
    var place = msg.place, c = msg.color === S.B ? 0 : 1, rng = new S.Rng(msg.seed >>> 0);
    var g = stateAt(msg.history, msg.history.length, place, msg.resumes), sims = msg.sims;
    var r = await search(g, sims, place, rng), mine = stats(r, c), best = bestOf(mine);
    var qMove = msg.move === best.a ? best.q : await moveValue(g, r, c, msg.move, sims, place, rng);
    // the opponent's likely moves (its visit shares), and each pair played out by the rules
    var theirs = stats(r, 1 - c).filter(function (x) { return x.n > 0; }).sort(function (x, y) { return y.n - x.n; }), tot = 0;
    theirs.forEach(function (x) { tot += x.n; });
    var top = theirs.slice(0, 3), xs = new Float32Array(top.length * F), outs = [];
    top.forEach(function (o, j) {
      var h = S.copyGame(g), log = [], m0 = c === 0 ? msg.move : o.a, m1 = c === 0 ? o.a : msg.move;
      S.turn(h, m0, m1, place, log); ZS.features(S, h, xs, j * F);
      outs.push({ a: o.a, share: o.n / tot, m0: m0, m1: m1, fired: log, after: { k: Array.from(h.k), s: Array.from(h.s), next: h.next, ended: h.ended }, margin: S.margin(h.k), g: h });
    });
    if (top.length) {
      var ev = await evaluate(xs, top.length);
      outs.forEach(function (o, j) {
        var vB = o.g.ended ? Math.sign(o.margin) : ev.value[j]; o.q = c === 0 ? vB : -vB; delete o.g; });
    }
    return { qBest: best.q, qMove: qMove, isBest: msg.move === best.a, opp: outs, sims: sims };
  }
  async function review(msg) {
    var place = msg.place, c = msg.color === S.B ? 0 : 1, rng = new S.Rng(msg.seed >>> 0), H = msg.history, out = [];
    for (var t = 0; t < H.length; t++) {
      if (msg.alive && !msg.alive()) return null;
      var g = stateAt(H, t, place, msg.resumes); if (g.ended) break;
      var r = await search(g, msg.sims, place, rng), mine = stats(r, c), best = bestOf(mine), played = H[t][c];
      var q = played === best.a ? best.q : await moveValue(g, r, c, played, msg.sims, place, rng);
      var root = c === 0 ? r.value : -r.value;
      out.push({ t: t + 1, best: best.a, qBest: best.q, qPlayed: q, qRoot: root });
      post({ type: 'progress', id: msg.id, frac: (t + 1) / H.length });
    }
    return out;
  }
  // analysis mode (finished games and records only): both sides' visit spreads at one position, each move with its
  // mover's winning value, and the root value from Black's side
  async function analyse(msg) {
    var place = msg.place, rng = new S.Rng(msg.seed >>> 0), g = stateAt(msg.history, msg.upto, place, msg.resumes);
    if (g.ended) return { ended: true };
    var r = await search(g, msg.sims, place, rng), side = function (c) {
      var l = stats(r, c).filter(function (x) { return x.n > 0; }), tot = 0; l.forEach(function (x) { tot += x.n; });
      return l.sort(function (x, y) { return y.n - x.n; }).map(function (x) { return { a: x.a, share: x.n / tot, q: x.q }; });
    };
    return { value: r.value, B: side(0), W: side(1), sims: msg.sims };
  }
  var cur = 0;
  return { handle: function (msg) {
    if (msg.type === 'init') { Z.wasm = msg.wasm; }
    else if (msg.type === 'gres') { var f = Z.wait[msg.seq]; if (f) { delete Z.wait[msg.seq]; f(msg); } }
    else if (msg.type === 'load') {
      Z.gpu = !!msg.gpu; var side = msg.side || 9;
      if (Z.name !== msg.name || Z.side !== side || (!Z.gpu && !Z.net)) { Z.name = msg.name; Z.side = side; setSide(side); Z.net = null;
        Z.ready = Z.gpu ? Promise.resolve() : ZNet.create(Z.wasm, msg.bytes, 16, side).then(function (z) { if (Z.name === msg.name && Z.side === side) Z.net = z; }); }
    } else if (msg.type === 'advise' || msg.type === 'review') {
      var id = msg.id; cur = id; msg.alive = function () { return cur === id; };
      Promise.resolve(Z.ready).then(function () { return msg.type === 'advise' ? advise(msg) : review(msg); })
        .then(function (r) { if (r) post({ type: msg.type, id: id, result: r }); },
              function (e) { post({ type: 'error', id: id, message: String(e && e.message || e) }); });
    } else if (msg.type === 'analyse') {
      Promise.resolve(Z.ready).then(function () { return analyse(msg); })
        .then(function (r) { post({ type: 'analyse', id: msg.id, result: r }); },
              function (e) { post({ type: 'error', id: msg.id, message: String(e && e.message || e) }); });
    } else if (msg.type === 'judge') { // the count: the net plays the position out msg.n times by its policy and msg.k times with search; own: the mean owner of each point over them all
      var own2 = null, nP = msg.n || 48, nS = msg.k || 2, sum = null;
      Promise.resolve(Z.ready).then(function () {
        var g = S.newGame(), rs = msg.resumes || [], rng = new S.Rng(msg.seed >>> 0), last = 0;
        (msg.history || []).forEach(function (t, u) { S.turn(g, t[0], t[1], msg.place); if (rs.indexOf(u + 1) >= 0) { g.ended = false; g.streak = 0; g.passes = 0; } });
        post({ type: 'judging', req: msg.req, turns: 0 });
        var pt = 0;
        return policyJudge(S, ZS, function (x, k) { post({ type: 'judging', req: msg.req, turns: ++pt }); return evaluate(x, k); }, g, msg.place, new S.Rng((msg.seed ^ 0x5bd1e995) >>> 0), nP).then(function (o2) { own2 = o2;
          var one = function (j) { // the playouts with search, one after another: the first as the net plays, the others with a move in four drawn
            if (j >= nS) return Promise.resolve(sum);
            return netJudge(S, { search: function (h, sims) { return search(h, sims, msg.place, rng); },
              logits: function (h) { var x = new Float32Array(F); ZS.features(S, h, x, 0); return evaluate(x, 1).then(function (r) { return r.logits; }); } },
              g, msg.place, rng, { sims: msg.sims || 32, ms: msg.ms, min: 16, max: msg.max || 160, draw: j > 0,
                progress: function (n) { if (Date.now() - last > 300) { last = Date.now(); post({ type: 'judging', req: msg.req, turns: n, playout: j + 1, of: nS }); } } })
              .then(function (o) { if (!o) return null; if (!sum) sum = new Float32Array(o.length); for (var p = 0; p < o.length; p++) sum[p] += o[p]; return one(j + 1); });
          };
          return one(0); });
      }).then(function (s) { if (!s) return; var own = new Array(s.length); for (var p = 0; p < s.length; p++) own[p] = (s[p] + nP * own2[p]) / (nS + nP);
        post({ type: 'judged', req: msg.req, own: own, n: nS + nP, searched: nS, by: 'net' }); },
              function (e) { post({ type: 'judgefail', req: msg.req, message: String(e && e.message || e) }); });
    } else if (msg.type === 'stop') { cur = 0; }
  } };
}
if (typeof module !== 'undefined' && module.exports) module.exports = { makeCoach: makeCoach, netJudge: netJudge, policyJudge: policyJudge, countMoves: countMoves };
