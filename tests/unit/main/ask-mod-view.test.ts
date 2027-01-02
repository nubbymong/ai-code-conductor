// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2, canvas 5811407c):
// what the Ask Conductor mod draws (src/main/ask-conductor/mod/view.mjs) and
// where it draws it (mod/register.mjs), from fixtures of the app_state tool's
// answer, at the mockup's widths (106, 86, 77, 69 columns) and the floors
// under them. register.mjs is driven through a stand-in engine: the hooks it
// adds, the elements it returns, the one tool it calls.
import { describe, it, expect, vi } from 'vitest'
import * as view from '../../../src/main/ask-conductor/mod/view.mjs'
import { APP_NAME } from '../../../src/shared/app-name'
import { register } from '../../../src/main/ask-conductor/mod/register.mjs'

type Span = { t: string; c?: string; dim?: boolean; bold?: boolean }
type Row = Span[]
const text = (rows: Row[] | null): string[] => (rows ?? []).map((r) => view.rowText(r))

/** The mockup's own figures: 3 machines online, 3 helpers healthy and one
 *  needing a check, accounts 4 green, 4 amber, 2 red. */
function mockupState(need = true) {
  return view.stateOf({
    ok: true, live: true, app: '2.1.3-beta.34',
    machines: [
      { name: 'This computer', here: true, state: 'ready', helper: 'healthy', helperVersion: '0.3.0', claudeCode: '2.1.341', sessions: [{ name: 'App Dev', state: 'working' }, { name: 'Nightly build triage', state: 'needs-you' }] },
      { name: 'build-box', here: false, state: 'reachable', helper: 'healthy', helperVersion: '0.3.0', claudeCode: '2.1.338', sessions: [] },
      { name: 'mac-studio', here: false, state: 'reachable', helper: 'healthy', helperVersion: '0.3.0', claudeCode: '2.1.341', sessions: [{ name: 'qa', state: 'idle' }] },
      ...(need ? [{ name: 'garage-pi', here: false, state: 'ready', helper: 'needs-check', helperVersion: '0.2.9', claudeCode: null, sessions: [] }] : []),
    ].map((m, i) => (need && i === 3 ? { ...m, state: 'needs-check' } : m)),
    accounts: [
      ['acct_1', 0, false], ['acct_2', 0, false], ['acct_3', 0, false], ['acct_4', 89, false], ['acct_5', 99, false],
      ['acct_6', 20, true], ['acct_7', 75, true], ['acct_8', 76, true], ['acct_9', 86, true], ['acct_10', 95, true],
    ].map(([name, weekly, inUse], i) => ({ name, weekly, band: view.bandOf(weekly as number), resetsInHours: (weekly as number) > 0 ? 80 + i : null, inUse, session: inUse ? `tab ${i}` : null })),
  })
}

