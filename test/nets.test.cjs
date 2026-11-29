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
};
