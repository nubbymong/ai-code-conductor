// @vitest-environment jsdom
/**
 * 2.1.3-beta.31 lane L7f (planning #536; the owner's report of 2026-12-08):
 * the paste hint about a picture that may be at the session's prompt (not
 * seen there, may already be there or sent, there and unsent) goes as soon as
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
vi.mock('../../../src/renderer/utils/imageTransfer', () => ({ sendFetchRequestFor: vi.fn() }))

const { applyPasteResult } = await import('../../../src/renderer/utils/imagePaste')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { PASTE_NOTES, PASTE_MAY_BE_SENT_NOTE, PASTE_SENTENCE } = await import('../../../src/shared/clipboard-paste')
import type { HookEvent } from '../../../src/shared/hook-types'
import type { PasteKeyResult } from '../../../src/shared/clipboard-paste'

/** The hook feed the renderer hears (window.electronAPI.hooks.onEvent). */
const listeners = new Set<(e: HookEvent) => void>()
const onEvent = vi.fn((cb: (e: HookEvent) => void) => { listeners.add(cb); return () => { listeners.delete(cb) } })
const hookEvent = (sessionId: string, event: string, agentId?: string): void => {
  for (const cb of [...listeners]) cb({ sessionId, event, ...(agentId ? { agentId } : {}), payload: {}, ts: Date.now() })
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
  it('"may already be there or sent": cleared by the session\'s prompt going', () => {
    applyPasteResult('s1', notPasted('no-placeholder', PASTE_MAY_BE_SENT_NOTE), HOW)
    expect(hint('s1')).toBe(PASTE_MAY_BE_SENT_NOTE)
    vi.advanceTimersByTime(500)
    hookEvent('s1', 'UserPromptSubmit')
    expect(hint('s1')).toBeUndefined()
    expect(listeners.size).toBe(0)
  })

  it('"did not show it", and "at the prompt and not sent": the same', () => {
    applyPasteResult('s2', notPasted('no-placeholder', PASTE_NOTES['no-placeholder']), HOW)
    hookEvent('s2', 'UserPromptSubmit')
    expect(hint('s2')).toBeUndefined()
    applyPasteResult('s3', notPasted('sentence-not-sent', PASTE_NOTES['sentence-not-sent']), HOW)
    hookEvent('s3', 'UserPromptSubmit')
    expect(hint('s3')).toBeUndefined()
  })

  it('another session\'s prompt, an agent\'s, and any other event leave it', () => {
    applyPasteResult('s4', notPasted('no-placeholder', PASTE_MAY_BE_SENT_NOTE), HOW)
    hookEvent('s5', 'UserPromptSubmit')
    hookEvent('s4', 'UserPromptSubmit', 'agent-1')
    hookEvent('s4', 'Stop')
    hookEvent('s4', 'PreToolUse')
    expect(hint('s4')).toBe(PASTE_MAY_BE_SENT_NOTE)
    expect(listeners.size).toBe(1)
  })

  it('a hint of another kind does not watch for it', () => {
    applyPasteResult('s6', notPasted('busy', PASTE_NOTES.busy), HOW)
    applyPasteResult('s6', notPasted('no-picture', PASTE_NOTES['no-picture']), HOW)
    expect(onEvent).not.toHaveBeenCalled()
  })

  it('a newer hint ends the watch: a prompt sent later leaves the newer hint', () => {
    applyPasteResult('s7', notPasted('no-placeholder', PASTE_MAY_BE_SENT_NOTE), HOW)
    usePasteHintStore.getState().show('s7', 'Something else.')
    expect(listeners.size).toBe(0)
    hookEvent('s7', 'UserPromptSubmit')
    expect(hint('s7')).toBe('Something else.')
  })

  it('the hint\'s own time running out ends the watch', () => {
    applyPasteResult('s8', notPasted('no-placeholder', PASTE_MAY_BE_SENT_NOTE), HOW)
    // "May already be sent" stays 7 s in the tab's toast (planning #553, the
    // approved mockup's NOTES table; it was 3 s).
    vi.advanceTimersByTime(6_900)
    expect(hint('s8')).toBe(PASTE_MAY_BE_SENT_NOTE)
    expect(listeners.size).toBe(1)
    vi.advanceTimersByTime(200)
    expect(hint('s8')).toBeUndefined()
    expect(listeners.size).toBe(0)
  })

  it('no hook feed: the hint shows, as before', () => {
    delete (window as unknown as { electronAPI?: unknown }).electronAPI
    applyPasteResult('s9', notPasted('no-placeholder', PASTE_MAY_BE_SENT_NOTE), HOW)
    expect(hint('s9')).toBe(PASTE_MAY_BE_SENT_NOTE)
  })
})
