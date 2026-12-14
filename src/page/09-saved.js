  // ---------- saved games: every turn of a live game is written to the viewer's account (the artifact's db, under
  // games/<user id>/g/<game id>); without an account (signed out, a view-only share, a copy outside claude.ai) to this
  // browser's storage, and those games move to the account when it becomes available ----------
  var LKEY = 'sgo-arena-games-v1', MAXLOCAL = 60;
  var acct = { state: 'connecting', db: null, uid: null, col: null, list: null, writing: {}, dirty: {}, gone: {}, profileDone: false, slow: false }; // gone: deleted while a write of it was on its way
  var confirmDel = null;
  function newId() { return Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36); }
  var localList = null; // the parsed list; another tab's change (the storage event, in wire) drops it
  function localGames() {
    if (!localList) { try { var a = JSON.parse(localStorage.getItem(LKEY) || '[]'); localList = (Array.isArray(a) ? a : []).filter(savedOK); } catch (e) { localList = []; } }
    return localList;
  }
  function savedOK(r) { return !!r && typeof r === 'object' && typeof r.id === 'string' && Array.isArray(r.moves); } // a record the list can show and open
  function localStore(a) { localList = a; try { localStorage.setItem(LKEY, JSON.stringify(a)); } catch (e) {} }
  function localPut(rec) { var a = localGames().filter(function (r) { return r.id !== rec.id; }); a.unshift(rec); localStore(a.slice(0, MAXLOCAL)); }
  function localDel(id) { localStore(localGames().filter(function (r) { return r.id !== id; })); }
  function savedGames() { return acct.state === 'account' && acct.list ? acct.list : localGames(); }
  function savedById(id) { var l = savedGames(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function recFor(g) {
    var moves = []; g.history.forEach(function (t) { moves.push(t[0], t[1]); });
    var r = { id: g.sid, v: 1, rule: g.rule, size: g.size, opp: g.agent.id, userColor: g.userColor, moves: moves, turns: g.history.length,
      ended: !!g.ended, reason: g.reason || '', margin: marginOf(g), created: g.created || Date.now(), updated: Date.now() };
    if (g.resumes && g.resumes.length) r.resumes = g.resumes.slice();
    if (g.agreed) r.dead = g.agreed.dead.slice();
    if (g.disp != null) r.disp = g.disp; // the turn at which a count ended in play resuming (the next count was automatic)
    if (g.clk) { r.tc = g.clk.key; r.cl = Math.round(g.clk.my); if (g.clk.op !== null && !g.online) r.co = Math.round(g.clk.op); }
    if (g.reason === 'time' || g.reason === 'resign') r.tl = g.tloser;
    if (g.online) { r.opp = 'online'; r.oppName = (g.agent.name || 'Opponent').slice(0, 60); }
    if (g.botlog && g.botlog.length) r.bl = g.botlog.slice(); // the log of the net's moves (server.js netMove): for the record of what the bot saw
    if (g.cm) r.cm = +g.cm; // the level of the site's rules: 1 checkmate (6.4) and the suicide clause (the old 5.1), 2 the decoherence (5.1) too, 3 the ending by two pseudo passes in a row (6.3) as well, 4 the simplified captures (rule 4) as well, 5 the ban on suicide (1.5) in place of the clause, 6 the single stage, 7 the suicidal capture on groups of trappers, 8 the capturer's stone of this turn left out of the plain capture, 9 red stones blocking a capture only by the Ko clause, 10 the capture at a conflict (4.3a); a record without it is from before
    return r;
  }
  function historyOf(rec) { var h = []; for (var i = 0; i + 1 < rec.moves.length; i += 2) h.push([rec.moves[i], rec.moves[i + 1]]); return h; }
  function persist(g) { // after each turn of a live game
    if (!g || !g.live || !g.sid || !g.history.length || g.self || g.puzzle) return; // (a training game or a puzzle is not kept among the saved games)
    var rec = recFor(g);
    if (acct.state === 'account') { rec.localOnly = false; localPut(rec); pushAcct(rec); }
    else { rec.localOnly = true; localPut(rec); renderGames(); }
  }
  function pushAcct(rec) { // one write at a time per game; a newer state waits for the one in flight
    var id = rec.id, col = acct.col; // (the account of now: a write still on its way when another account signs in stays the first one's)
    if (acct.writing[id]) { acct.dirty[id] = rec; return; }
    acct.writing[id] = true;
    var body = {}; Object.keys(rec).forEach(function (k) { if (k !== 'localOnly' && !(HOST && k === 'bl')) body[k] = rec[k]; }); // (the bot's log stays in this browser: the site's server keeps none, and a long one is refused whole)
    var go = function () { return col.doc(id).set(body); };
    var first = acct.profileDone ? Promise.resolve() : acct.db.doc('games/' + acct.uid).set({ updated: Date.now() }).then(function () { acct.profileDone = true; }, function () {});
    first.then(go).then(null, function (e) {
      if (e && e.code === 'unavailable') return new Promise(function (r) { setTimeout(r, 800 + Math.random() * 800); }).then(go);
      throw e;
    }).then(function () { done(); }, function (e) {
      if (acct.col === col && e && (e.code === 'invalid_argument' || e.code === 'not_granted' || e.code === 'revoked' || e.code === 'quota_exceeded')) {
        acct.state = 'local'; acct.note = e.code === 'quota_exceeded' ? 'The account store is full; delete some games. New turns are kept in this browser.' : '';
        var last = acct.dirty[id] || rec; delete acct.dirty[id]; last.localOnly = true; localPut(last); renderGames(); // (the latest state of the game, if a newer one waited)
      } else if (acct.col === col && !acct.dirty[id]) { rec.localOnly = true; localPut(rec); } // (the write failed, e.g. offline: the record is sent again with the browser's other games, migrate)
      done();
    });
    function done() { if (acct.col !== col) return; acct.writing[id] = false; flush(id); }
  }
  // a write of this game has settled: the game deleted meanwhile is deleted again (the write may have landed after
  // the deletion); otherwise the newer state that waited is written. True when there was something to do
  function flush(id) {
    var d = acct.dirty[id]; delete acct.dirty[id];
    if (acct.gone[id]) { delete acct.gone[id]; if (acct.col) acct.col.doc(id).delete().then(null, function () {}); return true; }
    if (d && acct.state === 'account') { pushAcct(d); return true; }
    return false;
  }
  function watchGames() { // the account's games, kept up to date; its first answer moves this browser's own games to the account
    var timer = setTimeout(function () { acct.slow = true; renderGames(); }, 10000);
    return acct.col.orderBy('updated', 'desc').limit(200).onSnapshot(function (snap) {
      acct.list = snap.docs.map(function (d) { return d.data(); }).filter(savedOK);
      if (!snap.metadata.fromCache) { clearTimeout(timer); acct.slow = false; }
      if (acct.state !== 'account') { acct.state = 'account'; migrate(); }
      renderGames();
    }, function () { clearTimeout(timer); acct.state = 'local'; renderGames(); });
  }
  function initAccount() {
    if (HOST) { hostAccount(); HOST.account.onChange(hostAccount); return; } // the website: the account of its own server
    var C = window.claude;
    if (!C || typeof C.use !== 'function') { acct.state = 'local'; renderGames(); return; }
    Promise.all([C.use('db'), C.use('user')]).then(function (r) {
      var db = r[0], user = r[1];
      if (!db || !user) throw new Error('no account');
      return user.id().then(function (uid) {
        if (!uid) throw new Error('no id');
        acct.db = db; acct.uid = uid; acct.col = db.collection('games/' + uid + '/g');
        watchGames();
      });
    }).then(null, function () { acct.state = 'local'; renderGames(); });
  }
  // The website: signed in, the games are kept with the account on the site's server (standalone.js), and this
  // browser's own games move there. Signed out, the account's games leave this browser; games played without an
  // account stay in it.
  function hostAccount() {
    var A = HOST.account, me = A.me(), uid = A.signedIn() && me ? me.uid : null;
    if (uid === acct.uid && (uid || acct.state === 'local')) return;
    if (acct.unsub) { acct.unsub(); acct.unsub = null; }
    acct.writing = {}; acct.dirty = {}; acct.gone = {}; // another account, or none: what waited was the first one's
    if (!uid) {
      if (acct.uid && !A.signedIn()) localStore(localGames().filter(function (r) { return r.localOnly; }));
      acct.uid = null; acct.db = null; acct.col = null; acct.list = null; acct.state = 'local'; acct.note = ''; acct.slow = false; renderGames(); return;
    }
    acct.uid = uid; acct.db = A.games; acct.col = A.games.collection(); acct.profileDone = true; acct.list = null; acct.state = 'connecting'; renderGames();
    acct.unsub = watchGames();
  }
  // games played without the account move to it, oldest first, one write at a time. A game the account holds too
  // (played on another device meanwhile) keeps the later of its two states
  function migrate() {
    var todo = localGames().filter(function (r) { return r.localOnly; }).reverse(), known = {};
    (acct.list || []).forEach(function (r) { known[r.id] = r.updated || 1; });
    (function next() {
      var rec = todo.shift(); if (!rec) return;
      rec.localOnly = false; localPut(rec);
      if (known[rec.id] >= (rec.updated || 0) || acct.writing[rec.id]) return next(); // (being written: a turn played just now, newer than this)
      acct.writing[rec.id] = true;
      var body = {}; Object.keys(rec).forEach(function (k) { if (k !== 'localOnly' && !(HOST && k === 'bl')) body[k] = rec[k]; }); // (the bot's log stays in this browser: the site's server keeps none, and a long one is refused whole)
      var id = rec.id, settle = function (ok) { acct.writing[id] = false; if (!flush(id) && !ok) { rec.localOnly = true; localPut(rec); } if (ok) next(); };
      acct.col.doc(id).set(body).then(function () { settle(true); }, function () { settle(false); });
    })();
  }
  function deleteSaved(id) {
    localDel(id); delete acct.dirty[id];
    if (acct.state === 'account') { if (acct.writing[id]) acct.gone[id] = true; acct.col.doc(id).delete().then(null, function () {}); }
    if (st.game && st.game.sid === id) st.game.sid = newId(); // the open game, if played on, is saved afresh
    renderGames();
  }
  function openSaved(id, mode) {
    var rec = savedById(id); if (!rec || rec.rule !== 'D') return;
    if (Number.isInteger(rec.cm) && rec.cm > SITE_RULES) { toast('This game was played by newer rules than this page knows. Reload the page to open it.'); return; } // (not opened by other rules, nor written back without its level)
    // (a record is text from storage or from the account: each field is checked before it is played)
    var h = historyOf(rec), size = SIZES.indexOf(rec.size) >= 0 ? rec.size : 9, me = rec.userColor === S.W ? S.W : S.B, tl = rec.tl === 1 || rec.tl === 2 ? rec.tl : 0;
    var isPt = function (x) { return Number.isInteger(x) && x >= 0 && x < size * size; };
    var ex = { resumes: Array.isArray(rec.resumes) ? rec.resumes.filter(Number.isInteger) : [], agreed: rec.reason === 'agreed' && Array.isArray(rec.dead) && rec.dead.every(isPt) ? { dead: rec.dead } : null,
      clock: typeof rec.tc === 'string' ? { key: rec.tc, my: rec.cl, op: typeof rec.co === 'number' ? rec.co : undefined } : null, time: rec.reason === 'time' ? tl : 0, resign: rec.reason === 'resign' ? tl : 0, cm: rec.cm >= 1 && rec.cm <= SITE_RULES ? rec.cm : 0, disp: Number.isInteger(rec.disp) && rec.disp >= 0 && rec.disp <= h.length ? rec.disp : null };
    var resume = mode === 'resume' && !rec.ended && rec.opp !== 'online', opened;
    if (resume) { setPrefsFor(rec.rule, size, rec.opp); startGame(rec.rule, rec.opp, me, h, rec.id, size, ex); opened = !!st.game && st.game.sid === rec.id;
      if (opened && Array.isArray(rec.bl)) st.game.botlog = rec.bl.filter(function (x) { return typeof x === 'string'; }).slice(-600); } // (the log goes on from where it was)
    else opened = openRecord(rec.rule, rec.opp, me, h, h.length, rec.id, size, rec.opp === 'online' ? (rec.oppName || 'Opponent') : null, ex);
    var note = !SWITCHES && (resume || !onlineBusy()) ? olderNote(rec.cm, opened, resume) : null; if (note) toast(note);
    renderGames();
    try { $('board').scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' }); } catch (e) {}
  }
  // the website's word on a kept game of older rules (null: none): read under the current rules, or not opened (its turns
  // do not replay under them; put: a new game was put up in its place)
  function olderNote(cm, opened, put) {
    if (opened) return (cm || 0) === SITE_RULES ? null : 'This game was played under older rules. It is shown under the game’s current rules.';
    return 'This game was played under older rules: its turns do not replay under the game’s current rules.' + (put ? ' A new game is put up.' : '');
  }
  function savedResult(rec) {
    if (!rec.ended) return 'In progress · turn ' + (Math.floor(rec.moves.length / 2) + 1);
    if (rec.reason === 'time') return rec.tl === rec.userColor ? 'Lost on time' : 'Won on time';
    if (rec.reason === 'resign') return rec.tl === rec.userColor ? 'Resigned' : 'Won by resignation';
    var m = rec.margin || 0, you = rec.userColor === S.B ? m : -m, cm = rec.reason === 'mate' ? ', checkmate' : '';
    return m === 0 ? 'Draw' : (you > 0 ? 'Won by ' + you : 'Lost by ' + (-you)) + cm;
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var whenFmt = null; // made once: a formatter costs far more than its use, and the list has one date a game
  function whenText(ms) { try { whenFmt = whenFmt || new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); return whenFmt.format(new Date(ms)); } catch (e) { return ''; } }
  var glistHtml = null;
  function renderGames() {
    var el = $('glist'); if (!el) return;
    var list = savedGames().filter(function (r) { return r.rule === 'D'; }), cur = st.game && st.game.sid, html = ''; // (games of the old variants A and B are not shown)
    list.forEach(function (r) {
      var res = savedResult(r), cls = !r.ended ? 'live' : (/^Won/.test(res) ? 'won' : /^Lost/.test(res) ? 'lost' : 'draw');
      // (every field of a record is text from storage or from the account: none goes into the page as markup)
      var asking = confirmDel === r.id, id = esc(r.id), side = SIZES.indexOf(r.size) >= 0 ? r.size : 9, turns = Math.floor(r.moves.length / 2);
      html += '<li' + (r.id === cur ? ' aria-current="true"' : '') + '><div class="gm"><span class="res ' + cls + '">' + esc(res) + '</span>' +
        '<span class="meta">' + side + '×' + side + ' · ' + (r.opp === 'online' ? esc(r.oppName || 'Opponent') + ' (online)' : esc(r.opp)) + (r.userColor === S.W ? ' · you White' : '') + (r.tc ? ' · clock ' + esc(r.tc) : '') + ' · ' + turns + (turns === 1 ? ' turn' : ' turns') + ' · ' + esc(whenText(r.updated)) + '</span></div>' +
        '<div class="gacts">' + (!r.ended && r.opp !== 'online' && !(r.id === cur && st.game.live) ? '<button type="button" class="ghostbtn" data-act="resume" data-id="' + id + '">Resume</button>' : '') +
        '<button type="button" class="ghostbtn" data-act="review" data-id="' + id + '">Review</button>' +
        '<button type="button" class="ghostbtn del' + (asking ? ' ask' : '') + '" data-act="del" data-id="' + id + '">' + (asking ? 'Delete?' : 'Delete') + '</button></div></li>';
    });
    html = html || '<li class="empty">' + (acct.state === 'connecting' ? 'Loading your games…' : 'No saved games yet. Every game you play is saved here after its first turn.') + '</li>';
    if (html !== glistHtml) { el.innerHTML = html; glistHtml = html; } // (asked for after every turn: the list is rebuilt only when it changed)
    var sub = acct.state === 'account' ? (acct.slow ? 'saved to your account · not reachable yet, may be out of date' : 'saved to your account')
      : acct.state === 'local' ? (acct.note || 'saved in this browser only' + (HOST && !HOST.account.signedIn() ? ' · sign in to keep them with your account' : '')) : '';
    $('games-sub').textContent = sub;
  }

  // ---------- record files ----------
  function parsePoint(s, n) {
    s = s.toUpperCase(); if (s === 'PASS' || s === 'P' || s === '-') return -1;
    var m = /^([A-HJ-T])(\d{1,2})$/.exec(s); if (!m) return null;
    var c = COLS.indexOf(m[1]), r = +m[2] - 1;
    return c >= 0 && c < n && r >= 0 && r < n ? r * n + c : null;
  }
  function parseRecord(text) { // the format of Copy record; the header line and the result line are optional
    // (a record pasted on one line: the turns after the header get lines of their own, and so do Dead:, Result:, Resume
    // and Disputed after them; an error names the line of the text as pasted)
    var TURN = /(\bturn,\s*black,\s*white:)[ \t]*(?=\S)/i, head = text.replace(TURN, '$1\n');
    // the header's rules: from “SGo 11x11” to “Black:” or the end of that line, whatever stands before it on the line
    var mh = /\bsgo\s+\d{1,2}\s*[x×]\s*\d{1,2}((?:(?!black:)[^\n])*)/i.exec(head) || /^\s*sgo\b((?:(?!black:)[^\n])*)/im.exec(head), hd = mh ? mh[1] : '';
    var out = { rule: null, size: null, black: null, white: null, hist: [], resumes: [], dead: null, time: 0, err: null, head: !!mh, nm: /\bwithout checkmate\b/i.test(hd), cm: /\bmutual capture\b/i.test(hd) ? 10 : /\bKo clause\b/i.test(hd) ? 9 : /\bnew stones not blocking\b/i.test(hd) ? 8 : /\bgroups of trappers\b/i.test(hd) ? 7 : /\bone stage\b/i.test(hd) ? 6 : /\bno suicide\b/i.test(hd) ? 5 : /\bsimplified captures\b/i.test(hd) ? 4 : /\btwo (double|pseudo) passes\b/i.test(hd) ? 3 : /\bdecoherence\b/i.test(hd) ? 2 : /\bcheckmate\b/i.test(hd) ? 1 : 0 }, lines = [], lno = []; // cm: the header names checkmate (6.4)
    text.split(/\r?\n/).forEach(function (l, i) { l.replace(TURN, '$1\n').replace(/[ \t]+(?=(?:dead:|result:|resume\b|disputed\b))/gi, '\n').replace(/^(resume|disputed)\b[ \t]*(?=\S)/gim, '$1\n').split('\n').forEach(function (x) { lines.push(x); lno.push(i + 1); }); });
    var ms = /\bsgo\s+(\d{1,2})\s*[x×]\s*(\d{1,2})/i.exec(text);
    if (ms && ms[1] === ms[2] && SIZES.indexOf(+ms[1]) >= 0) out.size = +ms[1];
    var n = out.size || st.prefs.size;
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li].trim(); if (!line) continue;
      var mr = /\brule\s+([A-Z])\b/i.exec(line), mb = /\bblack:\s*([A-Za-z0-9]+)/i.exec(line), mw = /\bwhite:\s*([A-Za-z0-9]+)/i.exec(line);
      if (mr) out.rule = mr[1].toUpperCase();
      if (mb) out.black = mb[1].toLowerCase();
      if (mw) out.white = mw[1].toLowerCase();
      var mt = /^result:\s*([BW])\+(time|resign)/i.exec(line); if (mt) out[mt[2].toLowerCase()] = mt[1].toUpperCase() === 'B' ? S.W : S.B; // the loser on time, or by resignation
      if (mr || mb || mw || /^(sgo|result|turn)\b/i.test(line)) continue;
      if (/^resume\b/i.test(line)) { out.resumes.push(out.hist.length); continue; }
      if (/^disputed\b/i.test(line)) { if (out.disp == null) out.disp = out.hist.length; continue; }
      if (/^dead:/i.test(line)) { var dt = line.replace(/^dead:/i, '').split(/[\s,;]+/).filter(Boolean); out.dead = [];
        for (var di = 0; di < dt.length; di++) { if (/^none$/i.test(dt[di])) continue; var dp = parsePoint(dt[di], n); if (dp === null || dp < 0) { out.err = 'The Dead line: “' + dt[di] + '” is not a point of the board.'; return out; } out.dead.push(dp); }
        continue; }
      var all = line.split(/[\s,;]+/).filter(Boolean), rows = [all];
      if (all.length > 3 && all.length % 3 === 0 && all.every(function (x, i3) { return i3 % 3 !== 0 || /^\d+\.?$/.test(x); })) { rows = []; for (var q = 0; q < all.length; q += 3) rows.push(all.slice(q, q + 3)); } // (several turns on one line: “1 D4 E5 2 C3 pass”)
      for (var ri = 0; ri < rows.length; ri++) { var tok = rows[ri];
        if (tok.length === 3 && /^\d+\.?$/.test(tok[0])) tok = tok.slice(1);
        if (tok.length !== 2) { out.err = 'Line ' + lno[li] + ' should read “turn black white”, as in “12 D4 pass”.'; return out; }
        var a = parsePoint(tok[0], n), b = parsePoint(tok[1], n);
        if (a === null || b === null) { out.err = 'Line ' + lno[li] + ': “' + (a === null ? tok[0] : tok[1]) + '” is not a point of the ' + n + '×' + n + ' board (columns A–' + COLS[n - 1] + ' without I, rows 1–' + n + ') or “pass”.'; return out; }
        out.hist.push([a, b]); }
    }
    if (!out.hist.length) out.err = 'No turns found. Each turn is a line like “12 D4 E5”.';
    return out;
  }
  function loadRecord(text) { // returns an error message, or null when the record is open
    var p = parseRecord(text); if (p.err) return p.err;
    if (onlineBusy()) return 'Finish your own game first.'; // (before the board size changes: the online game in progress stays as it is)
    if (p.rule && p.rule !== 'D') return 'This record is of rule ' + p.rule + ', a variant of the paper that the game does not play.';
    var rule = 'D', size = p.size || st.prefs.size; // the paper's rules (the code's rule D): records name no rule, or rule D
    var userColor = p.white === 'you' ? S.W : p.black === 'you' ? S.B : S.B;
    var name = userColor === S.B ? p.white : p.black, known = agentByKey(rule, name, size);
    var ms = !known && /^(.+)s(\d+)$/.exec(name || ''), base = ms && agentByKey(rule, ms[1], size); // a net with a search of its own: g60pnashs400 (recordText)
    var opp = known ? known.id : base && base.kind === 'net' ? withSims(base, +ms[2], size).id : findAgent(rule, prefOpp(st.prefs), size).id;
    var prev = st.game; setSize(size);
    // The rules the record is played under. The artifact: those its header names (a header that names none: the
    // paper's). Moves without a header line, and every record on the website: the game's current rules.
    var named = p.head ? p.cm : null, cm = SWITCHES && p.head ? p.cm : SITE_RULES;
    var r = replay(rule, p.hist, p.resumes, undefined, cm, undefined, p.nm); // (nm: the record of a sandbox, without the checkmate count)
    if (r.bad >= 0) { if (prev) setSize(prev.size); return 'Turn ' + (r.bad + 1) + ': ' + r.why + '.' + (named !== cm ? ' The record is read under the game’s current rules' + (named !== null && !SWITCHES ? ': the site plays no others.' : '.') : ''); }
    setPrefsFor(rule, size, opp);
    openRecord(rule, opp, userColor, p.hist, undefined, null, size, null, { resumes: p.resumes, agreed: p.dead ? { dead: p.dead } : null, time: p.time, resign: p.resign, cm: cm, nm: p.nm, disp: p.disp == null ? null : p.disp });
    // a notice, where the rules are not the ones the header names, or not the game's current ones
    if (named === null) toast('No header line: the record is played under the game’s current rules.');
    else if (cm < SITE_RULES) toast(named === 0 ? 'The header names none of the game’s rules: the record is played under the paper’s rules.' : 'This record is played under the older rules its header names.');
    else if (named !== cm) toast(named === 0 ? 'The header names no rules: the record is played under the game’s current rules.' : 'This record names older rules. The site plays it under the game’s current rules.');
    return null;
  }