describe('view: the band above the prompt', () => {
  it('the summary is the mockup\'s', () => {
    const s = view.summaryOf(mockupState())
    expect(s).toEqual({ online: 3, machines: 4, healthy: 3, needsCheck: 1, green: 4, amber: 4, red: 2 })
  })

  it('wide, with a helper needing a check: one row with its words from 113 columns', () => {
    const rows = text(view.bandRows(mockupState(), 120, true))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatch(/^▎ Machines ● 3\/4 online {3}Helpers ● 3 healthy {2}● 1 needs check {3}Accounts weekly ○ 4 {2}◑ 4 {2}● 2 +● live$/)
    expect([...rows[0]].length).toBeLessThanOrEqual(120 - view.ENGINE_CELLS)
  })

  it('106 columns: one row, no words (113 with a check needed)', () => {
    const rows = text(view.bandRows(mockupState(), 106, true))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toContain('Machines ● 3/4  Helpers ● 3  ● 1 needs check  Accounts ○ 4')
    expect(rows[0]).not.toContain('online')
    expect(rows[0]).not.toContain('weekly')
    expect(rows[0].endsWith('●')).toBe(true)
  })

  it('without a check needed the words come from 96 columns and one row from 67', () => {
    expect(text(view.bandRows(mockupState(false), 106, true))[0]).toContain('3/3 online')
    expect(text(view.bandRows(mockupState(false), 95, true))[0]).not.toContain('online')
    expect(text(view.bandRows(mockupState(false), 67, true))).toHaveLength(1)
    expect(text(view.bandRows(mockupState(false), 66, true))).toHaveLength(2)
  })

  it('86 columns: one row; 77 and 69: two rows (Machines and Helpers, then Accounts)', () => {
    expect(text(view.bandRows(mockupState(), 86, true))).toHaveLength(1)
    // One row from 84 with a check needed, even where one row would fit.
    expect(text(view.bandRows(mockupState(), 84, true))).toHaveLength(1)
    expect(text(view.bandRows(mockupState(), 83, true))).toHaveLength(2)
    expect(text(view.bandRows(mockupState(), 80, true))).toHaveLength(2)
    for (const cols of [77, 69]) {
      const rows = text(view.bandRows(mockupState(), cols, true))
      expect(rows, String(cols)).toHaveLength(2)
      expect(rows[0]).toContain('Machines')
      expect(rows[0]).toContain('needs check')
      expect(rows[1]).toMatch(/^▎ Accounts ○ 4 {2}◑ 4 {2}● 2$/)
      for (const r of rows) expect([...r].length, `${cols}: ${r}`).toBeLessThanOrEqual(cols - view.ENGINE_CELLS)
    }
  })

  it('the floors: under 57 the "needs check" words go (the count stays), under 45 the live mark, under 40 the band', () => {
    const at56 = text(view.bandRows(mockupState(), 56, true))
    expect(at56[0]).not.toContain('needs check')
    expect(at56[0]).toContain('● 1')
    expect(at56[0].endsWith('●')).toBe(true)
    const at44 = text(view.bandRows(mockupState(), 44, true))
    expect(at44[0].trimEnd().endsWith('● 1')).toBe(true)
    expect(view.bandRows(mockupState(), 39, true)).toBeNull()
    expect(view.bandRows(null, 120, true)).toBeNull()
  })

  it('a read that is not live says so', () => {
    expect(text(view.bandRows(mockupState(false), 120, false))[0].endsWith('● stale')).toBe(true)
  })

  it('never looks like the prompt box or a question the app reads as one', () => {
    for (const cols of [140, 113, 106, 86, 77, 69, 56, 44]) {
      for (const r of text(view.bandRows(mockupState(), cols, true))) {
        expect(r).not.toMatch(/^[─\s]+$/)
        expect(r).not.toMatch(/^\s*[❯>]/)
        expect(r).not.toMatch(/Enter to confirm|Esc to cancel|Do you want to/)
      }
    }
  })
})

