// 2.1.3-beta.13 B2: TerminalView keeps the last title its terminal's output
// set, for the run that set it (keepTerminalTitle), beside its screen reader in
// the registry. While a reply streams Codex draws no busy row, only a braille
// spinner at the start of its title.
//
// Not checked here:
//  - TerminalView's own hunk, which hands keepTerminalTitle's reader to the
//    registry (tests/unit/renderer/terminalview-hidden-output.test.tsx);
//  - what a command does while the title spins: main types every Codex command
//    since 2.1.3-beta.42 (tests/unit/main/codex-title-busy.test.ts,
//    codex-composer-first-command.test.ts);
//  - the rule itself (tests/unit/shared/codex-screen-title.test.ts).
import { describe, it, expect } from 'vitest'
import { Terminal } from '@xterm/headless'
import { registerScreenReader, readSessionScreen, readSessionTitle, keepTerminalTitle } from '../../../src/renderer/components/terminal/screenRegistry'
import { markSpawned, clearSpawned } from '../../../src/renderer/ptyTracker'

const SPIN = `${String.fromCharCode(0x2839)} work`

describe('the registry holds a terminal\'s title reader beside its screen reader', () => {
  it('answers the registered title; a newer registration replaces it, whatever the older one\'s unregister does', () => {
    const offA = registerScreenReader('tb1', () => [], () => 'a')
    expect(readSessionTitle('tb1')).toBe('a')
    const offB = registerScreenReader('tb1', () => [{ text: 'b', typed: 'b' }])
    expect(readSessionTitle('tb1')).toBeNull()
    offA()
    expect(readSessionScreen('tb1')).toEqual([{ text: 'b', typed: 'b' }])
    offB()
    expect(readSessionScreen('tb1')).toBeNull()
  })

  it('no terminal, or a reader that throws: no title, and no throw', () => {
    expect(readSessionTitle('tb-none')).toBeNull()
    const off = registerScreenReader('tb2', () => [], () => { throw new Error('disposed') })
    expect(readSessionTitle('tb2')).toBeNull()
    off()
  })
})

describe('keepTerminalTitle: the last title, for the run that set it', () => {
  it('follows the terminal\'s output, and answers nothing once another spawn replaced the run or the run ended', async () => {
    const term = new Terminal({ cols: 40, rows: 5, allowProposedApi: true })
    const write = (data: string): Promise<void> => new Promise((done) => term.write(data, done))
    try {
      markSpawned('tb3')
      const read = keepTerminalTitle('tb3', term)
      expect(read()).toBeNull()
      await write(`\x1b]0;${SPIN}\x07`)
      expect(read()).toBe(SPIN)
      await write('\x1b]0;work\x07')
      expect(read()).toBe('work')
      markSpawned('tb3')
      expect(read()).toBeNull()
      await write(`\x1b]0;${SPIN}\x07`)
      expect(read()).toBe(SPIN)
      clearSpawned('tb3')
      expect(read()).toBeNull()
    } finally {
      term.dispose()
      clearSpawned('tb3')
    }
  })

  it('a terminal with no title events keeps none', () => {
    markSpawned('tb4')
    expect(keepTerminalTitle('tb4', {})()).toBeNull()
    clearSpawned('tb4')
  })
})
