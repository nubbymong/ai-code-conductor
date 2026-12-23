// @vitest-environment jsdom
// #882: the window's answer to main's 'read' of a Claude Code session's screen also says whether auto mode's "Run anyway?" box
// stands above the prompt (Needs you reads it). Said on a 'read' alone, from the same screen.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as A from '../shared/claude-run-anyway-screens'
import type { Row } from '../shared/claude-screens'

const view: { rows: Row[] | null } = { rows: null }
vi.mock('../../../src/renderer/components/terminal/screenRegistry', () => ({ readSessionScreen: () => view.rows }))

const { setupClaudeMarkerHost } = await import('../../../src/renderer/lib/claudePrompt')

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

  it('a probe of a canvas marker answers as before', () => {
    expect(read(A.BOX, 'probe')).toEqual({ requestId: 'r1', ok: true })
  })
})