describe('view: the /machines pane', () => {
  it('106 columns: every column; the sessions under their machine', () => {
    const rows = text(view.machinesRows(mockupState(), 106))
    expect(rows[0]).toMatch(/^Machine +State +Helper +Claude Code +Sessions$/)
    expect(rows[1]).toMatch(/^● This computer +Ready +● healthy 0\.3\.0 +2\.1\.341 +2$/)
    expect(rows[2]).toMatch(/^ {4}App Dev +working$/)
    expect(rows[3]).toMatch(/^ {4}Nightly build triage +● needs you$/)
    expect(rows.some((r) => /^● garage-pi +Needs Check +● needs check 0\.2\.9/.test(r))).toBe(true)
  })

  it('86 columns: the Claude Code column goes', () => {
    const rows = text(view.machinesRows(mockupState(), 86))
    expect(rows[0]).toMatch(/^Machine +State +Helper +Sessions$/)
    expect(rows.join('\n')).not.toContain('2.1.341')
  })

  it('77 and 69 columns: the Helper column goes too; State says the helper needs a check', () => {
    for (const cols of [77, 69]) {
      const rows = text(view.machinesRows(mockupState(), cols))
      expect(rows[0], String(cols)).toMatch(/^Machine +State +Sessions$/)
      expect(rows.some((r) => /^● garage-pi +● needs check +0$/.test(r)), String(cols)).toBe(true)
      expect(rows.some((r) => /^● This computer +Ready +2$/.test(r)), String(cols)).toBe(true)
    }
  })

  it('a machine that does not answer reads Unreachable, in red, at every width (REACH41: one word for one state)', () => {
    const state = view.stateOf({
      machines: [
        { name: 'build-box', here: false, state: 'not-reachable', helper: 'healthy', helperVersion: '0.3.0', claudeCode: '2.1.338', sessions: [] },
        { name: 'mac-studio', here: false, state: 'reachable', helper: 'healthy', helperVersion: '0.3.0', claudeCode: '2.1.341', sessions: [] },
      ],
      accounts: [],
    })
    for (const cols of [106, 86, 77, 69]) {
      const rows = view.machinesRows(state, cols)
      const row = rows.find((r) => view.rowText(r).includes('build-box'))!
      expect(view.rowText(row), String(cols)).toMatch(/^● build-box +Unreachable\b/)
      expect(row[0], String(cols)).toEqual({ t: '●', c: view.RED })
      expect(view.rowText(row), String(cols)).not.toMatch(/Needs Check|Not reachable/)
    }
    // The word is its own: a machine that answers keeps its green Reachable.
    const ok = view.machinesRows(state, 106).find((r) => view.rowText(r).includes('mac-studio'))!
    expect(view.rowText(ok)).toMatch(/^● mac-studio +Reachable\b/)
    expect(ok[0]).toEqual({ t: '●', c: view.GREEN })
  })

  it('no state yet, and no machines', () => {
    expect(text(view.machinesRows(null, 106))).toEqual(['Reading the app…'])
    expect(text(view.machinesRows(view.stateOf({ machines: [], accounts: [] }), 106))).toEqual(['No machines yet.'])
  })
})

describe('view: the /accounts pane', () => {
  it('Not in use first, then In use, each least used first, with the pie and the band\'s colour', () => {
    const rows = view.accountsRows(mockupState(), 106)
    const t = text(rows)
    expect(t[0]).toMatch(/^Account +Weekly +Resets {3}Session$/)
    expect(t[1]).toBe('Not in use 5')
    expect(t.slice(2, 7).map((r) => r.split(/\s+/)[1])).toEqual(['acct_1', 'acct_2', 'acct_3', 'acct_4', 'acct_5'])
    expect(t[7]).toBe('In use 5')
    expect(t.slice(8, 13).map((r) => r.split(/\s+/)[1])).toEqual(['acct_6', 'acct_7', 'acct_8', 'acct_9', 'acct_10'])
    // The mockup's pies: 0 -> empty, 20 -> a quarter, 75/76/86 -> three, 89/95/99 -> full.
    expect([...t.slice(2, 7), ...t.slice(8, 13)].map((r) => r[0])).toEqual(['○', '○', '○', '●', '●', '◔', '◕', '◕', '◕', '●'])
    const heaviest = rows[6]
    expect(heaviest[0].c).toBe(view.RED)
    expect(rows[8][0].c).toBe(view.GREEN)
    expect(rows[9][0].c).toBe(view.AMBER)
    expect(t[6]).toMatch(/acct_5 +99% +\d+h {3}$/)
    expect(t[12]).toMatch(/acct_10 +95% +\d+h {3}tab 9$/)
  })

  it('77 columns keeps the Session column; 69 drops it', () => {
    expect(text(view.accountsRows(mockupState(), 77))[0]).toContain('Session')
    const narrow = text(view.accountsRows(mockupState(), 69))
    expect(narrow[0]).toMatch(/^Account +Weekly +Resets$/)
    expect(narrow.join('\n')).not.toContain('tab 9')
  })
})

