#!/usr/bin/env python3
"""Probe PR2 (ADR-032, probe table; plan 2.1.3-beta.25 phase 1, aicc_planning#483).

QUESTION
  On a Linux host with no display and nothing installed but the helper: does
  arboard 3.6.1 inside Codex 0.157.1 start on a private Wayland socket that
  offers ONLY the data-control protocol (wl_seat plus ext_data_control_manager_v1
  and zwlr_data_control_manager_v1, and no wl_compositor), and does Ctrl+V then
  attach the picture that socket serves?

DECISION LINE (written before measuring)
  PR2 PASS on a host when, with WAYLAND_DISPLAY naming this probe's stand-in
    socket (both data-control managers offered, no wl_compositor), no DISPLAY,
    and no xclip or wl-paste on PATH, Codex's Ctrl+V shows [Image #1] within
    10 s AND the turn sent after it carries the stand-in's picture with the
    same decoded pixels, in 3 of 3 runs; and the control run (no
    WAYLAND_DISPLAY) attaches nothing.
    Decides: beta.25 phase 5 builds the holder's private data-control socket
    (ADR-032 R4) for Codex helper tabs on Linux hosts, serving the protocol
    Codex bound here (recorded below).
  PR2 FAIL when any of those 3 runs reached Codex's prompt and did not attach
    the picture (no placeholder within 10 s, or a turn without the picture or
    with other pixels) while the control attached nothing.
    Decides: phase 5 drops from beta.25; R3 (a private X11 server in the
    helper) is the fallback, and until it lands image paste into a remote
    Codex session stays "not available yet" and the owner is told.
  PR2 NOT RUN (cannot measure) when Codex is missing, a run never reached
    Codex's prompt, or the control attached a picture (the probe could not
    tell its own socket from another clipboard).
  Recorded only, deciding nothing alone (they shape the phase 5 build): which
    manager Codex binds when both are offered; whether a socket offering only
    zwlr_data_control_manager_v1, and one offering only
    ext_data_control_manager_v1, each work (one run each); the wl_seat version
    bound; the MIME types Codex asks for; the time to the placeholder.

WHAT IT DOES
  Everything runs on the host, as the login user, inside one new folder
  (--base/pr2-<random>), and with Codex's HOME, CODEX_HOME and TMPDIR inside
  it: the user's own ~/.codex is never read or written by Codex here. The
  model is a loopback stand-in (Responses API) answering a fixed text, with a
  made-up key: no account and no network. Codex starts under a pseudo
  terminal (120x40) with a minimal environment (PATH /usr/local/bin:/usr/bin:
  /bin, no DISPLAY), started by its absolute path with --no-daemon. Runs:
  A1, A2, A3 (both managers), B (zwlr only), C (ext only), D (control: no
  WAYLAND_DISPLAY at all). Each run: wait for the prompt, Ctrl+V, wait up to
  10 s for [Image #1], then (A to C) type a marker and Enter and read the
  turn the model stand-in receives. Codex is then quit (Ctrl+C twice, then
  SIGTERM and SIGKILL to its process group if it is still there).

LEFT AS FOUND
  The probe compares the user's processes before and after (none of the run
  may remain), lists what changed in ~/.codex since it started (must be
  nothing), and deletes its own run folder. It never touches /tmp, the
  user's shell files, or any setting. The readings are printed to standard
  output; the last line is the verdict: "PR2 PASS <reason>",
  "PR2 FAIL <reason>" or "PR2 NOT RUN <why>".

LEFT AS FOUND, USER SERVICES (added after the Rocky run, 2026-12-01; the
decision line above is unchanged)
  Codex keeps the login's own XDG_RUNTIME_DIR, as a helper tab's CLI has it
  from the login's ssh session, so the run matches what the app starts. On a
  host with desktop packages Codex's start then reaches the login's session
  bus, and D-Bus starts user services (on the Rocky run: dbus-broker,
  xdg-desktop-portal, xdg-document-portal, xdg-permission-store, pipewire,
  wireplumber and at-spi), which the first run left running. The probe now
  lists the user manager's active services before its runs and, at the end,
  stops (systemctl --user stop) only the services that became active after it
  started, records them, and checks they are gone; the sockets that started
  them stay as they were. With no user manager to ask, it records that and
  stops nothing.
  Run 2 (with that stop) left one more trace the check above missed:
  xdg-desktop-portal-gtk, started during the run and failed (no display), was
  left in the failed state. The probe now also lists failed services before
  its runs and clears the failed state (systemctl --user reset-failed) of any
  service whose state changed to failed after it started, records them, and
  checks none is left failed.

  python3 -I b25-PR2-codex-data-control.py --codex <path to codex> --base <folder>
"""
import argparse
import array
import base64
import hashlib
import http.server
import json
import os
import pty
import pwd
import re
import secrets
import shutil
import signal
import socket
import struct
import subprocess
import sys
import termios
import fcntl
import threading
import time
import unicodedata
import zlib

T0 = time.time()


def now():
    return round(time.time() - T0, 3)


