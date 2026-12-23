// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (#847): the strip's mode pill, and Codex's mode control under
 * it. What the pill says is what the session's record says it may do
 * (session.rights); a pick types Codex's own /permissions line through main's
 * door, on the user's press alone; a mode with no command waits for a
 * restart. Red on 9c42385f0 (the strip has no pill of this part, and the
 * member only saves the choice for the next start).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logError: () => {}, logWarn: () => {}, logDebug: () => {} }))

let record: any = null
const updates: Array<Record<string, unknown>> = []
vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const updateSession = (_id: string, patch: Record<string, unknown>) => { updates.push(patch); record = { ...record, ...patch } }
  const state = () => ({ sessions: record ? [record] : [], activeSessionId: record?.id ?? null, updateSession })
  return { useSessionStore: Object.assign((sel: any) => sel(state()), { getState: state }) }
})

const submitCommand = vi.fn((..._args: unknown[]) => Promise.resolve({ delivered: true } as { delivered: boolean; reason?: string }))
;(globalThis as any).window.electronAPI = { pty: { submitCommand, write: vi.fn() } }

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { getRendererProvider } = await import('../../../src/renderer/providers/core')
const { ModeControl } = await import('../../../src/renderer/components/strip/ModeControl')
const { codexControlLine } = await import('../../../src/main/providers/codex/run-screen-doors')
import type { Session, SessionModeControl } from '../../../src/renderer/stores/sessionStore'
import type { RunRights } from '../../../src/shared/types'

composeRendererProviders()
const control = () => getRendererProvider('codex').modeControl as SessionModeControl

const rights = (over: Partial<RunRights> = {}): RunRights => ({ sandbox: 'workspace', asks: 'on-request', reviewer: 'user', ...over })
const codex = (over: Partial<Session> = {}): Session => ({
  id: 's-1', label: 't', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'codex', model: 'codex',
  createdAt: 1000, launchedCliVersion: '0.179.0', launchedCodexPreset: 'standard', codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
  ...over,
} as Session)

describe("Codex's mode control: what a pick does (#847)", () => {
  const keep = (p: string) => ({ codexOptions: { model: 'gpt-5.5', permissionsPreset: p } })
  const asked = (mode: string) => ({ n: expect.any(Number), mode, goes: 'typing' })

  it('a running Codex 0.164.0 or later takes the exact line of each mode, one main types', () => {
    const line = (id: string) => control().apply(codex(), id)
    const is = (l: string, mode: string, more: Record<string, unknown> = {}, note?: string) =>
      ({ kind: 'line', line: l, pick: expect.any(Number), before: { modePick: asked(mode), ...more }, ...(note ? { note } : {}) })
    // A pick that narrows is kept at once; one that does not is kept once it was typed (answered).
    expect(line('read-only')).toEqual(is('/permissions :read-only', 'read-only', keep('read-only'), 'Read-only from the next message'))
    expect(line('standard')).toEqual(is('/permissions :workspace', 'standard', {}, 'Standard from the next message'))
    expect(line('plan')).toEqual({ ...is('/permissions :read-only', 'plan', keep('plan'), 'Plan mode from the next message'), then: '/plan' })
    expect(line('approve-for-me')).toEqual(is('/permissions :approve-for-me', 'approve-for-me', {}, 'Approve for me from the next message'))
    // Unrestricted is not kept: the tab is marked, and Codex asks.
    expect(line('unrestricted')).toEqual(is('/permissions :danger-full-access', 'unrestricted', { fullAccessGiven: true }, 'Confirm in Codex'))
    // Each pick is named apart from the last.
    expect((line('standard') as { pick: number }).pick).not.toBe((line('standard') as { pick: number }).pick)
    // Main's door takes every one of them, and nothing else is typed.
    for (const id of ['read-only', 'standard', 'plan', 'approve-for-me', 'unrestricted']) {
      const a = line(id) as { line: string; then?: string }
      for (const l of [a.line, a.then]) if (l !== undefined) expect(codexControlLine(l), l).not.toBeNull()
    }
  })

  it('Default and Auto have no command: they are saved for the next start', () => {
    for (const id of ['default', 'auto']) {
      expect(control().apply(codex(), id)).toEqual({ kind: 'nextStart', save: { ...keep(id), modePick: { n: expect.any(Number), mode: id, goes: 'nextStart' } } })
    }
  })

  it("Auto's row says why it needs a restart", () => {
    const hint = (s: Session, id: string) => control().modes(s).find((m) => m.id === id)!.hint
    expect(hint(codex(), 'auto')).toContain('Needs a restart: Codex has no command for it in a session')
    expect(hint(codex({ ptyExited: true }), 'auto')).not.toContain('Needs a restart')
    expect(control().current(codex({ codexOptions: { permissionsPreset: 'auto' } })).title).toBe('As started. A restart gives Auto')
  })

  it('a version older than 0.164.0, or not known, opens /permissions for a mode with a line', () => {
    for (const v of ['0.163.9', undefined]) {
      expect(control().apply(codex({ launchedCliVersion: v }), 'read-only'), String(v)).toEqual({ kind: 'picker' })
      expect(control().apply(codex({ launchedCliVersion: v }), 'unrestricted'), String(v)).toEqual({ kind: 'picker' })
      // A mode with no command is still the next start's.
      expect(control().apply(codex({ launchedCliVersion: v }), 'auto').kind).toBe('nextStart')
    }
  })

  it('a tab with no running session saves every pick for the next start', () => {
    for (const id of ['read-only', 'standard', 'plan', 'approve-for-me', 'unrestricted']) {
      expect(control().apply(codex({ ptyExited: true }), id).kind, id).toBe('nextStart')
    }
  })

  it('Default picked while the record shows no sandbox marks the tab as one that restarts as Standard', () => {
    const full = codex({ rights: { conv: rights({ sandbox: 'none', asks: 'never' }) } })
    expect(control().apply(full, 'default')).toMatchObject({ kind: 'nextStart', save: { fullAccessGiven: true } })
    // The conversation's counts beside a running turn's: it is what a resume gives back.
    const both = codex({ rights: { turn: rights(), conv: rights({ sandbox: 'none', asks: 'never' }) } })
    expect(control().apply(both, 'default')).toMatchObject({ save: { fullAccessGiven: true } })
    expect(control().apply(codex({ rights: { conv: rights() } }), 'default')).not.toHaveProperty('save.fullAccessGiven')
  })

  it('Default picked while the mode is not known marks the tab as one that restarts as Standard too', () => {
    for (const unknown of [{ unknown: true as const }, { conv: rights(), unknown: true as const }]) {
      expect(control().apply(codex({ rights: unknown }), 'default'), JSON.stringify(unknown)).toMatchObject({ kind: 'nextStart', save: { fullAccessGiven: true } })
    }
    // Another pick is not marked for it.
    expect(control().apply(codex({ rights: { unknown: true }, ptyExited: true }), 'read-only')).not.toHaveProperty('save.fullAccessGiven')
  })
})

