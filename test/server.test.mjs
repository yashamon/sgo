// The game server's own logic, without a browser:   node test/server.test.mjs
// Glicko-2 against Glickman's worked example; accounts with a passkey made here (an ECDSA key, as an authenticator
// holds); the referee of rated games, driven as the two pages drive it; a whole rated game through the room logic.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { glicko2, makeAccounts, b64u, RATING, LIVE, PER_IP, netOf } from '../worker/src/accounts.js';
import { newRef, step, tick, deadline, present, view, validP, TURN_CAP, LATE, REVEAL_GRACE, ABORT_MS, AWAY_MS, REVEAL_MS, KEEP_MS } from '../worker/src/referee.js';
import { newAttachment, admits, addrKey, makesWay, lobbyPresence, SKIP, opened, handle, closed, alarmed, liveOf, LIMITS, RATE_RETRY_MS } from '../worker/src/room.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// the build first (tools/build.py): the server's engine module and the service worker are its output, and a test of an
// older build would pass on code that changed since. --no-build skips it
if (!process.argv.includes('--no-build')) (await import('node:child_process')).execFileSync(process.env.PYTHON || 'python3', [path.join(HERE, '..', 'tools', 'build.py')], { stdio: ['ignore', 'ignore', 'inherit'] });
const SGOW = (await import('../worker/src/engine_gen.js')).default;
const ENG = SGOW.createSync(fs.readFileSync(path.join(HERE, '..', 'worker', 'src', 'engine.wasm'))), E = ENG.SGO;
let failed = 0, ran = 0;
const ok = (c, what) => { if (!c) throw new Error('expected: ' + what); };
async function test(name, f) { ran++; try { await f(); console.log('PASS  ' + name); } catch (e) { failed++; console.log('FAIL  ' + name + '\n      ' + (e.message || e)); } }
const memStore = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => { m.delete(k); },
  list: async (p) => new Map([...m].filter(([k]) => k.startsWith(p))) }; };

// ---------- a passkey, as an authenticator would make and use it ----------
const ORIGIN = 'https://sgo.example';
function passkey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), id = b64u(crypto.randomBytes(16));
  const authData = (flags = 5) => Buffer.concat([crypto.createHash('sha256').update('sgo.example').digest(), Buffer.from([flags, 0, 0, 0, 1])]);
  return { id,
    create: (challenge, origin = ORIGIN, flags) => ({ challenge, credId: id, spki: b64u(publicKey.export({ type: 'spki', format: 'der' })), alg: -7,
      clientData: b64u(Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin }))), authData: b64u(authData(flags)) }),
    get: (challenge, o = {}) => { const cd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: o.challenge || challenge, origin: o.origin || ORIGIN })), ad = authData(o.flags);
      const sig = crypto.sign('sha256', Buffer.concat([ad, crypto.createHash('sha256').update(cd).digest()]), { key: o.key || privateKey, dsaEncoding: 'der' });
      return { challenge, credId: id, clientData: b64u(cd), authData: b64u(ad), sig: b64u(sig) }; } };
}
const post = (acc, p, body, token) => acc.api({ method: 'POST', path: p, body, token, origin: ORIGIN, query: {} });
async function signUp(acc, name, key = passkey()) {
  const b = await post(acc, '/api/register/begin', { name }); ok(b.status === 200, 'begin ' + JSON.stringify(b.json));
  const f = await post(acc, '/api/register/finish', key.create(b.json.challenge)); ok(f.status === 200, 'finish ' + JSON.stringify(f.json));
  return { key, token: f.json.token, me: f.json.me };
}

await test('Glicko-2: Glickman\'s example (1500, 200, 0.06 against three opponents, tau 0.5)', async () => {
  const q = glicko2({ r: 1500, rd: 200, vol: 0.06 }, [{ r: 1400, rd: 30, s: 1 }, { r: 1550, rd: 100, s: 0 }, { r: 1700, rd: 300, s: 0 }], 0.5, 1);
  ok(Math.abs(q.r - 1464.06) < 0.01 && Math.abs(q.rd - 151.52) < 0.01 && Math.abs(q.vol - 0.05999) < 0.00001, 'r 1464.06, RD 151.52, vol 0.05999; got ' + JSON.stringify(q));
});

await test('accounts: sign up with a passkey, sign in, a second passkey, sign out, delete', async () => {
  const st = memStore(), acc = makeAccounts(st), a = await signUp(acc, 'Alice');
  ok(a.me.name === 'Alice' && a.me.passkeys === 1, 'the account');
  ok((await post(acc, '/api/register/begin', { name: 'alice' })).status === 409, 'the name is taken, whatever the case');
  ok((await post(acc, '/api/register/begin', { name: 'a b' })).status === 400, 'a bad name is refused');
  ok((await acc.api({ method: 'GET', path: '/api/me', token: a.token, query: {} })).json.me.uid === a.me.uid, 'the session');
  const lb = await post(acc, '/api/login/begin', {}), li = await post(acc, '/api/login/finish', a.key.get(lb.json.challenge));
  ok(li.status === 200 && li.json.me.name === 'Alice', 'sign in: ' + JSON.stringify(li.json));
  ok((await post(acc, '/api/login/finish', a.key.get(lb.json.challenge))).status === 400, 'a challenge works once');
  const bad = async (o, what) => { const c = await post(acc, '/api/login/begin', {}), r = await post(acc, '/api/login/finish', a.key.get(c.json.challenge, o)); ok(r.status >= 400, what + ' is refused'); };
  await bad({ key: crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey }, 'another key\'s signature');
  await bad({ origin: 'https://evil.example' }, 'another address');
  await bad({ challenge: 'x'.repeat(43) }, 'another challenge');
  await bad({ flags: 4 }, 'no user present');
  const k2 = passkey(), pb = await post(acc, '/api/passkey/begin', {}, a.token), pf = await post(acc, '/api/passkey/finish', k2.create(pb.json.challenge), a.token);
  ok(pf.status === 200 && pf.json.me.passkeys === 2, 'a second passkey');
  const l2 = await post(acc, '/api/login/begin', {}); ok((await post(acc, '/api/login/finish', k2.get(l2.json.challenge))).json.me.uid === a.me.uid, 'sign in with the second passkey');
  ok((await post(acc, '/api/logout', {}, a.token)).status === 200 && (await acc.session(a.token)) === null, 'signed out');
  ok((await post(acc, '/api/delete', {}, li.json.token)).status === 200, 'deleted');
  ok(![...st.m.keys()].some((k) => /^(u|n|c|s):/.test(k)), 'nothing of the account is left: ' + [...st.m.keys()].join(' '));
  ok((await post(acc, '/api/register/begin', { name: 'Alice' })).status === 200, 'the name is free again');
});

