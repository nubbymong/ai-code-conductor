/**
 * No limit of a close or an update gets longer (2.1.3-beta.42, WAIT42 PR 5, #823).
 *
 * The steps this lane adds (the cover's words, a worker that starts the installer, a limit on the save) must not make a close or
 * a quit wait longer than it did in beta.41, in any case, a silent logging process included. Each bound is pinned here by its number,
 * read from its own file; the ones that are not exported are read out of the source text, so a change to one of them is a change
 * a reviewer sees in this file too.
 *
 * The 11 s of a close is the three that follow one another: the sessions' wait (the cap gracefulExitAllPty is given), the window's
 * give-back after it, and the wait for node-pty's exit calls of the terminals that were killed. (The planner's reading of the bounds.)
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GIVE_BACK_MS, SESSION_CAP_MS } from '../../../src/main/close-sessions'
import { SAVE_RESUME_LIMIT_MS } from '../../../src/renderer/session-persistence'

const ROOT = join(__dirname, '../../..')
const text = (file: string): string => readFileSync(join(ROOT, file), 'utf-8').replace(/\r\n/g, '\n')

/** The number a source file gives a constant: `NAME = 1_500`, `NAME = 1500` or `NAME: number = 4_000`. */
function constantOf(file: string, name: string): number {
  const match = new RegExp(`\\b${name}\\b[^=\\n]*=\\s*([0-9][0-9_]*)\\b`).exec(text(file))
  if (!match) throw new Error(`${name} is not given a number in ${file}`)
  return Number(match[1].replace(/_/g, ''))
}

describe('the bounds of a close, as they were in beta.41', () => {
  it('the window is given back 5 s after the sessions have ended, and the sessions have 5 s', () => {
    expect(GIVE_BACK_MS).toBe(5_000)
    expect(SESSION_CAP_MS).toBe(5_000)
  })

  it('a quit waits 1 s at most for node-pty to report the ends of the terminals it killed', () => {
    expect(constantOf('src/main/sessions/process-gone.ts', 'KILLED_END_WAIT_MS')).toBe(1_000)
  })

  it('the holders have 1.5 s to say they ended, at a quit and at an update', () => {
    expect(constantOf('src/main/session-helper/app-wiring.ts', 'QUIT_WAIT_MS')).toBe(1_500)
    expect(constantOf('src/main/session-helper/app-wiring.ts', 'UPDATE_END_WAIT_MS')).toBe(1_500)
  })

  it('an update hardens the config folder for 4 s at most', () => {
    expect(constantOf('src/main/ipc/update-handlers.ts', 'UPDATE_HARDEN_AHEAD_MS')).toBe(4_000)
  })

  it('a question to the logging process has its own 15 s, and the save step now cuts it to 2 s for all tabs together', () => {
    expect(constantOf('src/main/logging/log-supervisor.ts', 'DEFAULT_QUERY_TIMEOUT_MS')).toBe(15_000)
    expect(SAVE_RESUME_LIMIT_MS).toBe(2_000)
    expect(SAVE_RESUME_LIMIT_MS).toBeLessThan(constantOf('src/main/logging/log-supervisor.ts', 'DEFAULT_QUERY_TIMEOUT_MS'))
  })

  it('the 11 s of a close are the first three together', () => {
    const killed = constantOf('src/main/sessions/process-gone.ts', 'KILLED_END_WAIT_MS')
    expect(SESSION_CAP_MS + GIVE_BACK_MS + killed).toBe(11_000)
  })

  it('the window is hidden for a close and given back at the cap and the give-back together: this lane gives the cover no longer', () => {
    // endSessionsForClose arms its bound from the hide: the cap plus the give-back, 10 s, and no step of the cover moves it.
    const source = text('src/main/close-sessions.ts')
    expect(source).toMatch(/const bound = SESSION_CAP_MS \+ GIVE_BACK_MS/)
  })
})
