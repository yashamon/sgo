// The sgoz nets in the browser: the forward pass in WebAssembly (wasm/net.wasm, built from engine/net in Rust; 128-bit SIMD), weights from a .zn file.
// A .zn file: 8 int32 (cin ch blocks gpool_every gch hc vh format), then the weights. Format 0: 16-bit floats. Format 1
// (tools/znet_q8.py, half the size): every weight array has, per output channel, a lowest value and a step (two
// float32), then one byte per weight; the bias arrays stay 16-bit floats. ZNet.weights(zn) gives float32 either way.
// ZNet.create(wasm (bytes or a compiled module), znBytes, maxBatch, side) -> a Promise of { run(x, nb) }: side the board's
// (9 when not given; the net is fully convolutional, one file serves every side), N = side * side; x = Float32Array
// [nb][22][N] (the engine's feature planes), returns { logits: Float32Array [nb][2][N + 1] (Black, White; index
// row*side+col, N = pass), value: Float32Array [nb] (Black's, tanh) }.
var ZNet = (function () {
  function halfToFloat(u16, out, off) {
    for (var i = 0; i < u16.length; i++) { var h = u16[i], s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
      out[off + i] = e === 0 ? s * f * 5.960464477539063e-8 : (e === 31 ? (f ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + f / 1024)); }
  }
  function half(h) { var s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff; return e === 0 ? s * f * 5.960464477539063e-8 : (e === 31 ? (f ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + f / 1024)); }
  // the arrays of a net in the file's order, [length, output channels] (0 output channels: a bias array); the output
  // channel is the last index of every weight array
  function layout(hdr) {
    var cin = hdr[0], ch = hdr[1], nblk = hdr[2], gpe = hdr[3], gch = hdr[4], hc = hdr[5], vh = hdr[6], L = [];
    function w(n, cout) { L.push([n, cout]); L.push([cout, 0]); }
    w(9 * cin * ch, ch);
    for (var i = 0; i < nblk; i++) { w(9 * ch * ch, ch); if (gpe && (i + 1) % gpe === 0) { w(9 * ch * gch, gch); w(3 * gch * ch, ch); } w(9 * ch * ch, ch); }
    w(ch * hc, hc); w(3 * hc * hc, hc); w(hc * 2, 2); w(3 * hc * 2, 2); w(ch * hc, hc); w(3 * hc * vh, vh); w(vh, 1);
    return L;
  }
  function weights(zn) {
    var hdr = new Int32Array(zn.buffer.slice(zn.byteOffset, zn.byteOffset + 32)), out, o = 32, p = 0, i;
    if (hdr[7] !== 1) { var u16 = new Uint16Array(zn.buffer.slice(zn.byteOffset + 32, zn.byteOffset + zn.byteLength)); out = new Float32Array(u16.length); halfToFloat(u16, out, 0); return out; }
    var L = layout(hdr), total = 0, dv = new DataView(zn.buffer, zn.byteOffset, zn.byteLength);
    for (i = 0; i < L.length; i++) total += L[i][0];
    out = new Float32Array(total);
    for (var t = 0; t < L.length; t++) { var n = L[t][0], cout = L[t][1];
      if (!cout) { for (i = 0; i < n; i++, o += 2) out[p++] = half(dv.getUint16(o, true)); continue; }
      var lo = new Float32Array(cout), st = new Float32Array(cout);
      for (i = 0; i < cout; i++, o += 8) { lo[i] = dv.getFloat32(o, true); st[i] = dv.getFloat32(o + 4, true); }
      for (i = 0; i < n; i++) { var c = i % cout; out[p++] = lo[c] + st[c] * zn[o + i]; }
      o += n; }
    if (o !== zn.byteLength) throw new Error('net file: ' + zn.byteLength + ' bytes, read ' + o);
    return out;
  }
  function create(wasm, zn, maxBatch, side) { // asynchronous: browsers refuse to compile large modules synchronously on the page's thread
    var p = wasm instanceof WebAssembly.Module ? WebAssembly.instantiate(wasm, {}) : WebAssembly.instantiate(wasm, {}).then(function (r) { return r.instance; });
    return p.then(function (inst) { return build(inst, zn, maxBatch, side || 9); });
  }
  function build(inst, zn, maxBatch, side) {
    var ex = inst.exports, mem = ex.memory, N = side * side, NA2 = 2 * (N + 1);
    var hdr = new Int32Array(zn.buffer.slice(zn.byteOffset, zn.byteOffset + 32)), cin = hdr[0], ch = hdr[1], hc = hdr[5];
    // what the module has room for: 32 blocks, a value head of 256, and sizes its arithmetic holds
    if (!(cin > 0 && cin <= 64 && ch > 0 && ch <= 512 && hdr[2] >= 0 && hdr[2] <= 32 && hdr[3] >= 0 && hdr[4] >= 0 && hdr[4] <= 512 && hc > 0 && hc <= 512 && hdr[6] > 0 && hdr[6] <= 256)) throw new Error('net file: not a net this page can run');
    var Wt = weights(zn), nf = Wt.length, need = (nf + 8) * 4 + (maxBatch * N + 4) * (cin + 9 * Math.max(ch, cin) + 4 * ch + 2 * hc) * 4 + (4 << 20);
    var wp = ex.weights_ptr(nf + 8);
    var have = mem.buffer.byteLength, want = wp + need; if (want > have) mem.grow(Math.ceil((want - have) / 65536));
    hdr[7] = 0; new Int32Array(mem.buffer).set(hdr, wp >> 2); // the forward pass reads float32 weights whatever the file's format
    new Float32Array(mem.buffer).set(Wt, (wp >> 2) + 8);
    var used = ex.init(wp, maxBatch, side); if (used !== nf + 8) throw new Error('weights: ' + (nf + 8) + ' floats, the net reads ' + used);
    if (ex.heap_top() > mem.buffer.byteLength) throw new Error('wasm memory');
    var X = new Float32Array(mem.buffer, ex.in_ptr(), maxBatch * N * cin), L = new Float32Array(mem.buffer, ex.logits_ptr(), maxBatch * NA2), V = new Float32Array(mem.buffer, ex.value_ptr(), maxBatch);
    return { cin: cin, maxBatch: maxBatch, side: side, run: function (x, nb) {
      for (var b = 0; b < nb; b++) { var xo = b * cin * N, Xo = b * N * cin;
        for (var c = 0; c < cin; c++) for (var p = 0; p < N; p++) X[Xo + p * cin + c] = x[xo + c * N + p]; }
      ex.forward(nb);
      var v = new Float32Array(nb); for (var i = 0; i < nb; i++) v[i] = Math.tanh(V[i]);
      return { logits: L.slice(0, nb * NA2), value: v };
    } };
  }
  // the helper worker's message handler: 'load' a net (for a board side), 'eval' a share of leaves (replies { id, logits,
  // value } or { id, err }), 'drop' the net. A share is a few positions, so the helper's net holds HB at a time (its
  // memory grows with that); the net before is let go before the next is made, so the two are never held together
  function helper(self) {
    var net = null, ready = Promise.resolve(), F = 22 * 81, NA2 = 164, HB = 4, loads = 0;
    self.onmessage = function (e) {
      var m = e.data;
      if (m.type === 'drop') { loads++; net = null; ready = Promise.resolve(); }
      else if (m.type === 'load') { var sd = m.side || 9, mine = ++loads; net = null;
        ready = create(m.wasm, m.bytes, HB, sd).then(function (z) { if (mine === loads) { net = z; F = 22 * sd * sd; NA2 = 2 * (sd * sd + 1); } }, function () { if (mine === loads) net = null; }); }
      else if (m.type === 'eval') ready.then(function () {
        try { if (!net) throw new Error('no net');
          var L = new Float32Array(m.nb * NA2), V = new Float32Array(m.nb);
          for (var s = 0; s < m.nb; s += HB) { var nb = Math.min(HB, m.nb - s), r = net.run(m.x.subarray(s * F, (s + nb) * F), nb); L.set(r.logits, s * NA2); V.set(r.value, s); }
          self.postMessage({ id: m.id, logits: L, value: V }, [L.buffer, V.buffer]);
        } catch (err) { self.postMessage({ id: m.id, err: String(err) }); } });
    };
  }
  return { create: create, helper: helper, weights: weights, layout: layout };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ZNet;
