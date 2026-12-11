// The Memory page v2's tree as data (2.1.3-beta.34, lane MB;
// src/renderer/components/memory/memory-tree.ts): which project a running
// session is in, Used by from running sessions only, the rows' order, an
// opened project's files, what Search finds, and where Delete is offered.
import { describe, it, expect } from 'vitest'
import { MEMORY_PATH_MAX } from '../../../src/shared/account-memories'
import type { MemoryMachineRead, MemoryProject } from '../../../src/shared/memory-map'
import {
  HERE, MEMORY_WORDS, clockText, countText, fileRows, fillOf, homeKeyOf, mayDelete, plural, projectOfSession, projectOrder, searchMachine,
  sessionsByProject, shareText, sizeText, usedBy, type TreeMachine, type TreeSession,
} from '../../../src/renderer/components/memory/memory-tree'

const project = (over: Partial<MemoryProject> & Pick<MemoryProject, 'key' | 'path' | 'name'>): MemoryProject => ({
  gone: false, memoryDir: `C:\\Users\\dev\\.claude\\projects\\${over.key}\\memory`, notes: 0, inIndex: 0, noteBytes: 0, ...over,
})
const APP = project({
  key: 'C--work-app', path: 'C:\\work\\app', name: 'app', git: true, notes: 3, inIndex: 2, noteBytes: 60,
  claude: { lines: 2, bytes: 20, path: 'C:\\work\\app\\CLAUDE.md' }, agents: { lines: 3, bytes: 30, load: 'off' },
  index: { lines: 185, bytes: 900 },
  noteList: [{ name: 'alpha.md', bytes: 10, inIndex: true }, { name: 'beta.md', bytes: 20, inIndex: true }, { name: 'gamma-plan.md', bytes: 30, inIndex: false }],
  subFolders: [{ name: 'archive', files: 2, bytes: 3 }],
})
const APP2 = project({ key: 'C--work-app2', path: 'C:\\work\\app2', name: 'app2', git: true, index: { lines: 10, bytes: 30 * 1024 } })
const SUB = project({ key: 'C--work-app-web', path: 'C:\\work\\app\\web', name: 'web', git: true })
const OLD = project({ key: 'C--work-old', path: 'C:\\work\\old', name: 'old', gone: true })
const HERE_READ: MemoryMachineRead = { sep: '\\', globalPath: 'C:\\Users\\dev\\.claude\\CLAUDE.md', global: { lines: 2, bytes: 40 }, projects: [APP, APP2, SUB, OLD], truncated: false, at: 1 }

const X = { name: 'Work', colour: 'var(--blue)' }
const Y = { name: 'Home', colour: 'var(--green)' }
const session = (id: string, cwd: string, order: number, over: Partial<TreeSession> = {}): TreeSession => ({ id, name: id, machine: HERE, cwd, harness: 'claude', order, ...over })
const machine = (over: Partial<TreeMachine> = {}): TreeMachine => ({ id: HERE, name: 'This computer', kind: 'windows', here: true, state: 'read', read: HERE_READ, accounts: [X, Y], ...over })

