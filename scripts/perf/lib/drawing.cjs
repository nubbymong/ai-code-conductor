// Performance harness (scripts/perf, see README.md, "What draws the window"): why the window draws.
//
// Two readings, both opt-in (run-matrix.cjs --drawing, ci-measure.cjs's `drawing` part):
//
//   - a short Chromium trace of the app window (cdp-sample.cjs traceWindow), turned here into counts
//     and milliseconds a second: frames, style, layout, paint, raster, commits, animations by name, the
//     scripts that forced a layout, and the nodes whose change made each layout;
//   - SWITCHES: one suspect taken away at a time in the RUNNING app, by a style sheet, by hiding what is
//     inside one part of the window (its own box keeps its size, so the terminal keeps its grid), or by
//     the reduced-motion setting. Each is read between two readings of the window as it is, and
//     compareSwitches says whether it moved the figure by more than those two differ.
//
// A node is named by its tag, its classes and its data-ux-id or data-testid only: never by its text, its own id
// or its title, so a summary holds nothing a session printed. A data-ux-id or data-testid is a name the app gave the
// element, and a few end in a label's slug or an id (a command bar chip, a memory row): on the runner those are
// names of the staged data, which is made up.
//
// Pure, but for the functions that run in the page (markParts, unmarkParts, describeNode): those are given
// to the page as text (page-probes.cjs `call`) and use only their arguments. The unit suite runs them in
// jsdom (tests/unit/scripts/perf-drawing.test.ts).
'use strict'

const finite = (v) => typeof v === 'number' && Number.isFinite(v)

/** The attribute a hidden part carries while its switch is on. */
const HIDDEN_ATTR = 'data-perf-hidden'
/**
 * A drawing phase's switch put on, for run-matrix.cjs: `hold` is the call that does it (cdp-sample.cjs holdSwitch, or a
 * stand-in) and `record` the run's record. Returns { hold } when it is on. A build with nothing for the switch to take
 * away is recorded as not applied, and a switch that could not be put on (the page did not answer) as an error of the run
 * and not as that: either way the run goes on with the next switch, and { hold: null } says this one is not read.
 */
async function putSwitchOn(id, hold, record) {
  let held
  try {
    held = await hold(id)
  } catch (e) {
    record.errors = [...(record.errors || []), `switch ${id}: ${e.message}`]
    return { hold: null }
  }
  if (held && held.nodes) return { hold: held }
  record.notApplied = [...(record.notApplied || []), id]
  return { hold: null }
}

/** The style element the switches write into. */
const STYLE_ID = 'ccc-perf-switch'

/** The sidebar: named since 2.1.3, by its classes in the builds before. */
const SIDEBAR = '.side, .titlebar-no-drag.border-r.select-none.flex-col'
const EVERYTHING = '*, *::before, *::after'

/**
 * The suspects, each one thing taken away. `needs` is what the page must hold for the switch to mean
 * anything (a build without it is recorded as not applied, and not read); `css` is the style sheet;
 * `hide` names the parts whose contents are hidden; `reduce` is prefers-reduced-motion: reduce; `whole`
 * names the bars whose inline width is kept to a whole percent, whatever the app sets.
 */
const SWITCHES = Object.freeze([
  { id: 'still-meters', label: "the cards' context meters do not move", needs: '.meter-fill', css: '.meter-fill { transition: none !important; }' },
  { id: 'whole-meters', label: "the cards' context meters move only by a whole percent", needs: '.meter-fill', whole: '.meter-fill' },
  { id: 'no-motion', label: 'no CSS transitions and animations', needs: 'body', css: `${EVERYTHING} { transition: none !important; animation: none !important; }` },
  { id: 'reduced-motion', label: 'prefers-reduced-motion: reduce', needs: 'body', reduce: true },
  { id: 'no-effects', label: 'no shadows, filters, blends and masks', needs: 'body', css: `${EVERYTHING} { box-shadow: none !important; text-shadow: none !important; filter: none !important; backdrop-filter: none !important; mix-blend-mode: normal !important; mask: none !important; -webkit-mask: none !important; }` },
  { id: 'no-terminal', label: 'the terminal hidden', needs: '.xterm', hide: '.xterm' },
  { id: 'no-sidebar', label: 'sidebar hidden', needs: SIDEBAR, hide: SIDEBAR },
  { id: 'no-titlebar', label: 'title bar hidden', needs: '.titlebar-drag', hide: '.titlebar-drag' },
  { id: 'no-tabs', label: 'tab row hidden', needs: '.tab-strip', hide: '.tab-strip' },
  { id: 'no-commandbar', label: 'command bar and status strip hidden', needs: '[data-testid="command-bar"]', hide: '[data-testid="command-bar"], [data-strip]' },
].map((s) => Object.freeze(s)))

