// 2.1.3-beta.43 (held output): the window says to main which terminals nobody sees, the whole list each time, so main
// may join their output. A screen read of one of them (a command gate) has main send what it holds and then each piece
// at once for a while.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { forgetTerminalOnScreen, sayTerminalOnScreen, wakeTerminalOutput } from '../../../src/renderer/components/terminal/offScreenTerminals'
import { HELD_HANDOVER_MS, SCREEN_READ_LIVE_MS, createHiddenOutputQueue, quietScreenRead } from '../../../src/renderer/components/terminal/hiddenOutputQueue'
import { HELD_OUTPUT_MS } from '../../../src/shared/held-output'

const said: string[][] = []
beforeEach(() => {
  vi.useFakeTimers()
  said.length = 0
  vi.stubGlobal('window', { electronAPI: { pty: { setOffScreen: (ids: string[]) => { said.push(ids) } } } })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const tick = async (): Promise<void> => { await Promise.resolve() }
const last = (): string[] => said[said.length - 1]

describe('what the window says is off screen', () => {
  it('is said once for the views of one change, and the whole list each time', async () => {
    sayTerminalOnScreen('one', false)
    sayTerminalOnScreen('two', false)
    await tick()
    expect(said).toEqual([['one', 'two']])
    sayTerminalOnScreen('one', true)
    sayTerminalOnScreen('two', false)
    await tick()
    expect(last()).toEqual(['two'])
    expect(said).toHaveLength(2)
    forgetTerminalOnScreen('two')
    await tick()
    expect(last()).toEqual([])
  })

  it('says nothing for a view that is shown and was never off screen', async () => {
    sayTerminalOnScreen('shown', true)
    forgetTerminalOnScreen('shown')
    await tick()
    expect(said).toEqual([])
  })

  it('a screen read of one has it sent at once, for as long as its queue writes each piece', async () => {
    sayTerminalOnScreen('read', false)
    await tick()
    expect(wakeTerminalOutput('read'), 'what main held is not here yet').toBe(true)
    expect(last(), 'said at once, with no wait for a tick').toEqual([])
    expect(wakeTerminalOutput('read')).toBe(false)
    vi.advanceTimersByTime(SCREEN_READ_LIVE_MS - 1)
    expect(last()).toEqual([])
    vi.advanceTimersByTime(1)
    await tick()
    expect(last()).toEqual(['read'])
    forgetTerminalOnScreen('read')
  })

  it('a screen read of a shown one asks for nothing', () => {
    expect(wakeTerminalOutput('never-hidden')).toBe(false)
    expect(said).toEqual([])
  })
})

describe('the terminal\'s own queue', () => {
  const queue = (visible: boolean, wake: () => boolean) => createHiddenOutputQueue({ write: (_c, parsed) => parsed?.(), isVisible: () => visible, wake })

  it('asks main when its screen is read while hidden, and answers that read as behind', () => {
    let asked = 0
    const q = queue(false, () => ++asked === 1)
    q.push('output that has just come')
    expect(q.prepareScreenRead().behind).toBe(true)
    expect(q.prepareScreenRead().behind).toBe(false)
    expect(asked).toBe(2)
    q.dispose()
  })

  it('answers a single read of a terminal that has been quiet: main holds nothing older than a quarter second', () => {
    let now = 1000
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    let asked = 0
    const q = queue(false, () => { asked++; return true })
    expect(q.prepareScreenRead().behind, 'nothing has come at all').toBe(false)
    q.push('a prompt')
    now += HELD_OUTPUT_MS + 200
    expect(q.prepareScreenRead().behind, 'the last piece is long past').toBe(false)
    expect(asked, 'it is still asked for each piece at once').toBe(2)
    q.dispose()
    clock.mockRestore()
  })

  it('has what main holds written before a hidden terminal takes a size', () => {
    const done: string[] = []
    const q = createHiddenOutputQueue({ write: (c, parsed) => { if (c) done.push(c); parsed?.() }, isVisible: () => false, wake: () => true })
    q.push('old width')
    q.settle(() => done.push('size'))
    expect(done, 'the size waits for what main was asked for').toEqual([])
    q.push(', the rest of it')
    vi.advanceTimersByTime(HELD_HANDOVER_MS)
    expect(done).toEqual(['old width, the rest of it', 'size'])
    // A quiet terminal takes it at once.
    vi.advanceTimersByTime(2000)
    q.dispose()
    const quiet = createHiddenOutputQueue({ write: (_c, parsed) => parsed?.(), isVisible: () => false, wake: () => true })
    let taken = false
    quiet.settle(() => { taken = true })
    expect(taken).toBe(true)
    quiet.dispose()
  })

  it('asks nothing for a quiet read or a visible terminal', () => {
    let asked = 0
    const hidden = queue(false, () => { asked++; return true })
    expect(quietScreenRead(() => hidden.prepareScreenRead()).behind).toBe(false)
    const shown = queue(true, () => { asked++; return true })
    expect(shown.prepareScreenRead().behind).toBe(false)
    expect(asked).toBe(0)
    hidden.dispose(); shown.dispose()
  })
})

describe('the view', () => {
  it('says its own place by the rule its queue writes by, and asks main on a screen read', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/components/TerminalView.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(src.includes('useLayoutEffect(() => { sayTerminalOnScreen(sessionId, isActive || isActiveSession) }, [sessionId, isActive, isActiveSession])')).toBe(true)
    expect(src.includes('useLayoutEffect(() => () => forgetTerminalOnScreen(sessionId), [sessionId])')).toBe(true)
    expect(src.includes('wake: () => wakeTerminalOutput(sessionId),')).toBe(true)
  })
})
