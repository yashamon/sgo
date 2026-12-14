  // ---------- online play: two people in their own browsers, through the artifact's room on claude.ai. A host lists a
  // game in the lobby; the guest joins its named room. Each turn both publish a commitment (a hash of the turn, their
  // role, their move and a random salt) before either reveals the move, so neither sees the other's choice first. The
  // presence objects carry everything (absolute state, re-sent on reconnect); a reload resumes from this browser. ----------
  var net = { room: null, user: null, state: 'idle', lobby: [], nr: null, g: null, op: null, oppHere: false, bad: '', halt: false, msg: '' };
  var NKEY = 'sgo-arena-online-v1', CODE_RE = /^[a-z0-9]{6}$/, MS_RE = /^([0-9a-z]{2}|--)*$/;
  function encMv(m) { return m < 0 ? '--' : (m < 36 ? '0' : '') + m.toString(36); }
  function decMv(s) { return s === '--' ? -1 : parseInt(s, 36); }
  function encMoves(a) { return a.map(encMv).join(''); }
  function cmKnown(c) { return SWITCHES ? c == null || c === true || c === false || (Number.isInteger(c) && c >= 0 && c <= SITE_RULES) : c === SITE_RULES; } // a level of the rules this page can play (the website: the game's current rules only)
  function cmNorm(c) { return Number.isInteger(c) && c >= 2 && c <= SITE_RULES ? c : 1; } // as a game is played: an older page's game (no level, or true) at level 1
  function randHex(nb) { var a = new Uint8Array(nb); try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < nb; i++) a[i] = Math.random() * 256 | 0; } return Array.prototype.map.call(a, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join(''); }
  function digest(str) { // SHA-256, first 128 bits in hex (FNV-1a as a fallback where SubtleCrypto is missing)
    try { return crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)).then(function (buf) { return Array.prototype.map.call(new Uint8Array(buf).slice(0, 16), function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join(''); }); }
    catch (e) { var h = '', seeds = [2166136261, 84696351, 3735928559, 1597334677];
      seeds.forEach(function (s0) { var hh = s0 >>> 0; for (var i = 0; i < str.length; i++) { hh ^= str.charCodeAt(i); hh = Math.imul(hh, 16777619) >>> 0; } h += ('00000000' + hh.toString(16)).slice(-8); });
      return Promise.resolve(h); }
  }
  function commitText(g, k, role, mv, salt) { return 'sgo|' + g.code + '|' + k + '|' + role + '|' + mv + '|' + salt + (g.ep ? '|e' + g.ep : ''); }
  var TC_RE = /^\d{1,3}\+\d{1,3}$/;
  function validOpen(o) { return o && typeof o === 'object' && CODE_RE.test(o.code) && o.rule === 'D' && SIZES.indexOf(o.size) >= 0 && (o.hc === 'b' || o.hc === 'w') && (o.q === undefined || o.q === 1) && (o.rt === undefined || o.rt === 1) && (o.tc === undefined || o.tc === null || (typeof o.tc === 'string' && TC_RE.test(o.tc))); }
  function validP(p) {
    if (!p || p.v !== 1 || (p.role !== 'host' && p.role !== 'guest') || typeof p.code !== 'string') return false;
    if (typeof p.ms !== 'string' || !MS_RE.test(p.ms) || p.ms.length > 1200) return false;
    if (p.ck && !(Number.isInteger(p.ck.k) && p.ck.k >= 0 && /^[0-9a-f]{32}$/.test(p.ck.h))) return false;
    if (p.rv && !(Number.isInteger(p.rv.k) && p.rv.k >= 0 && /^([0-9a-z]{2}|--)$/.test(p.rv.m) && /^[0-9a-f]{16}$/.test(p.rv.s))) return false;
    if (p.t0 !== undefined && typeof p.t0 !== 'number') return false;
    if (p.ep !== undefined && !(Number.isInteger(p.ep) && p.ep >= 0 && p.ep < 10000)) return false;
    if (p.tc !== undefined && p.tc !== null && !(typeof p.tc === 'string' && TC_RE.test(p.tc))) return false;
    if (p.cl && !(Number.isInteger(p.cl.k) && p.cl.k >= 0 && typeof p.cl.l === 'number' && p.cl.l >= 0 && p.cl.l < 1e9)) return false;
    if (p.tl && !(Number.isInteger(p.tl.k) && p.tl.k >= 0)) return false;
    if (p.tw && !(Number.isInteger(p.tw.k) && p.tw.k >= 0)) return false;
    if (p.rs !== undefined && p.rs !== null && p.rs !== true) return false;
    if (p.sc && !(Number.isInteger(p.sc.k) && p.sc.k >= 0 && Number.isInteger(p.sc.v) && p.sc.v >= 0 && typeof p.sc.d === 'string' && MS_RE.test(p.sc.d) && p.sc.d.length <= 800 && typeof p.sc.ok === 'boolean')) return false;
    return true;
  }
  function netSave() {
    var g = net.g; try { if (!g || g.finished) localStorage.removeItem(NKEY); else localStorage.setItem(NKEY, JSON.stringify({ code: g.code, role: g.role, rule: g.rule, size: g.size, cm: g.cm, myColor: g.myColor,
      myMoves: g.myMoves, oppMoves: g.oppMoves, ck: g.ck, rv: g.rv, oppCk: g.oppCk, oppBy: g.oppBy, sid: g.sid, created: g.created, ep: g.ep || 0, resumes: g.resumes || [], clk: g.clk || null, sv: g.sv || null, quick: !!g.quick, rated: !!g.rated, at: Date.now() })); } catch (e) {}
  }
  function netPublish() {
    var g = net.g; if (!g || !net.nr) return;
    var p = { v: 1, role: g.role, code: g.code, t0: net.t0, ms: encMoves(g.myMoves), ck: g.ck ? { k: g.ck.k, h: g.ck.h } : null, rv: g.rv, ep: g.ep || 0, sc: g.sc || null };
    if (g.clk) { p.cl = g.ck && typeof g.ck.l === 'number' ? { k: g.ck.k, l: g.ck.l } : null; p.tl = g.tl || null; p.tw = g.tw || null; } // the clock: my time left at my seal; a loss or a claim on time
    if (g.rs) p.rs = true; // I resigned
    if (g.cm) p.cm = g.cm; // the level of the rules this page plays (the guest too: the host checks it, netPeers)
    if (g.role === 'host') { p.rule = g.rule; p.size = g.size; p.cm = g.cm; p.hc = g.myColor === S.B ? 'b' : 'w'; p.pair = g.oppPeer || null; p.tc = g.clk ? g.clk.key : null; }
    if (g.role === 'guest' && g.rule) { p.size = g.size; p.tc = g.clk ? g.clk.key : null; } // the board and the clock the guest joined (a rated game: the server wants them equal to the host's now)
    if (g.rated) p.rt = 1; // a rated game: the host asks for it, the guest joined it as such (the server wants both)
    // for spectators and the site's list of games in progress (13w-watch.js): the turn counts after which play
    // resumed; the clocks at the start of the turn in hand (m: mine, o: the opponent's, h: held, s: started); the end
    if (g.resumes && g.resumes.length) p.rm = g.resumes.slice(-20);
    var c = g.clk, game = st.game; if (c && game && game.online && !game.watch) p.bk = { k: game.records.length, m: Math.round(c.my), o: Math.round(c.op), h: c.held !== null ? 1 : 0, s: c.ts ? 1 : 0 };
    if (g.finished) p.ov = 1;
    net.nr.presence(p).then(null, function () {});
  }
  function lobbyOpen(on) {
    var g = net.g; if (!net.room) return;
    net.room.presence({ open: on && g ? { code: g.code, rule: g.rule, size: g.size, cm: g.cm, hc: g.myColor === S.B ? 'b' : 'w', tc: g.clk ? g.clk.key : null, q: g.quick ? 1 : undefined, rt: g.rated ? 1 : undefined } : null }).then(null, function () {});
  }
  // the page connects only when a person is chosen as the opponent (New game), or to resume an online game
  function netNeed() { if (net.state !== 'idle') return; net.state = 'connecting'; renderOnline(); netInit(); }
  function netInit() {
    var C = window.claude;
    if (!C || typeof C.use !== 'function') { net.state = 'none'; renderOnline(); return; }
    Promise.all([C.use('room'), C.use('user')]).then(function (r) {
      net.room = r[0]; net.user = r[1];
      if (!net.room) { net.state = 'none'; renderOnline(); return; }
      net.state = 'ready';
      net.room.onPeers(function () { if (net.state === 'none') net.state = 'ready'; net.lobby = net.room.peers().filter(function (p) { return !p.sameTab && p.kind === 'viewer' && p.presence && validOpen(p.presence.open); })
        .map(function (p) { var o = p.presence.open; return { code: o.code, rule: o.rule, size: o.size, cm: o.cm, hc: o.hc, tc: o.tc || null, q: !!o.q, rt: !!o.rt, acct: p.acct || null, by: p.by, guest: p.guest }; });
        nameLookup(net.lobby.map(function (x) { return x.by; })); seekStep(); renderOnline(); }, function () { net.state = 'none'; renderOnline(); });
      renderOnline();
      if (net.wantJoin) { var code = net.wantJoin; net.wantJoin = null; netJoin(code); } else netResume(); // an invite link, or a game in progress here
    }, function () { net.state = 'none'; renderOnline(); });
  }
  function nameLookup(ids) {
    ids = ids.filter(function (id) { return id && !(id in net.names); }); if (!ids.length || !net.user || !net.user.profiles) return;
    if (Object.keys(net.names).length > 2000) net.names = {}; // (not of everyone ever seen)
    ids.forEach(function (id) { net.names[id] = ''; });
    net.user.profiles(ids).then(function (ps) { ids.forEach(function (id) { net.names[id] = (ps && ps[id] && ps[id].name) || ''; }); renderOnline(); if (st.game && st.game.online) { syncOppName(); render(); } }, function () {});
  }
  net.names = {};
  function syncOppName() {
    var g = net.g; if (!g || !st.game || !st.game.online) return;
    var o = g.role === 'host' ? 1 : 0; // in a rated game: the account's name and its rating at the start
    st.game.agent.name = g.ref ? g.ref.name[o] + ' (' + rtShow(g.ref.rt[o][0], g.ref.rt[o][1]) + ')' : (g.oppBy && net.names[g.oppBy]) || (g.oppPeer || g.role === 'guest' ? 'Opponent' : 'Waiting…');
  }
  // ---------- rated games (the website): the host asks for one (rt in its presence), both players are signed in, and
  // the server's referee judges it (worker/src/referee.js). Its view arrives with the room's list (ref). The pages
  // play as in a casual game; where the referee ends the game first (an abort, a time-out the page did not see, a
  // broken protocol), the page ends it by the referee's word. The ratings change by the referee's result alone. ----------
  // an online game of mine in progress, with an opponent (also under a sandbox): what would leave it is refused
  function onlineBusy() { var g = realGame(); return !!(net.g && g && g.online && !g.watch && !g.ended && (net.g.oppPeer || net.g.oppMoves.length)); }
  function myUid() { var me = HOST && HOST.account.me(); return me ? me.uid : null; }
  function ratedWanted() { var p = st.prefs; return !!(HOST && HOST.account.signedIn() && p.rated && p.clock !== 'none'); }
  function verdict(ref) {
    var g = net.g, game = st.game, me = g.role === 'host' ? 0 : 1, r = ref.result;
    if (game && game.online && !game.ended) {
      if (r.w === null) abortGame();
      else if (r.why === 'time' || r.why === 'resign' || r.why === 'illegal') { lostBy(r.why === 'time' ? 'time' : 'resign', r.w === me ? game.aiColor : game.userColor); }
    }
    if (HOST) HOST.account.refresh(); // my new rating, here and on my connections
  }
  // a game paired as rated that the server's referee did not take (other rules there than this page's, or settings that
  // changed): said after a few seconds without the referee's view
  function ratedWatch(g) { if (g.rated && !g.ref) setTimeout(function () { if (net.g === g && !g.ref && !g.noref) { g.noref = true; renderOnline(); } }, 6000); }
  function ratedLine(g) { // the status of a rated game, after the game's code
    var ref = g.ref; if (!ref) return g.noref ? '<b>not rated</b> (the server did not take this game as rated: this page or the opponent’s needs a reload) · ' : '';
    var me = g.role === 'host' ? 0 : 1, c = ref.change && ref.change[me];
    if (!ref.result) return 'rated · ';
    if (ref.result.w === null) return 'rated · aborted, nothing changed · ';
    var why = ref.result.why === 'illegal' ? 'stopped by the referee: a move broke the rules of play · ' : '';
    if (!c) return 'rated · ' + why;
    var d = c.after.r - c.before.r;
    return 'rated · ' + why + 'your rating ' + rtShow(c.before.r, c.before.rd) + ' → <b>' + rtShow(c.after.r, c.after.rd) + '</b> (' + (d >= 0 ? '+' : '−') + Math.abs(d) + ') · ';
  }
  // the board for an online game: the turns known on both sides
  function onlineGame(g, history) {
    sandboxDrop(); // (a sandbox on view goes: the online game is the game now)
    send({ type: 'stop' });
    st.game = makeGame(g.rule, 'online', g.myColor, history, true, g.size, { resumes: g.resumes || [], cm: g.cm || 1 }) || makeGame(g.rule, 'online', g.myColor, [], true, g.size, { cm: g.cm || 1 }); // cm: the host's level of the site's rules (1 from an older page)
    if ((g.ep || 0) > 0 && st.game.disp == null) st.game.disp = st.game.resumes.length ? st.game.resumes[0] : st.game.history.length; // a count was disputed (a page reloaded since): the turn of the dispute, or as near as the record says
    st.game.online = true; st.game.agent = { id: 'online', kind: 'human', name: '' }; st.game.sid = g.sid; st.game.created = g.created;
    st.game.clk = g.clk || null; // the game's clock is the online game's own (kept by netSave)
    syncOppName(); resetTurn(); st.rv = null; $('record').hidden = true;
    if (g.ck && g.ck.k === st.game.history.length && Number.isInteger(g.ck.m)) st.committed = g.ck.m; // a move sealed before the page was reloaded is still this turn's move (a seal cannot be changed)
    var g0 = st.game; if (g0.ended && g0.reason === 'pass') { g0.ended = false; enterScoring('pass'); } // back during a count
    render();
  }
  function joinRoom(g) {
    net.away = null; net.t0 = Date.now();
    return net.room.join('sgo-' + g.code).then(function (nr) {
      if (net.g !== g) { try { nr.leave(); } catch (e) {} return; }
      net.nr = nr; nr.onPeers(onGamePeers, function () { net.bad = 'The connection to the game was lost.'; renderOnline(); render(); });
      netPublish(); onGamePeers();
    });
  }
  function netHost(quick) { // quick: opened by Find opponent, for the next player who looks for the same game
    if (!net.room) return;
    netLeave(); var p = st.prefs, c = prefColor(), rated = quick === true && net.seek ? !!net.seek.rated : ratedWanted();
    var code = randHex(6).replace(/[^a-z0-9]/g, '').slice(0, 6); while (code.length < 6) code += randHex(1)[0];
    net.g = { code: code, role: 'host', rule: p.rule, size: p.size, cm: SITE_RULES, myColor: c, myMoves: [], oppMoves: [], ck: null, rv: null, ep: 0, sc: null, resumes: [], oppCk: {}, oppPeer: null, oppBy: null, sid: newId(), created: Date.now(), clk: newClock(p.clock, true), quick: quick === true, rated: rated }; // the clock starts when a guest joins
    net.bad = ''; net.halt = false; net.msg = ''; onlineGame(net.g, []); netSave();
    joinRoom(net.g).then(function () { lobbyOpen(true); renderOnline(); render(); }, function (e) { net.msg = 'The game could not be opened (' + ((e && e.code) || 'error') + ').'; net.g = null; netSave(); renderOnline(); });
    renderOnline();
  }
  // ---------- matchmaking: Find opponent pairs two players who look for the same rule, board and clock. A seeker
  // joins an open game of those settings that another seeker opened; if there is none it opens one itself and waits.
  // Two seekers who open at the same moment see each other in the lobby: the one whose code comes later gives its
  // game up and joins the other. A casual search takes the next player who comes. ----------
  // A rated search pairs rated seekers, the nearest rating first: a game is joined when its host's rating is within a
  // window that widens while I wait (150 points at once, 60 more every second; anyone after twenty seconds).
  function seekOf(rule, size, clock, rated) { return { rule: rule, size: size, clock: clock, rated: !!rated, key: rule + '|' + size + '|' + clock + (rated ? '|r' : ''), skip: {}, at: Date.now() }; }
  function myRating(size) { var me = HOST && HOST.account.me(), x = me && me.ratings && me.ratings[size]; return x ? x.r : 1500; }
  function seekGap(x, size) { var r = x.acct && x.acct.rt && x.acct.rt[size]; return Math.abs((r ? r[0] : 1500) - myRating(size)); }
  setInterval(function () { if (net.seek && net.seek.rated) seekStep(); }, 2000); // the window widens
  function seekSkip(code) { if (net.seek) net.seek.skip[code] = Date.now() + 15000; } // a game that could not be joined: not again for a while
  function netSeek() {
    if (!net.room) return;
    var p = st.prefs; net.seek = seekOf(p.rule, p.size, p.clock, ratedWanted()); net.msg = '';
    seekStep(); renderOnline(); render();
  }
  function seekStep() {
    var s = net.seek, g = net.g; if (!s || net.state !== 'ready') return;
    if (g && g.role === 'guest') return; // on the way into a game
    var mine = g && g.quick && !g.oppPeer ? g.code : null;
    if (g && !mine) { if (g.oppPeer) net.seek = null; else { netLeave(); g = null; } } // paired; or another game of mine was open
    if (!net.seek) return;
    var now = Date.now(), wait = (now - s.at) / 1000, win = wait > 20 ? Infinity : 150 + 60 * wait;
    var like = net.lobby.filter(function (x) { return x.q && x.code !== mine && x.rule + '|' + x.size + '|' + (x.tc || 'none') + (x.rt ? '|r' : '') === s.key; });
    s.stale = like.some(function (x) { return Number.isInteger(x.cm) && x.cm > SITE_RULES; }); // a seeker of the same game on a newer page: this page is behind (said in the status)
    var open = like.filter(function (x) { return !(s.skip[x.code] > now) && cmKnown(x.cm) && (!x.rt || x.cm === SITE_RULES) // (not a game of rules this page does not play, nor a rated one the referee would not take)
      && (!s.rated || (x.acct && x.acct.uid !== myUid() && seekGap(x, s.size) <= win)); })
      .sort(function (a, b) { return s.rated ? seekGap(a, s.size) - seekGap(b, s.size) || (a.code < b.code ? -1 : 1) : (a.code < b.code ? -1 : 1); }).map(function (x) { return x.code; });
    if (s.rated && mine) open = open.filter(function (c) { return c < mine; }); // of two waiting hosts the one with the later code moves
    if (open.length && (!mine || open[0] < mine)) { netJoin(open[0]); if (net.g) { net.g.seek = true; net.msg = ''; } }
    else if (!mine) netHost(true);
  }
  function seekStop() {
    var g = net.g, was = net.seek; net.seek = null; net.msg = '';
    if (was && g && g.role === 'guest' && !g.rule) netLeave(); // on the way into a game: the board still shows the game before
    else if (was && g && g.role === 'host' && g.quick && !g.oppPeer) { netLeave(); startFromPrefs(true); }
    renderOnline();
  }
  function netJoin(code, info) {
    code = String(code || '').trim().toLowerCase();
    if (!CODE_RE.test(code)) { net.msg = 'A game code is six letters or digits.'; renderOnline(); return; }
    if (!net.room) return;
    netLeave(); net.msg = 'Joining ' + code + '…'; renderOnline();
    var g = { code: code, role: 'guest', rule: null, size: null, myColor: null, myMoves: [], oppMoves: [], ck: null, rv: null, ep: 0, sc: null, resumes: [], oppCk: {}, oppPeer: null, oppBy: null, sid: newId(), created: Date.now() };
    net.g = g; net.bad = ''; net.halt = false;
    joinRoom(g).then(function () {
      setTimeout(function () { if (net.g === g && !g.rule) { net.msg = net.seek ? '' : 'No game with the code ' + code + ' is open here.'; seekSkip(code); netLeave(); seekStep(); renderOnline(); } }, g.seek ? 5000 : 12000);
    }, function (e) { net.msg = 'Could not join (' + ((e && e.code) || 'error') + ').'; net.g = null; renderOnline(); });
  }
  function netLeave() {
    watchLeave(); // a game watched is left too
    var g = net.g; if (!g) return;
    if (net.nr) { try { net.nr.leave(); } catch (e) {} }
    if (g.role === 'host') lobbyOpen(false);
    net.nr = null; net.op = null; net.oppHere = false; net.here = false; net.elsewhere = false; net.g = null;
    try { localStorage.removeItem(NKEY); } catch (e) {}
  }
  function standDown() { // the same game opened in a newer tab of this account: that tab plays it; this one steps back and keeps the saved state
    var g = net.g; if (net.nr) { try { net.nr.leave(); } catch (e) {} }
    net.nr = null; net.op = null; net.oppHere = false; net.elsewhere = false; net.g = null; net.away = g.code;
    startFromPrefs(true); renderOnline();
  }
  function netResume() {
    var raw = null; try { raw = JSON.parse(localStorage.getItem(NKEY) || 'null'); } catch (e) {}
    if (!raw || !CODE_RE.test(raw.code) || raw.rule !== 'D' || SIZES.indexOf(raw.size) < 0 || Date.now() - (raw.at || 0) > 3 * 86400000) { try { localStorage.removeItem(NKEY); } catch (e) {} return false; } // (not kept: the page would connect for it on every load)
    var g = { code: raw.code, role: raw.role, rule: raw.rule, size: raw.size, cm: cmNorm(raw.cm), myColor: raw.myColor, myMoves: raw.myMoves || [], oppMoves: raw.oppMoves || [], ck: raw.ck || null, rv: raw.rv || null,
      oppCk: raw.oppCk || {}, oppPeer: null, oppBy: raw.oppBy || null, sid: raw.sid || newId(), created: raw.created || Date.now(), resumed: true,
      ep: Number.isInteger(raw.ep) ? raw.ep : 0, resumes: Array.isArray(raw.resumes) ? raw.resumes : [], sc: null,
      clk: raw.clk && typeof raw.clk.key === 'string' && typeof raw.clk.my === 'number' && typeof raw.clk.op === 'number' && typeof raw.clk.ts === 'number' ? raw.clk : null, sv: raw.sv && typeof raw.sv === 'object' ? raw.sv : null, quick: !!raw.quick, rated: !!raw.rated };
    if (g.quick && g.role === 'host' && !g.myMoves.length && !g.oppBy) net.seek = seekOf(g.rule, g.size, g.clk ? g.clk.key : 'none', g.rated); // the search goes on
    var hist = []; for (var i = 0; i < Math.min(g.myMoves.length, g.oppMoves.length); i++) hist.push(g.myColor === S.B ? [g.myMoves[i], g.oppMoves[i]] : [g.oppMoves[i], g.myMoves[i]]);
    if (g.clk) g.clk.blind = true; // the page was away
    net.g = g; net.bad = ''; net.halt = false; net.here = false; onlineGame(g, hist);
    rejoin(g, 0); ratedWatch(g);
    return true;
  }
  var REJOIN = 'The game’s room could not be reached. Trying again…';
  function rejoin(g, n) { // the room of a game in progress: when it does not open it is tried again, ever more slowly, while the game is this page's
    joinRoom(g).then(function () { if (net.g !== g) return; if (net.bad === REJOIN) net.bad = ''; if (g.role === 'host' && !g.oppPeer && !Math.min(g.myMoves.length, g.oppMoves.length)) lobbyOpen(true); renderOnline(); render(); },
      function () { if (net.g !== g) return; net.bad = REJOIN; renderOnline(); setTimeout(function () { if (net.g === g && !net.nr) rejoin(g, n + 1); }, Math.min(30000, 2000 * Math.pow(2, n))); });
  }
  function onGamePeers() { withReal(gamePeers); } // (under a sandbox: the game underneath)
  function gamePeers() {
    var g = net.g, nr = net.nr; if (!g || !nr) return;
    var peers = nr.peers(), me = null, op = null;
    peers.forEach(function (p) { if (p.sameTab) me = p; });
    if (!me && g.clk) g.clk.blind = true; else if (me && !net.here) wokeAt = Date.now(); // off the network, and back
    net.here = !!me;
    var others = peers.filter(function (p) { return !p.sameTab && p.kind === 'viewer' && validP(p.presence) && p.presence.code === g.code; });
    var ref0 = nr.ref ? nr.ref() : null; if (ref0 && ref0.uid && ref0.uid[g.role === 'host' ? 0 : 1] === myUid()) g.ref = ref0; // the referee's view (a rated game of mine)
    // a rated game: the opponent is the connection signed in as the account the referee holds, and no other (a seal
    // from another connection is one the referee does not hold)
    var refOpp = g.ref && !g.ref.result ? g.ref.uid[g.role === 'host' ? 1 : 0] : null;
    // and of that account's connections the one the referee reads it from, its seat (the view's peer: room.js seats)
    var seat = refOpp && g.ref.peer ? g.ref.peer[g.role === 'host' ? 1 : 0] : undefined, seated = seat !== undefined; // (undefined: a server from before the seats)
    if (refOpp) others = others.filter(function (p) { return p.presence.role !== (g.role === 'host' ? 'guest' : 'host') || (p.acct && p.acct.uid === refOpp && (!seated || p.peer === seat)); });
    var twin = others.filter(function (p) { return p.isMe && p.presence.role === g.role; })[0]; // this game in another tab of this account
    if (twin && me && ((twin.presence.t0 || 0) > net.t0 || ((twin.presence.t0 || 0) === net.t0 && twin.peer > me.peer))) { standDown(); return; }
    if (g.role === 'host') {
      var guests = others.filter(function (p) { return p.presence.role === 'guest'; }).sort(function (a, b) { return a.peer < b.peer ? -1 : 1; });
      op = guests.filter(function (p) { return p.peer === g.oppPeer; })[0] || null;
      if (!op) { // a first guest, or the same guest back (same account, or carrying exactly the moves we know of theirs)
        var known = encMoves(g.oppMoves);
        op = guests.filter(function (p) { if (seated) return true; // (the referee's seat: the account's own connection, whatever the browser)
          if (g.oppBy && p.by && p.by !== g.oppBy) return false; // another account never takes the seat
          if (g.rated && !(p.acct && p.acct.uid !== myUid())) return false; // a rated game: a signed-in player, and not myself
          return (g.oppBy && p.by === g.oppBy) || (!g.oppPeer && !g.oppMoves.length) || (g.oppMoves.length && p.presence.ms.slice(0, known.length) === known); })[0] || null;
        if (op) { var first = !g.oppPeer && !g.oppMoves.length; g.oppPeer = op.peer; g.oppBy = op.by || g.oppBy; lobbyOpen(false); net.seek = null; if (g.clk && !g.clk.ts) clockStart(g.clk); netPublish(); netSave(); if (first) { attention('Opponent joined'); ratedWatch(g); } } // both are here: the clocks start
      }
      if (op && op.presence.ck && cmNorm(op.presence.cm) !== cmNorm(g.cm)) { netFail('The opponent’s page plays ' + (op.presence.cm ? 'other rules' : 'older rules') + ' than this game: it needs a reload. The game stops here.'); return; } // (a page that does not know this game's level would play it by other rules)
    } else {
      op = others.filter(function (p) { return p.presence.role === 'host' && (seated || !(g.oppBy && p.by && p.by !== g.oppBy)); })[0] || null;
      var hp = op && op.presence; net.elsewhere = false;
      if (op && !g.rule && (hp.rule !== 'D' || SIZES.indexOf(hp.size) < 0 || (hp.hc !== 'b' && hp.hc !== 'w'))) op = null;
      // the host paired someone else: a fresh guest leaves; a guest back from a reload waits to be paired again
      if (op && hp.pair && me && hp.pair !== me.peer && !seated) { // (a rated game under way: the referee names the seats)
        if (!g.myMoves.length && !g.resumed) { net.msg = net.seek ? '' : 'That game already has two players.'; seekSkip(g.code); netLeave(); seekStep(); renderOnline(); render(); return; }
        net.elsewhere = peers.some(function (p) { return p.peer === hp.pair && p.isMe; }); op = null;
      }
      if (op && !g.rule && hp.rt && !(HOST && HOST.account.signedIn())) { net.msg = 'That game is rated. Sign in to join it.'; seekSkip(g.code); netLeave(); seekStep(); renderOnline(); render(); return; }
      if (op && !g.rule && !cmKnown(hp.cm)) { net.msg = Number.isInteger(hp.cm) && hp.cm > SITE_RULES ? 'That game was opened by a page with newer rules. Reload this page to play it.' : 'That game was opened by a page with older rules. Its player needs to reload the page.'; seekSkip(g.code); netLeave(); seekStep(); renderOnline(); render(); return; }
      if (op && !g.rule && hp.rt && hp.cm !== SITE_RULES) { net.msg = 'That rated game was opened by a page with older rules. Its player needs to reload the page.'; seekSkip(g.code); netLeave(); seekStep(); renderOnline(); render(); return; } // (the referee plays the game's rules: it would not judge that game)
      // a player sent here by Find opponent takes the game only once the host has paired it: that host may be on its
      // way out, to another seeker's game
      if (g.seek && !g.rule) {
        if (op) g.sawHost = true; else if (g.sawHost) { seekSkip(g.code); netLeave(); seekStep(); renderOnline(); return; }
        if (op && !(me && hp.pair === me.peer)) op = null;
      }
      if (op && !g.rule) { g.rule = hp.rule; g.size = hp.size; g.cm = cmNorm(hp.cm); g.myColor = S.B; g.rated = !!hp.rt; net.msg = ''; g.clk = newClock(hp.tc, true); if (g.clk) clockStart(g.clk); if (net.seek) { net.seek = null; attention('Opponent found'); } onlineGame(g, []); netSave(); netPublish(); closeNew(); ratedWatch(g); } // the host's game: its rule, size and clock; each player is Black on its own board (hc is for older pages)
      if (op) { g.oppPeer = op.peer; g.oppBy = op.by || g.oppBy; }
    }
    net.op = op ? op.presence : null; net.oppHere = !!op;
    if (op) nameLookup([op.by]);
    var ref = g.ref && g.ref === ref0 ? ref0 : null; // the referee's view, when the game is rated and I am one of its players
    if (ref && ref.result && !g.judged) { g.judged = true; verdict(ref); }
    syncOppName();
    if (net.op && net.op.rs && st.game && st.game.online && !st.game.ended) lostBy('resign', st.game.aiColor); // the opponent resigned
    netStamps(me, op); netTimeSync(); netScoreSync(); netStep(); netStamps(me, op); renderOnline(); if (st.game && st.game.online) { renderAI(); renderMsg(); renderTop(); renderScore(); drawCurrent(); }
  }
  // the count online: each presence carries ep (how many counts ended in a resumption: the seals name it) and sc
  // ({ k: the turn count, v: the version of the marking, d: the dead stones, ok: agrees to it }); the newer marking wins
  // (the host's on a tie), and the game ends when both agree to the same one
  function opScoreHere() { var op = net.op, g = net.g, game = st.game; return !!(op && op.sc && g && game && (op.ep || 0) === (g.ep || 0) && op.sc.k === game.history.length); }
  function decodeDead(d) { // (only black and white stones can be dead: a point holding anything else is left out, as the referee leaves it)
    var out = [], k = st.game && st.game.view ? st.game.view.k : null;
    for (var i = 0; i + 1 < d.length; i += 2) { var m = decMv(d.substr(i, 2)); if (m >= 0 && m < N && (!k || k[m] === 1 || k[m] === 2)) out.push(m); } return out; }
  function adoptOpp() {
    var g = net.g, o = net.op.sc, sc = st.game.scoring; if (!sc || !g.sc) return;
    if (o.d !== g.sc.d) g.sc.ok = false;
    g.sc.v = o.v; g.sc.d = o.d; sc.dead = decodeDead(o.d); sc.ok = g.sc.ok; sc.state = 'marking';
  }
  function netScoreEnter() {
    var g = net.g, sc = st.game.scoring; if (!g || !sc) return;
    g.sc = { k: sc.k, v: 0, d: '', ok: false };
    if (opScoreHere()) adoptOpp();
    netSave(); netPublish();
  }
  function netScoreSuggest(dead) {
    var g = net.g, sc = st.game.scoring; if (!g || !g.sc) return;
    if (g.sc.v === 0 && !(opScoreHere() && net.op.sc.v > 0)) { g.sc.d = encMoves(dead); sc.dead = dead.slice(); }
    netScoreSync(); netSave(); netPublish();
  }
  function netScoreMarks() {
    var g = net.g, sc = st.game.scoring; if (!g || !g.sc) return;
    g.sc.v = Math.max(g.sc.v, opScoreHere() ? net.op.sc.v : 0) + 1; g.sc.d = encMoves(sc.dead); g.sc.ok = false;
    netSave(); netPublish();
  }
  function netScoreOk() { var g = net.g; if (!g || !g.sc) return; g.sc.ok = true; netSave(); netPublish(); netScoreSync(); }
  function netScoreResume(remote) {
    var g = net.g, game = st.game; if (!g) return;
    var k = game.history.length;
    if (!remote) g.ep = (g.ep || 0) + 1;
    g.sc = null; if (g.ck && g.ck.k === k) g.ck = null; if (g.rv && g.rv.k === k) g.rv = null; delete g.oppCk[k];
    g.resumes = (game.resumes || []).slice();
    netSave(); netPublish(); netStep();
  }
  function netScoreSync() {
    var g = net.g, game = st.game, op = net.op; if (!g || !game || !game.online || game.ended || !op || net.halt) return;
    var k0 = game.history.length, ahead = (op.ep || 0) > (g.ep || 0), offer = !game.scoring && opScoreHere();
    // A sealed turn cannot be taken back: a page whose move is sealed neither offers a count nor resumes play. One
    // that does so after this page revealed its move has seen that move and asks to play the turn again. A rated
    // game has the referee for it: it opens no count for a player whose move is sealed and takes no resumption
    // without a count, so this page waits for the referee's word (the opponent reveals its move, or loses on time).
    // A casual game has nobody to rule: it stops.
    if (g.ref && !g.ref.result) { if ((ahead && g.ref.ep < op.ep) || (offer && !g.ref.count)) return; }
    else if ((ahead || offer) && g.rv && g.rv.k === k0) return netFail(ahead ? 'The opponent restarted the turn after seeing your move. The game stops here.' : 'The opponent asked for a count after seeing your move. The game stops here.');
    if (ahead) { // the other player resumed play
      g.ep = op.ep;
      if (game.scoring) resumePlay(true);
      else { if (game.disp == null) { game.disp = game.history.length; toast('Play resumes. ' + AUTO_NOTE); } resetTurn(); if (game.clk && game.clk.held === null) game.clk.mine = null; netScoreResume(true); render(); } // (a page reloaded during the count: its sealed move goes with the turn, and its clock runs again)
      return;
    }
    var sc = game.scoring;
    if (!sc) { if (opScoreHere()) { enterScoring('offer', 'opp'); render(); } return; }
    if (!g.sc) { netScoreEnter(); return; }
    if (!opScoreHere()) { sc.oppOk = false; return; }
    var o = op.sc, before = g.sc.d + '|' + g.sc.v + '|' + g.sc.ok;
    if (o.v > g.sc.v || (o.v === g.sc.v && o.d !== g.sc.d && g.role === 'guest')) adoptOpp();
    if (before !== g.sc.d + '|' + g.sc.v + '|' + g.sc.ok) { netSave(); netPublish(); }
    sc.oppOk = !!o.ok && o.v === g.sc.v && o.d === g.sc.d;
    if (g.sc.ok && sc.oppOk) finishAgreed(decodeDead(g.sc.d));
  }
  // ---------- the clock by the game server's stamps (the standalone site; claude.ai's rooms carry none, and the clocks
  // there stay as measured by each browser). The server notes when each player's seal (ck), reveal (rv), the host's
  // pairing (pair), a resumption (ep) and the start of a count (sc) reached it. From these both browsers compute the
  // same times: a turn's clock starts at the later reveal of the turn before (the pairing, for the first turn; the
  // resumption, after a count); a player's time on a turn runs from there to the stamp of its seal; a count holds the
  // clocks from its stamp. So no browser measures the other, and a page that slept reads the right times when it wakes.
  // A seal stamped more than LATE after its player's time ran out loses the game. net.g.sv keeps the stamps seen (the
  // first sight of each counts: a player who reconnects is stamped again). ----------
  var LATE = 1000, RGRACE = 2000; // RGRACE: the referee's REVEAL_GRACE
  function netStamps(me, op) {
    var g = net.g, game = st.game, c = g && g.clk;
    if (!c || !game || !game.online || game.ended || !me || !me.st || !net.nr || !net.nr.offset) return;
    var off = net.nr.offset(); if (off === null) return;
    var k = game.records.length, ep = g.ep || 0, sv = g.sv || (g.sv = { k: -1, epk: -1 });
    var mp = me.presence || {}, ms = me.st, opp = op ? op.presence : null, os = op ? op.st : null;
    if (k > 0) { // the reveals of the turn before
      if (sv.rk !== k - 1) { sv.rk = k - 1; sv.rmy = null; sv.rop = null; }
      if (sv.rmy == null && mp.rv && mp.rv.k === k - 1 && ms.rv) sv.rmy = ms.rv;
      if (sv.rop == null && opp && os && opp.rv && opp.rv.k === k - 1 && os.rv) sv.rop = os.rv;
    }
    if (sv.k !== k) { sv.pk = sv.k; sv.pmy = sv.my; sv.pop = sv.op; sv.k = k; sv.my = null; sv.op = null; } // (the seals of the turn before: its reveals are charged from the later one)
    if (sv.ep !== ep) { if (sv.ep !== undefined) sv.epk = k; sv.ep = ep; sv.my = null; sv.op = null; } // a resumption: the turn's seals are made again
    if (!(sv.t0k === k && sv.t0ep === ep)) { // when this turn's clock started
      var t0 = null, a = mp.ep === ep && ms.ep ? ms.ep : null, b = opp && os && opp.ep === ep && os.ep ? os.ep : null, host = g.role === 'host' ? me : op;
      if (sv.epk === k) t0 = a !== null && b !== null ? Math.min(a, b) : a !== null ? a : b;
      else if (k === 0) t0 = host && host.presence && host.presence.pair && host.st && host.st.pair ? host.st.pair : null;
      else if (sv.rmy != null && sv.rop != null) {
        t0 = Math.max(sv.rmy, sv.rop);
        if (sv.pk === k - 1 && sv.pmy != null && sv.pop != null) { // a reveal held back after both seals: its time is its player's (referee.js)
          var S2 = Math.max(sv.pmy, sv.pop); c.my = Math.max(0, c.my - Math.max(0, sv.rmy - S2 - RGRACE)); if (c.op !== null) c.op = Math.max(0, c.op - Math.max(0, sv.rop - S2 - RGRACE)); }
      }
      if (t0 === null) return;
      if (sv.epk === k && sv.cOffer && sv.cK === k && sv.cEp === ep - 1 && typeof sv.cE === 'number') { // play resumed after a count a player offered, by that player: its time is that player's (referee.js)
        var charge = sv.cMine === (a !== null && (b === null || a <= b)) ? Math.max(0, t0 - sv.cE) : 0; // (only when the offerer itself resumed: the first of the two resumption stamps is the resumer's)
        if (sv.cMine) c.my = Math.max(0, c.my - charge); else if (c.op !== null) c.op = Math.max(0, c.op - charge); sv.cOffer = false; }
      sv.t0 = t0; sv.t0k = k; sv.t0ep = ep; if (c.held === null && c.ts) c.ts = t0 + off; netSave();
    }
    var cur = function (stamp) { return !(sv.epk === k && stamp < sv.t0); }; // a seal from before the resumption does not count
    if (sv.my == null && mp.ck && mp.ck.k === k && ms.ck && cur(ms.ck)) { sv.my = ms.ck; if (c.held === null) c.mine = Math.max(0, c.my - Math.max(0, sv.my - sv.t0)); netSave(); }
    if (sv.op == null && opp && os && opp.ck && opp.ck.k === k && os.ck && cur(os.ck)) { sv.op = os.ck; if (c.held === null) c.theirs = Math.max(0, c.op - Math.max(0, sv.op - sv.t0)); netSave(); }
    if (c.held !== null) { // a count: the clocks stopped at its stamp (the earlier of the two players')
      if (!game.scoring || !c.hb) return;
      var e1 = mp.sc && mp.sc.k === k && ms.sc && cur(ms.sc) ? ms.sc : null, e2 = opp && os && opp.sc && opp.sc.k === k && os.sc && cur(os.sc) ? os.sc : null;
      var E = e1 !== null && e2 !== null ? Math.min(e1, e2) : e1 !== null ? e1 : e2; if (E === null) return;
      // who opened the count, and when: an offered count's time is charged at the resumption. The earliest stamp seen
      // of this count stands: the opener's own is gone from its presence once it has resumed play
      if (sv.cK === k && sv.cEp === ep && typeof sv.cE === 'number' && sv.cE <= E) E = sv.cE;
      else { sv.cE = E; sv.cMine = e1 !== null && e1 === E; sv.cK = k; sv.cEp = ep; }
      sv.cOffer = game.scoring.from !== 'pass';
      c.my = Math.max(0, c.hb.my - Math.max(0, (sv.my != null ? Math.min(sv.my, E) : E) - sv.t0));
      c.op = Math.max(0, c.hb.op - Math.max(0, (sv.op != null ? Math.min(sv.op, E) : E) - sv.t0));
      return;
    }
    // a seal that reached the server after its player's time (and LATE): that player lost on time. If both did, or
    // the other has not sealed and its time ended earlier still, the one whose time ended first
    var lm = sv.my != null && sv.my - sv.t0 > c.my + LATE, lo = sv.op != null && sv.op - sv.t0 > c.op + LATE;
    if ((lm || lo) && !(g.ref && !g.ref.result)) { // (a rated game: the referee rules on the same stamps)
      var iLose = lm && lo ? (c.my !== c.op ? c.my < c.op : g.role === 'host')
        : lm ? !(sv.op == null && c.op < c.my && sv.my - sv.t0 > c.op + LATE)
        : (sv.my == null && c.my < c.op && sv.op - sv.t0 > c.my + LATE);
      if (iLose) g.tl = { k: k };
      timeOver(iLose ? game.userColor : game.aiColor);
    }
  }
  // the clock online: tl = "I ran out of time on turn k" (always believed); tw = "you ran out of time on turn k, by my
  // measure" (believed when my own clock is out too, within the grace; else the game stops on the disagreement)
  function netTimeSync() {
    var g = net.g, game = st.game, op = net.op; if (!g || !game || !game.online || game.ended || !game.clk || !op) return;
    var k = game.records.length, c = game.clk;
    if (g.ref && !g.ref.result) return; // a rated game ends on time by the referee's word alone (its verdict; it believes a tl as this page would, and keeps the time itself)
    if (op.tl && op.tl.k === k) { timeOver(game.aiColor); return; }
    if (op.tw && op.tw.k === k) {
      if (c.mine === null && c.my - clockUsed(c) <= GRACE) { g.tl = { k: k }; timeOver(game.userColor); }
      else netFail('The opponent claims the game on time, but your clock had time left. The game stops here.');
    }
  }
  function netCommit(m) {
    var g = net.g, game = st.game; if (!g || !game) return;
    var k = game.records.length, salt = randHex(8);
    digest(commitText(g, k, g.role, encMv(m), salt)).then(function (h) { withReal(function () {
      if (net.g !== g || st.game !== game || game.records.length !== k) return;
      g.ck = { k: k, m: m, s: salt, h: h }; if (g.clk && g.clk.mine !== null) g.ck.l = Math.round(g.clk.mine); netSave(); netPublish(); netStep();
    }); });
  }
  // the opponent's page broke the protocol. A casual game stops for good: nothing more is taken from that page
  // (net.halt). A rated game goes on by the protocol, and the referee, which saw the same, ends it
  function netFail(why) { net.bad = why; net.halt = !(net.g && net.g.ref && !net.g.ref.result); renderMsg(); renderOnline(); }
  function netStep() {
    var g = net.g, game = st.game, op = net.op; if (!g || !game || !game.online || game.ended || game.scoring || !op || g.verifying || net.halt) return;
    var k = game.records.length, same = (op.ep || 0) === (g.ep || 0); // same: the opponent's page is on this resumption (its seal from before one is void)
    if (same && op.ck && op.ck.k === k) {
      if (!(k in g.oppCk)) { g.oppCk[k] = op.ck.h; // (no word of it while my move is not in: renderAI)
        var c = g.clk; if (c && c.ts && c.theirs === null) // the opponent's clock stops: its own figure, but no more than what was measured here allows (if this page watched the whole turn)
          c.theirs = Math.max(0, Math.min(op.cl && op.cl.k === k ? op.cl.l : Infinity, c.blind || Date.now() - tickAt > 1500 ? c.op : c.op - clockUsed(c) + GRACE));
        netSave(); }
      else if (g.oppCk[k] !== op.ck.h) return netFail('The opponent changed a sealed move. The game stops here.');
    }
    var ready = k in g.oppCk; if (st.aiReady !== ready) { st.aiReady = ready; st.aiFrac = ready ? 1 : 0; renderAI(); renderMsg(); }
    // a rated game: the move is revealed only once the referee holds both seals of this turn (its view: sealed), so a
    // seal it does not hold never draws my move out
    var refOk = !(g.ref && !g.ref.result) || !g.ref.sealed || (g.ref.k === k && g.ref.ep === (g.ep || 0) && !g.ref.count && g.ref.sealed[0] && g.ref.sealed[1]); // (!sealed: a server from before)
    if (g.ck && g.ck.k === k && ready && refOk && !(g.rv && g.rv.k === k)) { g.rv = { k: k, m: encMv(g.ck.m), s: g.ck.s }; netSave(); netPublish(); }
    if (g.ck && g.ck.k === k && g.rv && g.rv.k === k && ready && same && op.rv && op.rv.k === k) {
      var oppRole = g.role === 'host' ? 'guest' : 'host', om = decMv(op.rv.m), mine = g.ck.m;
      g.verifying = true;
      digest(commitText(g, k, oppRole, op.rv.m, op.rv.s)).then(function (h) { withReal(function () {
        g.verifying = false;
        if (net.g !== g || st.game !== game || game.records.length !== k || net.halt) return;
        if (h !== g.oppCk[k]) return netFail('The opponent’s move does not match its seal. The game stops here.');
        if (om !== -1 && !(om >= 0 && om < N && game.h.k[om] === 0)) return netFail('The opponent played an occupied point. The game stops here.');
        var m0 = g.myColor === S.B ? mine : om, m1 = g.myColor === S.B ? om : mine;
        var rec = playTurn(S, game.h, m0, m1, placeOf(game.rule), game.cm);
        rec.after = { k: Array.from(game.h.k), s: Array.from(game.h.s), next: game.h.next, ended: game.h.ended };
        g.myMoves.push(mine); g.oppMoves.push(om); g.ck = null; g.finished = game.h.ended && rec.reason !== 'pass';
        netSave(); netPublish();
        applyTurn(game, rec);
        if (g.clk) { netSave(); netPublish(); } // the clock of the new turn (said for spectators too)
        if (game.ended) renderOnline();
        netScoreSync(); netStep();
      }); });
    }
  }
  function seekers() { // who looks for a game now, for the dialog
    var by = {}, n = 0, mine = net.g ? net.g.code : '';
    net.lobby.forEach(function (x) { if (!x.q || x.code === mine) return; n++; var k = x.size + '×' + x.size + (x.tc ? ', clock ' + x.tc : ', no clock') + (x.rt ? ', rated' : ''); by[k] = (by[k] || 0) + 1; });
    return n ? 'Looking now: ' + Object.keys(by).map(function (k) { return k + (by[k] > 1 ? ' (' + by[k] + ')' : ''); }).join('; ') + '.' : 'Nobody else is looking right now: your search stays open until someone comes.';
  }
  function renderOnline() {
    var side = $('on-status'); if (!side) return;
    var g = net.g, game = st.game, html = '', ready = net.state === 'ready';
    $('on-create').disabled = !ready; $('on-seek').disabled = !ready; $('on-join').disabled = !ready; $('on-code').disabled = !ready;
    $('on-note').textContent = net.state === 'connecting' || net.state === 'idle' ? 'Connecting…'
      : net.state === 'none' ? (HOST ? 'Online play needs a connection to the game server.' : 'Online play needs this page open on claude.ai while signed in. Your opponent needs it shared with them (Share, invite by email) and to be signed in too.')
      : st.pm === 'find' ? 'You are paired with the next player who looks for the same board and clock' + (ratedWanted() ? ', rated, the nearest rating first. ' : '. ') + seekers()
      : st.pm === 'join' ? 'Type the code of a game, or pick an open game.'
      : HOST ? 'Create the game, then share its code. Anyone on this site can also pick it from the open games.'
      : 'Create the game, then share its code. Your opponent opens this same page, signed in to claude.ai, with it shared with them.';
    var status = '';
    if (net.seek) status = 'Looking for an opponent · ' + (net.seek.rated ? 'rated · ' : '') + net.seek.size + '×' + net.seek.size + (net.seek.clock !== 'none' ? ' · clock ' + net.seek.clock : '') + '.' + (net.seek.stale ? ' <b>Reload this page</b>: other players look for this game by newer rules.' : '') + ' <button type="button" class="ghostbtn on-cancel">Cancel</button>';
    else if (g && game && game.online) {
      if (!net.oppHere && !g.oppPeer && g.role === 'host') status = 'Your game <b class="gcode">' + g.code.toUpperCase() + '</b> is open. It starts when someone joins: share the code' + (HOST ? ', or the link. <button type="button" class="ghostbtn on-link">Copy invite link</button>' : '.');
      else if (!net.oppHere) status = 'Game ' + g.code.toUpperCase() + ' · ' + (g.role === 'guest' && !g.rule ? 'looking for the host…' : net.elsewhere ? 'open in another tab of yours; play it there.' : 'the opponent is away; the game waits.');
      else status = 'Game ' + g.code.toUpperCase() + ' · ' + ratedLine(g) + 'playing ' + esc(oppName(game)) + (game.ended ? ' · finished' : '') + (net.nr && net.nr.watching && net.nr.watching() ? ' · ' + net.nr.watching() + ' watching' : '');
      if (net.oppHere === false && g.ref && g.ref.result) status = 'Game ' + g.code.toUpperCase() + ' · ' + ratedLine(g) + 'finished';
    }
    if (wt) status = watchStatus();
    if (!status && net.away) status = 'Your game ' + net.away.toUpperCase() + ' moved to another tab. <button type="button" class="ghostbtn on-here">Play it here</button>';
    var sh = net.bad ? '<span class="err">' + esc(net.bad) + '</span>' : (status || esc(net.msg || ''));
    if (side.innerHTML !== sh) side.innerHTML = sh; side.hidden = !sh; // under the New game button (rewritten only when it changed: a live region, read out again on a rewrite)
    var s2 = $('on-status2'), show2 = st.vs === 'person' && !!sh; if (s2.innerHTML !== (show2 ? sh : '')) s2.innerHTML = show2 ? sh : ''; s2.hidden = !show2; // and in the dialog, where a person is invited or joined
    var mine = g ? g.code : '';
    net.lobby.filter(function (x) { return x.code !== mine; }).forEach(function (x) {
      var who = x.acct ? x.acct.name + ' (' + (x.acct.rt && x.acct.rt[x.size] ? rtShow(x.acct.rt[x.size][0], x.acct.rt[x.size][1]) : '1500?') + ')' : (x.by && net.names[x.by]) || 'Someone';
      html += '<li><div class="gm"><span class="res">' + esc(who) + (x.guest ? ' (guest)' : '') + '</span><span class="meta">' + x.size + '×' + x.size + (x.tc ? ' · clock ' + esc(x.tc) : '') + (x.rt ? ' · rated' : '') + (x.q ? ' · looking for an opponent' : '') + ' · ' + x.code.toUpperCase() + '</span></div>' +
        '<div class="gacts"><button type="button" class="ghostbtn" data-join="' + x.code + '">Join</button></div></li>';
    });
    $('on-list').innerHTML = html || '<li class="empty">' + (ready ? 'No open games right now.' : 'Not connected.') + '</li>';
  }