const switchOf = (id) => {
  const s = SWITCHES.find((x) => x.id === id)
  if (!s) throw new Error(`unknown switch ${id}: one of ${SWITCHES.map((x) => x.id).join(', ')}`)
  return s
}

/** The style sheet a switch needs on the page ('' for the reduced-motion one, which needs none). */
function cssOf(s) {
  if (s.css) return s.css
  return s.hide ? `[${HIDDEN_ATTR}] > * { display: none !important; }` : ''
}

/**
 * IN THE PAGE: puts a switch on. The parts `hide` names keep the size they have now (width, height and
 * no flexing, set inline, the old inline style kept on the element for unmarkParts), and their contents
 * are hidden by the style sheet. Returns how many nodes `needs` found: 0 means the switch was not put on.
 */
function markParts(doc, needs, hide, css, styleId, attr, whole) {
  const found = doc.querySelectorAll(needs).length
  if (!found) return { nodes: 0 }
  // The app sets el.style.width: a property of its own on that one object rounds what it is given.
  for (const el of whole ? doc.querySelectorAll(whole) : []) {
    const put = (v) => el.style.setProperty('width', /%$/.test(v) ? Math.round(parseFloat(v)) + '%' : v)
    put(el.style.getPropertyValue('width'))
    Object.defineProperty(el.style, 'width', { configurable: true, enumerable: true, get() { return el.style.getPropertyValue('width') }, set: put })
    el.setAttribute(attr + '-whole', '')
  }
  let hidden = 0
  for (const el of hide ? doc.querySelectorAll(hide) : []) {
    const r = el.getBoundingClientRect()
    el.setAttribute(attr, el.getAttribute('style') || '')
    if (r.width > 0 && r.height > 0) {
      el.style.setProperty('flex', 'none')
      el.style.setProperty('box-sizing', 'border-box')
      el.style.setProperty('width', r.width + 'px')
      el.style.setProperty('height', r.height + 'px')
    }
    hidden++
  }
  if (css) {
    const style = doc.createElement('style')
    style.id = styleId
    style.textContent = css
    doc.head.appendChild(style)
  }
  return { nodes: found, hidden }
}

/** IN THE PAGE: takes whatever switch is on off again, every inline style as it was, and every sheet a switch wrote (a switch
 *  that failed after its sheet went in leaves one behind, and the next switch writes a second with the same id). */
function unmarkParts(doc, styleId, attr) {
  for (const style of doc.querySelectorAll('style[id="' + styleId + '"]')) style.remove()
  let restored = 0
  for (const el of doc.querySelectorAll('[' + attr + '-whole]')) {
    delete el.style.width
    el.removeAttribute(attr + '-whole')
  }
  for (const el of doc.querySelectorAll('[' + attr + ']')) {
    const was = el.getAttribute(attr)
    // Set first even when there was none: Chromium keeps an empty style attribute when one that was only ever
    // changed through el.style is removed.
    el.setAttribute('style', was)
    if (!was) el.removeAttribute('style')
    el.removeAttribute(attr)
    restored++
  }
  return { restored }
}

/**
 * IN THE PAGE, on a node (`this`): its name without any text: tag, classes, the data-ux-id or
 * data-testid it or its nearest parent carries, and the part of the window it is in.
 */
function describeNode() {
  const el = this.nodeType === 1 ? this : this.parentElement
  if (!el || !el.isConnected) return null
  const named = el.closest('[data-ux-id], [data-testid]')
  const parts = [['terminal', '.xterm'], ['sidebar', '.side, .session-card'], ['title bar', '.titlebar-drag'], ['tab row', '.tab-strip'], ['status strip', '[data-strip]'], ['command bar', '[data-testid="command-bar"]']]
  const part = parts.find((p) => el.closest(p[1]))
  return {
    tag: el.tagName.toLowerCase(), classes: [...el.classList].slice(0, 4),
    ux: named ? named.getAttribute('data-ux-id') || named.getAttribute('data-testid') : null,
    part: part ? part[0] : 'elsewhere',
  }
}