describe("Codex's mode control: what the pill says (#847)", () => {
  it('reads the record, not the choice kept for the tab: the turn while one runs, the conversation otherwise', () => {
    expect(control().current(codex({ rights: { conv: rights({ sandbox: 'read-only' }) } }))).toMatchObject({ id: 'read-only', label: 'Read-only', from: 'session' })
    expect(control().current(codex({ rights: { turn: rights({ asks: 'never' }), conv: rights({ sandbox: 'read-only' }) } }))).toMatchObject({ id: 'auto', label: 'Auto', tone: 'danger' })
    expect(control().current(codex({ rights: { conv: rights({ reviewer: 'assistant' }) } }))).toMatchObject({ id: 'approve-for-me', label: 'Approve for me' })
  })

  it('with nothing written yet it is the mode the run was started with', () => {
    const full = { codexOptions: { permissionsPreset: 'unrestricted' as const }, launchedCodexPreset: 'unrestricted' as const }
    expect(control().current(codex(full))).toMatchObject({ label: 'Unrestricted', tone: 'danger', from: 'launch', title: 'As started' })
    // A pick made since says what a restart gives, before anything is written too.
    expect(control().current(codex({ launchedCodexPreset: 'unrestricted' })).title).toBe('As started. A restart gives Standard')
    expect(control().current(codex({ rights: { unknown: true } }))).toMatchObject({ id: null, label: 'Not known' })
    // The conversation's setting is read and the running turn is not: the pill does not name the setting as what runs.
    expect(control().current(codex({ rights: { conv: rights({ sandbox: 'read-only' }), unknown: true } }))).toMatchObject({ id: null, label: 'Not known' })
  })

  it('a mode not known says how it becomes known, on this computer or another', () => {
    for (const over of [{}, { sessionType: 'ssh' as const }, { launchedCodexPreset: undefined }]) {
      expect(control().current(codex({ ...over, rights: { unknown: true } })).title, JSON.stringify(over)).toMatch(/^Not known yet\. A restart shows it(\. |$)/)
    }
    // On Default there is nothing more to say: these are all the words.
    expect(control().current(codex({ codexOptions: { permissionsPreset: 'default' }, launchedCodexPreset: 'default', rights: { unknown: true } })).title).toBe('Not known yet. A restart shows it')
  })

  it('rights of no named mode are Custom, in the danger tone without a sandbox, with both in the title', () => {
    const now = control().current(codex({ rights: { conv: rights({ sandbox: 'none', asks: 'on-request' }) } }))
    expect(now).toMatchObject({ id: null, label: 'Custom', tone: 'danger' })
    expect(now.title).toContain('Sandbox: none. Approvals: on request')
    const wider = control().current(codex({ rights: { conv: rights({ wider: true }) } }))
    expect(wider.label).toBe('Custom')
    expect(wider.tone).toBeUndefined()
  })

  it('Plan mode never names rights wider than read-only alone', () => {
    const plan = { model: null, level: null, planMode: true } as unknown as Session['codexFooter']
    expect(control().current(codex({ codexFooter: plan, rights: { conv: rights({ sandbox: 'read-only' }) } })).label).toBe('Plan mode')
    const over = control().current(codex({ codexFooter: plan, rights: { conv: rights({ sandbox: 'none', asks: 'never' }) } }))
    expect(over).toMatchObject({ label: 'Unrestricted, Plan mode', tone: 'danger' })
    expect(over.title).toContain('Shift+Tab leaves Plan mode')
    // The record's own word of Plan mode, where the footer is not shown.
    expect(control().current(codex({ rights: { conv: rights({ sandbox: 'read-only', plan: true }) } })).label).toBe('Plan mode')
  })

  it('says what a restart does where it differs from what runs', () => {
    const wider = control().current(codex({ codexOptions: { permissionsPreset: 'read-only' }, rights: { conv: rights() } }))
    expect(wider.title).toContain('A restart gives Read-only')
    const onDefault = control().current(codex({ codexOptions: { permissionsPreset: 'default' }, launchedCodexPreset: 'default', rights: { conv: rights() } }))
    expect(onDefault.title).toContain("A restart takes config.toml's sandbox")
    const given = control().current(codex({ codexOptions: { permissionsPreset: 'default' }, launchedCodexPreset: 'default', fullAccessGiven: true }))
    expect(given.title).toContain('This conversation restarts as Standard')
    // A Custom reading says it too, also where the kept mode has the same sandbox; Default keeps its own words.
    expect(control().current(codex({ rights: { conv: rights({ wider: true }) } })).title).toContain('A restart gives Standard')
    expect(control().current(codex({ codexOptions: { permissionsPreset: 'default' }, launchedCodexPreset: 'default', rights: { conv: rights({ wider: true }) } })).title).not.toContain('A restart gives')
  })
})

