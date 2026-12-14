  // ---------- assisted mode: the coach (coach.js in its own worker, net TOP9: g60 of the 9×9 line) evaluates a move the player is
  // considering, without proposing one; after a game it reviews every turn ----------
  var COACH_NET = TOP9, ASK_MAX = 2;
  var coach = { w: null, seq: 0, loaded: null, name: null, gpu: false };
  function coachNet(size) { return size !== 9 && NETS[size] ? NETS[size][0].net : COACH_NET; } // on a side with a line of nets of its own: the last of the line
  function coachSide(size) { return size !== 9 && NETS[size] ? size : 9; }
  function coachWorker() {
    if (coach.w) return coach.w;
    coach.w = scriptWorker(['sgo-engine', 'sgo-znet', 'sgo-coach'], ENGINE_TAIL + 'var coach = null;\nonmessage = function (e) { var m = e.data; if (m.type === "engine") { engine(m.bytes); coach = makeCoach(function (x) { postMessage(x); }); } else coach.handle(m); };\n');
    coach.w.postMessage({ type: 'engine', bytes: ENGINE_BYTES });
    coach.w.onmessage = function (e) { onCoach(e.data); };
    coach.w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); coachFail('The coach could not start in this browser.'); };
    return coach.w;
  }
  function coachReady(size) { // the worker, the net of the board side (9 when not given) and the choice of GPU or CPU
    var name = coachNet(size || 9), side = coachSide(size || 9);
    if (!coach.loaded || coach.name !== name || (coach.ready && coach.gpu !== GPU.ok)) { // (a new net, or the GPU found or lost since it loaded)
      var w = coachWorker(); coach.name = name; coach.ready = false;
      var pr = coach.loaded = Promise.all([netBytes(name), Promise.race([gpuProbe(), new Promise(function (r) { setTimeout(function () { r(false); }, 6000); })])]).then(function (r) {
        if (coach.loaded !== pr) return; // (a newer net was asked for meanwhile: this one is not loaded over it)
        coach.gpu = GPU.ok; coach.ready = true;
        w.postMessage({ type: 'init', wasm: wasmBytes() }); w.postMessage({ type: 'load', name: name, side: side, bytes: r[0], gpu: coach.gpu }); });
      pr.then(null, function () { if (coach.loaded === pr) coach.loaded = null; });
    }
    return coach.loaded;
  }
  function coachSims(gpu, cpu) { return coach.gpu ? gpu : cpu; } // the coach's budget: by where its net runs (it has no helper workers on the CPU)
  function trainOK(g) { return !!g && st.prefs.train && !g.online && !g.self && !g.puzzle && g.size === 9 && g.rule === 'D'; }
  function reviewOK(g) { return !!g && !g.online && !g.self && !g.puzzle && !g.init && g.size === 9 && g.rule === 'D' && (g.ended || !g.live) && g.history.length > 0 && (g.userColor === S.B || g.userColor === S.W); }
  function chance(q) { return Math.max(0, Math.min(1, (q + 1) / 2)); }
  function pct(q) { return Math.round(100 * chance(q)) + '%'; }
  function dropOf(qBest, q) { return Math.max(0, chance(qBest) - chance(q)); }
  function tierOf(d) { return d <= 0.02 ? ['strong', 'Strong'] : d <= 0.06 ? ['good', 'Good'] : d <= 0.15 ? ['dubious', 'Dubious'] : ['bad', 'A mistake']; }
  function askCoach() {
    var g = st.game; if (!trainOK(g) || !canAct() || st.sel < 0 || st.askLeft <= 0) return;
    var id = ++coach.seq, move = st.sel; st.askLeft--;
    st.coach = { id: id, state: 'busy', move: move, t: g.view.next, gid: g.id }; renderCoach(); renderMsg();
    coachReady().then(function () {
      coach.w.postMessage({ type: 'advise', id: id, place: placeOf(g.rule, g.cm) | (g.px || 0), color: g.userColor, history: g.history, resumes: g.resumes || [], move: move, sims: coachSims(800, 200), seed: seed32() });
    }, function () { coachFail('The coach could not load its net.'); });
  }
  function startReview() {
    var g = st.game; if (!reviewOK(g) || (st.review && st.review.state === 'busy')) return;
    var id = ++coach.seq; st.review = { id: id, state: 'busy', frac: 0, gid: g.id }; renderCoach(); renderLog();
    coachReady().then(function () {
      coach.w.postMessage({ type: 'review', id: id, place: placeOf(g.rule, g.cm) | (g.px || 0), color: g.userColor, history: g.history, resumes: g.resumes || [], sims: coachSims(200, 64), seed: seed32() });
    }, function () { coachFail('The coach could not load its net.'); });
  }
  function coachFail(msg) { if (st.coach && st.coach.state === 'busy') { st.coach.state = 'error'; st.coach.err = msg; } if (st.review && st.review.state === 'busy') { st.review.state = 'error'; st.review.err = msg; }
    if (ana.pend) { ana.bad = { g: ana.pend.g, k: ana.pend.k }; ana.pend = null; ana.err = msg; renderAna(); } // (an analysis under way: not left on "Searching…")
    renderCoach(); }
  function onCoach(m) {
    if (m.type === 'geval') { gpuEval(m, function (r) {
      if (r.err && GPU.ok) { GPU.ok = false; GPU.state = 'failed'; gpuDropAll(); coach.loaded = null; try { localStorage.removeItem(GPU_KEY); } catch (e) {} toast('The GPU stopped; the nets play on the CPU.'); renderSetup(); } // (as when a bot's search loses it, 07-server-sound.js: the coach loads its net again, on the CPU, at the next request)
      coach.w.postMessage(r); }); return; }
    if (m.type === 'judged' || m.type === 'judgefail' || m.type === 'judging') { onJudged(m); return; } // the count's estimate (05-count.js)
    if (m.type === 'error') coach.loaded = null; // (a net the worker could not build, say: the next request sends it again; the worker builds a net it does not hold)
    if (ana.pend && m.id === ana.pend.id) { onAna(m); return; }
    var g = st.game;
    if (st.coach && m.id === st.coach.id) {
      if (m.type === 'advise') { st.coach.state = 'done'; st.coach.res = m.result; }
      else if (m.type === 'error') { st.coach.state = 'error'; st.coach.err = m.message; }
      renderCoach(); drawCurrent(); return;
    }
    if (st.review && m.id === st.review.id) {
      if (m.type === 'progress') st.review.frac = m.frac;
      else if (m.type === 'review') { st.review.state = 'done'; if (g && g.id === st.review.gid) g.review = m.result; }
      else if (m.type === 'error') { st.review.state = 'error'; st.review.err = m.message; }
      renderCoach(); if (m.type !== 'progress') { renderLog(); drawCurrent(); }
    }
  }
  // ---------- analysis mode: on a finished game or a loaded record (never in live play against an opponent), the
  // coach's visit spread for both sides at the position on view; in a training game (self play, 08-games.js) it runs
  // in live play too, as the AI assist: there it shows the side whose move is being chosen; in a simultaneous game good play is a mix of moves, so it shows the spread,
  // not one best move ----------
  var ana = { on: false, side: 0, pend: null, err: null, bad: null };
  function overLive() { var r = st.real; return !!(r && r.kind === 'online' && r.ctx.game && !r.ctx.game.ended); } // a sandbox over an online game in progress: no coach, no bots there
  function analysisOK(g) { return !!g && !g.online && !overLive() && !g.puzzle && !g.demo && !g.init && (g.size === 9 || !!NETS[g.size]) && g.rule === 'D' && (g.ended || !g.live || !!g.self) && (g.records.length > 0 || !!g.self); }
  function anaK() { return st.rv === null ? st.game.records.length : st.rv; }
  function analyse() {
    var g = st.game; if (!ana.on || !analysisOK(g) || ana.pend) return;
    var k = anaK(); g.ana = g.ana || {};
    if (g.ana[k] || overAt(k) || (ana.bad && ana.bad.g === g && ana.bad.k === k)) return; // (a position whose analysis failed is not asked again and again)
    var id = ++coach.seq; ana.pend = { id: id, g: g, k: k, line: JSON.stringify([g.history.slice(0, k), g.resumes || []]) }; ana.err = null;
    var ready; try { ready = coachReady(g.size); } catch (e) { ana.bad = { g: g, k: k }; ana.pend = null; ana.err = 'The analysis could not start in this browser.'; return; }
    ready.then(function () { // (off 9×9 a search costs several times more: fewer simulations)
      coach.w.postMessage({ type: 'analyse', id: id, place: placeOf(g.rule, g.cm) | (g.px || 0), history: g.history, resumes: g.resumes || [], upto: k, sims: g.size === 9 ? coachSims(1600, 400) : coachSims(800, 100), seed: seed32() });
    }, function () { ana.bad = { g: g, k: k }; ana.pend = null; ana.err = 'The analysis could not load its net.'; renderAna(); });
  }
  function onAna(m) {
    var p = ana.pend; ana.pend = null;
    var same = p.g.history.length >= p.k && JSON.stringify([p.g.history.slice(0, p.k), p.g.resumes || []]) === p.line; // (a sandbox's Undo may have changed the line since it was asked)
    if (!same) {} else if (m.type === 'analyse') { p.g.ana = p.g.ana || {}; p.g.ana[p.k] = m.result; } else { ana.err = m.message || 'The analysis failed.'; ana.bad = { g: p.g, k: p.k }; }
    renderAna(); drawCurrent(); analyse();
  }
  // the evaluation bar beside the board (as on Lichess): Black's winning chance at the position on view; the result at the
  // end of the game; while a position is searched, the last value, faded
  function renderEval(g, on) {
    var e = $('evalbar'); e.hidden = !on; if (!on) return;
    var k = anaK(), r = anaRes(), end = g.ended && k === g.records.length, b = null, tip = '';
    // (the last position of a game over: its result, however it ended)
    if (end) { var m = g.reason === 'time' || g.reason === 'resign' ? (g.tloser === S.B ? -1 : 1) : marginOf(g); b = m > 0 ? 1 : m < 0 ? 0 : 0.5; tip = resultText(g); }
    else if (r && !r.ended) { b = chance(r.value); tip = 'Black’s winning chance ' + pct(r.value); }
    e.classList.toggle('wait', b === null); var top = g.userColor === S.W; e.classList.toggle('top', top); // (the user's side at the bottom)
    if (b === null && e.dataset.gid !== String(g.id)) b = 0.5; // (another game: no value of the one before; even, faded, while searched)
    if (b === null) return;
    e.dataset.gid = String(g.id);
    $('eb-fill').style.height = (100 * b).toFixed(1) + '%';
    var lead = b >= 0.5, n = $('eb-n'); n.textContent = end || !r ? '' : String(Math.min(99, Math.round(100 * (lead ? b : 1 - b))));
    n.className = 'eb-n ' + (lead !== top ? 'lo' : 'hi') + (lead ? ' onb' : ' onw');
    e.setAttribute('aria-valuenow', String(Math.round(100 * b))); e.setAttribute('aria-valuetext', tip); e.title = tip;
  }
  function anaRes() { var g = st.game; return ana.on && analysisOK(g) && g.ana ? g.ana[anaK()] || null : null; }
  function renderAna() {
    var g = st.game, el = $('ana'), btn = $('anabtn'), ok = analysisOK(g), as = $('assist'), tr = !!g.self && !g.demo && g.live && !g.ended && !g.scoring;
    as.hidden = !tr; as.disabled = !ok; as.textContent = !ok ? 'AI assist: ' + netSides() : ana.on ? 'AI assist on' : 'AI assist'; as.setAttribute('aria-pressed', ok && ana.on ? 'true' : 'false');
    btn.hidden = !ok; btn.textContent = ana.on ? 'Analysis on' : 'Analysis'; btn.setAttribute('aria-pressed', ana.on ? 'true' : 'false');
    el.hidden = !(ok && ana.on); renderEval(g, !el.hidden); if (el.hidden) return;
    var k = anaK(), r = anaRes(), body;
    $('ana-head').textContent = (tr && st.rv === null ? 'AI assist' : 'Analysis') + ' · turn ' + (k + 1) + ', both sides to move';
    if (overAt(k) || (r && r.ended)) body = '<p>The game is over at this position.</p>';
    else if (!r) body = ana.err ? '<p>' + esc(ana.err) + '</p>' : '<p>Searching…</p>';
    else {
      var col = function (c) {
        var l = c ? r.W : r.B, h = '<div class="anacol"><button type="button" class="anaside' + (ana.side === c ? ' on' : '') + '" data-side="' + c + '">' + (c ? 'White' : 'Black') + '</button><ol>';
        l.slice(0, 6).forEach(function (x) { h += '<li><b>' + (x.a < 0 ? 'pass' : coord(x.a)) + '</b> ' + Math.round(100 * x.share) + '% <span class="sub">· wins ' + pct(x.q) + '</span></li>'; });
        return h + '</ol></div>';
      };
      body = '<p>Black’s winning chance ' + pct(r.value) + '. The coach’s search (' + r.sims + ' simulations) spreads each side over these moves; the board shows ' + (ana.side ? 'White' : 'Black') + '’s spread.</p><div class="anacols">' + col(0) + col(1) + '</div>';
    }
    $('ana-body').innerHTML = body;
    analyse();
  }