/** A trace's node name without what could be text: the tag (or #text) and its classes. Chromium
 *  writes `SPAN id='x' class='a b'`; an id is dropped, since a session's own id can be one. */
function nodeLabel(name) {
  const s = String(name || '')
  if (s.startsWith('#')) return s.split(/\s/)[0].replace(/[^#a-z-]/gi, '')
  const tag = (/^[A-Za-z][\w-]*/.exec(s) || ['?'])[0].toLowerCase()
  const cls = /class='([^']*)'/.exec(s)
  const classes = cls ? cls[1].split(/\s+/).filter((c) => /^[\w:.[\]()%/#-]+$/.test(c)).slice(0, 3) : []
  return [tag, ...classes].join('.')
}

/** The trace's event names for each kind of work the window's main thread does. */
const MAIN_KINDS = Object.freeze({
  style: ['UpdateLayoutTree', 'RecalculateStyles'], layout: ['Layout'], prePaint: ['PrePaint', 'UpdateLayerTree'], paint: ['Paint'],
  layerize: ['Layerize', 'CompositeLayers'], commit: ['Commit'], animationFrame: ['FireAnimationFrame'], script: ['FunctionCall', 'EvaluateScript', 'RunMicrotasks'], garbage: ['MinorGC', 'MajorGC', 'V8.GC_HEAP_EMBEDDER_TRACING_EPILOGUE'],
})
/** A layout inside one of these was asked for by a script, not by the frame. */
const SCRIPT_EVENTS = new Set(['FunctionCall', 'FireAnimationFrame', 'TimerFire', 'EventDispatch', 'RunMicrotasks', 'EvaluateScript', 'v8.callFunction'])

/** A thread's name as a table groups it ("ThreadPoolForegroundWorker", its number dropped). */
const threadName = (s) => String(s || '?').replace(/[/ ]?\d+$/, '')

/** Milliseconds covered by any of the [from, to] spans (µs), overlaps counted once. */
function covered(spans) {
  let end = -Infinity
  let sum = 0
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (b <= end) continue
    sum += b - Math.max(a, end)
    end = b
  }
  return sum / 1000
}

/**
 * A trace of the window in counts and milliseconds a second.
 * @param events Chromium's JSON trace events (ts and dur in microseconds)
 * @param pid    the app window's renderer process
 * @param seconds how long the trace ran
 * @param nodes  node id -> describeNode's answer, for the ids nodeIdsOf named (optional)
 * @param named  whether naming ran (cdp-sample.cjs traceWindow): a node it did not find is then one the terminal replaced.
 *               Without it, naming is taken to have run when it found a node.
 */
function summariseTrace(events, { pid, seconds, nodes = {}, named: namingRan }) {
  if (!(seconds > 0)) throw new Error('a trace needs its length in seconds')
  const list = (events || []).filter((e) => e && typeof e === 'object')
  const threads = new Map()
  const processes = new Map()
  for (const e of list) {
    if (e.ph !== 'M') continue
    if (e.name === 'thread_name') threads.set(`${e.pid}:${e.tid}`, threadName(e.args && e.args.name))
    else if (e.name === 'process_name') processes.set(e.pid, String((e.args && e.args.name) || '?'))
  }
  const mine = list.filter((e) => e.pid === pid && e.ph !== 'M')
  if (!mine.length) throw new Error(`the trace has no event of the window's process ${pid}`)
  const main = mine.filter((e) => threads.get(`${e.pid}:${e.tid}`) === 'CrRendererMain')
  const round = (v) => Math.round(v * 100) / 100
  const rate = (evs) => ({ perSec: round(evs.length / seconds), msPerSec: round(evs.reduce((s, e) => s + (e.dur || 0), 0) / 1000 / seconds) })
  const named = (evs, names) => evs.filter((e) => names.includes(e.name) && e.ph === 'X')

  // Frames drawn are the window's DrawFrame events, and frames made the commits of its main thread: lib/probes.cjs countFrames
  // (the focus windows' counter) counts the same two, but a commit of any thread of the window. They agree on a trace where only
  // the main thread commits (tests/unit/scripts/perf-drawing.test.ts), and this one is the guard's.
  const kinds = {
    frames: { perSec: round(mine.filter((e) => e.name === 'DrawFrame').length / seconds) },
    mainFrames: { perSec: round(mine.filter((e) => e.name === 'BeginMainThreadFrame').length / seconds) },
  }
  for (const [kind, names] of Object.entries(MAIN_KINDS)) kinds[kind] = rate(named(main, names))
  kinds.raster = rate(named(mine, ['RasterTask']))

  // The layouts a script forced: inside a script's own event on the main thread, named by the top of the stack.
  const scripts = main.filter((e) => e.ph === 'X' && SCRIPT_EVENTS.has(e.name)).map((e) => [e.ts, e.ts + (e.dur || 0)])
  const layouts = named(main, ['Layout']).sort((a, b) => a.ts - b.ts)
  const forced = layouts.filter((l) => scripts.some(([a, b]) => l.ts >= a && l.ts <= b))
  const byScript = new Map()
  for (const l of forced) {
    const top = ((l.args && l.args.beginData && l.args.beginData.stackTrace) || [])[0]
    const key = top ? top.functionName || '(anonymous)' : '(no stack)'
    byScript.set(key, [...(byScript.get(key) || []), l])
  }

  // The processor time of every thread of the window and of the GPU process: its top-level tasks.
  const byThread = new Map()
  for (const e of list) {
    if (e.ph !== 'X' || e.name !== 'RunTask') continue
    const gpu = /gpu/i.test(processes.get(e.pid) || '')
    if (e.pid !== pid && !gpu) continue
    const key = `${gpu ? 'gpu' : 'window'}: ${threads.get(`${e.pid}:${e.tid}`) || '?'}`
    byThread.set(key, (byThread.get(key) || 0) + (finite(e.tdur) ? e.tdur : e.dur || 0))
  }

  return {
    seconds, kinds,
    forcedLayouts: { ...rate(forced), by: [...byScript].map(([script, evs]) => ({ script, ...rate(evs) })).sort((a, b) => b.perSec - a.perSec).slice(0, 12) },
    threads: [...byThread].map(([thread, us]) => ({ thread, msPerSec: round(us / 1000 / seconds) })).filter((t) => t.msPerSec >= 0.1).sort((a, b) => b.msPerSec - a.msPerSec),
    animations: animationsOf(main, seconds, nodes, list.filter((e) => e.ph !== 'M' && finite(e.ts)).reduce((m, e) => Math.min(m, e.ts), Infinity)),
    causes: causesOf(main, layouts, seconds, nodes, namingRan === undefined ? Object.keys(nodes || {}).length > 0 : !!namingRan),
  }
}

/** A node as a table names it: describeNode's answer when there is one, else the trace's own name. */
function nameNode(id, traceName, nodes) {
  const d = nodes && nodes[id]
  if (!d) return { node: nodeLabel(traceName), part: null }
  // A named element by its first class only: the others say its state (a colour), and one element is one row.
  return { node: [d.tag, ...(d.classes || []).slice(0, d.ux ? 1 : 3)].join('.') + (d.ux ? ` [${d.ux}]` : ''), part: d.part }
}

/** The animations and transitions that ran: for each name and node how many began a second and the
 *  share of the trace at least one ran; `anyShare` is the same for all of them together. One still running at the end of the
 *  trace is counted to its last event, and one that was already running when it began (an end with no begin in it) from `first`,
 *  the trace's first event, so neither end of the trace reads low by a transition. That one is counted in `anyShare` only: nothing
 *  began in the trace, so it gives no group a start, and its end names nothing, so it is no row of its own. */
function animationsOf(main, seconds, nodes, first) {
  const open = new Map()
  const seen = new Set()
  const runs = []
  const before = []
  const last = main.reduce((m, e) => Math.max(m, e.ts || 0), 0)
  for (const e of main.filter((x) => x.name === 'Animation').sort((a, b) => a.ts - b.ts)) {
    const key = JSON.stringify(e.id2 || e.id || null)
    if (e.ph === 'b') { open.set(key, e); seen.add(key) }
    else if (e.ph === 'e' && open.has(key)) { runs.push([open.get(key), e.ts]); open.delete(key) }
    // An end with no begin, of an animation not seen in this trace: it began before the trace did.
    else if (e.ph === 'e' && !seen.has(key) && finite(first)) { before.push([first, e.ts]); seen.add(key) }
  }
  for (const b of open.values()) runs.push([b, last])
  const groups = new Map()
  for (const [b, end] of runs) {
    const d = (b.args && b.args.data) || {}
    const n = nameNode(d.nodeId, d.nodeName, nodes)
    const name = d.displayName || d.name || '?'
    const key = `${name} on ${n.node}`
    if (!groups.has(key)) groups.set(key, { name, node: n.node, part: n.part, spans: [] })
    groups.get(key).spans.push([b.ts, end])
  }
  const share = (spans) => Math.min(1, Math.round((covered(spans) / 1000 / seconds) * 100) / 100)
  return {
    anyShare: share([...runs.map(([b, end]) => [b.ts, end]), ...before]),
    by: [...groups.values()].map((g) => ({ name: g.name, node: g.node, part: g.part, startsPerSec: Math.round((g.spans.length / seconds) * 100) / 100, share: share(g.spans) })).sort((a, b) => b.share - a.share || b.startsPerSec - a.startsPerSec).slice(0, 20),
  }
}

/**
 * What made each layout (a trace with invalidation tracking only; null without): every node and reason
 * that asked for a layout since the one before it. `perSec` is the layouts a cause had a part in,
 * `alonePerSec` the ones it was the only cause of, which are the ones that go when it goes.
 */
function causesOf(main, layouts, seconds, nodes, named) {
  const asks = main.filter((e) => e.name === 'LayoutInvalidationTracking').sort((a, b) => a.ts - b.ts)
  if (!asks.length) return null
  const tally = new Map()
  let i = 0
  for (const l of layouts) {
    const keys = new Map()
    for (; i < asks.length && asks[i].ts <= l.ts; i++) {
      const d = (asks[i].args && asks[i].args.data) || {}
      const n = nameNode(d.nodeId, d.nodeName, nodes)
      // A terminal replaces its rows on every draw, so its nodes are one cause however many there are, and the ones
      // it has replaced since are no longer in the page to be named.
      if (n.part === 'terminal' || /(^|\.)xterm/.test(n.node) || (named && !nodes[d.nodeId])) keys.set('the terminal (or a node since replaced)', 'terminal')
      else keys.set(`${n.node}: ${d.reason || '?'}`, n.part)
    }
    for (const [k, part] of keys) {
      const t = tally.get(k) || { cause: k, part, layouts: 0, alone: 0 }
      t.layouts++
      if (keys.size === 1) t.alone++
      tally.set(k, t)
    }
  }
  return [...tally.values()].map((t) => ({ cause: t.cause, part: t.part, perSec: Math.round((t.layouts / seconds) * 100) / 100, alonePerSec: Math.round((t.alone / seconds) * 100) / 100 })).sort((a, b) => b.perSec - a.perSec).slice(0, 25)
}

/** The node ids a trace's animations and layout causes name, the commonest first (at most `max`). */
function nodeIdsOf(events, pid, max = 400) {
  const n = new Map()
  for (const e of events || []) {
    if (!e || e.pid !== pid || (e.name !== 'LayoutInvalidationTracking' && e.name !== 'Animation')) continue
    const id = e.args && e.args.data && e.args.data.nodeId
    if (Number.isInteger(id)) n.set(id, (n.get(id) || 0) + 1)
  }
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, max).map(([id]) => id)
}