await test('accounts: a recovery key opens the account when the passkey is lost, once', async () => {
  const st = memStore(), acc = makeAccounts(st), a = await signUp(acc, 'Rae'), other = await signUp(acc, 'Sam');
  // eleven minutes after signing in, the session alone is not enough: the passkey must sign again
  const late = Date.now() + 11 * 60000, at = (p, body, token) => acc.api({ method: 'POST', path: p, body, token, origin: ORIGIN, query: {}, now: late });
  const stale = await at('/api/recovery/new', {}, a.token); ok(stale.status === 401 && stale.json.code === 'fresh', 'an old sign-in is asked for the passkey: ' + JSON.stringify(stale.json));
  for (const p of ['/api/passkey/begin', '/api/passkey/remove', '/api/recovery/remove', '/api/delete']) ok((await at(p, {}, a.token)).json.code === 'fresh', p + ' asks for it too');
  const fb = await at('/api/fresh/begin', {}, a.token); ok((await at('/api/fresh/finish', other.key.get(fb.json.challenge), a.token)).status === 401, 'another account\'s passkey does not confirm');
  const fb2 = await at('/api/fresh/begin', {}, a.token); ok((await at('/api/fresh/finish', a.key.get(fb2.json.challenge), a.token)).status === 200, 'my passkey confirms');
  const made = await at('/api/recovery/new', {}, a.token);
  ok(made.status === 200 && /^([0-9A-HJKMNP-TV-Z]{4}-){15}[0-9A-HJKMNP-TV-Z]{4}$/.test(made.json.key) && made.json.me.recovery === true, 'the key: ' + JSON.stringify(made.json));
  ok(![...st.m.values()].some((v) => JSON.stringify(v).includes(made.json.key)), 'the server does not keep the key itself');
  const key = made.json.key, typed = key.toLowerCase().replace(/-/g, ' ');
  ok((await post(acc, '/api/recover/begin', { key: 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA' })).status === 401 && (await post(acc, '/api/recover/begin', {})).status === 401, 'a wrong key, or none');
  const k2 = passkey(), rb = await post(acc, '/api/recover/begin', { key: typed }); ok(rb.status === 200 && rb.json.name === 'Rae', 'the key alone finds the account, as typed in any case and spacing: ' + JSON.stringify(rb.json).slice(0, 90));
  const rf = await post(acc, '/api/recover/finish', k2.create(rb.json.challenge)); ok(rf.status === 200 && rf.json.me.uid === a.me.uid && rf.json.me.passkeys === 1 && rf.json.key !== key, 'recovered, with a new passkey and a new key');
  ok((await acc.session(a.token)) === null, 'the old sessions are gone');
  const lb = await post(acc, '/api/login/begin', {}); ok((await post(acc, '/api/login/finish', a.key.get(lb.json.challenge))).status === 401, 'the old passkey opens nothing');
  const l2 = await post(acc, '/api/login/begin', {}); ok((await post(acc, '/api/login/finish', k2.get(l2.json.challenge))).status === 200, 'the new passkey signs in');
  ok((await post(acc, '/api/recover/begin', { key })).status === 401, 'the used key is spent');
  ok((await post(acc, '/api/recover/begin', { key: rf.json.key })).status === 200, 'the new key works');
  ok([...st.m.keys()].filter((k) => k.startsWith('r:')).length === 1, 'one key is on record, as a hash');
  ok((await post(acc, '/api/recovery/remove', {}, rf.json.token)).json.me.recovery === false && (await post(acc, '/api/recover/begin', { key: rf.json.key })).status === 401 && ![...st.m.keys()].some((k) => k.startsWith('r:')), 'a removed key opens nothing');
});

await test('accounts: the list of passkeys; one can be removed, with the sessions it opened; never the last', async () => {
  const st = memStore(), acc = makeAccounts(st), a = await signUp(acc, 'Lee'), k2 = passkey(), k3 = passkey();
  ok(a.me.keys.length === 1 && a.me.keys[0].here && a.me.keys[0].id === a.key.id && a.me.keys[0].created > 0 && !a.me.keys[0].sync, 'one passkey, the one of this sign-in: ' + JSON.stringify(a.me.keys));
  ok((await post(acc, '/api/passkey/remove', { target: a.key.id }, a.token)).status === 400, 'the only passkey stays');
  const pb = await post(acc, '/api/passkey/begin', {}, a.token), pf = await post(acc, '/api/passkey/finish', Object.assign(k2.create(pb.json.challenge, ORIGIN, 29), { label: ' Phone <b>or</b>  tablet ' }), a.token);
  ok(pf.json.me.keys.length === 2 && pf.json.me.keys[1].label === 'Phone bor/b tablet' && pf.json.me.keys[1].sync && !pf.json.me.keys[1].here, 'the second one, with a cleaned label and its backup flag: ' + JSON.stringify(pf.json.me.keys[1]));
  const lb = await post(acc, '/api/login/begin', {}), li = await post(acc, '/api/login/finish', k2.get(lb.json.challenge)), t2 = li.json.token;
  ok(li.json.me.keys[1].here && !li.json.me.keys[0].here && li.json.me.keys[1].used >= li.json.me.keys[1].created, 'signed in with the second: it is marked');
  ok((await post(acc, '/api/passkey/remove', { target: 'nope' }, t2)).status === 404, 'an unknown passkey');
  const rm = await post(acc, '/api/passkey/remove', { target: a.key.id }, t2); ok(rm.status === 200 && rm.json.me.keys.length === 1 && rm.json.out === false, 'the first passkey is removed');
  ok((await acc.session(a.token)) === null && (await acc.session(t2)) !== null, 'the sessions it opened are gone; mine stays');
  const l1 = await post(acc, '/api/login/begin', {}); ok((await post(acc, '/api/login/finish', a.key.get(l1.json.challenge))).status === 401, 'the removed passkey opens nothing');
  const p3 = await post(acc, '/api/passkey/begin', {}, t2); await post(acc, '/api/passkey/finish', k3.create(p3.json.challenge), t2);
  const own = await post(acc, '/api/passkey/remove', { target: k2.id }, t2); ok(own.status === 200 && own.json.out === true && (await acc.session(t2)) === null, 'removing the passkey of this sign-in signs out');
});

await test('accounts: a link code lets another browser make its own passkey, once, within ten minutes', async () => {
  const st = memStore(), acc = makeAccounts(st), a = await signUp(acc, 'Pia'), k2 = passkey(), k3 = passkey();
  const at = (p, body, token, now) => acc.api({ method: 'POST', path: p, body, token, origin: ORIGIN, query: {}, now });
  ok((await at('/api/link/new', {}, a.token, Date.now() + 11 * 60000)).json.code === 'fresh', 'an old sign-in is asked for the passkey first');
  const c1 = (await post(acc, '/api/link/new', {}, a.token)).json.code, c2 = (await post(acc, '/api/link/new', {}, a.token)).json.code;
  ok(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/.test(c2) && ![...st.m.values()].some((v) => JSON.stringify(v).includes(c2)), 'the code; the server keeps only its hash: ' + c2);
  ok((await post(acc, '/api/link/begin', { code: c1 })).status === 401, 'a newer code replaces the older');
  ok((await post(acc, '/api/link/begin', { code: 'AAAA-AAAA-AAAA-AAAA' })).status === 401, 'a wrong code');
  ok((await at('/api/link/begin', { code: c2 }, null, Date.now() + 11 * 60000)).status === 401, 'too old after ten minutes');
  const b = await post(acc, '/api/link/begin', { code: c2.toLowerCase().replace(/-/g, '') }); ok(b.status === 200 && b.json.name === 'Pia' && b.json.exclude.length === 1, 'the code as typed: ' + JSON.stringify(b.json).slice(0, 80));
  const f = await post(acc, '/api/link/finish', Object.assign(k2.create(b.json.challenge), { label: 'Windows, Chrome' }));
  ok(f.status === 200 && f.json.me.uid === a.me.uid && f.json.me.passkeys === 2 && f.json.me.keys[1].here && f.json.me.keys[1].label === 'Windows, Chrome', 'the other browser has its passkey and is signed in');
  ok((await acc.session(a.token)) !== null && (await acc.session(f.json.token)) !== null, 'both sessions hold');
  ok((await post(acc, '/api/link/begin', { code: c2 })).status === 401, 'the code is spent');
  const b3 = await post(acc, '/api/link/new', {}, a.token), s3 = await post(acc, '/api/link/begin', { code: b3.json.code }); await post(acc, '/api/link/finish', k3.create(s3.json.challenge));
  ok((await post(acc, '/api/link/finish', passkey().create(s3.json.challenge))).status === 400, 'a challenge of a code works once too');
  ok((await post(acc, '/api/delete', {}, a.token)).status === 200 && ![...st.m.keys()].some((k) => k.startsWith('l:')), 'no code is left behind');
});

await test('accounts: a recovery, or the removal of a passkey, voids a link code that waits to be used', async () => {
  const st = memStore(), acc = makeAccounts(st), a = await signUp(acc, 'Uma'), links = () => [...st.m.keys()].filter((k) => k.startsWith('l:')).length;
  const key = (await post(acc, '/api/recovery/new', {}, a.token)).json.key, code = (await post(acc, '/api/link/new', {}, a.token)).json.code;
  ok((await post(acc, '/api/link/begin', { code })).status === 200 && links() === 1, 'a link code, good for ten minutes');
  const k2 = passkey(), rb = await post(acc, '/api/recover/begin', { key }), rf = await post(acc, '/api/recover/finish', k2.create(rb.json.challenge)); ok(rf.status === 200, 'the account is recovered');
  ok((await post(acc, '/api/link/begin', { code })).status === 401 && links() === 0, 'the link code made before the recovery opens nothing');
  const k3 = passkey(), pb = await post(acc, '/api/passkey/begin', {}, rf.json.token); ok((await post(acc, '/api/passkey/finish', k3.create(pb.json.challenge), rf.json.token)).status === 200, 'a second passkey');
  const c2 = (await post(acc, '/api/link/new', {}, rf.json.token)).json.code; ok(links() === 1, 'another link code');
  ok((await post(acc, '/api/passkey/remove', { target: k3.id }, rf.json.token)).status === 200 && (await post(acc, '/api/link/begin', { code: c2 })).status === 401 && links() === 0, 'nor does one made before a passkey was removed');
});
await test('accounts: an address is limited in what it may ask for, and in the accounts it may make', async () => {
  const st = memStore(), acc = makeAccounts(st), t0 = 2e12, from = (ip, p, body, now) => acc.api({ method: 'POST', path: p, body, origin: ORIGIN, query: {}, ip, now });
  for (let i = 0; i < PER_IP.ask[0]; i++) ok((await from('1.2.3.4', '/api/login/begin', {}, t0 + i)).status === 200, 'request ' + i);
  ok((await from('1.2.3.4', '/api/login/begin', {}, t0 + 100)).status === 429 && (await from('1.2.3.4', '/api/recover/begin', { key: 'x' }, t0 + 100)).status === 429, 'one more is refused, whatever it asks for');
  ok((await from('5.6.7.8', '/api/login/begin', {}, t0 + 100)).status === 200 && (await from('', '/api/login/begin', {}, t0 + 100)).status === 200, 'another address is served; so is a request without an address (the test server)');
  ok((await from('1.2.3.4', '/api/login/begin', {}, t0 + PER_IP.ask[1])).status === 200, 'and the first address again, ' + PER_IP.ask[1] / 60000 + ' minutes later');
  ok(netOf('2001:db8:1:2:aaaa::1') === '2001:db8:1:2::/64' && netOf('2001:db8:1:2::ff') === '2001:db8:1:2::/64' && netOf('2001:0db8:0001:0002:0:0:0:1') === '2001:db8:1:2::/64' && netOf('1.2.3.4') === '1.2.3.4' && netOf('::1') === '0:0:0:0::/64',
    'an IPv6 address counts by its /64: ' + netOf('2001:db8:1:2:aaaa::1'));
  for (let i = 0; i < PER_IP.ask[0]; i++) await from('2001:db8:9:9::' + (i + 1).toString(16), '/api/login/begin', {}, t0 + 2 * PER_IP.ask[1] + i);
  ok((await from('2001:db8:9:9:ffff::77', '/api/login/begin', {}, t0 + 2 * PER_IP.ask[1] + 50)).status === 429, 'another address of the same /64 is over the limit too');
  const t1 = t0 + 2 * 3600000; let made = 0, last = null;
  for (let i = 0; i <= PER_IP.reg[0]; i++) { const b = await from('9.9.9.9', '/api/register/begin', { name: 'User' + i }, t1 + i); last = await from('9.9.9.9', '/api/register/finish', passkey().create(b.json.challenge), t1 + i); if (last.status === 200) made++; }
  ok(made === PER_IP.reg[0] && last.status === 429, PER_IP.reg[0] + ' accounts from one address in an hour, not one more: ' + made + ', ' + JSON.stringify(last.json));
  const b = await from('9.9.9.9', '/api/register/begin', { name: 'Later' }, t1 + PER_IP.reg[1]); ok((await from('9.9.9.9', '/api/register/finish', passkey().create(b.json.challenge), t1 + PER_IP.reg[1])).status === 200, 'an hour later: again');
  // the challenges nobody answered do not pile up
  ok([...st.m.keys()].filter((k) => k.startsWith('h:')).length <= 2, 'the unanswered challenges of two hours ago are gone: ' + [...st.m.keys()].filter((k) => k.startsWith('h:')).length);
});
await test('accounts: saved games are kept per account, checked, capped, and deleted with the account', async () => {
  const st = memStore(), acc = makeAccounts(st), a = await signUp(acc, 'Mia'), b = await signUp(acc, 'Ned');
  const get = async (t) => (await acc.api({ method: 'GET', path: '/api/games', token: t, query: {} })).json.games;
  const game = (id, o = {}) => Object.assign({ id, v: 1, rule: 'D', size: 9, opp: 'mc205', userColor: 1, moves: [40, 22, -1, 58], turns: 2, ended: false, reason: '', margin: 0, created: Date.now() - 5000, updated: Date.now() - 1000 }, o);
  ok((await acc.api({ method: 'GET', path: '/api/games', token: 'x'.repeat(30), query: {} })).status === 401, 'not without a session');
  ok((await post(acc, '/api/games/save', { game: game('game0001') }, a.token)).status === 200 && (await get(a.token)).length === 1, 'a game is kept');
  ok((await get(b.token)).length === 0, 'another account does not see it');
  await post(acc, '/api/games/save', { game: game('game0001', { moves: [40, 22, -1, 58, 3, 4], ended: true, reason: 'resign', tl: 2, oppName: '<b>x</b>', junk: 'y'.repeat(999), updated: Date.now() }) }, a.token);
  const g = (await get(a.token))[0]; ok((await get(a.token)).length === 1 && g.turns === 3 && g.ended && g.tl === 2 && g.oppName === 'bx/b' && !('junk' in g), 'the same game is replaced; only known fields are kept, cleaned: ' + JSON.stringify(g));
  for (const bad of [{ id: 'x' }, game('game0002', { moves: [1, 2, 3] }), game('game0002', { moves: [999, 1] }), game('game0002', { size: 8 }), game('game0002', { rule: 'Z' }), game('../etc')])
    ok((await post(acc, '/api/games/save', { game: bad }, a.token)).status === 400, 'refused: ' + JSON.stringify(bad).slice(0, 50));
  await post(acc, '/api/games/save', { game: game('game0003', { updated: Date.now() - 500 }) }, a.token);
  ok((await get(a.token)).map((x) => x.id).join() === 'game0001,game0003', 'the latest first');
  ok((await post(acc, '/api/games/delete', { id: 'game0003' }, b.token)).status === 200 && (await get(a.token)).length === 2, 'another account cannot delete it');
  ok((await post(acc, '/api/games/delete', { id: 'game0003' }, a.token)).status === 200 && (await get(a.token)).length === 1, 'its owner can');
  for (let i = 0; i < 502; i++) st.m.set('k:' + b.me.uid + ':old' + String(i).padStart(5, '0'), game('old' + String(i).padStart(5, '0'), { updated: 1000 + i }));
  const ub = st.m.get('u:' + b.me.uid); ub.gn = 502; st.m.set('u:' + b.me.uid, ub);
  await post(acc, '/api/games/save', { game: game('newest01') }, b.token);
  const keys = [...st.m.keys()].filter((k) => k.startsWith('k:' + b.me.uid + ':')); ok(keys.length === 500 && keys.includes('k:' + b.me.uid + ':newest01') && !keys.includes('k:' + b.me.uid + ':old00000'), 'at most 500: the oldest go (' + keys.length + ')');
  ok((await post(acc, '/api/delete', {}, b.token)).status === 200 && ![...st.m.keys()].some((k) => k.startsWith('k:' + b.me.uid + ':')), 'deleting the account deletes its games');
  ok((await get(a.token)).length === 1, 'and nobody else\'s');
});

await test('QR codes: the site\'s generator (checked once against an independent reader; here against its recorded output)', async () => {
  const Q = new Function(fs.readFileSync(path.join(HERE, '..', 'src', 'qr.js'), 'utf8') + '\nreturn SGOQR;')();
  const hash = (t) => { const m = Q.matrix(t); let s = ''; for (let r = 0; r < m.n; r++) for (let c = 0; c < m.n; c++) s += m.at(r, c) ? '1' : '0'; return m.n + ':' + crypto.createHash('sha256').update(s).digest('hex').slice(0, 12); };
  // these three decoded to their texts with OpenCV's QR reader (versions 1, 4 and 6) when the generator was written
  ok(hash('A') === '21:2092585037e9', 'a one-letter code: ' + hash('A'));
  ok(hash('https://redstonego.org/?link=ABCDEFGHJKMNPQRS') === '33:d96f03e49483', 'a link: ' + hash('https://redstonego.org/?link=ABCDEFGHJKMNPQRS'));
  ok(hash('u'.repeat(106)) === '41:ad2c21ab2357', 'the longest text: ' + hash('u'.repeat(106)));
  ok(Q.matrix('v'.repeat(107)) === null && Q.svg('v'.repeat(107)) === '', 'a longer text is refused');
  const m = Q.matrix('A'); ok([[0, 0], [0, 6], [6, 6], [3, 3], [0, 14], [14, 0]].every(([r, c]) => m.at(r, c)) && !m.at(1, 1) && !m.at(7, 7), 'the corner patterns are in place');
  ok(/^<svg [^>]*viewBox="0 0 41 41"/.test(Q.svg('https://redstonego.org/?link=ABCDEFGHJKMNPQRS')), 'the picture has four quiet modules on each side');
});

// ---------- the referee, driven as the pages drive it ----------
const digest = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32);
const enc = (m) => (m < 0 ? '--' : (m < 36 ? '0' : '') + m.toString(36));
function players(ref) { // the two pages: what each would publish
  const P = [0, 1].map((i) => ({ v: 1, role: i ? 'guest' : 'host', code: ref.code, ms: '', ck: null, rv: null, ep: 0, sc: null }));
  const seal = (i, m, salt = crypto.randomBytes(8).toString('hex')) => { const p = P[i], k = ref.k; p.ck = { k, h: digest('sgo|' + ref.code + '|' + k + '|' + p.role + '|' + enc(m) + '|' + salt + (p.ep ? '|e' + p.ep : '')) }; p.pending = { k, m: enc(m), s: salt }; };
  const reveal = (i) => { const p = P[i]; p.rv = p.pending; };
  return { P, seal, reveal,
    async turn(m0, m1, t, o = {}) { // a whole turn at time t (seals at t, or o.s0/o.s1)
      seal(0, m0); await step(ref, 0, P[0], o.s0 || t, E.make(ref.size)); seal(1, m1); await step(ref, 1, P[1], o.s1 || t, E.make(ref.size));
      reveal(0); await step(ref, 0, P[0], o.r || t, E.make(ref.size)); reveal(1); await step(ref, 1, P[1], o.r || t, E.make(ref.size));
      P.forEach((p) => { p.ck = null; });
    } };
}
const fresh = (o = {}) => newRef(Object.assign({ code: 'abc123', size: 5, tc: '3+5', uid: ['A', 'B'], name: ['Ann', 'Bob'], rt: [[1500, 500], [1500, 500]], now: 1000 }, o));

await test('referee: turns, the clock, a count both agree to', async () => {
  const ref = fresh(), pl = players(ref);
  await pl.turn(12, 7, 5000, { s0: 3000, s1: 5000, r: 6000 });
  ok(ref.k === 1 && ref.ms[0] === '0c' && ref.ms[1] === '07', 'turn 1 is played');
  ok(ref.bank[0] === 180000 - 2000 + 5000 && ref.bank[1] === 180000 - 4000 + 5000 && ref.t0 === 6000, 'the clocks: time used off, increment on, the next turn from the second reveal: ' + JSON.stringify(ref.bank));
  await pl.turn(6, 8, 9000);
  pl.P[0].sc = { k: 2, v: 0, d: '', ok: false }; await step(ref, 0, pl.P[0], 12000, E.make(5));
  ok(ref.k === 2 && ref.count && ref.count.by === 0 && !ref.passed && !ref.result, 'a player offers to end the game: the count opens');
  ok(deadline(ref) === null, 'no clock runs in a count');
  pl.P[0].sc = { k: 2, v: 0, d: '', ok: true }; await step(ref, 0, pl.P[0], 20000, E.make(5)); ok(!ref.result, 'one ok is not enough');
  pl.P[1].sc = { k: 2, v: 0, d: '07', ok: true }; await step(ref, 1, pl.P[1], 21000, E.make(5)); ok(!ref.result, 'different marks are not an agreement');
  pl.P[0].sc = { k: 2, v: 0, d: '07', ok: true }; await step(ref, 0, pl.P[0], 22000, E.make(5));
  ok(ref.result && ref.result.why === 'count' && ref.result.w === 0 && ref.result.margin === 1, 'agreed with the white stone at 7 dead: two black stones against one white: ' + JSON.stringify(ref.result));
  const two = fresh(), pt = players(two); // level 4: two pseudo passes in a row end the game, counted as it stands (rule 6.3)
  await pt.turn(12, 7, 5000); await pt.turn(6, 8, 9000); await pt.turn(-1, -1, 12000);
  ok(two.k === 3 && !two.count && !two.result, 'both passed once: play goes on');
  await pt.turn(-1, -1, 13000);
  ok(two.k === 4 && !two.count && two.result && two.result.why === 'rules' && two.result.margin === 0, 'both passed on two turns in a row: the game ends, counted as it stands, no count: ' + JSON.stringify(two.result));
  const old = fresh(); old.cm = 2; const po = players(old); // a game of level 2, from before: one double pass opens the count
  await po.turn(12, 7, 5000); await po.turn(-1, -1, 8000); ok(old.k === 2 && old.count && old.passed, 'level 2: one double pass opens the count');
});
await test('referee: checkmate ends a rated game, by the count (rule 6.4)', async () => {
  const ref = fresh(), pl = players(ref);
  ok(ref.cm === 10, 'a new rated game has the site\'s rules: checkmate, the decoherence of 5.1, the ending of 6.3, the simplified captures of rule 4, the ban on suicide of 1.5, the single stage, the new stone not blocking 4.1a, rule 4.2 for a red stone placed next to the group (the Ko defense, the capture at a conflict)');
  const black = [10, 11, 12, 13, 14, 5, 6, 7, 8, 9, 1]; let t = 2000; // Black builds three rows with two eyes, White passes
  for (const m of black) { ok(!ref.result, 'no end before turn ' + (ref.k + 1)); await pl.turn(m, -1, t += 2000); }
  ok(ref.result && ref.result.why === 'mate' && ref.result.w === 0 && ref.result.margin === 5 && ref.k === 11,
    'after turn 11 Black is alive with the eyes A1 and C1-E1, the two rows above open to White: Black 15, White 10: ' + JSON.stringify(ref.result));
  const old = fresh(); delete old.cm; const po = players(old);
  t = 2000; for (const m of black) await po.turn(m, -1, t += 2000);
  ok(!old.result && old.k === 11, 'a rated game from before checkmate goes on');
});
await test('referee: a count, then play resumes; seals carry the count\'s number', async () => {
  const ref = fresh(), pl = players(ref);
  await pl.turn(12, 7, 5000);
  pl.P[1].sc = { k: 1, v: 0, d: '', ok: false }; await step(ref, 1, pl.P[1], 9000, E.make(5)); ok(ref.count && ref.count.by === 1, 'White offers to end the game');
  const b1 = ref.bank[1]; pl.P[0].ep = 1; pl.P[0].sc = null; await step(ref, 0, pl.P[0], 30000, E.make(5));
  ok(ref.ep === 1 && !ref.count && ref.t0 === 30000 && ref.resumes.length === 0 && ref.bank[1] === b1, 'resumed by the other player: the clock restarts, and nobody pays for the count (a player sitting on an offer would run the offerer\'s clock out)');
  await step(ref, 1, pl.P[1], 30500, E.make(5)); ok(ref.ep === 1 && !ref.count, 'the other page still on the old count changes nothing');
  pl.P[1].ep = 1; pl.P[1].sc = null; await pl.turn(-1, -1, 33000);
  ok(ref.k === 2 && !ref.result && !ref.count, 'after the resumption one double pass is not enough');
  await pl.turn(6, 8, 34000);
  ok(ref.k === 3 && !ref.result, 'a turn after the resumption');
});
await test('referee: after a count that ended in play resuming, no count is offered any more (rule 6.3)', async () => {
  const ref = fresh(), pl = players(ref);
  await pl.turn(12, 7, 5000); pl.P[0].sc = { k: 1, v: 0, d: '', ok: false }; await step(ref, 0, pl.P[0], 7000, E.make(5)); ok(ref.count && ref.ep === 0, 'the first count');
  pl.P[0].ep = 1; pl.P[0].sc = null; await step(ref, 0, pl.P[0], 9000, E.make(5)); pl.P[1].ep = 1; pl.P[1].sc = null;
  ok(ref.ep === 1 && !ref.count, 'disputed: play resumes');
  pl.P[0].sc = { k: 1, v: 0, d: '', ok: false }; await step(ref, 0, pl.P[0], 9500, E.make(5)); ok(!ref.count, 'no count is offered any more');
  pl.P[0].sc = null; await pl.turn(6, -1, 10000); await pl.turn(-1, -1, 11000); ok(ref.k === 3 && !ref.result, 'one double pass: play goes on');
  await pl.turn(-1, -1, 12000);
  ok(ref.result && ref.result.why === 'rules' && !ref.count && ref.result.margin === 1 && ref.result.w === 0, 'two pseudo passes in a row: the game ends, counted as it stands (two black stones, one white): ' + JSON.stringify(ref.result));
});
await test('referee: a reveal held back after both seals runs its player\'s clock', async () => {
  let ref = fresh(), pl = players(ref); await pl.turn(12, 7, 5000); // the banks: 181000 each, the turn from 5000
  pl.seal(0, 6); await step(ref, 0, pl.P[0], 6000, E.make(5)); pl.seal(1, 8); await step(ref, 1, pl.P[1], 7000, E.make(5));
  pl.reveal(0); await step(ref, 0, pl.P[0], 7100, E.make(5)); pl.reveal(1); await step(ref, 1, pl.P[1], 37000, E.make(5));
  ok(ref.k === 2 && ref.bank[0] === 181000 - 1000 + 5000 && ref.bank[1] === 181000 - 2000 - (37000 - 7000 - REVEAL_GRACE) + 5000,
    'the host revealed at once and pays its seal only; the guest held its reveal 30 s and pays them, less the grace: ' + JSON.stringify(ref.bank));
  ref = fresh({ tc: '1+0' }); pl = players(ref); await pl.turn(12, 7, 5000); // the banks: 56000
  pl.seal(0, 6); await step(ref, 0, pl.P[0], 6000, E.make(5)); pl.seal(1, 8); await step(ref, 1, pl.P[1], 7000, E.make(5)); pl.reveal(0); await step(ref, 0, pl.P[0], 7100, E.make(5));
  const dl = 7000 + REVEAL_GRACE + 56000 + LATE - 2000 + 20;
  ok(deadline(ref) === dl, 'the alarm: the guest\'s time runs out while it holds its reveal: ' + deadline(ref) + ' (not the two minutes)');
  ok(!tick(ref, dl - 21) && !ref.result, 'not before');
  ok(tick(ref, dl) && ref.result.why === 'time' && ref.result.w === 0, 'the player who held its reveal past its time loses on time: ' + JSON.stringify(ref.result));
});
await test('referee: breaking the protocol loses', async () => {
  let ref = fresh(), pl = players(ref); await pl.turn(12, 7, 5000);
  pl.seal(0, 6); await step(ref, 0, pl.P[0], 6000, E.make(5)); pl.seal(1, 8); await step(ref, 1, pl.P[1], 6000, E.make(5));
  pl.P[0].rv = { k: 1, m: '0b', s: pl.P[0].pending.s }; await step(ref, 0, pl.P[0], 7000, E.make(5));
  ok(ref.result && ref.result.why === 'illegal' && ref.result.w === 1, 'a reveal that does not match its seal');
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000); await pl.turn(6, 12, 8000);
  ok(ref.result && ref.result.why === 'illegal' && ref.result.w === 0, 'an occupied point');
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000);
  pl.seal(1, 3); await step(ref, 1, pl.P[1], 6000, E.make(5)); pl.seal(1, 4); await step(ref, 1, pl.P[1], 6500, E.make(5));
  ok(ref.result && ref.result.why === 'illegal' && ref.result.w === 0, 'a changed seal');
  ref = fresh(); pl = players(ref); await pl.turn(1, -1, 5000); await pl.turn(5, -1, 8000); await pl.turn(-1, 0, 11000); // (A1: next to Black's B1 and A2 only)
  ok(ref.result && ref.result.why === 'illegal' && ref.result.w === 0 && ref.k === 2, 'a suicide (1.5: White at A1 would trap nothing and have no liberty)');
  ref = fresh(); ref.cm = 4; pl = players(ref); await pl.turn(1, -1, 5000); await pl.turn(5, -1, 8000); await pl.turn(-1, 0, 11000);
  ok(!ref.result && ref.k === 3, 'a game of level 4, from before the ban: the suicide is played');
});
await test('referee: resignation, time, and nothing rated before the first turn', async () => {
  let ref = fresh(), pl = players(ref);
  pl.P[0].rs = true; await step(ref, 0, pl.P[0], 2000, E.make(5)); ok(ref.result.why === 'abort' && ref.result.w === null, 'a resignation before the first turn aborts');
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000);
  pl.P[1].rs = true; await step(ref, 1, pl.P[1], 6000, E.make(5)); ok(ref.result.why === 'resign' && ref.result.w === 0, 'a resignation');
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000);
  const dl = deadline(ref); ok(ref.bank[0] === 181000 && dl === 5000 + 181000 + LATE + 20, 'the alarm is set for the end of the time: ' + dl);
  ok(!tick(ref, dl - 100) && !ref.result, 'not before');
  pl.seal(0, 6); await step(ref, 0, pl.P[0], 10000, E.make(5));
  ok(tick(ref, dl) && ref.result.why === 'time' && ref.result.w === 0, 'the player who did not seal in time loses');
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000);
  pl.seal(1, 6); await step(ref, 1, pl.P[1], 5000 + 181000 + LATE + 1, E.make(5)); ok(ref.result && ref.result.why === 'time' && ref.result.w === 1, 'a late seal loses (both late: the host, on equal time)');
  ref = fresh(); tick(ref, 1000 + 180000 + LATE + 1); ok(ref.result.why === 'abort', 'out of time before the first turn: aborted');
  ref = fresh(); present(ref, 1, false, 4000); ok(deadline(ref) === 4000 + ABORT_MS && !tick(ref, 4000 + ABORT_MS - 1), 'away before the first turn: an alarm');
  ok(tick(ref, 4000 + ABORT_MS) && ref.result.why === 'abort', 'away for too long before the first turn: aborted');
  ref = fresh(); present(ref, 1, false, 4000); present(ref, 1, true, 9000); ok(!tick(ref, 4000 + ABORT_MS), 'back in time: the game goes on');
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000); pl.P[0].sc = { k: 1, v: 0, d: '', ok: false }; await step(ref, 0, pl.P[0], 8000, E.make(5)); ok(ref.count && deadline(ref) === null, 'a count: no clock');
  present(ref, 0, false, 10000); ok(deadline(ref) === 10000 + AWAY_MS && !tick(ref, 10000 + AWAY_MS - 1), 'away from a count: an alarm');
  ok(tick(ref, 10000 + AWAY_MS) && ref.result.why === 'time' && ref.result.w === 1, 'away from a count for too long: lost');
  ok(deadline(ref) === ref.result.at + KEEP_MS, 'a finished game is kept for an hour');
});
await test('referee: a sealed turn is not taken back: no count for a player whose move is sealed; a move held back loses', async () => {
  const sealed = async () => { const ref = fresh(), pl = players(ref); await pl.turn(12, 7, 5000);
    pl.seal(0, 6); await step(ref, 0, pl.P[0], 6000, E.make(5)); pl.seal(1, 8); await step(ref, 1, pl.P[1], 7000, E.make(5)); return [ref, pl]; };
  let [ref, pl] = await sealed();
  pl.reveal(0); await step(ref, 0, pl.P[0], 7100, E.make(5)); ok(ref.rev[0] && !ref.rev[1], 'the host revealed its move');
  // the guest has seen it. Instead of revealing its own it asks for a count, then says a count ended and play resumed
  pl.P[1].sc = { k: 1, v: 0, d: '', ok: false }; await step(ref, 1, pl.P[1], 7200, E.make(5));
  ok(!ref.count && ref.seal[1] && ref.rev[0], 'no count opens for a player whose move is sealed');
  pl.P[1].sc = null; pl.P[1].ep = 1; await step(ref, 1, pl.P[1], 7300, E.make(5)); ok(ref.ep === 0 && ref.seal[1] && ref.k === 1, 'and there is no resumption without a count');
  ok(deadline(ref) === 7000 + REVEAL_MS && !tick(ref, 7000 + REVEAL_MS - 1) && !ref.result, 'the alarm: the time to reveal, from the second seal: ' + deadline(ref));
  ok(tick(ref, 7000 + REVEAL_MS) && ref.result.why === 'time' && ref.result.w === 0, 'the player who held its move back loses on time: ' + JSON.stringify(ref.result));
  [ref, pl] = await sealed();
  pl.reveal(0); await step(ref, 0, pl.P[0], 7100, E.make(5)); pl.reveal(1); await step(ref, 1, pl.P[1], 7000 + REVEAL_MS - 1, E.make(5)); ok(ref.k === 2 && !ref.result, 'a reveal within the time plays the turn');
  [ref, pl] = await sealed();
  ok(tick(ref, 7000 + REVEAL_MS) && ref.result.w === null, 'neither revealed: nothing is rated');
  [ref, pl] = await sealed(); present(ref, 1, false, 7050);
  ok(tick(ref, 7000 + REVEAL_MS) && ref.result.why === 'time' && ref.result.w === 1, 'neither revealed and one had left: the one who was there held its move back, and loses: ' + JSON.stringify(ref.result));
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000); pl.seal(0, 6); await step(ref, 0, pl.P[0], 6000, E.make(5));
  pl.P[1].sc = { k: 1, v: 0, d: '', ok: false }; await step(ref, 1, pl.P[1], 6500, E.make(5)); ok(ref.count && !ref.seal[0], 'a player who has not sealed may ask for a count: the other seal is void');
});
await test('referee: "I ran out of time" is believed in a count too; of two players out of time the one whose time ended first loses', async () => {
  let ref = fresh(), pl = players(ref);
  await pl.turn(12, 7, 5000);
  pl.P[1].sc = { k: 1, v: 0, d: '', ok: false }; await step(ref, 1, pl.P[1], 6000, E.make(5)); ok(ref.count, 'a count');
  pl.P[1].tl = { k: 1 }; await step(ref, 1, pl.P[1], 6500, E.make(5));
  ok(ref.result && ref.result.why === 'time' && ref.result.w === 0, 'the guest says its time ran out, during the count: it loses, as the host\'s page takes it: ' + JSON.stringify(ref.result));
  ok(!(await step(fresh(), 0, { role: 'host', code: 'abc123', rs: true }, 2000, E.make(5))) && !(await step(fresh(), 0, { v: 2, role: 'host', code: 'abc123', ms: '', rs: true }, 2000, E.make(5))), 'a presence the other page would not take is not stepped');
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000); ref.bank = [100000, 90000]; // turn 2 starts at 5000
  pl.seal(0, 6); await step(ref, 0, pl.P[0], 85000, E.make(5)); pl.seal(1, 8); await step(ref, 1, pl.P[1], 15000 + 0, E.make(5));
  ok(ref.seal[0].t === 85000 && ref.seal[1].t === 15000 && !ref.result, 'the host sealed after 80 s, the guest after 10 s; neither reveals');
  ok(tick(ref, 300000) && ref.result.why === 'time' && ref.result.w === 1, 'an alarm long after both ran out: the host\'s time ended first (20 s left after the seals, the guest 80 s), though its bank was the larger: ' + JSON.stringify(ref.result));
});
await test('referee: a rated game stored with the level it began at (a deployment came in between) goes on at that level', async () => {
  const q = (c) => (c === 'pass' ? -1 : (+c.slice(1) - 1) * 5 + 'ABCDE'.indexOf(c[0]));
  const turns = '1 C4 C2\n2 A4 pass\n3 E2 E3\n4 C3 C5\n5 A2 B4\n6 B5 D3\n7 C1 D4\n8 A3 B1\n9 B3 B3'.split('\n').map((l) => l.split(' ').slice(1).map(q));
  const at = async (cm) => { const ref = fresh(); ref.cm = cm; const pl = players(ref); let t = 2000; for (const [b, w] of turns) await pl.turn(b, w, t += 2000); ok(!ref.result && ref.k === 9, 'level ' + cm + ': nine turns: ' + JSON.stringify(ref.result)); await pl.turn(q('C3'), -1, t += 2000); return ref; };
  const r9 = await at(9), r10 = await at(10);
  ok(r9.result && r9.result.why === 'illegal' && r9.result.w === 1, 'level 9: C3 still holds Black\'s stone (a standoff): Black\'s move there is illegal: ' + JSON.stringify(r9.result));
  ok(!r10.result && r10.k === 10, 'level 10: C3 was emptied by the capture at a conflict, and Black plays there');
});
await test('referee: a count is charged to nobody, even when its offerer resumes; the view says which seals it holds; an absence outside a count sets no alarm', async () => {
  let ref = fresh(), pl = players(ref);
  await pl.turn(12, 7, 5000); const b = ref.bank.slice(); // turn 2 starts at 5000
  pl.P[1].sc = { k: 1, v: 0, d: '', ok: false }; await step(ref, 1, pl.P[1], 6000, E.make(5)); ok(ref.count && ref.count.by === 1, 'the guest offered a count at 6000');
  pl.P[1].sc = null; pl.P[1].ep = 1; await step(ref, 1, pl.P[1], 66000, E.make(5));
  ok(ref.ep === 1 && ref.bank[1] === b[1] - 1000 && ref.bank[0] === b[0] - 1000, 'resumed by the offerer a minute later: both pay only their second before the offer (a count charged to its offerer let the other player sit on it): ' + JSON.stringify([b, ref.bank]));
  ref = fresh(); ref.cm = 2; pl = players(ref); await pl.turn(12, 7, 5000); await pl.turn(-1, -1, 8000); // (a game of level 2: one double pass opens the count)
  const b2 = ref.bank.slice(); pl.P[1].sc = { k: 2, v: 0, d: '', ok: false }; await step(ref, 1, pl.P[1], 9000, E.make(5)); pl.P[1].sc = null; pl.P[1].ep = 1; await step(ref, 1, pl.P[1], 99000, E.make(5));
  ok(ref.ep === 1 && ref.bank[0] === b2[0] && ref.bank[1] === b2[1], 'a count after a double pass (level 2) is no one\'s: no charge');
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000);
  ok(JSON.stringify(view(ref).sealed) === '[false,false]', 'no seal held'); pl.seal(0, 6); await step(ref, 0, pl.P[0], 6000, E.make(5));
  ok(JSON.stringify(view(ref).sealed) === '[true,false]', 'the host\'s seal held'); pl.seal(1, 8); await step(ref, 1, pl.P[1], 6500, E.make(5)); ok(JSON.stringify(view(ref).sealed) === '[true,true]', 'both: the pages reveal now');
  ref = fresh(); pl = players(ref); await pl.turn(12, 7, 5000); present(ref, 1, false, 6000);
  const dl = deadline(ref); ok(dl === 5000 + ref.bank[0] + LATE + 20 || dl === 5000 + Math.min(ref.bank[0], ref.bank[1]) + LATE + 20, 'the guest away outside a count: the alarm is the clock\'s, not the absence\'s (which tick does not act on): ' + dl);
});

