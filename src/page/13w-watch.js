  // ---------- watching (the website): the list of the games in progress, and a game followed as a spectator. A
  // spectator joins the game's room and hears the two players' presence objects, as the players hear each other's:
  // the moves each has revealed (ms), the seal of the turn in hand (ck), the count (sc), a resignation, a loss on
  // time; a rated game's room carries the referee's view too (ref). A move is seen when both players have revealed
  // it, never before. The board is the host's: the host is Black. A spectator sends nothing (the server takes no
  // message from one), and the players see only how many are watching. ----------
  var wt = null; // the game watched: { code, nr: its room, hp, gp: the host's and the guest's presence as last heard, hs, gs: their stamps, here, names, short, msg }
  var watchList = { games: [], state: 'idle', timer: null };
  function watchLeave() { var w = wt; if (!w) return; wt = null; clearTimeout(w.timer); if (w.nr) { try { w.nr.leave(); } catch (e) {} } }
  function watchStop() { watchLeave(); startFromPrefs(true); renderOnline(); }
  function watchStart(code) {
    if (!HOST || !HOST.watch) return;
    if (onlineBusy()) { toast('Finish your own game first.'); return; }
    sandboxDrop(); net.seek = null; netLeave(); // (netLeave ends an earlier watch too)
    var w = wt = { code: code, nr: null, hp: null, gp: null, hs: {}, gs: {}, here: [false, false], names: null, short: null, msg: 'connecting to the game…' };
    renderOnline();
    HOST.watch(code).then(function (nr) {
      if (wt !== w) { try { nr.leave(); } catch (e) {} return; }
      w.nr = nr; nr.onPeers(function () { if (wt === w) withReal(watchSync); }, function () { if (wt === w) { w.msg = 'the connection to the game was lost'; renderOnline(); } });
      watchSync();
      w.timer = setTimeout(function () { if (wt === w && !w.built && !w.msg) { w.msg = 'that game is no longer being played'; renderOnline(); } }, 6000);
    }, function () { if (wt === w) { w.msg = 'the game could not be reached'; renderOnline(); } });
  }
  function watchWho(p, size) { // a player as named to spectators: [the name, the name with the rating of an account]
    var a = p.acct, n = (a && a.name) || p.name || 'Player';
    return [n, a ? n + ' (' + (a.rt && a.rt[size] ? rtShow(a.rt[size][0], a.rt[size][1]) : '1500?') + ')' : n];
  }
  // the turn counts after which play resumed: as the players say (rm), and wherever the record goes on after an ending
  function watchResumes(rule, size, hist, rm, cm) {
    setSize(size); var res = rm.slice();
    for (var n = 0; n < 80; n++) { var r = replay(rule, hist, res, undefined, cm); if (r.bad < 0 || !/already ended/.test(r.why || '') || res.indexOf(r.bad) >= 0) break; res.push(r.bad); }
    return res;
  }
  function watchSync() {
    var w = wt, nr = w && w.nr; if (!nr) return;
    var peers = nr.peers().filter(function (p) { return validP(p.presence) && p.presence.code === w.code; });
    var H = peers.filter(function (p) { var q = p.presence; return q.role === 'host' && q.rule === 'D' && SIZES.indexOf(q.size) >= 0 && typeof q.pair === 'string'; })[0] || null;
    var pair = H ? H.presence.pair : w.pair;
    var G = peers.filter(function (p) { return p.presence.role === 'guest' && (p.peer === pair || (!!w.gby && p.by === w.gby)); })[0] || null; // the guest the host paired (back under another connection: the same browser)
    var ref = nr.ref ? nr.ref() : null;
    if (H) { w.hp = H.presence; w.hs = H.st || {}; w.pair = H.presence.pair; w.hn = watchWho(H, H.presence.size); }
    if (G && w.hp) { w.gp = G.presence; w.gs = G.st || {}; w.gby = G.by || w.gby; w.gn = watchWho(G, w.hp.size); }
    w.here = [!!H, !!G];
    if (!w.hp || !w.gp) { renderOnline(); return; } // not both heard yet
    if (!cmKnown(w.hp.cm)) { w.msg = Number.isInteger(w.hp.cm) && w.hp.cm > SITE_RULES ? 'this game is played by newer rules than this page knows: reload the page to watch it' : 'this game is played by older rules: the site shows the game’s current rules only'; renderOnline(); return; } // (not shown by other rules)
    var hp = w.hp, gp = w.gp, rule = hp.rule, size = hp.size, cm = cmNorm(hp.cm); // (the level of the site's rules the game is played with)
    w.short = ref ? [ref.name[0], ref.name[1]] : [w.hn[0], w.gn[0]];
    w.names = ref ? [ref.name[0] + ' (' + rtShow(ref.rt[0][0], ref.rt[0][1]) + ')', ref.name[1] + ' (' + rtShow(ref.rt[1][0], ref.rt[1][1]) + ')'] : [w.hn[1], w.gn[1]];
    var K = Math.min(hp.ms.length, gp.ms.length) >> 1, hist = [], i;
    for (i = 0; i < K; i++) hist.push([decMv(hp.ms.substr(2 * i, 2)), decMv(gp.ms.substr(2 * i, 2))]);
    var rm = (Array.isArray(hp.rm) ? hp.rm : Array.isArray(gp.rm) ? gp.rm : []).filter(function (x) { return Number.isInteger(x) && x >= 0 && x <= K; });
    // the board: the game on view with the new turns added, or built from the record
    var g = st.game && st.game.watch === w ? st.game : null, added = null;
    var keep = !!g && g.rule === rule && g.size === size && g.cm === cm && g.history.length <= K && g.history.every(function (t, u) { return t[0] === hist[u][0] && t[1] === hist[u][1]; });
    if (keep) {
      for (var u = g.history.length; u < K; u++) {
        var t = hist[u], bad = false;
        if (g.h.ended) { if (g.resumes.indexOf(u) < 0) g.resumes.push(u); g.h.ended = false; g.h.streak = 0; g.h.passes = 0; } // the record goes on: play had resumed
        for (var j = 0; j < 2; j++) if (t[j] !== -1 && !(t[j] >= 0 && t[j] < N && g.h.k[t[j]] === 0)) bad = true;
        if (bad) { keep = false; break; }
        var rec = playTurn(S, g.h, t[0], t[1], placeOf(rule), cm);
        rec.after = { k: Array.from(g.h.k), s: Array.from(g.h.s), next: g.h.next, ended: g.h.ended };
        g.history.push([t[0], t[1]]); g.records.push(rec); g.view = rec.after;
        added = added === null ? rec : false; // a single new turn is shown landing
      }
    }
    if (!keep) {
      var rv = g && st.rv !== null ? Math.min(st.rv, K) : null;
      g = makeGame(rule, 'online', S.B, hist, true, size, { resumes: watchResumes(rule, size, hist, rm, cm), cm: cm });
      if (!g) { g = makeGame(rule, 'online', S.B, [], true, size, { cm: cm }); w.msg = 'this game cannot be shown: its record does not replay'; }
      else w.msg = '';
      g.online = true; g.watch = w; g.agent = { id: 'online', kind: 'human', name: '' };
      send({ type: 'stop' }); st.game = g; resetTurn(); st.rv = rv; $('record').hidden = true; added = null; w.built = true;
      if (w.msg) { g.ended = true; g.reason = 'abort'; render(); renderOnline(); return; }
    }
    K = g.history.length;
    var lastWhy = K ? g.records[K - 1].reason : '';
    if (g.h.ended && lastWhy === 'pass' && rm.indexOf(K) >= 0) { // play resumed after the two passes
      g.h.ended = false; g.h.streak = 0; g.h.passes = 0; g.view = { k: g.view.k, s: g.view.s, next: g.view.next, ended: false }; if (g.resumes.indexOf(K) < 0) g.resumes.push(K);
    }
    // the turn in hand: the count, if one is on (the newer marking stands, the host's on a tie). Who has sealed is not
    // shown: a spectator learns the turn when both moves are revealed, as the players do (watchLine, renderClocks)
    var ep = Math.max(hp.ep || 0, gp.ep || 0), cur = function (p) { return (p.ep || 0) === ep; };
    if (ep > 0 && g.disp == null) g.disp = g.resumes.length ? g.resumes[0] : K; // a count was disputed: End game is gone (autoCount)
    var scs = [hp, gp].map(function (p) { return cur(p) && p.sc && p.sc.k === K ? p.sc : null; });
    var newer = scs[0] && scs[1] ? (scs[1].v > scs[0].v ? scs[1] : scs[0]) : scs[0] || scs[1];
    var agree = scs.map(function (s) { return !!(s && newer && s.ok && s.v === newer.v && s.d === newer.d); });
    // the end of the game: the referee's word in a rated game; else what the players' pages say
    var over = null, r = ref && ref.result;
    if (r) {
      if (r.w === null) over = { reason: 'abort' };
      else if (r.why === 'count') over = { reason: 'agreed', dead: decodeDead(newer ? newer.d : ''), margin: r.margin };
      else if (r.why === 'rules' || r.why === 'mate') over = { reason: lastWhy };
      else over = { reason: r.why === 'time' ? 'time' : 'resign', loser: r.w === 0 ? S.W : S.B, note: r.why === 'illegal' ? 'The referee stopped the game: a move broke the rules of play.' : '' };
    } else if (hp.rs === true || gp.rs === true) over = { reason: 'resign', loser: hp.rs === true ? S.B : S.W };
    else if ((hp.tl && hp.tl.k === K) || (gp.tw && gp.tw.k === K)) over = { reason: 'time', loser: S.B };
    else if ((gp.tl && gp.tl.k === K) || (hp.tw && hp.tw.k === K)) over = { reason: 'time', loser: S.W };
    else if (agree[0] && agree[1]) over = { reason: 'agreed', dead: decodeDead(newer.d) };
    else if (g.h.ended && (lastWhy !== 'pass' || ep > 0 || cm >= 3)) over = { reason: lastWhy }; // (two pseudo passes end the game, counted as it stands; before level 3, only after a resumption)
    g.scoring = null; g.agreed = null; g.tloser = 0; w.note = '';
    if (over) {
      g.ended = true; g.reason = over.reason; g.tloser = over.loser || 0; w.note = over.note || '';
      g.mate = over.reason === 'mate' && g.records.length ? g.records[g.records.length - 1].mate || null : null;
      if (over.reason === 'agreed') g.agreed = { dead: over.dead, margin: typeof over.margin === 'number' ? over.margin : marginWith(g.view.k, over.dead) };
    } else {
      g.ended = false; g.reason = lastWhy;
      var passed = g.h.ended && lastWhy === 'pass';
      if (newer || passed) g.scoring = { k: K, from: passed ? 'pass' : 'offer', by: 'watch', state: 'watching', dead: newer ? decodeDead(newer.d) : [], suggest: null, ok: agree[0], oppOk: agree[1] };
    }
    g.agent.name = w.names[1];
    g.clk = watchClock(w, ref, K, over, !!g.scoring);
    if (added && st.rv === null) { turnSound(added); animate(added); } else render();
    renderOnline();
  }
  // the clocks as a spectator reads them: Black's (the host's) is the clock's "my", White's its "op". A rated game:
  // the referee's banks and the start of its turn. A casual game: the banks a player's page publishes with the turn
  // (bk), and the start of the turn by the server's stamps, as the players compute it (netStamps).
  function watchClock(w, ref, K, over, counting) {
    var hp = w.hp, gp = w.gp, hs = w.hs, gs = w.gs, c = newClock(ref ? ref.tc : hp.tc, true); if (!c) return null;
    var off = w.nr.offset ? w.nr.offset() : null, t0 = null;
    if (ref && ref.k === K) { c.my = ref.bank[0]; c.op = ref.bank[1]; c.ts = 1; if (ref.count || ref.result) c.held = 0; else t0 = ref.t0; }
    else {
      var b = hp.bk && hp.bk.k === K ? [hp.bk.m, hp.bk.o, hp.bk.h, hp.bk.s] : gp.bk && gp.bk.k === K ? [gp.bk.o, gp.bk.m, gp.bk.h, gp.bk.s] : null;
      if (!b || typeof b[0] !== 'number' || typeof b[1] !== 'number') return w.clkK === K ? w.clk : null; // not said for this turn yet: the clocks as last read
      c.my = b[0]; c.op = b[1]; c.ts = b[3] ? 1 : 0; // (0: the clocks have not started)
      if (b[2] || counting) c.held = 0;
      else if (c.ts) {
        var rvs = []; if (K > 0 && hp.rv && hp.rv.k === K - 1 && hs.rv) rvs.push(hs.rv); if (K > 0 && gp.rv && gp.rv.k === K - 1 && gs.rv) rvs.push(gs.rv);
        t0 = K === 0 ? hs.pair || null : rvs.length ? Math.max.apply(null, rvs) : null;
        var ep = Math.max(hp.ep || 0, gp.ep || 0), es = []; // a resumption after a count: the turn is timed afresh from it
        if (ep > 0) { if ((hp.ep || 0) === ep && hs.ep) es.push(hs.ep); if ((gp.ep || 0) === ep && gs.ep) es.push(gs.ep); }
        if (es.length && (t0 === null || Math.min.apply(null, es) > t0)) t0 = Math.min.apply(null, es);
      }
    }
    if (over) { c.held = 0; if (over.reason === 'time') { if (over.loser === S.B) c.my = 0; else c.op = 0; } }
    if (c.ts && c.held === null) {
      if (t0 === null || off === null) c.held = 0; // the start of the turn is not known: the banks, standing
      else {
        c.ts = t0 + off;
        if (hp.ck && hp.ck.k === K && hs.ck && hs.ck >= t0) c.mine = Math.max(0, c.my - (hs.ck - t0));
        if (gp.ck && gp.ck.k === K && gs.ck && gs.ck >= t0) c.theirs = Math.max(0, c.op - (gs.ck - t0));
      }
    }
    w.clk = c; w.clkK = K;
    return c;
  }
  // ---------- what the panels say of a watched game ----------
  function watchSide(g, color) { var w = g.watch; return (w && w.short && w.short[color === S.B ? 0 : 1]) || (color === S.B ? 'Black' : 'White'); }
  function watchResult(g) {
    var b = watchSide(g, S.B), wn = watchSide(g, S.W);
    if (g.reason === 'abort') return g.watch.msg ? 'This game cannot be shown' : 'Game aborted before the first turn · nothing is rated';
    if (g.reason === 'time') return 'Game over · ' + (g.tloser === S.B ? wn : b) + ' wins on time';
    if (g.reason === 'resign') return g.watch.note ? g.watch.note + ' ' + (g.tloser === S.B ? wn : b) + ' wins.' : 'Game over · ' + (g.tloser === S.B ? b : wn) + ' resigned: ' + (g.tloser === S.B ? wn : b) + ' wins';
    var m = marginOf(g), why = endWhy(g);
    return 'Game over · ' + (m === 0 ? 'a draw' : (m > 0 ? b : wn) + ' wins by ' + Math.abs(m)) + (why ? ' (' + why + ')' : '');
  }
  function watchLine(g) { // the turn in hand
    var w = g.watch, b = watchSide(g, S.B), wn = watchSide(g, S.W), away = !w.here[0] ? b : !w.here[1] ? wn : '';
    if (g.scoring) return 'Counting · the players mark the dead stones';
    return 'Turn ' + g.view.next + ' · both are choosing' + (away ? ' · ' + away + ' is away' : ''); // (nothing of a seal before the reveal)
  }
  function watchScore(g) { // the count's box: the marking and who agrees to it
    var sc = g.scoring, a = areaWith(g.view.k, sc.dead), b = watchSide(g, S.B), wn = watchSide(g, S.W);
    $('sc-head').textContent = 'Counting · ' + (sc.from === 'pass' ? (g.cm >= 3 ? 'two pseudo passes in a row' : 'both passed') : 'a player offered to end the game');
    $('sc-body').innerHTML = '<p>The players mark the dead stones. Dead stones come off, and their points count for the side around them.</p>' +
      '<p><b>Black ' + a.b + ' : White ' + a.w + '</b> · ' + leadText(a.b - a.w) + '</p>' +
      '<p class="sub">' + esc(sc.ok && sc.oppOk ? 'Both agree.' : sc.ok ? b + ' agrees to this marking.' : sc.oppOk ? wn + ' agrees to this marking.' : 'Neither has agreed yet. They may also resume play.') + '</p>';
  }
  function watchStatus() { // the line under the New game button
    var w = wt; if (!w) return '';
    return 'Watching ' + (w.short ? esc(w.short[0]) + ' – ' + esc(w.short[1]) : w.code.toUpperCase()) + (w.msg ? ' · ' + esc(w.msg) : '') + '. <button type="button" class="ghostbtn on-unwatch">Stop watching</button>';
  }
  // ---------- the list of games in progress (the Watch dialog): read when the dialog opens and every five seconds
  // while it is open; the server orders it by rating ----------
  function watchLoad() {
    if (!HOST || !HOST.live) return;
    HOST.live().then(function (j) { watchList.games = (j && Array.isArray(j.games) ? j.games : []).filter(function (x) { return x && CODE_RE.test(x.code) && Array.isArray(x.name) && Array.isArray(x.rt) && (x.cm == null || cmKnown(x.cm)); }); /* (a game of rules this page does not show is not listed: it would be refused) */ watchList.state = 'ok'; renderWatchList(); },
      function () { watchList.state = 'error'; renderWatchList(); });
  }
  function watchOpen() {
    if (watchList.state === 'idle') watchList.state = 'loading';
    renderWatchList(); openDlg($('watchdlg')); watchLoad();
    clearInterval(watchList.timer);
    watchList.timer = setInterval(function () { if ($('watchdlg').open) watchLoad(); else { clearInterval(watchList.timer); watchList.timer = null; } }, 5000);
  }
  function renderWatchList() {
    var el = $('watch-list'); if (!el) return;
    var mine = net.g ? net.g.code : '', html = '';
    watchList.games.forEach(function (x) {
      var who = [0, 1].map(function (i) { return esc(String(x.name[i] || 'Player')) + (x.rt[i] ? ' (' + rtShow(x.rt[i][0], x.rt[i][1]) + ')' : ''); }).join(' – ');
      var now = wt && wt.code === x.code;
      html += '<li' + (now ? ' aria-current="true"' : '') + '><div class="gm"><span class="res">' + who + '</span><span class="meta">' + (+x.size) + '×' + (+x.size) +
        (x.tc ? ' · clock ' + esc(String(x.tc)) : ' · no clock') + (x.rated ? ' · rated' : ' · casual') + '</span></div>' +
        '<div class="gacts">' + (x.code === mine ? '<span class="meta">your game</span>' : now ? '<span class="meta">watching</span>' : '<button type="button" class="ghostbtn" data-watch="' + x.code + '">Watch</button>') + '</div></li>';
    });
    el.innerHTML = html || '<li class="empty">' + (watchList.state === 'loading' ? 'Loading…' : watchList.state === 'error' ? 'The list could not be read.' : 'No games are being played right now.') + '</li>';
    $('watch-note').textContent = 'Games in progress, the highest rated first. A turn is shown when both players have made their move.';
  }

