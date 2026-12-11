/**
 * 2.1.3-beta.34 (lane PX): the reading both e2e specs that start a real Claude
 * Code wait on before they type, tests/e2e/helpers/claude-ready.ts. Since lane
 * NS every local tab starts with --name, and Claude Code 2.1.332 draws that name
 * at the right end of the prompt box's top border; the paste spec read a plain
 * top rule only and waited out its whole start on both runners (run
 * 48735509319), and the Snap spec's readiness check was the same plain-rule
 * read. Neither e2e runs on this repo's own computers, so this runs the reading
 * as the specs do (rows trimmed of trailing space, joined with line feeds):
 *
 *  - on screens Claude Code 2.1.332 really drew: the recordings under
 *    tests/fixtures/b32-capture/ (a plain top rule, and names at every length
 *    from far past the row to just short of it, at 80 and 120 columns);
 *  - on the shapes that must not read as at rest;
 *  - on the old plain-rule reading (the Snap spec's CLAUDE_READY_RE before this
 *    lane), which here misses every named border, so a named screen that reads
 *    as at rest is the helper's doing, not a screen that happens to be easy;
 *  - on the two specs' source: both import the helper, neither draws its own
 *    rule reading again, so they cannot drift apart a second time.
 *
 * Touches no file: it only reads the recordings and the two specs.
 */
import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { claudePromptBox, claudeScreenAtRest } from '../e2e/helpers/claude-ready'

const ROOT = path.resolve(__dirname, '..', '..')
const CAPTURE = path.join(ROOT, 'tests', 'fixtures', 'b32-capture')

/** The Snap spec's reading before this lane: a plain rule, the pointer row, a plain rule. */
const PLAIN_RULE_ONLY = /(?:^|\n) {0,2}─{8,} *\n {0,2}[❯>](?: [^\n]*)?\n {0,2}─{8,}/u

/** A recorded screen as the specs read it: the DOM renderer's rows, no-break spaces plain, trailing space trimmed. */
const asSpecsRead = (screen: string): string => screen.split('\n').map((r) => r.replace(/ /g, ' ').replace(/\s+$/, '')).join('\n')

interface Recorded { file: string; mark: string; screen: string }
function recorded(dir: string, filter: (file: string) => boolean, marks: string[]): Recorded[] {
  const out: Recorded[] = []
  for (const file of fs.readdirSync(path.join(CAPTURE, dir)).filter((f) => f.endsWith('.json') && filter(f)).sort()) {
    const rec = JSON.parse(fs.readFileSync(path.join(CAPTURE, dir, file), 'utf8')) as { events: Array<{ ev: string; label?: string; screen?: string }> }
    for (const mark of marks) {
      const ev = rec.events.find((e) => e.ev === 'mark' && e.label === mark)
      if (ev?.screen) out.push({ file: `${dir}/${file}`, mark, screen: asSpecsRead(ev.screen) })
    }
  }
  return out
}

const NAMED = [
  ...recorded('linux-x64-border-name', (f) => f.startsWith('border-'), ['ready-empty', 'ready-typed']),
  ...recorded('linux-x64-border-fit', (f) => f.startsWith('border-fit-'), ['ready-empty', 'ready-typed']),
]
const PLAIN = recorded('linux-x64', (f) => f === 'f13-claude-120.json' || f === 'f15-claude-80.json' || f === 'f15-claude-120.json', ['ready'])

const rule = (n: number): string => '─'.repeat(n)
const POINTER = '❯'

describe('Claude Code at rest, on screens 2.1.332 really drew', () => {
  it('reads the recordings it is checked against', () => {
    expect(NAMED.length).toBeGreaterThanOrEqual(40)
    expect(PLAIN.length).toBe(3)
  })

  it('reads a plain top rule as at rest (as before)', () => {
    for (const r of PLAIN) {
      expect(claudePromptBox(r.screen), `${r.file} ${r.mark}`).toBe(true)
      expect(claudeScreenAtRest(r.screen), `${r.file} ${r.mark}`).toBe(true)
      expect(PLAIN_RULE_ONLY.test(r.screen), `${r.file} ${r.mark}`).toBe(true)
    }
  })

  it('reads a top border that carries the session\'s name as at rest, at every length recorded', () => {
    for (const r of NAMED) {
      expect(claudePromptBox(r.screen), `${r.file} ${r.mark}`).toBe(true)
      expect(claudeScreenAtRest(r.screen), `${r.file} ${r.mark}`).toBe(true)
    }
  })

  it('is red with the plain-rule-only reading: it reads no named border', () => {
    const missed = NAMED.filter((r) => !PLAIN_RULE_ONLY.test(r.screen))
    expect(missed.length).toBe(NAMED.length)
  })

  it('reads the same recorded screen as busy once a turn says it runs', () => {
    for (const r of [...NAMED.slice(0, 6), ...PLAIN]) {
      const busy = `${r.screen}\n  · Thinking… (esc to interrupt)`
      expect(claudePromptBox(busy), r.file).toBe(true)
      expect(claudeScreenAtRest(busy), r.file).toBe(false)
    }
  })
})

