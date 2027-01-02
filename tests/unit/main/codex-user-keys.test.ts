// [host] 2.1.3-beta.42 (#853): the keys of the user's own are counted on the
// tab's run from what the window writes, the terminal's own reports left out,
// and main's Codex rule is handed that count, so it types nothing a second
// time once the user has pressed a key (tests/unit/main/codex-composer-turn.test.ts
// holds the rule).
import { describe, it, expect, vi } from 'vitest'
import type { IPty } from 'node-pty'
import type { ComposerSubmitDeps } from '../../../src/main/providers/codex/composer-submit'

const h = vi.hoisted(() => ({ deps: null as ComposerSubmitDeps | null }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: vi.fn(() => ({})) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/providers/codex/composer-submit', async (original) => ({
  ...(await original<typeof import('../../../src/main/providers/codex/composer-submit')>()),
  submitToCodexComposer: vi.fn(async (_text: string, deps: ComposerSubmitDeps) => { h.deps = deps; return { delivered: true } }),
}))

const { adoptRun } = await import('../../../src/main/sessions/session-directory')
const { isTerminalReport, noteUserKeys, userKeysOf } = await import('../../../src/main/sessions/run-input')
const screen = await import('../../../src/main/providers/codex/session-screen')

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
const proc = (pid: number): IPty => ({ pid, write: () => {}, kill: () => {}, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }) }) as unknown as IPty
const run = (id: string, pid: number) => adoptRun(id, { ptyProcess: proc(pid), window: {} as never, agent: null, appStartedCli: false })

describe('what the window writes that is no key of the user\'s', () => {
  it.each([
    ['focus in', `${ESC}[I`], ['focus out', `${ESC}[O`],
    ['a cursor position', `${ESC}[24;80R`], ['an extended cursor position', `${ESC}[?24;80;1R`], ['a status answer', `${ESC}[0n`],
    ['device attributes', `${ESC}[?62;22c`], ['secondary device attributes', `${ESC}[>0;276;0c`],
    ['a mode answer', `${ESC}[?2004;1$y`], ['the keyboard protocol\'s flags', `${ESC}[?0u`], ['a window size', `${ESC}[8;36;120t`],
    ['a mouse report', `${ESC}[<64;10;5M`], ['a colour answer', `${ESC}]10;rgb:cccc/dddd/f4f4${ESC}\\`], ['the same, BEL closed', `${ESC}]11;rgb:0000/0000/0000${BEL}`],
    ['a version answer', `${ESC}P>|xterm.js(6.0.0)${ESC}\\`], ['two reports in one write', `${ESC}[I${ESC}[24;80R`],
  ])('%s', (_name, data) => {
    expect(isTerminalReport(data)).toBe(true)
  })

  it.each([
    ['a letter', 'a'], ['Enter', '\r'], ['Tab', '\t'], ['Backspace', String.fromCharCode(0x7f)], ['Ctrl+C', String.fromCharCode(3)], ['Ctrl+U', String.fromCharCode(0x15)],
    ['Escape', ESC], ['an arrow', `${ESC}[A`], ['a modified arrow', `${ESC}[1;5C`], ['Delete', `${ESC}[3~`], ['Alt and a letter', `${ESC}v`], ['Enter in the keyboard protocol', `${ESC}[13u`],
    ['a paste', `${ESC}[200~words\rmore${ESC}[201~`], ['a report with a key behind it', `${ESC}[I\r`],
  ])('%s is a key', (_name, data) => {
    expect(isTerminalReport(data)).toBe(false)
  })
})

describe('the count on the tab\'s run', () => {
  it('counts keys, not reports, and starts again with a new run', () => {
    expect(userKeysOf('no-run')).toBe(0)
    noteUserKeys('no-run', 'a')
    run('keys-1', 1)
    for (const data of ['a', `${ESC}[I`, '\r', `${ESC}[24;80R`, '']) noteUserKeys('keys-1', data)
    expect(userKeysOf('keys-1')).toBe(2)
    run('keys-1', 2)
    expect(userKeysOf('keys-1')).toBe(0)
  })

  it('is what main\'s Codex rule reads for that tab', async () => {
    run('keys-2', 3)
    screen.openCodexScreen('keys-2', { cols: 80, rows: 24, write: () => {}, current: () => true, clamp: (data) => data })
    await screen.submitCodexText('keys-2', 'words', { readyWaitMs: 1 })
    expect(h.deps?.userKeys?.()).toBe(0)
    noteUserKeys('keys-2', '\r')
    expect(h.deps?.userKeys?.()).toBe(1)
    screen.closeCodexScreen('keys-2')
  })
})
