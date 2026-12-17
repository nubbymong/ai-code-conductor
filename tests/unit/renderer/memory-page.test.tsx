// @vitest-environment jsdom
// The Memory page v2 (2.1.3-beta.34, lane MB; the approved mockup v2, canvas
// fd965bf6), drawn from readings: This computer's (memory:map) and another
// machine's through its session helper (machines:remote:memory, counts and
// sizes only), a machine whose helper is not connected, Used by from the
// running sessions only, Search, and the actions: Open, Reveal, Copy path and
// Delete (This computer's notes only, armed first, within the path bound).
// The bridge is a stand-in; nothing is read from disk.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { MemoryMachineRead, MemoryProject } from '../../../src/shared/memory-map'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { MEMORY_PATH_MAX } from '../../../src/shared/account-memories'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const ACCOUNTS: Record<string, { name: string; colour: string }> = {
  'p-work': { name: 'Work', colour: 'var(--blue)' },
  'p-home': { name: 'Home', colour: 'var(--green)' },
  'p-spare': { name: 'Spare', colour: 'var(--peach)' },
}
const rowAccounts = (_provider: string, id: string | undefined) => (id ? ACCOUNTS[id] : undefined)
vi.mock('../../../src/renderer/components/MachineRows', async (orig) => ({
  ...(await orig<typeof import('../../../src/renderer/components/MachineRows')>()),
  useRowAccounts: () => rowAccounts,
}))

const { default: MemoryPage } = await import('../../../src/renderer/components/MemoryPage')
const { PageHost } = await import('../../../src/renderer/components/PageHost')
const { forgetMemoryReadings } = await import('../../../src/renderer/components/memory/useMemoryMap')
const { hydrateMemoryReadTimes } = await import('../../../src/renderer/components/memory/memory-read-times')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

/** A provider whose sessions load other memory than Claude Code's. */
const OTHER_PROVIDER = PROVIDER_IDS.find((id) => id !== 'claude')!
const MEM = 'C:\\Users\\dev\\.claude\\projects'
const project = (over: Partial<MemoryProject> & Pick<MemoryProject, 'key' | 'path' | 'name'>): MemoryProject => ({
  gone: false, memoryDir: `${MEM}\\${over.key}\\memory`, notes: 0, inIndex: 0, noteBytes: 0, ...over,
})
const LONG_NOTE = `${'x'.repeat(MEMORY_PATH_MAX)}.md`
const HERE_READ: MemoryMachineRead = {
  sep: '\\', globalPath: 'C:\\Users\\dev\\.claude\\CLAUDE.md', global: { lines: 2, bytes: 40 }, truncated: false, at: Date.now(),
  projects: [
    project({
      key: 'C--work-app', path: 'C:\\work\\app', name: 'app', git: true, notes: 3, inIndex: 2, noteBytes: 60,
      claude: { lines: 2, bytes: 20, path: 'C:\\work\\app\\CLAUDE.md' }, agents: { lines: 3, bytes: 30, path: 'C:\\work\\app\\AGENTS.md', load: 'off' },
      index: { lines: 185, bytes: 900 },
      noteList: [{ name: 'alpha.md', bytes: 10, inIndex: true }, { name: 'beta.md', bytes: 20, inIndex: true }, { name: 'gamma-plan.md', bytes: 30, inIndex: false }],
      subFolders: [{ name: 'archive', files: 2, bytes: 3 }],
    }),
    project({
      key: 'C--work-app2', path: 'C:\\work\\app2', name: 'app2', notes: 1, inIndex: 0, noteBytes: 5,
      claude: { lines: 1, bytes: 9, path: 'C:\\work\\app2\\CLAUDE.md' }, agents: { lines: 1, bytes: 9, path: 'C:\\work\\app2\\AGENTS.md', load: 'imported' },
      index: { lines: 10, bytes: 30 * 1024 }, noteList: [{ name: LONG_NOTE, bytes: 5, inIndex: false }],
    }),
    project({ key: 'C--work-old', path: 'C:\\work\\old', name: 'old', gone: true, notes: 1, inIndex: 1, noteBytes: 4, index: { lines: 1, bytes: 9 }, noteList: [{ name: 'kept.md', bytes: 4, inIndex: true }] }),
  ],
}
const DID = 'a'.repeat(32)
const DID2 = 'b'.repeat(32)
const REMOTE_READ: MemoryMachineRead = {
  sep: '/', globalPath: '~/.claude/CLAUDE.md', global: { lines: 28, bytes: 1946 }, truncated: false, at: Date.now(),
  projects: [project({ key: '-home-dev-code-infra', path: '~/code/infra', name: 'infra', memoryDir: '~/.claude/projects/-home-dev-code-infra/memory', notes: 61, inIndex: 55, noteBytes: 214300, index: { lines: 88, bytes: 9626 }, claude: { lines: 64, bytes: 3174 } })],
}
const view = (did: string, name: string, checked: boolean) => ({ did, name, kind: 'linux', checked, target: `dev@${name}:22` })

