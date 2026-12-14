// Accounts and ratings, independent of the platform: the Cloudflare Durable Object (index.js) and the local test server
// (tools/devserver.mjs) both drive it over a store { get(key), put(key, value), delete(key), list(prefix) } of JSON
// values (all four return promises; list gives a Map).
//
// An account is a name and one or more passkeys (WebAuthn). There is no password and no e-mail: a browser proves who
// it is by signing the server's challenge with the passkey's private key, which never leaves the player's device or
// its password manager. The server keeps the public key. A session is a random token kept by the browser; the server
// keeps its hash.
//   u:<uid>   { uid, name, created, creds: [credId], sess: [tokenHash], rt: { <board size>: rating } }
//   n:<name in lower case>  uid          c:<credId>  { uid, spki, alg, rp, created, used, label, sync }
//   k:<uid>:<game id>  a saved game of the account, as the page keeps it (its moves, its result): at most GAME_MAX, the oldest go first
//   s:<tokenHash>  { uid, exp, cred, sig }           h:<challenge>  { kind, name, uid, exp }        g:<game id>  the rating change
// A recovery key, if the player makes one, opens the account when every passkey is lost: 64 random letters and digits
// (320 bits; the length of Signal's recovery key), shown once. The key alone finds the account (no name is asked: a name is public and would add nothing);
// the server keeps its hash (u.rec = { h, at }, and r:<h> -> uid). Making one needs a fresh signature of a passkey.
// Recovering with it puts a new passkey on the device at hand, removes the old passkeys and sessions, and replaces
// the key by a new one.
// What changes who can open the account (adding or removing a passkey, making or removing the recovery key, deleting
// the account) needs more than a session: a passkey's signature made in the last FRESH_MS (s.sig; signing in counts).
// Otherwise the answer is 401 with code "fresh", and the page asks the passkey to sign (/api/fresh) and tries again.
// A passkey for another browser or device, one that shares no password manager with this one: the signed-in page
// asks for a link code (16 letters and digits, 80 bits; l:<its hash> { uid, exp }, one per account, good for LINK_MS
// and for one use); the other browser shows the code and makes its own passkey, and is signed in.
// Ratings are Glicko-2, as on Lichess: 1500 at the start with deviation 500; the deviation falls with every rated
// game and grows again with time away; a rating is provisional (shown with "?") while its deviation is over 110.
// One rating per board size. A rated game is one rating period of one game.

export const RATING = { r: 1500, rd: 500, vol: 0.09, tau: 0.75, minRd: 45, maxRd: 500, provisional: 110, perDay: 0.21436 };
export const POOLS = [5, 7, 9, 11, 13, 19];
const GAME_MAX = 500, GAME_RE = /^[0-9a-z]{6,24}$/;
const ASKS = ['/api/register/begin', '/api/login/begin', '/api/link/begin', '/api/recover/begin', '/api/fresh/begin']; // (each writes a challenge: a limit per address)
const LINK_MS = 10 * 60000;
const FRESH_MS = 10 * 60000, B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SCALE = 173.7178, CH_MS = 5 * 60000, SESSION_MS = 90 * 86400000, NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{2,19}$/;
export const BOARD = { minGames: 5, days: 30, top: 20 }; // the leaderboard: settled ratings of players seen lately
export const LIVE = { ms: 3 * 3600000, top: 60, max: 500, cache: 3000 }; // the games in progress: an entry no room renewed for this long is dropped; how many are listed; how many are kept; how long a list made is served
// what one address may ask for (q.ip: the platform gives it; none, as on the test server: no limit): [how many, in how long]
// ask: the requests that make the server keep something or try a secret (a sign-up, a sign-in, a link code, a recovery key); reg: the accounts made
export const PER_IP = { ask: [40, 10 * 60000], reg: [10, 3600000] }, PER_IP_MAX_MS = 3600000; // (PER_IP_MAX_MS: the longest window)

