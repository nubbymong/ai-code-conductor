/**
 * The beta.32 capture run's readers and scrub (plan 2.1.3-beta.32, lane L11
 * step L11.1): tests/integration/b32-capture-lib.ts, which the facts step
 * measures F11, F13, F14 and F15 with, and the pure parts of
 * scripts/ci/b32-capture.cjs (the scrub every written file goes through, and
 * the model stand-in's choice of reply). Synthetic input, and the committed
 * frames read for an unmasked sign-in value: no process, no terminal but a
 * headless xterm, no network.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { createRequire } from 'module'
import {
  chunksOf, streamOf, stripEscapes, oscLinks, replay, addressRows, locate, wrapFacts, wrapVerdict,
  timeTokens, timeShape, timeRates, secondsOf, timedRows, gaps, stampedLines, hookRows, statusRows, phaseOf, effortChange,
  agentReadings, sgrUnderlines, type Row, type HookRow,
} from '../../integration/b32-capture-lib'

const req = createRequire(__filename)
const cap = req('../../../scripts/ci/b32-capture.cjs') as {
  scrubText: (t: string, s: { words?: { label: string; value: string }[]; literals?: { label: string; value: string }[]; oneTime?: Set<string> }) => { text: string; found: Record<string, number> }
  scrubChunks: (c: { t: number; d: string }[], s: object) => { chunks: { t: number; hex: string }[]; found: Record<string, number> }
  stepOf: (b: object) => { kind: string; step: number } | null
  replyFor: (b: object, s: { kind: string; step: number } | null, ctx?: { readFile?: string | null }) => { text?: string; tool?: string; input?: Record<string, unknown>; slowMs?: number } | null
  workflowInput: (t: object) => Record<string, unknown>
  toolErrorOf: (b: object) => string | null
  effortOf: (b: object) => string | null
  PROBE_COMMAND: string
  MARKERS: Record<string, string>
  F15: Record<string, string>
  REPLY_F15: string
  WORKFLOW_SCRIPT: string
  CLAUDE_READY: RegExp
  SECOND_READY: RegExp
  GATEWAY_CHECK: { label: string; screen: RegExp; keys: string }
  PERMISSION: { label: string; screen: RegExp; keys: string }
  CLAUDE_RULES: { label: string; screen: RegExp; keys: string | string[] | ((text: string) => string) }[]
  claudeSettingsOf: (hooks: object, statusCommand: string) => { hooks: object; statusLine: { type: string; command: string }; permissions: { allow: string[]; defaultMode?: string } }
}

const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
const rowsOf = (texts: string[], wrapped: boolean[] = []): Row[] => texts.map((text, y) => ({ y, text, wrapped: !!wrapped[y], underline: [] }))

describe('the scrub every file of the capture goes through', () => {
  const spec = { words: [{ label: 'user name', value: 'runner' }, { label: 'host name', value: 'fv-az123-45' }], literals: [{ label: 'loopback address', value: '127.0.0.1' }] }

  it('masks the names as whole words and the address, keeping every length, and counts what it masked', () => {
    const text = 'cwd /home/runner/work on fv-az123-45 via http://127.0.0.1:4321 (runners, ghrunner and .runner stay)'
    const r = cap.scrubText(text, spec)
    expect(r.text).toBe('cwd /home/xxxxxx/work on xx-xxxxx-xx via http://xxx.x.x.x:4321 (runners, ghrunner and .runner stay)')
    expect(r.text.length).toBe(text.length)
    expect(r.found).toEqual({ 'user name': 1, 'host name': 1, 'loopback address': 1 })
  })

  it('masks a sign-in address\'s one-time values and leaves the rest of the address', () => {
    const r = cap.scrubText('https://claude.ai/oauth/authorize?code=true&code_challenge=Ab_9-z&state=QQ12', spec)
    expect(r.text).toBe('https://claude.ai/oauth/authorize?code=true&code_challenge=xx_x-x&state=xxxx')
    expect(r.found).toEqual({ 'sign-in one-time values': 2 })
  })

  it('masks the id of a short sign-in address, the shape capture run 48048797842 recorded, in its link and its text', () => {
    const id = 'Ab12-Cd34_Ef56Gh78Ij90Kl12Mn34Op56Qr78St90Uv12W'
    const text = `visit:\r\n\u001b]8;;https://claude.ai/oauth/authorize?${id}\u0007\u001b[94mhttps://claude.ai/oauth/authorize?${id}\u001b[39m\u001b]8;;\u0007\r\nPaste code here if prompted > `
    const r = cap.scrubText(text, { ...spec, oneTime: new Set<string>() })
    expect(r.text.length).toBe(text.length)
    expect(r.text).not.toMatch(/Ab12|Ij90|St90/)
    expect(r.text).toContain(`authorize?xxxx-xxxx_${'x'.repeat(37)}\u0007`)
    expect(r.text).toContain('Paste code here if prompted > ')
    expect(r.found).toEqual({ 'sign-in one-time values': 2 })
    // The long form: the values of 12 or more, never the names or short values.
    const long = cap.scrubText('https://claude.ai/oauth/authorize?code=true&client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code&code_challenge=Ab_9-z&state=QQ12', spec)
    expect(long.text).toBe('https://claude.ai/oauth/authorize?code=true&client_id=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx&response_type=code&code_challenge=xx_x-x&state=xxxx')
  })

  it('masks a piece of a sign-in value seen before, in this text or an earlier one of the same spec (an address broken across rows)', () => {
    const id = 'Ab12Cd34Ef56Gh78Ij90Kl12'
    const shared = { ...spec, oneTime: new Set<string>() }
    const frames = cap.scrubChunks([{ t: 1, d: `\u001b]8;;https://claude.ai/oauth/authorize?${id}\u0007https://claude.ai/oauth/authorize?Ab12Cd34Ef56` }, { t: 2, d: `\r\nGh78Ij90Kl12\u001b]8;;\u0007\r\n` }], shared)
    const back = frames.chunks.map((c) => Buffer.from(c.hex, 'hex').toString('utf8')).join('')
    expect(back).not.toMatch(/Ab12|Gh78|Kl12/)
    // The events written after the frames hold only the row's piece.
    expect(cap.scrubText('{"screen":"  Gh78Ij90Kl12 and Gh78 stays"}', shared).text).toBe(`{"screen":"  ${'x'.repeat(12)} and Gh78 stays"}`)
    // A spec of its own has seen nothing: the piece alone is not a sign-in value.
    expect(cap.scrubText('Gh78Ij90Kl12', spec).text).toBe('Gh78Ij90Kl12')
  })

  it('masks a seen id\'s piece that starts a row of a screen written as JSON, where the row break is the two characters \\ and n (the 60-column tab of capture run 48072645785)', () => {
    // 45 characters: 26 after the address's start on a row of 60, 19 on the next.
    const id = 'Ab12-Cd34_Ef56Gh78Ij90Kl12Mn34Op56Qr78St90Uv1'
    const shared = { ...spec, oneTime: new Set<string>() }
    cap.scrubChunks([{ t: 1, d: `\u001b]8;;https://claude.ai/oauth/authorize?${id}\u0007https://claude.ai/oauth/authorize?${id}\u001b]8;;\u0007\r\n` }], shared)
    const screen = `Browser didn't open? Use the url below to sign in:\n\nhttps://claude.ai/oauth/authorize?${id.slice(0, 26)}\n${id.slice(26)}\n\nPaste code here if prompted >`
    const json = JSON.stringify([{ t: 1, ev: 'mark', label: 'address-shown', screen }, { t: 2, ev: 'mark', label: 'end', screen }])
    const r = cap.scrubText(json, shared)
    expect(r.text.length).toBe(json.length)
    for (const e of JSON.parse(r.text) as { screen: string }[]) {
      expect(e.screen).not.toMatch(/Ab12|Kl12|Mn34|St90|Uv1/)
      expect(e.screen.split('\n').slice(2, 4)).toEqual([`https://claude.ai/oauth/authorize?xxxx-xxxx_${'x'.repeat(16)}`, 'x'.repeat(19)])
    }
    // The same screen with its real newlines: masked as before.
    expect(cap.scrubText(screen, shared).text.split('\n')[3]).toBe('x'.repeat(19))
  })

  it('masks a name that starts a row of a screen written as JSON, or follows a JSON \\u escape, and still leaves a longer word', () => {
    const screen = 'two\nrunner on the row\nfv-az123-45 too\n\u0003runner\nrunners stay'
    const json = JSON.stringify({ screen })
    const r = cap.scrubText(json, spec)
    expect(r.text.length).toBe(json.length)
    expect((JSON.parse(r.text) as { screen: string }).screen).toBe('two\nxxxxxx on the row\nxx-xxxxx-xx too\n\u0003xxxxxx\nrunners stay')
    expect(r.found).toEqual({ 'user name': 2, 'host name': 1 })
  })

  it('masks a name and a seen id\'s piece right after a terminal escape that ends in a letter, raw in the stream or written in JSON', () => {
    const id = 'Ab12Cd34Ef56Gh78Ij90Kl12Mn34'
    const shared = { ...spec, oneTime: new Set<string>() }
    const frames = cap.scrubChunks([
      { t: 1, d: `\u001b]8;;https://claude.ai/oauth/authorize?${id}\u0007https://claude.ai/oauth/authorize?Ab12Cd34Ef56\u001b[2;1H` },
      { t: 2, d: `${id.slice(12)}\u001b]8;;\u0007 \u001b[1mrunner\u001b[22m \u001b(Bfv-az123-45 \u001b[1mrunners` },
    ], shared)
    const back = frames.chunks.map((c) => Buffer.from(c.hex, 'hex').toString('utf8')).join('')
    expect(back).not.toMatch(/Ab12|Gh78|Mn34/)
    expect(back).toContain(`\u001b[2;1H${'x'.repeat(16)}\u001b]8;;`)
    expect(back).toContain('\u001b[1mxxxxxx\u001b[22m \u001b(Bxx-xxxxx-xx \u001b[1mrunners')
    const json = JSON.stringify({ keys: `\u001b[94m${id.slice(12)}\u001b[1mrunner` })
    expect(JSON.parse(cap.scrubText(json, shared).text)).toEqual({ keys: `\u001b[94m${'x'.repeat(16)}\u001b[1mxxxxxx` })
  })

  it('masks a name that falls across two chunks, and cuts the chunks at their own lengths again', () => {
    const r = cap.scrubChunks([{ t: 1, d: '\u001b[1m/home/run' }, { t: 2, d: 'ner/x\u001b[0m' }], spec)
    expect(r.chunks.map((c) => Buffer.from(c.hex, 'hex').toString('utf8'))).toEqual(['\u001b[1m/home/xxx', 'xxx/x\u001b[0m'])
    expect(r.chunks.map((c) => c.t)).toEqual([1, 2])
  })
})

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

describe('the driver\'s ready prompts', () => {
  const rule = '─'.repeat(80)

  it('finds Claude Code\'s prompt box as capture run 48048797842 drew it: its mark, a no-break space, a space', () => {
    const screen = ['  ▎ https://code.claude.com/docs/en/permission-modes', '', rule, '❯  ', rule, '  ⏵⏵ auto mode on (shift+tab to cycle)'].join('\n')
    expect(cap.CLAUDE_READY.test(screen)).toBe(true)
    expect(cap.CLAUDE_READY.test(['', rule, '❯ ', rule].join('\n'))).toBe(true)
    expect(cap.CLAUDE_READY.test(['', rule, '> b32 typed', rule].join('\n'))).toBe(true)
    // No box: a picker's marked row, or the mark with no rule under it.
    expect(cap.CLAUDE_READY.test(['Choose', '❯ 1. Yes', '  2. No'].join('\n'))).toBe(false)
    expect(cap.CLAUDE_READY.test(['', rule, '❯  ', 'no rule'].join('\n'))).toBe(false)
    expect(cap.CLAUDE_READY.test(['', rule, '❯x', rule].join('\n'))).toBe(false)
  })

  it('finds the second CLI\'s prompt as capture run 48048797842 drew it', () => {
    expect(cap.SECOND_READY.test(['  Tip: one', '', '', '› Ask the CLI to do anything', ''].join('\n'))).toBe(true)
    expect(cap.SECOND_READY.test(['  Starting', '  › not at the line\'s start'].join('\n'))).toBe(false)
  })
})

describe('the F13 run\'s permission mode', () => {
  // The question capture run 48053359279 stopped at, as the facts printed it.
  const asked = [
    '  You can stay in auto mode and approve each action that needs the check yourself.',
    '  Or you can leave for accept edits mode, which has no safety check, and auto mode stays off. These then run without',
    '  To get the check back, ask whoever runs your gateway to pass it through:',
    '  https://code.claude.com/docs/en/permission-modes#server-side-classifier-review',
    '  Enter to stay in auto mode · shift+Tab to leave for accept edits mode and stop · Esc to cancel',
  ].join('\n')

  it('chooses the default mode, so the stand-in is never asked to check an action, and keeps the turn\'s tools allowed', () => {
    const s = cap.claudeSettingsOf({ Stop: [] }, 'sh status.sh status.log')
    // The agents' own call (a Read, else this one echo) and the workflow; never a Glob, which 2.1.332 does not offer its agents.
    expect(s.permissions).toEqual({ allow: ['Read', `Bash(${cap.PROBE_COMMAND})`, 'Workflow'], defaultMode: 'default' })
    expect(s.statusLine).toEqual({ type: 'command', command: 'sh status.sh status.log' })
    expect(s.hooks).toEqual({ Stop: [] })
  })

  it('keeps that mode when asked at start, as capture run 48057183420 was: down to "No", then Enter, never Enter on "Yes"', () => {
    const offer = (marked: 'yes' | 'no') => [
      '  Make auto mode your default permission mode?',
      '  Auto mode lets Claude handle permission prompts automatically. Claude checks each tool call for risky actions and',
      `  ${marked === 'yes' ? '❯' : ' '} Yes, set auto mode as my default permission mode`,
      `  ${marked === 'no' ? '❯' : ' '} No, keep manual mode`,
    ].join('\n')
    // The first start rule whose screen matches is the one the driver fires.
    const fired = (text: string) => cap.CLAUDE_RULES.find((r) => r.screen.test(text))
    const keysFor = (text: string) => { const r = fired(text)!; return typeof r.keys === 'function' ? r.keys(text) : r.keys }
    expect(fired(offer('yes'))?.label).toBe('auto mode offer')
    expect(keysFor(offer('yes'))).toBe('\u001b[B')
    expect(keysFor(offer('no'))).toBe('\r')
  })

  it('answers the gateway question with Enter (stay, and ask for each action), and leaves a ready screen alone', () => {
    expect(cap.GATEWAY_CHECK.screen.test(asked)).toBe(true)
    expect(cap.GATEWAY_CHECK.keys).toBe('\r')
    // Never shift+Tab: that leaves auto mode and stops the turn.
    expect(cap.GATEWAY_CHECK.keys).not.toContain('\u001b[Z')
    expect(cap.PERMISSION.screen.test(asked)).toBe(false)
    expect(cap.GATEWAY_CHECK.screen.test(['', '─'.repeat(40), '❯  ', '─'.repeat(40), '  ⏵⏵ auto mode on (shift+tab to cycle)'].join('\n'))).toBe(false)
  })
})

describe('the model stand-in\'s choice of reply', () => {
  const tools = [{ name: 'Agent', description: 'agents: b32-capture', input_schema: { properties: { description: {}, prompt: {}, subagent_type: {}, run_in_background: {} } } }, { name: 'Workflow', input_schema: { properties: { script: { type: 'string' }, scriptPath: { type: 'string' } }, required: [] } }]
  const user = (text: string) => ({ role: 'user', content: [{ type: 'text', text }] })
  const result = { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: `${cap.MARKERS.sub} echoed` }] }
  const said = { role: 'assistant', content: [{ type: 'text', text: 'x' }] }

  it('takes the marker of the last user text that names one, never a tool result\'s, and counts the replies after it', () => {
    expect(cap.stepOf({ messages: [user(`${cap.MARKERS.main} go`)] })).toEqual({ kind: 'main', step: 0 })
    expect(cap.stepOf({ messages: [user(`${cap.MARKERS.main} go`), said, result] })).toEqual({ kind: 'main', step: 1 })
    expect(cap.stepOf({ messages: [user(`${cap.MARKERS.main} go`), said, user('done'), said, user(`${cap.MARKERS.workflow} go`)] })).toEqual({ kind: 'workflow', step: 0 })
    expect(cap.stepOf({ input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: `${cap.MARKERS.f15} x` }] }] })).toEqual({ kind: 'f15', step: 0 })
    expect(cap.stepOf({ messages: [user('nothing of ours')] })).toBeNull()
  })

  it('answers the main turn with a background agent of the run\'s own, and the workflow turn with a script', () => {
    const main = cap.replyFor({ tools }, { kind: 'main', step: 0 })
    expect(main).toEqual({ tool: 'Agent', input: { description: 'capture agent', prompt: `${cap.MARKERS.sub} run one tool, then report`, subagent_type: 'b32-capture', run_in_background: true } })
    expect(cap.replyFor({ tools }, { kind: 'main', step: 1 })).toEqual({ text: 'B32 main turn done.' })
    expect(cap.replyFor({ tools }, { kind: 'workflow', step: 0 })).toEqual({ tool: 'Workflow', input: { script: cap.WORKFLOW_SCRIPT } })
    expect(cap.WORKFLOW_SCRIPT).toMatch(/^export const meta = \{/)
    expect(cap.WORKFLOW_SCRIPT).toContain(cap.MARKERS.wfAgent)
  })

  // What 2.1.332 offered in capture run 48059149840 (stand-in-claude.jsonl): the
  // Agent tool's properties, and the tools of a background agent's and a
  // workflow agent's first request. No Glob: the agents made no tool call.
  const schema = (props: Record<string, object>) => ({ input_schema: { properties: props } })
  const agentTool = { name: 'Agent', description: 'Launch an agent', ...schema({ description: {}, prompt: {}, subagent_type: {}, model: { type: 'string' }, effort: { type: 'string' }, isolation: {} }) }
  const offered = (names: string[]) => names.map((name) => (name === 'Agent' ? agentTool : name === 'Read' ? { name, ...schema({ file_path: {}, offset: {}, limit: {} }) } : { name, ...schema({}) }))
  const subTools = offered(['Agent', 'Bash', 'Edit', 'Read', 'Skill', 'ToolSearch', 'DeferredToolPlaceholder', 'Write'])
  const wfTools = offered(['Bash', 'Edit', 'ListAgents', 'Read', 'ReportFindings', 'Skill', 'ToolSearch', 'DeferredToolPlaceholder', 'Write'])
  const ctx = { readFile: '/w/work/b32-capture.txt' }

  it('has each agent make one tool call the CLI offers it (a Read of the run\'s file), then stream slow text', () => {
    for (const [kind, list] of [['sub', subTools], ['wfAgent', wfTools]] as const) {
      const first = cap.replyFor({ tools: list }, { kind, step: 0 }, ctx)
      expect(first, kind).toEqual({ tool: 'Read', input: { file_path: ctx.readFile } })
      expect(list.map((t) => t.name), kind).toContain(first?.tool)
      expect(cap.replyFor({ tools: list }, { kind, step: 1 }, ctx)?.slowMs, kind).toBeGreaterThanOrEqual(120_000)
      expect(cap.replyFor({ tools: list }, { kind, step: 2 }, ctx), kind).toBeNull()
    }
    // No file named: the echo the settings allow; neither tool offered: the slow text at once.
    expect(cap.replyFor({ tools: subTools }, { kind: 'sub', step: 0 }, {})).toEqual({ tool: 'Bash', input: { command: cap.PROBE_COMMAND } })
    expect(cap.replyFor({ tools: offered(['Edit']) }, { kind: 'wfAgent', step: 0 }, ctx)?.slowMs).toBeGreaterThanOrEqual(120_000)
  })

  it('starts the background agent at an effort and model other than the main session\'s (high, opus), from the schema\'s own list when it has one', () => {
    expect(cap.replyFor({ tools: subTools }, { kind: 'main', step: 0 })?.input).toEqual({ description: 'capture agent', prompt: `${cap.MARKERS.sub} run one tool, then report`, subagent_type: 'general-purpose', effort: 'low', model: 'sonnet' })
    const listed = { ...agentTool, ...schema({ prompt: {}, model: { enum: ['opus', 'haiku'] }, effort: { enum: ['high', 'medium', 'max'] } }) }
    expect(cap.replyFor({ tools: [listed] }, { kind: 'main', step: 0 })?.input).toMatchObject({ effort: 'medium', model: 'haiku' })
    const onlyMain = { ...agentTool, ...schema({ prompt: {}, model: { enum: ['opus', 'inherit'] }, effort: { enum: ['high', 'max'] } }) }
    expect(cap.replyFor({ tools: [onlyMain] }, { kind: 'main', step: 0 })?.input).not.toHaveProperty('effort')
    expect(cap.WORKFLOW_SCRIPT).toContain("effort: 'low', model: 'sonnet'")
    // agent() refusing the options starts the agent without them.
    expect(cap.WORKFLOW_SCRIPT).toMatch(/catch \(err\) \{[^\n]*await agent\('B32-WF-AGENT reply with one word', \{ label: 'b32-capture-agent' \}\)/)
  })

  it('makes the Agent call again without the effort and model when the CLI refused it, and reads the effort a request asked for', () => {
    const refused = { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_b32_3', is_error: true, content: [{ type: 'text', text: 'InputValidationError: effort' }] }] }
    const launched = { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_b32_3', content: 'async_launched' }] }
    expect(cap.toolErrorOf({ messages: [refused] })).toBe('InputValidationError: effort')
    expect(cap.toolErrorOf({ messages: [launched] })).toBeNull()
    const again = cap.replyFor({ tools: subTools, messages: [refused] }, { kind: 'main', step: 1 })
    expect(again?.tool).toBe('Agent')
    expect(again?.input).not.toHaveProperty('effort')
    expect(again?.input).not.toHaveProperty('model')
    expect(cap.replyFor({ tools: subTools, messages: [launched] }, { kind: 'main', step: 1 })).toEqual({ text: 'B32 main turn done.' })
    expect(cap.replyFor({ tools: subTools, messages: [refused] }, { kind: 'main', step: 2 })).toEqual({ text: 'B32 main turn done.' })
    expect(cap.effortOf({ output_config: { effort: 'low' } })).toBe('low')
    expect(cap.effortOf({ model: 'x' })).toBeNull()
  })

  it('says so in text when the CLI offered no agent or workflow tool, and leaves run_in_background out when the schema has none', () => {
    expect(cap.replyFor({ tools: [] }, { kind: 'main', step: 0 })).toEqual({ text: 'B32 no agent tool was offered.' })
    expect(cap.replyFor({ tools: [] }, { kind: 'workflow', step: 0 })).toEqual({ text: 'B32 no workflow tool was offered.' })
    const task = cap.replyFor({ tools: [{ name: 'Task', input_schema: { properties: { prompt: {} } } }] }, { kind: 'main', step: 0 })
    expect(task?.tool).toBe('Task')
    expect(task?.input).not.toHaveProperty('run_in_background')
    expect(cap.workflowInput({ input_schema: { properties: { name: { type: 'string' }, dry: { type: 'boolean' } }, required: ['name', 'dry'] } })).toEqual({ name: 'b32-capture', dry: false })
  })

  it('gives F15 three long commands that wrap at 120 columns and an unbroken token', () => {
    for (const k of ['prose', 'block', 'bang']) {
      expect(cap.F15[k].length, k).toBeGreaterThan(120)
      expect(cap.REPLY_F15).toContain(cap.F15[k])
      expect(cap.F15[k], k).not.toMatch(/[*_`[\]]/)
    }
    expect(cap.F15.bang.startsWith('! ')).toBe(true)
    expect(cap.F15.token).not.toMatch(/\s/)
    expect(cap.F15.token.length).toBeGreaterThan(120)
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
