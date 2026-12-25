// 2.1.3-beta.18 section 4 (ADR-030 component rows 3 and
// 14): the session input module's doors type a session through the run screen
// its provider's REAL package offers (SessionProvider.runScreen), and a
// provider with no member for a door takes nothing there. The door tests
// register stand-ins built from the packages' parts (CLAUDE_RUN_SCREEN, or
// codexDoorMembers over a fake), so none of them would see a package that
// stopped offering its members: every prompt button, broadcast, canvas
// marker, Watchdog retry and Alt+V image into that provider's sessions would
// then be not taken and type nothing, with every door test still green. This
// holds the real packages to their door members:
//  - Claude Code: retry, prompt, marker and clipboard; no ask (Ask Conductor
//    runs on Codex) and no submit (main reads no Claude Code screen).
//  - Codex: retry, prompt, marker, clipboard and ask.
// Since 2.1.3-beta.22 (ADR-032) neither offers `image`,
// the door member that pasted a saved image's path: it went with the path
// route, and `clipboard` (2.1.3-beta.21, the CLI's own clipboard paste) is
// the picture's door. Red with either package's `image` member put back.
//
// Mutants this must catch: the Claude Code package's
// `readonly runScreen = CLAUDE_RUN_SCREEN` deleted; the Codex package's
// `...codexDoorMembers(CODEX_SCREEN_PRIMITIVES)` spread dropped. Red under
// each (shown on b3a0d2f4), green on the code.
import { describe, it, expect, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '/mock/userData', getAppPath: () => process.cwd(), on: () => {} },
  BrowserWindow: { getAllWindows: () => [] },
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
}))

const { ClaudeProvider } = await import('../../../src/main/providers/claude')
const { CodexProvider } = await import('../../../src/main/providers/codex')

/** The door members a run screen offers, as functions, in a fixed order. */
const DOORS = ['retry', 'prompt', 'marker', 'clipboard', 'ask'] as const
function doorsOf(screen: unknown): string[] {
  const s = (screen ?? {}) as Record<string, unknown>
  return DOORS.filter((door) => typeof s[door] === 'function')
}
/** The members the path route had (2.1.3-beta.17 C6 and X1.2), deleted in 2.1.3-beta.22. */
const pathMembers = (screen: unknown): unknown[] => {
  const s = (screen ?? {}) as Record<string, unknown>
  return [s.image, s.submitImage]
}

describe('the real packages offer the doors\' members', () => {
  it('Claude Code: retry, prompt, marker and clipboard; no ask and no submit', () => {
    const screen = new ClaudeProvider().runScreen
    expect(screen).toBeDefined()
    expect(doorsOf(screen)).toEqual(['retry', 'prompt', 'marker', 'clipboard'])
    expect(screen?.ask).toBeUndefined()
    expect(screen?.submit).toBeUndefined()
  })

  it('Codex: retry, prompt, marker, clipboard and ask', () => {
    const screen = new CodexProvider().runScreen
    expect(screen).toBeDefined()
    expect(doorsOf(screen)).toEqual(['retry', 'prompt', 'marker', 'clipboard', 'ask'])
  })

  // TYPE44 (2.1.3-beta.44): how a CLI's prompt is given a text, for the door that types and submits nothing.
  it('Codex says how its prompt is given a text (typedText); Claude Code takes every text as written', () => {
    const screen = new CodexProvider().runScreen
    expect(screen?.typedText?.('/demo/notes is a folder')).toBe(' /demo/notes is a folder')
    expect(screen?.typedText?.('/status page is wrong')).toBe('/status page is wrong')
    expect(screen?.typedText?.('read /demo/notes')).toBe('read /demo/notes')
    expect(new ClaudeProvider().runScreen?.typedText).toBeUndefined()
  })

  it('neither offers the path route\'s image members any more (2.1.3-beta.22)', () => {
    expect(pathMembers(new ClaudeProvider().runScreen)).toEqual([undefined, undefined])
    expect(pathMembers(new CodexProvider().runScreen)).toEqual([undefined, undefined])
  })
})

// Review of stage 2, finding 3 (lane MACP41, issue 813): the Codex package's clipboard member hands the
// picture's one-use press on to the paste rule. A member that drops it makes Codex's key go through the tab's
// write port, which queues while the link is off and whose queue a reconnect carries on: the fault the press
// exists to remove, with every rule test still green (they call the rule directly). Mutant this must catch: the
// `pressKey` spread dropped from the member.
describe('the Codex package\'s clipboard member hands the press on', () => {
  const OPTS = { readyWaitMs: 5_000, placeholderWaitMs: 5_000 }
  const seen = () => {
    const calls: Array<{ key: string; sentence: string | null; opts: Record<string, unknown> }> = []
    const base = {
      has: () => true,
      submit: async () => ({ delivered: true }),
      submitClipboard: async (_id: string, key: string, sentence: string | null, opts: Record<string, unknown>) => { calls.push({ key, sentence, opts }); return { outcome: 'placeholder' as const } },
    }
    return { calls, base }
  }

  it('a typing port with a press: the rule is given that same function', async () => {
    const { codexDoorMembers } = await import('../../../src/main/providers/codex/run-screen-doors')
    const { calls, base } = seen()
    const pressKey = async () => 'sent' as const
    const typing = { write: () => {}, live: () => true, pressKey } as never
    expect(await codexDoorMembers(base as never).clipboard('s', '\u001bv', null, OPTS, typing)).toEqual({ outcome: 'placeholder' })
    expect(calls).toHaveLength(1)
    expect(calls[0].opts.pressKey).toBe(pressKey)
    expect(calls[0].opts).toMatchObject(OPTS)
  })

  it('a typing port with none (a tab on this computer), or no typing port: the rule is given none', async () => {
    const { codexDoorMembers } = await import('../../../src/main/providers/codex/run-screen-doors')
    const { calls, base } = seen()
    const members = codexDoorMembers(base as never)
    await members.clipboard('s', '\u001bv', null, OPTS, { write: () => {}, live: () => true } as never)
    await members.clipboard('s', '\u001bv', null, OPTS)
    expect(calls).toHaveLength(2)
    for (const c of calls) expect('pressKey' in c.opts).toBe(false)
  })
})