describe("Codex's mode control: Plan mode and Default's words (#847)", () => {
  it('with Auto picked on a Standard session the title says once what a restart gives', () => {
    const picked = { codexOptions: { permissionsPreset: 'auto' as const }, modePick: { n: 1, mode: 'auto', goes: 'nextStart' as const } }
    expect(control().current(codex({ ...picked, rights: { conv: rights() } }))).toMatchObject({ label: 'Standard', restart: true, title: 'A restart gives Auto' })
    expect(control().current(codex(picked)).title).toBe('As started. A restart gives Auto')
    // Where the pill already reads Auto, nothing else in the title says a restart is needed.
    expect(control().current(codex({ ...picked, rights: { conv: rights({ asks: 'never' }) } }))).toMatchObject({ label: 'Auto', restart: true, title: 'Restart session to apply' })
  })

  it("the footer decides on Plan mode where it was read; a running turn's own plan stands", () => {
    const off = { model: null, level: null, planMode: false } as unknown as Session['codexFooter']
    const planned = rights({ sandbox: 'read-only', plan: true })
    expect(control().current(codex({ codexFooter: off, rights: { conv: planned } })).label).toBe('Read-only')
    expect(control().current(codex({ codexFooter: off, rights: { turn: planned, conv: planned } })).label).toBe('Plan mode')
    expect(control().current(codex({ rights: { conv: planned } })).label).toBe('Plan mode')
  })

  it('on Default the title says what a restart takes: full access stays on a Codex that keeps it', () => {
    const full = rights({ sandbox: 'none', asks: 'never' })
    const on = (over: Partial<Session>) => control().current(codex({ codexOptions: { permissionsPreset: 'default' }, launchedCodexPreset: 'default', rights: { conv: full }, ...over })).title
    for (const launchedCliVersion of ['0.160.0', '0.179.0', undefined]) expect(on({ launchedCliVersion }), String(launchedCliVersion)).toBe('A restart keeps full access')
    expect(on({ launchedCliVersion: '0.155.1' })).toBe("A restart takes config.toml's sandbox")
    // One the app gave full access restarts as Standard, and says that alone.
    expect(on({ fullAccessGiven: true })).toBe('This conversation restarts as Standard')
    // The conversation's setting is what a resume gives back, not a running turn's.
    expect(on({ rights: { turn: full, conv: rights() } })).toBe("A restart takes config.toml's sandbox")
  })
})

