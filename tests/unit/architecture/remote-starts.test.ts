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
// PR 3 (what STARTS a program, the proofs (a) and (c); (b) is above):
//   3. (a) THE HOLD. The exec that holds a session (holdExec, which can make a holder and so a launch) has one caller, startHolder; startHolder has
//      one caller; and the first statement of startHolder is the guard that turns a start that only attaches (attachOnly) into an attach.
//      No driver under src/main/remote-helper sets restartsWhenLost: nothing here makes a tab start again by itself on this computer's rule.
//   4. (c) THE WINDOW'S WAYS. Every file that calls restartSessionNow, restartPartnerNow or remountSession, or uses useRestartSession,
//      is in a list with ONE of three reasons: the user's press; it carries on the start the user made before any try failed; this
//      computer only. A file that is not listed fails, and so does a listed file that no longer does it.
//
// WHAT FAILS: a timer in a file that is not in the list, or whose count differs (a new one needs a line and a reason; a removed
// one needs the number lowered); a callback of a timer in another file that names a try; reach.ts naming something that can start;
// a second caller of holdExec or startHolder; the guard moved off the first line; a file that restarts a tab for no listed reason.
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
  'src/main/remote-helper/machine-limits.ts': { count: 1, why: 'the one wait of a machine\'s own reading of its limits (PARI42 PR 9): armed for the earliest time a run may be due and never for more than a minute at a time (reach.ts\'s own cap), unref\'d, cleared when none is; it only looks at tabs already connected and asks their holders over those connections, so it makes no try at a machine and starts no session' },
  'src/main/remote-helper/machines.ts': { count: 1, why: 'a consent token for an Add expiring (the user\'s own door)' },
  'src/main/remote-helper/reach.ts': { count: 1, why: 'THE OWNER\'S CLOCK (systemReachClock): the one timer that makes a try, armed in one place (rearm), unref\'d' },
  'src/main/remote-helper/session.ts': { count: 5, why: 'a notice terminal ending on its next turn; the bound on a tab\'s own end and on a read of its own; the tab\'s own sleep (its end\'s folder removal, bounded); a bound on one write owed to a tab: none of them attaches or starts anything' },
  'src/main/remote-helper/signals.ts': { count: 1, why: 'a tab\'s one wait for a status line that shows anything (PARI42 PR 6, D35): it only tells the strip that no limits are coming, makes no try at a machine, is unref\'d, and is cancelled by a status line that shows anything, a hook event that names its conversation, the tab\'s end and a stop' },
  'src/main/remote-helper/sign-in-dialog.ts': { count: 1, why: 'the sign-in dialog\'s own wait for the user' },
  'src/main/remote-helper/ssh-exec.ts': { count: 3, why: 'the bound on one ssh run, the close of an exec left open, and the wait for an exit after the output: all inside the one run they bound' },
}

/** Names that make a try at a machine, or start something there: a callback of a timer that is not the owner's must not name them. */
const MAKES_A_TRY = ['listKept', 'connectOnce', 'startHolder', 'holdExec', 'reconnect', 'runTry', 'attempt', 'runScript', 'openScriptStream', 'term.launch']

/** What reach.ts must never name: it attaches and looks, and nothing in it can hold, launch, start or send a program. */
const OWNER_NEVER_NAMES = ['holdExec', 'startHolder', 'term.launch', 'launchProgram', 'runScript', 'openScriptStream', 'restartSessionNow', 'startThroughHelper', 'remoteHelperPty', 'hold(']

function filesUnder(dir: string, withTsx = false): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...filesUnder(p, withTsx))
    else if (e.name.endsWith('.ts') || (withTsx && e.name.endsWith('.tsx'))) out.push(p)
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

// ── PR 3 (a): the hold ─────────────────────────────────────────────────────

/** The text of the body of the method or function whose header starts at `header`: from its opening brace to the matching one. */
function bodyOf(src: string, header: string): string {
  const at = src.indexOf(header)
  expect(at, `${header} is in the file`).toBeGreaterThanOrEqual(0)
  const open = src.indexOf('{', src.indexOf(')', at) + 1)
  let depth = 0
  let quote: string | null = null
  for (let i = open; i < src.length; i++) {
    const c = src[i]
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue }
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) return src.slice(open + 1, i) }
  }
  throw new Error(`no end to ${header}`)
}