/** The figures a switch is judged by, and what each is called. A frame MADE is one the main thread styled, laid out,
 *  painted and committed; a frame DRAWN is one whose picture differed, so the compositor drew it. A change too small to
 *  move a pixel makes frames and draws none: both are counted. */
const FIGURES = Object.freeze([
  ['draw', 'window and GPU process, % of a core'], ['renderer', 'window'], ['gpu', 'GPU process'], ['main', 'main'], ['app', 'the app'],
  ['layouts', 'layouts/s'], ['styles', 'style/s'], ['commits', 'frames made/s'], ['frames', 'frames drawn/s'],
  ['arrivals', 'output messages/s, a tab'], ['gap1', 'of them within 1 ms of the one before'], ['gap4', 'within 4 ms of the one before'], ['gap17', 'within 17 ms of the one before'],
  ['hostMb', 'console host, private MB a tab'], ['hostCpu', 'console hosts, % of a core'],
])

/**
 * The switches' table for one count of tabs. `readings` are the windows in the order they were read:
 * { switch: null | id, figures: one value for each of FIGURES }. Each switch is set against the mean of
 * the as-is reading before and the one after it; `spread` is how far apart those two are. The verdict is
 * on `draw`, the window and the GPU process together (the vision browser and the terminals are not what a
 * switch takes away): `proved` when the switch took more away than the spread (and more than one point),
 * `added` when it put more on, else `ruled out` (nothing seen above the spread).
 */
