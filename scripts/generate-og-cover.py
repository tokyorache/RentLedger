#!/usr/bin/env python3
"""Render the branded 1200×630 social card from the exact interface logo.

Optional design tooling only (not part of runtime or CI): Pillow 13.0.0,
CairoSVG 2.9.1, and libcairo. Local fonts are already licensed in fonts/.
"""
from io import BytesIO
from pathlib import Path
import re
import cairosvg
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
html = (ROOT / 'index.html').read_text(encoding='utf-8')
brand = re.search(r'<button[^>]*class="g-brand"[^>]*>(.*?)</button>', html).group(1)
symbol, wordmark = re.findall(r'<svg[^>]*>(.*?)</svg>', brand)
svg = ('<svg xmlns="http://www.w3.org/2000/svg" width="700" height="128" viewBox="0 0 350 64">'
       '<g fill="#f6f7f8">' + symbol + '</g>'
       '<g fill="#f6f7f8" transform="translate(73 -1) scale(.93)">' + wordmark + '</g></svg>')
logo = Image.open(BytesIO(cairosvg.svg2png(bytestring=svg.encode()))).convert('RGBA')
scale = 2
im = Image.new('RGB', (1200 * scale, 630 * scale), '#101112')
d = ImageDraw.Draw(im)
def rr(box, radius, fill, outline=None, width=1):
    d.rounded_rectangle(tuple(v*scale for v in box), radius*scale, fill=fill,
                        outline=outline, width=width*scale)
def text(x, y, value, size, weight, fill):
    f = ImageFont.truetype(str(ROOT / 'fonts' / f'Manrope-{weight}.ttf'), size*scale)
    d.text((x*scale, y*scale), value, font=f, fill=fill, anchor='lt')

# Graphite panel: same neutral surfaces, Manrope, and restrained mint accent.
rr((36, 36, 1164, 594), 42, '#1b1d1e', '#303336', 2)
logo = logo.resize((350*scale, 64*scale), Image.Resampling.LANCZOS)
im.paste(logo, (80*scale, 86*scale), logo)
text(80, 204, 'Учёт сессий', 67, 'ExtraBold', '#f6f7f8')
text(80, 286, 'и финансов', 67, 'ExtraBold', '#f6f7f8')
text(82, 389, 'RentalGames', 38, 'Bold', '#aeb4b8')
text(82, 510, 'Локально. Без регистрации.', 26, 'SemiBold', '#aeb4b8')
# Abstract graph; deliberately no synthetic performance claims or user data.
rr((820, 194, 1108, 460), 34, '#232628', '#343739', 1)
for y in (252, 307, 362, 417):
    d.line([(845*scale, y*scale),(1083*scale,y*scale)], fill='#333739', width=scale)
points = [(846,400),(880,387),(914,397),(948,349),(977,362),(1013,284),(1040,312),(1083,241)]
d.line([(x*scale,y*scale) for x,y in points], fill='#80d6ad', width=6*scale, joint='curve')
x,y=points[-1]
d.ellipse(((x-6)*scale,(y-6)*scale,(x+6)*scale,(y+6)*scale),fill='#80d6ad')
im = im.resize((1200,630),Image.Resampling.LANCZOS)
im.save(ROOT / 'og-cover.png', optimize=True)
