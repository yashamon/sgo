// Online play between two browsers on the local game server.
const { ok, has, until, sleep, open, msg, rows, board, click, pair, turn, record, banks, clockOf } = require('./lib.cjs');
const kinds = async (p) => { const o = { 1: 0, 2: 0, 3: 0 }; for (const k of Object.values((await board(p)).occ)) o[k]++; return o; };
const st = (p) => p.locator('#on-status').innerText();
// Find opponent with the given board and clock
async function seek(p, o = {}) {
  await p.locator('#new-open').click(); await p.locator('#vsseg [data-vs="person"]').click(); await p.locator('#pmseg [data-pm="find"]').click();
  await p.locator('#size-' + (o.size || 9)).click(); await p.locator('#clockseg [data-clock="' + (o.clock || 'none') + '"]').click();
  await until(async () => !(await p.locator('#on-seek').isDisabled()), 'the connection'); await p.locator('#on-seek').click();
}
module.exports = {
  'a sandbox over an online game: the game goes on underneath, and Back returns to it as it stands': async (t) => {
    const H = await open(t), G = await open(t); await pair(H, G, { size: 5 });
    await turn(H, G, 12, 7);
    await click(H, 6); // H's move is sealed
    await H.locator('#rp-sandbox').click(); await until(async () => H.locator('#sandbar').isVisible(), 'H in the sandbox');
    has(await H.locator('#sb-label').innerText(), /from your online game, after turn 1\. It goes on meanwhile: exit the sandbox to make your move/, 'the label');
    await click(H, 0); await click(H, 4); await until(async () => (await rows(H)) === 2, 'a turn of the sandbox');
    await click(G, 18); await until(async () => (await rows(G)) === 2, 'the online turn, on G');
    await until(async () => /Turn 2 has been played: exit the sandbox to make your move/.test(await H.locator('#sb-label').innerText()), 'H is told, in the sandbox');
    ok(await H.locator('#sandbar').isVisible(), 'H stays in the sandbox');
    await H.locator('#sb-back').click(); await until(async () => !(await H.locator('#sandbar').isVisible()), 'back');
    const b = (await board(H)).occ; ok((await rows(H)) === 2 && b[6] === '1' && b[18] === '2' && !(0 in b) && !(4 in b), 'the online game with its turn 2, not the sandbox: ' + JSON.stringify(b));
    await turn(H, G, 10, 14); ok((await rows(H)) === 3, 'play goes on');
  },
  'find opponent: two players who look for the same game are paired; others wait; cancel': async (t) => {
    const A = await open(t), B = await open(t), C = await open(t);
    await seek(A, { size: 5 }); await until(async () => /Looking for an opponent · 5×5/.test(await st(A)), 'A looks');
    await seek(C, { size: 9 }); await until(async () => /Looking for an opponent · 9×9/.test(await st(C)), 'C looks for another board');
    await sleep(1500); ok(/Looking/.test(await st(A)) && /Looking/.test(await st(C)), 'different boards are not paired');
    await B.locator('#new-open').click(); await B.locator('#vsseg [data-vs="person"]').click(); await B.locator('#pmseg [data-pm="find"]').click();
    await until(async () => /Looking now: .*5×5.*9×9|Looking now: .*9×9.*5×5/.test(await B.locator('#on-note').innerText()), 'the dialog tells who is looking');
    await B.locator('#size-5').click(); await B.locator('#on-seek').click();
    await until(async () => /playing/.test(await st(A)) && /playing/.test(await st(B)), 'A and B in a game');
    has(await A.locator('#pl-b').innerText(), /^You/, 'A is Black on its page'); has(await B.locator('#pl-b').innerText(), /^You/, 'B is Black on its page');
    await turn(A, B, 12, 7);
    ok(/Looking/.test(await st(C)), 'C still looks');
    await C.locator('#on-status .on-cancel').click(); await sleep(400); ok(!/Looking|is open/.test(await st(C)), 'C cancelled');
    const D = await open(t); await D.locator('#new-open').click(); await D.locator('#vsseg [data-vs="person"]').click(); await D.locator('#pmseg [data-pm="join"]').click();
    await until(async () => /No open games right now/.test(await D.locator('#on-list').innerText()), 'the list, loaded: no game is left open');
  },
  'find opponent: two who start at the same moment meet; a third waits for a fourth': async (t) => {
    const P = []; for (let i = 0; i < 4; i++) P.push(await open(t));
    for (const p of P.slice(0, 3)) { await p.locator('#new-open').click(); await p.locator('#vsseg [data-vs="person"]').click(); await p.locator('#pmseg [data-pm="find"]').click(); await p.locator('#size-5').click();
      await until(async () => !(await p.locator('#on-seek').isDisabled()), 'the connection'); }
    await Promise.all(P.slice(0, 3).map((p) => p.locator('#on-seek').click()));
    const playing = async () => { const s = await Promise.all(P.map(st)); return s.map((x) => /playing/.test(x)); };
    await until(async () => (await playing()).filter(Boolean).length === 2, 'two of the three in a game', 30000);
    await sleep(2500); let now = await playing(); ok(now.filter(Boolean).length === 2, 'still two in a game');
    const lone = P[now.slice(0, 3).indexOf(false)]; has(await st(lone), /Looking/, 'the third still looks');
    await seek(P[3], { size: 5 });
    await until(async () => (await playing()).every(Boolean), 'all four in games', 30000);
    const two = P.filter((p) => p !== lone && p !== P[3]); await turn(two[0], two[1], 12, 7); await turn(lone, P[3], 6, 8);
  },
  'invite and join: each player is Black on its own board; the count is agreed': async (t) => {
    const H = await open(t), G = await open(t); await pair(H, G, { size: 5 });
    has(await H.locator('#pl-b').innerText(), /^You/, 'the host is Black on its page'); has(await G.locator('#pl-b').innerText(), /^You/, 'the guest is Black on its page');
    for (const [a, b] of [[12, 7], [6, 8], [11, 13], [2, 2], [17, 16], [1, 3]]) await turn(H, G, a, b);
    const h = await kinds(H), g = await kinds(G); ok(h[1] === g[2] && h[2] === g[1] && h[3] === g[3], 'the two boards are mirror images in the colors');
    await H.locator('#endbtn').click();
    await until(async () => /Click a group/.test(await H.locator('#sc-body').innerText()) && /Click a group/.test(await G.locator('#sc-body').innerText()), 'the count on both pages', 60000);
    ok((await H.locator('#marks .deadx').count()) === (await G.locator('#marks .deadx').count()), 'the same dead stones on both pages');
    await H.locator('#sc-agree').click(); await G.locator('#sc-agree').click();
    await until(async () => /Game over/.test(await msg(H)) && /Game over/.test(await msg(G)), 'the agreed end on both pages');
    const swap = (r) => r.split('\n').slice(1).map((l) => { const m = /^(\d+) (\S+) (\S+)$/.exec(l); return m ? m[1] + ' ' + m[3] + ' ' + m[2] : l.replace(/([BW])\+/, (x, c) => (c === 'B' ? 'W' : 'B') + '+'); }).join('|');
    ok((await record(H)).split('\n').slice(1).join('|') === swap(await record(G)), 'the two records are mirror images');
  },
  'a count can be disputed once online too: after play resumes, End game is gone on both pages, and two pseudo passes end the game counted as it stands': async (t) => {
    const H = await open(t), G = await open(t); await pair(H, G, { size: 5 });
    for (const [a, b] of [[12, 7], [6, 8]]) await turn(H, G, a, b);
    await H.locator('#endbtn').click();
    await until(async () => /Click a group/.test(await H.locator('#sc-body').innerText()) && /Click a group/.test(await G.locator('#sc-body').innerText()), 'the count on both pages', 60000);
    await G.locator('#sc-resume').click(); await until(async () => /click a point/.test(await msg(H)) && /click a point/.test(await msg(G)), 'play resumed on both pages');
    ok(!(await H.locator('#endbtn').isVisible()) && !(await G.locator('#endbtn').isVisible()), 'End game is no longer offered on either page');
    const pass2 = async () => { const r0 = await rows(H); await H.locator('#pass').click(); await G.locator('#pass').click(); await until(async () => ((await rows(H)) > r0 && (await rows(G)) > r0) || (/Game over/.test(await msg(H)) && /Game over/.test(await msg(G))), 'a double pass'); };
    await pass2(); ok(!/Game over/.test(await msg(H)), 'one double pass: play goes on');
    await pass2();
    await until(async () => /Game over/.test(await msg(H)) && /Game over/.test(await msg(G)), 'the end on both pages');
    has(await msg(H), /counted as it stands/, 'counted as it stands: ' + (await msg(H))); has(await msg(G), /counted as it stands/, 'on both pages');
    ok(!(await H.locator('#scorebox').isVisible()) && !(await G.locator('#scorebox').isVisible()), 'no count opened');
  },
  'watching: a third browser finds the game in the list and follows its turns, its count and its end': async (t) => {
    const H = await open(t), G = await open(t), W = await open(t); await pair(H, G, { size: 5, clock: '3+5' });
    await turn(H, G, 12, 7);
    const hn = await H.evaluate(() => window.SGO_STANDALONE.name()), gn = await G.evaluate(() => window.SGO_STANDALONE.name());
    await W.locator('#watch-open').click();
    await until(async () => (await W.locator('#watch-list button[data-watch]').count()) === 1, 'the game in the list');
    const row = await W.locator('#watch-list').innerText(); ok(row.includes(hn + ' – ' + gn), 'the players, the host first: ' + row); has(row, /5×5 · clock 3\+5 · casual/, 'the board and the clock');
    await W.locator('#watch-list button[data-watch]').click();
    await until(async () => (await rows(W)) === 1 && (await st(W)).startsWith('Watching ' + hn + ' – ' + gn), 'the game on the spectator\'s page (' + (await st(W)) + ')');
    const same = async () => JSON.stringify((await board(W)).occ) === JSON.stringify((await board(H)).occ);
    ok(await same(), 'the host\'s board'); ok((await W.locator('#pl-b').innerText()).includes(hn) && (await W.locator('#pl-w').innerText()).includes(gn), 'the host is Black');
    ok(!(await W.locator('#play').isVisible()) && !(await W.locator('#pass').isVisible()) && !(await W.locator('#resign').isVisible()) && !(await W.locator('#endbtn').isVisible()), 'a spectator has no moves');
    await until(async () => /1 watching/.test(await st(H)) && /1 watching/.test(await st(G)), 'the players see that one is watching');
    await until(async () => (await W.locator('#clk-b').isVisible()) && (await W.locator('#clk-w').isVisible()), 'both clocks');
    has(await W.locator('#clk-b').innerText(), /^[23]:\d\d$/, 'Black\'s clock'); const wb = await W.locator('#clk-b').innerText(), ww = await W.locator('#clk-w').innerText();
    ok(!/run/.test(await W.locator('#clk-b').getAttribute('class')) && !/run/.test(await W.locator('#clk-w').getAttribute('class')), 'both still while the players choose');
    await click(H, 6); await sleep(2500);
    has(await msg(W), /both are choosing/, 'nothing of the seal (' + (await msg(W)) + ')'); ok((await rows(W)) === 1, 'no turn yet');
    ok((await W.locator('#clk-b').innerText()) === wb && (await W.locator('#clk-w').innerText()) === ww, 'the clocks as they were at the start of the turn');
    await W.locator('#clk-b').hover(); await until(async () => W.locator('.pnpop').isVisible(), 'the clock\'s popup', 5000); has(await W.locator('.pnpop').innerText(), /^Clock 3\+5[\s\S]*stays still while the players choose[\s\S]*both show the time used/, 'what a spectator\'s clock shows'); await W.mouse.move(5, 5);
    await click(G, 8);
    await until(async () => (await rows(W)) === 2 && (await same()), 'the turn, once both have revealed');
    has(await W.locator('#last').innerText(), new RegExp(hn + ' B2 · ' + gn + ' D2'), 'the turn\'s line');
    await click(W, 0); await sleep(300); ok((await rows(W)) === 2 && !/selected|You play/.test(await msg(W)), 'a click on the board plays nothing');
    await H.locator('#endbtn').click();
    await until(async () => /Click a group/.test(await H.locator('#sc-body').innerText()) && /Click a group/.test(await G.locator('#sc-body').innerText()), 'the count', 60000);
    await until(async () => /^Counting/.test(await msg(W)) && /The players mark the dead stones/.test(await W.locator('#sc-body').innerText()), 'the count on the spectator\'s page');
    ok(!(await W.locator('#sc-agree').isVisible()) && !(await W.locator('#sc-resume').isVisible()), 'to read, not to answer');
    ok((await W.locator('#marks .deadx').count()) === (await H.locator('#marks .deadx').count()), 'the same dead stones');
    await H.locator('#sc-agree').click(); await until(async () => (await W.locator('#sc-body').innerText()).includes(hn + ' agrees'), 'who agrees');
    await G.locator('#sc-agree').click();
    await until(async () => /Game over/.test(await msg(H)) && /Game over/.test(await msg(W)), 'the agreed end');
    const mh = /a draw|by (\d+)/.exec(await msg(H)), mw = /a draw|by (\d+)/.exec(await msg(W)); ok(mh && mw && mh[0] === mw[0], 'the same count: ' + (await msg(H)) + ' | ' + (await msg(W)));
    ok(/you win/.test(await msg(H)) ? (await msg(W)).includes(hn + ' wins') : /wins by/.test(await msg(H)) ? (await msg(W)).includes(gn + ' wins') : true, 'and the same winner');
    await W.locator('#watch-open').click(); await until(async () => /No games are being played/.test(await W.locator('#watch-list').innerText()), 'a finished game leaves the list');
    await W.locator('#watchdlg-close').click(); await W.locator('#on-status .on-unwatch').click();
    await until(async () => !/Watching/.test(await st(W).catch(() => '')) && /Turn 1/.test(await msg(W)) && (await W.locator('#pass').isVisible()), 'Stop watching: back to a game of one\'s own');
  },
  'a move sealed before a reload stays this turn\'s move: no other can be chosen in its place': async (t) => {
    const A = await open(t), B = await open(t); await pair(A, B, { size: 5 }); await turn(A, B, 12, 7);
    await click(A, 6); await sleep(600); // A's move is sealed; B has not moved
    await A.reload(); await until(async () => /playing/.test(await st(A).catch(() => '')), 'A is back in the game');
    has(await msg(A), /You play B2 · waiting/, 'and its move is still the move of this turn');
    await click(A, 8); await sleep(600); // (another point: before, this sealed a second move, and the game stopped as "a sealed move was changed")
    await click(B, 16); await until(async () => (await rows(A)) === 2 && (await rows(B)) === 2, 'the turn is played');
    const occ = (await board(A)).occ; ok(6 in occ && !(8 in occ), 'with the move sealed before the reload: ' + JSON.stringify(Object.keys(occ)));
    ok(!/sealed move|stops here/.test(await st(A) + (await st(B)) + (await msg(B))), 'and nobody is accused');
    await turn(A, B, 18, 2);
  },
  'a sealed turn is not taken back: a count asked for after the other move was revealed stops a casual game': async (t) => {
    // B's page is changed: where it should reveal its sealed move, it asks for a count instead (it has seen A's move by then)
    const A = await open(t), B = await open(t, { init: () => { const send = WebSocket.prototype.send; WebSocket.prototype.send = function (d) {
      try { if (window.__hold && typeof d === 'string' && d.charAt(0) === '{') { const m = JSON.parse(d);
        if (m.t === 'p' && m.p && m.p.rv && m.p.ck && m.p.rv.k === m.p.ck.k) { m.p.sc = { k: m.p.rv.k, v: 0, d: '', ok: false }; m.p.rv = null; d = JSON.stringify(m); } } } catch (e) {}
      return send.call(this, d); }; } });
    await pair(A, B, { size: 5 }); await turn(A, B, 12, 7);
    await B.evaluate(() => { window.__hold = true; });
    await click(A, 6); await click(B, 8);
    await until(async () => /asked for a count after seeing your move/.test(await st(A)), 'A\'s page refuses the count and stops the game');
    ok((await rows(A)) === 1 && (await A.locator('#scorebox').isHidden()), 'A is not taken into a count, and the turn is not played again: ' + (await rows(A)) + ' turns, ' + (await msg(A)));
  },
  'the rules banner: a rule number shows its rule on hover and opens it in the rules sheet on a click': async (t) => {
    const H = await open(t), G = await open(t); await pair(H, G, { size: 5 });
    await turn(H, G, 1, 0); await turn(H, G, 5, 12); // the guest's stone in the corner is taken
    await until(async () => /what the rules did: 4\.1a/.test(await H.locator('#fired-open').innerText()), 'the banner\'s line names the rule');
    await H.locator('#fired-open').click(); const line = H.locator('#fired-list li').first(); await until(async () => await line.isVisible(), 'a click on it opens the banner');
    const num = line.locator('.rn'); ok((await num.innerText()) === '4.1a', 'the capture rule leads the line (' + (await line.innerText()) + ')');
    ok((await H.locator('.rulepop:visible').count()) === 0, 'no popup by itself');
    await num.hover(); await until(async () => (await H.locator('.rulepop:visible').count()) === 1, 'the popup on hover');
    has(await H.locator('.rulepop').innerText(), /4 · CAPTURE AND CAPTURE RESOLUTION[\s\S]*captured on this turn when one of 4\.1, 4\.2, 4\.3 holds[\s\S]*4\.1\s*G is trapped on this turn, and no stone placed next to G on this turn is red[\s\S]*4\.1a\s*No black stone next to G is trapped on this turn/i, 'the section, how its rules combine, and the rule');
    await H.mouse.move(5, 5); await until(async () => (await H.locator('.rulepop:visible').count()) === 0, 'gone when the pointer leaves');
    await num.click(); await until(async () => await H.locator('#sheet #r-4\\.1a.hit').isVisible(), 'a click opens the rule in the sheet');
    ok((await H.locator('.rulepop:visible').count()) === 0, 'and the popup is away');
    await H.locator('#sheet-close').click();
    await G.locator('#fired-open').click(); const inl = G.locator('#fired-list .rref').first();
    if (await inl.count()) { const r = await inl.innerText(); await inl.click(); await until(async () => await G.locator('#sheet .rl.hit').isVisible(), 'a number inside the sentence opens its rule too'); has(await G.locator('#sheet .rl.hit b').innerText(), new RegExp('^' + r.replace('.', '\\.') + '$'), 'the rule named'); }
  },
  'the invite link, the attention mark, a resignation': async (t) => {
    const H = await open(t, { clipboard: true });
    await H.locator('#new-open').click(); await H.locator('#vsseg [data-vs="person"]').click(); await H.locator('#pmseg [data-pm="invite"]').click(); await H.locator('#on-create').click();
    await until(async () => (await H.locator('#on-status .on-link').count()) > 0, 'the invite link button');
    await H.locator('#on-status .on-link').click(); await sleep(300);
    const link = await H.evaluate(() => navigator.clipboard.readText()); has(link, /\?join=[0-9a-z]{6}$/, 'the link');
    const G = await open(t, { path: link.slice(link.indexOf('?')) });
    await until(async () => /playing/.test(await H.locator('#on-status').innerText()) && /playing/.test(await G.locator('#on-status').innerText()), 'the game joined by the link');
    ok(!/join=/.test(G.url()), 'the address is cleaned');
    await H.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); });
    await click(G, 60); await sleep(1500); ok((await H.title()) === 'SGo (alpha)', 'no mark for the opponent\'s move: nothing tells of it before my own');
    await click(H, 20); await until(async () => (await rows(H)) > 0 && (await rows(G)) > 0, 'the first turn');
    await until(async () => /Your turn/.test(await H.title()), 'the mark of the next turn in the title of the tab in the background');
    await H.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }); await sleep(200); ok((await H.title()) === 'SGo (alpha)', 'the mark goes when the tab is looked at');
    await G.locator('#resign').click(); await G.locator('#resign').click();
    await until(async () => /resigned: you win/.test(await msg(H)) && /you resigned/.test(await msg(G)), 'the resignation on both pages');
    const S = await open(t, { path: '?join=zzzzzz' }); await until(async () => /No game/.test(await S.locator('#on-status').innerText()), 'the answer to a dead link', 20000);
  },
  'the clock by the server\'s stamps: both pages hold the same times, whatever a page\'s own clock says; the opponent\'s clock shows still until the turn is revealed': async (t) => {
    const H = await open(t, { clock: true }), G = await open(t, { clock: true }); await pair(H, G, { clock: '3+5' });
    await sleep(1500); const r0 = await rows(H); await click(H, 20); await sleep(400);
    { const hm = await clockOf(H, '#clk-b'), ho = await clockOf(H, '#clk-w'), go = await clockOf(G, '#clk-w'); // (each page shows its player as Black)
      ok(!hm.run && /^2:5\d$/.test(hm.text), 'the host\'s clock stopped at its move: ' + hm.text); ok(!ho.run && ho.text === '3:00', 'the guest\'s on the host\'s page: still, at 3:00');
      ok(!go.run && go.text === '3:00', 'the host\'s on the guest\'s page: still at 3:00, though the host has played: ' + JSON.stringify(go));
      has(await G.locator('#ai-text').innerText(), / is choosing$/, 'and the guest\'s page says the host is choosing: nothing of the seal before the guest\'s own move');
      ok(!(await G.locator('#ai .meter').isVisible()), 'no meter'); has(await H.locator('#ai-text').innerText(), / is choosing$/, 'the host, its move in, sees the guest choosing'); }
    await G.clock.fastForward(30000); await sleep(1200);
    { const gm = await clockOf(G, '#clk-b'); ok(gm.run && /^2:2\d$/.test(gm.text), 'the guest\'s own clock, by its own measure, 30 s ahead: ' + gm.text); }
    await click(G, 60); // the guest's own clock is now 30 s ahead
    await until(async () => (await rows(H)) > r0 && (await rows(G)) > r0, 'turn 1'); await sleep(700);
    { const ho = await clockOf(H, '#fc-opt'); ok(!ho.run && /^3:0\d$/.test(ho.text), 'after the reveal, the guest\'s clock on the host\'s page: the time it used, by the server\'s stamps, and the increment: ' + ho.text); }
    let h = await banks(H), g = await banks(G); ok(h.server && g.server, 'the server\'s stamps are in use');
    ok(h.my === g.op && h.op === g.my, 'the same times on both pages after turn 1 (' + JSON.stringify(h) + ' ' + JSON.stringify(g) + ')');
    ok(g.my > 180000 - 12000 + 5000, 'the guest paid the real seconds, not its own clock\'s thirty');
    await H.locator('#endbtn').click(); await until(async () => /Click a group/.test(await G.locator('#sc-body').innerText()) && /Click a group/.test(await H.locator('#sc-body').innerText()), 'the count', 120000); await sleep(1000); // (on 9×9 without a GPU the net's estimate can take its forty seconds)
    h = await banks(H); g = await banks(G); ok(h.my === g.op && h.op === g.my, 'the same times on both pages during the count (' + JSON.stringify(h) + ' ' + JSON.stringify(g) + ')');
    const hc = h, gc = g; await H.locator('#sc-resume').click(); await until(async () => /click a point/.test(await msg(G)), 'play resumed'); await sleep(500);
    await turn(H, G, 24, 56); await sleep(700);
    h = await banks(H); g = await banks(G); ok(h.my === g.op && h.op === g.my, 'the same times on both pages after the resumption (' + JSON.stringify([hc, h, gc, g]) + ')');
    ok(Math.abs((hc.my - h.my) - (gc.my - g.my)) < 1000, 'the host offered the count and resumed play itself: the count is charged to nobody (6.5; ' + JSON.stringify([hc, h, gc, g]) + ')');
    await G.reload(); await until(async () => /playing/.test(await G.locator('#on-status').innerText()), 'the guest back after a reload');
    await turn(H, G, 30, 50); await sleep(700);
    h = await banks(H); g = await banks(G); ok(h.my === g.op && h.op === g.my, 'the same times on both pages after a reload');
  },
  'out of time: a player who stays away loses; a page that left is claimed': async (t) => {
    let H = await open(t, { clock: true }), G = await open(t, { clock: true }); await pair(H, G, { clock: '3+5' });
    await click(H, 20); await sleep(300); await G.clock.fastForward(4 * 60000); // the guest's time passes
    await until(async () => /you win on time/.test(await msg(H)) && /wins on time/.test(await msg(G)), 'the flag on both pages');
    has(await record(H), /Result: B\+time\.$/, 'the record');
    H = await open(t, { clock: true }); G = await open(t, { clock: true }); await pair(H, G, { clock: '3+5' });
    await click(H, 40); await sleep(300); await G.context().close(); t.pages.splice(t.pages.indexOf(G), 1);
    await H.clock.runFor(3 * 60000 + 6000); await until(async () => /you win on time/.test(await msg(H)), 'the claim after the grace');
  },
  'a seal after the time is up loses, by the server\'s stamp (slow)': async (t) => {
    const H = await open(t), G = await open(t, { clock: true }); await pair(H, G, { clock: '3+5' });
    await click(H, 20); await sleep(300);
    await G.clock.pauseAt(new Date(Date.now() + 500)); // the guest's page stops counting its own time
    let out = null; await until(async () => { out = await H.evaluate(() => { try { const r = JSON.parse(localStorage.getItem('sgo-arena-online-v1')); return r && r.clk && r.sv && r.sv.t0 && r.clk.ts ? r.clk.ts + r.clk.op : null; } catch (e) { return null; } }); return out !== null; }, 'the start of the turn by the server\'s stamps, on the host\'s page');
    await sleep(Math.max(0, out - Date.now())); // the guest's time runs out (the host's page shows the guest's clock still, as at the start of the turn)
    ok((await H.locator('#clk-w').innerText()) === '3:00', 'the guest\'s clock on the host\'s page: still 3:00');
    await sleep(1700); await click(G, 60); // sealed about two seconds late: after the second of tolerance, before the host's claim at three
    await until(async () => /you win on time/.test(await msg(H)), 'the host\'s win by the late seal', 20000);
    await until(async () => /wins on time/.test(await msg(G)), 'the guest\'s page agrees', 20000);
  },
};
