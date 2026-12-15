// The game server: owns the game and the opponent.  It runs in a Web Worker, or on the page's own thread when a
// worker cannot be created; the thinking yields every few dozen milliseconds either way.  The nets' search (the engine's)
// sends each round of leaves to the GPU through the page's thread (zgpu.js) when the page found a fast one, otherwise to
// helper workers (znet.js, WebAssembly) when the browser lets this worker start them.

// one turn of the game g (mutated), with the record the page shows: the display right after placement, the stones
// removed by kind, the q-stones that took a color, why the game ended, and what the rules did (fired: the engine's log).
// mate: the level of the site's rules the game is played with (placeOf; true: 1): the suicide clause (the old rule 5.1) and
// checkmate (6.4; the engine's count, engine/src/mate.rs): after the turn, a player whose checkmate count wins wins; 2 the decoherence (5.1) too; 3 the
// ending by two pseudo passes in a row (6.3: double passes, or turns that change nothing) as well; 4 the simplified
// captures as well (rule 4 without the paper's Condition 2; 4.4); 5 the ban on suicide in place of the clause (1.5:
// a move that would be a suicide is not legal; the engine's flag 1024); 6 the single stage as well (the engine's flag 2048: a
// turn's captures read the turn itself as "this turn" only); 7 the suicidal capture on groups of trappers (the
// engine's flag 4096: the black and red stones next to a white group read joined by adjacency); 8 the plain capture
// leaving out the capturer's stone of this turn (4.1a; the engine's flag 8192); 9 red stones blocking a capture only by
// the Ko clause (a red stone placed this turn, next to the group and trapped by its owner; the engine's flag 16384: red
// stones placed earlier block neither, and the black groups of the suicidal capture are plain black groups again); 10
// the capture at a conflict (4.2; the engine's flag 32768). (Rule numbers: the sheet's of 12-14.)
// The game then ends ('mate'), and the record says by whom: mate = { by, margin (Black's), dead: the defender's stones
// the count takes off, given: the attacker's stones and the red stones it gives to the defender (those stand, and are
// drawn with a square of his color), k: the board of the count }
function playTurn(SGO, g, m0, m1, place, mate) {
  if (mate) place |= ((place & 1024) || mate >= 5 ? 1024 : 32) | (mate >= 2 ? 64 : 0) | (mate >= 3 ? 128 | 256 : 0) | (mate >= 4 ? 512 : 0) | (mate >= 6 ? 2048 : 0) | (mate >= 7 ? 4096 : 0) | (mate >= 8 ? 8192 : 0) | (mate >= 9 ? 16384 : 0) | (mate >= 10 ? 32768 : 0); // the site's rules come together, by their level (placeOf): checkmate and the suicide clause; the decoherence; the ending by two pseudo passes and the count's frozen zones and clusters; the simplified captures; the ban on suicide in place of the clause; the single stage; the suicidal capture on groups of trappers; the capturer's stone of this turn left out of the plain capture; red stones blocking by the Ko clause alone; the capture at a conflict
  var t = g.next, placed = SGO.copyGame(g), fired = [];
  // a move the ban forbids (1.5: a suicide) counts as a pass; the record keeps it (banned), and the banner says so
  var b0 = m0 >= 0 && (place & 1024) !== 0 && SGO.banned(g.k, SGO.B, m0), b1 = m1 >= 0 && (place & 1024) !== 0 && SGO.banned(g.k, SGO.W, m1);
  SGO.placeJoint(placed.k, placed.s, t, b0 ? -1 : m0, b1 ? -1 : m1, place);
  SGO.turn(g, m0, m1, place, fired);
  var cap = [0, 0, 0, 0], recolored = [], full = true;
  for (var i = 0; i < SGO.N; i++) {
    if (placed.k[i] && !g.k[i]) cap[placed.k[i]]++;
    if (placed.k[i] === SGO.R && (g.k[i] === SGO.B || g.k[i] === SGO.W)) recolored.push([i, g.k[i]]);
    if (!g.k[i]) full = false;
  }
  var end = fired.filter(function (e) { return e.e === 'end'; })[0]; // why the engine ended the game: pass, still, full, cap
  var reason = !g.ended ? '' : end ? end.why : ((m0 < 0 || b0) && (m1 < 0 || b1) ? 'pass' : (g.streak >= 2 ? 'still' : (full ? 'full' : 'cap'))), cm = null;
  if (mate && !g.ended) {
    var r = SGO.mateCheck(g, place); // (the engine's count: engine/src/mate.rs)
    if (r) {
      var def = r.by === SGO.B ? SGO.W : SGO.B, dead = []; for (var p = 0; p < SGO.N; p++) if (g.k[p] === def && r.k[p] !== g.k[p]) dead.push(p); // (the defender's stones that come off; the attacker's stones the count gives to the defender stand, unmarked)
      var given = []; for (p = 0; p < SGO.N; p++) if (g.k[p] && g.k[p] !== def && r.k[p] === def) given.push(p); // the attacker's stones and the red stones the count gives to the defender: they stand, and count for him
      cm = { by: r.by, margin: r.by === SGO.B ? r.m : -r.m, dead: dead, given: given, k: Array.from(r.k) }; g.ended = true; reason = 'mate';
    }
  }
  var rec = { t: t, m0: m0, m1: m1, placed: { k: Array.from(placed.k), s: Array.from(placed.s) },
    conflict: m0 >= 0 && m0 === m1 && !b0 && !b1 ? placed.k[m0] : 0, captured: cap, recolored: recolored, reason: reason, fired: fired };
  if (cm) rec.mate = cm;
  if (b0 || b1) rec.banned = [b0 ? m0 : -1, b1 ? m1 : -1];
  return rec;
}

