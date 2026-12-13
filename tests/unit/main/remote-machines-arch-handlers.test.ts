// The Machines page's remote doors with two Linux helpers (2.1.3-beta.19,
// section 1.3; aicc_planning#438): the routing's hash and the cards each read
// the manifest entry of the machine's own architecture, from the real files a
// dev run reads (a temporary folder as the app's folder), with the writer's own
// manifest. An aarch64 machine holding the arm64 entry's hash reads this
// build's helper and its tabs are compared with that entry; one holding the
// x86-64 entry's reads another helper. The state lists both files.
//
// PURE: ipcMain is the shared mock; the records file is in memory and ssh is
// a fake one. The helper files and the manifest are real, in a temp folder.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { app, ipcMain } from 'electron'
import { createHash } from 'crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { IPC } from '../../../src/shared/ipc-channels'
import { REMOTE_OTHER_HELPER, type RemoteMachinesState } from '../../../src/shared/remote-machines'
import { hostHelperManifest } from '../../../scripts/write-helper-manifest.mjs'
import { DARWIN_X64_HELPER_SOURCE, LINUX_ARM64_HELPER_SOURCE, LINUX_HELPER_SOURCE, MANIFEST_SOURCE } from '../../../scripts/verify-bundled-helper.mjs'
import { buildElf } from '../scripts/elf-image'
import { MACHO_CPU_X86_64, buildMacho } from '../scripts/macho-image'
import { CHANGED_HOST_HELPER, NO_HOST_HELPER, type HostPair } from '../../../src/main/remote-helper/manifest'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { HELPER_ONLY_STEP, ROUTE_WHY, routeSshTab } from '../../../src/main/remote-helper/route'
import { FakeSsh } from '../remote-helper/fake-ssh'

const h = vi.hoisted(() => ({
  configs: [] as unknown[],
  stored: null as unknown,
  ssh: null as unknown,
  setDeps: (() => {}) as (d: unknown) => void,
}))

vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (name: string) => (name === 'settings' ? { remoteSessionsThroughHelper: true } : name === 'configs' ? h.configs : null),
}))
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()),
  setRemoteHelperDeps: (d: unknown) => h.setDeps(d),
}))
vi.mock('../../../src/main/remote-helper/machines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/machines')>()),
  fileStore: () => ({ read: () => h.stored, write: (v: unknown) => { h.stored = JSON.parse(JSON.stringify(v)) } }),
}))
vi.mock('../../../src/main/remote-helper/ssh-exec', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/ssh-exec')>()),
  nodeSshRunner: () => h.ssh,
}))

const { registerRemoteMachinesHandlers } = await import('../../../src/main/ipc/remote-machines-handlers')

type Handler = (event: unknown, ...args: unknown[]) => Promise<any>
const handlers = new Map<string, Handler>()
const frame = { id: 'main-frame' }
const webContents = { mainFrame: frame }
const win = { isDestroyed: () => false, webContents } as any
const appEvent = { sender: webContents, senderFrame: frame }
const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(appEvent, ...args)

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const X64 = buildElf({ body: [1, 2, 3, 4] })
const ARM = buildElf({ machine: 183, body: [5, 6, 7, 8] })
const VERSION = '0.1.0'
const CARGO = `[package]\nname = "aicc-helper"\nversion = "${VERSION}"\n`

const record = (did: string, arch: string, sha256: string) => ({
  did, host: `${did.slice(0, 4)}.lan`, port: 22, user: 'dev', label: arch, addedAt: 1, os: 'Linux', arch,
  home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null,
  helper: { version: VERSION, sha256, folder: `${VERSION}-${sha256.slice(0, 12)}` }, check: { at: 1, ok: true },
})
const ARM_DID = 'a'.repeat(32)
const X64_DID = 'b'.repeat(32)

let root = ''
let deps: Array<Record<string, any>> = []

function put(file: string, bytes: Buffer | string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}

