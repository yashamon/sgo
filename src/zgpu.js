// The sgoz nets on the GPU (WebGPU): the forward pass of wasm/net.wasm (engine/net) as compute shaders, f32, activations [b][c][N].
// ZGpu.create(znBytes, maxBatch, side) -> a Promise of { run(x, nb) -> Promise of { logits, value }, info } or null when
// this browser has no usable WebGPU adapter (none, a software fallback, or an error).  Same input and output as ZNet:
// side the board's (9 when not given), N = side * side; the shaders are written for that side.
var ZGpu = (function () {
  var WG = 64;
  var COMMON = 'struct Nb { nb: u32 };\n';
  function shaders(side) { // the shaders for one board side: N its points, NA its points and the pass
  var N = side * side, NA = N + 1, GS = ((side - 14) / 10).toFixed(6);
  // conv: out[b][co][p] = act(bias[co] + sum_{tap,ci} in[b][ci][src(p,tap)] W[(tap*cin+ci)*cout+co]); ks 1 or 3;
  // mode 0 none, 1 relu, 2 relu(x + res[b][co][p])
  var CONV = COMMON + `
struct P { cin: u32, cout: u32, ks: u32, mode: u32 };
@group(0) @binding(0) var<uniform> pr: P;
@group(0) @binding(1) var<uniform> nbu: Nb;
@group(0) @binding(2) var<storage, read> inp: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<f32>;
@group(0) @binding(4) var<storage, read> bias: array<f32>;
@group(0) @binding(5) var<storage, read_write> outp: array<f32>;
@group(0) @binding(6) var<storage, read> res: array<f32>;
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) nw: vec3<u32>) {
  let i = gid.x + gid.y * nw.x * ${WG}u;
  if (i >= nbu.nb * pr.cout * ${N}u) { return; }
  let p = i % ${N}u; let co = (i / ${N}u) % pr.cout; let b = i / (${N}u * pr.cout);
  var s = bias[co];
  let ib = b * pr.cin * ${N}u;
  if (pr.ks == 1u) {
    for (var ci = 0u; ci < pr.cin; ci++) { s += inp[ib + ci * ${N}u + p] * w[ci * pr.cout + co]; }
  } else {
    let y = i32(p / ${side}u); let x = i32(p % ${side}u);
    for (var t = 0u; t < 9u; t++) {
      let yy = y + i32(t / 3u) - 1; let xx = x + i32(t % 3u) - 1;
      if (yy < 0 || yy > ${side - 1} || xx < 0 || xx > ${side - 1}) { continue; }
      let src = u32(yy * ${side} + xx); let wb = t * pr.cin * pr.cout + co;
      for (var ci = 0u; ci < pr.cin; ci++) { s += inp[ib + ci * ${N}u + src] * w[wb + ci * pr.cout]; }
    }
  }
  if (pr.mode == 2u) { s += res[i]; }
  if (pr.mode >= 1u) { s = max(s, 0.0); }
  outp[i] = s;
}`;
  // global pooling: g[b][0..c) mean, [c..2c) mean * (side - 14) / 10, [2c..3c) max
  var GPOOL = COMMON + `
struct P { c: u32 };
@group(0) @binding(0) var<uniform> pr: P;
@group(0) @binding(1) var<uniform> nbu: Nb;
@group(0) @binding(2) var<storage, read> inp: array<f32>;
@group(0) @binding(3) var<storage, read_write> g: array<f32>;
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x; if (i >= nbu.nb * pr.c) { return; }
  let c = i % pr.c; let b = i / pr.c; let base = i * ${N}u;
  var s = 0.0; var m = -1e30;
  for (var p = 0u; p < ${N}u; p++) { let v = inp[base + p]; s += v; m = max(m, v); }
  s = s / ${N}.0; let o = b * 3u * pr.c;
  g[o + c] = s; g[o + pr.c + c] = s * ${GS}; g[o + 2u * pr.c + c] = m;
}`;
  // dense: y[b][n] = act(bias[n] + sum_k x[b][k] W[k][n])
  var DENSE = COMMON + `
struct P { k: u32, n: u32, relu: u32 };
@group(0) @binding(0) var<uniform> pr: P;
@group(0) @binding(1) var<uniform> nbu: Nb;
@group(0) @binding(2) var<storage, read> x: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<f32>;
@group(0) @binding(4) var<storage, read> bias: array<f32>;
@group(0) @binding(5) var<storage, read_write> y: array<f32>;
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x; if (i >= nbu.nb * pr.n) { return; }
  let n = i % pr.n; let b = i / pr.n;
  var s = bias[n];
  for (var k = 0u; k < pr.k; k++) { s += x[b * pr.k + k] * w[k * pr.n + n]; }
  if (pr.relu == 1u) { s = max(s, 0.0); }
  y[i] = s;
}`;
  // t[b][c][p] = act(t[b][c][p] + v[b][c])
  var ADDV = COMMON + `
struct P { c: u32, relu: u32 };
@group(0) @binding(0) var<uniform> pr: P;
@group(0) @binding(1) var<uniform> nbu: Nb;
@group(0) @binding(2) var<storage, read_write> t: array<f32>;
@group(0) @binding(3) var<storage, read> v: array<f32>;
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) nw: vec3<u32>) {
  let i = gid.x + gid.y * nw.x * ${WG}u; if (i >= nbu.nb * pr.c * ${N}u) { return; }
  var s = t[i] + v[i / ${N}u];
  if (pr.relu == 1u) { s = max(s, 0.0); }
  t[i] = s;
}`;
  // logits[b][c*NA + p] = pt[b][c][p], logits[b][c*NA + N] = pass[b][c]
  var ASM = COMMON + `
@group(0) @binding(1) var<uniform> nbu: Nb;
@group(0) @binding(2) var<storage, read> pt: array<f32>;
@group(0) @binding(3) var<storage, read> ps: array<f32>;
@group(0) @binding(4) var<storage, read_write> lg: array<f32>;
@compute @workgroup_size(${WG}) fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x; if (i >= nbu.nb * ${2 * NA}u) { return; }
  let b = i / ${2 * NA}u; let r = i % ${2 * NA}u; let c = r / ${NA}u; let p = r % ${NA}u;
  if (p == ${N}u) { lg[i] = ps[b * 2u + c]; } else { lg[i] = pt[(b * 2u + c) * ${N}u + p]; }
}`;
  return { CONV: CONV, GPOOL: GPOOL, DENSE: DENSE, ADDV: ADDV, ASM: ASM, N: N, NA2: 2 * NA };
  }
  async function adapter() {
    if (typeof navigator === 'undefined' || !navigator.gpu) return null;
    var a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) return null;
    var info = a.info || {};
    if (!self.ZGPU_ALLOW_SOFTWARE && (a.isFallbackAdapter || info.isFallbackAdapter || info.architecture === 'swiftshader')) return null; // a software GPU is slower than the CPU path
    return a;
  }
  async function create(zn, maxBatch, side) {
    var a = await adapter(); if (!a) return null;
    var dev = await a.requestDevice();
    try { return build(a, dev, zn, maxBatch, side || 9); } catch (e) { try { dev.destroy(); } catch (x) {} throw e; } // (a net that cannot be written gives its device back)
  }
  function build(a, dev, zn, maxBatch, side) {
    var SH = shaders(side), CONV = SH.CONV, GPOOL = SH.GPOOL, DENSE = SH.DENSE, ADDV = SH.ADDV, ASM = SH.ASM, N = SH.N, NA2 = SH.NA2;
    var lost = false; dev.lost.then(function () { lost = true; });
    var hdr = new Int32Array(zn.buffer.slice(zn.byteOffset, zn.byteOffset + 32)), cin = hdr[0], ch = hdr[1], nblk = hdr[2], gpe = hdr[3], gch = hdr[4], hc = hdr[5], vh = hdr[6];
    var W = ZNet.weights(zn), o = 0; // float32, from either format of the file (znet.js)
    var SU = GPUBufferUsage.STORAGE, CD = GPUBufferUsage.COPY_DST, CS = GPUBufferUsage.COPY_SRC;
    function buf(n, usage) { return dev.createBuffer({ size: Math.max(16, ((n * 4 + 15) >> 4) << 4), usage: usage }); }
    function take(n) { var b = buf(n, SU | CD); dev.queue.writeBuffer(b, 0, W, o, n); o += n; return b; }
    function uni(arr) { var b = buf(4, GPUBufferUsage.UNIFORM | CD); dev.queue.writeBuffer(b, 0, new Uint32Array(arr.concat([0, 0, 0, 0]).slice(0, 4))); return b; }
    var L = { stemW: take(9 * cin * ch), stemB: take(ch), blk: [] };
    for (var i = 0; i < nblk; i++) { var k = { w1: take(9 * ch * ch), b1: take(ch) };
      if (gpe && (i + 1) % gpe === 0) { k.wg = take(9 * ch * gch); k.bg = take(gch); k.wf = take(3 * gch * ch); k.bf = take(ch); }
      k.w2 = take(9 * ch * ch); k.b2 = take(ch); L.blk.push(k); }
    L.p1W = take(ch * hc); L.p1B = take(hc); L.pgW = take(3 * hc * hc); L.pgB = take(hc); L.p2W = take(hc * 2); L.p2B = take(2); L.ppW = take(3 * hc * 2); L.ppB = take(2);
    L.v1W = take(ch * hc); L.v1B = take(hc); L.vf1W = take(3 * hc * vh); L.vf1B = take(vh); L.vf2W = take(vh); L.vf2B = take(1);
    if (o !== W.length) throw new Error('weights: ' + W.length + ' floats, the net reads ' + o);
    var M = maxBatch * N, cm = Math.max(ch, cin);
    var X = buf(M * cin, SU | CD), H0 = buf(M * cm, SU), H1 = buf(M * cm, SU), T = buf(M * ch, SU), G = buf(M * gch, SU), gv = buf(maxBatch * 3 * cm, SU), gv2 = buf(maxBatch * cm, SU);
    var Pl = buf(M * hc, SU), Vl = buf(M * hc, SU), PT = buf(M * 2, SU), PS = buf(maxBatch * 2, SU), hid = buf(maxBatch * vh, SU), VAL = buf(maxBatch, SU | CS), LG = buf(maxBatch * NA2, SU | CS);
    var dummy = buf(4, SU), NB = buf(4, GPUBufferUsage.UNIFORM | CD);
    var RB = dev.createBuffer({ size: maxBatch * (NA2 + 1) * 4, usage: GPUBufferUsage.MAP_READ | CD });
    var pipes = {};
    function pipe(name, code) { return pipes[name] || (pipes[name] = dev.createComputePipeline({ layout: 'auto', compute: { module: dev.createShaderModule({ code: code }), entryPoint: 'main' } })); }
    var steps = []; // { p, bg, per: threads per position }
    function step(name, code, params, bufs, per) {
      var p = pipe(name, code), ents = [];
      if (params) ents.push({ binding: 0, resource: { buffer: uni(params) } });
      ents.push({ binding: 1, resource: { buffer: NB } });
      bufs.forEach(function (b, j) { ents.push({ binding: 2 + j, resource: { buffer: b } }); });
      steps.push({ p: p, bg: dev.createBindGroup({ layout: p.getBindGroupLayout(0), entries: ents }), per: per });
    }
    function conv(inb, ci, w, b, out, co, ks, mode, res) { step('conv', CONV, [ci, co, ks, mode], [inb, w, b, out, res || dummy], co * N); }
    function gpool(inb, c, out) { step('gpool', GPOOL, [c], [inb, out], c); }
    function dense(x, k, w, b, y, n, relu) { step('dense', DENSE, [k, n, relu ? 1 : 0], [x, w, b, y], n); }
    function addv(t, c, v, relu) { step('addv', ADDV, [c, relu ? 1 : 0], [t, v], c * N); }
    conv(X, cin, L.stemW, L.stemB, H0, ch, 3, 1);
    var h = H0, h2 = H1;
    L.blk.forEach(function (k) {
      conv(h, ch, k.w1, k.b1, T, ch, 3, 1);
      if (k.wg) { conv(h, ch, k.wg, k.bg, G, gch, 3, 1); gpool(G, gch, gv); dense(gv, 3 * gch, k.wf, k.bf, gv2, ch, false); addv(T, ch, gv2, false); }
      conv(T, ch, k.w2, k.b2, h2, ch, 3, 2, h); var s = h; h = h2; h2 = s;
    });
    conv(h, ch, L.p1W, L.p1B, Pl, hc, 1, 1); gpool(Pl, hc, gv); dense(gv, 3 * hc, L.pgW, L.pgB, gv2, hc, false);
    dense(gv, 3 * hc, L.ppW, L.ppB, PS, 2, false); addv(Pl, hc, gv2, true); conv(Pl, hc, L.p2W, L.p2B, PT, 2, 1, 0);
    conv(h, ch, L.v1W, L.v1B, Vl, hc, 1, 1); gpool(Vl, hc, G); dense(G, 3 * hc, L.vf1W, L.vf1B, hid, vh, true); dense(hid, vh, L.vf2W, L.vf2B, VAL, 1, false);
    step('asm', ASM, null, [PT, PS, LG], NA2);
    var XT = new Float32Array(maxBatch * cin * N), chain = Promise.resolve();
    function run1(x, nb) {
      if (lost) return Promise.reject(new Error('the GPU device was lost'));
      XT.set(x.subarray(0, nb * cin * N)); dev.queue.writeBuffer(X, 0, XT, 0, nb * cin * N); dev.queue.writeBuffer(NB, 0, new Uint32Array([nb, 0, 0, 0]));
      var enc = dev.createCommandEncoder(), pass = enc.beginComputePass();
      steps.forEach(function (s) { var n = Math.ceil(nb * s.per / WG), gx = Math.min(n, 32768), gy = Math.ceil(n / gx); pass.setPipeline(s.p); pass.setBindGroup(0, s.bg); pass.dispatchWorkgroups(gx, gy); });
      pass.end(); enc.copyBufferToBuffer(LG, 0, RB, 0, nb * NA2 * 4); enc.copyBufferToBuffer(VAL, 0, RB, maxBatch * NA2 * 4, nb * 4);
      dev.queue.submit([enc.finish()]);
      return RB.mapAsync(GPUMapMode.READ).then(function () {
        var all = new Float32Array(RB.getMappedRange()), logits = all.slice(0, nb * NA2), v = new Float32Array(nb);
        for (var i = 0; i < nb; i++) v[i] = Math.tanh(all[maxBatch * NA2 + i]);
        RB.unmap(); return { logits: logits, value: v };
      });
    }
    function run(x, nb) { // one batch at a time: the read-back buffer is shared
      var outs = []; var p = chain.then(function () {
        var q = Promise.resolve();
        for (var s0 = 0; s0 < nb; s0 += maxBatch) (function (s0) { var k = Math.min(maxBatch, nb - s0); q = q.then(function () { return run1(x.subarray(s0 * cin * N), k).then(function (r) { outs.push(r); }); }); })(s0);
        return q.then(function () { if (outs.length === 1) return outs[0]; var lg = new Float32Array(nb * NA2), v = new Float32Array(nb), a = 0;
          outs.forEach(function (r) { lg.set(r.logits, a * NA2); v.set(r.value, a); a += r.value.length; }); return { logits: lg, value: v }; });
      });
      chain = p.then(null, function () {}); return p;
    }
    var info = a.info || {};
    return { run: run, maxBatch: maxBatch, side: side, gpu: true, info: (info.vendor || '') + ' ' + (info.architecture || '') + ' ' + (info.description || ''), destroy: function () { try { dev.destroy(); } catch (e) {} } };
  }
  return { create: create, adapter: adapter };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ZGpu;
