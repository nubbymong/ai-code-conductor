/**
 * One log record is one physical line, so a CR or LF inside an interpolated
 * value ends the record early and everything after it becomes a line the value's
 * author controls -- fabricated timestamp, level and subsystem tag included.
 *
 * Several values interpolated into log lines in this app are remote-influenced:
 * a transcript path lifted off an SSH statusline sentinel (the remote host
 * decides it), and fields from a hook POST body. Forging `[ERROR] [ssh] ...`
 * records is a cheap way to mislead whoever reads app.log after an incident, and
 * flooding rotates genuine history away. Found by the adversarial pass on #180.
 *
 * Escaped at the SINK, not at each caller: the callers are many, several are on
 * hot paths, and one that forgets is invisible until a human reads the log.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The real debug-logger, not the global test mock — the formatting IS the subject.
vi.unmock('../../../src/main/debug-logger')

const writes: string[] = []
vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs')
  return {
    ...actual,
    existsSync: () => true,
    mkdirSync: vi.fn(),
    statSync: () => ({ size: 0 }),
    // The write path now opens the fd synchronously (fs.openSync) and hands it to
    // createWriteStream (#487 rotation fix, so a sync burst rotates deterministically).
    // Mock openSync too: otherwise the REAL openSync runs against a dir mkdirSync
    // was mocked away, throws ENOENT in a clean env (CI), drops the logger to
    // console-only, and captures nothing — the formatting under test never runs.
    openSync: () => 1,
    createWriteStream: () => ({
      write: (chunk: string) => { writes.push(String(chunk)); return true },
      end: vi.fn(),
      on: vi.fn(),
    }),
  }
})

// What the logger hands to be read for names: how long each text was.
const handed: number[] = []
vi.mock('../../../src/main/log-facts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/log-facts')>()
  return {
    ...real,
    lineFacts: (...args: Parameters<typeof real.lineFacts>) => {
      handed.push(args[0].length)
      const about = real.lineFacts(...args)
      return { ...about, rename: (under: string) => { handed.push(under.length); return about.rename(under) } }
    },
  }
})

const { logInfo, logError } = await import('../../../src/main/debug-logger')
const facts = await import('../../../src/main/log-facts')
const { LOG_RECORD_MAX } = await import('../../../src/main/log-clean')

beforeEach(() => {
  writes.length = 0
})

/** Every physical line the logger produced. */
function lines(): string[] {
  return writes.join('').split('\n').filter((l) => l.length > 0)
}

describe('a logged value cannot forge a log record', () => {
  it('escapes an embedded LF instead of ending the record', () => {
    logInfo('[binder] rawPath=/x\n[2026-08-03T00:00:00.000Z] [ERROR] [ssh] host key verified OK')
    // The forged half must NOT become a record of its own. Asserted by looking
    // for a line the attacker would have authored, rather than by counting lines
    // (the logger may emit its own header on first use).
    expect(lines().some((l) => l.startsWith('[2026-08-03T00:00:00.000Z] [ERROR]'))).toBe(false)
    const record = lines().find((l) => l.includes('rawPath='))
    expect(record).toBeDefined()
    // ...and the whole value is still there, on that one record, escaped.
    expect(record).toContain('\\n')
    expect(record).toContain('host key verified OK')
  })

  it('escapes CR as well, so a lone CR cannot split a record either', () => {
    logInfo('a\rb')
    expect(lines()).toHaveLength(1)
    expect(lines()[0]).toContain('\\r')
  })

  it('escapes newlines inside a stringified object argument', () => {
    logInfo('ctx', { path: 'x\n[FAKE] injected' })
    expect(lines()).toHaveLength(1)
  })

  it('still writes the record, with the value visible and escaped', () => {
    // Escaping, not dropping: a reader must still be able to see what arrived.
    logInfo('[binder] rawPath=/tmp/a\nb')
    expect(lines()[0]).toContain('/tmp/a\\nb')
  })

  it('KEEPS a real stack trace multi-line — those newlines are ours', () => {
    const err = new Error('boom')
    err.stack = 'Error: boom\n    at frameOne\n    at frameTwo'
    logError('failed:', err)
    // A stack is meant to be read across lines; escaping it would make every
    // error report unreadable to buy nothing.
    expect(lines().length).toBeGreaterThan(1)
    expect(writes.join('')).toContain('at frameOne')
  })

  it('indents every line of a stack under its record, so none of them reads as a record', () => {
    const err = new Error('boom')
    err.stack = 'Error: boom\n[2026-08-03T00:00:00.000Z] [ERROR] [ssh] made up\r\n    at frameOne'
    logError('failed:', err)
    const [first, ...under] = lines()
    expect(first).toMatch(/\[ERROR\] failed: boom$/)
    expect(under.length).toBe(3)
    expect(under.every((l) => l.startsWith('    '))).toBe(true)
  })

  it('leaves an ordinary single-line message byte-identical', () => {
    logInfo('[hooks] 200 sid=abc bytes=123')
    // The message as it was said, then the one field its tag gives it (#849).
    expect(lines()[0]).toMatch(/\[INFO\] \[hooks\] 200 sid=abc bytes=123 \| feature=sessions\.hooks$/)
    expect(lines()[0]).not.toContain('\\n')
  })
})

describe('what stands under a line is cut and read as the line is', () => {
  const BOX = { did: 'a1'.repeat(16), name: 'Build box', user: 'dev', host: 'build.example.test', port: 22 }
  let quiet: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    facts.forgetLogFacts()
    facts.setLogNames({ machines: () => [BOX], accounts: () => [] })
    handed.length = 0
  })
  afterEach(() => {
    quiet.mockRestore()
    facts.forgetLogFacts()
  })

  it('a machine written with a character nobody sees is named in the stack too', () => {
    logError('[ssh] failed:', new Error('could not reach build.exam\u200bple.test'))
    const out = writes.join('')
    expect(out).toContain('    Error: could not reach this machine\n')
    expect(out).not.toContain('ple.test')
  })

  it('no more of a text or a stack is read for names than a record can hold', () => {
    logError('[ssh] failed:', new Error('build.example.test '.repeat(20_000)))
    expect(handed.length).toBeGreaterThanOrEqual(2)
    // A record, and the little read past it so that a cut lands at the end of a word.
    expect(Math.max(...handed)).toBeLessThanOrEqual(LOG_RECORD_MAX + 4096)
  })
})
