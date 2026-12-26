"""One sheet for each feature of a recording, to look at: every step as it stands still on the guide's page, dark
above light, with what is ringed, its view, size and share of one colour.

    python sheets.py <recording folder> --out <folder>
    python sheets.py --self-test                          draws a ring on a made-up picture and reads it back

The recorder wrote each step's picture at rest into its steps.json (atRest); a walk without it shows the step's last
picture whole. A ring is drawn as the guide's page draws it: a thin line in the theme's colour just outside the thing,
with a soft edge beyond, so a letter under a line on a sheet is under it on the page too. A walk the view rules failed wrote steps-failed.json: its sheet says FAILED, and nothing packs it.
"""
import argparse
import json
import math
import os
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

WIDTH = 640
COLUMNS = 3
STAGE_RATIO = 618 / 948
GROUND = (70, 0, 70)
# The page's ring: the stage it is made for is 948 pixels wide; the ring's box stands 3 of the app's pixels round the
# thing, with a line of 2 stage pixels outside it and a soft edge to 6; the corners are 6 of the app's pixels and 3
# stage pixels. The line's colour and the soft edge's strength, by theme.
STAGE_WIDTH, ROUND_BOX, LINE, SOFT = 948, 3, 2, 6
RINGS = {'dark': ((111, 211, 216), 0.26), 'light': ((11, 127, 134), 0.24)}
# Drawn this many times larger and brought down, so a thin line is even.
FINE = 4


def font(size):
    for name in ('DejaVuSans.ttf', 'segoeui.ttf', 'arial.ttf'):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def ring(out, box, k, theme):
    """One ring on the sheet, round `box` (left, top, right, bottom in the sheet's pixels), where `k` is a sheet pixel
    for each of the app's. Nothing inside the ring's box is touched."""
    colour, strength = RINGS.get(theme, RINGS['dark'])
    stage = out.width / STAGE_WIDTH
    inner = (box[0] - ROUND_BOX * k, box[1] - ROUND_BOX * k, box[2] + ROUND_BOX * k, box[3] + ROUND_BOX * k)
    radius = 6 * k + 3 * stage
    reach = SOFT * stage
    left, top = int(inner[0] - reach) - 1, int(inner[1] - reach) - 1
    size = (int(inner[2] + reach) + 2 - left, int(inner[3] + reach) + 2 - top)
    layer = Image.new('RGBA', (size[0] * FINE, size[1] * FINE), colour + (0,))
    draw = ImageDraw.Draw(layer)
    for grow, alpha in ((reach, round(255 * strength)), (LINE * stage, 255), (0, 0)):
        draw.rounded_rectangle(((inner[0] - grow - left) * FINE, (inner[1] - grow - top) * FINE,
                                (inner[2] + grow - left) * FINE - 1, (inner[3] + grow - top) * FINE - 1),
                               radius=(radius + grow) * FINE, fill=colour + (alpha,))
    layer = layer.resize(size, Image.BOX)
    under = out.crop((left, top, left + size[0], top + size[1])).convert('RGBA')
    out.paste(Image.alpha_composite(under, layer).convert('RGB'), (left, top))


def tile(folder, step, theme='dark'):
    """The step's picture at rest, cut as the stage shows it, with its rings."""
    rest = step.get('atRest')
    picture = Image.open(os.path.join(folder, rest['picture'] if rest else step['after'])).convert('RGB')
    if not rest:
        return picture.resize((WIDTH, round(picture.height * WIDTH / picture.width)), Image.LANCZOS)
    x, y, w, h = rest['box']
    scale = picture.width / 1500.0
    crop = picture.crop((round(x * scale), round(y * scale), round((x + w) * scale), round((y + h) * scale)))
    out = Image.new('RGB', (WIDTH, round(WIDTH * STAGE_RATIO)), GROUND)
    k = min(out.width / crop.width, out.height / crop.height)
    small = crop.resize((max(1, round(crop.width * k)), max(1, round(crop.height * k))), Image.LANCZOS)
    left, top = (out.width - small.width) // 2, (out.height - small.height) // 2
    out.paste(small, (left, top))
    for bx, by, bw, bh in rest['rings']:
        px = left + (bx - x) * small.width / w
        py = top + (by - y) * small.height / h
        ring(out, (px, py, px + bw * small.width / w, py + bh * small.height / h), small.width / w, theme)
    return out


