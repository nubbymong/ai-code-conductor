// @vitest-environment jsdom
/**
 * 2.1.3-beta.31 lane L7f (the owner's report of 2026-12-08):
 * the paste hint about a picture that may be at the session's prompt (not
 * seen there, or there and unsent) goes as soon as
 * that prompt is sent, which the session's UserPromptSubmit hook event says,
 * rather than staying up for its few seconds over a picture already sent.
 *  - The main agent's UserPromptSubmit of that session clears it.
 *  - Another session's, an agent's (it carries an agent id) and any other
 *    event do not; nor does any hint of another kind watch for it.
 *  - A newer hint, or the hint's own time running out, ends the watch: a
 *    prompt sent later clears nothing.
 *  - No hook feed: the hint shows as before.
 * Red on 3ce896323: the hint stayed up after the prompt was sent. Mutants
 * this must catch: any session's or an agent's prompt taken; the watch left
 * running after its hint went (a later prompt clears a newer hint).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: () => {} }))

const { applyPasteResult } = await import('../../../src/renderer/utils/imagePaste')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { PASTE_SENTENCE } = await import('../../../src/shared/clipboard-paste')
const { PICTURE_ROWS } = await import('../../../src/shared/picture-words')
import type { HookEventSignal } from '../../../src/shared/hook-types'
import type { PasteKeyResult } from '../../../src/shared/clipboard-paste'

/** The hook feed the renderer hears (window.electronAPI.hooks.onEvent). */
const listeners = new Set<(e: HookEventSignal) => void>()
const onEvent = vi.fn((cb: (e: HookEventSignal) => void) => { listeners.add(cb); return () => { listeners.delete(cb) } })
const hookEvent = (sessionId: string, event: string, agentId?: string): void => {
  for (const cb of [...listeners]) cb({ sessionId, event, ...(agentId ? { agentId } : {}), ts: Date.now() })
}
const HOW = { focused: true, textChord: false, sentence: PASTE_SENTENCE }
const hint = (id: string): string | undefined => usePasteHintStore.getState().hints[id]
const notPasted = (reason: 'no-placeholder' | 'sentence-not-sent' | 'busy' | 'no-picture', note: string): PasteKeyResult => ({ outcome: 'not-pasted', reason, note })

beforeEach(() => {
  vi.useFakeTimers()
  listeners.clear()
  onEvent.mockClear()
  usePasteHintStore.setState({ hints: {} })
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { hooks: { onEvent } }
})
afterEach(() => {
  vi.useRealTimers()
  delete (window as unknown as { electronAPI?: unknown }).electronAPI
})

describe('a paste hint about a picture that may be at the prompt goes once that prompt is sent', () => {
  it('"did not show it": cleared by the session\'s prompt going', () => {
    applyPasteResult('s1', notPasted('no-placeholder', PICTURE_ROWS['no-placeholder'].note), HOW)
    expect(hint('s1')).toBe(PICTURE_ROWS['no-placeholder'].text)
    vi.advanceTimersByTime(500)
    hookEvent('s1', 'UserPromptSubmit')
    expect(hint('s1')).toBeUndefined()
    expect(listeners.size).toBe(0)
  })

  it('"did not show it", and "at the prompt and not sent": the same', () => {
    applyPasteResult('s2', notPasted('no-placeholder', PICTURE_ROWS['no-placeholder'].note), HOW)
    hookEvent('s2', 'UserPromptSubmit')
    expect(hint('s2')).toBeUndefined()
    applyPasteResult('s3', notPasted('sentence-not-sent', PICTURE_ROWS['sentence-not-sent'].note), HOW)
    hookEvent('s3', 'UserPromptSubmit')
    expect(hint('s3')).toBeUndefined()
  })

  it('another session\'s prompt, an agent\'s, and any other event leave it', () => {
    applyPasteResult('s4', notPasted('no-placeholder', PICTURE_ROWS['no-placeholder'].note), HOW)
    hookEvent('s5', 'UserPromptSubmit')
    hookEvent('s4', 'UserPromptSubmit', 'agent-1')
    hookEvent('s4', 'Stop')
    hookEvent('s4', 'PreToolUse')
    expect(hint('s4')).toBe(PICTURE_ROWS['no-placeholder'].text)
    expect(listeners.size).toBe(1)
  })

  // Lane MACP43: the notice goes by its key, so a later one with the same words has a watch of its own and the
  // earlier one ends (by its words, both watched and either could take the other away).
  it('the same answer twice: one watch, the newer notice\'s, and the prompt clears it', () => {
    applyPasteResult('s10', notPasted('no-placeholder', PICTURE_ROWS['no-placeholder'].note), HOW)
    const first = usePasteHintStore.getState().notices.s10.key
    applyPasteResult('s10', notPasted('no-placeholder', PICTURE_ROWS['no-placeholder'].note), HOW)
    expect(usePasteHintStore.getState().notices.s10.key).not.toBe(first)
    expect(listeners.size).toBe(1)
    hookEvent('s10', 'UserPromptSubmit')
    expect(hint('s10')).toBeUndefined()
    expect(listeners.size).toBe(0)
  })

  it('a hint of another kind does not watch for it', () => {
    applyPasteResult('s6', notPasted('busy', PICTURE_ROWS.busy.note), HOW)
    applyPasteResult('s6', notPasted('no-picture', PICTURE_ROWS['no-picture'].note), HOW)
    expect(onEvent).not.toHaveBeenCalled()
  })

  it('a newer hint ends the watch: a prompt sent later leaves the newer hint', () => {
    applyPasteResult('s7', notPasted('no-placeholder', PICTURE_ROWS['no-placeholder'].note), HOW)
    usePasteHintStore.getState().show('s7', 'Something else.')
    expect(listeners.size).toBe(0)
    hookEvent('s7', 'UserPromptSubmit')
    expect(hint('s7')).toBe('Something else.')
  })

  it('the hint\'s own time running out ends the watch', () => {
    applyPasteResult('s8', notPasted('no-placeholder', PICTURE_ROWS['no-placeholder'].note), HOW)
    // A paste notice stays 5 s in the tab's toast (the approved mockup's
    // NOTES table).
    vi.advanceTimersByTime(4_900)
    expect(hint('s8')).toBe(PICTURE_ROWS['no-placeholder'].text)
    expect(listeners.size).toBe(1)
    vi.advanceTimersByTime(200)
    expect(hint('s8')).toBeUndefined()
    expect(listeners.size).toBe(0)
  })

  it('no hook feed: the hint shows, as before', () => {
    delete (window as unknown as { electronAPI?: unknown }).electronAPI
    applyPasteResult('s9', notPasted('no-placeholder', PICTURE_ROWS['no-placeholder'].note), HOW)
    expect(hint('s9')).toBe(PICTURE_ROWS['no-placeholder'].text)
  })
})

// #869 (2.1.3-beta.42): a message sent while the app still waits for the
// picture empties the prompt. Where main cannot say what became of the picture
// (the prompt could not be read to the end) and the session's prompt was sent
// since the press, no notice is shown: it would be stale at once.
