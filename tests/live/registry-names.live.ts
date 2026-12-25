/**
 * Folder names through the Windows registry, on a GitHub Windows machine
 * (FLT43).
 *
 * The app reads where its data and resources folders are from HKCU with
 * reg.exe. This writes folder names through the app's own writer into a key of
 * its own, reads each back through the app's own reader, and removes the key.
 * It also records what reg.exe printed and exported for them (base64 of the
 * bytes, for the unit tests' stand-ins), and times an export against a query.
 *
 * CI only: it writes to the registry. Anywhere else it fails before it writes.
 *   node scripts/ci/run-live-check.mjs tests/live/registry-names.live.ts
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../src/main/debug-logger', () => ({
  logInfo: (...a: unknown[]) => console.log('[app]', ...a),
  logWarn: (...a: unknown[]) => console.log('[app]', ...a),
  logError: (...a: unknown[]) => console.log('[app]', ...a),
}))

import { _registryKeyForTest as app } from '../../src/main/registry'
import { systemTool } from '../../src/main/windows-programs'

const KEY = `Software\\AICC-CI-RegistryNames-${process.pid}`
const FOLDER = 'C:\\aicc-registry-reading\\'
/** A value name, and the folder name it holds. */
const NAMES: ReadonlyArray<readonly [string, string]> = [
  ['Plain', 'Plain name'],
  ['Acute', 'Jos\u00e9'],
  ['Accents', 'Bj\u00f6rn Fran\u00e7ois'],
  ['Stroke', '\u0141\u00f3d\u017a'],
  ['Curly', 'O\u2019Brien'],
  ['Japanese', '\u65e5\u672c\u8a9e'],
  ['Chinese', '\u4e2d\u6587\u6587\u4ef6'],
  ['Cyrillic', '\u041f\u0440\u0438\u0432\u0435\u0442'],
  ['Emoji', 'Fun \ud83d\ude00'],
  ['Marks', '100% (%TEMP%) a!b & c'],
  ['Drive', ''],
]

/** As it is in the log: every character outside plain ASCII as \uXXXX. */
const ascii = (s: string | null): string | null =>
  s === null ? null : s.replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

const reg = () => systemTool('reg.exe')
const valueOf = (folder: string) => (folder === '' ? 'D:\\' : `${FOLDER}${folder}`)
let written = false

beforeAll(() => {
  if (process.env.CI !== 'true' || process.platform !== 'win32') throw new Error('this check writes to the registry: it runs on CI Windows machines only (CI=true)')
  written = true
  for (const [name, folder] of NAMES) expect(app.write(KEY, name, valueOf(folder)), name).toBe(true)
})

afterAll(() => {
  if (!written) return
  execFileSync(reg(), ['delete', `HKCU\\${KEY}`, '/f'], { windowsHide: true, stdio: 'ignore' })
})

describe('folder names read back from the registry', () => {
  it('each name reads back through the app as it was written', () => {
    const rows = NAMES.map(([name, folder]) => {
      const read = app.read(KEY, name)
      return { name, wrote: ascii(valueOf(folder)), read: ascii(read), same: read === valueOf(folder) }
    })
    for (const r of rows) console.log('READING', JSON.stringify(r))
    expect(rows.filter((r) => !r.same)).toEqual([])
  })

  it('records what reg.exe prints and exports for them', () => {
    const codePage = execFileSync(reg(), ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'OEMCP'], { encoding: 'utf-8', windowsHide: true })
    console.log('READING', `OEM code page: ${codePage.split(/\s+/).filter(Boolean).pop()}; ${os.release()} ${process.arch}`)
    for (const [name] of NAMES) {
      const printed = execFileSync(reg(), ['query', `HKCU\\${KEY}`, '/v', name], { windowsHide: true })
      console.log('PRINTED', name, printed.toString('base64'))
    }
    const whole = execFileSync(reg(), ['query', `HKCU\\${KEY}`], { windowsHide: true })
    console.log('PRINTED-KEY', whole.toString('base64'))
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-reg-reading-'))
    try {
      const file = path.join(dir, 'key.reg')
      execFileSync(reg(), ['export', `HKCU\\${KEY}`, file, '/y'], { windowsHide: true, stdio: 'ignore' })
      const bytes = fs.readFileSync(file)
      console.log('EXPORTED', bytes.toString('base64'))
      const text = bytes.toString('utf16le')
      console.log('READING', `export: starts ff fe ${bytes[0] === 0xff && bytes[1] === 0xfe}; ends with an empty line ${text.endsWith('\r\n\r\n')}; ${bytes.length} bytes`)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('times an export against a query', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-reg-timing-'))
    try {
      const file = path.join(dir, 'key.reg')
      const query: number[] = []
      const exported: number[] = []
      for (let i = 0; i < 20; i++) {
        let t = performance.now()
        execFileSync(reg(), ['query', `HKCU\\${KEY}`, '/v', 'Plain'], { windowsHide: true, stdio: 'ignore' })
        query.push(performance.now() - t)
        t = performance.now()
        execFileSync(reg(), ['export', `HKCU\\${KEY}`, file, '/y'], { windowsHide: true, stdio: 'ignore' })
        fs.readFileSync(file)
        fs.rmSync(file, { force: true })
        exported.push(performance.now() - t)
      }
      const stat = (ms: number[]) => {
        const s = [...ms].sort((a, b) => a - b)
        return `median ${s[10].toFixed(1)} ms, longest ${s[19].toFixed(1)} ms`
      }
      console.log('READING', `20 runs each: query ${stat(query)}; export, read and remove ${stat(exported)}`)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
