/**
 * A write to remote-machines.json is built from what is on the disk, not from the memory (FRZ40 pull
 * request 2, review round, 2.1.3-beta.40).
 *
 * The store answers its READS from the text the last good read or write left (fileStore with a kept
 * reader, config-kept.ts), so a poll makes no file call. But RemoteMachines builds every write from
 * the records it just loaded, and writes the whole list: a machine another copy of the app (a dev
 * copy on the same data folder, a hand edit, a restore) added since the last outside-change check
 * would be lost by the next rename, add or check. The installed app has a single-instance lock, so
 * this reaches dev copies and hand edits only, but a write that loses a machine is the worse side of
 * the trade, and it costs one read of a small file at a write (a user's action or a change of a
 * record), not at every poll. So `MachineStore.read({ fresh: true })` reads the disk, and every load
 * that a save follows asks for it.
 *
 * Real files in a temp folder; the kept reader is the app's own (kept-file-io.ts) over the in-process
 * file thread of tests/unit/setup.ts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RemoteMachines, fileStore, type MachineStore } from '../../../src/main/remote-helper/machines'
import { keptFileIo } from '../../../src/main/kept-file-io'

const SHA = 'a'.repeat(64)
const FOLDER = `0.1.0-${SHA.slice(0, 12)}`
const DID_A = '1'.repeat(32)
const DID_B = '2'.repeat(32)
const record = (did: string, label: string): Record<string, unknown> => ({
  did, host: `${label}.lan`, port: 22, user: 'dev', label, addedAt: 1, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
  claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: FOLDER },
  check: { at: 1, ok: true }, seenAt: 1,
})
const doc = (...machines: Array<Record<string, unknown>>) => ({ v: 1, installId: 'f'.repeat(32), machines })

let root = ''
let file = ''
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'machines-fresh-')); file = join(root, 'remote-machines.json') })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

const over = (store: MachineStore): RemoteMachines =>
  new RemoteMachines({ runner: {} as never, store, bundled: async () => ({ ok: true, helpers: [] }), inUse: () => 0, log: () => {} })

describe('MachineStore.read({ fresh: true })', () => {
  it('reads the file, though a kept text is there, and keeps what it read', () => {
    writeFileSync(file, JSON.stringify(doc(record(DID_A, 'one'))))
    const store = fileStore(file, keptFileIo('remote-machines'))
    expect((store.read() as { machines: unknown[] }).machines).toHaveLength(1)
    writeFileSync(file, JSON.stringify(doc(record(DID_A, 'one'), record(DID_B, 'two')))) // another copy added a machine
    expect((store.read() as { machines: unknown[] }).machines, 'a poll is answered from memory').toHaveLength(1)
    expect((store.read({ fresh: true }) as { machines: unknown[] }).machines, 'a write is built on the file').toHaveLength(2)
    expect((store.read() as { machines: unknown[] }).machines, 'and what it read is kept').toHaveLength(2)
  })

  it('answers a write still on its way as written, and a file that is gone as none yet', async () => {
    writeFileSync(file, JSON.stringify(doc(record(DID_A, 'one'))))
    const store = fileStore(file, keptFileIo('remote-machines'))
    store.read()
    const done = store.write(doc(record(DID_A, 'changed')) as never)
    expect(((store.read({ fresh: true }) as { machines: Array<{ label: string }> }).machines[0]).label).toBe('changed')
    await done
    rmSync(file)
    expect(store.read({ fresh: true })).toBeNull()
  })
})

describe('RemoteMachines builds its writes on the disk', () => {
  it('a machine another copy added since the last check is not lost by a rename', async () => {
    writeFileSync(file, JSON.stringify(doc(record(DID_A, 'one'))))
    const machines = over(fileStore(file, keptFileIo('remote-machines')))
    expect(machines.list().map((m) => m.did)).toEqual([DID_A]) // kept in memory now
    writeFileSync(file, JSON.stringify(doc(record(DID_A, 'one'), record(DID_B, 'two'))))
    expect(machines.list().map((m) => m.did), 'the poll still answers from memory').toEqual([DID_A])

    const answer = await machines.rename(DID_A, 'Renamed')
    expect(answer.ok).toBe(true)
    const onDisk = JSON.parse(readFileSync(file, 'utf8')) as { machines: Array<{ did: string; label: string }> }
    expect(onDisk.machines.map((m) => m.did).sort(), 'the other copy\'s machine is still there').toEqual([DID_A, DID_B])
    expect(onDisk.machines.find((m) => m.did === DID_A)?.label).toBe('Renamed')
  })

  it('a poll asks for no fresh read, and the write\'s load asks for one', async () => {
    const asked: boolean[] = []
    const value = doc(record(DID_A, 'one'))
    const store: MachineStore = { read: (opts) => { asked.push(opts?.fresh === true); return JSON.parse(JSON.stringify(value)) }, write: () => {} }
    const machines = over(store)
    machines.list()
    machines.installId()
    expect(asked, 'list and installId read from memory').toEqual([false, false])
    asked.length = 0
    await machines.rename(DID_A, 'Renamed')
    // rename finds the machine by a poll-style read, then loads the records its write is built on.
    expect(asked).toEqual([false, true])
  })

  it('every load a save follows is a fresh one (source-level: no write is built from a kept read)', () => {
    const src = readFileSync(join(__dirname, '..', '..', '..', 'src', 'main', 'remote-helper', 'machines.ts'), 'utf8').replace(/\r\n/g, '\n')
    // Nine, and from 2.1.3-beta.42 (REACH41 PR 6) a tenth: noteSeenFrom, which keeps the address this computer reached a machine from.
    // From 2.1.3-beta.44 an eleventh: notePictureShown, which keeps that a picture has shown in a session there.
    expect(src.match(/const f = this\.load\(true\)/g)?.length, 'the eleven writers').toBe(11)
    expect(src, 'no writer loads from memory').not.toMatch(/const f = this\.load\(\)/)
  })
})
