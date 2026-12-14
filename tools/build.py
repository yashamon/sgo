#!/usr/bin/env python3
"""Build SGo from src/ in two forms.

  python3 tools/build.py            both
  python3 tools/build.py artifact   dist/sgo-arena.html: the claude.ai artifact (no document skeleton: the Artifact tool
                                    adds it); its nets are published next to it as nets/<name>.txt
  python3 tools/build.py web        web/: the standalone site (index.html, sw.js, manifest, privacy page);
                                    web/nets/ and web/icons/ are not built here (tools/make_icons.py; the nets are the
                                    trainer's checkpoints packed by tools/znet_pack.py)

The page: the template src/page.html with the engine (engine_wasm.js and wasm/engine.wasm, base64; built from engine/),
the nets' forward pass (znet.js, zgpu.js and wasm/net.wasm, base64), life, the puzzles and the tutorial (life.js, puzzles.js, puzsolve.js, lessons.js), the coach, the bot server and the page code
(src/page/*.js, joined in the order of their names: one function, cut into files by section) inlined."""
import base64, glob, hashlib, json, os, re, shutil, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC, WEB, DIST = (os.path.join(ROOT, d) for d in ('src', 'web', 'dist'))
def rd(p): return open(os.path.join(SRC, p), encoding='utf-8').read()
def wr(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True); open(path, 'w', encoding='utf-8', newline='\n').write(text)

NAME, SHORT = 'SGo', 'SGo'
DESC = 'Simultaneous Go: both players move at once. Play self-play nets, the Monte Carlo agents of the SGo paper, or a person online.'
THEME = '#101513'  # the dark theme's background: the page opens dark (the page code keeps the browser's bar in step with the theme)

def page():
    p = rd('page.html')
    wasm = base64.b64encode(open(os.path.join(SRC, 'wasm', 'net.wasm'), 'rb').read()).decode()
    engine = base64.b64encode(open(os.path.join(SRC, 'wasm', 'engine.wasm'), 'rb').read()).decode()
    parts = [('/*ENGINE*/', 'engine_wasm.js'), ('/*ZNET*/', 'znet.js'), ('/*ZGPU*/', 'zgpu.js'), ('/*LIFE*/', 'life.js+puzzles.js+puzsolve.js+lessons.js'),
             ('/*COACH*/', 'coach.js'), ('/*SERVER*/', 'server.js'), ('/*MAIN*/', None)]
    for key, f in parts:
        js = ''.join(rd(x) for x in f.split('+')) if f else ''.join(rd(os.path.relpath(x, SRC)) for x in sorted(glob.glob(os.path.join(SRC, 'page', '*.js'))))
        assert '</script' not in js.lower(), f
        assert p.count(key) == 1, key; p = p.replace(key, js)
    assert p.count('/*WASM*/') == 1; p = p.replace('/*WASM*/', wasm)
    assert p.count('/*ENGINEWASM*/') == 1; p = p.replace('/*ENGINEWASM*/', engine)
    return p

def artifact():
    p = page(); out = os.path.join(DIST, 'sgo-arena.html'); wr(out, p)
    print(out, len(p.encode()), 'bytes; title in first 8 KB:', '<title>' in p[:8192])

# the claude.ai wording of the page's notes, and the standalone site's
WEB_TEXT = [
    ('Every game is saved after each turn, to your account when you are signed in to claude.ai, otherwise in this browser; Your games resumes or reviews them.',
     'Every game is saved after each turn, in this browser, and with your account when you are signed in; Your games resumes or reviews them.'),
    ('Online games go through claude.ai: each move is sealed with a hash before either player’s move is shown.',
     'Online games go through the game server: each move is sealed with a hash before either player’s move is shown.'),
    ('A record keeps the rules its header names; a header that names none of the game’s additions (checkmate and the rest) is played under the paper’s rules, and moves without a header line under the game’s current rules.',
     'The site plays every record under the game’s current rules.'),
]