// ---------- a rated game through the room logic: two connections, as the platform holds them ----------
await test('room: a rated game from pairing to the new ratings; a casual game has no referee', async () => {
  const st = memStore(), acc = makeAccounts(st), A = await signUp(acc, 'Ann'), B = await signUp(acc, 'Bob');
  const set = [], sent = [], conn = (room) => { const c = { att: newAttachment(room, 'x', 'n'), send: (t) => sent.push([c, JSON.parse(t)]), save: (a) => { c.att = a; } }; set.push(c); return c; };
  let ref = null, alarm = null;
  const env = { code: 'abc123', accounts: acc, engine: (n) => E.make(n), ref: { get: async () => ref, put: async (r) => { ref = r; }, del: async () => { ref = null; } }, alarm: (t) => { alarm = t; } };
  const h = conn('sgo-abc123'), g = conn('sgo-abc123'), say = (c, m) => handle(c, JSON.stringify(m), () => set, env);
  await say(h, { t: 'a', a: A.token }); await say(g, { t: 'a', a: B.token });
  ok(h.att.acct.name === 'Ann' && h.att.name === 'Ann' && g.att.acct.uid === B.me.uid, 'the connections carry the accounts');
  const P = [{ v: 1, role: 'host', code: 'abc123', ms: '', ck: null, rv: null, ep: 0, sc: null, rule: 'D', cm: 10, size: 5, tc: '3+5', pair: null }, { v: 1, role: 'guest', code: 'abc123', ms: '', ck: null, rv: null, ep: 0, sc: null }];
  await say(g, { t: 'p', p: P[1] }); await say(h, { t: 'p', p: Object.assign(P[0], { pair: g.att.peer }) });
  ok(ref === null, 'not rated unless the host says so');
  await say(h, { t: 'p', p: Object.assign(P[0], { rt: 1 }) });
  ok(ref === null, 'nor unless the guest joined it as rated');
  await say(g, { t: 'p', p: Object.assign(P[1], { rt: 1 }) });
  ok(ref === null, 'nor unless the guest names the board, the clock and the rules it joined');
  await say(g, { t: 'p', p: Object.assign(P[1], { cm: 10, size: 5, tc: '1+0' }) });
  ok(ref === null, 'nor when they are not the host\'s now (a host that changed the clock after the guest joined)');
  await say(g, { t: 'p', p: Object.assign(P[1], { tc: '3+5' }) });
  ok(ref && ref.uid[0] === A.me.uid && ref.uid[1] === B.me.uid && alarm > 0, 'the referee takes the game');
  ok(ref.peer[0] === h.att.peer && ref.peer[1] === g.att.peer && sent[sent.length - 1][1].ref.peer[1] === g.att.peer, 'the seats: each player is read from the connection that paired, and the pages are told which');
  ok(sent[sent.length - 1][1].ref && sent[sent.length - 1][1].ref.name[1] === 'Bob', 'the pages are told');
  const pl = players(ref); pl.P[0] = Object.assign(P[0], {}); pl.P[1] = P[1];
  const mv = async (i, f) => { f(); await say(i ? g : h, { t: 'p', p: pl.P[i] }); };
  await mv(0, () => pl.seal(0, 12)); await mv(1, () => pl.seal(1, 7)); await mv(0, () => pl.reveal(0)); await mv(1, () => pl.reveal(1));
  ok(ref.k === 1, 'a turn through the room');
  // the referee hears a player as the other page does: from its seat alone, and only a presence a page would take
  const g2 = conn('sgo-abc123'); await say(g2, { t: 'a', a: B.token });
  await say(g2, { t: 'p', p: { v: 1, role: 'guest', code: 'abc123', ms: '', ep: 0, t0: -5, rs: true } });
  ok(!ref.result && ref.peer[1] === g.att.peer, 'another connection of the guest\'s account, whose page joined earlier: not the seat, not heard');
  await say(g, { t: 'p', p: Object.assign({}, pl.P[1], { v: 2, rs: true }) });
  ok(!ref.result && ref.peer[1] === g2.att.peer, 'a presence the other page would not take (v 2) is not taken here: that connection holds no seat');
  await say(g, { t: 'p', p: pl.P[1] }); ok(ref.peer[1] === g.att.peer, 'the seat is back with the page that joined last');
  set.splice(set.indexOf(g2), 1); await closed(() => set, env); ok(ref.peer[1] === g.att.peer && !ref.result, 'that connection gone');
  await mv(1, () => { pl.P[1].rs = true; });
  ok(ref.result.why === 'resign' && ref.result.w === 0 && ref.change && ref.change[0].after.r > 1500 && ref.change[1].after.r < 1500, 'Bob resigned: ' + JSON.stringify(ref.change));
  const me = (await acc.api({ method: 'GET', path: '/api/me', token: A.token, query: {} })).json.me;
  ok(me.ratings['5'].n === 1 && me.ratings['5'].w === 1 && me.ratings['5'].prov === true && me.ratings['5'].r === ref.change[0].after.r, 'the account holds the new rating: ' + JSON.stringify(me.ratings));
  ok(alarm === ref.result.at + KEEP_MS, 'the alarm left is the one that forgets the game');
  const before = JSON.stringify(ref); await mv(0, () => { pl.P[0].rs = true; }); ok(JSON.stringify(ref) === before, 'a finished game does not change');
  ok((await acc.rate({ id: ref.code + '-' + ref.start, size: 5, a: A.me.uid, b: B.me.uid, score: 0 }))[0].after.r === ref.change[0].after.r, 'a game is rated once');
  // an account cannot be put on by a page: acct in a presence object is just data
  const x = conn('sgo-abc123'); await say(x, { t: 'p', p: { v: 1, role: 'host', code: 'abc123', ms: '', acct: { uid: A.me.uid } } }); ok(!x.att.acct, 'only the server sets acct');
  set.splice(set.indexOf(g), 1); await closed(() => set, env);
});
await test('room: a player of a rated game keeps its account on its connection; a page of older rules plays unrated; a rating that fails is kept and tried again; an earlier reveal is read again', async () => {
  const st = memStore(), acc = makeAccounts(st), A = await signUp(acc, 'Ann'), B = await signUp(acc, 'Bob');
  const set = [], conn = (room) => { const c = { att: newAttachment(room, 'x', 'n'), send: () => {}, save: (a) => { c.att = a; } }; set.push(c); return c; };
  let ref = null, alarm = null, fail = 0; const rate = (q) => (fail > 0 ? (fail--, Promise.reject(new Error('the accounts are away'))) : acc.rate(q));
  const env = { code: 'abc123', accounts: { session: (t, n) => acc.session(t, n), rate }, engine: (n) => E.make(n), ref: { get: async () => ref, put: async (r) => { ref = structuredClone(r); }, del: async () => { ref = null; } }, alarm: (t) => { alarm = t; } };
  const h = conn('sgo-abc123'), g = conn('sgo-abc123'), say = (c, m) => handle(c, JSON.stringify(m), () => set, env);
  await say(h, { t: 'a', a: A.token }); await say(g, { t: 'a', a: B.token });
  const P = [{ v: 1, role: 'host', code: 'abc123', ms: '', ck: null, rv: null, ep: 0, sc: null, rule: 'D', cm: 2, size: 5, tc: '3+5', pair: null, rt: 1 }, { v: 1, role: 'guest', code: 'abc123', ms: '', ck: null, rv: null, ep: 0, sc: null, rt: 1, cm: 10, size: 5, tc: '3+5' }];
  await say(g, { t: 'p', p: P[1] }); await say(h, { t: 'p', p: Object.assign(P[0], { pair: g.att.peer }) });
  ok(ref === null, 'a host page of older rules (cm 2): no referee, the game is not rated');
  await say(h, { t: 'p', p: Object.assign(P[0], { cm: 3 }) }); ok(ref === null, 'nor of level 3, before the simplified captures');
  await say(h, { t: 'p', p: Object.assign(P[0], { cm: 4 }) }); ok(ref === null, 'nor of level 4, before the ban on suicide');
  await say(h, { t: 'p', p: Object.assign(P[0], { cm: 5 }) }); ok(ref === null, 'nor of level 5, before the single stage');
  await say(h, { t: 'p', p: Object.assign(P[0], { cm: 7 }) }); ok(ref === null, 'nor of level 7, before the new stone stopped blocking 4.1');
  await say(h, { t: 'p', p: Object.assign(P[0], { cm: 9 }) }); ok(ref === null, 'nor of level 9, before the capture at a conflict (a page of the build before a deployment)');
  await say(h, { t: 'p', p: Object.assign(P[0], { cm: 10 }) }); ok(ref && ref.cm === 10, 'the game\'s rules: the referee takes it');
  await say(g, { t: 'a', a: null }); ok(g.att.acct && g.att.acct.uid === B.me.uid, 'the guest cannot sign out its connection while the game is on');
  const pl = players(ref); pl.P[0] = P[0]; pl.P[1] = P[1];
  const mv = async (i, f) => { f(); await say(i ? g : h, { t: 'p', p: pl.P[i] }); };
  await mv(0, () => pl.seal(0, 12)); await mv(0, () => pl.reveal(0)); // the host reveals before the guest has sealed (a page from before)
  ok(ref.seal[0] && !ref.rev[0], 'a reveal before both seals is not taken');
  await mv(1, () => pl.seal(1, 7)); ok(ref.rev[0], 'the second seal: the host\'s reveal is read again');
  await mv(1, () => pl.reveal(1)); ok(ref.k === 1, 'the turn is played');
  fail = 1; await mv(1, () => { pl.P[1].rs = true; });
  ok(ref.result && ref.result.why === 'resign' && !ref.change && alarm === ref.result.at + RATE_RETRY_MS, 'the rating failed: the result is kept, and the alarm comes back for the rating: ' + alarm);
  await alarmed(() => set, env); ok(ref.change && ref.change[0].after.r > 1500, 'the alarm rated the game');
  await say(g, { t: 'a', a: null }); ok(!g.att.acct, 'the game over: the connection may sign out');
});

