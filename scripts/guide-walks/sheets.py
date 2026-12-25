"""One sheet for each feature of a recording, to look at: every step as it stands still on the guide's page, dark
above light, with what is ringed, its view, size and share of one colour.

    python sheets.py <recording folder> --out <folder>

The recorder wrote each step's picture at rest into its steps.json (atRest); a walk without it shows the step's last
picture whole. A walk the view rules failed wrote steps-failed.json: its sheet says FAILED, and nothing packs it.
"""
import argparse
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

WIDTH = 640
COLUMNS = 3
STAGE_RATIO = 618 / 948
GROUND = (70, 0, 70)


def font(size):
    for name in ('DejaVuSans.ttf', 'segoeui.ttf', 'arial.ttf'):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def tile(folder, step):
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
    draw = ImageDraw.Draw(out)
    for bx, by, bw, bh in rest['rings']:
        px = left + (bx - x) * small.width / w
        py = top + (by - y) * small.height / h
        draw.rectangle((px - 2, py - 2, px + bw * small.width / w + 2, py + bh * small.height / h + 2), outline=(255, 170, 40), width=3)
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
    rows = {t: [tile(themes[t][0], s) for s in themes[t][1]['steps']] for t in order}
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


def main(argv):
    ap = argparse.ArgumentParser(description='Sheets of a recording of the Feature Guide.')
    ap.add_argument('recording')
    ap.add_argument('--out', default='guide-sheets')
    args = ap.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    walks = walks_of(args.recording)
    for feature, themes in sorted(walks.items()):
        out = os.path.join(args.out, '%s.png' % feature)
        sheet(themes, out)
        print(out)
    print('%d sheet(s)' % len(walks))


if __name__ == '__main__':
    main(sys.argv[1:])
