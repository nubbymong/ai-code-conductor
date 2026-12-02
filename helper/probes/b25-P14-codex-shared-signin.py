#!/usr/bin/env python3
"""Probe P14 (ADR-030, probe table; plan 2.1.3-beta.25 phase 1, aicc_planning#483).

QUESTION
  Can one centrally held Codex sign-in be used on more than one machine at
  once? With the same Codex sign-in (one auth.json) placed on two hosts, the
  Rocky Linux 10 x86-64 test host (A) and the Raspberry Pi arm64 test login
  (B), does each take a turn, and does a renewal of the sign-in on one sign
  the other out?

DECISION LINE (written before measuring)
  P14 PASS when, in this order: A and B each take a turn with their copy
    (Codex answers, exit 0); A renews (its copy's refresh and access tokens
    change) and takes a turn; B, with its copy unchanged, still takes a turn;
    B then renews by itself (its tokens change) and takes a turn; and A, after
    B's renewal, takes a turn.
    Decides: Lend for Codex (beta.28, aicc_planning#443) lends one centrally
    held Codex sign-in to several machines at once, each copy renewing on its
    own.
  P14 FAIL when, after the first two turns passed and A renewed: A's turn
    after its renewal, B's turn with its unchanged copy or B's renewal is
    refused (signed out, 401, a refresh refused as reused, or any sign-in
    error; a renewal that leaves B's tokens unchanged and prints a sign-in
    error counts as refused), or A is refused after B's renewal.
    Decides: Codex on a remote host uses the host's own sign-in (ADR-030's
    P14 fallback); Lend for Codex is not built in beta.28, and the owner is
    told.
  P14 NOT RUN when a host is not reached, Codex is missing on one, the owner
    has not named the sign-in to share, either first turn fails (the sign-in
    does not work at all), or a renewal could not be forced (A's tokens did
    not change, or B's did not change and no sign-in error was printed).
  Recorded only: each refusal's text, each turn's time, whether the two
  copies hold the same account id (compared by hash), each copy's
  last_refresh and the access token's expiry.

THE RISK, AND WHO DECIDES
  A refresh refused as reused can make the provider revoke the whole sign-in,
  so a FAIL may sign the shared test sign-in out on both hosts. Moving a
  credential between machines is the owner's call: the owner names one test
  Codex sign-in they accept losing for this probe, approves its device
  sign-in, and allows it to be placed on both hosts. The probe never starts a
  sign-in and never touches the login's own ~/.codex.

WHAT IT DOES
  One script, run on each host with python3 -I, one phase per call; the
  runner calls them in the order above and saves each host's output:
    place   reads the shared auth.json on standard input (never an argument,
            never printed) and writes it, 0600, into --base/p14-run/
            codex-home/ with a config.toml that keeps the credential in that
            file (cli_auth_credentials_store = "file").
    turn    runs one `codex exec` turn ("Reply with the single word p14ok")
            with HOME and CODEX_HOME inside the run folder, 180 s at most.
    renew   sets last_refresh in this copy (only the copy) to 2000-01-01, so
            Codex renews before its next turn, then runs a turn.
    end     deletes the run folder, the copy with it, and checks that no
            process of the run is left and ~/.codex did not change.
  Each phase prints one line "p14-reading <json>": the step label, the
  tokens' SHA-256 prefixes (12 hex digits; never a token), last_refresh, the
  access token's expiry, the turn's exit, whether it answered, and any
  sign-in error text. On the test PC,
    python3 -I b25-P14-codex-shared-signin.py --phase verdict --readings <A file> <B file>
  reads both hosts' saved outputs and prints the last line: "P14 PASS
  <reason>", "P14 FAIL <reason>" or "P14 NOT RUN <why>".

  Order (runner): A place, B place, A turn --step a1, B turn --step b1,
  A renew --step a-renew, B turn --step b2, B renew --step b-renew,
  A turn --step a3, A end, B end, then verdict.
  python3 -I b25-P14-codex-shared-signin.py --phase place|turn|renew|end --codex <path> --base <folder> [--step <label>]
"""
import argparse
import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time

ERR = re.compile(r'(?i)(401|403|unauthori[sz]ed|refresh[^\n]{0,80}|sign(ed)? ?(in|out)[^\n]{0,80}|log(ged)? ?(in|out)[^\n]{0,80}|expired[^\n]{0,80}|reused[^\n]{0,80}|invalid_grant[^\n]{0,80})')


def out(*a):
    print(*a, flush=True)


def fp(v):
    return hashlib.sha256(v.encode()).hexdigest()[:12] if isinstance(v, str) and v else None


