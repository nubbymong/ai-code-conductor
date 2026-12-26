"""Which steps of the Feature Guide look different from the pictures that shipped: each step's picture at rest, built
from a pack's layers, compared part by part with pack.py's own reading of what changed.

    python compare.py <new packs> <shipped packs> [--out <folder>]
    python compare.py --self-test              packs made-up pictures twice and compares the two takes

It lists each step that differs, is new or is gone. With --out it writes them into differences.json and draws, for each
feature that has any, one sheet: the shipped picture on the left, the new one on the right, the changed parts ringed.
It is for a person to look at, not a gate: it ends with 0 whatever it finds, and with 2 where it could not compare.
"""
import argparse
import io
import json
import os
import re
import struct
import sys
import tempfile

import numpy as np
from PIL import Image, ImageDraw

sys.dont_write_bytecode = True
import pack  # noqa: E402
from sheets import font  # noqa: E402

NAME = re.compile(r'^[a-z0-9-]+-(dark|light)\.pack$')
WIDTH, LABEL, MARK = 640, 26, (255, 64, 64)


def read_pack(path):
    """A pack's header and its pictures' bytes, in the header's order."""
    with open(path, 'rb') as f:
        data = f.read()
    if data[:8] != pack.MAGIC:
        raise ValueError('%s is not a guide pack' % os.path.basename(path))
    length = struct.unpack('<I', data[8:12])[0]
    header = json.loads(data[12:12 + length].decode('utf-8'))
    pictures, at = [], 12 + length
    for image in header['images']:
        pictures.append(data[at:at + image['bytes']])
        at += image['bytes']
    if at != len(data):
        raise ValueError('%s is not whole' % os.path.basename(path))
    return header, pictures


def rest(taken, count, seen):
    """The picture the first `count` layers give: the last whole picture among them, then what changed."""
    header, pictures = taken
    layers = header['layers'][:count]
    start = max(k for k, layer in enumerate(layers) if layer.get('plate'))
    canvas = None
    for layer in layers[start:]:
        if layer['i'] not in seen:
            seen[layer['i']] = Image.open(io.BytesIO(pictures[layer['i']])).convert('RGB')
        if canvas is None:
            canvas = seen[layer['i']].copy()
        else:
            canvas.paste(seen[layer['i']], (round(layer['x'] * 2), round(layer['y'] * 2)))
    return np.asarray(canvas)


def parts(a, b):
    """Where two pictures of one size differ, as rectangles in their pixels. The coarse of the packer's two readings:
    both pictures come out of lossy files."""
    chain = pack.Chain(None)
    chain.size = (a.shape[1], a.shape[0])
    return chain.rects(chain.down(a), chain.down(b), pack.T_FRAME)


def compare_walk(new, old):
    """The steps of one feature and theme that look different, in the new order, then those gone. A step is the same
    step by its title, so one put in before it does not move it."""
    before = {s['title']: s for s in old[0]['steps']}
    seen_new, seen_old, out = {}, {}, []
    for step in new[0]['steps']:
        was = before.pop(step['title'], None)
        entry = {'step': step['n'], 'title': step['title']}
        if was is None:
            out.append(dict(entry, how='new', still=step['still']))
            continue
        a, b = rest(old, was['still'], seen_old), rest(new, step['still'], seen_new)
        if a.shape != b.shape:
            out.append(dict(entry, how='of another size', still=step['still'], was=was['still']))
            continue
        changed = parts(a, b)
        if changed:
            out.append(dict(entry, how='differs', still=step['still'], was=was['still'], parts=changed))
    out += [{'step': s['n'], 'title': s['title'], 'how': 'gone', 'was': s['still']} for s in before.values()]
    return out


def packs_of(folder):
    names = {n for n in os.listdir(folder) if NAME.match(n)}
    if not names:
        raise ValueError('no pack in %s' % folder)
    return names


def compare(new, old):
    """{pack name: its steps that differ, or 'new' or 'gone' for a pack only one side holds}."""
    ours, theirs = packs_of(new), packs_of(old)
    found = {}
    for name in sorted(ours | theirs):
        if name not in theirs:
            found[name] = 'new'
        elif name not in ours:
            found[name] = 'gone'
        else:
            steps = compare_walk(read_pack(os.path.join(new, name)), read_pack(os.path.join(old, name)))
            if steps:
                found[name] = steps
    return found, len(ours | theirs)


def lines(found, total):
    out = []
    for name, steps in found.items():
        walk = name[:-len('.pack')]
        if isinstance(steps, str):
            out.append('%s: a %s pack' % (walk, 'new') if steps == 'new' else '%s: gone, the shipped pictures have it' % walk)
            continue
        for s in steps:
            how = 'differs in %d part(s)' % len(s['parts']) if s['how'] == 'differs' else 'is %s' % s['how']
            out.append('%s: step %d "%s" %s' % (walk, s['step'], s['title'], how))
    out.append('%d of %d pack(s) differ from what shipped' % (len(found), total))
    return out