function compareSwitches(readings) {
  const rows = []
  for (let i = 0; i < readings.length; i++) {
    const r = readings[i]
    if (!r.switch) continue
    const before = readings.slice(0, i).reverse().find((x) => !x.switch)
    const after = readings.slice(i + 1).find((x) => !x.switch)
    const row = { switch: r.switch, label: switchOf(r.switch).label, figures: {}, verdict: 'not read' }
    for (const [key] of FIGURES) {
      const b = before && before.figures[key]
      const a = after && after.figures[key]
      const v = r.figures[key]
      if (![b, a, v].every(finite)) { row.figures[key] = null; continue }
      row.figures[key] = { asIs: (a + b) / 2, off: v, taken: (a + b) / 2 - v, spread: Math.abs(a - b) }
    }
    const draw = row.figures.draw
    if (draw) {
      const floor = Math.max(draw.spread, 1)
      row.verdict = draw.taken > floor ? 'proved' : draw.taken < -floor ? 'added' : 'ruled out'
    }
    rows.push(row)
  }
  const asIs = readings.filter((r) => !r.switch)
  const of = (key) => asIs.map((r) => r.figures[key]).filter(finite)
  const all = {}
  for (const [key] of FIGURES) { const v = of(key); all[key] = v.length ? { mean: v.reduce((s, x) => s + x, 0) / v.length, min: Math.min(...v), max: Math.max(...v), n: v.length } : null }
  return { rows, asIs: all }
}