// the engine's place argument for a rule letter: D, the paper's rules (three-tier placement with the extra capture
// route); A (three-tier alone) and B (one-tier) are the engine's variants, shown by the rules sheet's examples only.
// cm, the level of the site's rules: 1 checkmate and the suicide clause too (the engine's flag 32; the old rule 5.1 of the sheet), 2 the
// decoherence as well (the flag 64; rule 5.1), 3 and the ending by two pseudo passes in a row (the flag 128; rule 6.3: turns that are double passes or change nothing)
// and the checkmate count's frozen zones and clusters (the flag 256; rule 6.4),
// 4 and the simplified captures (the flag 512: no Condition 2 of the paper's rule 4; a q-stone next to captured groups of both colors stays a q-stone, 4.4),
// 5 and the ban on suicide in place of the clause (the flag 1024, rule 1.5: a move that would be a suicide is not legal; under
// the ban the clause never acts, Lean SgoBan; the count reads the attacker's walls by Benson's condition, Lean SgoCountB),
// 6 and the single stage (the flag 2048: a turn's captures read the turn itself as "this turn" only, no later stages;
// Lean SgoSimp.resolveTurnS1, SgoSite.resolveTurnSite1),
// 7 and the suicidal capture on groups of trappers (the flag 4096: in it the black and red stones next to a white group
// are read joined by adjacency; Lean SgoSimp.capCond5T),
// 8 and the plain capture leaving out the capturer's stone of this turn (the flag 8192: in it the black stone placed
// this turn does not block the capture of a white group; Lean SgoSimp.capCond3X).
// 9 and red stones blocking only by the Ko clause (the flag 16384: in the plain and the suicidal capture a red stone blocks the capture of a
// white group only when it was placed this turn, is next to the group and is trapped by White; a red stone placed
// earlier blocks neither, and the suicidal capture reads plain black groups again; Condition 4 is as it was; Lean
// SgoSimp.capCond3K, capCond5K).
// 10 and the capture at a conflict (the sheet's rule 4.2, which also holds the Ko defense; the flag 32768: on a turn that places a red stone, a group trapped on
// this turn is captured too, unless that stone is trapped by the group's color alone).
// 0 (false): the paper's rules (a game from before checkmate, a puzzle).
var SITE_RULES = 10;
var TURN_CAP = 1000; // the game's last turn (rule 6.3; the engine's rules::TURN_CAP, with the ending by two pseudo passes)
function placeOf(rule, cm) { return (rule === 'B' ? 1 : rule === 'D' ? (4 | 16) : 4) | (cm && cm < 5 ? 32 : 0) | (cm >= 2 ? 64 : 0) | (cm >= 3 ? 128 | 256 : 0) | (cm >= 4 ? 512 : 0) | (cm >= 5 ? 1024 : 0) | (cm >= 6 ? 2048 : 0) | (cm >= 7 ? 4096 : 0) | (cm >= 8 ? 8192 : 0) | (cm >= 9 ? 16384 : 0) | (cm >= 10 ? 32768 : 0); }

