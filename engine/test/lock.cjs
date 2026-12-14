// The engine's test trace on the built WebAssembly module, through the page's binding (src/engine_wasm.js): the same
// procedure as the Rust program src/bin/sgo_lock.rs. The two outputs must be equal byte for byte.
//   node lock.cjs rules|site|play|search <scale> <engine.wasm> [hash]
// With `hash`, the trace's line count and a hash of its bytes are printed instead of the trace.
const fs = require('fs'), path = require('path');
const SGOW = new Function(fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'engine_wasm.js'), 'utf8') + '\nreturn SGOW;')();
const HASH = process.argv.indexOf('hash') > 0;
let SGO, ZS, h1 = 2166136261, h2 = 0x9747b28c, lines = 0;
const out = [];
const emit = (s) => {
  if (!HASH) { out.push(s); if (out.length > 2000) flush(); return; }
  for (let i = 0; i < s.length; i++) { const b = s.charCodeAt(i); h1 = Math.imul(h1 ^ b, 16777619); h2 = Math.imul(h2 ^ b, 16777619); }
  h1 = Math.imul(h1 ^ 10, 16777619); h2 = Math.imul(h2 ^ 10, 16777619); lines++;
};
const flush = () => { if (out.length) fs.writeSync(1, out.join('\n') + '\n'); out.length = 0; };
const arr = (a) => '[' + Array.from(a).join(', ') + ']';
const kstr = (k) => Array.from(k).join('');
const f32bits = (v) => { const f = Float32Array.from(v), u = new Uint32Array(f.buffer); let s = ''; for (let i = 0; i < u.length; i++) s += u[i].toString(16).padStart(8, '0'); return s; };
const dv = new DataView(new ArrayBuffer(8));
const f64bits = (x) => { dv.setFloat64(0, x); return dv.getUint32(0).toString(16).padStart(8, '0') + dv.getUint32(4).toString(16).padStart(8, '0'); };
function logText(log) {
  let o = '';
  for (const ev of log) {
    if (ev.e === 'conflict') o += ` C:${ev.i}:${ev.k}:${ev.why}`;
    else if (ev.e === 'cap') o += ` X:${ev.st}:${ev.t}:${ev.c}:${ev.how}:${ev.cells.join(',')}`;
    else if (ev.e === 'q') o += ` Q:${ev.st}:${ev.i}:${ev.k}`;
    else if (ev.e === 'stand') o += ev.why.r === 'c2' ? ` S:${ev.c}:${ev.cells.join(',')}:c2:${ev.why.q}:${ev.why.o}:${ev.why.oc.join(',')}` : ` S:${ev.c}:${ev.cells.join(',')}:block:${ev.why.f5}:${ev.why.by.join(',')}`;
    else if (ev.e === 'left') o += ` L:${ev.c}:${ev.cells.join(',')}`;
    else if (ev.e === 'end') o += ` E:${ev.why}`;
    // (ev.e === 'round': where a round begins, not in the trace)
  }
  return o;
}
const RULES = [[3, 20, 30], [4, 3, 20], [5, 20, 40], [5, 4, 30], [5, 1, 30], [7, 20, 20], [7, 1, 10], [9, 20, 20], [9, 4, 10], [9, 1, 10], [13, 20, 4], [19, 20, 1]];
// the site's rules (116: the suicide clause and the decoherence too; not the paper's; 244: and the ending by two double
// passes, with passes more often), traced by the Rust engine alone
const SITE = [[5, 116, 60], [7, 116, 30], [9, 116, 30], [13, 116, 6], [5, 244, 40], [9, 244, 12], [5, 1012, 40], [9, 1012, 12], [5, 2004, 40], [9, 2004, 12], [5, 32724, 40], [9, 32724, 12], [5, 65492, 40], [9, 65492, 12]]; // (1012: level 4; 2004: level 5; 32724: level 9; 65492: level 10, the game's rules now: src/bin/sgo_lock.rs)
function rules(scale, configs) {
  for (const [n, place, games] of configs) {
    const E = SGO.make(n);
    for (let game = 0; game < games * scale; game++) {
      const rng = new E.Rng(1000 * n + place * 7 + game + 1), g = E.newGame();
      while (!g.ended) {
        const emp = []; for (let i = 0; i < n * n; i++) if (g.k[i] === 0) emp.push(i);
        const pr = place & 128 ? 6 : 30;
        const pickmove = () => (emp.length === 0 || rng.below(pr) === 0) ? -1 : emp[rng.below(emp.length)];
        const m0 = pickmove(); const same = rng.below(5) === 0; const m1 = same ? m0 : pickmove();
        const t = g.next, log = [];
        E.turn(g, m0, m1, place, log);
        emit(`T ${n} ${place} ${game} ${t} ${m0} ${m1} K=${kstr(g.k)} S=${Array.from(g.s).join(',')} ${g.next} ${g.streak} ${g.ended ? 1 : 0} m=${E.margin(g.k)} t=${kstr(E.territory(g.k))} LOG=${logText(log)}`);
      }
    }
  }
}
function play(scale) {
  const configs = [[5, 20, 30], [5, 1, 10], [7, 20, 12], [9, 20, 12], [9, 4, 6], [9, 1, 6], [13, 20, 2], [4, 20, 10]];
  for (const [n, place, cases] of configs) {
    const E = SGO.make(n), B = E.B, W = E.W;
    for (let cs = 0; cs < cases * scale; cs++) {
      const rng = new E.Rng(77000 + 100 * n + place + 13 * cs), g = E.newGame();
      const depth = rng.below(3 * n);
      for (let d = 0; d < depth; d++) { if (g.ended) break; const m0 = E.randomMove(g.k, B, rng); const m1 = E.randomMove(g.k, W, rng); E.turn(g, m0, m1, place); }
      emit(`P ${n} ${place} ${cs} d=${depth} K=${kstr(g.k)} next=${g.next} ended=${g.ended ? 1 : 0}`);
      const pb = E.policyMoves(g.k, B), pw = E.policyMoves(g.k, W);
      emit(` pol B=${arr(pb)} W=${arr(pw)}`);
      const draws = []; for (let i = 0; i < 4; i++) { draws.push(E.randomMove(g.k, B, rng)); draws.push(E.randomMove(g.k, W, rng)); }
      emit(` rnd ${arr(draws)}`);
      if (g.ended) continue;
      const po = []; for (let i = 0; i < 3; i++) po.push(E.playout(g, place, rng));
      emit(` playout ${arr(po)}`);
      const own = E.ownership(g, place, new E.Rng(900 + cs), 12);
      emit(` own ${f32bits(own)}`);
      for (const [c, budget] of [[B, 0], [W, 0], [B, 2], [W, 3], [B, 5]]) {
        const k = E.policyMoves(g.k, c).length, done = k === 0 ? 0 : Math.min(5, k) * budget;
        const m = E.mcMove(g, c, budget, place, rng);
        emit(` mc c=${c} b=${budget} -> ${m} (${done} playouts)`);
      }
      const pol = new Float32Array(E.NA); for (let i = 0; i < E.N; i++) pol[i] = Math.abs(own[i]) + 0.01; pol[E.N] = 0.05;
      let tot = 0; for (let i = 0; i < E.NA; i++) tot += pol[i];
      for (let i = 0; i < E.NA; i++) pol[i] = pol[i] / tot;
      const p1 = E.pick(pol, false, rng), p2 = E.pick(pol, true, rng), p3 = E.pick(pol, true, rng);
      emit(` pick ${arr([p1, p2, p3])} rng=${rng.next()}`);
    }
  }
}
function stub(x, k) {
  const F = 22 * 81, NA = 82, bits = new Uint32Array(x.buffer, x.byteOffset, x.length), logits = new Float32Array(k * 2 * NA), value = new Float32Array(k);
  for (let j = 0; j < k; j++) {
    let h = 2166136261;
    for (let i = 0; i < F; i++) { const w = bits[j * F + i]; if (w !== 0) h = Math.imul(h ^ ((Math.imul(i, 40503) + w) >>> 0), 16777619) >>> 0; }
    for (let c = 0; c < 2; c++) for (let a = 0; a < NA; a++) { let u = Math.imul(h ^ (c * 131 + a + 1), 2246822519) >>> 0; u = (u ^ (u >>> 15)) >>> 0; logits[j * 2 * NA + c * NA + a] = ((u % 2001) - 1000) / 250; }
    value[j] = ((h % 2001) - 1000) / 1000;
  }
  return { logits, value };
}
async function search(scale) {
  const E = SGO, place = 20, B = E.B, W = E.W;
  for (let cs = 0; cs < 10 * scale; cs++) {
    const rng = new E.Rng(31000 + 17 * cs), g = E.newGame(), depth = rng.below(60);
    for (let d = 0; d < depth; d++) { if (g.ended) break; const m0 = E.randomMove(g.k, B, rng); const m1 = E.randomMove(g.k, W, rng); E.turn(g, m0, m1, place); }
    const sims = [40, 96, 200][cs % 3], batch = [8, 12, 16, 5][cs % 4];
    const s = new ZS.Search(E, place, rng); let fc = -1, fa = -1;
    if (cs % 5 === 3) { const pm = E.policyMoves(g.k, B); fc = cs % 2; fa = pm.length ? pm[pm.length >> 1] : 81; s.forceC = fc; s.forceA = fa; }
    let rounds = 0;
    const r = await s.run(g, sims, (x, k) => { rounds++; return Promise.resolve(stub(x, k)); }, batch, null, null);
    const nd = r.root, L = nd.L || 0, w = (a) => { let o = ''; for (let i = 0; i < L; i++) o += f64bits(a[i]); return o; };
    emit(`S ${cs} d=${depth} sims=${sims} batch=${batch} force=${fc},${fa} K=${kstr(g.k)} rounds=${rounds} value=${f64bits(r.value)} polB=${f32bits(r.polB)} polW=${f32bits(r.polW)} legal=${arr(L ? nd.legal : [])} N0=${arr(L ? nd.N0 : [])} N1=${arr(L ? nd.N1 : [])} W0=${L ? w(nd.W0) : ''} W1=${L ? w(nd.W1) : ''} rng=${rng.next()}`);
  }
}
(async () => {
  const part = process.argv[2], scale = +process.argv[3] || 1;
  const r = await SGOW.create(fs.readFileSync(process.argv[4])); SGO = r.SGO; ZS = r.ZS;
  if (part === 'rules') rules(scale, RULES); else if (part === 'site') rules(scale, SITE); else if (part === 'play') play(scale); else if (part === 'search') await search(scale);
  flush();
  if (HASH) console.log(part + ' ' + scale + ' ' + lines + ' ' + (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'));
})();