def out(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- the picture
W, H = 64, 48


def picture_rgba():
    px = bytearray()
    for y in range(H):
        for x in range(W):
            px += bytes(((x * 4) & 255, (y * 5) & 255, (x * y) & 255, 255))
    return bytes(px)


def png_encode(w, h, rgba):
    raw = b''.join(b'\x00' + rgba[y * w * 4:(y + 1) * w * 4] for y in range(h))

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def png_decode(data):
    """8-bit, non-interlaced grey, grey+alpha, RGB or RGBA PNG -> (w, h, rgba)."""
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('not a PNG')
    pos, idat, ihdr = 8, b'', None
    while pos < len(data):
        ln, = struct.unpack('>I', data[pos:pos + 4])
        typ = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + ln]
        pos += 12 + ln
        if typ == b'IHDR':
            ihdr = struct.unpack('>IIBBBBB', body)
        elif typ == b'IDAT':
            idat += body
        elif typ == b'IEND':
            break
    w, h, depth, ctype, _c, _f, inter = ihdr
    if depth != 8 or inter != 0 or ctype not in (0, 2, 4, 6):
        raise ValueError('PNG kind not handled: depth %d type %d interlace %d' % (depth, ctype, inter))
    bpp = {0: 1, 2: 3, 4: 2, 6: 4}[ctype]
    raw = zlib.decompress(idat)
    stride = w * bpp
    prev = bytearray(stride)
    rows = []
    i = 0
    for _ in range(h):
        ft = raw[i]
        line = bytearray(raw[i + 1:i + 1 + stride])
        i += 1 + stride
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0
            b = prev[x]
            c = prev[x - bpp] if x >= bpp else 0
            if ft == 1:
                line[x] = (line[x] + a) & 255
            elif ft == 2:
                line[x] = (line[x] + b) & 255
            elif ft == 3:
                line[x] = (line[x] + ((a + b) >> 1)) & 255
            elif ft == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(bytes(line))
        prev = line
    rgba = bytearray()
    for line in rows:
        for x in range(w):
            p = line[x * bpp:(x + 1) * bpp]
            if ctype == 0:
                rgba += bytes((p[0], p[0], p[0], 255))
            elif ctype == 4:
                rgba += bytes((p[0], p[0], p[0], p[1]))
            elif ctype == 2:
                rgba += bytes((p[0], p[1], p[2], 255))
            else:
                rgba += p
    return w, h, bytes(rgba)


SOURCE_RGBA = picture_rgba()
SOURCE_PNG = png_encode(W, H, SOURCE_RGBA)


