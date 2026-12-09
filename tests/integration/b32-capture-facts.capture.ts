// @vitest-environment jsdom
/**
 * The facts of the beta.32 capture run (plan 2.1.3-beta.32, lane L11 step
 * L11.1), read from the recordings in B32_CAPTURE_DIR and printed one line
 * each, `B32 F11 ...`, `B32 F13 ...`, `B32 F14 ...`, `B32 F15 ...`, to the
 * log and to the job's summary, and written to facts.json there. Run under
 * its own config, scripts/ci/b32-capture-facts.vitest.config.ts, by the
 * driver's facts part only (ci.yml's capture steps, after
 * scripts/ci/b32-capture.cjs and, on the remote helper leg,
 * tests/integration/b32-capture-sign-in.capture.ts recorded): the unit
 * config takes *.test.ts only, so no push or pull request run loads it.
 * Skipped unless B32_CAPTURE_DIR is set. It reads, it starts nothing: no
 * process, no network.
 *
 * B32_CAPTURE_EXPECT names what that step recorded (comma separated):
 * `claude` (f15-claude-80/120, f13-claude-120, its logs), `sign-in`
 * (f11-sign-in-*), `openai` (f15-openai-80/120). A part named and not on disk
 * fails the test; a recording that stopped short is reported with its reason
 * and its last screen, never read as a fact.
 *
 *   F11  the sign-in address: marked (OSC 8) or plain, underlined (by the
 *        CLI's SGR 4, or xterm's own underline on a marked link's cells),
 *        one row or several (and whose break: at 120 columns, and on a
 *        terminal too narrow for its one row), what xterm's two link
 *        providers give on its rows in the app's xterm, what a click there
 *        does, the exit code the tab ends with, and which of section 3.8's
 *        candidates holds.
 *   F13  the hook events' fields while a background agent and a workflow
 *        agent run, each told apart (agent id, transcript, session, effort),
 *        the tool events from inside an agent, each agent's effort and model
 *        against the main session's, and the status line's effort over the
 *        same phases (not decided when every agent ran at the main session's).
 *   F14  the tab's rows while they run after the main turn ended: which rows
 *        show an elapsed time, whether they redraw when it changes, its
 *        shapes (and the rates, per second, per minute or slower, no row
 *        reached), the output's gaps, and the Watchdog's reading of them (its
 *        chrome filter, its working rule, its silence over the replay).
 *   F15  where each CLI breaks a long command it prints (prose, a code block,
 *        a `!` line it prints, an unbroken token) at 80 and 120 columns: its
 *        wrap width, right margin and continuation indent, per form and then
 *        as one verdict per CLI.
 */
