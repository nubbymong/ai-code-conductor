/**
 * Pure unit tests for transcript-normalizer.ts.
 *
 * Fixtures are shaped after the real 605k-line histogram (2026-06-06) so every
 * branch is validated against real-world data patterns, not invented shapes.
 *
 * IMPORTANT: This is a plain vitest test — NOT a native test. The normalizer
 * has zero runtime deps beyond TypeScript, so no Electron ABI or sqlite is
 * involved. Do NOT rename to *.native.test.ts.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { makeNormalizer, recordTypeName, classifyUserText, PARSER_VERSION, type MessageKind } from '../../../src/main/logging/transcript-normalizer'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function line(obj: object): string {
  return JSON.stringify(obj)
}

function userEntry(content: unknown, extra?: object): object {
  return {
    type: 'user',
    timestamp: '2024-01-15T10:00:00.000Z',
    message: { role: 'user', content },
    ...extra,
  }
}

function assistantEntry(content: unknown, extra?: object): object {
  return {
    type: 'assistant',
    timestamp: '2024-01-15T10:01:00.000Z',
    message: { role: 'assistant', content },
    ...extra,
  }
}

// ---------------------------------------------------------------------------
// PARSER_VERSION export
// ---------------------------------------------------------------------------

describe('PARSER_VERSION', () => {
  it('is exported as a number (currently 3: a user row has a kind of its own, the titles come out as facts)', () => {
    expect(typeof PARSER_VERSION).toBe('number')
    expect(PARSER_VERSION).toBe(3)
  })
})

// ---------------------------------------------------------------------------
// makeNormalizer — basic construction
// ---------------------------------------------------------------------------

describe('makeNormalizer', () => {
  it('returns an object with push() and stats', () => {
    const n = makeNormalizer()
    expect(typeof n.push).toBe('function')
    expect(n.stats).toEqual({ malformed: 0, skippedMeta: 0, unknown: 0, unknownParts: 0, unknownTypes: [] })
  })

  it('starts idx at 0 by default', () => {
    const n = makeNormalizer()
    const msgs = n.push(line(assistantEntry('hello')))
    expect(msgs[0].idx).toBe(0)
  })

  it('starts idx at startIdx when provided', () => {
    const n = makeNormalizer({ startIdx: 42 })
    const msgs = n.push(line(assistantEntry('hello')))
    expect(msgs[0].idx).toBe(42)
  })
})

// ---------------------------------------------------------------------------
// Text message — plain string content
// ---------------------------------------------------------------------------

describe('plain-string content', () => {
  it('produces a single message with kind "message"', () => {
    const n = makeNormalizer()
    const msgs = n.push(line(assistantEntry('Hello **world**!')))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].role).toBe('assistant')
    expect(msgs[0].kind).toBe('message')
    expect(msgs[0].content).toBe('Hello **world**!')
    expect(msgs[0].toolName).toBeUndefined()
  })

  it('preserves markdown verbatim (no escaping)', () => {
    const n = makeNormalizer()
    const md = '# Heading\n\n- **bold**\n- `code`\n> blockquote'
    const msgs = n.push(line(assistantEntry(md)))
    expect(msgs[0].content).toBe(md)
  })

  it('maps user role correctly from string content', () => {
    const n = makeNormalizer()
    const msgs = n.push(line(userEntry('User says hi')))
    expect(msgs[0].role).toBe('user')
    expect(msgs[0].kind).toBe('message')
    expect(msgs[0].content).toBe('User says hi')
  })

  it('yields empty array when content is whitespace-only', () => {
    const n = makeNormalizer()
    const cases = ['   ', '\n', '  \n  \t', '\t\t\n']
    for (const content of cases) {
      const msgs = n.push(line(assistantEntry(content)))
      expect(msgs).toHaveLength(0)
    }
  })
})

// ---------------------------------------------------------------------------
// Array content — text parts
// ---------------------------------------------------------------------------

describe('array content — text parts', () => {
  it('produces one message from a single text part', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([{ type: 'text', text: 'A single text part.' }])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].kind).toBe('message')
    expect(msgs[0].content).toBe('A single text part.')
  })

  it('joins multiple text parts with "\\n\\n"', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      { type: 'text', text: 'Part one.' },
      { type: 'text', text: 'Part two.' },
      { type: 'text', text: 'Part three.' },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].content).toBe('Part one.\n\nPart two.\n\nPart three.')
  })

  it('yields nothing when all text parts are empty/whitespace', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      { type: 'text', text: '' },
      { type: 'text', text: '   ' },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// tool_use parts → tool_call rows
// ---------------------------------------------------------------------------

describe('tool_use parts → tool_call', () => {
  it('produces a tool_call row with toolName and bounded toolMeta', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      {
        type: 'tool_use',
        name: 'Read',
        input: { file_path: '/src/foo.ts', extra: 'ignored' },
      },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].kind).toBe('tool_call')
    expect(msgs[0].toolName).toBe('Read')
    expect(msgs[0].content).toBe('')
    // toolMeta must be parseable JSON and include the file_path
    const meta = JSON.parse(msgs[0].toolMeta!)
    expect(meta.file_path).toBe('/src/foo.ts')
  })

  it('extracts the known preview keys (file_path, command, url, query, pattern, prompt, description)', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      {
        type: 'tool_use',
        name: 'MultiTool',
        input: {
          file_path: '/a/b.ts',
          command: 'ls -la',
          url: 'https://example.com',
          query: 'SELECT 1',
          pattern: '**/*.ts',
          prompt: 'Do something',
          description: 'A description',
          unrelated_key: 'should be absent',
        },
      },
    ])
    const msgs = n.push(line(entry))
    const meta = JSON.parse(msgs[0].toolMeta!)
    expect(meta.file_path).toBe('/a/b.ts')
    expect(meta.command).toBe('ls -la')
    expect(meta.url).toBe('https://example.com')
    expect(meta.query).toBe('SELECT 1')
    expect(meta.pattern).toBe('**/*.ts')
    expect(meta.prompt).toBe('Do something')
    expect(meta.description).toBe('A description')
    expect(meta.unrelated_key).toBeUndefined()
  })

  it('truncates each extracted value to 200 chars', () => {
    const n = makeNormalizer()
    const longValue = 'x'.repeat(300)
    const entry = assistantEntry([
      {
        type: 'tool_use',
        name: 'Write',
        input: { file_path: longValue },
      },
    ])
    const msgs = n.push(line(entry))
    const meta = JSON.parse(msgs[0].toolMeta!)
    expect(meta.file_path.length).toBeLessThanOrEqual(200)
  })

  it('keeps total toolMeta ≤ 2KB even when input is 10KB', () => {
    const n = makeNormalizer()
    // Build a 10KB input value
    const bigValue = 'A'.repeat(10_000)
    const entry = assistantEntry([
      {
        type: 'tool_use',
        name: 'Write',
        input: {
          file_path: bigValue,
          command: bigValue,
          url: bigValue,
          query: bigValue,
          pattern: bigValue,
          prompt: bigValue,
          description: bigValue,
        },
      },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].kind).toBe('tool_call')
    expect(msgs[0].toolMeta!.length).toBeLessThanOrEqual(2048)
    // Verify the output is valid JSON
    expect(() => JSON.parse(msgs[0].toolMeta!)).not.toThrow()
  })

  it('produces valid JSON ≤ 2KB for toolMeta even with extreme inputs on all 7 preview keys', () => {
    const n = makeNormalizer()
    // Craft inputs that stress all 7 keys with large values to trigger cap logic
    const entry = assistantEntry([
      {
        type: 'tool_use',
        name: 'MultiTool',
        input: {
          file_path: 'x'.repeat(300),
          command: 'y'.repeat(300),
          url: 'z'.repeat(300),
          query: 'q'.repeat(300),
          pattern: 'p'.repeat(300),
          prompt: 'r'.repeat(300),
          description: 'd'.repeat(300),
        },
      },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    const meta = msgs[0].toolMeta!
    expect(meta.length).toBeLessThanOrEqual(2048)
    // Verify the output is valid JSON (either the full preview or the truncation sentinel)
    const parsed = JSON.parse(meta)
    expect(parsed).toBeDefined()
  })

  it('produces one tool_call per tool_use part', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      { type: 'tool_use', name: 'ToolA', input: { command: 'a' } },
      { type: 'tool_use', name: 'ToolB', input: { command: 'b' } },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(2)
    expect(msgs[0].toolName).toBe('ToolA')
    expect(msgs[1].toolName).toBe('ToolB')
    expect(msgs[0].kind).toBe('tool_call')
    expect(msgs[1].kind).toBe('tool_call')
  })
})

