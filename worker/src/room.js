// A presence room, independent of the platform: the Cloudflare Durable Object (index.js) and the local test server
// (tools/devserver.mjs) both drive it. A room holds connections; each has an attachment
//   { peer, by, name, p, kind, tok, ts, w, ip, at, x }
// peer: this connection (random); by: the player (a hash of the browser's secret, made by the Worker); name: the
// display name; p: the presence object the page set (any JSON, the page validates it); kind: 'lobby' or 'game';
// tok, ts: the rate limit; ip: the visitor's address as the limits count it (addrKey; never sent to a page); at: when
// the connection came; x: closed by the room to make way for another (makesWay): no longer one of its connections.  The page's protocol (src/standalone.js):
//   client -> server  {t:'p', p}  set my presence (null clears it)      {t:'n', n}  rename      'ping' -> 'pong'
//                     {t:'a', a}  my session token (null: signed out): the server looks the account up and shows it
//   server -> client  {t:'hello', peer, by}  on connect
//                     {t:'peers', now, list:[{peer, by, name, p, st, acct}], ref, w}
// acct: { uid, name, rt: { board size: [rating, deviation] } }, set by the server alone, for a signed-in connection
// (its name is then the account's). ref: the referee's view of a rated game (referee.js), in the game's room.
// The lobby lists only the connections that set a presence (an open game); a game room lists everyone in it.
// A spectator (w in the attachment: the connection asked to watch) hears a game room and says nothing: it is not in
// the list, the server takes no message from it, and the list says how many there are (w).
// The clock: in a game room the server notes, per connection, when each field named in STAMPED last changed and when
// the field sc appeared (st: { field: its time }), and every list carries the server's time (now). The page's clocks
// are computed from these stamps, so both players read the same times and neither measures the other.

export const LIMITS = { lobby: 400, game: 8, watch: 60, msg: 2400, burst: 30, perSec: 8, addr: { lobby: 40, game: 4, watch: 8, lobbyFree: 4 } }; // game: the players' connections of a room; watch: its spectators; addr: of them, from one address (lobbyFree: makesWay)
export const ROOM_RE = /^(lobby|sgo-[0-9a-z]{6})$/;
export const STAMPED = ['ck', 'rv', 'pair', 'ep'];
import { newRef, step, tick, deadline, present, view, validClock, validP, KEEP_MS, CM } from './referee.js';
import { RATING, POOLS } from './accounts.js';

