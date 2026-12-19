"""Draw the status-light app icons as PNGs using only the standard library.

Usage:
  python tools/make-icons.py docs/icons                  # web app icons
  python tools/make-icons.py extension/icons 16,32,48,128  # extension icons
  python tools/make-icons.py docs/icons shortcuts        # the installed app's right-click menu
"""
import math, struct, sys, zlib, os

TILE = (21, 24, 27)        # the page's dark background
INK = (237, 240, 242)      # and its text
RIM = (58, 65, 71)

def png(path, w, h, px):
    raw = b''.join(b'\x00' + bytes(px[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) \
        + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(data)

def draw(size, maskable):
    """The logo: the page's dial, a thick ring running off the left edge. White, so it never looks like a status."""
    u = size / 64                                   # drawn on a 64-unit square
    cx, outer, width = (18, 25, 9) if maskable else (16, 27, 12 if size < 24 else 10.5 if size < 48 else 9.5)
    corner = 0 if maskable else 14                  # rounded square unless maskable (full bleed)
    rim = 0 if maskable or size < 48 else 1         # a faint edge, so the tile shows on a dark taskbar
    ss = 4                                          # supersampling
    px = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            r = g = b = hits = 0
            for j in range(ss):
                for i in range(ss):
                    fx, fy = (x + (i + .5) / ss) / u, (y + (j + .5) / ss) / u
                    dx, dy = max(abs(fx - 32) - (32 - corner), 0), max(abs(fy - 32) - (32 - corner), 0)
                    edge = corner - math.hypot(dx, dy) if dx and dy else min(fx, fy, 64 - fx, 64 - fy)
                    if edge < 0:
                        continue
                    col = INK if outer - width <= math.hypot(fx - cx, fy - 32) <= outer else RIM if edge < rim else TILE
                    r += col[0]; g += col[1]; b += col[2]; hits += 1
            if hits:
                k = (y * size + x) * 4
                px[k:k + 4] = bytes([round(r / hits), round(g / hits), round(b / hits), round(255 * hits / ss ** 2)])
    return px

# The same flat marks as on the page (docs/colors.js): a dot is solid, a ring blinks.
SHORTCUTS = {'dnd': ('f0443a', True), 'available': ('2fc862', False), 'meeting': ('2f9bff', False), 'away': ('a868f5', False)}

def mark(size, color, ring):
    rgb = bytes.fromhex(color)
    px = bytearray()
    c, outer, ss = size / 2, size * .42, 4
    inner = outer * .5 if ring else -1
    for y in range(size):
        for x in range(size):
            hits = sum(inner <= math.hypot(x + (i + .5) / ss - c, y + (j + .5) / ss - c) <= outer for i in range(ss) for j in range(ss))
            px += rgb + bytes([round(255 * hits / ss ** 2)]) if hits else bytes(4)
    return px

out = sys.argv[1]
if sys.argv[2:] == ['shortcuts']:
    for name, (color, ring) in SHORTCUTS.items():
        png(os.path.join(out, f'shortcut-{name}.png'), 96, 96, mark(96, color, ring))
        print('wrote', f'shortcut-{name}.png')
    sys.exit()
sizes = [int(s) for s in sys.argv[2].split(",")] if len(sys.argv) > 2 else None
os.makedirs(out, exist_ok=True)
jobs = [(f'icon-{s}.png', s, False) for s in sizes] if sizes else [(f'icon-{s}.png', s, False) for s in (16, 32, 48, 192, 512)] + [ ('icon-maskable-512.png', 512, True)]
for name, size, mask in jobs:
    png(os.path.join(out, name), size, size, draw(size, mask))
    print('wrote', name)