describe('view: the transcript row under the app_state call', () => {
  const answer = { ok: true, live: true, app: '2.1.3-beta.34', machines: mockupState(false).machines, accounts: mockupState(false).accounts }

  it('the mockup\'s one muted row: 3 machines · 3 helpers · 10 accounts', () => {
    const row = view.toolResultRow(JSON.stringify(answer))
    expect(text(row ? [row] : null)).toEqual(['3 machines · 3 helpers · 10 accounts'])
    expect(row![0].dim).toBe(true)
  })

  it('reads the answer as a string, a list of content blocks, or a result holding one', () => {
    const blocks = [{ type: 'text', text: JSON.stringify(answer) }]
    for (const output of [JSON.stringify(answer), blocks, { content: blocks, isError: false }, answer]) {
      expect(text([view.toolResultRow(output)!]), JSON.stringify(output).slice(0, 40)).toEqual(['3 machines · 3 helpers · 10 accounts'])
    }
  })

  it('a helper needing a check counts as a helper; one machine and one account are said as one', () => {
    expect(text([view.toolResultRow({ ok: true, machines: mockupState(true).machines, accounts: [] })!])).toEqual(['4 machines · 4 helpers · 0 accounts'])
    expect(text([view.toolResultRow({ ok: true, machines: [{ name: 'This computer', helper: 'healthy' }], accounts: [{ name: 'work' }] })!])).toEqual(['1 machine · 1 helper · 1 account'])
    expect(text([view.toolResultRow({ ok: true, machines: [{ name: 'box', helper: 'none' }], accounts: [] })!])).toEqual(['1 machine · 0 helpers · 0 accounts'])
  })

  it('anything that is not an ok answer is not read: the engine draws its own row', () => {
    for (const output of [undefined, null, '', 'not json', '{"ok":false,"error":"x"}', [], [{ type: 'image' }], { content: 'x' }, 7, '[1,2]']) {
      expect(view.toolResultRow(output), String(output)).toBeNull()
    }
  })
})

describe('view: the welcome', () => {
  it('Ask Conductor, the app, the model and plan, and Claude Code\'s version beside the mark', () => {
    expect(text(view.welcomeLines({ version: '2.1.341', model: 'Opus 5.5', plan: 'Claude Max' }, '2.1.3-beta.34', APP_NAME))).toEqual([
      'Ask Conductor', `${APP_NAME} v2.1.3-beta.34`, 'Opus 5.5 · Claude Max', 'Claude Code v2.1.341',
    ])
  })

  it('the mark is 13 by 6 cells of [codePoint, fg, bg] little-endian u32', () => {
    const bytes = Buffer.from(view.MARK_CELLS, 'base64')
    expect(bytes.length).toBe(view.MARK_COLUMNS * view.MARK_ROWS * 12)
    for (let i = 0; i < view.MARK_COLUMNS * view.MARK_ROWS; i++) {
      const cp = bytes.readUInt32LE(i * 12)
      expect(cp === 0x20 || (cp >= 0x2580 && cp <= 0x259f), cp.toString(16)).toBe(true)
      // Each colour is a 24-bit one or the terminal's own (0x01000000).
      for (const at of [4, 8]) {
        const c = bytes.readUInt32LE(i * 12 + at)
        expect(c === 0x01000000 || c <= 0xffffff, c.toString(16)).toBe(true)
      }
    }
    // Cells off the mark leave the terminal's background alone.
    expect(bytes.readUInt32LE(8)).toBe(0x01000000)
  })
})

// ── register.mjs through a stand-in engine ─────────────────────────────────

type Hook = ($: unknown, e: Record<string, unknown>, next: (e: Record<string, unknown>) => unknown) => unknown
type Catcher = ($: unknown, e: Record<string, unknown>, next: unknown) => unknown
interface Added { event: string; matcher?: Record<string, unknown>; hook: Hook; caught?: Catcher }
type El = { type: string; props: Record<string, unknown> }

