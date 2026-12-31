// The evidence record of 2.1.1 stays as it was taken. Until 2.2.0 its eight files were held by the
// records in tests/wp1/traceability.json, which name the record of the release being made; this
// list holds the older one, each file by the sha256 of its bytes. A record of an older release is
// never edited: a correction goes into the record of the release that finds it.
import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const DIR = 'docs/wp1/evidence'

const RECORD_2_1_1: Record<string, string> = {
  'ci-matrix.md': '914cb9d837305fda10e58ffc4d269e14a36b825e8a117be719ce7556c9fca36f',
  'keyring-smoke.md': '179b5aad74abeb5c25d44fae22482088d7cc7146104c5e07d2445ca247eba961',
  'mode-matrix.md': '4389191e59a688b4e64677c6483dce11e22c12954c4ecf1e0709e81967e2d8f1',
  'packaged-smoke.md': 'c79234cc4be309106b4dee8e7e42b5f777e8ec6027474c0e64a58562ff5c8d3a',
  'real-cli-matrix.md': '69793b8886f001d7bd2199c16fc8af1b7904fc7fe773ccfff9b6da636697d034',
  'release-qualification.md': 'e3f82fa10f36d2fce3d5876e4685fd7f39145de74e51bb210efb8f9f02688321',
  'rollback.md': '3d92a5520380a26b36b666efab1aa39b3c9e9f3b3006ede4a963d8fbc08aaf32',
  'skip-ledger.md': 'f938a4df679c7214c3ac148cbf863041456069e0dbbbecac306b86be4a82cf9d',
}

/** What is wrong with the record's files, given a reader that answers null for a file that is not there. */
function changed(read: (file: string) => Buffer | null): string[] {
  return Object.entries(RECORD_2_1_1).flatMap(([file, sha256]) => {
    const bytes = read(file)
    if (bytes === null) return [`${file} is gone`]
    return createHash('sha256').update(bytes).digest('hex') === sha256 ? [] : [`${file} changed`]
  })
}
const onDisk = (file: string): Buffer | null => {
  const p = resolve(ROOT, DIR, file)
  return existsSync(p) ? readFileSync(p) : null
}

describe('the evidence record of 2.1.1', () => {
  it('stands as it was taken', () => {
    expect(changed(onDisk)).toEqual([])
  })

  it('a changed or a missing file is named', () => {
    const files = Object.keys(RECORD_2_1_1)
    for (const f of files) {
      expect(changed((x) => (x === f ? Buffer.concat([onDisk(x)!, Buffer.from('\n')]) : onDisk(x)))).toEqual([`${f} changed`])
      expect(changed((x) => (x === f ? null : onDisk(x)))).toEqual([`${f} is gone`])
    }
    expect(files).toHaveLength(8)
  })
})
