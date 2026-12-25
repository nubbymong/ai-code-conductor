/**
 * The real-CLI suite reads its hook recorder's file while the recorder writes
 * it (tests/integration/codex-real-cli-conformance.test.ts): a look that comes
 * part way through a line must leave that line for the next look.
 */
import { describe, it, expect } from 'vitest'
import { wholeJsonLines } from '../../helpers/whole-json-lines'

const FIRST = '{"hook_event_name":"PreToolUse","tool_name":"Bash"}'
const SECOND = '{"hook_event_name":"PermissionRequest","tool_name":"Bash"}'

describe('the records of a file that is being written', () => {
  it('reads every line that has its line feed', () => {
    expect(wholeJsonLines(`${FIRST}\n${SECOND}\n`).map((r) => r.hook_event_name)).toEqual(['PreToolUse', 'PermissionRequest'])
    expect(wholeJsonLines('')).toEqual([])
  })

  it('leaves a last line that is still being written for the next look', () => {
    expect(wholeJsonLines(`${FIRST}\n${SECOND.slice(0, 30)}`).map((r) => r.hook_event_name)).toEqual(['PreToolUse'])
    expect(wholeJsonLines(FIRST.slice(0, 10))).toEqual([])
    // Whole as text but without its line feed: the same.
    expect(wholeJsonLines(`${FIRST}\n${SECOND}`)).toHaveLength(1)
  })
})
