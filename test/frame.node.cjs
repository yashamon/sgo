// The nets' agents see the board from their own side:   node test/frame.node.cjs
// The rules treat the colors alike, so a bot or the coach is shown the board as Black, the colors exchanged when it
// plays White (src/server.js netMove, src/coach.js; SGO.swapped). Then it plays and judges alike with either color,
// whatever leaning its net has. Checked with a net of made-up weights, which leans as it likes:
//   1. the engine: a game and the same game with the colors exchanged (each turn's two moves exchanged) go through
//      the same displays, colors exchanged, stamps the same;
//   2. the bot: playing White in a game, it chooses the move it chooses playing Black in the exchanged game;
//   3. the coach: its advice to White in a game is its advice to Black in the exchanged game; its analysis of a
//      position mirrors its analysis of the exchanged one (the two sides' spreads exchanged, the value negated);
//      3b. the game analysis: a step a turn, each side's top moves and their values against the other's first choice;
//   4. the count's playouts: a position and its exchange end with the owners exchanged.
const fs = require('fs'), path = require('path');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const SGOW = new Function(src('engine_wasm.js') + '\nreturn SGOW;')(), ZNet = new Function(src('znet.js') + '\nreturn ZNet;')();
const ENG = SGOW.createSync(fs.readFileSync(path.join(__dirname, '..', 'src', 'wasm', 'engine.wasm'))), SGO = ENG.SGO, ZS = ENG.ZS;
const NETWASM = fs.readFileSync(path.join(__dirname, '..', 'src', 'wasm', 'net.wasm'));
const SRV = new Function('ZS', 'ZNet', src('server.js') + '\nreturn { makeServer: makeServer, placeOf: placeOf, SITE_RULES: SITE_RULES };')(ZS, ZNet);
const COACH = new Function('SGO', 'ZS', 'ZNet', src('coach.js') + '\nreturn { makeCoach: makeCoach, netJudge: netJudge, policyJudge: policyJudge };')(SGO, ZS, ZNet);
let failed = 0, ran = 0;
const ok = (c, what) => { ran++; if (!c) { failed++; console.log('FAIL  ' + what); } };
let seed = 20261211; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
function madeUp() { // the layout of the real nets, small, with weights of no meaning: a net that leans as it likes
  const hdr = [22, 16, 3, 2, 8, 8, 16, 0], L = ZNet.layout(hdr); let n = 0; L.forEach((a) => { n += a[0]; });
  const buf = new Uint8Array(32 + 2 * n), dv = new DataView(buf.buffer); hdr.forEach((v, i) => dv.setInt32(4 * i, v, true));
  for (let i = 0; i < n; i++) dv.setUint16(32 + 2 * i, (rnd() < 0.5 ? 0x8000 : 0) | ((9 + Math.floor(rnd() * 5)) << 10) | Math.floor(rnd() * 1024), true);
  return buf;
}
const NET = madeUp(), S = SGO, PLACE = SRV.placeOf('D', SRV.SITE_RULES);
// a game of random moves (no suicide), a third of its turns conflicts (the Ko clause and the capture at a conflict act
// there), and the same game with each turn's moves exchanged
function randomGame(turns) {
  const g = S.newGame(), h = [];
  for (let t = 0; t < turns && !g.ended; t++) {
    const pick = (c) => { if (rnd() < 0.05) return -1; for (let k = 0; k < 50; k++) { const p = Math.floor(rnd() * S.N); if (!g.k[p] && !S.banned(g.k, c, p)) return p; } return -1; };
    const b = pick(1), m = [b, b >= 0 && rnd() < 0.3 && !S.banned(g.k, 2, b) ? b : pick(2)]; h.push(m); S.turn(g, m[0], m[1], PLACE); g.ended = false;
  }
  return h;
}
const swapH = (h) => h.map(([b, w]) => [w, b]);
const sameRec = (a, b) => JSON.stringify(a) === JSON.stringify(b);
(async () => {
  // 1. the engine
  for (let r = 0; r < 20; r++) {
    const h = randomGame(30), g1 = S.newGame(), g2 = S.newGame(); let same = true;
    for (const [b, w] of h) { S.turn(g1, b, w, PLACE); S.turn(g2, w, b, PLACE); g1.ended = g2.ended = false;
      const x = S.swapped(g1); if (x.k.join() !== g2.k.join() || x.s.join() !== g2.s.join()) same = false; }
    ok(same, 'game ' + r + ': the exchanged game goes through the exchanged displays');
  }
  // 2. the bot: White in a game, Black in the exchanged game, the same seed
  async function botMove(history, aiColor) {
    const got = [], srv = SRV.makeServer(S, (m) => got.push(m));
    srv.handle({ type: 'init', wasm: NETWASM, helperSrc: null });
    srv.handle({ type: 'new', id: 1, rule: 'D', size: 9, aiColor, seed: 77, history, resumes: [], mate: SRV.SITE_RULES, opp: { kind: 'net', name: 'made-up', bytes: NET, sims: 48, rm: { k: 8, gamma: 0.2, mode: 3 } } });
    const t0 = Date.now(); while (!got.some((m) => m.type === 'ready' || m.type === 'error') && Date.now() - t0 < 60000) await new Promise((r) => setTimeout(r, 5));
    const log = got.find((m) => m.type === 'botlog'); srv.handle({ type: 'stop' });
    return log ? log.line.replace(/^t\d+ [BW] /, '') : 'none: ' + JSON.stringify(got.filter((m) => m.type === 'error'));
  }
  for (let r = 0; r < 6; r++) {
    const h = randomGame(4 + 6 * r), w = await botMove(h, 2), b = await botMove(swapH(h), 1);
    ok(w === b && !/^none/.test(w), 'position ' + r + ': the bot as White plays as it does as Black in the exchanged game: ' + w + ' | ' + b);
  }
  // 3. the coach
  const coach = (() => { const got = [], c = COACH.makeCoach((m) => got.push(m)); c.handle({ type: 'init', wasm: NETWASM }); c.handle({ type: 'load', name: 'made-up', bytes: NET, side: 9 });
    return async (msg) => { const n0 = got.length; c.handle(msg); const t0 = Date.now(); while (got.length === n0 && Date.now() - t0 < 60000) await new Promise((r) => setTimeout(r, 5)); return got[got.length - 1]; }; })();
  for (let r = 0; r < 4; r++) {
    const h = randomGame(6 + 5 * r), k = S.newGame(); h.forEach(([b, w]) => { S.turn(k, b, w, PLACE); k.ended = false; });
    let move = -1; for (let p = 0; p < S.N; p++) if (!k.k[p] && !S.banned(k.k, 2, p) && !S.banned(k.k, 1, p)) { move = p; break; }
    const a = await coach({ type: 'advise', id: 10 + r, place: PLACE, color: S.W, history: h, resumes: [], move, sims: 48, seed: 5 });
    const b = await coach({ type: 'advise', id: 20 + r, place: PLACE, color: S.B, history: swapH(h), resumes: [], move, sims: 48, seed: 5 });
    const strip = (res) => res && res.result && { qBest: res.result.qBest, qMove: res.result.qMove, isBest: res.result.isBest, opp: res.result.opp.map((o) => [o.a, o.share, o.q]) };
    ok(a && b && a.type === 'advise' && sameRec(strip(a), strip(b)), 'position ' + r + ': the coach\'s advice to White is its advice to Black in the exchanged game');
    const x = await coach({ type: 'analyse', id: 30 + r, place: PLACE, history: h, resumes: [], upto: h.length, sims: 64, seed: 9 });
    const y = await coach({ type: 'analyse', id: 40 + r, place: PLACE, history: swapH(h), resumes: [], upto: h.length, sims: 64, seed: 9 });
    ok(x.result && y.result && sameRec(x.result.B, y.result.W) && sameRec(x.result.W, y.result.B) && Math.abs(x.result.value + y.result.value) < 1e-9,
      'position ' + r + ': the analysis of the exchanged position is mirrored: the spreads exchanged, the value negated (' + (x.result && x.result.value) + ', ' + (y.result && y.result.value) + ')');
  }
  // 3b. the game analysis (the page's Analyse game): a step a turn; each side's top moves, the first its best, each with
  // its value when the other side plays its own first choice; the two first choices against each other have one
  // value; an analysis taken up again (from) goes on after the turns it has
  {
    const got = [], c = COACH.makeCoach((m) => got.push(m)); c.handle({ type: 'init', wasm: NETWASM }); c.handle({ type: 'load', name: 'made-up', bytes: NET, side: 9 });
    const fga = async (msg) => { const n0 = got.length; c.handle(msg); const t0 = Date.now(); while (!got.slice(n0).some((m) => m.id === msg.id && (m.type === 'fga' || m.type === 'error')) && Date.now() - t0 < 120000) await new Promise((r) => setTimeout(r, 5)); return got.slice(n0).filter((m) => m.id === msg.id); };
    const h = randomGame(9), live = (() => { const g = S.newGame(); let n = 0; for (const [b, w] of h) { if (g.ended) break; S.turn(g, b, w, PLACE); n++; } return { n: g.ended ? n - 1 : n, ended: g.ended }; })(); // (the turns with a position before them that is not over)
    const all = await fga({ type: 'fga', id: 71, place: PLACE, history: h, resumes: [], sims: 48, seed: 3 });
    const steps = all.filter((m) => m.type === 'fgastep').map((m) => m.step), end = all[all.length - 1];
    ok(end && end.type === 'fga' && steps.length >= Math.min(h.length, live.n) && steps.every((x, i) => x.t === i + 1), 'the game analysis: a step a turn, in order (' + steps.length + ' of ' + h.length + ')');
    const sides = steps.flatMap((x) => [[x.B, x.W], [x.W, x.B]]).concat(end && end.result.end && end.result.end.B ? [[end.result.end.B, end.result.end.W], [end.result.end.W, end.result.end.B]] : []);
    ok(sides.length > 0 && sides.every(([e, o]) => e.top.length >= 1 && e.top.length <= 3 && e.top[0].a === e.best && e.vs === o.best && e.top.every((x, j) => x.share > 0 && x.share <= 1 && (!j || x.share <= e.top[j - 1].share) && typeof x.qt === 'number' && x.qt >= -1.0001 && x.qt <= 1.0001)),
      'each side\'s top moves: the first its best, by their visits, each with a value against the other side\'s first choice');
    ok(sides.every(([e, o]) => Math.abs(e.top[0].qt + o.top[0].qt) < 1e-9), 'the two first choices against each other: one value, a side\'s the negative of the other\'s');
    ok(live.ended || !!(end && end.result.end && end.result.end.B && typeof end.result.end.vB === 'number'), 'the position after the last turn: both sides too');
    const more = await fga({ type: 'fga', id: 72, place: PLACE, history: h, resumes: [], from: 6, sims: 48, seed: 3 }), ms = more.filter((m) => m.type === 'fgastep');
    ok(more.length && more[more.length - 1].type === 'fga' && (steps.length <= 6 ? !ms.length : ms[0].step.t === 7 && ms.length === steps.length - 6), 'taken up again after six turns: it goes on from the seventh');
  }
  // 4. the count's playouts by the policy (the net's moves alone), a position and its exchange
  const z = await ZNet.create(NETWASM, NET, 16, 9), evaluate = (x, k) => { const L = new Float32Array(k * 2 * S.NA), V = new Float32Array(k);
    for (let s = 0; s < k; s += 16) { const nb = Math.min(16, k - s), r = z.run(x.subarray(s * ZS.NF * S.N, (s + nb) * ZS.NF * S.N), nb); L.set(r.logits, s * 2 * S.NA); V.set(r.value, s); }
    return Promise.resolve({ logits: L, value: V }); };
  for (let r = 0; r < 3; r++) {
    const h = randomGame(20 + 5 * r), g = S.newGame(); h.forEach(([b, w]) => { S.turn(g, b, w, PLACE); g.ended = false; });
    const o1 = await COACH.policyJudge(S, ZS, evaluate, g, PLACE, new S.Rng(3), 4), o2 = await COACH.policyJudge(S, ZS, evaluate, S.swapped(g), PLACE, new S.Rng(3), 4);
    ok(Array.from(o1).every((v, p) => Math.abs(v + o2[p]) < 1e-9), 'position ' + r + ': the count\'s playouts of the exchanged position end with the owners exchanged');
  }
  console.log(failed ? failed + ' of ' + ran + ' failed' : 'all ' + ran + ' passed');
  process.exit(failed ? 1 : 0);
})();
