/**
 * The beta.32 capture run's readers and scrub (plan 2.1.3-beta.32, lane L11
 * step L11.1): tests/integration/b32-capture-lib.ts, which reads facts F11, F13,
 * F14 and F15 from a recording. The driver that made the recordings, and its CI
 * input, were removed in 2.1.3-beta.45; the frames it wrote are committed.
 * Synthetic input, and the committed frames read for an unmasked sign-in value:
 * no process, no terminal but a headless xterm, no network.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import {
  chunksOf, streamOf, stripEscapes, oscLinks, replay, addressRows, locate, wrapFacts, wrapVerdict,
  timeTokens, timeShape, timeRates, secondsOf, timedRows, gaps, stampedLines, hookRows, statusRows, phaseOf, effortChange,
  agentReadings, sgrUnderlines, type Row, type HookRow,
} from '../../integration/b32-capture-lib'

const rowsOf = (texts: string[], wrapped: boolean[] = []): Row[] => texts.map((text, y) => ({ y, text, wrapped: !!wrapped[y], underline: [] }))

describe('the committed frames (tests/fixtures/b32-capture), read decoded', () => {
  const root = path.join(__dirname, '../../fixtures/b32-capture')
  const QUERY = /\/oauth\/authorize\?([^\s"'<>\\\u0007\u001b]*)/g
  const isMasked = (v: string) => /^[x_-]+$/.test(v)
  /** Every string a JSON value holds, keys included, as the strings they encode. */
  const stringsOf = (v: unknown, out: string[] = []): string[] => {
    if (typeof v === 'string') out.push(v)
    else if (Array.isArray(v)) v.forEach((x) => stringsOf(x, out))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); stringsOf(x, out) }
    return out
  }

  it('hold no unmasked sign-in value: no query value of an address, and no row after an address row that fills its width (an id broken across rows), in the stream or a screen', () => {
    const unmasked: string[] = []
    let addresses = 0
    let rowsAfter = 0
    for (const dir of fs.readdirSync(root).filter((d) => fs.statSync(path.join(root, d)).isDirectory())) {
      for (const name of fs.readdirSync(path.join(root, dir))) {
        const text = fs.readFileSync(path.join(root, dir, name), 'utf8')
        const values: unknown[] = name.endsWith('.json') ? [JSON.parse(text)] : name.endsWith('.jsonl') ? text.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [text]
        for (const v of values) {
          const rec = v as { format?: string; cols?: number; chunks?: { hex: string }[]; events?: { screen?: string }[] }
          const texts = stringsOf(v)
          if (rec.format === 'b32-capture/1' && rec.chunks) texts.push(rec.chunks.map((c) => Buffer.from(c.hex, 'hex').toString('utf8')).join(''))
          for (const s of texts) {
            for (const m of s.matchAll(QUERY)) {
              addresses += 1
              for (const part of m[1].split('&')) {
                const value = part.slice(part.indexOf('=') + 1)
                if (/^[A-Za-z0-9_-]{12,}$/.test(value) && !isMasked(value)) unmasked.push(`${dir}/${name}: a query value of ${value.length} characters`)
              }
            }
          }
          for (const e of rec.format === 'b32-capture/1' ? rec.events ?? [] : []) {
            const rows = (e.screen ?? '').split('\n')
            rows.forEach((row, y) => {
              if (!row.includes('/oauth/authorize?') || row.length !== rec.cols) return
              rowsAfter += 1
              const next = rows[y + 1] ?? ''
              if (/^[A-Za-z0-9_-]+$/.test(next) && !isMasked(next)) unmasked.push(`${dir}/${name}: row ${y + 1} of a screen, ${next.length} characters`)
            })
          }
        }
      }
    }
    expect(unmasked).toEqual([])
    // The check read something: each F11 recording's address, and the 60-column tab's two screens with the address over two rows.
    expect(addresses).toBeGreaterThanOrEqual(6)
    expect(rowsAfter).toBeGreaterThanOrEqual(2)
  })
})

