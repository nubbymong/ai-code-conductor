"""Which steps of the Feature Guide look different from the pictures that shipped: each step's picture at rest, built
from a pack's layers, compared part by part with pack.py's own reading of what changed, at a threshold of its own for
two lossy pictures (T_LOSSY).

    python compare.py <new packs> <shipped packs> [--out <folder>]
    python compare.py --self-test              packs made-up pictures twice and compares the two takes

Each step of the packs both sides hold is in one of three lists: to look at again; small differences only (no part over
a line of text high and together under 1 % of the picture, as a clock, a usage figure or the version makes), listed apart
with where; or the same. A new or gone pack is listed to look at. Tried on two recordings of one app, of its 216 steps
27 were to look at again, 104 had small differences only and 85 were the same; between the recordings of 2.1.3-beta.43
and beta.44, whose window also differs at its foot, all 98 shared steps were to look at again. With --out it writes them
into differences.json and draws, for each feature that has any, one sheet: the shipped picture on the left, the new one
on the right, the changed parts ringed. It is for a person to look at, not a gate: it ends with 0 whatever it finds, and
with 2 where it could not compare.
"""
import argparse
import contextlib
import io
import json
import os
import re
import struct
import sys
import tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.dont_write_bytecode = True
import pack  # noqa: E402
from sheets import font  # noqa: E402

NAME = re.compile(r'^[a-z0-9-]+-(dark|light)\.pack$')
WIDTH, LABEL, MARK = 640, 26, (255, 64, 64)
# Both pictures come out of lossy files, and often out of two encodings (one take lays a step whole, the other as a
# patch), so the comparison has a threshold of its own and not the packer's for the frames of one take (10). Measured on
# two whole recordings of one app: where the words are the same, the mean of a block differs by 13.5 at most, from
# another smoothing of the same text on top of the codec. So at 14 the faintest small print can hide a change: in the
# app's faint label colour (overlay0) a digit, and at 10 px in the dark theme a whole word from one time in five to two
# in five, by how it is measured. Words in the text and subtext colours are all but always named.
T_LOSSY = 14
# A difference is small where no part is taller than a line of text with the margin the packer's rectangles carry (64 of
# the picture's pixels, 32 of the window's) and the parts together cover less than a hundredth of the picture. In the two
# takes of one app, the steps whose parts were all a line high covered 0.55 % at most.
SMALL_HIGH, SMALL_SHARE = 64, 0.01
AGAIN = 'To look at again:'
SMALL = 'Small differences only (no part over a line of text high, under 1 % of the picture), where x,y wide x high in the window:'


def read_pack(path):
    """A pack's header and its pictures' bytes, in the header's order."""
    with open(path, 'rb') as f:
        data = f.read()
    if len(data) < 12 or data[:8] != pack.MAGIC:
        raise ValueError('%s is not a guide pack' % os.path.basename(path))
    length = struct.unpack('<I', data[8:12])[0]
    if length > len(data) - 12:
        raise ValueError('%s is not whole' % os.path.basename(path))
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
    """Where two pictures of one size differ, as rectangles in their pixels, and whether that is small."""
    chain = pack.Chain(None)
    chain.size = (a.shape[1], a.shape[0])
    rects = chain.rects(chain.down(a), chain.down(b), T_LOSSY)
    small = bool(rects) and all(y1 - y0 <= SMALL_HIGH for _, y0, _, y1 in rects) and chain.area(rects) < SMALL_SHARE
    return rects, small


def compare_walk(new, old):
    """The steps of one feature and theme that look different, in the new order, then those gone, and how many are the
    same. A step is the same step by its title, so one put in before it does not move it."""
    before = {s['title']: s for s in old[0]['steps']}
    seen_new, seen_old, out, same = {}, {}, [], 0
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
        changed, small = parts(a, b)
        if changed:
            out.append(dict(entry, how='differs', still=step['still'], was=was['still'], parts=changed, small=small))
        else:
            same += 1
    out += [{'step': s['n'], 'title': s['title'], 'how': 'gone', 'was': s['still']} for s in before.values()]
    return out, same


def packs_of(folder):
    names = {n for n in os.listdir(folder) if NAME.match(n)}
    if not names:
        raise ValueError('no pack in %s' % folder)
    return names


def compare(new, old):
    """{pack name: its steps that differ, or 'new' or 'gone' for a pack only one side holds}, how many packs there are,
    and how the steps of the packs on both sides fall: to look at again, small differences only, the same."""
    ours, theirs = packs_of(new), packs_of(old)
    found, counts = {}, {'again': 0, 'small': 0, 'same': 0}
    for name in sorted(ours | theirs):
        if name not in theirs:
            found[name] = 'new'
        elif name not in ours:
            found[name] = 'gone'
        else:
            steps, same = compare_walk(read_pack(os.path.join(new, name)), read_pack(os.path.join(old, name)))
            small = sum(1 for s in steps if s.get('small'))
            counts['again'] += len(steps) - small
            counts['small'] += small
            counts['same'] += same
            if steps:
                found[name] = steps
    return found, len(ours | theirs), counts


