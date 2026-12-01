#!/usr/bin/env python3
"""Probe P5 (ADR-030 and ADR-029, probe table; plan 2.1.3-beta.25 phase 1, aicc_planning#483).

QUESTION
  Can sudo be answered without a terminal, through askpass frames? From an
  ssh exec with no terminal (ssh -T), does `sudo -A` take its password from an
  askpass program that gets the answer from the app (here: from this probe,
  through a FIFO standing in for an askpass frame), once, with nothing echoed
  and nothing written to disk? And does `sudo -S` with the answer on standard
  input do the same?

DECISION LINE (written before measuring)
  P5 PASS on a host when, with no terminal: `sudo -A -k id -u` (SUDO_ASKPASS
    naming the probe's askpass, which reads its answer from a FIFO the probe
    feeds; the answer is never in a file, an argument or the environment)
    prints 0 with the askpass called exactly once; `sudo -S -k -p '' id -u`
    with the answer on standard input prints 0; neither run's standard output
    or error holds the answer; and no file in the run folder holds it.
    Decides: beta.26 builds sudo through askpass frames (the helper's askpass
    mode answers `sudo -A`; `-S` kept as the plain-pipe form), for containers
    and sudo (ADR-029 R11).
  P5 FAIL when either form is refused or asks on a terminal (for example
    requiretty), the askpass is called more than once for one right answer,
    or the answer appears in any output or file.
    Decides: the user answers the sudo prompt in the session's own terminal
    (ADR-030's fallback for P5).
  P5 NOT RUN when sudo is missing, the run has a terminal after all, or the
    probe was given no answer.
  Recorded only: the control (no -A, no -S, no terminal: what sudo says), a
  wrong answer then the right one (how many askpass calls sudo makes and what
  it prints), whether `sudo -n true` right after reuses the cached
  credentials, the askpass prompt's shape (user name replaced). Not measured
  here: an engine command through `sudo -A <engine> exec -i` (the only
  commands this probe runs as root are `id -u` and `true`), and the sudoers
  settings themselves (not read).

WHAT IT DOES
  Reads the answer from its own standard input (one line), makes a run folder
  (--base/p5-<random>, mode 700) holding the askpass script and a FIFO, runs
  the four sudo forms above in that order, then `sudo -K` (removes the cached
  credentials these runs made), deletes its run folder, and checks it left no
  process behind. Never prints the answer. The last line is the verdict:
  "P5 PASS <reason>", "P5 FAIL <reason>" or "P5 NOT RUN <why>".

  printf '%s\\n' "<answer>" | ssh -T <host> python3 -I b25-P5-sudo-askpass.py --base <folder>
"""
import argparse
import json
import os
import pwd
import secrets
import shutil
import stat
import subprocess
import sys
import threading
import time

ASKPASS = '#!/bin/sh\n# P5 probe askpass: logs the prompt only, answers from the FIFO the probe feeds.\nd=$(dirname "$0")\nprintf \'%s\\n\' "$1" >> "$d/askpass.calls"\nexec cat "$d/answer.fifo"\n'


def out(*a):
    print(*a, flush=True)


class Feeder:
    """Writes one queued answer to the FIFO for each new askpass call.

    An answer is written only after the askpass has logged a call the feeder
    has not answered yet. sudo makes its next call only after the last
    askpass exited, so the FIFO's previous reader is gone by then and each
    answer reaches its own call (fix after the first run, 2026-12-01: writing
    the next answer at once could reach the previous reader)."""

    def __init__(self, fifo, answers):
        self.fifo, self.answers, self.fed = fifo, list(answers), 0
        self.log = os.path.join(os.path.dirname(fifo), 'askpass.calls')
        self.stop = False
        self.t = threading.Thread(target=self.run, daemon=True)
        self.t.start()

    def logged(self):
        try:
            with open(self.log) as f:
                return sum(1 for _ in f)
        except OSError:
            return 0

    def run(self):
        while self.answers and not self.stop:
            while not self.stop and self.logged() <= self.fed:
                time.sleep(0.02)
            if self.stop:
                return
            ans = self.answers.pop(0)
            with open(self.fifo, 'w') as f:  # blocks until the new call's reader opens it
                if self.stop:
                    return
                f.write(ans + '\n')
            self.fed += 1

    def close(self):
        self.stop = True
        if self.t.is_alive():  # unblock a writer nobody read
            fd = os.open(self.fifo, os.O_RDONLY | os.O_NONBLOCK)
            time.sleep(0.2)
            os.close(fd)
        self.t.join(2)


