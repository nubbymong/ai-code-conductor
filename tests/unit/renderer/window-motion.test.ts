// @vitest-environment jsdom
/**
 * The window's two motion states (#555; plan 2.1.3-beta.32 L1.1, L1.5, D15
 * and D58).
 *
 * src/renderer/lib/windowMotion.ts puts one mark on the page from the window's
 * own events: `hidden` while the page is hidden (the window hidden or
 * minimised), `unfocused` while it is shown without focus, nothing otherwise.
 * styles.css has one rule for each:
 *  - `hidden` pauses every animation, and is the only place `paused` appears;
 *  - `unfocused` sets `animation: none` (never a pause, so nothing holds an
 *    invisible first frame) on exactly the allow-listed loops and the three
 *    signals that ask for the user, and on nothing else: no progress signal
 *    (which would run again on every return of focus) and no one-shot (a chip
 *    or a tint that appears while the user watches from another window must be
 *    seen).
 * The waiting part (WAIT42, #823) is the one thing that keeps moving while the
 * window is shown without focus: someone who waits often looks from another
 * window. Its two loops are WAIT_LOOPS, a list of their own; none is in the
 * `unfocused` rule, and the `hidden` rule, which reaches every element, pauses
 * them with everything else.
 * Each rule's check is shown red against its mutant: the two rules merged into
 * one pause (v1), the pending meter put under `unfocused`, and a part's loop put
 * under it.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  ALLOWED_LOOPS, ASKING_SIGNALS, PROGRESS_SIGNALS, TAILWIND_LOOPS, WAIT_LOOPS, WINDOW_MOTION_ATTR,
  FRAME_FOCUS_RECHECK_MS, SETTLE_MS, onWindowShown, readWindowMotion, startWindowMotion,
} from '../../../src/renderer/lib/windowMotion'
import { injectAttentionStyles } from '../../../src/renderer/utils/injectAttentionStyles'

const ROOT = path.resolve(__dirname, '../../..')
const RENDERER = path.join(ROOT, 'src', 'renderer')
const STYLES = fs.readFileSync(path.join(RENDERER, 'styles.css'), 'utf8')
const INJECTED = 'src/renderer/utils/injectAttentionStyles.ts (its stylesheet)'

/** Every stylesheet under src/renderer, by repo path. */
function rendererSheets(dir: string = RENDERER, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) rendererSheets(p, out)
    else if (e.name.endsWith('.css')) out.push(path.relative(ROOT, p).split(path.sep).join('/'))
  }
  return out
}

/** The page's own copy of the stylesheet injectAttentionStyles writes. */
function injectedStyle(): HTMLStyleElement {
  injectAttentionStyles()
  return document.getElementById('attention-pulse-styles') as HTMLStyleElement
}

/** Every other stylesheet the census reads, as the page has it now, each
 *  looked at for a pause: the renderer's other files and the one written from
 *  code. */
function otherSheets(): Map<string, string> {
  return new Map([
    ...rendererSheets().filter((f) => f !== 'src/renderer/styles.css').map((f): [string, string] => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]),
    [INJECTED, injectedStyle().textContent ?? ''],
  ])
}

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule { selectors: string[]; decls: Map<string, string>; body: string }

/** Every plain rule of a sheet (rules inside @media and @keyframes too). */
function rules(css: string): Rule[] {
  const out: Rule[] = []
  for (const m of stripComments(css).matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const decls = new Map<string, string>()
    for (const d of m[2].split(';')) {
      const at = d.indexOf(':')
      if (at > 0) decls.set(d.slice(0, at).trim(), d.slice(at + 1).trim())
    }
    out.push({ selectors: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean), decls, body: m[2] })
  }
  return out
}

const HIDDEN = "html[data-window-motion='hidden']"
const UNFOCUSED = "html[data-window-motion='unfocused']"

