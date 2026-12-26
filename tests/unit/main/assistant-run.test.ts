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

const { startAssistantRun, stopAssistantRun, assistantRunUnderWay, installerCommand, endTree, _resetAssistantRunForTest, STOPPED_WAIT_MS, runSignInTerminal, stopSignInTerminals, SIGN_IN_WAIT_MS } = await import('../../../src/main/assistant-run')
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

/** Stand-ins: one terminal at a time, what it was told, and what the looks for the program answer (`found`, or
 *  `looked`: what each look reads of the version, or that it fails). `lingering`: the tree takes until `treeGone`. */
function world(o: { platform?: NodeJS.Platform; recipes?: Recipe[]; found?: boolean[]; looked?: Array<Record<string, unknown> | Error>; lingering?: boolean } = {}) {
  let treeGone: () => void = () => {}
  const gone = o.lingering ? new Promise<void>((resolve) => { treeGone = resolve }) : Promise.resolve()
  const found = [...(o.found ?? [true])]
  const looked = [...(o.looked ?? [])]
  const seen = { commands: [] as Command[], answers: [] as string[], ends: 0, atOnce: [] as boolean[], looks: 0, order: [] as string[], startedAtLook: [] as number[] }
  let data: (d: string) => void = () => {}
  let exit: () => void = () => {}
  const ports: Ports = {
    platform: o.platform ?? 'linux',
    env: () => ({ ...ENV }),
    packageOf: (id) => (id === ID
      ? {
          setup: {
            installRecipes: () => o.recipes ?? [recipe()],
            discover: async () => {
              seen.looks++
              seen.order.push('look')
              seen.startedAtLook.push(seen.commands.length)
              const read = looked.length > 1 ? looked.shift() : looked[0]
              if (read instanceof Error) throw read
              if (read) return { state: 'found', compatibility: 'unknown', checkedAt: 0, ...read } as never
              return { state: (found.length > 1 ? found.shift() : found[0]) ? 'found' : 'missing', compatibility: 'unknown', checkedAt: 0 } as never
            },
          },
        }
      : undefined),
    open: (command) => {
      seen.commands.push(command)
      return { onData: (l) => { data = l }, onExit: (l) => { exit = l }, answer: (t) => { seen.answers.push(t) }, end: (now) => { seen.ends++; seen.atOnce.push(!!now); return gone } }
    },
    refreshPath: async () => { seen.order.push('refresh') },
    addToPath: async () => { seen.order.push('add') },
    offeredUpdates: () => o.recipes ?? [recipe()],
  }
  const lines: string[] = []
  const ends: string[] = []
  const listener = { line: (t: string) => { lines.push(t) }, ended: (e: string) => { ends.push(e) } }
  return { ports, seen, lines, ends, listener, say: (d: string) => data(d), end: () => exit(), treeGone: () => treeGone() }
}
const settled = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve() }

beforeEach(() => { logged.length = 0; _resetAssistantRunForTest() })
afterEach(() => { vi.useRealTimers(); _resetAssistantRunForTest() })

