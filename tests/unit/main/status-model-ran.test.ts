// 2.1.3-beta.44: a session's model is said to have run (session-signals/status.ts setStatuslineModelSink, for what its
// account is served) only when that model has ANSWERED: the last answer's token figures changed while the status named
// it. Naming a model (a pick, a resume, a refused call) runs nothing.
import { describe, it, expect, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

const h = vi.hoisted(() => ({ background: false }))
vi.mock('electron', () => ({ BrowserWindow: class {} }))
vi.mock('../../../src/main/account-color', () => ({ decorateStatuslineWithColour: (d: unknown) => d }))
vi.mock('../../../src/main/background-context', () => ({ isBackgroundContext: () => h.background }))
vi.mock('../../../src/main/sentinel/index', () => ({ sentinelObserve: () => {} }))
vi.mock('../../../src/main/providers', () => ({ getProvider: () => ({}), tryGetProvider: () => ({}), providerMembers: () => [] }))
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {}, logError: () => {} }))

const { deliverStatus, setStatuslineModelSink } = await import('../../../src/main/session-signals/status')
const { adoptRun, openSession } = await import('../../../src/main/sessions/session-directory')
const { claudeRemoteStatusLine } = await import('../../../src/main/providers/claude/remote-launch')

const noted: Array<[string, string]> = []
setStatuslineModelSink((sid, model) => { noted.push([sid, model]) })

/** The status lines Claude Code itself wrote in the capture run: the time, then the status. */
const CAPTURED = fs.readFileSync(path.resolve(__dirname, '..', '..', 'fixtures', 'b32-capture', 'linux-x64', 'f13-status.txt'), 'utf8')
  .split('\n').filter(Boolean).map((l) => JSON.parse(l.slice(l.indexOf(' ') + 1)) as Record<string, unknown>)

let pid = 0
/** A tab whose program of `agent` runs. */
function tab(id: string): string {
  openSession(id)
  adoptRun(id, { ptyProcess: { pid: ++pid } as never, window: {} as never, agent: 'claude', appStartedCli: true })
  return id
}
const say = (sessionId: string, fields: Record<string, unknown>): void => { deliverStatus({ sessionId, ...fields } as never, null) }
/** A status naming `modelId` with the last answer's figures. */
const status = (modelId: string, inputTokens: number, outputTokens: number) => ({ model: modelId, modelId, inputTokens, outputTokens })

describe('a model is said to have run only once it has answered', () => {
  it('a first status with nothing answered notes nothing (the captured line), and the answer after it does', () => {
    const id = tab('mr-first')
    noted.length = 0
    expect(CAPTURED[0].context_window).toMatchObject({ current_usage: null })
    say(id, claudeRemoteStatusLine(CAPTURED[0])!)
    expect(noted).toEqual([])
    say(id, claudeRemoteStatusLine(CAPTURED[2])!)
    expect(noted).toEqual([[id, (CAPTURED[2].model as { id: string }).id]])
  })

  it('a change of model with the earlier answer\'s figures still there notes nothing', () => {
    const id = tab('mr-change')
    noted.length = 0
    say(id, status('first-model', 0, 0))
    say(id, status('first-model', 10, 5))
    noted.length = 0
    say(id, status('marked-model', 10, 5))
    expect(noted).toEqual([])
  })

  it('a refused call, which changes no figure, notes nothing however often the status is said', () => {
    const id = tab('mr-refused')
    say(id, status('first-model', 0, 0))
    say(id, status('first-model', 10, 5))
    noted.length = 0
    say(id, status('marked-model', 10, 5))
    say(id, status('marked-model', 10, 5))
    say(id, status('marked-model', 10, 5))
    expect(noted).toEqual([])
    // Picked again after another model's answer: still nothing until it answers itself.
    say(id, status('first-model', 30, 9))
    noted.length = 0
    say(id, status('marked-model', 30, 9))
    expect(noted).toEqual([])
  })

  it('an answer of the model, with output of its own, notes it', () => {
    const id = tab('mr-answer')
    say(id, status('first-model', 10, 5))
    noted.length = 0
    say(id, status('marked-model', 10, 5))
    say(id, status('marked-model', 25, 0))
    expect(noted).toEqual([])
    say(id, status('marked-model', 25, 7))
    expect(noted).toEqual([[id, 'marked-model']])
  })

  it('a new run of the tab starts over, and a subagent\'s status counts for nothing', () => {
    const id = tab('mr-run')
    say(id, status('marked-model', 0, 0))
    say(id, status('marked-model', 10, 5))
    noted.length = 0
    adoptRun(id, { ptyProcess: { pid: ++pid } as never, window: {} as never, agent: 'claude', appStartedCli: true })
    say(id, status('marked-model', 40, 12))
    expect(noted).toEqual([])
    h.background = true
    say(id, status('agent-model', 1, 1))
    say(id, status('agent-model', 50, 3))
    h.background = false
    expect(noted).toEqual([])
  })
})
