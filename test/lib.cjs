// Helpers of the browser tests (Playwright). A test is a function (t): it throws when something is wrong.
const { chromium } = require('playwright');

function ok(cond, what) { if (!cond) throw new Error('expected: ' + what); }
function has(text, re, what) { if (!re.test(text)) throw new Error((what || 'text') + ': "' + String(text).slice(0, 160) + '" does not match ' + re); }
async function until(f, what, ms = 20000) { const t0 = Date.now(); for (;;) { if (await f()) return; if (Date.now() - t0 > ms) throw new Error('timed out waiting for: ' + what); await new Promise((r) => setTimeout(r, 150)); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a page of its own browser profile; opt: clock (fake timers, time still flows), clipboard, init (a script run first), path,
// passkey (the page gets an authenticator of its own that makes and uses passkeys without asking), ctx (more options
// of the browser context: its time zone, its language), sw (the site's service worker is let in; the tests run without it)
async function open(t, opt = {}) {
  const c = await t.browser.newContext({ viewport: { width: 1300, height: 1000 }, serviceWorkers: opt.sw ? 'allow' : 'block', permissions: opt.clipboard ? ['clipboard-read', 'clipboard-write'] : [], ...(opt.ctx || {}) });
  const p = await c.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e))); t.pages.push(p); // (closed after the test even when opening it fails)
  if (opt.clock) await p.clock.install();
  if (opt.init) await p.addInitScript(opt.init);
  await p.addInitScript((d) => { window.SGO_DEMO = d; }, opt.demo === undefined ? false : opt.demo); // (the demo game of a first visit only when asked for)
  // the tests use the whole page: zen mode (off by default) is on only when asked for; size: the board of New game at
  // first (11×11 by default)
  if (opt.zen || opt.size) await p.addInitScript((o) => { try { if (!localStorage.getItem('sgo-arena-v1')) { const pr = { pv: 3 }; if (o.zen) pr.zen = true; if (o.size) pr.size = o.size; localStorage.setItem('sgo-arena-v1', JSON.stringify({ prefs: pr })); } } catch (e) {} }, { zen: !!opt.zen, size: opt.size || 0 });
  if (opt.passkey) { // p.newDevice(transport): the authenticator is taken away and another one put in its place
    const cdp = await c.newCDPSession(p); await cdp.send('WebAuthn.enable'); let id = null;
    p.newDevice = async (transport = 'internal') => { if (id) await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: id });
      id = (await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })).authenticatorId; };
    await p.newDevice(); }
  await p.goto(t.url + (opt.path || ''));
  await p.waitForFunction(() => /Turn \d|Game over|Loaded|Replay/.test(document.getElementById('msg').textContent), null, { timeout: 30000 });
  return p;
}
const msg = (p) => p.locator('#msg').innerText();
const rows = (p) => p.locator('#turns .row').count();
// the board: its side and the points that hold a stone, read off the drawing
async function board(p) {
  return p.evaluate(() => { const lab = /The (\d+) by/.exec(document.getElementById('board').getAttribute('aria-label') || ''), n = lab ? +lab[1] : (document.querySelectorAll('#grid line').length / 2 || 9), d = Math.min(320 / (n - 1), 64), m0 = (420 - d * (n - 1)) / 2, occ = {};
    const br = document.getElementById('board').getBoundingClientRect(), sc = 420 / br.width;
    document.querySelectorAll('#stones circle.face').forEach((c) => { const r = c.getBoundingClientRect(), cx = (r.left + r.width / 2 - br.left) * sc, cy = (r.top + r.height / 2 - br.top) * sc;
      const x = Math.round((cx - m0) / d), y = n - 1 - Math.round((cy - m0) / d); occ[y * n + x] = (/\bk(\d)\b/.exec(c.getAttribute('class')) || [])[1] || '?'; });
    return { n, d, m0, occ }; });
}
async function click(p, i) { // (the board in view first: a click on a button below it may have scrolled the page)
  await p.evaluate(() => { const e = document.getElementById('board'), r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) e.scrollIntoView({ block: r.height > innerHeight ? 'start' : 'nearest' }); });
  const b = await board(p), bb = await p.locator('#board').boundingBox(), s = bb.width / 420; await p.mouse.click(bb.x + (b.m0 + b.d * (i % b.n)) * s, bb.y + (b.m0 + b.d * (b.n - 1 - Math.floor(i / b.n))) * s); }
