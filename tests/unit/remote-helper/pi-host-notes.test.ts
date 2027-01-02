/**
 * The setup notes the owner's Raspberry Pi 5 (arm64) gave for a host the
 * session helper runs on (plan 2.1.3-beta.19, the Pi bullet; section 1.2's
 * notes 3, 6, 7 and 8), each checked against the app's own scripts and route:
 *
 * - note 3: no linger by default, and systemd --user units and /run/user do
 *   not outlive the user's last session: an SSH Persistent tab goes through
 *   the helper on a machine with Linger no and KillUserProcesses no, and no
 *   script asks for linger, a systemd unit or /run/user;
 * - note 6: no privilege: no script calls sudo, su, doas or pkexec, and
 *   every path a script writes is under the user's own home (or the
 *   helper's own run folder, which only Remove's rmdir names); the only
 *   system files named are the four the probe reads, as any user may, to
 *   say what the machine is (2.1.3-beta.23);
 * - note 7: only the helper's own sessions, by its own ids: no script names
 *   tmux or screen, End on a card takes only a helper session id, and a tab's
 *   session id is the helper's own (rm and 30 hex), never another program's;
 * - note 8: no TCP listener: every exec is one ssh with no forwarding flag,
 *   and no script starts a listener.
 */
import { describe, it, expect } from 'vitest'
import { SCRIPT_NAMES, ENGINE_PATH_WORDS, HOST_KEY_READS, SYSTEM_READS, scriptText, type ScriptName } from '../../../src/main/remote-helper/scripts'
import { execArgv } from '../../../src/main/remote-helper/ssh-exec'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { routeSshTab } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

// Every script the app has, from its one table: a script added there (section
// 3's `field`, which every helper tab start runs) is held to each note here.
const NAMES: ScriptName[] = SCRIPT_NAMES
const SHA = 'a'.repeat(64)
const PI: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}