def calls(run):
    p = os.path.join(run, 'askpass.calls')
    if not os.path.exists(p):
        return []
    with open(p) as f:
        lines = [ln.rstrip('\n') for ln in f]
    os.unlink(p)
    return lines


def sudo(args, env, inp=None, timeout=30):
    t = time.time()
    try:
        r = subprocess.run(['sudo'] + args, input=inp, stdin=None if inp is not None else subprocess.DEVNULL,
                           capture_output=True, text=True, timeout=timeout, env=env)
        return {'exit': r.returncode, 'stdout': r.stdout, 'stderr': r.stderr, 'ms': round((time.time() - t) * 1000)}
    except subprocess.TimeoutExpired:
        return {'exit': None, 'stdout': '', 'stderr': 'timed out after %d s' % timeout, 'ms': round((time.time() - t) * 1000)}


def procs(uid):
    r = subprocess.run(['ps', '-u', str(uid), '-o', 'pid=,args='], capture_output=True, text=True).stdout
    return {int(ln.split(None, 1)[0]): ln.split(None, 1)[1] for ln in r.splitlines() if len(ln.split(None, 1)) == 2}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', required=True)
    a = ap.parse_args()
    me = pwd.getpwuid(os.getuid())
    out('P5 probe start, %s' % time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()))
    answer = sys.stdin.readline().rstrip('\n')
    if not answer:
        out('P5 NOT RUN no answer on standard input')
        return 2
    if not shutil.which('sudo'):
        out('P5 NOT RUN sudo is not installed')
        return 2
    try:
        fd = os.open('/dev/tty', os.O_RDWR)
        os.close(fd)
        out('P5 NOT RUN this run has a terminal; run it from ssh -T')
        return 2
    except OSError:
        pass
    ver = subprocess.run(['sudo', '-V'], capture_output=True, text=True).stdout.splitlines()[:1]
    out('host ' + json.dumps({'uname': ' '.join(os.uname()[i] for i in (0, 2, 4)), 'sudo': ver, 'terminal': False}))
    redact = lambda s: s.replace(me.pw_name, '<user>').replace(answer, '<ANSWER>')  # noqa: E731
    base_parent = os.path.realpath(os.path.expanduser(a.base))
    os.makedirs(base_parent, mode=0o700, exist_ok=True)
    run = os.path.join(base_parent, 'p5-' + secrets.token_hex(4))
    os.makedirs(run, mode=0o700)
    ask = os.path.join(run, 'askpass.sh')
    with open(ask, 'w') as f:
        f.write(ASKPASS)
    os.chmod(ask, stat.S_IRWXU)
    fifo = os.path.join(run, 'answer.fifo')
    os.mkfifo(fifo, 0o600)
    before = procs(os.getuid())
    env = {'PATH': '/usr/local/bin:/usr/bin:/bin', 'HOME': me.pw_dir, 'USER': me.pw_name, 'LOGNAME': me.pw_name, 'LANG': 'C.UTF-8'}
    env_a = dict(env, SUDO_ASKPASS=ask)
    res = {}

    # 1. control: no -A, no -S, no terminal
    r = sudo(['-k', 'id', '-u'], env)
    res['control'] = dict(r, calls=calls(run))
    # 2. -A, one right answer through the FIFO
    fd_ = Feeder(fifo, [answer])
    r = sudo(['-A', '-k', 'id', '-u'], env_a)
    fd_.close()
    res['askpass'] = dict(r, calls=calls(run), fed=fd_.fed)
    # 3. cached credentials right after
    r = sudo(['-n', 'true'], env)
    res['cachedAfter'] = r
    # 4. -S with the answer on standard input
    r = sudo(['-S', '-k', '-p', '', 'id', '-u'], env, inp=answer + '\n')
    res['stdin'] = dict(r, calls=calls(run))
    # 5. a wrong answer, then the right one, through the FIFO
    fd_ = Feeder(fifo, ['p5-wrong-' + secrets.token_hex(6), answer])
    r = sudo(['-A', '-k', 'true'], env_a)
    fd_.close()
    res['wrongThenRight'] = dict(r, calls=calls(run), fed=fd_.fed)
    # clean up the cached credentials these runs made
    r = sudo(['-K'], env)
    res['removeTimestamp'] = r

    # anything on disk holding the answer?
    on_disk = []
    for dp, _dn, fns in os.walk(run):
        for fn in fns:
            p = os.path.join(dp, fn)
            if stat.S_ISREG(os.lstat(p).st_mode):
                with open(p, 'rb') as f:
                    if answer.encode() in f.read():
                        on_disk.append(fn)
    echoed = [k for k, v in res.items() if answer in (v.get('stdout', '') + v.get('stderr', ''))]
    for v in res.values():
        for k in ('stdout', 'stderr'):
            v[k] = redact(v.get(k, ''))[:400]
        if 'calls' in v:
            v['calls'] = [redact(c) for c in v['calls']]
    out('runs ' + json.dumps(res))
    out('answer on disk: %s; answer in any output: %s' % (on_disk or 'none', echoed or 'none'))

    # an askpass sudo left behind (a timed-out run) still has the FIFO's path on its command line
    stray = subprocess.run(['pgrep', '-u', str(os.getuid()), '-f', fifo], capture_output=True, text=True).stdout.split()
    for pid in stray:
        try:
            os.kill(int(pid), 15)
        except OSError:
            pass
    if stray:
        out('ended askpass processes left behind: %s' % ' '.join(stray))
    if run.startswith(base_parent + os.sep) and os.path.basename(run).startswith('p5-'):
        shutil.rmtree(run)
    time.sleep(0.5)
    after = procs(os.getuid())
    new = {p: c for p, c in after.items() if p not in before and not c.startswith('ps ')}
    left = {'newProcesses': new, 'runFolderRemoved': not os.path.exists(run), 'cachedCredentialsRemoved': res['removeTimestamp']['exit'] == 0}
    out('left-as-found ' + json.dumps(left))
    as_found = not new and left['runFolderRemoved'] and left['cachedCredentialsRemoved']
    tail = '' if as_found else ' (host NOT left as found: %s)' % json.dumps(left)[:200]

    A, S = res['askpass'], res['stdin']
    a_ok = A['exit'] == 0 and A['stdout'].strip() == '0' and len(A['calls']) == 1
    s_ok = S['exit'] == 0 and S['stdout'].strip() == '0'
    clean = not on_disk and not echoed
    extra = 'control exit %s (%s); wrong then right: exit %s after %d askpass calls; sudo -n right after: exit %s' % (
        res['control']['exit'], (res['control']['stderr'].strip().splitlines() or ['no message'])[0][:90],
        res['wrongThenRight']['exit'], len(res['wrongThenRight']['calls']), res['cachedAfter']['exit'])
    if a_ok and s_ok and clean:
        out('P5 PASS with no terminal, sudo -A took the answer from the askpass once (%d ms) and sudo -S from standard input, each printed 0, nothing echoed or on disk; %s%s' % (A['ms'], extra, tail))
        return 0 if as_found else 1
    why = []
    if not a_ok:
        why.append('sudo -A: exit %s, stdout %r, %d askpass calls' % (A['exit'], A['stdout'].strip()[:20], len(A['calls'])))
    if not s_ok:
        why.append('sudo -S: exit %s, stdout %r' % (S['exit'], S['stdout'].strip()[:20]))
    if not clean:
        why.append('the answer was echoed or written to disk')
    out('P5 FAIL %s; %s%s' % ('; '.join(why), extra, tail))
    return 1


if __name__ == '__main__':
    sys.exit(main())
