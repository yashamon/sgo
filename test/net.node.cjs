// The forward pass of the nets (src/wasm/net.wasm, built from engine/net):   node test/net.node.cjs [net.wasm]
// A small net of fixed made-up weights (the layout of the real ones: 22 planes in, residual blocks with global pooling,
// the policy and value heads) runs on fixed inputs, on board sides 5, 9, 13 and 19, one position at a time and five
// at once. The hash of every number out must equal the stored one, which the C version (net.c, before the module was
// ported to Rust) gave: the Rust module computes the same numbers bit for bit.
const fs = require('fs'), path = require('path');
const ZNet = new Function(fs.readFileSync(path.join(__dirname, '..', 'src', 'znet.js'), 'utf8') + '\nreturn ZNet;')();
const wasm = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', 'src', 'wasm', 'net.wasm'));
const STORED = '928360f70ad26df4';
let seed = 20261202; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
function madeUp() { // the header (cin ch blocks gpool_every gch hc vh 0), then 16-bit floats: sign, exponent 2^-6 to 2^-1, mantissa
  const hdr = [22, 16, 3, 2, 8, 8, 16, 0], L = ZNet.layout(hdr); let n = 0; L.forEach((a) => { n += a[0]; });
  const buf = new Uint8Array(32 + 2 * n), dv = new DataView(buf.buffer); hdr.forEach((v, i) => dv.setInt32(4 * i, v, true));
  for (let i = 0; i < n; i++) dv.setUint16(32 + 2 * i, (rnd() < 0.5 ? 0x8000 : 0) | ((9 + Math.floor(rnd() * 5)) << 10) | Math.floor(rnd() * 1024), true);
  return buf;
}
(async () => {
  const zn = madeUp(); let h = 0xcbf29ce484222325n; const M = 0xffffffffffffffffn;
  const mix = (f32) => { const b = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength); for (const x of b) { h ^= BigInt(x); h = (h * 0x100000001b3n) & M; } };
  for (const side of [5, 9, 13, 19]) for (const nb of [1, 5]) {
    const net = await ZNet.create(wasm, zn, 5, side), N = side * side, x = new Float32Array(nb * 22 * N);
    for (let i = 0; i < x.length; i++) { const c = Math.floor((i % (22 * N)) / N); x[i] = c === 20 ? 1 : c === 21 ? 0.3 : rnd() < 0.25 ? 1 : 0; }
    const r = net.run(x, nb); mix(r.logits); mix(r.value);
  }
  const got = h.toString(16).padStart(16, '0');
  console.log(got === STORED ? 'the forward pass: the stored numbers (' + got + ')' : 'FAIL  the forward pass changed: ' + got + ' (stored: ' + STORED + ')');
  process.exit(got === STORED ? 0 : 1);
})();