function engine(answer: () => unknown, reg: typeof register = register) {
  const added: Added[] = []
  // As the engine's `on`: it returns the registration, which takes a `.catch`.
  const on = (event: string, a: unknown, b?: unknown) => {
    const entry: Added = b === undefined ? { event, hook: a as Hook } : { event, matcher: a as Record<string, unknown>, hook: b as Hook }
    added.push(entry)
    return { catch: (fn: Catcher) => { entry.caught = fn } }
  }
  reg(on as never, {} as never)
  const calls: Array<[string, string, unknown]> = []
  const commands: string[] = []
  const opened: unknown[] = []
  const closed: unknown[] = []
  /** The panes open now, as the engine's `$.ui.panes()` lists them. */
  const panes: Array<{ id: string; isShown: boolean }> = []
  const timers: Array<() => void> = []
  let cancelled = 0
  let invalidated = 0
  let now = 1_000
  const el = (type: string) => (props: Record<string, unknown>): El => ({ type, props })
  const $ = {
    ui: {
      resolve: () => ({ Box: el('Box'), Text: el('Text'), Raster: el('Raster') }),
      open: async (o: { id: string }) => { opened.push(o); if (!panes.some((p) => p.id === o.id)) panes.push({ id: o.id, isShown: true }); return { isPlaced: true } },
      close: async (o: { id: string }) => { closed.push(o); const i = panes.findIndex((p) => p.id === o.id); if (i >= 0) panes.splice(i, 1) },
      panes: async () => panes.map((p) => ({ ...p, title: p.id, isFocused: false, isPlaced: true })),
      invalidate: () => { invalidated++ },
    },
    command: { register: async (c: { name: string }) => { commands.push(c.name) } },
    mcp: { call: async (server: string, tool: string, args: unknown) => { calls.push([server, tool, args]); return answer() } },
    clock: { every: (_ms: number, fn: () => void) => { timers.push(fn); return { cancel: () => { cancelled++ } } }, now: async () => now },
  }
  const find = (event: string, matcher?: Record<string, unknown>) =>
    added.find((x) => x.event === event && JSON.stringify(x.matcher ?? null) === JSON.stringify(matcher ?? null))!.hook
  const run = (event: string, matcher: Record<string, unknown> | undefined, e: Record<string, unknown>) =>
    find(event, matcher)($, e, (x) => ({ passed: x }))
  return { added, $, calls, commands, opened, closed, panes, timers, run, get cancelled() { return cancelled }, get invalidated() { return invalidated }, setNow: (n: number) => { now = n } }
}

