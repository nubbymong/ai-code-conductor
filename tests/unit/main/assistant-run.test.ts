// The installer run the app's own window asks for (src/main/assistant-run.ts), with a stand-in package and a stand-in
// terminal: what may run, what the window hears, which questions are answered, how it ends and how it stops.
// tests/unit/native/assistant-run.native.test.ts runs it against a real terminal and a real child.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { join } from 'node:path'

const logged = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (...a: unknown[]) => { logged.push(a.join(' ')) },
  logWarn: (...a: unknown[]) => { logged.push(a.join(' ')) },
  logError: (...a: unknown[]) => { logged.push(a.join(' ')) },
  logDebug: () => {},
}))
// Never a real terminal: every case hands its own.
vi.mock('node-pty', () => ({ spawn: () => { throw new Error('no real terminal in this file') } }))

const { startAssistantRun, stopAssistantRun, assistantRunUnderWay, installerCommand, _resetAssistantRunForTest, STOPPED_WAIT_MS } = await import('../../../src/main/assistant-run')
type Ports = import('../../../src/main/assistant-run').AssistantRunPorts
type Command = import('../../../src/main/assistant-run').RunCommand
type Recipe = import('../../../src/main/providers/core').InstallRecipe

const ID = 'stand-in' as never
const QUESTION = 'Start the tool now?'
const recipe = (over: Partial<Recipe> = {}): Recipe => ({
  id: 'tool-npm-install', providerId: ID, purpose: 'install', platform: 'linux', publisher: 'A publisher', sourceUrl: 'https://example.test/tool',
  command: ['npm', 'install', '-g', 'tool'], displayCommand: 'npm install -g tool', method: 'package-manager', needsNetwork: true, mayElevate: false,
  autoRunAllowed: true, answers: [{ when: QUESTION, send: 'n\r' }], ...over,
})
const REQUEST = { providerId: ID, recipeId: 'tool-npm-install', method: 'package-manager' as const }
const ENV = { SystemRoot: 'C:\\Windows', PATH: 'C:\\tools', HOME: '/home/u', SHELL: '/bin/bash' }

/** Stand-ins: one terminal at a time, what it was told, and what the looks for the program answer. */
function world(o: { platform?: NodeJS.Platform; recipes?: Recipe[]; found?: boolean[] } = {}) {
  const found = [...(o.found ?? [true])]
  const seen = { commands: [] as Command[], answers: [] as string[], ends: 0, looks: 0, order: [] as string[] }
  let data: (d: string) => void = () => {}
  let exit: () => void = () => {}
  const ports: Ports = {
    platform: o.platform ?? 'linux',
    env: () => ({ ...ENV }),
    packageOf: (id) => (id === ID
      ? {
          setup: {
            installRecipes: () => o.recipes ?? [recipe()],
            discover: async () => { seen.looks++; seen.order.push('look'); return { state: (found.length > 1 ? found.shift() : found[0]) ? 'found' : 'missing', compatibility: 'unknown', checkedAt: 0 } as never },
          },
        }
      : undefined),
    open: (command) => {
      seen.commands.push(command)
      return { onData: (l) => { data = l }, onExit: (l) => { exit = l }, answer: (t) => { seen.answers.push(t) }, end: () => { seen.ends++ } }
    },
    refreshPath: async () => { seen.order.push('refresh') },
    addToPath: async () => { seen.order.push('add') },
  }
  const lines: string[] = []
  const ends: string[] = []
  const listener = { line: (t: string) => { lines.push(t) }, ended: (e: string) => { ends.push(e) } }
  return { ports, seen, lines, ends, listener, say: (d: string) => data(d), end: () => exit() }
}
const settled = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve() }

beforeEach(() => { logged.length = 0; _resetAssistantRunForTest() })
afterEach(() => { vi.useRealTimers(); _resetAssistantRunForTest() })