def jwt_exp(tok):
    try:
        body = tok.split('.')[1]
        body += '=' * (-len(body) % 4)
        return json.loads(base64.urlsafe_b64decode(body)).get('exp')
    except (AttributeError, IndexError, ValueError):
        return None


def read_auth(home):
    try:
        with open(os.path.join(home, 'auth.json')) as f:
            j = json.load(f)
    except (OSError, ValueError):
        return None
    t = j.get('tokens') or {}
    return {'refresh': fp(t.get('refresh_token')), 'access': fp(t.get('access_token')), 'account': fp(t.get('account_id')),
            'lastRefresh': j.get('last_refresh'), 'accessExp': jwt_exp(t.get('access_token'))}


def dirs(base):
    run = os.path.join(base, 'p14-run')
    return run, os.path.join(run, 'home'), os.path.join(run, 'codex-home'), os.path.join(run, 'work')


def turn(codex, base):
    run, home, chome, work = dirs(base)
    env = {'PATH': '/usr/local/bin:/usr/bin:/bin', 'HOME': home, 'CODEX_HOME': chome, 'TMPDIR': os.path.join(run, 'tmp'),
           'LANG': 'C.UTF-8', 'TERM': 'dumb'}
    os.makedirs(env['TMPDIR'], mode=0o700, exist_ok=True)
    t0 = time.time()
    try:
        r = subprocess.run([codex, 'exec', '--skip-git-repo-check', '-s', 'read-only', 'Reply with the single word p14ok'],
                           cwd=work, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=180)
        code, so, se = r.returncode, r.stdout, r.stderr
    except subprocess.TimeoutExpired as e:
        code, so, se = None, e.stdout or '', 'timed out after 180 s'
        so = so.decode(errors='replace') if isinstance(so, bytes) else so
    errs = sorted({m.group(0)[:120] for m in ERR.finditer(se or '')})
    return {'exit': code, 'answered': 'p14ok' in (so or '').lower(), 'ms': int((time.time() - t0) * 1000), 'signInErrors': errs[:6]}


