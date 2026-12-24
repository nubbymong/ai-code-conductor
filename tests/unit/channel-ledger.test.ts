// tests/unit/channel-ledger.test.ts
//
// 2.1.3-beta.43: the ledger's clean-up runs when the first line of a new day is written, after the window has drawn. It deletes only files the
// app made itself, by their exact name form, inside its own folder, not links, older than 30 days: never today's, never another name. These
// delete files of the user's installation, so each rule has its own case, on a real folder.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const h = vi.hoisted(() => ({ root: '', logged: [] as string[] }))
vi.mock('../../src/main/channel-storage', async () => {
  const fs = await import('fs')
  return {
    channelsDir: () => h.root,
    appendLine: (name: string, line: string) => { fs.mkdirSync(h.root, { recursive: true }); fs.appendFileSync(`${h.root}/${name}`, `${line}\n`) },
  }
})
vi.mock('../../src/main/debug-logger', () => ({ logInfo: (m: string) => { h.logged.push(m) }, logWarn: (m: string) => { h.logged.push(m) }, logError: (m: string) => { h.logged.push(m) } }))
vi.mock('../../src/main/hooks/hook-payload-redactor', () => ({ redactHookPayload: <T>(v: T): T => v }))

type Ledger = typeof import('../../src/main/channel-ledger')
let ledger: Ledger
const made: string[] = []
const NOW = new Date('2026-05-27T09:00:00Z')
const day = (offset: number): string => new Date(NOW.getTime() + offset * 86_400_000).toISOString().slice(0, 10)
const stamp = (offset: number): string => (NOW.getTime() + offset * 86_400_000).toString(36)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  const base = mkdtempSync(join(tmpdir(), 'ledger-'))
  made.push(base)
  h.root = join(base, 'conductor-channels')
  h.logged.length = 0
  mkdirSync(join(h.root, 'attachments'), { recursive: true })
  vi.resetModules()
  ledger = await import('../../src/main/channel-ledger')
})
afterEach(() => { vi.useRealTimers() })
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })

const put = (name: string): string => { const f = join(h.root, name); writeFileSync(f, 'x'); return f }
const line = (): string => ledger.appendLedger({ source: 'github', target: 'frontend', transport: 'pty', kind: 'bus-fire', summary: 'PR #48 merged' })
const left = (): string[] => readdirSync(h.root).filter((n) => n !== 'attachments').sort()
const leftAttachments = (): string[] => readdirSync(join(h.root, 'attachments')).sort()

describe('channel-ledger', () => {
  it('appends a redacted one-line JSON record and returns the record id', () => {
    const id = line()
    const parsed = JSON.parse(readFileSync(join(h.root, `${day(0)}.jsonl`), 'utf-8').trim())
    expect(parsed.kind).toBe('bus-fire')
    expect(parsed.id).toBe(id)
    expect(typeof parsed.ts).toBe('string')
  })

  it('ledgerFileForDate uses the UTC day', () => {
    expect(ledger.ledgerFileForDate(new Date('2026-05-27T23:30:00Z'))).toBe('2026-05-27.jsonl')
  })
})

describe('the clean-up of the ledger and its attachments', () => {
  it('the first line of a new day removes what is older than 30 days; the next line of the day does nothing more', async () => {
    ledger.startLedgerCleanup()
    put(`${day(-45)}.jsonl`)
    put(`${day(-31)}.jsonl`)
    put(`${day(-30)}.jsonl`)
    put(`attachments/${stamp(-40)}.png`)
    put(`attachments/${stamp(-40)}.txt`)
    put(`attachments/${stamp(-2)}.png`)
    line()
    await ledger.ledgerCleanupDone()
    expect(left()).toEqual([`${day(-30)}.jsonl`, `${day(0)}.jsonl`])
    expect(leftAttachments()).toEqual([`${stamp(-2)}.png`])
    expect(h.logged.join('\n')).toContain('removed 2 ledger files and 2 attachments')

    put(`${day(-50)}.jsonl`)
    line()
    await ledger.ledgerCleanupDone()
    expect(existsSync(join(h.root, `${day(-50)}.jsonl`))).toBe(true)

    vi.setSystemTime(NOW.getTime() + 86_400_000)
    line()
    await ledger.ledgerCleanupDone()
    expect(existsSync(join(h.root, `${day(-50)}.jsonl`))).toBe(false)
  })

  it('nothing is removed before the window has drawn; a line written before it is cleaned after it', async () => {
    put(`${day(-45)}.jsonl`)
    line()
    await ledger.ledgerCleanupDone()
    expect(existsSync(join(h.root, `${day(-45)}.jsonl`))).toBe(true)
    ledger.startLedgerCleanup()
    await ledger.ledgerCleanupDone()
    expect(existsSync(join(h.root, `${day(-45)}.jsonl`))).toBe(false)
  })

  it('with no line written, nothing is removed, and nothing is logged', async () => {
    put(`${day(-45)}.jsonl`)
    ledger.startLedgerCleanup()
    await ledger.ledgerCleanupDone()
    expect(existsSync(join(h.root, `${day(-45)}.jsonl`))).toBe(true)
    expect(h.logged).toEqual([])
  })

  it('never today\'s, however short the keeping', async () => {
    put(`${day(0)}.jsonl`)
    put(`attachments/${NOW.getTime().toString(36)}.png`)
    await ledger.rotateLedgers(new Date(NOW), 0)
    expect(left()).toEqual([`${day(0)}.jsonl`])
    expect(leftAttachments()).toEqual([`${NOW.getTime().toString(36)}.png`])
  })

  it('a file of another name stays', async () => {
    const others = ['rules.json', 'feature-state.json', '2020-01-01.jsonl.bak', '2020-01-01.json', '2020-13-40.jsonl', '2020-1-01.jsonl', 'notes-2020-01-01.jsonl', '2020-01-01.JSONL']
    for (const n of others) put(n)
    const attachments = [`${stamp(-40)}.db`, `${stamp(-40).toUpperCase()}.png`, `${stamp(-40)}.png.part`, `${stamp(-40)}`, 'logo.png', 'Thumbs.db', 'note.txt']
    for (const n of attachments) put(`attachments/${n}`)
    await ledger.rotateLedgers(new Date(NOW), 30)
    expect(left()).toEqual([...others].sort())
    expect(leftAttachments()).toEqual([...attachments].sort())
  })

  it('a link in the folder is not followed, and a folder that is a link is not cleaned', async () => {
    const outside = join(h.root, '..', 'outside')
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(outside, `${day(-45)}.jsonl`), 'theirs')
    writeFileSync(join(outside, `${stamp(-45)}.png`), 'theirs')
    // The attachments folder is a link out of the app's own folder.
    rmSync(join(h.root, 'attachments'), { recursive: true })
    symlinkSync(outside, join(h.root, 'attachments'), 'junction')
    // A link with a ledger's name.
    symlinkSync(outside, join(h.root, `${day(-44)}.jsonl`), 'junction')
    await ledger.rotateLedgers(new Date(NOW), 30)
    expect(readdirSync(outside).sort()).toEqual([`${day(-45)}.jsonl`, `${stamp(-45)}.png`].sort())
    expect(readdirSync(h.root)).toContain(`${day(-44)}.jsonl`)

    // The channels folder itself a link.
    const linked = join(h.root, '..', 'linked')
    symlinkSync(outside, linked, 'junction')
    h.root = linked
    await ledger.rotateLedgers(new Date(NOW), 30)
    expect(readdirSync(outside).sort()).toEqual([`${day(-45)}.jsonl`, `${stamp(-45)}.png`].sort())
  })
})