def compare_png(data):
    try:
        w, h, rgba = png_decode(data)
    except Exception as e:  # noqa: BLE001
        return {'decoded': False, 'why': str(e)[:200], 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
    return {'decoded': True, 'width': w, 'height': h, 'samePixels': (w, h) == (W, H) and rgba == SOURCE_RGBA,
            'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}


# -------------------------------------------------- the data-control stand-in
NUL_OBJ = 0
SERVER_ID0 = 0xff000000


def wl_str(s):
    b = s.encode() + b'\0'
    return struct.pack('=I', len(b)) + b + b'\0' * ((4 - len(b) % 4) % 4)


class WlConn(threading.Thread):
    def __init__(self, server, sock, n):
        super().__init__(daemon=True)
        self.server, self.sock, self.n = server, sock, n
        self.objects = {1: ('wl_display', 1)}
        self.next_id = SERVER_ID0
        self.fds = []
        self.buf = b''

    def log(self, what, **kw):
        self.server.log(conn=self.n, ev=what, **kw)

    def send(self, obj, opcode, payload=b''):
        self.sock.sendall(struct.pack('=II', obj, ((8 + len(payload)) << 16) | opcode) + payload)

    def run(self):
        self.log('connect')
        try:
            while True:
                data, anc, _flags, _addr = self.sock.recvmsg(65536, socket.CMSG_LEN(28 * 4))
                for level, typ, cd in anc:
                    if level == socket.SOL_SOCKET and typ == socket.SCM_RIGHTS:
                        a = array.array('i')
                        a.frombytes(cd[:len(cd) - (len(cd) % a.itemsize)])
                        self.fds.extend(a)
                if not data:
                    break
                self.buf += data
                while len(self.buf) >= 8:
                    obj, word = struct.unpack('=II', self.buf[:8])
                    size, opcode = word >> 16, word & 0xffff
                    if size < 8 or len(self.buf) < size:
                        break
                    body, self.buf = self.buf[8:size], self.buf[size:]
                    self.handle(obj, opcode, body)
        except Exception as e:  # noqa: BLE001
            self.log('error', why='%s: %s' % (type(e).__name__, e))
        finally:
            for fd in self.fds:
                try:
                    os.close(fd)
                except OSError:
                    pass
            self.sock.close()
            self.log('disconnect')

    @staticmethod
    def u32(body, at):
        return struct.unpack('=I', body[at:at + 4])[0], at + 4

    @staticmethod
    def string(body, at):
        ln = struct.unpack('=I', body[at:at + 4])[0]
        s = body[at + 4:at + 4 + ln].rstrip(b'\0').decode('utf-8', 'replace')
        return s, at + 4 + ln + ((4 - ln % 4) % 4)

    def gone(self, obj):
        self.objects.pop(obj, None)
        if obj < SERVER_ID0:
            self.send(1, 1, struct.pack('=I', obj))  # wl_display.delete_id

    def handle(self, obj, op, body):
        iface, ver = self.objects.get(obj, (None, 0))
        if iface == 'wl_display':
            nid, _ = self.u32(body, 0)
            if op == 0:  # sync
                self.send(nid, 0, struct.pack('=I', 1))  # wl_callback.done
                self.send(1, 1, struct.pack('=I', nid))  # delete_id
            elif op == 1:  # get_registry
                self.objects[nid] = ('wl_registry', 1)
                self.log('get_registry')
                for name, gi, gv in self.server.globals:
                    self.send(nid, 0, struct.pack('=I', name) + wl_str(gi) + struct.pack('=I', gv))
        elif iface == 'wl_registry' and op == 0:  # bind
            name, at = self.u32(body, 0)
            bi, at = self.string(body, at)
            bv, at = self.u32(body, at)
            nid, at = self.u32(body, at)
            known = [g for g in self.server.globals if g[0] == name and g[1] == bi]
            self.log('bind', interface=bi, version=bv, known=bool(known))
            self.objects[nid] = (bi, bv)
            if bi == 'wl_seat':
                self.send(nid, 0, struct.pack('=I', 0))  # capabilities: none
                if bv >= 2:
                    self.send(nid, 1, wl_str('seat0'))  # name
        elif iface == 'wl_seat':
            self.log('seat-request', opcode=op)
            if op == 3:
                self.gone(obj)
        elif iface in ('zwlr_data_control_manager_v1', 'ext_data_control_manager_v1'):
            kind = 'zwlr' if iface.startswith('zwlr') else 'ext'
            if op == 0:  # create_data_source
                nid, _ = self.u32(body, 0)
                self.objects[nid] = ('%s_source' % kind, ver)
                self.log('create_data_source', manager=iface)
            elif op == 1:  # get_data_device
                nid, at = self.u32(body, 0)
                seat, _ = self.u32(body, at)
                self.objects[nid] = ('%s_device' % kind, ver)
                self.log('get_data_device', manager=iface, managerVersion=ver)
                offer = self.next_id
                self.next_id += 1
                self.objects[offer] = ('%s_offer' % kind, ver)
                self.send(nid, 0, struct.pack('=I', offer))  # data_offer
                for mime in self.server.mimes:
                    self.send(offer, 0, wl_str(mime))  # offer
                self.send(nid, 1, struct.pack('=I', offer))  # selection
                if kind == 'ext' or ver >= 2:
                    self.send(nid, 3, struct.pack('=I', NUL_OBJ))  # primary_selection: empty
            elif op == 2:
                self.gone(obj)
        elif iface and iface.endswith('_device'):
            if op == 1:
                self.gone(obj)
            else:
                self.log('device-request', opcode=op, note='a set_selection is a WRITE of the clipboard')
        elif iface and iface.endswith('_offer'):
            if op == 0:  # receive(mime, fd)
                mime, _ = self.string(body, 0)
                fd = self.fds.pop(0) if self.fds else None
                self.log('receive', mime=mime, fd=fd is not None)
                if fd is not None:
                    threading.Thread(target=self.serve, args=(mime, fd), daemon=True).start()
            elif op == 1:
                self.gone(obj)
        elif iface and iface.endswith('_source'):
            self.log('source-request', opcode=op)
            if op == 1:
                self.gone(obj)
        else:
            self.log('unknown-request', object=obj, opcode=op)

    def serve(self, mime, fd):
        sent = 0
        try:
            if mime == 'image/png':
                view = memoryview(SOURCE_PNG)
                while sent < len(view):
                    sent += os.write(fd, view[sent:])
        except OSError as e:
            self.log('write-error', why=str(e))
        finally:
            os.close(fd)
            self.log('served', mime=mime, bytes=sent)


class WlStandIn:
    ALL = [(1, 'wl_seat', 7), (2, 'ext_data_control_manager_v1', 1), (3, 'zwlr_data_control_manager_v1', 2)]

    def __init__(self, path, managers):
        self.path = path
        self.globals = [g for g in self.ALL if g[1] == 'wl_seat' or g[1] in managers]
        self.mimes = ['image/png']
        self.events = []
        self.lock = threading.Lock()
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.bind(path)
        os.chmod(path, 0o600)
        self.sock.listen(16)
        self.count = 0

    def log(self, **kw):
        with self.lock:
            self.events.append(dict(t=now(), **kw))

    def start(self):
        threading.Thread(target=self.accept, daemon=True).start()

    def accept(self):
        while True:
            try:
                s, _ = self.sock.accept()
            except OSError:
                return
            self.count += 1
            WlConn(self, s, self.count).start()

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass


# ------------------------------------------------------ the model stand-in
class Model:
    def __init__(self):
        self.requests = []
        model = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _reply404(self):
                b = json.dumps({'error': {'message': 'pr2 probe: nothing here'}}).encode()
                self.send_response(404)
                self.send_header('content-type', 'application/json')
                self.send_header('content-length', str(len(b)))
                self.end_headers()
                self.wfile.write(b)

            def do_GET(self):
                model.requests.append({'t': now(), 'method': 'GET', 'path': self.path})
                self._reply404()

            def do_POST(self):
                ln = int(self.headers.get('content-length') or 0)
                raw = self.rfile.read(ln) if ln else b''
                enc = self.headers.get('content-encoding')
                rec = {'t': now(), 'method': 'POST', 'path': self.path, 'bytes': len(raw), 'encoding': enc}
                body = {}
                try:
                    if enc == 'gzip':
                        raw = zlib.decompress(raw, 31)
                    body = json.loads(raw.decode('utf-8')) if raw else {}
                except Exception as e:  # noqa: BLE001
                    rec['parse'] = str(e)[:200]
                texts, images = [], []
                items = body.get('input') if isinstance(body, dict) else None
                for it in items if isinstance(items, list) else []:
                    if not isinstance(it, dict) or it.get('role') != 'user':
                        continue
                    content = it.get('content')
                    for p in content if isinstance(content, list) else []:
                        if not isinstance(p, dict):
                            continue
                        if p.get('type') == 'input_text':
                            texts.append(str(p.get('text', ''))[:300])
                        elif p.get('type') == 'input_image':
                            url = p.get('image_url')
                            m = re.match(r'data:([^;,]+);base64,(.*)$', url or '', re.S)
                            if m:
                                data = base64.b64decode(m.group(2))
                                info = compare_png(data) if m.group(1) == 'image/png' else {'decoded': False, 'why': 'type %s' % m.group(1), 'bytes': len(data)}
                                info['type'] = m.group(1)
                                images.append(info)
                            else:
                                images.append({'decoded': False, 'why': 'not a data URL: %s' % str(url)[:80]})
                rec.update(model=body.get('model') if isinstance(body, dict) else None, texts=texts, images=images)
                model.requests.append(rec)
                if self.path.rstrip('/').endswith('/responses'):
                    self.sse(body)
                else:
                    self._reply404()

            def sse(self, body):
                n = len(model.requests)
                rid, mid, text = 'resp_pr2_%d' % n, 'msg_pr2_%d' % n, 'pr2 ok'
                created = int(time.time())
                mdl = body.get('model', 'pr2') if isinstance(body, dict) else 'pr2'
                item = lambda st, t: {'id': mid, 'type': 'message', 'status': st, 'role': 'assistant',  # noqa: E731
                                      'content': [] if t is None else [{'type': 'output_text', 'text': t, 'annotations': []}]}
                usage = {'input_tokens': 10, 'input_tokens_details': {'cached_tokens': 0}, 'output_tokens': 1,
                         'output_tokens_details': {'reasoning_tokens': 0}, 'total_tokens': 11}
                self.send_response(200)
                self.send_header('content-type', 'text/event-stream')
                self.send_header('cache-control', 'no-cache')
                self.end_headers()
                seq = [0]

                def ev(typ, data):
                    d = dict(type=typ, sequence_number=seq[0], **data)
                    seq[0] += 1
                    self.wfile.write(('event: %s\ndata: %s\n\n' % (typ, json.dumps(d))).encode())
                ev('response.created', {'response': {'id': rid, 'object': 'response', 'created_at': created, 'status': 'in_progress', 'model': mdl, 'output': []}})
                ev('response.output_item.added', {'output_index': 0, 'item': item('in_progress', None)})
                ev('response.content_part.added', {'item_id': mid, 'output_index': 0, 'content_index': 0, 'part': {'type': 'output_text', 'text': '', 'annotations': []}})
                ev('response.output_text.delta', {'item_id': mid, 'output_index': 0, 'content_index': 0, 'delta': text})
                ev('response.output_text.done', {'item_id': mid, 'output_index': 0, 'content_index': 0, 'text': text})
                ev('response.content_part.done', {'item_id': mid, 'output_index': 0, 'content_index': 0, 'part': {'type': 'output_text', 'text': text, 'annotations': []}})
                ev('response.output_item.done', {'output_index': 0, 'item': item('completed', text)})
                ev('response.completed', {'response': {'id': rid, 'object': 'response', 'created_at': created, 'status': 'completed', 'model': mdl, 'output': [item('completed', text)], 'usage': usage}})
                self.wfile.flush()

        self.httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]

    def start(self):
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


# ----------------------------------------------------- a small terminal screen
class Screen:
    def __init__(self, rows, cols):
        self.rows, self.cols = rows, cols
        self.reset()
        self.replies = []
        self.stream = []

    def reset(self):
        self.buf = [[' '] * self.cols for _ in range(self.rows)]
        self.r = self.c = 0
        self.top, self.bot = 0, self.rows - 1
        self.saved = (0, 0)
        self.state, self.seq = 'text', ''

    def text(self):
        return '\n'.join(''.join(row).rstrip() for row in self.buf)

    def blank(self):
        return [' '] * self.cols

    def scroll_up(self, n=1):
        for _ in range(n):
            del self.buf[self.top]
            self.buf.insert(self.bot, self.blank())

    def scroll_down(self, n=1):
        for _ in range(n):
            del self.buf[self.bot]
            self.buf.insert(self.top, self.blank())

    def lf(self):
        if self.r == self.bot:
            self.scroll_up()
        elif self.r < self.rows - 1:
            self.r += 1

    def put(self, ch):
        wide = unicodedata.east_asian_width(ch) in ('W', 'F')
        if unicodedata.combining(ch):
            return
        if self.c >= self.cols:
            self.c = 0
            self.lf()
        self.buf[self.r][self.c] = ch
        self.c += 1
        if wide and self.c < self.cols:
            self.buf[self.r][self.c] = ''
            self.c += 1

    def feed(self, s):
        for ch in s:
            self.ch(ch)

    def ch(self, ch):
        st = self.state
        if st == 'text':
            if ch == '\x1b':
                self.state, self.seq = 'esc', ''
            elif ch == '\r':
                self.c = 0
            elif ch in '\n\x0b\x0c':
                self.lf()
            elif ch == '\x08':
                self.c = max(0, self.c - 1)
            elif ch == '\t':
                self.c = min(self.cols - 1, (self.c // 8 + 1) * 8)
            elif ord(ch) < 32 or ch == '\x7f':
                pass
            else:
                self.put(ch)
                self.stream.append(ch)
        elif st == 'esc':
            self.state = 'text'
            if ch == '[':
                self.state, self.seq = 'csi', ''
            elif ch == ']':
                self.state, self.seq = 'osc', ''
            elif ch in 'P^_X':
                self.state, self.seq = 'str', ''
            elif ch in '()*+#%':
                self.state = 'skip1'
            elif ch == '7':
                self.saved = (self.r, self.c)
            elif ch == '8':
                self.r, self.c = self.saved
            elif ch == 'M':
                if self.r == self.top:
                    self.scroll_down()
                elif self.r > 0:
                    self.r -= 1
            elif ch == 'D':
                self.lf()
            elif ch == 'E':
                self.c = 0
                self.lf()
            elif ch == 'c':
                self.reset()
        elif st == 'skip1':
            self.state = 'text'
        elif st in ('osc', 'str'):
            if ch == '\x07':
                if st == 'osc':
                    self.osc(self.seq)
                self.state = 'text'
            elif ch == '\x1b':
                self.state = st + '-esc'
            else:
                self.seq += ch
        elif st in ('osc-esc', 'str-esc'):
            base = st[:-4]
            if ch == '\\':
                if base == 'osc':
                    self.osc(self.seq)
                self.state = 'text'
            else:
                self.seq += '\x1b' + ch
                self.state = base
        elif st == 'csi':
            if '\x40' <= ch <= '\x7e':
                self.state = 'text'
                self.csi(self.seq, ch)
            else:
                self.seq += ch

    def osc(self, seq):
        if seq == '10;?':
            self.replies.append('\x1b]10;rgb:c0c0/c0c0/c0c0\x1b\\')
        elif seq == '11;?':
            self.replies.append('\x1b]11;rgb:0000/0000/0000\x1b\\')

    def csi(self, params, f):
        priv = params[:1] if params[:1] in '?>=<' and params else ''
        ps = []
        for x in params.lstrip('?>=<').split(';'):
            x = ''.join(ch for ch in x if ch.isdigit())
            ps.append(int(x) if x else 0)
        p0 = ps[0] if ps else 0
        n = p0 or 1
        if f in 'Hf' and not priv:
            self.r = min(self.rows - 1, max(0, (p0 or 1) - 1))
            self.c = min(self.cols - 1, max(0, ((ps[1] if len(ps) > 1 else 0) or 1) - 1))
        elif f == 'A':
            self.r = max(0, self.r - n)
        elif f == 'B':
            self.r = min(self.rows - 1, self.r + n)
        elif f == 'C':
            self.c = min(self.cols - 1, self.c + n)
        elif f == 'D':
            self.c = max(0, self.c - n)
        elif f == 'E':
            self.r, self.c = min(self.rows - 1, self.r + n), 0
        elif f == 'F':
            self.r, self.c = max(0, self.r - n), 0
        elif f == 'G':
            self.c = min(self.cols - 1, n - 1)
        elif f == 'd':
            self.r = min(self.rows - 1, n - 1)
        elif f == 'J' and not priv:
            rng = range(self.r + 1, self.rows) if p0 == 0 else range(0, self.r) if p0 == 1 else range(self.rows)
            for rr in rng:
                self.buf[rr] = self.blank()
            if p0 == 0:
                for cc in range(self.c, self.cols):
                    self.buf[self.r][cc] = ' '
            elif p0 == 1:
                for cc in range(0, min(self.cols, self.c + 1)):
                    self.buf[self.r][cc] = ' '
        elif f == 'K' and not priv:
            rng = range(self.c, self.cols) if p0 == 0 else range(0, min(self.cols, self.c + 1)) if p0 == 1 else range(self.cols)
            for cc in rng:
                self.buf[self.r][cc] = ' '
        elif f == 'X':
            for cc in range(self.c, min(self.cols, self.c + n)):
                self.buf[self.r][cc] = ' '
        elif f == 'P':
            row = self.buf[self.r]
            del row[self.c:self.c + n]
            row.extend([' '] * (self.cols - len(row)))
        elif f == '@':
            row = self.buf[self.r]
            for _ in range(n):
                row.insert(self.c, ' ')
            del row[self.cols:]
        elif f == 'L' and self.top <= self.r <= self.bot:
            for _ in range(n):
                del self.buf[self.bot]
                self.buf.insert(self.r, self.blank())
        elif f == 'M' and self.top <= self.r <= self.bot:
            for _ in range(n):
                del self.buf[self.r]
                self.buf.insert(self.bot, self.blank())
        elif f == 'S' and not priv:
            self.scroll_up(n)
        elif f == 'T' and not priv:
            self.scroll_down(n)
        elif f == 'r' and not priv:
            self.top = max(0, (p0 or 1) - 1)
            self.bot = min(self.rows - 1, ((ps[1] if len(ps) > 1 else 0) or self.rows) - 1)
            self.r = self.c = 0
        elif f == 's' and not priv:
            self.saved = (self.r, self.c)
        elif f == 'u' and not priv:
            self.r, self.c = self.saved
        elif f == 'n' and not priv:
            if p0 == 6:
                self.replies.append('\x1b[%d;%dR' % (self.r + 1, self.c + 1))
            elif p0 == 5:
                self.replies.append('\x1b[0n')
        elif f == 'c':
            if priv == '>':
                self.replies.append('\x1b[>0;0;0c')
            elif not priv:
                self.replies.append('\x1b[?62;22c')
        elif f in 'hl' and priv == '?' and any(p in (47, 1047, 1049) for p in ps):
            self.buf = [self.blank() for _ in range(self.rows)]
            self.r = self.c = 0


# ------------------------------------------------------------- one Codex run
READY = re.compile(r'gpt-5\.5[^\n]*·', re.I)
PLACEHOLDER = re.compile(r'\[Image\s*#1\]')
PASTE_ERROR = re.compile(r'(fail\w*[^\n]{0,20}(paste|image|clipboard)[^\n]*|clipboard[^\n]{0,40}(unavailable|not available|error)[^\n]*|no image[^\n]*)', re.I)
RULES = [
    ('new model offer', re.compile(r'Use existing model', re.I)),
    ('folder trust', re.compile(r'trust the contents|allow Codex to work in this folder|Do you trust', re.I)),
    ('press Enter', re.compile(r'[Pp]ress [Ee]nter to continue')),
]


class Run:
    def __init__(self, label, codex, root, model, wl_path):
        self.label, self.codex, self.root, self.model, self.wl_path = label, codex, root, model, wl_path
        self.screen = Screen(40, 120)
        self.lock = threading.Lock()
        self.notes = []
        self.fd = None
        self.pid = None
        self.exited = None

    def note(self, s):
        self.notes.append('%7.3f %s' % (now(), s))

    def env(self):
        d = {k: os.path.join(self.root, k) for k in ('home', 'codex-home', 'tmp', 'work')}
        for p in d.values():
            os.makedirs(p, mode=0o700, exist_ok=True)
        work = d['work']
        toml = '\n'.join([
            '# PR2 probe (aicc_planning#483): a throwaway Codex home. The model is a loopback stand-in; no account, no network.',
            'model = "gpt-5.5"', 'model_provider = "pr2probe"', 'check_for_update_on_startup = false', '',
            '[model_providers.pr2probe]', 'name = "pr2 probe"', 'base_url = "http://127.0.0.1:%d/v1"' % self.model.port,
            'env_key = "PR2_PROBE_KEY"', 'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
            "[projects.'%s']" % work, 'trust_level = "trusted"', ''])
        with open(os.path.join(d['codex-home'], 'config.toml'), 'w') as f:
            f.write(toml)
        env = {'PATH': '/usr/local/bin:/usr/bin:/bin', 'HOME': d['home'], 'CODEX_HOME': d['codex-home'], 'TMPDIR': d['tmp'],
               'TERM': 'xterm-256color', 'LANG': 'C.UTF-8', 'PR2_PROBE_KEY': 'pr2-probe-placeholder-not-a-key'}
        for k in ('USER', 'LOGNAME', 'SHELL', 'XDG_RUNTIME_DIR'):
            if os.environ.get(k):
                env[k] = os.environ[k]
        if self.wl_path:
            env['WAYLAND_DISPLAY'] = self.wl_path
        self.dirs = d
        return env, work

    def start(self):
        env, work = self.env()
        self.envKeys = sorted(env)
        pid, fd = pty.fork()
        if pid == 0:
            try:
                os.chdir(work)
                os.execve(self.codex, [self.codex, '--no-daemon'], env)
            finally:
                os._exit(127)
        self.pid, self.fd = pid, fd
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
        threading.Thread(target=self.read, daemon=True).start()
        self.note('started pid %d' % pid)

    def read(self):
        import codecs
        dec = codecs.getincrementaldecoder('utf-8')('replace')
        while True:
            try:
                b = os.read(self.fd, 65536)
            except OSError:
                break
            if not b:
                break
            with self.lock:
                self.screen.feed(dec.decode(b))
                replies, self.screen.replies = self.screen.replies, []
            for r in replies:
                self.write(r)

    def write(self, s):
        try:
            os.write(self.fd, s.encode())
        except OSError as e:
            self.note('write failed: %s' % e)

    def text(self):
        with self.lock:
            return self.screen.text()

    def stream(self):
        with self.lock:
            return ''.join(self.screen.stream)

    def alive(self):
        if self.exited is not None:
            return False
        try:
            p, st = os.waitpid(self.pid, os.WNOHANG)
        except ChildProcessError:
            p, st = self.pid, 0
        if p == self.pid:
            self.exited = st
            return False
        return True

    def wait_ready(self, limit=60):
        end = time.time() + limit
        answered = {}
        last_answer = 0.0
        while time.time() < end:
            if not self.alive():
                self.note('Codex ended before its prompt')
                return False
            t = self.text()
            if READY.search(t):
                pending = [label for label, rx in RULES if rx.search(t)]
                # A prompt already answered twice and quiet for 2 s is text left on screen, not a question.
                if not pending or (all(answered.get(p, 0) >= 2 for p in pending) and time.time() - last_answer > 2):
                    self.note('ready' + (' (on screen still: %s)' % pending if pending else ''))
                    return True
            for label, rx in RULES:
                if rx.search(t) and answered.get(label, 0) < 6:
                    answered[label] = answered.get(label, 0) + 1
                    if label == 'new model offer':
                        line = next((ln for ln in t.split('\n') if 'Use existing model' in ln), '')
                        key = '\r' if re.match(r'^\s*[›>❯]', line) else '\x1b[B'
                    else:
                        key = '\r'
                    self.note('answered %s with %r' % (label, key))
                    self.write(key)
                    last_answer = time.time()
                    time.sleep(1.0)
                    break
            time.sleep(0.1)
        self.note('no prompt within %d s' % limit)
        return False

    def quit(self):
        for _ in range(2):
            if self.alive():
                self.write('\x03')
                time.sleep(1.0)
        end = time.time() + 6
        while self.alive() and time.time() < end:
            time.sleep(0.1)
        for sig, wait in ((signal.SIGTERM, 3), (signal.SIGKILL, 2)):
            if self.alive():
                self.note('sending %s to the process group' % sig.name)
                try:
                    os.killpg(self.pid, sig)
                except OSError as e:
                    self.note('killpg: %s' % e)
                end = time.time() + wait
                while self.alive() and time.time() < end:
                    time.sleep(0.1)
        try:
            os.close(self.fd)
        except OSError:
            pass
        self.note('exit status %s' % self.exited)


def one_run(label, codex, base, managers, with_turn):
    root = os.path.join(base, label)
    os.makedirs(root, mode=0o700)
    wl = None
    if managers is not None:
        wl = WlStandIn(os.path.join(root, 'wl-0'), managers)
        wl.start()
    model = Model()
    model.start()
    run = Run(label, codex, root, model, wl.path if wl else None)
    res = {'run': label, 'managersOffered': managers, 'waylandDisplay': bool(wl)}
    try:
        run.start()
        res['envKeys'] = run.envKeys
        res['ready'] = run.wait_ready()
        if res['ready']:
            time.sleep(1.5)
            before = len(run.stream())
            t_press = time.time()
            run.write('\x16')
            run.note('sent Ctrl+V')
            placeholder = error = None
            end = t_press + 10
            while time.time() < end:
                s = run.stream()[before:]
                t = run.text()
                if PLACEHOLDER.search(t) or PLACEHOLDER.search(s):
                    placeholder = round((time.time() - t_press) * 1000)
                    break
                m = PASTE_ERROR.search(s)
                if m:
                    error = m.group(0)[:200]
                time.sleep(0.05)
            if placeholder is None:
                time.sleep(1.0)
                m = PASTE_ERROR.search(run.stream()[before:])
                error = m.group(0)[:200] if m else error
            res['placeholderMs'] = placeholder
            res['pasteError'] = error
            res['screenAfterPress'] = run.text().split('\n')[-14:]
            pngs = sorted(n for n in os.listdir(run.dirs['tmp']) if n.endswith('.png'))
            res['tempPngs'] = []
            for n in pngs:
                with open(os.path.join(run.dirs['tmp'], n), 'rb') as f:
                    res['tempPngs'].append(dict(name=re.sub(r'[A-Za-z0-9]{6,}', '<random>', n), **compare_png(f.read())))
            if with_turn and placeholder is not None:
                marker = 'pr2 run %s' % label
                for ch in marker:
                    run.write(ch)
                    time.sleep(0.04)
                time.sleep(0.5)
                run.write('\r')
                run.note('sent the marker and Enter')
                end = time.time() + 30
                turn = None
                while time.time() < end and turn is None:
                    for rq in list(model.requests):
                        if any(marker in t for t in rq.get('texts', [])):
                            turn = rq
                    time.sleep(0.1)
                res['turn'] = turn
                end = time.time() + 10
                while time.time() < end and 'pr2 ok' not in run.text():
                    time.sleep(0.1)
                res['answerShown'] = 'pr2 ok' in run.text()
    finally:
        run.quit()
        res['notes'] = run.notes
        res['modelRequests'] = [{k: v for k, v in rq.items() if k != 'texts'} for rq in model.requests]
        model.close()
        if wl:
            wl.close()
            res['wayland'] = wl.events
    return res


def user_procs(uid, skip):
    out_ = subprocess.run(['ps', '-u', str(uid), '-o', 'pid=,lstart=,args='], capture_output=True, text=True).stdout
    procs = {}
    for ln in out_.splitlines():
        parts = ln.split(None, 6)
        if len(parts) < 7:
            continue
        pid = int(parts[0])
        if pid in skip:
            continue
        procs[pid] = ' '.join(parts[1:6]) + ' ' + parts[6][:160]
    return procs


def user_services(states='active,activating,reloading,deactivating'):
    """The login's user manager's services in those states, or None when there is no user manager to ask."""
    try:
        r = subprocess.run(['systemctl', '--user', 'list-units', '--type=service', '--state=' + states,
                            '--no-legend', '--plain', '--no-pager', '--full'], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if r.returncode != 0:
        return None
    return {ln.split()[0] for ln in r.stdout.splitlines() if ln.split()}


def entered_since(unit, mono_us, prop='ActiveEnterTimestampMonotonic'):
    """True when the user service's timestamp prop is at or after mono_us (CLOCK_MONOTONIC, microseconds)."""
    try:
        r = subprocess.run(['systemctl', '--user', 'show', '-p', prop, '--value', '--', unit],
                           capture_output=True, text=True, timeout=30)
        return int(r.stdout.strip() or '0') >= mono_us
    except (OSError, subprocess.TimeoutExpired, ValueError):
        return False


def stop_started_services(before, failed_before, mono_us):
    """Stop the user services that became active during the run, and clear the failed state of those that failed
    during it (fixes after the Rocky runs 1 and 2); record what was done."""
    rec = {'userManager': before is not None}
    if before is None:
        return rec
    now_active = user_services() or set()
    started = sorted(u for u in now_active - before if entered_since(u, mono_us))
    rec['startedDuringRun'] = started
    if started:
        r = subprocess.run(['systemctl', '--user', 'stop', '--'] + started, capture_output=True, text=True, timeout=90)
        rec['stopExit'] = r.returncode
        rec['stopSays'] = ' '.join((r.stderr or '').split())[:400]
        time.sleep(2.0)
    rec['stillActive'] = sorted((user_services() or set()) & set(started))
    failed = sorted(u for u in (user_services('failed') or set()) - (failed_before or set())
                    if entered_since(u, mono_us, 'StateChangeTimestampMonotonic'))
    rec['failedDuringRun'] = failed
    if failed:
        r = subprocess.run(['systemctl', '--user', 'reset-failed', '--'] + failed, capture_output=True, text=True, timeout=60)
        rec['resetFailedExit'] = r.returncode
    rec['stillFailed'] = sorted((user_services('failed') or set()) & set(failed))
    return rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--codex', required=True)
    ap.add_argument('--base', required=True)
    a = ap.parse_args()
    me = pwd.getpwuid(os.getuid())
    real_home = me.pw_dir
    out('PR2 probe start, %s, python %s' % (time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), sys.version.split()[0]))
    codex = os.path.realpath(os.path.expanduser(a.codex))
    if not os.path.isfile(codex) or not os.access(codex, os.X_OK):
        out('PR2 NOT RUN Codex is not at the path given')
        return 2
    with open(codex, 'rb') as f:
        sha = hashlib.sha256(f.read()).hexdigest()
    ver = subprocess.run([codex, '--version'], capture_output=True, text=True, timeout=30,
                         env={'PATH': '/usr/bin:/bin', 'HOME': '/nonexistent-pr2', 'CODEX_HOME': '/nonexistent-pr2'})
    host = {'uname': ' '.join(os.uname()[i] for i in (0, 2, 4)), 'codexVersion': (ver.stdout or ver.stderr).strip()[:80], 'codexSha256': sha}
    try:
        with open('/etc/os-release') as f:
            host['os'] = dict(ln.strip().split('=', 1) for ln in f if '=' in ln).get('PRETTY_NAME', '').strip('"')
    except OSError:
        pass
    sys_path = '/usr/local/bin:/usr/bin:/bin'
    host['onPath'] = {p: shutil.which(p, path=sys_path) for p in ('xclip', 'wl-paste', 'xsel', 'Xvfb', 'Xwayland')}
    host['envDisplay'] = os.environ.get('DISPLAY')
    host['envWaylandDisplay'] = os.environ.get('WAYLAND_DISPLAY')
    out('host ' + json.dumps(host))
    base_parent = os.path.realpath(os.path.expanduser(a.base))
    os.makedirs(base_parent, mode=0o700, exist_ok=True)
    base = os.path.join(base_parent, 'pr2-' + secrets.token_hex(4))
    os.makedirs(base, mode=0o700)
    marker = os.path.join(base, '.start')
    open(marker, 'w').close()
    skip = {os.getpid()}
    mono_start_us = int(time.monotonic() * 1e6)
    services_before = user_services()
    failed_before = user_services('failed')
    out('user services active before: %s; failed before: %s' % (
        'no user manager' if services_before is None else len(services_before), sorted(failed_before or [])))
    before = user_procs(os.getuid(), skip)
    out('processes before: %d' % len(before))
    both = ['ext_data_control_manager_v1', 'zwlr_data_control_manager_v1']
    plan = [('A1', both, True), ('A2', both, True), ('A3', both, True),
            ('B', ['zwlr_data_control_manager_v1'], True), ('C', ['ext_data_control_manager_v1'], True), ('D', None, False)]
    results = []
    for label, managers, turn in plan:
        try:
            r = one_run(label, codex, base, managers, turn)
        except Exception as e:  # noqa: BLE001
            r = {'run': label, 'error': '%s: %s' % (type(e).__name__, e)}
        results.append(r)
        out('run ' + json.dumps(r))
        time.sleep(1.0)

    def attached(r):
        t = r.get('turn') or {}
        return r.get('placeholderMs') is not None and any(i.get('samePixels') for i in t.get('images', []))
    summary = {r['run']: {'ready': r.get('ready'), 'placeholderMs': r.get('placeholderMs'), 'pasteError': r.get('pasteError'),
                          'turnImages': [(i.get('type'), i.get('samePixels')) for i in (r.get('turn') or {}).get('images', [])],
                          'bound': sorted({'%s v%s' % (e['interface'], e['version']) for e in r.get('wayland', []) if e.get('ev') == 'bind'}),
                          'received': sorted({e['mime'] for e in r.get('wayland', []) if e.get('ev') == 'receive'}),
                          'connections': len({e['conn'] for e in r.get('wayland', []) if e.get('ev') == 'connect'}),
                          'writes': [e for e in r.get('wayland', []) if e.get('ev') in ('create_data_source', 'device-request')]}
               for r in results}
    out('summary ' + json.dumps(summary))

    # left as found
    time.sleep(1.0)
    services = stop_started_services(services_before, failed_before, mono_start_us)
    after = user_procs(os.getuid(), skip)
    new = {p: c for p, c in after.items() if p not in before and 'ps -u' not in c}
    changed = subprocess.run(['find', os.path.join(real_home, '.codex'), '-newer', marker], capture_output=True, text=True).stdout.split()
    if base.startswith(base_parent + os.sep) and os.path.basename(base).startswith('pr2-'):
        shutil.rmtree(base)
    left = {'newProcesses': new, 'codexHomeChanged': changed, 'runFolderRemoved': not os.path.exists(base), 'userServices': services}
    out('left-as-found ' + json.dumps(left))
    as_found = not new and not changed and left['runFolderRemoved'] and not services.get('stillActive') and not services.get('stillFailed')

    a_runs = [r for r in results if r['run'] in ('A1', 'A2', 'A3')]
    d = next(r for r in results if r['run'] == 'D')
    d_attached = d.get('placeholderMs') is not None
    bound_both = summary['A1']['bound']
    tail = '' if as_found else ' (host NOT left as found: %s)' % json.dumps(left)[:200]
    if not all(r.get('ready') for r in a_runs):
        out('PR2 NOT RUN a run never reached the Codex prompt%s' % tail)
        return 2
    if d_attached:
        out('PR2 NOT RUN the control run with no WAYLAND_DISPLAY attached a picture, so the socket cannot be told apart%s' % tail)
        return 2
    ok = [attached(r) for r in a_runs]
    extra = 'B (zwlr only) %s, C (ext only) %s; bound with both offered: %s' % (
        'attached' if attached(results[3]) else 'did not attach', 'attached' if attached(results[4]) else 'did not attach',
        ', '.join(bound_both) or 'nothing')
    if all(ok):
        ms = [r['placeholderMs'] for r in a_runs]
        out('PR2 PASS Ctrl+V attached the socket\'s picture with the same pixels in 3 of 3 runs (placeholder %d to %d ms), the control attached nothing; %s%s' % (min(ms), max(ms), extra, tail))
        return 0 if as_found else 1

    def why(r):
        if r.get('placeholderMs') is None:
            return r.get('pasteError') or 'no placeholder within 10 s'
        return 'the turn did not carry the same pixels'
    first = next(why(r) for r, k in zip(a_runs, ok) if not k)
    out('PR2 FAIL %d of 3 runs attached the picture; first failure: %s; %s%s' % (sum(ok), first, extra, tail))
    return 1


if __name__ == '__main__':
    sys.exit(main())
