// The standalone site (not claude.ai): the parts of claude.ai the page relies on, provided by this site's own game
// server, and the offline cache.
//  - window.claude.use('room') and use('user'): the presence rooms of online play, over a WebSocket to /ws (the
//    Cloudflare Worker's Durable Objects, worker/src). The page code is the artifact's, unchanged: a room shows who is
//    in it, each with one presence object, and join(name) opens a separate room per game.
//  - Identity: a random secret kept in this browser; the server shows others only a hash of it, so nobody can pose
//    as you. A display name of your choice. No account is needed for casual games.
//  - Accounts, for rated games (window.SGO_STANDALONE.account): a name and a passkey (WebAuthn), no password and no
//    e-mail. The browser keeps a session token; every connection to the game server presents it, and the server then
//    shows the account (acct) on that connection. A rated game's room also carries the referee's view of it (ref).
//    Signed in, the saved games are kept with the account on this site's server (account.games), not only here.
//  - Watching (SGO_STANDALONE.live, .watch): the list of games in progress, and a game's room joined as a spectator.
//  - No use('db'): saved games stay in this browser (the page falls back to its local store).
//  - The service worker (sw.js) keeps the page and the nets for offline play against the bots.
(function () {
  'use strict';
  var SKEY = 'sgo-secret', NKEY = 'sgo-name';
  function hex(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var secret = get(SKEY); if (!/^[0-9a-f]{32}$/.test(secret || '')) { secret = hex(16); put(SKEY, secret); }
  function clean(n) { return Array.from(String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim()).filter(function (ch) { return !/^[\ud800-\udfff]$/.test(ch); }).slice(0, 20).join('').trim(); } // (cut by characters, as the server cuts: half of a pair would not encode)
  var name = clean(get(NKEY)); if (!name) { name = 'Player ' + hex(2).toUpperCase(); put(NKEY, name); }
  var myId = null, names = {}, nameN = 0, rooms = [];
  var TKEY = 'sgo-session', token = get(TKEY), acct = null, watchers = [];
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token || '')) token = null;
  var WS = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';

  // one room: a socket that reconnects, the peers list as the page's room API gives it. watch: as a spectator of a
  // game's room, who hears it and says nothing (the server lists no spectators, only their number)
  function Room(rname, watch) {
    var self = this, ws = null, peers = [], me = null, mine = null, subs = [], errs = [], tries = 0, opened = false, left = false, ping = null, ready = [], off = null, ref = null, nw = 0, wsec = watch ? hex(16) : null; // wsec: a spectator's one-time secret (it is not named, and not linked to this browser)
    function emit() { subs.forEach(function (f) { try { f(); } catch (e) { setTimeout(function () { throw e; }); } }); }
    function connect() {
      if (left) return;
      try { ws = new WebSocket(WS + '?room=' + encodeURIComponent(rname) + '&s=' + (watch ? wsec + '&w=1' : secret + '&n=' + encodeURIComponent(name))); } catch (e) { return retry(); }
      ws.onopen = function () { tries = 0; if (token && !watch) send({ t: 'a', a: token }); if (mine !== null && !watch) send({ t: 'p', p: mine }); clearInterval(ping); ping = setInterval(function () { if (ws && ws.readyState === 1) ws.send('ping'); }, 25000); };
      ws.onmessage = function (e) {
        if (e.data === 'pong') return;
        var m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.t === 'hello') { me = m.peer; myId = m.by; if (!opened) { opened = true; ready.splice(0).forEach(function (f) { f[0](self); }); } }
        else if (m.t === 'peers' && Array.isArray(m.list)) {
          if (typeof m.now === 'number') { var o = Date.now() - m.now; if (off === null || o < off) off = o; } // this clock minus the server's, plus the shortest delay seen
          peers = m.list.map(function (p) { if (p.by && typeof p.name === 'string') { if (!(p.by in names) && ++nameN > 2000) { names = {}; nameN = 1; } names[p.by] = p.name; } // (not of everyone ever seen: the list starts again when it grows long)
            return { peer: p.peer, by: p.by, name: p.name || '', kind: 'viewer', guest: false, sameTab: p.peer === me, isMe: p.by === myId, presence: p.p || null, st: p.st || null, acct: p.acct || null }; });
          ref = m.ref || null; nw = m.w > 0 ? m.w : 0;
          emit();
        }
      };
      ws.onclose = function () { clearInterval(ping); ws = null; if (!left) { peers = []; emit(); retry(); } };
      ws.onerror = function () {};
    }
    function retry() {
      tries++;
      if (!opened && tries >= 3) { var gaveUp = ready.length > 0; ready.splice(0).forEach(function (f) { f[1]({ code: 'unavailable' }); }); errs.forEach(function (f) { try { f({ code: 'unavailable' }); } catch (e) {} });
        if (gaveUp && rname !== 'lobby') { left = true; rooms = rooms.filter(function (r) { return r !== self; }); return; } } // a game's room that never opened: its caller was told, and nobody would leave it later
      setTimeout(connect, Math.min(30000, 600 * Math.pow(2, tries)) * (0.7 + 0.6 * Math.random()));
    }
    function send(m) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; }
    this.presence = function (p) { mine = p === undefined ? null : p; send({ t: 'p', p: mine }); return Promise.resolve(); };
    this.onPeers = function (f, err) { subs.push(f); if (err) errs.push(err); if (peers.length) setTimeout(f); return function () { subs = subs.filter(function (g) { return g !== f; }); }; };
    this.peers = function () { return peers.slice(); };
    this.offset = function () { return off; }; // null until the server's time was heard
    this.ref = function () { return ref; }; // the referee's view of a rated game (null: a casual game)
    this.watching = function () { return nw; }; // how many spectators the room has
    this.auth = function () { send({ t: 'a', a: token }); }; // my session changed, or my ratings did
    this.leave = function () { left = true; clearInterval(ping); if (ws) try { ws.close(1000); } catch (e) {} rooms = rooms.filter(function (r) { return r !== self; }); };
    this.join = function (sub) { var r = new Room(String(sub)); rooms.push(r); return r.ready; };
    this.rename = function () { send({ t: 'n', n: name }); };
    this.ready = new Promise(function (res, rej) { ready.push([res, rej]); });
    rooms.push(this); connect();
  }
  var lobby = null;
  var user = {
    id: function () { return lobby ? lobby.ready.then(function () { return myId; }, function () { return null; }) : Promise.resolve(null); },
    me: function () { return Promise.resolve({ id: myId, name: name }); },
    profiles: function (ids) { var o = {}; (ids || []).forEach(function (id) { o[id] = { id: id, name: names[id] || '' }; }); return Promise.resolve(o); },
    isOwner: function () { return false; }, canEdit: function () { return false; }, can: function () { return null; }
  };
  window.claude = { use: function (what) {
    if (what === 'room') { if (!lobby) lobby = new Room('lobby'); return Promise.resolve(lobby); }
    if (what === 'user') return Promise.resolve(user);
    return Promise.resolve(null);
  } };
  // ---------- accounts: a name and a passkey ----------
  function b64u(buf) { var a = new Uint8Array(buf), t = ''; for (var i = 0; i < a.length; i++) t += String.fromCharCode(a[i]); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(t) { var b = atob(t.replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function call(method, path, body) {
    var h = { 'content-type': 'application/json' }; if (token) h.Authorization = 'Bearer ' + token;
    return fetch(path, { method: method, headers: h, body: method === 'POST' ? JSON.stringify(body || {}) : undefined, cache: 'no-store' }).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) { var e = new Error(j && j.error || 'The server refused (' + r.status + ').'); e.status = r.status; e.code = j && j.code; throw e; } return j; }, function () { throw new Error('The server gave no answer (' + r.status + ').'); });
    }, function () { throw new Error('The server could not be reached.'); });
  }
  function setSession(t, me) {
    if ((t || null) !== token) glist = null; // another account, or none: its games are not this one's
    token = t || null; acct = t ? me || acct : null;
    try { if (token) localStorage.setItem(TKEY, token); else localStorage.removeItem(TKEY); } catch (e) {}
    rooms.forEach(function (r) { r.auth(); }); watchers.forEach(function (f) { try { f(); } catch (e) {} });
  }
  function said(e) { // what a passkey prompt that did not finish means
    var n = e && e.name; return new Error(n === 'NotAllowedError' ? 'The passkey prompt was closed.' : n === 'InvalidStateError' ? 'This device already holds a passkey of this account.' : n === 'SecurityError' ? 'Passkeys do not work on this address.' : (e && e.message) || 'The passkey could not be used.');
  }
  function makeKey(o) { // a new passkey for the account o: { challenge, userId, name, exclude, away }
    return navigator.credentials.create({ publicKey: { challenge: unb64u(o.challenge), rp: { name: 'SGo', id: location.hostname },
      user: { id: unb64u(o.userId), name: o.name, displayName: o.name }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: o.away ? { residentKey: 'required', userVerification: 'preferred', authenticatorAttachment: 'cross-platform' } : { residentKey: 'required', userVerification: 'preferred' },
      hints: o.away ? ['hybrid', 'security-key'] : undefined, // away: not on this device, but on a phone (by the browser's QR code) or a security key
      attestation: 'none', timeout: 120000,
      excludeCredentials: (o.exclude || []).map(function (id) { return { type: 'public-key', id: unb64u(id) }; }) } }).then(function (c) {
      var r = c.response; if (!r.getPublicKey || !r.getPublicKey()) throw new Error('This browser cannot hand the passkey over. Try a newer one.');
      return { challenge: o.challenge, credId: b64u(c.rawId), spki: b64u(r.getPublicKey()), alg: r.getPublicKeyAlgorithm(), clientData: b64u(r.clientDataJSON), authData: b64u(r.getAuthenticatorData()), label: labelOf(c) };
    }, function (e) { throw said(e); });
  }
  function labelOf(c) { // where a new passkey was made, for the account's list
    var tr = []; try { tr = c.response.getTransports ? c.response.getTransports() : []; } catch (e) {}
    var has = function (t) { return tr.indexOf(t) >= 0; }, ua = navigator.userAgent;
    if (c.authenticatorAttachment === 'cross-platform') return (has('usb') || has('nfc') || has('ble')) && !has('hybrid') ? 'Security key' : 'Phone or tablet (by QR code)';
    var os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chromebook' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'This device';
    var br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
    return os + (br ? ', ' + br : '');
  }
  // what changes who can open the account needs a passkey's signature of the last minutes: where the server asks for
  // it (code "fresh"), the passkey signs and the request is made again
  function fresh(f) {
    return f().then(null, function (e) {
      if (e.code !== 'fresh') throw e;
      return call('POST', '/api/fresh/begin').then(sign).then(function (b) { return call('POST', '/api/fresh/finish', b); }).then(f);
    });
  }
  function sign(o) { // a passkey's signature of the challenge o.challenge
    return navigator.credentials.get({ publicKey: { challenge: unb64u(o.challenge), rpId: location.hostname, userVerification: 'preferred', timeout: 120000 } }).then(function (c) {
      return { challenge: o.challenge, credId: b64u(c.rawId), clientData: b64u(c.response.clientDataJSON), authData: b64u(c.response.authenticatorData), sig: b64u(c.response.signature) };
    }, function (e) { throw said(e); });
  }
  // ---------- the account's saved games, on this site's server, in the shape of the store the page uses on claude.ai
  // (a collection: doc(id).set(game), doc(id).delete(), onSnapshot(list)). The list is read when first asked for and
  // again when the page is looked at after a while; a game written or deleted here is in the list at once. ----------
  var gsubs = [], glist = null;
  function gemit() { var snap = { docs: (glist || []).map(function (r) { return { data: function () { return r; } }; }), metadata: { fromCache: false } }; gsubs.forEach(function (s) { try { s.cb(snap); } catch (e) { setTimeout(function () { throw e; }); } }); }
  function gerr(e) { var x = new Error(e.message); x.code = e.status === 401 ? 'revoked' : e.status === 400 || e.status === 413 ? 'invalid_argument' : 'unavailable'; return x; }
  function gload() {
    if (!token) return; var t = token;
    call('GET', '/api/games').then(function (j) { if (t !== token) return; glist = j.games || []; gemit(); },
      function (e) { if (t === token && !glist) gsubs.forEach(function (s) { if (s.err) try { s.err(gerr(e)); } catch (x) {} }); });
  }
  var games = {
    doc: function () { return { set: function () { return Promise.resolve(); } }; },
    collection: function () {
      var col = {
        doc: function (id) { return {
          set: function (body) { return call('POST', '/api/games/save', { game: body }).then(function () { glist = [body].concat((glist || []).filter(function (r) { return r.id !== id; })); gemit(); }, function (e) { throw gerr(e); }); },
          delete: function () { return call('POST', '/api/games/delete', { id: id }).then(function () { glist = (glist || []).filter(function (r) { return r.id !== id; }); gemit(); }, function (e) { throw gerr(e); }); } }; },
        orderBy: function () { return col; }, limit: function () { return col; },
        onSnapshot: function (cb, err) { var s = { cb: cb, err: err }; gsubs.push(s); if (glist) setTimeout(gemit); else gload(); return function () { gsubs = gsubs.filter(function (x) { return x !== s; }); }; }
      };
      return col;
    }
  };
  document.addEventListener('visibilitychange', function () { if (!document.hidden && gsubs.length) gload(); });
  var account = {
    supported: function () { return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create); },
    me: function () { return acct; }, // { uid, name, passkeys, keys: [{ id, label, created, used, sync, here }], recovery, ratings: { size: { r, rd, n, w, l, d, prov } } } or null
    signedIn: function () { return !!token; },
    onChange: function (f) { watchers.push(f); },
    refresh: function () { // what the server holds now (also after a rated game: the connections then show the new ratings)
      if (!token) return Promise.resolve(null);
      return call('GET', '/api/me').then(function (j) { setSession(token, j.me); return acct; }, function (e) { if (e.status === 401) setSession(null); return acct; });
    },
    signUp: function (n) { return call('POST', '/api/register/begin', { name: n }).then(makeKey).then(function (b) { return call('POST', '/api/register/finish', b); }).then(function (j) { setSession(j.token, j.me); return acct; }); },
    signIn: function () { return call('POST', '/api/login/begin').then(sign).then(function (b) { return call('POST', '/api/login/finish', b); }).then(function (j) { setSession(j.token, j.me); return acct; }); },
    // a recovery key (it replaces an older one); resolves with the key, to be shown once
    recoveryKey: function () { return fresh(function () { return call('POST', '/api/recovery/new'); }).then(function (j) { setSession(token, j.me); return j.key; }); },
    // one passkey off the account (id: as in me().keys)
    removePasskey: function (id) { return fresh(function () { return call('POST', '/api/passkey/remove', { target: id }); }).then(function (j) { if (j.out) setSession(null); else setSession(token, j.me); return acct; }); },
    // every passkey lost: the recovery key puts a new passkey on this device; resolves with the new key
    recover: function (key) { return call('POST', '/api/recover/begin', { key: key }).then(makeKey).then(function (b) { return call('POST', '/api/recover/finish', b); }).then(function (j) { setSession(j.token, j.me); return j.key; }); },
    addPasskey: function (away) { return fresh(function () { return call('POST', '/api/passkey/begin'); }).then(function (o) { o.away = !!away; return makeKey(o); }).then(function (b) { return call('POST', '/api/passkey/finish', b); }).then(function (j) { setSession(token, j.me); return acct; }); },
    signOut: function () { var p = call('POST', '/api/logout').then(null, function () {}); return p.then(function () { setSession(null); }); },
    remove: function () { return fresh(function () { return call('POST', '/api/delete'); }).then(function () { setSession(null); }); },
    // a passkey for another browser or device: here a code is made (shown as a link); there it is used
    linkCode: function () { return fresh(function () { return call('POST', '/api/link/new'); }).then(function (j) { return j.code; }); },
    linkUse: function (code) { return call('POST', '/api/link/begin', { code: code }).then(makeKey).then(function (b) { return call('POST', '/api/link/finish', b); }).then(function (j) { setSession(j.token, j.me); return acct; }); },
    leaderboard: function (size) { return call('GET', '/api/leaderboard?size=' + size); },
    games: games
  };
  if (token) account.refresh();
  window.SGO_STANDALONE = {
    name: function () { return acct ? acct.name : name; },
    setName: function (n) { n = clean(n) || name; name = n; put(NKEY, n); rooms.forEach(function (r) { r.rename(); }); return n; },
    qr: function (text) { return window.SGOQR ? window.SGOQR.svg(text) : ''; }, // a QR code as an SVG picture (qr.js)
    live: function () { return call('GET', '/api/live'); }, // the games in progress, the highest rated first
    watch: function (code) { return new Room('sgo-' + code, true).ready; }, // a game's room, as a spectator
    account: account
  };
  // the nets fetched before the service worker took control of this page (a first visit) go to its cache too, so the
  // bots play offline from then on
  if (window.caches && window.fetch) {
    var fetch0 = window.fetch;
    window.fetch = function (u) {
      var p = fetch0.apply(this, arguments);
      try {
        var url = new URL(typeof u === 'string' ? u : u.url, location.href);
        if (url.origin === location.origin && /^\/nets\//.test(url.pathname) && !(navigator.serviceWorker && navigator.serviceWorker.controller))
          p.then(function (r) { if (r.ok) { var copy = r.clone(); caches.open('sgo-files-v1').then(function (c) { return c.put(url.pathname + url.search, copy); }).then(null, function () {}); } }, function () {});
      } catch (e) {}
      return p;
    };
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').then(null, function () {}); });
  }
})();
