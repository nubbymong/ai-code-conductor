// aicc_planning#473: the stall line names the last IPC call the main process
// began (jank-detector.ts, main-thread-ops.ts noteIpcCall), fed by
// ipc-call-tracking.ts. That only works if main's start installs both feeds:
// ipcMain.handle wrapped once (trackIpcCalls) before any handler is
// registered, and each web contents' ipc-message and ipc-message-sync heard
// (watchIpcMessages) as each one is created.
//
// Read from the source, as account-usage-renewal-wiring.test.ts reads it:
// index.ts runs Electron's start-up, which no unit test here starts. What
// each feed notes is pinned in tests/unit/main/main-thread-ops.test.ts.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/** A source file with its comments taken out (a line comment, a block comment). */
function code(rel: string): string {
  return fs.readFileSync(path.join(__dirname, '..', '..', '..', rel), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/[ \t]\/\/ .*$/gm, '')
}

const index = code('src/main/index.ts')

describe('the IPC call feeds of the stall line are installed at start (aicc_planning#473)', () => {
  it('index.ts imports both from ipc-call-tracking', () => {
    expect(index).toMatch(/^import \{[^}]*\btrackIpcCalls\b[^}]*\} from '\.\/ipc-call-tracking'$/m)
    expect(index).toMatch(/^import \{[^}]*\bwatchIpcMessages\b[^}]*\} from '\.\/ipc-call-tracking'$/m)
  })

  it('ipcMain.handle is wrapped at the top level, before any handler is registered', () => {
    const at = index.search(/^trackIpcCalls\(ipcMain\)$/m)
    expect(at, 'trackIpcCalls(ipcMain) is called at the top level').toBeGreaterThan(0)
    const firstHandle = index.indexOf('ipcMain.handle(')
    expect(firstHandle).toBeGreaterThan(0)
    expect(at).toBeLessThan(firstHandle)
    const firstRegister = index.search(/\bregister[A-Z][A-Za-z]*Handlers\(/)
    expect(firstRegister).toBeGreaterThan(0)
    expect(at).toBeLessThan(firstRegister)
    expect(at).toBeLessThan(index.indexOf('app.whenReady('))
  })

  it('every web contents created is heard, by its own ipc messages', () => {
    const line = /^app\.on\('web-contents-created', \(_event, contents\) => watchIpcMessages\(contents\)\)$/m
    expect(index).toMatch(line)
    expect(index.search(line)).toBeLessThan(index.indexOf('app.whenReady('))
  })
})