// ---------- spectators, and the list of games in progress ----------
await test('room: a spectator hears the room and says nothing; players and spectators have their own limits', async () => {
  const set = [], sent = [], conn = (watch) => { const c = { att: newAttachment('sgo-abc123', 'x', 'n', watch), send: (t) => sent.push([c, JSON.parse(t)]), save: (a) => { c.att = a; } }; set.push(c); return c; };
  const env = { code: 'abc123', accounts: { session: async () => ({ uid: 'u1', name: 'Eve', rt: {} }) }, engine: (n) => E.make(n), ref: { get: async () => null, put: async () => {}, del: async () => {} }, alarm: () => {} };
  const say = (c, m) => handle(c, JSON.stringify(m), () => set, env);
  const h = conn(false), w = conn(true);
  ok(w.att.w === 1 && !h.att.w && !newAttachment('lobby', 'x', 'n', true).w, 'the mark of a spectator, in a game room only');
  await say(h, { t: 'p', p: { v: 1, role: 'host', code: 'abc123', ms: '' } });
  let last = sent[sent.length - 1][1];
  ok(last.list.length === 1 && last.list[0].peer === h.att.peer && last.w === 1, 'the list holds the player; the spectator is counted: ' + JSON.stringify(last));
  ok(sent.some(([c, m]) => c === w && m.t === 'peers'), 'the spectator hears the room');
  const n = sent.length;
  await say(w, { t: 'p', p: { v: 1, role: 'guest', code: 'abc123', ms: '' } }); await say(w, { t: 'a', a: 'token' }); await say(w, { t: 'n', n: 'Mallory' });
  ok(w.att.p === null && !w.att.acct && w.att.name === 'n' && sent.length === n, 'nothing a spectator says is taken or passed on');
  const many = (k, watch) => Array.from({ length: k }, () => newAttachment('sgo-abc123', 'x', 'n', watch));
  ok(admits(many(LIMITS.game - 1, false).concat(many(LIMITS.watch, true)), newAttachment('sgo-abc123', 'x', 'n', false)), 'a full gallery does not keep a player out');
  ok(!admits(many(LIMITS.game, false), newAttachment('sgo-abc123', 'x', 'n', false)) && admits(many(LIMITS.game, false), newAttachment('sgo-abc123', 'x', 'n', true)), 'the players\' limit');
  ok(!admits(many(LIMITS.watch, true), newAttachment('sgo-abc123', 'x', 'n', true)), 'the spectators\' limit');
  // an address has its own share of a room, and a full game room makes way for a player
  const from = (ip, o = {}) => Object.assign(newAttachment('sgo-abc123', 'x', 'n', false, ip), o);
  ok(addrKey('203.0.113.7') === '203.0.113.7' && addrKey('2001:DB8:0:12:aaaa:bbbb:cccc:dddd') === '2001:db8:0:12::/64' && addrKey('2001:db8::1') === '2001:db8:0:0::/64' && addrKey('') === '', 'an address as the limits count it: IPv4 whole, IPv6 by its /64');
  ok(admits(Array.from({ length: LIMITS.addr.game - 1 }, () => from('a')), from('a')) && !admits(Array.from({ length: LIMITS.addr.game }, () => from('a')), from('a')) && admits(Array.from({ length: LIMITS.addr.game }, () => from('a')), from('b')), 'the share of one address in a game room');
  const P0 = { v: 1, role: 'host', code: 'abc123', ms: '' }, idle = (k, ip) => Array.from({ length: k }, (_, i) => from(ip + (i >> 1), { at: 100 + i }));
  let room = [from('h', { p: P0, at: 1 })].concat(idle(7, 'z'));
  ok(!admits(room, from('g')) && makesWay(room, from('g'), null) === 1, 'a full room: the oldest connection that set no presence makes way for the newcomer');
  room = [from('h', { p: P0, at: 1 })].concat(idle(7, 'z').map((a) => Object.assign(a, { p: { junk: 1 } })));
  const G0 = from('y', { at: 2, p: { v: 1, role: 'guest', code: 'abc123', ms: '' } }); room[1] = G0;
  ok(makesWay(room, from('g', { code: 'abc123' }), null) === 3, 'a casual game: a connection that is neither its host\'s nor its guest\'s makes way, whatever it set, of the address holding the most first');
  room[0].p = Object.assign({}, P0, { pair: G0.peer });
  ok(makesWay(room.slice(0, 2).concat(Array.from({ length: 6 }, (_, i) => from('h', { at: 10 + i, p: P0 }))), from('g', { code: 'abc123' }), null) === -1, 'the host\'s connections and the guest it paired are never closed for another');
  room[1] = from('z9', { at: 2, p: { junk: 1 } }); room[0].p = P0;
  const R = { uid: ['A', 'B'], result: null };
  room[0].acct = { uid: 'A' }; room[3].acct = { uid: 'B' };
  ok(makesWay(room, from('g'), R) === 4 && makesWay(room, from('g'), Object.assign({}, R, { result: { w: 0 } })) === 3, 'a rated game under way: a connection that is no player\'s makes way, whatever it set, never one signed in as one of its players (once the game is over, any)');
  room = [from('h', { p: P0, at: 1, acct: { uid: 'A' } })].concat(idle(7, 'z').map((a) => Object.assign(a, { acct: { uid: 'B' }, p: P0 })));
  ok(makesWay(room, from('g'), R) === 1, 'all of them a player\'s: the oldest of the player who holds more than two');
  ok(makesWay(room.concat([]), from('z0'), R) === 1 && makesWay(Array.from({ length: 8 }, (_, i) => from('q', { at: i })), from('q'), R) === -1, 'never past the share of the newcomer\'s own address');
  // the lobby: only an open game is a presence there, and a full lobby makes way for a newcomer from an address that holds many
  ok(lobbyPresence({ open: { code: 'abc123', rule: 'D', size: 9, cm: 10, hc: 'b', tc: null, q: 1 } }).open.size === 9 && lobbyPresence({ open: null }) === null && lobbyPresence({ junk: 'x'.repeat(2000) }) === null && lobbyPresence({ open: { code: 'x'.repeat(40) } }) === null && lobbyPresence({ open: { size: 9, evil: 1 } }) === null, 'a lobby presence is an open game of short fields, or none');
  const lob = (ip, o = {}) => Object.assign(newAttachment('lobby', 'x', 'n', false, ip), o);
  const L = Array.from({ length: 6 }, (_, i) => lob('m', { at: 50 + i })).concat([lob('k', { at: 1 }), lob('k2', { at: 2, p: { open: {} } })]);
  ok(makesWay(L, lob('new'), null) === 0 && makesWay(L.slice(2).concat([lob('a'), lob('b')]), lob('new'), null) === -1, 'the lobby: the oldest idle connection of an address that holds more than ' + LIMITS.addr.lobbyFree + '; none of the lobby\'s own visitors');
});

