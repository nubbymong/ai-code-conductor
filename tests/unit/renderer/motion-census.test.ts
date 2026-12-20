// @vitest-environment jsdom
/**
 * The motion census (#555; plan 2.1.3-beta.32 L1.4 and L1.5, D12 to D14).
 *
 * With eight busy tabs the window drew a frame on nearly every screen refresh:
 * the working chip pulsed for ever, the context bar swept for ever, and so did
 * needs-you, the update pill, the pending meter and a handful of dots. Every
 * animation in the renderer is now in one of three classes, and this test
 * holds the lists (src/renderer/lib/windowMotion.ts):
 *  - a loop on the allow-list (ALLOWED_LOOPS, and Tailwind's endless utilities
 *    in the files TAILWIND_USES names), each shown only while the thing it
 *    marks runs;
 *  - a repeated signal with its count (ASKING_SIGNALS, PROGRESS_SIGNALS);
 *  - a single run (an entry, an exit, a flash), which needs no entry.
 * It reads every stylesheet and every component under src/renderer, and the
 * stylesheet injectAttentionStyles writes, and fails on a loop or a repeated
 * signal in no list, and on any animation set as an inline style: a
 * stylesheet rule cannot stop that one while the window is hidden or has no
 * focus. Each failure kind is shown red against its mutant below.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'fs'
import path from 'path'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  ALLOWED_LOOPS, ASKING_SIGNALS, PROGRESS_SIGNALS, TAILWIND_LOOPS, WAIT_LOOPS,
} from '../../../src/renderer/lib/windowMotion'
import {
  injectAttentionStyles, ATTENTION_PULSE_REST, ATTENTION_PULSE_COUNT,
} from '../../../src/renderer/utils/injectAttentionStyles'
import { CardStatePill } from '../../../src/renderer/components/sidebar/Badges'

const ROOT = path.resolve(__dirname, '../../..')
const RENDERER = path.join(ROOT, 'src', 'renderer')

/** Tailwind's endless utilities, by file and count. Each is a spinner or a dot
 *  while an operation the user started runs, or on a page the user has open
 *  (plan section 3.1, the allow-list). A new use, or one in another file, is a
 *  loop in no list. */
const TAILWIND_USES: Readonly<Record<string, number>> = {
  // 2.1.3-beta.42 (#823): every wait of the app is the waiting part (components/ui/Waiting.tsx),
  // so the spinners and pulses of the closing overlay, Insights, the resume card, the SSH flow,
  // Tokenomics and the browser pane are gone. One use stays, and it is no wait: a field that listens
  // for a shortcut key waits for the user, not for the app.
  'src/renderer/components/SettingsPage.tsx': 1, // while a shortcut is recorded
}

/** The two keyframes of the waiting part, each with the one selector that may run it. */
const WAIT_KEYFRAMES: Readonly<Record<string, string>> = {
  'wt-run': '.wt-light',
  'wt-step': '.wt-d i',
}
/** The part's own file. Its class names are written nowhere else but in the list that names its two loops. */
const WAITING_FILE = 'src/renderer/components/ui/Waiting.tsx'
const WAIT_LIST_FILE = 'src/renderer/lib/windowMotion.ts'
const WAIT_BLOCK_START = '/* The one waiting part (#823;'
const WAIT_BLOCK_END = '  .wt-fill { transition: none; }\n}'
const STYLES_FILE = 'src/renderer/styles.css'
/** Selectors of the part (.wt-...) written in a stylesheet outside the part's one block. A place passes the part a className or
 *  styles its own wrapper; it never styles the part's inside (a second way of styling the same thing). In the stylesheet that holds
 *  the block (`whole` false) that is everything but the block; in any other stylesheet (`whole` true) the whole file is outside it. */