def host_phase(a):
    base = os.path.realpath(os.path.expanduser(a.base))
    run, home, chome, work = dirs(base)
    rec = {'phase': a.phase, 'step': a.step or a.phase, 'utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
           'uname': ' '.join(os.uname()[i] for i in (0, 4))}
    codex = os.path.realpath(os.path.expanduser(a.codex)) if a.codex else None
    if a.phase in ('place', 'turn', 'renew') and not (codex and os.path.isfile(codex) and os.access(codex, os.X_OK)):
        rec['notRun'] = 'Codex is not at the path given'
        out('p14-reading ' + json.dumps(rec))
        return 2
    if a.phase == 'place':
        if os.path.exists(run):
            rec['notRun'] = 'the run folder already exists'
            out('p14-reading ' + json.dumps(rec))
            return 2
        data = sys.stdin.read()
        try:
            j = json.loads(data)
            ok = bool((j.get('tokens') or {}).get('refresh_token'))
        except ValueError:
            ok = False
        if not ok:
            rec['notRun'] = 'standard input is not a Codex auth.json with a refresh token'
            out('p14-reading ' + json.dumps(rec))
            return 2
        for d in (run, home, chome, work):
            os.makedirs(d, mode=0o700, exist_ok=True)
        with open(os.path.join(run, '.start'), 'w'):
            pass
        fd = os.open(os.path.join(chome, 'auth.json'), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        os.write(fd, data.encode())
        os.close(fd)
        with open(os.path.join(chome, 'config.toml'), 'w') as f:
            f.write('# P14 probe (aicc_planning#483): a throwaway Codex home holding a copy of one shared test sign-in.\n'
                    'cli_auth_credentials_store = "file"\ncheck_for_update_on_startup = false\n')
        v = subprocess.run([codex, '--version'], capture_output=True, text=True, timeout=30,
                           env={'PATH': '/usr/bin:/bin', 'HOME': home, 'CODEX_HOME': chome})
        rec['codexVersion'] = (v.stdout or v.stderr).strip()[:60]
        rec['auth'] = read_auth(chome)
    elif a.phase in ('turn', 'renew'):
        rec['authBefore'] = read_auth(chome)
        if rec['authBefore'] is None:
            rec['notRun'] = 'no placed copy'
            out('p14-reading ' + json.dumps(rec))
            return 2
        if a.phase == 'renew':
            p = os.path.join(chome, 'auth.json')
            with open(p) as f:
                j = json.load(f)
            j['last_refresh'] = '2000-01-01T00:00:00Z'
            tmp = p + '.tmp'
            fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            os.write(fd, json.dumps(j).encode())
            os.close(fd)
            os.replace(tmp, p)
        rec['turn'] = turn(codex, base)
        rec['authAfter'] = read_auth(chome)
        b, af = rec['authBefore'], rec['authAfter'] or {}
        rec['renewed'] = bool(af) and (af.get('refresh') != b.get('refresh') or af.get('access') != b.get('access'))
    elif a.phase == 'end':
        import pwd  # here, not at the top: the verdict phase runs on the Windows test PC
        real_home = pwd.getpwuid(os.getuid()).pw_dir
        marker = os.path.join(run, '.start')
        changed = []
        if os.path.exists(marker):
            changed = subprocess.run(['find', os.path.join(real_home, '.codex'), '-newer', marker],
                                     capture_output=True, text=True).stdout.split()
        ps = subprocess.run(['ps', '-u', str(os.getuid()), '-o', 'pid=,args='], capture_output=True, text=True).stdout
        left = [ln.strip()[:120] for ln in ps.splitlines() if run in ln and 'ps -u' not in ln]
        if os.path.basename(run) == 'p14-run' and os.path.dirname(run) == base and os.path.isdir(run):
            shutil.rmtree(run)
        rec['leftAsFound'] = {'codexHomeChanged': changed, 'processesLeft': left, 'runFolderRemoved': not os.path.exists(run)}
    out('p14-reading ' + json.dumps(rec))
    return 0


def load(path):
    steps = {}
    with open(path, encoding='utf-8', errors='replace') as f:
        for ln in f:
            if ln.startswith('p14-reading '):
                r = json.loads(ln[len('p14-reading '):])
                steps[r['step']] = r
    return steps


def verdict(files):
    a, b = load(files[0]), load(files[1])
    for host, s in (('A', a), ('B', b)):
        for k, v in s.items():
            if v.get('notRun'):
                return 'P14 NOT RUN %s, step %s: %s' % (host, k, v['notRun']), 2
    need = [(a, 'place'), (b, 'place'), (a, 'a1'), (b, 'b1'), (a, 'a-renew'), (b, 'b2'), (b, 'b-renew'), (a, 'a3')]
    missing = [k for s, k in need if k not in s]
    if missing:
        return 'P14 NOT RUN steps missing: %s' % ', '.join(missing), 2

    def ok(r):
        t = r.get('turn') or {}
        return t.get('exit') == 0 and t.get('answered')

    def says(r):
        t = r.get('turn') or {}
        return 'exit %s, answered %s, %s' % (t.get('exit'), t.get('answered'), '; '.join(t.get('signInErrors') or []) or 'no sign-in error')
    same_account = (a['place'].get('auth') or {}).get('account') == (b['place'].get('auth') or {}).get('account')
    if not ok(a['a1']) or not ok(b['b1']):
        return 'P14 NOT RUN a first turn failed (A: %s; B: %s)' % (says(a['a1']), says(b['b1'])), 2
    if not a['a-renew'].get('renewed'):
        return 'P14 NOT RUN A\'s renewal could not be forced (its tokens did not change; %s)' % says(a['a-renew']), 2
    steps = [('A after its renewal', a['a-renew']), ('B with its copy unchanged', b['b2']),
             ('B\'s own renewal', b['b-renew']), ('A after B\'s renewal', a['a3'])]
    bad = [(n, r) for n, r in steps if not ok(r)]
    if not b['b-renew'].get('renewed') and not bad:
        if not (b['b-renew'].get('turn') or {}).get('signInErrors'):
            return 'P14 NOT RUN B\'s renewal could not be forced (its tokens did not change; %s)' % says(b['b-renew']), 2
        bad = [('B\'s own renewal (its tokens did not change)', b['b-renew'])]
    tail = '; same account in both copies %s' % same_account
    if bad:
        return 'P14 FAIL ' + ' | '.join('%s: %s' % (n, says(r)) for n, r in bad) + tail, 1
    ms = [r['turn']['ms'] for _n, r in steps]
    return ('P14 PASS one sign-in on both hosts: each took a turn, A renewed and B still answered, B renewed by itself, '
            'and A answered after (turns %d to %d ms)%s' % (min(ms), max(ms), tail)), 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--phase', required=True, choices=['place', 'turn', 'renew', 'end', 'verdict'])
    ap.add_argument('--codex')
    ap.add_argument('--base')
    ap.add_argument('--step')
    ap.add_argument('--readings', nargs=2)
    a = ap.parse_args()
    if a.phase == 'verdict':
        line, code = verdict(a.readings)
        out(line)
        return code
    if not a.base:
        out('p14-reading ' + json.dumps({'phase': a.phase, 'notRun': '--base is needed'}))
        return 2
    return host_phase(a)


if __name__ == '__main__':
    sys.exit(main())
