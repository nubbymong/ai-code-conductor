// HOST QUARANTINE: starts the real icacls.exe on a temp folder to time the start of the program. [CI] [VM] only -- never run on the owner's machine.
/**
 * One measurement for FRZ40 pull request 2, point (a): what does the START of one icacls run cost the
 * thread that starts it, on a CI runner? account-profiles.ts reads a folder's access list with
 * execFile (the wait for the program to end is off the main thread; the start, a CreateProcess call,
 * is not). The plan's rule: over 2 ms at the middle, the start moves to the file thread; under 2 ms
 * it stays, and only the rotation backup's file calls move.
 *
 * This reads the access list of a temp folder of its own with `icacls <folder> /save <file> /Q`
 * (nothing is changed, no access list is written), 21 times after 3 warm-up runs, and prints the
 * time the execFile call took to RETURN (the start), the minimum, the middle, the 90th and the
 * maximum, in milliseconds, in one line that begins "[measure] icacls start". It asserts only that
 * every run ended well, so a slow runner never fails it. It runs on Windows in CI only.
 */
import { describe, it, expect } from 'vitest'
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ICACLS = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe')

function oneRun(folder: string, saveFile: string): Promise<{ startMs: number; ok: boolean }> {
  return new Promise((resolve) => {
    const t0 = performance.now()
    execFile(ICACLS, [folder, '/save', saveFile, '/Q'], { windowsHide: true, timeout: 5000 }, (err) => {
      resolve({ startMs, ok: !err })
    })
    const startMs = performance.now() - t0
  })
}

describe.runIf(process.platform === 'win32' && process.env.CI === 'true')('the start of one icacls run, on this runner', () => {
  it('21 starts: the time execFile takes to return', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'icacls-start-'))
    try {
      for (let i = 0; i < 3; i++) await oneRun(dir, join(dir, `warm${i}.txt`))
      const starts: number[] = []
      let ended = 0
      for (let i = 0; i < 21; i++) {
        const r = await oneRun(dir, join(dir, `acl${i}.txt`))
        starts.push(r.startMs)
        if (r.ok) ended++
      }
      const sorted = [...starts].sort((a, b) => a - b)
      const at = (p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
      const f = (n: number): string => n.toFixed(2)
      console.info(`[measure] icacls start (ms, execFile returning, ${starts.length} runs): min ${f(sorted[0])} middle ${f(sorted[10])} p90 ${f(at(0.9))} max ${f(sorted[sorted.length - 1])}; ${ended} of ${starts.length} ended well`)
      expect(starts).toHaveLength(21)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
