/**
 * 2.1.3-beta.32 lane L5 (plan D34, D55; planning #535): the tools reading.
 * The mode's line read strictly; This computer's read within its bounds, from
 * memory for 60 s, one at a time, with no helper manager; a remote Check's
 * one more step, which never fails the Check. Against a fake ssh and a fake
 * run: nothing is started on this computer and nothing leaves it.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ipcMain } from 'electron'
import { IPC } from '../../../src/shared/ipc-channels'
import { MACHINE_TOOLS_LINE_MAX, MACHINE_TOOL_COUNT_MAX } from '../../../src/shared/machine-tools'
import { THIS_COMPUTER_TOOLS_FRESH_MS, type MachinesSource } from '../../../src/shared/machines'
import { REMOTE_TOOLS_TIMEOUT_MS, TOOLS_MODE_TIMEOUT_MS, ThisComputerTools, readStoredTools, readToolsLine, toolsSystemOf, type ToolsRun } from '../../../src/main/machine-tools'
import { RemoteMachines, helperHasTools, type MachineStore } from '../../../src/main/remote-helper/machines'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { windowsScriptSpec } from '../../../src/main/remote-helper/scripts-windows'
import { registerMachinesHandlers } from '../../../src/main/ipc/machines-handlers'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

const LINUX_LINE = JSON.stringify({ v: 1, tools: [{ tool: 'podman', installed: true, running: false, counted: false }, { tool: 'docker', installed: true, running: true, counted: true, count: 3, running_count: 1 }] })

describe('the tools line, read strictly', () => {
  it('a Linux line: its tools in the system\'s order, counts only where counted', () => {
    expect(readToolsLine(`${LINUX_LINE}\n`, 'linux', 5)).toEqual({
      at: 5,
      tools: [
        { tool: 'docker', installed: true, running: true, counted: true, count: 3, runningCount: 1 },
        { tool: 'podman', installed: true, running: false, counted: false },
      ],
    })
    // Not counted: no count is kept, whatever the line says.
    const nc = JSON.stringify({ v: 1, tools: [{ tool: 'docker', installed: true, running: false, counted: false, count: 4 }] })
    expect(readToolsLine(nc, 'linux', 1)?.tools[0]).toEqual({ tool: 'docker', installed: true, running: false, counted: false })
    expect(readToolsLine(JSON.stringify({ v: 1, tools: [] }), 'macos', 1)).toEqual({ at: 1, tools: [] })
  })

  const bad: Array<[string, unknown]> = [
    ['another version', { v: 2, tools: [] }],
    ['a field not known', { v: 1, tools: [], extra: 1 }],
    ['a tool of another system', { v: 1, tools: [{ tool: 'hyper-v', installed: true, running: true, counted: false }] }],
    ['a tool not known', { v: 1, tools: [{ tool: 'vmware', installed: true, running: true, counted: false }] }],
    ['a tool twice', { v: 1, tools: [{ tool: 'docker', installed: true, running: true, counted: false }, { tool: 'docker', installed: true, running: true, counted: false }] }],
    ['an entry field not known', { v: 1, tools: [{ tool: 'docker', installed: true, running: true, counted: false, path: '/x' }] }],
    ['a word for a boolean', { v: 1, tools: [{ tool: 'docker', installed: 'yes', running: true, counted: false }] }],
    ['a count over the bound', { v: 1, tools: [{ tool: 'docker', installed: true, running: true, counted: true, count: MACHINE_TOOL_COUNT_MAX + 1 }] }],
    ['a count below zero', { v: 1, tools: [{ tool: 'docker', installed: true, running: true, counted: true, count: -1 }] }],
    ['a count that is not whole', { v: 1, tools: [{ tool: 'docker', installed: true, running: true, counted: true, count: 1.5 }] }],
    ['more running than there are', { v: 1, tools: [{ tool: 'docker', installed: true, running: true, counted: true, count: 1, running_count: 2 }] }],
    ['tools that are not a list', { v: 1, tools: {} }],
  ]
  for (const [what, line] of bad) {
    it(`gives no reading for ${what}`, () => {
      expect(readToolsLine(JSON.stringify(line), 'linux', 1)).toBeNull()
    })
  }

  it('gives no reading for a line that is not JSON, is empty, or is over its bound', () => {
    expect(readToolsLine('usage: aicc-helper <version | ...>', 'linux', 1)).toBeNull()
    expect(readToolsLine('', 'linux', 1)).toBeNull()
    expect(readToolsLine(`${LINUX_LINE}${' '.repeat(MACHINE_TOOLS_LINE_MAX)}x`, 'linux', 1)).toBeNull()
  })

  it('the system of a machine or of this computer; a reading kept in a record reads back strictly', () => {
    expect([toolsSystemOf('Windows'), toolsSystemOf('win32'), toolsSystemOf('Linux'), toolsSystemOf('darwin'), toolsSystemOf('FreeBSD')]).toEqual(['windows', 'windows', 'linux', 'macos', null])
    const r = readToolsLine(LINUX_LINE, 'linux', 9)!
    expect(readStoredTools(JSON.parse(JSON.stringify(r)), 'linux')).toEqual(r)
    expect(readStoredTools(r, 'windows')).toBeNull()
    expect(readStoredTools({ at: 'x', tools: [] }, 'linux')).toBeNull()
    expect(readStoredTools(undefined, 'linux')).toBeNull()
  })
})

describe('This computer\'s tools reading (D55)', () => {
  function reader(o: { exists?: boolean; run?: () => Promise<ToolsRun> } = {}) {
    let t = 1_000
    const run = vi.fn(o.run ?? (async (): Promise<ToolsRun> => ({ code: 0, stdout: `${JSON.stringify({ v: 1, tools: [{ tool: 'wsl', installed: true, running: true, counted: true, count: 2, running_count: 1 }] })}\n`, timedOut: false })))
    const r = new ThisComputerTools({ helperPath: () => 'C:/app/helper/aicc-helper.exe', platform: 'win32', exists: () => o.exists ?? true, run, now: () => t })
    return { r, run, tick: (ms: number) => { t += ms } }
  }

  it('runs the bundled helper\'s file with `tools` alone, within the mode\'s outer bound and a margin', async () => {
    const { r, run } = reader()
    expect(await r.read()).toEqual({ ok: true, reading: { at: 1_000, tools: [{ tool: 'wsl', installed: true, running: true, counted: true, count: 2, runningCount: 1 }] } })
    expect(run).toHaveBeenCalledWith('C:/app/helper/aicc-helper.exe', ['tools'], TOOLS_MODE_TIMEOUT_MS)
    // The mode's own bound is about 8.3 s.
    expect(TOOLS_MODE_TIMEOUT_MS).toBeGreaterThanOrEqual(10_000)
    expect(REMOTE_TOOLS_TIMEOUT_MS).toBeGreaterThan(TOOLS_MODE_TIMEOUT_MS)
  })

  it('a file that is missing, a mode that fails, runs out of time or prints no line it takes: Not read, and nothing else', async () => {
    const missing = reader({ exists: false })
    expect(await missing.r.read()).toEqual({ ok: false, code: 'tools-not-read' })
    expect(missing.run).not.toHaveBeenCalled()
    for (const out of [{ code: 2, stdout: '', timedOut: false }, { code: null, stdout: '', timedOut: true }, { code: 0, stdout: 'nothing', timedOut: false }, { code: 0, stdout: JSON.stringify({ v: 1, tools: [{ tool: 'docker', installed: true, running: true, counted: false }] }), timedOut: false }]) {
      expect(await reader({ run: async () => out }).r.read(), JSON.stringify(out)).toEqual({ ok: false, code: 'tools-not-read' })
    }
    expect(await reader({ run: async () => { throw new Error('spawn failed') } }).r.read()).toEqual({ ok: false, code: 'tools-not-read' })
  })

  it('from memory for 60 s, a refresh reads again, and one run at a time', async () => {
    const { r, run, tick } = reader()
    await r.read()
    tick(THIS_COMPUTER_TOOLS_FRESH_MS - 1)
    await r.read()
    expect(run).toHaveBeenCalledTimes(1)
    await r.read(true)
    expect(run).toHaveBeenCalledTimes(2)
    tick(THIS_COMPUTER_TOOLS_FRESH_MS)
    await r.read()
    expect(run).toHaveBeenCalledTimes(3)
    let release: (v: ToolsRun) => void = () => {}
    run.mockImplementationOnce(() => new Promise<ToolsRun>((res) => { release = res }))
    const a = r.read(true)
    const b = r.read(true)
    const c = r.read()
    release({ code: 0, stdout: JSON.stringify({ v: 1, tools: [] }), timedOut: false })
    expect(await a).toEqual(await b)
    expect(await c).toEqual(await a)
    expect(run).toHaveBeenCalledTimes(4)
  })

  it('takes no helper manager: it is built from the file\'s path alone', () => {
    // Its only inputs are the file, the platform and how to run it: nothing can install, check or fail the helper.
    const r = new ThisComputerTools({ helperPath: () => '/x', platform: 'linux', exists: () => false })
    expect(Object.keys(r)).not.toContain('manager')
  })
})

describe('the doors: the tools call is its own, and the status, End, Re-attach and the self-test never wait for it', () => {
  type Handler = (event: unknown, ...args: unknown[]) => Promise<any>
  const handlers = new Map<string, Handler>()
  const frame = { id: 'main-frame' }
  const webContents = { mainFrame: frame }
  const win = { isDestroyed: () => false, webContents } as any
  const appEvent = { sender: webContents, senderFrame: frame }
  beforeEach(() => {
    handlers.clear()
    vi.mocked(ipcMain.handle).mockReset()
    vi.mocked(ipcMain.handle).mockImplementation(((channel: string, fn: Handler) => { handlers.set(channel, fn) }) as any)
  })

  it('a tools read that hangs holds up no other door; asked by anything else, it is refused and runs nothing', async () => {
    let calls = 0
    const hanging = { read: () => { calls++; return new Promise<never>(() => {}) } } as unknown as ThisComputerTools
    const source: MachinesSource = {
      status: async () => ({ id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.2.0' }, sessions: [] }),
      runSelfTest: async () => ({ ok: true, at: 1, detail: 'fine' }),
      endSession: async () => ({ ok: true }),
      reattach: async () => ({ ok: true }),
    }
    registerMachinesHandlers(() => source, () => win, () => hanging)
    void handlers.get(IPC.MACHINES_TOOLS)!(appEvent, true)
    expect(calls).toBe(1)
    expect((await handlers.get(IPC.MACHINES_STATUS)!(appEvent)).helper.state).toBe('ready')
    expect((await handlers.get(IPC.MACHINES_SELF_TEST)!(appEvent)).ok).toBe(true)
    expect((await handlers.get(IPC.MACHINES_END_SESSION)!(appEvent, 'held-0001')).ok).toBe(true)
    expect((await handlers.get(IPC.MACHINES_REATTACH)!(appEvent, 'held-0001')).ok).toBe(true)
    const stranger = { sender: { mainFrame: { id: 'other' } }, senderFrame: { id: 'other' } }
    expect(await handlers.get(IPC.MACHINES_TOOLS)!(stranger, true)).toEqual({ ok: false, code: 'refused' })
    expect(calls).toBe(1)
  })

  it('passes refresh only as true; a read that throws is Not read', async () => {
    const read = vi.fn(async (_refresh?: boolean) => ({ ok: true as const, reading: { at: 1, tools: [] } }))
    registerMachinesHandlers(() => ({}) as MachinesSource, () => win, () => ({ read }) as unknown as ThisComputerTools)
    await handlers.get(IPC.MACHINES_TOOLS)!(appEvent, 'yes')
    await handlers.get(IPC.MACHINES_TOOLS)!(appEvent, true)
    expect(read.mock.calls.map((c) => c[0])).toEqual([false, true])
    read.mockImplementationOnce(async () => { throw new Error('x') })
    expect(await handlers.get(IPC.MACHINES_TOOLS)!(appEvent, false)).toEqual({ ok: false, code: 'tools-not-read' })
  })
})

describe('a remote Check reads the tools as one more step (D34)', () => {
  const SHA = 'b'.repeat(64)
  const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.2.0', sha256: SHA, size: 4096, folder: `0.2.0-${SHA.slice(0, 12)}` }
  const CONFIGS = [{ id: 'cfg', label: 'Build', sessionType: 'ssh', sshConfig: { host: 'build.lan', port: 22, username: 'dev' } }]
  function host(tools: (n: string) => FakeAnswer) {
    return {
      answer: (c: ExecCall): FakeAnswer => {
        const n = c.values[0]
        switch (c.script) {
          case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }) }
          case 'install': return { stdout: result(n, { hash: SHA }) }
          case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
          case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.2.0\n` }
          case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":true,"helper":"0.2.0","checks":[{"name":"frames","ok":true}]}\n` }
          case 'tools': return tools(n)
          case 'sweep': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, { 'helpers-removed': '', 'helpers-kept': '', 'sessions-removed': '', 'sessions-kept': '' })}` }
          default: return { code: 1 }
        }
      },
    }
  }
  function memoryStore(): MachineStore {
    const s = { value: null as unknown, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
    return s
  }
  async function added(tools: (n: string) => FakeAnswer, helper = HELPER) {
    const ssh = new FakeSsh(host(tools))
    const m = new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {} })
    const q = await m.prepare(CONFIGS, 'cfg')
    if (!q.ok) throw new Error(q.message)
    const r = await m.add(q.token)
    return { ssh, m, r }
  }

  it('the script runs the mode through the launcher, on both systems, and only reads', () => {
    expect(scriptText('tools')).toMatch(/exec "\$P" tools$/)
    expect(windowsScriptSpec('tools').body).toContain("$g='tools'")
  })

  it('after the self-test passed, its line is kept on the record and the card', async () => {
    const { ssh, m, r } = await added((n) => ({ stdout: `AICC-HASH ${n} ok ${SHA}\n${LINUX_LINE}\n` }))
    expect(r.ok).toBe(true)
    expect(ssh.scripts()).toEqual(['probe', 'install', 'commit', 'version', 'selftest', 'tools'])
    expect(m.list()[0].tools?.tools.map((t) => t.tool)).toEqual(['docker', 'podman'])
    expect(m.views(() => SHA)[0].tools?.tools[0]).toMatchObject({ tool: 'docker', count: 3, runningCount: 1 })
  })

  it('a helper without the mode (its usage error, exit 2), a mode that fails, or a line that does not read: no reading, and the Check still passes', async () => {
    for (const t of [
      (): FakeAnswer => ({ stdout: `AICC-HASH x ok ${SHA}\n`, stderr: 'usage: aicc-helper <version | ...>\n', code: 2 }),
      (n: string): FakeAnswer => ({ stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 1 }),
      (n: string): FakeAnswer => ({ stdout: `AICC-HASH ${n} ok ${SHA}\n{"v":1,"tools":[{"tool":"hyper-v","installed":true,"running":true,"counted":false}]}\n` }),
      (): FakeAnswer => ({ code: 255, stderr: 'Connection closed by remote host\r\n' }),
    ]) {
      const { m, r } = await added(t)
      expect(r.ok).toBe(true)
      expect(m.list()[0].check.ok).toBe(true)
      expect(m.list()[0]).not.toHaveProperty('tools')
    }
  })

  it('a helper before 0.2.0 is not asked', async () => {
    const OLD: BundledHostHelper = { ...HELPER, version: '0.1.0', folder: `0.1.0-${SHA.slice(0, 12)}` }
    const ssh = new FakeSsh({ answer: (c) => (c.script === 'version' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\naicc-helper 0.1.0\n` } : host(() => ({ code: 1 })).answer(c)) })
    const m = new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [OLD] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {} })
    const q = await m.prepare(CONFIGS, 'cfg')
    if (!q.ok) throw new Error(q.message)
    expect((await m.add(q.token)).ok).toBe(true)
    expect(ssh.scripts()).not.toContain('tools')
    expect([helperHasTools('0.1.9'), helperHasTools('0.2.0'), helperHasTools('1.0.0'), helperHasTools('x')]).toEqual([false, true, true, false])
  })
})