describe('what may run', () => {
  it('an assistant there is none of, a recipe it has none of, another method and an update are refused', () => {
    const w = world({ recipes: [recipe(), recipe({ id: 'tool-update', purpose: 'update' })] })
    for (const request of [{ ...REQUEST, providerId: 'other' as never }, { ...REQUEST, recipeId: 'none' }, { ...REQUEST, method: 'script' as const }, { ...REQUEST, recipeId: 'tool-update' }]) {
      expect(startAssistantRun(request, w.listener, w.ports), JSON.stringify(request)).toEqual({ started: false, reason: 'unknown' })
    }
    expect(w.seen.commands).toEqual([])
  })

  it('a recipe the app only shows is refused', () => {
    const w = world({ recipes: [recipe({ autoRunAllowed: false })] })
    expect(startAssistantRun(REQUEST, w.listener, w.ports)).toEqual({ started: false, reason: 'not-allowed' })
    expect(w.seen.commands).toEqual([])
  })

  it('the line is the recipe\'s own, run by PowerShell by its full path on Windows', () => {
    const w = world({ platform: 'win32', recipes: [recipe({ platform: 'win32' })] })
    expect(startAssistantRun(REQUEST, w.listener, w.ports)).toEqual({ started: true })
    const [command] = w.seen.commands
    expect(command.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(command.args.slice(0, 2)).toEqual(['-NoLogo', '-Command'])
    expect(command.args[2]).toContain("npm.cmd 'install' '-g' 'tool'")
    expect(command.env.NoDefaultCurrentDirectoryInExePath).toBe('1')
  })

  it.each(['darwin', 'linux'] as const)('%s: by the login shell, not as an interactive one, so Stop takes all it started', (platform) => {
    const command = installerCommand("npm 'install'; exit", platform, { ...ENV })
    expect(command.args).toEqual(['-l', '-c', "npm 'install'; exit"])
    expect(command.file).toBe('/bin/bash')
  })
})

describe('what the window hears', () => {
  it('lines as they end, cleaned, a repaint\'s cursor move ending one too, none twice in a row', () => {
    const w = world()
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.say('\x1b[32mDown')
    expect(w.lines).toEqual([])
    w.say('loading\x1b[0m\r\nsome \x07bell\n10%\r10%\r20%\r\x1b]0;title\x07done\x1b[5;1Hnext\n')
    expect(w.lines).toEqual(['Downloading', 'some bell', '10%', '20%', 'done', 'next'])
  })

  it('what is left unsaid when it ends is said, and nothing of it is written to the log', async () => {
    const w = world()
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.say('Go to https://example.test/device and type ABCD-1234')
    w.end()
    await settled()
    expect(w.lines).toEqual(['Go to https://example.test/device and type ABCD-1234'])
    expect(logged.join('\n')).not.toMatch(/example\.test|ABCD/)
  })

  it('a space a repaint writes as a cursor move is a space, so the question is still seen', () => {
    const w = world()
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.say('Start\x1b[1Cthe\x1b[Ctool\x1b[1Cnow? [y/N] ')
    expect(w.seen.answers).toEqual(['n\r'])
  })

  it('the installer\'s own question is answered once, when the whole of it has arrived, and no other question', () => {
    const w = world()
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.say('Remove the old one? [y/N] \n')
    w.say('Start the to')
    expect(w.seen.answers).toEqual([])
    w.say('ol now? [y/N] ')
    w.say('\r\nStart the tool now? [y/N] ')
    expect(w.seen.answers).toEqual(['n\r'])
  })
})

describe('how it ends', () => {
  it('one run at a time: a second start is refused, while it runs and while the program is looked for', async () => {
    const w = world()
    expect(startAssistantRun(REQUEST, w.listener, w.ports)).toEqual({ started: true })
    expect(startAssistantRun(REQUEST, w.listener, w.ports)).toEqual({ started: false, reason: 'busy' })
    w.end()
    expect(startAssistantRun(REQUEST, w.listener, w.ports)).toEqual({ started: false, reason: 'busy' })
    await settled()
    expect(assistantRunUnderWay()).toBe(false)
    expect(startAssistantRun(REQUEST, w.listener, w.ports)).toEqual({ started: true })
  })

  it.each([[true, 'installed'], [false, 'not-found']])('found %s is told as %s, once', async (found, outcome) => {
    const w = world({ found: [found] })
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.end()
    w.end()
    await settled()
    expect(w.ends).toEqual([outcome])
  })

  it('on Windows PATH is brought up to date and the installer\'s folder added to it, then the program is looked for', async () => {
    const w = world({ platform: 'win32', recipes: [recipe({ platform: 'win32' })] })
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.end()
    await settled()
    expect([w.seen.order, w.ends]).toEqual([['refresh', 'add', 'look'], ['installed']])
  })

  it('on Windows a PATH that cannot be read or added to does not stop the look', async () => {
    const w = world({ platform: 'win32', recipes: [recipe({ platform: 'win32' })] })
    w.ports.refreshPath = async () => { throw new Error('no answer') }
    w.ports.addToPath = async () => { throw new Error('no answer') }
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.end()
    await settled()
    expect(w.ends).toEqual(['installed'])
  })

  it('on macOS and Linux nothing is refreshed and nothing added', async () => {
    const w = world({ platform: 'darwin', recipes: [recipe({ platform: 'darwin' })], found: [false] })
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.end()
    await settled()
    expect([w.seen.order, w.ends]).toEqual([['look'], ['not-found']])
  })

  it('a look that fails is told as not found', async () => {
    const w = world()
    w.ports.packageOf = () => ({ setup: { installRecipes: () => [recipe()], discover: async () => { throw new Error('no answer') } } as never })
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.end()
    await settled()
    expect(w.ends).toEqual(['not-found'])
  })

  it('Stop ends the terminal, and the end is told as stopped once, with no look for the program', async () => {
    const w = world()
    startAssistantRun(REQUEST, w.listener, w.ports)
    stopAssistantRun()
    stopAssistantRun()
    w.end()
    await settled()
    expect([w.seen.ends, w.ends, w.seen.looks]).toEqual([1, ['stopped'], 0])
    expect(assistantRunUnderWay()).toBe(false)
  })

  it('a stopped terminal that never reports its end does not hold the next run', () => {
    vi.useFakeTimers()
    const w = world()
    startAssistantRun(REQUEST, w.listener, w.ports)
    stopAssistantRun()
    vi.advanceTimersByTime(STOPPED_WAIT_MS)
    expect(w.ends).toEqual(['stopped'])
    expect(assistantRunUnderWay()).toBe(false)
  })

  it('a terminal that cannot be opened is said, and holds nothing', () => {
    const w = world()
    w.ports.open = () => { throw new Error('no terminal') }
    expect(startAssistantRun(REQUEST, w.listener, w.ports)).toEqual({ started: false, reason: 'not-started' })
    expect(assistantRunUnderWay()).toBe(false)
  })
})
