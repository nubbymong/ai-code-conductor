"""Cuts the README's pictures out of recorded packs (accept.cjs calls it, with the packs it has just checked).

A picture of a step is the pack's layers up to the step's picture at rest, laid one over the other (pack.py); what is
cut out of it is the box asked for, at the pictures' own two pixels to one of the window's. No ring, no pointer and no
word is drawn on it, and the PNG carries the picture alone.

    python readme-cut.py <job.json>      [{"pack": path, "step": n, "box": [x, y, w, h], "out": path}, ...]
    python readme-cut.py --self-test

A box is in the window's pixels and lies inside the window.
"""
import io
import json
import math
import os
import struct
import sys
import tempfile

from PIL import Image

MAGIC = b'AICCGPK1'


def read_pack(path):
    """A pack's header and its pictures' bytes, in the header's order."""
    with open(path, 'rb') as f:
        data = f.read()
    if data[:8] != MAGIC:
        raise ValueError('%s is not a guide pack' % os.path.basename(path))
    length = struct.unpack('<I', data[8:12])[0]
    header = json.loads(data[12:12 + length].decode('utf-8'))
    pictures, at = [], 12 + length
    for image in header['images']:
        pictures.append(data[at:at + image['bytes']])
        at += image['bytes']
    if at != len(data):
        raise ValueError('%s does not hold what it names' % os.path.basename(path))
    return header, pictures


def step_picture(header, pictures, n):
    """The window as step n rests: the layers up to the step's still, laid in their order."""
    step = next((s for s in header['steps'] if s['n'] == n), None)
    if step is None:
        raise ValueError('%s %s holds no step %s' % (header['feature'], header['theme'], n))
    scale = 2
    whole = Image.new('RGB', (header['window']['width'] * scale, header['window']['height'] * scale))
    decoded = {}
    for layer in header['layers'][:step['still']]:
        i = layer['i']
        if i not in decoded:
            decoded[i] = Image.open(io.BytesIO(pictures[i])).convert('RGB')
        whole.paste(decoded[i], (round(layer['x'] * scale), round(layer['y'] * scale)))
    return whole


def crop_of(box, size, scale=2):
    """The box in the picture's pixels: outward to whole window pixels, inside the picture."""
    x, y, w, h = box
    left, top = max(0, math.floor(x)) * scale, max(0, math.floor(y)) * scale
    right = min(size[0], math.ceil(x + w) * scale)
    bottom = min(size[1], math.ceil(y + h) * scale)
    if right <= left or bottom <= top:
        raise ValueError('the box %s is outside the window' % (box,))
    return left, top, right, bottom


def cut(job):
    """Every picture of a job, all of them made before the first is written."""
    made = []
    for one in job:
        header, pictures = read_pack(one['pack'])
        whole = step_picture(header, pictures, one['step'])
        picture = whole.crop(crop_of(one['box'], whole.size))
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
