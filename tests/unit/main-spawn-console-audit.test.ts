import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

/**
 * #379, item 3 — the spawn-site audit, made executable.
 *
 * The finding from the inventory was that main is ALREADY the console-less
 * parent the issue asks for: Electron's main process has no console, so every
 * `child_process.spawn` from it is fix A by construction, and every site that
 * wants output already pipes it. Nothing needed changing.
 *
 * What needed adding is something that NOTICES if that stops being true. The
 * dangerous combination the issue names is `detached: true` (DETACHED_PROCESS)
 * on a spawn whose output someone expects to capture: the child gets no console
 * of its own, goes looking for its parent's, and — measured, matrix row 2 —
 * still bleeds while the pipe collects 0 bytes. Every `detached: true` in main
 * at #379 was paired with `stdio: 'ignore'`, i.e. "we deliberately want no
 * output from this one" (a browser, an installer), which is fine and stays
 * fine.
 *
 * So: if you add `detached: true`, you must also say `stdio: 'ignore'`. If you
 * want the output, drop `detached` — main already has no console.
 *
 * Two spawns are excepted by name (POSIX_OWN_SESSION_SPAWNS below): neither runs
 * on Windows, where `detached` is DETACHED_PROCESS; on POSIX it is setsid, and
 * each reads its answer from a piped stdout.
 */

const MAIN_DIR = path.resolve(__dirname, '../../src/main')

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(p, out)
    else if (entry.name.endsWith('.ts')) out.push(p)
  }
  return out
}

/** The `{ ... }` object literal that contains `index`, by brace matching. */
function enclosingObject(src: string, index: number): string {
  let start = index
  let depth = 0
  while (start > 0) {
    const ch = src[start]
    if (ch === '}') depth++
    else if (ch === '{') { if (depth === 0) break; depth-- }
    start--
  }
  let end = index
  depth = 0
  while (end < src.length) {
    const ch = src[end]
    if (ch === '{') depth++
    else if (ch === '}') { if (depth === 0) break; depth-- }
    end++
  }
  return src.slice(start, end + 1)
}

/** Sites in `src` that pair DETACHED_PROCESS with anything but a discarded stdio. */
function detachedWithoutIgnore(src: string, label: string): string[] {
  const offenders: string[] = []
  const re = /detached:\s*true/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) {
    // Skip prose: the runner's header explains why it never does this.
    const lineStart = src.lastIndexOf('\n', m.index) + 1
    const nl = src.indexOf('\n', m.index)
    const line = src.slice(lineStart, nl === -1 ? undefined : nl)
    if (/^\s*(\*|\/\/)/.test(line)) continue

    const obj = enclosingObject(src, m.index)
    if (!/stdio:\s*'ignore'/.test(obj)) offenders.push(`${label}: ${line.trim()}`)
  }
  return offenders
}

/** A main source's label: its path under src/main, with forward slashes on
 *  every OS, so the exception below names the same file everywhere. */
function auditLabel(file: string): string {
  return path.relative(MAIN_DIR, file).split(path.sep).join('/')
}

/**
 * The spawns allowed to pair `detached: true` with a pipe, each named by its
 * file and its exact line. The first is POSIX only: an interactive login shell's
 * question (login-shell.ts execInOwnSession), reached through the Linux
 * clipboard tool check, which returns false off Linux before it asks anything
 * (tests/unit/main/paste-linux-clipboard-tool.test.ts pins "never missing on
 * Windows or macOS, and nothing asked"), through the PATH question to fish,
 * which only a login shell outside the sh family is put (loginShellWithOwnPath:
 * null on Windows), and through login-shell.ts findInLoginShell, whose callers
 * each answer Windows before they ask: the Claude Code probe
 * (claude-cli-probe.test.ts), the CLI check (cli-check-login-shell.test.ts),
 * the Codex lookup and the resume list's node (spawn.test.ts,
 * codex-binary-path-order.test.ts), codexOperationBaseEnv
 * (process-env-path.test.ts) and nodeToolsFoundWith (node-tools-probe.test.ts).
 * So it never runs on Windows, where `detached` is
 * DETACHED_PROCESS and the #379 hazard lives. On POSIX `detached` is setsid:
 * the login shell gets a session and a process group of its own, so the
 * question's deadline can SIGKILL the whole group (killGroup,
 * process.kill(-pgid)), and stdout is piped because the answer is read from it.
 *
 * The second is the ssh the app starts for a password sign-in
 * (signInSpawnOptions in remote-helper/ssh-exec.ts, 2.1.3-beta.39). An ssh older
 * than 8.4 runs its askpass only with no terminal attached, so the app starts it
 * in a session of its own (setsid). Only a lease that says `noTerminal` gets it,
 * and the askpass broker gives that on macOS and Linux alone: its rule is off
 * on Windows (olderRule, whose default the app-platform-rules test lists), where
 * `detached` would be DETACHED_PROCESS and the #379 hazard. Its stdio is piped,
 * because the ssh's answers are read from it.
 *
 * The test "the one exception still finds its spawn, and the same line anywhere
 * else is an offender" keeps each narrow and live.
 */