describe('the project a session runs in: where Claude Code keys its memory', () => {
  it('the deepest repository holding its folder, at a separator, case aside on Windows', () => {
    expect(projectOfSession(HERE_READ, 'C:\\work\\app')?.key).toBe('C--work-app')
    expect(projectOfSession(HERE_READ, 'c:\\WORK\\app\\src\\deep')?.key).toBe('C--work-app')
    expect(projectOfSession(HERE_READ, 'C:\\work\\app\\web\\x')?.key).toBe('C--work-app-web')
    expect(projectOfSession(HERE_READ, 'C:/work/app2/')?.key).toBe('C--work-app2')
    expect(projectOfSession(HERE_READ, 'C:\\work\\apple')).toBeUndefined()
    expect(projectOfSession(HERE_READ, '')).toBeUndefined()
  })

  it('a project left behind holds no session', () => {
    expect(projectOfSession(HERE_READ, 'C:\\work\\old')).toBeUndefined()
  })

  it('a folder above that is no repository (the home folder, a drive) holds only a session started in it: nothing is invented', () => {
    const home = project({ key: 'C--Users-dev', path: 'C:\\Users\\dev', name: 'dev' })
    const drive = project({ key: 'D--', path: 'D:\\', name: 'D:' })
    const read: MemoryMachineRead = { ...HERE_READ, projects: [home, drive] }
    expect(projectOfSession(read, 'C:\\Users\\dev\\scratch')).toBeUndefined()
    expect(projectOfSession(read, 'D:\\notes')).toBeUndefined()
    // Started in it, outside git: Claude Code keys the memory by that folder.
    expect(projectOfSession(read, 'C:\\Users\\dev')?.key).toBe('C--Users-dev')
    expect(projectOfSession(read, 'c:\\users\\dev\\')?.key).toBe('C--Users-dev')
  })

  it('another worktree of a repository, outside its folder, loads the repository\'s memory', () => {
    const repo = project({ key: 'C--src-repo', path: 'C:\\src\\repo', name: 'repo', git: true, worktrees: ['D:\\trees\\feature'] })
    const read: MemoryMachineRead = { ...HERE_READ, projects: [repo] }
    expect(projectOfSession(read, 'D:\\trees\\feature')?.key).toBe('C--src-repo')
    expect(projectOfSession(read, 'd:\\trees\\feature\\src')?.key).toBe('C--src-repo')
    expect(projectOfSession(read, 'D:\\trees\\feature-2')).toBeUndefined()
  })

  it('a folder in a repository goes to the repository, not to an older memory folder keyed by the folder itself', () => {
    const sub = project({ key: 'C--work-app-docs', path: 'C:\\work\\app\\docs', name: 'docs' })
    const read: MemoryMachineRead = { ...HERE_READ, projects: [APP, sub] }
    expect(projectOfSession(read, 'C:\\work\\app\\docs')?.key).toBe('C--work-app')
  })

  it('another machine, whose projects are written from ~: a full path and a ~ path both find the project', () => {
    const infra = project({ key: '-home-dev-code-infra', path: '~/code/infra', name: 'infra', git: true, worktrees: ['~/trees/infra-fix'] })
    const scratch = project({ key: '-home-dev-scratch', path: '~/scratch', name: 'scratch' })
    const remote: MemoryMachineRead = { sep: '/', globalPath: '~/.claude/CLAUDE.md', global: null, truncated: false, at: 1, projects: [infra, scratch] }
    expect(homeKeyOf(remote)).toBe('-home-dev')
    expect(projectOfSession(remote, '/home/dev/code/infra')?.key).toBe('-home-dev-code-infra')
    expect(projectOfSession(remote, '/home/dev/code/infra/sub')?.key).toBe('-home-dev-code-infra')
    expect(projectOfSession(remote, '~/code/infra/sub')?.key).toBe('-home-dev-code-infra')
    expect(projectOfSession(remote, '/home/dev/trees/infra-fix/src')?.key).toBe('-home-dev-code-infra')
    // Outside git: by the folder it started in only, written either way.
    expect(projectOfSession(remote, '~/scratch')?.key).toBe('-home-dev-scratch')
    expect(projectOfSession(remote, '/home/dev/scratch')?.key).toBe('-home-dev-scratch')
    expect(projectOfSession(remote, '/home/dev/scratch/deeper')).toBeUndefined()
    // On a POSIX machine case counts.
    expect(projectOfSession(remote, '~/Code/infra')).toBeUndefined()
  })

  it('a Windows machine read through its helper: its home spelled out, case aside', () => {
    const app = project({ key: 'C--Users-Dev-code-app', path: '~\\code\\app', name: 'app', git: true })
    const remote: MemoryMachineRead = { sep: '\\', globalPath: '~\\.claude\\CLAUDE.md', global: null, truncated: false, at: 1, projects: [app] }
    expect(projectOfSession(remote, 'C:\\Users\\dev\\code\\app\\src')?.key).toBe('C--Users-Dev-code-app')
    expect(projectOfSession(remote, 'C:/Users/Dev/code/app')?.key).toBe('C--Users-Dev-code-app')
  })
})

