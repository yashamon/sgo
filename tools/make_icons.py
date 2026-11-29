#!/usr/bin/env python3
"""The app icons: a corner of a kaya board with a black stone, a white stone and a crimson q-stone."""
import os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'web', 'icons')
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'
def art(S, pad):  # pad: fraction of the side kept clear (maskable icons need a safe zone)
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    wood = (222, 178, 110)
    d.rectangle([0, 0, S, S], fill=wood)
    for k in range(0, S, max(1, S // 90)):  # faint grain
        d.line([(0, k), (S, k + S // 12)], fill=(214, 168, 100), width=max(1, S // 300))
    lo, hi = int(S * pad), int(S * (1 - pad)); step = (hi - lo) / 3.0; lw = max(2, S // 110)
    for i in range(4):
        p = lo + step * i
        d.line([(lo, p), (hi, p)], fill=(70, 52, 30), width=lw); d.line([(p, lo), (p, hi)], fill=(70, 52, 30), width=lw)
    r = step * 0.47
    def stone(cx, cy, fill, rim):
        sh = Image.new('RGBA', (S, S), (0, 0, 0, 0)); ImageDraw.Draw(sh).ellipse([cx - r + r * .08, cy - r + r * .12, cx + r + r * .08, cy + r + r * .12], fill=(40, 25, 10, 110))
        im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(r * .08)))
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill, outline=rim, width=max(1, S // 300))
    P = lambda i: lo + step * i
    stone(P(1), P(2), (28, 26, 23), (10, 10, 10))
    stone(P(2), P(1), (246, 243, 236), (150, 140, 120))
    stone(P(2), P(2), (180, 35, 60), (120, 20, 40))
    return im
def save(im, size, path): im.resize((size, size), Image.LANCZOS).convert('RGB' if path.endswith('.jpg') else 'RGBA').save(path)
os.makedirs(OUT, exist_ok=True)
a = art(1024, 0.16); m = art(1024, 0.26)
for s in (192, 512): save(a, s, os.path.join(OUT, f'icon-{s}.png'))
save(m, 512, os.path.join(OUT, 'maskable-512.png')); save(m, 192, os.path.join(OUT, 'maskable-192.png'))
save(a, 180, os.path.join(OUT, 'apple-touch-icon.png')); save(a, 48, os.path.join(OUT, 'favicon-48.png'))
print('icons in', OUT)

# the Play Store's feature graphic (1024 x 500)
fg = Image.new('RGB', (1024, 500), (16, 21, 19)); d = ImageDraw.Draw(fg)
board = art(1024, 0.16).resize((420, 420), Image.LANCZOS); fg.paste(board, (40, 40), board)
big = ImageFont.truetype(FONT, 120); small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 30)
d.text((520, 120), 'SGo', font=big, fill=(227, 234, 230))
d.text((514, 270), 'Simultaneous Go:', font=small, fill=(224, 86, 110))
d.text((514, 312), 'both players move at once.', font=small, fill=(147, 162, 156))
fg.save(os.path.join(OUT, '..', '..', 'android', 'store', 'feature-graphic.png'))
