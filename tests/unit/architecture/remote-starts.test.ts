// What can try a machine again, and what can start a program there by itself: the proof of the machine's one owner.
//
// Why (REACH41, 2.1.3-beta.42, PR 2): a tab whose link dropped waits on ONE owner of the tries for its machine
// (src/main/remote-helper/reach.ts). A try of the owner looks (list mode) and attaches a tab by that tab's own attempt, which
// connects to the holder the tab already has; it never makes one, and never launches a program. That rests on two things this
// file pins so a later change cannot loosen them unseen:
//
//   1. TIMERS. Every setTimeout and setInterval under src/main/remote-helper is in the named list below, with its count and what
//      it is for. A timer whose callback makes a try (looks at a machine, connects, starts a holder, runs a script) is the
//      owner's own clock and no other: a callback that names one of the try-making names fails unless it is the owner's.
//   2. THE OWNER'S WAY IN. runTry is named only in reach.ts, the owner's timer is armed in one place (rearm), and the only
//      things the owner's code calls on a machine are the look (deps.look), a waiter's own attempt (w.attempt) and its
//      classify/final/gone/spent/slowed/discard words: nothing in reach.ts names a hold, a launch, a start or a send.
//
// WHAT FAILS: a timer in a file that is not in the list, or whose count differs (a new one needs a line and a reason; a removed
// one needs the number lowered); a callback of a timer in another file that names a try; reach.ts naming something that can start.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const DIR = join(ROOT, 'src', 'main', 'remote-helper')

/** Every timer under src/main/remote-helper, by file: how many, and what each is for. None of them makes a try but the owner's. */
const TIMERS: Readonly<Record<string, { count: number; why: string }>> = {
  'src/main/remote-helper/askpass.ts': { count: 2, why: 'the sign-in window\'s own waits (a prompt left unanswered; a saved password\'s refusal expiring): they only wait on the user or forget an answer' },
  'src/main/remote-helper/container.ts': { count: 2, why: 'a container step\'s own pause between two reads of one command, and the bound on one read: both inside a start the user began' },
  'src/main/remote-helper/helper-update.ts': { count: 2, why: 'the bound on one helper update the user\'s tab waits for, and the pause that lets its notice show' },
  'src/main/remote-helper/machines.ts': { count: 1, why: 'a consent token for an Add expiring (the user\'s own door)' },
  'src/main/remote-helper/reach.ts': { count: 1, why: 'THE OWNER\'S CLOCK (systemReachClock): the one timer that makes a try, armed in one place (rearm), unref\'d' },
  'src/main/remote-helper/session.ts': { count: 5, why: 'a notice terminal ending on its next turn; the bound on a tab\'s own end and on a read of its own; the tab\'s own sleep (its end\'s folder removal, bounded); a bound on one write owed to a tab: none of them attaches or starts anything' },
  'src/main/remote-helper/sign-in-dialog.ts': { count: 1, why: 'the sign-in dialog\'s own wait for the user' },
  'src/main/remote-helper/ssh-exec.ts': { count: 3, why: 'the bound on one ssh run, the close of an exec left open, and the wait for an exit after the output: all inside the one run they bound' },
}

/** Names that make a try at a machine, or start something there: a callback of a timer that is not the owner's must not name them. */
const MAKES_A_TRY = ['listKept', 'connectOnce', 'startHolder', 'holdExec', 'reconnect', 'runTry', 'attempt', 'runScript', 'openScriptStream', 'term.launch']

/** What reach.ts must never name: it attaches and looks, and nothing in it can hold, launch, start or send a program. */
const OWNER_NEVER_NAMES = ['holdExec', 'startHolder', 'term.launch', 'launchProgram', 'runScript', 'openScriptStream', 'restartSessionNow', 'startThroughHelper', 'remoteHelperPty', 'hold(']

function filesUnder(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...filesUnder(p))
    else if (e.name.endsWith('.ts')) out.push(p)
  }
  return out
}

/** The code with its comments left out (a line comment starts at the line's start or after a space, so a URL in a string stays). */
function code(src: string): string {
  return src.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
}

/** The text of each call of setTimeout or setInterval (a bare call, not a socket's own method): its arguments up to the matching paren. */
function timerCalls(src: string): string[] {
  const calls: string[] = []
  const re = /(?<![.\w])(setTimeout|setInterval)\(/g
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1
    let i = m.index + m[0].length
    let quote: string | null = null
    for (; i < src.length && depth > 0; i++) {
      const c = src[i]
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue }
      if (c === "'" || c === '"' || c === '`') { quote = c; continue }
      if (c === '(') depth++
      else if (c === ')') depth--
    }
    calls.push(src.slice(m.index, i))
  }
  return calls
}

describe('what can try a machine again, and what can start there', () => {
  const files = filesUnder(DIR).map((f) => ({ file: relative(ROOT, f).split(sep).join('/'), src: code(readFileSync(f, 'utf8')) }))

  it('every timer under src/main/remote-helper is in the named list, with its number', () => {
    const found: Record<string, number> = {}
    for (const f of files) { const n = timerCalls(f.src).length; if (n > 0) found[f.file] = n }
    const listed = Object.fromEntries(Object.entries(TIMERS).map(([f, v]) => [f, v.count]))
    expect(found, 'a new timer needs a line in TIMERS and its reason; a removed one lowers a number').toEqual(listed)
    for (const [f, v] of Object.entries(TIMERS)) expect(v.why.length, f).toBeGreaterThan(20)
  })

  it('no timer\'s callback makes a try but the owner\'s clock', () => {
    for (const f of files) {
      if (f.file.endsWith('/reach.ts')) continue
      for (const call of timerCalls(f.src)) {
        for (const name of MAKES_A_TRY) expect(call, `${f.file}: a timer's callback names ${name}`).not.toContain(name)
      }
    }
  })

  it('the owner\'s timer is armed in one place and it is the owner\'s own clock; runTry is named in reach.ts only', () => {
    const reach = files.find((f) => f.file.endsWith('/remote-helper/reach.ts'))!
    expect(reach.src.match(/clock\.setTimer\(/g), 'the owner arms its one timer in rearm').toHaveLength(1)
    expect(reach.src).toMatch(/timer = clock\.setTimer\(onFire, /)
    for (const f of files) if (!f.file.endsWith('/reach.ts')) expect(f.src, `${f.file} names runTry`).not.toMatch(/\brunTry\b/)
    // The system clock is the one timer of reach.ts, and it does not keep the app alive.
    expect(timerCalls(reach.src)).toHaveLength(1)
    expect(reach.src).toContain('t.unref?.()')
  })

  it('reach.ts names nothing that holds, launches, starts or sends a program: it looks, and attaches by a tab\'s own attempt', () => {
    const reach = files.find((f) => f.file.endsWith('/remote-helper/reach.ts'))!
    for (const name of OWNER_NEVER_NAMES) expect(reach.src, `reach.ts names ${name}`).not.toContain(name)
    // What it calls on a machine: the look the app plugged in, and a tab's own attempt.
    expect(reach.src).toMatch(/deps\.look\(/)
    expect(reach.src).toMatch(/w\.attempt\(\)/)
    // Its imports: no start path.
    const imports = [...reach.src.matchAll(/^import [^;]*? from '([^']+)'/gm)].map((m) => m[1]).sort()
    expect(imports, 'reach.ts imports the shared reach words, the helper protocol types and list mode\'s types only').toEqual(imports.filter((i) => /^(node:|os$|\.\/kept$|\.\.\/\.\.\/shared\/|\.\/ssh-exec$|\.\.\/session-helper\/protocol$)/.test(i)))
  })
})
