/**
 * What takeAclSaveFile answers (FRZ40 pull request 2, point (c), 2.1.3-beta.40).
 *
 * The file a read of a folder's access list saves is read once and deleted. Its answer is three
 * different things, which the callers (windowsAclEntries, windowsAclEntriesOffThread, readAndProve)
 * treat differently:
 *   - the entries, when the read ran well and the file is a list;
 *   - an empty list ([]), when the read ran well and the file gave no usable list (too big to be one,
 *     or not the shape of one): "the list is not usable", which the step reads as another list;
 *   - null, when the read did not run well, OR the file that should hold its answer could not be
 *     looked at or read: a fallback signal, never a claim that the list is empty.
 * Until this change a file that could not be read answered [] (the catch), which the sequence read as
 * an access list with no entries and acted on. The file is deleted in every case.
 *
 * Real small files in a temp folder of the test's own; the program that makes them is not started
 * (the files are written here). Nothing reads or changes an access list.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { takeAclSaveFile } from '../../../src/main/account-profiles'

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'acl-save-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

/** What a save file holds: the folder's name, then its list as SDDL, in UTF-16 with a byte-order mark. */
const saved = (sddl: string): Buffer => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(`folder\r\n${sddl}\r\n`, 'utf16le')])
const OWNER = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
const LIST = `D:P(A;OICI;FA;;;${OWNER})`

describe('takeAclSaveFile', () => {
  it('a read that ran well: the entries, and the file is deleted', () => {
    const f = join(dir, 'a.txt')
    writeFileSync(f, saved(LIST))
    const entries = takeAclSaveFile(f, true)
    expect(entries).not.toBeNull()
    expect(entries!.length).toBe(1)
    expect(entries![0]).toContain(OWNER)
    expect(existsSync(f)).toBe(false)
  })

  it('a read that did not run well: null (nothing is read), and the file is deleted', () => {
    const f = join(dir, 'b.txt')
    writeFileSync(f, saved(LIST))
    expect(takeAclSaveFile(f, false)).toBeNull()
    expect(existsSync(f)).toBe(false)
  })

  it('a file over the limit is no list: an empty list, and the file is deleted', () => {
    const f = join(dir, 'c.txt')
    writeFileSync(f, Buffer.alloc(1024 * 1024 + 1, 0x41))
    expect(takeAclSaveFile(f, true)).toEqual([])
    expect(existsSync(f)).toBe(false)
  })

  it('a file that is not the shape of a list, or holds a list that does not parse: an empty list, and the file is deleted', () => {
    const cases = [Buffer.from('not a list at all', 'utf16le'), saved('not sddl'), saved('D:P(A;OICI;FA;;;'), Buffer.alloc(0), Buffer.from('folder\r\n', 'utf16le')]
    for (const [i, bytes] of cases.entries()) {
      const f = join(dir, `d${i}.txt`)
      writeFileSync(f, bytes)
      expect(takeAclSaveFile(f, true), `case ${i}`).toEqual([])
      expect(existsSync(f)).toBe(false)
    }
  })

  it('a read that ran well but left no file to read: null, not an empty list', () => {
    expect(takeAclSaveFile(join(dir, 'never-made.txt'), true)).toBeNull()
  })

  it('a file that cannot be read (a folder at its name): null, not an empty list', () => {
    const f = join(dir, 'folder-here')
    mkdirSync(f)
    expect(takeAclSaveFile(f, true)).toBeNull()
  })
})