import { describe, it, expect, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { createRequire } from 'module'
import {
  chunksOf, streamOf, oscLinks, replay, screenTexts, addressRows, locate, wrapFacts, wrapVerdict, markAt,
  timedRows, timeShape, timeRates, secondsOf, gaps, stampedLines, hookRows, statusRows, effortChange, agentReadings,
  sgrUnderlines, type Recording, type WrapFacts,
} from './b32-capture-lib'
import { linkProbe } from './b32-capture-xterm'
import { contentTail, isWorking } from '../../src/main/watchdog/patterns'

// The Watchdog's manager alone (as tests/unit/main/watchdog/ does): its
// silence rule over the recorded output, nothing it could type.
vi.mock('../../src/main/watchdog/session-watchdog', () => {
  class SessionWatchdog {
    feed() {}
    tick() {}
    handleHookEvent() {}
    dispose() {}
    getState() { return { sessionId: 'b32', status: 'monitoring', attempts: 0, overloadAttempts: 0, safeguardAttempts: 0, waitUntil: null, gaveUp: false, lastAction: null, updatedAt: 0 } }
  }
  return { SessionWatchdog }
})
vi.mock('../../src/main/config-manager', () => ({ readConfig: () => ({ watchdog: { enabled: true } }) }))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

const DIR = process.env.B32_CAPTURE_DIR ?? ''
const EXPECT = (process.env.B32_CAPTURE_EXPECT ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const req = createRequire(__filename)
const cap = req('../../scripts/ci/b32-capture.cjs') as { F15: Record<string, string>; MARKERS: Record<string, string> }

const lines: string[] = []
const facts: Record<string, unknown> = {}
const say = (fact: string, text: string) => { const l = `B32 ${fact} ${text}`; lines.push(l); console.log(l) }
const q = (s: string, n = 100) => JSON.stringify(s.length > n ? `${s.slice(0, n)}...` : s)
const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const readRec = (name: string): Recording | null => {
  const f = path.join(DIR, `${name}.json`)
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) as Recording : null
}
/** A file of the step's folder. A `.log` is kept as `.txt` in
 *  tests/fixtures/b32-capture (the repository ignores `*.log`), so a
 *  folder of fixtures is read under that name. */
const readText = (name: string): string | null => {
  for (const n of [name, name.replace(/\.log$/, '.txt')]) {
    const f = path.join(DIR, n)
    if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8')
  }
  return null
}
/** A recording that stopped short: its reason and its last screen's last rows. */
function stopped(fact: string, rec: Recording): void {
  const last = [...rec.events].reverse().find((e) => e.screen)
  say(fact, `${rec.name}: stopped: ${rec.why ?? 'no reason recorded'}`)
  const tail = (last?.screen ?? '').split('\n').filter((l) => l.trim()).slice(-8)
  for (const l of tail) say(fact, `${rec.name}:   | ${l.slice(0, 140)}`)
}
const marksOf = (rec: Recording) => rec.events.filter((e) => e.ev === 'mark' && e.label).map((e) => ({ label: e.label!, at: rec.t0 + e.t }))

function standIn(file: string): Record<string, unknown>[] {
  const text = readText(file)
  if (!text) return []
  return text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) as Record<string, unknown> } catch { return { bad: l.slice(0, 200) } } })
}