describe('what may run', () => {
  it('an assistant there is none of, a recipe it has none of and another method are refused', () => {
    const w = world()
    for (const request of [{ ...REQUEST, providerId: 'other' as never }, { ...REQUEST, recipeId: 'none' }, { ...REQUEST, method: 'script' as const }]) {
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

  it('unfinished text that stands still for two seconds goes out once, and the rest of its line follows', async () => {
    vi.useFakeTimers()
    const w = world()
    startAssistantRun(REQUEST, w.listener, w.ports)
    w.say('Downloading the package')
    await vi.advanceTimersByTimeAsync(1_900)
    expect(w.lines).toEqual([])
    await vi.advanceTimersByTimeAsync(200)
    expect(w.lines).toEqual(['Downloading the package'])
    w.say('\x1b[?25l') // a chunk that changes nothing shown
    await vi.advanceTimersByTimeAsync(5_000)
    expect(w.lines).toEqual(['Downloading the package'])
    w.say(' (12 MB)')
    await vi.advanceTimersByTimeAsync(2_100)
    expect(w.lines).toEqual(['Downloading the package', '(12 MB)'])
    w.say(' done\r\nEnter a folder: ')
    await vi.advanceTimersByTimeAsync(2_100)
    w.end()
    expect(w.lines).toEqual(['Downloading the package', '(12 MB)', 'done', 'Enter a folder:'])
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

describe('an update', () => {
  const UPDATE = { ...REQUEST, recipeId: 'tool-npm-update' }
  const updating = (looked: Array<Record<string, unknown> | Error>) => world({ recipes: [recipe({ id: 'tool-npm-update', purpose: 'update' })], looked })
  const old = { version: '1.0.0', compatibility: 'too-old' }

  it('is run only if the accounts service lists it for the install that was found', () => {
    const w = updating([old])
    w.ports.offeredUpdates = () => [recipe({ id: 'tool-other-update', purpose: 'update' })]
    expect(startAssistantRun(UPDATE, w.listener, w.ports)).toEqual({ started: false, reason: 'unknown' })
    expect([w.seen.commands.length, w.seen.looks]).toEqual([0, 0])
  })

  it('asks that list for an update alone: an install is the package\'s own recipe', () => {
    const w = world()
    w.ports.offeredUpdates = () => []
    expect(startAssistantRun(REQUEST, w.listener, w.ports)).toEqual({ started: true })
  })

  it('is run by the same names, once the version there now has been read', async () => {
    const w = updating([old, { version: '1.1.0', compatibility: 'supported' }])
    expect(startAssistantRun(UPDATE, w.listener, w.ports)).toEqual({ started: true })
    expect(startAssistantRun(UPDATE, w.listener, w.ports)).toEqual({ started: false, reason: 'busy' })
    await settled()
    expect([w.seen.commands.length, w.seen.startedAtLook]).toEqual([1, [0]])
    w.say('Start the tool now? [y/N] ')
    expect(w.seen.answers).toEqual(['n\r'])
    w.end()
    await settled()
    expect(w.ends).toEqual(['installed'])
  })

  it.each([
    ['another version', old, { version: '1.1.0', compatibility: 'supported' }, 'installed'],
    ['another version that is still too old', old, { version: '1.0.1', compatibility: 'too-old' }, 'installed'],
    ['the same version, no longer too old', old, { version: '1.0.0', compatibility: 'supported' }, 'installed'],
    ['the same version, still too old', old, old, 'not-updated'],
    ['a version that no longer answers', old, { compatibility: 'unknown' }, 'not-updated'],
    ['a version still too old where none could be read before', new Error('no answer'), old, 'not-updated'],
  ])('that leaves %s is told as it is', async (_what, before, after, outcome) => {
    const w = updating([before as Record<string, unknown>, after])
    startAssistantRun(UPDATE, w.listener, w.ports)
    await settled()
    w.end()
    await settled()
    expect(w.ends).toEqual([outcome])
  })

  it('stopped while the version is still being read starts nothing', async () => {
    const w = updating([old])
    startAssistantRun(UPDATE, w.listener, w.ports)
    stopAssistantRun()
    expect(w.ends).toEqual(['stopped'])
    await settled()
    expect([w.seen.commands, assistantRunUnderWay()]).toEqual([[], false])
  })

  it('whose terminal cannot be opened ends as not updated, and holds nothing', async () => {
    const w = updating([old])
    w.ports.open = () => { throw new Error('no terminal') }
    expect(startAssistantRun(UPDATE, w.listener, w.ports)).toEqual({ started: true })
    await settled()
    expect([w.ends, assistantRunUnderWay()]).toEqual([['not-updated'], false])
  })
})

describe('ending a tree on macOS and Linux', () => {
  // The signals are stand-ins: nothing on this computer is signalled.
  const proc = { pid: 4242, kill: () => {}, onExit: () => {} } as never
  const gone = (): never => { throw Object.assign(new Error('no such group'), { code: 'ESRCH' }) }
  const signals = (answer: (signal: unknown) => void) => {
    const sent: unknown[] = []
    vi.spyOn(process, 'kill').mockImplementation(((pid: number, signal: unknown) => { expect(pid).toBe(-4242); if (signal !== 0) sent.push(signal); answer(signal); return true }) as never)
    return sent
  }
  const watched = (now?: boolean) => {
    const state = { done: false }
    void endTree(proc, 'linux', now).then(() => { state.done = true })
    return state
  }
  afterEach(() => { vi.restoreAllMocks() })

  it('SIGTERM to the group, SIGKILL for what is still there after two seconds, and resolved only then', async () => {
    vi.useFakeTimers()
    const sent = signals(() => {})
    const state = watched()
    await vi.advanceTimersByTimeAsync(1_900)
    expect([sent, state.done]).toEqual([['SIGTERM'], false])
    await vi.advanceTimersByTimeAsync(300)
    expect([sent, state.done]).toEqual([['SIGTERM', 'SIGKILL'], true])
  })

  it('resolved as soon as the group is gone, with nothing forced', async () => {
    vi.useFakeTimers()
    let there = true
    const sent = signals((signal) => { if (signal === 0 && !there) gone() })
    const state = watched()
    await vi.advanceTimersByTimeAsync(300)
    there = false
    await vi.advanceTimersByTimeAsync(200)
    expect([sent, state.done]).toEqual([['SIGTERM'], true])
  })

  it('at once: SIGKILL and nothing else', async () => {
    const sent = signals(() => {})
    const state = watched(true)
    await settled()
    expect([sent, state.done]).toEqual([['SIGKILL'], true])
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

  it('Stop is told, and the next run may start, only once the whole tree is gone', async () => {
    const w = world({ lingering: true })
    startAssistantRun(REQUEST, w.listener, w.ports)
    stopAssistantRun()
    w.end()
    await settled()
    expect([w.ends, assistantRunUnderWay()]).toEqual([[], true])
    w.treeGone()
    await settled()
    expect([w.ends, assistantRunUnderWay()]).toEqual([['stopped'], false])
  })

  it('at quit the forced end goes out at once, after a Stop and without one', () => {
    const after = world({ lingering: true })
    startAssistantRun(REQUEST, after.listener, after.ports)
    stopAssistantRun()
    stopAssistantRun(true)
    expect(after.seen.atOnce).toEqual([false, true])
    _resetAssistantRunForTest()
    const without = world({ lingering: true })
    startAssistantRun(REQUEST, without.listener, without.ports)
    stopAssistantRun(true)
    expect(without.seen.atOnce).toEqual([true])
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

describe('the terminal of a first sign-in', () => {
  const COMMAND = { file: '/usr/bin/tool', args: ['auth', 'login'] as readonly string[], env: { HOME: '/home/u' } }
  const signIn = (w: ReturnType<typeof world>, signal = new AbortController().signal, lines: string[] = []) =>
    runSignInTerminal(COMMAND, ID, { signal, onLine: (t) => lines.push(t) }, w.ports)

  it('runs the program as the package built it, in the home folder, hands its lines on, answers nothing and ends when it ends', async () => {
    const w = world()
    const lines: string[] = []
    const running = signIn(w, undefined, lines)
    const address = `https://example.test/authorize?${'x'.repeat(900)}`
    w.say(`\x1b[1mOpen this address:\x1b[0m\r\n${address}\r\n${QUESTION}\r\n`)
    w.end()

    expect(await running).toBe('ended')
    expect(w.seen.commands).toEqual([{ file: '/usr/bin/tool', args: ['auth', 'login'], env: { HOME: '/home/u' }, cwd: expect.any(String), assistant: ID, cols: expect.any(Number) }])
    expect(w.seen.commands[0].cols, 'wide, so an address stays one line').toBeGreaterThan(address.length / 3)
    expect(lines).toEqual(['Open this address:', address, QUESTION])
    expect(w.seen.answers).toEqual([])
    expect(logged.join('\n')).not.toContain('example.test')
  })

  it('is stopped, its whole tree with it, and told once the tree is gone', async () => {
    const w = world({ lingering: true })
    const giveUp = new AbortController()
    let told: string | undefined
    void signIn(w, giveUp.signal).then((end) => { told = end })
    giveUp.abort()
    w.end()
    await settled()
    expect([w.seen.ends, w.seen.atOnce, told]).toEqual([1, [false], undefined])

    w.treeGone()
    await settled()
    expect(told).toBe('stopped')
  })

  it('is not opened for a sign-in already given up, and is not started where the program cannot be', async () => {
    const w = world()
    const giveUp = new AbortController()
    giveUp.abort()
    expect(await signIn(w, giveUp.signal)).toBe('stopped')
    expect(w.seen.commands).toEqual([])

    w.ports.open = () => { throw new Error('no such program') }
    expect(await signIn(w)).toBe('not-started')
  })

  it('does not wait for a terminal that never reports the end of a stop', async () => {
    vi.useFakeTimers()
    const w = world({ lingering: true })
    const giveUp = new AbortController()
    let told: string | undefined
    void signIn(w, giveUp.signal).then((end) => { told = end })
    giveUp.abort()
    await vi.advanceTimersByTimeAsync(STOPPED_WAIT_MS)
    expect(told).toBe('stopped')
  })

  it('ends a sign-in nobody finishes, and the program\'s own answer then decides', async () => {
    vi.useFakeTimers()
    const w = world()
    let told: string | undefined
    void signIn(w).then((end) => { told = end })
    await vi.advanceTimersByTimeAsync(SIGN_IN_WAIT_MS)
    w.end()
    await vi.advanceTimersByTimeAsync(0)
    expect([w.seen.ends, told]).toEqual([1, 'ended'])
  })

  it('is ended by force at a quit', async () => {
    const w = world()
    const running = signIn(w)
    stopSignInTerminals(true)
    w.end()
    expect(await running).toBe('stopped')
    expect(w.seen.atOnce).toEqual([true])
  })

  it.each([['linux', [false, true]], ['darwin', [false, true]], ['win32', [false]]] as const)('at a quit after a give-up, with the program ended and its tree not yet gone, the force goes out where something can be left (%s)', async (platform, atOnce) => {
    const w = world({ platform, lingering: true })
    const giveUp = new AbortController()
    const running = signIn(w, giveUp.signal)
    giveUp.abort()
    w.end()
    stopSignInTerminals(true)
    expect(w.seen.atOnce).toEqual(atOnce)
    w.treeGone()
    expect(await running).toBe('stopped')
  })

  it('at a quit after a give-up, with the program still running, the force goes out at once', async () => {
    const w = world({ lingering: true })
    const giveUp = new AbortController()
    const running = signIn(w, giveUp.signal)
    giveUp.abort()
    stopSignInTerminals(true)
    expect(w.seen.atOnce).toEqual([false, true])
    w.treeGone()
    expect(await running).toBe('stopped')
  })
})
