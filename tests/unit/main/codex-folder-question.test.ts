// #861: Codex's question about the folder it was started in comes before its
// first hook, so the app reads it on the screen: a new folder, and from 0.179.0
// the Folder access screen at every start in a folder its user said no to. It
// waits for a key, so Needs you comes while it shows and goes when it is
// answered or the run ends. The rows are as recorded on the real CLI.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/pty-manager', () => ({ getActivePtySessionIds: () => [] }))
vi.mock('../../../src/main/ipc/channel-handlers', () => ({ pushAttention: vi.fn() }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

const { codexFolderQuestion, codexQuestionReading, readCodexScreen } = await import('../../../src/shared/codex-screen')
const { submitToCodexComposer } = await import('../../../src/main/providers/codex/composer-submit')
const { CodexProvider } = await import('../../../src/main/providers/codex')
const { startAttentionSource, _resetAttentionSourceForTest } = await import('../../../src/main/attention-source')
const { emitSessionOutput } = await import('../../../src/main/session-output')

const G = String.fromCharCode(0x203a)
const D = String.fromCharCode(0xb7)
const NEW_FOLDER = [
  "  Welcome to Codex, OpenAI's command-line coding agent",
  '> You are in /work/project',
  '  Do you trust the contents of this directory? Working with untrusted contents comes with higher risk of prompt',
  '  injection. Trusting the directory allows project-local config, hooks, and exec policies to load.',
  `${G} 1. Yes, continue`,
  '  2. No, quit',
  '  Press enter to continue',
]
const FOLDER_ACCESS = [
  '  Folder access',
  '  /work/project',
  '  Config, hooks, and exec policies from untrusted folders stay disabled. Trusted project folders can still contribute',
  '  settings. Skills still load, and tools follow your permission settings. Opening will not change saved trust.',
  `${G} 1. Open restricted`,
  '  2. Back to Agent Command Center',
  `  enter continue ${D} esc back ${D} ctrl+c quit`,
]
const TRUST_0157 = ['  Folder access', '  /work/project', '  Trust this folder? Codex can read, edit, and run files here', `${G} 1. Trust and continue`, '  2. Quit', `  enter continue ${D} esc quit`]
const COMPOSER = [`${G} Explain this codebase`, '', `  gpt-6-astra medium ${D} /work/project`]

const rows = (texts: string[]) => texts.map((t) => ({ text: t, typed: t }))

describe('codexFolderQuestion', () => {
  it.each([['a new folder', NEW_FOLDER], ['folder access (0.179.0)', FOLDER_ACCESS], ['0.157.1', TRUST_0157]])('%s', (_name, screen) => {
    expect(codexFolderQuestion(rows(screen))).toBe(true)
    // Its choice moved down: the same question.
    expect(codexFolderQuestion(rows(screen.map((t) => t.replace(`${G} 1.`, '  1.'))))).toBe(true)
    // A reply that quotes it has the composer and the footer under it.
    expect(codexFolderQuestion(rows([...screen, ...COMPOSER]))).toBe(false)
  })

  it('a narrow terminal that wraps the key hint', () => {
    expect(codexFolderQuestion(rows([...FOLDER_ACCESS.slice(0, -1), '  enter', `  continue ${D} esc back`]))).toBe(true)
  })

  it('no other screen: each of its parts alone is none', () => {
    expect(codexFolderQuestion(rows(FOLDER_ACCESS.filter((t) => !/Folder access/.test(t))))).toBe(false)
    expect(codexFolderQuestion(rows(FOLDER_ACCESS.filter((t) => !/1\. /.test(t))))).toBe(false)
    expect(codexFolderQuestion(rows(FOLDER_ACCESS.slice(0, -1)))).toBe(false)
    expect(codexFolderQuestion(rows(COMPOSER))).toBe(false)
    expect(codexFolderQuestion([])).toBe(false)
    expect(codexFolderQuestion(null)).toBe(false)
  })
})

// The Needs you mark and the app's typing into Codex ask one reader of the screen (#861, #853): what the mark reads as
// a question holds the app's typing as a question does, and says so.
describe('the one door at a question about the folder', () => {
  it.each([['a new folder', NEW_FOLDER], ['folder access (0.179.0)', FOLDER_ACCESS], ['0.157.1', TRUST_0157]])('%s: nothing is typed, for a question on the screen', async (_name, screen) => {
    const lines = rows(screen)
    expect(codexQuestionReading(lines).shows).toBe('question')
    expect(readCodexScreen(lines).screen).toBe('blocked')
    let at = 0
    const writes: string[] = []
    const answer = await submitToCodexComposer('words', {
      readScreen: () => lines,
      size: () => ({ cols: 130, rows: 30 }),
      write: (data) => { writes.push(data) },
      live: () => true,
      now: () => at,
      sleep: async (ms) => { at += Math.max(1, ms) },
      log: () => {},
    }, { readyWaitMs: 1_000 })
    expect(answer).toMatchObject({ delivered: false, reason: 'prompt-on-screen' })
    expect(writes).toEqual([])
  })
})

describe('the app reads it on the run\'s screen', () => {
  const SID = 'tab-folder'
  const provider = new CodexProvider()
  const win = { webContents: { send: () => {} }, isDestroyed: () => false }
  let marks: Array<[boolean, boolean | undefined]>
  /** The run\'s output, through the app\'s one output pipeline. */
  const feed = (data: string): void => { emitSessionOutput(win, SID, data, { screen: provider.runScreen }) }
  const draw = async (texts: string[]): Promise<void> => {
    // Clear and draw as a full-screen app does, then let the delayed read run.
    feed('\x1b[2J\x1b[H' + texts.join('\r\n'))
    await vi.advanceTimersByTimeAsync(2_000)
  }
  const open = (): void => provider.runScreen.open(SID, { cols: 130, rows: 30, write: () => {}, current: () => true, clamp: (d) => d })

  beforeEach(() => {
    vi.useFakeTimers()
    marks = []
    startAttentionSource({
      assistantOf: () => provider,
      push: (_s, needs, question) => marks.push([needs, question]),
      readScreen: (id) => provider.runScreen.readQuestion!(id),
      screenRuns: (sink) => provider.runScreen.onRun!(sink),
    })
    open()
  })
  afterEach(() => {
    provider.runScreen.close(SID)
    _resetAttentionSourceForTest()
    vi.useRealTimers()
  })

  it.each([['a new folder', NEW_FOLDER], ['folder access (0.179.0)', FOLDER_ACCESS]])('raises Needs you while %s shows, once, and takes it down when answered', async (_name, screen) => {
    await draw(screen)
    await draw(screen.map((t) => t.replace(`${G} 1.`, '  1.')))
    expect(marks).toEqual([[true, true]])
    await draw(COMPOSER)
    expect(marks).toEqual([[true, true], [false, undefined]])
  })

  it('a run that ends with the question up takes it down', async () => {
    await draw(FOLDER_ACCESS)
    provider.runScreen.close(SID)
    expect(marks).toEqual([[true, true], [false, undefined]])
  })

  it('a read that gives nothing after the answer is asked again, with no further output', async () => {
    let screen = FOLDER_ACCESS
    let fail = 0
    const read = async () => {
      if (fail > 0) { fail--; throw new Error('the holder did not answer') }
      return { cols: 130, rows: screen.length, cut: false, title: null, lines: rows(screen) }
    }
    provider.runScreen.open(SID, { cols: 130, rows: 30, write: () => {}, current: () => true, clamp: (d) => d, remote: { read, models: () => null } })
    feed('x')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(marks).toEqual([[true, true]])
    // Answered: the composer is drawn once, and the read of it fails.
    screen = COMPOSER
    fail = 1
    feed('y')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(marks).toEqual([[true, true], [false, undefined]])
  })

  it('once the composer has been seen nothing more is read for it', async () => {
    await draw(COMPOSER)
    await draw(FOLDER_ACCESS)
    expect(marks).toEqual([])
  })

  it('a composer with rows of its own under the footer is a composer too: nothing more is read', async () => {
    const unread = [...COMPOSER, '  a row Codex draws under it', '  and another one']
    expect(readCodexScreen(rows(unread)).screen).toBe('ready')
    await draw(unread)
    await draw(FOLDER_ACCESS)
    expect(marks).toEqual([])
  })

  it('a new run of the tab is read again', async () => {
    await draw(COMPOSER)
    open()
    await draw(FOLDER_ACCESS)
    expect(marks).toEqual([[true, true]])
  })
})