function makeServer(ROOT, post) {
  var SGO = ROOT; // the engine of the board side in play (ROOT.make(size))
  var SIMS0 = 100; // the nets' simulations per move, as in the ladder, unless the agent names its own (opp.sims)
  var DO_CHECK = 100; // mode 3: the simulations of the double oracle's rounds, on top of the search's (Black's round, then White's)
  // mixed play for a net whose agent asks for it (opp.rm = { k, gamma, mode }, Search::rm_mode; mode 2: the search as
  // without it, the move drawn from the solution of the matrix game of its root's pairs of moves, engine/src/rm.rs
  // root_mix; mode 3: the double oracle at the root, the PNash bots of src/page/02-agents.js); the others play their most
  // visited move
  function mixedOf(opp) { return opp && opp.rm && opp.rm.k > 0 ? opp.rm : null; }
  // the move is drawn from the mix without its shares under MIX_FLOOR: at 100 simulations those are the search's noise
  // (the pass, always a candidate, keeps about half a percent of g24 Nash's mix in most positions: a pass every few
  // games, for nothing)
  var MIX_FLOOR = 0.05;
  var cur = null;
  function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
  function keyOf(g) { return g.k.join(''); }
  function view(g) { return { k: Array.from(g.k), s: Array.from(g.s), next: g.next, ended: g.ended }; }
  // after the user's pass the agent passes too when it leads on the current area count, or (a net) when its search
  // sees the game as lost: both passing on one turn (on two turns in a row, by the site's rules of level 3) ends the game.
  // Only a pass played in this game counts (h0: the turns it was given): a turn drawn in a sandbox holds a pass for the
  // side that drew nothing
  function userPassed(c) { var h = cur.history; return h.length > cur.h0 && h[h.length - 1][c === SGO.B ? 1 : 0] === -1; }
  function leads(c) { var m = SGO.margin(cur.g.k); return c === SGO.B ? m > 0 : m < 0; }
  // ---------- the nets: the forward pass in WebAssembly (znet.js), here and in helper workers that share each round of
  // leaves; Z.wasm and Z.helperSrc arrive with the 'init' message ----------
  var Z = { wasm: null, helperSrc: null, net: null, name: null, ready: null, helpers: null, seq: 0, wait: {}, idle: null };
  var MAXB = 16, IDLE_MS = 60000; // IDLE_MS: how long the nets of the CPU path are kept with no net game to play (a 19x19 net is tens of megabytes in every helper)
  function startHelpers() {
    if (Z.helpers) return Z.helpers; Z.helpers = [];
    var hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2, k = Math.max(0, Math.min(5, hc - 2));
    if (!k || !Z.helperSrc || typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return Z.helpers;
    var url = URL.createObjectURL(new Blob([Z.helperSrc], { type: 'text/javascript' })); // one address for them all
    for (var i = 0; i < k; i++) {
      try { var w = new Worker(url); w.name0 = null; w.ok = true; w.jobs = {};
        w.onmessage = (function (ww) { return function (e) { var m = e.data, f = Z.wait[m.id]; delete ww.jobs[m.id]; if (f) { delete Z.wait[m.id]; f(m); } }; })(w);
        // a helper that failed: its shares in flight come back as failed (this thread computes them), and it gets no more
        w.onerror = (function (ww) { return function (e) { if (e && e.preventDefault) e.preventDefault(); ww.ok = false; try { ww.terminate(); } catch (x) {}
          Object.keys(ww.jobs).forEach(function (id) { var f = Z.wait[id]; delete ww.jobs[id]; if (f) { delete Z.wait[id]; f({ id: +id, err: 'the helper failed' }); } }); }; })(w);
        Z.helpers.push(w); } catch (e) { break; }
    }
    return Z.helpers;
  }
  function loadNet(name, bytes) { // a net for the board side in play (the net is fully convolutional: one file, any side)
    var side = SGO.size, key = name + '|' + side;
    if (Z.idle) { clearTimeout(Z.idle); Z.idle = null; }
    if (Z.name !== key) { Z.net = null; Z.name = key;
      Z.ready = ZNet.create(Z.wasm, bytes, MAXB, side).then(function (z) { if (Z.name === key) Z.net = z; return z; });
      Z.ready.then(null, function () { if (Z.name === key) Z.name = null; }); } // a net that could not start is tried again when asked for again
    startHelpers().forEach(function (w) { if (w.ok && w.name0 !== key) { w.postMessage({ type: 'load', name: name, side: side, wasm: Z.wasm, bytes: bytes }); w.name0 = key; } });
  }
  // no net game on the CPU path is being played: after a while its nets are let go, here and in the helpers
  function dropNets() { Z.idle = null; Z.net = null; Z.name = null; Z.ready = null; (Z.helpers || []).forEach(function (w) { if (w.ok && w.name0) { w.postMessage({ type: 'drop' }); w.name0 = null; } }); }
  function netsIdle() { if (!Z.idle && Z.name) Z.idle = setTimeout(dropNets, IDLE_MS); }
  // the GPU path (zgpu.js): the page's thread holds the GPU net; a round of leaves goes there ('geval') and comes back
  // ('gres').  A failure moves the game to the CPU path for good.
  function gpuEval(x, k) {
    return new Promise(function (res, rej) { var id = ++Z.seq; Z.wait[id] = function (m) { if (m.err) rej(new Error(m.err)); else res(m); };
      post({ type: 'geval', seq: id, name: cur.netName, side: SGO.size, x: x.slice(0, k * ZS.NF * SGO.N), nb: k }); });
  }
  // one round of leaves: a share to every helper, the rest here; a helper that fails leaves its share to this thread
  function evaluate(x, k) {
    var hs = (Z.helpers || []).filter(function (w) { return w.ok && w.name0 === Z.name; }), F = ZS.NF * SGO.N, NA2 = 2 * SGO.NA;
    var parts = hs.length + 1, per = Math.ceil(k / parts), jobs = [], local0 = 0;
    for (var h = 0; h < hs.length && local0 + per < k; h++) {
      var a = local0, b = Math.min(k, a + per);
      jobs.push(new Promise(function (res) { var id = ++Z.seq; Z.wait[id] = res; hs[h].jobs[id] = 1; hs[h].postMessage({ type: 'eval', id: id, x: x.slice(a * F, b * F), nb: b - a }); })
        .then((function (a2, b2) { return function (m) { return { a: a2, b: b2, r: m }; }; })(a, b)));
      local0 = b;
    }
    var logits = new Float32Array(k * NA2), value = new Float32Array(k);
    for (var s0 = local0; s0 < k; s0 += MAXB) { var nb = Math.min(MAXB, k - s0), r = Z.net.run(x.subarray(s0 * F, (s0 + nb) * F), nb); logits.set(r.logits, s0 * NA2); value.set(r.value, s0); }
    return Promise.all(jobs).then(function (done) {
      done.forEach(function (d) {
        if (d.r.err) { for (var s1 = d.a; s1 < d.b; s1 += MAXB) { var nb1 = Math.min(MAXB, d.b - s1), r1 = Z.net.run(x.subarray(s1 * F, (s1 + nb1) * F), nb1); logits.set(r1.logits, s1 * NA2); value.set(r1.value, s1); } }
        else { logits.set(d.r.logits, d.a * NA2); value.set(d.r.value, d.a); } });
      return { logits: logits, value: value };
    });
  }
  // me: the game this move is for. A later 'new' makes another game object, even with the same id (the page sends the
  // game again after a count, or when its worker failed): the thinking for the old one stops, and never plays in the new
  // the clock: a bot's time for a move is a share of what it has left (the page's clock message, at the start of each
  // timed turn): a fifteenth of it and most of the increment, never closer than 1.5 s to the end
  function allowance(left, inc) { return Math.max(300, Math.min(left - 1500, left / 15 + 0.8 * inc)); }
  function overTime(me) { return me.allow != null && Date.now() - me.t0 > me.allow; }
  async function netMove(c, me, opp) { // (opp: the net's agent; the game's opponent unless two bots play)
    opp = opp || me.opp;
    var gpu = me.gpu, batch, id = me.id;
    if (gpu) batch = me.sims > 200 ? 16 : 8;
    else {
      loadNet(me.netName, me.netBytes);
      try { await Z.ready; } catch (e) { if (cur === me) post({ type: 'error', id: id, message: 'the net could not start: ' + (e && e.message || e) }); return null; }
      if (cur !== me) return null;
      if (!Z.net) { post({ type: 'error', id: id, message: 'the net could not start' }); return null; } // (said, not left at "thinking")
      batch = Math.max(4, Math.min(12, 2 * ((Z.helpers || []).length + 1)));
    }
    var s = new ZS.Search(SGO, cur.place, cur.rng), t0 = Date.now(), r, mixed = mixedOf(opp), sims = cur.sims;
    if (mixed) s.rm = mixed;
    if (mixed && mixed.mode === 3) { // the double oracle's rounds come on top of the search: DO_CHECK more simulations (an eighth at 1600), half a round each
      var check = Math.max(DO_CHECK, Math.round(sims / 8)); s.rm = Object.assign({}, mixed, { first: Math.round(1000 * sims / (sims + check)), rounds: 2 }); sims += check;
    }
    // the bot sees the board from its own side: as Black. Its color matters only to the rules, which treat the colors
    // alike, so the net is shown the game with the colors exchanged when the bot plays White, and its Black move is the
    // bot's. The bot then plays alike with either color, whatever leaning the net has (sgoz9n's g60 leaned to Black)
    var mine = c === SGO.B ? cur.g : SGO.swapped(cur.g);
    try { r = await s.run(mine, sims, function (x, k) {
      var p = gpu ? gpuEval(x, k) : evaluate(x, k);
      if (Date.now() - t0 > 40) { t0 = Date.now(); return p.then(function (v) { return tick().then(function () { return v; }); }); } // let messages in
      return p;
    }, batch, function () { return cur === me; }, function (f) { post({ type: 'thinking', id: id, frac: f }); }, function () { return overTime(me); }); }
    catch (e) { // the GPU failed: this game goes on with the CPU
      if (cur !== me) return null;
      if (!gpu) { post({ type: 'error', id: id, message: 'the net failed: ' + String(e && e.message || e) }); return null; } // (said, not left at "thinking")
      me.gpu = false; if (me.sims > SIMS0) me.sims = SIMS0; // (a deeper search was for the GPU: on the CPU it would take minutes a move)
      post({ type: 'gpufail', id: id, message: String(e && e.message || e) }); return netMove(c, me, opp);
    }
    if (!r || cur !== me) return null;
    if (!r.root.L) return -1; // (a root with no move to search: the game stands at its turn cap; a pass)
    // a search whose net gave no numbers (NaN): its policy has no positive share, or its value is not one. The move
    // picker would make that a pass without a word: on the GPU the move is searched again on the CPU, else it is said
    var sane = r.value >= -1.001 && r.value <= 1.001, pc = r.polB, ps = 0;
    for (var a4 = 0; a4 < SGO.NA; a4++) if (pc[a4] > 0) ps += pc[a4];
    if (!sane || !(ps > 0.5)) {
      if (gpu) { me.gpu = false; if (me.sims > SIMS0) me.sims = SIMS0; post({ type: 'gpufail', id: id, message: 'the GPU gave no numbers' }); return netMove(c, me, opp); }
      post({ type: 'error', id: id, message: 'the net gave no numbers' }); return null;
    }
    var pol = r.polB, val = r.value; // (the bot's own: it is Black in the search)
    // the log of the move (the page keeps it in the game's record, 'bl'): the turn, the color, GPU or CPU, the
    // simulations, the value for the bot, mixed or not, the pass's share in the policy and in the visits, the top
    // moves, why, and the move
    var nv = r.root.N0, sims = 0, pv = 0;
    for (var a5 = 0; a5 < r.root.L; a5++) { sims += nv[a5]; if (r.root.legal[a5] === SGO.PASS) pv = nv[a5]; }
    var nm = function (a) { return a === SGO.PASS || a < 0 ? 'pass' : 'ABCDEFGHJKLMNOPQRST'[a % SGO.size] + (Math.floor(a / SGO.size) + 1); };
    var top = Array.from(pol).map(function (p, a) { return [a, p]; }).filter(function (q) { return q[1] > 0.01; }).sort(function (x, y) { return y[1] - x[1]; }).slice(0, 5)
      .map(function (q) { return nm(q[0]) + ':' + q[1].toFixed(2); }).join(',');
    function logged(m, why) { post({ type: 'botlog', id: id, line: 't' + cur.g.next + ' ' + (c === SGO.B ? 'B' : 'W') + ' ' + (gpu ? 'gpu' : 'cpu') + ' s' + sims + ' v' + val.toFixed(2) + ' ' + (mixed ? 'mix' + mixed.mode : 'max') +
      ' pass' + pol[SGO.PASS].toFixed(3) + '/' + (pv / Math.max(1, sims)).toFixed(3) + ' ' + top + ' ' + why + ' ' + nm(m) }); return m; }
    var decided = val < -0.9 || val > 0.9;
    if (userPassed(c) && (leads(c) || val < -0.9)) return logged(-1, 'answers-pass');
    if (mixed && (val < -0.9 || val > 0.9)) { // a decided game: the visit shares, as without mixed play (below)
      pol = new Float32Array(SGO.NA); nv = r.root.N0; var nt = 0;
      for (var a1 = 0; a1 < r.root.L; a1++) nt += nv[a1];
      for (var a0 = 0; a0 < r.root.L; a0++) pol[r.root.legal[a0]] = nv[a0] / Math.max(1, nt);
      mixed = null;
    }
    // a decided game (|value| > 0.9: every move scores alike, the visits are near uniform): the choice is restricted to
    // the playout moves (no suicide, no own-eye fill) and the pass, so the agent stops throwing stones away
    if (val < -0.9 || val > 0.9) {
      var keep = new Uint8Array(SGO.NA); keep[SGO.PASS] = 1; SGO.policyMoves(cur.g.k, c).forEach(function (m) { keep[m] = 1; });
      var tot = 0; for (var a2 = 0; a2 < SGO.NA; a2++) { if (!keep[a2]) pol[a2] = 0; tot += pol[a2]; }
      if (tot === 0) return logged(-1, 'decided-none');
      for (var a3 = 0; a3 < SGO.NA; a3++) pol[a3] /= tot;
    }
    // on a display seen before in this game the move is sampled from the visits instead of the most visited one (two
    // bots: each its own record, the color in the key)
    var key = (cur.bots ? c + '|' : '') + keyOf(cur.g), rep = cur.seen.has(key); cur.seen.add(key);
    if (mixed) { var mx0 = 0; for (var a6 = 0; a6 < SGO.NA; a6++) mx0 = Math.max(mx0, pol[a6]); for (var a7 = 0; a7 < SGO.NA; a7++) if (pol[a7] < MIX_FLOOR && pol[a7] < mx0) pol[a7] = 0; }
    var ptot = 0; for (var a8 = 0; a8 < SGO.NA; a8++) ptot += pol[a8];
    if (ptot > 0) for (var a9 = 0; a9 < SGO.NA; a9++) pol[a9] /= ptot; // (the picker gives what a sum short of 1 leaves to the pass)
    var m = SGO.pick(pol, rep || !!mixed, cur.rng); // (mixed play: drawn from the mix)
    return logged(m === SGO.PASS ? -1 : m, (decided ? 'decided-' : '') + (rep ? 'repeat' : mixed ? 'drawn' : 'top'));
  }
  async function mcMove(c, budget, me) { // the engine's Monte Carlo agent, in steps with pauses
    var g = me.g, rng = me.rng, id = me.id;
    if (userPassed(c) && leads(c)) return -1;
    var mc = SGO.mcRun(g, c, budget, cur.place, rng), chunk = SGO.size <= 9 ? 8 : SGO.size <= 13 ? 2 : 1, t0 = Date.now();
    try {
      while (mc.result() === -2) {
        var done = mc.step(chunk);
        if (Date.now() - t0 > 40) { post({ type: 'thinking', id: id, frac: done / mc.total }); await tick(); if (cur !== me) return null; t0 = Date.now(); if (overTime(me)) mc.stop(); }
      }
      return mc.result();
    } finally { mc.free(); }
  }
  // two bots playing each other (the sandbox's Bots play, cur.bots: Black's and White's): a turn at a time, the next
  // when the page asks for it ('next'), once it has shown this one. Each bot is a net or the Monte Carlo agent
  async function botMove(me, c, opp) {
    if (opp.kind !== 'net') return mcMove(c, opp.budget, me);
    me.netName = opp.name; me.netBytes = opp.bytes; me.gpu = !!opp.gpu; me.sims = opp.sims || SIMS0;
    var m = await netMove(c, me, opp);
    opp.gpu = me.gpu; opp.sims = me.sims; // (the GPU failed: this bot goes on with the CPU)
    return m;
  }
  async function botsTurn(me) {
    me.busy = true;
    try {
      var mb = await botMove(me, SGO.B, me.bots[0]); if (cur !== me || mb === null) return;
      var mw = await botMove(me, SGO.W, me.bots[1]); if (cur !== me || mw === null) return;
      var rec = playTurn(SGO, me.g, mb, mw, me.place, me.mate); me.history.push([mb, mw]);
      post({ type: 'turn', id: me.id, rec: rec, state: view(me.g) });
      if (me.g.ended) netsIdle();
    } finally { me.busy = false; }
  }
  async function think() {
    var me = cur, id = me.id, c = me.aiColor;
    me.t0 = Date.now(); me.allow = null; // (the page's clock message for this turn sets the allowance)
    post({ type: 'thinking', id: id, frac: 0 });
    if (me.bots) { await botsTurn(me); return; }
    var m = me.opp.kind === 'net' ? await netMove(c, me) : await mcMove(c, me.opp.budget, me);
    if (cur !== me || m === null) return;
    cur.aiMove = m; post({ type: 'ready', id: id });
    maybeResolve();
  }
  function maybeResolve() {
    if (!cur || cur.aiMove === null || cur.userMove === null) return;
    var user = cur.userMove, ai = cur.aiMove;
    var m0 = cur.aiColor === SGO.B ? ai : user, m1 = cur.aiColor === SGO.B ? user : ai;
    var rec = playTurn(SGO, cur.g, m0, m1, cur.place, cur.mate);
    cur.history.push([m0, m1]); cur.aiMove = null; cur.userMove = null;
    post({ type: 'turn', id: cur.id, rec: rec, state: view(cur.g) });
    if (!cur.g.ended) think(); else if (!(rec.reason === 'pass')) netsIdle(); // (the game is over: its nets go after the idle time; after both passed a count may resume play)
  }
  return {
    handle: function (msg) {
      if (msg.type === 'init') { Z.wasm = msg.wasm; Z.helperSrc = msg.helperSrc; }
      else if (msg.type === 'gres') { var f = Z.wait[msg.seq]; if (f) { delete Z.wait[msg.seq]; f(msg); } }
      else if (msg.type === 'new') {
        SGO = ROOT.make(msg.size || 9);
        var place = placeOf(msg.rule, msg.mate) | (msg.px || 0); // (px: the place flags of a game beyond its rule and level, a puzzle's)
        cur = { id: msg.id, place: place, mate: !!msg.mate, g: SGO.newGame(), opp: msg.opp, aiColor: msg.aiColor, rng: new SGO.Rng(msg.seed),
          seen: new Set(), sims: msg.opp.sims || SIMS0, aiMove: null, userMove: null, history: [], netName: msg.opp.name, netBytes: msg.opp.bytes, gpu: !!msg.opp.gpu,
          bots: msg.bots && msg.bots.length === 2 ? msg.bots : null, busy: false };
        if (msg.init) { cur.g.k.set(msg.init.k); cur.g.s.set(msg.init.s); } // (a game from set stones: a sandbox over a puzzle)
        if (msg.opp.kind === 'net' && !cur.gpu) { try { loadNet(msg.opp.name, msg.opp.bytes); } catch (e) { post({ type: 'error', id: cur.id, message: String(e && e.message || e) }); cur = null; return; } }
        else netsIdle();
        // a restored game: replay its turns
        // (resumes: the turn counts after which the players resumed play instead of ending: the game goes on there)
        var rs = msg.resumes || [];
        (msg.history || []).forEach(function (t, u) { if (cur.g.ended) return; var k0 = keyOf(cur.g); if (cur.bots) { cur.seen.add(SGO.B + '|' + k0); cur.seen.add(SGO.W + '|' + k0); } else cur.seen.add(k0);
          playTurn(SGO, cur.g, t[0], t[1], place, msg.nmh ? 0 : cur.mate); cur.history.push(t); // (nmh: the turns before are a sandbox's, played without the checkmate count; the level's flags are in place)
          if (rs.indexOf(u + 1) >= 0) { cur.g.ended = false; cur.g.streak = 0; cur.g.passes = 0; } });
        cur.h0 = cur.history.length;
        post({ type: 'state', id: cur.id, state: view(cur.g) });
        if (!cur.g.ended) think();
      } else if (msg.type === 'move') {
        if (!cur || cur.bots || msg.id !== cur.id || cur.userMove !== null || cur.g.ended) return;
        var m = msg.move;
        if (m !== -1 && !(m >= 0 && m < SGO.N && cur.g.k[m] === SGO.EMPTY)) return;
        if (m >= 0 && (cur.place & 1024) && SGO.banned(cur.g.k, cur.aiColor === SGO.B ? SGO.W : SGO.B, m)) return; // (a suicide, under the ban: the page does not send one)
        cur.userMove = m; maybeResolve();
      } else if (msg.type === 'next') { // two bots: the page has shown their turn, the next one
        if (cur && cur.bots && msg.id === cur.id && !cur.g.ended && !cur.busy) think();
      } else if (msg.type === 'clock') { // the bot's time left at the start of this turn
        if (cur && msg.id === cur.id && typeof msg.left === 'number' && typeof msg.inc === 'number') cur.allow = allowance(msg.left, msg.inc);
      } else if (msg.type === 'judge') { // the end-game judgment of a position: the ownership of each point
        var E = ROOT.make(msg.size || 9), pl = placeOf(msg.rule, msg.cm) | (msg.px || 0), h = E.newGame(), rs2 = msg.resumes || [];
        if (msg.init) { h.k.set(msg.init.k); h.s.set(msg.init.s); }
        (msg.history || []).forEach(function (t, u) { E.turn(h, t[0], t[1], pl); if (rs2.indexOf(u + 1) >= 0) { h.ended = false; h.streak = 0; h.passes = 0; } });
        var own = E.ownership(h, pl, new E.Rng(msg.seed >>> 0), msg.n || 200);
        post({ type: 'judged', req: msg.req, own: Array.from(own) });
      } else if (msg.type === 'stop') { cur = null; netsIdle(); }
    }
  };
}
if (typeof module !== 'undefined' && module.exports) module.exports = { makeServer: makeServer, playTurn: playTurn, placeOf: placeOf, SITE_RULES: SITE_RULES };