const POSIX_OWN_SESSION_SPAWNS = [
  {
    file: 'login-shell.ts',
    spawn: "const child = deps.spawn(file, args, { cwd: opts.cwd, env: opts.env, detached: true, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: opts.windowsHide })",
  },
  {
    file: 'remote-helper/ssh-exec.ts',
    spawn: 'return lease?.noTerminal ? { ...own, detached: true } : own',
  },
] as const
const POSIX_OWN_SESSION_OFFENDERS: string[] = POSIX_OWN_SESSION_SPAWNS.map((s) => `${s.file}: ${s.spawn}`)

/** `offenders` with each exception taken out, once. */
function besideTheException(offenders: string[]): string[] {
  const rest = [...offenders]
  for (const own of POSIX_OWN_SESSION_OFFENDERS) {
    const at = rest.indexOf(own)
    if (at !== -1) rest.splice(at, 1)
  }
  return rest
}

describe('main-process spawn options (#379 fix A audit)', () => {
  const files = walk(MAIN_DIR)

  it('finds the main sources to audit', () => {
    expect(files.length).toBeGreaterThan(20)
  })

  it('the audit can actually fail', () => {
    // Prove the check bites before trusting a green result from it.
    const bad = "const c = spawn(exe, [], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] })\n"
    expect(detachedWithoutIgnore(bad, 'synthetic')).toHaveLength(1)

    const good = "const c = spawn(exe, [], { detached: true, stdio: 'ignore' })\n"
    expect(detachedWithoutIgnore(good, 'synthetic')).toEqual([])

    // And that prose is not mistaken for code.
    expect(detachedWithoutIgnore(' * - `detached: true` is never a fix.\n', 'synthetic')).toEqual([])
  })

  it('every `detached: true` spawn in main discards its output', () => {
    const offenders = files.flatMap((file) =>
      detachedWithoutIgnore(fs.readFileSync(file, 'utf8'), auditLabel(file)),
    )
    // A failure here means someone paired DETACHED_PROCESS with a pipe. On
    // Windows that child will still write over whatever console its parent had,
    // and the pipe will collect nothing (#379, measured matrix row 2). Either
    // drop `detached` (main has no console — that is already the fix), or say
    // `stdio: 'ignore'` and mean it.
    // The named POSIX-only exceptions (POSIX_OWN_SESSION_SPAWNS) are taken
    // out, once each; the next test keeps each narrow and live.
    expect(besideTheException(offenders)).toEqual([])
  })

  it('the one exception still finds its spawn, and the same line anywhere else is an offender', () => {
    // Each cannot outlive the code: the audit run on its file finds exactly
    // that spawn, so a change to the spawn, or its removal, turns this red.
    for (const exception of POSIX_OWN_SESSION_SPAWNS) {
      const offender = `${exception.file}: ${exception.spawn}`
      const own = files.find((file) => auditLabel(file) === exception.file)
      expect(own, `${exception.file} is still in main`).toBeDefined()
      const ownSrc = own ? fs.readFileSync(own, 'utf8') : ''
      const found = detachedWithoutIgnore(ownSrc, exception.file)
      expect(found).toEqual([offender])
      expect(besideTheException(found)).toEqual([])

      // The same line pasted into any other main file, or into a new file whose
      // name starts with the excepted one or whose path ends with it, is still an
      // offender.
      const pasted = `  ${exception.spawn}\n`
      const others = [
        ...files.map(auditLabel).filter((label) => label !== exception.file),
        exception.file.replace(/\.ts$/, '-copy.ts'),
        `remote/${exception.file}`,
      ]
      expect(others.length).toBeGreaterThan(20)
      for (const label of others) {
        expect(besideTheException(detachedWithoutIgnore(pasted, label)), label).toEqual([`${label}: ${exception.spawn}`])
      }

      // And a second copy in the excepted file itself is an offender too.
      expect(besideTheException(detachedWithoutIgnore(ownSrc + pasted, exception.file))).toEqual([offender])
    }
  })

  it('the captured runner never acquires a shell or a detached child', () => {
    const src = fs.readFileSync(path.join(MAIN_DIR, 'gui-exe-runner.ts'), 'utf8')
    // Just the options object of THAT call. Slicing to end-of-file would let a
    // comment anywhere below satisfy `toContain` (review MINOR-6).
    const at = src.indexOf('child = spawn(')
    expect(at).toBeGreaterThan(-1)
    const opts = enclosingObject(src, src.indexOf('stdio:', at))

    expect(opts).toContain('shell: false')
    expect(opts).toContain('detached: false')
    expect(opts).toContain("stdio: ['ignore', 'pipe', 'pipe']")
    expect(opts).not.toContain('shell: true')
  })

  it('the captured runner never sets windowsHide (#379 BLOCKER-1)', () => {
    // CREATE_NO_WINDOW is matrix row 3: the child gets its OWN invisible
    // console, freopen("CONOUT$") lands there, and the pipes capture 0 bytes.
    // The runner's unit test asserts the absence at the call; this asserts it in
    // the source, because "belt and braces" in a review comment is how it got
    // there the first time.
    const src = fs.readFileSync(path.join(MAIN_DIR, 'gui-exe-runner.ts'), 'utf8')
    const at = src.indexOf('child = spawn(')
    const opts = enclosingObject(src, src.indexOf('stdio:', at))
    // Allowed in a comment (the file explains at length why it is absent);
    // never as a property.
    expect(opts).not.toMatch(/^\s*windowsHide\s*:/m)
  })
})
