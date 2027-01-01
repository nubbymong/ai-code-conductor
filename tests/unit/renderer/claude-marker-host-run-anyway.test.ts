// @vitest-environment jsdom
// #882: the window's answer to main's 'read' of a Claude Code session's screen also says whether auto mode's "Run anyway?" box
// stands above the prompt (Needs you reads it). Said on a 'read' alone, from the same screen.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as A from '../shared/claude-run-anyway-screens'
import { plain, type Row } from '../shared/claude-screens'

const view: { rows: Row[] | null } = { rows: null }
vi.mock('../../../src/renderer/components/terminal/screenRegistry', () => ({ readSessionScreen: () => view.rows }))

const { setupClaudeMarkerHost, answerClaudeMarkerAsk } = await import('../../../src/renderer/providers/claude/prompt')

const answers: unknown[] = []
let ask: (raw: unknown) => void = () => {}
;(window as unknown as { electronAPI: unknown }).electronAPI = {
  canvas: { onClaudeMarkerAsk: (cb: (raw: unknown) => void) => { ask = cb }, answerClaudeMarker: (a: unknown) => { answers.push(a) } },
}
setupClaudeMarkerHost()

const read = (rows: Row[] | null, mode = 'read'): Record<string, unknown> => {
  view.rows = rows
  answers.length = 0
  ask({ requestId: 'r1', sessionId: 's1', markerId: 'm1', mode, line: 'Approved on the canvas' })
  return answers[0] as Record<string, unknown>
}

beforeEach(() => { view.rows = null })

describe('the window\'s answer to a read', () => {
  it('says the box stands', () => {
    expect(read(A.BOX)).toMatchObject({ requestId: 'r1', ok: true, aboveComposer: true })
  })

  it.each([['no box', A.NO_BOX], ['the words further up', A.FURTHER_UP], ['no screen', null]])('says nothing of it with %s', (_how, rows) => {
    expect(read(rows)).not.toHaveProperty('aboveComposer')
  })

  it('a probe of a canvas marker says nothing of the box either', () => {
    expect(read(A.NO_BOX, 'probe')).toEqual({ requestId: 'r1', ok: true })
  })
})

// #880 with #882: the box is a question, and a canvas note's Enter would end it, so the note waits for it.
describe('a canvas note and the box', () => {
  const note = (rows: Row[], mode: 'probe' | 'type') => {
    const write = vi.fn()
    const deps = { readScreen: () => rows, write, setTimeout: () => {}, settling: new Set<string>(), typedMarkers: new Set<string>() }
    return { answer: answerClaudeMarkerAsk({ requestId: 'r2', sessionId: 's1', markerId: 'm2', mode, line: 'Approved on the canvas' }, deps as never), write }
  }

  it.each(['probe', 'type'] as const)('%s: held while the box stands, and nothing is written', (mode) => {
    const { answer, write } = note(A.BOX, mode)
    expect(answer?.ok).toBe(false)
    // The log's words are the session helper's for the same screen.
    expect(answer?.reason).toBe('a question over the prompt')
    expect(write).not.toHaveBeenCalled()
  })

  // Both readings at once: a row under the prompt the app does not know is no reason (#880), and the box still is one.
  const UNKNOWN = plain(' Zorbling gently (quux)')
  it('under a row the app does not know: the box still holds the note, and a read says both things', () => {
    const rows = [...A.BOX, UNKNOWN]
    expect(read(rows)).toMatchObject({ ok: false, takes: true, aboveComposer: true })
    expect(note(rows, 'type').answer?.ok).toBe(false)
    expect(note([...A.NO_BOX, UNKNOWN], 'type').answer?.ok).toBe(true)
  })

  it('typed once the box is gone', () => {
    const { answer, write } = note(A.NO_BOX, 'type')
    expect(answer?.ok).toBe(true)
    expect(write).toHaveBeenCalledTimes(1)
  })
})
