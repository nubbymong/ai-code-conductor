// The Account usage page's start seams are wired into the app
// (nubbymong/aicc_planning#444): main sets the duplicate / wrong-account check
// to the same cross-check the page's banners read. Since #509 the usage path
// renews no sign-in: no renewal route is wired at all, and Claude Code's
// `claude auth status` (readClaudeCliAuth) is not run for the usage page.
// Nothing there runs `claude -p`, which would bill a model call.
//
// Read from the source: the start sequence runs inside Electron's ready
// handler, which no unit test here starts; the behaviour itself is pinned in
// tests/unit/account-usage-no-renewal.test.ts and the probe's own arguments in
// tests/unit/claude-cli-auth-read.test.ts.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/** A source file with its comments taken out (a line comment, a block comment). */
function code(rel: string): string {
  return fs.readFileSync(path.join(__dirname, '..', '..', '..', rel), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/[ \t]\/\/ .*$/gm, '')
}

/** The argument text of the first call to `name(`. */
function argsOf(src: string, name: string): string {
  const at = src.indexOf(`${name}(`)
  expect(at, `${name}( is called`).toBeGreaterThanOrEqual(0)
  const open = at + name.length
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')' && --depth === 0) return src.slice(open + 1, i)
  }
  throw new Error('unbalanced call')
}

const index = code('src/main/index.ts')

describe('the usage page start seams are wired at start', () => {
  // #509: the app renews no sign-in, so main wires no renewal route and the
  // usage module offers none.
  it('no renewal route is wired, and main does not import the status probe for the usage page', () => {
    expect(index).not.toMatch(/setClaudeCliRenewal/)
    expect(index).not.toMatch(/readClaudeCliAuth/)
    expect(code('src/main/usage/account-usage.ts')).not.toMatch(/setClaudeCliRenewal|readClaudeCliAuth|claude-cli-auth/)
  })

  it('the sign-in problem check is the blocking one (active, signed-in twins only), from the panel\'s own cross-check', () => {
    const arg = argsOf(index, 'setClaudeSignInProblem')
    expect(arg.replace(/\s+/g, '')).toBe('(profileId)=>readClaudeSignInProblem(profileId)')
  })

  // nubbymong/aicc_planning#509: the page's pass over every account reads the
  // sign-in files once, through the same cross-check.
  it('the sign-in problem check for a whole pass is the same cross-check, read once', () => {
    const arg = argsOf(index, 'setClaudeSignInProblems')
    expect(arg.replace(/\s+/g, '')).toBe('()=>readClaudeSignInProblems()')
  })

  it('all are set beside the usage page\'s other start seam, before the window\'s handlers', () => {
    const allowed = index.indexOf('setClaudeAccountDataAllowed(')
    expect(allowed).toBeGreaterThan(0)
    expect(index.indexOf('setClaudeSignInProblem(')).toBeGreaterThan(allowed)
    expect(index.indexOf('setClaudeSignInProblems(')).toBeGreaterThan(allowed)
    // 2.1.3-beta.34: the token-usage tracker's handlers, the anchor here
    // before, are gone with the tracker; the window's handlers start there.
    const handlers = index.indexOf('registerPtyHandlers(getWindow)')
    expect(handlers).toBeGreaterThan(0)
    expect(index.indexOf('setClaudeSignInProblem(')).toBeLessThan(handlers)
    expect(index.indexOf('setClaudeSignInProblems(')).toBeLessThan(handlers)
  })
})

describe('no `claude -p` on the usage path or the status probe', () => {
  const PRINT = /['"`](?:-p|--print)['"`]/

  it('the usage module and the status probe pass no -p / --print argument', () => {
    expect(code('src/main/usage/account-usage.ts')).not.toMatch(PRINT)
    expect(code('src/main/account-web/claude-cli-auth.ts')).not.toMatch(PRINT)
  })

  it('the status probe runs `auth status` and nothing else', () => {
    const probe = code('src/main/account-web/claude-cli-auth.ts')
    const runs = [...probe.matchAll(/\[\s*'auth'\s*,\s*'([a-z-]+)'\s*\]/g)].map((m) => m[1])
    expect(runs.length).toBeGreaterThan(0)
    // The status probe and the sign-out's own command; never a model call.
    expect(new Set(runs)).toEqual(new Set(['status', 'logout']))
  })
})