const num = (v, digits = 1) => (finite(v) ? v.toFixed(digits) : 'not read')
const WORD = Object.freeze({ proved: 'yes', added: 'no: it costs more without', 'ruled out': 'no more than the spread', 'not read': 'not read' })

/**
 * The drawing tables as markdown lines. `runs`: one entry for each build and count of tabs,
 * { build, n, as, readings (compareSwitches' input), notApplied, trace, causes, layers, errors }.
 * First the window as it is, every build side by side at the same count of tabs (the count a later beta is
 * compared by), then each run's switches and what its trace saw.
 */
function renderDrawing(runs) {
  const md = ['## What draws the window', '', 'Busy tabs on the runner, whose window is drawn without a graphics card. Processor figures are percent of one core and compare only with the other builds of this table; the counts (frames, layouts and style passes a second) compare with any run of the same load.', '']
  const done = runs.map((r) => ({ ...r, ...compareSwitches(r.readings) }))
  for (const n of [...new Set(done.map((r) => r.n))].sort((a, b) => a - b)) {
    const of = done.filter((r) => r.n === n)
    md.push(`### As it is, ${n} busy tab${n === 1 ? '' : 's'}`, '', `| Figure | ${of.map((r) => r.build).join(' | ')} |`, `| --- |${' ---: |'.repeat(of.length)}`)
    for (const [key, label] of FIGURES) md.push(`| ${label} | ${of.map((r) => { const a = r.asIs[key]; return a ? `${num(a.mean)}${a.n > 1 ? ` (${num(a.min)} to ${num(a.max)})` : ''}` : 'not read' }).join(' | ')} |`)
    md.push('')
  }
  for (const r of done) {
    md.push(`### ${r.build}, ${r.n} busy tab${r.n === 1 ? '' : 's'}`, '')
    for (const e of r.errors || []) md.push(`Not complete: ${e}`, '')
    if (r.rows.length) {
      md.push('| Taken away | Window and GPU process: as it is | without it | taken | spread | More than the spread | Window | GPU process | Layouts/s without it | Frames made/s without it | Frames drawn/s without it |', '| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |')
      const f = (row, key, part) => (row.figures[key] ? num(row.figures[key][part]) : 'not read')
      for (const row of r.rows) md.push(`| ${row.label} | ${f(row, 'draw', 'asIs')} | ${f(row, 'draw', 'off')} | ${f(row, 'draw', 'taken')} | ${f(row, 'draw', 'spread')} | ${WORD[row.verdict]} | ${f(row, 'renderer', 'taken')} | ${f(row, 'gpu', 'taken')} | ${f(row, 'layouts', 'off')} | ${f(row, 'commits', 'off')} | ${f(row, 'frames', 'off')} |`)
      md.push('')
    }
    if ((r.notApplied || []).length) md.push(`Not read, this build has nothing for it to take away: ${r.notApplied.map((id) => switchOf(id).label).join('; ')}.`, '')
    if (r.layers && finite(r.layers.drawn)) md.push(`Layers drawn: ${r.layers.drawn} of ${r.layers.count}, ${num(r.layers.megapixels)} million pixels.`, '')
    md.push(...renderTrace(r.trace, r.causes))
  }
  return md
}

