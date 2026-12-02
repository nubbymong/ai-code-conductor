#!/usr/bin/env python3
"""Probe PR3 (ADR-032, probe table; plan 2.1.3-beta.25 phase 1, aicc_planning#483).

QUESTION
  On the Raspberry Pi 5 (arm64), a Linux host with a desktop: what are
  XDG_SESSION_TYPE and /run/user/<uid>/wayland-* as an ssh exec of the test
  login sees them, and does the session's clipboard stand-in leave the
  desktop session untouched? The stand-in is the helper's clip mode behind
  the two scripts of two lines, `xclip` and `wl-paste`, that the app's
  `files` script writes into the session's `bin/` folder, first on the CLI's
  PATH (helper/src/clip.rs; src/main/remote-helper/scripts.ts).

DECISION LINE (written before measuring)
  PR3 PASS when, run as the test login from an ssh exec with no terminal,
    with the linux-arm64 helper given and its SHA-256 matching: (a) the
    stand-in answers the four shapes Claude Code sends (probe PR1 recorded
    them: `xclip -selection clipboard -o -t TARGETS`, `xclip -selection
    clipboard -o -t image/png`, `wl-paste --list-types`, `wl-paste --type
    image/png`), each found by PATH in the session's `bin/`, from the run's
    own session folder: the two lists print `image/png`, the two reads give
    the session's picture byte for byte, and with the picture taken away the
    xclip read prints nothing and exits 1; (b) outside the session's PATH
    neither name finds the stand-in: the login shell's own lookup (`<shell>
    -l -c 'command -v ...'`) finds the same before and after; and (c) every
    session loginctl lists (its Type, Class, State, Active, Remote, Seat and
    IdleHint) and every display socket the login can see (/run/user/*/
    wayland-*, /tmp/.X11-unix/X*, by name, inode and mtime) is the same before
    and after, no process of the run is left, and the run folder is gone.
    Decides: the Claude Code stand-in stays as built for Linux hosts with a
    desktop (per session, on PATH only, never a display), and ADR-032 records
    the stand-in as read on arm64 with a desktop; Claude Code's own start on
    arm64 stays not measured until it runs there.
  PR3 FAIL when a shape is not answered from the session folder (nothing,
    other bytes, or the read still answers with the picture taken away), the
    stand-in is found outside the session's PATH, or a desktop session or a
    display socket changed during the run.
    Decides: recorded in ADR-032 with what changed, and the owner is told
    before Linux hosts with a desktop become a default; ADR-032's fallback
    column stands (the stand-in is per session and on PATH only), and a
    change to the desktop is a stand-in bug fixed before that default.
  PR3 NOT RUN when the helper is missing or its hash differs, the clip mode
    refuses the scripts' own command line (exit 2), or python3 is missing.
  Recorded only: XDG_SESSION_TYPE, XDG_SESSION_CLASS, XDG_RUNTIME_DIR,
  WAYLAND_DISPLAY and DISPLAY of the exec; the sessions loginctl lists; the
  /run/user folders the login cannot read; the real xclip, wl-paste and
  wl-copy on the exec's PATH (passed as `--real`, as the app passes them);
  the time per shape. Not measured: Claude Code itself on arm64 (no CLI and
  no sign-in are needed here), a desktop session of the test login itself.

WHAT IT NEEDS AND CHANGES
  The test login's key on the Pi (its admin adds the Windows 11 test VM's
  key on the owner's word); python3; the linux-arm64 helper of the
  2.1.3-beta.24 installer, copied by the runner into --base before the run
  (an input of the probe, removed with --base). Nothing is installed and no
  setting is changed. Everything is made in --base/pr3-<random> (0700): the
  store, sessions/<sid>/paste/paste-1.png (0600) and sessions/<sid>/bin/
  (0700, each script 0700). The probe sends the stand-in only the four read
  shapes, so the real tool is never started and no display or clipboard is
  reached. At the end it deletes its run folder and compares before and
  after. The readings are printed; the last line is the verdict:
  "PR3 PASS <reason>", "PR3 FAIL <reason>" or "PR3 NOT RUN <why>".

  python3 -I b25-PR3-pi-desktop-stand-in.py --helper <path> --helper-sha256 <hex> --base <empty folder>
  (run from the Windows 11 test VM: ssh <test login>@<pi> 'python3 -I ...')
"""
import argparse
import hashlib
import json
import os
import pwd
import secrets
import shutil
import struct
import subprocess
import sys
import time
import zlib


def out(*a):
    print(*a, flush=True)


def png(w=64, h=48):
    raw = b''.join(b'\x00' + bytes(v for x in range(w) for v in ((x * 4) & 255, (y * 5) & 255, (x ^ y) & 255, 255)) for y in range(h))

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def run(argv, **kw):
    try:
        r = subprocess.run(argv, capture_output=True, timeout=kw.pop('timeout', 20), **kw)
        return r.returncode, r.stdout, r.stderr
    except (OSError, subprocess.TimeoutExpired) as e:
        return None, b'', str(e).encode()