beforeEach(() => {
  handlers.clear()
  vi.mocked(ipcMain.handle).mockReset()
  vi.mocked(ipcMain.handle).mockImplementation(((channel: string, fn: Handler) => { handlers.set(channel, fn) }) as any)
  root = mkdtempSync(join(tmpdir(), 'aicc-remote-arch-'))
  // A dev run reads the helpers and the manifest under the app's folder.
  vi.mocked(app.getAppPath).mockReturnValue(root)
  put(join(root, ...LINUX_HELPER_SOURCE.split('/')), X64)
  put(join(root, ...LINUX_ARM64_HELPER_SOURCE.split('/')), ARM)
  // The two Linux files only: the writer lists what is there (--only-present).
  const made = hostHelperManifest({ [LINUX_HELPER_SOURCE]: X64, [LINUX_ARM64_HELPER_SOURCE]: ARM }, CARGO, { onlyPresent: true })
  expect(made.problems).toEqual([])
  put(join(root, ...MANIFEST_SOURCE.split('/')), made.text!)
  h.configs = []
  h.stored = { v: 1, installId: 'f'.repeat(32), machines: [record(ARM_DID, 'aarch64', sha(ARM)), record(X64_DID, 'x86_64', sha(X64))] }
  h.ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  deps = []
  h.setDeps = (d) => { deps.push(d as Record<string, any>) }
})
afterEach(() => {
  vi.restoreAllMocks()
  if (root) rmSync(root, { recursive: true, force: true })
  root = ''
})

describe('two Linux helpers: each machine is compared with its own architecture\'s entry', () => {
  it('the routing\'s hash: aarch64 reads the arm64 entry, x86_64 the x86-64 one, any other none', () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    expect(deps).toHaveLength(1)
    const bundledSha256 = deps[0].bundledSha256 as (host: HostPair) => string | null
    expect(bundledSha256({ os: 'Linux', arch: 'aarch64' })).toBe(sha(ARM))
    expect(bundledSha256({ os: 'Linux', arch: 'x86_64' })).toBe(sha(X64))
    for (const arch of ['armv7l', 'arm64', 'linux-arm64/aicc-helper', '']) expect(bundledSha256({ os: 'Linux', arch }), arch).toBeNull()
  })

  it('the cards: an aarch64 machine holding the arm64 entry\'s hash reads this build\'s helper; holding the x86-64 entry\'s it reads another', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(s.machines.map((m) => [m.did, m.checked, m.arch])).toEqual([[ARM_DID, true, 'arm64'], [X64_DID, true, 'x86-64']])
    expect(s.bundled).toEqual({ ok: true, version: VERSION, files: [{ id: 'linux-x64', name: 'Linux x86-64', size: X64.length, sha12: sha(X64).slice(0, 12) }, { id: 'linux-arm64', name: 'Linux arm64', size: ARM.length, sha12: sha(ARM).slice(0, 12) }] })
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [record(ARM_DID, 'aarch64', sha(X64)), record(X64_DID, 'x86_64', sha(ARM))] }
    const t = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    for (const m of t.machines) expect(m, m.did).toMatchObject({ checked: false, lastCheck: { ok: false, detail: REMOTE_OTHER_HELPER } })
  })
})

