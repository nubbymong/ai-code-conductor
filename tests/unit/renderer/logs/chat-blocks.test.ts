// chat-blocks.ts: how Chat reads a window of rows (LOGS40 PR 2). A fold that touches an edge of
// what is loaded cannot tell how many calls it holds, and says "at least".
import { describe, it, expect } from 'vitest'
import { buildChatBlocks } from '../../../../src/renderer/components/logs/chat-blocks'
import type { LogRow } from '../../../../src/shared/logs-plain'

const at = (h: number, m: number): number => new Date(2026, 11, 13, h, m, 0).getTime()
const NOW = new Date(2026, 11, 17, 12, 0, 0).getTime()
let n = 0
function row(p: Partial<LogRow> & { ts: number }): LogRow {
  return { runId: 1, idx: n++, role: 'assistant', kind: 'message', content: '', toolName: null, toolMeta: null, provider: 'claude', ...p }
}
const tool = (m: number, name = 'Bash'): LogRow => row({ ts: at(9, m), kind: 'tool_call', toolName: name })
const folds = (blocks: ReturnType<typeof buildChatBlocks>) => blocks.filter((b) => b.type === 'fold') as Array<Extract<ReturnType<typeof buildChatBlocks>[number], { type: 'fold' }>>

describe('buildChatBlocks: a fold at the edge of the window', () => {
  const startsWithCalls = (): LogRow[] => [tool(1), tool(2), tool(3, 'Read'), row({ ts: at(9, 5), content: 'answer' })]
  const endsWithCalls = (): LogRow[] => [row({ ts: at(9, 0), role: 'user', content: 'q' }), tool(1), tool(2)]

  it('a fold that starts the window, with the start not held, is "at least": the older rows may be calls too', () => {
    const [f] = folds(buildChatBlocks(startsWithCalls(), NOW, { atStart: false, atEnd: true }))
    expect(f.label).toBe('3+ tools')
    expect(f.detail).toBe('Bash 2+ \u00b7 Read 1+')
  })

  it('the same fold with the start held is the whole of it', () => {
    const [f] = folds(buildChatBlocks(startsWithCalls(), NOW, { atStart: true, atEnd: true }))
    expect(f.label).toBe('3 tools')
    expect(f.detail).toBe('Bash 2 \u00b7 Read 1')
  })

  it('a fold that ends the window, with the end not held, is "at least" too; with the end held it is not', () => {
    expect(folds(buildChatBlocks(endsWithCalls(), NOW, { atStart: true, atEnd: false }))[0].label).toBe('2+ tools')
    expect(folds(buildChatBlocks(endsWithCalls(), NOW, { atStart: true, atEnd: true }))[0].label).toBe('2 tools')
  })

  it('a fold between two messages is never cut, whatever is held', () => {
    const rows = [row({ ts: at(9, 0), role: 'user', content: 'q' }), tool(1), tool(2), row({ ts: at(9, 5), content: 'a' })]
    expect(folds(buildChatBlocks(rows, NOW, { atStart: false, atEnd: false }))[0].label).toBe('2 tools')
  })

  it('with no word on the edges the window is taken as whole (the other callers)', () => {
    expect(folds(buildChatBlocks(startsWithCalls(), NOW))[0].label).toBe('3 tools')
  })

  it('a single call at the edge is still "at least" one, so its name is not given as the whole', () => {
    const [f] = folds(buildChatBlocks([tool(1), row({ ts: at(9, 5), content: 'a' })], NOW, { atStart: false, atEnd: true }))
    expect(f.label).toBe('1+ tools')
  })
})

describe('buildChatBlocks: what is a tool', () => {
  it('a subagent step that has no tool is counted as a subagent message, never as a tool', () => {
    const rows = [
      row({ ts: at(9, 0), role: 'user', content: 'q' }),
      row({ ts: at(9, 1), kind: 'sidechain', content: 'subagent words' }),
      row({ ts: at(9, 2), kind: 'sidechain', toolName: 'Read' }),
      tool(3, 'Bash'),
      row({ ts: at(9, 5), content: 'a' }),
    ]
    const [f] = folds(buildChatBlocks(rows, NOW))
    expect(f.label).toBe('1 subagent message \u00b7 2 tools')
    expect(f.detail).toBe('Bash 1 \u00b7 Read 1')
  })
})

describe('buildChatBlocks: the end of a conversation after a rotation', () => {
  it('a rotation that is the last row says nothing when the end is held', () => {
    const rows = [row({ ts: at(9, 0), role: 'user', content: 'q' }), row({ ts: at(9, 1), kind: 'clear', role: 'system' })]
    expect(buildChatBlocks(rows, NOW, { atStart: true, atEnd: true }).map((b) => b.type)).toEqual(['day', 'prompt'])
    expect(buildChatBlocks(rows, NOW, { atStart: true, atEnd: false }).map((b) => b.type)).toEqual(['day', 'prompt', 'divider'])
  })
})
