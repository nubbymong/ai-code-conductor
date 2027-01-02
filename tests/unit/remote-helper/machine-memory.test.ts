/**
 * 2.1.3-beta.34 lane MB: another machine's memory for the Memory page, read
 * through its session helper's `memory` mode (helper/src/memory.rs). The
 * line read strictly (memory-remote.ts readMemoryLine), the fixed script on
 * both systems, and the machine list's readMemory: asked only of a machine
 * whose last Check passed, Not read on any failure. Against a fake ssh:
 * nothing is started on this computer and nothing leaves it.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MEMORY_WORKTREES_MAX } from '../../../src/shared/memory-map'
import { MEMORY_LINE_FIELDS, MEMORY_LINE_MAX, MEMORY_PROJECT_FIELDS, REMOTE_MEMORY_TIMEOUT_MS, projectName, readMemoryLine } from '../../../src/main/memory-remote'
import { RemoteMachines, type MachineStore } from '../../../src/main/remote-helper/machines'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { windowsScriptSpec } from '../../../src/main/remote-helper/scripts-windows'
import { FakeSsh, type ExecCall, type FakeAnswer } from './fake-ssh'

const LINE = {
  v: 1,
  sep: '/',
  global: { lines: 28, bytes: 1946 },
  projects: [
    { key: '-home-dev-code-infra', path: '~/code/infra', gone: false, claude: { lines: 64, bytes: 3174 }, agents: { lines: 9, bytes: 300, load: 'off' }, index: { lines: 188, bytes: 9626 }, notes: 61, in_index: 55, note_bytes: 214300 },
    { key: '-home-dev-old', path: '~/old', gone: true, index: { lines: 2, bytes: 20 }, notes: 1, in_index: 4, note_bytes: 10 },
  ],
  truncated: false,
}
const text = (o: unknown) => JSON.stringify(o)
const withProject = (over: Record<string, unknown>) => text({ ...LINE, projects: [{ ...LINE.projects[0], ...over }] })

describe('the memory line', () => {
  it('reads counts and sizes, each folder written from the machine\'s home, no note by name', () => {
    const r = readMemoryLine(text(LINE), 9)!
    expect(r).toMatchObject({ sep: '/', globalPath: '~/.claude/CLAUDE.md', global: { lines: 28, bytes: 1946 }, truncated: false, at: 9 })
    expect(r.projects[0]).toEqual({
      key: '-home-dev-code-infra', path: '~/code/infra', name: 'infra', gone: false, memoryDir: '~/.claude/projects/-home-dev-code-infra/memory',
      claude: { lines: 64, bytes: 3174, path: '~/code/infra/CLAUDE.md' }, agents: { lines: 9, bytes: 300, load: 'off' }, index: { lines: 188, bytes: 9626 },
      notes: 61, inIndex: 55, noteBytes: 214300,
    })
    expect(r.projects[0]).not.toHaveProperty('noteList')
    // Left behind; In index never past the notes.
    expect(r.projects[1]).toMatchObject({ gone: true, inIndex: 1, name: 'old' })
    expect(r.projects[1]).not.toHaveProperty('claude')
  })

  it('a Windows machine: its own separator', () => {
    const r = readMemoryLine(text({ ...LINE, sep: '\\', projects: [{ ...LINE.projects[0], key: 'C--Users-dev-app', path: '~\\app' }] }), 1)!
    expect(r.globalPath).toBe('~\\.claude\\CLAUDE.md')
    expect(r.projects[0].memoryDir).toBe('~\\.claude\\projects\\C--Users-dev-app\\memory')
    expect(r.projects[0].name).toBe('app')
  })

  it('a git repository and its other worktrees; a CLAUDE.md the helper found in the project\'s .claude folder is named there', () => {
    const r = readMemoryLine(withProject({ git: true, worktrees: ['~/trees/infra-fix', '/srv/infra-2'], claude: { lines: 2, bytes: 9, in_dot_claude: true } }), 1)!
    expect(r.projects[0]).toMatchObject({ git: true, worktrees: ['~/trees/infra-fix', '/srv/infra-2'], claude: { lines: 2, bytes: 9, path: '~/code/infra/.claude/CLAUDE.md' } })
    // A repository with the most worktrees the line may name (more than 32: a machine that keeps many agent worktrees) is read, whole.
    const many = readMemoryLine(withProject({ git: true, worktrees: Array.from({ length: MEMORY_WORKTREES_MAX }, (_, i) => `~/t${i}`) }), 1)!
    expect(many.projects[0].worktrees).toHaveLength(MEMORY_WORKTREES_MAX)
    expect(many.truncated).toBe(false)
    // Not a repository: no git, and worktrees are not kept.
    expect(readMemoryLine(text(LINE), 1)!.projects[0]).not.toHaveProperty('git')
    expect(readMemoryLine(text(LINE), 1)!.projects[0]).not.toHaveProperty('worktrees')
    const win = readMemoryLine(text({ ...LINE, sep: '\\', projects: [{ ...LINE.projects[0], key: 'C--Users-dev-app', path: '~\\app', claude: { lines: 1, bytes: 1, in_dot_claude: true } }] }), 1)!
    expect(win.projects[0].claude?.path).toBe('~\\app\\.claude\\CLAUDE.md')
  })

  it('no global rules and no projects reads as such', () => {
    expect(readMemoryLine(text({ ...LINE, global: null, projects: [] }), 1)).toMatchObject({ global: null, projects: [] })
  })

  it('the documented line (docs/remote/helper-protocol.md, the memory mode) reads', () => {
    const doc = readFileSync(resolve(__dirname, '../../../docs/remote/helper-protocol.md'), 'utf8')
    const at = doc.indexOf('**The memory mode**')
    expect(at).toBeGreaterThan(-1)
    const line = doc.slice(at).split(/\r?\n/).find((l) => l.startsWith('{"v":1'))!
    expect(readMemoryLine(line, 1)?.projects[0]).toMatchObject({ path: '~/code/infra', notes: 61, inIndex: 55 })
  })

  it('does not read: another version, a field it does not name, a count that is not one, a key with a separator, a long line, not JSON', () => {
    const bad = [
      text({ ...LINE, v: 2 }),
      text({ ...LINE, names: ['a.md'] }),
      withProject({ notes_list: ['secret.md'] }),
      withProject({ notes: -1 }),
      withProject({ note_bytes: 1.5 }),
      withProject({ key: '../x' }),
      withProject({ key: '..' }),
      withProject({ key: 'a\\b' }),
      withProject({ path: '' }),
      withProject({ gone: 'yes' }),
      withProject({ claude: { lines: 1, bytes: 1, text: 'x' } }),
      withProject({ claude: { lines: 1, bytes: 1, in_dot_claude: false } }),
      withProject({ claude: { lines: 1, bytes: 1, path: '/etc/x' } }),
      withProject({ git: false }),
      withProject({ git: 'yes' }),
      withProject({ git: true, worktrees: '~/x' }),
      withProject({ git: true, worktrees: [''] }),
      withProject({ git: true, worktrees: ['~/a\u0007b'] }),
      withProject({ git: true, worktrees: Array.from({ length: MEMORY_WORKTREES_MAX + 1 }, (_, i) => `~/t${i}`) }),
      withProject({ agents: { lines: 1, bytes: 1, load: 'maybe' } }),
      withProject({ index: null }),
      text({ ...LINE, sep: ':' }),
      text({ ...LINE, global: { lines: 1 } }),
      text({ ...LINE, truncated: 'no' }),
      text({ ...LINE, projects: {} }),
      `${text(LINE)}${' '.repeat(MEMORY_LINE_MAX)}`,
      'not json',
      '[]',
    ]
    for (const b of bad) expect(readMemoryLine(b, 1), b.slice(0, 80)).toBeNull()
  })

  it('names exactly the helper\'s fields, in its order', () => {
    expect([...MEMORY_LINE_FIELDS]).toEqual(['v', 'sep', 'global', 'projects', 'truncated'])
    expect([...MEMORY_PROJECT_FIELDS]).toEqual(['key', 'path', 'gone', 'claude', 'agents', 'git', 'worktrees', 'index', 'notes', 'in_index', 'note_bytes'])
    expect(projectName('~')).toBe('~')
  })
})

describe('the memory script', () => {
  it('runs the mode through the launcher, on both systems, and only reads', () => {
    expect(scriptText('memory')).toMatch(/exec "\$P" memory$/)
    expect(windowsScriptSpec('memory').body).toContain("$g='memory'")
  })
})

describe('a machine\'s memory, read through its helper', () => {
  const SHA = 'b'.repeat(64)
  const DID = '0123456789abcdef0123456789abcdef'
  const record = (ok: boolean) => ({
    did: DID, host: 'build.lan', port: 22, user: 'dev', label: 'Build', addedAt: 1, os: 'Linux', arch: 'x86_64',
    home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null,
    helper: { version: '0.2.0', sha256: SHA, folder: `0.2.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok },
  })
  function machines(answer: (c: ExecCall) => FakeAnswer, ok = true) {
    const ssh = new FakeSsh({ answer })
    const store: MachineStore = { read: () => ({ v: 1, installId: 'f'.repeat(32), machines: [record(ok)] }), write: () => {} }
    const logs: string[] = []
    const m = new RemoteMachines({ runner: ssh, store, bundled: async () => ({ ok: true, helpers: [] }), inUse: () => 0, log: (l: string) => { logs.push(l) }, now: () => 77 })
    return { ssh, m, logs }
  }
  const answering = (body: (n: string) => FakeAnswer) => (c: ExecCall): FakeAnswer => (c.script === 'memory' ? body(c.values[0]) : { code: 1 })

  it('a machine whose last Check passed: its line, read', async () => {
    const { ssh, m } = machines(answering((n) => ({ stdout: `AICC-HASH ${n} ok ${SHA}\n${text(LINE)}\n` })))
    const r = await m.readMemory(DID)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.read).toMatchObject({ at: 77, projects: [{ key: '-home-dev-code-infra' }, { gone: true }] })
    expect(ssh.scripts()).toEqual(['memory'])
    const call = ssh.calls[0]
    expect(call.values.slice(1)).toEqual([DID, 'f'.repeat(32), `0.2.0-${SHA.slice(0, 12)}`, SHA])
    expect(REMOTE_MEMORY_TIMEOUT_MS).toBeGreaterThan(8_000)
  })

  it('a machine whose last Check did not pass, or one not on the list, is Not connected: no ssh', async () => {
    const off = machines(answering(() => ({ code: 0 })), false)
    expect(await off.m.readMemory(DID)).toEqual({ ok: false, why: 'not-connected' })
    expect(off.ssh.calls).toEqual([])
    const on = machines(answering(() => ({ code: 0 })))
    for (const did of ['f'.repeat(32), 'nope', 42, undefined]) expect(await on.m.readMemory(did)).toEqual({ ok: false, why: 'not-connected' })
    expect(on.ssh.calls).toEqual([])
  })

  it('a helper from before the mode (its usage error), a mode that fails, a line that does not read, or no ssh: Not read, with a log line', async () => {
    for (const a of [
      (): FakeAnswer => ({ stdout: `AICC-HASH x ok ${SHA}\n`, stderr: 'usage: aicc-helper <version | ...>\n', code: 2 }),
      (n: string): FakeAnswer => ({ stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 1 }),
      (n: string): FakeAnswer => ({ stdout: `AICC-HASH ${n} ok ${SHA}\n${withProject({ names: ['secret.md'] })}\n` }),
      (n: string): FakeAnswer => ({ stdout: `${text(LINE)}\nAICC-HASH ${n} ok ${SHA}\n` }),
      (): FakeAnswer => ({ code: 255, stderr: 'Connection closed by remote host\r\n' }),
    ]) {
      const { m, logs } = machines(answering(a))
      expect(await m.readMemory(DID)).toEqual({ ok: false, why: 'not-read' })
      expect(logs.some((l) => l.includes('its memory was not read'))).toBe(true)
    }
  })
})
