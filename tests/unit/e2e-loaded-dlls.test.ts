// What the app's main process has loaded, read from outside it
// (tests/e2e/helpers/loaded-dlls.ts, 2.1.3-beta.40, lane SNAPD740). The Snap
// spec read it with Node's own report run inside main, and on Windows that
// report's dbghelp calls corrupted main's heap: the 0xC0000374 losses of R1, D6
// and D7 run 1. Pure: PowerShell is a stand-in, no process starts.
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { loadedDlls, loadedDllsScript, parseLoadedDlls, type LoadedDllsDeps } from '../e2e/helpers/loaded-dlls'

const b64 = (v: unknown): string => Buffer.from(JSON.stringify(v), 'utf8').toString('base64')
const ELECTRON = 'D:\\a\\app\\node_modules\\electron\\dist\\electron.exe'
const ADDON = 'D:\\a\\app\\node_modules\\node-screenshots-win32-x64-msvc\\node-screenshots.win32-x64-msvc.node'

describe('loaded-dlls: the script', () => {
  it('asks Get-Process for that one pid\'s modules and prints base64 JSON', () => {
    const s = loadedDllsScript(7672)
    expect(s).toContain('Get-Process -Id 7672 -ErrorAction Stop')
    expect(s).toContain('-ExpandProperty Modules')
    expect(s).toContain('$_.FileName')
    expect(s).toContain('[Convert]::ToBase64String')
  })

  it('refuses anything that is not a positive whole number', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => loadedDllsScript(bad)).toThrow(/not a process id/)
  })
})

describe('loaded-dlls: the answer', () => {
  it('reads a list of paths, and one path printed alone', () => {
    expect(parseLoadedDlls(b64([ELECTRON, ADDON]))).toEqual([ELECTRON, ADDON])
    expect(parseLoadedDlls(`${b64(ELECTRON)}\r\n`)).toEqual([ELECTRON])
  })

  it('is null for an empty list, a list that is not all text, and text that is not base64 JSON', () => {
    expect(parseLoadedDlls(b64([]))).toBeNull()
    expect(parseLoadedDlls(b64([ELECTRON, 3]))).toBeNull()
    expect(parseLoadedDlls(b64({ a: 1 }))).toBeNull()
    expect(parseLoadedDlls('not base64 json')).toBeNull()
    expect(parseLoadedDlls('')).toBeNull()
  })

  it('runs the script for the pid on Windows; null elsewhere, and when PowerShell fails', () => {
    const ran: string[] = []
    const win: LoadedDllsDeps = { platform: 'win32', run: (s) => { ran.push(s); return b64([ELECTRON, ADDON]) } }
    expect(loadedDlls(4242, win)).toEqual([ELECTRON, ADDON])
    expect(ran).toEqual([loadedDllsScript(4242)])
    expect(loadedDlls(4242, { platform: 'linux', run: () => { throw new Error('not run') } })).toBeNull()
    expect(loadedDlls(4242, { platform: 'win32', run: () => { throw new Error('Cannot find a process with the process identifier 4242.') } })).toBeNull()
    expect(loadedDlls(0, win)).toBeNull()
  })
})

describe('snap-windows.spec.ts reads main\'s loaded add-ons from outside main', () => {
  const spec = readFileSync(resolve(__dirname, '../e2e/snap-windows.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  const reader = spec.slice(spec.indexOf('const loadedModules = '), spec.indexOf('/** A saved JPEG as main reads it'))

  it('never runs Node\'s report in the app', () => {
    expect(spec).not.toMatch(/process\.report|getReport|\breport\b\s*\?\.\s*getReport/)
  })

  it('asks main only for its pid and its module cache, and lists the DLLs of that pid from outside', () => {
    expect(reader).toContain('pid: process.pid')
    expect(reader).toContain('loadedDlls(inMain.pid)')
    expect(reader.indexOf('app.evaluate(')).toBeLessThan(reader.indexOf('loadedDlls(inMain.pid)'))
  })

  it('D6 needs the list read, and D9 sees the add-on in it, so the check of D6 is not empty', () => {
    const d6 = spec.slice(spec.indexOf("test('D6 NOT LOADED"), spec.indexOf('for (let run = 1; run <= RUNS; run++) {\n    test(`D7 FORCED'))
    expect(d6).toContain('expect(r.dllsRead')
    expect(d6).toContain('r.nativeInDlls.filter((f) => /node-screenshots/i.test(f))')
    const d9 = spec.slice(spec.indexOf("test('D9 LOADED BY ITS FIRST PRESS"))
    expect(d9.slice(0, 1200)).toMatch(/r\.nativeInDlls\.filter\(\(f\) => \/node-screenshots\/i\.test\(f\)\)\.length, [^)]*\)\.toBe\(1\)/)
  })
})
