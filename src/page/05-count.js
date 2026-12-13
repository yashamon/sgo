  // ---------- the count: a player's offer (End game) stops play (before level 3, both passing too). Either player marks
  // dead chains of stones (black or white; red stones cannot be marked); the engine counts the area without them; both agree
  // and the game ends with that count, or play resumes from the same turn. A bot marks the stones its playouts lose (the
  // engine's ownership) and agrees to any marking that counts no better for its opponent than its own. Rule 6.3: two
  // pseudo passes in a row end the game, counted as it stands (no stone taken off), and once a count has ended in play
  // resuming, End game is no longer offered (before level 3: then a double pass ends the game so too) ----------
  // g.disp: the turn count at which a count ended in play resuming (online, the epoch of the game says so too)
  function autoCount(g) { return !!g && !g.self && (g.disp != null || !!(g.online && net.g && (net.g.ep || 0) > 0)); }
  function passAuto(g) { return !!g && !g.self && (g.cm >= 3 || autoCount(g)); } // two pseudo passes end the game, counted as it stands (6.3; before level 3, only after a disputed count)
  function countAuto(g) { // the game ends by passing: counted as it stands
    g.ended = true; g.reason = 'pass'; g.scoring = null;
    if (!g.online) send({ type: 'stop' });
    if (g.clk) clockHold(g.clk);
    if (g.online && net.g) { net.g.finished = true; netSave(); netPublish(); }
    save(); persist(g); render(); if (g.online) renderOnline();
  }
  var AUTO_NOTE = 'End game is no longer offered: passing ends the game, counted as it stands, with no stone taken off. Capture the dead stones before you pass.';
  var judgeSeq = 0, judgeWait = {};
  function chainOf(k, i) {
    var c = k[i], out = [i], seen = {}; seen[i] = 1;
    for (var u = 0; u < out.length; u++) S.NBR[out[u]].forEach(function (q) { if (k[q] === c && !seen[q]) { seen[q] = 1; out.push(q); } });
    return out;
  }
  function areaWith(k, dead) { var K = Array.from(k); (dead || []).forEach(function (p) { if (K[p] === 1 || K[p] === 2) K[p] = 0; }); return areaOf(K); } // (a red stone is never dead: 6.3)
  function marginWith(k, dead) { var a = areaWith(k, dead); return a.b - a.w; }
  function deadFromOwn(k, own, tb, tw) { // the chains whose points went to the other side: a black chain where the mean owner is under -tb, a white one where it is over tw (0.4 each, unless given)
    tb = tb === undefined ? 0.4 : tb; tw = tw === undefined ? 0.4 : tw;
    var dead = [], seen = new Uint8Array(N);
    for (var i = 0; i < N; i++) {
      if ((k[i] !== 1 && k[i] !== 2) || seen[i]) continue;
      var ch = chainOf(k, i), m = 0; ch.forEach(function (p) { seen[p] = 1; m += own[p]; }); m /= ch.length;
      if ((k[i] === 1 && m < -tb) || (k[i] === 2 && m > tw)) dead = dead.concat(ch);
    }
    return dead.sort(function (a, b) { return a - b; });
  }
  // The estimate of the dead stones: then(dead, by, give). On 9x9 under rule D the net TOP9 (g60 of the 9×9 line, g60 PNash's net) judges (the coach's
  // worker, coach.js): it plays the position out up to fifty times, twice with search (at up to an
  // eighth of a second a turn on this device), and 48 times by its policy alone (fewer on an emptier board where
  // there is no GPU: a count late in a game has them all). A group is marked dead where its points
  // went to the other side in at least 98% of these playouts (SURE: the mean owner at 0.96 or beyond). In them no
  // player fills its own single eye, so a group with one eye dies (coach.js, countMoves). give: what a bot agrees
  // to at the count: its own groups dead where they died in more than half of the playouts, the user's only where
  // they are marked. Elsewhere, and where the net is not there within twelve seconds, fails, or has no answer forty
  // seconds after it was asked, random playouts judge (the game server's worker: the mean owner of each point over
  // 64 to 256 playouts; dead at 0.4; by: 'playouts').
  // Online both players start from the same seed (the game's code, turn and count). Each player is Black on its own
  // board, so the two boards are mirror images in the colors: the guest judges the host's board (the moves swapped)
  // and turns the answer back. Where the two estimates still differ, the host's stands (netScoreSync).
  function judge(g, then) {
    var req = ++judgeSeq, seed = seed32(), k = g.view.k;
    if (g.online && net.g) { var str = net.g.code + '|' + g.history.length + '|' + (net.g.ep || 0); seed = 2166136261; for (var i = 0; i < str.length; i++) { seed ^= str.charCodeAt(i); seed = Math.imul(seed, 16777619) >>> 0; } }
    var flip = !!(g.online && net.g && net.g.role === 'guest' && net.g.myColor === S.B);
    var msg = { type: 'judge', req: req, rule: g.rule, cm: +g.cm || 0, size: g.size, history: flip ? g.history.map(function (t) { return [t[1], t[0]]; }) : g.history, resumes: g.resumes || [], n: g.size <= 9 ? 256 : g.size <= 13 ? 128 : 64, seed: seed, init: g.init ? { k: g.init.k, s: g.init.s } : null, px: g.px || 0 };
    var useNet = g.size === 9 && g.rule === 'D' && !g.init && !g.px, rnd = null, nets = null, asked = false; // (a game from set stones or by a puzzle's rules: the playouts judge, which start from them)
    function deadOf(own, tb, tw) { return deadFromOwn(k, flip ? Array.prototype.map.call(own, function (x) { return -x; }) : own, tb, tw); }
    function finish() {
      if (!judgeWait[req] || !rnd || (useNet && !nets)) return;
      delete judgeWait[req]; delete judgeFall[req];
      if (!useNet || nets === 'none') { var dr = deadOf(rnd); then(dr, 'playouts', dr); return; }
      var bot = g.online ? 0 : g.aiColor; // (a person agrees or not by its own eyes)
      then(deadOf(nets.own, SURE, SURE), 'net', deadOf(nets.own, bot === S.B ? 0 : SURE, bot === S.W ? 0 : SURE), nets.n || 0);
    }
    judgeWait[req] = function (m) { if (m.by === 'net') nets = m; else rnd = m.own; finish(); };
    judgeFall[req] = function () { if (!nets) { nets = 'none'; finish(); } }; // the net cannot judge: the playouts alone
    send(msg);
    if (!useNet) return;
    var empty = 0; for (var q = 0; q < k.length; q++) if (!k[q]) empty++;
    var perTurn = Math.max(80, Math.min(250, Math.round(8000 / Math.max(12, empty / 1.6))));
    setTimeout(function () { if (!asked && judgeFall[req]) judgeFall[req](); }, 12000);
    var ready; try { ready = coachReady(); } catch (e) { ready = Promise.reject(e); } // no worker in this browser
    ready.then(function () {
      if (!judgeWait[req] || nets) return;
      // the playouts by the policy: 48, or fewer on an emptier board without a GPU (about 800 positions to evaluate in all)
      var nPol = coach.gpu ? 48 : Math.max(12, Math.min(48, Math.round(800 / Math.max(12, empty / 1.6))));
      asked = true; coach.w.postMessage({ type: 'judge', req: req, place: placeOf('D', g.cm), history: msg.history, resumes: msg.resumes, seed: seed, n: nPol, k: 2, sims: coachSims(64, 32), ms: Math.round(perTurn * 0.45), max: coachSims(200, 96) });
      setTimeout(function () { if (judgeFall[req]) judgeFall[req](); }, 40000);
    }, function () { if (judgeFall[req]) judgeFall[req](); });
  }
  var judgeFall = {}, SURE = 0.96; // SURE: a group's points went to the other side in 98% of the playouts
  function onJudged(m) {
    if (m.type === 'judging') { // the net is at work: the turn of its playout
      if (!judgeWait[m.req]) return;
      var gj = st.game; if (gj && gj.scoring && gj.scoring.state === 'judging' && m.turns) { gj.scoring.turns = m.turns; gj.scoring.playout = m.playout || 0; renderScore(); }
      return;
    }
    if (m.type === 'judgefail') { if (judgeFall[m.req]) judgeFall[m.req](); return; }
    if (judgeWait[m.req]) judgeWait[m.req](m);
  }
  function enterScoring(from, by) {
    var g = st.game; if (!g || g.scoring || g.ended || !g.live || g.watch) return;
    if (from === 'pass' && passAuto(g)) { countAuto(g); return; }
    if (autoCount(g)) return; // (an offer is not taken: End game is no longer offered)
    if (!g.online) send({ type: 'stop' });
    if (g.clk) clockHold(g.clk); // the clocks wait while the players count
    st.committed = null; st.sel = -1; st.aiReady = false; st.aiFrac = 0; st.coach = null;
    var sc = g.scoring = { t0: Date.now(), k: g.history.length, from: from, by: by || 'you', state: 'judging', dead: [], suggest: null, ok: false, oppOk: false };
    if (g.online) netScoreEnter();
    judge(g, function (dead, by, give, n) {
      var take = function () {
        if (st.game !== g || g.scoring !== sc) return;
        sc.suggest = dead; sc.give = give || dead; sc.state = 'marking'; sc.how = by; sc.n = n || 0;
        if (g.online) netScoreSuggest(sc.suggest); else sc.dead = sc.suggest.slice();
        render();
      };
      if (st.game !== g && st.real) withReal(take); else take(); // (a sandbox over the game meanwhile: the answer is the game's underneath)
    });
  }
  // Resign: the first click arms the button for four seconds, the second gives the game up
  function resign() {
    var g = st.game; if (!g || !g.live || g.watch || g.ended || g.scoring) return;
    if (!st.resignArm || Date.now() - st.resignArm > 4000) {
      var at = st.resignArm = Date.now(); renderScore();
      setTimeout(function () { if (st.resignArm === at) { st.resignArm = 0; renderScore(); } }, 4000); return;
    }
    if (g.online && net.g) net.g.rs = true;
    lostBy('resign', g.userColor);
  }
  function offerEnd() { if (canAct() && !autoCount(st.game) && (!st.game.online || net.oppHere)) { enterScoring('offer', 'you'); render(); } }
  function toggleDead(i) {
    var g = st.game, sc = g.scoring; if (!sc || sc.state !== 'marking' || i < 0) return;
    var k = g.view.k; if (k[i] !== 1 && k[i] !== 2) return;
    var ch = chainOf(k, i), off = sc.dead.indexOf(i) >= 0, set = {};
    sc.dead.forEach(function (p) { set[p] = 1; }); ch.forEach(function (p) { if (off) delete set[p]; else set[p] = 1; });
    sc.dead = Object.keys(set).map(Number).sort(function (a, b) { return a - b; }); sc.ok = false;
    if (g.online) netScoreMarks();
    render();
  }
  function scAgree() {
    var g = st.game, sc = g && g.scoring; if (!sc || sc.state !== 'marking') return;
    if (g.online) { sc.ok = true; netScoreOk(); render(); return; }
    if (g.self) { finishAgreed(sc.dead); return; } // training: the marking is the user's own for both sides
    var sign = g.aiColor === S.B ? 1 : -1, mine = marginWith(g.view.k, sc.dead), its = marginWith(g.view.k, sc.give || sc.suggest || []);
    if (sign * mine >= sign * its) finishAgreed(sc.dead);
    else resumePlay(false, oppName(g) + ' does not agree: by its marking the count is ' + leadText(its) + '. Play resumes.');
  }
  function finishAgreed(dead) {
    var g = st.game; g.scoring = null; g.ended = true; g.reason = 'agreed';
    if (g.clk) clockHold(g.clk);
    g.agreed = { dead: dead.slice(), margin: marginWith(g.view.k, dead) };
    if (g.online && net.g) { net.g.finished = true; netSave(); netPublish(); }
    save(); persist(g); render(); if (g.online) renderOnline();
  }
  function resumePlay(remote, why) { // why: what the toast says first (a bot that does not agree)
    var g = st.game; if (!g || !g.scoring) return;
    var k = g.history.length, sc = g.scoring; g.scoring = null;
    if (g.clk && !g.online && sc.from === 'offer' && sc.t0) { var used = Date.now() - sc.t0; if (sc.by === 'you') g.clk.my = Math.max(0, g.clk.my - used); else if (g.clk.op !== null) g.clk.op = Math.max(0, g.clk.op - used); } // an offered count's time is the offerer's (6.5; online: netStamps)
    if (g.view.ended) { // the count followed a double pass: the game goes on after it
      g.resumes.push(k); g.view = { k: g.view.k, s: g.view.s, next: g.view.next, ended: false };
      if (g.h) { g.h.ended = false; g.h.streak = 0; g.h.passes = 0; }
    }
    if (g.disp == null && !g.self) { g.disp = k; toast((why || 'Play resumes.') + ' ' + AUTO_NOTE); } // the first count that ends in play resuming: the next one is automatic
    else if (why) toast(why);
    resetTurn(); if (g.clk) clockGo(g.clk);
    if (g.online) netScoreResume(remote); else sendNew();
    save(); persist(g); render();
  }
  // the dead stones on view: the count in progress, or the agreed count at the end of the game
  function deadShown() {
    var g = st.game; if (!g) return null;
    if (g.scoring && st.rv === null) return g.scoring.dead;
    if (g.agreed && (st.rv === null || st.rv === g.records.length)) return g.agreed.dead;
    var mt = mateShown(); if (mt) return mt.dead;
    return null;
  }
  function countText(d) { var n = (d || []).length; return n === 0 ? 'no stones' : n === 1 ? 'one stone' : n + ' stones'; }
  function renderScore() {
    var g = st.game, box = $('scorebox'), sc = g && g.scoring;
    $('endbtn').hidden = !(g && g.live && !g.watch && !g.puzzle && !g.ended && !sc && !autoCount(g));
    var rb = $('resign'); rb.hidden = !(g && g.live && !g.watch && !g.self && !g.puzzle && !g.ended && !sc && (!g.online || (net.g && (net.g.oppPeer || net.g.oppMoves.length))));
    rb.textContent = st.resignArm ? 'Resign: sure?' : 'Resign'; rb.classList.toggle('armed', !!st.resignArm);
    $('endbtn').disabled = !(canAct() && (!g.online || net.oppHere));
    box.hidden = !sc || st.rv !== null; if (box.hidden) return;
    $('sc-agree').parentNode.hidden = !!g.watch; if (g.watch) { watchScore(g); return; } // a spectator reads the count
    var opp = oppName(g), a = areaWith(g.view.k, sc.dead), body;
    $('sc-head').textContent = 'Counting · ' + (sc.from === 'pass' ? (g.cm >= 3 ? 'two pseudo passes in a row' : 'both passed') : sc.by === 'you' ? 'you offered to end the game' : opp + ' offered to end the game');
    if (sc.state === 'judging') body = '<p>Estimating which stones are dead…' + (sc.turns ? ' The net ' + TOP9_NAME + ' plays the position out' + (sc.playout ? ' with search, ' + (sc.playout === 1 ? 'once' : 'a second time') : ', many times by its policy') + ': turn ' + sc.turns + '.' : '') + '</p>';
    else {
      body = '<p>' + (sc.how === 'net' ? 'The net ' + TOP9_NAME + ' played the position out ' + (sc.n || 50) + ' times, twice with search, as ' + TOP9_NAME + ' plays. A group is marked dead where it died in at least 98% of them. One eye does not save a group there.' : 'The dead stones are marked as random playouts judge them.') + ' Click a group to change its mark. Dead stones come off, and their points count for the side around them. Red stones stay.</p>' +
        '<p><b>Black ' + a.b + ' : White ' + a.w + '</b> · ' + leadText(a.b - a.w) + '</p>';
      if (!g.self) body += '<p class="sub">If play resumes, End game is no longer offered: passing ends the game, counted as it stands, with no stone taken off.</p>';
      if (!g.online) body += '<p class="sub">' + countText(sc.suggest) + ' judged dead. ' + esc(opp) + ' agrees to any marking that counts no better for you than ' + (sc.how === 'net' ? 'that one with, besides, its own groups that died in more than half of the playouts.' : 'that one.') + '</p>';
      else body += '<p class="sub">' + (sc.ok ? 'You agree. Waiting for ' + esc(opp) + '.' : sc.oppOk ? esc(opp) + ' agrees to this marking.' : 'Both players must agree to the same marking.') + '</p>';
    }
    $('sc-body').innerHTML = body;
    $('sc-agree').disabled = sc.state !== 'marking' || (g.online && sc.ok);
    $('sc-agree').textContent = g.online && sc.ok ? 'Agreed' : 'Agree';
  }
  function reviewBadge(e) {
    if (!e) return '';
    var d = dropOf(e.qBest, e.qPlayed), b = d > 0.15 ? ['bad', '??'] : d > 0.06 ? ['dubious', '?'] : d > 0.03 ? ['dubious', '?!'] : null;
    return b ? '<span class="rvb ' + b[0] + '" title="Your winning chance ' + pct(e.qPlayed) + '; the best move, ' + coord(e.best) + ', kept ' + pct(e.qBest) + '">' + b[1] + '</span>' : '';
  }
  function reviewSummary(rv) {
    var nb = 0, nd = 0, worst = null;
    rv.forEach(function (x) { var q = dropOf(x.qBest, x.qPlayed); if (q > 0.15) nb++; else if (q > 0.06) nd++; if (!worst || q > dropOf(worst.qBest, worst.qPlayed)) worst = x; });
    return (nb ? nb + (nb === 1 ? ' mistake' : ' mistakes') : 'No mistakes') + ', ' + nd + ' dubious ' + (nd === 1 ? 'move' : 'moves') + '.' +
      (worst && dropOf(worst.qBest, worst.qPlayed) > 0.06 ? ' The largest loss was at turn ' + worst.t + '.' : '');
  }
  function renderCoach() {
    var g = st.game, el = $('coach'); if (!g || !el) return;
    var head = '', body = '', opp = g.userColor === S.B ? 'White' : 'Black';
    var c = st.coach && st.coach.gid === g.id && st.coach.t === g.view.next && st.rv === null && !g.ended ? st.coach : null;
    if (c) {
      head = 'Coach · your move ' + coord(c.move);
      if (c.state === 'busy') body = '<p>Thinking…</p>';
      else if (c.state === 'error') body = '<p>' + esc(c.err || 'The coach failed.') + '</p>';
      else {
        var r = c.res, d = r.isBest ? 0 : dropOf(r.qBest, r.qMove), tier = tierOf(d);
        body = '<p><b class="tier ' + tier[0] + '">' + tier[1] + '.</b> Your winning chance with ' + coord(c.move) + ': ' + pct(r.qMove) +
          (d <= 0.005 ? ', as good as the best move.' : '; the best move keeps ' + pct(r.qBest) + '.') + '</p>';
        if (r.opp.length) {
          body += '<p class="sub">' + opp + '’s likely moves this turn, as the coach expects them (numbered on the board):</p><ol class="coachopp">';
          r.opp.forEach(function (o) {
            var lines = firedLines(o.fired, 9, o.after, null, oldCaps(st.game)).map(function (l) { return l.t; });
            body += '<li><b>' + coord(o.a) + '</b> · ' + Math.round(100 * o.share) + '%: ' + esc(lines.length ? lines.join(' ') : 'no conflict and no capture.') + ' Your chance then: ' + pct(o.q) + '.</li>';
          });
          body += '</ol>';
        }
      }
    } else if (st.review && st.review.gid === g.id && st.review.state !== 'done') {
      head = 'Review';
      body = st.review.state === 'busy' ? '<p>Reviewing your moves… ' + Math.round(100 * st.review.frac) + '%</p>' : '<p>' + esc(st.review.err || 'The review failed.') + '</p>';
    } else if (g.review && st.rv && g.review[st.rv - 1]) {
      var e = g.review[st.rv - 1], dd = dropOf(e.qBest, e.qPlayed), tt = tierOf(dd), mine = g.history[st.rv - 1][g.userColor === S.B ? 0 : 1];
      head = 'Review · turn ' + e.t;
      body = '<p>You played ' + coord(mine) + ': <b class="tier ' + tt[0] + '">' + tt[1].toLowerCase() + '</b>, winning chance ' + pct(e.qPlayed) + '.' +
        (mine === e.best || dd <= 0.005 ? ' The coach agrees.' : ' The coach preferred ' + coord(e.best) + ' (ringed, if still empty), keeping ' + pct(e.qBest) + '.') + '</p><p class="sub">' + reviewSummary(g.review) + '</p>';
    } else if (g.review) {
      head = 'Review';
      body = '<p>' + reviewSummary(g.review) + ' Step through the game: each turn shows the coach’s view, and the turn list marks ?! ? ??.</p>';
    }
    el.hidden = !head || (st.zen && st.zenRules); // (in zen mode the coach's answer shows where the rules banner does, one at a time)
    if (head) { $('coach-head').textContent = head; $('coach-body').innerHTML = body; }
    var ask = $('ask'), show = trainOK(g) && g.live && !g.ended && st.rv === null;
    ask.hidden = !show;
    if (show) { ask.disabled = !(canAct() && st.sel >= 0 && st.askLeft > 0 && !(st.coach && st.coach.state === 'busy'));
      ask.textContent = st.askLeft > 0 ? 'Ask coach (' + st.askLeft + ')' : 'No questions left'; }
    var za = $('zen-ask'), was = za.hidden; za.hidden = !show; za.disabled = !show || ask.disabled; // the same button, small, among zen mode's buttons, with its key
    za.innerHTML = st.askLeft > 0 ? 'Ask coach<span class="zk"> (' + esc(st.prefs.kAsk) + ')</span> · ' + st.askLeft + ' left' : 'No questions left';
    if (st.zen && was !== za.hidden) fitZen();
    var rb = $('reviewbtn'); rb.hidden = !reviewOK(g) || !!g.review;
    rb.disabled = !!(st.review && st.review.state === 'busy');
  }

