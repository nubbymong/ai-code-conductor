/**
 * 2.1.3-beta.43: what the remote e2e app check keeps when one of its tests ends red, and only then, in the folder its job
 * uploads (tests/e2e/helpers/red-evidence.ts): the end of the app's log and of its freeze record, the test's error context
 * and one picture of the window. CI run 51451635731 ended red on a click the window never answered, and nothing that was
 * uploaded could say why. The folder is part of a public artifact, so every text is scrubbed, and nothing at all is kept
 * of a run whose password is in one of them.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { keepRedEvidence, type RedSources, type RedTest } from '../e2e/helpers/red-evidence'

const PASSWORD = 'correct horse battery staple'
const TITLE = 'E1: the machine is added from its saved config, and checked'
const SLUG = 'E1-the-machine-is-added-from-its-saved-config-and-checked'

let base = ''
let out = ''
let data = ''
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-red-'))
  out = path.join(base, 'out')
  data = path.join(base, 'data')
  fs.mkdirSync(path.join(data, 'debug'), { recursive: true })
})
afterEach(() => {
  vi.useRealTimers()
  fs.rmSync(base, { recursive: true, force: true })
})

/** A test as Playwright hands it to a hook; its error-context.md is Playwright's, where it wrote one. */
function redTest(over: Partial<RedTest> = {}): RedTest {
  return { title: TITLE, status: 'failed', expectedStatus: 'passed', errors: [{ message: 'the card is not there', stack: 'Error: the card is not there\n    at spec.ts:1:1' }], outputPath: (name) => path.join(base, 'results', name), ...over }
}

const tailOf = vi.fn((file: string, bytes: number): string | null => {
  try {
    const buf = fs.readFileSync(file)
    return buf.subarray(Math.max(0, buf.length - bytes)).toString('utf8')
  } catch { return null }
})
function sources(over: Partial<RedSources> = {}): RedSources & { screenshot: ReturnType<typeof vi.fn> } {
  const screenshot = vi.fn(async () => Buffer.from('a picture'))
  return { outDir: out, dataDir: data, repoRoot: base, password: PASSWORD, appLog: (dir) => tailOf(path.join(dir, 'debug', 'app.log'), 64 * 1024), tail: tailOf, window: { screenshot }, screenshot, ...over }
}
const kept = (name = SLUG): string[] => {
  const dir = path.join(out, 'red', name)
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
}
const read = (file: string): string => fs.readFileSync(path.join(out, 'red', SLUG, file), 'utf8')
const writeLog = (text: string): void => fs.writeFileSync(path.join(data, 'debug', 'app.log'), text)
const writeFreezes = (text: string): void => fs.writeFileSync(path.join(data, 'debug', 'freezes.jsonl'), text)