def places(rects):
    """Where the parts are, in the window's points (the pictures are at twice its size)."""
    return '; '.join('%d,%d %dx%d' % (x0 // 2, y0 // 2, (x1 - x0) // 2, (y1 - y0) // 2) for x0, y0, x1, y1 in rects)


def lines(found, total, counts):
    again, small = [], []
    for name, steps in found.items():
        walk = name[:-len('.pack')]
        if isinstance(steps, str):
            again.append('%s: a %s pack' % (walk, 'new') if steps == 'new' else '%s: gone, the shipped pictures have it' % walk)
            continue
        for s in steps:
            if s.get('small'):
                small.append('%s: step %d "%s" at %s' % (walk, s['step'], s['title'], places(s['parts'])))
                continue
            how = 'differs in %d part(s)' % len(s['parts']) if s['how'] == 'differs' else 'is %s' % s['how']
            again.append('%s: step %d "%s" %s' % (walk, s['step'], s['title'], how))
    out = ([AGAIN] + again if again else []) + ([SMALL] + small if small else [])
    out.append('%d step(s) to look at again, %d with small differences only, %d the same (of %d)'
               % (counts['again'], counts['small'], counts['same'], sum(counts.values())))
    out.append('%d of %d pack(s) differ from what shipped' % (len(found), total))
    return out


def sheet(path, steps, new, old):
    """One feature and theme: a row for each step that differs, shipped on the left and new on the right; those to look
    at again first, then those with small differences only."""
    seen_new, seen_old, rows = {}, {}, []
    for s in sorted(steps, key=lambda step: bool(step.get('small'))):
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
        how = '%s, small' % s['how'] if s.get('small') else s['how']
        draw.text((4, top + 4), '%d. %s: %s (shipped, then new)' % (s['step'], s['title'], how), fill=(255, 225, 140), font=font(15))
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


def made_up(folder, feature, theme, steps, lossy=False):
    """A recording of made-up pictures: {title: picture}, packed by the packer itself; the pack's file. `lossy` writes
    each picture as the recorder does (WebP, quality 80)."""
    walk = os.path.join(folder, 'recording', feature, theme)
    os.makedirs(walk)
    recorded = []
    for n, (title, a) in enumerate(steps, 1):
        Image.fromarray(a).save(os.path.join(walk, '%02d-after.webp' % n), 'WEBP', **({'quality': 80} if lossy else {'lossless': True}))
        recorded.append({'n': n, 'title': title, 'view': ['all'], 'acts': [], 'shows': [], 'after': '%02d-after.webp' % n})
    with open(os.path.join(walk, 'steps.json'), 'w', encoding='utf-8') as f:
        json.dump({'feature': feature, 'theme': theme, 'name': feature, 'build': '0.0.0',
                   'window': {'width': steps[0][1].shape[1] // 2, 'height': steps[0][1].shape[0] // 2, 'scale': 2},
                   'views': {}, 'steps': recorded, 'toMap': []}, f)
    header, pictures = pack.pack_walk(walk)
    os.makedirs(os.path.join(folder, 'packs'), exist_ok=True)
    with open(os.path.join(folder, 'packs', '%s-%s.pack' % (feature, theme)), 'wb') as f:
        f.write(pack.pack_bytes(header, pictures))


TEXT = ['> Now make the discount row animate in, and give expired codes their own message',
        '  Update(src/hooks/usePromo.ts) with 9 additions and 1 removal', '  alex@example.dev   609k / 1.0m   61%   API eq $14.8300',
        '  PASS src/checkout/__tests__/Summary.test.tsx  Tests: 25 passed', 'sam.rivera@example.com   Fable 5.2 MAX   79%',
        '  + Add   Snap   Canvas   Transcripts   Browser   Artifacts', 'Baked for 2m 14s  (shift+tab to cycle)',
        'the quick brown fox 0123456789', 'Session limit resets 4:03 pm', 'pipeline  Local  GPT-5.5']


def screen_of_words(skip=(), word='Create', bar=False):
    """A made-up screen at the app's size of text (26 pixels, at twice the window): lines of it, a button with `word`
    on it and, with `bar`, a tall thin scroll bar."""
    picture = Image.new('RGB', (1600, 1000), (24, 30, 40))
    draw = ImageDraw.Draw(picture)
    letters = ImageFont.load_default(size=26)
    for i in range(20):
        if i not in skip:
            draw.text((24, 16 + i * 40), TEXT[i % len(TEXT)], font=letters,
                      fill=[(200, 205, 215), (240, 180, 90), (90, 200, 140), (110, 170, 250)][i % 4])
    draw.rounded_rectangle((1200, 880, 1400, 940), radius=12, fill=(40, 90, 160))
    draw.text((1252, 896), word, font=letters, fill=(255, 255, 255))
    if bar:
        draw.rectangle((1572, 120, 1584, 520), fill=(66, 72, 84))
    return np.asarray(picture)


def words_test(folder):
    """Two takes of a screen of text, the pictures lossy. A step reached another way in the second take is laid as a
    patch where the first take laid it whole, so the same words come out of two encodings: it must not count. One word
    of a button changes: named, among the small differences. A scroll bar comes: to look at again."""
    old, new = os.path.join(folder, 'old'), os.path.join(folder, 'new')
    made_up(old, 'words', 'dark', [('Reads', screen_of_words()), ('Says', screen_of_words()), ('Scrolls', screen_of_words())], lossy=True)
    made_up(new, 'words', 'dark', [('Before', screen_of_words(skip=range(4))), ('Reads', screen_of_words()),
                                   ('Says', screen_of_words(word='Launch')), ('Scrolls', screen_of_words(bar=True))], lossy=True)
    a, b = read_pack(os.path.join(old, 'packs', 'words-dark.pack')), read_pack(os.path.join(new, 'packs', 'words-dark.pack'))
    chain = pack.Chain(None)
    chain.size = (1600, 1000)
    reads = [chain.down(rest(taken, taken[0]['steps'][n]['still'], {})) for taken, n in ((a, 0), (b, 1))]
    assert chain.rects(reads[0], reads[1], pack.T_FRAME), 'the made-up takes carry no noise: the case says nothing'
    result = compare(os.path.join(new, 'packs'), os.path.join(old, 'packs'))
    found, total = result[:2]
    steps = {s['title']: s for s in found['words-dark.pack']}
    assert 'Reads' not in steps, 'the same words laid two ways counted: %s' % steps['Reads']
    assert sorted(steps) == ['Before', 'Says', 'Scrolls'], steps
    assert steps['Says']['small'] and not steps['Scrolls'].get('small') and not steps['Before'].get('small'), steps
    for x0, y0, x1, y1 in steps['Says']['parts']:
        assert 1180 <= x0 < x1 <= 1420 and 860 <= y0 < y1 <= 960, steps['Says']
    said = lines(*result)
    again, small = said.index(AGAIN), said.index(SMALL)
    assert again < said.index('words-dark: step 4 "Scrolls" differs in 1 part(s)') < small, said
    assert any(re.match(r'words-dark: step 3 "Says" at 6\d\d,4\d\d \d+x\d+', line) for line in said[small:]), said
    assert '2 step(s) to look at again, 1 with small differences only, 1 the same (of 4)' in said, said


def refusals_test(folder, whole):
    """What cannot be compared says so and ends with 2: a folder with no pack, a file that is no pack, and a pack cut
    short at its start, in its header and in its last picture."""
    with open(whole, 'rb') as f:
        data = f.read()
    for k, broken in enumerate([None, b'no pack at all, only words', data[:8], data[:10], data[:40], data[:-1]]):
        cut_folder = os.path.join(folder, 'cut-%d' % k)
        os.makedirs(cut_folder)
        if broken is not None:
            with open(os.path.join(cut_folder, os.path.basename(whole)), 'wb') as f:
                f.write(broken)
        said = io.StringIO()
        try:
            with contextlib.redirect_stdout(said):
                main([cut_folder, cut_folder])
            code = 0
        except SystemExit as end:
            code = end.code
        assert code == 2 and said.getvalue().startswith('could not compare: '), (k, code, said.getvalue())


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
        found, total, counts = compare(os.path.join(new, 'packs'), os.path.join(old, 'packs'))
        assert total == 2 and found['made-up-light.pack'] == 'gone', found
        steps = {s['title']: s for s in found['made-up-dark.pack']}
        assert sorted(steps) == ['Changes', 'Comes', 'Goes'], lines(found, total, counts)
        assert [steps[t]['how'] for t in ('Changes', 'Comes', 'Goes')] == ['differs', 'new', 'gone'], steps
        (x0, y0, x1, y1), = steps['Changes']['parts']
        assert x0 <= 320 and y0 <= 240 and x1 >= 416 and y1 >= 288 and x1 - x0 < 200 and y1 - y0 < 120, steps['Changes']
        same = compare(os.path.join(old, 'packs'), os.path.join(old, 'packs'))[0]
        assert same == {}, same
        out = os.path.join(folder, 'out')
        write_out(out, found, os.path.join(new, 'packs'), os.path.join(old, 'packs'))
        assert sorted(os.listdir(out)) == ['differences.json', 'made-up-dark.png']
        with Image.open(os.path.join(out, 'made-up-dark.png')) as drawn:
            assert drawn.width == 2 * WIDTH + 10
        words_test(os.path.join(folder, 'words'))
        refusals_test(folder, os.path.join(old, 'packs', 'made-up-dark.pack'))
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
        found, total, counts = compare(args.new, args.shipped)
        if args.out:
            write_out(args.out, found, args.new, args.shipped)
    except (OSError, ValueError, KeyError) as e:
        print('could not compare: %s' % e)
        sys.exit(2)
    print('\n'.join(lines(found, total, counts)))


if __name__ == '__main__':
    main(sys.argv[1:])
