// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, what leaving the setup's page of assistants saves: every ready assistant on and every other one off,
 * both as answers, on before off (main refuses to turn off the last one that is on). One rule for any package: a third
 * one this version does not have goes by the same rule.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '../../helpers/window-providers'

type Answer = { ok: true } | { ok: false; code: string; message: string }
const setEnabled = vi.fn<(providerId: string, enabled: boolean) => Promise<Answer>>()
const save = vi.fn(async () => true)
;(globalThis as any).window.electronAPI = { providerAccounts: { setEnabled }, config: { save } }

const { saveSwitchedOn, switchAssistant } = await import('../../../src/renderer/onboarding/save-provider-choice')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { underWayIds } = await import('../../../src/renderer/setup/assistant-row')

beforeEach(() => {
  setEnabled.mockReset()
  setEnabled.mockResolvedValue({ ok: true })
  save.mockClear()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
})

const saved = () => useSettingsStore.getState().settings as unknown as Record<string, unknown>
const asked = () => setEnabled.mock.calls.map(([id, on]) => `${id}:${on}`)
const both = ['claude', 'codex']
const run = (ids: string[], ready: string[]) => saveSwitchedOn(ids as never, new Set(ready) as never)

describe('leaving the page of assistants', () => {
  it('only Codex ready: Codex on and answered, Claude Code off', async () => {
    expect(await run(both, ['codex'])).toEqual({ ok: true })
    expect(asked()).toEqual(['codex:true', 'claude:false'])
    expect(saved().codexEnabled).toBe(true)
    expect(saved().codexAnswered).toBe(true)
    expect(saved().claudeEnabled).toBe(false)
  })

  it('only Claude Code ready: Codex off and answered', async () => {
    await run(both, ['claude'])
    expect(asked()).toEqual(['claude:true', 'codex:false'])
    expect(saved().claudeEnabled).toBe(true)
    expect(saved().codexEnabled).toBe(false)
    expect(saved().codexAnswered).toBe(true)
  })

  it('both ready: both on', async () => {
    await run(both, both)
    expect(asked()).toEqual(['claude:true', 'codex:true'])
  })

  it('a third, made-up package goes by the same rule: ready ones on first', async () => {
    await run(['claude', 'codex', 'made-up'], ['made-up'])
    expect(asked()).toEqual(['made-up:true', 'claude:false', 'codex:false'])
  })

  it('one with something under way is kept on, after the ready ones', async () => {
    await saveSwitchedOn(both as never, new Set(['claude']) as never, new Set(['codex']) as never)
    expect(asked()).toEqual(['claude:true', 'codex:true'])
  })

  it('with none ready nothing is saved, whatever is under way', async () => {
    expect(await saveSwitchedOn(both as never, new Set() as never, new Set(['codex']) as never)).toEqual({ ok: true })
    expect(asked()).toEqual([])
  })

  it('a switch-off refused because something of it runs is no failure: it stays on, the rest is saved', async () => {
    setEnabled.mockImplementation(async (id: string, on: boolean) => (id === 'codex' && !on ? { ok: false, code: 'consumers', message: 'Sessions or operations are using this account.' } : { ok: true }))
    expect(await run(['claude', 'codex', 'made-up'], ['claude'])).toEqual({ ok: true })
    expect(asked()).toEqual(['claude:true', 'codex:false', 'made-up:false'])
    expect(saved().codexEnabled).not.toBe(false)
  })

  it('a refused save stops there and answers it', async () => {
    setEnabled.mockResolvedValueOnce({ ok: false, code: 'internal', message: 'No.' })
    const r = await run(both, ['codex'])
    expect(r).toEqual({ ok: false, code: 'internal', message: 'No.' })
    expect(asked()).toEqual(['codex:true'])
    expect(saved().claudeEnabled).not.toBe(false)
  })

  it('a switch-off refused for another reason stops there and answers it', async () => {
    const no = { ok: false as const, code: 'internal', message: 'No.' }
    setEnabled.mockImplementation(async (id: string, on: boolean) => (id === 'codex' && !on ? no : { ok: true }))
    expect(await run(['claude', 'codex', 'made-up'], ['claude'])).toEqual(no)
    expect(asked()).toEqual(['claude:true', 'codex:false'])
  })

  it('under way is an install, an update, its PATH being added, and a sign-in', () => {
    const row = (id: string, state: string) => ({ id, view: { state: state as never } })
    const rows = [row('a', 'installing'), row('b', 'updating'), row('c', 'adding'), row('d', 'signing-in'), row('e', 'update'), row('f', 'missing'), row('g', 'ready'), row('h', 'signin')]
    expect([...underWayIds(rows)]).toEqual(['a', 'b', 'c', 'd'])
  })

  it('a main with no account list yet: the setting is saved on its own', async () => {
    setEnabled.mockResolvedValue({ ok: false, code: 'registry-unavailable', message: 'x' })
    expect(await run(both, ['codex'])).toEqual({ ok: true })
    expect(saved().codexEnabled).toBe(true)
    expect(saved().claudeEnabled).toBe(false)
  })

  it('one whose look has not answered is not asked for at all: it stays as it was saved', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, codexEnabled: true, codexAnswered: true } })
    expect(await saveSwitchedOn(['claude', 'codex', 'made-up'] as never, new Set(['claude']) as never, new Set() as never, new Set(['codex']) as never)).toEqual({ ok: true })
    expect(asked()).toEqual(['claude:true', 'made-up:false'])
    expect(saved().codexEnabled).toBe(true)
  })

  it('with nothing ready nothing is saved: there is nothing to say', async () => {
    expect(await run(both, [])).toEqual({ ok: true })
    expect(setEnabled).not.toHaveBeenCalled()
  })

  it('one press switches one assistant on, the same way', async () => {
    expect(await switchAssistant('codex', true)).toEqual({ ok: true })
    expect(asked()).toEqual(['codex:true'])
    expect(saved().codexAnswered).toBe(true)
  })
})