export function cleanName(n) {
  return Array.from(String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim()).filter((ch) => !/^[\ud800-\udfff]$/.test(ch)).slice(0, 20).join('').trim() || 'Player'; // (cut by characters, none of them half of a pair: that would not encode)
}
export function kindOf(room) { return room === 'lobby' ? 'lobby' : 'game'; }
export function randomPeer() {
  const a = new Uint8Array(8); crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function playerId(secret) { // the public id of a browser: a hash of its secret
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('sgo-player|' + secret));
  return Array.from(new Uint8Array(d).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function newAttachment(room, by, name, watch, ip) {
  const att = { peer: randomPeer(), by, name: cleanName(name), p: null, kind: kindOf(room), tok: LIMITS.burst, ts: Date.now(), at: Date.now() };
  if (watch && att.kind === 'game') att.w = 1;
  if (ip) att.ip = ip;
  return att;
}
// a visitor's address as the limits count it: an IPv4 address whole, an IPv6 address by its first 64 bits (a visitor
// holds all the addresses under them)
export function addrKey(ip) {
  ip = String(ip || '').trim().toLowerCase(); if (!ip || ip.indexOf(':') < 0) return ip;
  const parts = ip.split('::'), head = parts[0] ? parts[0].split(':') : [], tail = parts.length > 1 && parts[1] ? parts[1].split(':') : [];
  const full = parts.length > 1 ? head.concat(new Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), tail) : head;
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
const mine = (atts, att) => atts.filter((a) => a && !a.x && !!a.w === !!att.w);
const addrFull = (atts, att) => !!att.ip && mine(atts, att).filter((a) => a.ip === att.ip).length >= LIMITS.addr[att.w ? 'watch' : att.kind];
// whether a room holding the connections with these attachments takes one more: the players and the spectators
// have their own limits, so that spectators never keep a player out; and an address has its own share of each
export function admits(atts, att) {
  return !addrFull(atts, att) && mine(atts, att).length < (att.w ? LIMITS.watch : LIMITS[att.kind]);
}
// a full room: the connection that makes way for a newcomer (its index in atts; -1: none, the newcomer is refused), so
// that connections that are no player's never keep a player out of its game. Of the candidates, those of the address
// that holds the most connections here go first, then the oldest (one address filling a room loses its own first). In a
// game room: first a connection that set no presence, then any other that is neither the host's connection (it
// publishes the game as its host) nor the guest's the host paired, nor in a rated game under way (ref) one signed in
// as one of its players; then the oldest of the rated player who holds the most, when that is more than two. A player
// back from a reload always gets in. In the lobby: a connection with no open game, of an address that holds more than
// LIMITS.addr.lobbyFree of them (so that the lobby's own visitors do not push each other out).
export function makesWay(atts, att, ref) {
  if (att.w || addrFull(atts, att)) return -1;
  const live = atts.map((a, i) => [a, i]).filter(([a]) => a && !a.x && !a.w), n = {};
  for (const [a] of live) n[a.ip || ''] = (n[a.ip || ''] || 0) + 1;
  live.sort((x, y) => n[y[0].ip || ''] - n[x[0].ip || ''] || (x[0].at || 0) - (y[0].at || 0));
  if (att.kind === 'lobby') { const c = live.find(([a]) => a.p === null && n[a.ip || ''] > LIMITS.addr.lobbyFree); return c ? c[1] : -1; }
  const code = att.code || '', on = ref && !ref.result ? ref.uid : [], player = (a) => !!a.acct && on.indexOf(a.acct.uid) >= 0;
  const host = (a) => !!a.p && a.p.role === 'host' && a.p.code === code, pairs = live.filter(([a]) => host(a) && typeof a.p.pair === 'string').map(([a]) => a.p.pair);
  const kept = (a) => player(a) || host(a) || pairs.indexOf(a.peer) >= 0;
  let c = live.find(([a]) => a.p === null && !kept(a)) || live.find(([a]) => !kept(a));
  if (!c && on.length) { const m = on.map((u) => live.filter(([a]) => a.acct && a.acct.uid === u).length), u = m[0] >= m[1] ? 0 : 1; if (m[u] > 2) c = live.slice().sort((x, y) => (x[0].at || 0) - (y[0].at || 0)).find(([a]) => a.acct && a.acct.uid === on[u]); }
  return c ? c[1] : -1;
}
// a presence in the lobby: an open game, as the pages publish it (13-online.js lobbyOpen: { open: { code, rule, size,
// cm, hc, tc, q, rt } }), each field a short string or a small integer. Anything else is no presence (null): the lobby
// lists only open games, and a presence it does not list is not sent to anyone
const OPEN_KEYS = { code: 's', rule: 's', size: 'n', cm: 'n', hc: 's', tc: 's', q: 'n', rt: 'n' };
export function lobbyPresence(p) {
  const o = p && typeof p === 'object' && !Array.isArray(p) ? p.open : null;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const out = {};
  for (const k of Object.keys(o)) {
    const t = OPEN_KEYS[k], v = o[k]; if (!t) return null;
    if (v === null || v === undefined) continue;
    if (t === 's' ? typeof v !== 'string' || v.length > 12 : !Number.isInteger(v) || v < 0 || v > 99) return null;
    out[k] = v;
  }
  return { open: out };
}

// conns: a function giving the room's connections now, [{ att, send(text), save(att) }] (called after my attachment is
// saved, so the list shows my change)
function listFor(conns, kind) {
  return conns.filter((c) => !c.att.w && (kind === 'game' || c.att.p !== null)).map((c) => {
    const o = { peer: c.att.peer, by: c.att.by, name: c.att.name, p: c.att.p };
    if (kind === 'game') o.st = c.att.st || null;
    if (c.att.acct) o.acct = c.att.acct;
    return o; });
}
function peersText(conns, ref) {
  const m = { t: 'peers', now: Date.now(), list: listFor(conns, conns[0].att.kind) }; if (ref) m.ref = view(ref);
  const w = conns.filter((c) => c.att.w).length; if (w) m.w = w;
  return JSON.stringify(m);
}
export function broadcast(conns, ref) {
  if (!conns.length) return;
  const text = peersText(conns, ref);
  for (const c of conns) { try { c.send(text); } catch (e) { /* closing */ } }
}
// the lobby's list to everyone, after a change: through env.soon when the platform has it (at most a few times a
// second, however many change), else at once
function lobbyChanged(conns, env) { if (env && env.soon) env.soon(() => broadcast(conns(), null)); else broadcast(conns(), null); }
// what of a connection the lobby's list shows (null: it is not listed)
const listed = (a) => (a.p !== null ? JSON.stringify([a.p, a.name, a.acct || null]) : null);
// a message from me, within the rate limit: the parsed object, or null
function parse(me, data, at) {
  if (typeof data !== 'string' || data.length > LIMITS.msg) return null;
  const a = me.att, now = at || Date.now();
  a.tok = Math.min(LIMITS.burst, a.tok + ((now - a.ts) / 1000) * LIMITS.perSec); a.ts = now;
  if (a.tok < 1) { me.save(a); return null; }
  a.tok -= 1;
  let m; try { m = JSON.parse(data); } catch (e) { me.save(a); return null; }
  if (!m || typeof m !== 'object') { me.save(a); return null; }
  return m;
}
function setPresence(me, m, now) {
  const a = me.att; let p = m.p === undefined ? null : m.p;
  if (p !== null && (typeof p !== 'object' || Array.isArray(p))) { me.save(a); return false; }
  if (a.kind === 'lobby') p = lobbyPresence(p);
  if (a.kind === 'game') { // the stamps
    const st = a.st || {}, old = a.p || {}, nw = p || {};
    for (const k of STAMPED) if (JSON.stringify(old[k] === undefined ? null : old[k]) !== JSON.stringify(nw[k] === undefined ? null : nw[k])) st[k] = now;
    if ((old.sc === undefined || old.sc === null) && nw.sc !== undefined && nw.sc !== null) st.sc = now;
    a.st = st;
  }
  a.p = p; me.save(a); return true;
}

// ---------- the rated game of a room. env: what the platform provides:
//   code: the game's code (the room's name without "sgo-"), or null in the lobby
//   accounts: { session(token) -> acct or null, rate({ id, size, a, b, score, now }) -> the two rating changes }
//   engine(size): the rules engine of that board        ref: { get(), put(ref), del() }: the referee's state, kept by the room
//   alarm(time or null): ask for alarmed() at that time ----------
function sides(ref, conns, now) { // who is here
  let ch = false;
  for (let i = 0; i < 2; i++) ch = present(ref, i, conns.some((c) => !c.att.w && c.att.acct && c.att.acct.uid === ref.uid[i]), now) || ch;
  return ch;
}
// the seats: the one connection each player is read from, by the referee and by the other player's page (the view names
// them). Of the connections signed in as the player that publish this game's presence in the player's role, the one
// whose page joined last (p.t0, then the larger peer): as two tabs of one account choose between themselves
// (13-online.js, twin). null: no such connection. True when a seat changed
function seats(ref, conns) {
  let ch = false; if (!ref.peer) ref.peer = [null, null];
  for (let i = 0; i < 2; i++) {
    const role = i ? 'guest' : 'host';
    const c = conns.filter((x) => !x.att.w && x.att.acct && x.att.acct.uid === ref.uid[i] && validP(x.att.p) && x.att.p.role === role && x.att.p.code === ref.code)
      .sort((x, y) => (y.att.p.t0 || 0) - (x.att.p.t0 || 0) || (x.att.peer < y.att.peer ? 1 : -1))[0];
    const peer = c ? c.att.peer : null;
    if (ref.peer[i] !== peer) { ref.peer[i] = peer; ch = true; }
  }
  return ch;
}
export const RATE_RETRY_MS = 30000;
async function settle(ref, env, now) { // a change of the referee's state: the state kept, the ratings once the game is over, the next alarm
  await env.ref.put(ref); // first: a result is never lost to a rating that fails
  let retry = false;
  if (ref.result && ref.result.w !== null && !ref.change) {
    try { ref.change = await env.accounts.rate({ id: ref.code + '-' + ref.start, size: ref.size, a: ref.uid[0], b: ref.uid[1], score: ref.result.w === 0 ? 1 : ref.result.w === 1 ? 0 : 0.5, now }); await env.ref.put(ref); }
    catch (e) { retry = true; } // (the rating is kept by the game's id: a retry never rates it twice)
  }
  env.alarm(retry ? now + RATE_RETRY_MS : deadline(ref));
}
async function referee(me, conns, env, now) {
  if (!env.code) return null;
  let ref = await env.ref.get(), changed = false;
  const a = me.att, p = a.p, list = conns();
  // a rated game begins when a signed-in host has paired a signed-in guest in a game with a clock, under rule D, and
  // both pages say "rated" (rt): the host asked for it, and the guest joined it as such, naming the board, the clock
  // and the rules it joined (a host that changed them since plays unrated). A room holds one game (the pages make a
  // new code for every game), so there is at most one rated game per room
  if (!ref) {
    const fresh = (c, role) => c && c.att.acct && c.att.p && c.att.p.role === role && c.att.p.rt === 1 && c.att.p.code === env.code && c.att.p.ms === '';
    const H = list.find((c) => fresh(c, 'host') && typeof c.att.p.pair === 'string' && c.att.p.rule === 'D' && c.att.p.cm === CM && POOLS.indexOf(c.att.p.size) >= 0 && validClock(c.att.p.tc)); // (cm: the game's rules, the referee's: a page of older rules plays unrated)
    const G = H && list.find((c) => c.att.peer === H.att.p.pair);
    if (H && fresh(G, 'guest') && G.att.acct.uid !== H.att.acct.uid && G.att.p.size === H.att.p.size && G.att.p.tc === H.att.p.tc && G.att.p.cm === CM) {
      const hp = H.att.p, rt = (x) => (x.rt && x.rt[hp.size]) || [RATING.r, RATING.rd];
      ref = newRef({ code: hp.code, size: hp.size, tc: hp.tc, uid: [H.att.acct.uid, G.att.acct.uid], name: [H.att.acct.name, G.att.acct.name], rt: [rt(H.att.acct), rt(G.att.acct)], peer: [H.att.peer, G.att.peer], now });
      changed = true;
    }
  }
  if (!ref) return null;
  if (!ref.result) {
    // the turn is judged on a copy, kept only when judging it went through: an error (an engine that trapped) leaves
    // the state as it was, and the next message tries again
    const work = structuredClone(ref);
    changed = sides(work, list, now) || changed;
    changed = seats(work, list) || changed;
    const i = a.acct ? work.uid.indexOf(a.acct.uid) : -1, E = env.engine(work.size);
    if (i >= 0 && a.peer === work.peer[i]) changed = (await step(work, i, p, now, E)) || changed; // (from the player's seat alone)
    // a reveal that came before the referee held both seals was not taken then: the other player's is read again
    for (let j = 0; j < 2 && !work.result; j++) {
      if (j === i || !work.seal[0] || !work.seal[1] || work.rev[j]) continue;
      const c = list.find((x) => x.att.peer === work.peer[j] && validP(x.att.p) && x.att.p.rv && x.att.p.rv.k === work.k);
      if (c) { const q = c.att.p; changed = (await step(work, j, { v: 1, ms: '', code: q.code, role: q.role, ep: q.ep, rv: q.rv }, now, E)) || changed; }
    }
    changed = tick(work, now) || changed;
    ref = work;
  }
  if (changed) await settle(ref, env, now);
  return ref;
}

// ---------- the games in progress, for the site's list (Watch). A room tells the platform of its game (env.live):
// a casual game while the host has paired a guest, both are here and neither says the game is over; a rated game
// while its referee has no result. null: no game to watch here. force: say it even if nothing changed (a spectator
// came: a list entry left over from a room that died is cleared then). ----------
const RULES = ['D']; // the paper's rules: the only rules the site plays (its variants A and B are gone)
export function liveOf(conns, ref, code) {
  if (ref) return ref.result ? null : { code, size: ref.size, rule: 'D', cm: ref.cm || 0, tc: ref.tc, rated: 1, name: ref.name, rt: ref.rt };
  const at = (c, role) => !!c && !c.att.w && !!c.att.p && c.att.p.role === role && c.att.p.code === code;
  const H = conns.find((c) => at(c, 'host') && typeof c.att.p.pair === 'string' && RULES.indexOf(c.att.p.rule) >= 0 && POOLS.indexOf(c.att.p.size) >= 0);
  const G = H && conns.find((c) => c.att.peer === H.att.p.pair && at(c, 'guest'));
  if (!G) return null;
  const over = (p) => p.ov === 1 || p.rs === true || !!p.tl || !!p.tw; // ended, resigned, out of time
  if (over(H.att.p) || over(G.att.p)) return null;
  const size = H.att.p.size, rt = (c) => (c.att.acct ? (c.att.acct.rt && c.att.acct.rt[size]) || [RATING.r, RATING.rd] : null);
  return { code, size, rule: H.att.p.rule, cm: Number.isInteger(H.att.p.cm) ? H.att.p.cm : 0, tc: validClock(H.att.p.tc) ? H.att.p.tc : null, rated: 0, name: [H.att.name, G.att.name], rt: [rt(H), rt(G)] };
}
// (the list is another object of the platform: when it cannot be reached the room goes on, and tells it at the next event)
async function announce(list, ref, env, force) { if (env && env.code && env.live) { try { await env.live(liveOf(list, ref, env.code), !!force); } catch (e) { /* told again later */ } } }

// a new connection. Like handle, closed and alarmed it must not overlap them (the platform queues them). In the lobby
// only the newcomer is sent the list (it is in it only once it opens a game)
export async function opened(me, conns, env) {
  me.send(JSON.stringify({ t: 'hello', peer: me.att.peer, by: me.att.by }));
  const ref = env && env.code ? await env.ref.get() : null, list = conns();
  if (me.att.kind === 'lobby') { try { me.send(peersText(list, null)); } catch (e) { /* closing */ } return; }
  await announce(list, ref, env, !!me.att.w);
  broadcast(list, ref);
}
// a sign-in the platform looked up before the message's turn came (pre): SKIP, it did not look it up (too soon after
// the connection's last one, or the call failed): the message changes nothing
export const SKIP = { skip: 1 };
// a message from me. Calls of handle, closed and alarmed for one room must not overlap (the platform queues them).
// at: when the message came (the platform takes it as it queues the message, so that a queue held up by other events
// never makes a player's seal late; by default now). pre: the account of a sign-in message, looked up by the platform
// outside the queue (undefined: look it up here; env.preAuth: never here, the platform does it)
export async function handle(me, data, conns, env, at, pre) {
  const m = parse(me, data, at); if (!m) return;
  const a = me.att, now = at || Date.now(), was = a.kind === 'lobby' ? listed(a) : null;
  if (a.w) { me.save(a); return; } // a spectator says nothing
  if (m.t === 'a') { // signing in or out on this connection
    if (pre === SKIP || (pre === undefined && env.preAuth && typeof m.a === 'string')) { me.save(a); return; }
    const acct = pre !== undefined ? pre : typeof m.a === 'string' ? await env.accounts.session(m.a, now) : null;
    // a player of a rated game in progress keeps its account on this connection till the game ends: a connection
    // signed out could publish a seal the referee does not hold (referee.js), and a page could take it for the real one
    const ref = a.kind === 'game' && a.acct && env.code ? await env.ref.get() : null;
    if (ref && !ref.result && ref.uid.indexOf(a.acct.uid) >= 0 && !(acct && acct.uid === a.acct.uid)) { me.save(a); return; }
    a.acct = acct || undefined; if (acct) a.name = acct.name; me.save(a);
  } else if (m.t === 'p') { if (!setPresence(me, m, now)) return; }
  else if (m.t === 'n') { if (!a.acct) a.name = cleanName(m.n); me.save(a); }
  else { me.save(a); return; }
  if (a.kind === 'lobby') { if (listed(a) !== was) lobbyChanged(conns, env); return; }
  const ref = await referee(me, conns, env, now), list = conns();
  await announce(list, ref, env);
  broadcast(list, ref);
}
export async function closed(conns, env, at) {
  if (!(env && env.code)) { lobbyChanged(conns, env); return; }
  const list = conns(), now = at || Date.now(); let ref = null;
  if (env && env.code) { ref = await env.ref.get(); if (ref && !ref.result) { const a = sides(ref, list, now), b = seats(ref, list); if (tick(ref, now) || a || b) await settle(ref, env, now); } }
  await announce(list, ref, env);
  broadcast(list, ref);
}
// the alarm asked for by settle: the clock or an absence may have ended the game
export async function alarmed(conns, env, at) {
  const ref = await env.ref.get(), now = at || Date.now(); if (!ref) return;
  if (ref.result && ref.result.w !== null && !ref.change) { await settle(ref, env, now); const list = conns(); broadcast(list, ref); return; } // a rating that failed: again
  if (ref.result) { if (now - ref.result.at >= KEEP_MS) await env.ref.del(); else env.alarm(deadline(ref)); return; } // a finished game is forgotten after an hour
  if (tick(ref, now)) { await settle(ref, env, now); const list = conns(); await announce(list, ref, env); broadcast(list, ref); } else env.alarm(deadline(ref));
}
