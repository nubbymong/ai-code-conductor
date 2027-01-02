"""Packs each recorded walk, one feature and one theme, into one file for the Feature Guide's page.

The recorder's pictures become one chain of layers: a layer is a whole picture of the window (a plate) or the part that
changed since the state before (a patch), AVIF at twice the window's size. Every pixel is cut from a recorded picture.
A picture of a step is "the layers up to number k". A step's picture at rest is `still`; an act that moves the screen
also has the pictures it goes through, and one that only rests the pointer has none of its own.

    python pack.py <recording folder> --out <folder>      one <feature>-<theme>.pack for each steps.json found
    python pack.py --self-test                            packs made-up pictures, reads them back, and compares walks
                                                          packed side by side with one after the other

A pack: the eight bytes AICCGPK1, the length of the header as four bytes (little end first), the header as JSON in
UTF-8, then each picture's bytes in the order the header names them. unpack.cjs lays it out.
"""
import argparse
import contextlib
import hashlib
import io
import json
import multiprocessing
import os
import re
import struct
import sys
import tempfile
from concurrent.futures import Future, ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool

import numpy as np
from PIL import Image

from packfile import MAGIC, lay

QUALITY, QUALITY_PLATE, SUBSAMPLING = 46, 40, '4:4:4'
# A cell, in picture pixels; a change is looked for in blocks of half a cell, averaged, so that the noise of the two
# kinds of capture goes and a real change stays.
CELL = 16
# A still against stills is read finely, anything with a frame coarsely.
T_STILL, T_FRAME = 7, 10
# A still is read once more for what is faint: a square or a strip of blocks (rows, columns) whose colour went the same
# way by more than this on average, as a card does that is hardly darker than the page, or a thin line. The noise of a
# capture goes both ways, so it does not add up.
T_FAINT, FAINT = 3, ((4, 4), (1, 16), (16, 1))
# And a third time, pixel by pixel, for a letter or a digit that gave way to another with as much ink: this many pixels
# of a block over so many levels off.
T_STROKE, STROKE = 30, 3
# Frames kept of one act: at most this many of its small changes (typing).
SMALL_FRAMES = 14
# The acts whose motion the page plays; a resting pointer and a wait for nothing film only what moves by itself.
MOVING = ('press', 'right-press', 'type', 'key', 'drag', 'scroll')
FRAME_RE = re.compile(r'-f\d+\.webp$')