describe('Claude Code at rest, on drawn shapes', () => {
  const name = ' Paste Claude '
  const cases: Array<[string, string, boolean]> = [
    ['a plain top rule (beta.33 shape)', `${rule(80)}\n${POINTER}\n${rule(80)}\n  ? for shortcuts`, true],
    ['a plain top rule, the ASCII pointer', `${rule(80)}\n>\n${rule(80)}\n  ? for shortcuts`, true],
    ['a plain top rule, rows two columns in', `  ${rule(60)}\n  ${POINTER}\n  ${rule(60)}`, true],
    ['a named top rule, a placeholder at the prompt', `${rule(60)}${name}${rule(1)}\n${POINTER} Try "fix lint errors"\n${rule(80)}`, true],
    ['a named top rule, up to three rules after the name', `${rule(60)}${name}${rule(3)}\n${POINTER}\n${rule(80)}`, true],
    ['a named top rule, the name at the row\'s start', `${name}${rule(1)}\n${POINTER}\n${rule(80)}`, true],
    ['the box lower on a screen with history above it', `some earlier output\n\n${rule(60)}${name}${rule(1)}\n${POINTER}\n${rule(80)}\n  ? for shortcuts`, true],
    ['a named top rule, a turn running (esc to interrupt)', `· Thinking… (esc to interrupt)\n${rule(60)}${name}${rule(1)}\n${POINTER}\n${rule(80)}`, false],
    ['a plain top rule, a turn running', `· Thinking… (esc to interrupt)\n${rule(80)}\n${POINTER}\n${rule(80)}`, false],
    ['a title in the middle of the top rule', `${rule(60)} title in the middle ${rule(20)}\n${POINTER}\n${rule(80)}`, false],
    ['no prompt row between the rules', `${rule(60)}${name}${rule(1)}\n  some text\n${rule(80)}`, false],
    ['a pointer with no space before its text', `${rule(60)}${name}${rule(1)}\n${POINTER}x\n${rule(80)}`, false],
    ['a blank row between the top rule and the prompt', `${rule(60)}${name}${rule(1)}\n\n${POINTER}\n${rule(80)}`, false],
    ['no bottom rule', `${rule(60)}${name}${rule(1)}\n${POINTER}\n  ? for shortcuts`, false],
    ['a short run of rules', `${rule(7)}\n${POINTER}\n${rule(80)}`, false],
    ['a trust folder question', 'Do you trust the files in this folder?\n  1. Yes, I trust this folder\n  2. No, exit', false],
    ['an empty screen', '', false],
  ]
  for (const [what, screen, want] of cases) {
    it(`${want ? 'reads' : 'does not read'} ${what} as at rest`, () => {
      expect(claudeScreenAtRest(screen)).toBe(want)
    })
  }

  it('reads the prompt box without the turn check (what the first-screen answer waits on)', () => {
    const busy = `· Thinking… (esc to interrupt)\n${rule(60)} Paste Claude ${rule(1)}\n${POINTER}\n${rule(80)}`
    expect(claudePromptBox(busy)).toBe(true)
    expect(claudePromptBox('Press Enter to continue')).toBe(false)
  })
})

describe('the two specs share the reading', () => {
  const read = (file: string): string => fs.readFileSync(path.join(ROOT, 'tests', 'e2e', file), 'utf8')
  const rulePatterns = [/CLAUDE_READY_RE/, /CLAUDE_PROMPT_ROW_RE/, /CLAUDE_BOTTOM_RULE_RE/, /\\u2500\{8,\}/, /─\{8,\}/, /TOP_BORDER_ROW_RE/]

  for (const spec of ['paste-unix.spec.ts', 'snap-windows.spec.ts']) {
    it(`${spec} imports the helper and draws no rule reading of its own`, () => {
      const src = read(spec)
      expect(src).toContain("from './helpers/claude-ready'")
      for (const p of rulePatterns) expect(p.test(src), `${spec} still holds ${p}`).toBe(false)
    })
  }

  it('the helper reads the top border by the product\'s own rule', () => {
    expect(read(path.join('helpers', 'claude-ready.ts'))).toContain("import { TOP_BORDER_ROW_RE } from '../../../src/shared/claude-screen'")
  })
})