def walks_of(folder):
    """{feature: {theme: (folder, record)}} of every steps.json under a recording."""
    walks = {}
    for root, _, files in os.walk(folder):
        for name in ('steps.json', 'steps-failed.json'):
            if name in files:
                with open(os.path.join(root, name), encoding='utf-8') as f:
                    record = json.load(f)
                record['failed'] = name != 'steps.json'
                walks.setdefault(record['feature'], {})[record['theme']] = (root, record)
    return walks


def sheet(themes, out):
    order = [t for t in ('dark', 'light') if t in themes]
    steps = themes[order[0]][1]['steps']
    rows = {t: [tile(themes[t][0], s, t) for s in themes[t][1]['steps']] for t in order}
    height = max(im.height for tiles in rows.values() for im in tiles)
    cell = len(order) * (height + 4) + 44
    page = Image.new('RGB', (COLUMNS * (WIDTH + 10), ((len(steps) + COLUMNS - 1) // COLUMNS) * (cell + 10)), (32, 32, 36))
    draw = ImageDraw.Draw(page)
    title, note = font(17), font(13)
    for i, step in enumerate(steps):
        x, y = (i % COLUMNS) * (WIDTH + 10), (i // COLUMNS) * (cell + 10)
        failed = ', '.join(t for t in order if themes[t][1].get('failed'))
        draw.text((x + 4, y + 2), '%d. %s%s' % (step['n'], step['title'], '   [FAILED: %s]' % failed if failed else ''), fill=(255, 225, 140), font=title)
        facts = []
        for t in order:
            rest = themes[t][1]['steps'][i].get('atRest') if i < len(themes[t][1]['steps']) else None
            if rest:
                facts.append('%s: view %s, size %.2f, one colour %d %%' % (t, rest['view'], rest['size'], round(rest['flat'] * 100)))
        draw.text((x + 4, y + 24), '  |  '.join(facts), fill=(180, 240, 240), font=note)
        top = y + 44
        for t in order:
            if i < len(rows[t]):
                page.paste(rows[t][i], (x, top))
            top += height + 4
    page.save(out)


def self_test():
    """A ring on a plain picture: its line stands outside the thing ringed, in the ring's colour of each theme, with a
    soft edge beyond, and no pixel of the thing itself is drawn over."""
    ground = (40, 40, 40)
    with tempfile.TemporaryDirectory() as folder:
        Image.new('RGB', (3000, 1880), ground).save(os.path.join(folder, 'a.webp'), 'WEBP', lossless=True)
        step = {'after': 'a.webp', 'atRest': {'picture': 'a.webp', 'box': [0, 0, 948, 618], 'size': 1, 'rings': [[100, 100, 200, 40]]}}
        for theme, colour in (('dark', (111, 211, 216)), ('light', (11, 127, 134))):
            out = tile(folder, step, theme)
            k = WIDTH / 948.0
            row = round(120 * k)
            # The thing itself and a hair round it: as the picture has them, its corners aside, where the round
            # corner of the page's ring comes in as far.
            left, top, right, bottom = int(100 * k) - 1, int(100 * k) - 1, math.ceil(300 * k), math.ceil(140 * k)
            for x in range(left, right + 1):
                for y in range(top, bottom + 1):
                    if min(x - left, right - x) < 4 and min(y - top, bottom - y) < 4:
                        continue
                    assert out.getpixel((x, y)) == ground, (theme, 'drawn over the thing', x, y, out.getpixel((x, y)))
            # The line, left of the thing: the ring's colour.
            line = [out.getpixel((x, row)) for x in range(round(92 * k), round(97 * k) + 1)]
            assert any(all(abs(a - b) <= 45 for a, b in zip(p, colour)) for p in line), (theme, 'no line', line)
            # The soft edge beyond it, and nothing further out.
            soft = out.getpixel((round(92 * k) - 1, row))
            assert soft != ground and soft[1] > ground[1], (theme, 'no soft edge', soft)
            assert out.getpixel((round(80 * k), row)) == ground, (theme, 'drawn far out')
    print('self-test: ok')


def main(argv):
    ap = argparse.ArgumentParser(description='Sheets of a recording of the Feature Guide.')
    ap.add_argument('recording', nargs='?')
    ap.add_argument('--out', default='guide-sheets')
    ap.add_argument('--self-test', action='store_true')
    args = ap.parse_args(argv)
    if args.self_test:
        return self_test()
    if not args.recording:
        ap.error('a recording folder is needed')
    os.makedirs(args.out, exist_ok=True)
    walks = walks_of(args.recording)
    for feature, themes in sorted(walks.items()):
        out = os.path.join(args.out, '%s.png' % feature)
        sheet(themes, out)
        print(out)
    print('%d sheet(s)' % len(walks))


if __name__ == '__main__':
    main(sys.argv[1:])