class Chain:
    """The layers of one walk as they are laid one over the other."""

    def __init__(self, folder):
        self.folder = folder
        self.images, self.index, self.layers, self.bytes = [], {}, [], []
        self.at = {}
        self.prev = self.prev4 = self.prev_name = None
        self.dirty = []
        self.snaps = []
        self.size = None

    def load(self, name):
        if not re.match(r'^[\w.-]+\.webp$', name):
            raise ValueError('a picture of another folder: %r' % name)
        a = np.asarray(Image.open(os.path.join(self.folder, name)).convert('RGB'))
        if self.size is None:
            self.size = (a.shape[1], a.shape[0])
        if (a.shape[1], a.shape[0]) != self.size:
            raise ValueError('%s is not the size of the first picture' % name)
        return a

    def down(self, a):
        w, h = self.size
        return a[:h // 8 * 8, :w // 8 * 8].astype(np.float32).reshape(h // 8, 8, w // 8, 8, 3).mean(axis=(1, 3))

    def rects(self, a4, b4, threshold, still=None):
        """What changed between two pictures, given as their blocks. For a picture at rest `still` holds the two pictures
        themselves."""
        d = np.abs(a4 - b4).max(axis=2) > threshold
        if still:
            d |= strokes(*still)
            d |= faint(a4, b4, d)
        h, w = d.shape
        p = np.zeros(((h + 1) // 2 * 2, (w + 1) // 2 * 2), dtype=bool)
        p[:h, :w] = d
        cells = p.reshape(p.shape[0] // 2, 2, p.shape[1] // 2, 2).any(axis=(1, 3))
        out = []
        cut(cells, 0, cells.shape[0], 0, cells.shape[1], 4, out)
        width, height = self.size
        res = []
        for x0, y0, x1, y1 in out:
            x0, y0 = max(0, x0 - 8), max(0, y0 - 8)
            x1, y1 = min(width, x1 + 8), min(height, y1 + 8)
            if y1 >= height // CELL * CELL:
                y1 = height
            if x1 >= width // CELL * CELL:
                x1 = width
            res.append([x0, y0, x1, y1])
        return merge(res)

    def area(self, rects):
        return sum((r[2] - r[0]) * (r[3] - r[1]) for r in rects) / float(self.size[0] * self.size[1])

    def encode(self, a, box):
        x0, y0, x1, y1 = box
        crop = Image.fromarray(a[y0:y1, x0:x1])
        whole = (x1 - x0) * (y1 - y0) > 0.5 * self.size[0] * self.size[1]
        q = QUALITY_PLATE if whole else QUALITY
        key = hashlib.sha1(crop.tobytes() + str((crop.size, q, SUBSAMPLING)).encode('ascii')).hexdigest()[:20]
        if key not in self.index:
            out = io.BytesIO()
            crop.save(out, 'AVIF', quality=q, speed=4 if whole else 6, subsampling=SUBSAMPLING)
            self.index[key] = len(self.images)
            self.images.append({'name': key + '.avif', 'bytes': out.tell()})
            self.bytes.append(out.getvalue())
        return self.index[key]

    def add_layer(self, a, box, plate=False):
        x0, y0, x1, y1 = box
        layer = {'i': self.encode(a, box), 'x': x0 / 2, 'y': y0 / 2, 'w': (x1 - x0) / 2, 'h': (y1 - y0) / 2}
        if plate:
            layer['plate'] = 1
        self.layers.append(layer)

    def plate(self, a):
        self.add_layer(a, (0, 0) + self.size, plate=True)
        self.prev, self.prev4 = a, self.down(a)

    def lay(self, a, rects):
        if not rects:
            return
        comp = self.prev.copy()
        for r in rects:
            self.add_layer(a, r)
            comp[r[1]:r[3], r[0]:r[2]] = a[r[1]:r[3], r[0]:r[2]]
        self.prev, self.prev4 = comp, self.down(comp)

    def state(self, name):
        """Adds what `name` changes against the state before; the number of layers after it. A picture already laid is
        the layers up to where it was laid, and costs nothing again."""
        if name == self.prev_name:
            return len(self.layers)
        if name in self.at:
            return self.at[name]
        a = self.load(name)
        frame = bool(FRAME_RE.search(name))
        if self.prev is None:
            self.plate(a)
        else:
            a4 = self.down(a)
            if frame:
                rects = self.rects(self.prev4, a4, T_FRAME)
            else:
                rects = merge(self.rects(self.prev4, a4, T_FRAME if self.dirty else T_STILL, still=(self.prev, a)) + self.dirty)
            if self.area(rects) <= 0.5:
                self.lay(a, rects)
                self.dirty = merge(self.dirty + rects) if frame else []
            else:
                self.screen_back(a, a4, frame)
        self.prev_name = name
        self.at[name] = len(self.layers)
        return len(self.layers)

    def screen_back(self, a, a4, frame):
        """A large change: a screen seen before is taken back where it is nearly that again, else a new plate."""
        for snap in reversed(self.snaps):
            rects = merge(self.rects(snap['d4'], a4, T_FRAME, still=None if frame else (snap['img'], a)) + snap['dirty'])
            if self.area(rects) < 0.2:
                self.layers.extend([dict(l) for l in self.layers[snap['start']:snap['end']]])
                self.prev, self.prev4 = snap['img'], snap['d4']
                self.lay(a, rects)
                self.dirty = rects if frame else []
                return
        start = max(k for k, l in enumerate(self.layers) if l.get('plate'))
        self.snaps.append({'start': start, 'end': len(self.layers), 'img': self.prev, 'd4': self.prev4, 'dirty': list(self.dirty)})
        del self.snaps[:-3]
        self.plate(a)
        self.dirty = [[0, 0] + list(self.size)] if frame else []

    def frames(self, frames):
        """Of one act's frames, the small changes, as states: a frame that redraws much of the window is left out, and
        the picture after it draws that once."""
        small = [f for f in frames if self.area(self.rects(self.prev4, self.down(self.load(f['file'])), T_FRAME)) <= 0.10]
        if len(small) > SMALL_FRAMES:
            step = len(small) / float(SMALL_FRAMES)
            small = [small[k] for k in sorted(set([int(n * step) for n in range(SMALL_FRAMES)] + [len(small) - 1]))]
        kept = []
        for f in small:
            before = len(self.layers)
            end = self.state(f['file'])
            if end != before:
                kept.append({'ms': f['ms'], 'end': end})
        return kept


def strokes(a, b):
    """The blocks in which at least STROKE pixels are more than T_STROKE off."""
    h, w = a.shape[0] // 8, a.shape[1] // 8
    off = (np.maximum(a, b) - np.minimum(a, b))[:h * 8, :w * 8].max(axis=2) > T_STROKE
    return off.reshape(h, 8, w, 8).sum(axis=(1, 3)) >= STROKE


def faint(a4, b4, seen):
    """The blocks of every square and strip of FAINT whose mean change, its sign kept, is over T_FAINT. The blocks `seen`
    already count for nothing, so a strong change is not one of all that stands round it."""
    change = (a4 - b4).astype(np.float64)
    change[seen] = 0
    total = np.pad(change.cumsum(axis=0).cumsum(axis=1), ((1, 0), (1, 0), (0, 0)))
    out = np.zeros(change.shape[:2], dtype=bool)
    for h, w in FAINT:
        if h > out.shape[0] or w > out.shape[1]:
            continue
        sums = total[h:, w:] - total[:-h, w:] - total[h:, :-w] + total[:-h, :-w]
        hit = np.abs(sums).max(axis=2) > T_FAINT * h * w
        for y in range(h):
            for x in range(w):
                out[y:y + hit.shape[0], x:x + hit.shape[1]] |= hit
    return out


def gaps(v):
    """The longest run of False between Trues: (length, start)."""
    best, run, start, seen = (0, 0), 0, 0, False
    for i, x in enumerate(v):
        if x:
            if seen and run > best[0]:
                best = (run, start)
            run, seen = 0, True
        else:
            if run == 0:
                start = i
            run += 1
    return best


def cut(m, y0, y1, x0, x1, gap, out):
    """The changed cells as rectangles, cut apart where a gap of `gap` cells or more crosses them."""
    sub = m[y0:y1, x0:x1]
    if not sub.any():
        return
    r, c = np.where(sub.any(axis=1))[0], np.where(sub.any(axis=0))[0]
    y0, y1, x0, x1 = y0 + r[0], y0 + r[-1] + 1, x0 + c[0], x0 + c[-1] + 1
    sub = m[y0:y1, x0:x1]
    gr, gc = gaps(sub.any(axis=1)), gaps(sub.any(axis=0))
    if max(gr[0], gc[0]) < gap:
        out.append([int(x0) * CELL, int(y0) * CELL, int(x1) * CELL, int(y1) * CELL])
    elif gr[0] >= gc[0]:
        cut(m, y0, y0 + gr[1], x0, x1, gap, out)
        cut(m, y0 + gr[1] + gr[0], y1, x0, x1, gap, out)
    else:
        cut(m, y0, y1, x0, x0 + gc[1], gap, out)
        cut(m, y0, y1, x0 + gc[1] + gc[0], x1, gap, out)


def merge(rects):
    """Rectangles that overlap, joined."""
    res = [list(r) for r in rects]
    while True:
        for i in range(len(res)):
            for j in range(i + 1, len(res)):
                a, b = res[i], res[j]
                if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                    res[i] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                    del res[j]
                    break
            else:
                continue
            break
        else:
            return res


def pick(source, keys):
    return {k: source[k] for k in keys if k in source}


def pack_walk(folder):
    """One feature and theme: the folder of its steps.json. Gives the header and the pictures' bytes."""
    with open(os.path.join(folder, 'steps.json'), encoding='utf-8') as f:
        record = json.load(f)
    chain = Chain(folder)
    steps = []
    for s in record['steps']:
        step = pick(s, ['n', 'title', 'says', 'words', 'view', 'cut', 'rest'])
        step['acts'] = []
        for act in s['acts']:
            out = pick(act, ['do', 'text', 'key', 'by', 'aim', 'point', 'toPoint', 'lit', 'tells'])
            moves = act['do'] in MOVING or act.get('expected')
            if act.get('target'):
                out['target'] = pick(act['target'], ['id', 'file', 'name', 'box'])
            if moves:
                out['before'] = chain.state(act['before'])
                if act.get('over'):
                    out['over'] = chain.state(act['over'])
                out['frames'] = chain.frames(act.get('frames') or [])
                out['after'] = chain.state(act['after'])
            step['acts'].append(out)
        step['shows'] = [pick(t, ['id', 'file', 'name', 'box', 'boxBefore', 'in', 'view']) for t in s.get('shows') or []]
        # The lists open in that picture, their places alone: the page moves its view to hold them (guide/view.ts).
        lists = [{'box': one['box']} for one in s.get('lists') or []]
        if lists:
            step['lists'] = lists
        step['still'] = chain.state((s.get('atRest') or {}).get('picture') or s['after'])
        steps.append(step)
    header = {
        'v': 1, 'feature': record['feature'], 'theme': record['theme'], 'name': record['name'], 'build': record.get('build'),
        # The walk file this was recorded from (lib/walk-hash.cjs): what lays a pack out refuses another's.
        'walkSha256': record.get('walkSha256'),
        'window': pick(record['window'], ['width', 'height']), 'views': record['views'],
        'images': chain.images, 'layers': chain.layers, 'steps': steps,
    }
    return header, chain.bytes


def pack_bytes(header, pictures):
    head = json.dumps(header, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')
    return b''.join([MAGIC, struct.pack('<I', len(head)), head] + pictures)


def walks_of(folder):
    """Every folder under a recording that holds a walk's steps.json."""
    return sorted(root for root, _, files in os.walk(folder) if 'steps.json' in files)


def pack_file(folder):
    """One walk, packed: its pack's name, the pack's bytes and the line to print of it. It reads and gives back only,
    so that it can run in a process of its own."""
    header, pictures = pack_walk(folder)
    data = pack_bytes(header, pictures)
    name = '%s-%s.pack' % (header['feature'], header['theme'])
    if not re.match(r'^[a-z0-9-]+-(dark|light)\.pack$', name):
        raise ValueError('a walk with a name no pack takes: %r' % name)
    steps = len(header['steps'])
    line = ('%-32s %2d steps %3d layers %3d pictures %7.0f KB (%.0f KB a step)'
            % (name, steps, len(header['layers']), len(header['images']), len(data) / 1024, len(data) / 1024 / max(1, steps)))
    return name, data, line


def pack_all(source, out, jobs=None):
    """Every walk under `source`, packed into `out`, `jobs` walks at a time, each in a process of its own: one for each
    processor the machine has. The files, their bytes, the lines and their order are those of one walk after the other.
    A walk that cannot be packed is named, and nothing from it on is written. A process ended from outside is said so:
    it breaks the whole pool, so which walk it held is not known."""
    os.makedirs(out, exist_ok=True)
    folders = walks_of(source)
    jobs = min(jobs or os.cpu_count() or 1, len(folders))
    # Each process starts afresh, on every system alike. The encoder keeps its own number of threads in each, as a
    # picture's bytes go by it.
    pool = ProcessPoolExecutor(max_workers=jobs, mp_context=multiprocessing.get_context('spawn')) if jobs > 1 else None
    total = 0
    try:
        ahead = [pool.submit(pack_file, folder) if pool else None for folder in folders]
        for folder, waiting in zip(folders, ahead):
            try:
                name, data, line = waiting.result() if waiting else pack_file(folder)
            except BrokenProcessPool as e:
                raise ValueError('a packing process was ended from outside, so the walk it held is not known: %s' % e) from e
            except Exception as e:
                raise ValueError('the walk %s could not be packed: %s' % (os.path.relpath(folder, source).replace(os.sep, '/'), e)) from e
            with open(os.path.join(out, name), 'wb') as f:
                f.write(data)
            total += len(data)
            print(line)
    finally:
        if pool:
            pool.shutdown(cancel_futures=True)
    print('%d pack(s), %.0f KB' % (len(folders), total / 1024))


def self_test():
    """Two made-up pictures, packed and read back: one plate, then one patch over what changed. Then four small made-up
    walks, packed by up to three processes side by side and one after the other, and compared."""
    with tempfile.TemporaryDirectory() as folder:
        walk = os.path.join(folder, 'made-up', 'dark')
        os.makedirs(walk)
        first = np.zeros((192, 320, 3), dtype=np.uint8) + 40
        first[20:60, 20:120] = (200, 120, 60)
        second = first.copy()
        second[128:160, 224:288] = (60, 200, 120)
        for name, a in (('01-1-before.webp', first), ('01-after.webp', second)):
            Image.fromarray(a).save(os.path.join(walk, name), 'WEBP', lossless=True)
        act = {'do': 'press', 'before': '01-1-before.webp', 'after': '01-after.webp', 'frames': [], 'target': {'name': 'Launch', 'box': [1, 2, 3, 4], 'anchor': {}}}
        step = {'n': 1, 'title': 'Launch it', 'says': 'Launch starts it.', 'view': ['all'], 'acts': [act], 'shows': [], 'after': '01-after.webp',
                'lists': [{'name': 'Choices', 'box': [5, 6, 7, 8]}]}
        with open(os.path.join(walk, 'steps.json'), 'w', encoding='utf-8') as f:
            json.dump({'feature': 'made-up', 'theme': 'dark', 'name': 'Made up', 'build': '0.0.0', 'walkSha256': 'a' * 64, 'window': {'width': 160, 'height': 96, 'scale': 2},
                       'views': {'all': {'b': [0, 0, 160, 96]}}, 'steps': [step], 'toMap': []}, f)
        out = os.path.join(folder, 'packs')
        pack_all(folder, out)
        with open(os.path.join(out, 'made-up-dark.pack'), 'rb') as f:
            data = f.read()
    assert data[:8] == MAGIC
    length = struct.unpack('<I', data[8:12])[0]
    header = json.loads(data[12:12 + length].decode('utf-8'))
    assert len(data) == 12 + length + sum(i['bytes'] for i in header['images'])
    assert header['walkSha256'] == 'a' * 64, header
    assert [l.get('plate') for l in header['layers']] == [1, None], header['layers']
    plate, patch = header['layers']
    assert (plate['x'], plate['y'], plate['w'], plate['h']) == (0, 0, 160, 96)
    assert patch['x'] <= 112 and patch['y'] <= 64 and patch['x'] + patch['w'] >= 144 and patch['y'] + patch['h'] >= 80 and patch['w'] < 80, patch
    act = header['steps'][0]['acts'][0]
    assert (act['before'], act['after'], header['steps'][0]['still']) == (1, 2, 2), act
    assert act['target'] == {'name': 'Launch', 'box': [1, 2, 3, 4]}
    # The open lists of the picture at rest go to the page, their places alone: it holds them in view.
    assert header['steps'][0]['lists'] == [{'box': [5, 6, 7, 8]}], header['steps'][0]
    at = 12 + length
    for image in header['images']:
        picture = Image.open(io.BytesIO(data[at:at + image['bytes']]))
        assert picture.format == 'AVIF'
        at += image['bytes']
    with tempfile.TemporaryDirectory() as folder:
        left_over_test(folder)
    with tempfile.TemporaryDirectory() as folder:
        side_by_side_test(folder)
    print('self-test: ok')


def made_walk(recording, feature, theme, pictures):
    """A walk of made-up pictures as the recorder leaves one, one picture a step, in <recording>/<feature>/<theme>."""
    walk = os.path.join(recording, feature, theme)
    os.makedirs(walk)
    steps = []
    for n, a in enumerate(pictures, 1):
        name = '%02d-after.webp' % n
        Image.fromarray(a).save(os.path.join(walk, name), 'WEBP', lossless=True)
        steps.append({'n': n, 'title': 'Step %d' % n, 'view': ['all'], 'acts': [], 'shows': [], 'after': name})
    window = {'width': pictures[0].shape[1] // 2, 'height': pictures[0].shape[0] // 2, 'scale': 2}
    with open(os.path.join(walk, 'steps.json'), 'w', encoding='utf-8') as f:
        json.dump({'feature': feature, 'theme': theme, 'name': feature, 'window': window, 'views': {}, 'steps': steps, 'toMap': []}, f)


def left_over_test(folder):
    """What a picture at rest is laid from is the picture itself, with nothing of the one before it: a tall card hardly
    darker than its page gives way to a short one, a small patch, a line across and one upright go, a line comes, and a
    digit gives way to another with as much ink. The lines are too faint for the look at the pixels alone."""
    page = np.zeros((768, 1024, 3), dtype=np.uint8) + np.array([24, 30, 39], dtype=np.uint8)
    card, line, ink = (17, 24, 32), (52, 58, 67), (210, 216, 225)
    tall, short = page.copy(), page.copy()
    tall[32:320, 32:576] = card
    tall[680:728, 800:848] = card
    tall[500:501, 32:576] = line
    tall[340:660, 900:901] = line
    tall[704:712, 96:100] = ink
    short[32:96, 32:576] = card
    short[600:601, 32:576] = line
    short[704:712, 100:104] = ink
    short[704:712, 400:408] = ink
    made_walk(folder, 'left-over', 'dark', [tall, short])
    header, pictures = pack_walk(os.path.join(folder, 'left-over', 'dark'))
    assert [l.get('plate') for l in header['layers']][:2] == [1, None], header['layers']
    same_as(short, (header, pictures), header['steps'][1]['still'])
    # The block standing alone is drawn as itself and its edge, not as all the strips it lies in.
    alone = [l for l in header['layers'][1:] if l['x'] <= 200 < l['x'] + l['w'] and l['y'] <= 354 < l['y'] + l['h']]
    assert len(alone) == 1 and alone[0]['w'] <= 20 and alone[0]['h'] <= 20, header['layers']

    # Noise goes both ways in turn and is no change; of a motion's frame a faint change is not one either, and the
    # picture at rest after it draws it. A screen seen before is taken back, its whole picture not encoded anew, and has
    # the faint card and the other digit that came meanwhile; taken back for a motion's frame, it has no more than it had.
    page[704:712, 96:100] = ink
    noisy, carded, other = page.copy(), page.copy(), 255 - page
    odd = (np.indices(page.shape[:2]) // 8).sum(axis=0) % 2 == 1
    noisy[odd] += 4
    noisy[~odd] -= 4
    carded[200:328, 300:500] = card
    back = carded.copy()
    back[704:712, 96:104] = page[0, 0]
    back[704:712, 100:104] = ink
    moving = back.copy()
    moving[400:528, 300:500] = card
    chain = Chain(os.path.join(folder, 'left-over', 'dark'))
    laid = []
    for name, a in (('10-before.webp', page), ('11-after.webp', noisy), ('12-1-f1.webp', carded), ('12-after.webp', carded),
                    ('13-after.webp', page), ('14-after.webp', other), ('15-after.webp', back), ('16-after.webp', 255 - back),
                    ('17-1-f1.webp', moving)):
        Image.fromarray(a).save(os.path.join(chain.folder, name), 'WEBP', lossless=True)
        laid.append(chain.state(name))
    assert laid[:3] == [1, 1, 1] and laid[3] > 1, laid
    plates = [l['i'] for l in chain.layers if l.get('plate')]
    assert len(plates) == 5 and plates[0] == plates[2] == plates[4] and len(set(plates)) == 3, chain.layers
    assert laid[8] - laid[7] == laid[6] - laid[5], laid
    same_as(back, ({'images': chain.images, 'layers': chain.layers}, chain.bytes), laid[6])


def same_as(picture, taken, count):
    """The first `count` layers give this picture, but for what the encoder takes from it."""
    off = np.abs(np.asarray(lay(taken, count, {})).astype(int) - picture.astype(int)).max(axis=2)
    assert off.max() <= 24 and (off > 5).mean() < 0.001, (int(off.max()), float((off > 5).mean()), taken[0]['layers'])


def side_by_side_test(folder):
    """Walks packed by processes side by side: the same files, byte for byte, and the same lines in the same order as one
    after the other; and a walk that cannot be packed is named. The first walk is by far the largest, so it ends last."""
    recording = os.path.join(folder, 'recording')
    blocks = np.random.default_rng(45).integers(0, 255, (96, 128, 3), dtype=np.uint8).repeat(8, axis=0).repeat(8, axis=1)
    other = blocks.copy()
    other[96:160, 160:320] = 40
    made_walk(recording, 'alpha', 'dark', [blocks, other, blocks])
    small = np.zeros((192, 320, 3), dtype=np.uint8) + 40
    for feature, theme, shade in (('alpha', 'light', 90), ('beta', 'dark', 140), ('beta', 'light', 190)):
        changed = small.copy()
        changed[32:96, 32:160] = shade
        made_walk(recording, feature, theme, [small, changed])

    def packed_by(jobs):
        out = os.path.join(folder, 'by-%d' % jobs)
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            pack_all(recording, out, jobs=jobs)
        files = {}
        for name in sorted(os.listdir(out)):
            with open(os.path.join(out, name), 'rb') as f:
                files[name] = f.read()
        return files, said.getvalue().splitlines()

    (one, one_said), (three, three_said) = packed_by(1), packed_by(3)
    names = ['alpha-dark.pack', 'alpha-light.pack', 'beta-dark.pack', 'beta-light.pack']
    assert sorted(one) == names and sorted(three) == names, (sorted(one), sorted(three))
    assert three == one, 'other bytes side by side: %s' % [n for n in names if three[n] != one[n]]
    assert three_said == one_said and [line.split()[0] for line in one_said[:-1]] == names, (one_said, three_said)

    os.remove(os.path.join(recording, 'alpha', 'light', '01-after.webp'))
    out = os.path.join(folder, 'broken')
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            pack_all(recording, out, jobs=3)
    except ValueError as e:
        assert 'alpha' in str(e) and 'light' in str(e), e
    else:
        raise AssertionError('a walk with a picture missing was packed')
    # As one after the other: what stands before it is written, nothing from it on.
    assert os.listdir(out) == ['alpha-dark.pack'], os.listdir(out)
    ended_from_outside_test(recording, os.path.join(folder, 'ended'))


def ended_from_outside_test(recording, out):
    """A packing process ended from outside (killed, or out of memory) breaks the whole pool, so which walk it held is
    not known: none is named. The pool here is a stand-in whose every walk ends that way; no process is started."""
    class Ended:
        def __init__(self, **_):
            pass

        def submit(self, *_):
            waiting = Future()
            waiting.set_exception(BrokenProcessPool('A process in the process pool was terminated abruptly'))
            return waiting

        def shutdown(self, **_):
            pass

    real = globals()['ProcessPoolExecutor']
    globals()['ProcessPoolExecutor'] = Ended
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            pack_all(recording, out, jobs=3)
    except ValueError as e:
        assert 'ended from outside' in str(e) and 'alpha' not in str(e), e
    else:
        raise AssertionError('a pool that had broken packed its walks')
    finally:
        globals()['ProcessPoolExecutor'] = real
    assert os.listdir(out) == [], os.listdir(out)


def main(argv):
    ap = argparse.ArgumentParser(description='Pack the recorded walks of the Feature Guide.')
    ap.add_argument('recording', nargs='?')
    ap.add_argument('--out', default='guide-packs')
    ap.add_argument('--self-test', action='store_true')
    args = ap.parse_args(argv)
    if args.self_test:
        return self_test()
    if not args.recording:
        ap.error('name the recording folder')
    pack_all(args.recording, args.out)


if __name__ == '__main__':
    main(sys.argv[1:])