def sheet(path, steps, new, old):
    """One feature and theme: a row for each step that differs, shipped on the left and new on the right."""
    seen_new, seen_old, rows = {}, {}, []
    for s in steps:
        left = rest(old, s['was'], seen_old) if 'was' in s else None
        right = rest(new, s['still'], seen_new) if 'still' in s else None
        tiles = []
        for a in (left, right):
            if a is None:
                tiles.append(None)
                continue
            picture = Image.fromarray(a).copy()
            draw = ImageDraw.Draw(picture)
            for x0, y0, x1, y1 in s.get('parts', []):
                draw.rectangle((x0, y0, x1 - 1, y1 - 1), outline=MARK, width=max(2, picture.width // 320))
            tiles.append(picture.resize((WIDTH, round(picture.height * WIDTH / picture.width)), Image.LANCZOS))
        rows.append((s, tiles))
    heights = [max(t.height for t in tiles if t is not None) for _, tiles in rows]
    page = Image.new('RGB', (2 * WIDTH + 10, sum(h + LABEL + 8 for h in heights)), (32, 32, 36))
    draw = ImageDraw.Draw(page)
    top = 0
    for (s, tiles), height in zip(rows, heights):
        draw.text((4, top + 4), '%d. %s: %s (shipped, then new)' % (s['step'], s['title'], s['how']), fill=(255, 225, 140), font=font(15))
        for k, tile in enumerate(tiles):
            if tile is not None:
                page.paste(tile, (k * (WIDTH + 10), top + LABEL))
        top += height + LABEL + 8
    page.save(path)


def write_out(out, found, new, old):
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, 'differences.json'), 'w', encoding='utf-8') as f:
        json.dump(found, f, ensure_ascii=False, indent=1)
    for name, steps in found.items():
        if not isinstance(steps, str):
            sheet(os.path.join(out, name[:-len('.pack')] + '.png'), steps,
                  read_pack(os.path.join(new, name)), read_pack(os.path.join(old, name)))


def made_up(folder, feature, theme, steps):
    """A recording of made-up pictures: {title: picture}, packed by the packer itself; the pack's file."""
    walk = os.path.join(folder, 'recording', feature, theme)
    os.makedirs(walk)
    recorded = []
    for n, (title, a) in enumerate(steps, 1):
        Image.fromarray(a).save(os.path.join(walk, '%02d-after.webp' % n), 'WEBP', lossless=True)
        recorded.append({'n': n, 'title': title, 'view': ['all'], 'acts': [], 'shows': [], 'after': '%02d-after.webp' % n})
    with open(os.path.join(walk, 'steps.json'), 'w', encoding='utf-8') as f:
        json.dump({'feature': feature, 'theme': theme, 'name': feature, 'build': '0.0.0', 'window': {'width': 320, 'height': 200, 'scale': 2},
                   'views': {}, 'steps': recorded, 'toMap': []}, f)
    header, pictures = pack.pack_walk(walk)
    os.makedirs(os.path.join(folder, 'packs'), exist_ok=True)
    with open(os.path.join(folder, 'packs', '%s-%s.pack' % (feature, theme)), 'wb') as f:
        f.write(pack.pack_bytes(header, pictures))


def self_test():
    """Two takes of a made-up feature. One step is reached the other way round in the second take, so its picture is built
    from other layers: it must not count. One changes in one place, one is new, one is gone, and a pack is only in the
    shipped take."""
    def screen(*blocks):
        a = np.zeros((400, 640, 3), dtype=np.uint8) + 30
        a[::9, 40:600] = (90, 90, 110)
        for x, y, colour in blocks:
            a[y:y + 48, x:x + 96] = colour
        return a

    one, two = screen((64, 64, (200, 120, 60))), screen((64, 64, (200, 120, 60)), (320, 240, (60, 200, 120)))
    three, other = screen((480, 320, (120, 90, 220))), screen((64, 64, (200, 120, 60)), (320, 240, (220, 60, 90)))
    with tempfile.TemporaryDirectory() as folder:
        old, new = os.path.join(folder, 'old'), os.path.join(folder, 'new')
        made_up(old, 'made-up', 'dark', [('First', one), ('Second', two), ('Changes', two), ('Goes', three)])
        made_up(old, 'made-up', 'light', [('First', one)])
        made_up(new, 'made-up', 'dark', [('Second', two), ('First', one), ('Changes', other), ('Comes', three)])
        found, total = compare(os.path.join(new, 'packs'), os.path.join(old, 'packs'))
        assert total == 2 and found['made-up-light.pack'] == 'gone', found
        steps = {s['title']: s for s in found['made-up-dark.pack']}
        assert sorted(steps) == ['Changes', 'Comes', 'Goes'], lines(found, total)
        assert [steps[t]['how'] for t in ('Changes', 'Comes', 'Goes')] == ['differs', 'new', 'gone'], steps
        (x0, y0, x1, y1), = steps['Changes']['parts']
        assert x0 <= 320 and y0 <= 240 and x1 >= 416 and y1 >= 288 and x1 - x0 < 200 and y1 - y0 < 120, steps['Changes']
        same, _ = compare(os.path.join(old, 'packs'), os.path.join(old, 'packs'))
        assert same == {}, same
        out = os.path.join(folder, 'out')
        write_out(out, found, os.path.join(new, 'packs'), os.path.join(old, 'packs'))
        assert sorted(os.listdir(out)) == ['differences.json', 'made-up-dark.png']
        with Image.open(os.path.join(out, 'made-up-dark.png')) as drawn:
            assert drawn.width == 2 * WIDTH + 10
    print('self-test: ok')


def main(argv):
    ap = argparse.ArgumentParser(description='Which steps of the Feature Guide differ from the pictures that shipped.')
    ap.add_argument('new', nargs='?')
    ap.add_argument('shipped', nargs='?')
    ap.add_argument('--out')
    ap.add_argument('--self-test', action='store_true')
    args = ap.parse_args(argv)
    if args.self_test:
        return self_test()
    if not args.new or not args.shipped:
        ap.error('name the folder of the new packs and the folder of the shipped ones')
    try:
        found, total = compare(args.new, args.shipped)
        if args.out:
            write_out(args.out, found, args.new, args.shipped)
    except (OSError, ValueError, KeyError) as e:
        print('could not compare: %s' % e)
        sys.exit(2)
    print('\n'.join(lines(found, total)))


if __name__ == '__main__':
    main(sys.argv[1:])