const session = (id: string, over: Record<string, unknown>) => ({
  id, label: id, provider: undefined, profileId: undefined, ptyExited: false, neverStarted: false, shellOnly: false, sessionType: 'local', workingDirectory: '', ...over,
})
const SESSIONS = [
  session('s-work', { workingDirectory: 'C:\\work\\app\\src', profileId: 'p-work', customName: 'App work' }),
  session('s-exited', { workingDirectory: 'C:\\work\\app2', profileId: 'p-home', ptyExited: true }),
  session('s-other', { workingDirectory: 'C:\\work\\app2', profileId: 'p-spare', provider: OTHER_PROVIDER }),
  session('s-none', { workingDirectory: 'C:\\work\\app', profileId: undefined }),
  session('s-never', { workingDirectory: 'C:\\work\\app2', profileId: 'p-home', neverStarted: true }),
  session('s-remote', { sessionType: 'ssh', remoteDid: DID, sshConfig: { host: 'build', port: 22, username: 'dev', remotePath: '/home/dev/code/infra' }, profileId: 'p-home' }),
]

let container: HTMLDivElement
let root: Root
let api: {
  map: ReturnType<typeof vi.fn>; open: ReturnType<typeof vi.fn>; reveal: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>
  remote: ReturnType<typeof vi.fn>; copy: ReturnType<typeof vi.fn>; load: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn>
}
const jump = vi.fn()

beforeEach(() => {
  forgetMemoryReadings()
  api = {
    map: vi.fn(async () => ({ ok: true, read: HERE_READ })),
    open: vi.fn(async () => true),
    reveal: vi.fn(async () => true),
    delete: vi.fn(async () => {}),
    remote: vi.fn(async (did: string) => (did === DID ? { ok: true, read: REMOTE_READ } : { ok: false, why: 'not-read' })),
    copy: vi.fn(async () => {}),
    load: vi.fn(async () => {}),
    save: vi.fn(async () => true),
  }
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = { memory: { map: api.map, open: api.open, reveal: api.reveal, delete: api.delete }, machines: { remote: { memory: api.remote } }, config: { save: api.save } }
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: api.copy }, configurable: true })
  useSessionStore.setState({ sessions: SESSIONS as never })
  useAccountProfilesStore.setState({ profiles: [{ id: 'p-work', createdAt: 1 }, { id: 'p-home', createdAt: 2 }, { id: 'p-spare', createdAt: 3 }] as never })
  useHostAccountsStore.setState({ machines: [view(DID, 'build', true), view(DID2, 'pi', true)] as never, byDid: {}, load: api.load as never })
  jump.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  delete (window as any).electronAPI
})

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
async function render() {
  await act(async () => { root.render(<MemoryPage onJumpToSession={jump} />) })
  await settle()
}
const $ = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const text = (id: string) => $(id)?.textContent ?? null
const click = (el: Element | null) => act(async () => { (el as HTMLElement).click() })
const P = (key: string, m = 'here') => `memory-project-${m}-${key}`
const chips = (id: string) => Array.from($(id)!.querySelectorAll('[data-testid="memory-account"]')).map((c) => c.getAttribute('aria-label'))

