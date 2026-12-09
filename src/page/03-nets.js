  // ---------- the nets: weight files next to the page (nets/<name>.txt: base64 of the half-precision .zn file), fetched on first use ----------
  var netCache = {}, netUsed = [], NET_KEEP = 3; // the bytes of the nets used last (megabytes each: a net not among them is read again, from the browser's cache)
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
    function get(file) { var v = typeof SGO_NET_V === 'object' && SGO_NET_V && SGO_NET_V[file]; // (the website: the file by the hash of its content, tools/build.py)
      return fetch('nets/' + file + (v ? '?v=' + v : '')).then(function (r) { if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; } return r.arrayBuffer(); }); }
    if (q8Missing[name]) return get(name + '.txt'); // (the 8-bit file first, on the site and in the artifact; the older generations have only it)
    return get(name + '.q8.txt').then(null, function (e) { if (e && e.status === 404) q8Missing[name] = true; return get(name + '.txt'); }); // (a failed download is tried again next time; only a file that is not there is given up)
  }
  var decoderUrl = null; // the decoder's script, made once
  function decodeNet(buf) {
    return new Promise(function (res, rej) {
      if (!decoderUrl) decoderUrl = URL.createObjectURL(new Blob(['onmessage = function (e) { var r = (' + b64bytes.toString() + ')(new Uint8Array(e.data)); postMessage(r.buffer, [r.buffer]); };'], { type: 'text/javascript' }));
      var w = new Worker(decoderUrl);
      w.onmessage = function (e) { w.terminate(); res(new Uint8Array(e.data)); };
      w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); w.terminate(); rej(new Error('no decoder')); };
      w.postMessage(buf, [buf]);
    });
  }
  function netBytes(name) {
    var i = netUsed.indexOf(name); if (i >= 0) netUsed.splice(i, 1);
    netUsed.push(name); while (netUsed.length > NET_KEEP) delete netCache[netUsed.shift()];
    if (!netCache[name]) { var p = netCache[name] = netText(name).then(function (buf) {
        return decodeNet(buf).then(null, function () { return netText(name).then(function (b) { return b64bytes(new Uint8Array(b)); }); }); });
      p.then(null, function () { if (netCache[name] === p) delete netCache[name]; }); } // a failed download is tried again next time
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
  // takes at most GPU_MS for it plays the nets (the game server sends its leaves here) ----------
  var GPU = { ok: false, ms: 0, probe: null, nets: {}, uses: 0, state: 'checking', name: '' }, GPU_MS = window.ZGPU_TEST_MS || 80; // ZGPU_TEST_MS: tests only
  // what New game says of the GPU (gpuStatus). WebGPU tells whether the browser has it (navigator.gpu), whether it
  // offers a hardware GPU (an adapter, not a software fallback) and, coarsely, which one (its vendor and architecture;
  // browsers hide the exact model); not how fast it is, which the probe times. state: checking, none (no WebGPU),
  // noadapter (WebGPU without a hardware GPU), slow (over GPU_MS), ok, error (the probe failed), failed (stopped in play)
  var GPU_KEY = 'sgo-gpu-v1', GPU_DAYS = 7; // the timing is kept in this browser for a week: a later visit skips the probe
  function gpuSeen() { // the timing kept by an earlier visit, while it holds (null: none)
    var seen = null; try { seen = JSON.parse(localStorage.getItem(GPU_KEY) || 'null'); } catch (e) {}
    return seen && seen.ua === navigator.userAgent && typeof seen.ms === 'number' && Date.now() - seen.at < GPU_DAYS * 86400000 && !window.ZGPU_TEST_MS ? seen : null;
  }
  function gpuStatus() {
    var who = GPU.name ? 'The GPU (' + GPU.name + ')' : 'The GPU', ms = Math.round(GPU.ms);
    return { checking: 'Checking this browser’s GPU…', none: 'This browser has no WebGPU: the nets run on the processor.',
      noadapter: 'WebGPU offers no hardware GPU here: the nets run on the processor.', error: 'The GPU could not be tried: the nets run on the processor.',
      failed: 'The GPU stopped during play: the nets run on the processor.',
      slow: who + ' is too slow for the nets (a test batch took ' + ms + ' ms, over ' + GPU_MS + '): they run on the processor.',
      ok: who + ' runs the nets, through WebGPU (a test batch takes ' + ms + ' ms).' }[GPU.state] || '';
  }
  // the timing of an earlier visit, for the times a move the setup shows until the probe has its own
  function gpuEarly() { var seen = gpuSeen(); if (seen && seen.ok && typeof ZGpu !== 'undefined' && navigator.gpu) GPU.ms = seen.ms; }
  function gpuProbe() {
    if (GPU.probe) return GPU.probe;
    var seen = gpuSeen();
    GPU.probe = (typeof ZGpu === 'undefined' ? Promise.resolve(null) : ZGpu.adapter()).then(function (a) {
      if (!a) { GPU.state = typeof navigator !== 'undefined' && navigator.gpu ? 'noadapter' : 'none'; return false; }
      var info = a.info || {}; GPU.name = [info.vendor, info.architecture, info.description].filter(function (s) { return typeof s === 'string' && s; }).join(' ').slice(0, 80);
      if (seen) { GPU.ms = seen.ms; return !!seen.ok; }
      var zn = new Uint8Array(32 + 2 * 3149253); new Int32Array(zn.buffer, 0, 8).set([22, 128, 10, 3, 32, 32, 128, 0]);
      return ZGpu.create(zn, 16).then(function (z) {
        if (!z) return false;
        var x = new Float32Array(8 * 22 * 81), t;
        return z.run(x, 8).then(function () { return z.run(x, 8); }).then(function () { t = performance.now(); return z.run(x, 8); }).then(function () {
          GPU.ms = performance.now() - t; z.destroy();
          try { localStorage.setItem(GPU_KEY, JSON.stringify({ ok: GPU.ms <= GPU_MS, ms: GPU.ms, ua: navigator.userAgent, at: Date.now() })); } catch (e) {}
          return GPU.ms <= GPU_MS; }, function (e) { z.destroy(); throw e; }); // (the probe's device is given back either way)
      });
    }).then(function (ok) { return !!ok; }, function () { GPU.state = 'error'; return false; }).then(function (ok) {
      GPU.ok = ok; if (GPU.state === 'checking') GPU.state = ok ? 'ok' : 'slow'; renderSetup(); // (the GPU's line, the Search hint and the times a move follow it)
      return ok;
    });
    return GPU.probe;
  }
  // The nets on the GPU, each written for one board side: two at a time, the opponent's and the coach's (they are
  // asked in turn while a move is considered). A third takes the place of the one used longest ago, whose device is
  // given back once the rounds it still computes have come back (destroying it under them would fail them, and the
  // game server takes a failed round for a GPU that stopped). An entry: { p: the promise of the net, busy: rounds in
  // flight, at: its last use, gone: replaced }
  var GPU_NETS = 2;
  function gpuFree(e) { if (e.gone && !e.busy) e.p.then(function (z) { z.destroy(); }, function () {}); }
  function gpuNet(name, side) {
    var key = name + '|' + (side || 9), e = GPU.nets[key];
    if (!e) {
      var keys = Object.keys(GPU.nets).sort(function (a, b) { return GPU.nets[a].at - GPU.nets[b].at; });
      while (keys.length >= GPU_NETS) { var old = GPU.nets[keys[0]]; delete GPU.nets[keys.shift()]; old.gone = true; gpuFree(old); }
      e = GPU.nets[key] = { busy: 0, at: 0, gone: false, p: netBytes(name).then(function (b) { return ZGpu.create(b, 16, side || 9); }).then(function (z) { if (!z) throw new Error('no GPU'); return z; }) };
      e.p.then(null, function () { if (GPU.nets[key] === e) delete GPU.nets[key]; }); // (asked for again: made again)
    }
    e.at = ++GPU.uses; return e;
  }
  function gpuDropAll() { Object.keys(GPU.nets).forEach(function (k) { var e = GPU.nets[k]; delete GPU.nets[k]; e.gone = true; gpuFree(e); }); } // the GPU stopped, or is no longer used
  function gpuEval(m, reply) {
    reply = reply || send;
    var e = gpuNet(m.name, m.side), done = function () { e.busy--; gpuFree(e); }; e.busy++;
    e.p.then(function (z) { return z.run(m.x, m.nb); }).then(function (r) { done(); reply({ type: 'gres', seq: m.seq, logits: r.logits, value: r.value }); },
      function (err) { done(); reply({ type: 'gres', seq: m.seq, err: String(err && err.message || err) }); });
  }

