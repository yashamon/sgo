  // ---------- the nets: weight files next to the page (nets/<name>.txt: base64 of the half-precision .zn file), fetched on first use ----------
  var netCache = {};
  // base64 text, as bytes, to the bytes it encodes; whitespace and padding are skipped
  function b64bytes(src) {
    var T = new Uint8Array(256).fill(255), A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', i;
    for (i = 0; i < 64; i++) T[A.charCodeAt(i)] = i;
    var out = new Uint8Array(Math.floor(src.length * 3 / 4) + 3), o = 0, acc = 0, bits = 0;
    for (i = 0; i < src.length; i++) { var v = T[src[i]]; if (v === 255) continue; acc = ((acc << 6) | v) & 0xFFFFFF; bits += 6; if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 255; } }
    return out.slice(0, o);
  }
  // a net is megabytes of text: a worker of its own decodes it, so the page stays responsive (the text is handed over,
  // not copied). Where no worker can do it, the text is fetched again (from the browser's cache) and decoded here.
  // The standalone site has the nets in 8 bits a weight as well (<name>.q8.txt, half the download; tools/znet_q8.py):
  // those are asked for first there
  var q8Missing = {};
  function netText(name) {
    function get(file) { return fetch('nets/' + file).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }); }
    if (!HOST || q8Missing[name]) return get(name + '.txt');
    return get(name + '.q8.txt').then(null, function () { q8Missing[name] = true; return get(name + '.txt'); });
  }
  function decodeNet(buf) {
    return new Promise(function (res, rej) {
      var w = new Worker(URL.createObjectURL(new Blob(['onmessage = function (e) { var r = (' + b64bytes.toString() + ')(new Uint8Array(e.data)); postMessage(r.buffer, [r.buffer]); };'], { type: 'text/javascript' })));
      w.onmessage = function (e) { w.terminate(); res(new Uint8Array(e.data)); };
      w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); w.terminate(); rej(new Error('no decoder')); };
      w.postMessage(buf, [buf]);
    });
  }
  function netBytes(name) {
    if (!netCache[name]) netCache[name] = netText(name).then(function (buf) {
      return decodeNet(buf).then(null, function () { return netText(name).then(function (b) { return b64bytes(new Uint8Array(b)); }); }); });
    netCache[name].then(null, function () { delete netCache[name]; }); // a failed download is tried again next time
    return netCache[name];
  }
  var WASM = null;
  function wasmBytes() {
    if (!WASM) { var bin = atob($('znet-wasm').textContent.replace(/\s+/g, '')); WASM = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) WASM[i] = bin.charCodeAt(i); }
    return WASM;
  }
  function helperSrc() { return $('sgo-znet').textContent + '\n;ZNet.helper(self);\n'; }
  // a worker made of the page's own script elements (by id), then a closing line. Its first message carries
  // engine.wasm: the worker makes its own engine from it (ENGINE_TAIL), then the game server or the coach
  var ENGINE_TAIL = 'function engine(bytes) { var r = SGOW.createSync(bytes); self.SGO = r.SGO; self.ZS = r.ZS; }\n';
  function scriptWorker(ids, tail) {
    var src = ids.map(function (id) { return $(id).textContent; }).join('\n;') + '\n;' + tail;
    return new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  }

  // ---------- the GPU (WebGPU, zgpu.js): a probe at start times a batch of 8 positions on a net of zeros; a GPU that
  // takes at most GPU_MS for it plays the nets (the game server sends its leaves here), and g48+ joins the ladder ----------
  var GPU = { ok: false, ms: 0, probe: null, net: null, name: null }, GPU_MS = window.ZGPU_TEST_MS || 80; // ZGPU_TEST_MS: tests only
  var GPU_KEY = 'sgo-gpu-v1', GPU_DAYS = 7; // the timing is kept in this browser for a week: a later visit skips the probe
  var DEEP = { id: 'g48+', kind: 'net', net: 'g48', gen: 48, elo: null, sims: 800, deep: true };
  function gpuProbe() {
    if (GPU.probe) return GPU.probe;
    var seen = null; try { seen = JSON.parse(localStorage.getItem(GPU_KEY) || 'null'); } catch (e) {}
    if (!(seen && seen.ua === navigator.userAgent && typeof seen.ms === 'number' && Date.now() - seen.at < GPU_DAYS * 86400000) || window.ZGPU_TEST_MS) seen = null;
    GPU.probe = (typeof ZGpu === 'undefined' ? Promise.resolve(null) : ZGpu.adapter()).then(function (a) {
      if (!a) return false;
      if (seen) { GPU.ms = seen.ms; return !!seen.ok; }
      var zn = new Uint8Array(32 + 2 * 3149253); new Int32Array(zn.buffer, 0, 8).set([22, 128, 10, 3, 32, 32, 128, 0]);
      return ZGpu.create(zn, 16).then(function (z) {
        if (!z) return false;
        var x = new Float32Array(8 * 22 * 81), t;
        return z.run(x, 8).then(function () { return z.run(x, 8); }).then(function () { t = performance.now(); return z.run(x, 8); }).then(function () {
          GPU.ms = performance.now() - t; z.destroy();
          try { localStorage.setItem(GPU_KEY, JSON.stringify({ ok: GPU.ms <= GPU_MS, ms: GPU.ms, ua: navigator.userAgent, at: Date.now() })); } catch (e) {}
          return GPU.ms <= GPU_MS; });
      });
    }).then(function (ok) {
      GPU.ok = !!ok;
      if (GPU.ok && AGENTS.D[0] !== DEEP) { AGENTS.D.unshift(DEEP); renderSetup(); }
      return GPU.ok;
    }, function () { GPU.ok = false; return false; });
    return GPU.probe;
  }
  function gpuNet(name, side) { // one net on the GPU at a time, written for one board side
    var key = name + '|' + (side || 9);
    if (GPU.name === key && GPU.net) return GPU.net;
    if (GPU.net) { var old = GPU.net; old.then(function (z) { if (z) z.destroy(); }, function () {}); }
    GPU.name = key;
    GPU.net = netBytes(name).then(function (b) { return ZGpu.create(b, 16, side || 9); }).then(function (z) { if (!z) throw new Error('no GPU'); return z; });
    GPU.net.then(null, function () { if (GPU.name === key) { GPU.net = null; GPU.name = null; } });
    return GPU.net;
  }
  function gpuEval(m, reply) {
    reply = reply || send;
    gpuNet(m.name, m.side).then(function (z) { return z.run(m.x, m.nb); }).then(function (r) { reply({ type: 'gres', seq: m.seq, logits: r.logits, value: r.value }); },
      function (e) { reply({ type: 'gres', seq: m.seq, err: String(e && e.message || e) }); });
  }