describe('reading a recording', () => {
  it('decodes chunks from hex, a character split across two chunks included', () => {
    const bytes = Buffer.from('a─b', 'utf8')
    const chunks = chunksOf({ chunks: [{ t: 1, hex: bytes.subarray(0, 2).toString('hex') }, { t: 2, hex: bytes.subarray(2).toString('hex') }] })
    expect(streamOf(chunks)).toBe('a─b')
  })

  it('takes every escape out', () => {
    expect(stripEscapes('\u001b[1;4mhi\u001b[0m \u001b]8;;https://x.dev\u0007x\u001b]8;;\u001b\\ \u001b(B')).toBe('hi x ')
  })

  it('finds marked links (OSC 8), their target and their visible text, closed by BEL or ST', () => {
    const s = `see \u001b]8;id=1;https://a.dev/p?q=1\u0007\u001b[4mhttps://a.dev/p\u001b[24m\u001b]8;;\u0007 and \u001b]8;;https://b.dev\u001b\\b\u001b]8;;\u001b\\`
    expect(oscLinks(s)).toEqual([{ uri: 'https://a.dev/p?q=1', params: 'id=1', text: 'https://a.dev/p' }, { uri: 'https://b.dev', params: '', text: 'b' }])
    expect(oscLinks('https://plain.dev only')).toEqual([])
  })

  it('replays into rows, telling the rows xterm wrapped from the rows the program broke, and the underlined cells', async () => {
    const soft = await replay([{ t: 0, text: `\u001b[4m${'x'.repeat(14)}\u001b[24m` }], 10, 4)
    expect(soft.slice(0, 2).map((r) => [r.text, r.wrapped])).toEqual([['x'.repeat(10), false], ['xxxx', true]])
    expect(soft[0].underline[0]).toBe(true)
    const hard = await replay([{ t: 0, text: 'xxxxxxxxxx\r\nxxxx' }], 10, 4)
    expect(hard.slice(0, 2).map((r) => [r.text, r.wrapped])).toEqual([['x'.repeat(10), false], ['xxxx', false]])
  })

  it('reads an address across the rows it is drawn on, and stops at the next line of words', () => {
    const lines = rowsOf(['Browser did not open? Use the url below:', '', 'https://claude.ai/oauth/authorize?code=tr', 'ue&client_id=abc&state=xyz', '', 'Paste code here if prompted >'])
    const a = addressRows(lines)
    expect(a?.joined).toBe('https://claude.ai/oauth/authorize?code=true&client_id=abc&state=xyz')
    expect(a?.rows.map((r) => r.y)).toEqual([2, 3])
    expect(addressRows(rowsOf(['no address here']))).toBeNull()
  })

  it('counts the underlines the program asked for (SGR 4), never a colour\'s numbers, and xterm underlines a marked link\'s cells itself', async () => {
    // Capture run 48059149840's F11 bytes: the link marked (OSC 8), coloured 94, no SGR 4.
    const link = '\u001b]8;;https://claude.ai/oauth/authorize?xxxx\u0007\u001b[94mhttps://claude.ai/oauth/authorize?xxxx\u001b[39m\u001b]8;;\u0007'
    expect(sgrUnderlines(link)).toBe(0)
    const rows = await replay([{ t: 0, text: link }], 80, 4)
    expect(rows[0].underline.filter(Boolean).length).toBe('https://claude.ai/oauth/authorize?xxxx'.length)
    expect(sgrUnderlines('\u001b[4mu\u001b[24m \u001b[1;4;31mv \u001b[4:3mw \u001b[21mx')).toBe(4)
    expect(sgrUnderlines('\u001b[38;5;4mc \u001b[48;2;4;4;4mc \u001b[4:0mc \u001b[24mc \u001b[94mc \u001b[34mc')).toBe(0)
  })
})

