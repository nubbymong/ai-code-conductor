// The Logs page's own CSS stays on the Logs page's own parts (LOGS40, PR 1 review round).
//
// The page's block of styles.css is UNLAYERED, so any rule in it beats the utilities of a
// component the page borrows (the contexts Chip) and the classes of the transcript's own
// buttons (a tool call, a markdown block), whatever their specificity. A rule over every
// button of the page (`.lg-body button { padding: 0; border: 0 }`) once took the padding off
// the rows and the folds and the border off the chips. The base layer already gives a button
// its font, colour, no border and no fill; the page says what its own buttons need on their
// own classes. The computed styles are asserted in the built app (tests/e2e/logs-page.spec.ts);
// this reads the stylesheet's text, so it holds where no app is run.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const css = readFileSync(join(__dirname, '../../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
const START = css.indexOf('/* ---------- the Logs page (LOGS40')
const block = START < 0 ? '' : css.slice(START)

/** The rules of the page's block as [selector, declarations]. Comments and at-rules are left out. */
function rules(text: string): Array<[string, string]> {
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: Array<[string, string]> = []
  const re = /([^{}@]+)\{([^{}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(plain))) out.push([m[1].trim(), m[2].trim()])
  return out
}
const logs = rules(block).filter(([sel]) => /\.lg-/.test(sel))

describe('the Logs page\'s block of styles.css', () => {
  it('is found, and has the page\'s own classes in it', () => {
    expect(START).toBeGreaterThan(0)
    expect(logs.length).toBeGreaterThan(40)
    expect(logs.some(([s]) => s.startsWith('.lg-row'))).toBe(true)
  })

  it('has no rule over every button, link or element of the page: each selector of a rule ends on a class of the page', () => {
    // (the one rule over everything is the reduced-motion one, which only takes the transitions off)
    const bare = logs.filter(([, decl]) => !/^transition:\s*none !important;?$/.test(decl)).flatMap(([sel]) => sel.split(',').map((s) => s.trim()))
      // a selector that names a bare element or the universal selector as the thing it styles (the last compound)
      .filter((s) => {
        const last = s.replace(/:(?:is|not|where)\([^)]*\)/g, '').split(/[\s>+~]+/).filter(Boolean).pop() ?? ''
        const head = last.split(/[.#[:]/)[0]
        return head === '*' || /^(button|a|input|svg|i|b|span|div|pre|time|mark|h2|section|nav|article)$/.test(head)
      })
      // the page's own bare elements it draws itself (the outline's ticks, a match's mark, the skeleton's bars, an icon of its own)
      .filter((s) => !/^\.lg-(rail|skel|hit|find|quiet|qline|h|row|fold|state|chead|day|acts|ib|mk|tx)\b/.test(s) || /\sbutton\b|\s\*$/.test(s))
    expect(bare, 'a rule that styles every button or element under the page').toEqual([])
  })

  it('names no button reset on .lg-body, and no rule zeroes the padding or border of every button', () => {
    const body = logs.filter(([sel]) => /(^|,)\s*\.lg-body\b/.test(sel))
    for (const [sel, decl] of body) {
      expect(`${sel} { ${decl} }`).not.toMatch(/\bbutton\b[^{]*\{[^}]*\b(padding|border)\s*:\s*0/)
      expect(sel, 'a rule on .lg-body\'s buttons').not.toMatch(/\.lg-body\s+(?:button|:is\(button)/)
    }
  })

  it('keeps the padding of a row and a fold, and the focus ring to the page\'s own buttons', () => {
    const row = logs.find(([s]) => s === '.lg-row')![1]
    const fold = logs.find(([s]) => s === '.lg-fold')![1]
    expect(row).toMatch(/padding:\s*5px 10px/)
    expect(fold).toMatch(/padding:\s*0 10px/)
    const ring = logs.find(([, d]) => /outline:\s*1px dashed/.test(d))!
    expect(ring[0]).toMatch(/\.lg-row/)
    expect(ring[0]).not.toMatch(/\[tabindex\]|\(button/)
  })

  it('draws the clamp\'s More, the log region and the view switch with the page\'s own focus ring, and the switch as the mockup does (24 px, the pressed segment raised)', () => {
    const ring = logs.filter(([, d]) => /outline:\s*1px dashed/.test(d)).map(([s]) => s).join(',')
    expect(ring).toMatch(/\.lg-more/)
    expect(ring).toMatch(/\.lg-tx/)
    expect(ring).toMatch(/\.lg-vsw \.t-seg/)
    expect(logs.find(([s]) => s === '.lg-vsw')![1]).toMatch(/height:\s*24px/)
    const pressed = logs.find(([s]) => /\.lg-vsw \.t-seg\[aria-pressed="true"\]/.test(s))
    expect(pressed?.[1]).toMatch(/background-color:\s*var\(--surface-raised\)/)
  })

  it('clamps a long reply by the page\'s own line height with the mockup\'s fade, and keeps the transcript\'s own padding', () => {
    const clamp = logs.find(([s]) => /\.lg-text \[data-clamped="true"\]/.test(s))
    expect(clamp?.[1]).toMatch(/max-height:\s*calc\(var\(--lines[^)]*\) \* 20px\)/)
    expect(clamp?.[1]).toMatch(/mask-image:\s*linear-gradient\(#000 calc\(100% - 22px\), transparent\)/)
    expect(logs.find(([s]) => s === '.lg-tx')![1]).toMatch(/padding:\s*8px 20px 28px/)
  })

  it('keeps the messages in place, only unseen, while Tools or Files shows (the reader\'s place is kept), and lets the list lie over them', () => {
    const away = logs.find(([s]) => /\.lg-main\[data-away/.test(s))
    expect(away?.[1]).toMatch(/visibility:\s*hidden/)
    expect(away?.[1]).not.toMatch(/display:\s*none/)
    expect(logs.find(([s]) => s === '.lg-over')![1]).toMatch(/position:\s*absolute/)
  })
})

describe('the notice of a jump that could not be read (LOGS40 second review round)', () => {
  it('stays at the top of the scroller\'s view as the reader scrolls, over the rows, opaque', () => {
    const notice = logs.find(([s]) => s === '.lg-jumpfail')
    expect(notice?.[1]).toMatch(/position:\s*sticky/)
    expect(notice?.[1]).toMatch(/top:\s*0/)
    expect(notice?.[1]).toMatch(/z-index:\s*\d+/)
    expect(notice?.[1]).toMatch(/background(?:-color)?:\s*var\(--surface-stage\)/)
  })
})
