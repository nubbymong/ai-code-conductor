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
  it('a running Codex 0.164.0 or later takes the exact line of each mode, one main types', () => {
    const line = (id: string) => control().apply(codex(), id)
    const keep = (p: string) => ({ codexOptions: { model: 'gpt-5.5', permissionsPreset: p } })
    expect(line('read-only')).toEqual({ kind: 'line', line: '/permissions :read-only', asked: 'read-only', keep: keep('read-only'), note: 'Read-only from the next message' })
    expect(line('standard')).toEqual({ kind: 'line', line: '/permissions :workspace', asked: 'standard', keep: keep('standard'), note: 'Standard from the next message' })
    expect(line('plan')).toEqual({ kind: 'line', line: '/permissions :read-only', then: '/plan', asked: 'plan', keep: keep('plan'), note: 'Plan mode from the next message' })
    expect(line('approve-for-me')).toEqual({ kind: 'line', line: '/permissions :approve-for-me', asked: 'approve-for-me', keep: keep('approve-for-me'), note: 'Approve for me from the next message' })
    // Unrestricted is not kept: the tab is marked, and Codex asks.
    expect(line('unrestricted')).toEqual({ kind: 'line', line: '/permissions :danger-full-access', asked: 'unrestricted', before: { fullAccessGiven: true }, note: 'Confirm in Codex' })
    // Main's door takes every one of them, and nothing else is typed.
    for (const id of ['read-only', 'standard', 'plan', 'approve-for-me', 'unrestricted']) {
      const a = line(id) as { line: string; then?: string }
      for (const l of [a.line, a.then]) if (l !== undefined) expect(codexControlLine(l), l).not.toBeNull()
    }
  })

  it('Default and Auto have no command: they are saved for the next start', () => {
    expect(control().apply(codex(), 'default')).toEqual({ kind: 'nextStart', save: { codexOptions: { model: 'gpt-5.5', permissionsPreset: 'default' } } })
    expect(control().apply(codex(), 'auto')).toEqual({ kind: 'nextStart', save: { codexOptions: { model: 'gpt-5.5', permissionsPreset: 'auto' } } })
  })

  it("Auto's row says why it needs a restart", () => {
    const hint = (s: Session, id: string) => control().modes(s).find((m) => m.id === id)!.hint
    expect(hint(codex(), 'auto')).toContain('Needs a restart: Codex has no command for it in a session')
    expect(hint(codex({ ptyExited: true }), 'auto')).not.toContain('Needs a restart')
    expect(control().current(codex({ codexOptions: { permissionsPreset: 'auto' } })).title).toContain('Restart session to apply')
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
    expect(control().apply(codex({ rights: { conv: rights() } }), 'default')).not.toHaveProperty('save.fullAccessGiven')
  })
})

describe("Codex's mode control: what the pill says (#847)", () => {
  it('reads the record, not the choice kept for the tab: the turn while one runs, the conversation otherwise', () => {
    expect(control().current(codex({ rights: { conv: rights({ sandbox: 'read-only' }) } }))).toMatchObject({ id: 'read-only', label: 'Read-only', from: 'session' })
    expect(control().current(codex({ rights: { turn: rights({ asks: 'never' }), conv: rights({ sandbox: 'read-only' }) } }))).toMatchObject({ id: 'auto', label: 'Auto', tone: 'danger' })
    expect(control().current(codex({ rights: { conv: rights({ reviewer: 'assistant' }) } }))).toMatchObject({ id: 'approve-for-me', label: 'Approve for me' })
  })

  it('with nothing written yet it is the mode the run was started with', () => {
    expect(control().current(codex({ launchedCodexPreset: 'unrestricted' }))).toMatchObject({ label: 'Unrestricted', tone: 'danger', from: 'launch', title: 'As started' })
    expect(control().current(codex({ rights: { unknown: true } }))).toMatchObject({ id: null, label: 'Not known' })
    // The conversation's setting is read and the running turn is not: the pill does not name the setting as what runs.
    expect(control().current(codex({ rights: { conv: rights({ sandbox: 'read-only' }), unknown: true } }))).toMatchObject({ id: null, label: 'Not known' })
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
    expect(wider.title).toContain('A restart goes back to Read-only')
    const onDefault = control().current(codex({ codexOptions: { permissionsPreset: 'default' }, launchedCodexPreset: 'default', rights: { conv: rights() } }))
    expect(onDefault.title).toContain("A restart takes config.toml's sandbox")
    const given = control().current(codex({ codexOptions: { permissionsPreset: 'default' }, launchedCodexPreset: 'default', fullAccessGiven: true }))
    expect(given.title).toContain('This conversation restarts as Standard')
  })
})

describe("Codex's mode control: what the tab keeps once the record says it (#847)", () => {
  const observed = (over: Partial<Session>, was: Partial<Session> = {}) => control().observed!(codex(over), codex(was))

  it('Unrestricted is kept only once the record shows it, and not on a No', () => {
    expect(observed({ modeAsked: 'unrestricted', rights: { conv: rights() } }, { modeAsked: 'unrestricted', rights: { conv: rights() } })).toBeNull()
    expect(observed({ modeAsked: 'unrestricted', rights: { conv: rights({ sandbox: 'none', asks: 'never' }) } })).toEqual({
      codexOptions: { model: 'gpt-5.5', permissionsPreset: 'unrestricted' }, modeAsked: undefined,
    })
    // Codex's No leaves what was: nothing is kept.
    expect(observed({ modeAsked: 'unrestricted', rights: { conv: rights({ sandbox: 'read-only' }) } })).not.toHaveProperty('codexOptions.permissionsPreset', 'unrestricted')
  })

  it('Approve for me is kept as itself', () => {
    expect(observed({ modeAsked: 'approve-for-me', rights: { conv: rights({ reviewer: 'assistant' }) } })).toMatchObject({ codexOptions: { permissionsPreset: 'approve-for-me' } })
  })

  it('a mode typed in the tab is kept when it may do no more than the kept one; on Default, Default stays', () => {
    expect(observed({ rights: { conv: rights({ sandbox: 'read-only' }) } })).toMatchObject({ codexOptions: { permissionsPreset: 'read-only' } })
    expect(observed({ rights: { conv: rights({ sandbox: 'none', asks: 'never' }) } })).toBeNull()
    expect(observed({ codexOptions: { permissionsPreset: 'default' }, rights: { conv: rights({ sandbox: 'read-only' }) } })).toBeNull()
    expect(observed({ rights: { conv: rights({ wider: true }) } })).toBeNull()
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

  it('a refused line keeps nothing and says why', async () => {
    submitCommand.mockImplementation(() => Promise.resolve({ delivered: false, reason: 'not-ready' }))
    await mount()
    await pick('read-only')
    expect(record.codexOptions.permissionsPreset).toBe('standard')
    expect(record.modeAsked).toBeUndefined()
    expect(notes.at(-1)).toBeTruthy()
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

  it('a tab of no known version opens Codex’s own /permissions', async () => {
    record = codex({ launchedCliVersion: undefined })
    await mount()
    await pick('read-only')
    expect(sent()).toEqual(['/permissions'])
    expect(record.codexOptions.permissionsPreset).toBe('standard')
  })
})
