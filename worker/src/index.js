// The SGo Worker: the static site (web/, through the ASSETS binding), the game
// server (/ws: one Durable Object per room, using the WebSocket Hibernation API so an idle room costs nothing), the
// accounts and ratings (/api: one Durable Object, Accounts, holding them all), and the Android app's link check
// (/.well-known/assetlinks.json, from the ASSETLINKS variable in wrangler.jsonc).
import { DurableObject } from 'cloudflare:workers';
import { ROOM_RE, cleanName, playerId, newAttachment, addrKey, admits, makesWay, opened, handle, closed, alarmed } from './room.js';
import { makeAccounts } from './accounts.js';
import SGOW from './engine_gen.js'; // made by tools/build.py, with engine.wasm
import engineWasm from './engine.wasm';

let ENGINE = null; // the rules engine, for the referee of rated games
const engine = (size) => (ENGINE || (ENGINE = SGOW.createSync(engineWasm))).SGO.make(size);
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const accountsOf = (env) => env.ACCOUNTS.get(env.ACCOUNTS.idFromName('main'));

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // one address for everyone (a browser keeps saved games and identity per address): the others forward to it
    if (env.CANONICAL && url.hostname !== env.CANONICAL && !/^(localhost|127\.0\.0\.1)$/.test(url.hostname)) {
      url.hostname = env.CANONICAL; url.port = ''; url.protocol = 'https:';
      return Response.redirect(url.toString(), 302); // 302 while it settles; browsers remember a 301 for good
    }
    if (url.pathname.startsWith('/api/')) { // accounts and ratings: JSON, from this site's own pages only
      const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
      if (req.method !== 'GET' && req.method !== 'POST') return json(405, { error: 'method' });
      const from = req.headers.get('Origin');
      if (req.method === 'POST' && from !== url.origin && !(from && LOCAL.test(from) && LOCAL.test(url.origin))) return json(403, { error: 'forbidden' });
      let body = null;
      if (req.method === 'POST') {
        if (+req.headers.get('Content-Length') > 8000) return json(413, { error: 'too long' }); // (said so: not read at all)
        const text = await textCapped(req, 8000); if (text === null) return json(413, { error: 'too long' }); try { body = JSON.parse(text || '{}'); } catch (e) { return json(400, { error: 'not JSON' }); } }
      const auth = req.headers.get('Authorization') || '';
      const r = await accountsOf(env).api({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, token: auth.startsWith('Bearer ') ? auth.slice(7) : null, origin: url.origin,
        ip: req.headers.get('CF-Connecting-IP') || '' }); // the visitor's address, for the limits per address
      return json(r.status, r.json);
    }
    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('a WebSocket endpoint', { status: 426 });
      const origin = req.headers.get('Origin');
      if (origin && origin !== url.origin && !LOCAL.test(origin)) return new Response('forbidden', { status: 403 });
      const room = url.searchParams.get('room') || '', secret = url.searchParams.get('s') || '';
      if (!ROOM_RE.test(room) || !/^[0-9a-f]{32}$/.test(secret)) return new Response('bad request', { status: 400 });
      const fwd = new URL(url.origin + '/room'); fwd.searchParams.set('room', room);
      if (url.searchParams.get('w') === '1') fwd.searchParams.set('w', '1'); // a spectator
      const inner = new Request(fwd, req);
      inner.headers.set('x-by', await playerId(secret));
      inner.headers.set('x-name', encodeURIComponent(cleanName(url.searchParams.get('n'))));
      inner.headers.set('x-addr', addrKey(req.headers.get('CF-Connecting-IP') || '')); // the visitor's address, for the room's limit per address
      return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(inner);
    }
    if (url.pathname === '/.well-known/assetlinks.json') {
      let links = []; try { links = JSON.parse(env.ASSETLINKS || '[]'); } catch (e) {}
      return new Response(JSON.stringify(links), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=300' } });
    }
    return env.ASSETS.fetch(req);
  },
};

// a request's body as text, read no further than cap bytes (null beyond: a body without a length is not read whole)
async function textCapped(req, cap) {
  if (!req.body) return '';
  const r = req.body.getReader(), parts = []; let n = 0;
  for (;;) {
    const { done, value } = await r.read(); if (done) break;
    n += value.byteLength; if (n > cap) { try { await r.cancel(); } catch (e) {} return null; }
    parts.push(value);
  }
  const all = new Uint8Array(n); let o = 0; for (const x of parts) { all.set(x, o); o += x.byteLength; }
  return new TextDecoder().decode(all);
}

function wrap(ws) {
  return { ws, att: ws.deserializeAttachment(), send: (t) => ws.send(t), save: (a) => ws.serializeAttachment(a) };
}

