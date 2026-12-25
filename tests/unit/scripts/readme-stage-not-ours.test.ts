/**
 * [host] What the README stage's launcher says when the recorded process is not
 * the app it started (scripts/readme-shots/stage/launch.js): what it recorded
 * and what it found, so a run's log says why. Nothing is started or ended.
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const req = createRequire(join(__dirname, '../../../scripts/readme-shots/stage/launch.js'))
const { notOursLine } = req('./launch.js') as {
  notOursLine: (rec: { pid: number; exe: string; startedAt: string }, ident: { command: string; startedAt: number } | null) => string
}
const rec = { pid: 10072, exe: 'C:\\Programs\\app\\app.exe', startedAt: '2026-12-25T07:00:00.000Z' }

describe('the launcher’s line about a process that is not its app', () => {
  it('says what was recorded and what was found', () => {
    const line = notOursLine(rec, { command: 'C:\\Windows\\other.exe', startedAt: 1000 })
    for (const part of ['pid 10072 is not the app launch.js started', 'not touched', JSON.stringify(rec.exe), rec.startedAt, 'C:\\\\Windows\\\\other.exe', '"startedAt":1000']) expect(line).toContain(part)
  })

  it('says so where nothing has the pid', () => {
    expect(notOursLine(rec, null)).toContain('found null')
  })
})