await test('room: a message is stamped when it came, not when its turn came; a sign-in the platform looked up; the lobby lists open games alone, and tells only a change', async () => {
  const sent = [], set = [], conn = (room) => { const c = { att: newAttachment(room, 'b' + set.length, 'n', false), send: (t) => sent.push([c, t]), save: (a) => { c.att = a; } }; if (room !== 'lobby') c.att.code = room.slice(4); set.push(c); return c; };
  const env = { code: 'abc123', preAuth: true, ref: { get: async () => null, put: async () => {}, del: async () => {} }, alarm: () => {}, accounts: { session: async () => { throw new Error('looked up in the queue'); } } };
  const T = Date.now() + 5000, h = conn('sgo-abc123'), say = (m, at, pre) => handle(h, JSON.stringify(m), () => set, env, at, pre);
  await say({ t: 'p', p: { v: 1, role: 'host', code: 'abc123', ms: '', ck: { k: 0, h: 'a'.repeat(32) } } }, T);
  ok(h.att.st.ck === T, 'a seal is stamped at the time it came (a queue held up by other events does not make it late)');
  await say({ t: 'a', a: 'tok' }, T + 1); ok(!h.att.acct, 'preAuth: a sign-in the platform did not look up changes nothing, and no call is made from the queue');
  await say({ t: 'a', a: 'tok' }, T + 2, { uid: 'U', name: 'Ann' }); ok(h.att.acct && h.att.acct.uid === 'U' && h.att.name === 'Ann', 'one it looked up is taken');
  await say({ t: 'a', a: 'tok2' }, T + 3, SKIP); ok(h.att.acct.uid === 'U', 'SKIP (too soon, or the call failed): nothing changes');
  set.length = 0; sent.length = 0;
  const L1 = conn('lobby'), L2 = conn('lobby'), envL = { code: null }, sayL = (c, m) => handle(c, JSON.stringify(m), () => set, envL);
  await opened(L1, () => set, envL); const n0 = sent.length;
  ok(n0 === 2 && sent.every(([c]) => c === L1), 'a newcomer to the lobby is sent hello and the list, and nobody else is told');
  await sayL(L2, { t: 'p', p: { junk: 'x'.repeat(2000) } }); ok(L2.att.p === null && sent.length === n0, 'a presence that is no open game is none, and nobody is told');
  await sayL(L2, { t: 'p', p: { open: { code: 'abc123', rule: 'D', size: 9, cm: 10, hc: 'b', tc: null } } });
  ok(sent.length === n0 + 2 && JSON.parse(sent[sent.length - 1][1]).list.length === 1, 'an open game: everyone is told, and the list holds it alone');
  await sayL(L2, { t: 'n', n: 'Bob' }); ok(sent.length === n0 + 4, 'a rename of a listed connection is told');
  await sayL(L1, { t: 'n', n: 'Al' }); ok(sent.length === n0 + 4, 'of one not listed, not');
});
await test('room and accounts: the games in progress are listed while they last, the highest rated first', async () => {
  const st = memStore(), acc = makeAccounts(st), A = await signUp(acc, 'Ann');
  const set = [], sent = [], conn = (watch) => { const c = { att: newAttachment('sgo-abc123', 'x', watch ? 'Wat' : 'Guest 1', watch), send: (t) => sent.push([c, JSON.parse(t)]), save: (a) => { c.att = a; } }; set.push(c); return c; };
  let ref = null; const told = [];
  const env = { code: 'abc123', accounts: acc, engine: (n) => E.make(n), ref: { get: async () => ref, put: async (r) => { ref = r; }, del: async () => { ref = null; } }, alarm: () => {},
    live: async (info, force) => { told.push([info, force]); await acc.live({ code: 'abc123', info }); } };
  const say = (c, m) => handle(c, JSON.stringify(m), () => set, env), list = async (now) => (await acc.api({ method: 'GET', path: '/api/live', query: {}, now })).json.games;
  const h = conn(false), g = conn(false);
  await say(h, { t: 'a', a: A.token });
  const P = [{ v: 1, role: 'host', code: 'abc123', ms: '', ck: null, rv: null, ep: 0, sc: null, rule: 'D', size: 9, tc: '5+5', pair: null }, { v: 1, role: 'guest', code: 'abc123', ms: '', ck: null, rv: null, ep: 0, sc: null }];
  await say(h, { t: 'p', p: P[0] }); await say(g, { t: 'p', p: P[1] });
  ok((await list()).length === 0, 'an open game is not a game in progress');
  await say(h, { t: 'p', p: Object.assign(P[0], { pair: g.att.peer }) });
  let L = await list();
  ok(L.length === 1 && L[0].code === 'abc123' && L[0].size === 9 && L[0].tc === '5+5' && L[0].rated === 0 && L[0].name[0] === 'Ann' && L[0].name[1] === 'Guest 1', 'the paired game is listed: ' + JSON.stringify(L));
  ok(L[0].rt[0] && L[0].rt[0][0] === 1500 && L[0].rt[1] === null, 'with the rating of the player who has an account');
  // a spectator comes: the room says its game again (a list entry left by a room that died is cleared this way)
  const w = conn(true); await opened(w, () => set, env);
  ok(told[told.length - 1][1] === true && told[told.length - 1][0].code === 'abc123', 'said again for a spectator');
  ok(sent[sent.length - 1][1].w === 1, 'and the players are told that one is watching');
  set.splice(set.indexOf(g), 1); await closed(() => set, env);
  ok((await list()).length === 0, 'the guest left: not listed');
  set.push(g); await say(g, { t: 'p', p: P[1] });
  ok((await list()).length === 1, 'back: listed again');
  await say(h, { t: 'p', p: Object.assign(P[0], { ov: 1 }) });
  ok((await list()).length === 0, 'the game is over: not listed');
  ok(liveOf(set, { result: null, size: 9, tc: '3+5', name: ['Ann', 'Bob'], rt: [[1600, 60], [1500, 200]] }, 'abc123').rated === 1 && liveOf(set, { result: { w: 0 } }, 'abc123') === null, 'a rated game: while its referee has no result');
  // the order: by the players' rating
  const t0 = 1e12, put = (code, rt, now) => acc.live({ code, now, info: { size: 9, rule: 'D', tc: null, rated: 0, name: ['a', 'b'], rt } });
  await put('aaaaaa', [null, null], t0); await put('bbbbbb', [[1500, 60], [1700, 60]], t0); await put('cccccc', [[1900, 60], null], t0); await put('dddddd', [[1650, 200], [1650, 80]], t0 + 5);
  L = await list(t0 + 10);
  ok(L.map((x) => x.code).join(' ') === 'cccccc dddddd bbbbbb aaaaaa', 'the highest rated first, the unrated last: ' + L.map((x) => x.code).join(' '));
  await acc.live({ code: 'bbbbbb', info: null });
  ok((await list(t0 + 10)).length === 3 && (await list(t0 + LIVE.ms + 6)).length === 0 && ![...st.m.keys()].some((k) => k.startsWith('v:')), 'an entry goes when its room says so, or after ' + LIVE.ms / 3600000 + ' hours');
});
await test('accounts: the list of games in progress holds no more than LIVE.max; a rated game takes the place of a casual one', async () => {
  const st = memStore(), acc = makeAccounts(st), code = (i) => ('00000' + i.toString(36)).slice(-6), n = () => [...st.m.keys()].filter((k) => k.startsWith('v:')).length;
  const put = (a, c, rated) => a.live({ code: c, now: 1e12, info: { size: 9, rule: 'D', tc: null, rated, name: ['a', 'b'], rt: [null, null] } });
  for (let i = 0; i < LIVE.max; i++) await put(acc, code(i), 0);
  await put(acc, 'zzzzzz', 0); ok(n() === LIVE.max && !st.m.has('v:zzzzzz'), 'full: one more casual game is not listed');
  st.m.delete('v:' + code(3)); await put(acc, code(3), 0); ok(st.m.has('v:' + code(3)), 'a game already listed is written again');
  await put(acc, 'rrrrrr', 1); ok(n() === LIVE.max && st.m.has('v:rrrrrr') && !st.m.has('v:' + code(0)), 'a rated game takes the place of a casual one');
  await acc.live({ code: code(5), info: null }); await put(acc, 'zzzzzz', 0); ok(st.m.has('v:zzzzzz') && n() === LIVE.max, 'a place that came free is taken');
  const again = makeAccounts(st); await put(again, 'yyyyyy', 0); ok(!st.m.has('v:yyyyyy') && n() === LIVE.max, 'a server that starts again counts what the store holds');
  // the list made for one reader serves the readers of the next seconds, until a game comes or goes
  let reads = 0; const list0 = st.list; st.list = (pre) => { reads++; return list0(pre); };
  const list = async (now) => (await acc.api({ method: 'GET', path: '/api/live', query: {}, now })).json.games;
  ok((await list(1e12 + 10)).length === LIVE.top && reads === 1, 'the list shows ' + LIVE.top);
  await list(1e12 + 20); await list(1e12 + 10 + LIVE.cache - 1); ok(reads === 1, 'read once for the readers of the next seconds: ' + reads);
  await list(1e12 + 10 + LIVE.cache); ok(reads === 2, 'and again after them');
  await acc.live({ code: 'rrrrrr', info: null }); ok(!(await list(1e12 + 10 + LIVE.cache + 1)).some((g) => g.code === 'rrrrrr') && reads === 3, 'a game that ended is off the list at once');
});

