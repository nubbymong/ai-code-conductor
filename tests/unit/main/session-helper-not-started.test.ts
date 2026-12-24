/**
 * 2.1.3-beta.44: every terminal on this computer is held by the session helper,
 * and one it cannot hold still opens the usual way and says so: the words of
 * the line that exists, as its start's note, which the tab shows as its toast.
 * Written into the terminal they would not be read: a new terminal's first
 * screen on Windows erases what was written before it, and a shell tab's own
 * first command clears the screen on macOS and Linux.
 *
 * The real SessionHelperManager over a helper that is missing, damaged or may
 * not be run; the usual-way terminal is a stand-in.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'

vi.mock('node-pty', () => ({ spawn: () => { throw new Error('the usual way is the stand-in here') } }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({}))

import { SessionHelperManager, type ExecResult } from '../../../src/main/session-helper/manager'
import { notHeldLine, takeNotHeldNote } from '../../../src/main/session-helper/helper-pty'

function usualTerminal(): IPty & { said: (d: string) => void } {
  const data: Array<(d: string) => void> = []
  return {
    pid: 4321, process: 'sh', cols: 80, rows: 24, handleFlowControl: false,
    onData: (cb: (d: string) => void) => { data.push(cb); return { dispose: () => {} } },
    onExit: () => ({ dispose: () => {} }),
    write: () => {}, resize: () => {}, clear: () => {}, pause: () => {}, resume: () => {}, kill: () => {},
    said: (d: string) => { for (const cb of data) cb(d) },
  } as unknown as IPty & { said: (d: string) => void }
}

const NOT_INSTALLED = 'Not held by the session helper: The session helper is not part of this installation. This tab runs the usual way and ends when the app closes.'
const NO_VERSION = 'Not held by the session helper: The installed session helper did not say which version it is. This tab runs the usual way and ends when the app closes.'
const NOT_SET_UP = 'Not held by the session helper: The session helper could not be set up. This tab runs the usual way and ends when the app closes.'

const BROKEN: Array<{ name: string; file: boolean; exec: () => Promise<ExecResult>; says: string }> = [
  { name: 'missing', file: false, exec: async () => ({ code: 0, stdout: '', stderr: '' }), says: NOT_INSTALLED },
  { name: 'damaged', file: true, exec: async () => ({ code: 1, stdout: '', stderr: 'not a program' }), says: NO_VERSION },
  { name: 'not allowed to run', file: true, exec: async () => { throw new Error('spawn EPERM') }, says: NOT_SET_UP },
]

const SYSTEMS = [
  { platform: 'linux' as const, shell: '/bin/sh', cli: '/usr/local/bin/claude', cwd: '/home/u' },
  { platform: 'win32' as const, shell: 'C:\\Windows\\System32\\cmd.exe', cli: 'C:\\tools\\claude.exe', cwd: 'C:\\Users\\u' },
]

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ccc-notstarted-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

async function broken(which: (typeof BROKEN)[number], platform: 'linux' | 'win32') {
  const bundled = join(dir, 'aicc-helper')
  if (which.file) writeFileSync(bundled, 'junk')
  const started: Array<{ file: string; args: unknown; opts: unknown; term: ReturnType<typeof usualTerminal> }> = []
  const manager = new SessionHelperManager({
    root: join(dir, 'root'),
    bundled,
    platform,
    exec: which.exec,
    spawnDirect: (file, args, opts) => {
      const term = usualTerminal()
      started.push({ file, args, opts, term })
      return term
    },
    log: () => {},
  })
  await manager.start({ atStartup: false, plain: true, agents: true })
  return { manager, started }
}

/** What a terminal shows once its program's first output has come. */
async function shows(p: IPty, term: ReturnType<typeof usualTerminal>): Promise<string[]> {
  const seen: string[] = []
  p.onData((d) => seen.push(d))
  await Promise.resolve()
  term.said('program output')
  return seen
}

