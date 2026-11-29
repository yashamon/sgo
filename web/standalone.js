// A QR code of a short text, as an SVG picture (the standalone site: the one-time link that gives another device a
// passkey is shown as a code to scan). Byte mode, error correction level M, versions 1 to 6 (up to 106 bytes), the
// mask with the lowest penalty. After the layout of ISO/IEC 18004 as in Nayuki's reference generator.
//   SGOQR.matrix(text) -> { n, at(row, col) -> true for a dark module }, or null when the text is too long
//   SGOQR.svg(text, quiet) -> an <svg> string with a white ground and `quiet` light modules around (4 by default)
// Parts of this file follow that library. Its notice:
/*
 * QR Code generator library (TypeScript)
 *
 * Copyright (c) Project Nayuki. (MIT License)
 * https://www.nayuki.io/page/qr-code-generator-library
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 * - The Software is provided "as is", without warranty of any kind, express or
 *   implied, including but not limited to the warranties of merchantability,
 *   fitness for a particular purpose and noninfringement. In no event shall the
 *   authors or copyright holders be liable for any claim, damages or other
 *   liability, whether in contract, tort or otherwise, arising from, out of or
 *   in connection with the Software or the use or other dealings in the
 *   Software.
 */
var SGOQR = (function () {
  'use strict';
  // per version (level M): the error correction codewords of a block, the number of blocks, the data codewords in all
  var SPEC = [null, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 64], [24, 2, 86], [16, 4, 108]];
  function mul(x, y) { var z = 0; for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z; } // in GF(256)
  function divisor(degree) { // the Reed-Solomon generator polynomial
    var r = [], i, j, root = 1; for (i = 0; i < degree - 1; i++) r.push(0); r.push(1);
    for (i = 0; i < degree; i++) { for (j = 0; j < r.length; j++) { r[j] = mul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; } root = mul(root, 2); }
    return r;
  }
  function remainder(data, div) {
    var r = div.map(function () { return 0; });
    data.forEach(function (b) { var f = b ^ r.shift(); r.push(0); div.forEach(function (c, i) { r[i] ^= mul(c, f); }); });
    return r;
  }
  function utf8(text) { var s = unescape(encodeURIComponent(text)), a = []; for (var i = 0; i < s.length; i++) a.push(s.charCodeAt(i)); return a; }
  function codewords(bytes, ver) { // the data with its header and padding, then the error correction, interleaved by blocks
    var ec = SPEC[ver][0], nb = SPEC[ver][1], nd = SPEC[ver][2], bits = [], i, j;
    function put(v, n) { for (var k = n - 1; k >= 0; k--) bits.push((v >>> k) & 1); }
    put(4, 4); put(bytes.length, 8); bytes.forEach(function (b) { put(b, 8); });
    put(0, Math.min(4, nd * 8 - bits.length)); while (bits.length % 8) bits.push(0);
    var data = []; for (i = 0; i < bits.length; i += 8) { var v = 0; for (j = 0; j < 8; j++) v = (v << 1) | bits[i + j]; data.push(v); }
    for (i = 0; data.length < nd; i++) data.push(i % 2 ? 0x11 : 0xEC);
    var len = nd / nb, div = divisor(ec), blocks = [], ecs = [], out = [];
    for (i = 0; i < nb; i++) { blocks.push(data.slice(i * len, (i + 1) * len)); ecs.push(remainder(blocks[i], div)); }
    for (j = 0; j < len; j++) for (i = 0; i < nb; i++) out.push(blocks[i][j]);
    for (j = 0; j < ec; j++) for (i = 0; i < nb; i++) out.push(ecs[i][j]);
    return out;
  }
  function build(bytes, ver) {
    var n = 17 + 4 * ver, m = [], fn = [], r, c, i;
    for (r = 0; r < n; r++) { m.push(new Uint8Array(n)); fn.push(new Uint8Array(n)); }
    function set(row, col, dark) { if (row < 0 || col < 0 || row >= n || col >= n) return; m[row][col] = dark ? 1 : 0; fn[row][col] = 1; }
    function finder(row, col) { for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) { var d = Math.max(Math.abs(dx), Math.abs(dy)); set(row + dy, col + dx, d !== 2 && d !== 4); } }
    for (i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); } // the timing patterns
    finder(3, 3); finder(3, n - 4); finder(n - 4, 3);
    if (ver >= 2) for (r = -2; r <= 2; r++) for (c = -2; c <= 2; c++) set(n - 7 + r, n - 7 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1); // the alignment pattern
    function format(mask) { // level M (00) and the mask, with its BCH code, twice
      var data = mask, rem = data, b;
      for (b = 0; b < 10; b++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var bits = ((data << 10) | rem) ^ 0x5412, bit = function (k) { return ((bits >>> k) & 1) === 1; };
      for (b = 0; b <= 5; b++) set(b, 8, bit(b));
      set(7, 8, bit(6)); set(8, 8, bit(7)); set(8, 7, bit(8));
      for (b = 9; b < 15; b++) set(8, 14 - b, bit(b));
      for (b = 0; b < 8; b++) set(8, n - 1 - b, bit(b));
      for (b = 8; b < 15; b++) set(n - 15 + b, 8, bit(b));
      set(n - 8, 8, true);
    }
    format(0); // reserves the places
    var cw = codewords(bytes, ver), k = 0;
    for (var right = n - 1; right >= 1; right -= 2) { // the codewords, in two-column strips from the right, up and down
      if (right === 6) right = 5;
      for (var vert = 0; vert < n; vert++) for (var j = 0; j < 2; j++) {
        var x = right - j, up = ((right + 1) & 2) === 0, y = up ? n - 1 - vert : vert;
        if (!fn[y][x] && k < cw.length * 8) { m[y][x] = (cw[k >>> 3] >>> (7 - (k & 7))) & 1; k++; }
      }
    }
    var MASK = [function (x, y) { return (x + y) % 2 === 0; }, function (x, y) { return y % 2 === 0; }, function (x) { return x % 3 === 0; }, function (x, y) { return (x + y) % 3 === 0; },
      function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; }, function (x, y) { return x * y % 2 + x * y % 3 === 0; },
      function (x, y) { return (x * y % 2 + x * y % 3) % 2 === 0; }, function (x, y) { return ((x + y) % 2 + x * y % 3) % 2 === 0; }];
    function apply(mask) { for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (!fn[y][x] && MASK[mask](x, y)) m[y][x] ^= 1; }
    function penalty() {
      var p = 0, x, y, dark = 0;
      function line(get) { // runs of five or more, and the finder-like pattern 1:1:3:1:1 with four light modules beside it
        var run = 1, s = '';
        for (var q = 0; q < n; q++) { s += get(q); if (q && get(q) === get(q - 1)) run++; else { if (run >= 5) p += run - 2; run = 1; } }
        if (run >= 5) p += run - 2;
        for (var at = s.indexOf('10111010000'); at >= 0; at = s.indexOf('10111010000', at + 1)) p += 40;
        for (at = s.indexOf('00001011101'); at >= 0; at = s.indexOf('00001011101', at + 1)) p += 40;
      }
      for (y = 0; y < n; y++) (function (yy) { line(function (q) { return m[yy][q]; }); })(y);
      for (x = 0; x < n; x++) (function (xx) { line(function (q) { return m[q][xx]; }); })(x);
      for (y = 0; y < n - 1; y++) for (x = 0; x < n - 1; x++) { var v = m[y][x]; if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1]) p += 3; }
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) dark += m[y][x];
      return p + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
    }
    var best = 0, low = Infinity;
    for (i = 0; i < 8; i++) { apply(i); format(i); var pen = penalty(); if (pen < low) { low = pen; best = i; } apply(i); }
    apply(best); format(best);
    return { n: n, at: function (row, col) { return m[row][col] === 1; } };
  }
  function matrix(text) {
    var bytes = utf8(String(text));
    for (var ver = 1; ver <= 6; ver++) if (bytes.length <= SPEC[ver][2] - 2) return build(bytes, ver);
    return null;
  }
  function svg(text, quiet) {
    var q = matrix(text); if (!q) return '';
    var z = quiet === undefined ? 4 : quiet, s = q.n + 2 * z, d = '';
    for (var r = 0; r < q.n; r++) for (var c = 0; c < q.n; c++) if (q.at(r, c)) d += 'M' + (c + z) + ' ' + (r + z) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + s + ' ' + s + '" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="' + s + '" height="' + s + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  return { matrix: matrix, svg: svg };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SGOQR;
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
  function clean(n) { return String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20); }
  var name = clean(get(NKEY)); if (!name) { name = 'Player ' + hex(2).toUpperCase(); put(NKEY, name); }
  var myId = null, names = {}, rooms = [];
  var TKEY = 'sgo-session', token = get(TKEY), acct = null, watchers = [];
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token || '')) token = null;
  var WS = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';

  // one room: a socket that reconnects, the peers list as the page's room API gives it. watch: as a spectator of a
  // game's room, who hears it and says nothing (the server lists no spectators, only their number)
  function Room(rname, watch) {
    var self = this, ws = null, peers = [], me = null, mine = null, subs = [], errs = [], tries = 0, opened = false, left = false, ping = null, ready = [], off = null, ref = null, nw = 0;
    function emit() { subs.forEach(function (f) { try { f(); } catch (e) { setTimeout(function () { throw e; }); } }); }
    function connect() {
      if (left) return;
      try { ws = new WebSocket(WS + '?room=' + encodeURIComponent(rname) + '&s=' + secret + '&n=' + encodeURIComponent(name) + (watch ? '&w=1' : '')); } catch (e) { return retry(); }
      ws.onopen = function () { tries = 0; if (token && !watch) send({ t: 'a', a: token }); if (mine !== null && !watch) send({ t: 'p', p: mine }); clearInterval(ping); ping = setInterval(function () { if (ws && ws.readyState === 1) ws.send('ping'); }, 25000); };
      ws.onmessage = function (e) {
        if (e.data === 'pong') return;
        var m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.t === 'hello') { me = m.peer; myId = m.by; if (!opened) { opened = true; ready.splice(0).forEach(function (f) { f[0](self); }); } }
        else if (m.t === 'peers' && Array.isArray(m.list)) {
          if (typeof m.now === 'number') { var o = Date.now() - m.now; if (off === null || o < off) off = o; } // this clock minus the server's, plus the shortest delay seen
          peers = m.list.map(function (p) { if (p.by && typeof p.name === 'string') names[p.by] = p.name;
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
      if (!opened && tries >= 3) { ready.splice(0).forEach(function (f) { f[1]({ code: 'unavailable' }); }); errs.forEach(function (f) { try { f({ code: 'unavailable' }); } catch (e) {} }); }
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
          p.then(function (r) { if (r.ok) { var copy = r.clone(); caches.open('sgo-files-v1').then(function (c) { return c.put(url.pathname, copy); }).then(null, function () {}); } }, function () {});
      } catch (e) {}
      return p;
    };
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').then(null, function () {}); });
  }
})();
