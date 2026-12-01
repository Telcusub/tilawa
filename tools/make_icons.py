"""Draws Tilawa's app icons (same family as World Radio's: black case, backlit LCD, orange lamp) and renders
them to PNG with headless Chromium.  Usage: python3 tools/make_icons.py <app-dir>"""
import math
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ORANGE = '#ff7a1a'
BG = ('#e6ff92', '#c5f058', '#a3d437')
INK = '#16240a'
GLOW = '#b9ff3d'


def star(cx, cy, r):
    """Eight-pointed star (two squares) as one path."""
    pts = []
    for k in range(16):
        a = math.radians(k * 22.5 - 90)
        rr = r if k % 2 == 0 else r * 0.72
        pts.append(f'{cx + rr * math.cos(a):.1f},{cy + rr * math.sin(a):.1f}')
    return f'<polygon points="{" ".join(pts)}" fill="{INK}"/>'


def art(scale=1.0):
    s = ('<defs><radialGradient id="b" cx="50%" cy="28%" r="80%"><stop offset="0" stop-color="#26262b"/><stop offset=".55" stop-color="#101013"/><stop offset="1" stop-color="#050506"/></radialGradient>'
         '<filter id="g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>'
         f'<radialGradient id="l" cx="40%" cy="18%" r="95%"><stop offset="0" stop-color="{BG[0]}"/><stop offset=".45" stop-color="{BG[1]}"/><stop offset=".95" stop-color="{BG[2]}"/></radialGradient>'
         '<radialGradient id="v" cx="50%" cy="50%" r="70%"><stop offset=".62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".32"/></radialGradient></defs>'
         '<rect width="1024" height="1024" fill="url(#b)"/>')
    g = f'<g transform="translate(512 512) scale({scale}) translate(-512 -512)">'
    g += f'<rect x="120" y="262" width="784" height="560" rx="104" fill="{GLOW}" opacity=".22" filter="url(#g)"/>'
    g += '<rect x="120" y="262" width="784" height="560" rx="104" fill="#040405"/>'
    g += '<rect x="150" y="292" width="724" height="500" rx="78" fill="url(#l)"/>'
    # open mushaf on a stand
    g += (f'<path d="M512 470 C 452 432 372 420 282 430 L 282 676 C 372 666 452 678 512 716 C 572 678 652 666 742 676 L 742 430 C 652 420 572 432 512 470 Z" fill="none" stroke="{INK}" stroke-width="30" stroke-linejoin="round"/>'
          f'<path d="M512 470 L 512 716" stroke="{INK}" stroke-width="22"/>')
    for i, y in enumerate((506, 556, 606)):
        g += f'<path d="M326 {y - 18 + i * 2} C 380 {y - 26} 436 {y - 18} 476 {y + 2}" fill="none" stroke="{INK}" stroke-width="16" stroke-linecap="round" opacity=".8"/>'
        g += f'<path d="M698 {y - 18 + i * 2} C 644 {y - 26} 588 {y - 18} 548 {y + 2}" fill="none" stroke="{INK}" stroke-width="16" stroke-linecap="round" opacity=".8"/>'
    g += f'<path d="M420 760 L 512 700 L 604 760" fill="none" stroke="{INK}" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>'
    g += star(512, 366, 46) + f'<circle cx="512" cy="366" r="15" fill="{BG[1]}"/>'
    g += '<rect x="150" y="292" width="724" height="500" rx="78" fill="url(#v)"/>'
    g += '<rect x="214" y="300" width="596" height="6" rx="3" fill="#fff" opacity=".35"/>'
    g += f'<circle cx="822" cy="176" r="66" fill="{ORANGE}" opacity=".55" filter="url(#g)"/><circle cx="822" cy="176" r="30" fill="{ORANGE}"/><circle cx="813" cy="165" r="10" fill="#ffd2a8" opacity=".9"/>'
    return s + g + '</g>'


def svg(scale, rounded):
    clip = '<clipPath id="c"><rect width="1024" height="1024" rx="230"/></clipPath>' if rounded else ''
    body = f'<g clip-path="url(#c)">{art(scale)}</g>' if rounded else art(scale)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024"><defs>{clip}</defs>{body}</svg>'


def main():
    out = Path(sys.argv[1]) / 'icons'
    out.mkdir(exist_ok=True)
    jobs = [('icon-512.png', 512, 1.0, False), ('icon-192.png', 192, 1.0, False), ('icon-32.png', 32, 1.08, False),
            ('apple-touch-icon.png', 180, 1.0, False), ('maskable-512.png', 512, 0.82, False)]
    (out / 'icon.svg').write_text(svg(1.0, False))
    with sync_playwright() as p:
        b = p.chromium.launch()
        for name, size, scale, rounded in jobs:
            pg = b.new_page(viewport={'width': size, 'height': size})
            pg.set_content(f'<html><body style="margin:0;background:#070708">{svg(scale, rounded).replace("width=\"1024\" height=\"1024\"", f"width=\"{size}\" height=\"{size}\"", 1)}</body></html>')
            pg.screenshot(path=str(out / name), clip={'x': 0, 'y': 0, 'width': size, 'height': size})
            pg.close()
        b.close()
    print('icons:', ', '.join(j[0] for j in jobs))


main()