// ---------- Glicko-2 (Glickman, "Example of the Glicko-2 system"). results: [{ r, rd, s }] (the opponents before the
// period, s = 1 win, 0.5 draw, 0 loss); periods: how many rating periods passed since the player's last one ----------
export function glicko2(p, results, tau, periods) {
  const mu = (p.r - 1500) / SCALE, phi = p.rd / SCALE, g = (f) => 1 / Math.sqrt(1 + 3 * f * f / (Math.PI * Math.PI));
  if (!results.length) return { r: p.r, rd: Math.sqrt(phi * phi + periods * p.vol * p.vol) * SCALE, vol: p.vol };
  let vi = 0, di = 0;
  for (const o of results) { const mj = (o.r - 1500) / SCALE, gj = g(o.rd / SCALE), E = 1 / (1 + Math.exp(-gj * (mu - mj))); vi += gj * gj * E * (1 - E); di += gj * (o.s - E); }
  const v = 1 / vi, delta = v * di, a = Math.log(p.vol * p.vol);
  const f = (x) => Math.exp(x) * (delta * delta - phi * phi - v - Math.exp(x)) / (2 * Math.pow(phi * phi + v + Math.exp(x), 2)) - (x - a) / (tau * tau);
  let A = a, B;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else { let k = 1; while (f(a - k * tau) < 0) k++; B = a - k * tau; }
  let fA = f(A), fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + (A - B) * fA / (fB - fA), fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2;
    B = C; fB = fC;
  }
  const vol = Math.exp(A / 2), star = Math.sqrt(phi * phi + periods * vol * vol), phi2 = 1 / Math.sqrt(1 / (star * star) + 1 / v);
  return { r: SCALE * (mu + phi2 * phi2 * di) + 1500, rd: SCALE * phi2, vol };
}
export function freshRating() { return { r: RATING.r, rd: RATING.rd, vol: RATING.vol, n: 0, w: 0, l: 0, d: 0, at: 0 }; }
// one rated game: a's score s (1, 0.5, 0) against b; both ratings as they were before it
export function rateGame(a, b, s, now) {
  const one = (p, o, sc) => {
    const periods = p.at ? Math.max(0, (now - p.at) / 86400000 * RATING.perDay) : 0;
    const q = glicko2(p, [{ r: o.r, rd: o.rd, s: sc }], RATING.tau, periods);
    return { r: q.r, rd: Math.min(RATING.maxRd, Math.max(RATING.minRd, q.rd)), vol: q.vol, n: p.n + 1, w: p.w + (sc === 1 ? 1 : 0), l: p.l + (sc === 0 ? 1 : 0), d: p.d + (sc === 0.5 ? 1 : 0), at: now };
  };
  return [one(a, b, s), one(b, a, 1 - s)];
}
const pub = (x) => ({ r: Math.round(x.r), rd: Math.round(x.rd), n: x.n, w: x.w, l: x.l, d: x.d, prov: x.rd > RATING.provisional });

// ---------- bytes ----------
export function b64u(bytes) { let s = ''; const a = new Uint8Array(bytes); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
export function unb64u(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str) || str.length > 4096) throw new Error('bad encoding');
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a;
}
function random(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64u(a); }
async function sha256(bytes) { return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)); }
async function hashHex(text) { return Array.from(await sha256(new TextEncoder().encode(text)), (b) => b.toString(16).padStart(2, '0')).join(''); }
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
function newRecoveryKey(bytes) { // sixteen groups XXXX-XXXX-... (40 bytes; a link code: 10 bytes, four groups), without the letters I, L, O and U
  const a = new Uint8Array(bytes || 40); crypto.getRandomValues(a); let bits = 0, n = 0, out = '';
  for (const x of a) { bits = (bits << 8) | x; n += 8; while (n >= 5) { out += B32[(bits >>> (n - 5)) & 31]; n -= 5; } bits &= (1 << n) - 1; }
  return out.replace(/(.{4})(?=.)/g, '$1-');
}
const normKey = (k) => String(k || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V'); // as typed: any case, any spacing
const recHash = (key) => hashHex('sgo-recovery|' + normKey(key));
const linkHash = (code) => hashHex('sgo-link|' + normKey(code));

// ---------- WebAuthn: what a passkey sends is checked here. No attestation is asked for, so at registration the public
// key is taken as the browser reports it (its SPKI form); every later sign-in must be signed by that key. ----------
const ALGS = { '-7': { name: 'ECDSA', namedCurve: 'P-256' }, '-257': { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } };
function derToRaw(der) { // an ECDSA signature: ASN.1 SEQUENCE { r, s } -> r | s, 32 bytes each
  let o = 2; if (der[0] !== 0x30) throw new Error('bad signature'); if (der[1] & 0x80) o += der[1] & 0x7f;
  const out = new Uint8Array(64);
  for (let i = 0; i < 2; i++) {
    if (der[o] !== 0x02) throw new Error('bad signature');
    let n = der[o + 1], v = der.subarray(o + 2, o + 2 + n); o += 2 + n;
    while (v.length > 32 && v[0] === 0) v = v.subarray(1);
    if (v.length > 32) throw new Error('bad signature');
    out.set(v, i * 32 + 32 - v.length);
  }
  return out;
}
// the client data and the authenticator data of a ceremony: the right kind, our challenge, our address, a user present
async function checkCeremony(kind, clientData, authData, challenge, origin) {
  let cd; try { cd = JSON.parse(new TextDecoder().decode(clientData)); } catch (e) { throw new Error('bad client data'); }
  if (cd.type !== kind || cd.challenge !== challenge) throw new Error('the challenge does not match');
  if (cd.origin !== origin) throw new Error('the passkey was used on another address');
  const rp = new URL(origin).hostname;
  if (authData.length < 37 || !same(Array.from(authData.subarray(0, 32)), Array.from(await sha256(new TextEncoder().encode(rp))))) throw new Error('the passkey belongs to another address');
  if (!(authData[32] & 1)) throw new Error('no user was present');
  return rp;
}
async function verifySignature(cred, clientData, authData, sig) {
  const alg = ALGS[String(cred.alg)]; if (!alg) throw new Error('unknown key type');
  const key = await crypto.subtle.importKey('spki', unb64u(cred.spki), alg, false, ['verify']);
  const signed = new Uint8Array(authData.length + 32); signed.set(authData); signed.set(await sha256(clientData), authData.length);
  return cred.alg === -7 ? crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(sig), signed) : crypto.subtle.verify(alg, key, sig, signed);
}

