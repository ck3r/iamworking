"""Draw the status-light app icons as PNGs using only the standard library.

Usage:
  python tools/make-icons.py docs/icons                  # web app icons (192, 512, maskable 512)
  python tools/make-icons.py extension/icons 16,32,48,128  # extension icons
  python tools/make-icons.py docs/icons shortcuts        # the installed app's right-click menu
"""
import math, struct, sys, zlib, os

BG = (29, 29, 27)          # dark card
LIGHT = (0, 230, 90)       # green status light
HILITE = (220, 255, 230)

def png(path, w, h, px):
    raw = b''.join(b'\x00' + bytes(px[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) \
        + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(data)

def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))

def draw(size, maskable):
    px = bytearray(size * size * 4)
    c = size / 2
    corner = 0 if maskable else size * 0.22       # rounded square unless maskable (full bleed)
    r_light = size * (0.26 if maskable else 0.30)  # keep inside the maskable safe zone
    ss = 3                                          # supersampling
    for y in range(size):
        for x in range(size):
            acc = [0.0, 0.0, 0.0, 0.0]
            for sy in range(ss):
                for sx in range(ss):
                    fx = x + (sx + .5) / ss; fy = y + (sy + .5) / ss
                    # rounded-square mask
                    dx = max(abs(fx - c) - (c - corner), 0); dy = max(abs(fy - c) - (c - corner), 0)
                    inside = (dx * dx + dy * dy) <= corner * corner if corner else True
                    if not inside:
                        continue
                    d = math.hypot(fx - c, fy - c)
                    col = BG
                    # glow
                    g = max(0.0, 1 - (d - r_light) / (r_light * 0.9)) if d > r_light else 1.0
                    col = mix(col, LIGHT, 0.55 * g * g)
                    if d <= r_light:
                        # bulb with a soft highlight up-left
                        hx = fx - (c - r_light * .35); hy = fy - (c - r_light * .35)
                        h = max(0.0, 1 - math.hypot(hx, hy) / (r_light * .8))
                        col = mix(LIGHT, HILITE, h * h * .8)
                    acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2]; acc[3] += 255
            n = ss * ss
            i = (y * size + x) * 4
            a = acc[3] / n
            if a:
                cov = acc[3] / 255
                px[i:i + 4] = bytes([round(acc[0] / cov), round(acc[1] / cov), round(acc[2] / cov), round(a)])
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
jobs = [(f'icon-{s}.png', s, False) for s in sizes] if sizes else [('icon-192.png', 192, False), ('icon-512.png', 512, False), ('icon-maskable-512.png', 512, True)]
for name, size, mask in jobs:
    png(os.path.join(out, name), size, size, draw(size, mask))
    print('wrote', name)