// ---------- the engine's module, called as a page with a mistake in it would call it ----------
await test('the turn cap (6.3): a game of the site\'s rules ends after turn 1000, counted as it stands; the paper\'s rules have none; a presence holds the moves of 1000 turns', async () => {
  const SRV = new Function(fs.readFileSync(path.join(HERE, '..', 'src', 'server.js'), 'utf8') + '\nreturn { playTurn: playTurn, placeOf: placeOf, SITE_RULES: SITE_RULES, TURN_CAP: TURN_CAP };')();
  const S5 = E.make(5), g = S5.newGame(); g.next = SRV.TURN_CAP - 1;
  ok(SRV.TURN_CAP === 1000 && TURN_CAP === 1000, 'the page and the referee: turn 1000');
  let r = SRV.playTurn(S5, g, 0, -1, SRV.placeOf('D', SRV.SITE_RULES), SRV.SITE_RULES); ok(!g.ended && !r.reason, 'turn 999: the game goes on');
  r = SRV.playTurn(S5, g, 1, -1, SRV.placeOf('D', SRV.SITE_RULES), SRV.SITE_RULES); ok(g.ended && r.reason === 'cap', 'turn 1000: over, by the turn cap: ' + r.reason);
  const h = S5.newGame(); h.next = SRV.TURN_CAP; SRV.playTurn(S5, h, 0, -1, SRV.placeOf('D'), 0); ok(!h.ended, 'the paper\'s rules: no cap');
  const p = { v: 1, role: 'host', code: 'abc123', ms: '--'.repeat(1000), ck: null, rv: null, ep: 0, sc: { k: 1000, v: 3, d: 'a1'.repeat(400), ok: false }, t0: Date.now(), cl: { k: 999, l: 123456 } };
  ok(validP(p) && !validP(Object.assign({}, p, { ms: '--'.repeat(1001) })), 'a presence holds 1000 turns, not more');
  ok(JSON.stringify({ t: 'p', p }).length <= LIMITS.msg, 'and its message is within the room\'s limit: ' + JSON.stringify({ t: 'p', p }).length);
});
await test('the pages\' turn (server.js playTurn) plays the site\'s rules of the game\'s level: the decoherence (5.1) from level 2, the ending by two double passes (6.3) from level 3, the simplified captures (rule 4) from level 4, the ban on suicide (1.5) from level 5, the single stage from level 6', async () => {
  const SRV = new Function(fs.readFileSync(path.join(HERE, '..', 'src', 'server.js'), 'utf8') + '\nreturn { playTurn: playTurn, placeOf: placeOf };')();
  const S5 = E.make(5), at = (s) => (s === 'pass' ? -1 : (+s.slice(1) - 1) * 5 + 'ABCDE'.indexOf(s[0])), C3 = at('C3');
  const turns = [['C3', 'C3'], ['B3', 'E5'], ['D3', 'A5'], ['C2', 'E1'], ['C4', 'pass']]; // (the example of 5.1)
  for (const cm of [1, 2, 3, 4, 5, 6]) {
    const g = S5.newGame(), h = S5.newGame();
    for (const [b, w] of turns) { SRV.playTurn(S5, g, at(b), at(w), SRV.placeOf('D'), cm); S5.turn(h, at(b), at(w), SRV.placeOf('D', cm)); }
    ok(g.k.join() === h.k.join(), 'level ' + cm + ': the board of the engine at that level');
    ok(g.k[C3] === (cm >= 2 ? 1 : 3), 'level ' + cm + ': the q-stone C3 ' + (cm >= 2 ? 'turns black' : 'stays a q-stone'));
  }
  for (const cm of [2, 3, 4, 5, 6]) {
    const g = S5.newGame(); SRV.playTurn(S5, g, at('C3'), at('D2'), SRV.placeOf('D'), cm);
    const r1 = SRV.playTurn(S5, g, -1, -1, SRV.placeOf('D'), cm);
    if (cm === 2) { ok(r1.reason === 'pass' && g.ended, 'level 2: one double pass ends the game'); continue; }
    ok(r1.reason === '' && !g.ended && g.passes === 1, 'level ' + cm + ': one double pass does not');
    const r2 = SRV.playTurn(S5, g, at('A1'), -1, SRV.placeOf('D'), cm); ok(!g.ended && g.passes === 0, 'a stone between');
    SRV.playTurn(S5, g, -1, -1, SRV.placeOf('D'), cm); const r3 = SRV.playTurn(S5, g, -1, -1, SRV.placeOf('D'), cm);
    ok(r2.reason === '' && r3.reason === 'pass' && g.ended, 'level ' + cm + ': two double passes in a row end it: ' + r3.reason);
  }
  // the ban: White's A1, next to Black's B1 and A2 only, is a suicide. At level 5 it counts as a pass, and the record
  // says so; at level 4 it is played and captured. When both play A1 at level 4 the suicide clause gives Black the point;
  // at level 5 White's move is a pass, so Black's stone is placed: the same board
  for (const cm of [4, 5, 6]) {
    const g = S5.newGame(); SRV.playTurn(S5, g, at('B1'), -1, SRV.placeOf('D'), cm); SRV.playTurn(S5, g, at('A2'), -1, SRV.placeOf('D'), cm);
    const h = S5.newGame(); h.k.set(g.k); h.s.set(g.s); h.next = g.next;
    const r = SRV.playTurn(S5, g, -1, at('A1'), SRV.placeOf('D'), cm);
    ok(g.k[0] === 0 && (cm >= 5 ? r.banned && r.banned[1] === 0 && !r.placed.k[0] && g.passes === 1 : !r.banned && r.placed.k[0] === 2 && g.passes === 1), 'level ' + cm + ': White\'s suicide at A1 ' + (cm >= 5 ? 'is a pass, recorded as banned' : 'is played and captured (a pseudo pass)'));
    const r2 = SRV.playTurn(S5, h, at('A1'), at('A1'), SRV.placeOf('D'), cm);
    ok(h.k[0] === 1 && r2.conflict === (cm >= 5 ? 0 : 1), 'level ' + cm + ': both at A1: Black\'s stone, by ' + (cm >= 5 ? 'the ban (no conflict)' : 'the clause'));
  }
  // the single stage (level 6): a 9x9 game of random play (engine/tests/stage1.rs). On turn 42 Black's J4 captures J5;
  // Black's J6 J7 have a liberty again. At level 5 stage 2 (turn 41 read as this turn) then captures White's group G6 H6
  // G7 H7 G8 H8 J8, whose other blocker, Black's G9 H9 J9, was trapped on turn 39. At level 6 it stays
  { const H42 = [[4, 44], [34, 40], [54, 1], [75, 11], [58, 22], [26, 70], [53, 66], [17, 55], [72, 69], [57, 51], [38, 65], [74, 16], [23, 12], [76, 37], [43, 32], [41, 8], [14, 0], [80, 29], [45, 10], [19, 5], [13, 25], [6, 31], [64, 60], [39, 56], [68, 21], [50, 47], [79, 18], [78, 20], [49, 71], [42, 28], [27, 27], [24, 46], [3, 48], [67, 36], [7, 30], [59, 63], [33, 54], [2, 39], [77, 77], [73, 61], [62, 52], [35, -1]];
    const S9s = E.make(9), WG = [51, 52, 60, 61, 69, 70, 71], fin = {};
    for (const cm of [5, 6]) { const g = S9s.newGame(); let r = null; for (const [b, w] of H42) r = SRV.playTurn(S9s, g, b, w, SRV.placeOf('D'), cm); fin[cm] = { g, r }; }
    ok(WG.every((i) => fin[5].g.k[i] === 0) && fin[5].r.fired.some((e) => e.e === 'cap' && e.st === 2), 'level 5: stage 2 captures White\'s group');
    ok(WG.every((i) => fin[6].g.k[i] === 2) && !fin[6].r.fired.some((e) => (e.e === 'cap' || e.e === 'round') && e.st > 1) && fin[6].g.k[44] === 0, 'level 6: a single stage, White\'s group stays (J5 is captured all the same)'); }
  // a game of 9x9 (Yasha's, 2026-12-08): at turn 42 White's G8 H8 J8 G9 are trapped by Black's H9, next to the q-stone H7,
  // which also touches Black's trapped J7 J6 J5 J4 (its J6 the q-stone of turn 40). At level 3 Condition 2 holds both
  // groups; at level 4 White's group is captured (4.1), H7 turns black (4.4), and J6 is black at the decoherence
  const S9 = E.make(9), at9 = (s) => (+s.slice(1) - 1) * 9 + 'ABCDEFGHJ'.indexOf(s[0]);
  const rec = 'G3 C4,G7 E3,C7 D7,H5 D8,C8 D6,C6 C6,B5 B5,F8 F5,H4 G4,G5 F3,F4 F4,G2 G2,B7 E4,G4 G4,B3 A6,B4 H2,H3 H3,E5 F2,F6 G1,D2 D5,F5 H8,H7 H7,E1 A7,C3 D3,C9 C9,A4 A8,B9 D9,A5 G8,F7 E7,F9 F9,B2 J8,E2 J6,H6 C1,B1 C2,D1 F1,C2 G9,J4 E6,J5 D4,J7 J3,J6 J6,J9 E9,H9 G3'.split(',').map((t) => t.split(' ').map(at9));
  const end = {};
  for (const cm of [3, 4]) { const g = S9.newGame(); for (const [b, w] of rec) SRV.playTurn(S9, g, b, w, SRV.placeOf('D'), cm); end[cm] = g; }
  const kinds = (g, l) => l.split(' ').map((s) => g.k[at9(s)]).join('');
  ok(kinds(end[3], 'G8 H8 J8 G9 H7 J6') === '222233', 'level 3: White\'s G8 H8 J8 G9 stand, H7 and J6 are q-stones: ' + kinds(end[3], 'G8 H8 J8 G9 H7 J6'));
  ok(kinds(end[4], 'G8 H8 J8 G9 H7 J6 H9') === '0000111', 'level 4: White\'s G8 H8 J8 G9 are captured, H7 and J6 are black: ' + kinds(end[4], 'G8 H8 J8 G9 H7 J6 H9'));
});
await test('a bot with a clock keeps to a share of its time: a Monte Carlo agent far too slow for it stops early, with the best so far', async () => {
  const SRV = new Function('ZS', fs.readFileSync(path.join(HERE, '..', 'src', 'server.js'), 'utf8') + '\nreturn { makeServer: makeServer };')(ENG.ZS);
  const got = [], srv = SRV.makeServer(E, (m) => got.push(m)), wait = async (f, ms) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 10)); return Date.now() - t; };
  const t0 = Date.now();
  srv.handle({ type: 'new', id: 1, rule: 'D', size: 9, aiColor: 2, seed: 7, history: [[40, 41]], resumes: [], opp: { kind: 'mc', budget: 200000 }, mate: 3 });
  srv.handle({ type: 'clock', id: 1, left: 2000, inc: 0 }); // 2 s left: an allowance of 0.3 s
  await wait(() => got.some((m) => m.type === 'ready'), 15000);
  ok(got.some((m) => m.type === 'ready') && Date.now() - t0 < 3000, 'ready within the allowance, not after 1,000,000 playouts: ' + (Date.now() - t0) + ' ms');
  srv.handle({ type: 'move', id: 1, move: 30 }); await wait(() => got.some((m) => m.type === 'turn'), 5000);
  const turn = got.find((m) => m.type === 'turn'); ok(turn && (turn.rec.m1 === -1 || (turn.rec.m1 >= 0 && turn.rec.m1 < 81 && ![40, 41, 30].includes(turn.rec.m1))), 'and the turn is played with its move, a pass or a point that was free: ' + (turn && turn.rec.m1));
  srv.handle({ type: 'stop' });
});
await test('engine: a call that names no point of the board is refused, and the module goes on answering', async () => {
  const bytes = fs.readFileSync(path.join(HERE, '..', 'worker', 'src', 'engine.wasm'));
  const X = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports, P = [0, 1, 2].map((i) => X.sgo_buf(i));
  // (the views are made anew for each use: the module's memory can grow, which detaches the old ones)
  const K = () => new Int8Array(X.memory.buffer, P[0], 81), hdr = () => new Int32Array(X.memory.buffer, P[2], 4), empty = () => K().every((x) => x === 0);
  const fresh = () => { K().fill(0); new Int16Array(X.memory.buffer, P[1], 81).fill(0); hdr().set([1, 0, 0, 0]); };
  fresh(); ok(X.sgo_turn(9, 81, -1, 20, 0) === -2 && X.sgo_turn(9, 4, 5000, 20, 1) === -2 && empty() && hdr()[0] === 1, 'a move off the board: no turn is played');
  X.sgo_place_joint(9, 1, 81, 3, 20); ok(empty(), 'nor are stones placed');
  ok(X.sgo_conflict_why(9, 81, 20) === 256 * 5 && X.sgo_conflict_why(9, -3, 20) === 256 * 5 && X.sgo_stone_trapped_any(9, 400, 1) === 0 && X.sgo_legal_policy(9, 1, 81) === 0, 'a point off the board: the questions about it answer "nothing"');
  X.sgo_features(9, 16); X.sgo_features(9, -1); ok(X.sgo_cap(40) === X.sgo_cap(19) && X.sgo_cap(19) === 500, 'a leaf slot or a side the module has no room for');
  const h = X.sgo_search_begin(9, 20, 8, 4, -1, -1), k = X.sgo_search_collect(h); X.sgo_search_apply(h, k + 3); X.sgo_search_apply(h, 99); X.sgo_search_apply(h, -1);
  ok(k > 0 && X.sgo_search_done(h) === 0, 'a net\'s answer for another count of leaves than the round\'s is ignored'); X.sgo_search_free(h);
  fresh(); ok(X.sgo_turn(9, 40, 41, 20, 1) >= 0 && K()[40] === 1 && K()[41] === 2 && hdr()[0] === 2 && X.sgo_margin(9) === 0, 'and after all that the module still plays a turn and counts');
  // the page's binding refuses the same before the module is asked
  const g = E.make(9).newGame(); let threw = 0;
  for (const f of [() => E.make(9).turn(g, 81, -1, 20), () => E.make(9).turn(g, 1.5, -1, 20), () => E.make(9).placeJoint(g.k, g.s, 1, -2, 3, 20), () => E.make(9).conflictKind(g.k, 81, 20), () => E.make(20), () => E.make(1)]) { try { f(); } catch (e) { if (e instanceof RangeError) threw++; } }
  ok(threw === 6 && g.next === 1, 'the binding throws a RangeError for each: ' + threw);
});