function waitSelectorsOutsideBlock(css: string, whole = false): string[] {
  const text = css.replace(/\r\n/g, '\n')
  let outside = text
  if (!whole) {
    const a = text.indexOf(WAIT_BLOCK_START)
    const end = text.indexOf(WAIT_BLOCK_END, a)
    if (a < 0 || end < 0) return ['the part\'s block is not in the stylesheet']
    outside = text.slice(0, a) + text.slice(end + WAIT_BLOCK_END.length)
  }
  outside = outside.replace(/\/\*[\s\S]*?\*\//g, '')
  const found: string[] = []
  for (const m of outside.matchAll(/([^{}]*)\{/g)) {
    const selector = m[1].trim()
    if (/(?<![\w-])\.wt(?:-[\w-]*)?(?![\w-])/.test(selector) && !selector.startsWith('@')) found.push(selector)
  }
  return found
}
/** The same, over every stylesheet of the renderer (styles.css and the four that sit beside a page or an overlay), by file. */
function waitSelectorsOutsideBlockIn(sources: SourceFiles): string[] {
  const found: string[] = []
  for (const [file, css] of sources) {
    if (!file.endsWith('.css')) continue
    for (const selector of waitSelectorsOutsideBlock(css, file !== STYLES_FILE)) found.push(`${file}: ${selector}`)
  }
  return found
}
/** Every class of the part, read from its one block of the stylesheet (.wt, .wt-line, .wt--col, .wt-w--quiet ...): the one list of
 *  them, so a class added to the block is guarded at once and one that does not exist is not listed. */
function waitClassPattern(css: string): RegExp {
  const text = css.replace(/\r\n/g, '\n')
  const a = text.indexOf(WAIT_BLOCK_START)
  const end = text.indexOf(WAIT_BLOCK_END, a)
  const block = a >= 0 && end > a ? text.slice(a, end + WAIT_BLOCK_END.length) : ''
  const names = new Set([...block.matchAll(/\.(wt(?:-[\w-]+)?)(?![\w-])/g)].map((m) => m[1]))
  if (names.size === 0) return /(?!)/
  return new RegExp(`(?<![\\w-])(?:${[...names].map((n) => n.replace(/[-]/g, '\\$&')).join('|')})(?![\\w-])`)
}

/** The Web Animations API, by file and count. A stylesheet rule cannot stop it, so a use is
 *  only ever a SINGLE RUN, never a loop, and is listed. */
const ANIMATE_USES: Readonly<Record<string, number>> = {
  // The Orchestration preview's handoff packet: one run along a wire at a chapter change,
  // cancelled at unmount, and none at all under reduced motion.
  'src/renderer/components/orchestration-preview/Paths.tsx': 1,
}

/** The one module that writes a stylesheet from code; its text is read by
 *  running it, and held to the same lists. */
const STYLE_INJECTOR = 'src/renderer/utils/injectAttentionStyles.ts'

// ── A small CSS reader ──────────────────────────────────────────────────────

interface AnimDecl { file: string; selector: string; media: string | null; prop: string; value: string }
interface Sheet { decls: AnimDecl[]; keyframes: Map<string, string> }

const stripCssComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')

/** Every `animation*` declaration with the selector and media query it sits
 *  under, and every @keyframes body by name. */
export function readSheet(file: string, css: string): Sheet {
  const text = stripCssComments(css)
  const stack: string[] = []
  const decls: AnimDecl[] = []
  const keyframes = new Map<string, string>()
  let buf = ''
  const flush = (): void => {
    const m = /^\s*(animation(?:-[a-z-]+)?)\s*:\s*([\s\S]*?)\s*$/.exec(buf)
    if (m && stack.length) {
      const media = stack.filter((p) => p.startsWith('@media')).join(' ') || null
      const selector = stack.filter((p) => !p.startsWith('@')).join(' ')
      decls.push({ file, selector, media, prop: m[1], value: m[2] })
    }
    buf = ''
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '{') {
      const prelude = buf.trim().replace(/\s+/g, ' ')
      buf = ''
      const kf = /^@(?:-webkit-)?keyframes\s+(\S+)$/.exec(prelude)
      if (kf) {
        let depth = 1
        let j = i + 1
        while (j < text.length && depth > 0) {
          if (text[j] === '{') depth++
          else if (text[j] === '}') depth--
          j++
        }
        keyframes.set(kf[1], text.slice(i + 1, j - 1))
        i = j - 1
        continue
      }
      stack.push(prelude)
    } else if (c === '}') {
      flush()
      stack.pop()
    } else if (c === ';') {
      flush()
    } else {
      buf += c
    }
  }
  return { decls, keyframes }
}

/** A selector list, one selector each, spaces made single. */
const selectorsOf = (selector: string): string[] => selector.split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean)

/** How many times an `animation` shorthand or `animation-iteration-count`
 *  value runs: Infinity, a count, or 0 for none. */
export function runsOf(prop: string, value: string): number {
  const v = value.replace(/[a-z-]+\([^)]*\)/gi, ' ') // timing functions carry numbers
  if (prop === 'animation-iteration-count') return /infinite/.test(v) ? Infinity : Math.max(...v.split(',').map((x) => Number(x.trim()) || 1))
  if (prop !== 'animation') return -1
  if (/^\s*none\s*$/.test(v)) return 0
  let most = 0
  for (const part of v.split(',')) {
    if (/\binfinite\b/.test(part)) return Infinity
    const bare = part.trim().split(/\s+/).filter((t) => /^\d+(\.\d+)?$/.test(t))
    most = Math.max(most, bare.length ? Number(bare[bare.length - 1]) : 1)
  }
  return most
}

/** The JS/TS text with its comments gone (a comment may quote CSS). */
const stripJsComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1')

// ── The census ──────────────────────────────────────────────────────────────

export type SourceFiles = Map<string, string>

function walk(dir: string, out: string[]): void {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(css|ts|tsx)$/.test(e.name)) out.push(p)
  }
}

