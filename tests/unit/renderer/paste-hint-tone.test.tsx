// @vitest-environment jsdom
/**
 * aicc_planning#538 (2.1.3-beta.31, change 4 and its open point 11; fix
 * round 1 of lane L8's review): how the note above the command bar is drawn.
 * A clean send, every session reached ("Sent to 3 of 3 sessions.", "Sent to
 * 1 of 1 session.", or "Typed into 2 of 2 sessions." under "Type it only"),
 * is confirmed in a neutral tone with a tick; every other note (a session
 * missed, a send that left characters out, no session at all, a mix of sent
 * and typed, or an Alt+V hint) keeps the warning tone and its mark.
 *
 * Red on b522f332f: the note had one tone, no tick and no data-tone, and
 * there was no noteTone. The no-note case is green there too.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: PasteHint } = await import('../../../src/renderer/components/PasteHint')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { noteTone } = await import('../../../src/renderer/lib/commandBroadcast')

const CLEAN = ['Sent to 3 of 3 sessions.', 'Sent to 1 of 1 session.', 'Typed into 2 of 2 sessions.']
const WARN = [
  'Sent to 2 of 3 sessions (1 busy or ended).',
  'Sent to 2 and typed into 1 of 3 sessions.',
  'Sent to 2 of 2 sessions (1 sent without 1 character it could not take).',
  'Typed into 1 of 2 sessions (1 could not take it).',
  'No open agent session to send to.',
  'Nothing to paste: the clipboard holds no image or text.',
  'The prompt was not sent: the session was not running, or it ended or restarted before it could be sent.',
]

describe('noteTone', () => {
  it.each(CLEAN)('a clean send is ok: %s', (note) => {
    expect(noteTone(note)).toBe('ok')
  })
  it.each(WARN)('anything else warns: %s', (note) => {
    expect(noteTone(note)).toBe('warn')
  })
  it('a count that does not match is not clean, whatever its words', () => {
    expect(noteTone('Sent to 2 of 3 sessions.')).toBe('warn')
    expect(noteTone('Typed into 0 of 1 session.')).toBe('warn')
  })
})

describe('PasteHint draws the tone', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    usePasteHintStore.setState({ hints: {} })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  const draw = (note: string | null) => {
    usePasteHintStore.setState({ hints: note === null ? {} : { 's-1': note } })
    act(() => { root.render(React.createElement(PasteHint, { sessionId: 's-1' })) })
    return container.querySelector<HTMLElement>('[data-testid="paste-hint"]')
  }

  it.each(CLEAN)('a clean send: neutral, with a tick (%s)', (note) => {
    const hint = draw(note)!
    expect(hint.dataset.tone).toBe('ok')
    expect(hint.querySelector('[data-testid="paste-hint-tick"]')).not.toBeNull()
    expect(hint.className).not.toContain('text-yellow')
    expect(hint.textContent).toBe(note)
  })

  it.each(WARN)('anything else: the warning tone and mark, no tick (%s)', (note) => {
    const hint = draw(note)!
    expect(hint.dataset.tone).toBe('warn')
    expect(hint.querySelector('[data-testid="paste-hint-tick"]')).toBeNull()
    expect(hint.className).toContain('text-yellow')
    expect(hint.querySelector('svg')).not.toBeNull()
    expect(hint.textContent).toBe(note)
  })

  it('no note: nothing is drawn', () => {
    expect(draw(null)).toBeNull()
  })
})
