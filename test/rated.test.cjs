// Accounts with passkeys and rated games, on the local game server (its accounts live in memory for the run).
const { ok, has, until, sleep, open, msg, rows, click, turn, play, newBot, endGame } = require('./lib.cjs');
const acct = (p) => p.locator('#acct-msg').innerText(), who = (p) => p.locator('#acct-who').innerText(), st = (p) => p.locator('#on-status').innerText();
async function signUp(p, name) {
  await p.locator('#acct-open').click(); await p.locator('#acct-name').fill(name); await p.locator('#acct-create').click();
  await until(async () => /Signed in as/.test(await who(p)), 'the account ' + name + ' (' + (await acct(p)) + ')');
  await p.locator('#acctdlg-close').click();
}
// New game, Person, Find opponent on 5×5 with the 3+5 clock, rated
async function seekRated(p) {
  await p.locator('#new-open').click(); await p.locator('#vsseg [data-vs="person"]').click(); await p.locator('#pmseg [data-pm="find"]').click();
  await p.locator('#size-5').click(); await p.locator('#clockseg [data-clock="3+5"]').click();
  if ((await p.locator('#t-rated').getAttribute('aria-pressed')) !== 'true') await p.locator('#t-rated').click();
  ok((await p.locator('#t-rated').getAttribute('aria-pressed')) === 'true', 'rated is on');
  await until(async () => !(await p.locator('#on-seek').isDisabled()), 'the connection'); await p.locator('#on-seek').click();
}
module.exports = {
  'an account: created with a passkey, kept over a reload, signed out and in, deleted': async (t) => {
    const p = await open(t, { passkey: true });
    await p.locator('#new-open').click(); await p.locator('#vsseg [data-vs="person"]').click();
    ok(await p.locator('#t-rated').isDisabled(), 'no rated games without an account'); has(await p.locator('#rated-hint').innerText(), /Sign in/, 'the hint');
    await p.locator('#newdlg-close').click();
    await p.locator('#acct-open').click(); await p.locator('#acct-name').fill('x'); await p.locator('#acct-create').click();
    await until(async () => /3 to 20/.test(await acct(p)), 'a bad name is refused');
    await p.locator('#acctdlg-close').click(); await signUp(p, 'Ann');
    await p.reload(); await p.locator('#acct-open').click(); await until(async () => /Signed in as Ann · no rated games yet · 1 passkey/.test(await who(p)), 'still signed in after a reload');
    await p.locator('#acct-add').click(); await until(async () => /already holds a passkey/.test(await acct(p)), 'this device has its passkey already');
    const keys = p.locator('#acct-keys li'); ok((await keys.count()) === 1 && (await p.locator('#acct-keys button').count()) === 0, 'the list: one passkey, which cannot be removed');
    has(await keys.first().innerText(), /Chrome · this sign-in[\s\S]*added today · last used today · kept on one device/, 'where it was made, and that this sign-in used it');
    await p.locator('#acct-out').click(); await until(async () => await p.locator('#acct-in').isVisible(), 'signed out');
    await p.locator('#acct-in').click(); await until(async () => (await p.locator('#acct-on').isVisible()) && /Signed in as Ann/.test(await who(p)), 'signed in with the passkey');
    // a security key is added; then the first passkey is removed, and with it this sign-in
    await p.newDevice('usb'); await p.locator('#acct-add').click(); await until(async () => (await keys.count()) === 2, 'a second passkey in the list (' + (await acct(p)) + ')');
    has(await keys.nth(1).innerText(), /Security key/, 'named by its kind'); has(await who(p), /2 passkeys/, 'the count');
    // "Add a phone or security key" asks the browser for a passkey away from this computer
    await p.evaluate(() => { const c = navigator.credentials, f = c.create.bind(c); c.create = (o) => { window.__asked = { att: o.publicKey.authenticatorSelection.authenticatorAttachment, hints: o.publicKey.hints }; return f(o); }; });
    await p.locator('#acct-phone').click(); await until(async () => /already holds a passkey/.test(await acct(p)), 'the security key has its passkey already');
    const asked = await p.evaluate(() => window.__asked); ok(asked.att === 'cross-platform' && asked.hints.join() === 'hybrid,security-key', 'the request says so: ' + JSON.stringify(asked));
    await keys.first().locator('button').click(); has(await acct(p), /can then no longer open the account/, 'the warning'); await keys.first().locator('button').click();
    await until(async () => await p.locator('#acct-in').isVisible(), 'removing the passkey of this sign-in signs out');
    await p.locator('#acct-in').click(); await until(async () => (await p.locator('#acct-on').isVisible()) && /Signed in as Ann/.test(await who(p)) && (await keys.count()) === 1, 'the security key signs in; it is the only passkey left');
    has(await keys.first().innerText(), /Security key · this sign-in/, 'the list');
    const q = await open(t, { passkey: true }); await q.locator('#acct-open').click(); await q.locator('#acct-name').fill('ann'); await q.locator('#acct-create').click();
    await until(async () => /taken/.test(await acct(q)), 'the name is taken');
    await p.locator('#acct-del').click(); has(await acct(p), /cannot be undone/, 'the warning'); await p.locator('#acct-del').click();
    await until(async () => await p.locator('#acct-in').isVisible(), 'deleted');
    await p.locator('#acct-in').click(); await until(async () => /no account here/.test(await acct(p)), 'the passkey opens nothing any more');
    await q.locator('#acct-create').click(); await until(async () => /Signed in as ann/.test(await who(q)), 'the name is free again');
  },
  'saved games: kept with the account on the server, gone from the browser after signing out, back after signing in': async (t) => {
    const p = await open(t, { passkey: true }), list = p.locator('#glist li:not(.empty)'), sub = () => p.locator('#games-sub').innerText();
    await newBot(p, { size: 5 }); await play(p, [12]); await play(p, [7]); await endGame(p); // (a game in progress keeps the board; resigned, the page is whole)
    await until(async () => (await list.count()) === 1, 'the game in the list'); has(await sub(), /this browser only · sign in to keep them/, 'kept here, with the hint');
    ok((await p.locator('#acct-open').innerText()) === 'Sign in', 'the button at the top');
    await signUp(p, 'Oto'); ok((await p.locator('#acct-open').innerText()) === 'Oto', 'the button shows the account');
    await until(async () => /saved to your account/.test(await sub()) && (await list.count()) === 1, 'the game moved to the account (' + (await sub()) + ')');
    await newBot(p, { size: 5 }); await play(p, [6]); await play(p, [17]); await play(p, [11]); await endGame(p);
    await until(async () => (await list.count()) === 2, 'a second game, saved to the account');
    const kept = await p.evaluate(async () => (await (await fetch('/api/games', { headers: { Authorization: 'Bearer ' + localStorage.getItem('sgo-session') } })).json()).games.map((g) => g.turns).sort().join());
    ok(kept === '2,3', 'the server holds both games, with their turns (' + kept + ')');
    await p.locator('#acct-open').click(); await p.locator('#acct-out').click(); await until(async () => await p.locator('#acct-in').isVisible(), 'signed out'); await p.locator('#acctdlg-close').click();
    await until(async () => (await list.count()) === 0 && /this browser only/.test(await sub()), 'the account\'s games left this browser');
    ok((await p.evaluate(() => JSON.parse(localStorage.getItem('sgo-arena-games-v1') || '[]').length)) === 0, 'nothing of them is kept here');
    await p.locator('#acct-open').click(); await p.locator('#acct-in').click(); await until(async () => await p.locator('#acct-on').isVisible(), 'signed in'); await p.locator('#acctdlg-close').click();
    await until(async () => (await list.count()) === 2 && /saved to your account/.test(await sub()), 'the games are back from the server');
    await list.first().locator('[data-act="del"]').click(); await list.first().locator('[data-act="del"]').click();
    await until(async () => (await list.count()) === 1, 'one deleted'); await p.reload(); await until(async () => (await list.count()) === 1, 'and it stays deleted after a reload');
  },
  'another browser: a one-time link from the signed-in page gives it its own passkey': async (t) => {
    const p = await open(t, { passkey: true }); await signUp(p, 'Quin');
    await p.locator('#acct-open').click(); await p.locator('#acct-link').click(); await until(async () => await p.locator('#acct-keybox').isVisible(), 'the link is shown (' + (await acct(p)) + ')');
    const link = await p.locator('#acct-keytext').innerText(); has(link, /^http:\/\/localhost:\d+\/\?link=[0-9A-Z]{16}$/, 'the link'); has(await p.locator('#acct-keynote').innerText(), /For a Google passkey, open it in Chrome/, 'the note names Chrome');
    ok(await p.locator('#acct-qr svg').isVisible() && (await p.locator('#acct-qr svg').getAttribute('viewBox')) === '0 0 41 41', 'the link as a QR code to scan');
    const q = await open(t, { passkey: true, path: link.slice(link.indexOf('?')) });
    await until(async () => await q.locator('#acctdlg').isVisible() && (await q.locator('#acct-linkcode').inputValue()).length === 16, 'the other browser opens the account dialog with the code'); ok(!/link=/.test(q.url()), 'the address is cleaned');
    await q.locator('#acct-linkuse').click(); await until(async () => (await q.locator('#acct-on').isVisible()) && /Signed in as Quin · .*2 passkeys/.test(await who(q)), 'it is signed in, with the second passkey (' + (await acct(q)) + ')');
    has(await q.locator('#acct-keys li').nth(1).innerText(), /this sign-in/, 'its passkey is the one of this sign-in');
    await p.locator('#acct-keydone').click(); await p.locator('#acctdlg-close').click(); await p.locator('#acct-open').click(); await until(async () => /2 passkeys/.test(await who(p)), 'the first browser sees the new passkey when the dialog is opened again');
    const r = await open(t, { passkey: true, path: link.slice(link.indexOf('?')) }); await r.locator('#acct-linkuse').click(); await until(async () => /wrong, used, or older/.test(await acct(r)), 'the link works once');
    await q.locator('#acct-out').click(); await until(async () => await q.locator('#acct-in').isVisible(), 'signed out'); await q.locator('#acct-in').click(); await until(async () => await q.locator('#acct-on').isVisible(), 'its own passkey signs it in again');
  },
  'a recovery key: made with the passkey, it opens the account on another device and replaces what was lost': async (t) => {
    const p = await open(t, { passkey: true }), q = await open(t, { passkey: true });
    await signUp(p, 'Kay'); await p.locator('#acct-open').click(); has(await who(p), /no recovery key/, 'none at first');
    await p.locator('#acct-reckey').click(); await until(async () => await p.locator('#acct-keybox').isVisible(), 'the key is shown (' + (await acct(p)) + ')');
    const key = await p.locator('#acct-keytext').innerText(); has(key, /^(\w{4}-){15}\w{4}$/, 'the key');
    has(await who(p), /recovery key set/, 'the account says so'); await p.locator('#acct-keydone').click(); ok(!(await p.locator('#acct-keybox').isVisible()) && (await p.locator('#acct-keytext').innerText()) === '', 'put away');
    // another device, without the passkey
    await q.locator('#acct-open').click(); await q.locator('#acct-in').click(); await until(async () => /passkey/i.test(await acct(q)) && !/Waiting/.test(await acct(q)), 'no passkey here');
    await q.locator('#acct-lost').click(); await q.locator('#acct-key').fill('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA'); await q.locator('#acct-recover').click();
    await until(async () => /recovery key is wrong/.test(await acct(q)), 'a wrong key is refused');
    ok((await q.locator('#acct-name').inputValue()) === '', 'no name is asked for');
    await q.locator('#acct-key').fill(key.toLowerCase()); await q.locator('#acct-recover').click();
    await until(async () => /Signed in as Kay/.test(await who(q)) && await q.locator('#acct-keybox').isVisible(), 'recovered (' + (await acct(q)) + ')');
    const key2 = await q.locator('#acct-keytext').innerText(); ok(key2 !== key && /^(\w{4}-){15}\w{4}$/.test(key2), 'a new key is shown'); has(await q.locator('#acct-keynote').innerText(), /old passkeys and the old recovery key no longer work/, 'the note');
    await p.reload(); await p.locator('#acct-open').click(); await until(async () => await p.locator('#acct-in').isVisible(), 'the first device is signed out');
    await p.locator('#acct-in').click(); await until(async () => /no account here/.test(await acct(p)), 'its passkey opens nothing any more');
    await q.locator('#acct-keydone').click(); await q.locator('#acct-out').click(); await until(async () => await q.locator('#acct-in').isVisible(), 'signed out');
    await q.locator('#acct-in').click(); await until(async () => (await q.locator('#acct-on').isVisible()) && /Signed in as Kay/.test(await who(q)), 'the new passkey signs in');
  },
  'a rated game: two accounts are paired, the referee rates the resignation, the ratings change': async (t) => {
    const A = await open(t, { passkey: true }), B = await open(t, { passkey: true }), C = await open(t);
    await signUp(A, 'Eve'); await signUp(B, 'Bob');
    await seekRated(A); await until(async () => /Looking for an opponent · rated · 5×5 · clock 3\+5/.test(await st(A)), 'Eve looks for a rated game');
    // a player without an account sees the game as rated and cannot take it
    await C.locator('#new-open').click(); await C.locator('#vsseg [data-vs="person"]').click(); await C.locator('#pmseg [data-pm="join"]').click();
    await until(async () => /Eve \(1500\?\).*rated/s.test(await C.locator('#on-list').innerText()), 'the open game shows the account and "rated"');
    await C.locator('#on-list button[data-join]').first().click(); await until(async () => /rated\. Sign in/.test(await C.locator('#on-status2').innerText()), 'no seat without an account');
    ok(/Looking/.test(await st(A)), 'Eve still looks');
    // a casual seeker of the same board and clock is not paired with a rated one
    const D = await open(t); await D.locator('#new-open').click(); await D.locator('#vsseg [data-vs="person"]').click(); await D.locator('#pmseg [data-pm="find"]').click();
    await D.locator('#size-5').click(); await D.locator('#clockseg [data-clock="3+5"]').click(); await until(async () => !(await D.locator('#on-seek').isDisabled()), 'the connection'); await D.locator('#on-seek').click();
    await sleep(2500); ok(/Looking/.test(await st(A)) && /Looking/.test(await st(D)), 'rated and casual searches do not meet'); await D.locator('#on-status .on-cancel').click();
    await seekRated(B);
    await until(async () => /rated · playing Bob \(1500\?\)/.test(await st(A)) && /rated · playing Eve \(1500\?\)/.test(await st(B)), 'the rated game, with names and ratings (' + (await st(A)) + ' | ' + (await st(B)) + ')');
    await turn(A, B, 12, 7); await turn(A, B, 6, 8);
    await B.locator('#resign').click(); await B.locator('#resign').click();
    await until(async () => /your rating 1500\? → \d+\? \(\+\d+\)/.test(await st(A)) && /your rating 1500\? → \d+\? \(−\d+\)/.test(await st(B)), 'both pages show the rating change (' + (await st(A)) + ' | ' + (await st(B)) + ')');
    has(await msg(A), /Bob.*resigned: you win/, 'the result on the winner\'s page');
    await A.locator('#acct-open').click(); await until(async () => /5×5 1[6-9]\d\d\? \(1 game\)/.test(await who(A)), 'the account holds the new rating (' + (await who(A)) + ')');
    await A.locator('#board-open').click(); await until(async () => /Nobody yet/.test(await A.locator('#board-list').innerText()), 'the leaderboard lists settled ratings only');
  },
  'watching a rated game: the names and ratings, the referee\'s clocks, the resignation': async (t) => {
    const A = await open(t, { passkey: true }), B = await open(t, { passkey: true });
    await signUp(A, 'Uma'); await signUp(B, 'Vic'); await seekRated(A); await seekRated(B);
    await until(async () => /rated · playing/.test(await st(A)) && /rated · playing/.test(await st(B)), 'the rated game');
    const W = await open(t); await W.locator('#watch-open').click();
    await until(async () => /(Uma|Vic) \(1500\?\) – (Uma|Vic) \(1500\?\)/.test(await W.locator('#watch-list').innerText()), 'the game in the list, with the ratings');
    has(await W.locator('#watch-list').innerText(), /5×5 · clock 3\+5 · rated/, 'and "rated"');
    await W.locator('#watch-list button[data-watch]').click();
    await until(async () => /^Watching (Uma – Vic|Vic – Uma)/.test(await st(W)), 'watching (' + (await st(W)) + ')');
    const top = (await W.locator('#pl-b').innerText()) + ' | ' + (await W.locator('#pl-w').innerText());
    has(top, /Uma \(1500\?\)/, 'Uma with her rating'); has(top, /Vic \(1500\?\)/, 'Vic with his');
    await until(async () => (await W.locator('#clk-b').isVisible()) && (await W.locator('#clk-w').isVisible()), 'both clocks, from the referee');
    has(await W.locator('#clk-b').innerText(), /^[23]:\d\d$/, 'a clock'); ok(!/run/.test(await W.locator('#clk-b').getAttribute('class')), 'still while the players choose');
    await turn(A, B, 12, 7);
    await until(async () => (await rows(W)) === 1, 'the turn on the spectator\'s page');
    await B.locator('#resign').click(); await B.locator('#resign').click();
    await until(async () => /Vic resigned: Uma wins/.test(await msg(W)), 'the resignation (' + (await msg(W)) + ')');
    ok(!/run/.test(await W.locator('#clk-b').getAttribute('class')) && !/run/.test(await W.locator('#clk-w').getAttribute('class')), 'the clocks stand');
  },
  'a rated game: the count both players agree to is the referee\'s result too': async (t) => {
    const A = await open(t, { passkey: true }), B = await open(t, { passkey: true });
    await signUp(A, 'Fay'); await signUp(B, 'Gus'); await seekRated(A); await seekRated(B);
    await until(async () => /rated · playing/.test(await st(A)) && /rated · playing/.test(await st(B)), 'paired');
    for (const [a, b] of [[12, 7], [6, 8], [11, 13], [2, 2], [17, 16]]) await turn(A, B, a, b);
    await A.locator('#endbtn').click();
    await until(async () => /Click a group/.test(await A.locator('#sc-body').innerText()) && /Click a group/.test(await B.locator('#sc-body').innerText()), 'the count on both pages', 60000);
    await A.locator('#sc-agree').click(); await B.locator('#sc-agree').click();
    await until(async () => /Game over/.test(await msg(A)) && /Game over/.test(await msg(B)), 'the agreed end');
    await until(async () => /your rating 1500\? → /.test(await st(A)) && /your rating 1500\? → /.test(await st(B)), 'the ratings changed (' + (await st(A)) + ')');
    const up = (s) => /\(\+/.test(s), won = (m) => /you win|You win/.test(m), drawn = /draw/.test(await msg(A));
    if (!drawn) ok(up(await st(A)) === won(await msg(A)) && up(await st(B)) === won(await msg(B)) && up(await st(A)) !== up(await st(B)), 'the page\'s winner is the referee\'s winner (' + (await msg(A)) + ' | ' + (await st(A)) + ')');
  },
  'find opponent, rated: players more than 150 points apart are still paired, with their ratings shown': async (t) => {
    const H = await open(t, { passkey: true }), I = await open(t, { passkey: true }), J = await open(t, { passkey: true });
    await signUp(H, 'Hal'); await signUp(I, 'Ivy'); await signUp(J, 'Jon'); await seekRated(H); await seekRated(I);
    await until(async () => /rated · playing/.test(await st(H)) && /rated · playing/.test(await st(I)), 'paired');
    await turn(H, I, 12, 7); await I.locator('#resign').click(); await I.locator('#resign').click();
    await until(async () => /your rating 1500\? → \d+/.test(await st(H)), 'Hal\'s rating rose');
    const gap = +/→ (\d+)/.exec(await st(H))[1] - 1500; ok(gap > 150, 'Hal is now more than 150 points from a newcomer (' + gap + ')');
    await H.locator('#acct-open').click(); await until(async () => /5×5 1[6-9]/.test(await who(H)), 'Hal\'s account has the rating'); await H.locator('#acctdlg-close').click();
    await seekRated(H); await until(async () => /Looking/.test(await st(H)), 'Hal looks again');
    await seekRated(J); // Hal is outside Jon's first window of 150 points; the windows widen by 60 points a second
    await until(async () => /rated · playing Hal \(1[6-9]\d\d\?\)/.test(await st(J)) && /rated · playing Jon \(1500\?\)/.test(await st(H)), 'paired once the window reached Hal (' + (await st(J)) + ')', 30000);
  },
  'a rated game: leaving before the first turn aborts it, and nothing is rated': async (t) => {
    const A = await open(t, { passkey: true }), B = await open(t, { passkey: true });
    await signUp(A, 'Cat'); await signUp(B, 'Dan'); await seekRated(A); await seekRated(B);
    await until(async () => /rated · playing/.test(await st(A)) && /rated · playing/.test(await st(B)), 'paired');
    await B.context().close(); t.pages.splice(t.pages.indexOf(B), 1);
    await until(async () => /aborted/.test(await msg(A)), 'the referee aborts the game', 40000);
    has(await st(A), /aborted, nothing changed/, 'the status');
    await A.locator('#acct-open').click(); has(await who(A), /no rated games yet/, 'no rating changed');
  },
};
