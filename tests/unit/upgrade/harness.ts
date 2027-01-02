/**
 * The upgrade migration's proof harness (2.1.3-beta.38): a seed's CONFIG
 * folder put where the real config-manager reads it, the machines of the
 * seeds as fake ssh answers them (one per machine case), and the real
 * machines list over them.
 *
 * A test file mocks setup-handlers' getResourcesDirectory to `resources.dir`
 * (vi.mock is hoisted, so it lives in each file) and calls `putSeed` first.
 *
 * The machine cases, by the seeds' made-up hosts (shapes.ts SEED_MACHINES):
 * - linux1, linux2, linux4: a Linux machine that answers every step.
 * - mac1: a Mac (Apple silicon) that answers every step.
 * - win1: a Windows machine; its configs name no system, so Add's question
 *   is for Linux: it gets no sh answer, and the page leaves it unanswered.
 * - win2: its config says Windows, and it is a Linux machine behind that
 *   name: the question for Windows finds Linux, nothing is sent, and the
 *   question is asked again for its own files (the other-system case).
 * - linux3: not reached (its ssh is refused).
 * - linux5: its saved password is one the app cannot use (Add refuses it).
 * - `bad host.example`: an address Add refuses before any ssh.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { RemoteMachines, type MachineStore } from '../../../src/main/remote-helper/machines'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import type { SshSignIn } from '../../../src/main/remote-helper/askpass'
import type { SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import { FakeWindowsSsh } from '../remote-helper/fake-ssh-windows'
import { result, type ExecCall, type FakeAnswer } from '../remote-helper/fake-ssh'
import { SEED_CONFIG_FILES, seedFolder, type SeedName } from '../../fixtures/upgrade/shapes'

export const SHA = 'a'.repeat(64)
const helper = (id: 'linux-x64' | 'darwin-arm64'): BundledHostHelper => ({ id, path: `${id}/aicc-helper`, file: `/x/${id}/aicc-helper`, version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` })
/** A Windows machine's files (named so its question can be asked; this harness adds no Windows machine). */
const WIN_SHA = (c: string) => c.repeat(64)
const WINDOWS: BundledHostHelper = {
  id: 'windows-x64', path: 'windows-x64/aicc-helper.exe', file: '/x/windows-x64/aicc-helper.exe', version: '0.1.0', sha256: WIN_SHA('1'), size: 3000, folder: `0.1.0-${WIN_SHA('1').slice(0, 12)}`,
  extras: [
    { path: 'windows-x64/conpty/conpty.dll', file: '/x/windows-x64/conpty/conpty.dll', sha256: WIN_SHA('2'), size: 2000 },
    { path: 'windows-x64/conpty/OpenConsole.exe', file: '/x/windows-x64/conpty/OpenConsole.exe', sha256: WIN_SHA('3'), size: 1000 },
  ],
}
export const HELPERS: BundledHostHelper[] = [helper('linux-x64'), helper('darwin-arm64'), WINDOWS]

/** The resources folder a test's config-manager reads (its CONFIG inside). */
export const resources = { dir: '' }

/** A seed's files put in a new resources folder's CONFIG, as the build that left them wrote them. */
export function putSeed(name: SeedName): { config: string; texts: Record<string, string>; machines: unknown } {
  resources.dir = mkdtempSync(join(tmpdir(), 'upgrade-seed-'))
  const config = join(resources.dir, 'CONFIG')
  mkdirSync(config, { recursive: true })
  const f = seedFolder(name)
  const texts: Record<string, string> = {}
  for (const file of SEED_CONFIG_FILES) {
    const text = f[file]
    if (text === null) continue
    writeFileSync(join(config, file), text)
    texts[file] = text
  }
  return { config, texts, machines: f['remote-machines.json'] ? JSON.parse(f['remote-machines.json']) : null }
}

export function dropSeed(): void {
  if (resources.dir) rmSync(resources.dir, { recursive: true, force: true })
  resources.dir = ''
}

const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')

/** A POSIX machine's answers. */
function posix(n: string, c: ExecCall, os: 'Linux' | 'Darwin', name: string): FakeAnswer {
  const mac = os === 'Darwin'
  const home = mac ? '/Users/dev' : '/home/dev'
  switch (c.script) {
    case 'probe': return { stdout: result(n, { os, arch: mac ? 'arm64' : 'x86_64', 'host-name': hex(name), home, user: 'dev', shell: mac ? '/bin/zsh' : '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '', 'il-path': `${home}/.local/bin:/usr/bin:/bin`, 'il-claude': `${home}/.local/bin/claude`, ...(mac ? {} : { 'logind-kill': 'no', 'logind-exclude': '', linger: 'no' }) }) }
    case 'install': return { stdout: result(n, { hash: SHA }) }
    case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
    case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` }
    case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
    case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` }
    case 'sweep': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, { 'helpers-removed': '', 'helpers-kept': '', 'sessions-removed': '', 'sessions-kept': '' })}` }
    default: return { code: 1 }
  }
}

/** The fleet: every exec answered by its machine, every exec recorded with its host. */
export function fleet(): FakeWindowsSsh & { hosts: string[] } {
  const ssh = new FakeWindowsSsh({
    answer: (c) => {
      const host = c.args[c.args.length - 2]
      const windows = ssh.windows[ssh.calls.indexOf(c)] === true
      const n = c.values[0]
      switch (host) {
        case 'linux1.example': case 'linux2.example': case 'linux4.example': case 'linux5.example':
        case 'win2.example':
          if (windows) return { stdout: 'sh: powershell.exe: not found\n', code: 127 }
          return posix(n, c, 'Linux', host.split('.')[0])
        case 'mac1.example':
          if (windows) return { stdout: 'zsh: command not found: powershell.exe\n', code: 127 }
          return posix(n, c, 'Darwin', 'mac1')
        case 'linux3.example':
          return { code: 255, stderr: 'ssh: connect to host linux3.example port 22: Connection refused\r\n' }
        default:
          // win1 (cmd.exe): no sh answer, and nothing else this harness answers.
          return { code: 255, stderr: '' }
      }
    },
  }) as FakeWindowsSsh & { hosts: string[] }
  Object.defineProperty(ssh, 'hosts', { get: () => ssh.calls.map((c) => c.args[c.args.length - 2]) })
  ssh.signIn = passwordSignIn()
  return ssh
}

/** The app's askpass, as the seeds' saved passwords read: linux5's cannot be used. */
export function passwordSignIn(): SshSignIn & { leases: SshTarget[] } {
  const leases: SshTarget[] = []
  return {
    leases,
    problem: (t?: SshTarget) => (t?.host === 'linux5.example' ? 'the saved password is not on this computer' : null),
    lease: async (t: SshTarget, _v, o) => { leases.push(t); return o?.ownPassword ? { env: { AICC_ASKPASS_TOKEN: 'test' }, end: () => null } : null },
    retry: () => {},
    asking: () => {},
  }
}

export function memoryStore(value: unknown = null): MachineStore & { value: unknown } {
  const s = { value, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}

/** The real machines list over the fleet. */
export function machinesOver(ssh: FakeWindowsSsh, store: MachineStore): RemoteMachines {
  return new RemoteMachines({
    runner: ssh,
    store,
    bundled: async () => ({ ok: true, helpers: HELPERS }),
    readFile: async () => Buffer.alloc(4096, 7),
    inUse: () => 0,
    log: () => {},
  })
}
