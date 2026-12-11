// beta.34 freeze tracking, item 7 (stall fix): the remote machines file is
// written, flushed and renamed off the main thread, one write at a time in
// the order given; a write settles once the file is on the disk. Until the
// newest is on the disk a read answers it; a write that failed is forgotten
// and a read answers the file again. Host-safe: a temp folder this file
// makes and removes.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs, { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { syncBuiltinESMExports } from 'node:module'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
const { fileStore } = await import('../../../src/main/remote-helper/machines')

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ccc-machines-store-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

const rec = (id: string) => ({ v: 1 as const, installId: id, machines: [] })
const realReadFileSync = fs.readFileSync

describe('the remote machines file store', () => {
  it('a write settles once the file is on the disk; a read before then answers it', async () => {
    const file = join(dir, 'sub', 'remote-machines.json')
    const store = fileStore(file)
    expect(store.read()).toBeNull()
    const p = store.write(rec('a'.repeat(32)))
    expect(p).toBeInstanceOf(Promise)
    expect(existsSync(file)).toBe(false)
    expect(store.read()).toEqual(rec('a'.repeat(32)))
    await p
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(rec('a'.repeat(32)))
    expect(readdirSync(join(dir, 'sub'))).toEqual(['remote-machines.json'])
  })

  it('writes land in the order given: the file holds the last', async () => {
    const file = join(dir, 'remote-machines.json')
    const store = fileStore(file)
    const ps = ['1', '2', '3'].map((n) => store.write(rec(n.repeat(32))))
    expect(store.read()).toEqual(rec('3'.repeat(32)))
    await Promise.all(ps)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(rec('3'.repeat(32)))
  })

  it('a write that fails rejects, and a read answers the file again', async () => {
    const blocker = join(dir, 'not-a-folder')
    writeFileSync(blocker, 'x')
    const store = fileStore(join(blocker, 'remote-machines.json'))
    const p = store.write(rec('b'.repeat(32)))
    expect(store.read()).toEqual(rec('b'.repeat(32)))
    await expect(p).rejects.toBeTruthy()
    expect(store.read()).toBeNull()
    // The next write is not stuck behind the failed one.
    await expect(store.write(rec('c'.repeat(32)))).rejects.toBeTruthy()
  })

  // beta.34 (CI run 48735497196): a file below something that is not a folder
  // is not there. Windows answers ENOENT for it, macOS and Linux ENOTDIR, and
  // the read threw there; each is answered here on every system, the way a
  // read sees it. Any other failure still throws: the records are there and
  // do not read, so they are never written over.
  it.each([['ENOENT', null], ['ENOTDIR', null], ['EACCES', 'throws'], ['EISDIR', 'throws']] as const)('a read that fails with %s: %s', (code, answer) => {
    const file = join(dir, 'remote-machines.json')
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation(((p: unknown, ...rest: unknown[]) => {
      if (p === file) throw Object.assign(new Error(`${code}: stand-in`), { code })
      return (realReadFileSync as (...a: unknown[]) => unknown)(p, ...rest)
    }) as typeof fs.readFileSync)
    // The module reads fs's named export: its live binding follows the stub.
    syncBuiltinESMExports()
    try {
      const store = fileStore(file)
      if (answer === null) expect(store.read()).toBeNull()
      else expect(() => store.read()).toThrow(code)
    } finally {
      spy.mockRestore()
      syncBuiltinESMExports()
    }
  })
})
