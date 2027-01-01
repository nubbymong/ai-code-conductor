// @vitest-environment jsdom
/**
 * #881: Codex's Persistent mode, on and off from the Effort menu.
 *
 * Codex keeps the mode as a reasoning level of its own (rust-v0.179.0
 * tui/src/chatwidget/model_command.rs, handle_persistent_command): /persistent
 * turns it on and off, picking a level turns it off, and Codex remembers the
 * level before only while it runs. The app offers it where the model lists it,
 * gives the level before by name when it turns it off, and reads every change
 * back from Codex like any other pick.
 */
import { describe, it, expect } from 'vitest'
import registryJson from '../../../resources/model-registry.json'
import { codexDescriptor } from '../../../src/renderer/providers/codex'
import { codexFooterAfter } from '../../../src/renderer/providers/codex/composer'
import { codexControlLine } from '../../../src/main/providers/codex/run-screen-doors'
import { withInstalledCodexModels, type ModelRegistry } from '../../../src/shared/model-registry'
import { applyRolloutLine, mapTokenCountToStatusline, newRolloutReadState } from '../../../src/main/providers/codex/telemetry'

const registry = withInstalledCodexModels(registryJson as unknown as ModelRegistry, {
  version: '0.179.0',
  models: [
    { id: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'] },
    { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] },
  ],
})

const control = codexDescriptor.modelControl!
const live = (over: Record<string, unknown> = {}): any => ({
  id: 's1', provider: 'codex', createdAt: 1, launchedCliVersion: '0.179.0', modelName: 'gpt-6.3-astra', reasoningEffort: 'high', ...over,
})
const on = (over: Record<string, unknown> = {}): any => live({ reasoningEffort: 'persistent', ...over })
const footer = (level: string | null, before?: string) => ({ model: 'gpt-6.3-astra', level, planMode: false, ...(before === undefined ? {} : { before }) })

describe('the Effort menu\'s Persistent row (#881)', () => {
  it('is the last row, marked as a mode with one sentence, where the model lists it', () => {
    const levels = control.levels(registry, live())
    expect(levels[levels.length - 1]).toEqual({ id: 'persistent', label: 'Persistent', mode: true, tip: expect.stringMatching(/^[^.]+\.$/) })
    expect(levels.filter((l) => l.mode)).toHaveLength(1)
  })

  it('is not offered where the model does not list it, unless the tab is in it', () => {
    const other = live({ modelName: 'gpt-6.2-sol' })
    expect(control.levels(registry, other).some((l) => l.id === 'persistent')).toBe(false)
    expect(control.levels(registry, on({ modelName: 'gpt-6.2-sol' })).some((l) => l.id === 'persistent')).toBe(true)
  })

  it('is not offered for a next start: Codex has no launch setting for it', () => {
    expect(control.levels(registry, live({ ptyExited: true, codexOptions: { model: 'gpt-6.3-astra', permissionsPreset: 'standard' } })).some((l) => l.id === 'persistent')).toBe(false)
  })

  it('a press while off types Codex\'s own /persistent', () => {
    expect(control.applyLevel(registry, live(), 'persistent')).toEqual({ kind: 'line', line: '/persistent' })
  })

  it('a press while on goes back to the level the footer showed before it', () => {
    const s = on({ codexFooter: footer('persistent', 'ultra'), reasoningEffortBefore: 'medium', codexOptions: { reasoningEffort: 'low', permissionsPreset: 'standard' } })
    expect(control.applyLevel(registry, s, 'persistent')).toEqual({ kind: 'line', line: '/model --reasoning=ultra' })
  })

  it('then the level the conversation\'s record gives, then the saved tab\'s, then Codex\'s own choice', () => {
    const saved = { reasoningEffort: 'low', permissionsPreset: 'standard' }
    expect(control.applyLevel(registry, on({ reasoningEffortBefore: 'xhigh', codexOptions: saved }), 'persistent')).toEqual({ kind: 'line', line: '/model --reasoning=xhigh' })
    expect(control.applyLevel(registry, on({ codexOptions: saved }), 'persistent')).toEqual({ kind: 'line', line: '/model --reasoning=low' })
    expect(control.applyLevel(registry, on(), 'persistent')).toEqual({ kind: 'line', line: '/persistent' })
  })

  it('a level the model does not run is passed over', () => {
    const s = on({ modelName: 'gpt-6.2-sol', codexFooter: { model: 'gpt-6.2-sol', level: 'persistent', planMode: false, before: 'minimal' }, reasoningEffortBefore: 'high' })
    expect(control.applyLevel(registry, s, 'persistent')).toEqual({ kind: 'line', line: '/model --reasoning=high' })
  })

  it('picking a level while it is on is the level pick as ever (Codex turns the mode off)', () => {
    expect(control.applyLevel(registry, on(), 'high')).toEqual({ kind: 'line', line: '/model --reasoning=high' })
  })

  it('a model pick keeps the mode where the new model lists it, as any level rides along', () => {
    const s = on({ modelName: 'gpt-6.2-sol' })
    expect(control.applyModel(registry, s, 'gpt-6.3-astra')).toEqual({ kind: 'line', line: '/model gpt-6.3-astra --reasoning=persistent' })
    expect(control.applyModel(registry, on(), 'gpt-6.2-sol')).toEqual({ kind: 'line', line: '/model gpt-6.2-sol' })
  })

  it('a run that takes no inline line opens Codex\'s own picker', () => {
    expect(control.applyLevel(registry, live({ launchedCliVersion: '0.155.1' }), 'persistent')).toEqual({ kind: 'picker' })
  })
})

