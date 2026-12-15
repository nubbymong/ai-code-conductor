/**
 * Containers under machines (2.1.3-beta.39, PR 2): the two fixed pieces a
 * container tab is made of, pinned as text.
 *
 * - The exec line (host-scripts.ts containerExecCommand): the engine's own
 *   exec of one of today's fixed scripts, by the container's id and nothing
 *   else: no name, no image, no config text. How the machine runs its engine
 *   (its user's own rights, `sudo -n`, or the saved password as the first
 *   line of the exec's input, which the machine's own shell reads and gives
 *   to `sudo -S -v`, the exec itself then running under `sudo -n`) is one of
 *   three words.
 * - The machine-side `container` script (scripts.ts): its values, its text
 *   (no quote, no backslash, no line end), and where its one secret goes.
 *
 * The scripts' run on sh against a real engine is the remote helper e2e
 * job's (tests/live/remote-container.live.ts); these are the shapes it runs.
 */
import { describe, expect, it } from 'vitest'
import { CONTAINER_ID_RE, containerExecCommand, hostScriptCommand, SUDO_STDIN_HEAD, type ScriptContainer } from '../../../src/main/remote-helper/host-scripts'
import { SCRIPT_NAMES, scriptCommand, scriptText, scriptTextProblem } from '../../../src/main/remote-helper/scripts'
import { openScriptStream, runScript, type SshRunner } from '../../../src/main/remote-helper/ssh-exec'
import { scriptHostOf } from '../../../src/main/remote-helper/kept'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { FakeChild, FakeSsh } from './fake-ssh'

const ID = 'ab'.repeat(32)
const NONCE = 'a'.repeat(32)
const DID = 'b'.repeat(32)
const INSTALL = 'c'.repeat(32)
const SECRET = 'correct horse battery'
const TARGET = { host: 'linux-box.lan', port: 22, user: 'dev' }
const BOX = (sudo: ScriptContainer['sudo'], engine: ScriptContainer['engine'] = 'docker'): ScriptContainer => ({ engine, id: ID, sudo, ...(sudo === 'stdin' ? { sudoLine: () => Buffer.from(`${SECRET}\n`) } : {}) })

describe('the exec line of a container tab', () => {
  it('is the engine\'s exec of the fixed script, by the container\'s id', () => {
    const inner = scriptCommand('probe', [NONCE, DID, INSTALL])
    expect(containerExecCommand(BOX('plain'), inner)).toBe(`docker exec -i ${ID} ${inner}`)
    expect(containerExecCommand(BOX('plain', 'podman'), inner)).toBe(`podman exec -i ${ID} ${inner}`)
  })

  it('the three ways the machine runs its engine are three fixed prefixes', () => {
    const inner = scriptCommand('probe', [NONCE, DID, INSTALL])
    expect(containerExecCommand(BOX('n'), inner)).toBe(`sudo -n docker exec -i ${ID} ${inner}`)
    expect(containerExecCommand(BOX('stdin'), inner)).toBe(`${SUDO_STDIN_HEAD}docker exec -i ${ID} ${inner}`)
  })

  it('the password line is read by the machine\'s own shell, whatever sudo does: the exec runs under sudo -n after an auth-only sudo -S -v, so a sudo that asks nothing never passes the line on into the container', () => {
    // The first line of standard input is taken by `read` before sudo runs; sudo -S -v reads it only if it asks
    // (a rule that asks nothing leaves it unread, and it is gone from the stream all the same); the exec itself
    // is `sudo -n`, which never reads standard input for a password.
    expect(SUDO_STDIN_HEAD).toBe(`/bin/sh -c 'IFS= read -r p; { printf "%s" "$p"; echo; } | sudo -S -v -p "" || exit 1; unset p; sudo -n "$@"' aicc `)
    const at = (s: string): number => SUDO_STDIN_HEAD.indexOf(s)
    expect(at('read -r p')).toBeGreaterThan(-1)
    expect(at('read -r p')).toBeLessThan(at('sudo -S -v'))
    expect(at('sudo -S -v')).toBeLessThan(at('sudo -n "$@"'))
    expect(SUDO_STDIN_HEAD).not.toContain('-S -k')
    // No backslash, and no variable the exec sees: the line's variable is gone before the engine runs.
    expect(SUDO_STDIN_HEAD).not.toContain('\\')
    expect(SUDO_STDIN_HEAD).toContain('unset p;')
  })

  it('a container the words do not take is refused: not an id, not an engine, not a sudo word', () => {
    const inner = scriptCommand('probe', [NONCE, DID, INSTALL])
    for (const id of ['maps-dev', ID.toUpperCase(), ID.slice(1), `${ID}0`, `${ID.slice(0, 63)};`, '', 'x'.repeat(64)]) {
      expect(() => containerExecCommand({ engine: 'docker', id, sudo: 'plain' }, inner), id).toThrow(/not one the session helper takes/)
    }
    expect(() => containerExecCommand({ engine: 'kubectl' as never, id: ID, sudo: 'plain' }, inner)).toThrow(/not one the session helper takes/)
    expect(() => containerExecCommand({ engine: 'docker', id: ID, sudo: 'always' as never }, inner)).toThrow(/not one the session helper takes/)
    expect(CONTAINER_ID_RE.test(ID)).toBe(true)
  })

  it('hostScriptCommand wraps a posix machine\'s script, and holds no name, image or password', () => {
    const { command } = hostScriptCommand('probe', [NONCE, DID, INSTALL], { flavour: 'posix', container: BOX('stdin') })
    expect(command).toBe(`${SUDO_STDIN_HEAD}docker exec -i ${ID} ${scriptCommand('probe', [NONCE, DID, INSTALL])}`)
    expect(command).not.toContain(SECRET)
    expect(hostScriptCommand('probe', [NONCE, DID, INSTALL], { flavour: 'posix' }).command).toBe(scriptCommand('probe', [NONCE, DID, INSTALL]))
  })

  it('a Windows machine is never asked to enter a container in this build', () => {
    expect(() => hostScriptCommand('probe', [NONCE, DID, INSTALL], { flavour: 'windows', container: BOX('plain') })).toThrow(/POSIX machine/)
  })

  it('scriptHostOf reads the container of a record that has one, and none of a record that has none', () => {
    const m = { os: 'Linux' } as RemoteMachineRecord
    expect(scriptHostOf(m).container).toBeUndefined()
    expect(scriptHostOf({ ...m, container: BOX('n') }).container).toMatchObject({ engine: 'docker', id: ID, sudo: 'n' })
  })
})