describe("Codex's mode control: what the tab keeps once the record says it (#847)", () => {
  const observed = (over: Partial<Session>, was: Partial<Session> = {}) => control().observed!(codex(over), codex(was))
  const typed = (mode: string) => ({ n: 1, mode, goes: 'typed' as const })
  const kept = (p: string) => ({ codexOptions: { model: 'gpt-5.5', permissionsPreset: p } })
  const standard = { rights: { conv: rights() } }

  it('Unrestricted is kept only once the record shows it, and not on a No', () => {
    const pick = { modePick: typed('unrestricted') }
    expect(observed({ ...pick, ...standard }, { ...pick, ...standard })).toBeNull()
    expect(observed({ ...pick, rights: { conv: rights({ sandbox: 'none', asks: 'never' }) } }, { ...pick, ...standard })).toEqual({ ...kept('unrestricted'), modePick: undefined })
    // Codex's No writes nothing: the next turn begins without full access, and the pick is over. Nothing is kept.
    expect(observed({ ...pick, rights: { conv: rights(), turn: rights() } }, { ...pick, ...standard })).toEqual({ modePick: undefined })
  })

  // Codex asks before Unrestricted and the app cannot see the answer, so the pick's answer keeps nothing. Where the
  // conversation has it already, the record's next report says so, changed or not.
  it('Unrestricted picked while the conversation has it already: kept from the next report, not from the answer', () => {
    const full = { rights: { conv: rights({ sandbox: 'none', asks: 'never' }) } }
    const typing = { modePick: { n: 3, mode: 'unrestricted', goes: 'typing' as const }, ...full }
    expect(control().answered(codex(typing), 3, true)).toEqual({ modePick: { n: 3, mode: 'unrestricted', goes: 'typed' } })
    expect(observed(typing, typing)).toBeNull()
    const pick = { modePick: typed('unrestricted'), ...full }
    expect(observed(pick, pick)).toEqual({ ...kept('unrestricted'), modePick: undefined })
  })

  it('Approve for me is kept as itself', () => {
    expect(observed({ modePick: typed('approve-for-me'), rights: { conv: rights({ reviewer: 'assistant' }) } }, standard)).toEqual({ ...kept('approve-for-me'), modePick: undefined })
  })

  it('a mode typed in the tab is kept when it may do no more than the kept one; on Default, Default stays', () => {
    const readOnly = { rights: { conv: rights({ sandbox: 'read-only' }) } }
    expect(observed(readOnly, standard)).toEqual(kept('read-only'))
    expect(observed({ rights: { conv: rights({ sandbox: 'none', asks: 'never' }) } }, standard)).toBeNull()
    expect(observed({ codexOptions: { permissionsPreset: 'default' }, ...readOnly }, standard)).toBeNull()
    expect(observed({ rights: { conv: rights({ wider: true }) } }, standard)).toBeNull()
    // The same sandbox with another to let a step out: the user chose it in Codex, so it is kept.
    expect(observed({ rights: { conv: rights({ reviewer: 'assistant' }) } }, standard)).toEqual(kept('approve-for-me'))
  })

  it('an Approve for me the earlier report said too is not kept over a Standard with no pick on record', () => {
    const reviewed = { rights: { conv: rights({ reviewer: 'assistant' }) } }
    expect(observed(reviewed, reviewed)).toBeNull()
  })

  // A /permissions typed before this run's first record line was read is a change all the same: what may do less than
  // the kept choice is kept, whatever the run was started with.
  it('with no reading before it, a mode that may do less than the kept one is kept', () => {
    const on = (preset: 'unrestricted' | 'approve-for-me' | 'plan' | 'default') => ({ launchedCodexPreset: preset, ...kept(preset) })
    const readOnly = { rights: { conv: rights({ sandbox: 'read-only' }) } }
    const first = (over: Partial<Session>, start: Partial<Session> = {}) => observed({ ...start, ...over }, start)
    expect(first(readOnly, on('unrestricted'))).toEqual(kept('read-only'))
    expect(first(readOnly)).toEqual(kept('read-only'))
    expect(first(standard, on('unrestricted'))).toEqual(kept('standard'))
    expect(first(standard, on('approve-for-me'))).toEqual(kept('standard'))
    // More than the start's: not kept, and the pill says what a restart does.
    const reviewed = { rights: { conv: rights({ reviewer: 'assistant' }) } }
    expect(first(reviewed)).toBeNull()
    expect(control().current(codex(reviewed)).title).toContain('A restart gives Standard')
    // The first line of a start says what it was started with: Plan mode's read-only rights too.
    expect(first(readOnly, on('plan'))).toBeNull()
    // A start on Default has no mode of its own, and Default stays.
    expect(first(readOnly, on('default'))).toBeNull()
    // A kept choice that may do less than the record's stays.
    expect(observed({ ...on('unrestricted'), ...kept('read-only'), ...standard }, on('unrestricted'))).toBeNull()
  })

  it('the record says nothing over the kept choice when it was not read before, or its mode did not change', () => {
    // The first settings a run writes are what it started with: nothing to keep.
    expect(observed({ codexOptions: { permissionsPreset: 'plan' }, rights: { conv: rights({ sandbox: 'read-only' }) } })).toBeNull()
    expect(observed({ codexOptions: { permissionsPreset: 'auto' }, rights: { conv: rights({ asks: 'never' }) } })).toBeNull()
    // Less than the kept choice is kept, whatever the run was started with.
    expect(observed({ codexOptions: { permissionsPreset: 'auto' }, ...standard })).toMatchObject({ codexOptions: { permissionsPreset: 'standard' } })
    // Plan mode switched over a sandbox the app has one name for is no change of mode.
    expect(observed({ codexOptions: { permissionsPreset: 'read-only' }, rights: { conv: rights({ plan: true }) } }, standard)).toBeNull()
  })

  // Plan mode types the read-only rights first and /plan after. Read-only may not do less than Plan mode, so the
  // first line's record keeps nothing over it, and needs no rule of its own.
  it("Plan mode's first line is not a change of the mode", () => {
    const readOnly = { rights: { conv: rights({ sandbox: 'read-only' }) } }
    for (const goes of ['typing', 'turnEnd', 'typed'] as const) {
      const pick = { ...kept('plan'), modePick: { n: 1, mode: 'plan', goes } }
      expect(observed({ ...pick, ...readOnly }, { ...pick, ...standard }), goes).toBeNull()
    }
  })

  it('a choice that waits for a restart is not undone by the record', () => {
    const pick = { codexOptions: { permissionsPreset: 'auto' as const }, modePick: { n: 1, mode: 'auto', goes: 'nextStart' as const } }
    expect(observed({ ...pick, rights: { conv: rights({ sandbox: 'read-only' }) } }, { ...pick, ...standard })).toBeNull()
  })

  it("a new setting that says the pick is the pick's own once its line is typed, not before", () => {
    const reviewed = { rights: { conv: rights({ reviewer: 'assistant' }) } }
    const on = (goes: 'typing' | 'turnEnd' | 'typed') => ({ ...kept('read-only'), modePick: { n: 1, mode: 'approve-for-me', goes } })
    for (const goes of ['typing', 'turnEnd'] as const) expect(observed({ ...on(goes), ...reviewed }, { ...on(goes), ...standard }), goes).toBeNull()
    expect(observed({ ...on('typed'), ...reviewed }, { ...on('typed'), ...standard })).toEqual({ ...kept('approve-for-me'), modePick: undefined })
  })

  it('an answer to an older pick changes nothing', () => {
    const now = codex({ modePick: { n: 7, mode: 'read-only', goes: 'typing' } })
    for (const typedLine of [true, false]) expect(control().answered(now, 6, typedLine)).toBeNull()
    expect(control().waiting(now, 6)).toBeNull()
    expect(control().waiting(now, 7)).toEqual({ modePick: { n: 7, mode: 'read-only', goes: 'turnEnd' } })
    // A refused pick stays on the record.
    expect(control().answered(now, 7, false)).toEqual({ modePick: { n: 7, mode: 'read-only', goes: 'refused' } })
  })
})