def web():
    p = page()
    for a, b in WEB_TEXT:
        assert p.count(a) == 1, a[:50]; p = p.replace(a, b)
    k = p.index('<style>'); head, body = p[:k], p[k:]   # the title, meta and font links go to the head
    fonts = os.path.join(WEB, 'fonts', 'fonts.css')      # the fonts served by the site itself (tools/get_fonts.mjs)
    own = os.path.exists(fonts)
    if own:
        a = head.index('<link rel="preconnect" href="https://fonts.googleapis.com">'); b = head.index('</noscript>', a) + len('</noscript>\n')
        head = head[:a] + '<style>/* the fonts: files of this site (tools/get_fonts.mjs) */\n' + open(fonts, encoding='utf-8').read() + '</style>\n' + head[b:]
        assert 'googleapis' not in head
    head = head.replace('<meta name="claude:viewport-fit-sides" content="cover">\n', '')
    # the nets the page offers (src/page/02-agents.js: the 9×9 list, the lines of other sides) must all be in web/nets:
    # a site built without them would serve no bots, and its service worker would drop the nets visitors keep
    agents = rd(os.path.join('page', '02-agents.js')); need = set(re.findall(r"net: '([^']+)'\s*[,}]", agents))
    for kind, side, gens, suf in re.findall(r"(line|nash)\((\d+), \[([\d, ]+)\](?:, '(\w*)')?\)", agents): need |= {'g%s-%s%s' % (k.strip(), side, 'n' if kind == 'nash' else suf) for k in gens.split(',')}
    lacking = sorted(f for n in need for f in (n + '.q8.txt',) if not os.path.exists(os.path.join(WEB, 'nets', f))) # (the page reads the 8-bit file; the full one, where there is one, only when that is missing)
    if lacking and '--no-nets' not in sys.argv: sys.exit('web/nets lacks ' + ', '.join(lacking) + ' (tools/znet_pack.py, tools/znet_q8.py; or build with --no-nets)')
    # each net by the hash of its content: the page asks for nets/<file>?v=<hash>, so a net packed again under its name
    # is a new file to every cache (the service worker's, the browser's, Cloudflare's)
    nd = os.path.join(WEB, 'nets'); netv = {f: hashlib.sha256(open(os.path.join(nd, f), 'rb').read()).hexdigest()[:12] for f in sorted(os.listdir(nd)) if f.endswith('.txt')} if os.path.isdir(nd) else {}
    site = 'var SGO_NET_V = ' + json.dumps(netv, sort_keys=True) + ';\n' + rd('qr.js') + rd('standalone.js'); assert '</script' not in site.lower()
    skel = ('<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n' + head +
            '<link rel="manifest" href="/manifest.webmanifest">\n'
            f'<meta name="theme-color" content="{THEME}">\n'
            '<link rel="icon" type="image/png" sizes="48x48" href="/icons/favicon-48.png">\n'
            '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">\n'
            '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">\n'
            f'<meta name="apple-mobile-web-app-title" content="{SHORT}">\n'
            '<style>:root{box-sizing:border-box}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif}'
            'img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style>\n'
            # the site's script (with its QR code maker) is part of the page, so that a page and its script are
            # always of the same build (as two files, a cached page could meet the script of a later one)
            '<script>\n' + site + '</script>\n</head><body>\n' + body + '\n</body></html>\n')
    wr(os.path.join(WEB, 'index.html'), skel)
    old = os.path.join(WEB, 'standalone.js') # (the script as a file of its own, from before)
    if os.path.exists(old): os.remove(old)
    files = sorted(os.path.join(d, f).replace(os.sep, '/') + ('?v=' + netv[f] if d == 'nets' and f in netv else '') for d in ('nets', 'fonts', 'icons') for f in (os.listdir(os.path.join(WEB, d)) if os.path.isdir(os.path.join(WEB, d)) else []) if not f.startswith('.'))
    sw = rd('sw.js'); assert sw.count('/*VERSION*/') == 1 and sw.count('/*FILES*/') == 1
    # the files the site serves from nets/, fonts/ and icons/: the service worker drops the others from its cache
    sw = sw.replace('/*FILES*/', json.dumps(['/' + f for f in files]))
    ver = hashlib.sha256((skel + sw).encode()).hexdigest()[:12]
    wr(os.path.join(WEB, 'sw.js'), sw.replace('/*VERSION*/', ver))
    priv = rd('privacy.html'); assert priv.count('<!--FONTS-->') == 1
    wr(os.path.join(WEB, 'privacy.html'), priv.replace('<!--FONTS-->', '' if own else
       '<p>The page takes its fonts from Google Fonts: Google sees that request (your IP address and browser), as for any font it serves.</p>\n'))
    wr(os.path.join(WEB, '_headers'), rd('_headers'))
    # the game server referees rated games with the same engine: its binding as a module, and the WebAssembly file
    eng = rd('engine_wasm.js'); tail = "if (typeof module !== 'undefined' && module.exports) module.exports = SGOW;"; assert eng.count(tail) == 1
    wk = os.path.join(ROOT, 'worker', 'src')
    wr(os.path.join(wk, 'engine_gen.js'), '// Made by tools/build.py from src/engine_wasm.js: do not edit.\n' + eng.replace(tail, 'export default SGOW;'))
    shutil.copyfile(os.path.join(SRC, 'wasm', 'engine.wasm'), os.path.join(wk, 'engine.wasm'))
    # the level of the site's rules is written in three places: the page (SITE_RULES), the referee (CM: a rated game
    # of another level is not rated) and the accounts (the highest level a saved game keeps). They must agree
    lv = int(re.search(r'\bSITE_RULES = (\d+)', rd('server.js')).group(1))
    cm = int(re.search(r'export const CM = (\d+)', open(os.path.join(wk, 'referee.js'), encoding='utf-8').read()).group(1))
    top = int(re.search(r'int\(g\.cm, 1, (\d+)\)', open(os.path.join(wk, 'accounts.js'), encoding='utf-8').read()).group(1))
    assert lv == cm == top, 'the level of the rules differs: page %d, referee %d, accounts %d' % (lv, cm, top)
    # the turn cap (rule 6.3) likewise: the engine's, the page's and the referee's; a saved game holds that many turns
    caps = [int(re.search(r'pub const TURN_CAP: i32 = (\d+);', open(os.path.join(ROOT, 'engine', 'src', 'rules.rs'), encoding='utf-8').read()).group(1)),
            int(re.search(r'\bvar TURN_CAP = (\d+);', rd('server.js')).group(1)),
            int(re.search(r'export const TURN_CAP = (\d+);', open(os.path.join(wk, 'referee.js'), encoding='utf-8').read()).group(1)),
            int(re.search(r'ints\(g\.moves, -1, 360, (\d+)\)', open(os.path.join(wk, 'accounts.js'), encoding='utf-8').read()).group(1)) // 2]
    assert len(set(caps)) == 1, 'the turn cap differs: engine, page, referee, accounts %s' % caps
    # (checkmate is the engine's: engine/src/mate.rs, E.mateCheck; the JavaScript count of before is gone)
    old = os.path.join(wk, 'mate_gen.js')
    if os.path.exists(old): os.remove(old)
    wr(os.path.join(WEB, 'delete-account.html'), rd('delete-account.html'))
    man = {'name': NAME, 'short_name': SHORT, 'description': DESC, 'id': '/', 'start_url': '/', 'scope': '/',
           'display': 'standalone', 'orientation': 'any', 'background_color': THEME, 'theme_color': THEME,
           'categories': ['games', 'education'],
           'icons': [{'src': '/icons/icon-192.png', 'sizes': '192x192', 'type': 'image/png', 'purpose': 'any'},
                     {'src': '/icons/icon-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any'},
                     {'src': '/icons/maskable-192.png', 'sizes': '192x192', 'type': 'image/png', 'purpose': 'maskable'},
                     {'src': '/icons/maskable-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'}]}
    wr(os.path.join(WEB, 'manifest.webmanifest'), json.dumps(man, indent=1) + '\n')
    missing = [f for f in ('icons/icon-512.png', 'nets/g60-9n.q8.txt') if not os.path.exists(os.path.join(WEB, f))]
    print(os.path.join(WEB, 'index.html'), len(skel.encode()), 'bytes; version', ver, '; fonts:', 'own' if own else 'Google Fonts', '; missing: ' + ', '.join(missing) if missing else '')

if __name__ == '__main__':
    what = [a for a in sys.argv[1:] if not a.startswith('--')] or ['artifact', 'web']
    if 'artifact' in what: artifact()
    if 'web' in what: web()