describe('the engine\'s password line', () => {
  const run = async (sudo: ScriptContainer['sudo'], stdin?: Buffer): Promise<Buffer> => {
    const ssh = new FakeSsh({ answer: () => ({ code: 0 }) })
    await runScript(ssh, TARGET, 'probe', [NONCE, DID, INSTALL], { host: { flavour: 'posix', container: BOX(sudo) }, ...(stdin ? { stdin } : {}) })
    return ssh.calls[0].stdin
  }

  it('under sudo -S the password is the first line of an exec\'s input, before the script\'s own input', async () => {
    expect((await run('stdin')).toString()).toBe(`${SECRET}\n`)
    expect((await run('stdin', Buffer.from('BYTES'))).toString()).toBe(`${SECRET}\nBYTES`)
  })

  it('under any other way no line is added: the input is the script\'s own', async () => {
    for (const sudo of ['plain', 'n'] as const) {
      expect((await run(sudo)).length, sudo).toBe(0)
      expect((await run(sudo, Buffer.from('BYTES'))).toString(), sudo).toBe('BYTES')
    }
  })

  it('a long exec (the bridge) is given the line first, before anything the app writes to it', async () => {
    const child = new FakeChild(1)
    const written: Buffer[] = []
    child.stdin.on('data', (b: Buffer) => written.push(b))
    const runner = { sshPath: () => 'ssh', version: async () => [9, 5] as [number, number], env: () => ({}), spawn: () => child } as unknown as SshRunner
    const opened = openScriptStream(runner, TARGET, 'bridge', [NONCE, DID, INSTALL, `0.1.0-${'a'.repeat(12)}`, 'a'.repeat(64), 'f'.repeat(32)], NONCE, 50, { flavour: 'posix', container: BOX('stdin') })
    // Never answered: the open times out, as a bridge with no holder does; the line was written at spawn.
    await opened.catch(() => undefined)
    expect(Buffer.concat(written).toString()).toBe(`${SECRET}\n`)
  })
})