describe('the command door takes it (#881)', () => {
  it('/persistent and a model line that keeps the mode are typed during a turn too', () => {
    expect(codexControlLine('/persistent')).toBe('take')
    expect(codexControlLine('/model gpt-6.3-astra --reasoning=persistent')).toBe('take')
    expect(codexControlLine('/persistent now')).toBeNull()
  })
})

describe('the level before, as the footer showed it (#881)', () => {
  it('is kept while the footer says persistent, and dropped once it does not', () => {
    const first = codexFooterAfter(undefined, footer('ultra'))
    expect(first.before).toBeUndefined()
    const turnedOn = codexFooterAfter(first, footer('persistent'))
    expect(turnedOn.before).toBe('ultra')
    expect(codexFooterAfter(turnedOn, footer('persistent')).before).toBe('ultra')
    expect(codexFooterAfter(turnedOn, footer('high')).before).toBeUndefined()
  })

  it('a tab first seen already in the mode has none', () => {
    expect(codexFooterAfter(undefined, footer('persistent')).before).toBeUndefined()
  })
})

describe('the level before, from the conversation\'s record (#881)', () => {
  const line = (type: string, payload: unknown) => JSON.stringify({ timestamp: '2026-12-23T00:00:00Z', type, payload })
  const usage = { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1, total_tokens: 2 }
  const read = (efforts: string[]) => {
    const state = newRolloutReadState()
    applyRolloutLine(state, line('session_meta', { id: 'x', cwd: '/p', cli_version: '0.179.0' }))
    for (const effort of efforts) applyRolloutLine(state, line('turn_context', { model: 'gpt-6.3-astra', effort }))
    applyRolloutLine(state, line('event_msg', { type: 'token_count', info: { total_token_usage: usage, last_token_usage: usage } }))
    return mapTokenCountToStatusline(state.latest!, state.meta!, 's1')
  }

  it('is the last turn that did not run in the mode, said only while it is on', () => {
    expect(read(['medium', 'ultra', 'persistent', 'persistent'])).toMatchObject({ reasoningEffort: 'persistent', reasoningEffortBefore: 'ultra' })
    expect(read(['ultra', 'high']).reasoningEffortBefore).toBeUndefined()
    expect(read(['persistent']).reasoningEffortBefore).toBeUndefined()
  })
})