// ---------------------------------------------------------------------------
// tool_result parts → skipped
// ---------------------------------------------------------------------------

describe('tool_result parts → skipped', () => {
  it('a user entry whose content is all tool_result yields []', () => {
    const n = makeNormalizer()
    // Classic user-role tool_result entry
    const entry = userEntry([
      { type: 'tool_result', tool_use_id: 'abc', content: 'result text' },
      { type: 'tool_result', tool_use_id: 'def', content: 'another result' },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(0)
  })

  it('skips tool_result parts in a mixed entry, keeps text + tool_use', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      { type: 'text', text: 'Here is my plan.' },
      { type: 'tool_use', name: 'Bash', input: { command: 'echo hi' } },
      { type: 'tool_result', tool_use_id: 'xyz', content: 'hi' },
    ])
    const msgs = n.push(line(entry))
    // Expect: 1 message (text) + 1 tool_call (tool_use); tool_result silently dropped
    expect(msgs).toHaveLength(2)
    expect(msgs[0].kind).toBe('message')
    expect(msgs[0].content).toBe('Here is my plan.')
    expect(msgs[1].kind).toBe('tool_call')
    expect(msgs[1].toolName).toBe('Bash')
  })
})

// ---------------------------------------------------------------------------
// thinking parts → skipped
// ---------------------------------------------------------------------------

describe('thinking parts → skipped', () => {
  it('does not emit rows for thinking parts', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      { type: 'thinking', thinking: '<extended thinking content>' },
      { type: 'text', text: 'The answer is 42.' },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].kind).toBe('message')
    expect(msgs[0].content).toBe('The answer is 42.')
  })

  it('yields nothing when an entry has ONLY thinking parts', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      { type: 'thinking', thinking: 'just thinking...' },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// image parts → '[image]' in message
// ---------------------------------------------------------------------------

describe('image parts → [image]', () => {
  it('appends literal "[image]" to message content for each image part', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'abc==' } },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].kind).toBe('message')
    expect(msgs[0].content).toContain('[image]')
  })

  it('includes [image] among text parts in a mixed entry', () => {
    const n = makeNormalizer()
    const entry = userEntry([
      { type: 'text', text: 'Look at this:' },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'xyz==' } },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].content).toContain('Look at this:')
    expect(msgs[0].content).toContain('[image]')
  })
})

// ---------------------------------------------------------------------------
// isSidechain → kind 'sidechain'
// ---------------------------------------------------------------------------

describe('isSidechain entries', () => {
  it('sets kind to "sidechain" for a plain-string entry with isSidechain:true', () => {
    const n = makeNormalizer()
    const entry = assistantEntry('Plain text sidechain output.', { isSidechain: true })
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].kind).toBe('sidechain')
    expect(msgs[0].content).toBe('Plain text sidechain output.')
  })

  it('sets kind to "sidechain" for a text-part entry with isSidechain:true', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([{ type: 'text', text: 'Sub-agent output.' }], { isSidechain: true })
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].kind).toBe('sidechain')
  })

  it('sets kind to "sidechain" on tool_call rows too when isSidechain:true', () => {
    const n = makeNormalizer()
    const entry = assistantEntry(
      [{ type: 'tool_use', name: 'BashTool', input: { command: 'pwd' } }],
      { isSidechain: true },
    )
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    expect(msgs[0].kind).toBe('sidechain')
  })
})

// ---------------------------------------------------------------------------
// LOGS40 PR 4: Index subagents off. A run started with the switch off stores no
// row of a subagent (an entry flagged isSidechain: its text and its tool calls).
// A normalizer with no say keeps them as before (a run started before the
// change). The reader's own rows are never touched.
// ---------------------------------------------------------------------------

describe('Index subagents off (subagents: false)', () => {
  it('stores no row for a subagent\'s text, and none for its tool calls', () => {
    const n = makeNormalizer({ subagents: false })
    expect(n.push(line(assistantEntry('Sub-agent output.', { isSidechain: true })))).toEqual([])
    expect(n.push(line(assistantEntry([{ type: 'text', text: 'More from the sub-agent.' }], { isSidechain: true })))).toEqual([])
    expect(n.push(line(assistantEntry([{ type: 'tool_use', name: 'BashTool', input: { command: 'pwd' } }], { isSidechain: true })))).toEqual([])
  })

  it('the reader\'s words, the main reply and its tool calls are stored with the indexes in a row (a subagent entry between them leaves no gap)', () => {
    const n = makeNormalizer({ subagents: false })
    const a = n.push(line(userEntry('Please check the retry test.')))
    const skipped = n.push(line(assistantEntry('Sub-agent output.', { isSidechain: true })))
    const b = n.push(line(assistantEntry([{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }])))
    const c = n.push(line(assistantEntry('Done.')))
    expect(skipped).toEqual([])
    expect([...a, ...b, ...c].map((m) => [m.idx, m.kind])).toEqual([[0, 'message'], [1, 'tool_call'], [2, 'message']])
  })

  it('control: with subagents unsaid or true the subagent\'s rows are kept as they were', () => {
    for (const opts of [undefined, {}, { subagents: true }]) {
      const n = makeNormalizer(opts)
      const msgs = n.push(line(assistantEntry('Sub-agent output.', { isSidechain: true })))
      expect(msgs.map((m) => m.kind)).toEqual(['sidechain'])
    }
  })
})

// ---------------------------------------------------------------------------
// Skip-list — known metadata types
// ---------------------------------------------------------------------------

// INTENTIONAL GOLDEN COPY: this array mirrors the SKIP_TYPES Set in transcript-normalizer.ts.
// If the src Set changes, update both places and bump PARSER_VERSION.
const SKIP_TYPES = [
  'attachment',
  'last-prompt',
  'pr-link',
  'permission-mode',
  'custom-title',
  'agent-name',
  'system',
  'queue-operation',
  'mode',
  'ai-title',
  'progress',
  'worktree-state',
  'file-history-snapshot',
  'summary',
  // LOG1: Claude Code's internal records, written since about October, which
  // the app never shows (its copies of API requests and their blobs, data-flow
  // records, file-history deltas, the latch, the session owner, the bridge).
  'api-request',
  'api-request-blob',
  'data-flow-records',
  'file-history-delta',
  'atis-latch',
  'session-owner',
  'bridge-session',
] as const

