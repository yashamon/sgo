  // ---------- assisted mode: the coach (coach.js in its own worker, net g48) evaluates a move the player is
  // considering, without proposing one; after a game it reviews every turn ----------
  var COACH_NET = 'g48', ASK_MAX = 2, MODE_NAME = 'Assisted mode';
  var coach = { w: null, seq: 0, inited: false, loaded: null };
  function coachWorker() {
    if (coach.w) return coach.w;
    coach.w = scriptWorker(['sgo-engine', 'sgo-znet', 'sgo-coach'], ENGINE_TAIL + 'var coach = null;\nonmessage = function (e) { var m = e.data; if (m.type === "engine") { engine(m.bytes); coach = makeCoach(function (x) { postMessage(x); }); } else coach.handle(m); };\n');
    coach.w.postMessage({ type: 'engine', bytes: ENGINE_BYTES });
    coach.w.onmessage = function (e) { onCoach(e.data); };
    coach.w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); coachFail('The coach could not start in this browser.'); };
    return coach.w;
  }
  function coachReady() { // the worker, its net and the choice of GPU or CPU
    if (!coach.loaded) {
      var w = coachWorker();
      coach.loaded = Promise.all([netBytes(COACH_NET), Promise.race([gpuProbe(), new Promise(function (r) { setTimeout(function () { r(false); }, 6000); })])]).then(function (r) {
        w.postMessage({ type: 'init', wasm: wasmBytes() }); w.postMessage({ type: 'load', name: COACH_NET, bytes: r[0], gpu: GPU.ok }); });
      coach.loaded.then(null, function () { coach.loaded = null; });
    }
    return coach.loaded;
  }
  function trainOK(g) { return !!g && st.prefs.train && !g.online && g.size === 9 && g.rule === 'D'; }
  function reviewOK(g) { return !!g && !g.online && g.size === 9 && g.rule === 'D' && (g.ended || !g.live) && g.history.length > 0 && (g.userColor === S.B || g.userColor === S.W); }
  function chance(q) { return Math.max(0, Math.min(1, (q + 1) / 2)); }
  function pct(q) { return Math.round(100 * chance(q)) + '%'; }
  function dropOf(qBest, q) { return Math.max(0, chance(qBest) - chance(q)); }
  function tierOf(d) { return d <= 0.02 ? ['strong', 'Strong'] : d <= 0.06 ? ['good', 'Good'] : d <= 0.15 ? ['dubious', 'Dubious'] : ['bad', 'A mistake']; }
  function askCoach() {
    var g = st.game; if (!trainOK(g) || !canAct() || st.sel < 0 || st.askLeft <= 0) return;
    var id = ++coach.seq, move = st.sel; st.askLeft--;
    st.coach = { id: id, state: 'busy', move: move, t: g.view.next, gid: g.id }; renderCoach(); renderMsg();
    coachReady().then(function () {
      coach.w.postMessage({ type: 'advise', id: id, place: placeOf(g.rule), color: g.userColor, history: g.history, move: move, sims: GPU.ok ? 800 : 200, seed: seed32() });
    }, function () { coachFail('The coach could not load its net.'); });
  }
  function startReview() {
    var g = st.game; if (!reviewOK(g) || (st.review && st.review.state === 'busy')) return;
    var id = ++coach.seq; st.review = { id: id, state: 'busy', frac: 0, gid: g.id }; renderCoach(); renderLog();
    coachReady().then(function () {
      coach.w.postMessage({ type: 'review', id: id, place: placeOf(g.rule), color: g.userColor, history: g.history, sims: GPU.ok ? 200 : 64, seed: seed32() });
    }, function () { coachFail('The coach could not load its net.'); });
  }
  function coachFail(msg) { if (st.coach && st.coach.state === 'busy') { st.coach.state = 'error'; st.coach.err = msg; } if (st.review && st.review.state === 'busy') { st.review.state = 'error'; st.review.err = msg; } renderCoach(); }
  function onCoach(m) {
    if (m.type === 'geval') { gpuEval(m, function (r) { coach.w.postMessage(r); }); return; }
    if (m.type === 'judged' || m.type === 'judgefail' || m.type === 'judging') { onJudged(m); return; } // the count's estimate (05-count.js)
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
  // ---------- analysis mode: on a finished game or a loaded record (never in live play), the coach's visit spread for
  // both sides at the position on view; in a simultaneous game good play is a mix of moves, so it shows the spread,
  // not one best move ----------
  var ana = { on: false, side: 0, pend: null, err: null };
  function analysisOK(g) { return !!g && !g.online && g.size === 9 && g.rule === 'D' && (g.ended || !g.live) && g.records.length > 0; }
  function anaK() { return st.rv === null ? st.game.records.length : st.rv; }
  function analyse() {
    var g = st.game; if (!ana.on || !analysisOK(g) || ana.pend) return;
    var k = anaK(); g.ana = g.ana || {};
    if (g.ana[k] || displayAt(k).ended) return;
    var id = ++coach.seq; ana.pend = { id: id, g: g, k: k }; ana.err = null;
    coachReady().then(function () {
      coach.w.postMessage({ type: 'analyse', id: id, place: placeOf(g.rule), history: g.history, upto: k, sims: GPU.ok ? 1600 : 400, seed: seed32() });
    }, function () { ana.pend = null; ana.err = 'The analysis could not load its net.'; renderAna(); });
  }
  function onAna(m) {
    var p = ana.pend; ana.pend = null;
    if (m.type === 'analyse') { p.g.ana = p.g.ana || {}; p.g.ana[p.k] = m.result; } else ana.err = m.message || 'The analysis failed.';
    renderAna(); drawCurrent(); analyse();
  }
  function anaRes() { var g = st.game; return ana.on && analysisOK(g) && g.ana ? g.ana[anaK()] || null : null; }
  function renderAna() {
    var g = st.game, el = $('ana'), btn = $('anabtn'), ok = analysisOK(g);
    btn.hidden = !ok; btn.textContent = ana.on ? 'Analysis on' : 'Analysis'; btn.setAttribute('aria-pressed', ana.on ? 'true' : 'false');
    el.hidden = !(ok && ana.on); if (el.hidden) return;
    var k = anaK(), r = anaRes(), body;
    $('ana-head').textContent = 'Analysis · turn ' + (k + 1) + ', both sides to move';
    if (displayAt(k).ended) body = '<p>The game is over at this position.</p>';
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