describe('where a command wraps (fact F15)', () => {
  const command = 'alpha beta gamma delta epsilon zeta'
  it('places a command a TUI broke at its margin with an indent, and reads the width, the margin and the indent', () => {
    // Width 16 on 20 columns: "Run: alpha beta" (15), then "  gamma delta" (13, +epsilon would be 21), then "  epsilon zeta".
    const lines = rowsOf(['Run: alpha beta', '  gamma delta', '  epsilon zeta', 'after'])
    const placed = locate(lines, command)!
    expect(placed.map((p) => [p.y, p.start, p.end, p.spaceBefore])).toEqual([[0, 5, 15, null], [1, 2, 13, true], [2, 2, 14, true]])
    const f = wrapFacts(placed, command, 20)
    expect(f.contIndent).toBe(2)
    expect(f.widthLow).toBe(15)
    expect(f.widthHigh).toBe(15 + 5)
    expect([f.marginLow, f.marginHigh]).toEqual([0, 5])
    expect(f.breaksInWord).toBe(0)
    // Never wider than the terminal: on 18 columns the same rows say 15..18.
    expect([wrapFacts(placed, command, 18).widthHigh, wrapFacts(placed, command, 18).marginLow]).toEqual([18, 0])
  })

  it('reads the exact width from a break inside a word, and a row xterm wrapped as no break of the TUI\'s', () => {
    const token = 'abcdefghijklmnopqrstuvwxyz'
    const inWord = wrapFacts(locate(rowsOf(['  abcdefghijklmn', '  opqrstuvwxyz']), token)!, token, 20)
    expect([inWord.breaksInWord, inWord.widthLow, inWord.widthHigh, inWord.marginLow, inWord.marginHigh]).toEqual([1, 16, 16, 4, 4])
    const soft = wrapFacts(locate(rowsOf(['abcdefghijklmnopqrst', 'uvwxyz'], [false, true]), token)!, token, 20)
    expect(soft.xtermWrapped).toEqual([false, true])
    expect([soft.widthLow, soft.widthHigh]).toEqual([null, null])
  })

  it('reads a break after a `-` or a `/` as a place the TUI breaks at, never as a filled row (capture run 48048797842)', () => {
    // The second CLI at 80 columns broke the token after its hyphen, then filled two rows.
    const token = 'b32token-abcdefghij0123456789abcdefghij-end'
    const t = wrapFacts(locate(rowsOf(['  b32token-', '  abcdefghij0123456789', '  abcdefghij-end']), token)!, token, 22)
    expect([t.breaksInWord, t.breaksAfterMark, t.widthLow, t.widthHigh]).toEqual([1, 1, 22, 22])
    expect(t.afterMarks).toEqual([{ row: 0, end: 11, mark: '-' }])
    // ...and a path after its slash: width at least the row's end, below it plus the next word.
    const cmd = 'run --author=b32 src/renderer/components/TerminalView.tsx end'
    const p = wrapFacts(locate(rowsOf(['  run --author=b32 src/renderer/', '  components/TerminalView.tsx end']), cmd)!, cmd, 40)
    expect([p.breaksInWord, p.breaksAfterMark, p.widthLow, p.widthHigh, p.contIndent]).toEqual([0, 1, 32, 40, 2])
    expect(wrapFacts(locate(rowsOf(['  run --author=b32 src/renderer/', '  components/TerminalView.tsx end']), cmd)!, cmd, 80).widthHigh).toBe(32 + 'components/TerminalView.tsx'.length - 1)
  })

  it('gives one answer per CLI and width: the width every form allows, its margin, the indent and the breaks after a mark (capture run 48059149840)', () => {
    // The run's own bounds at 80 columns. Claude Code: prose 80, block 79..80, `!` 75..80, token 80.
    const f = (widthLow: number, widthHigh: number, extra: Partial<ReturnType<typeof wrapFacts>> = {}) => ({ ...wrapFacts([], '', 80), rows: 3, widthLow, widthHigh, contIndent: 2, afterMarks: [], ...extra })
    const claude = wrapVerdict([{ key: 'prose', facts: f(80, 80) }, { key: 'block', facts: f(79, 80) }, { key: 'bang', facts: f(75, 80) }, { key: 'token', facts: f(80, 80) }], 80)
    expect(claude).toEqual({ widthLow: 80, widthHigh: 80, marginLow: 0, marginHigh: 0, consistent: true, indents: [2], from: ['prose', 'block', 'bang', 'token'], afterMarks: [] })
    // The second CLI: the token broken after its hyphen at column 11, then two filled rows.
    const second = wrapVerdict([{ key: 'prose', facts: f(80, 80) }, { key: 'bang', facts: f(79, 80) }, { key: 'token', facts: f(80, 80, { afterMarks: [{ row: 0, end: 11, mark: '-' }] }) }], 80)
    expect([second.widthLow, second.widthHigh, second.marginLow, second.afterMarks]).toEqual([80, 80, 0, [{ key: 'token', row: 0, end: 11, mark: '-' }]])
    // At 120 columns the code block alone says 112..120; with prose at 120 the answer is 120, not a range.
    expect(wrapVerdict([{ key: 'prose', facts: f(120, 120) }, { key: 'block', facts: f(112, 120) }], 120)).toMatchObject({ widthLow: 120, widthHigh: 120, marginLow: 0, marginHigh: 0 })
    // Forms that disagree say so; a form on one row bounds nothing.
    expect(wrapVerdict([{ key: 'prose', facts: f(80, 80) }, { key: 'block', facts: f(70, 76) }], 80).consistent).toBe(false)
    expect(wrapVerdict([{ key: 'prose', facts: { ...f(60, 60), rows: 1 } }], 80)).toMatchObject({ widthLow: null, widthHigh: null, from: [], indents: [] })
  })

  it('finds no command that is not on the screen, and a command on one row as one row', () => {
    expect(locate(rowsOf(['nothing']), command)).toBeNull()
    expect(locate(rowsOf([`> ${command}`]), command)).toEqual([{ y: 0, start: 2, end: 2 + command.length, piece: command, wrapped: false, spaceBefore: null, prefix: '> ' }])
  })
})