describe('the machine-side `container` script', () => {
  const GOOD = [NONCE, DID, INSTALL, 'inspect', 'docker', 'plain', 'maps-dev']

  it('is one of the fixed scripts, with four values of its own, each a fixed word or the name rule', () => {
    expect(SCRIPT_NAMES).toContain('container')
    expect(scriptCommand('container', GOOD)).toBe(`/bin/sh -c '${scriptText('container')}' aicc ${GOOD.join(' ')}`)
    for (const [op, engine, policy] of [['start', 'podman', 'n'], ['inspect', 'docker', 'stdin']]) {
      expect(() => scriptCommand('container', [NONCE, DID, INSTALL, op, engine, policy, 'a.b_c-1'])).not.toThrow()
    }
  })

  it('refuses an operation, an engine, a policy or a name outside its patterns', () => {
    const with_ = (i: number, v: string): string[] => GOOD.map((x, k) => (k === i ? v : x))
    for (const bad of ['stop', 'rm', 'inspect;', '', 'Inspect']) expect(() => scriptCommand('container', with_(3, bad)), bad).toThrow(/operation/)
    for (const bad of ['kubectl', 'docker;', 'Docker', 'sudo', '']) expect(() => scriptCommand('container', with_(4, bad)), bad).toThrow(/engine/)
    for (const bad of ['always', 'sudo', 'plain;', 'N', '']) expect(() => scriptCommand('container', with_(5, bad)), bad).toThrow(/sudo policy/)
    for (const bad of ['', '-x', '.x', 'a b', 'a;b', 'a$b', 'a`b', "a'b", 'a"b', 'a/b', 'a'.repeat(256), 'a\nb', '-']) expect(() => scriptCommand('container', with_(6, bad)), JSON.stringify(bad)).toThrow(/container name/)
  })

  it('holds no single quote, backslash or line end, and never prints the password or puts it in a command', () => {
    const text = scriptText('container')
    expect(scriptTextProblem(text)).toBeNull()
    // The two uses of the password: a printf into sudo's standard input, for one engine call (-S -k) and for the one
    // auth-only step the sudo policy's own check takes (-S -v), both never anywhere else.
    expect(text.match(/\$pw/g)?.length).toBe(2)
    expect(text).toContain('{ printf "%s" "$pw"; echo; } | sudo -S -k -p ""')
    expect(text).toContain('{ printf "%s" "$pw"; echo; } | sudo -S -v -p ""')
    expect(text).not.toMatch(/echo "?\$pw|set -x|set -v|printf[^;]*\$pw[^;]*>&2/)
    // It reads the line only when the policy says so, and only the first one.
    expect(text).toContain('if [ "$P" = stdin ]; then read -r pw || pw=; fi')
    // It runs on the machine: no device folder, home or install check.
    expect(text).not.toContain('$HOME')
    expect(text).not.toContain('CHECKS')
  })

  it('tries the engine by its user\'s own rights first, then sudo -n, then the password: in that order, each tried on THIS container', () => {
    const text = scriptText('container')
    expect(text).toContain('try plain || { [ "$P" != plain ] && try n; } || { [ "$P" = stdin ] && try stdin; } || miss')
    // A way is chosen by the container being there under it, not by the engine answering `ps` (podman keeps a store for each user).
    const tryFn = /try\(\) \{[^}]*\}[^}]*\}/.exec(text)?.[0] ?? ''
    expect(tryFn).toContain('inspect --type container')
    expect(tryFn).not.toContain('ps -q')
    // Only a miss under every way asks the engine itself (ps) whether it was the container or the engine that was not there.
    expect(text).toContain('miss() { alive plain || { [ "$P" != plain ] && alive n; } || { [ "$P" = stdin ] && alive stdin; } || no no-engine; no no-container; }')
    expect(text).toContain('alive() { M=$1; fits "$1" || return 1; q ps -q >/dev/null 2>&1; }')
  })

  it('podman keeps a store for the user and another for root: with sudo on the entry the user\'s own store is never tried', () => {
    const text = scriptText('container')
    expect(text).toContain('fits() { [ "$E" != podman ] || [ "$P" = plain ] || [ "$1" != plain ]; }')
    expect(text).toContain('try() { M=$1; fits "$1" || return 1;')
  })

  it('every read after the container is found is by its id, never again by its name (a container made again under the name between two reads gives facts of two containers)', () => {
    const text = scriptText('container')
    expect(text).toContain('f=$(q inspect --type container --format "{{.Id}}" "$C" 2>/dev/null) || no no-container')
    expect(text).toContain('q start "$id"')
    expect(text).toContain('st=$(q inspect --type container --format "{{.State.Status}}" "$id"')
    expect(text).toContain('pl=$(q inspect --type container --format "{{.Platform}}" "$id"')
    // The name is read in exactly four places: its own check, the two inspects of the `try` that finds the way (the password's way, and the others), and the first inspect (name to id).
    expect((text.match(/"\$C"/g) ?? []).length).toBe(4)
  })
})