describe('the tree from the readings', () => {
  it('This computer: global rules shared by all its accounts, one row per project, the index against its limit, AGENTS.md not loaded, a project left behind', async () => {
    await render()
    expect(api.map).toHaveBeenCalledTimes(1)
    expect(text('memory-machine-here-state')).toMatch(/^Read \d\d:\d\d$/)
    expect(text('memory-machine-here-facts')).toBe('3 projects5 notes')
    expect(text('memory-machine-here-share')).toBe('All 3 accounts')
    expect(text(`${P('C--work-app')}-notes`)).toBe('3')
    expect(text(`${P('C--work-app')}-meter-word`)).toBe('Near limit')
    expect($(`${P('C--work-app')}-meter`)!.getAttribute('data-band')).toBe('red')
    expect($(`${P('C--work-app')}-row`)!.querySelector('[data-testid="memory-agents-off"]')!.textContent).toBe('Not loaded')
    expect(text(`${P('C--work-app2')}-meter-word`)).toBe('Over limit')
    expect($(`${P('C--work-app2')}-row`)!.querySelector('[data-testid="memory-agents-off"]')).toBeNull()
    expect(text(`${P('C--work-old')}-gone`)).toBe('Left behind')
    expect($(`${P('C--work-old')}-row`)!.textContent).not.toContain('CLAUDE.md')
  })

  it('the first project opens on its files: In index and Not in index, the notes two at a time, the folder, each row\'s actions', async () => {
    await render()
    const app = P('C--work-app')
    expect($(app)!.getAttribute('data-open')).toBe('')
    expect(text(`${app}-in`)).toBe('2')
    expect(text(`${app}-out`)).toBe('1')
    expect(text(`${app}-note-0`)).toContain('alpha.md')
    expect(text(`${app}-note-0`)).toContain('In index')
    expect($(`${app}-note-2`)).toBeNull()
    await click($(`${app}-more`))
    expect(text(`${app}-note-2`)).toContain('gamma-plan.md')
    expect(text(`${app}-note-2`)).toContain('Not in index')
    expect(text(`${app}-folder-0`)).toContain('archive\\')
    expect($(`${app}-index`)!.getAttribute('data-path')).toBe(`${MEM}\\C--work-app\\memory\\MEMORY.md`)
    for (const a of ['open', 'reveal', 'copy', 'delete']) expect($(`${app}-note-0-${a}`), a).not.toBeNull()
    expect($(`${app}-index-delete`)).toBeNull()
    expect($(`${app}-rules-delete`)).toBeNull()
  })

  it('another machine, read through its helper: counts only, no note by name, Copy path only', async () => {
    await render()
    expect(api.remote).toHaveBeenCalledWith(DID)
    const m = `memory-machine-${DID}`
    expect(text(`${m}-facts`)).toBe('Session helper1 project61 notes')
    expect(text(`${m}-share`)).toBe('1 account')
    const infra = P('-home-dev-code-infra', DID)
    expect($(infra)!.getAttribute('data-open')).toBeNull()
    await click($(`${infra}-row`))
    expect(text(`${infra}-in`)).toBe('55')
    expect(text(`${infra}-out`)).toBe('6')
    expect($(`${infra}-note-0`)).toBeNull()
    expect($(`${infra}-summary`)!.getAttribute('data-path')).toBe('~/.claude/projects/-home-dev-code-infra/memory')
    expect($(`${infra}-index-copy`)).not.toBeNull()
    for (const a of ['open', 'reveal', 'delete']) expect($(`${infra}-index-${a}`), a).toBeNull()
    expect($(`${m}-global-open`)).toBeNull()
    expect($(`${m}-global-copy`)).not.toBeNull()
  })

  it('the last read time outlives a restart: the config\'s times are read back at start, and each reading that lands is saved', async () => {
    const earlier = new Date(2025, 11, 8, 21, 14).getTime()
    hydrateMemoryReadTimes({ [DID]: earlier, 'not-a-machine': 5, [DID2]: 'soon' })
    useHostAccountsStore.setState({ machines: [view(DID, 'build', false), view(DID2, 'pi', false)] as never })
    await render()
    expect(text(`memory-machine-${DID}-facts`)).toBe('Helper not connectedLast read 8 Dec 21:14')
    expect(text(`memory-machine-${DID2}-facts`)).toBe('Helper not connected')
    await act(async () => { await new Promise((r) => setTimeout(r, 350)) })
    expect(api.save).toHaveBeenCalledWith('memoryReads', { [DID]: earlier, here: HERE_READ.at })
  })

  it('a reading a bound cut short says Partial on its card; a whole one does not', async () => {
    api.remote.mockImplementation(async (did: string) => (did === DID ? { ok: true, read: { ...REMOTE_READ, truncated: true } } : { ok: false, why: 'not-read' }))
    await render()
    expect(text(`memory-machine-${DID}-partial`)).toBe('Partial')
    expect($('memory-machine-here-partial')).toBeNull()
  })

  it('a machine that does not answer is Not read; one whose helper is not connected is not asked, and shows when it was last read', async () => {
    await render()
    expect(text(`memory-machine-${DID2}-state`)).toBe('Not read')
    expect(text(`memory-machine-${DID2}-facts`)).toBe('No answer')
    act(() => { root.unmount() })
    root = createRoot(container)
    useHostAccountsStore.setState({ machines: [view(DID, 'build', false)] as never })
    api.remote.mockClear()
    await render()
    expect(api.remote).not.toHaveBeenCalled()
    const m = `memory-machine-${DID}`
    expect(text(`${m}-state`)).toBe('Not read')
    expect(text(`${m}-facts`)).toMatch(/^Helper not connectedLast read \d\d:\d\d$/)
    expect($(`${m}-global`)).toBeNull()
  })
})

