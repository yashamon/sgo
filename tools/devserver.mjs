// A local stand-in for the Cloudflare deployment, for tests: serves web/ and runs the same room logic
// (worker/src/room.js) behind /ws, over a minimal WebSocket server written here (Node has no server of its own).
//   node tools/devserver.mjs [port]      then open http://localhost:<port>/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ROOM_RE, cleanName, playerId, newAttachment, admits, makesWay, opened, handle, closed, alarmed } from '../worker/src/room.js';
import { makeAccounts } from '../worker/src/accounts.js';
import SGOW from '../worker/src/engine_gen.js'; // made by tools/build.py

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const PORT = +(process.argv[2] || 8787);
// (the server stops when its parent does: tests start it as a child)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.txt': 'text/plain' };
const rooms = new Map(); // room name -> Set of connections
const HERE = path.dirname(fileURLToPath(import.meta.url));
// accounts and ratings: kept in memory, gone when this server stops (the deployment keeps them in a Durable Object)
const data = new Map();
const accounts = makeAccounts({ get: async (k) => (data.has(k) ? structuredClone(data.get(k)) : undefined), put: async (k, v) => { data.set(k, structuredClone(v)); }, delete: async (k) => { data.delete(k); },
  list: async (prefix) => new Map([...data].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)])) });
const ENGINE = SGOW.createSync(fs.readFileSync(path.join(HERE, '..', 'worker', 'src', 'engine.wasm')));
// a game room's rated game: the referee's state, its alarm, and a queue so that the room's events do not overlap
const refs = new Map(), alarms = new Map(), queues = new Map(), lives = new Map(); // lives: what each room last told the list of games in progress
function run(room, f) { const p = (queues.get(room) || Promise.resolve()).then(f, f); queues.set(room, p.then(() => {}, () => {})); return p; }
function platform(room) {
  const code = room === 'lobby' ? null : room.slice(4), conns = () => [...(rooms.get(room) || [])];
  const env = { code, accounts, engine: (size) => ENGINE.SGO.make(size),
    ref: { get: async () => refs.get(room) || null, put: async (r) => { refs.set(room, r); }, del: async () => { refs.delete(room); } },
    alarm: (t) => { clearTimeout(alarms.get(room)); if (t) alarms.set(room, setTimeout(() => run(room, () => alarmed(conns, env)), Math.max(0, t - Date.now()))); },
    live: async (info, force) => { const s = JSON.stringify(info); if (!force && s === (lives.get(room) || 'null')) return; lives.set(room, s); await accounts.live({ code, info }); } };
  return env;
}
function readBody(req) { return new Promise((res) => { let s = ''; req.on('data', (d) => { s += d; if (s.length > 8000) req.destroy(); }); req.on('end', () => res(s)); req.on('error', () => res('')); }); }

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname); if (p === '/') p = '/index.html';
  if (p === '/.well-known/assetlinks.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('[]'); return; }
  if (p.startsWith('/api/')) {
    const origin = 'http://' + req.headers.host, auth = req.headers.authorization || '';
    const json = (status, o) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
    if (req.method === 'POST' && req.headers.origin !== origin) return json(403, { error: 'forbidden' });
    readBody(req).then(async (text) => {
      let body = null; if (req.method === 'POST') { try { body = JSON.parse(text || '{}'); } catch (e) { return json(400, { error: 'not JSON' }); } }
      const r = await accounts.api({ method: req.method, path: p, query: Object.fromEntries(url.searchParams), body, token: auth.startsWith('Bearer ') ? auth.slice(7) : null, origin });
      json(r.status, r.json);
    });
    return;
  }
  const f = path.join(ROOT, path.normalize(p));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

function frame(text, op = 1) {
  const b = Buffer.from(text), n = b.length;
  const h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const x = Buffer.alloc(10); x[0] = 0x80 | op; x[1] = 127; x.writeBigUInt64BE(BigInt(n), 2); return x; })();
  return Buffer.concat([h, b]);
}

server.on('upgrade', async (req, sock) => {
  const url = new URL(req.url, 'http://x');
  const room = url.searchParams.get('room') || '', secret = url.searchParams.get('s') || '';
  if (url.pathname !== '/ws' || !ROOM_RE.test(room) || !/^[0-9a-f]{32}$/.test(secret)) { sock.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
  const set = rooms.get(room) || new Set(); rooms.set(room, set);
  const att = newAttachment(room, await playerId(secret), cleanName(url.searchParams.get('n')), url.searchParams.get('w') === '1');
  if (att.kind === 'game') att.code = room.slice(4); // (as on the site: makesWay keeps the game's host)
  if (!admits([...set].map((c) => c.att), att)) { // full: in a game room a connection that is no player's makes way (room.js makesWay), as on the site
    const list = [...set], j = makesWay(list.map((c) => c.att), att, room === 'lobby' ? null : refs.get(room) || null);
    if (j < 0) { sock.end('HTTP/1.1 429 Too Many Requests\r\n\r\n'); return; }
    list[j].drop();
  }
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const me = { att, send: (t) => sock.write(frame(t)), save: (a) => { me.att = a; } };
  set.add(me);
  const conns = () => [...set];
  let buf = Buffer.alloc(0), gone = false;
  const bye = me.drop = () => { if (gone) return; gone = true; set.delete(me); if (!set.size) rooms.delete(room); run(room, () => closed(conns, platform(room))); try { sock.end(); } catch (e) {} };
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const op = buf[0] & 15; let n = buf[1] & 127, o = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); o = 10; }
      const masked = buf[1] & 128; if (buf.length < o + (masked ? 4 : 0) + n) return;
      const mask = masked ? buf.subarray(o, o + 4) : null; o += masked ? 4 : 0;
      const data = Buffer.from(buf.subarray(o, o + n)); if (mask) for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(o + n);
      if (op === 8) { try { sock.write(frame('', 8)); } catch (e) {} bye(); return; }
      if (op === 9) { sock.write(frame(data.toString(), 10)); continue; }
      if (op !== 1) continue;
      const text = data.toString();
      if (text === 'ping') { me.send('pong'); continue; }
      run(room, () => handle(me, text, conns, platform(room)));
    }
  });
  sock.on('close', bye); sock.on('error', bye);
  run(room, () => opened(me, conns, platform(room)));
});

server.listen(PORT, () => console.log('SGo dev server on http://localhost:' + PORT));
