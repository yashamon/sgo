// The page's fonts, served by the site itself instead of Google Fonts.   node tools/get_fonts.mjs
// Run once, on a computer that can reach fonts.googleapis.com. It reads the font stylesheet named in src/page.html,
// downloads the Latin files (woff2) into web/fonts/ and writes web/fonts/fonts.css. From then on tools/build.py
// puts those rules into the standalone page, and the page asks Google for nothing. (The claude.ai artifact keeps
// Google Fonts: it cannot load files from this site.) The fonts are under the SIL Open Font License.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'web', 'fonts');
const page = await readFile(join(ROOT, 'src', 'page.html'), 'utf8');
const url = /https:\/\/fonts\.googleapis\.com\/css2\?[^'"]+/.exec(page)[0];
// a current browser's name, so that woff2 files with unicode ranges are offered
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const css = await (await fetch(url, { headers: { 'user-agent': UA } })).text();
await mkdir(OUT, { recursive: true });
let rules = '', files = 0, bytes = 0;
for (const m of css.matchAll(/\/\*\s*([^*]+?)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g)) {
  if (m[1] !== 'latin') continue; // the page is in English; other ranges fall back to the system's fonts, as before
  const get = (re) => { const x = re.exec(m[2]); if (!x) throw new Error('unexpected stylesheet: ' + m[2]); return x[1].trim(); };
  const family = get(/font-family:\s*'([^']+)'/), weight = get(/font-weight:\s*(\d+)/), style = get(/font-style:\s*(\w+)/);
  const src = get(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2)\)/), range = get(/unicode-range:\s*([^;]+)/);
  const name = family.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + weight + (style === 'normal' ? '' : '-' + style) + '.woff2';
  const data = Buffer.from(await (await fetch(src)).arrayBuffer());
  if (data.length < 1000 || data.toString('latin1', 0, 4) !== 'wOF2') throw new Error('not a woff2 file: ' + src);
  await writeFile(join(OUT, name), data); files++; bytes += data.length;
  rules += `@font-face { font-family: '${family}'; font-style: ${style}; font-weight: ${weight}; font-display: swap; src: url(/fonts/${name}) format('woff2'); unicode-range: ${range}; }\n`;
}
if (!files) throw new Error('no Latin fonts found in the stylesheet');
await writeFile(join(OUT, 'fonts.css'), rules);
console.log(files + ' font files, ' + Math.round(bytes / 1024) + ' KB, in web/fonts/. Now run: python3 tools/build.py');