// ---------- the site's service worker (web/sw.js, as built), run here over a cache made of maps ----------
await test('the service worker: a new build drops the page of the build before, and the files the site no longer serves', async () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'web', 'sw.js'), 'utf8'), on = {}, store = new Map(), waits = [];
  const cacheOf = (name) => { if (!store.has(name)) store.set(name, new Map()); const m = store.get(name);
    return { keys: async () => [...m.keys()].map((u) => ({ url: u })), delete: async (r) => m.delete(r.url), put: async (r, v) => { m.set(typeof r === 'string' ? 'https://sgo.example' + r : r.url, v); }, match: async (r) => m.get(typeof r === 'string' ? 'https://sgo.example' + r : r.url), addAll: async () => {} }; };
  const caches = { open: async (n) => cacheOf(n), keys: async () => [...store.keys()], delete: async (n) => store.delete(n) };
  const self = { addEventListener: (k, f) => { on[k] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  new Function('self', 'caches', 'location', 'URL', 'fetch', src)(self, caches, { origin: 'https://sgo.example' }, URL, async () => { throw new Error('offline'); });
  const served = JSON.parse(/var SERVED = (\[.*?\]);/.exec(src)[1]), ver = /var VERSION = '([0-9a-f]{12})'/.exec(src)[1];
  ok(served.includes('/icons/icon-192.png') && served.some((f) => /^\/nets\/g60-9n(\.q8)?\.txt\?v=[0-9a-f]{12}$/.test(f)) && served.every((f) => /^\/(nets|fonts|icons)\//.test(f)), 'the build names the files it serves: ' + served.length);
  await (await caches.open('sgo-page-000000000000')).put('/', 'old'); await (await caches.open('sgo-page-' + ver)).put('/', 'new'); await (await caches.open('another-cache')).put('/', 'x');
  const files = await caches.open('sgo-files-v1'), g60 = served.find((f) => f.startsWith('/nets/g60-9n.q8.txt?v=')); await files.put(g60, 'kept'); await files.put('/nets/g60-9n.q8.txt?v=000000000000', 'an older g60'); await files.put('/icons/icon-192.png', 'kept'); await files.put('/nets/g7-gone.txt', 'old'); await files.put('/fonts/old.woff2', 'old');
  on.activate({ waitUntil: (p) => waits.push(p) }); await Promise.all(waits);
  ok(!store.has('sgo-page-000000000000') && store.has('sgo-page-' + ver) && store.has('another-cache'), 'the page of the build before is gone; this build\'s stays');
  const left = (await files.keys()).map((r) => { const u = new URL(r.url); return u.pathname + u.search; }).sort().join(' ');
  ok(left === '/icons/icon-192.png ' + g60, 'the files no longer served are gone (a net by an older hash too), the others stay: ' + left);
});

// ---------- the count's playouts (src/coach.js): one eye is no life ----------
await test('the count: in its playouts no player fills its own single eye, so a group with one eye dies', async () => {
  const C = new Function(fs.readFileSync(path.join(HERE, '..', 'src', 'coach.js'), 'utf8') + '\nreturn { netJudge: netJudge, policyJudge: policyJudge, countMoves: countMoves };')();
  const COLS = 'ABCDEFGHJ', at = (s) => (s === 'pass' ? -1 : (parseInt(s.slice(1), 10) - 1) * 9 + COLS.indexOf(s[0]));
  // a game after 39 turns: Black's wall on the third line holds the bottom; White has six stones inside it, C1 D1 and F1 G1 E2 F2, around their one eye E1
  const rec = 'G3 H7,C7 F7,C3 E7,H6 E8,G8 A2,C2 F6,G2 G4,C6 F4,D4 J6,H5 F5,H4 H2,H3 B8,G7 C4,C5 D5,D3 B4,B3 D7,C8 C8,B7 E4,E3 E2,F3 F2,A3 D6,A7 G6,H8 H9,B9 B9,C9 E9,A8 D9,J7 A9,pass A4,B5 pass,A5 F9,G9 G9,J9 G1,J2 G5,F8 C1,B1 D1,B2 F1,D2 J3,H1 J1,J4 E6';
  const S = ENG.SGO, ZS = ENG.ZS, g = S.newGame(), e1 = at('E1'), inside = ['C1', 'D1', 'F1', 'G1', 'E2', 'F2'].map(at);
  rec.split(',').forEach((t) => { const [b, w] = t.split(' '); S.turn(g, at(b), at(w), 20); });
  ok(inside.every((p) => g.k[p] === S.W) && g.k[e1] === 0, 'the position');
  ok(S.policyMoves(g.k, S.W).indexOf(e1) < 0 && C.countMoves(S, g.k, S.W).indexOf(e1) < 0, 'White may not fill its own eye, the group\'s last liberty: not by the playout policy, nor in a count');
  ok(C.countMoves(S, g.k, S.B).indexOf(e1) >= 0, 'Black may take it');
  const both = S.copyGame(g); S.turn(both, e1, e1, 20); ok(both.k[e1] === 3 && inside.every((p) => both.k[p] === S.W), 'under the paper\'s rules, played by both on one turn it is a q-stone, and the white stones stand');
  const cl = S.copyGame(g); S.turn(cl, e1, e1, 20 | 32 | 64); ok(cl.k[e1] === S.B && inside.every((p) => cl.k[p] === 0), 'under the game\'s rules the suicide clause gives the point to Black, and the white stones are captured: the fill saves nothing');
  // a net that wants E1 above all for both colors: by its policy alone, and with a search that visits only E1
  const N = 81, NA = 82, evaluate = (x, k) => { const L = new Float32Array(k * 2 * NA); for (let i = 0; i < k; i++) { L[i * 2 * NA + e1] = 9; L[i * 2 * NA + NA + e1] = 9; } return Promise.resolve({ logits: L, value: new Float32Array(k) }); };
  const own = await C.policyJudge(S, ZS, evaluate, g, 20, new S.Rng(1), 8);
  ok(inside.every((p) => own[p] === 1), 'the policy playouts: the six stones die in all eight: ' + inside.map((p) => own[p]).join(' '));
  const pol = () => { const a = new Float32Array(NA); a[e1] = 1; return a; };
  const own1 = await C.netJudge(S, { search: async () => ({ polB: pol(), polW: pol() }), logits: async () => new Float32Array(2 * NA) }, g, 20, new S.Rng(2), { sims: 8 });
  ok(inside.every((p) => own1[p] === 1), 'the playout with search: they die');
  ok([at('B1'), at('C3'), at('H1')].every((p) => own[p] === 1 && own1[p] === 1), 'and Black\'s wall lives');
});

console.log(failed ? failed + ' of ' + ran + ' failed' : 'all ' + ran + ' passed');
process.exit(failed ? 1 : 0);