def sessions():
    code, so, _ = run(['loginctl', 'list-sessions', '--no-legend'])
    if code != 0:
        return {'loginctl': 'not available'}
    res = {}
    for ln in so.decode(errors='replace').splitlines():
        if not ln.split():
            continue
        sid = ln.split()[0]
        _c, props, _e = run(['loginctl', 'show-session', sid, '-p', 'Type', '-p', 'Class', '-p', 'State', '-p', 'Active',
                             '-p', 'Remote', '-p', 'Seat', '-p', 'IdleHint', '-p', 'Name'])
        res[sid] = dict(p.split('=', 1) for p in props.decode(errors='replace').splitlines() if '=' in p)
    return res


def sockets():
    res, unreadable = {}, []
    try:
        users = sorted(os.listdir('/run/user'))
    except OSError:
        users = []
    for u in users:
        d = os.path.join('/run/user', u)
        try:
            names = os.listdir(d)
        except OSError:
            unreadable.append(d)
            continue
        for n in names:
            if n.startswith('wayland-'):
                st = os.lstat(os.path.join(d, n))
                res[os.path.join(d, n)] = [st.st_ino, int(st.st_mtime)]
    try:
        for n in os.listdir('/tmp/.X11-unix'):
            st = os.lstat(os.path.join('/tmp/.X11-unix', n))
            res[os.path.join('/tmp/.X11-unix', n)] = [st.st_ino, int(st.st_mtime)]
    except OSError:
        pass
    return res, unreadable


def login_lookup(shell):
    code, so, se = run([shell, '-l', '-c', 'command -v xclip; command -v wl-paste; true'], stdin=subprocess.DEVNULL, timeout=30)
    return {'exit': code, 'found': so.decode(errors='replace').split()}


