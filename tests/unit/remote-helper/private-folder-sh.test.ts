// HOST QUARANTINE: starts real processes (/bin/sh running the private-folder check, with a stand-in ls and wc, and with the real ls on a temporary folder). [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The private-folder check every fixed script makes first (scripts.ts CHECKS,
 * `pv`) on a real /bin/sh (2.1.3-beta.29, plan decision D13, step L4.5).
 * private-folder.test.ts pins its text.
 *
 * The function is taken from a script's own text and run alone, with the
 * user id it compares against set, and `ls` and `wc` stand-ins first on PATH:
 * `ls -ldn` prints the mode line a case gives, `ls -lde` that line as many
 * times as the case says (macOS prints one line for a folder with no access
 * list, and one more per entry), and `wc` pads its count as macOS's does.
 * Cases: a bare mode and SELinux's `.` are taken without reading `ls -lde`;
 * `@` with one line is taken; `@` with two lines (an access list behind the
 * `@`) is refused, as are `@` with none and `@` where `ls -lde` fails; `+` is
 * refused; another owner is refused; the path reaches `ls -lde` as it was
 * given, after `set --` replaced the arguments. Then the real `ls`: a new
 * folder of the user's (0700) is taken and one others may read is refused.
 *
 * Each run has only PATH and the case's words (nothing of this process's own
 * environment). Skipped where there is no /bin/sh (Windows). The macOS leg
 * proves the `@` branch on a real file system (plan section 5.7).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { scriptText } from '../../../src/main/remote-helper/scripts'

const POSIX = process.platform !== 'win32' && fs.existsSync('/bin/sh')
const PV = /pv\(\) \{ .*? esac; return 1; \}/.exec(scriptText('probe'))?.[0] ?? ''
const UID = '501'
const FOLDER = '/Users/dev/.aicc'

describe.skipIf(!POSIX)('the private-folder check on a real sh', () => {
  let root = ''
  let bin = ''
  let mark = ''
  beforeAll(() => {
    if (!PV.startsWith('pv() { pq=$1; ')) throw new Error(`the probe's text defines no pv this test reads: ${JSON.stringify(PV)}`)
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-pv-sh-'))
    bin = path.join(root, 'bin')
    mark = path.join(root, 'lde-was-read')
    fs.mkdirSync(bin)
    // ls -ldn prints LDN; ls -lde first makes the MARK file (so a case can tell it was read at all), then fails when LDE_FAIL is set or its path is not WANT, else prints LDN LDE times.
    fs.writeFileSync(path.join(bin, 'ls'), [
      '#!/bin/sh',
      'case "$1" in',
      '-ldn) printf "%s\\n" "$LDN";;',
      '-lde) : > "$MARK"; [ -z "$LDE_FAIL" ] || exit 1; [ "$2" = "$WANT" ] || exit 1; i=0; while [ "$i" -lt "$LDE" ]; do printf "%s\\n" "$LDN"; i=$((i+1)); done;;',
      '*) exit 2;;',
      'esac',
      '',
    ].join('\n'), { mode: 0o755 })
    // macOS's wc pads its count with spaces.
    fs.writeFileSync(path.join(bin, 'wc'), '#!/bin/sh\nn=$(PATH=/usr/bin:/bin wc "$@")\nprintf "%8d\\n" $n\n', { mode: 0o755 })
  })
  afterAll(() => { if (root.startsWith(path.join(os.tmpdir(), 'aicc-pv-sh-'))) fs.rmSync(root, { recursive: true, force: true }) })

  /** Whether the last `pv` run read `ls -lde` at all. */
  const ldeRead = (): boolean => fs.existsSync(mark)

  /** `pv` on `folder` with the stand-ins: `mode` and `owner` as `ls -ldn` prints them, `lines` lines of `ls -lde`. */
  function pv(mode: string, lines: number | 'fail', owner = UID, folder = FOLDER): string {
    fs.rmSync(mark, { force: true })
    const env: Record<string, string> = {
      PATH: `${bin}:/usr/bin:/bin`,
      MARK: mark,
      LDN: `${mode}  3 ${owner}  20  96 Dec  4 12:00 ${folder}`,
      LDE: lines === 'fail' ? '1' : String(lines),
      WANT: folder,
      ...(lines === 'fail' ? { LDE_FAIL: '1' } : {}),
    }
    const r = spawnSync('/bin/sh', ['-c', `set -f; u=${UID}; ${PV}; if pv "$1"; then echo taken; else echo refused; fi`, 'sh', folder], { env, encoding: 'utf8', timeout: 20_000 })
    expect(r.stderr ?? '').toBe('')
    return (r.stdout ?? '').trim()
  }

  it('a bare mode and SELinux\'s dot are taken, and ls -lde is not read for them', () => {
    for (const mode of ['drwx------', 'drwx------.']) {
      expect(pv(mode, 'fail'), mode).toBe('taken')
      expect(ldeRead(), `${mode}: ls -lde was read`).toBe(false)
    }
  })

  // The marker is proven able to show a read: the @ branch reads ls -lde, so the file is there after it.
  it('@ reads ls -lde, so the marker the bare-mode case relies on does show a read', () => {
    expect(pv('drwx------@', 1)).toBe('taken')
    expect(ldeRead()).toBe(true)
  })

  it('@ with one line of ls -lde (no access list) is taken', () => {
    expect(pv('drwx------@', 1)).toBe('taken')
  })

  it('@ with two lines of ls -lde (an access list behind the @) is refused', () => {
    expect(pv('drwx------@', 2)).toBe('refused')
    expect(pv('drwx------@', 3)).toBe('refused')
  })

  it('@ where ls -lde prints nothing, or fails, is refused', () => {
    expect(pv('drwx------@', 0)).toBe('refused')
    expect(pv('drwx------@', 'fail')).toBe('refused')
  })

  it('+ is refused, whatever ls -lde says', () => {
    for (const mode of ['drwx------+', 'drwx------@+']) expect(pv(mode, 1), mode).toBe('refused')
  })

  it('another owner is refused, with any mode', () => {
    for (const mode of ['drwx------', 'drwx------.', 'drwx------@']) expect(pv(mode, 1, '0'), mode).toBe('refused')
  })

  it('any other mode is refused', () => {
    for (const mode of ['drwxr-x---@', 'drwx------x', 'lrwx------@', '-rwx------@', 'drwx------@@']) expect(pv(mode, 1), mode).toBe('refused')
  })

  it('the path reaches ls -lde as it was given, after set -- replaced the arguments, one with a space in it too', () => {
    expect(pv('drwx------@', 1, UID, '/Users/dev/my files/.aicc')).toBe('taken')
  })

  it('on the real ls: a new folder of the user\'s is taken, and one others may read is refused', () => {
    const real = (folder: string): string => {
      const r = spawnSync('/bin/sh', ['-c', `set -f; u=$(id -u); ${PV}; if pv "$1"; then echo taken; else echo refused; fi`, 'sh', folder], { env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 20_000 })
      return (r.stdout ?? '').trim()
    }
    const mine = fs.mkdtempSync(path.join(root, 'mine-'))
    fs.chmodSync(mine, 0o700)
    expect(real(mine)).toBe('taken')
    const open = fs.mkdtempSync(path.join(root, 'open-'))
    fs.chmodSync(open, 0o755)
    expect(real(open)).toBe('refused')
  })
})