// 2.1.3-beta.29 (plan section 5.2): an Intel Mac answers x86_64, as Linux
// x86-64 does. A row is both of the host's answers, so a Mac Intel record is
// compared with the darwin-x64 entry and never the linux-x64 one, by its card
// and by its tabs' routing alike; a build with no darwin-x64 file has no
// helper for it. The record is made by hand here (Add takes such a machine
// from plan step L4.1: machines-arch.test.ts).
describe('a Mac Intel record is compared with its own row\'s entry, never the Linux x86-64 one', () => {
  const MAC = buildMacho({ cpu: MACHO_CPU_X86_64, body: [9, 10, 11, 12] })
  const MAC_DID = 'c'.repeat(32)
  const mac = (sha256: string) => ({ ...record(MAC_DID, 'x86_64', sha256), os: 'Darwin', label: 'mac' })
  const tab = { host: 'cccc.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }
  const route = (machine: RemoteMachineRecord, bundledSha256: (host: HostPair) => string | null) =>
    routeSshTab({ platform: 'win32', switchOn: true, ssh: tab, shellOnly: false, machine, bundledSha256 })
  const machinesOf = (holding: string) => {
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [mac(holding)] }
    return deps[0].machines.list() as RemoteMachineRecord[]
  }
  // This build carries the Mac Intel file too: its three files, and a manifest naming them.
  const carryMac = () => {
    put(join(root, ...DARWIN_X64_HELPER_SOURCE.split('/')), MAC)
    const made = hostHelperManifest({ [LINUX_HELPER_SOURCE]: X64, [LINUX_ARM64_HELPER_SOURCE]: ARM, [DARWIN_X64_HELPER_SOURCE]: MAC }, CARGO, { onlyPresent: true })
    expect(made.problems).toEqual([])
    put(join(root, ...MANIFEST_SOURCE.split('/')), made.text!)
  }

  it('the card: holding the Mac Intel entry\'s hash it reads this build\'s helper; holding the Linux x86-64 entry\'s it reads another', async () => {
    carryMac()
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [mac(sha(MAC))] }
    registerRemoteMachinesHandlers(() => win, 'win32')
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(s.machines.map((m) => [m.did, m.checked])).toEqual([[MAC_DID, true]])
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [mac(sha(X64))] }
    const t = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(t.machines).toHaveLength(1)
    expect(t.machines[0]).toMatchObject({ did: MAC_DID, checked: false, lastCheck: { ok: false, detail: REMOTE_OTHER_HELPER } })
  })

  it('the state names the Mac Intel file by its row', async () => {
    carryMac()
    registerRemoteMachinesHandlers(() => win, 'win32')
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(s.bundled.ok && s.bundled.files.map((f) => [f.id, f.name, f.sha12])).toEqual([
      ['linux-x64', 'Linux x86-64', sha(X64).slice(0, 12)],
      ['linux-arm64', 'Linux arm64', sha(ARM).slice(0, 12)],
      ['darwin-x64', 'Mac, Intel', sha(MAC).slice(0, 12)],
    ])
  })

  it('the routing\'s hash is the Mac Intel entry\'s, never the Linux x86-64 one, and its tab routes by the same rule as its card', () => {
    carryMac()
    registerRemoteMachinesHandlers(() => win, 'win32')
    const bundledSha256 = deps[0].bundledSha256 as (host: HostPair) => string | null
    expect(bundledSha256({ os: 'Darwin', arch: 'x86_64' })).toBe(sha(MAC))
    expect(bundledSha256({ os: 'Darwin', arch: 'x86_64' })).not.toBe(sha(X64))
    expect(bundledSha256({ os: 'Linux', arch: 'x86_64' })).toBe(sha(X64))
    const [own] = machinesOf(sha(MAC))
    expect(route(own, bundledSha256)).toEqual({ via: 'helper', machine: own, kind: 'away' })
    const [linux] = machinesOf(sha(X64))
    // 2.1.3-beta.32 (lane L15; planning #566): another helper there is updated by the tab's start, not the usual path.
    expect(route(linux, bundledSha256)).toEqual({ via: 'helper', machine: linux, kind: 'away', otherHelper: true })
  })

  it('a build with no Mac Intel file routes it as no helper, never as another helper or through the Linux x86-64 one', () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    const bundledSha256 = deps[0].bundledSha256 as (host: HostPair) => string | null
    expect(bundledSha256({ os: 'Darwin', arch: 'x86_64' })).toBeNull()
    for (const holding of [sha(MAC), sha(X64)]) {
      const [m] = machinesOf(holding)
      // 2.1.3-beta.38 (the remote cutover): the usual path until then; nothing starts now.
      expect(route(m, bundledSha256), holding.slice(0, 12)).toEqual({ via: 'nothing', why: ROUTE_WHY.noHelper, step: HELPER_ONLY_STEP.noHelper })
    }
  })
})

// 2.1.3-beta.29 (plan section 5.2): manifest.ts says a build with no usable
// helper, or a changed one, without the word Linux. Until plan step L4.1 Add's
// question and the Machines state said them in the Linux words this build had
// always used; from L4.1, which lets Macs in, they say manifest.ts's sentences
// as they are. Through the real wiring (readBuildHelpers), from the files a
// dev run reads.
describe('a build with no usable helper says so without naming a system, in the state and in Add\'s question', () => {
  const NO = NO_HOST_HELPER
  const CHANGED = CHANGED_HOST_HELPER
  const NEW_CONFIG = { id: 'cfg-new', label: 'New', sessionType: 'ssh', sshConfig: { host: 'new.lan', port: 22, username: 'dev' } }

  const readBoth = async () => {
    h.configs = [NEW_CONFIG]
    registerRemoteMachinesHandlers(() => win, 'win32')
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    const q = await call(IPC.MACHINES_REMOTE_PREPARE, 'cfg-new')
    return { bundled: s.bundled, bundledCode: s.bundledCode, prepare: q }
  }

  it('a build with no manifest', async () => {
    rmSync(join(root, ...MANIFEST_SOURCE.split('/')))
    // 2.1.3-beta.32 (plan D57): its code beside it, in the state and in the question.
    expect(await readBoth()).toEqual({ bundled: { ok: false, why: NO }, bundledCode: 'no-host-helper', prepare: { ok: false, message: NO, messageCode: 'no-host-helper' } })
  })

  it('a build whose helper is not the one its manifest names', async () => {
    put(join(root, ...LINUX_HELPER_SOURCE.split('/')), buildElf({ body: [9, 9, 9, 9] }))
    expect(await readBoth()).toEqual({ bundled: { ok: false, why: CHANGED }, bundledCode: 'changed-host-helper', prepare: { ok: false, message: CHANGED, messageCode: 'changed-host-helper' } })
  })
})
