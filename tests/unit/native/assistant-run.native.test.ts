// HOST QUARANTINE: opens a real terminal and starts processes of its own, and stops them. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// The installer run (src/main/assistant-run.ts) against a real terminal and a real child of this file's own, on each
// system: a stand-in package whose one recipe runs a script this file writes. No installer is started. Under
// Electron-as-Node (npm run test:unit:native), so the terminal library is the one the app loads.
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startAssistantRun, stopAssistantRun, assistantRunUnderWay, _resetAssistantRunForTest, type AssistantRunPorts, type AssistantRunListener } from '../../../src/main/assistant-run'
import type { InstallRecipe } from '../../../src/main/providers/core'
import { pidAnswers } from '../../helpers/started-processes'

const ID = 'stand-in' as never
const platform = process.platform as 'win32' | 'darwin' | 'linux'
let root = ''

const recipeFor = (script: string): InstallRecipe => ({
  id: 'stand-in-install', providerId: ID, purpose: 'install', platform, publisher: 'This test', sourceUrl: 'https://example.test/',
  command: ['node', script], displayCommand: 'node script', method: 'package-manager', needsNetwork: false, mayElevate: false,
  autoRunAllowed: true, answers: [{ when: 'Start the tool now?', send: 'n\r' }],
})

/** A script of the test's own, and the ports that run it as the app runs a recipe. */
function ports(name: string, body: string, found = true): AssistantRunPorts {
  const script = join(root, `${name}.js`)
  writeFileSync(script, body)
  return {
    platform,
    env: () => ({ ...process.env }) as Record<string, string>,
    packageOf: () => ({ setup: { installRecipes: () => [recipeFor(script)], discover: async () => ({ state: found ? 'found' : 'missing', compatibility: 'unknown', checkedAt: 0 }) as never } }),
    open: realOpen,
    refreshPath: async () => {},
    addToPath: async () => {},
    offeredUpdates: () => [],
  }
}
let realOpen: AssistantRunPorts['open']
const REQUEST = { providerId: ID, recipeId: 'stand-in-install', method: 'package-manager' as const }

function heard(): { listener: AssistantRunListener; lines: string[]; ends: string[]; ended: Promise<string>; until(match: RegExp): Promise<RegExpMatchArray> } {
  const lines: string[] = []
  const ends: string[] = []
  let done: (v: string) => void = () => {}
  const ended = new Promise<string>((resolve) => { done = resolve })
  return {
    lines, ends, ended,
    listener: { line: (t) => { lines.push(t) }, ended: (o) => { ends.push(o); done(o) } },
    until: async (match) => {
      await vi.waitFor(() => { expect(lines.join('\n')).toMatch(match) }, { timeout: 60_000, interval: 50 })
      return lines.join('\n').match(match)!
    },
  }
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'ccc-run-real-'))
  // The terminal the app opens, taken from the module's own ports.
  realOpen = (await import('../../../src/main/assistant-run')).REAL_PORTS.open
})
afterAll(() => { rmSync(root, { recursive: true, force: true }) })
afterEach(() => { stopAssistantRun(); _resetAssistantRunForTest() })

describe('a real terminal and a real child', () => {
  it('the output arrives line by line, the question is answered, and the end is told once by the look', async () => {
    const h = heard()
    const p = ports('ask', `
      process.stdout.write('one\\n')
      setTimeout(() => {
        process.stdout.write('two\\n')
        process.stdout.write('Start the tool now? [y/N] ')
        process.stdin.setEncoding('utf8')
        process.stdin.once('data', (d) => { process.stdout.write('\\nanswered ' + d.trim() + '\\n'); process.exit(3) })
      }, 200)
    `)
    expect(startAssistantRun(REQUEST, h.listener, p)).toEqual({ started: true })
    await h.until(/^one$/m)
    expect(await h.ended).toBe('installed')
    expect(h.lines.join('\n')).toMatch(/one[\s\S]*two[\s\S]*answered n/)
    expect(h.ends).toEqual(['installed'])
  }, 120_000)

  it('Stop ends the whole tree, a child of the installer too, and the end is told once', async () => {
    const h = heard()
    const p = ports('tree', `
      const { spawn } = require('node:child_process')
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
      process.stdout.write('pids ' + process.pid + ' ' + child.pid + ' end\\n')
      setInterval(() => {}, 1000)
    `)
    startAssistantRun(REQUEST, h.listener, p)
    expect(startAssistantRun(REQUEST, h.listener, p)).toEqual({ started: false, reason: 'busy' })
    // "end" after them: an unfinished line is shown too, and a number cut short reads as a smaller one.
    const [, parent, child] = await h.until(/pids (\d+) (\d+) end/)
    expect([pidAnswers(Number(parent)), pidAnswers(Number(child))]).toEqual([true, true])
    stopAssistantRun()
    expect(await h.ended).toBe('stopped')
    await vi.waitFor(() => { expect([pidAnswers(Number(parent)), pidAnswers(Number(child))]).toEqual([false, false]) }, { timeout: 30_000, interval: 100 })
    expect(h.ends).toEqual(['stopped'])
    expect(assistantRunUnderWay()).toBe(false)
  }, 120_000)

  // On Windows the tree is ended by taskkill /T /F, which no program can ignore: the case above holds it there.
  it.skipIf(platform === 'win32')('a child that ignores the first signals is ended by force, and Stop is told no sooner', async () => {
    const h = heard()
    const p = ports('stubborn', `
      const { spawn } = require('node:child_process')
      const deaf = "process.on('SIGTERM', () => {}); process.on('SIGHUP', () => {}); process.stdout.write('ready'); setInterval(() => {}, 1000)"
      const child = spawn(process.execPath, ['-e', deaf], { stdio: ['ignore', 'pipe', 'ignore'] })
      child.stdout.once('data', () => { process.stdout.write('pids ' + process.pid + ' ' + child.pid + ' end\\n') })
      setInterval(() => {}, 1000)
    `)
    startAssistantRun(REQUEST, h.listener, p)
    const [, , child] = await h.until(/pids (\d+) (\d+) end/)
    expect(pidAnswers(Number(child))).toBe(true)
    stopAssistantRun()
    expect(await h.ended).toBe('stopped')
    // Ended by then: only the system's own tidying of it is left.
    await vi.waitFor(() => { expect(pidAnswers(Number(child))).toBe(false) }, { timeout: 1_000, interval: 20 })
  }, 120_000)
})
