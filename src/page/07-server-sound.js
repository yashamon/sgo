  // ---------- the link to the game server (a worker; the page's own thread if no worker can start) ----------
  var send = null;
  function inlineServer() {
    var srv = makeServer(S, function (m) { setTimeout(function () { onServer(m); }, 0); }); send = function (m) { srv.handle(m); };
    WebAssembly.compile(wasmBytes()).then(function (mod) { srv.handle({ type: 'init', wasm: mod, helperSrc: helperSrc() }); if (st.game && st.game.live && st.game.agent.kind === 'net') { resetTurn(); sendNew(); render(); } }, function () {});
  }
  function connect() {
    try {
      var w = scriptWorker(['sgo-engine', 'sgo-znet', 'sgo-server'], ENGINE_TAIL + 'var server = null;\nonmessage = function (e) { var m = e.data; if (m.type === "engine") { engine(m.bytes); server = makeServer(SGO, function (x) { postMessage(x); }); } else server.handle(m); };\n');
      w.onmessage = function (e) { onServer(e.data); };
      w.onerror = function (e) {
        if (e && e.preventDefault) e.preventDefault();
        try { w.terminate(); } catch (x) {}
        inlineServer();
        if (st.game && st.game.live) { resetTurn(); sendNew(); render(); }
      };
      send = function (m) { w.postMessage(m); };
      send({ type: 'engine', bytes: ENGINE_BYTES });
      send({ type: 'init', wasm: wasmBytes(), helperSrc: helperSrc() });
    } catch (err) { inlineServer(); }
  }
  function sendNew() {
    var g = st.game, a = g.agent;
    if (g.self || g.puzzle) { g.loading = null; g.loadErr = null; send({ type: 'stop' }); return; } // a training game or a puzzle: no opponent to ask
    function go(opp) { send({ type: 'new', id: g.id, rule: g.rule, size: g.size, aiColor: g.aiColor, seed: seed32(), history: g.history, resumes: g.resumes || [], opp: opp, mate: +g.cm || 0 }); botClock(g); }
    g.loadErr = null;
    if (a.kind !== 'net') { g.loading = null; go({ kind: 'mc', budget: a.budget }); return; }
    send({ type: 'stop' }); g.loading = 'Loading ' + a.id + '…';
    var probe = Promise.race([gpuProbe(), new Promise(function (r) { setTimeout(function () { r(false); }, 6000); })]);
    Promise.all([netBytes(a.net), probe]).then(function (r) {
      var bytes = r[0];
      if (st.game !== g || !g.live) return;
      g.loading = null; if (g.ended || g.scoring) { render(); return; } // the game ended, or is being counted, while the net came: nobody to play (play resumed sends the game again)
      go({ kind: 'net', name: a.net, bytes: bytes, sims: a.sims || 100, gpu: GPU.ok, rm: a.rm || false }); // (rm: a PNash bot's mixed play)
      if (st.committed !== null) send({ type: 'move', id: g.id, move: st.committed }); // a move played while the net loaded: the server had no game to take it
      render();
    }, function (e) {
      if (st.game !== g) return;
      g.loading = null; g.loadErr = a.id + ' could not be downloaded (' + (e && e.message || 'network') + '). Choose it again to retry.'; render();
    });
  }
  function onServer(m) {
    if (m.type === 'geval') { gpuEval(m); return; }
    if (m.type === 'judged') { onJudged(m); return; }
    if (m.type === 'gpufail') { GPU.ok = false; GPU.state = 'failed'; gpuDropAll(); coach.loaded = null; try { localStorage.removeItem(GPU_KEY); } catch (e) {} toast('The GPU stopped; the nets play on the CPU.'); renderSetup(); return; } // (the coach loads its net again, on the CPU)
    var g = st.game; if (!g || !g.live || g.online || !(m.id === g.id || (g.bots && m.id === g.bots.id))) return; // (bots: the id of their run, or the game's for the demo's)
    if (m.type === 'botlog') { (g.botlog = g.botlog || []).push(m.line); if (g.botlog.length > 600) g.botlog.shift(); return; } // the log of the net's moves (server.js netMove), kept in the game's record
    if (g.bots) { if (m.id === (g.bots.id || g.id)) botsMsg(g, m); return; } // (the bots of a sandbox: 08s-sandbox.js; a message of a run stopped since is not taken)
    if (g.self) return; // (a sandbox plays its own turns: a message here is from bots stopped since, posted before the stop)
    if (g.ended || g.scoring) return; // (a message of the bot after the game ended or a count opened here: a resignation, a flag)
    if (m.type === 'thinking') { if (!st.aiReady) { st.aiFrac = m.frac; renderAI(); } }
    else if (m.type === 'error') { g.loadErr = oppName(g) + ' stopped: ' + m.message; render(); }
    else if (m.type === 'ready') { // the bot has chosen its move: its clock stops
      st.aiReady = true; st.aiFrac = 1; var c = g.clk; if (c && c.op !== null && c.ts && c.held === null && c.theirs === null) c.theirs = Math.max(0, clockTheirs(c));
      renderAI(); renderMsg(); renderClocks(); }
    else if (m.type === 'turn') {
      var rec = m.rec; rec.after = m.state;
      applyTurn(g, rec);
    }
  }
  // ---------- sound (an option): a knock for the stones of a turn, a lower one for a capture; made here, no files ----------
  var audio = null;
  function audioCtx() { // made or woken inside a click: browsers start audio only then
    if (!audio) { try { var AC = window.AudioContext || window.webkitAudioContext; audio = AC ? new AC() : null; } catch (e) { audio = null; } }
    if (audio && audio.state === 'suspended') { try { audio.resume(); } catch (e) {} }
    return audio;
  }
  function knock(delay, freq, vol) {
    var a = audio; if (!a) return;
    try { var t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * 0.55, t + 0.05);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 0.1); } catch (e) {}
  }
  // the attention signal: the opponent joined or chose, or a turn was played, while this tab is in the background:
  // the tab's title says so until the tab is looked at; with the Sound option a knock is heard too
  var TITLE0 = document.title, flagged = false;
  function attention(what) {
    if (st.prefs.sound && audioCtx() && document.hidden) { knock(0, 700, 0.22); knock(0.12, 930, 0.22); }
    if (!document.hidden) return;
    flagged = true; document.title = '● ' + what + ' · ' + TITLE0;
  }
  function attended() { if (flagged && !document.hidden) { flagged = false; document.title = TITLE0; } }
  function turnSound(rec) {
    if (!st.prefs.sound || !audioCtx()) return;
    var n = (rec.m0 >= 0 ? 1 : 0) + (rec.m1 >= 0 && rec.m1 !== rec.m0 ? 1 : 0);
    if (n >= 1) knock(0, 1150, 0.25);
    if (n >= 2) knock(0.07, 950, 0.2);
    if (rec.captured[1] + rec.captured[2] > 0) knock(noMotion() ? 0.16 : 0.56, 420, 0.22);
  }
  // a turn played (by the game server, or by both players online): log, view, save, show
  // the bot's time for the turn under way, to the server: it keeps to a share of it (the first turn is not timed)
  function botClock(g) { var c = g.clk; if (c && !g.online && !g.self && g.live && !g.ended && c.op !== null && c.ts && c.held === null) send({ type: 'clock', id: g.id, left: Math.max(0, clockTheirs(c)), inc: c.inc }); }
  function applyTurn(g, rec) {
    g.history.push([rec.m0, rec.m1]); g.records.push(rec); g.view = rec.after; g.ended = rec.after.ended; g.reason = rec.reason; if (rec.mate) g.mate = rec.mate;
    if (g.clk) { if (g.clk.ts) clockTurn(g.clk); else clockStart(g.clk); if (g.ended && rec.reason !== 'pass') clockHold(g.clk); } // against a bot the first turn is not timed
    botClock(g);
    if (g.ended && g.live && rec.reason === 'pass') { if (g.self) sandboxPassOn(g); else { g.ended = false; enterScoring('pass'); } } // both passed: the count, not the end (in a sandbox, play goes on)
    else if (!g.ended && g.live && !g.self && !g.watch && g.cm >= 3 && pseudoPass(g.records.length)) toast((rec.m0 < 0 && rec.m1 < 0 ? 'Both passed' : 'This turn changed nothing') + '. If the next turn is a pseudo pass too (it changes nothing, or both pass), ' + (passAuto(g) ? 'the game ends, counted as it stands.' : 'the count opens.')); // (6.3)
    st.committed = null; st.aiReady = false; st.aiFrac = 0; st.sel = -1; st.askLeft = ASK_MAX; st.coach = null;
    if (g.live && !g.bots && !g.demo) attention(g.ended ? 'Game over' : 'Your turn'); // (not while the bots of a sandbox play)
    save(); persist(g);
    if (st.rv === null) { turnSound(rec); animate(rec); } else render(); // in the replay view the board stays where it is
  }