describe('skip-list metadata types', () => {
  for (const t of SKIP_TYPES) {
    it(`silently skips type "${t}" and increments skippedMeta`, () => {
      const n = makeNormalizer()
      const msgs = n.push(line({ type: t, timestamp: '2024-01-01T00:00:00.000Z', data: {} }))
      expect(msgs).toHaveLength(0)
      expect(n.stats.skippedMeta).toBe(1)
      expect(n.stats.unknown).toBe(0)
    })
  }

  it('skips entries with isMeta:true regardless of type', () => {
    const n = makeNormalizer()
    const msgs = n.push(line({ type: 'some-meta', isMeta: true, data: 'x' }))
    expect(msgs).toHaveLength(0)
    expect(n.stats.skippedMeta).toBe(1)
  })

  it('counts multiple skip-list entries in stats.skippedMeta', () => {
    const n = makeNormalizer()
    n.push(line({ type: 'attachment' }))
    n.push(line({ type: 'pr-link' }))
    n.push(line({ type: 'permission-mode' }))
    expect(n.stats.skippedMeta).toBe(3)
  })
})

// ---------------------------------------------------------------------------
// Unknown types: counted and named, never stored (LOG1)
// ---------------------------------------------------------------------------

describe('unknown types', () => {
  it('a user/assistant entry with the message field absent gives no row and is counted', () => {
    const n = makeNormalizer()
    const entry = { type: 'user', timestamp: '2024-01-01T00:00:00.000Z', data: { foo: 'bar' } }
    expect(n.push(line(entry))).toEqual([])
    expect(n.stats.unknown).toBe(1)
  })

  it('a user/assistant entry with message: null gives no row and is counted', () => {
    const n = makeNormalizer()
    const entry = { type: 'assistant', timestamp: '2024-01-01T00:00:00.000Z', message: null }
    expect(n.push(line(entry))).toEqual([])
    expect(n.stats.unknown).toBe(1)
  })

  it('a user/assistant entry whose content shape cannot be read gives no row and is counted', () => {
    const n = makeNormalizer()
    expect(n.push(line({ type: 'assistant', message: { role: 'assistant', content: 42 } }))).toEqual([])
    expect(n.push(line({ type: 'user', message: { role: 'user', content: null } }))).toEqual([])
    expect(n.stats.unknown).toBe(2)
  })

  it('a novel record type gives no row; stats.unknown counts it and stats.unknownTypes keeps its name once', () => {
    const n = makeNormalizer()
    const entry = { type: 'future-record', timestamp: '2024-01-01T00:00:00.000Z', data: { foo: 'bar' } }
    expect(n.push(line(entry))).toEqual([])
    expect(n.push(line(entry))).toEqual([])
    expect(n.stats.unknown).toBe(2)
    expect(n.stats.unknownTypes).toEqual(['future-record'])
    expect(n.stats.skippedMeta).toBe(0)
  })

  it('a novel type takes no idx', () => {
    const n = makeNormalizer()
    n.push(line({ type: 'future-record' }))
    expect(n.push(line(assistantEntry('After.')))[0].idx).toBe(0)
  })

  it('counts unknown entries in stats.unknown, each name once', () => {
    const n = makeNormalizer()
    n.push(line({ type: 'hologram' }))
    n.push(line({ type: 'wormhole' }))
    n.push(line({ type: 'hologram' }))
    expect(n.stats.unknown).toBe(3)
    expect(n.stats.unknownTypes).toEqual(['hologram', 'wormhole'])
    expect(n.stats.skippedMeta).toBe(0)
  })

  it('a record with no type, or a type that is not a string, is counted under (other)', () => {
    const n = makeNormalizer()
    expect(n.push(line({ data: 1 }))).toEqual([])
    expect(n.push(line({ type: 7 }))).toEqual([])
    expect(n.stats.unknown).toBe(2)
    expect(n.stats.unknownTypes).toEqual(['(other)'])
  })

  it('a user/assistant entry that cannot be read is named by its type', () => {
    const n = makeNormalizer()
    n.push(line({ type: 'user', message: null }))
    expect(n.stats.unknownTypes).toEqual(['user'])
  })
})

describe('recordTypeName', () => {
  it('keeps a name of 1 to 64 characters of letters, digits, underscore, dot and dash as it is', () => {
    for (const ok of ['a', 'api-request', 'File.History_2', 'A'.repeat(64)]) expect(recordTypeName(ok)).toBe(ok)
  })

  it('anything else is (other): too long, empty, a space or a control character, not a string', () => {
    for (const bad of ['A'.repeat(65), '', 'has space', 'tab\there', 'new\nline', 'bell\u0007', 'esc\u001b[31m', 'caf\u00e9', 'a/b', 7, null, undefined, {}]) {
      expect(recordTypeName(bad), String(bad)).toBe('(other)')
    }
  })

  it('a 65-character type is stored as (other), never as given', () => {
    const n = makeNormalizer()
    n.push(line({ type: 'B'.repeat(65) }))
    n.push(line({ type: 'has space' }))
    expect(n.stats.unknownTypes).toEqual(['(other)'])
  })

  it('keeps at most 32 names a normalizer', () => {
    const n = makeNormalizer()
    for (let i = 0; i < 40; i++) n.push(line({ type: `novel-${i}` }))
    expect(n.stats.unknown).toBe(40)
    expect(n.stats.unknownTypes).toHaveLength(32)
    expect(n.stats.unknownTypes[0]).toBe('novel-0')
    expect(n.stats.unknownTypes[31]).toBe('novel-31')
  })
})