describe('Used by: the accounts of running sessions only', () => {
  it('each project\'s sessions on that machine, in tab order; another machine\'s are not its', () => {
    const s = [session('b', 'C:\\work\\app', 2, { account: Y }), session('a', 'C:\\work\\app\\src', 0, { account: X }), session('r', 'C:\\work\\app', 1, { machine: 'f'.repeat(32), account: Y })]
    const by = sessionsByProject(HERE_READ, HERE, s)
    expect(by.get('C--work-app')!.map((x) => x.id)).toEqual(['a', 'b'])
    expect(by.has('C--work-app2')).toBe(false)
    expect(usedBy(by.get('C--work-app')!)).toEqual([X, Y])
  })

  it('once each, and a session with no account adds none: nothing is invented', () => {
    expect(usedBy([session('a', '', 0, { account: X }), session('b', '', 1, { account: { ...X } }), session('c', '', 2)])).toEqual([X])
    expect(usedBy([])).toEqual([])
  })
})

describe('the rows\' order and words', () => {
  it('projects with a running session first, by tab; then the fullest memory index; then as read', () => {
    const running = new Map([['C--work-app-web', [session('w', '', 3)]]])
    expect(projectOrder(HERE_READ.projects, running).map((p) => p.key)).toEqual(['C--work-app-web', 'C--work-app2', 'C--work-app', 'C--work-old'])
  })

  it('the index meter: none without MEMORY.md; a word only near or over the limit', () => {
    expect(fillOf(OLD)).toBeNull()
    expect(fillOf(APP)).toEqual({ pct: 93, band: 'red', word: 'Near limit' })
    expect(fillOf(APP2)).toMatchObject({ band: 'red', word: 'Over limit' })
    expect(fillOf(project({ key: 'k', path: 'p', name: 'n', index: { lines: 100, bytes: 10 } }))).toEqual({ pct: 50, band: 'amber', word: '' })
  })

  it('the global rules are shared by every account: All N accounts', () => {
    expect(shareText(3)).toBe('All 3 accounts')
    expect(shareText(1)).toBe('1 account')
    expect(shareText(0)).toBe('')
  })

  it('sizes, counts and times as the mockup writes them', () => {
    expect(sizeText(1946)).toBe('1.9 KB')
    expect(sizeText(3 * 1024 * 1024)).toBe('3.0 MB')
    // The beta.34 VM check (finding 4): a 44-byte CLAUDE.md read 0.0 KB.
    expect(sizeText(44)).toBe('44 B')
    expect(sizeText(0)).toBe('0 B')
    expect(sizeText(1023)).toBe('1023 B')
    expect(sizeText(1024)).toBe('1.0 KB')
    expect(countText(1234567)).toBe('1,234,567')
    expect(plural(1, 'note')).toBe('1 note')
    expect(plural(2, 'note')).toBe('2 notes')
    const at = new Date(2026, 11, 10, 9, 5).getTime()
    expect(clockText(at, at + 60_000)).toBe('09:05')
    expect(clockText(at, at + 2 * 86_400_000)).toBe('10 Dec 09:05')
  })

  it('every word on the page is a state or a short action: none is a sentence', () => {
    const words = Object.values(MEMORY_WORDS).flatMap((v) => (Array.isArray(v) ? v : [v])) as string[]
    for (const w of words) {
      expect(w.split(' ').length, w).toBeLessThanOrEqual(3)
      expect(w, w).not.toMatch(/[.!?]$/)
    }
  })
})

