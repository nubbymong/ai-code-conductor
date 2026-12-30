/**
 * [host] What the recorder does with the pointer and the keys for each act
 * (scripts/guide-walks/lib/actions.cjs), and the order in which it closes the
 * app and starts it again, and which processes it may end after a walk
 * (lib/again.cjs): only the ones whose program stands inside that walk's own
 * folder and that began after the walk did.
 *
 * A stand-in page that writes down what it is told; no browser, no process.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import type { WalkAct, PartRef } from '../../../src/shared/guide'

const LIB = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks', 'lib')
const req = createRequire(join(LIB, 'actions.cjs'))
type Found = { one: object; box: { x: number; y: number; width: number; height: number } }
const { prepare, pointIn, ACTS } = req('./actions.cjs') as {
  ACTS: string[]
  pointIn: (box: Found['box'], at?: [number, number]) => [number, number]
  prepare: (page: unknown, act: WalkAct, find: (ref: PartRef, o: { press: boolean }) => Promise<Found>) => Promise<{ move: (() => Promise<void>) | null; go: () => Promise<void> }>
}
const { CLOSE, closeAndStart, ownProcesses, endOwn } = req('./again.cjs') as {
  CLOSE: PartRef
  closeAndStart: (deps: { act: WalkAct; visible: (r: PartRef) => Promise<boolean>; press: (r: PartRef) => Promise<void>; ended: () => Promise<void>; start: () => Promise<void> }) => Promise<void>
  ownProcesses: (rows: { pid: number; path: string | null; started: string }[], root: string, since: number) => { pid: number }[]
  endOwn: (root: string, since: number, deps: { rows: () => unknown[]; end: (pid: number) => void }) => number
}

function page() {
  const said: unknown[][] = []
  const log = (name: string) => async (...args: unknown[]) => { said.push([name, ...args]) }
  return { said, mouse: { move: log('move'), down: log('down'), up: log('up'), wheel: log('wheel') }, keyboard: { press: log('key'), type: log('type') } }
}
const boxes: Record<string, Found['box']> = { a: { x: 100, y: 200, width: 40, height: 20 }, b: { x: 500, y: 600, width: 100, height: 100 } }
const find = (asked: unknown[]) => async (ref: PartRef, o: { press: boolean }): Promise<Found> => {
  asked.push([ref.testid, o.press])
  return { one: {}, box: boxes[ref.testid!] }
}

describe('an act', () => {
  it('a press goes to the middle of the part, or where the walk says, and clicks the left button', async () => {
    expect(pointIn(boxes.a)).toEqual([120, 210])
    expect(pointIn(boxes.a, [0, 1])).toEqual([100, 220])
    const p = page()
    const asked: unknown[] = []
    const { move, go } = await prepare(p, { do: 'press', target: { testid: 'a' } }, find(asked))
    await move!()
    await go()
    expect(asked).toEqual([['a', true]])
    expect(p.said).toEqual([['move', 120, 210, { steps: 8 }], ['down', { button: 'left' }], ['up', { button: 'left' }]])
  })

  it('a right press uses the right button, and typing clicks first', async () => {
    const p = page()
    await (await prepare(p, { do: 'right-press', target: { testid: 'a' } }, find([]))).go()
    await (await prepare(p, { do: 'type', target: { testid: 'a' }, text: 'hi' }, find([]))).go()
    expect(p.said).toEqual([['down', { button: 'right' }], ['up', { button: 'right' }], ['down', { button: 'left' }], ['up', { button: 'left' }], ['type', 'hi', { delay: 45 }]])
  })

  it('a drag holds the button from the part to the other one', async () => {
    const p = page()
    const asked: unknown[] = []
    await (await prepare(p, { do: 'drag', target: { testid: 'a' }, to: { testid: 'b' } }, find(asked))).go()
    expect(asked).toEqual([['a', true], ['b', false]])
    expect(p.said).toEqual([['down', { button: 'left' }], ['move', 550, 650, { steps: 16 }], ['up', { button: 'left' }]])
  })

  it('a drag may end at a share of the far part, past its edge too', async () => {
    const p = page()
    await (await prepare(p, { do: 'drag', target: { testid: 'a' }, to: { testid: 'b' }, toAt: [1.5, 2] }, find([]))).go()
    expect(p.said[1]).toEqual(['move', 650, 800, { steps: 16 }])
  })

  it('a scroll turns the wheel over the part; a resting pointer presses nothing; a key and a wait need no part', async () => {
    const p = page()
    const asked: unknown[] = []
    await (await prepare(p, { do: 'scroll', target: { testid: 'a' }, by: [0, 320] }, find(asked))).go()
    const rest = await prepare(p, { do: 'rest', target: { testid: 'a' } }, find(asked))
    await rest.go()
    await (await prepare(p, { do: 'key', key: 'Enter' }, find(asked))).go()
    const wait = await prepare(p, { do: 'wait' }, find(asked))
    await wait.go()
    expect(wait.move).toBeNull()
    expect(asked).toEqual([['a', true], ['a', false]])
    expect(p.said).toEqual([['wheel', 0, 320], ['key', 'Enter']])
  })

  it('knows every kind a walk may name, and refuses another', async () => {
    expect([...ACTS].sort()).toEqual(['drag', 'key', 'press', 'rest', 'restart', 'right-press', 'scroll', 'type', 'wait'])
    await expect(prepare(page(), { do: 'shake' as never }, find([]))).rejects.toThrow(/cannot do "shake"/)
  })
})

describe('closing the app and starting it again', () => {
  const run = async (target: PartRef | undefined, showing: boolean) => {
    const said: string[] = []
    await closeAndStart({
      act: { do: 'restart', ...(target ? { target } : {}) },
      visible: async () => showing,
      press: async (r) => { said.push(`press ${r.label ?? r.testid}`) },
      ended: async () => { said.push('ended') },
      start: async () => { said.push('start') },
    })
    return said
  }

  it('goes by the window’s own Close button, answers its question, and starts only after the app has ended', async () => {
    expect(CLOSE.testid).toBe('window-close-button')
    expect(await run({ testid: 'close-dialog-save' }, false)).toEqual(['press window-close-button', 'press close-dialog-save', 'ended', 'start'])
  })

  it('answers a question that is already open without pressing Close again, and closes with no question', async () => {
    expect(await run({ testid: 'close-dialog-save' }, true)).toEqual(['press close-dialog-save', 'ended', 'start'])
    expect(await run(undefined, false)).toEqual(['press window-close-button', 'ended', 'start'])
  })
})

describe('the processes a walk ends when it is over', () => {
  const since = Date.parse('2026-01-02T10:00:00Z')
  const rows = [
    { pid: 1, path: 'C:\\guide\\canvas-dark\\data\\helper\\2.1.3-abc\\aicc-helper.exe', started: '2026-01-02T10:00:05Z' },
    { pid: 2, path: 'c:\\GUIDE\\canvas-dark\\data\\helper\\conpty\\OpenConsole.exe', started: '2026-01-02T10:01:00Z' },
    { pid: 3, path: 'C:\\guide\\canvas-dark-2\\data\\helper\\aicc-helper.exe', started: '2026-01-02T10:00:05Z' },
    { pid: 4, path: 'C:\\Program Files\\nodejs\\node.exe', started: '2026-01-02T10:00:05Z' },
    { pid: 5, path: 'C:\\guide\\canvas-dark\\data\\helper\\aicc-helper.exe', started: '2026-01-02T09:00:00Z' },
    { pid: 6, path: null, started: '2026-01-02T10:00:05Z' },
  ]

  it('only those inside its own folder that began after it did', () => {
    expect(ownProcesses(rows, 'C:\\guide\\canvas-dark', since).map((r) => r.pid)).toEqual([1, 2])
    expect(ownProcesses(rows, 'C:\\guide\\canvas-dark\\', since).map((r) => r.pid)).toEqual([1, 2])
  })

  it('ends each of them by its id, and no other', () => {
    const ended: number[] = []
    expect(endOwn('C:\\guide\\canvas-dark', since, { rows: () => rows, end: (pid) => ended.push(pid) })).toBe(2)
    expect(ended).toEqual([1, 2])
  })

  it('are listed with the letters of their paths, whatever the console\'s own character set', () => {
    expect(readFileSync(join(LIB, 'again.cjs'), 'utf8')).toContain('"[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; Get-Process |')
  })

  it('refuses a folder that is a drive or has no name of its own', () => {
    for (const root of ['C:\\', 'C:', '', '\\']) expect(() => ownProcesses(rows, root, since)).toThrow(/a folder of its own/)
  })
})
