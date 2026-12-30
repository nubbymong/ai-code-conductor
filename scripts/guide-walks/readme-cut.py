"""Cuts the pages' pictures out of recorded packs (accept.cjs calls it, with the packs it has just checked).

A picture of a step is the pack's layers up to the step's picture at rest, laid one over the other (pack.py); what is
cut out of it is the box asked for, at the pictures' own two pixels to one of the window's. No ring, no pointer and no
word is drawn on it, and the PNG carries the picture alone. A part with round corners in the app (`round`, their
radius in the window's pixels) is cut to the pixels inside its box and is see-through outside those corners.

    python readme-cut.py <job.json>      [{"pack": path, "step": n, "box": [x, y, w, h], "out": path, "round": r?}, ...]
    python readme-cut.py --self-test

A box is in the window's pixels and lies inside the window.
"""
import io
import json
import math
import os
import sys
import tempfile

from PIL import Image, ImageDraw

from packfile import SCALE, lay, read_pack


def step_picture(taken, n):
    """The window as step n rests: the layers up to the step's still (`taken` as read_pack gave it)."""
    header = taken[0]
    step = next((s for s in header['steps'] if s['n'] == n), None)
    if step is None:
        raise ValueError('%s %s holds no step %s' % (header['feature'], header['theme'], n))
    return lay(taken, step['still'], {})


def crop_of(box, size, scale=SCALE, inward=False):
    """The box in the picture's pixels, inside the picture: outward to whole window pixels, or, for a part with round
    corners (`inward`), the picture's pixels that lie wholly inside it, so none of what is behind it comes along."""
    x, y, w, h = box
    if inward:
        left, top = max(0, math.ceil(x * scale)), max(0, math.ceil(y * scale))
        right = min(size[0], math.floor((x + w) * scale))
        bottom = min(size[1], math.floor((y + h) * scale))
    else:
        left, top = max(0, math.floor(x)) * scale, max(0, math.floor(y)) * scale
        right = min(size[0], math.ceil(x + w) * scale)
        bottom = min(size[1], math.ceil(y + h) * scale)
    if right <= left or bottom <= top:
        raise ValueError('the box %s is outside the window' % (box,))
    return left, top, right, bottom


def rounded(picture, radius):
    """The picture, see-through outside corners of this radius (in its own pixels), their edge smoothed."""
    fine = 4
    w, h = picture.size
    mask = Image.new('L', (w * fine, h * fine), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w * fine - 1, h * fine - 1), radius * fine, fill=255)
    out = picture.convert('RGBA')
    out.putalpha(mask.resize((w, h), Image.LANCZOS))
    return out


def cut(job):
    """Every picture of a job, all of them made before the first is written."""
    made = []
    for one in job:
        whole = step_picture(read_pack(one['pack']), one['step'])
        round_ = one.get('round')
        picture = whole.crop(crop_of(one['box'], whole.size, inward=bool(round_)))
        if round_:
            picture = rounded(picture, round_ * SCALE)
        out = io.BytesIO()
        picture.save(out, 'PNG', optimize=True)
        made.append((one['out'], out.getvalue(), picture.size))
    for path, data, size in made:
        with open(path, 'wb') as f:
            f.write(data)
        print('%s %dx%d %.0f KB' % (os.path.basename(path), size[0], size[1], len(data) / 1024))


def self_test():
    """Two made-up walk pictures packed by pack.py, and a box cut out of the second step."""
    import numpy as np
    from pack import made_walk, pack_all

    with tempfile.TemporaryDirectory() as folder:
        first = np.zeros((192, 320, 3), dtype=np.uint8) + 40
        second = first.copy()
        second[64:128, 96:224] = (60, 200, 120)
        made_walk(os.path.join(folder, 'recording'), 'made-up', 'dark', [first, second])
        out = os.path.join(folder, 'packs')
        pack_all(os.path.join(folder, 'recording'), out, jobs=1)
        picture = os.path.join(folder, 'cut.png')
        cut([{'pack': os.path.join(out, 'made-up-dark.pack'), 'step': 2, 'box': [48, 32, 64, 32], 'out': picture}])
        with Image.open(picture) as got:
            assert got.format == 'PNG' and got.size == (128, 64), (got.format, got.size)
            r, g, b = got.convert('RGB').getpixel((64, 32))
            assert abs(r - 60) < 12 and abs(g - 200) < 12 and abs(b - 120) < 12, (r, g, b)
            assert not got.info.get('icc_profile') and not getattr(got, 'text', None), got.info
        # Round corners: see-through outside them, opaque in the middle and along the sides.
        corners = os.path.join(folder, 'corners.png')
        cut([{'pack': os.path.join(out, 'made-up-dark.pack'), 'step': 2, 'box': [48, 32, 64, 32], 'out': corners, 'round': 8}])
        with Image.open(corners) as got:
            assert got.format == 'PNG' and got.mode == 'RGBA' and got.size == (128, 64), (got.format, got.mode, got.size)
            alpha = got.getchannel('A')
            assert [alpha.getpixel(p) for p in ((0, 0), (127, 0), (0, 63), (127, 63))] == [0, 0, 0, 0], 'a corner is not clear'
            assert [alpha.getpixel(p) for p in ((64, 32), (64, 0), (0, 32), (16, 16))] == [255, 255, 255, 255], 'the part itself is clear'
            assert not got.info.get('icc_profile') and not getattr(got, 'text', None), got.info
        # A part with round corners is cut inside its box, to the picture's own pixels.
        assert crop_of([10.5, 20.25, 30, 40], (320, 192), inward=True) == (21, 41, 81, 120)
        # A box past the window's edge stops at it.
        assert crop_of([150, 80, 40, 40], (320, 192)) == (300, 160, 320, 192)
        try:
            crop_of([200, 0, 10, 10], (320, 192))
        except ValueError:
            pass
        else:
            raise AssertionError('a box outside the window was taken')
    print('self-test: ok')


def main(argv):
    if argv == ['--self-test']:
        self_test()
        return
    if len(argv) != 1:
        print('usage: python readme-cut.py <job.json> | --self-test', file=sys.stderr)
        sys.exit(64)
    with open(argv[0], encoding='utf-8') as f:
        cut(json.load(f))


if __name__ == '__main__':
    main(sys.argv[1:])
