// The browser tests.   node test/run.cjs [names...] [--slow] [--no-build]
// Needs Playwright (npm i -D playwright; npx playwright install chromium). Starts the site and the game server on
// this computer (tools/devserver.mjs) and plays through the tests of test/*.test.cjs. --slow adds the tests that
// wait minutes of real time. A net test needs the nets in web/nets/.
const { spawn } = require('child_process'), path = require('path'), fs = require('fs'), net = require('net');
const { chromium } = require('./lib.cjs');
const ROOT = path.join(__dirname, '..'), args = process.argv.slice(2), slow = args.includes('--slow'), only = args.filter((a) => !a.startsWith('--'));
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
(async () => {
  // the tests run on the built site: it is built first, so they never test a build older than the sources
  if (!args.includes('--no-build')) require('child_process').execFileSync(process.env.PYTHON || 'python3', [path.join(ROOT, 'tools', 'build.py')], { stdio: ['ignore', 'ignore', 'inherit'] });
  const port = await freePort(), server = spawn(process.execPath, [path.join(ROOT, 'tools', 'devserver.mjs'), String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
  process.on('exit', () => { try { server.kill(); } catch (e) {} }); // (the server goes with this run, however it ends)
  const url = 'http://localhost:' + port + '/'; let up = false;
  for (let i = 0; i < 100 && !up; i++) { try { await fetch(url); up = true; } catch (e) { await new Promise((r) => setTimeout(r, 100)); } }
  if (!up) { console.log('the site did not start (tools/devserver.mjs)'); process.exit(1); }
  const browser = await chromium.launch(); let failed = 0, ran = 0;
  const files = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.cjs')).sort();
  for (const f of files) {
    const tests = require(path.join(__dirname, f));
    for (const [name, fn] of Object.entries(tests)) {
      const full = f.replace('.test.cjs', '') + ': ' + name, isSlow = /\(slow\)/.test(name);
      if (only.length ? !only.some((o) => full.includes(o)) : (isSlow && !slow)) continue;
      const t = { browser, url, pages: [] }, t0 = Date.now(); ran++;
      try {
        await fn(t);
        const errs = t.pages.flatMap((p) => p.errs); if (errs.length) throw new Error('page errors: ' + errs.join(' | '));
        console.log('PASS  ' + full + '  (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
      } catch (e) { failed++; console.log('FAIL  ' + full + '\n      ' + String(e.message || e).split('\n').slice(0, 8).join('\n      ')); }
      for (const p of t.pages) await p.context().close().catch(() => {});
    }
  }
  await browser.close(); server.kill();
  if (!ran) { console.log('no test matched'); process.exit(1); } // (a name that selects nothing is a mistake, not a pass)
  console.log(failed ? failed + ' of ' + ran + ' failed' : 'all ' + ran + ' passed');
  process.exit(failed ? 1 : 0);
})();