describe('elapsed times on task rows (fact F14)', () => {
  it('reads the times a row shows, and each one\'s shape', () => {
    expect(timeTokens('( ) x2-copying  1/2 · 2h17m · ↓ 657.1k tokens')).toEqual(['2h17m'])
    expect(timeTokens('agent (41m31s) and 12s, 1m 5s, 0:42, v2.1.332 at 12:30:01')).toEqual(['41m31s', '12s', '1m 5s', '0:42', '12:30:01'])
    expect(['41m31s', '2h17m', '12s', '1m 5s', '0:42'].map(timeShape)).toEqual(['NmNs', 'NhNm', 'Ns', 'Nm Ns', 'N:N'])
  })

  it('names the rates no row reached: capture run 48059149840 ran to 2m 30s, so per minute (past the hour) and slower were never seen', () => {
    // The run's own shapes.
    expect(timeRates(['Ns', 'Nm Ns', 'NmNs'])).toEqual({ reached: { 'per second': ['Ns', 'Nm Ns', 'NmNs'] }, notReached: ['per minute', 'slower'] })
    expect(timeRates(['NhNm', 'Nm', 'Nh', 'N:N']).reached).toEqual({ 'per minute': ['NhNm', 'Nm'], slower: ['Nh'], 'per second': ['N:N'] })
    expect(timeRates([]).notReached).toEqual(['per second', 'per minute', 'slower'])
    expect(['2m 30s', '2m10s', '45s', '2h17m', '1h', '0:42', '1:02:03', 'v2'].map(secondsOf)).toEqual([150, 130, 45, 8220, 3600, 42, 3723, null])
  })

  it('keeps, per row, each time it showed a new time', () => {
    const t = timedRows()
    t.add(0, ['agent one · 3s', 'prompt'])
    t.add(500, ['agent one · 3s'])
    t.add(1000, ['agent one · 4s'])
    t.add(2000, ['agent one · 5s', 'agent two · 1s'])
    expect(t.rows()).toEqual([{ key: 'agent one · #', sample: 'agent one · 3s', changes: [{ t: 0, times: ['3s'] }, { t: 1000, times: ['4s'] }, { t: 2000, times: ['5s'] }] }, { key: 'agent two · #', sample: 'agent two · 1s', changes: [{ t: 2000, times: ['1s'] }] }])
  })

  it('keeps an agent\'s row one row while its token count changes, and reads no time of day as an elapsed time (capture run 48059149840)', () => {
    const t = timedRows()
    t.add(0, ['◯ general-purpose  capture agent    14s · ↑ 10 tokens'])
    t.add(1000, ['◯ general-purpose  capture agent    15s · ↑ 12 tokens'])
    t.add(2000, ['◯ general-purpose  capture agent    16s · ↑ 1.2k tokens'])
    expect(t.rows().map((r) => [r.key, r.changes.map((c) => c.times.join(' '))])).toEqual([['◯ general-purpose capture agent # · ↑ N tokens', ['14s', '15s', '16s']]])
    expect(timeTokens('✻ Sautéed for 2m 30s · done 12:29 PM')).toEqual(['2m 30s'])
    expect(timeTokens('done 9:05am, took 0:42')).toEqual(['0:42'])
  })

  it('counts the chunks in a window and its longest time with none, its edges included', () => {
    const chunks = [0, 1000, 5000, 130_000].map((t) => ({ t, text: '.' }))
    expect(gaps(chunks, 500, 140_000)).toEqual({ count: 3, maxGapMs: 125_000 })
    expect(gaps(chunks, 131_000, 200_000)).toEqual({ count: 0, maxGapMs: 69_000 })
  })
})

