// The nets (needs web/nets/): a game against g48, the coach of assisted mode, the review and the analysis; a 19×19 net.
const { ok, has, until, sleep, open, msg, rows, click, free, play } = require('./lib.cjs');
module.exports = {
  'a turn against g48; the coach rates a move; review and analysis after the game': async (t) => {
    const p = await open(t);
    await p.locator('#new-open').click(); await p.locator('#size-9').click(); await p.locator('#ladder button[data-id="g48"]').click();
    if ((await p.locator('#t-train').getAttribute('aria-pressed')) !== 'true') await p.locator('#t-train').click();
    await p.locator('#new').click(); await sleep(500);
    const i = await free(p, [40]); await click(p, i); has(await msg(p), /selected/, 'assisted mode selects first');
    await p.locator('#ask').click();
    await until(async () => /winning chance/i.test(await p.locator('#coach').innerText()), 'the coach\'s answer', 180000);
    const r0 = await rows(p); await click(p, i); await until(async () => (await rows(p)) > r0, 'the turn against the net', 180000);
    for (const j of [22, 58]) { const r = await rows(p), k = await free(p, [j]); await click(p, k); await click(p, k); await until(async () => (await rows(p)) > r, 'a turn', 180000); }
    await p.locator('#endbtn').click(); await until(async () => /Click a group/.test(await p.locator('#sc-body').innerText()), 'the count', 120000);
    has(await p.locator('#sc-body').innerText(), /The net g48 played the position out \d+ times|marked as random playouts judge them/, 'the count says who judged (the net, or the playouts alone when the net took over twenty seconds)');
    await p.locator('#sc-agree').click(); await sleep(800);
    if (!/Game over/.test(await msg(p))) return; // the net did not agree to the count: nothing more to check here
    await p.locator('#reviewbtn').click(); await sleep(1000);
    await p.locator('#rp-prev').click(); await sleep(300);
    if (await p.locator('#anabtn').isVisible()) { await p.locator('#anabtn').click(); await until(async () => /%/.test(await p.locator('#ana').innerText()), 'the analysis', 240000); }
  },
  'a 19×19 game against a net of the 19×19 line: its nets every fourth generation, unrated, no Monte Carlo agent; the net answers a move': async (t) => {
    const p = await open(t);
    await p.locator('#new-open').click(); await p.locator('#size-19').click();
    const ids = await p.locator('#ladder .rung').evaluateAll((bs) => bs.map((b) => b.getAttribute('data-id') + ':' + b.querySelector('.elo').textContent));
    ok(ids.join(' ') === 'g31:— g28:— g24:— g20:— g16:— g12:— g8:— g4:—', 'the nets of the line, unrated, and nothing else (' + ids.join(' ') + ')');
    has(await p.locator('#size-hint').innerText(), /nets of the 19×19 line, every fourth generation/, 'the hint');
    await p.locator('#ladder button[data-id="g4"]').click(); has(await p.locator('#opp-detail').innerText(), /g4: self-play net of the 19×19 line, generation 4.*Unrated/, 'its description');
    await p.locator('#new').click(); await sleep(500);
    await play(p, [180], 240000); ok((await rows(p)) === 1, 'the net answered the first move');
    ok(await p.evaluate(() => document.querySelectorAll('#stones circle.face').length) >= 2, 'both stones on the board');
    has(await msg(p), /Turn 2/, 'and the game goes on'); ok(!/stopped|could not/.test(await msg(p)), 'no error');
  },
  'a move made while the net is still downloading is kept, and played when the net has loaded': async (t) => {
    const p = await open(t);
    await p.route('**/nets/g8*', async (r) => { await sleep(2500); await r.continue(); }); // a slow download
    await p.locator('#new-open').click(); await p.locator('#size-9').click(); await p.locator('#ladder button[data-id="g8"]').click(); await p.locator('#new').click();
    await sleep(300); has(await p.locator('#ai-text').innerText().catch(() => '') + ' ' + await msg(p), /Loading g8/, 'the net is loading');
    const i = await free(p, [40]); await click(p, i);
    await until(async () => (await rows(p)) === 1, 'the turn, once the net has loaded', 120000);
  },
  'zen mode in assisted mode: a third small button asks the coach, and the answer shows on the right': async (t) => {
    const p = await open(t, { zen: true }); await p.setViewportSize({ width: 1600, height: 900 }); // room beside the board: the buttons are a column there
    await p.locator('#new-open').click(); await p.locator('#size-9').click(); await p.locator('#ladder button[data-id="g48"]').click();
    if ((await p.locator('#t-train').getAttribute('aria-pressed')) !== 'true') await p.locator('#t-train').click();
    await p.locator('#new').click(); await sleep(500);
    const i = await free(p, [40]); await click(p, i);
    ok(await p.evaluate(() => document.body.classList.contains('zen')), 'the click selects the point and enters zen mode'); ok((await rows(p)) === 0, 'nothing played yet');
    const a = p.locator('#zen-ask'); ok((await a.isVisible()) && !(await a.isDisabled()), 'the Ask coach button, with the other two'); has(await a.innerText(), /^Ask coach \(Alt\+A\) · 2 left$/, 'two questions, and its keys');
    const ab = await a.boundingBox(), rb = await p.locator('#zen-rules').boundingBox(), xb = await p.locator('#zen-exit').boundingBox(), bb = await p.locator('#board').boundingBox();
    ok(ab.y + ab.height <= rb.y && rb.y + rb.height <= xb.y && Math.abs(ab.x - rb.x) < 2 && ab.x >= bb.x + bb.width && Math.abs((ab.y + xb.y + xb.height) / 2 - 450) < 12, 'the three in a column at mid height, beside the board');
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
