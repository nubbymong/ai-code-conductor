"""A recorded pack, read: the form pack.py writes (and unpack.cjs lays out in a build), and the picture its layers give.

It needs Pillow alone, so the README's cutter (readme-cut.py) runs on a PC without numpy. compare.py reads packs here
too.
"""
import io
import json
import os
import struct

from PIL import Image

# The eight bytes a pack opens with.
MAGIC = b'AICCGPK1'
# Picture pixels to one of the window's.
SCALE = 2


def read_pack(path):
    """A pack's header and its pictures' bytes, in the header's order."""
    with open(path, 'rb') as f:
        data = f.read()
    if len(data) < 12 or data[:8] != MAGIC:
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


def lay(taken, count, seen):
    """The window as the first `count` layers give it: the last whole picture among them, then what changed. `taken` is
    what read_pack gave; `seen` holds the pictures already decoded, by their place in the pack."""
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
            canvas.paste(seen[layer['i']], (round(layer['x'] * SCALE), round(layer['y'] * SCALE)))
    return canvas