// a saved game as a page sends it: only the fields the page uses, each checked (null: not a game)
function cleanGame(g, now) {
  const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi, ints = (a, lo, hi, n) => Array.isArray(a) && a.length <= n && a.every((x) => int(x, lo, hi));
  if (!g || typeof g !== 'object' || !GAME_RE.test(g.id || '') || !ints(g.moves, -1, 360, 2000) || g.moves.length % 2 || POOLS.indexOf(g.size) < 0 || g.rule !== 'D') return null;
  const text = (t, n) => String(t || '').replace(/[\u0000-\u001f\u007f<>]/g, '').slice(0, n);
  const o = { id: g.id, v: 1, rule: g.rule, size: g.size, opp: text(g.opp, 24), userColor: g.userColor === 2 ? 2 : 1, moves: g.moves, turns: g.moves.length / 2, ended: !!g.ended, reason: text(g.reason, 12),
    margin: int(g.margin, -400, 400) ? g.margin : 0, created: int(g.created, 0, now) ? g.created : now, updated: int(g.updated, 0, now + 60000) ? g.updated : now };
  if (ints(g.resumes, 0, 1000, 100) && g.resumes.length) o.resumes = g.resumes;
  if (ints(g.dead, 0, 360, 361)) o.dead = g.dead;
  if (typeof g.tc === 'string' && /^\d{1,3}\+\d{1,3}$/.test(g.tc)) { o.tc = g.tc; if (int(g.cl, 0, 1e9)) o.cl = g.cl; if (int(g.co, 0, 1e9)) o.co = g.co; } // (co: a bot's clock)
  if (g.tl === 1 || g.tl === 2) o.tl = g.tl;
  if (typeof g.oppName === 'string') o.oppName = text(g.oppName, 60);
  if (int(g.disp, 0, 1200)) o.disp = g.disp; // the turn at which a count ended in play resuming
  if (int(g.cm, 1, 10)) o.cm = g.cm; // the level of the site's rules: 1 checkmate (rule 6.4) and the suicide clause (the old 5.1), 2 the decoherence (5.1) too, 3 the ending by two pseudo passes (6.3) as well, 4 the simplified captures (rule 4) as well, 5 the ban on suicide (1.5) in place of the clause, 6 the single stage, 7 the suicidal capture on groups of trappers, 8 the capturer's stone of this turn left out of the plain capture, 9 red stones blocking a capture only by the Ko clause, 10 the capture at a conflict (rule 4.2)
  return o;
}

