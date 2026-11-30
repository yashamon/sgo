// The nets (needs web/nets/): a game against g48, the coach of assisted mode, the review and the analysis.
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
