// The nets (needs web/nets/): a game against g60 PNash, the coach of assisted mode, Analyse game and AI assist; a 19×19 net.
const { ok, has, until, sleep, open, msg, rows, click, free, play, newBot, sandbox, endGame, record } = require('./lib.cjs');
module.exports = {
  'a turn against g60; the coach rates a move; Analyse game after the game': async (t) => {
    const p = await open(t);
    await p.locator('#new-open').click(); await p.locator('#size-9').click(); await p.locator('#ladder button[data-id="g60 PNash"]').click();
    if ((await p.locator('#t-train').getAttribute('aria-pressed')) !== 'true') await p.locator('#t-train').click();
    await p.locator('#new').click(); await sleep(500);
    const i = await free(p, [40]); await click(p, i); has(await msg(p), /selected/, 'assisted mode selects first');
    await p.locator('#ask').click();
    await until(async () => /winning chance/i.test(await p.locator('#coach').innerText()), 'the coach\'s answer', 180000);
    const r0 = await rows(p); await click(p, i); await until(async () => (await rows(p)) > r0, 'the turn against the net', 180000);
    for (const j of [22, 58]) { const r = await rows(p), k = await free(p, [j]); await click(p, k); await click(p, k); await until(async () => (await rows(p)) > r, 'a turn', 180000); }
    await p.locator('#endbtn').click(); await until(async () => /Click a group/.test(await p.locator('#sc-body').innerText()), 'the count', 120000);
    has(await p.locator('#sc-body').innerText(), /The net g60 played the position out \d+ times|marked as random playouts judge them/, 'the count says who judged (the net, or the playouts alone when the net took over forty seconds)');
    await p.locator('#sc-agree').click(); await until(async () => /Game over/.test(await msg(p)), 'the count as the site marked it is agreed: the game is over');
    // Analyse game: one button (there is no separate Analysis). The analysis is a view of the page: its panel at the right
    // of the board in the place of Your games, the marks in the turn list, the evaluation bar, and on the board each
    // side's top moves at the position on view as numbered stones
    ok((await p.locator('#anabtn').count()) === 0 && (await p.locator('#reviewbtn').isVisible()), 'a finished game offers Analyse game, and no other analysis button');
    has(await p.locator('#reviewbtn').innerText(), /^Analyse game$/, 'the button');
    ok(await p.locator('.games').isVisible(), 'Your games on view before');
    await p.locator('#reviewbtn').click(); has(await p.locator('#reviewbtn').innerText(), /^Exit analysis$/, 'pressed: the same button leaves the analysis');
    ok((await p.locator('#fgapanel').isVisible()) && (await p.locator('#fga-stop').isVisible()), 'the panel, with Stop while the coach analyses');
    ok(!(await p.locator('.games').isVisible()), 'Your games is gone while the analysis is on view');
    await until(async () => (await p.locator('#fga-stop').isHidden()) && /Black: [\s\S]*White: /.test(await p.locator('#fgasum-body').innerText()), 'the full-game analysis', 300000);
    ok((await p.locator('#fgapanel svg.fgagraph').count()) === 1 && (await p.locator('#fga-more').isHidden()), 'its graph of Black\'s winning chance; every turn is analysed: no Continue');
    { const pn = await p.locator('#fgapanel').boundingBox(), b = await p.locator('#board').boundingBox(), lg = await p.locator('.log').boundingBox();
      ok(pn.x >= b.x + b.width && pn.y < b.y + b.height && lg.y >= pn.y + pn.height, 'the panel at the right of the board, above the turns'); }
    ok(!(await p.locator('#coach').isVisible()) && !(await p.locator('#ana').isVisible()), 'no banner under the board');
    const eb = p.locator('#evalbar'); ok(await eb.isVisible(), 'the evaluation bar');
    await until(async () => !(await eb.getAttribute('class')).includes('wait') && (await eb.getAttribute('title') || '').startsWith('Game over'), 'the end of the game: the result', 8000);
    ok((await p.locator('#marks .fgag').count()) === 0, 'no top moves where the game is over');
    await p.locator('#rp-prev').click(); await until(async () => (await p.locator('#marks .fgag').count()) > 0, 'the turn before: the numbered stones of both sides\' top moves', 8000);
    await until(async () => !(await eb.getAttribute('class')).includes('wait') && /Black’s winning chance \d+%/.test(await eb.getAttribute('title') || ''), 'the bar\'s value there');
    { const e = await eb.boundingBox(), b = await p.locator('#board').boundingBox(), v = +(await eb.getAttribute('aria-valuenow'));
      ok(e.x + e.width <= b.x && b.x - (e.x + e.width) < 12 && Math.abs(e.height - b.height) < 2, 'at the left of the board, as tall');
      await until(async () => { const f = await p.locator('#eb-fill').boundingBox(); return Math.abs(f.y + f.height - (e.y + e.height)) < 2 && Math.abs(f.height / e.height - v / 100) < 0.03; }, 'in black from the bottom', 3000); }
    { const g = await p.evaluate(() => { const e = document.querySelector('#marks .fgag'), r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, n: e.textContent }; });
      has(g.n, /^[1-3]{1,2}$/, 'a numbered stone');
      ok(await p.locator('#fgatip').isHidden(), 'no winning chance shown before the pointer is on one');
      await p.mouse.move(g.x, g.y); await until(async () => p.locator('#fgatip').isVisible(), 'the pointer on it: its winning chance', 3000);
      has(await p.locator('#fgatip').innerText(), /(Black|White) [1-3] · [A-J]\d: wins \d+%\s*if (White|Black) (plays [A-J]\d|passes), (White|Black)’s 1/, 'the chance when the other side plays its first choice');
      await p.mouse.move(2, 2); await until(async () => p.locator('#fgatip').isHidden(), 'gone with the pointer', 3000); }
    await p.locator('#fga-exit').click();
    ok(!(await p.locator('#fgapanel').isVisible()) && (await p.locator('.games').isVisible()) && !(await eb.isVisible()) && (await p.locator('#marks .fgag').count()) === 0 && (await p.locator('#turns .rvb').count()) === 0, 'Exit analysis: the page as it was');
    has(await p.locator('#reviewbtn').innerText(), /^Analyse game$/, 'the button again');
    await p.locator('#reviewbtn').click(); ok((await p.locator('#fga-stop').isHidden()) && (await p.locator('#fgapanel svg.fgagraph .gl').count()) === 1 && (await p.locator('#marks .fgag').count()) > 0, 'pressed again: the analysis is kept, on view at once');
  },
  'the evaluation bar for a player who is White: Black\'s share from the top; Analyse game on 11×11 with its own net; a sandbox\'s analysis follows its line': async (t) => {
    const p = await open(t), load = async (rec) => { await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec); await p.locator('#loadgo').click(); };
    const done = (ms) => until(async () => (await p.locator('#fgapanel').isVisible()) && (await p.locator('#fga-stop').isHidden()) && (await p.locator('#fga-more').isHidden()), 'the analysis', ms);
    await load('SGo 9x9, with checkmate, decoherence and two double passes to end. Black: g60. White: you.\n1 E5 C3\n2 D5 C4');
    await p.locator('#reviewbtn').click(); const eb = p.locator('#evalbar'); await done(240000);
    await until(async () => (await eb.isVisible()) && !(await eb.getAttribute('class')).includes('wait'), 'the bar\'s value');
    ok((await eb.getAttribute('class')).includes('top'), 'the user is White: White\'s side at the bottom, Black\'s at the top');
    await until(async () => { const e = await eb.boundingBox(), f = await p.locator('#eb-fill').boundingBox(); return Math.abs(f.y - e.y) < 2; }, 'Black\'s share drawn from the top', 3000);
    ok((await p.locator('#marks .fgag').count()) > 0, 'a record that stops in play: the top moves at its last position too');
    await load('SGo 11x11, with checkmate, decoherence and two double passes to end. Black: you. White: g60.\n1 F6 D4\n2 E6 D5');
    ok(!(await p.locator('#fgapanel').isVisible()) && (await p.locator('.games').isVisible()), 'another game on view: its page, not the analysis of the one before');
    await p.locator('#reviewbtn').click(); await done(300000);
    ok(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /g40-11x/.test(r.name))), 'by the 11×11 net');
    // a sandbox: Analyse game follows the line (a turn played, a turn taken back), and AI assist stands aside meanwhile
    await sandbox(p, 9); const turn = async (a, b) => { const r = await rows(p); await click(p, a); await click(p, b); await until(async () => (await rows(p)) > r, 'a turn of the sandbox'); };
    await turn(40, 30); await turn(22, 58);
    ok(await p.locator('#assist').isVisible(), 'AI assist is offered in the sandbox');
    await p.locator('#reviewbtn').click(); await done(240000);
    ok(!(await p.locator('#assist').isVisible()), 'not while the game analysis is on view');
    has(await p.locator('#fga-head').innerText(), /turn 2/i, 'the last turn on view'); const g2 = await p.locator('#marks .fgag').count(); ok(g2 > 0, 'the top moves at the position in play');
    await turn(31, 50); await until(async () => /turn 3/i.test(await p.locator('#fga-head').innerText()), 'the new turn on view');
    await done(240000); ok((await p.locator('#fgapanel svg.fgagraph .gl').count()) === 1 && (await p.locator('#marks .fgag').count()) > 0, 'a turn played: analysed by itself');
    await p.locator('#sb-undo').click(); await done(240000);
    ok((await p.locator('#fgapanel').isVisible()) && /turn 2/i.test(await p.locator('#fga-head').innerText()) && (await p.locator('#marks .fgag').count()) > 0, 'a turn taken back: the analysis of the turns before it stays');
    await p.locator('#fga-exit').click(); ok((await p.locator('#assist').isVisible()) && !(await p.locator('#fgapanel').isVisible()), 'Exit analysis: AI assist again');
  },
  'training on 9×9: AI assist shows the coach\'s moves for the side being chosen, turn after turn': async (t) => {
    const p = await open(t); await sandbox(p, 9);
    const a = p.locator('#assist'); ok((await a.isVisible()) && !(await a.isDisabled()), 'the AI assist button');
    ok(!(await p.locator('#ana').isVisible()), 'nothing shown before it is pressed');
    await a.click(); has(await a.innerText(), /AI assist on/, 'the button says it is on');
    await until(async () => /winning chance/i.test(await p.locator('#ana').innerText()), 'the assist at the first turn', 240000);
    has(await p.locator('#ana-head').innerText(), /AI assist · turn 1/i, 'its head');
    ok((await p.locator('#marks .anaspot.ab').count()) > 0, 'Black\'s moves on the board');
    await click(p, 40); await until(async () => (await p.locator('#marks .anaspot.aw').count()) > 0, 'White\'s moves once Black has chosen');
    await click(p, 30); await until(async () => (await rows(p)) === 1, 'the turn');
    await until(async () => /AI assist · turn 2/i.test(await p.locator('#ana-head').innerText()) && /winning chance/i.test(await p.locator('#ana').innerText()), 'the assist at the second turn', 240000);
    await a.click(); ok(!(await p.locator('#ana').isVisible()), 'off again');
  },
  'bots play from here on 9×9: g60 against itself by default (the top net without the GPU), a net turn after turn': async (t) => {
    const p = await open(t); await sandbox(p, 9);
    ok((await p.locator('#sb-bot').inputValue()) === 'g60 PNash' && (await p.locator('#sb-bot option').count()) > 1, 'g60 PNash, one bot for both colors');
    await p.locator('#sb-bots').click();
    await until(async () => (await rows(p)) >= 2, 'two turns of g60 against itself', 240000);
    has(await p.locator('#turns .row').first().innerText(), /[A-T]\d+|pass/, 'its turns in the list');
    await p.locator('#sb-bots').click(); has(await p.locator('#sb-bots').innerText(), /^Bots play from here$/, 'stopped');
  },
  'training on 19×19: AI assist asks the last net of the 19×19 line; back on 9×9 the coach\'s own net answers': async (t) => {
    const p = await open(t); await sandbox(p, 19);
    const a = p.locator('#assist'); ok((await a.isVisible()) && !(await a.isDisabled()), 'the AI assist button on 19×19');
    await a.click(); await until(async () => /winning chance/i.test(await p.locator('#ana').innerText()), 'the assist on 19×19', 300000);
    ok((await p.locator('#marks .anaspot.ab').count()) > 0, 'Black\'s moves on the board');
    ok(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /g31-19/.test(r.name))), 'the 19×19 net was fetched');
    await click(p, 180); await click(p, 200); await until(async () => (await rows(p)) === 1, 'a turn on 19×19');
    await until(async () => /AI assist · turn 2/i.test(await p.locator('#ana-head').innerText()) && /winning chance/i.test(await p.locator('#ana').innerText()), 'the assist at the second turn', 300000);
    await sandbox(p, 9);
    await until(async () => /AI assist · turn 1/i.test(await p.locator('#ana-head').innerText()) && /winning chance/i.test(await p.locator('#ana').innerText()), 'the assist on 9×9 after 19×19', 240000);
  },
  'on a GPU the opponent and the coach share their net, and asking the coach while the bot thinks does not stop the GPU; two nets are held, a third takes the place of the older': async (t) => {
    // a GPU of the test's own: every net made on it is noted, with each device given back; a round on a device given back fails, as on a real one
    const p = await open(t, { size: 9, init: () => { // (9×9 at first: the 11×11 net is not loaded yet)
      window.ZGPU_TEST_MS = 1e9; window.__gpu = { made: [], gone: [] };
      const fake = { adapter: async () => ({}), create: async (zn, mb, side) => { side = side || 9; const N = side * side, id = window.__gpu.made.push(side) - 1; let dead = false;
        return { gpu: true, side, maxBatch: mb, destroy: () => { dead = true; window.__gpu.gone.push(id); },
          run: (x, nb) => new Promise((res, rej) => setTimeout(() => (dead ? rej(new Error('the device was destroyed')) : res({ logits: new Float32Array(nb * 2 * (N + 1)), value: new Float32Array(nb) })), 30)) }; } };
      Object.defineProperty(window, 'ZGpu', { configurable: true, get: () => fake, set: () => {} }); // (the page's own is not taken)
    } });
    const gpu = () => p.evaluate(() => ({ made: window.__gpu.made.length, gone: window.__gpu.gone.filter((id) => id > 0).length })), toast = () => p.locator('#toast').innerText().catch(() => '');
    await p.locator('#new-open').click(); await p.locator('#size-9').click();
    await until(async () => !/no fast GPU/.test(await p.locator('#search-hint').innerText()), 'the GPU is found: no warning on the search');
    has(await p.locator('#gpu-status').innerText(), /^WebGPU ok\./, 'and New game says WebGPU is ok');
    await p.locator('#ladder button[data-id="g60 PNash"]').click(); if ((await p.locator('#t-train').getAttribute('aria-pressed')) !== 'true') await p.locator('#t-train').click();
    await p.locator('#new').click(); await sleep(300);
    // each turn: a point is selected, the coach is asked, and the move is played at once: the coach's search of that
    // question goes on while the bot thinks about the next turn
    for (const j of [40, 22, 58]) { const r = await rows(p), k = await free(p, [j]); await click(p, k); await p.locator('#ask').click(); await sleep(150); await click(p, k);
      await until(async () => (await rows(p)) > r, 'a turn against g60 on the GPU', 60000); }
    let g = await gpu(); ok(g.made === 2 && g.gone === 0, 'the opponent and the coach use the one net on the GPU (after the probe\'s), never taken from under either: ' + JSON.stringify(g));
    ok(!/GPU stopped/.test(await toast()), 'the GPU did not "stop"');
    // a second net is held beside it; a third takes the place of the one used longest ago, once its rounds are back
    await endGame(p); await p.locator('#new-open').click(); await p.locator('#size-11').click(); await p.locator('#ladder button[data-id="g40 PNash"]').click(); await p.locator('#new').click(); await sleep(300);
    await play(p, [60], 60000); g = await gpu(); ok(g.made === 3 && g.gone === 0, 'the 11×11 net beside it: ' + JSON.stringify(g));
    await endGame(p); await p.locator('#new-open').click(); await p.locator('#size-19').click(); await p.locator('#ladder button[data-id="g4 PNash"]').click(); await p.locator('#new').click(); await sleep(300);
    await play(p, [180], 60000); { const w = await p.evaluate(() => window.__gpu); ok(w.made.length >= 4 && w.made.length - w.gone.length === 2 && (w.gone.includes(1) || w.gone.includes(2)) && !w.gone.includes(w.made.length - 1), 'a third net (19×19; the size\'s click may start a game against another of its nets first): the GPU holds two, the one used longest ago given back (the 9×9 one, or the 11×11 one while the coach still searched on the 9×9 one), never the new one: ' + JSON.stringify(w)); }
    await endGame(p); await p.locator('#new-open').click(); await p.locator('#size-9').click(); ok(!/no fast GPU/.test(await p.locator('#search-hint').innerText()) && !/GPU stopped/.test(await toast()), 'and the GPU is still in use');
  },
  'the search: 400 simulations for g60, in the bot\'s name, its record and after a reload; none for a Monte Carlo agent; without a GPU every choice, with a warning': async (t) => {
    const p = await open(t, { size: 9 });
    await p.locator('#new-open').click(); await p.locator('#size-9').click(); await p.locator('#ladder button[data-id="g60 PNash"]').click();
    ok(await p.locator('#search-field').isVisible(), 'a net has the Search choice');
    await until(async () => /WebGPU not available|no GPU detected|Too slow|could not be tried/.test(await p.locator('#gpu-status').innerText()), 'New game says the nets run on the processor, and why');
    ok(await p.locator('#searchseg button[data-sims="1600"]').isVisible() && await p.locator('#searchseg button[data-sims="400"]').isVisible(), 'without a GPU: 100, 400 and 1600');
    has(await p.locator('#search-hint').innerText(), /no fast GPU.*may be very slow/, 'with a warning');
    await p.locator('#searchseg button[data-sims="400"]').click();
    has(await p.locator('#search-hint').innerText(), /At 400:/, 'and the hint its time');
    await p.locator('#new').click(); await sleep(300);
    has(await p.locator('#pl-w').innerText(), /g60 PNash \(400 sims\)/, 'the game is against g60 at 400');
    await play(p, [40], 120000);
    has(await record(p), /White: g60PNashs400\./, 'the record names it g60PNashs400');
    await p.reload(); await until(async () => /g60 PNash \(400 sims\)/.test(await p.locator('#pl-w').innerText()), 'after a reload, the same bot');
    await endGame(p); await p.locator('#new-open').click(); ok(await p.locator('#searchseg button[data-sims="400"]').getAttribute('aria-checked') === 'true', 'and the same choice');
    await p.locator('#size-5').click(); await p.locator('#ladder button[data-id="mc26"]').click(); ok(!(await p.locator('#search-field').isVisible()), 'a Monte Carlo agent (5×5) has none'); has(await p.locator('#opp-detail').innerText(), /^mc26: the paper’s Monte Carlo agent\./, 'and its line under the list');
  },
  'a net whose 8-bit file is missing is read from the full file': async (t) => {
    const p = await open(t, { size: 9 }); let asked = 0, full = 0; // (9×9 at first: the 11×11 net is not loaded yet)
    await p.route('**/nets/g40-11x.q8.txt*', (r) => { asked++; return r.fulfill({ status: 404, body: 'not found' }); }); // (11×11: a net the page has not loaded yet; ?v=: the file's hash)
    p.on('request', (r) => { if (/\/nets\/g40-11x\.txt(\?v=[0-9a-f]{12})?$/.test(r.url())) full++; });
    await p.locator('#new-open').click(); await p.locator('#size-11').click(); await p.locator('#ladder button[data-id="g40 PNash"]').click(); await p.locator('#new').click();
    const i = await free(p, [40]); await click(p, i);
    await until(async () => (await rows(p)) === 1, 'the turn against the net', 120000);
    ok(asked >= 1 && full >= 1, 'the 8-bit file was asked for (' + asked + '), then the full one (' + full + ')');
  },
  'the site offline: the service worker keeps the page, with its script, and a game against a bot plays': async (t) => {
    const p = await open(t, { sw: true });
    await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); // (the second load is the worker's)
    await p.waitForFunction(() => !!navigator.serviceWorker.controller && /Turn \d/.test(document.getElementById('msg').textContent), null, { timeout: 30000 });
    await p.context().setOffline(true); await p.reload();
    await p.waitForFunction(() => /Turn \d|Game over|Loaded|Replay/.test(document.getElementById('msg').textContent), null, { timeout: 30000 });
    ok(await p.evaluate(() => !!window.SGO_STANDALONE), 'the page came back with the site\'s script');
    await newBot(p, { size: 5, bot: 'mc26' }); const r0 = await rows(p); await click(p, 12); await until(async () => (await rows(p)) > r0, 'a turn against a bot, offline');
  },
  'an 11×11 game against g40 PNash of the 11×11 line, unrated, with its earlier generations and no Monte Carlo agent; the net answers a move': async (t) => {
    const p = await open(t);
    await p.locator('#new-open').click(); await p.locator('#size-11').click();
    const ids = await p.locator('#ladder .rung').evaluateAll((bs) => bs.map((b) => b.getAttribute('data-id') + ':' + b.querySelector('.elo').textContent));
    ok(ids.join(' ') === 'g40 PNash:— g36 PNash:— g32 PNash:— g28 PNash:— g24 PNash:— g20 PNash:— g16 PNash:— g12 PNash:— g8 PNash:— g4 PNash:—', 'the PNash bots, every fourth generation, unrated, and no Monte Carlo agent (' + ids.join(' ') + ')');
    await p.locator('#ladder button[data-id="g40 PNash"]').click(); ok(!(await p.locator('#opp-detail').isVisible()), 'no line under the list');
    await p.locator('#new').click(); await sleep(500);
    await play(p, [60], 240000); ok((await rows(p)) === 1, 'the net answered the first move');
    ok(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /nets\/g40-11x/.test(r.name))), 'by the net of sgoz11x (g40-11x)');
  },
  'the 9×9 opponents: the PNash bots every fourth generation, unrated; the word PNash explains itself on a hover; g60 PNash draws its move from its double oracle\'s mix': async (t) => {
    const p = await open(t);
    await p.locator('#new-open').click(); await p.locator('#size-9').click();
    const ids = await p.locator('#ladder .rung').evaluateAll((bs) => bs.map((b) => b.getAttribute('data-id') + ':' + b.querySelector('.elo').textContent));
    ok(ids.join(' ') === 'g60 PNash:— g56 PNash:— g52 PNash:— g48 PNash:— g44 PNash:— g40 PNash:— g36 PNash:— g32 PNash:— g28 PNash:— g24 PNash:— g20 PNash:— g16 PNash:— g12 PNash:— g8 PNash:— g4 PNash:—', 'the list: every fourth generation, unrated, no Monte Carlo agent (' + ids.join(' ') + ')');
    await p.locator('#ladder button[data-id="g60 PNash"]').click(); ok(!(await p.locator('#opp-detail').isVisible()), 'no line under the list');
    { const w = p.locator('#ladder button[data-id="g60 PNash"] .pn'); ok((await w.innerText()) === 'PNash', 'the word PNash in the list');
      await w.hover(); await until(async () => await p.locator('.pnpop').isVisible(), 'its popup on a hover', 5000);
      has(await p.locator('.pnpop').innerText(), /PNash: pseudo-Nash[\s\S]*mixing search[\s\S]*draws its move from the mix/, 'what PNash means');
      await p.mouse.move(5, 5); await until(async () => !(await p.locator('.pnpop').isVisible()), 'gone when the pointer leaves', 5000); }
    has(await p.locator('#ladder button[data-id="g60 PNash"]').innerText(), /PNash net/, 'its kind');
    await p.locator('#new').click(); await sleep(500);
    await play(p, [40], 180000); await sleep(300);
    ok(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /nets\/g60-9x/.test(r.name))), 'the net of the 9×9 line trained under the game\'s rules (g60-9x)');
    const bl = await p.evaluate((k) => { const a = JSON.parse(localStorage.getItem(k) || '[]'); return a[0] && a[0].bl; }, 'sgo-arena-games-v1');
    ok(Array.isArray(bl) && bl.length === 1 && / mix3 /.test(bl[0]), 'its move: the double oracle (mix3): ' + JSON.stringify(bl));
  },
  'a 13×13 game against g40 PNash of the 13×13 line, unrated, with its earlier generations; the net answers a move': async (t) => {
    const p = await open(t);
    await p.locator('#new-open').click(); await p.locator('#size-13').click();
    const ids = await p.locator('#ladder .rung').evaluateAll((bs) => bs.map((b) => b.getAttribute('data-id') + ':' + b.querySelector('.elo').textContent));
    ok(ids.join(' ') === 'g40 PNash:— g36 PNash:— g32 PNash:— g28 PNash:— g24 PNash:— g20 PNash:— g16 PNash:— g12 PNash:— g8 PNash:— g4 PNash:—', 'the PNash bots, every fourth generation, unrated (' + ids.join(' ') + ')');
    await p.locator('#ladder button[data-id="g40 PNash"]').click(); ok(!(await p.locator('#opp-detail').isVisible()), 'no line under the list');
    await p.locator('#new').click(); await sleep(500);
    await play(p, [84], 240000); ok((await rows(p)) === 1, 'the net answered the first move');
    ok(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /nets\/g40-13/.test(r.name))), 'by the 13×13 net');
  },
  'a 19×19 game against a net of the 19×19 line: its nets every fourth generation, unrated, no Monte Carlo agent; the net answers a move': async (t) => {
    const p = await open(t);
    await p.locator('#new-open').click(); await p.locator('#size-19').click();
    const ids = await p.locator('#ladder .rung').evaluateAll((bs) => bs.map((b) => b.getAttribute('data-id') + ':' + b.querySelector('.elo').textContent));
    ok(!(await p.locator('#size-hint').count()), 'no hint under the boards');
    ok(ids.join(' ') === 'g31 PNash:— g28 PNash:— g24 PNash:— g20 PNash:— g16 PNash:— g12 PNash:— g8 PNash:— g4 PNash:—', 'the nets of the line, unrated, and nothing else (' + ids.join(' ') + ')');
    await p.locator('#ladder button[data-id="g4 PNash"]').click(); ok(!(await p.locator('#opp-detail').isVisible()), 'no line under the list');
    await p.locator('#new').click(); await sleep(500);
    await play(p, [180], 240000); ok((await rows(p)) === 1, 'the net answered the first move');
    ok(await p.evaluate(() => document.querySelectorAll('#stones circle.face').length) >= 2, 'both stones on the board');
    has(await msg(p), /Turn 2/, 'and the game goes on'); ok(!/stopped|could not/.test(await msg(p)), 'no error');
  },
  'the log of the moves of a net: the numbers of each move, kept in the record of the game (bl); no draw under the floor of 5%': async (t) => {
    const p = await open(t);
    await p.locator('#new-open').click(); await p.locator('#size-11').click(); await p.locator('#ladder button[data-id="g40 PNash"]').click(); await p.locator('#new').click(); await sleep(500);
    await play(p, [60], 180000); await play(p, [38], 180000); await sleep(300);
    const bl = await p.evaluate((k) => { const a = JSON.parse(localStorage.getItem(k) || '[]'); return a[0] && a[0].bl; }, 'sgo-arena-games-v1');
    ok(Array.isArray(bl) && bl.length === 2, 'two lines (' + JSON.stringify(bl) + ')');
    ok(bl.every((l, i) => new RegExp('^t' + (i + 1) + ' W (gpu|cpu) s\\d+ v-?\\d\\.\\d\\d mix3 pass\\d\\.\\d{3}/\\d\\.\\d{3} \\S* (drawn|repeat|answers-pass|decided-\\w+) (pass|[A-L]\\d+)$').test(l)), 'each: turn, color, GPU or CPU, simulations, value, mixed, the pass, the top moves, why, the move');
    ok(bl.every((l) => { const f = l.split(' '), mv = f[f.length - 1], why = f[f.length - 2], top = f[f.length - 3].split(',').filter(Boolean).map((q) => q.split(':'));
      if (why !== 'drawn') return true; const e = top.find((q) => q[0] === mv);
      return e ? +e[1] >= 0.05 : top.length === 5 && top.every((q) => +q[1] >= 0.05); }), 'a move drawn from the mix has a share of 5% at least (the floor)');
  },
  'a net that gives no numbers (NaN weights) is said to have stopped; its move is not made a pass': async (t) => {
    const p = await open(t, { size: 9 }), fs = require('fs'), path = require('path'); // (9×9 at first: the 11×11 net is not loaded yet)
    const zn = Buffer.from(fs.readFileSync(path.join(__dirname, '..', 'web', 'nets', 'g40-11x.txt'), 'utf8'), 'base64');
    for (let i = 32; i + 1 < zn.length; i += 2) { zn[i] = 0x00; zn[i + 1] = 0x7e; } // every weight a NaN (half precision)
    const body = zn.toString('base64');
    await p.route('**/nets/g40-11x*', (r) => r.fulfill({ status: 200, contentType: 'text/plain', body }));
    await p.locator('#new-open').click(); await p.locator('#size-11').click(); await p.locator('#ladder button[data-id="g40 PNash"]').click(); await p.locator('#new').click(); await sleep(500);
    const i = await free(p, [60]); await click(p, i);
    await until(async () => /stopped: the net gave no numbers/.test(await p.locator('body').innerText()), 'the bot said it stopped', 120000);
    ok((await rows(p)) === 0, 'no turn played (no silent pass)');
  },
  'a move made while the net is still downloading is kept, and played when the net has loaded': async (t) => {
    const p = await open(t, { size: 9 }); // (9×9 at first: the 11×11 net is not loaded yet)
    await p.route('**/nets/g40-11x*', async (r) => { await sleep(2500); await r.continue(); }); // a slow download (11×11: a net the page has not loaded yet)
    await p.locator('#new-open').click(); await p.locator('#size-11').click(); await p.locator('#ladder button[data-id="g40 PNash"]').click(); await p.locator('#new').click();
    await sleep(300); has(await p.locator('#ai-text').innerText().catch(() => '') + ' ' + await msg(p), /Loading g40/, 'the net is loading');
    const i = await free(p, [40]); await click(p, i);
    await until(async () => (await rows(p)) === 1, 'the turn, once the net has loaded', 120000);
  },
  'zen mode in assisted mode: a third small button asks the coach, and the answer shows on the right': async (t) => {
    const p = await open(t, { zen: true }); await p.setViewportSize({ width: 1600, height: 900 }); // room beside the board: the buttons are a column there
    await p.locator('#new-open').click(); await p.locator('#size-9').click(); await p.locator('#ladder button[data-id="g60 PNash"]').click();
    if ((await p.locator('#t-train').getAttribute('aria-pressed')) !== 'true') await p.locator('#t-train').click();
    await p.locator('#new').click(); await sleep(500);
    const i = await free(p, [40]); await click(p, i);
    ok(await p.evaluate(() => document.body.classList.contains('zen')), 'the click selects the point and enters zen mode'); ok((await rows(p)) === 0, 'nothing played yet');
    const a = p.locator('#zen-ask'); ok((await a.isVisible()) && !(await a.isDisabled()), 'the Ask coach button, with the other two'); has(await a.innerText(), /^Ask coach \(Alt\+A\) · 2 left$/, 'two questions, and its keys');
    const ab = await a.boundingBox(), rb = await p.locator('#zen-rules').boundingBox(), xb = await p.locator('#zen-exit').boundingBox(), bb = await p.locator('#board').boundingBox();
    const tb = await p.locator('#zen-title').boundingBox(), sb = await p.locator('#zen-stamps').boundingBox();
    ok(tb.y + tb.height <= ab.y && ab.y + ab.height <= rb.y && rb.y + rb.height <= xb.y && xb.y + xb.height <= sb.y && Math.abs(ab.x - rb.x) < 2 && ab.x >= bb.x + bb.width && Math.abs((tb.y + sb.y + sb.height) / 2 - 450) < 12, 'the three in a column at mid height, beside the board, under the title (Stamps last)');
    await p.keyboard.press('a'); await sleep(300); has(await a.innerText(), /2 left/, 'a bare A asks nothing');
    await p.keyboard.press('Alt+a');
    await until(async () => /winning chance/i.test(await p.locator('#coach').innerText()), 'the coach\'s answer, asked with Alt+A', 180000);
    const cb = await p.locator('#coach').boundingBox(); ok((await p.locator('#coach').isVisible()) && cb.x + cb.width > 1500 && cb.y >= xb.y + xb.height && cb.y + cb.height <= 900, 'on the right, under the buttons');
    has(await a.innerText(), /^Ask coach \(Alt\+A\) · 1 left$/, 'one question left');
    await p.keyboard.press('Alt+w'); ok((await p.locator('#fired').isVisible()) && !(await p.locator('#coach').isVisible()), 'Alt+W: the rules banner takes its place');
    await p.keyboard.press('Alt+w'); ok(await p.locator('#coach').isVisible(), 'and gives it back');
    await a.click(); has(await a.innerText(), /^No questions left$/, 'the button asks too: no question left');
  },
};