/** Every stylesheet and component under src/renderer, by repo path. */
function rendererSources(): SourceFiles {
  const files: string[] = []
  walk(RENDERER, files)
  return new Map(files.map((f) => [path.relative(ROOT, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8')]))
}

/** The stylesheet injectAttentionStyles writes, as the window has it. */
function injectedSheet(): string {
  document.getElementById('attention-pulse-styles')?.remove()
  injectAttentionStyles()
  return document.getElementById('attention-pulse-styles')?.textContent ?? ''
}

/** Each animation that runs more than once and is in no list, each inline
 *  animation, and each listed use that is gone. Empty is a pass. `injected`
 *  stands for injectAttentionStyles' sheet. */
export function censusFindings(files: SourceFiles, injected: string): string[] {
  const found: string[] = []
  const sheets: Array<[string, string]> = [...files].filter(([f]) => f.endsWith('.css'))
  const waitClass = waitClassPattern(files.get('src/renderer/styles.css') ?? '')
  sheets.push([`${STYLE_INJECTOR} (its stylesheet)`, injected])
  for (const [file, css] of sheets) {
    for (const d of readSheet(file, css).decls) {
      const runs = runsOf(d.prop, d.value)
      if (runs <= 1) continue
      for (const sel of selectorsOf(d.selector)) {
        if (runs === Infinity) {
          if (!(sel in ALLOWED_LOOPS) && !(sel in WAIT_LOOPS)) found.push(`${file}: ${sel} loops for ever (${d.prop}: ${d.value}) and is in no list`)
        } else {
          const want = ASKING_SIGNALS[sel] ?? PROGRESS_SIGNALS[sel]
          if (want === undefined) found.push(`${file}: ${sel} repeats ${runs} times and is in no list`)
          else if (want !== runs) found.push(`${file}: ${sel} repeats ${runs} times; the list says ${want}`)
        }
      }
    }
  }
  // The part's two keyframes run under their own selector and no other, and the part's loops run under their own keyframes.
  for (const [file, css] of sheets) {
    for (const d of readSheet(file, css).decls) {
      for (const [frames, only] of Object.entries(WAIT_KEYFRAMES)) {
        if (!new RegExp(`(?<![\\w-])${frames}(?![\\w-])`).test(d.value)) continue
        for (const sel of selectorsOf(d.selector)) {
          if (sel !== only) found.push(`${file}: ${sel} runs the waiting part's keyframes ${frames}, which only ${only} may`)
        }
      }
      if (runsOf(d.prop, d.value) !== Infinity) continue
      for (const sel of selectorsOf(d.selector)) {
        if (!(sel in WAIT_LOOPS)) continue
        const own = Object.entries(WAIT_KEYFRAMES).find(([, only]) => only === sel)?.[0]
        if (!own || !new RegExp(`(?<![\\w-])${own}(?![\\w-])`).test(d.value)) found.push(`${file}: ${sel} is a wait loop that does not run its own keyframes (${own ?? 'none'})`)
      }
    }
  }
  // Each Tailwind animate utility in a class list, with what is written right
  // before and after it; `.animate-pulse` (a selector in a string) is not one.
  // A use counts only as the plain class the `unfocused` rule names: a
  // variant (`motion-safe:`), an important mark, and any other animate
  // utility (bounce, an arbitrary or a custom one) are classes its selectors
  // do not match. `animate-none` is no loop, with or without a variant.
  const tailwind = /(?<![.\w-])animate-(\[[^\]]*\]|\([^)]*\)|[\w-]+)(!?)/g
  const plain = new Set(TAILWIND_LOOPS.map((s) => s.slice('.animate-'.length)))
  for (const [file, src] of files) {
    if (!/\.(ts|tsx)$/.test(file)) continue
    const code = stripJsComments(src)
    let uses = 0
    for (const m of code.matchAll(tailwind)) {
      if (m[1] === 'none') continue
      const at = m.index ?? 0
      const variant = /(?:^|[\s'"`{(])((?:[^\s'"`{}()]*:)?!?)$/.exec(code.slice(Math.max(0, at - 80), at))?.[1] ?? ''
      const whole = `${variant}${m[0]}`
      if (variant !== '' || m[2] === '!') found.push(`${file}: ${whole}: a variant or an important mark; the window rules name only the plain ${TAILWIND_LOOPS.join(', ')}`)
      else if (!plain.has(m[1])) found.push(`${file}: ${whole}: the window rules name only ${TAILWIND_LOOPS.join(', ')}; set it in a stylesheet by a class`)
      else uses++
    }
    const allowed = TAILWIND_USES[file] ?? 0
    if (uses !== allowed) found.push(`${file}: ${uses} use(s) of Tailwind's endless utilities; the list says ${allowed}`)
    const inline = [
      /\banimation(?:[A-Z][A-Za-z]*)?\s*:/, // a style object's key, or CSS text in a string
      /\banimation-[a-z-]+\s*:/, // CSS text in a string
      /@(?:-webkit-)?keyframes\b/, // a stylesheet written from code
      /\.style\.animation/, // a DOM style set from code
      /setProperty\(\s*['"`]animation/,
    ]
    // The part's classes are written in its own file only.
    if (file !== WAITING_FILE && file !== WAIT_LIST_FILE && waitClass.test(code)) found.push(`${file}: a class of the waiting part (${waitClass.exec(code)![0]}); only ${WAITING_FILE} may write it, every other wait is its component`)
    if (file === STYLE_INJECTOR) continue // read by running it, above
    for (const re of inline) {
      if (re.test(code)) found.push(`${file}: an animation set from code (${re.source}); set it in a stylesheet by a class`)
    }
    // The Web Animations API: no stylesheet reaches it, so each use is listed by file and count.
    const calls = (code.match(/\.animate\(/g) ?? []).length
    const listed = ANIMATE_USES[file] ?? 0
    if (calls !== listed) found.push(`${file}: an animation set from code (\\.animate\\(), ${calls} use(s), the list says ${listed}); set it in a stylesheet by a class`)
  }
  for (const file of Object.keys(TAILWIND_USES)) {
    if (!files.has(file)) found.push(`${file}: listed for Tailwind's endless utilities, but there is no such file`)
  }
  return found
}

let files: SourceFiles
let injected: string
let styles: string
beforeAll(() => {
  files = rendererSources()
  injected = injectedSheet()
  styles = files.get('src/renderer/styles.css') ?? ''
})

const withFile = (name: string, text: string): SourceFiles => new Map([...files, [name, text]])

describe('the motion census (#555, L1.4)', () => {
  it('every loop and repeated signal in the renderer is in a list, and no animation is set as an inline style', () => {
    expect(files.size).toBeGreaterThan(100)
    expect(censusFindings(files, injected)).toEqual([])
  })

  it('red: an animation set as an inline style (a spinner written as a fixture, as the usage index one was)', () => {
    // The file stands for a component of the renderer that draws a spinner by a style it sets itself.
    const file = 'src/renderer/components/tokenomics/IndexingFixture.tsx'
    const was = 'export const Spin = () => <svg style={{ animation: \'spin 1.4s linear infinite\' }} />\n'
    expect(censusFindings(withFile(file, was), injected).join('\n')).toMatch(/IndexingFixture\.tsx: an animation set from code/)
  })

  it('red: the working chip\'s endless pulse put back', () => {
    const mutant = `${styles}\n.working-pill { animation: working-pill-pulse 1.6s ease-in-out infinite; }\n`
    expect(censusFindings(withFile('src/renderer/styles.css', mutant), injected).join('\n'))
      .toMatch(/\.working-pill loops for ever .* and is in no list/)
  })

  it('red: the context bar\'s sweep put back', () => {
    const mutant = `${styles}\n.meter-fill.meter-active::after { animation: meter-active-sweep 1.8s ease-in-out infinite; }\n`
    expect(censusFindings(withFile('src/renderer/styles.css', mutant), injected).join('\n'))
      .toMatch(/\.meter-fill\.meter-active::after loops for ever/)
  })

  it('red: needs-you pulsing for ever, as it was', () => {
    const mutant = injected.replace(/animation: attention-pulse 2s ease-in-out \d+;/, 'animation: attention-pulse 2s ease-in-out infinite;')
    expect(mutant).not.toBe(injected)
    expect(censusFindings(files, mutant).join('\n')).toMatch(/\.attention-pulse-bg loops for ever/)
  })

  it('red: a repeated signal in no list, and a listed one with another count', () => {
    const mutant = `${styles}\n.e2e-new-signal { animation: x 1s ease 4; }\n.footer-update-pulse { animation: footer-update-pulse 1.8s ease-in-out 5; }\n`
    const out = censusFindings(withFile('src/renderer/styles.css', mutant), injected).join('\n')
    expect(out).toMatch(/\.e2e-new-signal repeats 4 times and is in no list/)
    expect(out).toMatch(/\.footer-update-pulse repeats 5 times; the list says 3/)
  })

  it('red: a Tailwind animate utility the unfocused rule does not reach, in a listed file at its listed count', () => {
    // Each keeps SettingsPage.tsx (the one file the list still names) at its one listed use,
    // so a count alone passes it; none is matched by `.animate-pulse`, `.animate-ping` or `.animate-spin`.
    const file = 'src/renderer/components/SettingsPage.tsx'
    const src = files.get(file) ?? ''
    expect(src.match(/(?<![.\w-])animate-pulse\b/g)).toHaveLength(1)
    for (const [use, why] of [
      ['motion-safe:animate-pulse', /SettingsPage\.tsx: motion-safe:animate-pulse: a variant or an important mark/],
      ['hover:animate-pulse', /SettingsPage\.tsx: hover:animate-pulse: a variant or an important mark/],
      ['animate-pulse!', /SettingsPage\.tsx: animate-pulse!: a variant or an important mark/],
      ['!animate-pulse', /SettingsPage\.tsx: !animate-pulse: a variant or an important mark/],
      ['animate-bounce', /SettingsPage\.tsx: animate-bounce: the window rules name only/],
      ['animate-[wiggle_1s_ease-in-out_infinite]', /SettingsPage\.tsx: animate-\[wiggle_1s_ease-in-out_infinite\]: the window rules name only/],
      ['animate-(--my-loop)', /SettingsPage\.tsx: animate-\(--my-loop\): the window rules name only/],
    ] as const) {
      const mutant = src.replace(/(?<![.\w-])animate-pulse\b/, use)
      expect(mutant, use).toContain(use)
      expect(censusFindings(withFile(file, mutant), injected).join('\n'), use).toMatch(why)
    }
    // Not a loop: `animate-none`, with or without a variant.
    const still = src.replace(/(?<![.\w-])animate-pulse\b/, 'animate-pulse motion-reduce:animate-none')
    expect(censusFindings(withFile(file, still), injected)).toEqual([])
  })

  it('red: a Tailwind endless utility in a file the list does not name (the Live dot as it was)', () => {
    const file = 'src/renderer/components/LogsPane.tsx'
    const was = (files.get(file) ?? '').replace('rounded-full bg-green" />', 'rounded-full bg-green animate-pulse" />')
    expect(was).toContain('bg-green animate-pulse')
    expect(censusFindings(withFile(file, was), injected).join('\n')).toMatch(/LogsPane\.tsx: 1 use\(s\) of Tailwind's endless utilities; the list says 0/)
  })

  it('red: the Web Animations API in a file the list does not name, and a second use in the listed one', () => {
    const other = 'src/renderer/components/WebviewPane.tsx'
    const was = (files.get(other) ?? '') + '\nexport const pulse = (el: HTMLElement) => el.animate([{ opacity: 0 }, { opacity: 1 }], { iterations: Infinity })\n'
    expect(censusFindings(withFile(other, was), injected).join('\n')).toMatch(/WebviewPane\.tsx: an animation set from code \(\\\.animate\\\(\), 1 use\(s\), the list says 0\)/)
    const listed = 'src/renderer/components/orchestration-preview/Paths.tsx'
    const twice = (files.get(listed) ?? '') + '\nexport const again = (el: HTMLElement) => el.animate([], 100)\n'
    expect(censusFindings(withFile(listed, twice), injected).join('\n')).toMatch(/Paths\.tsx: an animation set from code \(\\\.animate\\\(\), 2 use\(s\), the list says 1\)/)
  })

  it('the waiting part: its two loops are in WAIT_LOOPS, each under its own keyframes, and the keyframes are in the stylesheet', () => {
    expect(Object.keys(WAIT_LOOPS).sort()).toEqual(Object.values(WAIT_KEYFRAMES).sort())
    const sheet = readSheet('styles.css', styles)
    for (const [frames, sel] of Object.entries(WAIT_KEYFRAMES)) {
      expect(sheet.keyframes.has(frames), frames).toBe(true)
      const loops = sheet.decls.filter((d) => selectorsOf(d.selector).includes(sel) && runsOf(d.prop, d.value) === Infinity)
      expect(loops.length, sel).toBeGreaterThan(0)
      expect(loops.every((d) => d.value.includes(frames)), sel).toBe(true)
    }
    // The light and the digits move by transform and opacity alone: no other property is in their frames.
    for (const frames of Object.keys(WAIT_KEYFRAMES)) {
      const body = sheet.keyframes.get(frames) ?? ''
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1])
      expect(props.filter((p) => p !== 'transform' && p !== 'opacity'), frames).toEqual([])
    }
  })

  it('red: the part\'s keyframes run by a selector that is not its own', () => {
    const mutant = `${styles}\n.somewhere-else { animation: wt-run 1.6s linear infinite; }\n`
    expect(censusFindings(withFile('src/renderer/styles.css', mutant), injected).join('\n'))
      .toMatch(/\.somewhere-else runs the waiting part's keyframes wt-run, which only \.wt-light may/)
  })

  it('red: a wait loop that runs some other keyframes, and a loop of the part in no list', () => {
    const other = `${styles}\n.wt-light { animation: statusline-pending-sweep 1.6s linear infinite; }\n`
    expect(censusFindings(withFile('src/renderer/styles.css', other), injected).join('\n'))
      .toMatch(/\.wt-light is a wait loop that does not run its own keyframes \(wt-run\)/)
    const unlisted = `${styles}\n.wt-bounce { animation: statusline-pending-sweep 1s linear infinite; }\n`
    expect(censusFindings(withFile('src/renderer/styles.css', unlisted), injected).join('\n'))
      .toMatch(/\.wt-bounce loops for ever .* and is in no list/)
  })

  it('red: a class of the part written in a component that is not the part', () => {
    const file = 'src/renderer/components/LogsPane.tsx'
    const was = `${files.get(file) ?? ''}\nexport const lightClass = 'wt-light'\n`
    expect(censusFindings(withFile(file, was), injected).join('\n')).toMatch(/LogsPane\.tsx: a class of the waiting part \(wt-light\)/)
    // In the part's own file it is the part.
    const own = 'src/renderer/components/ui/Waiting.tsx'
    expect(censusFindings(withFile(own, `${files.get(own) ?? ''}\nexport const again = 'wt-light'\n`), injected)).toEqual([])
  })

  it('red: every class of the part, as its block names it, written in a component that is not the part', () => {
    const file = 'src/renderer/components/LogsPane.tsx'
    for (const cls of ['wt', 'wt--col', 'wt--edge', 'wt--block', 'wt-w--quiet', 'wt-sec', 'wt-fill', 'wt-act', 'wt-edge']) {
      const was = `${files.get(file) ?? ''}\nexport const c = '${cls}'\n`
      expect(censusFindings(withFile(file, was), injected).join('\n'), cls).toMatch(/LogsPane\.tsx: a class of the waiting part/)
    }
    // A word that only starts like one is no class of it.
    const near = `${files.get(file) ?? ''}\nexport const c = 'wtf wt_x awt'\n`
    expect(censusFindings(withFile(file, near), injected).join('\n')).not.toMatch(/a class of the waiting part/)
  })

  it('the part\'s selectors are in its one block of the stylesheet and nowhere else in it: a place styles its own wrapper, never the part', () => {
    expect(styles.replace(/\r\n/g, '\n'), 'the part\'s block starts with its comment').toContain(WAIT_BLOCK_START)
    expect(waitSelectorsOutsideBlock(styles)).toEqual([])
  })

  it('and in none of the other stylesheets of the renderer, which have no block of the part at all', () => {
    expect([...files.keys()].filter((f) => f.endsWith('.css') && f !== STYLES_FILE).length, 'the stylesheets that sit beside a page or an overlay are read').toBeGreaterThan(0)
    expect(waitSelectorsOutsideBlockIn(files)).toEqual([])
  })

  it('red: a rule of the part\'s in any other stylesheet is found, whole file outside the block; a comment is no rule', () => {
    for (const sheet of ['src/renderer/components/memory/memory-page.css', 'src/renderer/components/orchestration-preview/orchestration-preview.css', 'src/renderer/onboarding/onboarding.css', 'src/renderer/snap-overlay/snap-overlay.css']) {
      expect(files.has(sheet), sheet).toBe(true)
      const was = files.get(sheet) ?? ''
      expect(waitSelectorsOutsideBlockIn(withFile(sheet, `${was}\n.card .wt-w { padding: 4px; }\n`)), sheet).toEqual([`${sheet}: .card .wt-w`])
      expect(waitSelectorsOutsideBlockIn(withFile(sheet, `${was}\n@media (max-width: 600px) { .wt--col { display: none; } }\n`)), sheet).toEqual([`${sheet}: .wt--col`])
      expect(waitSelectorsOutsideBlockIn(withFile(sheet, `${was}\n/* the .wt-w word */\n`)), sheet).toEqual([])
    }
    // The stylesheet that holds the block keeps its block: the same rule inside it is the part, outside it is a finding.
    expect(waitSelectorsOutsideBlockIn(withFile(STYLES_FILE, `${styles}\n.card .wt-w { padding: 4px; }\n`))).toEqual([`${STYLES_FILE}: .card .wt-w`])
  })

  it('red: a rule of a place that restyles the part\'s own word or text from outside the block', () => {
    // The sheet as it should be, whatever it holds today.
    const clean = styles.replace(/^\.lg-edge \.wt-w \{[^}]*\}\r?\n/m, '').replace(/^\.lg-plain \.wt-text \{[^}]*\}\r?\n/m, '')
    expect(waitSelectorsOutsideBlock(clean)).toEqual([])
    const word = `${clean}\n.lg-edge .wt-w { padding: 6px 10px 8px; }\n`
    expect(waitSelectorsOutsideBlock(word)).toEqual(['.lg-edge .wt-w'])
    const text = `${clean}\n.lg-plain .wt-text { padding: 8px 8px 0; }\n`
    expect(waitSelectorsOutsideBlock(text)).toEqual(['.lg-plain .wt-text'])
    // A comment that names a class is no rule.
    expect(waitSelectorsOutsideBlock(`${clean}\n.row .wt:not([data-s]) { opacity: 1; }\n`)).toEqual(['.row .wt:not([data-s])'])
    expect(waitSelectorsOutsideBlock(`${clean}\n/* the .wt-w word */\n`)).toEqual([])
  })

  it('reads a shorthand\'s count past a timing function\'s numbers', () => {
    expect(runsOf('animation', 'browser-page-waiting 1s cubic-bezier(0, 0, 0.2, 1) 3')).toBe(3)
    expect(runsOf('animation', 'ping 1s cubic-bezier(0, 0, 0.2, 1) infinite')).toBe(Infinity)
    expect(runsOf('animation', 'fade-slot-in 200ms ease-out')).toBe(1)
    expect(runsOf('animation', 'none')).toBe(0)
  })
})

// ── The renderer's signals (plan section 5, L1 renderer) ────────────────────

/** The declarations of `selector`'s own rule (outside any media query). */
function ownRule(css: string, selector: string): Map<string, string> {
  const text = stripCssComments(css)
  const out = new Map<string, string>()
  const re = /([^{}]+)\{([^{}]*)\}/g
  let depth = 0
  // Walk top-level and @media blocks; a rule inside @media is skipped.
  for (let i = 0, start = 0; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}') depth--
    if (depth === 0 && text[i] === '}') {
      const block = text.slice(start, i + 1)
      start = i + 1
      if (/^\s*@/.test(block)) continue
      re.lastIndex = 0
      const m = re.exec(block)
      if (m && selectorsOf(m[1]).includes(selector)) {
        for (const d of m[2].split(';')) {
          const at = d.indexOf(':')
          if (at > 0) out.set(d.slice(0, at).trim(), d.slice(at + 1).trim())
        }
      }
    }
  }
  return out
}

/** The declarations of `selector` inside the reduced-motion media query. */
function reducedRule(css: string, selector: string): Map<string, string> {
  const text = stripCssComments(css)
  const out = new Map<string, string>()
  const media = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/g
  let m: RegExpExecArray | null
  while ((m = media.exec(text))) {
    let depth = 1
    let j = m.index + m[0].length
    const from = j
    while (j < text.length && depth > 0) {
      if (text[j] === '{') depth++
      else if (text[j] === '}') depth--
      j++
    }
    const body = text.slice(from, j - 1)
    for (const r of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selectorsOf(r[1]).includes(selector)) continue
      for (const d of r[2].split(';')) {
        const at = d.indexOf(':')
        if (at > 0) out.set(d.slice(0, at).trim(), d.slice(at + 1).trim())
      }
    }
  }
  return out
}

/** A keyframe block's declarations at `stop` (e.g. '0%', '100%'). */
function frameAt(body: string, stop: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const r of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const stops = r[1].split(',').map((s) => s.trim().replace(/^from$/, '0%').replace(/^to$/, '100%'))
    if (!stops.includes(stop)) continue
    for (const d of r[2].split(';')) {
      const at = d.indexOf(':')
      if (at > 0) out.set(d.slice(0, at).trim(), d.slice(at + 1).trim())
    }
  }
  return out
}

/** Where each signal's rule lives. */
const sheetOf = (selector: string): string => (selector === '.attention-pulse-bg' || selector === '.insights-pulse-dot' ? injected : styles)

describe('the renderer\'s signals (#555, D12 to D14)', () => {
  it('working is still: the card\'s state pill carries no animated class, and the context bar\'s sweep and the old chip\'s pulse are gone', () => {
    // Rendered through React, as the card mounts it: the state pill in its
    // working state (it took the working chip's place; review
    // finding 5). Every class on it and inside it (.st-pill, .st-mark, its
    // presence slot and its mark) is held to the stylesheet's animations.
    const Pill = CardStatePill as FunctionComponent<Parameters<typeof CardStatePill>[0]>
    const html = renderToStaticMarkup(createElement(Pill, { conn: 'local', state: 'working', agent: 'Claude' }))
    const classes = [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/))
    expect(classes).toEqual(expect.arrayContaining(['st-pill', 'st-mark']))
    expect(html).toContain('data-state="working"')
    const classesRunning = (more: number): Set<string> => new Set(readSheet('styles.css', styles).decls
      .filter((d) => runsOf(d.prop, d.value) > more)
      .flatMap((d) => selectorsOf(d.selector))
      .flatMap((s) => [...s.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((x) => x[1])))
    // Its presence slot eases in once on the change to working (.fade-slot-in,
    // a single run); nothing else on it moves, and nothing on it repeats.
    const animated = classesRunning(0)
    expect(classes.filter((c) => animated.has(c) && c !== 'fade-slot-in')).toEqual([])
    expect(classes.filter((c) => classesRunning(1).has(c))).toEqual([])
    expect(classes).not.toContain('working-pill')
    expect(styles).not.toMatch(/working-pill-pulse|meter-active-sweep|\.meter-active/)
  })

  it('needs-you: three cycles, and its first and last keyframes are the rest tint, not zero', () => {
    const sheet = readSheet(STYLE_INJECTOR, injected)
    const decl = sheet.decls.find((d) => d.selector === '.attention-pulse-bg' && d.media === null && d.prop === 'animation')
    expect(decl?.value).toMatch(/^attention-pulse /)
    expect(runsOf('animation', decl!.value)).toBe(3)
    expect(ATTENTION_PULSE_COUNT).toBe(3)
    const frames = sheet.keyframes.get('attention-pulse') ?? ''
    expect(frameAt(frames, '0%').get('opacity')).toBe(String(ATTENTION_PULSE_REST))
    expect(frameAt(frames, '100%').get('opacity')).toBe(String(ATTENTION_PULSE_REST))
    expect(ownRule(injected, '.attention-pulse-bg').get('opacity')).toBe(String(ATTENTION_PULSE_REST))
    expect(ATTENTION_PULSE_REST).toBeGreaterThan(0)
  })

  it('each asking and progress signal has its finite count, holds no frame past its end, and rests as reduced motion shows it', () => {
    for (const [sel, count] of Object.entries({ ...ASKING_SIGNALS, ...PROGRESS_SIGNALS })) {
      const css = sheetOf(sel)
      const own = ownRule(css, sel)
      const anim = own.get('animation') ?? ''
      expect(runsOf('animation', anim), `${sel}: ${anim}`).toBe(count)
      // No fill past the end: when its runs end the element shows its own style.
      expect(anim, sel).not.toMatch(/\b(forwards|both)\b/)
      // Reduced motion only stops it: what it shows then is the same own style,
      // so the rest state is the one reduced motion already gives.
      const reduced = reducedRule(css, sel)
      expect(reduced.get('animation'), `${sel} has a reduced-motion rule`).toBe('none')
      for (const [prop, value] of reduced) {
        if (prop === 'animation') continue
        expect(own.get(prop), `${sel}: reduced motion's ${prop}`).toBe(value)
      }
    }
  })

  it('the dots end where they rest: their last keyframe is their own style', () => {
    const dot = (sel: string, frames: string, css: string) => {
      const name = (ownRule(css, sel).get('animation') ?? '').split(/\s+/)[0]
      const last = frameAt(readSheet('x', css).keyframes.get(name) ?? frames, '100%')
      const own = ownRule(css, sel)
      expect(last.get('opacity') ?? '1', `${sel} last frame`).toBe(own.get('opacity') ?? '1')
    }
    for (const sel of ['.footer-update-pulse', '.browser-loading-pulse', '.browser-page-waiting']) dot(sel, '', styles)
    dot('.insights-pulse-dot', '', injected)
  })

  it('the pending meter runs about ten seconds, then rests', () => {
    const anim = ownRule(styles, '.statusline-pending-track::after').get('animation') ?? ''
    const seconds = Number(/(\d+(?:\.\d+)?)s\b/.exec(anim)?.[1])
    expect(seconds * runsOf('animation', anim)).toBeGreaterThanOrEqual(8)
    expect(seconds * runsOf('animation', anim)).toBeLessThanOrEqual(11)
  })

  it('the pending meter fades onto its rest glow when its sweeps end, never a cut', () => {
    const anim = ownRule(styles, '.statusline-pending-track::after').get('animation') ?? ''
    const parts = anim.split(',').map((p) => p.trim())
    expect(parts, anim).toHaveLength(2)
    const times = (part: string): number[] => [...part.matchAll(/(\d+(?:\.\d+)?)(ms|s)\b/g)].map((m) => Number(m[1]) / (m[2] === 'ms' ? 1000 : 1))
    const [sweep, settle] = parts
    const sweepEnds = times(sweep)[0] * runsOf('animation', sweep)
    const [settleFor, settleDelay] = times(settle)
    // It starts as the sweeps end, runs once and briefly, and fills nothing.
    expect(settleDelay).toBeCloseTo(sweepEnds, 3)
    expect(runsOf('animation', settle)).toBe(1)
    expect(settleFor).toBeGreaterThan(0)
    expect(settleFor).toBeLessThanOrEqual(0.4)
    expect(settle).not.toMatch(/\b(forwards|both|backwards)\b/)
    // From no glow onto the overlay's own style: its last frame is the rest.
    const name = settle.split(/\s+/)[0]
    const frames = readSheet('styles.css', styles).keyframes.get(name) ?? ''
    expect(frames, name).not.toBe('')
    expect(frameAt(frames, '0%').get('opacity')).toBe('0')
    const last = frameAt(frames, '100%').get('opacity')
    if (last !== undefined) expect(last).toBe(ownRule(styles, '.statusline-pending-track::after').get('opacity'))
    expect(frameAt(frames, '0%').has('transform')).toBe(false)
  })

  it('every asking signal runs 6 seconds at most (D58)', () => {
    for (const sel of Object.keys(ASKING_SIGNALS)) {
      const anim = ownRule(sheetOf(sel), sel).get('animation') ?? ''
      const m = /(\d+(?:\.\d+)?)(ms|s)\b/.exec(anim)
      const seconds = Number(m?.[1]) / (m?.[2] === 'ms' ? 1000 : 1)
      expect(seconds * runsOf('animation', anim), sel).toBeLessThanOrEqual(6)
    }
  })

  it('the allow-list and the Tailwind utilities name loops the stylesheets still set', () => {
    const all = [...files].filter(([f]) => f.endsWith('.css')).flatMap(([f, css]) => readSheet(f, css).decls)
    for (const sel of Object.keys(ALLOWED_LOOPS)) {
      expect(all.some((d) => selectorsOf(d.selector).includes(sel) && runsOf(d.prop, d.value) === Infinity), sel).toBe(true)
    }
    expect(TAILWIND_LOOPS).toEqual(['.animate-pulse', '.animate-ping', '.animate-spin'])
  })
})
