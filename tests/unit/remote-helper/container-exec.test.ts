/**
 * Containers under machines (2.1.3-beta.39, PR 2): the two fixed pieces a
 * container tab is made of, pinned as text.
 *
 * - The exec line (host-scripts.ts containerExecCommand): the engine's own
 *   exec of one of today's fixed scripts, by the container's id and nothing
 *   else: no name, no image, no config text. How the machine runs its engine
 *   (its user's own rights, `sudo -n`, or the saved password as the first
 *   line of the exec's input, which the machine's own shell reads and gives
 *   to `sudo -S -v`, the exec itself then running under `sudo -n` as that
 *   shell's own child, the shell staying until it ends) is one of three
 *   words.
 * - The machine-side `container` script (scripts.ts): its values, its text
 *   (no quote, no backslash, no line end), and where its one secret goes.
 *
 * The scripts' run on sh against a real engine is the remote helper e2e
 * job's (tests/live/remote-container.live.ts); these are the shapes it runs.
 */
import { describe, expect, it } from 'vitest'
import { CONTAINER_ID_RE, containerExecCommand, hostScriptCommand, SUDO_STDIN_HEAD, type ScriptContainer } from '../../../src/main/remote-helper/host-scripts'
import { ENGINE_PATH_WORDS, SCRIPT_NAMES, scriptCommand, scriptText, scriptTextProblem } from '../../../src/main/remote-helper/scripts'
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

  it('the password line is read by the machine\'s own shell and given to an auth-only sudo -S -v; the exec then runs under sudo -n, as a child of that same shell, which stays until it ends', () => {
    // The first line of standard input is taken by `read` before sudo runs; sudo -S -v gets it; the exec itself
    // is `sudo -n`, which never reads standard input for a password. A sudo with no terminal keys its ticket on
    // its parent process, so the `-v` and the `-n` must be children of one shell: a `-c` string whose LAST
    // command is `sudo -n` is run in place of the shell by dash and by bash 5.1 and later, which moves it under
    // the shell's own parent (the real-shell rows, container-exec-head-sh.test.ts, run it on each shell).
    expect(SUDO_STDIN_HEAD).toBe(`/bin/sh -c 'IFS= read -r p; { printf "%s" "$p"; echo; } | sudo -S -v -p "" || exit 1; unset p; sudo -n "$@"; exit $?' aicc `)
    const at = (s: string): number => SUDO_STDIN_HEAD.indexOf(s)
    expect(at('read -r p')).toBeGreaterThan(-1)
    expect(at('read -r p')).toBeLessThan(at('sudo -S -v'))
    expect(at('sudo -S -v')).toBeLessThan(at('sudo -n "$@"'))
    expect(SUDO_STDIN_HEAD).not.toContain('-S -k')
    // The script does not end with the sudo command: the shell's own `exit` is what ends it.
    expect(SUDO_STDIN_HEAD).not.toMatch(/sudo -n "\$@"' aicc $/)
    expect(SUDO_STDIN_HEAD).toMatch(/sudo -n "\$@"; exit \$\?' aicc $/)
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

  it('the Windows table is never asked to hold a container: a container\'s own record is a POSIX one, which carries the Windows machine in via', () => {
    expect(() => hostScriptCommand('probe', [NONCE, DID, INSTALL], { flavour: 'windows', container: BOX('plain') })).toThrow(/container's own record is a POSIX one/)
  })

  it('scriptHostOf reads the container of a record that has one, and none of a record that has none', () => {
    const m = { os: 'Linux' } as RemoteMachineRecord
    expect(scriptHostOf(m).container).toBeUndefined()
    expect(scriptHostOf({ ...m, container: BOX('n') }).container).toMatchObject({ engine: 'docker', id: ID, sudo: 'n' })
  })
})

describe('the engine\'s password line', () => {
  // A script whose text is in its command, so that the input holds only what is its own (the first contact's order: first-contact.test.ts).
  const run = async (sudo: ScriptContainer['sudo'], stdin?: Buffer): Promise<Buffer> => {
    const ssh = new FakeSsh({ answer: () => ({ code: 0 }) })
    await runScript(ssh, TARGET, 'remove', [NONCE, DID, INSTALL], { host: { flavour: 'posix', container: BOX(sudo) }, ...(stdin ? { stdin } : {}) })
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

  // 2.1.3-beta.39 (CON39 PR 4): from a Windows machine the first line is the fixed script's text (the container's shell reads and runs it),
  // on the long exec as on the short one; the bridge's own frames follow it.
  it('a long exec (the bridge) from a Windows machine is given the fixed script\'s text as its first line, with no sudo line', async () => {
    const child = new FakeChild(1)
    const written: Buffer[] = []
    child.stdin.on('data', (b: Buffer) => written.push(b))
    const runner = { sshPath: () => 'ssh', version: async () => [9, 5] as [number, number], env: () => ({}), spawn: () => child } as unknown as SshRunner
    const values = [NONCE, DID, INSTALL, `0.1.0-${'a'.repeat(12)}`, 'a'.repeat(64), 'f'.repeat(32)]
    const opened = openScriptStream(runner, TARGET, 'bridge', values, NONCE, 50, { flavour: 'posix', container: { engine: 'docker', id: ID, sudo: 'plain', via: { outerShell: 'cmd' } } })
    await opened.catch(() => undefined)
    expect(Buffer.concat(written).toString()).toBe(`${scriptText('bridge')}\n`)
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
    // It reads the line only when the policy says so, and only the first one, whole: a blank at either end of the password is part of it.
    expect(text).toContain('if [ "$P" = stdin ]; then IFS= read -r pw || pw=; fi')
    // It runs on the machine: no device folder, home or install check. (Its one `$HOME` is the engine's usual folders, appended to PATH: container-engine-folders.test.ts.)
    expect(text.replace(ENGINE_PATH_WORDS, '')).not.toContain('$HOME')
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
    expect(text).toContain('alive() { M=$1; fits "$1" || return 1; q ps -q >/dev/null 2>&1; }')
    const missFn = text.slice(text.indexOf('miss() {'), text.indexOf('; case "$C" in'))
    expect(missFn.length).toBeGreaterThan(40)
    expect(missFn).toContain('alive plain && no no-container')
    // The password is given to sudo once in a start: the way that uses it is tried once (`try stdin`), and a miss never tries it again.
    expect(missFn).not.toContain('alive stdin')
    expect(text.match(/\bau\b/g)?.length).toBe(2)
    expect(text).toContain('then au >/dev/null 2>&1 || { A=bad; return 1; }; A=ok;')
  })

  it('a miss says which it was: no engine, no container, a password the machine\'s sudo did not take or none saved, or a sudo that keeps no ticket', () => {
    const text = scriptText('container')
    expect(text).toContain('miss() { command -v "$E" >/dev/null 2>&1 || no no-engine;')
    // An engine or a sudo that is not installed is no engine; it is never said to need a sudo password.
    expect(text).toContain('[ "$P" = plain ] || command -v sudo >/dev/null 2>&1 || no no-engine;')
    // The engine's own client answers with no daemon: what sudo can run is told apart from what the daemon answers.
    expect(text).toContain('[ "$A" = bad ] && no no-sudo; qn --version >/dev/null 2>&1 || { [ "$A" = ok ] && no no-ticket; no no-sudo; }; alive n && no no-container; no no-engine; }')
    expect(scriptTextProblem(text)).toBeNull()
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

