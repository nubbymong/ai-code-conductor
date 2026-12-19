// The quit answers nothing for the user (QWARN40, the owner's decision of 18 Dec 2026).
//
// Claude Code with background work running does not end on /exit: it asks "Background work is running" and
// waits. Issue 803's lane (QUITEXIT40) typed Enter into that question for the user, reading the tab's screen to
// decide. The owner reversed it: users end their own sessions, the close dialog lists the sessions that are working
// or hold background tasks (Tell session, Go to tab), and a close that goes on anyway asks each session to exit and
// stops what still runs at the 5 s cap. The app never types an answer into a CLI's question.
//
// WHAT IS READ: every source file under src (.ts, .tsx, .js, .cjs, .mjs), comments included: the words of the
// question and of its answer, and the quit's log tag, may not appear in the app at all, not even as a note (a note
// is how the answer comes back). The shape of ExitKey is read too: a key is what is typed and when, nothing more
// (no screen to wait for, no retry, no words for a log).
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) sources(p, out)
    else if (/\.(ts|tsx|js|cjs|mjs)$/.test(e.name)) out.push(p)
  }
  return out
}

const FILES = sources(join(ROOT, 'src'))
const rel = (p: string): string => relative(ROOT, p).split(sep).join('/')
const text = new Map(FILES.map((f) => [f, readFileSync(f, 'utf8')]))

/** The files under src that hold `needle`, as paths from the repository root. */
function holding(needle: string | RegExp): string[] {
  return FILES.filter((f) => (typeof needle === 'string' ? text.get(f)!.includes(needle) : needle.test(text.get(f)!))).map(rel)
}

describe('no file under src answers a CLI\'s question at the quit', () => {
  it('reads src (a ratchet that reads nothing proves nothing)', () => {
    expect(FILES.length).toBeGreaterThan(500)
    expect(holding('gracefulExitPty')).toContain('src/main/pty-manager.ts')
  })

  it('the question\'s title, its answer\'s words and the quit\'s log tag appear nowhere in src', () => {
    expect(holding('Exit and stop tasks'), 'the answer\'s words').toEqual([])
    expect(holding('Background work is running'), 'the question\'s title').toEqual([])
    expect(holding('[quit-keys]'), 'the quit\'s log tag for the typed answer').toEqual([])
  })

  it('the reader of the question, the screen-gated key and the capped tab\'s counts are gone', () => {
    for (const name of ['readClaudeExitQuestion', 'claudeExitQuestionTitleShown', 'noteQuitCapped', 'screenKey', 'exitTallies', 'ExitTally']) {
      expect(holding(name), name).toEqual([])
    }
  })

  it('an ExitKey is what is typed and when: `data` and `atMs`, no screen check, retry or log words', () => {
    const types = text.get(join(ROOT, 'src/main/providers/types.ts'))!
    const body = /export interface ExitKey \{([^}]*)\}/.exec(types)?.[1] ?? ''
    expect(body, 'the interface is found').not.toBe('')
    const fields = [...body.matchAll(/^\s*readonly (\w+)\??:/gm)].map((m) => m[1])
    expect(fields).toEqual(['data', 'atMs'])
  })

  it('the quit\'s key sender reads no screen: sendExitKeys holds no screenRead and no held-screen rows', () => {
    const input = text.get(join(ROOT, 'src/main/session-input/index.ts'))!
    const at = input.indexOf('export function sendExitKeys')
    expect(at).toBeGreaterThan(0)
    const send = input.slice(at, input.indexOf('\n}\n', at))
    expect(send).not.toMatch(/screenRead|HeldScreenRows|onScreen|retryAtMs/)
  })
})
