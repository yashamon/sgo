// Made by tools/build.py from src/engine_wasm.js: do not edit.
// The engine in WebAssembly (engine/, written in Rust; built to src/wasm/engine.wasm): the rules, scoring, random
// play, the Monte Carlo agents and the search of the nets. This file is the page's side of it: SGO is the engine of
// the 9x9 board (SGO.make(n) of another side), ZS the features and the search of the nets.
//   SGOW.create(wasm) -> a Promise of { SGO, ZS }   (wasm: the module's bytes, or a compiled WebAssembly.Module)
//   SGOW.createSync(wasm) -> { SGO, ZS }            (in a worker: browsers compile at once only off the page's thread)
// A game is a plain object { k: Int8Array, s: Int16Array, next, streak, ended, passes }; it is copied into the module's
// memory for a call and back after it. A random stream (new SGO.Rng(seed)) keeps its state here and lends it to
// every call that draws numbers, so the page's streams run exactly as they did.
var SGOW = (function () {
  'use strict';
  var WHY = ['B', 'trap', 'one', 'q', 'both', 'none', 'clause'], ENDS = ['pass', 'still', 'full', 'cap'], F5 = ['', 'fresh', 'nofresh'];
  // the record of a turn, from its numbers (engine/src/abi.rs lists the layout) to the events the page reads
  function decode(a, len, log) {
    var i = 0;
    function cells() { var n = a[i++], o = []; for (var j = 0; j < n; j++) o.push(a[i++]); return o; }
    while (i < len) {
      var tag = a[i++], ev;
      if (tag === 1) { log.push({ e: 'conflict', i: a[i], k: a[i + 1], why: WHY[a[i + 2]] }); i += 3; }
      else if (tag === 2) { ev = { e: 'cap', st: a[i], t: a[i + 1], c: a[i + 2], cells: null, how: a[i + 3] }; i += 4; ev.cells = cells(); log.push(ev); }
      else if (tag === 3) { log.push({ e: 'q', st: a[i], i: a[i + 1], k: a[i + 2] }); i += 3; }
      else if (tag === 4) { ev = { e: 'stand', c: a[i++], cells: null, why: null }; ev.cells = cells();
        if (a[i++] === 0) { ev.why = { r: 'c2', q: a[i], o: a[i + 1], oc: null }; i += 2; ev.why.oc = cells(); }
        else { ev.why = { r: 'block', by: null, f5: F5[a[i++]] }; ev.why.by = cells(); }
        log.push(ev); }
      else if (tag === 5) { ev = { e: 'left', c: a[i++], cells: null }; ev.cells = cells(); log.push(ev); }
      else if (tag === 6) { log.push({ e: 'end', why: ENDS[a[i++]] }); }
      else if (tag === 7) { log.push({ e: 'round', st: a[i], r: a[i + 1] }); i += 2; } // (a round of the capture resolution that captures begins: rule 4.5)
      else throw new Error('engine: unknown event ' + tag);
    }
    return log;
  }

  function bind(instance) {
    var X = instance.exports, mem = X.memory, P = [];
    for (var b = 0; b <= 10; b++) P.push(X.sgo_buf(b)); // the buffers never move; the views are made anew, as the memory can grow
    function i8(p, n) { return new Int8Array(mem.buffer, p, n); }
    function i16(p, n) { return new Int16Array(mem.buffer, p, n); }
    function i32(p, n) { return new Int32Array(mem.buffer, p, n); }
    function u32(p, n) { return new Uint32Array(mem.buffer, p, n); }
    function f32(p, n) { return new Float32Array(mem.buffer, p, n); }
    function f64(p, n) { return new Float64Array(mem.buffer, p, n); }
    // ---------- random numbers: the state lives in the Rng object ----------
    function Rng(seed) { X.sgo_rng_seed(seed >>> 0); this.st = new Uint32Array(u32(P[10], 4)); }
    function putR(r) { u32(P[10], 4).set(r.st); }
    function getR(r) { r.st.set(u32(P[10], 4)); }
    Rng.prototype.next = function () { putR(this); var v = X.sgo_rng_next() >>> 0; getR(this); return v; };
    Rng.prototype.below = function (k) { return this.next() % k; };
    Rng.prototype.unit = function () { return this.next() / 4294967296; };

    var CACHE = {};
    // (the module's buffers hold a board of side 19 at most; a call it cannot answer makes it stop for good, so what
    // would do that is refused here: a side it has no room for, a move that is no point of the board)
    function make(n) { n = n | 0; if (!(n >= 2 && n <= 19)) throw new RangeError('engine: no board of side ' + n); return CACHE[n] || (CACHE[n] = makeSGO(n)); }
    function makeSGO(n) {
      var N = n * n, NA = N + 1, NBR = [];
      for (var i = 0; i < N; i++) { var x = (i / n) | 0, y = i % n, a = []; if (x > 0) a.push(i - n); if (x + 1 < n) a.push(i + n); if (y > 0) a.push(i - 1); if (y + 1 < n) a.push(i + 1); NBR.push(a); }
      function putK(K) { i8(P[0], N).set(K); }
      function putG(g) { i8(P[0], N).set(g.k); i16(P[1], N).set(g.s); var h = i32(P[2], 4); h[0] = g.next; h[1] = g.streak; h[2] = g.ended ? 1 : 0; h[3] = g.passes | 0; }
      function getG(g) { g.k.set(i8(P[0], N)); g.s.set(i16(P[1], N)); var h = i32(P[2], 4); g.next = h[0]; g.streak = h[1]; g.ended = !!h[2]; g.passes = h[3]; }
      function newGame() { return { k: new Int8Array(N), s: new Int16Array(N), next: 1, streak: 0, ended: false, passes: 0 }; }
      function mv(m) { if (!(m === -1 || (Number.isInteger(m) && m >= 0 && m < N))) throw new RangeError('engine: ' + m + ' is no move on this board (a point, or -1 to pass)'); }
      function pt(i) { if (!(Number.isInteger(i) && i >= 0 && i < N)) throw new RangeError('engine: ' + i + ' is no point of this board'); }
      function copyGame(g) { return { k: g.k.slice(), s: g.s.slice(), next: g.next, streak: g.streak, ended: g.ended, passes: g.passes | 0 }; }
      var E = {
        size: n, make: make, EMPTY: 0, B: 1, W: 2, R: 3, N: N, NA: NA, PASS: N, CAP: X.sgo_cap(n), NBR: NBR, ORPHAN: 16, BAN: 1024, STAGE1: 2048, TRAPG: 4096, FRESH: 8192, REDKO: 16384, MUTUAL: 32768, Rng: Rng,
        opp: function (k) { return k === 1 ? 2 : (k === 2 ? 1 : 3); },
        newGame: newGame, copyGame: copyGame, _putG: putG,
        // the game with the colors exchanged (stamps, turn and the rest kept): the rules treat the colors alike, so a
        // player may see the board from its own side, as Black. The nets' agents do (src/server.js, src/coach.js)
        swapped: function (g) { var h = copyGame(g); for (var i = 0; i < N; i++) { var v = h.k[i]; if (v === 1 || v === 2) h.k[i] = 3 - v; } return h; },
        // one turn (-1: a pass; m0 Black, m1 White); `log`, when an array, receives what the rules did
        turn: function (g, m0, m1, place, log) {
          mv(m0); mv(m1); putG(g); var len = X.sgo_turn(n, m0, m1, place, log ? 1 : 0);
          if (len < 0) throw new Error('engine: the turn was refused (' + len + ')'); // (-2: a move off the board; checked above, so not reached)
          getG(g); if (log) decode(i32(P[3], len), len, log);
        },
        placeJoint: function (K, S, t, m0, m1, place) {
          mv(m0); mv(m1); putK(K); i16(P[1], N).set(S); X.sgo_place_joint(n, t, m0, m1, place);
          var k2 = i8(P[0], N), s2 = i16(P[1], N); for (var p = 0; p < N; p++) { K[p] = k2[p]; S[p] = s2[p]; }
        },
        conflictKind: function (K, i, place) { pt(i); putK(K); return X.sgo_conflict_why(n, i, place) & 255; },
        conflictWhy: function (K, i, place) { pt(i); putK(K); var r = X.sgo_conflict_why(n, i, place); return { k: r & 255, w: WHY[r >> 8] }; },
        stoneTrappedAny: function (K, z, attacker) { pt(z); putK(K); return !!X.sgo_stone_trapped_any(n, z, attacker); },
        margin: function (K) { putK(K); return X.sgo_margin(n); },
        // checkmate (rule 6.4; engine/src/mate.rs): null, or { by: the color whose count wins (Black checked first), m: its
        // margin, k: the board after its count }
        mateCheck: function (g, place) { putG(g); var by = X.sgo_mate_check(n, place); return by ? { by: by, m: i32(P[3], 1)[0], k: new Int8Array(i8(P[9], N)) } : null; },
        territory: function (K) { putK(K); X.sgo_territory(n); return new Int8Array(i8(P[9], N)); },
        banned: function (K, c, i) { pt(i); putK(K); return !!X.sgo_banned(n, c, i); }, // (the ban on suicide, rule 1.5: a stone of c at the empty i would be a classical suicide)
        legalPolicy: function (K, c, i) { pt(i); putK(K); return !!X.sgo_legal_policy(n, c, i); },
        policyMoves: function (K, c) { putK(K); var cnt = X.sgo_policy_moves(n, c); return Array.from(i32(P[3], cnt)); },
        randomMove: function (K, c, rng) { putK(K); putR(rng); var m = X.sgo_random_move(n, c); getR(rng); return m; },
        playout: function (g, place, rng) { putG(g); putR(rng); var m = X.sgo_playout(n, place); getR(rng); return m; },
        ownership: function (g, place, rng, count) { putG(g); putR(rng); X.sgo_ownership(n, place, count); getR(rng); return new Float32Array(f32(P[7], N)); },
        // the Monte Carlo agent in steps: { total, step(max) -> playouts done, result() (-2: not yet), stop() (the best so
        // far becomes the result), free() }
        mcRun: function (g, c, budget, place, rng) {
          putG(g); putR(rng); var h = X.sgo_mc_begin(n, c, budget, place); getR(rng);
          return { total: X.sgo_mc_total(h), step: function (max) { putR(rng); var d = X.sgo_mc_step(h, max); getR(rng); return d; },
            result: function () { return X.sgo_mc_result(h); }, stop: function () { X.sgo_mc_stop(h); }, free: function () { X.sgo_mc_free(h); } };
        },
        mcMove: function (g, c, budget, place, rng, progress) {
          var mc = E.mcRun(g, c, budget, place, rng);
          try { while (mc.result() === -2) { var d = mc.step(32); if (progress) progress(d / mc.total); } return mc.result(); } finally { mc.free(); }
        },
        // the move from a visit distribution over the points and the pass: the most visited, or sampled
        pick: function (pol, sample, rng) { f32(P[7], NA).set(pol); putR(rng); var a = X.sgo_pick(n, sample ? 1 : 0); getR(rng); return a; }
      };
      return E;
    }

    // ---------- the search of the nets (what zsearch.js was): the tree is in the module; the net is the caller's ----------
    var NF = 22;
    function features(E, g, x, off) { E._putG(g); X.sgo_features(E.size, 0); x.set(f32(P[4], NF * E.N), off); }
    // (search.rm = { k, gamma, mode }: mixed play (engine/src/rm.rs; mode: Search::rm_mode, 2 the decoupled search and the
    // root's matrix game solved; mode 3 the double oracle, rm.first: the first pass's thousandths of the simulations, rm.rounds:
    // the rounds); the result's polB and polW are then the players' mixes, to sample a move from, not
    // visit shares; root holds the visits)
    function Search(E, place, rng) { this.E = E; this.place = place; this.rng = rng; }
    // sims simulations from g; evaluate(x, k) -> Promise of { logits, value } for k positions; batch = leaves a round;
    // alive() false stops (returns null); progress(frac); enough() true ends the search early, with what it has (a
    // clock). Returns the visit shares over the moves, the root's mean value for Black, and the root's statistics
    // (root.legal[i]: a point, or E.N for the pass)
    Search.prototype.run = async function (g, sims, evaluate, batch, alive, progress, enough) {
      var E = this.E, N = E.N, NA = N + 1, F = NF * N, rng = this.rng;
      E._putG(g);
      var h = X.sgo_search_begin(E.size, this.place, sims, batch, this.forceC === undefined ? -1 : this.forceC, this.forceA === undefined ? -1 : this.forceA);
      if (this.rm) X.sgo_search_rm(h, this.rm.k, Math.round(1000 * this.rm.gamma || 0), this.rm.mode | 0); // mixed play: the result is each player's mix
      if (this.rm && this.rm.mode === 3 && this.rm.first) X.sgo_search_do(h, this.rm.first, this.rm.rounds || 2, 0, 0); // mode 3: the first pass's share of the simulations (thousandths) and the rounds
      try {
        while (X.sgo_search_done(h) < sims) {
          putR(rng); var k = X.sgo_search_collect(h); getR(rng);
          if (k) {
            var xs = new Float32Array(f32(P[4], k * F)); // a copy: the evaluation is asynchronous
            var out = await evaluate(xs, k);
            if (alive && !alive()) return null;
            f32(P[5], k * 2 * NA).set(out.logits.subarray(0, k * 2 * NA)); f32(P[6], k).set(out.value.subarray(0, k));
            X.sgo_search_apply(h, k);
          }
          if (progress) progress(X.sgo_search_done(h) / sims);
          if (enough && X.sgo_search_done(h) > 1 && enough()) break; // (after the first round only the root is evaluated: no move has a visit yet)
        }
        var L = X.sgo_search_result(h), fl = f32(P[7], 2 * NA), d = f64(P[8], 1 + 2 * L), it = i32(P[3], 3 * L);
        return { polB: new Float32Array(fl.subarray(0, NA)), polW: new Float32Array(fl.subarray(NA, 2 * NA)), value: d[0],
          root: { L: L, legal: Array.from(it.subarray(0, L)), N0: new Int32Array(it.subarray(L, 2 * L)), N1: new Int32Array(it.subarray(2 * L, 3 * L)),
            W0: new Float64Array(d.subarray(1, 1 + L)), W1: new Float64Array(d.subarray(1 + L, 1 + 2 * L)) } };
      } finally { X.sgo_search_free(h); }
    };
    return { SGO: make(9), ZS: { NF: NF, features: features, Search: Search }, version: X.sgo_version() };
  }
  function create(wasm) {
    var p = wasm instanceof WebAssembly.Module ? WebAssembly.instantiate(wasm, {}) : WebAssembly.instantiate(wasm, {}).then(function (r) { return r.instance; });
    return p.then(bind);
  }
  function createSync(wasm) { return bind(new WebAssembly.Instance(wasm instanceof WebAssembly.Module ? wasm : new WebAssembly.Module(wasm), {})); }
  return { create: create, createSync: createSync, _decode: decode };
})();
export default SGOW;