describe('what a red test of the remote e2e app check keeps', () => {
  it('nothing of a test that ended as expected: nothing is read, no picture, no folder', async () => {
    writeLog('a line\n')
    for (const test of [redTest({ status: 'passed' }), redTest({ status: 'skipped', expectedStatus: 'skipped' })]) {
      const from = sources()
      tailOf.mockClear()
      await keepRedEvidence(test, from)
      expect(tailOf).not.toHaveBeenCalled()
      expect(from.screenshot).not.toHaveBeenCalled()
    }
    expect(fs.existsSync(out)).toBe(false)
  })

  it('nothing where the job names no folder', async () => {
    const from = sources({ outDir: '' })
    await keepRedEvidence(redTest(), from)
    expect(from.screenshot).not.toHaveBeenCalled()
  })

  it('a red one: the end of the app log, the freeze record beside it, the error context Playwright wrote, and the window\'s picture', async () => {
    writeLog(`start of the log\n${'x'.repeat(100)}\n`.repeat(2000) + 'the last line of the log\n')
    writeFreezes('{"kind":"window","ms":30000}\n')
    fs.mkdirSync(path.join(base, 'results'), { recursive: true })
    fs.writeFileSync(path.join(base, 'results', 'error-context.md'), '# Error details\nperforming click action\n')
    const from = sources()
    await keepRedEvidence(redTest(), from)
    expect(kept()).toEqual(['app.log', 'error-context.md', 'freezes.jsonl', 'window.png'])
    expect(read('app.log')).toContain('the last line of the log')
    expect(read('app.log').length).toBeLessThanOrEqual(64 * 1024)
    expect(read('freezes.jsonl')).toContain('"ms":30000')
    expect(read('error-context.md')).toContain('performing click action')
    expect(read('window.png')).toBe('a picture')
    expect(from.screenshot).toHaveBeenCalledWith({ timeout: 5000 })
  })

  it('a timed out one, with no file of Playwright\'s yet (a failed beforeAll): the errors themselves, their colours taken out', async () => {
    await keepRedEvidence(redTest({ status: 'timedOut', errors: [{ message: 'no stack here' }, { stack: 'Error: \u001b[31mwaited too long\u001b[39m\n    at spec.ts:9:9' }] }), sources({ window: null }))
    expect(kept()).toEqual(['error-context.md'])
    expect(read('error-context.md')).toBe('no stack here\n\nError: waited too long\n    at spec.ts:9:9')
  })

  it('every text is scrubbed as the job\'s other readings are: the data dir by its label, a token-shaped value not kept', async () => {
    writeLog(`[INFO] the log is ${path.join(data, 'debug', 'app.log')} token=0123456789abcdef0123456789abcdef01234567\n`)
    await keepRedEvidence(redTest(), sources())
    expect(read('app.log')).toContain('<data>')
    expect(read('app.log')).not.toContain(data)
    expect(read('app.log')).not.toContain('0123456789abcdef0123456789abcdef01234567')
  })

  it('the password in any text: nothing of the test is kept but that it was there, and no picture is taken', async () => {
    for (const where of ['log', 'freezes', 'error'] as const) {
      fs.rmSync(out, { recursive: true, force: true })
      writeLog(where === 'log' ? `typed ${PASSWORD}\n` : 'a line\n')
      writeFreezes(where === 'freezes' ? `{"label":"${PASSWORD}"}\n` : '{}\n')
      const from = sources()
      await keepRedEvidence(redTest(where === 'error' ? { errors: [{ stack: `locator.fill: fill("${PASSWORD}")` }] } : {}), from)
      expect(kept(), where).toEqual(['leaked.json'])
      expect(read('leaked.json'), where).toBe('{"leaked":true}')
      expect(from.screenshot, where).not.toHaveBeenCalled()
    }
  })

  it('a picture that does not come within 5 s is skipped, and one that fails too; the texts are kept and nothing throws', async () => {
    writeLog('a line\n')
    vi.useFakeTimers()
    let done = false
    const hung = keepRedEvidence(redTest(), sources({ window: { screenshot: () => new Promise<Buffer>(() => {}) } })).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(4_999)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await hung
    expect(done).toBe(true)
    expect(kept()).toEqual(['app.log', 'error-context.md'])
    fs.rmSync(out, { recursive: true, force: true })
    await keepRedEvidence(redTest(), sources({ window: { screenshot: async () => { throw new Error('Target closed') } } }))
    expect(kept()).toEqual(['app.log', 'error-context.md'])
  })

  it('a read that throws does not take the rest, and the hook is never failed by it', async () => {
    writeFreezes('{}\n')
    await expect(keepRedEvidence(redTest(), sources({ appLog: () => { throw new Error('EPERM') } }))).resolves.toBeUndefined()
    expect(kept()).toEqual(['error-context.md', 'freezes.jsonl', 'window.png'])
  })
})

describe('tests/e2e/remote-app-machine.spec.ts asks for it in each afterAll, before the app is closed', () => {
  const spec = fs.readFileSync(path.resolve(__dirname, '../e2e/remote-app-machine.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  /** Each afterAll of the file, from its first line on; its own close of the app is the first one found there. */
  const hooks = spec.split('test.afterAll(async ({}, testInfo) => {').slice(1)

  it('every afterAll of the file is one of the three that keep it', () => {
    expect(spec.match(/test\.afterAll\(/g)).toHaveLength(3)
    expect(hooks).toHaveLength(3)
    for (const hook of hooks) {
      const asked = hook.indexOf('await keepRed(testInfo, ')
      expect(asked, hook).toBeGreaterThanOrEqual(0)
      expect(hook.indexOf('closeIsolatedApp('), hook).toBeGreaterThan(asked)
    }
  })

  it('with the spec\'s own log reader, its own tail, the run\'s password and the folder the job uploads', () => {
    expect(spec).toContain('keepRedEvidence(testInfo, { outDir: OUT, dataDir: dir, repoRoot: WATCH_REPO_ROOT, password, appLog: startAppLog, tail: fileTail, window: page })')
  })
})
