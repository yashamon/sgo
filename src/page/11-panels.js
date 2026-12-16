  // ---------- the panels ----------
  function stoneIcon(k) { return '<i class="st ' + ' bwq'[k] + '"></i>'; }
  function evChips(rec) {
    var out = '', k;
    if (rec.conflict) out += '<span class="chip same">same point →&nbsp;' + stoneIcon(rec.conflict) + '</span>';
    for (k = 1; k <= 3; k++) if (rec.captured[k]) out += '<span class="chip">' + stoneIcon(k) + '−' + rec.captured[k] + '</span>';
    var to = [0, 0, 0];
    rec.recolored.forEach(function (f) { to[f[1]]++; });
    for (k = 1; k <= 2; k++) if (to[k]) out += '<span class="chip">' + stoneIcon(3) + '→&nbsp;' + stoneIcon(k) + (to[k] > 1 ? '×' + to[k] : '') + '</span>';
    return out;
  }
  function marginOf(g) { if (g.agreed) return g.agreed.margin; if (g.mate && g.reason === 'mate') return g.mate.margin; var a = areaOf(g.view.k); return a.b - a.w; }
  var ENDWHY = { pass: 'both passed', still: 'the board stood still for two turns', full: 'the board is full', cap: 'turn ' + TURN_CAP + ', the last', agreed: 'agreed count', mate: 'checkmate' };
  function endWhy(g) { return g.reason === 'pass' && g.cm >= 3 ? 'two pseudo passes in a row' : ENDWHY[g.reason] || ''; } // (cap: a game from before the turn cap was dropped)
  // the count of the checkmate that ended the game, when its last turn is on view
  function mateShown() { var g = st.game; return g && g.mate && g.reason === 'mate' && (st.rv === null || st.rv === g.records.length) ? g.mate : null; }
  function leadText(m) { return m > 0 ? 'B+' + m : m < 0 ? 'W+' + (-m) : 'even'; }
  // a rating as shown: 1500? while it is provisional (the deviation over 110), as on Lichess
  function rtShow(r, rd) { return Math.round(r) + (rd > 110 ? '?' : ''); }
  function ratingText(me, size) { var x = me && me.ratings && me.ratings[size]; return x ? rtShow(x.r, x.rd) : '1500?'; }
  function renderAccount() { // the account, in Options (the website only)
    if (!HOST) return;
    var A = HOST.account, me = A.me(), on = A.signedIn();
    $('acct-off').hidden = on; $('acct-on').hidden = !on; $('on-name-row').hidden = on;
    $('acct-open').textContent = on ? (me ? me.name : 'Account') : 'Sign in'; $('acct-open').title = on ? 'Your account' : 'Sign in, or create an account';
    if (!A.supported()) { $('acct-create').disabled = true; $('acct-in').disabled = true; if (!on) $('acct-msg').textContent = 'This browser has no passkeys, so it cannot hold an account. Casual games work.'; }
    if (on) {
      var rs = me && me.ratings ? Object.keys(me.ratings).sort(function (a, b) { return a - b; }).map(function (k) { var x = me.ratings[k]; return k + '×' + k + ' ' + rtShow(x.r, x.rd) + ' (' + x.n + (x.n === 1 ? ' game' : ' games') + ')'; }) : [];
      $('acct-who').innerHTML = 'Signed in as <b>' + esc(me ? me.name : '…') + '</b>' + (rs.length ? ' · ' + esc(rs.join(' · ')) : ' · no rated games yet') + (me ? ' · ' + me.passkeys + (me.passkeys === 1 ? ' passkey' : ' passkeys') + (me.recovery ? ' · recovery key set' : ' · no recovery key') : '');
      $('acct-reckey').textContent = me && me.recovery ? 'Replace recovery key' : 'Create recovery key';
      var day = function (t) { if (!t) return '?'; var d = new Date(t), today = new Date().toDateString() === d.toDateString(); return today ? 'today' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
      var keys = (me && me.keys) || [];
      $('acct-keys').innerHTML = keys.map(function (k) { // the passkeys: where each was made, and whether its keeper says it is backed up
        return '<li><span class="kl"><span class="kn">' + esc(k.label) + (k.here ? ' · this sign-in' : '') + '</span><span class="km">added ' + day(k.created) + ' · last used ' + day(k.used) + ' · ' + (k.sync ? 'synced by its password manager' : 'kept on one device') + '</span></span>' +
          (keys.length > 1 ? '<button type="button" class="ghostbtn" data-key="' + esc(k.id) + '">Remove</button>' : '') + '</li>'; }).join('');
      $('acct-keys').hidden = !keys.length;
    }
  }
  function oppName(g) { return g.online ? (g.agent.name || 'Opponent') : g.label || g.agent.id; }
  function resultText(g) {
    if (g.watch) return watchResult(g);
    if (g.puzzle) return puzzleResult(g);
    if (g.reason === 'abort') return 'Game aborted before the first turn · nothing is rated';
    if (g.reason === 'time') return 'Game over · ' + (g.tloser === g.userColor ? oppName(g) + ' wins on time' : 'you win on time');
    if (g.reason === 'resign') return 'Game over · ' + (g.tloser === g.userColor ? 'you resigned' : oppName(g) + ' resigned: you win');
    var m = marginOf(g);
    var why = (g.reason === 'pass' && passAuto(g)) || g.reason === 'cap' ? endWhy(g) + ': counted as it stands' : endWhy(g);
    if (g.self) return 'Game over · ' + (m === 0 ? 'a draw' : (m > 0 ? 'Black' : 'White') + ' wins by ' + Math.abs(m)) + (why ? ' (' + why + ')' : '');
    var you = (m > 0 && g.userColor === S.B) || (m < 0 && g.userColor === S.W);
    return 'Game over · ' + (m === 0 ? 'a draw' : (you ? 'you win by ' : oppName(g) + ' wins by ') + Math.abs(m)) + (why ? ' (' + why + ')' : '');
  }
  function renderTop() {
    var g = st.game, a = g.agent, wn = (g.watch && g.watch.names) || (botsOn(g) ? g.bots.ids : g.demo ? g.demoIds : null); // (a sandbox where bots play, the demo: their names)
    var opp = g.online || g.label ? esc(oppName(g)) + '<span class="elo">' + (g.online || g.label ? 'online' : '') + '</span>'
      : g.puzzle && g.puzzle.L ? 'White<span class="elo">lesson</span>' : g.puzzle ? 'White<span class="elo">' + (g.puzzle.P.forced ? (g.puzzle.P.kind === 'live' ? 'attacks' : 'defends') : 'passes') + '</span>' : a.id + '<span class="elo">' + (a.elo ? '+' + a.elo : a.elo === 0 ? '0' : '—') + '</span>';
    $('pl-b').innerHTML = stoneIcon(1) + (wn ? esc(wn[0]) : g.userColor === S.B ? 'You' : opp) + '<span class="clk" id="clk-b" hidden></span>';
    $('pl-w').innerHTML = stoneIcon(2) + (wn ? esc(wn[1]) : g.userColor === S.W || g.self ? 'You' : opp) + '<span class="clk" id="clk-w" hidden></span>';
    $('pl-b').className = 'pl' + (!wn && g.userColor === S.B ? ' you' : '');
    $('pl-w').className = 'pl' + (!wn && (g.userColor === S.W || g.self) ? ' you' : '');
    renderClocks();
  }
  function renderAI() {
    var g = st.game, el = $('ai');
    el.hidden = !g.live || g.ended || !!g.scoring || !!g.watch || !!g.self || !!g.puzzle;
    // until my move is in, the line tells nothing of whether or when the opponent has chosen (no more than its clock
    // does: renderClocks): it is choosing, or away. Once my move is in, what it is doing (a slow bot's progress)
    var other = (!g.online && (g.loadErr || g.loading)) || (g.online && net.g && net.g.role === 'host' && !net.g.oppPeer ? 'Waiting for an opponent' : '');
    var veil = !other && st.committed === null, ready = !veil && st.aiReady;
    $('ai-text').textContent = other || oppName(g) + (g.online && !net.oppHere ? ' is away' : veil || g.online && !ready ? ' is choosing' : ready ? ' has chosen' : ' is thinking');
    $('ai-fill').style.width = veil ? '0%' : Math.round(100 * (ready ? 1 : st.aiFrac)) + '%';
    el.classList.toggle('ready', ready); el.classList.toggle('veiled', veil);
  }
  function turnLine(rec, g) {
    if (g.watch) return '<span class="t">' + rec.t + '</span><span>' + esc(watchSide(g, S.B)) + ' ' + coord(rec.m0) + ' · ' + esc(watchSide(g, S.W)) + ' ' + coord(rec.m1) + '</span>' + evChips(rec);
    if (g.self || g.puzzle) return '<span class="t">' + rec.t + '</span><span>Black ' + coord(rec.m0) + ' · White ' + coord(rec.m1) + '</span>' + evChips(rec); // (the sandbox and the puzzles: the user plays Black, or both)
    var you = g.userColor === S.B ? rec.m0 : rec.m1, ai = g.userColor === S.B ? rec.m1 : rec.m0;
    return '<span class="t">' + rec.t + '</span><span>you ' + coord(you) + ' · ' + esc(oppName(g)) + ' ' + coord(ai) + '</span>' + evChips(rec);
  }
  function renderMsg() {
    var g = st.game, n = g.records.length, msg, rec;
    if (st.rv !== null) {
      msg = (g.live ? 'Replay' : g.label ? 'Online game' : 'Loaded record') + ' · ' + (st.rv === 0 ? 'the empty board' : 'after turn ' + st.rv) + ' of ' + n;
      if (st.rv === n && g.ended && g.reason === 'time') msg += ' · ' + (g.tloser === S.B ? 'White' : 'Black') + ' won on time';
      if (st.rv === n && g.ended && g.reason === 'resign') msg += ' · ' + (g.tloser === S.B ? 'Black' : 'White') + ' resigned';
      rec = st.rv ? g.records[st.rv - 1] : null;
    } else {
      rec = g.records[n - 1];
      if (g.ended) msg = resultText(g);
      else if (g.watch) msg = st.animating ? 'Turn ' + rec.t + ' revealed' : watchLine(g);
      else if (g.scoring) msg = g.scoring.state === 'judging' ? 'Counting · estimating the dead stones…' : 'Counting · mark the dead stones, then Agree or Resume play';
      else if (g.puzzle) msg = puzzleLine(g);
      else if (st.animating) msg = 'Turn ' + rec.t + ' revealed';
      else if (botsOn(g)) msg = botsLine(g);
      else if (g.self) msg = (st.self0 === null ? 'Turn ' + g.view.next : 'Black ' + (st.self0 < 0 ? 'passes' : 'plays ' + coord(st.self0))) + ' · ' +
        (st.sel >= 0 ? coord(st.sel) + ' selected for ' + (st.self0 === null ? 'Black' : 'White') + ' · click it again or press Play' : 'choose ' + (st.self0 === null ? 'Black' : 'White') + '’s move');
      else if (g.online && net.bad) msg = net.bad; // (before the move: in the layout of a game in progress the status line under New game is not on view)
      else if (st.committed !== null) msg = (st.committed < 0 ? 'You pass' : 'You play ' + coord(st.committed)) + (st.aiReady ? (g.online ? ' · revealing' : '') : ' · waiting for ' + oppName(g)) + (g.online && !net.oppHere ? ' · the opponent is away; the game waits' : '');
      else if (st.sel >= 0) msg = coord(st.sel) + ' selected · click it again or press Play';
      else msg = 'Turn ' + g.view.next + (st.prefs.oneclick && !trainOK(g) ? ' · click a point to play it' : ' · choose a point') + (g.online && net.g && (net.g.oppPeer || net.g.oppMoves.length) && !net.oppHere ? ' · the opponent is away' : '');
    }
    if (g.demo && st.rv === null) msg = demoLine(g); // (the demo, 08d-demo.js)
    if ($('msg').textContent !== msg) $('msg').textContent = msg; // (a live region: rewritten only when it changed)
    if (rec) $('last').innerHTML = turnLine(rec, g);
    else $('last').textContent = st.rv !== null ? 'Step forward to see the first turn.' : g.watch ? 'A turn is shown when both players have made their move.' : g.puzzle && g.puzzle.L ? 'White’s moves are set by the lesson.' : g.puzzle ? (g.puzzle.P.kind === 'judge' ? 'A group is safe when the other side, moving alone, can never capture it.' : (g.puzzle.P.forced ? 'White ' + (g.puzzle.P.kind === 'live' ? 'attacks' : 'defends') + ': he answers at the same moment, with his best move.' : 'White only passes: your stone is placed at once.')) : g.self ? 'Sandbox: you choose both moves of a turn, Black’s first.' : 'Your choice stays hidden until both are in.';
    var ok = canAct();
    $('play').disabled = !(ok && st.sel >= 0);
    $('play').textContent = ok && st.sel >= 0 ? 'Play ' + coord(st.sel) : 'Play';
    $('pass').disabled = !ok;
    $('play').hidden = !!g.watch || (!!g.puzzle && g.puzzle.P.kind === 'judge'); $('pass').hidden = !!g.watch || (!!g.puzzle && !(g.puzzle.L && (tutStep(g.puzzle).play || []).indexOf('pass') >= 0)); // a spectator has no moves; in a puzzle there is no pass, and a judge puzzle has no moves
    $('new-open').classList.toggle('nudge', (g.ended && !g.puzzle) || isStaged());
  }
  function renderReplay() {
    var g = st.game, n = g.records.length, k = st.rv === null ? n : st.rv, on = st.rv !== null;
    $('replaybar').hidden = n === 0 && !overOK(g); // (a game against a bot enters the sandbox after its first turn: Sandbox is in this bar; a puzzle or an online game at once)
    if (n === 0) { $('rp-slider').max = 0; $('rp-slider').value = 0; $('rp-label').textContent = 'Start'; ['rp-first', 'rp-prev', 'rp-next', 'rp-last'].forEach(function (id) { $(id).disabled = true; }); $('rp-play').hidden = $('rp-live').hidden = true; return; }
    var sl = $('rp-slider'); sl.max = n; sl.value = k;
    $('rp-label').textContent = on ? (k === 0 ? 'Start' : 'Turn ' + k) + ' / ' + n : 'Live · ' + n + (n === 1 ? ' turn' : ' turns');
    $('rp-first').disabled = $('rp-prev').disabled = k === 0;
    $('rp-next').disabled = $('rp-last').disabled = !on || k === n;
    $('rp-play').hidden = !(on && !overAt(k) && !(g.live && k === n)) || !!g.puzzle || (!g.self && onlineBusy()); // (not out of an online game in progress)
    $('rp-live').hidden = !(on && g.live);
  }
  var logSig = '';
  function renderLog() {
    var g = st.game, list = $('turns'), A = fgaView(g) ? fgaCalc(g) : null, sig = g.id + '|' + g.records.length + '|' + g.userColor + '|' + (A ? A.n + (A.done ? 'd' : '') : -1); // (the marks: while the game analysis is on view)
    if (sig !== logSig) { // the rows: the game, its turns, the analysis's marks
      var rows = '';
      for (var u = g.records.length - 1; u >= 0; u--) {
        var r = g.records[u], am = A && A.mv[r.t - 1];
        rows += '<li><button type="button" class="row" data-t="' + r.t + '" title="Show the board after turn ' + r.t + '">' +
          '<span class="t">' + r.t + '</span><span class="mv' + (!g.watch && g.userColor === S.B ? ' you' : '') + '">' + stoneIcon(1) + coord(r.m0) + (am ? fgaBadge(am[0]) : '') + '</span>' +
          '<span class="mv' + (!g.watch && g.userColor === S.W ? ' you' : '') + '">' + stoneIcon(2) + coord(r.m1) + (am ? fgaBadge(am[1]) : '') + '</span><span class="ev">' + (am && A.luck[r.t - 1] ? '<span class="rvb luck" title="The two moves met in ' + (A.luck[r.t - 1] === 1 ? 'Black' : 'White') + '’s favor">luck</span>' : '') + evChips(r) + '</span></button></li>';
      }
      list.innerHTML = rows || '<li class="empty">No turns yet.</li>'; logSig = sig;
    }
    var old = list.querySelector('[aria-current="true"]'), c = st.rv ? list.querySelector('.row[data-t="' + st.rv + '"]') : null; // the turn on view
    if (old === c) return;
    if (old) old.removeAttribute('aria-current');
    if (!c) return;
    c.setAttribute('aria-current', 'true');
    (window.requestAnimationFrame || setTimeout)(function () { // kept in view; measured with the frame's own layout, not by forcing one now
      if (!c.isConnected || c.getAttribute('aria-current') !== 'true') return;
      var top = c.offsetTop; if (top < list.scrollTop || top > list.scrollTop + list.clientHeight - c.offsetHeight) list.scrollTop = Math.max(0, top - list.clientHeight / 2); // .turns is positioned
    });
  }
  function isStaged() {
    var g = st.game, p = st.prefs; if (!g || !g.live || g.ended || g.online || g.self || g.puzzle) return false;
    return g.rule !== p.rule || g.size !== p.size || g.agent.id !== prefOpp(p) || g.userColor !== S.B ||
      (g.clk ? g.clk.key : 'none') !== p.clock;
  }
  function renderSetup() {
    var p = st.prefs, g = st.game, html = '';
    SIZES.forEach(function (n) { $('size-' + n).setAttribute('aria-checked', String(p.size === n)); });
    $('opp-sub').textContent = 'unrated';
    var list = agentsFor(p.rule, p.size), top = Math.max.apply(null, [1600].concat(list.map(function (a) { return a.elo || 0; }))); // the bar of the top agent fills its track
    list.forEach(function (a) {
      var sel = a.id === p.opp, now = g && g.live && !g.online && !g.ended && g.rule === p.rule && g.size === p.size && (g.agent.base || g.agent.id) === a.id && !sel;
      html += '<li><button type="button" class="rung ' + a.kind + '" role="radio" aria-checked="' + sel + '" data-id="' + a.id + '">' +
        '<span class="name">' + a.id + '</span><span class="kind">' + kindOf(a).replace(/^PNash/, '<span class="pn">PNash</span>') + (now ? '<em class="tag">playing</em>' : '') + '</span>' +
        '<span class="eb"><span style="width:' + (100 * (a.elo || 0) / top).toFixed(1) + '%"></span></span><span class="elo">' + (a.elo ? '+' + a.elo : a.elo === 0 ? '0' : '—') + '</span></button></li>';
    });
    $('ladder').innerHTML = html; $('ladder').classList.toggle('unrated', !list.some(function (a) { return typeof a.elo === 'number'; })); // (no Elo column when none is rated)
    $('gpu-status').textContent = gpuStatus();
    var oa = findAgent(p.rule, prefOpp(p), p.size);
    var od = describeAgent(p.rule, oa, p.size); $('opp-detail').textContent = od; $('opp-detail').hidden = !od; // (a Monte Carlo agent's line; none for a PNash bot)
    // the search of a net bot: the one chosen, and its time a move (without a GPU the larger choices may be very slow)
    Array.prototype.forEach.call($('searchseg').querySelectorAll('[data-sims]'), function (b) { b.setAttribute('aria-checked', String(+b.getAttribute('data-sims') === (oa.sims || 100))); });
    $('search-hint').textContent = 'Simulations a move: how many positions the bot’s search evaluates before it moves. ' +
      (GPU.ok ? '' : 'This browser has no fast GPU (WebGPU) for the nets, so the search runs on the processor: 400 and 1600 may be very slow. ') + 'At ' + (oa.sims || 100) + ': ' + timeOf(oa, p.size) + '.';
    Array.prototype.forEach.call($('clockseg').querySelectorAll('[data-clock]'), function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-clock') === p.clock)); });
    $('t-train').setAttribute('aria-pressed', String(!!p.train)); $('t-train').textContent = p.train ? 'On' : 'Off';
    $('train-hint').textContent = p.size !== 9 ? 'Assisted mode is 9×9 only.'
      : p.train ? 'Select a point, then Ask coach: it rates your move and shows ' + 'what the opponent is likely to play. Two questions a turn. It never proposes a move.'
      : 'A coach (net ' + TOP9_NAME + ') rates the move you are considering, without proposing one. After a game, Analyse game marks both players’ moves.';
    var cur = findAgent(p.rule, p.opp, p.size);
    var rpt = g && g.self ? 'Back to this turn' : 'Play from here'; if ($('rp-play').textContent !== rpt) $('rp-play').textContent = rpt; // (in a sandbox Play from here is the sandbox's own button: continue against the bot)
    $('rp-play').title = g && !g.live ? 'Continues the record against ' + (p.rule === g.rule && p.size === g.size ? cur.id : findAgent(g.rule, g.agent.id, g.size).id) : g && g.self ? 'Go back to this turn: the later turns can be played again with Redo' : '';
    // the opponent: a bot, or a person (invite: a game of these choices is opened; join: a code or an open game)
    var person = st.vs === 'person', join = person && st.pm === 'join', find = person && st.pm === 'find';
    Array.prototype.forEach.call($('vsseg').querySelectorAll('[data-vs]'), function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-vs') === st.vs)); });
    Array.prototype.forEach.call($('pmseg').querySelectorAll('[data-pm]'), function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-pm') === st.pm)); });
    $('pm-field').hidden = !person; $('join-field').hidden = !join; $('open-field').hidden = !join;
    $('size-field').hidden = join; $('clock-field').hidden = join; $('go-row').hidden = join;
    $('bot-field').hidden = person; $('train-field').hidden = person; $('about-opps').hidden = person; $('search-field').hidden = person || findAgent(p.rule, p.opp, p.size).kind !== 'net';
    $('new').hidden = person; $('on-create').hidden = !person || find; $('on-seek').hidden = !find;
    // rated games: on the website, signed in, with a clock, under rule D
    var acctOn = !!(HOST && HOST.account.signedIn()), canRate = acctOn && p.clock !== 'none';
    $('rated-field').hidden = !HOST || !person || join;
    $('t-rated').disabled = !canRate; $('t-rated').setAttribute('aria-pressed', String(canRate && !!p.rated)); $('t-rated').textContent = canRate && p.rated ? 'On' : 'Off';
    $('rated-hint').textContent = !acctOn ? 'Sign in to play rated games (the Sign in button, at the top).' : p.clock === 'none' ? 'A rated game needs a clock.'
      : 'The server referees the game and both ratings change by its result. Your ' + p.size + '×' + p.size + ' rating: ' + ratingText(HOST.account.me(), p.size) + '. Leaving after the first turn loses.';
    $('new-open').classList.toggle('nudge', !!g && ((g.ended && !g.puzzle) || isStaged()));
    $('train-sandbox').title = 'Self play on the ' + p.size + '×' + p.size + ' board (the board last chosen, in New game or in the sandbox): you choose both moves of every turn. AI assist shows what the coach would play for each side.';
  }
  // a game in progress (against a bot or a person, started or resumed by the user, a turn played, not ended): the page
  // keeps the board, the turns, the banner and Options (body.focus) until the game ends
  function focusOn() { var g = st.game; return !!g && !st.zen && g.live && !g.ended && !g.auto && !g.self && !g.puzzle && !g.watch && g.records.length > 0; }
  function renderFocus() { var f = focusOn(); document.body.classList.toggle('focus', f); $('zen-open').hidden = !f || !zenOk(); $('stamps-q').hidden = !f; } // (Zen mode under Options: in a game in progress, on view)
  function renderPanels() { if (st.zen && (!st.game.live || st.game.auto || st.game.ended || st.game.scoring)) setZen(false); /* zen mode lasts while a game is in play; a count needs the page */ renderFocus(); renderFga(); renderTop(); renderAI(); renderMsg(); renderReplay(); renderLog(); renderSetup(); renderGames(); renderFired(); renderOnline(); renderCoach(); renderAna(); renderScore(); renderPuzzle(); renderLesson(); renderSandbox(); }
  function render() { if (!st.game) return; drawCurrent(); drawHover(); renderPanels(); }

  function recordText() {
    var g = st.game, on = (!g.online && !g.label && g.agent.base ? g.agent.base + 's' + g.agent.sims : oppName(g)).replace(/[^A-Za-z0-9]+/g, '') || 'opponent'; // (a net with a search of its own: g60s400, read back by loadRecord)
    var b = g.userColor === S.B ? 'you' : on, w = g.userColor === S.W ? 'you' : on;
    if (g.watch) { b = watchSide(g, S.B).replace(/[^A-Za-z0-9]+/g, '') || 'Black'; w = watchSide(g, S.W).replace(/[^A-Za-z0-9]+/g, '') || 'White'; }
    var lines = ['SGo ' + g.size + 'x' + g.size + (g.cm >= 10 ? ', with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, new stones not blocking, the Ko clause and mutual capture' : g.cm >= 9 ? ', with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, new stones not blocking and the Ko clause' : g.cm >= 8 ? ', with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, groups of trappers and new stones not blocking' : g.cm >= 7 ? ', with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage and groups of trappers' : g.cm >= 6 ? ', with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide and one stage' : g.cm >= 5 ? ', with checkmate, decoherence, two pseudo passes to end, simplified captures and no suicide' : g.cm >= 4 ? ', with checkmate, decoherence, two pseudo passes to end and simplified captures' : g.cm >= 3 ? ', with checkmate, decoherence and two pseudo passes to end' : g.cm >= 2 ? ', with checkmate and decoherence' : g.cm ? ', with checkmate' : '') + '. Black: ' + b + '. White: ' + w + '. Turn, Black, White:'];
    if (noMate(g)) lines[0] = lines[0].replace(', with checkmate, ', ', without checkmate; with ').replace(', with checkmate.', ', without checkmate.'); // (a sandbox: the rules of its level, and no checkmate count)
    if (g.disp === 0) lines.push('Disputed');
    g.records.forEach(function (r) { lines.push(r.t + ' ' + coord(r.m0) + ' ' + coord(r.m1)); if ((g.resumes || []).indexOf(r.t) >= 0) lines.push('Resume'); if (g.disp === r.t) lines.push('Disputed'); });
    if (g.agreed) lines.push('Dead: ' + (g.agreed.dead.length ? g.agreed.dead.map(coord).join(' ') : 'none'));
    if (g.ended && (g.reason === 'time' || g.reason === 'resign')) lines.push('Result: ' + (g.tloser === S.B ? 'W' : 'B') + '+' + g.reason + '.');
    else if (g.ended) { var mm = marginOf(g); lines.push('Result: ' + (mm === 0 ? 'draw' : leadText(mm)) + (g.agreed ? ', agreed count' : g.reason === 'mate' ? ', checkmate by ' + (g.mate.by === S.B ? 'Black' : 'White') : (g.reason === 'pass' && passAuto(g)) || g.reason === 'cap' ? ', counted as it stands' : '') + '.'); }
    return lines.join('\n');
  }
  // the wood grain: a few hundred faint wavy fibres, as a PNG under the board's lines. Made once, after the first paint,
  // in a worker where the browser has OffscreenCanvas (else here), so the page does not stall while it is drawn and encoded
  function drawGrain(c) { // self-contained: it is the worker's source too
    var x = c.getContext('2d'), seed = 7, rnd = function () { seed = (seed + 0x6D2B79F5) | 0; var t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (var n = 0; n < 240; n++) {
      var y0 = rnd() * 860 - 10, amp = 2 + rnd() * 7, f = 0.003 + rnd() * 0.008, ph = rnd() * 6.3, drift = (rnd() - 0.5) * 30;
      x.beginPath();
      for (var px = 0; px <= 840; px += 10) { var yy = y0 + amp * Math.sin(px * f + ph) + drift * px / 840; if (px) x.lineTo(px, yy); else x.moveTo(px, yy); }
      x.strokeStyle = 'rgba(92, 56, 18, ' + (0.025 + rnd() * 0.07).toFixed(3) + ')'; x.lineWidth = 0.5 + rnd() * 2; x.stroke();
    }
  }
  function grain() {
    function put(blob) { var rd = new FileReader(); rd.onload = function () { $('grain').setAttribute('href', String(rd.result)); }; rd.readAsDataURL(blob); }
    function here() {
      try { var c = document.createElement('canvas'); c.width = c.height = 840; drawGrain(c);
        if (c.toBlob) c.toBlob(function (b) { if (b) put(b); }, 'image/png'); else $('grain').setAttribute('href', c.toDataURL('image/png')); } catch (e) {}
    }
    try {
      if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') { here(); return; }
      var w = new Worker(URL.createObjectURL(new Blob([drawGrain.toString() + '\nvar c = new OffscreenCanvas(840, 840); drawGrain(c);\n' +
        'c.convertToBlob({ type: "image/png" }).then(function (b) { postMessage(b); }, function () { postMessage(null); });\n'], { type: 'text/javascript' })));
      w.onmessage = function (e) { w.terminate(); if (e.data) put(e.data); else here(); };
      w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); w.terminate(); here(); };
    } catch (e) { here(); }
  }

