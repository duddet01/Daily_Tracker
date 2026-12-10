"""Renders the Android launcher icons, launch-screen images and the status-bar
notification icon from the lime logo (same artwork as the web app's icons).

usage: python make_icons.py RES_DIR
"""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright

RES = Path(sys.argv[1])
D = 'M118 156H178A100 100 0 0 1 178 356H118Z M172 210H178A46 46 0 0 1 178 302H172Z'
T = 'M290 156H440V210H392V356H338V210H290Z'
LETTERS = f'''<g transform="translate(272 256) scale(.78) skewX(-12) translate(-279 -256)">
  <g fill="#896CFE" transform="translate(10 11)"><path fill-rule="evenodd" d="{D}"/><path d="{T}"/></g>
  <g fill="#1C1C1E"><path fill-rule="evenodd" d="{D}"/><path d="{T}"/></g></g>
  <g stroke="#896CFE" stroke-width="16" stroke-linecap="round" fill="none"><path d="M112 222H70"/><path d="M108 256H56"/><path d="M104 290H76"/></g>'''
DEFS = '''<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2FA8C"/><stop offset=".55" stop-color="#E2F163"/><stop offset="1" stop-color="#C9DF3A"/></linearGradient>
  <radialGradient id="gl" cx=".25" cy=".15" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>'''

def tile(rx, scale):        # lime square (rx = corner radius) with the artwork scaled around the centre
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">{DEFS}
  <rect width="512" height="512" rx="{rx}" fill="url(#bg)"/><rect width="512" height="512" rx="{rx}" fill="url(#gl)"/>
  <g transform="translate(256 256) scale({scale}) translate(-256 -256)">{LETTERS}</g></svg>'''

def circle(scale):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">{DEFS}
  <circle cx="256" cy="256" r="256" fill="url(#bg)"/><circle cx="256" cy="256" r="256" fill="url(#gl)"/>
  <g transform="translate(256 256) scale({scale}) translate(-256 -256)">{LETTERS}</g></svg>'''

# status-bar icon: white shapes only (Android tints it); a little bolder so it reads at 24 dp
STAT = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g transform="translate(256 256) scale(1.12) translate(-256 -256)">
  <g transform="translate(272 256) scale(.78) skewX(-12) translate(-279 -256)" fill="#fff"><path fill-rule="evenodd" d="{D}"/><path d="{T}"/></g>
  <g stroke="#fff" stroke-width="20" stroke-linecap="round" fill="none"><path d="M112 222H70"/><path d="M108 256H56"/><path d="M104 290H76"/></g></g></svg>'''

DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

def splash_svg(w, h):
    s = min(w, h) * .26
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><rect width="{w}" height="{h}" fill="#0c0c0d"/>
  <svg x="{(w - s) / 2}" y="{(h - s) / 2}" width="{s}" height="{s}" viewBox="0 0 512 512">{DEFS}
  <rect width="512" height="512" rx="116" fill="url(#bg)"/><rect width="512" height="512" rx="116" fill="url(#gl)"/>{LETTERS}</svg></svg>'''

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        async def shot(svg, w, h, out, transparent=True):
            pg = await b.new_page(viewport={'width': w, 'height': h})
            body = svg if svg.lstrip().startswith('<svg xmlns="http://www.w3.org/2000/svg" width') else svg.replace('<svg ', f'<svg width="{w}" height="{h}" ', 1)
            await pg.set_content(f'<html><body style="margin:0;background:transparent">{body}</body></html>')
            out.parent.mkdir(parents=True, exist_ok=True)
            await pg.screenshot(path=str(out), omit_background=transparent); await pg.close()
        for d, k in DENS.items():
            await shot(tile(116, 1), int(48 * k), int(48 * k), RES / f'mipmap-{d}' / 'ic_launcher.png')
            await shot(circle(.84), int(48 * k), int(48 * k), RES / f'mipmap-{d}' / 'ic_launcher_round.png')
            # adaptive icon foreground: 108 dp, artwork kept inside the 66 dp safe circle
            await shot(tile(0, .74), int(108 * k), int(108 * k), RES / f'mipmap-{d}' / 'ic_launcher_foreground.png', False)
            await shot(STAT, int(24 * k), int(24 * k), RES / f'drawable-{d}' / 'ic_stat_dt.png')
        # launch-screen images (shown before the app draws), dark with the logo in the middle
        for d, (pw, ph) in {'mdpi': (320, 480), 'hdpi': (480, 800), 'xhdpi': (720, 1280), 'xxhdpi': (960, 1600), 'xxxhdpi': (1280, 1920)}.items():
            await shot(splash_svg(pw, ph), pw, ph, RES / f'drawable-port-{d}' / 'splash.png', False)
            await shot(splash_svg(ph, pw), ph, pw, RES / f'drawable-land-{d}' / 'splash.png', False)
        await shot(splash_svg(480, 320), 480, 320, RES / 'drawable' / 'splash.png', False)
        await b.close()

asyncio.run(main())