describe('a helper that cannot start: every terminal opens the usual way and says so', () => {
  for (const system of SYSTEMS) {
    for (const which of BROKEN) {
      it(`${which.name} on ${system.platform}: a plain tab, its partner terminal and an assistant's tab`, async () => {
        const { manager, started } = await broken(which, system.platform)
        const opts = { cwd: system.cwd, env: {}, cols: 80, rows: 24 }
        const starts: Array<[string, () => IPty, string]> = [
          ['tabplain', () => manager.spawn({ sessionId: 'tabplain', plain: true }, system.shell, [], opts), system.shell],
          ['tabplain-partner', () => manager.spawn({ sessionId: 'tabplain-partner', plain: true }, system.shell, [], opts), system.shell],
          ['tabagent', () => manager.spawnAgent({ sessionId: 'tabagent', kind: 'claude' }, system.cli, ['--continue'], opts), system.cli],
        ]
        for (const [id, start, file] of starts) {
          const before = started.length
          const p = start()
          expect(started.length, `${id}: started once, the usual way`).toBe(before + 1)
          expect(started[before].file).toBe(file)
          expect(started[before].opts, `${id}: the folder, environment and size as asked`).toBe(opts)
          const seen = await shows(p, started[before].term)
          expect(seen, `${id}: the program's own output only`).toEqual(['program output'])
          expect(takeNotHeldNote(id), `${id}: the start's note`).toBe(which.says)
          expect(takeNotHeldNote(id), `${id}: said once`).toBeUndefined()
        }
      })
    }
  }

  it('the note has the words of the line that a terminal the helper took and could not hold shows', () => {
    expect(notHeldLine('The session helper is not part of this installation.')).toBe(`\r\n[${NOT_INSTALLED}]\r\n`)
  })

  it('a run of the app\'s own says nothing: its output is read', async () => {
    const { manager, started } = await broken(BROKEN[0], 'linux')
    const p = manager.spawnRun({ runId: 'runone', kind: 'claude' }, '/usr/local/bin/claude', [], { cwd: '/home/u', env: {} })
    expect(await shows(p, started[0].term)).toEqual(['program output'])
    expect(takeNotHeldNote('runone')).toBeUndefined()
  })

  it('a terminal that was never to be held says nothing (a shell the app opens for a sign-in)', async () => {
    const { manager, started } = await broken(BROKEN[0], 'linux')
    const p = manager.spawn({ sessionId: 'tabsignin', plain: false }, '/bin/sh', [], { cwd: '/home/u', env: {} })
    expect(p).toBe(started[0].term)
    expect(takeNotHeldNote('tabsignin')).toBeUndefined()
  })

  for (const [name, ctx, file, args, says] of [
    ['an elevated tab', { elevated: true }, '/bin/sh', [] as string[], 'it asks for administrator rights'],
    ['a program run under sudo', {}, '/usr/bin/sudo', ['-s'], 'it asks for administrator rights'],
  ] as const) {
    it(`${name} is never held, and says why`, async () => {
      const { manager, started } = await broken(BROKEN[0], 'linux')
      const p = manager.spawn({ sessionId: 'tabel', plain: true, ...ctx }, file, [...args], { cwd: '/home/u', env: {} })
      expect(started).toHaveLength(1)
      expect(p).toBe(started[0].term)
      expect(takeNotHeldNote('tabel')).toBe(`Not held by the session helper: ${says}. This tab runs the usual way and ends when the app closes.`)
    })
  }

  it('a start given as one line of arguments is never held, and says why', async () => {
    const { manager, started } = await broken(BROKEN[0], 'win32')
    manager.spawn({ sessionId: 'tabline', plain: true }, 'C:\\Windows\\System32\\cmd.exe', '/d /c ver', { cwd: 'C:\\Users\\u', env: {} })
    expect(started[0].args).toBe('/d /c ver')
    expect(takeNotHeldNote('tabline')).toBe('Not held by the session helper: its command is given as one line. This tab runs the usual way and ends when the app closes.')
  })
})