// an empty point, the first of `prefer` that is free
async function free(p, prefer) { const b = await board(p); for (const i of prefer.concat([...Array(b.n * b.n).keys()])) if (!(i in b.occ)) return i; throw new Error('the board is full'); }
// one turn against a bot: a click on a free point, until the turn is in the list
async function play(p, prefer = [], ms = 60000) {
  const r0 = await rows(p), i = await free(p, prefer); await click(p, i);
  try { await until(async () => (await rows(p)) > r0 || /Game over|Counting/.test(await msg(p)), 'the turn to be played', ms); }
  catch (e) { throw new Error(e.message + ' (point ' + i + '; the page says: ' + (await msg(p)) + ' / ' + (await p.locator('#ai-text').innerText().catch(() => '')) + ')'); }
  return i;
}
// a game in progress keeps the board and the turns until it ends: to leave it, resign
async function endGame(p) {
  if (!(await p.evaluate(() => document.body.classList.contains('focus')))) return;
  if (await p.locator('#sc-resume').isVisible()) await p.locator('#sc-resume').click(); // (a count: play resumes first)
  await p.locator('#resign').click(); await p.locator('#resign').click(); await until(async () => !(await p.evaluate(() => document.body.classList.contains('focus'))), 'the game given up');
}
async function newBot(p, o = {}) {
  await endGame(p);
  await p.locator('#new-open').click(); await p.locator('#vsseg [data-vs="bot"]').click();
  await p.locator('#size-' + (o.size || 9)).click(); const bot = o.bot || ([5, 7].includes(o.size || 9) ? 'mc26' : null); await (bot ? p.locator('#ladder button[data-id="' + bot + '"]') : p.locator('#ladder .rung').first()).click(); // (no bot named: mc26 where there are Monte Carlo agents, else the top PNash bot)
  await p.locator('#clockseg [data-clock="' + (o.clock || 'none') + '"]').click(); await p.locator('#new').click(); await sleep(300);
}
// Training, Sandbox: self play on the board chosen in New game
async function sandbox(p, size) {
  await p.locator('#new-open').click(); await p.locator('#vsseg [data-vs="bot"]').click(); await p.locator('#size-' + size).click(); await p.locator('#newdlg-close').click();
  if (!(await p.locator('#train-sub').isVisible())) await p.locator('#train-open').click();
  await p.locator('#train-sandbox').click(); await sleep(300);
}
// an online game: the host invites, the guest joins from the list of open games
async function pair(H, G, o = {}) {
  await H.locator('#new-open').click(); await H.locator('#vsseg [data-vs="person"]').click(); await H.locator('#pmseg [data-pm="invite"]').click();
  await H.locator('#size-' + (o.size || 9)).click(); await H.locator('#clockseg [data-clock="' + (o.clock || 'none') + '"]').click(); await H.locator('#on-create').click();
  await until(async () => /is open/.test(await H.locator('#on-status').innerText()), 'the host\'s game to open');
  await G.locator('#new-open').click(); await G.locator('#vsseg [data-vs="person"]').click(); await G.locator('#pmseg [data-pm="join"]').click();
  const code = (await H.locator('#on-status .gcode').innerText()).trim().toLowerCase(), join = G.locator('#on-list button[data-join="' + code + '"]'); // (the host's own game, not another open one)
  await until(async () => (await join.count()) > 0, 'the open game in the guest\'s list');
  await join.click();
  await until(async () => /playing/.test(await H.locator('#on-status').innerText()) && /playing/.test(await G.locator('#on-status').innerText()), 'both players in the game');
}
// one online turn: both click, then both lists show it
async function turn(H, G, a, b) { const r0 = await rows(H); await click(H, a); await click(G, b); await until(async () => (await rows(H)) > r0 && (await rows(G)) > r0, 'the online turn'); }
async function record(p) { // the game record as text (through the clipboard, or the text box where the clipboard is refused)
  return p.evaluate(async () => { document.getElementById('copy').click(); await new Promise((r) => setTimeout(r, 300)); const ta = document.getElementById('record'); if (!ta.hidden && ta.value) return ta.value; try { return await navigator.clipboard.readText(); } catch (e) { return ta.value; } });
}
// what the page keeps of an online game's clock: my time and the opponent's, in milliseconds
const banks = (p) => p.evaluate(() => { try { const r = JSON.parse(localStorage.getItem('sgo-arena-online-v1')); return r && r.clk ? { my: Math.round(r.clk.my), op: Math.round(r.clk.op), server: !!(r.sv && r.sv.t0) } : null; } catch (e) { return null; } });
const clockOf = async (p, id) => (await p.locator(id).isVisible()) ? { text: await p.locator(id).innerText(), run: /run/.test(await p.locator(id).getAttribute('class')) } : null;
module.exports = { chromium, ok, has, until, sleep, open, msg, rows, board, click, free, play, newBot, sandbox, pair, turn, record, banks, clockOf, endGame };