/** One run's traces: the long one's work by kind, its threads, animations and forced layouts, and the causes'. */
function renderTrace(trace, causes) {
  const md = []
  if (trace && trace.error) md.push(`The trace could not be read: ${trace.error}`, '')
  if (trace && trace.namingError) md.push(`The nodes of the trace could not be named (the trace's own names stand): ${trace.namingError}`, '')
  if (trace && trace.kinds) {
    const k = trace.kinds
    md.push(`The trace, ${trace.seconds} s of the window as it is (a trace costs time of its own: its milliseconds compare with another trace's, not with the table above).`, '', '| Work | a second | ms a second |', '| --- | ---: | ---: |')
    for (const [kind, v] of Object.entries(k)) if (v.perSec > 0) md.push(`| ${kind} | ${num(v.perSec)} | ${v.msPerSec === undefined ? '' : num(v.msPerSec)} |`)
    md.push(`| layouts a script forced | ${num(trace.forcedLayouts.perSec)} | ${num(trace.forcedLayouts.msPerSec)} |`, '')
    if (trace.forcedLayouts.by.length) md.push(`Forced by: ${trace.forcedLayouts.by.slice(0, 8).map((s) => `${s.script} ${num(s.perSec)}/s`).join(', ')}.`, '')
    md.push('| Thread | ms a second |', '| --- | ---: |', ...trace.threads.slice(0, 10).map((t) => `| ${t.thread} | ${num(t.msPerSec)} |`), '')
    md.push(`Some transition or animation ran for ${num(trace.animations.anyShare * 100, 0)} % of the trace.`, '')
    if (trace.animations.by.length) md.push('| Transition or animation | part | started a second | ran, % of the time |', '| --- | --- | ---: | ---: |', ...trace.animations.by.slice(0, 12).map((a) => `| ${a.name} on ${a.node} | ${a.part || ''} | ${num(a.startsPerSec, 2)} | ${num(a.share * 100, 0)} |`), '')
  }
  if (causes && causes.error) md.push(`The causes' trace could not be read: ${causes.error}`, '')
  if (causes && causes.namingError) md.push(`The causes' nodes could not be named (the trace's own names stand): ${causes.namingError}`, '')
  // The causes come from a trace of their own (3 s, with the invalidation tracking on), not the long one above: its own length and the share of
  // it a transition or animation ran, so a reader does not put its rows beside the long trace's share.
  if (causes && causes.causes) md.push(`What asked for each layout, from a second trace${finite(causes.seconds) ? ` of ${num(causes.seconds, 0)} s` : ''}${causes.animations && finite(causes.animations.anyShare) ? ` (a transition or animation ran ${num(causes.animations.anyShare * 100, 0)} % of it)` : ''}.`, '')
  if (causes && causes.causes) md.push('| Asked for a layout | part | layouts a second it had a part in | alone |', '| --- | --- | ---: | ---: |', ...causes.causes.slice(0, 15).map((c) => `| ${c.cause} | ${c.part || ''} | ${num(c.perSec)} | ${num(c.alonePerSec)} |`), '')
  return md
}

module.exports = { putSwitchOn, SWITCHES, renderDrawing, FIGURES, HIDDEN_ATTR, STYLE_ID, switchOf, cssOf, markParts, unmarkParts, describeNode, nodeLabel, covered, summariseTrace, nodeIdsOf, compareSwitches }
