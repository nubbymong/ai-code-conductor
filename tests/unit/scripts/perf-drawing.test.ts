// @vitest-environment jsdom
/**
 * [host] What draws the window (scripts/perf; 2.1.3-beta.40, DRAW40): the harness's opt-in that says why the
 * window draws. lib/drawing.cjs: a Chromium trace turned into counts and milliseconds a second by kind, by
 * animation and by the node that asked for a layout, never with a word the page shows; the switches that take one
 * suspect away in the running app and put everything back; the rule that a switch counts only when it moves the
 * figure by more than its two as-is readings differ; the tables. cdp-sample.cjs: the trace over the browser's
 * target and the switch over the page's, on stand-in sessions. run-matrix.cjs --drawing: its plan and options.
 *
 * Pure functions, a jsdom page and stand-in CDP sessions: nothing is started or connected to, nothing is written.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'module'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'run-matrix.cjs'))
type Rec = Record<string, any>
const D = req('./lib/drawing.cjs') as {
  SWITCHES: ReadonlyArray<{ id: string; label: string; needs: string; css?: string; hide?: string; whole?: string; reduce?: boolean }>
  HIDDEN_ATTR: string
  STYLE_ID: string
  switchOf: (id: string) => Rec
  cssOf: (s: Rec) => string
  markParts: (doc: Document, needs: string, hide: string, css: string, styleId: string, attr: string, whole: string) => { nodes: number; hidden?: number }
  unmarkParts: (doc: Document, styleId: string, attr: string) => { restored: number }
  describeNode: (this: Node) => Rec | null
  nodeLabel: (s: string) => string
  covered: (spans: number[][]) => number
  summariseTrace: (events: Rec[], o: { pid: number; seconds: number; nodes?: Rec }) => Rec
  nodeIdsOf: (events: Rec[], pid: number, max?: number) => number[]
  compareSwitches: (readings: Array<{ switch: string | null; figures: Rec }>) => { rows: Rec[]; asIs: Rec }
  renderDrawing: (runs: Rec[]) => string[]
}
const Cs = req('./cdp-sample.cjs') as {
  traceWindow: (seconds: number, pid: number, kind: string, p: number, deps: Rec) => Promise<Rec>
  holdSwitch: (id: string, p: number, deps: Rec) => Promise<{ id: string; nodes: number; release: () => Promise<unknown> }>
  TRACE_CATEGORIES: Record<string, readonly string[]>
}
const M = req('./run-matrix.cjs') as { parseOptions: (argv: string[]) => Rec; planMatrix: (o: Rec) => Rec[]; planSeconds: (r: Rec[], o: Rec) => number }

const WIN = 10
const GPU = 20
const MAIN = 1
const meta = [
  { ph: 'M', name: 'process_name', pid: WIN, tid: 0, args: { name: 'Renderer' } },
  { ph: 'M', name: 'process_name', pid: GPU, tid: 0, args: { name: 'GPU Process' } },
  { ph: 'M', name: 'thread_name', pid: WIN, tid: MAIN, args: { name: 'CrRendererMain' } },
  { ph: 'M', name: 'thread_name', pid: WIN, tid: 2, args: { name: 'ThreadPoolForegroundWorker/31' } },
  { ph: 'M', name: 'thread_name', pid: GPU, tid: 5, args: { name: 'VizCompositorThread' } },
]
const x = (name: string, ts: number, dur: number, over: Rec = {}): Rec => ({ ph: 'X', name, ts, dur, pid: WIN, tid: MAIN, args: {}, ...over })

describe('a trace of the window, in counts and milliseconds a second', () => {
  it('counts the frames and the work by kind, for the window only, over the seconds it ran', () => {
    const s = D.summariseTrace([
      ...meta,
      ...[0, 1, 2, 3].map((i) => ({ ph: 'I', name: 'DrawFrame', ts: i * 1000, pid: WIN, tid: 9, args: {} })),
      { ph: 'I', name: 'DrawFrame', ts: 5, pid: 99, tid: 1, args: {} },
      x('Layout', 100, 2000), x('Layout', 5000, 4000), x('UpdateLayoutTree', 10, 1000), x('Paint', 9500, 500),
      x('RasterTask', 20, 3000, { tid: 2 }), x('Layout', 1, 9000, { pid: 99 }),
    ], { pid: WIN, seconds: 2 })
    expect(s.kinds.frames).toEqual({ perSec: 2 })
    expect(s.kinds.layout).toEqual({ perSec: 1, msPerSec: 3 })
    expect(s.kinds.style).toEqual({ perSec: 0.5, msPerSec: 0.5 })
    expect(s.kinds.paint).toEqual({ perSec: 0.5, msPerSec: 0.25 })
    expect(s.kinds.raster).toEqual({ perSec: 0.5, msPerSec: 1.5 })
  })

  it('counts frames made from the commits of the main thread only, and frames drawn from DrawFrame, the way the focus windows count them', () => {
    const events = [
      ...meta,
      x('Commit', 0, 500), x('Commit', 1000, 500), x('Commit', 2000, 500, { tid: 2 }), x('Layerize', 100, 10),
      ...[0, 1, 2].map((i) => ({ ph: 'I', name: 'DrawFrame', ts: i * 1000, pid: WIN, tid: 9, args: {} })), { ph: 'I', name: 'DrawFrame', ts: 5, pid: 99, tid: 1, args: {} },
    ]
    const s = D.summariseTrace(events, { pid: WIN, seconds: 2 })
    expect(s.kinds.commit.perSec).toBe(1)
    expect(s.kinds.frames.perSec).toBe(1.5)
    // lib/probes.cjs countFrames is the other counter (the focus windows'): the same trace gives it the same frames drawn, and commits
    // from any thread of the window, which is why the guard takes its own from the main thread.
    const c = (req('./lib/probes.cjs') as { countFrames: (t: Rec[], pid: number) => Rec }).countFrames(events, WIN)
    expect([c.drawn, c.committed]).toEqual([3, 3])
  })

  it('tells a layout a script forced from one the frame made, and names the script', () => {
    const s = D.summariseTrace([
      ...meta, x('FunctionCall', 1000, 5000),
      x('Layout', 2000, 1000, { args: { beginData: { stackTrace: [{ functionName: 'measureTabRow', url: 'app://x/index.js' }] } } }),
      x('Layout', 9000, 1000),
    ], { pid: WIN, seconds: 1 })
    expect(s.kinds.layout.perSec).toBe(2)
    expect(s.forcedLayouts).toMatchObject({ perSec: 1, msPerSec: 1, by: [{ script: 'measureTabRow', perSec: 1 }] })
  })

  it("gives each thread's task time, the window's and the GPU process's, and no other process's", () => {
    const s = D.summariseTrace([
      ...meta, x('RunTask', 0, 4000, { tdur: 3000 }), x('RunTask', 0, 2000, { tid: 2 }), x('RunTask', 0, 6000, { pid: GPU, tid: 5 }), x('RunTask', 0, 9000, { pid: 99 }),
    ], { pid: WIN, seconds: 1 })
    expect(s.threads).toEqual([
      { thread: 'gpu: VizCompositorThread', msPerSec: 6 },
      { thread: 'window: CrRendererMain', msPerSec: 3 },
      { thread: 'window: ThreadPoolForegroundWorker', msPerSec: 2 },
    ])
  })

  it('names the transitions that ran, how often each began and what share of the time one ran', () => {
    const anim = (ph: string, id: string, ts: number, data?: Rec) => ({ ph, name: 'Animation', id2: { local: id }, ts, pid: WIN, tid: MAIN, args: data ? { data } : {} })
    const fill = { displayName: 'width', nodeId: 7, nodeName: "SPAN id='tab-secret' class='meter-fill ok'" }
    const s = D.summariseTrace([
      ...meta, anim('b', '1', 0, fill), anim('e', '1', 500_000), anim('b', '2', 400_000, fill), anim('e', '2', 900_000),
      // Still running at the end of the trace: it runs to the last event.
      anim('b', '3', 1_000_000, { displayName: 'opacity', nodeId: 8, nodeName: "DIV class='x'" }), x('Paint', 2_000_000, 1),
    ], { pid: WIN, seconds: 2, nodes: { 7: { tag: 'span', classes: ['meter-fill', 'ok'], ux: 'context-meter-fill', part: 'sidebar' } } })
    expect(s.animations.by).toEqual([
      { name: 'opacity', node: 'div.x', part: null, startsPerSec: 0.5, share: 0.5 },
      { name: 'width', node: 'span.meter-fill [context-meter-fill]', part: 'sidebar', startsPerSec: 1, share: 0.45 },
    ])
    expect(s.animations.anyShare).toBe(0.95)
  })

  it('counts a transition that was already running when the trace began from the trace\'s first event, once', () => {
    const anim = (ph: string, id: string, ts: number) => ({ ph, name: 'Animation', id2: { local: id }, ts, pid: WIN, tid: MAIN, args: {} })
    // The first event is at 0 and the only transition's end is at 400 ms, with no begin: it ran for the first 400 ms of 10 s.
    const s = D.summariseTrace([...meta, x('Paint', 0, 1), anim('e', '1', 400_000)], { pid: WIN, seconds: 10 })
    expect(s.animations.anyShare).toBe(0.04)
    // It is counted in the trace's whole share only: nothing began in the trace, so it gives no group a start, and its end names
    // nothing, so there is no '? on ?' row with a start rate made up for it.
    expect(s.animations.by).toEqual([])
    // Beside a named transition that began in the trace, the named row keeps its own start and its own share, and the whole share has both.
    const named = { displayName: 'width', nodeId: 7, nodeName: "DIV class='x'" }
    const beside = D.summariseTrace([
      ...meta, x('Paint', 0, 1), anim('e', '1', 400_000),
      { ph: 'b', name: 'Animation', id2: { local: '2' }, ts: 5_000_000, pid: WIN, tid: MAIN, args: { data: named } }, anim('e', '2', 5_400_000),
    ], { pid: WIN, seconds: 10 })
    expect(beside.animations.anyShare).toBe(0.08)
    expect(beside.animations.by).toEqual([{ name: 'width', node: 'div.x', part: null, startsPerSec: 0.1, share: 0.04 }])
    // A second end of an animation that began and ended in the trace is not one that was running before it.
    const twice = D.summariseTrace([...meta, x('Paint', 0, 1), anim('b', '2', 1_000_000), anim('e', '2', 1_500_000), anim('e', '2', 2_000_000)], { pid: WIN, seconds: 10 })
    expect(twice.animations.anyShare).toBe(0.05)
    expect(twice.animations.by).toHaveLength(1)
  })

  it('says which nodes asked for each layout, the ones that were its only cause apart, and the terminal as one cause', () => {
    const inv = (ts: number, nodeId: number, nodeName: string, reason = 'Style changed') => ({ ph: 'I', name: 'LayoutInvalidationTracking', ts, pid: WIN, tid: MAIN, args: { data: { nodeId, nodeName, reason } } })
    const s = D.summariseTrace([
      ...meta, inv(10, 7, "SPAN class='meter-fill'"), x('Layout', 20, 1),
      inv(30, 7, "SPAN class='meter-fill'"), inv(31, 50, "DIV class='xterm-rows'", 'Added to layout'), inv(32, 51, "DIV class='xterm-rows'", 'Removed from layout'), x('Layout', 40, 1),
    ], { pid: WIN, seconds: 1 })
    expect(s.causes).toEqual([
      { cause: 'span.meter-fill: Style changed', part: null, perSec: 2, alonePerSec: 1 },
      { cause: 'the terminal (or a node since replaced)', part: 'terminal', perSec: 1, alonePerSec: 0 },
    ])
    // Once the nodes were named, one the page no longer holds is one of those the terminal replaced.
    const gone = D.summariseTrace([...meta, inv(10, 7, "SPAN class='meter-fill'"), inv(11, 60, '#text "words"', 'Removed from layout'), x('Layout', 20, 1)], { pid: WIN, seconds: 1, nodes: { 7: { tag: 'span', classes: ['meter-fill', 'warn'], ux: 'm', part: 'sidebar' } } })
    expect(gone.causes.map((c: Rec) => c.cause)).toEqual(['span.meter-fill [m]: Style changed', 'the terminal (or a node since replaced)'])
    // Without invalidation tracking there is no answer, not an empty one.
    expect(D.summariseTrace([...meta, x('Layout', 1, 1)], { pid: WIN, seconds: 1 }).causes).toBeNull()
  })

  it("never carries a word the page shows: an id, a text node's text and a title stay out of every name", () => {
    expect(D.nodeLabel("SPAN id='secret-session' class='meter-fill ok'")).toBe('span.meter-fill.ok')
    expect(D.nodeLabel('#text "a secret sentence"')).toBe('#text')
    expect(D.nodeLabel("DIV class='a b c d' title='secret'")).toBe('div.a.b.c')
    document.body.innerHTML = '<div class="side"><button data-ux-id="nav" title="secret title"><span id="secret" class="lbl">secret text</span></button></div>'
    const span = document.querySelector('.lbl')!
    const want = { tag: 'span', classes: ['lbl'], ux: 'nav', part: 'sidebar' }
    expect(D.describeNode.call(span)).toEqual(want)
    // A text node is named by the element it is in.
    expect(D.describeNode.call(span.firstChild!)).toEqual(want)
    expect(JSON.stringify(D.describeNode.call(span))).not.toContain('secret')
    span.remove()
    expect(D.describeNode.call(span)).toBeNull()
  })

  it('groups the nodes naming did not find as the terminal once naming ran, and only then', () => {
    const inv = (ts: number, nodeId: number, nodeName: string, reason: string) => ({ ph: 'I', name: 'LayoutInvalidationTracking', ts, pid: WIN, tid: MAIN, args: { data: { nodeId, nodeName, reason } } })
    const events = [...meta, inv(10, 60, '#text "a"', 'Removed from layout'), inv(11, 61, "SPAN class='x'", 'Added to layout'), x('Layout', 20, 1)]
    // Naming ran and every node was already replaced: they are the terminal's, not a list of five causes with nothing alone.
    expect(D.summariseTrace(events, { pid: WIN, seconds: 1, nodes: {}, named: true }).causes).toEqual([{ cause: 'the terminal (or a node since replaced)', part: 'terminal', perSec: 1, alonePerSec: 1 }])
    // Naming did not run (or failed): the trace's own names stand.
    expect(D.summariseTrace(events, { pid: WIN, seconds: 1, nodes: {}, named: false }).causes.map((c: Rec) => c.cause).sort()).toEqual(['#text: Removed from layout', 'span.x: Added to layout'])
  })

  it('refuses a trace that does not hold the window, or has no length', () => {
    expect(() => D.summariseTrace(meta, { pid: WIN, seconds: 1 })).toThrow(/no event of the window's process 10/)
    expect(() => D.summariseTrace([], { pid: WIN, seconds: 0 })).toThrow(/length in seconds/)
  })

  it('asks for the nodes a trace names, the commonest first, up to the limit', () => {
    const inv = (nodeId: number, pid = WIN) => ({ name: 'LayoutInvalidationTracking', pid, args: { data: { nodeId } } })
    const events = [inv(3), inv(4), inv(4), inv(9, 99), { name: 'Animation', pid: WIN, args: { data: { nodeId: 4 } } }, { name: 'Animation', pid: WIN, args: {} }]
    expect(D.nodeIdsOf(events, WIN)).toEqual([4, 3])
    expect(D.nodeIdsOf(events, WIN, 1)).toEqual([4])
  })
})

describe('taking one suspect away in the running page', () => {
  const on = (id: string) => { const s = D.switchOf(id); return D.markParts(document, s.needs, s.hide ?? '', D.cssOf(s), D.STYLE_ID, D.HIDDEN_ATTR, s.whole ?? '') }
  const off = () => D.unmarkParts(document, D.STYLE_ID, D.HIDDEN_ATTR)
  const PAGE = '<div class="titlebar-drag" style="color: red"><i>t</i></div><div class="side"><span class="meter-fill" style="width: 12.3%"></span></div><main><div class="tab-strip"></div></main>'
  beforeEach(() => {
    document.head.innerHTML = ''
    document.body.innerHTML = PAGE
    for (const el of document.querySelectorAll('div')) el.getBoundingClientRect = () => ({ width: 260.5, height: 40 } as DOMRect)
  })

  it('hides what is inside a part and keeps the part its size, then puts the page back exactly as it was', () => {
    expect(on('no-titlebar')).toEqual({ nodes: 1, hidden: 1 })
    const bar = document.querySelector<HTMLElement>('.titlebar-drag')!
    expect([bar.style.width, bar.style.height, bar.style.color]).toEqual(['260.5px', '40px', 'red'])
    expect(getComputedStyle(bar.querySelector('i')!).display).toBe('none')
    expect(getComputedStyle(document.querySelector('.meter-fill')!).display).not.toBe('none')
    expect(off()).toEqual({ restored: 1 })
    expect(document.body.innerHTML).toBe(PAGE)
    expect(document.head.innerHTML).toBe('')
  })

  it("changes nothing in a build that has no such part, and says it found none", () => {
    document.querySelector('.side')!.remove()
    const before = document.documentElement.innerHTML
    expect(on('no-sidebar')).toEqual({ nodes: 0 })
    expect(on('still-meters')).toEqual({ nodes: 0 })
    expect(document.documentElement.innerHTML).toBe(before)
  })

  it('stops one kind of movement or every one by a style sheet, and takes the sheet away again', () => {
    on('still-meters')
    expect(document.getElementById(D.STYLE_ID)!.textContent).toBe('.meter-fill { transition: none !important; }')
    off()
    on('no-motion')
    expect(document.getElementById(D.STYLE_ID)!.textContent).toMatch(/^\*, \*::before, \*::after \{ transition: none !important; animation: none !important; \}$/)
    off()
    expect(document.getElementById(D.STYLE_ID)).toBeNull()
  })

  it('takes away every style sheet the switches wrote, not only the first: one a failed switch left behind does not outlive the next', () => {
    on('still-meters')
    // A second switch put on a page that still had the first one's sheet (the first one's hold failed before it was let go).
    on('no-motion')
    expect(document.querySelectorAll(`style[id="${D.STYLE_ID}"]`)).toHaveLength(2)
    off()
    expect(document.querySelectorAll(`style[id="${D.STYLE_ID}"]`)).toHaveLength(0)
    expect(document.head.innerHTML).toBe('')
    expect(document.body.innerHTML).toBe(PAGE)
  })

  it('keeps the meters to a whole percent whatever the app sets, and lets them go again', () => {
    const fill = document.querySelector<HTMLElement>('.meter-fill')!
    on('whole-meters')
    expect(fill.style.width).toBe('12%')
    fill.style.width = '12.4%'
    expect(fill.getAttribute('style')).toBe('width: 12%;')
    fill.style.width = '12.6%'
    expect(fill.style.width).toBe('13%')
    off()
    fill.style.width = '12.6%'
    expect(fill.getAttribute('style')).toBe('width: 12.6%;')
    expect([...fill.attributes].map((a) => a.name)).toEqual(['class', 'style'])
  })

  it('has each suspect once, every one doing exactly one thing', () => {
    expect(new Set(D.SWITCHES.map((s) => s.id)).size).toBe(D.SWITCHES.length)
    for (const s of D.SWITCHES) expect([s.css, s.hide, s.whole, s.reduce].filter(Boolean), s.id).toHaveLength(1)
    expect(() => D.switchOf('no-such')).toThrow(/unknown switch no-such: one of still-meters/)
  })
})

describe('whether a switch moved the figure', () => {
  const at = (sw: string | null, draw: number | null, layouts = 70) => ({ switch: sw, figures: { draw, renderer: draw, gpu: 0, main: 1, app: draw, layouts, styles: 1, commits: 60, frames: 18 } })

  it('sets each switch against the readings on either side of it, and counts it only past their spread', () => {
    const { rows, asIs } = D.compareSwitches([at(null, 90), at('still-meters', 50, 30), at(null, 94), at('no-tabs', 92), at(null, 100), at('no-effects', 120), at(null, 101)])
    expect(rows.map((r) => [r.switch, r.verdict])).toEqual([['still-meters', 'proved'], ['no-tabs', 'ruled out'], ['no-effects', 'added']])
    expect(rows[0].figures.draw).toEqual({ asIs: 92, off: 50, taken: 42, spread: 4 })
    expect(rows[0].figures.layouts).toMatchObject({ asIs: 70, off: 30, taken: 40 })
    // 97 - 92 = 5, within the 6 its two readings are apart.
    expect(rows[1].figures.draw).toEqual({ asIs: 97, off: 92, taken: 5, spread: 6 })
    expect(asIs.draw).toEqual({ mean: 96.25, min: 90, max: 101, n: 4 })
  })

  it('says not read, never zero, when a reading beside it is missing or gave no figure', () => {
    const { rows } = D.compareSwitches([at(null, 90), at('still-meters', 50), at(null, null), at('no-tabs', 92)])
    expect(rows.map((r) => r.verdict)).toEqual(['not read', 'not read'])
    expect(rows[0].figures.draw).toBeNull()
  })

  it('does not call a difference of a point or less a cause, however close the two readings were', () => {
    expect(D.compareSwitches([at(null, 90), at('no-tabs', 89.2), at(null, 90)]).rows[0].verdict).toBe('ruled out')
  })

  it('writes the builds side by side at each count of tabs, frames and layouts a second among the figures', () => {
    const run = (build: string, n: number, layouts: number) => ({ build, n, readings: [at(null, 90, layouts), at('still-meters', 50, 30), at(null, 92, layouts)], notApplied: ['no-tabs'], errors: [] })
    const md = D.renderDrawing([run('2.1.2', 1, 31), run('candidate', 1, 72), run('candidate', 10, 78)]).join('\n')
    expect(md).toContain('### As it is, 1 busy tab\n\n| Figure | 2.1.2 | candidate |')
    expect(md).toContain('| layouts/s | 31.0 (31.0 to 31.0) | 72.0 (72.0 to 72.0) |')
    // Frames made and frames drawn are two counts: a change too small to move a pixel makes one and draws none.
    expect(md).toContain('| frames made/s | 60.0 (60.0 to 60.0) | 60.0 (60.0 to 60.0) |')
    expect(md).toContain('| frames drawn/s | 18.0 (18.0 to 18.0) | 18.0 (18.0 to 18.0) |')
    expect(md).toContain("| the cards' context meters do not move | 91.0 | 50.0 | 41.0 | 2.0 | yes |")
    // Frames made and frames drawn without the switch are two columns: taking the card effects away halved the frames drawn and left the frames made.
    expect(md).toContain('| Layouts/s without it | Frames made/s without it | Frames drawn/s without it |')
    expect(md).toContain("| the cards' context meters do not move | 91.0 | 50.0 | 41.0 | 2.0 | yes | 41.0 | 0.0 | 30.0 | 60.0 | 18.0 |")
    expect(md).toContain('Not read, this build has nothing for it to take away: tab row hidden.')
    expect(md).toContain('### As it is, 10 busy tabs')
  })

  it('says above the causes the length of the trace they come from and the share of it a transition ran, which are not the long trace\'s', () => {
    const trace = { seconds: 10, kinds: { frames: { perSec: 40 } }, forcedLayouts: { perSec: 0, msPerSec: 0, by: [] }, threads: [], animations: { anyShare: 0.23, by: [] } }
    const cause = { cause: 'the terminal (or a node since replaced)', part: 'terminal', perSec: 33.3, alonePerSec: 27.3 }
    const run = (causes: Rec) => ({ build: 'candidate', n: 10, readings: [at(null, 90), at('still-meters', 50), at(null, 92)], notApplied: [], errors: [], trace, causes })
    const lines = D.renderDrawing([run({ seconds: 3, animations: { anyShare: 0.34, by: [] }, causes: [cause] })]).join('\n').split('\n')
    // The long trace's own share, and above the causes' table a line of the causes' trace's own length and share.
    expect(lines).toContain('Some transition or animation ran for 23 % of the trace.')
    const said = lines.findIndex((l) => /\b3 s\b/.test(l) && /\b34 %/.test(l))
    expect(said).toBeGreaterThan(-1)
    expect(said).toBeLessThan(lines.findIndex((l) => l.startsWith('| Asked for a layout')))
    // A causes' trace that holds no share still says its length, and never a made-up share.
    const bare = D.renderDrawing([run({ seconds: 3, causes: [cause] })]).join('\n').split('\n')
    const length = bare.findIndex((l) => /\b3 s\b/.test(l) && !/The trace, 10 s/.test(l))
    expect(length).toBeGreaterThan(-1)
    expect(bare[length]).not.toMatch(/NaN|undefined|%/)
  })
})

describe('the trace and the switch, over CDP', () => {
  function browser(trace: Rec) {
    const sent: Array<[string, Rec]> = []
    const on = new Map<string, (p: Rec) => void>()
    const body = JSON.stringify(trace)
    let at = 0
    return {
      sent,
      cdp: {
        on: (m: string, fn: (p: Rec) => void) => { on.set(m, fn) },
        close: () => { sent.push(['close', {}]) },
        send: async (method: string, params: Rec = {}) => {
          sent.push([method, params])
          if (method === 'Tracing.end') on.get('Tracing.tracingComplete')!({ stream: 's1' })
          if (method === 'IO.read') { const data = body.slice(at, at + 200); at += 200; return { data, eof: at >= body.length } }
          return {}
        },
      },
    }
  }

  it('records on the browser, reads the whole stream, closes it, and returns the summary and nothing of the trace', async () => {
    const b = browser({ traceEvents: [...meta, x('Layout', 1, 1000), x('Layout', 5000, 1000, { args: { secret: 'a secret' } })] })
    const r = await Cs.traceWindow(0.01, WIN, 'counts', 0, { openBrowser: async () => b.cdp, open: async () => { throw new Error('the page is not asked') } })
    expect(r.kinds.layout.perSec).toBe(200)
    expect(JSON.stringify(r)).not.toContain('secret')
    const methods = b.sent.map(([m]) => m)
    expect(methods[0]).toBe('Tracing.start')
    expect(methods.slice(-2)).toEqual(['IO.close', 'close'])
    expect(b.sent[0][1].traceConfig.includedCategories).toEqual([...Cs.TRACE_CATEGORIES.counts])
    // Invalidation tracking costs time of its own: only the trace no time is read from has it.
    expect(Object.entries(Cs.TRACE_CATEGORIES).filter(([, c]) => c.some((k) => k.includes('invalidationTracking'))).map(([k]) => k)).toEqual(['causes'])
  })

  it('closes the browser session when the trace fails', async () => {
    const b = browser({})
    b.cdp.send = async (method: string) => { if (method === 'Tracing.start') throw new Error('Tracing is already started'); return {} }
    await expect(Cs.traceWindow(0.01, WIN, 'full', 0, { openBrowser: async () => b.cdp })).rejects.toThrow(/already started/)
    expect(b.sent.at(-1)![0]).toBe('close')
    await expect(Cs.traceWindow(1, WIN, 'everything', 0, {})).rejects.toThrow(/everything is not one of counts, full, causes/)
  })

  it('says naming ran when it did, even if it found nothing, and says why when it failed', async () => {
    const inv = (ts: number, nodeId: number, nodeName: string, reason: string) => ({ ph: 'I', name: 'LayoutInvalidationTracking', ts, pid: WIN, tid: MAIN, args: { data: { nodeId, nodeName, reason } } })
    const trace = { traceEvents: [...meta, inv(10, 60, '#text "a"', 'Removed from layout'), inv(11, 61, "SPAN class='x'", 'Added to layout'), x('Layout', 20, 1)] }
    const gone = { on: () => {}, close: () => {}, send: async (method: string) => { if (method === 'DOM.resolveNode') throw new Error('No node with given id'); return {} } }
    const ran = await Cs.traceWindow(0.01, WIN, 'causes', 0, { openBrowser: async () => browser(trace).cdp, open: async () => gone })
    expect(ran.causes.map((c: Rec) => c.cause)).toEqual(['the terminal (or a node since replaced)'])
    expect(ran.namingError).toBeUndefined()
    const failed = await Cs.traceWindow(0.01, WIN, 'causes', 0, { openBrowser: async () => browser(trace).cdp, open: async () => { throw new Error('the page is closed') } })
    expect(failed.namingError).toBe('the page is closed')
    expect(failed.causes.map((c: Rec) => c.cause).sort()).toEqual(['#text: Removed from layout', 'span.x: Added to layout'])
  })

  it('does not wait for ever for a trace the browser never finishes, nor for one whose port closed', async () => {
    const silent = (b: ReturnType<typeof browser>) => { const send = b.cdp.send; b.cdp.send = async (method: string, params: Rec = {}) => (method === 'Tracing.end' ? (b.sent.push([method, params]), {}) : send(method, params)); return b }
    const a = silent(browser({ traceEvents: meta }))
    await expect(Cs.traceWindow(0.01, WIN, 'counts', 0, { openBrowser: async () => a.cdp, completeMs: 30 })).rejects.toThrow(/the browser did not finish the trace within 0\.03 s/)
    expect(a.sent.at(-1)![0]).toBe('close')
    const handlers = new Map<string, () => void>()
    const b = silent(browser({ traceEvents: meta }))
    b.cdp.on = (m: string, fn: () => void) => { handlers.set(m, fn) }
    const pending = Cs.traceWindow(0.01, WIN, 'counts', 0, { openBrowser: async () => b.cdp, completeMs: 60_000 })
    await new Promise((r) => setTimeout(r, 40))
    handlers.get('closed')!()
    await expect(pending).rejects.toThrow(/closed the debug port during the trace/)
  })

  function page(nodes: number) {
    const sent: Array<[string, Rec]> = []
    return { sent, cdp: { on: () => {}, close: () => { sent.push(['close', {}]) }, send: async (method: string, params: Rec = {}) => { sent.push([method, params]); return method === 'Runtime.evaluate' ? { result: { value: { nodes } } } : {} } } }
  }

  it('holds reduced motion on one session until it is released, once', async () => {
    const p = page(1)
    const h = await Cs.holdSwitch('reduced-motion', 0, { open: async () => p.cdp })
    expect(h.nodes).toBe(1)
    const media = () => p.sent.filter(([m]) => m === 'Emulation.setEmulatedMedia').map(([, q]) => q.features)
    expect(media()).toEqual([[{ name: 'prefers-reduced-motion', value: 'reduce' }]])
    expect(p.sent.some(([m]) => m === 'close')).toBe(false)
    await h.release()
    await h.release()
    expect(media()).toEqual([[{ name: 'prefers-reduced-motion', value: 'reduce' }], []])
    expect(p.sent.filter(([m]) => m === 'close')).toHaveLength(1)
  })

  it('closes its session at once when the build has nothing for the switch', async () => {
    const p = page(0)
    const h = await Cs.holdSwitch('no-tabs', 0, { open: async () => p.cdp })
    expect(h.nodes).toBe(0)
    expect(p.sent.at(-1)![0]).toBe('close')
  })

  // A switch that throws must not leave its change in the page: the run goes on to the next switch and its "as is" readings.
  function failing(fails: (method: string, params: Rec, n: number) => string | null) {
    const sent: Array<[string, Rec]> = []
    let evals = 0
    const cdp = {
      on: () => {},
      close: () => { sent.push(['close', {}]) },
      send: async (method: string, params: Rec = {}) => {
        sent.push([method, params])
        if (method === 'Runtime.evaluate') {
          evals++
          const why = fails(method, params, evals)
          return why ? { exceptionDetails: { text: why } } : { result: { value: { nodes: 1 } } }
        }
        const why = fails(method, params, evals)
        if (why) throw new Error(why)
        return {}
      },
    }
    const expressions = () => sent.filter(([m]) => m === 'Runtime.evaluate').map(([, q]) => String(q.expression))
    return { sent, cdp, expressions }
  }

  it('puts the page back before it closes when the switch failed after the page had taken it', async () => {
    const p = failing((m, q) => (m === 'Emulation.setEmulatedMedia' && q.features.length ? 'Emulation is not available' : null))
    await expect(Cs.holdSwitch('reduced-motion', 0, { open: async () => p.cdp })).rejects.toThrow(/Emulation is not available/)
    expect(p.expressions()).toHaveLength(2)
    expect(p.expressions()[1]).toMatch(/function unmarkParts/)
    const order = p.sent.map(([m, q]) => (m === 'Emulation.setEmulatedMedia' ? (q.features.length ? 'media on' : 'media off') : m))
    expect(order.slice(-3)).toEqual(['media off', 'Runtime.evaluate', 'close'])
    expect(order.filter((m) => m === 'close')).toHaveLength(1)
  })

  it('puts the page back when the page failed part-way through putting a switch on', async () => {
    const p = failing((m, _q, n) => (m === 'Runtime.evaluate' && n === 1 ? 'boom half way' : null))
    await expect(Cs.holdSwitch('still-meters', 0, { open: async () => p.cdp })).rejects.toThrow(/page: boom half way/)
    expect(p.expressions()).toHaveLength(2)
    expect(p.expressions()[0]).toMatch(/function markParts/)
    expect(p.expressions()[1]).toMatch(/function unmarkParts/)
    expect(p.sent.at(-1)![0]).toBe('close')
  })

  it('still closes its session, and says why the switch failed, when the clean-up fails too', async () => {
    const p = failing((m, _q, n) => (m === 'Runtime.evaluate' ? (n === 1 ? 'the first failure' : 'the clean-up failure') : null))
    await expect(Cs.holdSwitch('still-meters', 0, { open: async () => p.cdp })).rejects.toThrow(/the first failure/)
    expect(p.sent.filter(([m]) => m === 'close')).toHaveLength(1)
  })

  it('is an error of the run, with the page clean, when it goes through putSwitchOn: the next reading is of the window as it is', async () => {
    const p = failing((m, q) => (m === 'Emulation.setEmulatedMedia' && q.features.length ? 'Emulation is not available' : null))
    const record: Rec = { errors: [] }
    const put = (D as unknown as { putSwitchOn: (id: string, hold: (id: string) => Promise<Rec>, record: Rec) => Promise<{ hold: Rec | null }> }).putSwitchOn
    const out = await put('reduced-motion', (id) => Cs.holdSwitch(id, 0, { open: async () => p.cdp }), record)
    expect(out.hold).toBeNull()
    expect(record.errors).toEqual(['switch reduced-motion: Emulation is not available'])
    expect(p.expressions().at(-1)).toMatch(/function unmarkParts/)
  })
})

describe('the drawing plan (--drawing)', () => {
  const plan = (...argv: string[]) => { const o = M.parseOptions(['--drawing', ...argv]); return { o, runs: M.planMatrix(o) } }

  it('reads 1 and 10 busy tabs, a minute each, every switch between two readings as it is, the trace on the first', () => {
    const { o, runs } = plan()
    expect(runs.map((r) => [r.id, r.kind, r.n])).toEqual([['draw-n1', 'drawing', 1], ['draw-n10', 'drawing', 10]])
    for (const run of runs) {
      const order = run.phases.map((p: Rec) => p.draw.switch)
      expect(order).toEqual([null, ...D.SWITCHES.flatMap((s) => [s.id, null])])
      expect(run.phases.every((p: Rec) => p.mode === 'busy' && p.window === 60 && p.profile === 0 && p.ab === 0)).toBe(true)
      expect(run.phases.map((p: Rec) => p.draw.trace)).toEqual([10, ...Array(run.phases.length - 1).fill(0)])
    }
    expect(o.probes).toBe(true)
    expect(M.planSeconds(runs, o) / 60).toBeLessThan(75)
  })

  it('takes a shorter list of switches, or none, and refuses one it does not know', () => {
    expect(plan('--draw-switches', 'still-meters', '--n', '1').runs[0].phases.map((p: Rec) => p.tag)).toEqual(['n1-as-is-1', 'n1-still-meters', 'n1-as-is-2'])
    expect(plan('--draw-switches', 'none', '--n', '10').runs[0].phases.map((p: Rec) => p.tag)).toEqual(['n10-as-is-1'])
    expect(() => plan('--draw-switches', 'no-such')).toThrow(/unknown switch no-such/)
  })

  it('is asked for by name only, never beside the day', () => {
    expect(() => M.parseOptions(['--drawing', '--day'])).toThrow(/two runs/)
    expect(() => M.parseOptions(['--probes', '--draw-trace', '5'])).toThrow(/--draw-trace needs --drawing/)
    const draws = (...argv: string[]) => M.planMatrix(M.parseOptions(argv)).flatMap((r) => r.phases.filter((p: Rec) => p.draw))
    for (const argv of [[], ['--day']]) expect(draws(...argv), argv.join(' ')).toEqual([])
    // The probes count the frames of their busy windows with a short trace (20 s: one reading of a figure that comes and goes is too
    // few seconds for the guard's tenth), and take nothing away; the drawing part's readings are 4 s, set against their neighbours.
    expect(draws('--probes').map((p) => [p.tag, p.draw])).toEqual([1, 8, 25].map((n) => [`n${n}-busy`, { switch: null, trace: 0, count: 20 }]))
    expect(plan('--n', '1').runs[0].phases.map((p: Rec) => p.draw.count)).toEqual(Array(1 + 2 * D.SWITCHES.length).fill(4))
  })
})

// A lane beside this one (the hooks off/on pairs, HOOK40) edits the same three files of the harness and reads the options' own
// defaults as `D` inside parseOptions (D.hooksAt, D.window). A merge that keeps both sides can only work if this lane holds
// no top-level D or DEF and leaves that name to parseOptions.
describe('the names a merge with the hooks lane keeps free', () => {
  const lines = (file: string) => readFileSync(join(PERF, file), 'utf8').split(/\r?\n/)
  const topLevel = (file: string) => lines(file).map((l) => /^(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/.exec(l)?.[1]).filter((n): n is string => !!n)

  it('has no top-level D or DEF in run-matrix.cjs, report.cjs or cdp-sample.cjs, and loads the drawing module as DRAW', () => {
    for (const file of ['run-matrix.cjs', 'report.cjs', 'cdp-sample.cjs']) {
      const names = topLevel(file)
      expect(names, file).not.toContain('D')
      expect(names, file).not.toContain('DEF')
      expect(names, file).toContain('DRAW')
      expect(lines(file).some((l) => /^const DRAW = require\('\.\/lib\/drawing\.cjs'\)/.test(l)), file).toBe(true)
    }
  })

  it("gives the drawing run's defaults the key the hooks lane reads from every defaults object, set to none", () => {
    // The hooks lane adds hooksAt to the B1, probes and day defaults and reads D.hooksAt for each run: a drawing run has no hooks pairs.
    const src = lines('run-matrix.cjs').join('\n')
    const defaults = /const DRAWING = Object\.freeze\(\{\n {2}defaults: Object\.freeze\(\{([^}]*)\}\)/.exec(src)
    expect(defaults).not.toBeNull()
    expect(defaults![1]).toMatch(/\bhooksAt: 'none'/)
  })

  it("keeps parseOptions's own defaults named D, which the hooks lane's lines read", () => {
    const src = lines('run-matrix.cjs')
    const from = src.findIndex((l) => /^function parseOptions\(/.test(l))
    const body = src.slice(from, from + 120).join('\n')
    expect(body).toMatch(/\n {2}const D = terminals \? TERM\.DEFAULTS : day \? DAY\.defaults : drawing \? DRAWING\.defaults : probes \? DEFAULTS\.probes : DEFAULTS\.b1\n/)
    expect(body).not.toMatch(/\bDEF\b/)
  })

  // The hooks lane adds --hooks-at, --hooks-rate and --hooks-window to the OPTIONS line, and a merge that keeps both sides settles a
  // line both lanes edited by hand: this lane's words are on lines of their own, so neither lane touches the other's line.
  it("keeps the OPTIONS and FLAGS lines free of the drawing run's words, which have lines of their own", () => {
    const src = lines('run-matrix.cjs')
    const line = (name: string) => src.find((l) => l.startsWith(`const ${name} = `)) ?? ''
    for (const word of ['--drawing', '--draw-switches', '--draw-trace']) {
      expect(line('OPTIONS'), word).not.toContain(word)
      expect(line('DRAW_OPTIONS'), word).toContain(`'${word}'`)
    }
    expect(line('FLAGS')).not.toContain('--drawing')
    expect(line('DRAW_FLAGS')).toContain("'--drawing'")
    // And they are still the words parseOptions takes: a flag with no value, two options with one, and nothing else.
    expect(M.parseOptions(['--drawing', '--draw-switches', 'none', '--draw-trace', '5']).drawTrace).toBe(5)
    expect(() => M.parseOptions(['--drawing', '--draw-trace'])).toThrow(/--draw-trace needs a value/)
    expect(() => M.parseOptions(['--drawing', '--draws'])).toThrow(/unknown option --draws/)
  })
})

// Review findings 4 and 17: where the drawing part runs, and what a switch that cannot be put on does to a run.
describe('where the drawing part runs, and the legs it takes', () => {
  const G = req('./lib/guard.cjs') as { testVmRefusal: (o: Rec) => string | null }
  const CM = req('./ci-measure.cjs') as { oneLegRounds: (part: string) => number | null }
  const HOSTED = { CCC_PERF_TEST_VM: '1', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }
  const VM = { model: 'Virtual Machine', manufacturer: 'Microsoft Corporation' }

  it('runs on a GitHub-hosted Windows runner only: the Hyper-V test VM that may run the rest of the harness is refused', () => {
    expect(G.testVmRefusal({ platform: 'win32', env: HOSTED, drawing: true })).toBeNull()
    expect(G.testVmRefusal({ platform: 'win32', env: { CCC_PERF_TEST_VM: '1' }, ...VM })).toBeNull()
    expect(G.testVmRefusal({ platform: 'win32', env: { CCC_PERF_TEST_VM: '1' }, ...VM, drawing: true })).toMatch(/what draws the window runs only on a GitHub-hosted Windows runner/)
    // The other refusals still come first, with their own words.
    expect(G.testVmRefusal({ platform: 'linux', env: HOSTED, drawing: true })).toMatch(/only on the Windows test VM or a GitHub-hosted Windows runner/)
    expect(G.testVmRefusal({ platform: 'win32', env: {}, drawing: true })).toMatch(/CCC_PERF_TEST_VM=1 is not set/)
  })

  it('has run-matrix.cjs ask that of --drawing, and the documented command say so', () => {
    expect(readFileSync(join(PERF, 'run-matrix.cjs'), 'utf8')).toMatch(/G\.testVmRefusal\(\{[^}]*drawing: opts\.drawing/)
    const readme = readFileSync(join(PERF, 'README.md'), 'utf8').replace(/\r\n/g, '\n')
    const section = readme.slice(readme.indexOf('## What draws the window'), readme.indexOf('\n## ', readme.indexOf('## What draws the window') + 5))
    expect(section).toMatch(/the drawing part runs only on a GitHub-hosted Windows runner/i)
  })

  it('takes a part for a leg of one round each only when the part is one of its own names, not a name every object has', () => {
    expect([CM.oneLegRounds('probes'), CM.oneLegRounds('drawing')]).toEqual([2, 1])
    for (const part of ['day', 'constructor', 'toString', '__proto__', 'hasOwnProperty', '']) expect(CM.oneLegRounds(part), part).toBeNull()
  })
})

describe('a switch that cannot be put on', () => {
  const put = (D as unknown as { putSwitchOn: (id: string, hold: (id: string) => Promise<Rec>, record: Rec) => Promise<{ hold: Rec | null; why?: string }> }).putSwitchOn
  const rec = (): Rec => ({ errors: [] })

  it('is held when the page has parts for it', async () => {
    const hold = { id: 'no-tabs', nodes: 1, release: async () => null }
    const r = rec()
    await expect(put('no-tabs', async () => hold, r)).resolves.toEqual({ hold })
    expect(r).toEqual({ errors: [] })
  })

  it('is passed over, and said to be, when this build has nothing for it to take away', async () => {
    const r = rec()
    const out = await put('no-tabs', async () => ({ id: 'no-tabs', nodes: 0, release: async () => null }), r)
    expect(out.hold).toBeNull()
    expect(r).toEqual({ errors: [], notApplied: ['no-tabs'] })
  })

  it('is recorded as an error of the run, and the run goes on with the next switch, when putting it on failed', async () => {
    const r = rec()
    const out = await put('still-meters', async () => { throw new Error('CDP Runtime.evaluate: timed out') }, r)
    expect(out.hold).toBeNull()
    expect(r.errors).toEqual(['switch still-meters: CDP Runtime.evaluate: timed out'])
    // It is not a switch this build has nothing for: the table does not say that of it.
    expect(r.notApplied).toBeUndefined()
  })
})