describe('what starts a program there (REACH41 PR 3, proof a)', () => {
  const session = code(readFileSync(join(DIR, 'session.ts'), 'utf8'))

  it('holdExec has one caller, startHolder, and startHolder has one caller', () => {
    expect(session.match(/\bthis\.holdExec\(/g), 'one call of holdExec').toHaveLength(1)
    expect(bodyOf(session, 'private async startHolder(')).toMatch(/\bthis\.holdExec\(/)
    expect(session.match(/\bthis\.startHolder\(/g), 'one call of startHolder').toHaveLength(1)
    // Nothing else under src/main/remote-helper names either: not the owner of the tries, not a window-facing door.
    for (const f of filesUnder(DIR)) {
      if (f.endsWith(`${sep}session.ts`)) continue
      expect(code(readFileSync(f, 'utf8')), relative(ROOT, f)).not.toMatch(/\b(holdExec|startHolder)\b/)
    }
  })

  it('the first statement of startHolder is the guard: a start that only attaches never holds, launches or ends anything', () => {
    const body = bodyOf(session, 'private async startHolder(').trimStart()
    expect(body.startsWith('if (this.attachOnly) return this.attachKept(sid)'), 'the guard is the first statement').toBe(true)
    // What it calls instead: a list and an attach.
    const attach = bodyOf(session, 'private async attachKept(')
    expect(attach).toMatch(/\bmachineHolds\(/)
    // (A call, not a word: its log line says nothing is launched.)
    for (const name of ['holdExec', 'launch', 'startHolder', 'endHolder', 'end', 'send', 'runScript']) expect(attach, `attachKept calls ${name}`).not.toMatch(new RegExp(`\\b${name}\\(`))
    // And a tab it applies to holds nothing of an account folder behind the user's back.
    expect(session).toMatch(/if \(this\.attachOnly\)[^\n]*refreshAccountFolder|!this\.attachOnly[^\n]*refreshAccountFolder|attachOnly[^\n]*\n[^\n]*refreshAccountFolder/)
  })

  it('no driver under src/main/remote-helper makes a tab start again by itself (restartsWhenLost is this computer\'s held tabs\' alone)', () => {
    for (const f of filesUnder(DIR)) expect(code(readFileSync(f, 'utf8')), relative(ROOT, f)).not.toMatch(/\brestartsWhenLost\b/)
  })

  it('the push of the window\'s view uses the owner\'s clock and no timer of its own', () => {
    const push = code(readFileSync(join(DIR, 'reach-push.ts'), 'utf8'))
    expect(timerCalls(push)).toEqual([])
    expect(push).toMatch(/deps\.clock\.setTimer\(/)
    // Calls, not words (a state is called reconnecting): it asks nothing of a machine and starts nothing.
    for (const name of [...MAKES_A_TRY, ...OWNER_NEVER_NAMES].map((n) => n.replace(/\($/, ''))) expect(push, `reach-push.ts calls ${name}`).not.toMatch(new RegExp(`(^|[^\\w])${name.replace('.', '\\.')}\\(`))
  })
})

// ── PR 3 (c): the window's ways to start a tab again ───────────────────────

const WHY_RESTARTS = ['press', 'carries on the start the user made before any try failed', 'this computer only'] as const
type WhyRestarts = (typeof WHY_RESTARTS)[number]

/** Every file under src that calls a restart of a tab (or mounts it again), and why it may. */
const RESTARTS: Readonly<Record<string, WhyRestarts>> = {
  'src/renderer/components/HostSignInNotice.tsx': 'press',
  'src/renderer/components/SessionHeader.tsx': 'press',
  'src/renderer/components/SwitchAccountChoice.tsx': 'press',
  'src/renderer/components/TerminalView.tsx': 'press',
  'src/renderer/components/switch-account/SwitchMenu.tsx': 'press',
  'src/renderer/hooks/useSandboxNotice.ts': 'press',
  'src/renderer/hooks/useSwitchAccount.ts': 'press',
  'src/renderer/lib/conversationNotFoundToast.ts': 'press',
  'src/renderer/lib/remoteProgramRestart.ts': 'press',
  'src/renderer/lib/restartRun.ts': 'press',
  'src/renderer/lib/routeStateToast.ts': 'press',
  // The one place a machine's set-up runs from: it restarts the sessions that waited, after the person's press.
  'src/renderer/stores/machineSetupStore.ts': 'press',
  'src/renderer/utils/keptLink.ts': 'press',
  'src/renderer/utils/reachToast.ts': 'press',
  'src/renderer/utils/startedWithoutAppTools.ts': 'press',
  // 2.1.3-beta.42 (REACH41 PR 4): after a try of the app's own failed (a wait on the owner) it carries on only by attaching (attachOnly): narrower than
  // this reason, so it keeps it; the update test below proves the narrowing.
  'src/renderer/utils/helperUpdate.ts': 'carries on the start the user made before any try failed',
  'src/renderer/utils/heldTerminalLost.ts': 'this computer only',
}

/** The files of src/main that send the window the helper update notice, the one message that makes it start a tab again: updated, and again. */
const MAIN_SENDERS = ['src/main/remote-helper/helper-update.ts', 'src/main/remote-helper/index.ts']
const sendersOf = (files: ReadonlyArray<{ file: string; src: string }>): string[] => files.filter((f) => /\bIPC\.REMOTE_HELPER_UPDATE\b/.test(f.src)).map((f) => f.file).sort()

describe('what in the window starts a tab again (REACH41 PR 3, proof c)', () => {
  const NAMES = /\b(restartSessionNow|restartPartnerNow|remountSession|useRestartSession)\b/
  const found: string[] = []
  for (const f of filesUnder(join(ROOT, 'src'), true)) {
    const rel = relative(ROOT, f).split(sep).join('/')
    if (rel === 'src/renderer/hooks/useRestartSession.ts') continue
    if (NAMES.test(code(readFileSync(f, 'utf8')))) found.push(rel)
  }

  it('every file that restarts a tab is listed with its reason, and every listed file still does', () => {
    expect(found.sort(), 'a new way to start a tab again needs a line here and one of the three reasons').toEqual(Object.keys(RESTARTS).sort())
    for (const [file, why] of Object.entries(RESTARTS)) expect(WHY_RESTARTS, file).toContain(why)
  })

  it('the main process asks the window to start a tab again by one channel only, the helper update notice, from the two files that carry on a start', () => {
    // The helper update's notice (HelperUpdateNotice: 'updated' and 'again') is the one thing main sends that makes the window run a tab's own
    // start again; it carries on the start the user made (helperUpdate.ts, listed above). A third sender fails here until it is listed with a reason.
    const main = filesUnder(join(ROOT, 'src', 'main')).map((f) => ({ file: relative(ROOT, f).split(sep).join('/'), src: code(readFileSync(f, 'utf8')) }))
    expect(sendersOf(main), 'a new sender of the helper update notice needs a line here and a reason').toEqual(MAIN_SENDERS)
  })

  // 2.1.3-beta.42 (REACH41 PR 4): a helper update that WAITED for its machine (the user was not watching) carries on only by attaching.
  it('an update that waited on the owner says updated with attachOnly, and the window\'s restart that follows only attaches', () => {
    const upd = code(readFileSync(join(ROOT, 'src/main/remote-helper/helper-update.ts'), 'utf8'))
    // The one place the update's 'updated' is sent is the closure that adds attachOnly when it is told it carried (after a wait) or the spawn was attach-only.
    expect((upd.match(/state: 'updated'/g) ?? []).length, 'one place says updated').toBe(1)
    expect(upd).toMatch(/state: 'updated', \.\.\.\(carried \|\| opts\.attachOnly === true \? \{ attachOnly: true as const \} : \{\}\)/)
    // Called with carried=true after the owner's wait, and with false only for the round the user watched.
    expect((upd.match(/updated\(true\)/g) ?? []).length, 'after a wait').toBe(1)
    expect((upd.match(/updated\(false\)/g) ?? []).length, 'the first round').toBe(1)
    const win = code(readFileSync(join(ROOT, 'src/renderer/utils/helperUpdate.ts'), 'utf8'))
    expect(win).toMatch(/startAgain\(n\.sessionId, deps, n\.state === 'updated' && n\.attachOnly === true\)/)
  })

  it('the check sees a sender that is not listed (a planted file is found)', () => {
    const planted = { file: 'src/main/planted.ts', src: 'win.webContents.send(IPC.REMOTE_HELPER_UPDATE, { sessionId, state: "again" })' }
    expect(sendersOf([planted])).toEqual(['src/main/planted.ts'])
    expect(sendersOf([{ file: 'src/main/quiet.ts', src: 'win.webContents.send(IPC.REMOTE_REACH, view)' }])).toEqual([])
  })
})