def procs(uid, skip):
    _c, so, _e = run(['ps', '-u', str(uid), '-o', 'pid=,lstart=,args='])
    res = {}
    for ln in so.decode(errors='replace').splitlines():
        parts = ln.split(None, 6)
        if len(parts) == 7 and int(parts[0]) not in skip and 'ps -u' not in parts[6]:
            res[int(parts[0])] = ' '.join(parts[1:6]) + ' ' + parts[6][:120]
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--helper', required=True)
    ap.add_argument('--helper-sha256', required=True)
    ap.add_argument('--base', required=True)
    a = ap.parse_args()
    me = pwd.getpwuid(os.getuid())
    out('PR3 probe start, %s, python %s' % (time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), sys.version.split()[0]))
    host = {'uname': ' '.join(os.uname()[i] for i in (0, 2, 4))}
    try:
        with open('/etc/os-release') as f:
            host['os'] = dict(ln.strip().split('=', 1) for ln in f if '=' in ln).get('PRETTY_NAME', '').strip('"')
    except OSError:
        pass
    host['exec'] = {k: os.environ.get(k) for k in ('XDG_SESSION_TYPE', 'XDG_SESSION_CLASS', 'XDG_RUNTIME_DIR', 'WAYLAND_DISPLAY', 'DISPLAY')}
    own = os.path.join('/run/user', str(os.getuid()))
    try:
        host['ownWayland'] = sorted(n for n in os.listdir(own) if n.startswith('wayland-'))
    except OSError as e:
        host['ownWayland'] = 'cannot read: %s' % e.strerror
    exec_path = os.environ.get('PATH', '/usr/bin:/bin')
    real = {t: shutil.which(t, path=exec_path) for t in ('xclip', 'wl-paste', 'wl-copy')}
    host['realTools'] = real
    out('host ' + json.dumps(host))

    helper = os.path.realpath(os.path.expanduser(a.helper))
    if not os.path.isfile(helper) or not os.access(helper, os.X_OK):
        out('PR3 NOT RUN the helper is not at the path given')
        return 2
    with open(helper, 'rb') as f:
        sha = hashlib.sha256(f.read()).hexdigest()
    if sha != a.helper_sha256.lower():
        out('PR3 NOT RUN the helper\'s SHA-256 is %s, not the one given' % sha)
        return 2

    base_parent = os.path.realpath(os.path.expanduser(a.base))
    base = os.path.join(base_parent, 'pr3-' + secrets.token_hex(4))
    os.makedirs(base, mode=0o700)
    skip = {os.getpid()}
    socks, unreadable = sockets()
    before = {'sessions': sessions(), 'sockets': socks, 'lookup': login_lookup(me.pw_shell or '/bin/sh'),
              'procs': procs(os.getuid(), skip)}
    out('before ' + json.dumps({k: v for k, v in before.items() if k != 'procs'}) + ' unreadable ' + json.dumps(unreadable))

    sid = 'pr3' + secrets.token_hex(6)
    store = os.path.join(base, 'store')
    sess = os.path.join(base, 'sessions', sid)
    paste = os.path.join(sess, 'paste')
    binf = os.path.join(sess, 'bin')
    for d in (store, os.path.join(base, 'sessions'), sess, paste, binf):
        os.makedirs(d, mode=0o700, exist_ok=True)
        os.chmod(d, 0o700)
    picture = png()
    pic = os.path.join(paste, 'paste-1.png')
    fd = os.open(pic, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    os.write(fd, picture)
    os.close(fd)
    q = "'"
    for t in ('xclip', 'wl-paste'):
        j = (' --real ' + q + real[t] + q) if real.get(t) else ''
        p = os.path.join(binf, t)
        with open(p, 'w') as f:
            f.write('#!/bin/sh\nexec %s%s%s clip --store %s%s%s --session %s%s%s --as %s%s -- "$@"\n'
                    % (q, helper, q, q, store, q, q, sid, q, t, j))
        os.chmod(p, 0o700)
    env = dict(os.environ)
    env['PATH'] = binf + ':' + exec_path

    shapes = [('xclip list', ['xclip', '-selection', 'clipboard', '-o', '-t', 'TARGETS'], b'image/png\n'),
              ('xclip read', ['xclip', '-selection', 'clipboard', '-o', '-t', 'image/png'], picture),
              ('wl-paste list', ['wl-paste', '--list-types'], b'image/png\n'),
              ('wl-paste read', ['wl-paste', '--type', 'image/png'], picture)]
    results = []
    refused = False
    for label, argv, want in shapes:
        found = shutil.which(argv[0], path=env['PATH'])
        t0 = time.time()
        code, so, se = run(argv, env=env, stdin=subprocess.DEVNULL, cwd=base)
        r = {'shape': label, 'foundBy': 'session bin' if found == os.path.join(binf, argv[0]) else found, 'exit': code,
             'bytes': len(so), 'same': so == want, 'ms': int((time.time() - t0) * 1000), 'stderr': se.decode(errors='replace')[:200]}
        refused = refused or code == 2
        results.append(r)
        out('shape ' + json.dumps(r))
    os.rename(pic, pic + '.away')
    code, so, se = run(['xclip', '-selection', 'clipboard', '-o', '-t', 'image/png'], env=env, stdin=subprocess.DEVNULL, cwd=base)
    control = {'shape': 'xclip read with the picture taken away', 'exit': code, 'bytes': len(so)}
    out('control ' + json.dumps(control))

    time.sleep(1.0)
    after = {'sessions': sessions(), 'sockets': sockets()[0], 'lookup': login_lookup(me.pw_shell or '/bin/sh'),
             'procs': procs(os.getuid(), skip)}
    if os.path.dirname(base) == base_parent and os.path.basename(base).startswith('pr3-'):
        shutil.rmtree(base)
    new_procs = {p: c for p, c in after['procs'].items() if p not in before['procs']}
    left = {'newProcesses': new_procs, 'runFolderRemoved': not os.path.exists(base)}
    out('after ' + json.dumps({k: v for k, v in after.items() if k != 'procs'}))
    out('left-as-found ' + json.dumps(left))

    if refused:
        out('PR3 NOT RUN the clip mode refused the scripts\' own command line (exit 2)')
        return 2
    answered = all(r['foundBy'] == 'session bin' and r['exit'] == 0 and r['same'] for r in results)
    control_ok = control['exit'] == 1 and control['bytes'] == 0
    lookup_same = before['lookup'] == after['lookup'] and not any(binf in p for p in after['lookup']['found'])
    desktop_same = before['sessions'] == after['sessions'] and before['sockets'] == after['sockets']
    as_found = not new_procs and left['runFolderRemoved']
    says = ('XDG_SESSION_TYPE %s; wayland sockets seen %d; desktop sessions %s'
            % (host['exec'].get('XDG_SESSION_TYPE'), sum(1 for k in after['sockets'] if '/wayland-' in k),
               ', '.join('%s %s %s' % (v.get('Type'), v.get('Class'), v.get('State')) for v in after['sessions'].values()
                         if isinstance(v, dict)) or 'none'))
    tail = '' if as_found else ' (host NOT left as found: %s)' % json.dumps(left)[:200]
    if answered and control_ok and lookup_same and desktop_same:
        ms = [r['ms'] for r in results]
        out('PR3 PASS the stand-in answered the four shapes from the session folder (%d to %d ms), nothing with the picture '
            'away, found nowhere outside the session PATH, desktop sessions and display sockets unchanged; %s%s'
            % (min(ms), max(ms), says, tail))
        return 0 if as_found else 1
    why = []
    if not answered:
        why.append('shapes: ' + '; '.join('%s exit %s same %s via %s' % (r['shape'], r['exit'], r['same'], r['foundBy']) for r in results))
    if not control_ok:
        why.append('with the picture away the read gave exit %s, %d bytes' % (control['exit'], control['bytes']))
    if not lookup_same:
        why.append('login lookup before %s after %s' % (before['lookup'], after['lookup']))
    if not desktop_same:
        why.append('desktop changed: sessions same %s, sockets same %s' % (before['sessions'] == after['sessions'],
                                                                           before['sockets'] == after['sockets']))
    out('PR3 FAIL %s; %s%s' % (' | '.join(why), says, tail))
    return 1


if __name__ == '__main__':
    sys.exit(main())