describe('the Pi\'s note 3: no linger, no systemd --user, no /run/user', () => {
  it('the notes are checked against every script, the field read included', () => {
    expect(NAMES).toContain('field')
  })
  it('an SSH Persistent tab goes through the helper, kept until it is ended, on a machine with Linger no and KillUserProcesses no', () => {
    expect(routeSshTab({ platform: 'win32', ssh: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~' }, shellOnly: false, machine: PI, bundledSha256: () => SHA })).toMatchObject({ via: 'helper', kind: 'until-ended' })
  })
  for (const name of NAMES) {
    it(`${name}: asks for no linger, starts no systemd unit, and uses no /run/user`, () => {
      let t = scriptText(name)
      // 2.1.3-beta.42 (lane MACP41, stage 7, review round): the setup script asks whether the two sleep targets are masked. That is one
      // read of two units' state (`is-enabled`), which starts, stops and enables nothing; every other word of this note still holds for it.
      if (name === 'setup') t = t.split('$W systemctl is-enabled sleep.target suspend.target').join('')
      expect(t).not.toMatch(/enable-linger|systemctl|systemd-run|\/run\/user/)
    })
  }
})

describe('the Pi\'s note 6: no privilege', () => {
  for (const name of NAMES) {
    it(`${name}: calls no sudo, su, doas or pkexec`, () => {
      let t = scriptText(name)
      // 2.1.3-beta.39 (containers under machines): the container script runs the machine's own container engine for
      // a config that says the engine needs sudo, and that sudo is the engine's alone: `sudo -n`, `sudo -S -k` or the one
      // auth-only `sudo -S -v` in front of the engine's own words (never su, doas or pkexec, and no sudo anywhere else): the one
      // other word is the answer's own, `no-sudo`, and the check that sudo is installed (`command -v sudo`, which runs nothing).
      if (name === 'container') {
        const allowed = ['sudo -n "$E" "$@"', 'sudo -S -k -p "" "$E" "$@"', 'sudo -S -v -p ""', 'r sudo "$M"', 'command -v sudo >/dev/null 2>&1', 'no no-sudo']
        for (const a of allowed) { expect(t, a).toContain(a); t = t.split(a).join('') }
      }
      expect(t).not.toMatch(/\b(sudo|su|doas|pkexec)\b/)
    })
  }
  it('no script names a system folder outside the probe\'s reads of what the machine is, and the only one outside the home folder is the helper\'s own run folder, named by Remove alone (an rmdir of an empty, private folder of the user\'s)', () => {
    for (const name of NAMES) {
      let t = scriptText(name)
      // 2.1.3-beta.23: the probe reads what the machine
      // is, for its card (SYSTEM_READS, held to reading only below).
      // 2.1.3-beta.32 (plan D40): and the machine's ssh host public keys (HOST_KEY_READS, reading only).
      if (name === 'probe') for (const read of [...SYSTEM_READS, ...HOST_KEY_READS]) t = t.split(read).join('')
      // 2.1.3-beta.39 (CON39 PR 4): the container script names the container engine's usual install folders once, appended to PATH
      // (ENGINE_FOLDERS: they are looked in for the engine's own program and read nothing; container-engine-folders.test.ts pins the list).
      if (name === 'container') t = t.split(ENGINE_PATH_WORDS).join('')
      expect(t, name).not.toMatch(/\/(etc|var|opt|usr|root|srv|run)\//)
      if (name === 'remove') expect(t).toContain('rmdir -- "/tmp/aicc-$u"')
      else expect(t, name).not.toContain('/tmp')
    }
  })

  // 2.1.3-beta.23: what the machine is, for its card's
  // mark (the ticket names os-release and the device tree's model). Every one
  // of these files can be read by any user: no privilege is asked for.
  it('the probe\'s reads of what the machine is name four files anyone may read, and only read them, bounded', () => {
    const reads = SYSTEM_READS.join('\n')
    expect([...new Set(reads.match(/\/(?:etc|usr|proc)\/[\w./-]+/g))].sort()).toEqual(['/etc/os-release', '/etc/rpi-issue', '/proc/device-tree/model', '/usr/lib/os-release'])
    // No redirection but errors sent nowhere: nothing is written.
    expect(reads.replace(/2>\/dev\/null/g, '')).not.toMatch(/[<>]/)
    // Each file is opened by head with a byte bound, or only tested for.
    expect(reads.match(/head -c \d+ "?[$/][^"\s]*"?/g)).toEqual(['head -c 4096 "$f"', 'head -c 128 /proc/device-tree/model'])
    expect(reads).toContain('[ -f /etc/rpi-issue ]')
    expect(reads.match(/"\$f"/g)).toHaveLength(2)
  })
})

describe('the Pi\'s note 7: only the helper\'s own sessions, by its own ids', () => {
  for (const name of NAMES) {
    it(`${name}: names no tmux or screen session`, () => {
      expect(scriptText(name)).not.toMatch(/\btmux\b|\bscreen\b/)
    })
  }
  it('a tab\'s session id is the helper\'s own: rm and 30 hex, from the app session id, never a tmux name', () => {
    expect(remoteSessionId('tab-1')).toMatch(/^rm[0-9a-f]{30}$/)
    expect(remoteSessionId('tab-1')).not.toContain('ccc-')
  })
})

describe('the Pi\'s note 8: no TCP listener', () => {
  it('every exec is one ssh with no forwarding flag', () => {
    const args = execArgv({ host: 'pi.lan', port: 22, user: 'dev' }, { version: [9, 2] }, 'true')
    for (const flag of ['-L', '-R', '-D', '-W', '-N', '-f', '-M', '-S']) expect(args).not.toContain(flag)
    // Each forwarding option the exec gives turns one off, and every forwarding is cleared.
    expect(args).toContain('ClearAllForwardings=yes')
    expect(args.filter((a) => /^Forward/i.test(a)).every((a) => /=no$/i.test(a))).toBe(true)
    expect(args).toContain('Tunnel=no')
  })
  for (const name of NAMES) {
    it(`${name}: starts no listener (no nc, socat or a --listen mode)`, () => {
      expect(scriptText(name)).not.toMatch(/\bnc\b|\bsocat\b|--listen|\blisten\b/)
    })
  }
})