describe('Used by: the accounts of the sessions running now, nothing else', () => {
  it('an exited tab, one never started and another CLI\'s tab add nothing; a tab with no account adds a session but no account', async () => {
    await render()
    const app = P('C--work-app')
    expect(chips(`${app}-used-by`)).toEqual(['Work'])
    expect(Array.from($(`${app}-sessions`)!.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))).toEqual(['App work', 's-none'])
    expect(chips(`${P('C--work-app2')}-used-by`)).toEqual([])
    expect($(`${P('C--work-app2')}-sessions`)!.children).toHaveLength(0)
    expect(chips(`${P('-home-dev-code-infra', DID)}-used-by`)).toEqual(['Home'])
  })

  it('a session chip opens its tab, and leaves its project as it was', async () => {
    await render()
    await click($('memory-session-s-work'))
    expect(jump).toHaveBeenCalledWith('s-work')
    expect($(P('C--work-app'))!.getAttribute('data-open')).toBe('')
  })
})

describe('Search', () => {
  const search = async (q: string) => {
    const input = $('memory-search-input') as HTMLInputElement
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      set.call(input, q)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  it('a note\'s name: only its project, opened on that file', async () => {
    await render()
    await search('gamma')
    const app = P('C--work-app')
    expect($(app)!.getAttribute('data-open')).toBe('')
    expect(text(`${app}-note-0`)).toContain('gamma-plan.md')
    expect($(`${app}-note-1`)).toBeNull()
    expect($(`${app}-rules`)).toBeNull()
    expect($(P('C--work-app2'))).toBeNull()
    expect($(`memory-machine-${DID}`)).toBeNull()
  })

  it('a project closed by hand opens when a search finds a file in it; closed again during that search it stays closed; cleared, it is as it was', async () => {
    await render()
    const app = P('C--work-app')
    await click($(`${app}-row`))
    expect($(app)!.getAttribute('data-open')).toBeNull()
    await search('gamma')
    expect($(app)!.getAttribute('data-open')).toBe('')
    await click($(`${app}-row`))
    expect($(app)!.getAttribute('data-open')).toBeNull()
    await search('')
    expect($(app)!.getAttribute('data-open')).toBeNull()
  })

  it('"N more" under a found project shows all for that search only; another search shows its first few again', async () => {
    const notes = Array.from({ length: 8 }, (_, i) => ({ name: `note-${i + 1}.md`, bytes: 1, inIndex: false }))
    const big = project({ key: 'C--work-big', path: 'C:\\work\\big', name: 'big', git: true, notes: 8, inIndex: 0, noteBytes: 8, noteList: notes })
    api.map.mockResolvedValue({ ok: true, read: { ...HERE_READ, projects: [big] } })
    await render()
    const b = P('C--work-big')
    await search('note-')
    expect($(`${b}-note-4`)).not.toBeNull()
    expect($(`${b}-note-5`)).toBeNull()
    expect(text(`${b}-more`)).toBe('3 more')
    await click($(`${b}-more`))
    expect($(`${b}-note-7`)).not.toBeNull()
    expect($(`${b}-more`)).toBeNull()
    await search('note')
    expect($(`${b}-note-5`)).toBeNull()
    expect(text(`${b}-more`)).toBe('3 more')
  })

  it('nothing found: No match; Escape clears it', async () => {
    await render()
    await search('zzz')
    expect(text('memory-no-match')).toBe('No match')
    await act(async () => { $('memory-search-input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect($('memory-no-match')).toBeNull()
    expect($(P('C--work-app2'))).not.toBeNull()
  })
})

describe('the actions', () => {
  it('Open and Reveal ask main with the row\'s path; a refusal shows Failed', async () => {
    await render()
    const app = P('C--work-app')
    await click($(`${app}-rules-open`))
    expect(api.open).toHaveBeenCalledWith('C:\\work\\app\\CLAUDE.md')
    await click($(`${app}-summary-reveal`))
    expect(api.reveal).toHaveBeenCalledWith(`${MEM}\\C--work-app\\memory`)
    api.open.mockResolvedValueOnce(false)
    await click($(`${app}-index-open`))
    await settle()
    expect(text(`${app}-index-open`)).toBe('Failed')
  })

  it('Copy path copies the row\'s path and says Copied', async () => {
    await render()
    await click($(`${P('C--work-app')}-note-1-copy`))
    await settle()
    expect(api.copy).toHaveBeenCalledWith(`${MEM}\\C--work-app\\memory\\beta.md`)
    expect(text(`${P('C--work-app')}-note-1-copy`)).toBe('Copied')
  })

  it('Delete: the first press arms it, the second deletes that note, and This computer is read again', async () => {
    await render()
    const del = `${P('C--work-app')}-note-0-delete`
    await click($(del))
    expect(text(del)).toBe('Confirm')
    expect(api.delete).not.toHaveBeenCalled()
    await click($(del))
    expect(api.delete).toHaveBeenCalledWith(`${MEM}\\C--work-app\\memory\\alpha.md`)
    await act(async () => { await new Promise((r) => setTimeout(r, 300)) })
    expect(api.map).toHaveBeenCalledTimes(2)
    expect(text(`${P('C--work-app')}-notes`)).toBe('2')
  })

  it('a note deleted while a reading runs stays out when that reading lands, and the reading after it is shown', async () => {
    await render()
    const app = P('C--work-app')
    const lands: Array<(v: unknown) => void> = []
    const later = () => new Promise((r) => { lands.push(r) })
    api.map.mockImplementationOnce(later).mockImplementationOnce(later)
    // Refresh: This computer's reading begins, and is still running when the Delete is done.
    await click($('memory-refresh'))
    const del = `${app}-note-0-delete`
    await click($(del))
    await click($(del))
    await act(async () => { await new Promise((r) => setTimeout(r, 300)) })
    expect(api.map).toHaveBeenCalledTimes(3)
    expect(text(`${app}-notes`)).toBe('2')
    // The reading that began before the Delete lands with alpha.md still in it.
    await act(async () => { lands[0]({ ok: true, read: { ...HERE_READ, at: Date.now() - 60_000 } }) })
    await settle()
    expect(text(`${app}-notes`)).toBe('2')
    expect(text(`${app}-note-0`)).toContain('beta.md')
    // The one after it has it out, with one note more found since.
    const [appRead, ...rest] = HERE_READ.projects
    const after = { ...appRead, notes: 3, noteList: [appRead.noteList![1], appRead.noteList![2], { name: 'delta.md', bytes: 1, inIndex: false }] }
    await act(async () => { lands[1]({ ok: true, read: { ...HERE_READ, at: Date.now(), projects: [after, ...rest] } }) })
    await settle()
    expect(text(`${app}-notes`)).toBe('3')
  })

  it('leaving an armed Delete disarms it', async () => {
    await render()
    const del = `${P('C--work-app')}-note-0-delete`
    await click($(del))
    await act(async () => { $(del)!.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
    expect(text(del)).toBe('Delete')
    await click($(del))
    expect(api.delete).not.toHaveBeenCalled()
  })

  it('no Delete for a note whose path is past the bound', async () => {
    await render()
    const app2 = P('C--work-app2')
    await click($(`${app2}-row`))
    expect(text(`${app2}-note-0`)).toContain(LONG_NOTE.slice(0, 20))
    expect($(`${app2}-note-0-copy`)).not.toBeNull()
    expect($(`${app2}-note-0-delete`)).toBeNull()
  })

  it('Refresh reads every machine again', async () => {
    await render()
    await click($('memory-refresh'))
    await settle()
    expect(api.map).toHaveBeenCalledTimes(2)
    expect(api.load).toHaveBeenCalledTimes(2)
    expect(api.remote).toHaveBeenCalledTimes(4)
  })
})

// A page that is hidden has every timer let go (PageHost); a word that stands in
// for a button's own for a moment, and a Delete armed for a few seconds, are
// finished at the hide, not left as they were when the page comes back.
describe('hidden and shown again in the page host', () => {
  const inHost = (shown: boolean) => act(async () => { root.render(<PageHost shown={shown}><MemoryPage onJumpToSession={jump} /></PageHost>) })

  it('Copied does not stay on the button', async () => {
    await inHost(true)
    await settle()
    const copy = `${P('C--work-app')}-note-1-copy`
    await click($(copy))
    await settle()
    expect(text(copy)).toBe('Copied')
    await inHost(false)
    await settle()
    await inHost(true)
    await settle()
    expect(text(copy)).not.toBe('Copied')
  })

  it('an armed Delete is not left armed: the second press after a long absence does not delete', async () => {
    await inHost(true)
    await settle()
    const del = `${P('C--work-app')}-note-0-delete`
    await click($(del))
    expect(text(del)).toBe('Confirm')
    await inHost(false)
    await settle()
    await inHost(true)
    await settle()
    expect(text(del)).not.toBe('Confirm')
    await click($(del))
    expect(api.delete, 'one press after coming back only arms it').not.toHaveBeenCalled()
  })
})