// the address a limit counts by: an IPv4 address itself; an IPv6 address by its /64 (one subscriber gets a whole /64,
// so counting each address of it would set no limit)
export function netOf(ip) {
  if (ip.indexOf(':') < 0) return ip;
  let parts = ip.split('::'), head = parts[0] ? parts[0].split(':') : [], tail = parts.length > 1 && parts[1] ? parts[1].split(':') : [];
  if (parts.length > 1) head = head.concat(new Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), tail);
  return head.slice(0, 4).map((x) => (x || '0').toLowerCase().replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
// ---------- the accounts over a store ----------
export function makeAccounts(store) {
  const err = (status, message) => ({ status, json: { error: message } }), ok = (json) => ({ status: 200, json });
  let board = null; // the leaderboards of all boards, made in one pass over the accounts and kept for a minute
  let swept = 0; // when the challenges nobody answered were last removed
  const hits = new Map(); // the limits per address: 'kind|address' -> [count, the start of its window] (in memory: a restart forgets them)
  function limited(kind, ip, now) { // counts one request; true when the address is over its limit
    if (!ip) return false;
    const [max, ms] = PER_IP[kind], key = kind + '|' + netOf(ip); let h = hits.get(key);
    if (!h || now - h[1] >= ms) {
      if (!h && hits.size >= 20000) { for (const [k, v] of hits) { if (now - v[1] >= PER_IP_MAX_MS) hits.delete(k); } if (hits.size >= 20000) hits.delete(hits.keys().next().value); } // (the old windows go, one by one: never everyone's counts at once)
      h = [0, now]; hits.set(key, h);
    }
    return ++h[0] > max;
  }
  async function challenge(rec, now) {
    if (now - swept > CH_MS) { swept = now; for (const [k, v] of await store.list('h:')) if (v.exp < now) await store.delete(k); } // the challenges nobody answered
    const c = random(32); await store.put('h:' + c, Object.assign({ exp: now + CH_MS }, rec)); return c;
  }
  async function takeChallenge(c, kind, now) {
    if (typeof c !== 'string' || c.length > 64) return null;
    const rec = await store.get('h:' + c); if (rec) await store.delete('h:' + c);
    return rec && rec.kind === kind && rec.exp > now ? rec : null;
  }
  async function newSession(u, now, cred) { // cred: the passkey that signed for it
    const token = random(32), h = await hashHex(token);
    u.sess = (u.sess || []).concat([h]);
    while (u.sess.length > 10) await store.delete('s:' + u.sess.shift());
    await store.put('s:' + h, { uid: u.uid, exp: now + SESSION_MS, cred, sig: now }); await store.put('u:' + u.uid, u);
    return token;
  }
  async function userOf(token, now) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    const h = await hashHex(token), s = await store.get('s:' + h);
    if (!s) return null; if (s.exp < now) { await store.delete('s:' + h); return null; }
    const u = await store.get('u:' + s.uid); return u ? { u, h, s } : null;
  }
  async function me(u, here) { // the account as its owner sees it; here: the passkey of this session
    const keys = [];
    for (const id of u.creds) { const c = (await store.get('c:' + id)) || {}; keys.push({ id, label: c.label || 'Passkey', created: c.created || 0, used: c.used || 0, sync: !!c.sync, here: id === here }); }
    return { uid: u.uid, name: u.name, created: u.created, passkeys: u.creds.length, keys, recovery: !!u.rec, ratings: Object.fromEntries(Object.entries(u.rt || {}).map(([k, x]) => [k, pub(x)])) };
  }
  const cleanLabel = (t) => String(t || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Passkey';
  const brief = (u) => ({ uid: u.uid, name: u.name, rt: Object.fromEntries(Object.entries(u.rt || {}).map(([k, x]) => [k, [Math.round(x.r), Math.round(x.rd)]])) });
  async function addCredential(u, b, origin, ch, now) {
    const clientData = unb64u(b.clientData), authData = unb64u(b.authData);
    const rp = await checkCeremony('webauthn.create', clientData, authData, ch, origin);
    if (typeof b.credId !== 'string' || b.credId.length < 8 || b.credId.length > 1400 || !/^[A-Za-z0-9_-]+$/.test(b.credId)) throw new Error('bad passkey');
    if (!ALGS[String(b.alg)]) throw new Error('this kind of passkey is not supported');
    await crypto.subtle.importKey('spki', unb64u(b.spki), ALGS[String(b.alg)], false, ['verify']); // a usable key
    if (await store.get('c:' + b.credId)) throw new Error('this passkey is already in use');
    await store.put('c:' + b.credId, { uid: u.uid, spki: b.spki, alg: b.alg, rp, created: now, used: now, label: cleanLabel(b.label), sync: !!(authData[32] & 0x10) }); // sync: the authenticator says the passkey is backed up
    u.creds.push(b.credId);
  }
  // a passkey's signature of the challenge in b: the credential's record, or the reason it is refused
  async function signedBy(b, origin, now) {
    const cred = typeof b.credId === 'string' ? await store.get('c:' + b.credId) : null; if (!cred) return 'This passkey has no account here.';
    const clientData = unb64u(b.clientData), authData = unb64u(b.authData);
    await checkCeremony('webauthn.get', clientData, authData, b.challenge, origin);
    if (!(await verifySignature(cred, clientData, authData, unb64u(b.sig)))) return 'The passkey\'s signature is wrong.';
    cred.used = now; await store.put('c:' + b.credId, cred); return cred;
  }
  async function setRecovery(u, now) { // a new recovery key for u (not stored here: the caller keeps u); the old one stops working
    if (u.rec) await store.delete('r:' + u.rec.h);
    const key = newRecoveryKey(), h = await recHash(key); u.rec = { h, at: now }; await store.put('r:' + h, u.uid);
    return key;
  }
  async function leaderboard(size, now) {
    if (board && now - board.at < 60000) return board.lists[size] || [];
    const lists = {};
    for (const [, u] of await store.list('u:')) for (const [sz, x] of Object.entries(u.rt || {}))
      if (x && x.n >= BOARD.minGames && x.rd <= RATING.provisional && now - x.at < BOARD.days * 86400000) (lists[sz] || (lists[sz] = [])).push({ name: u.name, r: Math.round(x.r), rd: Math.round(x.rd), n: x.n });
    for (const sz of Object.keys(lists)) lists[sz] = lists[sz].sort((a, b) => b.r - a.r || a.name.localeCompare(b.name)).slice(0, BOARD.top);
    board = { at: now, lists }; return lists[size] || [];
  }

  // ---------- the games in progress, for the site's list (Watch): kept as v:<code>. The game's room (room.js) says
  // when its game begins and when it is over; the list is ordered by the players' rating, the highest first (the
  // mean of the two; of the one, where only one has an account; games between players without accounts come last).
  // Anyone can open rooms, so the list holds LIVE.max games at most (a rated game takes the place of a casual one);
  // the list made for one reader serves the readers of the next seconds ----------
  let liveCodes = null, liveMade = null; // the codes kept (code -> rated; read from the store once); the last list made { at, out }
  async function codes() { if (!liveCodes) { liveCodes = new Map(); for (const [k, g] of await store.list('v:')) liveCodes.set(k.slice(2), g.rated ? 1 : 0); } return liveCodes; }
  async function live(q) {
    if (!q || !/^[0-9a-z]{6}$/.test(q.code || '')) return;
    const i = q.info, have = await codes();
    if (!i) { if (have.delete(q.code)) { await store.delete('v:' + q.code); liveMade = null; } return; }
    if (!have.has(q.code) && have.size >= LIVE.max) { // full: a rated game takes the place of a casual one; a casual game is not listed
      const out = i.rated ? [...have].find(([, rated]) => !rated) : null; if (!out) return;
      have.delete(out[0]); await store.delete('v:' + out[0]);
    }
    have.set(q.code, i.rated ? 1 : 0); liveMade = null;
    await store.put('v:' + q.code, { code: q.code, size: i.size, rule: i.rule, cm: Number.isInteger(i.cm) && i.cm >= 0 && i.cm <= 99 ? i.cm : null, tc: i.tc || null, rated: i.rated ? 1 : 0, name: [String(i.name[0]), String(i.name[1])], rt: [i.rt[0] || null, i.rt[1] || null], at: q.now || Date.now() });
  }
  async function liveList(now) {
    if (liveMade && now - liveMade.at < LIVE.cache && now >= liveMade.at) return liveMade.out;
    const all = [], have = await codes();
    for (const [k, g] of await store.list('v:')) { if (now - g.at > LIVE.ms) { await store.delete(k); have.delete(k.slice(2)); } else all.push(g); }
    const key = (g) => { const r = g.rt.filter(Boolean).map((x) => x[0]); return r.length ? r.reduce((a, b) => a + b, 0) / r.length : -1; };
    all.sort((a, b) => key(b) - key(a) || b.at - a.at || (a.code < b.code ? -1 : 1));
    const out = all.slice(0, LIVE.top).map((g) => ({ code: g.code, size: g.size, rule: g.rule, cm: g.cm === undefined ? null : g.cm, tc: g.tc, rated: g.rated, name: g.name, rt: g.rt.map((x) => (x ? [Math.round(x[0]), Math.round(x[1])] : null)), at: g.at }));
    liveMade = { at: now, out }; return out;
  }

  // one request of the site: { method, path, body, token, origin, ip } -> { status, json }
  async function api(q) {
    const now = q.now || Date.now(), b = q.body && typeof q.body === 'object' ? q.body : {};
    try {
      if (q.path === '/api/leaderboard' && q.method === 'GET') { const size = +q.query.size || 9; if (POOLS.indexOf(size) < 0) return err(400, 'no such board'); return ok({ size, list: await leaderboard(String(size), now), rules: BOARD }); }
      if (q.path === '/api/live' && q.method === 'GET') return ok({ games: await liveList(now) });
      if (q.path === '/api/me' && q.method === 'GET') { const s = await userOf(q.token, now); return s ? ok({ me: await me(s.u, s.s.cred) }) : err(401, 'not signed in'); }
      if (q.path === '/api/games' && q.method === 'GET') { // the account's saved games, the latest first
        const s = await userOf(q.token, now); if (!s) return err(401, 'not signed in');
        const list = [...(await store.list('k:' + s.u.uid + ':')).values()].sort((a, b) => b.updated - a.updated);
        return ok({ games: list.slice(0, 200) });
      }
      if (q.method !== 'POST') return err(404, 'not found');
      if (ASKS.indexOf(q.path) >= 0 && limited('ask', q.ip, now)) return err(429, 'Too many tries from this address. Wait a few minutes.');
      if (q.path === '/api/register/begin') {
        const name = String(b.name || '').trim();
        if (!NAME_RE.test(name)) return err(400, 'A name is 3 to 20 letters, digits, - or _, starting with a letter.');
        if (await store.get('n:' + name.toLowerCase())) return err(409, 'That name is taken.');
        const uid = random(12); return ok({ challenge: await challenge({ kind: 'reg', name, uid }, now), userId: uid, name });
      }
      if (q.path === '/api/register/finish') {
        const ch = await takeChallenge(b.challenge, 'reg', now); if (!ch) return err(400, 'The sign-up took too long. Try again.');
        if (await store.get('n:' + ch.name.toLowerCase())) return err(409, 'That name is taken.');
        if (limited('reg', q.ip, now)) return err(429, 'Too many accounts were made from this address. Try again in an hour.');
        const u = { uid: ch.uid, name: ch.name, created: now, creds: [], sess: [], rt: {} };
        await addCredential(u, b, q.origin, b.challenge, now);
        if (await store.get('n:' + u.name.toLowerCase())) { await store.delete('c:' + b.credId); return err(409, 'That name is taken.'); } // taken meanwhile
        await store.put('n:' + u.name.toLowerCase(), u.uid);
        return ok({ token: await newSession(u, now, b.credId), me: await me(u, b.credId) });
      }
      if (q.path === '/api/login/begin') return ok({ challenge: await challenge({ kind: 'get' }, now) });
      if (q.path === '/api/login/finish') {
        const ch = await takeChallenge(b.challenge, 'get', now); if (!ch) return err(400, 'The sign-in took too long. Try again.');
        const cred = await signedBy(b, q.origin, now); if (typeof cred === 'string') return err(401, cred);
        const u = await store.get('u:' + cred.uid); if (!u) return err(401, 'This account was deleted.');
        return ok({ token: await newSession(u, now, b.credId), me: await me(u, b.credId) });
      }
      if (q.path === '/api/link/begin') { // a link code made by a signed-in page: this browser may make a passkey for that account
        const h = await linkHash(b.code), rec = await store.get('l:' + h), u = rec && rec.exp > now ? await store.get('u:' + rec.uid) : null;
        if (!u) return err(401, 'This code is wrong, used, or older than ten minutes.');
        if (u.creds.length >= 8) return err(400, 'An account holds at most 8 passkeys.');
        return ok({ challenge: await challenge({ kind: 'link', uid: u.uid, link: h }, now), userId: u.uid, name: u.name, exclude: u.creds });
      }
      if (q.path === '/api/link/finish') {
        const ch = await takeChallenge(b.challenge, 'link', now); if (!ch) return err(400, 'That took too long. Try again.');
        const rec = await store.get('l:' + ch.link), u = rec && rec.exp > now && rec.uid === ch.uid ? await store.get('u:' + ch.uid) : null;
        if (!u) return err(401, 'This code is wrong, used, or older than ten minutes.');
        if (u.creds.length >= 8) return err(400, 'An account holds at most 8 passkeys.');
        await addCredential(u, b, q.origin, b.challenge, now);
        await store.delete('l:' + ch.link); if (u.link === ch.link) delete u.link; // once
        return ok({ token: await newSession(u, now, b.credId), me: await me(u, b.credId) });
      }
      if (q.path === '/api/recover/begin') { // the recovery key: then a new passkey may be made
        const h = await recHash(b.key), uid = await store.get('r:' + h), u = uid ? await store.get('u:' + uid) : null;
        if (!u || !u.rec || u.rec.h !== h) return err(401, 'This recovery key is wrong.');
        return ok({ challenge: await challenge({ kind: 'rec', uid: u.uid, rec: h }, now), userId: u.uid, name: u.name }); // (bound to this key: a key replaced meanwhile does not finish)
      }
      if (q.path === '/api/recover/finish') { // the new passkey; the old ones, the sessions and the used key go
        const ch = await takeChallenge(b.challenge, 'rec', now); if (!ch) return err(400, 'That took too long. Try again.');
        const u = await store.get('u:' + ch.uid); if (!u || !u.rec || u.rec.h !== ch.rec) return err(401, 'This recovery key is wrong.');
        const old = u.creds, sess = u.sess || []; u.creds = [];
        await addCredential(u, b, q.origin, b.challenge, now);
        for (const c of old) await store.delete('c:' + c);
        for (const h of sess) await store.delete('s:' + h);
        if (u.link) { await store.delete('l:' + u.link); delete u.link; } // and a link code one of those sessions made
        u.sess = []; const key = await setRecovery(u, now);
        return ok({ token: await newSession(u, now, b.credId), me: await me(u, b.credId), key });
      }
      const s = await userOf(q.token, now); if (!s) return err(401, 'not signed in');
      const u = s.u, here = s.s.cred;
      if (q.path === '/api/logout') { u.sess = (u.sess || []).filter((h) => h !== s.h); await store.delete('s:' + s.h); await store.put('u:' + u.uid, u); return ok({}); }
      if (q.path === '/api/games/save') { // a game of the account, after each of its turns
        const g = cleanGame(b.game, now); if (!g) return err(400, 'not a game');
        const key = 'k:' + u.uid + ':' + g.id, isNew = !(await store.get(key));
        await store.put(key, g);
        if (isNew) { u.gn = (u.gn || 0) + 1;
          if (u.gn > GAME_MAX) { const all = [...(await store.list('k:' + u.uid + ':')).values()].sort((x, y) => x.updated - y.updated); for (const x of all.slice(0, all.length - GAME_MAX)) await store.delete('k:' + u.uid + ':' + x.id); u.gn = GAME_MAX; }
          await store.put('u:' + u.uid, u); }
        return ok({});
      }
      if (q.path === '/api/games/delete') {
        if (!GAME_RE.test(b.id || '')) return err(400, 'not a game');
        if (await store.get('k:' + u.uid + ':' + b.id)) { await store.delete('k:' + u.uid + ':' + b.id); u.gn = Math.max(0, (u.gn || 1) - 1); await store.put('u:' + u.uid, u); }
        return ok({});
      }
      if (q.path === '/api/fresh/begin') return ok({ challenge: await challenge({ kind: 'fresh', uid: u.uid }, now) });
      if (q.path === '/api/fresh/finish') { // a passkey of this account signs: the session may change the account for a while
        const ch = await takeChallenge(b.challenge, 'fresh', now); if (!ch || ch.uid !== u.uid) return err(400, 'That took too long. Try again.');
        const cred = await signedBy(b, q.origin, now); if (typeof cred === 'string') return err(401, cred);
        if (cred.uid !== u.uid) return err(401, 'That passkey belongs to another account.');
        s.s.sig = now; await store.put('s:' + s.h, s.s); return ok({});
      }
      if (q.path === '/api/passkey/finish') { // (its challenge was given to a fresh session)
        const ch = await takeChallenge(b.challenge, 'add', now); if (!ch || ch.uid !== u.uid) return err(400, 'That took too long. Try again.');
        if (u.creds.length >= 8) return err(400, 'An account holds at most 8 passkeys.');
        await addCredential(u, b, q.origin, b.challenge, now); await store.put('u:' + u.uid, u);
        return ok({ me: await me(u, here) });
      }
      // from here on: only with a passkey's signature of the last minutes
      if (!(s.s.sig && now - s.s.sig < FRESH_MS)) return { status: 401, json: { error: 'Confirm with your passkey.', code: 'fresh' } };
      if (q.path === '/api/passkey/begin') return ok({ challenge: await challenge({ kind: 'add', uid: u.uid }, now), userId: u.uid, name: u.name, exclude: u.creds });
      if (q.path === '/api/link/new') { // a code for another browser or device (an older code stops working)
        if (u.creds.length >= 8) return err(400, 'An account holds at most 8 passkeys.');
        if (u.link) await store.delete('l:' + u.link);
        const code = newRecoveryKey(10); u.link = await linkHash(code);
        await store.put('l:' + u.link, { uid: u.uid, exp: now + LINK_MS }); await store.put('u:' + u.uid, u);
        return ok({ code, minutes: LINK_MS / 60000 });
      }
      if (q.path === '/api/passkey/remove') { // one passkey, and the sessions it opened; never the last one
        if (typeof b.target !== 'string' || u.creds.indexOf(b.target) < 0) return err(404, 'No such passkey.');
        if (u.creds.length < 2) return err(400, 'This is the account\'s only passkey. Add another one first.');
        u.creds = u.creds.filter((c) => c !== b.target); await store.delete('c:' + b.target);
        const keep = []; for (const h of u.sess || []) { const x = await store.get('s:' + h); if (x && x.cred === b.target) await store.delete('s:' + h); else keep.push(h); }
        if (u.link) { await store.delete('l:' + u.link); delete u.link; } // a link code waiting to be used may be that passkey's work
        u.sess = keep; await store.put('u:' + u.uid, u);
        return ok({ me: await me(u, here), out: here === b.target }); // out: this session went with it
      }
      if (q.path === '/api/recovery/new') { // a recovery key (an older one stops working): shown once, kept as a hash
        const key = await setRecovery(u, now); await store.put('u:' + u.uid, u);
        return ok({ key, me: await me(u, here) });
      }
      if (q.path === '/api/recovery/remove') { if (u.rec) await store.delete('r:' + u.rec.h); delete u.rec; await store.put('u:' + u.uid, u); return ok({ me: await me(u, here) }); }
      if (q.path === '/api/delete') { // the account and everything kept with it; the name becomes free
        for (const c of u.creds) await store.delete('c:' + c);
        for (const h of u.sess || []) await store.delete('s:' + h);
        for (const k of (await store.list('k:' + u.uid + ':')).keys()) await store.delete(k); // its saved games
        if (u.link) await store.delete('l:' + u.link);
        if (u.rec) await store.delete('r:' + u.rec.h);
        await store.delete('n:' + u.name.toLowerCase()); await store.delete('u:' + u.uid); board = null;
        return ok({});
      }
      return err(404, 'not found');
    } catch (e) { return err(400, String((e && e.message) || e)); }
  }

  // for the game server: who holds this session (null: nobody); and the rating change of a finished rated game,
  // applied once per game id. score: 1 the first player won, 0 lost, 0.5 a draw
  async function session(token, now) { const s = await userOf(token, now || Date.now()); return s ? brief(s.u) : null; }
  async function rate(q) {
    const now = q.now || Date.now(), id = 'g:' + q.id, done = await store.get(id); if (done) return done.out;
    const size = String(q.size), ua = await store.get('u:' + q.a), ub = await store.get('u:' + q.b);
    const ra = (ua && ua.rt[size]) || freshRating(), rb = (ub && ub.rt[size]) || freshRating(), [na, nb] = rateGame(ra, rb, q.score, now);
    if (ua) { ua.rt[size] = na; await store.put('u:' + ua.uid, ua); }
    if (ub) { ub.rt[size] = nb; await store.put('u:' + ub.uid, ub); }
    const out = [{ before: pub(ra), after: pub(na) }, { before: pub(rb), after: pub(nb) }];
    await store.put(id, { at: now, size: q.size, a: q.a, b: q.b, score: q.score, out }); board = null;
    return out;
  }
  return { api, session, rate, live };
}