describe.skipIf(!DIR)('the beta.32 capture run\'s facts (plan 2.1.3-beta.32, lane L11 step L11.1)', () => {
  it('names only parts it knows, and finds each named part on disk', () => {
    expect(EXPECT.length, 'B32_CAPTURE_EXPECT names what the step recorded').toBeGreaterThan(0)
    for (const p of EXPECT) expect(['claude', 'sign-in', 'openai'], p).toContain(p)
    const missing: string[] = []
    if (EXPECT.includes('claude')) for (const n of ['f15-claude-80.json', 'f15-claude-120.json', 'f13-claude-120.json', 'stand-in-claude.jsonl', 'capture-claude.json']) if (!fs.existsSync(path.join(DIR, n))) missing.push(n)
    if (EXPECT.includes('sign-in')) for (const n of ['f11-sign-in-ctrl-c.json', 'f11-sign-in-escape.json', 'f11-sign-in-narrow.json']) if (!fs.existsSync(path.join(DIR, n))) missing.push(n)
    if (EXPECT.includes('openai')) for (const n of ['f15-openai-80.json', 'f15-openai-120.json', 'stand-in-openai.jsonl']) if (!fs.existsSync(path.join(DIR, n))) missing.push(n)
    for (const n of missing) say('ALL', `${n}: not recorded (the capture did not write it; its own log above says why)`)
    expect(missing).toEqual([])
  })

  it.runIf(EXPECT.includes('sign-in'))('F11: the sign-in address, a click on it, and the tab\'s exit code', async () => {
    const out: Record<string, unknown>[] = []
    for (const name of ['f11-sign-in-ctrl-c', 'f11-sign-in-escape', 'f11-sign-in-narrow']) {
      const rec = readRec(name)
      if (!rec) continue
      const chunks = chunksOf(rec)
      const exit = rec.events.find((e) => e.ev === 'exit')
      const left = rec.events.filter((e) => e.ev === 'keys').map((e) => e.label ?? e.keys).join(', ')
      const asked = rec.events.filter((e) => e.ev === 'rule').map((e) => e.label).join(', ')
      say('F11', `${name}: ${rec.program}; ${rec.cols}x${rec.rows}; questions answered before the address: ${asked || 'none'}`)
      say('F11', `${name}: exit code ${exit ? `${exit.code}${exit.signal ? ` (signal ${exit.signal})` : ''}` : 'none: the tab did not end'} after ${left || 'no key'}${exit ? ` at ${sec(exit.t)}` : ''}`)
      const shown = markAt(rec, 'address-shown')
      if (shown === undefined) { stopped('F11', rec); out.push({ name, exit: exit?.code ?? null, reached: false, why: rec.why }); continue }
      const before = chunks.filter((c) => c.t <= shown)
      const links = oscLinks(streamOf(before)).filter((l) => /^https?:/.test(l.uri))
      const rows = await replay(before, rec.cols, rec.rows)
      const addr = addressRows(rows)
      if (!addr) { say('F11', `${name}: no https:// address in the buffer at the mark`); stopped('F11', { ...rec, why: rec.why ?? 'no address in the buffer' }); continue }
      const underlined = addr.rows.map((r, i) => r.underline.slice(addr.cols[i].start, addr.cols[i].end).filter(Boolean).length)
      // xterm draws the cells of a marked link (OSC 8) underlined itself; an
      // underline the CLI asks for is an SGR 4 in its output.
      const sgr = sgrUnderlines(streamOf(before))
      const later = addr.rows.slice(1)
      const broken = later.length === 0 ? 'one row' : later.every((r) => r.wrapped) ? 'broken by xterm (each next row wrapped: one line of the CLI\'s)' : later.every((r) => !r.wrapped) ? 'broken by the CLI (a line end of its own at each break)' : 'broken by both'
      const cut = (u: string) => u.replace(/\?.*$/, '?...')
      say('F11', `${name}: marked links (OSC 8) in the output: ${links.length}${links.length ? ` (${links.map((l) => `${q(cut(l.uri))} over ${q(l.text, 40)}`).join('; ')})` : ''}`)
      say('F11', `${name}: the address is on ${addr.rows.length} row(s) of ${rec.cols} columns, ${broken} (buffer lines ${addr.rows.map((r) => r.y).join(', ')}); rows xterm wrapped (isWrapped): [${addr.rows.map((r) => r.wrapped).join(', ')}]; columns ${addr.cols.map((c) => `${c.start}-${c.end}`).join(', ')}; length ${addr.joined.length}`)
      say('F11', `${name}: underlined cells per row: [${underlined.join(', ')}]${links.length ? ' (xterm draws a marked link\'s cells underlined itself)' : ''}; SGR underlines the CLI wrote before the mark: ${sgr}`)
      if (links.length) say('F11', `${name}: the marked link's target ${links.some((l) => l.uri === addr.joined) ? 'equals' : 'differs from'} the address read across its rows`)
      const scan = addr.rows.map((r) => r.y)
      const targets = addr.rows.flatMap((r, i) => [{ row: r.y, col: addr.cols[i].start + 1 }, { row: r.y, col: Math.max(addr.cols[i].start, addr.cols[i].end - 2) }])
      const probe = await linkProbe(before, rec.cols, rec.rows, scan, targets)
      say('F11', `${name}: link providers in the app's xterm: ${probe.providers}; links on the address rows: ${probe.links.length ? probe.links.map((l) => `${l.by === 'marked' ? 'xterm (marked)' : 'app finder'} ${l.row}:${l.startCol}-${l.endRow}:${l.endCol} ${l.text === addr.joined ? 'the whole address' : `a piece, ${l.text.length} chars ${q(cut(l.text), 60)}`}`).join('; ') : 'none'}`)
      for (const c of probe.clicks) say('F11', `${name}: click at ${c.row}:${c.col} (${c.via === 'mouse' ? 'by the mouse' : 'by the link\'s own activate'}): ${c.outcome === 'confirm' ? `xterm's confirm question ${q(cut(c.question ?? ''), 90)}` : c.outcome === 'app-open' ? `the app's open, ${c.uri === addr.joined ? 'the whole address' : `a piece ${q(cut(c.uri ?? ''), 60)}`}` : 'nothing'}`)
      const confirm = probe.clicks.some((c) => c.outcome === 'confirm')
      const whole = probe.clicks.some((c) => c.outcome === 'app-open' && c.uri === addr.joined)
      const piece = probe.clicks.some((c) => c.outcome === 'nothing' || (c.outcome === 'app-open' && c.uri !== addr.joined))
      const candidate = confirm ? 1 : piece && !whole ? 2 : whole ? 3 : null
      const reading = candidate === 1
        ? 'candidate 1: the CLI marks the address itself (OSC 8) and xterm\'s own provider takes the click, raising its confirm question (no linkHandler set), not the app\'s open'
        : candidate === 2
          ? 'candidate 2: plain text the CLI broke across rows of its own; the app\'s finder gives a piece of it or nothing'
          : candidate === 3
            ? 'not 1 or 2: in the renderer the app\'s finder opens the whole address, so a dead click lies past the renderer (candidate 3, the open in main, is not measured here)'
            : 'none of the three: the clicks did nothing on an address that is not split (see the lines above)'
      say('F11', `${name}: ${reading}`)
      out.push({ name, cols: rec.cols, exit: exit?.code ?? null, signal: exit?.signal ?? null, osc8: links.length, rows: addr.rows.length, broken, xtermWrapped: addr.rows.map((r) => r.wrapped), underlined, sgrUnderlines: sgr, links: probe.links.map((l) => ({ ...l, text: l.text === addr.joined ? '<the whole address>' : `<${l.text.length} chars>` })), clicks: probe.clicks.map((c) => ({ ...c, uri: c.uri ? (c.uri === addr.joined ? '<the whole address>' : `<${c.uri.length} chars>`) : undefined, question: c.question ? '<asked>' : undefined })), candidate })
    }
    const read = out.filter((o) => o.rows !== undefined)
    if (read.length) say('F11', `the address over the tabs: ${read.map((o) => `${o.name} at ${o.cols} columns ${o.rows} row(s), ${o.broken}, candidate ${o.candidate ?? 'none'}`).join('; ')}`)
    facts.F11 = out
    expect(out.length).toBeGreaterThan(0)
  }, 120_000)

  it.runIf(EXPECT.includes('claude'))('F13: the hook events and the status line while a background agent and a workflow agent run', () => {
    const rec = readRec('f13-claude-120')!
    const ev = standIn('stand-in-claude.jsonl')
    const summary = JSON.parse(readText('capture-claude.json') ?? '{}') as { version?: string }
    say('F13', `Claude Code ${summary.version ?? '?'}; ${rec.reached ? 'every step reached' : `stopped: ${rec.why}`}; marks ${marksOf(rec).map((m) => `${m.label}@${sec(m.at - rec.t0)}`).join(' ')}`)
    if (!rec.reached) stopped('F13', rec)
    const first = ev.find((e) => e.event === 'request' && e.kind === 'main' && e.step === 0)
    const tools = (first?.toolNames as string[] | undefined) ?? []
    say('F13', `the main turn's first request offered ${tools.length} tools; Agent ${tools.includes('Agent') ? 'yes' : 'no'}, Task ${tools.includes('Task') ? 'yes' : 'no'}, Workflow ${tools.includes('Workflow') ? 'yes' : 'no'}`)
    for (const s of ev.filter((e) => e.event === 'tool-schema')) {
      const values = Object.entries((s.values ?? {}) as Record<string, unknown>).map(([k, v]) => `; ${k} takes ${Array.isArray(v) ? v.join(', ') : String(v)}`).join('')
      say('F13', `tool ${s.name}: properties ${(s.properties as string[]).join(', ')}; required ${(s.required as string[]).join(', ') || 'none'}; names the run's agent: ${s.namesAgent}${values}`)
    }
    const kinds = ['main', 'sub', 'workflow', 'wfAgent'] as const
    for (const k of kinds) {
      const r = ev.filter((e) => e.event === 'request' && e.kind === k)
      say('F13', `requests for ${k}: ${r.length}${r.length ? `; models ${[...new Set(r.map((e) => e.model))].join(', ')}; efforts asked of the model ${[...new Set(r.map((e) => e.effort ?? 'none'))].join(', ')}; replies ${r.map((e) => e.reply).join(', ')}` : ''}`)
    }
    for (const e of ev.filter((x) => x.event === 'request' && x.asked)) {
      const a = e.asked as { effort?: string | null; model?: string | null }
      say('F13', `the stand-in's ${e.reply} for ${e.kind} (request ${e.id}) asked for effort ${a.effort ?? 'none'} and model ${a.model ?? 'none'}`)
    }
    for (const e of ev.filter((x) => x.event === 'request' && x.toolError)) say('F13', `request ${e.id} (${e.kind}) carried a tool error, the CLI's refusal of the stand-in's call: ${q(String(e.toolError), 200)}`)
    const sub = ev.some((e) => e.event === 'request' && e.kind === 'sub')
    const wf = ev.some((e) => e.event === 'request' && e.kind === 'wfAgent')
    if (!sub) say('F13', `the stand-in could not start a background agent; its line: ${JSON.stringify(ev.find((e) => e.event === 'reply-done' && e.kind === 'main') ?? first ?? null)}`)
    if (!wf) say('F13', `the stand-in could not run a workflow; its line: ${JSON.stringify(ev.find((e) => e.event === 'reply-done' && e.kind === 'workflow') ?? ev.find((e) => e.event === 'request' && e.kind === 'workflow') ?? null)}`)
    const marks = marksOf(rec)
    const hooksText = readText('f13-hooks.log') ?? ''
    const hooks = hookRows(stampedLines(hooksText), marks)
    say('F13', `hook lines ${stampedLines(hooksText).length}; the main session's transcript ${hooks.main.transcript ? 'named' : 'not named'}`)
    for (const [event, fields] of Object.entries(hooks.fields)) say('F13', `fields of ${event}: ${fields.join(', ')}`)
    const shown = hooks.rows.filter((r) => r.agentId || r.phase !== 'ready' || /Subagent/.test(r.event))
    for (const r of shown) say('F13', `hook ${r.event}${r.tool ? ` ${r.tool}` : ''} in ${r.phase} x${r.count}: agent id ${r.agentId ? 'yes' : 'no'}${r.agentType ? ` (type ${r.agentType})` : ''}; transcript ${r.transcript}; session ${r.session}; effort ${r.effort ?? 'none'}`)
    // The agents' own tool call (the stand-in's probeCall): the main turn never calls these.
    const agents = agentReadings(hooks.rows, ['Read', 'Bash'])
    say('F13', `effort on the hook events: main session ${agents.main.join(', ') || 'none'}; ${agents.agents.map((a) => `agent ${a.agent} ${a.efforts.join(', ') || 'none'} (${a.events} events)`).join('; ') || 'no agent\'s event'}`)
    const inAgents = agents.agents.filter((a) => a.toolEvents > 0)
    say('F13', `tool events from inside an agent: ${inAgents.length ? inAgents.map((a) => `agent ${a.agent} ${a.toolEvents} (${a.tools.join(', ')}; with an agent id ${a.withAgentId}, another transcript ${a.otherTranscript}, another session ${a.otherSession})`).join('; ') : 'none recorded (no agent made a tool call: see the stand-in\'s replies above)'}`)
    const status = statusRows(stampedLines(readText('f13-status.log') ?? ''), marks, hooks.main)
    say('F13', `status line fields: ${status.fields.join(', ') || 'no status line input recorded'}`)
    for (const r of status.rows) say('F13', `status line in ${r.phase} x${r.count}: effort ${r.effort ?? 'none'}; model ${r.model ?? 'none'}; session ${r.session}; transcript ${r.transcript}`)
    const effort = effortChange(status.rows, agents.agents.flatMap((a) => a.efforts))
    const verdict = effort.verdict === 'not measured'
      ? 'not measured'
      : effort.verdict === 'not decided'
        ? `not decided: ${effort.agents.length ? `every agent ran at the main session's effort (${effort.agents.join(', ')})` : 'no agent\'s effort was recorded'}`
        : effort.verdict === 'changed'
          ? `it changed while an agent ran at ${effort.agents.join(', ')}`
          : `it did not change while an agent ran at ${effort.agents.join(', ')}`
    say('F13', `the status line's effort while they ran: ${effort.during.join(', ') || 'no status line input in those phases'}; before the first turn (start and ready): ${effort.before.join(', ') || 'no status line input'}; ${verdict}`)
    facts.F13 = { version: summary.version ?? null, reached: rec.reached, tools: tools.filter((t) => ['Agent', 'Task', 'Workflow'].includes(t)), backgroundAgent: sub, workflowAgent: wf, fields: hooks.fields, hooks: shown, agents, status, effort }
    expect(rec.format).toBe('b32-capture/1')
  })

  it.runIf(EXPECT.includes('claude'))('F14: the tab\'s rows while they run after the main turn ended, and the Watchdog\'s reading of them', async () => {
    const rec = readRec('f13-claude-120')!
    const chunks = chunksOf(rec)
    const windows = [
      { name: 'background agent', from: markAt(rec, 'main-turn-ended'), to: markAt(rec, 'agent-done') },
      { name: 'workflow', from: markAt(rec, 'workflow-main-ended'), to: markAt(rec, 'workflow-done') },
    ]
    const timed = windows.map(() => timedRows())
    const workingAtEnd: (boolean | null)[] = windows.map(() => null)
    await replay(chunks, rec.cols, rec.rows, {
      each: (t, term) => {
        windows.forEach((w, i) => {
          if (w.from === undefined || w.to === undefined || t < w.from || t > w.to) return
          const rows = screenTexts(term)
          timed[i].add(t, rows)
          workingAtEnd[i] = isWorking(rows.join('\n'))
        })
      },
    })
    // The Watchdog's reading of a row: dropped by its chrome filter (trailing
    // furniture: patterns.ts CHROME_LINE, through contentTail), and its working rule.
    const toWatchdog = (text: string) => `${contentTail([text], 1).length === 0 ? 'chrome (dropped from its reading)' : 'content (kept)'}, ${isWorking(text) ? 'working' : 'not working'}`
    const out: Record<string, unknown>[] = []
    windows.forEach((w, i) => {
      if (w.from === undefined || w.to === undefined) { say('F14', `${w.name}: its window was not reached (marks missing)`); return }
      const g = gaps(chunks, w.from, w.to)
      const rows = timed[i].rows()
      say('F14', `${w.name}: ${sec(w.to - w.from)} after the main turn ended: ${g.count} output chunks, longest time with none ${sec(g.maxGapMs)}; rows showing a time: ${rows.length}; the Watchdog's working rule on the screen at its end: ${workingAtEnd[i] === null ? 'no sample' : workingAtEnd[i] ? 'working' : 'not working'}`)
      for (const r of rows) {
        const steps = r.changes.slice(1).map((c, k) => c.t - r.changes[k].t)
        const every = steps.length ? steps.sort((a, b) => a - b)[Math.floor(steps.length / 2)] : null
        const shapes = [...new Set(r.changes.flatMap((c) => c.times.map(timeShape)))]
        say('F14', `${w.name}: row ${q(r.sample, 90)}: ${r.changes.length} distinct time(s) ${r.changes[0].times.join(' ')} .. ${r.changes[r.changes.length - 1].times.join(' ')}; ${r.changes.length > 1 ? `redrawn as it changed, median ${sec(every ?? 0)} apart` : 'never redrawn with a new time'}; shapes ${shapes.join(', ')}; to the Watchdog: ${toWatchdog(r.sample)}`)
      }
      out.push({ window: w.name, ms: w.to - w.from, chunks: g.count, maxGapMs: g.maxGapMs, working: workingAtEnd[i], rows: rows.map((r) => ({ key: r.key, changes: r.changes.length, shapes: [...new Set(r.changes.flatMap((c) => c.times.map(timeShape)))], watchdog: toWatchdog(r.sample) })) })
    })
    // The time formats by how often they change; a rate no row reached is
    // not measured (a row past the hour, once a minute, needs a run that long).
    const times = timed.flatMap((t) => t.rows().flatMap((r) => r.changes.flatMap((c) => c.times)))
    const rates = timeRates(times.map(timeShape))
    const longest = Math.max(0, ...times.map((t) => secondsOf(t) ?? 0))
    const hms = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`)
    say('F14', `time formats reached: ${Object.entries(rates.reached).map(([r, s]) => `${r} (${s.join(', ')})`).join('; ') || 'none'}; not reached, so not measured: ${rates.notReached.join(', ') || 'none'}; the longest time a row showed ${hms(longest)}${longest < 3600 ? ', under the hour: no row reached the per-minute format past the hour (2h17m), and how often it redraws there is inferred, not seen' : ''}`)
    const timeFormats = { reached: rates.reached, notReached: rates.notReached, longestSeconds: longest }
    // The Watchdog's silence over the whole recording, on a clock of its own.
    const { WatchdogManager } = await import('../../src/main/watchdog/watchdog-manager')
    let clock = 0
    let id = 0
    const timers: { at: number; cb: () => void; id: number }[] = []
    const flips: { t: number; silent: boolean; monitors: boolean }[] = []
    let m: InstanceType<typeof WatchdogManager> | null = null
    const advance = (to: number) => {
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const next = timers[0]
        if (!next || next.at > to) break
        timers.shift()
        clock = next.at
        next.cb()
      }
      clock = Math.max(clock, to)
    }
    m = new WatchdogManager({
      getWindow: () => ({ isDestroyed: () => false, webContents: { send: () => {} } }) as never,
      isSessionAlive: () => true,
      send: () => {},
      getStalls: () => 0,
      now: () => clock,
      setTimer: (cb, ms) => { id += 1; timers.push({ at: clock + ms, cb, id }); return id as never },
      clearTimer: (h) => { const k = timers.findIndex((x) => x.id === (h as unknown as number)); if (k >= 0) timers.splice(k, 1) },
      onHealthChange: () => { const s = m?.getMonitorSnapshot().sessions[0]; if (s) flips.push({ t: clock, silent: s.silent, monitors: !!s.hasMonitors }) },
    })
    m.startWatchdog('b32', { cols: rec.cols, rows: rec.rows } as never)
    for (const c of chunks) { advance(c.t); m.feedData('b32', c.text) }
    const end = markAt(rec, 'end') ?? chunks[chunks.length - 1]?.t ?? 0
    advance(end)
    const snap = m.getMonitorSnapshot().sessions[0]
    m.stopWatchdog('b32')
    const at = (t: number) => { const ms = marksOf(rec).filter((k) => k.at - rec.t0 <= t).pop(); return ms ? `${ms.label}+${sec(t - (ms.at - rec.t0))}` : sec(t) }
    say('F14', `the Watchdog's silence (window 120 s, the default) over the replay: ${flips.length ? flips.map((f) => `${f.silent ? 'silent' : 'awake'} at ${at(f.t)}${f.silent && f.monitors ? ' (monitors)' : ''}`).join('; ') : 'never silent'}; at the end idle ${sec(snap?.idleMs ?? 0)}`)
    facts.F14 = { windows: out, timeFormats, silence: flips }
    expect(chunks.length).toBeGreaterThan(0)
  }, 300_000)

  it.runIf(EXPECT.includes('claude') || EXPECT.includes('openai'))('F15: where each CLI breaks a long command, at 80 and 120 columns', async () => {
    const out: Record<string, unknown>[] = []
    const verdicts: Record<string, unknown>[] = []
    const range = (lo: number | null, hi: number | null) => (lo === null && hi === null ? 'unknown' : lo === hi ? String(lo) : `${lo ?? '?'}..${hi ?? '?'}`)
    for (const who of ['claude', 'openai'].filter((w) => EXPECT.includes(w))) {
      const perWidth: { cols: number; v: ReturnType<typeof wrapVerdict> }[] = []
      for (const cols of [80, 120]) {
        const rec = readRec(`f15-${who}-${cols}`)
        if (!rec) continue
        const until = markAt(rec, 'reply-drawn')
        if (until === undefined) { stopped('F15', rec); continue }
        const rows = await replay(chunksOf(rec), rec.cols, rec.rows, { until })
        const forms: { key: string; facts: WrapFacts }[] = []
        for (const key of ['prose', 'block', 'bang', 'token']) {
          const command = cap.F15[key]
          const placed = locate(rows, command)
          if (!placed) {
            const near = rows.filter((r) => r.text.includes(command.slice(0, 12))).map((r) => q(r.text, 60))
            say('F15', `${rec.name} ${key}: not found whole on the screen${near.length ? `; its start is on ${near.join(', ')}` : ''}`)
            out.push({ name: rec.name, key, found: false })
            continue
          }
          const f = wrapFacts(placed, command, cols)
          forms.push({ key, facts: f })
          say('F15', `${rec.name} ${key}: ${f.rows} row(s); starts ${placed.map((p) => p.start).join(', ')}; ends ${f.ends.join(', ')}; xterm-wrapped [${f.xtermWrapped.join(', ')}]; breaks inside a word ${f.breaksInWord}, after a mark ${f.breaksAfterMark}; wrap width ${range(f.widthLow, f.widthHigh)}; right margin ${range(f.marginLow, f.marginHigh)}; continuation indent ${f.contIndent ?? (f.rows > 1 ? `uneven (${f.contStarts.join(', ')})` : 'none')}; before it on its rows ${placed.map((p) => JSON.stringify(p.prefix)).join(', ')}`)
          out.push({ name: rec.name, key, found: true, ...f, prefixes: placed.map((p) => p.prefix) })
        }
        const block = locate(rows, cap.F15.block)
        const two = rows.find((r) => r.text.includes(cap.F15.blockTwo))
        if (block && two) {
          const last = block[block.length - 1]
          say('F15', `${rec.name} block's second line: on buffer line ${two.y} (${two.y === last.y + 1 ? 'the row after the long line\'s last' : `${two.y - last.y} rows after it`}), starting at column ${two.text.indexOf(cap.F15.blockTwo)}, xterm-wrapped ${two.wrapped}`)
        }
        // One answer at this width: the width every form allows.
        const v = wrapVerdict(forms, cols)
        perWidth.push({ cols, v })
        const marks = v.afterMarks.length ? v.afterMarks.map((m) => `${m.key} row ${m.row + 1} ends at column ${m.end} after "${m.mark}"`).join('; ') : 'none'
        say('F15', `${rec.name} verdict: wrap width ${range(v.widthLow, v.widthHigh)}${v.consistent ? '' : ' (no one width fits every form)'}, from ${v.from.join(', ') || 'no form broken over rows'}; right margin ${range(v.marginLow, v.marginHigh)}; continuation indent ${v.indents.join(', ') || 'none'}; breaks after a mark: ${marks}`)
        verdicts.push({ name: rec.name, cols, ...v })
      }
      if (perWidth.length) {
        const indents = [...new Set(perWidth.flatMap((p) => p.v.indents))]
        const marks = perWidth.flatMap((p) => p.v.afterMarks.map((m) => `${m.key} at ${p.cols} columns`))
        say('F15', `${who}: right margin ${perWidth.map((p) => `${range(p.v.marginLow, p.v.marginHigh)} at ${p.cols} columns`).join(', ')}; continuation indent ${indents.join(', ') || 'none'}; breaks after a mark: ${marks.join(', ') || 'none'}`)
      }
    }
    facts.F15 = { forms: out, verdicts }
    expect(out.length).toBeGreaterThan(0)
  }, 300_000)

  it('writes the facts beside the recordings and into the job\'s summary', () => {
    fs.writeFileSync(path.join(DIR, 'facts.json'), `${JSON.stringify({ expect: EXPECT, facts, lines }, null, 2)}\n`)
    const summary = process.env.GITHUB_STEP_SUMMARY
    if (summary) fs.appendFileSync(summary, ['', `### The beta.32 capture run (${EXPECT.join(', ')})`, '', '```', ...lines, '```', ''].join('\n'))
    expect(fs.existsSync(path.join(DIR, 'facts.json'))).toBe(true)
  })
})
