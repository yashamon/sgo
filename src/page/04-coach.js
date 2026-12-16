  // ---------- assisted mode: the coach (coach.js in its own worker, net TOP9: g60 of the 9×9 line) evaluates a move the player is
  // considering, without proposing one; after a game it analyses every turn (Analyse game, below) ----------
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
  // ---------- the game analysis (Analyse game): every turn of a finished game, a record, an online game over or a
  // sandbox, both players' moves, by the coach of the board side (coach.js fullAnalysis). A move is judged against the
  // other side's likely moves (the search's spread), never against the move the other side then played: its loss is
  // the winning chance the best move kept less the chance of the move played. Marks: ?? a loss of more than 15 points,
  // ? more than 6, ?! more than 3; ! the best move, by 10 points or more over the next best (the only good move); !! such
  // a move that the net's policy alone gave less than 5% (found by reading, not by instinct). A turn is lucky for a
  // side when the board after it is better for that side, by 15 points or more, than the two moves' losses foretold:
  // the two moves met in its favor. The graph: Black's winning chance after every turn.
  // The analysis is a view of the page (st.fgav: the game it is on; body.fgaon): its panel stands at the right of the
  // board in the place of Your games (under the board on a narrow window), the turn list carries the marks, the board
  // shows the marks on the stones of the turn on view and, as numbered translucent stones, each side's top moves at
  // the position on view (10-drawing.js fgaMarks; the winning chance of one under the pointer: fgaTip), and the
  // evaluation bar stands beside the board. Exit analysis brings the page back; what was analysed is kept with the
  // game while the page is open, and an analysis stopped goes on from where it stopped ----------
  var FGA = { blunder: 0.15, mistake: 0.06, inacc: 0.03, only: 0.10, instinct: 0.05, luck: 0.15, swing: 0.10, show: 0.08 }; // (show: a top move other than the first is drawn from this share of the visits)
  var HOVER = false; try { HOVER = window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) {} // (a pointer that can stand over a stone)
  var FGA_WORDS = { '!!': 'brilliant', '!': 'the only good move', '?!': 'an inaccuracy', '?': 'a mistake', '??': 'a blunder' };
  function fgaOK(g) { return !!g && !overLive() && !g.puzzle && !g.demo && !g.init && !g.watch && (g.size === 9 || !!NETS[g.size]) && g.rule === 'D' && g.records.length > 0 && (g.online ? g.ended : g.ended || !g.live || !!g.self); }
  function fgaKey(g, n) { return JSON.stringify([g.history.slice(0, n), (g.resumes || []).filter(function (r) { return r <= n; })]); }
  function fgaOf(g) { var F = g && g.fga; return F && g.history.length >= F.n && fgaKey(g, F.n) === F.key ? F : null; } // (a sandbox's Undo below the turns analysed: gone)
  function fgaBusy(g) { return !!(st.fga && st.fga.state === 'busy' && st.fga.g === g); }
  function fgaView(g) { return !!g && st.fgav === g && fgaOK(g) && (!!fgaOf(g) || !!(st.fga && st.fga.g === g)); } // the analysis is on view for game g
  function fgaWhole(g) { var F = fgaOf(g); return !!(F && F.done && F.n === g.history.length); } // every turn of g is analysed
  function fgaStop() { // stopped by the user: what it found so far stays, and it goes on only when asked (Continue; held)
    if (st.fga && st.fga.state === 'busy' && coach.w) coach.w.postMessage({ type: 'stop' });
    if (st.fga && st.fga.g.fga) st.fga.g.fga.held = true;
    st.fga = null;
  }
  // a sandbox's line cut back to its first k turns (Undo, Back to this turn): their analysis stays
  function fgaCut(g, k) { var F = g.fga; if (!F || F.n <= k) return; F.turns = F.turns.slice(0, k); F.n = k; F.key = fgaKey(g, k); F.end = null; F.done = false; F.calc = null; }
  // in a sandbox in play the analysis on view follows the line: a turn played or taken back is analysed by itself
  function fgaFollow(g) { return fgaView(g) && !!g.self && g.live && !st.fga && !fgaWhole(g) && !(g.fga && g.fga.held) && !st.animating; }
  function fgaStart(g) { // the turns analysed already are kept: the coach goes on after them
    var n = g.history.length, id = ++coach.seq, old = fgaOf(g), keep = old ? old.turns.slice(0, n) : [];
    g.fga = { n: n, key: fgaKey(g, n), turns: keep, end: null, done: false, held: false };
    st.fga = { id: id, state: 'busy', frac: n ? keep.length / n : 0, g: g, err: null };
    coachReady(g.size).then(function () { // (off 9×9 a search costs several times more: fewer simulations)
      if (!st.fga || st.fga.id !== id) return;
      coach.w.postMessage({ type: 'fga', id: id, place: placeOf(g.rule, g.cm) | (g.px || 0), history: g.history.slice(0, n), resumes: g.resumes || [], from: keep.length, sims: g.size === 9 ? coachSims(200, 64) : coachSims(100, 32), seed: seed32() });
    }, function () { coachFail('The coach could not load its net.'); });
  }
  function fgaEnter() { // Analyse game
    var g = st.game; if (!fgaOK(g)) return;
    st.fgav = g; st.tip = -1;
    if (!fgaWhole(g) && !fgaBusy(g)) fgaStart(g);
    render();
  }
  function fgaExit() { fgaStop(); st.fgav = null; st.tip = -1; render(); } // Exit analysis: the page as it was
  function fgaToggle() { if (fgaView(st.game)) fgaExit(); else fgaEnter(); }
  function fgaMore() { var g = st.game; if (fgaView(g) && !fgaBusy(g) && !fgaWhole(g)) { fgaStart(g); render(); } } // an analysis stopped, or a line that grew: on from there
  function onFga(m) {
    var f = st.fga, F = f.g.fga;
    if (m.type === 'fgastep') { if (F && m.step.t === F.turns.length + 1) F.turns.push(m.step); f.frac = m.frac; }
    else if (m.type === 'fga') { if (F) { F.end = m.result.end; F.done = true; } st.fga = null; }
    else if (m.type === 'error') { f.state = 'error'; f.err = m.message; }
    if (f.g === st.game) { renderFga(); renderAna(); renderLog(); drawCurrent(); drawHover(); } // (renderAna: the evaluation bar)
  }
  // Black's winning chance at the end of the turns analysed: by the coach's search, or the result of the game over there
  function fgaEnd(g, F) {
    if (F.end) return chance((F.end.vB - F.end.vW) / 2);
    var m = g.reason === 'time' || g.reason === 'resign' ? (g.tloser === S.B ? -1 : 1) : marginOf(g); return m > 0 ? 1 : m < 0 ? 0 : 0.5;
  }
  // what the analysis says, worked out from the coach's numbers (kept until more turns come): P[i] Black's chance before
  // turn i + 1; mv[i][c] the move of side c at turn i + 1 (loss, mark, the coach's best); luck[i] 1 or 2: the side the
  // turn's moves met in favor of (0 none); sum[c] the counts of the marks and the mean loss; swings: the largest changes
  function fgaCalc(g) {
    var F = fgaOf(g); if (!F) return null;
    if (F.calc && F.calc.n === F.turns.length && F.calc.done === F.done) return F.calc;
    var T = F.turns, P = [], mv = [], luck = [], swings = [];
    T.forEach(function (x, i) { P[i] = chance((x.B.v - x.W.v) / 2); });
    if (F.done) P[T.length] = fgaEnd(g, F);
    T.forEach(function (x, i) {
      mv[i] = [x.B, x.W].map(function (e, c) {
        var played = g.history[i][c], loss = played === e.best ? 0 : e.qPlayed === null || e.qBest === null ? null : dropOf(e.qBest, e.qPlayed);
        var gap = e.q2 === null ? 0 : chance(e.qBest) - chance(e.q2);
        var mark = loss === null ? '' : loss > FGA.blunder ? '??' : loss > FGA.mistake ? '?' : loss > FGA.inacc ? '?!' : loss <= 0.005 && gap >= FGA.only ? (e.prior < FGA.instinct ? '!!' : '!') : '';
        return { played: played, loss: loss, mark: mark, best: e.best, qBest: e.qBest, qPlayed: e.qPlayed, gap: gap, prior: e.prior };
      });
      var b = mv[i][0], w = mv[i][1];
      luck[i] = 0;
      if (P[i + 1] !== undefined && b.loss !== null && w.loss !== null) { var L = P[i + 1] - (P[i] - b.loss + w.loss); if (Math.abs(L) >= FGA.luck) luck[i] = L > 0 ? 1 : 2; luck[i] && (mv[i].luck = L); }
      if (P[i + 1] !== undefined && Math.abs(P[i + 1] - P[i]) >= FGA.swing) swings.push(i);
    });
    swings.sort(function (a, b) { return Math.abs(P[b + 1] - P[b]) - Math.abs(P[a + 1] - P[a]); }); swings = swings.slice(0, 5);
    var sum = [0, 1].map(function (c) {
      var o = { '!!': 0, '!': 0, '?!': 0, '?': 0, '??': 0, lucky: 0, loss: 0, n: 0 };
      mv.forEach(function (m, i) { var e = m[c]; if (e.mark) o[e.mark]++; if (e.loss !== null) { o.loss += e.loss; o.n++; } if (luck[i] === c + 1) o.lucky++; });
      return o; });
    F.calc = { n: T.length, done: F.done, total: F.n, P: P, mv: mv, luck: luck, sum: sum, swings: swings };
    return F.calc;
  }
  function coachFail(msg) { if (st.coach && st.coach.state === 'busy') { st.coach.state = 'error'; st.coach.err = msg; } if (st.fga && st.fga.state === 'busy') { st.fga.state = 'error'; st.fga.err = msg; }
    if (ana.pend) { ana.bad = { g: ana.pend.g, k: ana.pend.k }; ana.pend = null; ana.err = msg; renderAna(); } // (an assist under way: not left on "Searching…")
    renderCoach(); renderFga(); }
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
    if (st.fga && m.id === st.fga.id) onFga(m);
  }
  // ---------- AI assist: in a sandbox (self play, 08-games.js), in live play, the coach's visit spread for both sides
  // at the position on view; it shows the side whose move is being chosen. In a simultaneous game good play is a mix
  // of moves, so it shows the spread, not one best move. (A game over or a record has Analyse game, above: while that
  // is on view the assist stands aside) ----------
  var ana = { on: false, side: 0, pend: null, err: null, bad: null };
  function overLive() { var r = st.real; return !!(r && r.kind === 'online' && r.ctx.game && !r.ctx.game.ended); } // a sandbox over an online game in progress: no coach, no bots there
  function analysisOK(g) { return !!g && !g.online && !overLive() && !g.puzzle && !g.demo && !g.init && (g.size === 9 || !!NETS[g.size]) && g.rule === 'D' && (g.ended || !g.live || !!g.self) && (g.records.length > 0 || !!g.self); }
  function assistOK(g) { return analysisOK(g) && !!g.self && g.live && !g.ended && !g.scoring; } // the sandbox in play
  function assistOn(g) { return ana.on && assistOK(g) && !fgaView(g); }
  function anaK() { return st.rv === null ? st.game.records.length : st.rv; }
  function analyse() {
    var g = st.game; if (!assistOn(g) || ana.pend) return;
    var k = anaK(); g.ana = g.ana || {};
    if (g.ana[k] || overAt(k) || (ana.bad && ana.bad.g === g && ana.bad.k === k)) return; // (a position whose analysis failed is not asked again and again)
    var id = ++coach.seq; ana.pend = { id: id, g: g, k: k, line: JSON.stringify([g.history.slice(0, k), g.resumes || []]) }; ana.err = null;
    var ready; try { ready = coachReady(g.size); } catch (e) { ana.bad = { g: g, k: k }; ana.pend = null; ana.err = 'The assist could not start in this browser.'; return; }
    ready.then(function () { // (off 9×9 a search costs several times more: fewer simulations)
      coach.w.postMessage({ type: 'analyse', id: id, place: placeOf(g.rule, g.cm) | (g.px || 0), history: g.history, resumes: g.resumes || [], upto: k, sims: g.size === 9 ? coachSims(1600, 400) : coachSims(800, 100), seed: seed32() });
    }, function () { ana.bad = { g: g, k: k }; ana.pend = null; ana.err = 'The assist could not load its net.'; renderAna(); });
  }
  function onAna(m) {
    var p = ana.pend; ana.pend = null;
    var same = p.g.history.length >= p.k && JSON.stringify([p.g.history.slice(0, p.k), p.g.resumes || []]) === p.line; // (a sandbox's Undo may have changed the line since it was asked)
    if (!same) {} else if (m.type === 'analyse') { p.g.ana = p.g.ana || {}; p.g.ana[p.k] = m.result; } else { ana.err = m.message || 'The assist failed.'; ana.bad = { g: p.g, k: p.k }; }
    renderAna(); drawCurrent(); analyse();
  }
  // the evaluation bar beside the board (as on Lichess): Black's winning chance at the position on view, by the game
  // analysis (the chance before the next turn) or by the assist; the result at the end of the game; while a position
  // is searched, the last value, faded
  function renderEval(g, on) {
    var e = $('evalbar'); e.hidden = !on; if (!on) return;
    var k = anaK(), end = g.ended && k === g.records.length, b = null, tip = '', shown = false;
    // (the last position of a game over: its result, however it ended)
    if (end) { var m = g.reason === 'time' || g.reason === 'resign' ? (g.tloser === S.B ? -1 : 1) : marginOf(g); b = m > 0 ? 1 : m < 0 ? 0 : 0.5; tip = resultText(g); }
    else if (fgaView(g)) { var A = fgaCalc(g); if (A && A.P[k] !== undefined) { b = A.P[k]; shown = true; } }
    else { var r = anaRes(); if (r && !r.ended) { b = chance(r.value); shown = true; } }
    if (shown) tip = 'Black’s winning chance ' + Math.round(100 * b) + '%';
    e.classList.toggle('wait', b === null); var top = g.userColor === S.W; e.classList.toggle('top', top); // (the user's side at the bottom)
    if (b === null && e.dataset.gid !== String(g.id)) b = 0.5; // (another game: no value of the one before; even, faded, while searched)
    if (b === null) return;
    e.dataset.gid = String(g.id);
    $('eb-fill').style.height = (100 * b).toFixed(1) + '%';
    var lead = b >= 0.5, n = $('eb-n'); n.textContent = shown ? String(Math.min(99, Math.round(100 * (lead ? b : 1 - b)))) : '';
    n.className = 'eb-n ' + (lead !== top ? 'lo' : 'hi') + (lead ? ' onb' : ' onw');
    e.setAttribute('aria-valuenow', String(Math.round(100 * b))); e.setAttribute('aria-valuetext', tip); e.title = tip;
  }
  function anaRes() { var g = st.game; return assistOn(g) && g.ana ? g.ana[anaK()] || null : null; }
  function renderAna() {
    var g = st.game, el = $('ana'), fv = fgaView(g), ok = analysisOK(g), as = $('assist'), tr = !!g.self && !g.demo && g.live && !g.ended && !g.scoring && !fv, on = assistOn(g);
    as.hidden = !tr; as.disabled = !ok; as.textContent = !ok ? 'AI assist: ' + netSides() : ana.on ? 'AI assist on' : 'AI assist'; as.setAttribute('aria-pressed', ok && ana.on ? 'true' : 'false');
    el.hidden = !on; renderEval(g, on || fv); if (!on) return;
    var k = anaK(), r = anaRes(), body;
    $('ana-head').textContent = 'AI assist · turn ' + (k + 1) + ', both sides to move';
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
