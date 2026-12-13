/**
 * The upgrade migration's doors (2.1.3-beta.38): two channels, the app
 * window only, every request schema-checked; the mark beside
 * remote-machines.json, never in app-meta; the End only on the user's
 * press, through the ender.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { ChildProcess } from 'child_process'

const h = vi.hoisted(() => ({ handlers: new Map<string, (...a: unknown[]) => unknown>(), reads: {} as Record<string, { value: unknown; outcome: string }> }))
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) } } }))
vi.mock('../../../src/main/config-manager', () => ({
  readConfigChecked: (key: string, o?: { quarantineUnparseable?: boolean }) => {
    if (o?.quarantineUnparseable !== false) throw new Error('read with the move-aside on')
    return h.reads[key] ?? { value: null, outcome: 'absent' }
  },
}))

import { IPC } from '../../../src/shared/ipc-channels'
import { moveRecordPath, registerUpgradeMoveHandlers, storeFiles } from '../../../src/main/ipc/upgrade-move-handlers'
import { upgradeMoveRequestOf, type UpgradeMovePlan, type UpgradeMoveResult } from '../../../src/shared/upgrade/move-types'
import type { MoveRecord } from '../../../src/main/upgrade/move-record'
import type { SshRunner } from '../../../src/main/remote-helper/ssh-exec'
import { seedFolder } from '../../fixtures/upgrade/shapes'
import { fleet, machinesOver, memoryStore } from '../upgrade/harness'
import { FakeChild } from '../remote-helper/fake-ssh'

const APP = { sender: 'app' }
const OTHER = { sender: 'other' }

function seedReads(): void {
  const f = seedFolder('stable-2.1.2')
  h.reads = {
    configs: { value: JSON.parse(f['configs.json']!), outcome: 'ok' },
    sessionState: { value: JSON.parse(f['session-state.json']!), outcome: 'ok' },
    settings: { value: JSON.parse(f['settings.json']!), outcome: 'ok' },
  }
}

function endRunner(): SshRunner & { commands: string[]; pressed: string[] } {
  const commands: string[] = []
  // The sign-in's press marks (askpass.ts retry and asking): the user is at that machine.
  const pressed: string[] = []
  return {
    commands,
    pressed,
    signIn: {
      problem: () => null,
      lease: async () => null,
      retry: (t) => { pressed.push(`retry ${t.user}@${t.host}:${t.port}`) },
      asking: (t) => { pressed.push(`asking ${t.user}@${t.host}:${t.port}`) },
      close: async () => {},
    },
    sshPath: () => 'ssh', env: () => ({}), version: async () => [9, 5],
    spawn: ((_f: string, args: readonly string[]) => {
      commands.push(args[args.length - 1])
      const child = new FakeChild(53000 + commands.length)
      child.stdin.on('finish', () => setImmediate(() => child.finish(0)))
      return child as unknown as ChildProcess
    }) as SshRunner['spawn'],
  }
}

let dir = ''
let logs: string[] = []
let runner: ReturnType<typeof endRunner>
let ssh: ReturnType<typeof fleet>
const plan = (e = APP) => h.handlers.get(IPC.UPGRADE_MOVE_PLAN)!(e) as UpgradeMovePlan
const answer = (req: unknown, e = APP) => h.handlers.get(IPC.UPGRADE_MOVE_ANSWER)!(e, req) as Promise<UpgradeMoveResult>

beforeEach(() => {
  h.handlers.clear()
  seedReads()
  dir = mkdtempSync(join(tmpdir(), 'upgrade-doors-'))
  logs = []
  runner = endRunner()
  ssh = fleet()
  const m = machinesOver(ssh, memoryStore())
  registerUpgradeMoveHandlers({ trusted: (e) => (e as unknown) === APP, machines: () => m, runner, recordsFile: join(dir, 'remote-machines.json'), version: () => '2.1.3-beta.38', log: (l) => { logs.push(l) } })
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('the upgrade migration\'s doors', () => {
  it('two channels, no more', () => {
    expect([...h.handlers.keys()].sort()).toEqual([IPC.UPGRADE_MOVE_ANSWER, IPC.UPGRADE_MOVE_PLAN].sort())
  })

  it('not the app window: not due, refused, nothing written, nothing reached', async () => {
    expect(plan(OTHER as never)).toEqual({ due: false, rows: [], left: [] })
    expect(await answer({ kind: 'pass', notReached: [] }, OTHER as never)).toEqual({ kind: 'refused' })
    expect(await answer({ kind: 'end', sessionId: 'tab-l1-left' }, OTHER as never)).toEqual({ kind: 'refused' })
    expect(readdirSync(dir)).toEqual([])
    expect(runner.commands).toEqual([])
    expect(ssh.calls).toEqual([])
  })

  it('the plan reaches no machine, and logs its counts line once', async () => {
    const p = plan()
    expect(p.due).toBe(true)
    expect(p.rows.length).toBe(9)
    plan()
    expect(logs.filter((l) => l.startsWith('[upgrade] old configs:'))).toHaveLength(1)
    expect(logs.join('\n')).not.toMatch(/example|dev@/)
    // Nothing reaches a machine later either (a run started by the plan would show by now).
    await new Promise((r) => setTimeout(r, 50))
    expect(ssh.calls).toEqual([])
    expect(runner.commands).toEqual([])
    // Nor is it a press: no sign-in may ask the user for it.
    expect(runner.pressed).toEqual([])
  })

  it('passing writes the mark beside remote-machines.json, and nothing else', async () => {
    plan()
    expect(await answer({ kind: 'pass', notReached: ['dev@linux3.example:22'] })).toEqual({ kind: 'passed', ok: true })
    expect(readdirSync(dir)).toEqual(['upgrade-move.json'])
    expect(moveRecordPath(join(dir, 'remote-machines.json'))).toBe(join(dir, 'upgrade-move.json'))
    const rec = JSON.parse(readFileSync(join(dir, 'upgrade-move.json'), 'utf8')) as MoveRecord
    expect(rec).toMatchObject({ v: 1, version: '2.1.3-beta.38', asked: true })
    expect(rec.targets['dev@linux3.example:22']).toBe('notReached')
    expect(plan().due).toBe(false)
  })

  it('End: only on the press, only a session the plan offers, through the ender', async () => {
    expect(runner.commands).toEqual([])
    expect(await answer({ kind: 'end', sessionId: 'tab-unknown' })).toEqual({ kind: 'moved' })
    expect(runner.commands).toEqual([])
    expect(runner.pressed).toEqual([])
    expect(await answer({ kind: 'end', sessionId: 'tab-l1-left' })).toEqual({ kind: 'ended' })
    expect(runner.commands).toHaveLength(1)
    expect(runner.commands[0]).toContain("kill-session -t '=ccc-tab-l1-left'")
    // The press reaches the sign-in as Add's does, once, for that machine.
    expect(runner.pressed).toEqual(['retry dev@linux1.example:22'])
  })

  it('End after the page is passed: nothing runs', async () => {
    await answer({ kind: 'pass', notReached: [] })
    expect(await answer({ kind: 'end', sessionId: 'tab-l1-left' })).toEqual({ kind: 'moved' })
    expect(runner.commands).toEqual([])
  })

  it('configs that did not read: not due, no mark', async () => {
    h.reads.configs = { value: null, outcome: 'unparseable' }
    expect(plan().due).toBe(false)
    expect(await answer({ kind: 'pass', notReached: [] })).toEqual({ kind: 'passed', ok: false })
    expect(existsSync(join(dir, 'upgrade-move.json'))).toBe(false)
  })
})

describe('the schema check', () => {
  it('takes exactly the two shapes', () => {
    expect(upgradeMoveRequestOf({ kind: 'pass', notReached: ['dev@linux3.example:22'] })).toEqual({ kind: 'pass', notReached: ['dev@linux3.example:22'] })
    expect(upgradeMoveRequestOf({ kind: 'end', sessionId: 'tab-1' })).toEqual({ kind: 'end', sessionId: 'tab-1' })
  })

  it.each([
    null, undefined, 'pass', [], {},
    { kind: 'pass' }, { kind: 'pass', notReached: 'x' }, { kind: 'pass', notReached: [7] }, { kind: 'pass', notReached: ['no-target'] },
    { kind: 'pass', notReached: ['a b@host:22'] }, { kind: 'pass', notReached: Array.from({ length: 501 }, () => 'u@h:22') },
    { kind: 'pass', notReached: [], extra: 1 }, { kind: 'end' }, { kind: 'end', sessionId: '' }, { kind: 'end', sessionId: 7 },
    { kind: 'end', sessionId: 'a b' }, { kind: 'end', sessionId: 'x'.repeat(129) }, { kind: 'end', sessionId: 's', configId: 'c' },
    { kind: 'add', token: 't' },
  ])('refuses %j', async (req) => {
    expect(upgradeMoveRequestOf(req)).toBeNull()
    expect(await answer(req)).toEqual({ kind: 'refused' })
  })
})

describe('the store\'s files, read only', () => {
  it('an unparseable or failed configs file reads as not read; absent reads as none', () => {
    h.reads.configs = { value: null, outcome: 'unparseable' }
    expect(storeFiles().read).toBe(false)
    h.reads.configs = { value: null, outcome: 'failed' }
    expect(storeFiles().read).toBe(false)
    h.reads.configs = { value: null, outcome: 'absent' }
    expect(storeFiles()).toMatchObject({ read: true, configs: [] })
  })
})
