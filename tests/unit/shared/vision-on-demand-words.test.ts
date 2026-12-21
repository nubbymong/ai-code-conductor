// 2.1.3-beta.42 (lane MACU42, PR 2, #787): what a vision tool answers when its
// browser could not be made ready, and the numbers it names, in the one place
// main's start and the Services row both read them from (shared/agent-tools.ts,
// shared/service-health.ts). One line each, no stack, no path: the answer goes
// to the agent and is shown in a log.
import { describe, it, expect } from 'vitest'
import {
  VISION_IDLE_MINUTES, VISION_START_WAIT_SECONDS, visionStoppedWords, visionCouldNotStartWords, visionNoAnswerWords, visionPageGoneWords, visionUnavailableWords,
} from '../../../src/shared/agent-tools'
import { VISION_BROWSER_WORD, VISION_BROWSER_STATES, VISION_BROWSER_HINT } from '../../../src/shared/service-health'
import healthSource from '../../../src/shared/service-health.ts?raw'

describe('the numbers the words name', () => {
  it('15 minutes idle, 30 seconds to start', () => {
    expect(VISION_IDLE_MINUTES).toBe(15)
    expect(VISION_START_WAIT_SECONDS).toBe(30)
  })
})

describe('what a call is told', () => {
  it('Stop browser: says it was stopped, and where to start it again (the words of Vision not connected, unchanged)', () => {
    expect(visionStoppedWords()).toMatch(/stopped/)
    expect(visionStoppedWords()).toContain("Start browser in the MCP server row's menu in Services")
    expect(visionUnavailableWords(null)).toBe("Vision not connected. Use Start browser in the MCP server row's menu in Services to start the browser.")
  })

  it('a start that failed: the reason, in one line', () => {
    const w = visionCouldNotStartWords('spawn x ENOENT')
    expect(w).toContain('could not be started')
    expect(w).toContain('spawn x ENOENT')
    expect(w).not.toMatch(/\n/)
  })

  it('a start that did not answer: the 30 seconds, and the problem when one is known', () => {
    expect(visionNoAnswerWords(null)).toMatch(/did not answer within 30 s/)
    expect(visionNoAnswerWords('spawn x ENOENT')).toContain('spawn x ENOENT')
  })

  it('a page the idle end took: the 15 minutes and the tool that opens it again', () => {
    const w = visionPageGoneWords()
    expect(w).toContain('15 minutes')
    expect(w).toContain('vision_navigate')
  })

  it('no sentence of these names a person, a machine, a path or an address', () => {
    for (const w of [visionStoppedWords(), visionCouldNotStartWords('r'), visionNoAnswerWords(null), visionPageGoneWords()]) {
      expect(w).not.toMatch(/[A-Za-z]:\\|\/Users\/|\d+\.\d+\.\d+\.\d+/)
    }
  })
})

describe('the row\'s words', () => {
  it('each state has one word of one word, and Idle is the one for a browser nothing needed', () => {
    expect(VISION_BROWSER_STATES).toEqual(['idle', 'starting', 'running', 'held', 'stopped', 'off'])
    for (const s of VISION_BROWSER_STATES) expect(VISION_BROWSER_WORD[s]).toMatch(/^[A-Z][a-z]+$/)
    expect(VISION_BROWSER_WORD.idle).toBe('Idle')
  })

  it('a browser started from Services reads Running, and its hover line says it stays until Stop browser: the idle end leaves it', () => {
    expect(VISION_BROWSER_WORD.held).toBe('Running')
    expect(VISION_BROWSER_HINT.held).toBe('Started from Services; stays until Stop browser')
    expect(VISION_BROWSER_HINT.held).not.toMatch(/minutes|closes/i)
  })

  it('every hover line that names the minutes is built from VISION_IDLE_MINUTES, with no second copy of the number, and says the end waits for a session using the page', () => {
    expect(VISION_BROWSER_HINT.idle).toBe(`Starts at the first vision call; closes ${VISION_IDLE_MINUTES} minutes after the last one, later while a session using it works`)
    expect(VISION_BROWSER_HINT.running).toBe(`Closes ${VISION_IDLE_MINUTES} minutes after the last vision call, later while a session using it works`)
    const at = healthSource.indexOf('export const VISION_BROWSER_HINT')
    const block = healthSource.slice(at, healthSource.indexOf('\n}', at))
    expect(block).not.toMatch(/\b15\b/)
    expect((block.match(/\$\{VISION_IDLE_MINUTES\}/g) ?? []).length).toBe(2)
  })

  it('the hover lines that do not close the browser by the clock name no minutes', () => {
    for (const s of ['starting', 'held', 'stopped', 'off'] as const) expect(VISION_BROWSER_HINT[s]).not.toMatch(/minutes|later while/)
  })
})