describe('hook events and the status line (fact F13)', () => {
  const marks = [{ label: 'ready', at: 100 }, { label: 'main-turn-ended', at: 200 }]
  const log = [
    `1000 ${JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's1', transcript_path: '/t/main.jsonl' })}`,
    `150 ${JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's1', transcript_path: '/t/main.jsonl', tool_name: 'Agent', effort: { level: 'high' } })}`,
    `250 {"hook_event_name":"PreToolUse","session_id":"s1",`,
    `"transcript_path":"/t/main.jsonl","agent_id":"a1","agent_type":"b32-capture","tool_name":"Read","effort":{"level":"low"}}`,
    `260 not json`,
    `270 ${JSON.stringify({ hook_event_name: 'SubagentStop', session_id: 's1', transcript_path: '/t/agents/a1.jsonl', agent_id: 'a1' })}`,
  ].join('\n')

  it('reads stamped lines, a payload over two lines included, and keeps a line that does not read', () => {
    const l = stampedLines(log)
    expect(l.map((x) => [x.t, x.json?.hook_event_name ?? null, x.bad ?? null])).toEqual([[1000, 'SessionStart', null], [150, 'PreToolUse', null], [250, 'PreToolUse', null], [260, null, 'not json'], [270, 'SubagentStop', null]])
  })

  it('tells an agent\'s event by its agent id, its transcript and session against the main ones, with its effort and phase', () => {
    const h = hookRows(stampedLines(log), marks)
    expect(h.main).toEqual({ session: 's1', transcript: '/t/main.jsonl' })
    expect(h.rows.find((r) => r.event === 'SubagentStop')).toMatchObject({ agentId: true, transcript: 'other', session: 'main' })
    expect(h.rows.find((r) => r.tool === 'Read')).toEqual({ phase: 'main-turn-ended', event: 'PreToolUse', tool: 'Read', agentId: true, agentType: 'b32-capture', transcript: 'main', session: 'main', effort: 'low', count: 1 })
    expect(h.rows.find((r) => r.tool === 'Agent')).toMatchObject({ phase: 'ready', agentId: false, effort: 'high' })
    expect(h.fields.PreToolUse).toEqual(['agent_id', 'agent_type', 'effort.level', 'hook_event_name', 'session_id', 'tool_name', 'transcript_path'])
  })

  it('reads the status line\'s effort and model by phase, and names its fields', () => {
    const s = statusRows(stampedLines([`150 ${JSON.stringify({ session_id: 's1', model: { id: 'm1' }, effort: { level: 'high' } })}`, `250 ${JSON.stringify({ session_id: 's1', model: { id: 'm1' }, effort: { level: 'high' } })}`].join('\n')), marks, { session: 's1', transcript: null })
    expect(s.rows).toEqual([{ phase: 'ready', effort: 'high', model: 'm1', session: 'main', transcript: 'none', count: 1 }, { phase: 'main-turn-ended', effort: 'high', model: 'm1', session: 'main', transcript: 'none', count: 1 }])
    expect(s.fields).toEqual(['effort.level', 'model.id', 'session_id'])
    expect(phaseOf(marks, 50)).toBe('start')
  })

  const row = (phase: string, effort: string | null) => ({ phase, effort, model: 'm1', session: 'main' as const, transcript: 'main' as const, count: 1 })
  // Capture run 48059149840's status line: readings at start and after each turn, none in the ready phase.
  const run4 = [row('start', 'high'), row('main-turn-ended', 'high'), row('agent-done', 'high'), row('workflow-main-ended', 'high')]

  it('compares the effort while the agents ran with its readings before the first turn, start included, when an agent ran at another effort', () => {
    expect(effortChange(run4, ['low'])).toEqual({ before: ['high'], during: ['high'], agents: ['low'], verdict: 'unchanged' })
    expect(effortChange([row('ready', 'high'), row('main-turn-ended', 'low')], ['low']).verdict).toBe('changed')
    expect(effortChange([row('start', 'high'), row('workflow-main-ended', 'high'), row('workflow-main-ended', 'low')], ['high', 'low']).verdict).toBe('changed')
    expect(effortChange([row('start', null), row('main-turn-ended', 'high')], ['high'])).toEqual({ before: ['none'], during: ['high'], agents: ['high'], verdict: 'changed' })
    expect(effortChange([row('main-turn-ended', 'high')], ['low']).verdict).toBe('not measured')
    expect(effortChange([row('start', 'high'), row('agent-done', 'low')], ['low']).verdict).toBe('not measured')
  })

  it('decides nothing when every agent ran at the main session\'s effort: capture run 48059149840 printed "it did not change" with both agents at high', () => {
    expect(effortChange(run4, ['high', 'high'])).toEqual({ before: ['high'], during: ['high'], agents: ['high'], verdict: 'not decided' })
    expect(effortChange(run4, []).verdict).toBe('not decided')
  })

  // The hook rows of capture run 48059149840 (f13-hooks.txt, as hookRows reads them): the
  // agents' SubagentStart (no effort) and SubagentStop (high), the main turn's own tool events.
  const h = (event: string, phase: string, extra: Partial<HookRow> = {}): HookRow => ({ phase, event, tool: null, agentId: false, agentType: null, transcript: 'main', session: 'main', effort: null, count: 1, ...extra })
  const run4Hooks = [
    h('PreToolUse', 'ready', { tool: 'Agent', effort: 'high' }), h('PostToolUse', 'ready', { tool: 'Agent', effort: 'high' }), h('Stop', 'ready', { effort: 'high' }),
    h('SubagentStart', 'ready', { agentId: true, agentType: 'general-purpose' }),
    h('SubagentStop', 'main-turn-ended', { agentId: true, agentType: 'general-purpose', effort: 'high' }),
    h('PreToolUse', 'after-agent', { tool: 'Workflow', effort: 'high' }),
    h('SubagentStart', 'after-agent', { agentId: true, agentType: 'workflow-subagent' }),
    h('SubagentStop', 'workflow-main-ended', { agentId: true, agentType: 'workflow-subagent', effort: 'high' }),
  ]

  it('reads each agent\'s effort and its tool events apart from the main session\'s, and says when no agent made a tool call (capture run 48059149840)', () => {
    const r = agentReadings(run4Hooks, ['Read', 'Bash'])
    expect(r.main).toEqual(['high'])
    expect(r.agents.map((a) => [a.agent, a.efforts, a.events, a.toolEvents])).toEqual([['general-purpose', ['high'], 2, 0], ['workflow-subagent', ['high'], 2, 0]])
    expect(r.toolEventsInAgents).toBe(0)
    // So the effort verdict over that run decides nothing.
    expect(effortChange(run4, r.agents.flatMap((a) => a.efforts)).verdict).toBe('not decided')
  })

  it('counts an agent\'s own tool events by its agent id, another transcript or session, or a tool only the agents call', () => {
    const rows = [
      ...run4Hooks,
      h('PreToolUse', 'main-turn-ended', { tool: 'Read', agentId: true, agentType: 'general-purpose', effort: 'low' }),
      h('PostToolUse', 'main-turn-ended', { tool: 'Read', agentId: true, agentType: 'general-purpose', effort: 'low' }),
      h('PreToolUse', 'workflow-main-ended', { tool: 'Read', effort: 'low', transcript: 'other' }),
      h('PreToolUse', 'workflow-main-ended', { tool: 'Bash', effort: 'low' }),
    ]
    const r = agentReadings(rows, ['Read', 'Bash'])
    expect(r.main).toEqual(['high'])
    const gp = r.agents.find((a) => a.agent === 'general-purpose')!
    expect([gp.efforts, gp.toolEvents, gp.tools, gp.withAgentId]).toEqual([['high', 'low'], 2, ['Read'], 2])
    const untyped = r.agents.find((a) => a.agent === 'no type, in workflow-main-ended')!
    expect([untyped.toolEvents, untyped.tools, untyped.withAgentId, untyped.otherTranscript]).toEqual([2, ['Read', 'Bash'], 0, 1])
    expect(r.toolEventsInAgents).toBe(4)
    expect(effortChange(run4, r.agents.flatMap((a) => a.efforts)).verdict).toBe('unchanged')
  })
})
