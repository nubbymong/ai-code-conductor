/**
 * [host] What the README stage's launcher says when the recorded process is not
 * the app it started (scripts/readme-shots/stage/launch.js): what it recorded
 * and what it found, so a run's log says why. Nothing is started or ended.
 */
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const req = createRequire(join(__dirname, '../../../scripts/readme-shots/stage/launch.js'))
const { notOursLine, stop } = req('./launch.js') as {
  notOursLine: (rec: { pid: number; exe: string; startedAt: string }, ident: { command: string; startedAt: number } | null) => string
  stop: () => void
}
const stageRoot = req('./stage-root.js') as Record<'resolveStage' | 'ensureMarker' | 'readLaunchRecord' | 'processIdentity', (...given: unknown[]) => unknown>
const rec = { pid: 10072, exe: 'C:\\Programs\\app\\app.exe', startedAt: '2026-12-25T07:00:00.000Z' }

describe('the launcher’s line about a process that is not its app', () => {
  it('says what was recorded and what was found', () => {
    const line = notOursLine(rec, { command: 'C:\\Windows\\other.exe', startedAt: 1000 })
    for (const part of ['pid 10072 is not the app launch.js started', 'not touched', JSON.stringify(rec.exe), rec.startedAt, 'C:\\\\Windows\\\\other.exe', '"startedAt":1000']) expect(line).toContain(part)
  })

  it('says so where nothing has the pid', () => {
    expect(notOursLine(rec, null)).toContain('found null')
  })

  // The staging folders, the record and the look for the process are fakes.
  it('is what stop prints of such a pid', () => {
    const said: unknown[] = []
    const fakes = [
      vi.spyOn(stageRoot, 'resolveStage').mockReturnValue({ ROOT: 'a-root' }),
      vi.spyOn(stageRoot, 'ensureMarker').mockReturnValue(undefined),
      vi.spyOn(stageRoot, 'readLaunchRecord').mockReturnValue(rec),
      vi.spyOn(stageRoot, 'processIdentity').mockReturnValue(null),
      vi.spyOn(console, 'log').mockImplementation((line: unknown) => { said.push(line) }),
    ]
    try {
      stop()
    } finally {
      for (const fake of fakes) fake.mockRestore()
    }
    expect(said).toEqual([notOursLine(rec, null)])
  })
})