describe('Claude Code internal records (LOG1)', () => {
  const internals: Array<Record<string, unknown>> = [
    { type: 'api-request', timestamp: '2026-10-01T10:00:00.000Z', params: {} },
    { type: 'api-request-blob', message: {} },
    { type: 'data-flow-records', records: [] },
    { type: 'file-history-delta', timestamp: '2026-10-01T10:00:00.000Z' },
    { type: 'atis-latch' },
    { type: 'session-owner' },
    { type: 'bridge-session' },
  ]

  it('none of them is stored; each is metadata (skippedMeta), not unknown, and none is named', () => {
    const n = makeNormalizer()
    for (const rec of internals) expect(n.push(line(rec))).toEqual([])
    expect(n.stats.skippedMeta).toBe(internals.length)
    expect(n.stats.unknown).toBe(0)
    expect(n.stats.unknownTypes).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Malformed JSON
// ---------------------------------------------------------------------------

describe('malformed JSON', () => {
  it('returns [] for a non-parseable line', () => {
    const n = makeNormalizer()
    const msgs = n.push('{ this is not valid json }}}')
    expect(msgs).toHaveLength(0)
    expect(n.stats.malformed).toBe(1)
  })

  it('never throws on malformed input', () => {
    const n = makeNormalizer()
    expect(() => n.push('totally not json at all!!')).not.toThrow()
    expect(() => n.push('')).not.toThrow()
    expect(() => n.push('null')).not.toThrow()
    expect(() => n.push('42')).not.toThrow()
    expect(() => n.push('"just a string"')).not.toThrow()
  })

  it('returns [] for bare JSON values (null, number, string, array) and increments malformed', () => {
    const n = makeNormalizer()
    const cases = ['null', '42', '"just a string"', '[1,2]']
    for (const input of cases) {
      const msgs = n.push(input)
      expect(msgs).toHaveLength(0)
    }
    expect(n.stats.malformed).toBe(4)
  })

  it('counts multiple malformed lines in stats.malformed', () => {
    const n = makeNormalizer()
    n.push('bad json 1')
    n.push('bad json 2')
    n.push('bad json 3')
    expect(n.stats.malformed).toBe(3)
  })
})

// ---------------------------------------------------------------------------
// idx sequencing
// ---------------------------------------------------------------------------

describe('idx sequencing', () => {
  it('assigns sequential idx across pushes', () => {
    const n = makeNormalizer()
    const msgs1 = n.push(line(assistantEntry('First')))
    const msgs2 = n.push(line(assistantEntry('Second')))
    const msgs3 = n.push(line(assistantEntry('Third')))
    expect(msgs1[0].idx).toBe(0)
    expect(msgs2[0].idx).toBe(1)
    expect(msgs3[0].idx).toBe(2)
  })

  it('continues idx from startIdx', () => {
    const n = makeNormalizer({ startIdx: 100 })
    const m1 = n.push(line(assistantEntry('A')))
    const m2 = n.push(line(assistantEntry('B')))
    expect(m1[0].idx).toBe(100)
    expect(m2[0].idx).toBe(101)
  })

  it('increments idx for each message and each tool_call emitted from one entry', () => {
    const n = makeNormalizer({ startIdx: 10 })
    // One entry with text + two tool_use → 3 rows
    const entry = assistantEntry([
      { type: 'text', text: 'Doing stuff.' },
      { type: 'tool_use', name: 'ToolA', input: { command: 'a' } },
      { type: 'tool_use', name: 'ToolB', input: { command: 'b' } },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(3)
    expect(msgs[0].idx).toBe(10)
    expect(msgs[1].idx).toBe(11)
    expect(msgs[2].idx).toBe(12)
    // Next push continues from 13
    const next = n.push(line(assistantEntry('After.')))
    expect(next[0].idx).toBe(13)
  })

  it('skipped entries do not consume idx', () => {
    const n = makeNormalizer()
    n.push(line({ type: 'attachment' }))
    n.push(line({ type: 'pr-link' }))
    const msgs = n.push(line(assistantEntry('After skips.')))
    expect(msgs[0].idx).toBe(0) // idx 0, not 2
  })

  it('malformed lines do not consume idx', () => {
    const n = makeNormalizer()
    n.push('not json')
    const msgs = n.push(line(assistantEntry('After malformed.')))
    expect(msgs[0].idx).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Timestamp handling
// ---------------------------------------------------------------------------

describe('timestamp handling', () => {
  it('parses ISO timestamp string to epoch ms', () => {
    const n = makeNormalizer()
    const msgs = n.push(line(assistantEntry('Hi', { timestamp: '2024-06-01T12:00:00.000Z' })))
    expect(msgs[0].ts).toBe(new Date('2024-06-01T12:00:00.000Z').getTime())
  })

  it('accepts numeric ts field directly', () => {
    const n = makeNormalizer()
    const entry = { type: 'assistant', ts: 1717243200000, message: { role: 'assistant', content: 'hi' } }
    const msgs = n.push(line(entry))
    expect(msgs[0].ts).toBe(1717243200000)
  })

  it('inherits lastTs when timestamp is missing on a KEPT entry', () => {
    const n = makeNormalizer()
    // First entry sets the lastTs
    n.push(line({ type: 'assistant', timestamp: '2024-06-01T12:00:00.000Z', message: { role: 'assistant', content: 'First.' } }))
    // Second entry has no timestamp — should inherit
    const msgs = n.push(line({ type: 'assistant', message: { role: 'assistant', content: 'Second.' } }))
    expect(msgs[0].ts).toBe(new Date('2024-06-01T12:00:00.000Z').getTime())
  })

  it('uses 0 as ts when there is no timestamp and no lastTs', () => {
    const n = makeNormalizer()
    const msgs = n.push(line({ type: 'assistant', message: { role: 'assistant', content: 'No ts.' } }))
    expect(msgs[0].ts).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Role fallback
// ---------------------------------------------------------------------------

describe('role fallback', () => {
  it('uses message.role when available', () => {
    const n = makeNormalizer()
    const msgs = n.push(line({ type: 'user', message: { role: 'user', content: 'hello' } }))
    expect(msgs[0].role).toBe('user')
  })

  it('falls back to entry type when message.role is missing', () => {
    const n = makeNormalizer()
    const msgs = n.push(line({ type: 'assistant', message: { content: 'hello' } }))
    expect(msgs[0].role).toBe('assistant')
  })

  it('falls back to entry type for plain-string content too', () => {
    const n = makeNormalizer()
    const msgs = n.push(line({ type: 'user', message: { content: 'plain string' } }))
    expect(msgs[0].role).toBe('user')
  })
})

// ---------------------------------------------------------------------------
// Mixed scenario: realistic assistant turn
// ---------------------------------------------------------------------------

describe('realistic mixed assistant turn', () => {
  it('produces message + tool_calls only (tool_result + thinking dropped)', () => {
    const n = makeNormalizer({ startIdx: 5 })
    const entry = {
      type: 'assistant',
      timestamp: '2024-06-06T09:00:00.000Z',
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'Let me think…' },
          { type: 'text', text: 'I will read that file.' },
          { type: 'tool_use', name: 'Read', input: { file_path: '/src/foo.ts' } },
          { type: 'tool_use', name: 'Bash', input: { command: 'npm test' } },
          // tool_result shouldn't appear in assistant turns in practice, but handle defensively
        ],
      },
    }
    const msgs = n.push(line(entry))
    // thinking skipped → text(message) + Read(tool_call) + Bash(tool_call) = 3
    expect(msgs).toHaveLength(3)
    expect(msgs[0]).toMatchObject({ idx: 5, kind: 'message', content: 'I will read that file.', role: 'assistant' })
    expect(msgs[1]).toMatchObject({ idx: 6, kind: 'tool_call', toolName: 'Read' })
    expect(msgs[2]).toMatchObject({ idx: 7, kind: 'tool_call', toolName: 'Bash' })
  })
})

// ---------------------------------------------------------------------------
// Summary / stat consistency
// ---------------------------------------------------------------------------

describe('stats consistency', () => {
  it('stats object is the same reference throughout (not cloned per push)', () => {
    const n = makeNormalizer()
    const stats1 = n.stats
    n.push(line({ type: 'attachment' }))
    expect(n.stats).toBe(stats1) // same reference
    expect(stats1.skippedMeta).toBe(1)
  })

  it('all three counters are independent', () => {
    const n = makeNormalizer()
    n.push('bad json')                                        // malformed
    n.push(line({ type: 'attachment' }))                     // skippedMeta
    n.push(line({ type: 'hologram', id: 1 }))                // unknown
    expect(n.stats).toEqual({ malformed: 1, skippedMeta: 1, unknown: 1, unknownParts: 0, unknownTypes: ['hologram'] })
  })
})

// ---------------------------------------------------------------------------
// unknownParts telemetry (task 1)
// ---------------------------------------------------------------------------

describe('unknownParts telemetry', () => {
  it('increments unknownParts for a non-object content part (null)', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([null, { type: 'text', text: 'ok' }])
    n.push(line(entry))
    expect(n.stats.unknownParts).toBe(1)
    expect(n.stats.unknown).toBe(0) // entry-level counter unchanged
  })

  it('increments unknownParts for an unknown part type object', () => {
    const n = makeNormalizer()
    const entry = assistantEntry([
      { type: 'hologram_part', data: 'x' },
      { type: 'text', text: 'hello' },
    ])
    n.push(line(entry))
    expect(n.stats.unknownParts).toBe(1)
  })

  it('accumulates unknownParts across multiple entries', () => {
    const n = makeNormalizer()
    n.push(line(assistantEntry([{ type: 'alien' }])))
    n.push(line(assistantEntry([42, null]))) // two non-object parts
    expect(n.stats.unknownParts).toBe(3)
  })
})

// ---------------------------------------------------------------------------
// startTs option — seed lastTs for resume (task 2)
// ---------------------------------------------------------------------------

describe('startTs option', () => {
  it('uses startTs as lastTs when no timestamp in entry', () => {
    const seedTs = new Date('2024-03-01T00:00:00.000Z').getTime()
    const n = makeNormalizer({ startTs: seedTs })
    const msgs = n.push(line({ type: 'assistant', message: { role: 'assistant', content: 'No ts.' } }))
    expect(msgs[0].ts).toBe(seedTs)
  })

  it('overrides startTs when entry has its own timestamp', () => {
    const seedTs = new Date('2024-01-01T00:00:00.000Z').getTime()
    const entryTs = new Date('2024-06-01T12:00:00.000Z').getTime()
    const n = makeNormalizer({ startTs: seedTs })
    const msgs = n.push(line(assistantEntry('Hi', { timestamp: '2024-06-01T12:00:00.000Z' })))
    expect(msgs[0].ts).toBe(entryTs)
  })

  it('startTs defaults to 0 when not provided', () => {
    const n = makeNormalizer()
    const msgs = n.push(line({ type: 'assistant', message: { role: 'assistant', content: 'No ts.' } }))
    expect(msgs[0].ts).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// toolMeta total-cap: drop trailing keys, not all-or-nothing (task 3)
// ---------------------------------------------------------------------------

describe('toolMeta cap — drop trailing keys', () => {
  it('drops trailing keys in reverse order until JSON fits ≤ 2048', () => {
    const n = makeNormalizer()
    // All 7 keys at 200 chars each → total ~7*215 chars ≈ 1505 chars, easily fits.
    // Use 180 chars each to ensure total > 2048 when we add JSON overhead:
    // 7 * (200+overhead) > 2048.  Use exact 200-char values for each key.
    const val200 = 'A'.repeat(200)
    const entry = assistantEntry([{
      type: 'tool_use',
      name: 'T',
      input: {
        file_path: val200,
        command: val200,
        url: val200,
        query: val200,
        pattern: val200,
        prompt: val200,
        description: val200,
      },
    }])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(1)
    const meta = msgs[0].toolMeta!
    expect(meta.length).toBeLessThanOrEqual(2048)
    const parsed = JSON.parse(meta) // must still be valid JSON
    expect(parsed).toBeDefined()
    // Must NOT be the all-or-nothing sentinel — file_path should survive
    if (parsed._truncated !== true) {
      expect(parsed.file_path).toBeDefined()
    }
  })

  it('retains file_path when only the tail keys pushed it over the cap', () => {
    const n = makeNormalizer()
    // Craft a scenario: file_path fits alone, but adding description overflows.
    const val200 = 'B'.repeat(200)
    const entry = assistantEntry([{
      type: 'tool_use',
      name: 'T',
      input: { file_path: val200, description: val200 },
    }])
    const msgs = n.push(line(entry))
    const parsed = JSON.parse(msgs[0].toolMeta!)
    // After dropping description, file_path alone fits; _truncated must NOT appear
    if ('_truncated' in parsed) {
      // If sentinel, that means even file_path alone ≥ 2048 — shouldn't happen here
      throw new Error('Unexpected _truncated sentinel when file_path alone fits')
    }
    expect(parsed.file_path).toBeDefined()
  })
})

// ---------------------------------------------------------------------------
// Interleaved [text, tool_use, text] → 3 rows in order (task 4)
// ---------------------------------------------------------------------------

describe('interleaved text + tool_use + text → ordered rows', () => {
  it('produces message/tool_call/message with consecutive idx', () => {
    const n = makeNormalizer({ startIdx: 0 })
    const entry = assistantEntry([
      { type: 'text', text: 'Before the tool call.' },
      { type: 'tool_use', name: 'Read', input: { file_path: '/foo.ts' } },
      { type: 'text', text: 'After the tool call.' },
    ])
    const msgs = n.push(line(entry))
    expect(msgs).toHaveLength(3)
    // Order: message → tool_call → message
    expect(msgs[0].kind as MessageKind).toBe('message')
    expect(msgs[0].content).toBe('Before the tool call.')
    expect(msgs[0].idx).toBe(0)
    expect(msgs[1].kind as MessageKind).toBe('tool_call')
    expect(msgs[1].toolName).toBe('Read')
    expect(msgs[1].idx).toBe(1)
    expect(msgs[2].kind as MessageKind).toBe('message')
    expect(msgs[2].content).toBe('After the tool call.')
    expect(msgs[2].idx).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// Blank/whitespace-only lines → [] without counting malformed (task 6)
// ---------------------------------------------------------------------------

describe('blank / whitespace-only lines', () => {
  it('returns [] for a blank line without incrementing malformed', () => {
    const n = makeNormalizer()
    const msgs = n.push('')
    expect(msgs).toHaveLength(0)
    expect(n.stats.malformed).toBe(0)
  })

  it('returns [] for a whitespace-only line without incrementing malformed', () => {
    const n = makeNormalizer()
    const msgs = n.push('   \n\t  ')
    expect(msgs).toHaveLength(0)
    expect(n.stats.malformed).toBe(0)
  })

  it('trailing-newline files: blank lines do not inflate malformed', () => {
    const n = makeNormalizer()
    // Simulate reading a file that ends with \n: last "line" is ''
    n.push(line(assistantEntry('First line')))
    n.push('')  // trailing newline produces an empty string
    n.push('\n') // or a bare newline
    expect(n.stats.malformed).toBe(0)
    expect(n.stats.unknown).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Surrogate-pair guard at cap boundaries (task 7)
// ---------------------------------------------------------------------------

describe('surrogate-pair guard', () => {
  it('capMetaValue: no lone high surrogate in toolMeta value at 200-char boundary', () => {
    // Craft a tool input where file_path has an emoji high surrogate right at char 199
    const emoji = '🎉' // 🎉
    // Pad to 199 chars, then append emoji so high surrogate lands at index 199 (= cap boundary)
    const val = 'B'.repeat(199) + emoji + 'extra'
    const n = makeNormalizer()
    const entry = assistantEntry([{
      type: 'tool_use',
      name: 'T',
      input: { file_path: val },
    }])
    const msgs = n.push(line(entry))
    const meta = JSON.parse(msgs[0].toolMeta!)
    const fp: string = meta.file_path
    expect(fp.length).toBeLessThanOrEqual(200)
    // Must not end with a lone high surrogate
    expect(/[\uD800-\uDBFF]$/.test(fp)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// MessageKind type export (task 8)
// ---------------------------------------------------------------------------

describe('MessageKind type export', () => {
  it('the normalizer produces known MessageKind values', () => {
    const validKinds = new Set<MessageKind>(['message', 'tool_call', 'sidechain'])
    const n = makeNormalizer()
    // message
    n.push(line(assistantEntry('hi'))).forEach(m => expect(validKinds.has(m.kind as MessageKind)).toBe(true))
    // tool_call
    n.push(line(assistantEntry([{ type: 'tool_use', name: 'T', input: {} }])))
      .forEach(m => expect(validKinds.has(m.kind as MessageKind)).toBe(true))
    // sidechain
    n.push(line(assistantEntry('sub', { isSidechain: true })))
      .forEach(m => expect(validKinds.has(m.kind as MessageKind)).toBe(true))
    // a novel type makes no row, so there is no unknown kind
    expect(n.push(line({ type: 'novel', data: 'x' }))).toEqual([])
    expect(validKinds.has('unknown' as MessageKind)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Verbatim-realistic fixture: full CC user line (task 9)
// ---------------------------------------------------------------------------

describe('verbatim-realistic fixture: full CC JSONL line', () => {
  it('normalizes a real-world user entry with uuid/parentUuid/sessionId/cwd/version/requestId fields', () => {
    // Shaped after actual Claude Code JSONL transcripts (2026-06-06 histogram)
    const realisticEntry = {
      type: 'user',
      uuid: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      parentUuid: null,
      sessionId: 's-abc123xyz',
      timestamp: '2024-06-06T09:15:00.000Z',
      cwd: '/home/user/projects/myapp',
      version: '1.2.3',
      requestId: 'req-deadbeef',
      message: {
        role: 'user',
        content: 'Please read the README and tell me what this project does.',
      },
    }
    const n = makeNormalizer()
    const msgs = n.push(JSON.stringify(realisticEntry))
    // Extra fields (uuid, parentUuid, sessionId, cwd, version, requestId) are inert
    expect(msgs).toHaveLength(1)
    expect(msgs[0].role).toBe('user')
    expect(msgs[0].kind as MessageKind).toBe('message')
    expect(msgs[0].content).toBe('Please read the README and tell me what this project does.')
    expect(msgs[0].ts).toBe(new Date('2024-06-06T09:15:00.000Z').getTime())
    expect(n.stats.malformed).toBe(0)
    expect(n.stats.unknown).toBe(0)
  })
})

// P3.16 (M1): a Claude transcript's records written while not indexed are left
// out by record time, the rule the other assistant's records are read by.
describe('makeNormalizer with skip (P3.16, M1)', () => {
  const at = (s: number) => new Date(Date.UTC(2026, 8, 30, 10, 0, s)).toISOString()
  const ms = (s: number) => Date.UTC(2026, 8, 30, 10, 0, s)
  const user = (text: string, s: number | null) => JSON.stringify({ type: 'user', ...(s === null ? {} : { timestamp: at(s) }), message: { role: 'user', content: text } })
  const tool = (s: number) => JSON.stringify({ type: 'assistant', timestamp: at(s), message: { role: 'assistant', content: [{ type: 'text', text: 'running it' }, { type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } })
  const inWindow = (ts: number | null) => ts === null || (ts >= ms(10) && ts < ms(20))

  it('a run of records left out leaves one divider before the next rows kept, in idx order, idx continuing', () => {
    const n = makeNormalizer({ startIdx: 5, skip: inWindow, skippedLabel: 'off' })
    const rows = [user('before', 1), user('in-1', 11), tool(12), user('after', 21), tool(22)].flatMap((l) => n.push(l))
    expect(rows.map((r) => [r.idx, r.kind, r.kind === 'tool_call' ? r.toolName : r.content])).toEqual([
      [5, 'message', 'before'],
      [6, 'clear', 'off'],
      [7, 'message', 'after'],
      [8, 'message', 'running it'],
      [9, 'tool_call', 'Bash'],
    ])
    expect(rows[1].ts).toBe(ms(21))
  })

  it('a divider then a record giving several rows: all after the divider, nothing reused', () => {
    const n = makeNormalizer({ skip: inWindow, skippedLabel: 'off' })
    const rows = [user('in', 15), tool(25)].flatMap((l) => n.push(l))
    expect(rows.map((r) => [r.idx, r.kind])).toEqual([[0, 'clear'], [1, 'message'], [2, 'tool_call']])
    expect(n.push(user('next', 26))[0].idx).toBe(3)
  })

  it('without skip it reads as it always has (no divider, records with no time kept)', () => {
    const n = makeNormalizer()
    expect([user('no-time', null), user('in', 11)].flatMap((l) => n.push(l)).map((r) => r.content)).toEqual(['no-time', 'in'])
  })

  it('a malformed line is still counted as malformed, not taken for a record left out', () => {
    const n = makeNormalizer({ skip: () => true, skippedLabel: 'off' })
    expect(n.push('{not json')).toEqual([])
    expect(n.stats.malformed).toBe(1)
  })

  // LOG1: a stretch made only of records that give no rows leaves no divider.
  const internal = (s: number) => JSON.stringify({ type: 'api-request', timestamp: at(s), params: {} })
  const future = (s: number) => JSON.stringify({ type: 'future-record', timestamp: at(s) })

  it('a not-indexed stretch of only internal and unread records leaves no divider before the next kept row', () => {
    const n = makeNormalizer({ startIdx: 5, skip: inWindow, skippedLabel: 'off' })
    const rows = [user('before', 1), internal(11), future(12), internal(13), user('after', 21)].flatMap((l) => n.push(l))
    expect(rows.map((r) => [r.idx, r.kind, r.content])).toEqual([
      [5, 'message', 'before'],
      [6, 'message', 'after'],
    ])
  })

  it('an unreadable user entry (no message) in the stretch leaves no divider either', () => {
    const n = makeNormalizer({ skip: inWindow, skippedLabel: 'off' })
    const bad = JSON.stringify({ type: 'user', timestamp: at(14), message: null })
    const rows = [bad, user('after', 21)].flatMap((l) => n.push(l))
    expect(rows.map((r) => [r.idx, r.kind])).toEqual([[0, 'message']])
  })

  it('control: a stretch holding a user message still leaves its divider', () => {
    const n = makeNormalizer({ startIdx: 5, skip: inWindow, skippedLabel: 'off' })
    const rows = [internal(11), user('in', 12), future(13), user('after', 21)].flatMap((l) => n.push(l))
    expect(rows.map((r) => [r.idx, r.kind, r.content])).toEqual([
      [5, 'clear', 'off'],
      [6, 'message', 'after'],
    ])
  })
})

// ---------------------------------------------------------------------------
// LOGS40: the kind of a user row, and the facts a title record gives
// ---------------------------------------------------------------------------

describe('the kind of a user row (LOGS40)', () => {
  // Every text here is made up in the shapes the harness writes; a stored row is read by its text alone.
  const CASES: Array<[string, string, string]> = [
    ['command', 'a slash command', '<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>'],
    ['command', 'the output of a local command', '<local-command-stdout>Compacted</local-command-stdout>'],
    ['command', 'a shell line the user ran', '<bash-input>ls -la</bash-input>'],
    ['background', 'a finished background task', '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>'],
    ['background', 'a message from another agent', '<agent-message from="helper">the build is green</agent-message>'],
    ['background', 'a message from another agent with no attributes', '<agent-message>the build is green</agent-message>'],
    ['background', 'a message from another session', '<cross-session-message from="peer" from-session="s2">the build is green</cross-session-message>'],
    ['background', 'a message from a teammate', '<teammate-message teammate_id="t1">the build is green</teammate-message>'],
    ['background', 'a message from another agent with a backslash after the <', '<\\agent-message from="helper">the build is green</agent-message>'],
    ['background', 'a message from another session with a backslash after the <', '<\\cross-session-message from="peer">the build is green</cross-session-message>'],
    ['interrupt', 'an interrupt', '[Request interrupted by user]'],
    ['interrupt', 'an interrupt for a tool use', '[Request interrupted by user for tool use]'],
    ['compaction', 'the compaction summary', 'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier part.'],
    ['context', 'a reminder the harness added', '<system-reminder>A hook said something.</system-reminder>'],
    ['context', 'several reminders and nothing else', '<system-reminder>one</system-reminder>\n\n<system-reminder>two</system-reminder>'],
    ['context', 'the caveat before a local command', '<local-command-caveat>Caveat: the messages below were generated by the user while running local commands.</local-command-caveat>'],
    ['message', 'the user\'s own words', 'Please fix the failing test in the settings page'],
    ['message', 'a pasted block that holds a tag in the middle', 'Here is the log I got:\n<command-name>/clear</command-name>\nwhat does it mean?'],
    ['message', 'a prompt that follows a reminder', '<system-reminder>some context</system-reminder>\n\nplease fix the build now'],
    ['message', 'an interrupt notice quoted in the middle', 'I saw [Request interrupted by user] in the log, why?'],
    ['message', 'a pasted block that holds an agent tag in the middle', 'See this:\n<agent-message from="x">y</agent-message>\nwhy?'],
    ['message', 'a tag whose name only begins the same way', '<agent-messages-list>one two</agent-messages-list>'],
    ['message', 'a session tag whose name only begins the same way', '<cross-session-messages>one two</cross-session-messages>'],
    ['message', 'a pasted block that holds a teammate tag in the middle', 'See this:\n<teammate-message teammate_id="t1">y</teammate-message>\nwhy?'],
  ]

  it.each(CASES)('reads %s as the kind it is: %s', (kind, _what, text) => {
    expect(classifyUserText(text)).toBe(kind)
  })

  it('the normalizer makes the same kind from a record as the classifier says of its text, for a string and for parts', () => {
    for (const [kind, , text] of CASES) {
      const asString = makeNormalizer().push(line(userEntry(text)))
      expect(asString.map((r) => r.kind)).toEqual([kind])
      const asParts = makeNormalizer().push(line(userEntry([{ type: 'text', text }])))
      expect(asParts.map((r) => r.kind)).toEqual([kind])
    }
  })

  it('a reminder part and a prompt part in one entry are one row, and it is the user\'s message', () => {
    const rows = makeNormalizer().push(line(userEntry([{ type: 'text', text: '<system-reminder>ctx</system-reminder>' }, { type: 'text', text: 'please fix the build now' }])))
    expect(rows).toHaveLength(1)
    expect(rows[0].kind).toBe('message')
  })

  it('only the user\'s rows are read: an assistant row with the same text, a sidechain row and a tool call keep their kinds', () => {
    const n = makeNormalizer()
    expect(n.push(line(assistantEntry('<command-name>/x</command-name>'))).map((r) => r.kind)).toEqual(['message'])
    expect(n.push(line(userEntry('<task-notification>x</task-notification>', { isSidechain: true }))).map((r) => r.kind)).toEqual(['sidechain'])
    const tool = n.push(line(assistantEntry([{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }])))
    expect(tool.map((r) => r.kind)).toEqual(['tool_call'])
  })

  it('the kinds are part of MessageKind', () => {
    const kinds: MessageKind[] = ['message', 'tool_call', 'sidechain', 'command', 'background', 'interrupt', 'compaction', 'context']
    expect(kinds).toHaveLength(8)
  })
})

describe('the title facts (LOGS40)', () => {
  const custom = (t: unknown) => line({ type: 'custom-title', customTitle: t, sessionId: 's' })
  const ai = (t: unknown) => line({ type: 'ai-title', aiTitle: t, sessionId: 's' })
  const summary = (t: unknown) => line({ type: 'summary', summary: t, leafUuid: 'u' })

  it('a custom title is a fact, not a row, and is counted as metadata as before', () => {
    const n = makeNormalizer()
    expect(n.push(custom('Login form work'))).toEqual([])
    expect(n.stats.skippedMeta).toBe(1)
    expect(n.takeFacts()).toEqual({ harnessTitle: 'Login form work', titleIsCustom: true })
  })

  it('an automatic title is a fact that says it is not custom', () => {
    const n = makeNormalizer()
    n.push(ai('Add a login form'))
    expect(n.takeFacts()).toEqual({ harnessTitle: 'Add a login form', titleIsCustom: false })
  })

  it('facts are taken once: a second take is empty until a record brings another', () => {
    const n = makeNormalizer()
    n.push(ai('First'))
    expect(n.takeFacts()).toEqual({ harnessTitle: 'First', titleIsCustom: false })
    expect(n.takeFacts()).toEqual({})
    n.push(ai('Second'))
    expect(n.takeFacts()).toEqual({ harnessTitle: 'Second', titleIsCustom: false })
  })

  it('the latest of the same kind wins, and a custom title beats an automatic one in either order', () => {
    const a = makeNormalizer()
    a.push(ai('Auto one')); a.push(custom('Mine')); a.push(ai('Auto two'))
    expect(a.takeFacts()).toEqual({ harnessTitle: 'Mine', titleIsCustom: true })
    const b = makeNormalizer()
    b.push(custom('Mine')); b.push(ai('Auto later'))
    expect(b.takeFacts()).toEqual({ harnessTitle: 'Mine', titleIsCustom: true })
    // and a later take does not bring an automatic title back over it
    b.push(ai('Auto much later'))
    expect(b.takeFacts()).toEqual({})
    const c = makeNormalizer()
    c.push(custom('Mine one')); c.push(custom('Mine two'))
    expect(c.takeFacts()).toEqual({ harnessTitle: 'Mine two', titleIsCustom: true })
  })

  it('a summary record is the harness summary, a fact and not a row', () => {
    const n = makeNormalizer()
    expect(n.push(summary('Worked on the settings page'))).toEqual([])
    expect(n.takeFacts()).toEqual({ harnessSummary: 'Worked on the settings page' })
  })

  it('a title is cut at 200 characters and a summary at 2000, white space collapsed', () => {
    const n = makeNormalizer()
    n.push(custom('x'.repeat(500))); n.push(summary('y '.repeat(3000)))
    const f = n.takeFacts()
    expect(f.harnessTitle).toHaveLength(200)
    expect(f.harnessSummary!.length).toBeLessThanOrEqual(2000)
    n.push(custom('  spaced \n  out  '))
    expect(n.takeFacts().harnessTitle).toBe('spaced out')
  })

  it('an empty or odd title gives no fact', () => {
    const n = makeNormalizer()
    for (const t of ['', '   ', 5, null, { a: 1 }]) { n.push(custom(t)); n.push(ai(t)); n.push(summary(t)) }
    expect(n.takeFacts()).toEqual({})
  })

  it('a title record in a stretch left out (logging was off) gives no fact', () => {
    const n = makeNormalizer({ skip: () => true, skippedLabel: 'off' })
    n.push(JSON.stringify({ type: 'custom-title', customTitle: 'Hidden', timestamp: '2024-01-15T10:00:00.000Z' }))
    expect(n.takeFacts()).toEqual({})
  })

  // A prompt typed while a reply is still running: Claude Code writes a queue record, and then
  // either a 'dequeue' record followed at once by the user entry (the prompt is sent after the
  // reply), or a 'remove' record that carries the words (the prompt was absorbed into the reply
  // that was running, and no user entry is ever written). The prompt is the reader's, counted
  // once. (Made-up fixtures of the public record format.)
  describe('a prompt typed while a reply runs (made-up fixture of the public record format)', () => {
    const at = (s: number) => new Date(Date.parse('2024-01-15T10:00:00.000Z') + s * 1000).toISOString()
    const enqueue = (content: unknown, sec = 0) =>
      line({ type: 'queue-operation', operation: 'enqueue', timestamp: at(sec), sessionId: 's1', content })
    const dequeue = (sec: number) => line({ type: 'queue-operation', operation: 'dequeue', timestamp: at(sec), sessionId: 's1' })
    const remove = (sec: number, content?: string) =>
      line({ type: 'queue-operation', operation: 'remove', timestamp: at(sec), sessionId: 's1', reason: 'absorbed_mid_turn', ...(content === undefined ? {} : { content }) })
    const popAll = (sec: number) => line({ type: 'queue-operation', operation: 'popAll', timestamp: at(sec), sessionId: 's1' })
    const user = (text: string, sec: number) => line(userEntry(text, { timestamp: at(sec) }))
    const reply = (text: string, sec: number) => line(assistantEntry(text, { timestamp: at(sec) }))
    /** The prompts of the reader the rows hold, in order. */
    const prompts = (rows: Array<{ role: string; kind: string; content: string }>) =>
      rows.filter((r) => r.role === 'user' && r.kind === 'message').map((r) => r.content)
    const feed = (n: ReturnType<typeof makeNormalizer>, lines: string[]) => lines.flatMap((l) => n.push(l))

    it('a queue record with no user entry after it is one prompt of the reader', () => {
      const n = makeNormalizer()
      const rows = n.push(enqueue('also add a test please'))
      expect(rows.map((r) => [r.role, r.kind, r.content])).toEqual([['user', 'message', 'also add a test please']])
      expect(rows[0].ts).toBe(Date.parse('2024-01-15T10:00:00.000Z'))
      // the later records of the queue are metadata
      expect(n.push(dequeue(5))).toEqual([])
      expect(n.push(remove(6))).toEqual([])
      expect(n.push(popAll(7))).toEqual([])
    })

    it('a queued prompt followed by its own user entry (a dequeue between) is still counted once', () => {
      const n = makeNormalizer()
      const rows = feed(n, [enqueue('also add a test please'), reply('working', 3), dequeue(6), user('also add a test please', 7)])
      expect(prompts(rows)).toEqual(['also add a test please'])
      expect(n.takeFacts()).toEqual({})
    })

    it('a prompt absorbed into the running reply (remove with its words, no user entry) is one prompt, and a later prompt with the same words is another', () => {
      const n = makeNormalizer()
      const rows = feed(n, [
        user('start the work', 0), reply('on it', 1),
        enqueue('continue', 2), remove(3, 'continue'), reply('done', 4),
        user('continue', 7200), reply('again', 7201),
      ])
      expect(prompts(rows)).toEqual(['start the work', 'continue', 'continue'])
    })

    it('a dequeue with no user entry after it (a reply comes first) ends the wait: the same words later are a new prompt', () => {
      const n = makeNormalizer()
      const rows = feed(n, [enqueue('yes', 0), dequeue(1), reply('ok', 2), user('yes', 600)])
      expect(prompts(rows)).toEqual(['yes', 'yes'])
    })

    it('two queued prompts with the same words, each followed by its own user entry, are two prompts; one typed later is a third', () => {
      const n = makeNormalizer()
      const rows = feed(n, [
        enqueue('yes', 0), enqueue('yes', 1), reply('ok', 2),
        dequeue(3), user('yes', 4), dequeue(5), user('yes', 6), reply('fine', 7),
        user('yes', 900),
      ])
      expect(prompts(rows)).toEqual(['yes', 'yes', 'yes'])
    })

    it('a remove that carries words takes out that queued prompt, not the oldest', () => {
      const n = makeNormalizer()
      const rows = feed(n, [enqueue('alpha', 0), enqueue('beta', 1), remove(2, 'beta'), reply('ok', 3), dequeue(4), user('alpha', 5)])
      // alpha is met once by its own entry; beta was absorbed
      expect(prompts(rows)).toEqual(['alpha', 'beta'])
    })

    it('a remove with no words takes out the oldest queued prompt', () => {
      const n = makeNormalizer()
      const rows = feed(n, [enqueue('alpha', 0), enqueue('beta', 1), remove(2), reply('ok', 3), dequeue(4), user('beta', 5), reply('fine', 6), user('alpha', 90)])
      // alpha was taken out, so its later entry is a new prompt; beta is met by its own entry
      expect(prompts(rows)).toEqual(['alpha', 'beta', 'alpha'])
    })

    it('prompts that were absorbed leave the queue, so many of them do not push a waiting prompt out of it', () => {
      const n = makeNormalizer()
      const lines = [enqueue('keep waiting', 0)]
      for (let i = 0; i < 40; i++) lines.push(enqueue(`absorbed ${i}`, 1 + 2 * i), remove(2 + 2 * i, `absorbed ${i}`))
      lines.push(reply('done', 100), dequeue(101), user('keep waiting', 102))
      const rows = feed(n, lines)
      // the 40 absorbed ones and the waiting one: its own entry is met, not a 42nd prompt
      expect(prompts(rows)).toHaveLength(41)
    })

    it('popAll empties the queue: words put back and sent again are a new prompt', () => {
      const n = makeNormalizer()
      const rows = feed(n, [enqueue('a plan', 0), enqueue('another', 1), dequeue(2), popAll(3), user('a plan', 4)])
      expect(prompts(rows)).toEqual(['a plan', 'another', 'a plan'])
    })

    it('a message from another agent that waits in the queue is a background row, not a prompt of the reader', () => {
      const n = makeNormalizer()
      const rows = n.push(enqueue('<agent-message from="peer">the build is green</agent-message>'))
      expect(rows.map((r) => [r.role, r.kind])).toEqual([['user', 'background']])
      expect(prompts(rows)).toEqual([])
    })

    it('a user entry that repeats queued words with no dequeue before it is a prompt of its own', () => {
      const n = makeNormalizer()
      const rows = feed(n, [enqueue('continue', 0), user('continue', 1)])
      expect(prompts(rows)).toEqual(['continue', 'continue'])
    })

    it('rows keep rising indexes whatever the mix', () => {
      const n = makeNormalizer()
      const rows = feed(n, [
        user('first', 0), reply('working', 1), enqueue('second', 2), reply('done', 3),
        dequeue(4), user('second', 5), reply('ok', 6), user('third', 120),
      ])
      expect(rows.map((r) => r.idx)).toEqual([0, 1, 2, 3, 4, 5])
      expect(rows.map((r) => r.content)).toEqual(['first', 'working', 'second', 'done', 'ok', 'third'])
    })

    it('an empty or odd queue record gives no row, and a slash command typed meanwhile is a command', () => {
      const n = makeNormalizer()
      expect(n.push(enqueue(''))).toEqual([])
      expect(n.push(enqueue(5))).toEqual([])
      expect(n.push(line({ type: 'queue-operation', operation: 'remove', timestamp: '2024-01-15T10:00:00.000Z' }))).toEqual([])
      expect(n.push(enqueue('<command-name>/compact</command-name>'))[0].kind).toBe('command')
    })

    it('a queue record in a stretch left out gives no row but leaves its divider', () => {
      const n = makeNormalizer({ skip: (t) => t !== null && t < Date.parse('2024-01-15T10:30:00.000Z'), skippedLabel: 'off' })
      expect(n.push(enqueue('typed while logging was off'))).toEqual([])
      const kept = n.push(line(userEntry('after', { timestamp: '2024-01-15T11:00:00.000Z' })))
      expect(kept.map((r) => [r.role, r.kind])).toEqual([['system', 'clear'], ['user', 'message']])
    })
  })
})
