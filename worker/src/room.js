// A presence room, independent of the platform: the Cloudflare Durable Object (index.js) and the local test server
// (tools/devserver.mjs) both drive it. A room holds connections; each has an attachment
//   { peer, by, name, p, kind, tok, ts, w }
// peer: this connection (random); by: the player (a hash of the browser's secret, made by the Worker); name: the
// display name; p: the presence object the page set (any JSON, the page validates it); kind: 'lobby' or 'game';
// tok, ts: the rate limit.  The page's protocol (src/standalone.js):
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

export const LIMITS = { lobby: 400, game: 8, watch: 60, msg: 2400, burst: 30, perSec: 8 }; // game: the players' connections of a room; watch: its spectators
export const ROOM_RE = /^(lobby|sgo-[0-9a-z]{6})$/;
export const STAMPED = ['ck', 'rv', 'pair', 'ep'];
import { newRef, step, tick, deadline, present, view, validClock, KEEP_MS, CM } from './referee.js';
import { RATING, POOLS } from './accounts.js';

export function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Player';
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
export function newAttachment(room, by, name, watch) {
  const att = { peer: randomPeer(), by, name: cleanName(name), p: null, kind: kindOf(room), tok: LIMITS.burst, ts: Date.now() };
  if (watch && att.kind === 'game') att.w = 1;
  return att;
}
// whether a room holding the connections with these attachments takes one more: the players and the spectators
// have their own limits, so that spectators never keep a player out
export function admits(atts, att) {
  const w = !!att.w; return atts.filter((a) => a && !!a.w === w).length < (w ? LIMITS.watch : LIMITS[att.kind]);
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
export function broadcast(conns, ref) {
  if (!conns.length) return;
  const m = { t: 'peers', now: Date.now(), list: listFor(conns, conns[0].att.kind) }; if (ref) m.ref = view(ref);
  const w = conns.filter((c) => c.att.w).length; if (w) m.w = w;
  const text = JSON.stringify(m);
  for (const c of conns) { try { c.send(text); } catch (e) { /* closing */ } }
}
// a message from me, within the rate limit: the parsed object, or null
function parse(me, data) {
  if (typeof data !== 'string' || data.length > LIMITS.msg) return null;
  const a = me.att, now = Date.now();
  a.tok = Math.min(LIMITS.burst, a.tok + ((now - a.ts) / 1000) * LIMITS.perSec); a.ts = now;
  if (a.tok < 1) { me.save(a); return null; }
  a.tok -= 1;
  let m; try { m = JSON.parse(data); } catch (e) { me.save(a); return null; }
  if (!m || typeof m !== 'object') { me.save(a); return null; }
  return m;
}
function setPresence(me, m, now) {
  const a = me.att, p = m.p === undefined ? null : m.p;
  if (p !== null && (typeof p !== 'object' || Array.isArray(p))) { me.save(a); return false; }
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
  // both pages say "rated" (rt): the host asked for it, and the guest joined it as such. A room holds one game (the
  // pages make a new code for every game), so there is at most one rated game per room
  if (!ref) {
    const fresh = (c, role) => c && c.att.acct && c.att.p && c.att.p.role === role && c.att.p.rt === 1 && c.att.p.code === env.code && c.att.p.ms === '';
    const H = list.find((c) => fresh(c, 'host') && typeof c.att.p.pair === 'string' && c.att.p.rule === 'D' && c.att.p.cm === CM && POOLS.indexOf(c.att.p.size) >= 0 && validClock(c.att.p.tc)); // (cm: the game's rules, the referee's: a page of older rules plays unrated)
    const G = H && list.find((c) => c.att.peer === H.att.p.pair);
    if (H && fresh(G, 'guest') && G.att.acct.uid !== H.att.acct.uid) {
      const hp = H.att.p, rt = (x) => (x.rt && x.rt[hp.size]) || [RATING.r, RATING.rd];
      ref = newRef({ code: hp.code, size: hp.size, tc: hp.tc, uid: [H.att.acct.uid, G.att.acct.uid], name: [H.att.acct.name, G.att.acct.name], rt: [rt(H.att.acct), rt(G.att.acct)], now });
      changed = true;
    }
  }
  if (!ref) return null;
  if (!ref.result) {
    // the turn is judged on a copy, kept only when judging it went through: an error (an engine that trapped) leaves
    // the state as it was, and the next message tries again
    const work = structuredClone(ref);
    changed = sides(work, list, now) || changed;
    const i = a.acct ? work.uid.indexOf(a.acct.uid) : -1, E = env.engine(work.size);
    if (i >= 0) changed = (await step(work, i, p, now, E)) || changed;
    // a reveal that came before the referee held both seals was not taken then: the other player's is read again
    for (let j = 0; j < 2 && !work.result; j++) {
      if (j === i || !work.seal[0] || !work.seal[1] || work.rev[j]) continue;
      const c = list.find((x) => !x.att.w && x.att.acct && x.att.acct.uid === work.uid[j] && x.att.p && x.att.p.rv && x.att.p.rv.k === work.k);
      if (c) { const q = c.att.p; changed = (await step(work, j, { code: q.code, role: q.role, ep: q.ep, rv: q.rv }, now, E)) || changed; }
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
  if (ref) return ref.result ? null : { code, size: ref.size, rule: 'D', tc: ref.tc, rated: 1, name: ref.name, rt: ref.rt };
  const at = (c, role) => !!c && !c.att.w && !!c.att.p && c.att.p.role === role && c.att.p.code === code;
  const H = conns.find((c) => at(c, 'host') && typeof c.att.p.pair === 'string' && RULES.indexOf(c.att.p.rule) >= 0 && POOLS.indexOf(c.att.p.size) >= 0);
  const G = H && conns.find((c) => c.att.peer === H.att.p.pair && at(c, 'guest'));
  if (!G) return null;
  const over = (p) => p.ov === 1 || p.rs === true || !!p.tl || !!p.tw; // ended, resigned, out of time
  if (over(H.att.p) || over(G.att.p)) return null;
  const size = H.att.p.size, rt = (c) => (c.att.acct ? (c.att.acct.rt && c.att.acct.rt[size]) || [RATING.r, RATING.rd] : null);
  return { code, size, rule: H.att.p.rule, tc: validClock(H.att.p.tc) ? H.att.p.tc : null, rated: 0, name: [H.att.name, G.att.name], rt: [rt(H), rt(G)] };
}
async function announce(list, ref, env, force) { if (env && env.code && env.live) await env.live(liveOf(list, ref, env.code), !!force); }

// a new connection. Like handle, closed and alarmed it must not overlap them (the platform queues them)
export async function opened(me, conns, env) {
  me.send(JSON.stringify({ t: 'hello', peer: me.att.peer, by: me.att.by }));
  const ref = env && env.code ? await env.ref.get() : null, list = conns();
  await announce(list, ref, env, !!me.att.w);
  broadcast(list, ref);
}
// a message from me. Calls of handle, closed and alarmed for one room must not overlap (the platform queues them)
export async function handle(me, data, conns, env) {
  const m = parse(me, data); if (!m) return;
  const a = me.att, now = Date.now();
  if (a.w) { me.save(a); return; } // a spectator says nothing
  if (m.t === 'a') { // signing in or out on this connection
    const acct = typeof m.a === 'string' ? await env.accounts.session(m.a, now) : null;
    // a player of a rated game in progress keeps its account on this connection till the game ends: a connection
    // signed out could publish a seal the referee does not hold (referee.js), and a page could take it for the real one
    const ref = a.kind === 'game' && a.acct && env.code ? await env.ref.get() : null;
    if (ref && !ref.result && ref.uid.indexOf(a.acct.uid) >= 0 && !(acct && acct.uid === a.acct.uid)) { me.save(a); return; }
    a.acct = acct || undefined; if (acct) a.name = acct.name; me.save(a);
  } else if (m.t === 'p') { if (!setPresence(me, m, now)) return; }
  else if (m.t === 'n') { if (!a.acct) a.name = cleanName(m.n); me.save(a); }
  else { me.save(a); return; }
  const ref = a.kind === 'game' ? await referee(me, conns, env, now) : null, list = conns();
  await announce(list, ref, env);
  broadcast(list, ref);
}
export async function closed(conns, env) {
  const list = conns(), now = Date.now(); let ref = null;
  if (env && env.code) { ref = await env.ref.get(); if (ref && !ref.result && (sides(ref, list, now) || tick(ref, now))) await settle(ref, env, now); }
  await announce(list, ref, env);
  broadcast(list, ref);
}
// the alarm asked for by settle: the clock or an absence may have ended the game
export async function alarmed(conns, env) {
  const ref = await env.ref.get(), now = Date.now(); if (!ref) return;
  if (ref.result && ref.result.w !== null && !ref.change) { await settle(ref, env, now); const list = conns(); broadcast(list, ref); return; } // a rating that failed: again
  if (ref.result) { if (now - ref.result.at >= KEEP_MS) await env.ref.del(); else env.alarm(deadline(ref)); return; } // a finished game is forgotten after an hour
  if (tick(ref, now)) { await settle(ref, env, now); const list = conns(); await announce(list, ref, env); broadcast(list, ref); } else env.alarm(deadline(ref));
}