describe('an opened project\'s files', () => {
  it('its rules files, MEMORY.md, each note and each folder in the memory folder, with their paths', () => {
    expect(fileRows(HERE_READ, APP).map((r) => [r.kind, r.name, r.path])).toEqual([
      ['rules', 'CLAUDE.md', 'C:\\work\\app\\CLAUDE.md'],
      ['agents', 'AGENTS.md', 'C:\\work\\app\\AGENTS.md'],
      ['index', 'MEMORY.md', `${APP.memoryDir}\\MEMORY.md`],
      ['note', 'alpha.md', `${APP.memoryDir}\\alpha.md`],
      ['note', 'beta.md', `${APP.memoryDir}\\beta.md`],
      ['note', 'gamma-plan.md', `${APP.memoryDir}\\gamma-plan.md`],
      ['folder', 'archive\\', `${APP.memoryDir}\\archive`],
    ])
  })

  it('a project left behind lists no rules files', () => {
    expect(fileRows(HERE_READ, { ...OLD, claude: { lines: 1, bytes: 1 } }).map((r) => r.kind)).toEqual([])
  })
})

describe('Search', () => {
  const none = new Map<string, TreeSession[]>()
  it('an empty query finds everything', () => {
    const f = searchMachine(machine(), '  ', none)
    expect(f.shown).toBe(true)
    expect(f.global).toBe(true)
    expect([...f.projects.keys()]).toEqual(HERE_READ.projects.map((p) => p.key))
  })

  it('a note\'s name finds its project, narrowed to that file', () => {
    const f = searchMachine(machine(), 'GAMMA', none)
    expect(f.shown).toBe(true)
    expect(f.global).toBe(false)
    expect([...f.projects.entries()]).toEqual([['C--work-app', new Set(['gamma-plan.md'])]])
  })

  it('a project\'s name, or a running session\'s name there, finds it whole', () => {
    expect(searchMachine(machine(), 'app2', none).projects.get('C--work-app2')).toBeNull()
    const running = new Map([['C--work-old', [session('Night build', '', 0)]]])
    expect(searchMachine(machine(), 'night', running).projects.get('C--work-old')).toBeNull()
  })

  it('the global rules by name; the machine by its name finds all of it', () => {
    expect(searchMachine(machine(), 'claude.md', none).global).toBe(true)
    expect(searchMachine(machine(), 'this comp', none).projects.size).toBe(4)
  })

  it('nothing found: the card is not shown; a machine not read is found by its name only', () => {
    expect(searchMachine(machine(), 'zzz', none)).toEqual({ shown: false, global: false, projects: new Map() })
    const off = machine({ id: 'd', name: 'Build box', here: false, state: 'not-connected', read: null })
    expect(searchMachine(off, 'alpha', none).shown).toBe(false)
    expect(searchMachine(off, 'build', none).shown).toBe(true)
  })

  it('another machine gives no note names, so a note name finds nothing there', () => {
    const remote = machine({ id: 'd', name: 'Build box', here: false, read: { ...HERE_READ, projects: [{ ...APP, noteList: undefined }] } })
    expect(searchMachine(remote, 'gamma', none).shown).toBe(false)
  })
})

describe('Delete is offered on This computer\'s notes only, within the path bound', () => {
  const note = { kind: 'note' as const, path: `${APP.memoryDir}\\alpha.md` }
  it('a note here: yes', () => expect(mayDelete({ here: true }, note)).toBe(true))
  it('another machine\'s: no', () => expect(mayDelete({ here: false }, note)).toBe(false))
  it('a rules file, MEMORY.md or a folder: no', () => {
    for (const kind of ['rules', 'agents', 'index', 'folder'] as const) expect(mayDelete({ here: true }, { kind, path: note.path })).toBe(false)
  })
  it('a path past the bound: no', () => {
    expect(mayDelete({ here: true }, { kind: 'note', path: `C:\\${'x'.repeat(MEMORY_PATH_MAX)}.md` })).toBe(false)
  })
})