const toolAnswer = (value: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
const flush = () => new Promise((r) => setTimeout(r, 0))

/** A drawn tree as its text rows (each Text row's spans joined). */
function treeRows(el: El): string[] {
  const out: string[] = []
  const walk = (x: El) => {
    const kids = x.props.children
    if (x.type === 'Text' && Array.isArray(kids) && kids.every((k) => (k as El).type === 'Text')) {
      out.push((kids as El[]).map((k) => String(k.props.children)).join(''))
      return
    }
    for (const k of Array.isArray(kids) ? kids : []) if (k && typeof k === 'object') walk(k as El)
  }
  walk(el)
  return out
}

describe('register: where the mod draws', () => {
  const state = { ok: true, live: true, app: '2.1.3-beta.34', machines: [{ name: 'This computer', here: true, state: 'ready', helper: 'healthy', helperVersion: '0.3.0', claudeCode: '2.1.341', sessions: [] }], accounts: [{ name: 'work', weekly: 20, band: 'green', resetsInHours: 100, inUse: true, session: 'App Dev' }] }

  it('the spinner word and the placeholder are rewritten; nothing else of them', () => {
    const x = engine(() => toolAnswer(state))
    expect(x.run('ui.render', { component: 'Spinner' }, { props: { word: 'Thinking', suffix: '…' } })).toEqual({ passed: { props: { word: 'Conducting', suffix: '…' } } })
    expect(x.run('ui.render', { component: 'Placeholder' }, { props: { text: 'Try "fix lint"' } })).toEqual({ passed: { props: { text: 'Ask Conductor' } } })
  })

  it('registers /machines and /accounts and reads the conductor server\'s app_state, on its own connection', async () => {
    const x = engine(() => toolAnswer(state))
    await x.run('session.start', undefined, {})
    await flush()
    expect(x.commands).toEqual(['machines', 'accounts'])
    expect(x.calls).toEqual([['conductor', 'app_state', {}]])
    expect(x.timers).toHaveLength(1)
    expect(x.invalidated).toBeGreaterThan(0)
    expect(await x.run('command.run', { command: 'machines' }, {})).toEqual({})
    expect(await x.run('command.run', { command: 'accounts' }, {})).toEqual({})
    expect(x.opened).toEqual([{ id: 'machines', title: 'Machines', closeOnEscape: true }, { id: 'accounts', title: 'Accounts', closeOnEscape: true }])
  })

  it('the panes close on Esc, and the command again closes the pane it opened', async () => {
    const x = engine(() => toolAnswer(state))
    await x.run('command.run', { command: 'machines' }, {})
    expect(x.opened).toEqual([{ id: 'machines', title: 'Machines', closeOnEscape: true }])
    await x.run('command.run', { command: 'machines' }, {})
    expect(x.closed).toEqual([{ id: 'machines' }])
    expect(x.panes).toEqual([])
    // Once closed, the command opens it again.
    await x.run('command.run', { command: 'machines' }, {})
    expect(x.opened).toHaveLength(2)
    expect(x.panes.map((p) => p.id)).toEqual(['machines'])
    // The other pane is its own: /accounts opens beside it, and closes alone.
    await x.run('command.run', { command: 'accounts' }, {})
    await x.run('command.run', { command: 'accounts' }, {})
    expect(x.closed).toEqual([{ id: 'machines' }, { id: 'accounts' }])
    expect(x.panes.map((p) => p.id)).toEqual(['machines'])
  })

  it('a pane another hook refuses to open or to close leaves the command answered, not failed; the pane stays as it was', async () => {
    const x = engine(() => toolAnswer(state))
    x.$.ui.open = async () => { throw new Error('a ui.open hook denied it') }
    expect(await x.run('command.run', { command: 'machines' }, {})).toEqual({})
    expect(x.panes).toEqual([])
    x.panes.push({ id: 'accounts', isShown: true })
    x.$.ui.close = async () => { throw new Error('a ui.close hook denied it') }
    expect(await x.run('command.run', { command: 'accounts' }, {})).toEqual({})
    expect(x.panes.map((p) => p.id)).toEqual(['accounts'])
  })

  it('both command hooks answer for themselves, so each registration says what it answers if the hook fails: nothing, the pane as it was', () => {
    const x = engine(() => toolAnswer(state))
    for (const command of ['machines', 'accounts']) {
      const entry = x.added.find((a) => a.event === 'command.run' && a.matcher?.command === command)!
      expect(typeof entry.caught, command).toBe('function')
      expect(entry.caught!({}, {}, {}), command).toEqual({})
    }
  })

  it('the reads go on after a /clear or a resume (no session.start follows them); they stop when the session or the mod ends', async () => {
    for (const reason of ['clear', 'resume', 'logout']) {
      const x = engine(() => toolAnswer(state))
      await x.run('session.start', undefined, {})
      await flush()
      expect(await x.run('session.end', undefined, { reason, sessionId: 's1' })).toEqual({ passed: { reason, sessionId: 's1' } })
      expect(x.cancelled, reason).toBe(0)
      // The next beat reads again: the band and panes do not freeze.
      x.timers[0]()
      await flush()
      expect(x.calls, reason).toHaveLength(2)
    }
    for (const reason of ['prompt_input_exit', 'other', 'unload']) {
      const x = engine(() => toolAnswer(state))
      await x.run('session.start', undefined, {})
      await flush()
      await x.run('session.end', undefined, { reason, sessionId: 's1' })
      expect(x.cancelled, reason).toBe(1)
    }
  })

  it('sized to the site\'s own body: the band beside a docked pane lays out for its column, not the terminal', async () => {
    const x = engine(() => toolAnswer(state))
    await x.run('session.start', undefined, {})
    await flush()
    // A 120-column terminal with a pane docked: the band's body is 60 cells.
    const docked = (await x.run('ui.render', { component: 'AbovePrompt' }, { props: { bodyColumns: 60 }, viewport: { columns: 120, rows: 40 } })) as El
    expect(treeRows(docked)).toHaveLength(2)
    expect(treeRows(docked).every((r) => [...r].length <= 60)).toBe(true)
    const wide = (await x.run('ui.render', { component: 'AbovePrompt' }, { props: { bodyColumns: 115 }, viewport: { columns: 120, rows: 40 } })) as El
    expect(treeRows(wide)).toHaveLength(1)
    // A site with no body: the viewport's width.
    const bare = (await x.run('ui.render', { component: 'AbovePrompt' }, { props: {}, viewport: { columns: 60, rows: 40 } })) as El
    expect(treeRows(bare)).toHaveLength(2)
    // The pane too: 102 columns of body keeps every column; 70 drops Claude Code and Helper.
    const pane = (cols: number) => treeRows(x.run('ui.render', { component: 'Pane', requestId: 'machines' }, { props: { bodyColumns: cols }, viewport: { columns: 140, rows: 40 } }) as El)
    expect(pane(102)[0]).toContain('Claude Code')
    expect(pane(70)[0]).not.toContain('Helper')
  })

  it('the transcript row of the model\'s app_state call: one row of figures; the full row expanded, an error or another answer the engine\'s', () => {
    const x = engine(() => toolAnswer(state))
    const matcher = { component: 'ToolResult', props: { tool: 'mcp__conductor__app_state' } }
    const output = [{ type: 'text', text: JSON.stringify(state) }]
    const drawn = x.run('ui.render', matcher, { props: { tool: 'mcp__conductor__app_state', tool_use_id: 't1', output, isErrored: false } }) as El
    expect(treeRows(drawn)).toEqual(['1 machine · 1 helper · 1 account'])
    for (const props of [
      { tool: 'mcp__conductor__app_state', output, isErrored: false, isExpanded: true },
      { tool: 'mcp__conductor__app_state', output: 'The app has not shared its state yet.', isErrored: true },
      { tool: 'mcp__conductor__app_state', output: '{"ok":false}', isErrored: false },
      { tool: 'mcp__other__app_state', output, isErrored: false },
    ]) expect(x.run('ui.render', matcher, { props }), JSON.stringify(props).slice(0, 60)).toEqual({ passed: { props } })
  })

  it('the band: nothing until the first answer, then the summary row above the prompt', async () => {
    const x = engine(() => toolAnswer(state))
    const before = await x.run('ui.render', { component: 'AbovePrompt' }, { props: { bodyColumns: 115 } })
    expect(before).toEqual({ passed: { props: { bodyColumns: 115 } } })
    await x.run('session.start', undefined, {})
    await flush()
    const drawn = (await x.run('ui.render', { component: 'AbovePrompt' }, { props: { bodyColumns: 115 } })) as El
    expect(treeRows(drawn)).toEqual([expect.stringMatching(/^▎ Machines ● 1\/1 online {3}Helpers ● 1 healthy {3}Accounts weekly ○ 1 {2}◑ 0 {2}● 0 +● live$/)])
    // A survey in the band's place: the engine's own.
    expect(await x.run('ui.render', { component: 'AbovePrompt' }, { props: { bodyColumns: 115, hasSurvey: true } })).toEqual({ passed: { props: { bodyColumns: 115, hasSurvey: true } } })
  })

  it('an answer that is not ok (the app not shared yet), or a failed call, draws no band', async () => {
    for (const answer of [() => toolAnswer({ ok: false, error: 'x' }), () => { throw new Error('not connected') }]) {
      const x = engine(answer)
      await x.run('session.start', undefined, {})
      await flush()
      expect(await x.run('ui.render', { component: 'AbovePrompt' }, { props: { bodyColumns: 115 } })).toEqual({ passed: { props: { bodyColumns: 115 } } })
    }
  })

  it('the live mark goes once the last answer is old', async () => {
    const x = engine(() => toolAnswer(state))
    await x.run('session.start', undefined, {})
    await flush()
    x.setNow(1_000 + view.LIVE_MS + 1)
    const drawn = (await x.run('ui.render', { component: 'AbovePrompt' }, { props: { bodyColumns: 115 } })) as El
    expect(treeRows(drawn)[0].endsWith('● stale')).toBe(true)
  })

  it('the welcome names the app\'s version the mod was written with, before the first answer', async () => {
    vi.resetModules()
    vi.doMock('../../../src/main/ask-conductor/mod/app.mjs', () => ({ APP_NAME, APP_VERSION: '2.1.3-beta.34' }))
    try {
      const written = (await import('../../../src/main/ask-conductor/mod/register.mjs')).register
      const x = engine(() => toolAnswer(state), written)
      const drawn = x.run('ui.render', { component: 'Welcome' }, { props: { isLive: true, version: '2.1.341', model: 'Opus 5.5', plan: 'Claude Max' } }) as El
      expect(treeRows((drawn.props.children as El[])[1])[1]).toBe(`${APP_NAME} v2.1.3-beta.34`)
      expect(x.calls).toEqual([])
    } finally {
      vi.doUnmock('../../../src/main/ask-conductor/mod/app.mjs')
      vi.resetModules()
    }
    // The stand-in in the repository names none: the first answer's then.
    const x = engine(() => toolAnswer(state))
    const before = x.run('ui.render', { component: 'Welcome' }, { props: { isLive: true, version: '2.1.341', model: 'Opus 5.5', plan: 'Claude Max' } }) as El
    expect(treeRows((before.props.children as El[])[1])[1]).toBe('Conductor')
  })

  it('the welcome: the mark as a 13 by 6 Raster beside Ask Conductor\'s lines; a copy of the header keeps the engine\'s', async () => {
    const x = engine(() => toolAnswer(state))
    await x.run('session.start', undefined, {})
    await flush()
    const drawn = x.run('ui.render', { component: 'Welcome' }, { props: { isLive: true, version: '2.1.341', model: 'Opus 5.5', plan: 'Claude Max' } }) as El
    const [raster, side] = drawn.props.children as El[]
    expect(raster.type).toBe('Raster')
    expect(raster.props).toMatchObject({ columns: 13, rows: 6, cells: view.MARK_CELLS })
    expect(treeRows(side)).toEqual(['Ask Conductor', 'Conductor v2.1.3-beta.34', 'Opus 5.5 · Claude Max', 'Claude Code v2.1.341'])
    expect(x.run('ui.render', { component: 'Welcome' }, { props: { isLive: false } })).toEqual({ passed: { props: { isLive: false } } })
  })

  it('the panes draw from the same answer', async () => {
    const x = engine(() => toolAnswer(state))
    await x.run('session.start', undefined, {})
    await flush()
    const machines = treeRows(x.run('ui.render', { component: 'Pane', requestId: 'machines' }, { props: { bodyColumns: 102 } }) as El)
    expect(machines[1]).toMatch(/^● This computer +Ready/)
    const accounts = treeRows(x.run('ui.render', { component: 'Pane', requestId: 'accounts' }, { props: { bodyColumns: 102 } }) as El)
    expect(accounts).toContain('In use 1')
  })

  it('hooks only what the design names: no status line, no hint line, no prompt, no tool call; only its own tool\'s result row', () => {
    const x = engine(() => toolAnswer(state))
    const names = x.added.map((a) => `${a.event}${a.matcher ? ` ${JSON.stringify(a.matcher)}` : ''}`).sort()
    expect(names).toEqual([
      'command.run {"command":"accounts"}',
      'command.run {"command":"machines"}',
      'session.end',
      'session.start',
      'ui.render {"component":"AbovePrompt"}',
      'ui.render {"component":"Pane","requestId":"accounts"}',
      'ui.render {"component":"Pane","requestId":"machines"}',
      'ui.render {"component":"Placeholder"}',
      'ui.render {"component":"Spinner"}',
      'ui.render {"component":"ToolResult","props":{"tool":"mcp__conductor__app_state"}}',
      'ui.render {"component":"Welcome"}',
    ])
  })
})