// the accounts: one object for the whole site (its storage is the accounts' store)
export class Accounts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const st = ctx.storage;
    this.acc = makeAccounts({ get: (k) => st.get(k), put: (k, v) => st.put(k, v), delete: (k) => st.delete(k), list: (prefix) => st.list({ prefix }) });
  }
  api(q) { return this.acc.api(q); }
  session(token, now) { return this.acc.session(token, now); }
  rate(q) { return this.acc.rate(q); }
  live(q) { return this.acc.live(q); }
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.queue = Promise.resolve(); // one event of the room at a time
    this.ref = undefined; // the referee's state of a rated game, as kept in storage (undefined: not read yet)
    this.liveSent = undefined; // what this room last told the list of games in progress (JSON), as kept in storage (undefined: not read yet)
  }
  conns(except) { return this.ctx.getWebSockets().filter((w) => w !== except).map(wrap).filter((c) => c.att && !c.att.x); } // (x: closed by the room to make way, room.js makesWay)
  run(f) {
    const p = this.queue.then(f, f);
    this.queue = p.then(() => {}, (e) => { if (e instanceof WebAssembly.RuntimeError) ENGINE = null; }); // an engine that trapped is not used again: the next game makes a new one
    return p;
  }
  // what the room logic needs of the platform (room.js); code: the game's code, null in the lobby
  platform(code) {
    const st = this.ctx.storage, acc = accountsOf(this.env);
    return { code, engine,
      accounts: { session: (t, now) => acc.session(t, now), rate: (q) => acc.rate(q) },
      ref: { get: async () => (this.ref !== undefined ? this.ref : (this.ref = (await st.get('ref')) || null)), put: async (r) => { this.ref = r; await st.put('ref', r); }, del: async () => { this.ref = null; await st.delete('ref'); } },
      alarm: (t) => { if (t) st.setAlarm(t); else st.deleteAlarm(); },
      // the list of games in progress (kept with the accounts): told only when it changes, or when asked to (force).
      // What was told is kept in storage: a room that slept would otherwise forget that its game is listed, and leave it there
      live: async (info, force) => {
        const s = JSON.stringify(info);
        if (this.liveSent === undefined) this.liveSent = (await st.get('live')) || 'null';
        if (!force && s === this.liveSent) return;
        await acc.live({ code, info }); // (first: what was told is noted only once it was told, so a call that failed is made again)
        this.liveSent = s; if (info) await st.put('live', s); else await st.delete('live');
      } };
  }
  async fetch(req) {
    const url = new URL(req.url), room = url.searchParams.get('room') || '';
    const by = req.headers.get('x-by') || '', name = decodeURIComponent(req.headers.get('x-name') || '');
    const att = newAttachment(room, by, name, url.searchParams.get('w') === '1', req.headers.get('x-addr') || '');
    if (att.kind === 'game') att.code = room.slice(4);
    const socks = this.ctx.getWebSockets(), atts = socks.map((w) => w.deserializeAttachment());
    if (!admits(atts, att)) { // full: in a game room a connection that is no player's makes way (room.js makesWay); else the newcomer is refused
      const j = att.code ? makesWay(atts, att, await this.platform(att.code).ref.get()) : -1;
      if (j < 0) return new Response('room full', { status: 429 });
      const old = socks[j]; atts[j].x = 1; old.serializeAttachment(atts[j]);
      try { old.close(1008, 'room full'); } catch (e) { /* already closing */ }
      await this.run(() => closed(() => this.conns(), this.platform(att.code)));
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(att);
    const me = wrap(server);
    await this.run(() => opened(me, () => this.conns(), this.platform(att.code || null)));
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, data) {
    if (typeof data !== 'string') return;
    // (the attachment is read when the message's turn comes: an earlier message of this connection may still be changing it)
    await this.run(() => { const me = wrap(ws); return me.att && !me.att.x ? handle(me, data, () => this.conns(), this.platform(me.att.code || null)) : undefined; });
  }
  async gone(ws) { const att = ws.deserializeAttachment(); await this.run(() => closed(() => this.conns(ws), this.platform((att && att.code) || null))); }
  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch (e) { /* already closed */ }
    await this.gone(ws);
  }
  async webSocketError(ws) {
    try { ws.close(1011, 'error'); } catch (e) { /* already closed */ }
    await this.gone(ws);
  }
  async alarm() { // the clock of a rated game, or an absence before its first turn
    await this.run(async () => { const ref = (await this.ctx.storage.get('ref')) || null; if (ref) await alarmed(() => this.conns(), this.platform(ref.code)); });
  }
}