describe("the strip's mode pill (#847)", () => {
  let host: HTMLDivElement
  let root: Root
  const notes: Array<string | null> = []
  const mount = () => act(async () => { root.render(React.createElement(ModeControl, { session: record, onNote: (n: string | null) => notes.push(n) })) })
  const pill = () => host.querySelector('[data-testid="strip-mode"]') as HTMLButtonElement
  const pick = async (value: string) => {
    act(() => { pill().click() })
    const row = document.querySelector(`[data-testid="mode-menu"] [data-value="${value}"]`) as HTMLElement
    await act(async () => { row.click() })
    await act(async () => {})
    await mount()
  }

  beforeEach(() => {
    record = codex()
    updates.length = 0
    notes.length = 0
    submitCommand.mockClear()
    submitCommand.mockImplementation(() => Promise.resolve({ delivered: true }))
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })
  afterEach(() => { act(() => { root.unmount() }); host.remove() })

  const sent = () => submitCommand.mock.calls.map((c) => (c[0] as { command: string }).command)

  it('types nothing without a press: not when it is shown, its menu opened, or the record changes', async () => {
    await mount()
    act(() => { pill().click() })
    act(() => { pill().click() })
    record = codex({ rights: { conv: rights({ sandbox: 'none', asks: 'never' }) } })
    await mount()
    expect(submitCommand).not.toHaveBeenCalled()
    expect(pill().textContent).toBe('Unrestricted')
  })

  it('a pick types its line, keeps the choice, and the pill waits for the record', async () => {
    await mount()
    await pick('read-only')
    expect(sent()).toEqual(['/permissions :read-only'])
    expect(record.codexOptions.permissionsPreset).toBe('read-only')
    expect(pill().textContent).toBe('Standard')
    expect(pill().title).toContain('Asked for Read-only')
    expect(notes.at(-1)).toBe('Read-only from the next message')
  })

  it('Plan mode sets read-only and then types /plan', async () => {
    await mount()
    await pick('plan')
    expect(sent()).toEqual(['/permissions :read-only', '/plan'])
  })

  it('a refused line says why; a pick that does not narrow keeps nothing', async () => {
    submitCommand.mockImplementation(() => Promise.resolve({ delivered: false, reason: 'not-ready' }))
    record = codex({ codexOptions: { permissionsPreset: 'read-only' }, launchedCodexPreset: 'read-only' })
    await mount()
    await pick('standard')
    expect(record.codexOptions.permissionsPreset).toBe('read-only')
    expect(record.modePick).toMatchObject({ mode: 'standard', goes: 'refused' })
    expect(notes.at(-1)).toBeTruthy()
  })

  // The next start never has more than the last pick asked for, whatever became of its line.
  it('a pick that narrows is kept though its line was refused', async () => {
    submitCommand.mockImplementation(() => Promise.resolve({ delivered: false, reason: 'not-ready' }))
    await mount()
    await pick('read-only')
    expect(record.codexOptions.permissionsPreset).toBe('read-only')
    expect(record.modePick).toMatchObject({ mode: 'read-only', goes: 'refused' })
    // The pill said it at the time: nothing is left beside it.
    expect(host.querySelector('[data-testid="strip-mode-why"]')).toBeNull()
    expect(notes.at(-1)).toBeTruthy()
  })

  // Approve for me can let a step out of the sandbox and Auto asks nobody: Standard asks the user, so it may do less than
  // either, and a pick of it is kept whatever becomes of its line.
  it('Standard picked over a kept Approve for me or Auto is kept at once, though its line is refused', async () => {
    submitCommand.mockImplementation(() => Promise.resolve({ delivered: false, reason: 'not-ready' }))
    for (const over of ['approve-for-me', 'auto']) {
      record = codex({ id: 's-' + over, codexOptions: { permissionsPreset: over as 'auto' }, launchedCodexPreset: over as 'auto' })
      await mount()
      await pick('standard')
      expect(record.codexOptions.permissionsPreset, over).toBe('standard')
    }
  })

  // A kept Default may give a conversation its full access back, so any pick with a sandbox is narrower than it.
  it('Standard picked over a kept Default is kept before its line is answered, and stays when it is refused', async () => {
    let refuse: (r: { delivered: boolean; reason?: string }) => void = () => {}
    submitCommand.mockImplementation(() => new Promise((resolve) => { refuse = resolve }))
    record = codex({ id: 's-default', codexOptions: { permissionsPreset: 'default' }, launchedCodexPreset: 'default' })
    await mount()
    await pick('standard')
    expect(record.codexOptions.permissionsPreset).toBe('standard')
    await act(async () => { refuse({ delivered: false, reason: 'not-ready' }) })
    expect(record.codexOptions.permissionsPreset).toBe('standard')
  })

  it('Unrestricted stays off the pill and off the tab until the record shows it', async () => {
    await mount()
    await pick('unrestricted')
    expect(sent()).toEqual(['/permissions :danger-full-access'])
    expect(record.codexOptions.permissionsPreset).toBe('standard')
    expect(record.fullAccessGiven).toBe(true)
    expect(pill().textContent).toBe('Standard')
    expect(notes.at(-1)).toBe('Confirm in Codex')
  })

  // Each case below holds main's answers back and gives them in turn.
  const held = () => {
    const answers: Array<(r: { delivered: boolean; reason?: string }) => void> = []
    submitCommand.mockImplementation(() => new Promise((resolve) => { answers.push(resolve) }))
    return async (i: number, delivered = true) => {
      await act(async () => { answers[i]!(delivered ? { delivered } : { delivered, reason: 'session-gone' }) })
      await mount()
    }
  }
  /** The record says new rights, as the status hook takes them. */
  const told = async (now: Session['rights']) => {
    const before = record
    record = { ...record, rights: now }
    const patch = control().observed!(record, before)
    if (patch) record = { ...record, ...patch }
    await mount()
  }
  const full = () => rights({ sandbox: 'none', asks: 'never' })
  const kept = () => record.codexOptions.permissionsPreset
  const note = () => host.querySelector('[data-testid="strip-mode-note"]')?.textContent ?? null
  const start = async (id: string, over: Partial<Session> = {}) => { record = codex({ id, rights: { conv: rights() }, ...over }); await mount() }
  const onReadOnly: Partial<Session> = { codexOptions: { permissionsPreset: 'read-only' }, launchedCodexPreset: 'read-only', rights: { conv: rights({ sandbox: 'read-only' }) } }

  it('started Unrestricted and set to Read-only in Codex before the first line was read: the next start is Read-only', async () => {
    record = codex({ id: 'p-0', codexOptions: { permissionsPreset: 'unrestricted' }, launchedCodexPreset: 'unrestricted' })
    await mount()
    await told({ conv: rights({ sandbox: 'read-only' }) })
    expect(record.codexOptions.permissionsPreset).toBe('read-only')
    expect(pill().textContent).toBe('Read-only')
    expect(pill().title).toBe('As Codex says')
  })

  it('Unrestricted asked, then Default picked, then confirmed in Codex: Default stays, restarting as Standard', async () => {
    const answer = held()
    await start('p-1')
    await pick('unrestricted')
    await answer(0)
    await pick('default')
    await told({ conv: full() })
    expect(kept()).toBe('default')
    expect(record.fullAccessGiven).toBe(true)
  })

  it('Standard waiting for the turn, then Auto for the next start: Auto stays', async () => {
    const answer = held()
    await start('p-2', onReadOnly)
    await pick('standard')
    await pick('auto')
    await answer(0)
    await told({ conv: rights() })
    expect(kept()).toBe('auto')
    expect(note()).toBe('Restart session to apply')
  })

  it('an older line not typed leaves the newer pick standing and says nothing', async () => {
    const answer = held()
    await start('p-3')
    await pick('read-only')
    await pick('unrestricted')
    const said = notes.length
    await answer(0, false)
    expect(record.modePick).toMatchObject({ mode: 'unrestricted' })
    expect(notes).toHaveLength(said)
    await answer(1)
    await told({ conv: full() })
    expect(kept()).toBe('unrestricted')
  })

  it('Plan mode waiting, then Standard: /plan is not typed after it', async () => {
    const answer = held()
    await start('p-4')
    await pick('plan')
    await pick('standard')
    await answer(0)
    await answer(1)
    expect(sent()).toEqual(['/permissions :read-only', '/permissions :workspace'])
    expect(kept()).toBe('standard')
  })

  it('after a No in Codex the pick is over once a turn begins', async () => {
    const answer = held()
    await start('p-5')
    await pick('unrestricted')
    await answer(0)
    expect(pill().title).toContain('Asked for Unrestricted')
    await told({ conv: rights(), turn: rights() })
    expect(pill().title).not.toContain('Asked for')
    expect(kept()).toBe('standard')
  })

  it('the restart note of a choice for the next start goes with a later typed pick', async () => {
    const answer = held()
    await start('p-6')
    await pick('auto')
    expect(note()).toBe('Restart session to apply')
    await pick('read-only')
    await answer(0)
    expect(note()).toBeNull()
  })

  it('a pick kept once typed is kept from the session as it then is', async () => {
    const answer = held()
    await start('p-7', onReadOnly)
    await pick('standard')
    record = { ...record, codexOptions: { ...record.codexOptions, model: 'picked-later' } }
    await answer(0)
    expect(record.codexOptions).toEqual({ model: 'picked-later', permissionsPreset: 'standard' })
  })

  it('a line waiting for the turn says so; the same mode picked again sends no second line', async () => {
    const answer = held()
    const held1 = submitCommand.getMockImplementation()!
    submitCommand.mockImplementation((...args: unknown[]) => { (args[1] as (() => void) | undefined)?.(); return held1(...args) })
    await start('p-8')
    await pick('read-only')
    expect(record.modePick).toMatchObject({ mode: 'read-only', goes: 'turnEnd' })
    expect(pill().title).toContain('Asked for Read-only. Waiting for Codex')
    expect(notes.at(-1)).toBe('Waiting for Codex')
    await pick('read-only')
    expect(sent()).toEqual(['/permissions :read-only'])
    expect(notes.at(-1)).toBe('A command is already on its way to Codex, so nothing more was sent.')
    expect(record.modePick).toMatchObject({ mode: 'read-only', goes: 'turnEnd' })
    await answer(0)
    expect(record.modePick).toMatchObject({ goes: 'typed' })
  })

  // The pick is the session's, not the view's: leaving the tab between Plan mode's two lines changes nothing of it.
  describe('the tab left between the two lines of Plan mode', () => {
    let answers: Array<(r: { delivered: boolean; reason?: string; why?: string }) => void> = []
    beforeEach(() => {
      answers = []
      submitCommand.mockImplementation(() => new Promise((resolve) => { answers.push(resolve) }))
    })
    const leave = () => act(async () => { root.render(null) })
    const give = (i: number, result: { delivered: boolean; reason?: string; why?: string } = { delivered: true }) => act(async () => { answers[i]!(result) })
    const why = () => host.querySelector('[data-testid="strip-mode-why"]')?.textContent ?? null

    it('the second line is typed all the same, and the pick ends: a second one is taken', async () => {
      await start('p-9')
      await pick('plan')
      await leave()
      await give(0)
      expect(sent()).toEqual(['/permissions :read-only', '/plan'])
      await give(1)
      expect(record.modePick).toMatchObject({ mode: 'plan', goes: 'typed' })
      await mount()
      expect(why()).toBeNull()
      await pick('plan')
      expect(sent()).toHaveLength(3)
    })

    it('a line refused while the tab is away ends the pick, and the pill says why when it is seen again', async () => {
      for (const [n, second] of [false, true].entries()) {
        answers = []
        submitCommand.mockClear()
        await start('p-10-' + n)
        await pick('plan')
        await leave()
        if (second) await give(0)
        await give(second ? 1 : 0, { delivered: false, reason: 'not-ready', why: 'text-at-prompt' })
        // /plan follows only a first line that was typed.
        expect(sent()).toEqual(second ? ['/permissions :read-only', '/plan'] : ['/permissions :read-only'])
        expect(record.modePick).toMatchObject({ mode: 'plan', goes: 'refused', why: 'Text at the prompt' })
        await mount()
        expect(why()).toBe('Text at the prompt')
        expect(pill().title).toContain('Plan mode not set: Text at the prompt')
        expect(pill().title).not.toContain('Asked for')
        await pick('plan')
        expect(sent().at(-1)).toBe('/permissions :read-only')
        expect(record.modePick).toMatchObject({ mode: 'plan', goes: 'typing' })
        expect(why()).toBeNull()
        await leave()
      }
    })

    // The first line's own effect reaches the record while the tab is away: the word of the second stays.
    it('the reason stays until the pill reads the mode that was picked, or another pick is made', async () => {
      await start('p-12')
      await pick('plan')
      await leave()
      await give(0)
      await give(1, { delivered: false, reason: 'not-ready', why: 'text-at-prompt' })
      const before = record
      record = { ...record, rights: { conv: rights({ sandbox: 'read-only' }) } }
      record = { ...record, ...control().observed!(record, before) }
      await mount()
      expect(pill().textContent).toBe('Read-only')
      expect(why()).toBe('Text at the prompt')
      // /plan typed by the user: the pill reads Plan mode, and nothing is left to say.
      await told({ conv: rights({ sandbox: 'read-only', plan: true }) })
      expect(pill().textContent).toBe('Plan mode')
      expect(why()).toBeNull()
      expect(pill().title).not.toContain('not set')
    })

    it('a session that ends between the two lines leaves no line being typed', async () => {
      await start('p-11')
      await pick('plan')
      await leave()
      await give(0)
      record = { ...record, ptyExited: true }
      await give(1, { delivered: false, reason: 'session-gone' })
      expect(record.modePick).toMatchObject({ goes: 'refused', why: 'Session ended' })
    })
  })

  it('a tab of no known version opens Codex’s own /permissions', async () => {
    record = codex({ launchedCliVersion: undefined })
    await mount()
    await pick('read-only')
    expect(sent()).toEqual(['/permissions'])
    expect(record.codexOptions.permissionsPreset).toBe('standard')
  })
})