/** What is wrong with the two window rules in `css`. Empty is a pass. */
function windowRuleProblems(css: string, others: Iterable<string> = otherSheets().values()): string[] {
  const problems: string[] = []
  const all = rules(css)
  const hidden = all.filter((r) => r.selectors.some((s) => s.startsWith(HIDDEN)))
  const unfocused = all.filter((r) => r.selectors.some((s) => s.startsWith(UNFOCUSED)))
  if (hidden.length !== 1) problems.push(`one hidden rule, found ${hidden.length}`)
  if (unfocused.length !== 1) problems.push(`one unfocused rule, found ${unfocused.length}`)
  for (const r of [...hidden, ...unfocused]) {
    if (/!important/.test(r.body)) problems.push(`no !important: ${r.selectors[0]}`)
    if ([...r.decls.keys()].some((k) => k.startsWith('transition'))) problems.push(`transitions are not touched: ${r.selectors[0]}`)
  }
  // `paused` appears only under hidden, in every stylesheet.
  for (const sheet of [css, ...others]) {
    for (const r of rules(sheet)) {
      const pauses = [...r.decls.values()].some((v) => /\bpaused\b/.test(v))
      if (pauses && !r.selectors.every((s) => s.startsWith(HIDDEN))) problems.push(`paused outside the hidden rule: ${r.selectors.join(', ')}`)
    }
  }
  const h = hidden[0]
  if (h) {
    if (h.decls.get('animation-play-state') !== 'paused' || h.decls.size !== 1) problems.push('the hidden rule is `animation-play-state: paused` alone')
    const tails = h.selectors.map((s) => s.slice(HIDDEN.length).trim())
    // Every element, and its ::before and ::after.
    const every = (t: string) => t === '*' || /^:not\(#[\w-]+\)$/.test(t)
    if (!tails.some(every)) problems.push('the hidden rule reaches every element')
    if (!tails.some((t) => t.endsWith('::before') && every(t.slice(0, -'::before'.length)))) problems.push('the hidden rule reaches ::before')
    if (!tails.some((t) => t.endsWith('::after') && every(t.slice(0, -'::after'.length)))) problems.push('the hidden rule reaches ::after')
  }
  const u = unfocused[0]
  if (u) {
    if (u.decls.get('animation') !== 'none' || u.decls.size !== 1) problems.push('the unfocused rule is `animation: none` alone, never a pause')
    const named = new Set(u.selectors.map((s) => s.slice(UNFOCUSED.length).trim()))
    const want = new Set([...Object.keys(ALLOWED_LOOPS), ...TAILWIND_LOOPS, ...Object.keys(ASKING_SIGNALS)])
    for (const s of want) if (!named.has(s)) problems.push(`the unfocused rule does not name ${s}`)
    for (const s of named) {
      if (Object.prototype.hasOwnProperty.call(WAIT_LOOPS, s)) problems.push(`the unfocused rule names a wait loop: ${s}`)
      else if (Object.prototype.hasOwnProperty.call(PROGRESS_SIGNALS, s)) problems.push(`the unfocused rule names a progress signal: ${s}`)
      else if (!want.has(s)) problems.push(`the unfocused rule names ${s}, which is no allow-listed loop and no asking signal`)
    }
  }
  return problems
}

describe('the two window rules in styles.css (#555, D15, D58)', () => {
  it('paused only under hidden; unfocused is animation: none on the allow-listed loops and the asking signals', () => {
    expect(windowRuleProblems(STYLES)).toEqual([])
  })

  it('names no progress signal and no one-shot under unfocused', () => {
    const u = rules(STYLES).find((r) => r.selectors.some((s) => s.startsWith(UNFOCUSED)))!
    const named = u.selectors.map((s) => s.slice(UNFOCUSED.length).trim())
    for (const s of Object.keys(PROGRESS_SIGNALS)) expect(named).not.toContain(s)
    for (const s of ['.fade-slot-in', '.fade-slot-out', '.pane-fade-in', '.gh-panel-in', '.channels-toast', '.ccc-grow-in', '.cct-jump-flash', '.canvas-shield-fade', '.account-overflow-pop']) {
      expect(named).not.toContain(s)
    }
    expect(named).toEqual(expect.arrayContaining(Object.keys(ASKING_SIGNALS)))
  })

  it('red: the two rules merged into one pause (v1)', () => {
    const v1 = STYLES.replace(
      /(html\[data-window-motion='unfocused'\] \.browser-page-waiting \{)\s*animation: none;/,
      '$1\n  animation-play-state: paused;',
    )
    expect(v1).not.toBe(STYLES)
    const out = windowRuleProblems(v1).join('\n')
    expect(out).toMatch(/paused outside the hidden rule/)
    expect(out).toMatch(/the unfocused rule is `animation: none` alone/)
  })

  it('red: the pending meter put under unfocused, where it would sweep again on every return of focus', () => {
    const mutant = STYLES.replace(
      "html[data-window-motion='unfocused'] .browser-page-waiting {",
      "html[data-window-motion='unfocused'] .browser-page-waiting,\nhtml[data-window-motion='unfocused'] .statusline-pending-track::after {",
    )
    expect(mutant).not.toBe(STYLES)
    expect(windowRuleProblems(mutant).join('\n')).toMatch(/names a progress signal: \.statusline-pending-track::after/)
  })

  it('red: an asking signal left out of unfocused, and an allow-listed loop left out', () => {
    const mutant = STYLES
      .replace(/html\[data-window-motion='unfocused'\] \.footer-update-pulse,\r?\n/, '')
      .replace(/html\[data-window-motion='unfocused'\] \.rr-host-check,\r?\n/, '')
    expect(mutant).not.toBe(STYLES)
    const out = windowRuleProblems(mutant).join('\n')
    expect(out).toMatch(/does not name \.footer-update-pulse/)
    expect(out).toMatch(/does not name \.rr-host-check/)
  })

  it('the waiting part\'s two loops run while the window is shown, focused or not, and stop only when it is hidden (WAIT_LOOPS)', () => {
    const wait = Object.keys(WAIT_LOOPS)
    expect(wait).toEqual(['.wt-light', '.wt-d i'])
    const named = rules(STYLES).find((r) => r.selectors.some((s) => s.startsWith(UNFOCUSED)))!.selectors.map((s) => s.slice(UNFOCUSED.length).trim())
    for (const s of wait) {
      // Not in the unfocused rule, and not in the other lists either: a loop of one list only.
      expect(named, s).not.toContain(s)
      expect(Object.keys(ALLOWED_LOOPS), s).not.toContain(s)
      expect(Object.keys(ASKING_SIGNALS), s).not.toContain(s)
      expect(Object.keys(PROGRESS_SIGNALS), s).not.toContain(s)
      // Each is set in the stylesheet, for ever.
      const decl = rules(STYLES).filter((r) => r.selectors.includes(s)).map((r) => r.decls.get('animation') ?? '').join(' ')
      expect(decl, s).toMatch(/\binfinite\b/)
    }
    // Hidden costs nothing: the hidden rule reaches every element, so it reaches the part's loops, and nothing of the part's sets `animation-play-state` over it.
    expect(windowRuleProblems(STYLES)).toEqual([])
    const hidden = rules(STYLES).find((r) => r.selectors.some((s) => s.startsWith(HIDDEN)))!
    expect(hidden.decls.get('animation-play-state')).toBe('paused')
    expect(hidden.selectors.some((s) => /:not\(#[\w-]+\)$/.test(s))).toBe(true)
    for (const r of rules(STYLES)) {
      if (r.selectors.some((s) => wait.some((w) => s.includes(w))) && !r.selectors.some((s) => s.startsWith(HIDDEN))) {
        expect(r.decls.has('animation-play-state'), r.selectors.join(', ')).toBe(false)
      }
    }
  })

  it('red: a wait loop put under the unfocused rule, where the part would stop when another window has the focus', () => {
    const mutant = STYLES.replace(
      "html[data-window-motion='unfocused'] .browser-page-waiting {",
      "html[data-window-motion='unfocused'] .browser-page-waiting,\nhtml[data-window-motion='unfocused'] .wt-light {",
    )
    expect(mutant).not.toBe(STYLES)
    expect(windowRuleProblems(mutant).join('\n')).toMatch(/the unfocused rule names a wait loop: \.wt-light/)
  })

  it('red: the hidden rule taken out, where the part would run in a window nobody sees', () => {
    const mutant = STYLES.replace(/html\[data-window-motion='hidden'\] :not\(#window-motion-none\),/, "html[data-window-motion='hidden'] .nothing,")
    expect(mutant).not.toBe(STYLES)
    expect(windowRuleProblems(mutant).join('\n')).toMatch(/the hidden rule reaches every element/)
  })

  it('red: a pause written anywhere else (another sheet)', () => {
    expect(windowRuleProblems(STYLES, ['.x { animation-play-state: paused; }']).join('\n')).toMatch(/paused outside the hidden rule: \.x/)
  })

  it('the pause is looked for in every stylesheet the census reads, the injected one too', () => {
    const want = [...rendererSheets().filter((f) => f !== 'src/renderer/styles.css'), INJECTED].sort()
    expect([...otherSheets().keys()].sort()).toEqual(want)
    expect(want).toEqual(expect.arrayContaining(['src/renderer/onboarding/onboarding.css', 'src/renderer/snap-overlay/snap-overlay.css', INJECTED]))
    expect(otherSheets().get(INJECTED)).toMatch(/\.attention-pulse-bg/)
    // Red: a pause in the sheet written from code, found by the plain check.
    const style = injectedStyle()
    const was = style.textContent
    try {
      style.textContent = `${was}\n.attention-pulse-bg { animation-play-state: paused; }`
      expect(windowRuleProblems(STYLES).join('\n')).toMatch(/paused outside the hidden rule: \.attention-pulse-bg/)
    } finally {
      style.textContent = was
    }
    expect(windowRuleProblems(STYLES)).toEqual([])
  })

  it('each unfocused selector outranks the rule it stops: the same selector under the mark', () => {
    const u = rules(STYLES).find((r) => r.selectors.some((s) => s.startsWith(UNFOCUSED)))!
    for (const s of u.selectors) expect(s.startsWith(`${UNFOCUSED} `), s).toBe(true)
    const h = rules(STYLES).find((r) => r.selectors.some((s) => s.startsWith(HIDDEN)))!
    // An id inside :not() outranks any rule written with classes, so their
    // `animation` shorthand cannot set the state back to running.
    for (const s of h.selectors) expect(s).toMatch(/:not\(#[\w-]+\)/)
  })
})

// ── The mark (L1.1) ─────────────────────────────────────────────────────────

let visibility: DocumentVisibilityState = 'visible'
let focused = true
let stop: (() => void) | null = null

beforeEach(() => {
  // The module started itself on import (App.tsx's one line); start afresh here.
  startWindowMotion()()
  visibility = 'visible'
  focused = true
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => visibility === 'hidden' })
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
})

afterEach(() => {
  stop?.()
  stop = null
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

const mark = (): string | null => document.documentElement.getAttribute(WINDOW_MOTION_ATTR)

describe('the page\'s mark (#555, L1.1)', () => {
  it('neither mark on focus, unfocused while shown without focus, hidden while hidden', () => {
    stop = startWindowMotion()
    expect(mark()).toBeNull()

    focused = false
    window.dispatchEvent(new Event('blur'))
    expect(mark()).toBe('unfocused')

    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(mark()).toBe('hidden')

    visibility = 'visible'
    focused = true
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
    expect(mark()).toBeNull()
  })

  it('hidden wins over unfocused (a minimised window has no focus either)', () => {
    visibility = 'hidden'
    focused = false
    expect(readWindowMotion(document)).toBe('hidden')
    stop = startWindowMotion()
    expect(mark()).toBe('hidden')
  })

  it('stopping takes the mark off and the listeners away', () => {
    focused = false
    stop = startWindowMotion()
    expect(mark()).toBe('unfocused')
    stop()
    stop = null
    expect(mark()).toBeNull()
    window.dispatchEvent(new Event('blur'))
    expect(mark()).toBeNull()
  })

  it('focus moving into a frame of the page is focus: read again once it lands', () => {
    vi.useFakeTimers()
    stop = startWindowMotion()
    const frame = document.createElement('iframe')
    document.body.appendChild(frame)
    // The window's blur fires as focus moves into the frame, a moment before
    // the page reads focused again.
    focused = false
    window.dispatchEvent(new Event('blur'))
    expect(mark()).toBe('unfocused')
    focused = true
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame)
    vi.advanceTimersByTime(SETTLE_MS)
    expect(mark()).toBeNull()
  })

  it('a window that loses focus while a frame holds it is read every second, and only then', () => {
    vi.useFakeTimers()
    const frame = document.createElement('iframe')
    document.body.appendChild(frame)
    const active = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame)
    stop = startWindowMotion()
    expect(mark()).toBeNull()
    // No event reaches the page: the frame had the focus.
    focused = false
    vi.advanceTimersByTime(FRAME_FOCUS_RECHECK_MS)
    expect(mark()).toBe('unfocused')
    // Without a frame holding focus there is no timer.
    focused = true
    active.mockReturnValue(document.body)
    window.dispatchEvent(new Event('focus'))
    expect(mark()).toBeNull()
    const reads = vi.mocked(document.hasFocus).mock.calls.length
    vi.advanceTimersByTime(FRAME_FOCUS_RECHECK_MS * 5)
    expect(vi.mocked(document.hasFocus).mock.calls.length - reads).toBeLessThanOrEqual(2)
  })

  it('focus that comes back into the frame that held it is read within a second, with no event', () => {
    vi.useFakeTimers()
    const frame = document.createElement('iframe')
    document.body.appendChild(frame)
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame)
    stop = startWindowMotion()
    expect(mark()).toBeNull()
    // The window loses focus while the frame holds it: no event; a read finds it.
    focused = false
    vi.advanceTimersByTime(FRAME_FOCUS_RECHECK_MS)
    expect(mark()).toBe('unfocused')
    // The user comes back into the same frame (the canvas, the browser pane):
    // the focus goes to the frame's own window, so the page gets no event.
    focused = true
    vi.advanceTimersByTime(FRAME_FOCUS_RECHECK_MS)
    expect(mark()).toBeNull()
  })

  it('while the page is hidden nothing is read on a timer, a frame holding focus or not', () => {
    vi.useFakeTimers()
    const frame = document.createElement('iframe')
    document.body.appendChild(frame)
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame)
    stop = startWindowMotion()
    visibility = 'hidden'
    focused = false
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(SETTLE_MS)
    expect(mark()).toBe('hidden')
    expect(vi.getTimerCount()).toBe(0)
    // Shown again: its event reads the state, and the frame's read starts again.
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(mark()).toBe('unfocused')
    focused = true
    vi.advanceTimersByTime(FRAME_FOCUS_RECHECK_MS)
    expect(mark()).toBeNull()
  })
})

describe('the window shown again after a hidden spell (WAIT42: the part reads its seconds from the clock again)', () => {
  it('calls each listener once when the page goes from hidden to shown, never for a blur, and a stopped listener no more', () => {
    stop = startWindowMotion()
    const on = vi.fn()
    const off = onWindowShown(on)
    focused = false
    window.dispatchEvent(new Event('blur'))
    focused = true
    window.dispatchEvent(new Event('focus'))
    expect(on).not.toHaveBeenCalled()
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(on).not.toHaveBeenCalled()
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(on).toHaveBeenCalledTimes(1)
    // The settle read that follows finds no change and says nothing.
    vi.useFakeTimers()
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(SETTLE_MS)
    expect(on).toHaveBeenCalledTimes(1)
    off()
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(on).toHaveBeenCalledTimes(1)
  })
})
