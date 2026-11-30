  // ---------- saved games: every turn of a live game is written to the viewer's account (the artifact's db, under
  // games/<user id>/g/<game id>); without an account (signed out, a view-only share, a copy outside claude.ai) to this
  // browser's storage, and those games move to the account when it becomes available ----------
  var LKEY = 'sgo-arena-games-v1', MAXLOCAL = 60;
  var acct = { state: 'connecting', db: null, uid: null, col: null, list: null, writing: {}, dirty: {}, profileDone: false, slow: false };
  var confirmDel = null;
  function newId() { return Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36); }
  var localList = null; // the parsed list; another tab's change (the storage event, in wire) drops it
  function localGames() {
    if (!localList) { try { var a = JSON.parse(localStorage.getItem(LKEY) || '[]'); localList = Array.isArray(a) ? a : []; } catch (e) { localList = []; } }
    return localList;
  }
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
    if (g.clk) { r.tc = g.clk.key; r.cl = Math.round(g.clk.my); }
    if (g.reason === 'time' || g.reason === 'resign') r.tl = g.tloser;
    if (g.online) { r.opp = 'online'; r.oppName = (g.agent.name || 'Opponent').slice(0, 60); }
    return r;
  }
  function historyOf(rec) { var h = []; for (var i = 0; i + 1 < rec.moves.length; i += 2) h.push([rec.moves[i], rec.moves[i + 1]]); return h; }
  function persist(g) { // after each turn of a live game
    if (!g || !g.live || !g.sid || !g.history.length) return;
    var rec = recFor(g);
    if (acct.state === 'account') { rec.localOnly = false; localPut(rec); pushAcct(rec); }
    else { rec.localOnly = true; localPut(rec); renderGames(); }
  }
  function pushAcct(rec) { // one write at a time per game; a newer state waits for the one in flight
    var id = rec.id;
    if (acct.writing[id]) { acct.dirty[id] = rec; return; }
    acct.writing[id] = true;
    var body = {}; Object.keys(rec).forEach(function (k) { if (k !== 'localOnly') body[k] = rec[k]; });
    var go = function () { return acct.col.doc(id).set(body); };
    var first = acct.profileDone ? Promise.resolve() : acct.db.doc('games/' + acct.uid).set({ updated: Date.now() }).then(function () { acct.profileDone = true; }, function () {});
    first.then(go).then(null, function (e) {
      if (e && e.code === 'unavailable') return new Promise(function (r) { setTimeout(r, 800 + Math.random() * 800); }).then(go);
      throw e;
    }).then(function () { done(); }, function (e) {
      if (e && (e.code === 'invalid_argument' || e.code === 'not_granted' || e.code === 'revoked' || e.code === 'quota_exceeded')) {
        acct.state = 'local'; acct.note = e.code === 'quota_exceeded' ? 'The account store is full; delete some games. New turns are kept in this browser.' : '';
        rec.localOnly = true; localPut(rec); renderGames();
      }
      done();
    });
    function done() { acct.writing[id] = false; var d = acct.dirty[id]; if (d) { delete acct.dirty[id]; pushAcct(d); } }
  }
  function watchGames() { // the account's games, kept up to date; its first answer moves this browser's own games to the account
    var timer = setTimeout(function () { acct.slow = true; renderGames(); }, 10000);
    return acct.col.orderBy('updated', 'desc').limit(200).onSnapshot(function (snap) {
      acct.list = snap.docs.map(function (d) { return d.data(); }).filter(function (x) { return x && Array.isArray(x.moves); });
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
    if (!uid) {
      if (acct.uid && !A.signedIn()) localStore(localGames().filter(function (r) { return r.localOnly; }));
      acct.uid = null; acct.db = null; acct.col = null; acct.list = null; acct.state = 'local'; acct.note = ''; acct.slow = false; renderGames(); return;
    }
    acct.uid = uid; acct.db = A.games; acct.col = A.games.collection(); acct.profileDone = true; acct.list = null; acct.state = 'connecting'; renderGames();
    acct.unsub = watchGames();
  }
  function migrate() { // games played without the account move to it, oldest first, one write at a time
    var todo = localGames().filter(function (r) { return r.localOnly; }).reverse(), known = {};
    (acct.list || []).forEach(function (r) { known[r.id] = 1; });
    (function next() {
      var rec = todo.shift(); if (!rec) return;
      rec.localOnly = false; localPut(rec);
      if (known[rec.id]) return next();
      acct.writing[rec.id] = true;
      var body = {}; Object.keys(rec).forEach(function (k) { if (k !== 'localOnly') body[k] = rec[k]; });
      acct.col.doc(rec.id).set(body).then(function () { acct.writing[rec.id] = false; next(); }, function () { acct.writing[rec.id] = false; rec.localOnly = true; localPut(rec); });
    })();
  }
  function deleteSaved(id) {
    localDel(id);
    if (acct.state === 'account') acct.col.doc(id).delete().then(null, function () {});
    if (st.game && st.game.sid === id) st.game.sid = newId(); // the open game, if played on, is saved afresh
    renderGames();
  }
  function openSaved(id, mode) {
    var rec = savedById(id); if (!rec || !AGENTS[rec.rule]) return;
    var h = historyOf(rec), size = SIZES.indexOf(rec.size) >= 0 ? rec.size : 9;
    var ex = { resumes: Array.isArray(rec.resumes) ? rec.resumes : [], agreed: rec.reason === 'agreed' && Array.isArray(rec.dead) ? { dead: rec.dead } : null,
      clock: typeof rec.tc === 'string' ? { key: rec.tc, my: rec.cl } : null, time: rec.reason === 'time' ? rec.tl : 0, resign: rec.reason === 'resign' ? rec.tl : 0 };
    if (mode === 'resume' && !rec.ended && rec.opp !== 'online') { setPrefsFor(rec.rule, size, rec.opp); startGame(rec.rule, rec.opp, rec.userColor, h, rec.id, size, ex); }
    else openRecord(rec.rule, rec.opp, rec.userColor, h, h.length, rec.id, size, rec.opp === 'online' ? (rec.oppName || 'Opponent') : null, ex);
    renderGames();
    try { $('board').scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' }); } catch (e) {}
  }
  function savedResult(rec) {
    if (!rec.ended) return 'In progress · turn ' + (rec.turns + 1);
    if (rec.reason === 'time') return rec.tl === rec.userColor ? 'Lost on time' : 'Won on time';
    if (rec.reason === 'resign') return rec.tl === rec.userColor ? 'Resigned' : 'Won by resignation';
    var m = rec.margin || 0, you = rec.userColor === S.B ? m : -m;
    return m === 0 ? 'Draw' : (you > 0 ? 'Won by ' + you : 'Lost by ' + (-you));
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function whenText(ms) { try { return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function renderGames() {
    var el = $('glist'); if (!el) return;
    var list = savedGames().filter(function (r) { return !!AGENTS[r.rule]; }), cur = st.game && st.game.sid, html = ''; // (games of the old variants A and B are not shown)
    list.forEach(function (r) {
      var res = savedResult(r), cls = !r.ended ? 'live' : (/^Won/.test(res) ? 'won' : /^Lost/.test(res) ? 'lost' : 'draw');
      var asking = confirmDel === r.id;
      html += '<li' + (r.id === cur ? ' aria-current="true"' : '') + '><div class="gm"><span class="res ' + cls + '">' + res + '</span>' +
        '<span class="meta">' + (r.size || 9) + '×' + (r.size || 9) + ' · ' + (r.opp === 'online' ? esc(r.oppName || 'Opponent') + ' (online)' : r.opp) + (r.userColor === S.W ? ' · you White' : '') + (r.tc ? ' · clock ' + esc(String(r.tc)) : '') + ' · ' + r.turns + (r.turns === 1 ? ' turn' : ' turns') + ' · ' + whenText(r.updated) + '</span></div>' +
        '<div class="gacts">' + (!r.ended && r.opp !== 'online' && !(r.id === cur && st.game.live) ? '<button type="button" class="ghostbtn" data-act="resume" data-id="' + r.id + '">Resume</button>' : '') +
        '<button type="button" class="ghostbtn" data-act="review" data-id="' + r.id + '">Review</button>' +
        '<button type="button" class="ghostbtn del' + (asking ? ' ask' : '') + '" data-act="del" data-id="' + r.id + '">' + (asking ? 'Delete?' : 'Delete') + '</button></div></li>';
    });
    el.innerHTML = html || '<li class="empty">' + (acct.state === 'connecting' ? 'Loading your games…' : 'No saved games yet. Every game you play is saved here after its first turn.') + '</li>';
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
    var out = { rule: null, size: null, black: null, white: null, hist: [], resumes: [], dead: null, time: 0, err: null }, lines = text.split(/\r?\n/);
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
      if (/^dead:/i.test(line)) { var dt = line.replace(/^dead:/i, '').split(/[\s,;]+/).filter(Boolean); out.dead = [];
        for (var di = 0; di < dt.length; di++) { if (/^none$/i.test(dt[di])) continue; var dp = parsePoint(dt[di], n); if (dp === null || dp < 0) { out.err = 'The Dead line: “' + dt[di] + '” is not a point of the board.'; return out; } out.dead.push(dp); }
        continue; }
      var tok = line.split(/[\s,;]+/).filter(Boolean);
      if (tok.length === 3 && /^\d+\.?$/.test(tok[0])) tok = tok.slice(1);
      if (tok.length !== 2) { out.err = 'Line ' + (li + 1) + ' should read “turn black white”, as in “12 D4 pass”.'; return out; }
      var a = parsePoint(tok[0], n), b = parsePoint(tok[1], n);
      if (a === null || b === null) { out.err = 'Line ' + (li + 1) + ': “' + (a === null ? tok[0] : tok[1]) + '” is not a point of the ' + n + '×' + n + ' board (columns A–' + COLS[n - 1] + ' without I, rows 1–' + n + ') or “pass”.'; return out; }
      out.hist.push([a, b]);
    }
    if (!out.hist.length) out.err = 'No turns found. Each turn is a line like “12 D4 E5”.';
    return out;
  }
  function loadRecord(text) { // returns an error message, or null when the record is open
    var p = parseRecord(text); if (p.err) return p.err;
    if (p.rule && p.rule !== 'D') return 'This record is of rule ' + p.rule + ', a variant of the paper that this site does not play.';
    var rule = 'D', size = p.size || st.prefs.size; // the paper's rules (the code's rule D): records name no rule, or rule D
    var userColor = p.white === 'you' ? S.W : p.black === 'you' ? S.B : S.B;
    var name = userColor === S.B ? p.white : p.black, known = agentsFor(rule, size).some(function (a) { return a.id === name; });
    var opp = known ? name : findAgent(rule, st.prefs.opp, size).id;
    var prev = st.game; setSize(size);
    var r = replay(rule, p.hist, p.resumes);
    if (r.bad >= 0) { if (prev) setSize(prev.size); return 'Turn ' + (r.bad + 1) + ': ' + r.why + '.'; }
    setPrefsFor(rule, size, opp);
    openRecord(rule, opp, userColor, p.hist, undefined, null, size, null, { resumes: p.resumes, agreed: p.dead ? { dead: p.dead } : null, time: p.time, resign: p.resign });
    return null;
  }

