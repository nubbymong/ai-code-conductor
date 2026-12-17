// HOST QUARANTINE: starts two Node processes, one left on the other's output, and reads the process list. [CI] [VM] only -- never run on the owner's machine.
/**
 * 2.1.3-beta.40, lane SNAPEND40: the end reading of tests/e2e/helpers/app-end.ts
 * with real processes, as tests/unit/e2e-app-end.test.ts pins it with stand-ins.
 * A Node child starts a second one on its own output and is ended alone, as a
 * program of the app's is left when the app is ended: the reading names the
 * second, and the first's close comes once the second is ended. The second ends
 * by itself after 60 s should this test be stopped; its output is this test's
 * pipe, never a console.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { spawn, type ChildProcess } from 'child_process'
import { readAppEnd, watchClose } from '../e2e/helpers/app-end'

describe('with real processes', () => {
  let child: ChildProcess | undefined
  let left: number | undefined
  afterEach(() => {
    for (const pid of [child?.pid, left]) if (pid) { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
  })

  it('names a program left running on the output of one that was ended, and closes once that program ends', async () => {
    const since = Date.now()
    const holder = 'setTimeout(() => {}, 60000) // app-end-holder'
    // Detached: libuv ends a Windows child that is not, with its parent.
    child = spawn(process.execPath, ['-e', `const c = require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(holder)}], { detached: true, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] }); c.unref(); process.stdout.write('left ' + c.pid + ';'); setInterval(() => {}, 1000)`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const app = child
    const watch = watchClose(app)
    left = await new Promise<number>((ok) => {
      let out = ''
      app.stdout!.on('data', (b: Buffer) => { out += b.toString(); const m = /left (\d+);/.exec(out); if (m) ok(Number(m[1])) })
    })
    app.stderr!.resume()
    app.kill('SIGKILL')
    const said: string[] = []
    expect(await readAppEnd({ child: app, watch, since, ended: [], scrub: (s) => s, say: (l) => said.push(l), waitMs: 1_000 })).toBe(false)
    expect(said[0]).toContain('has exited')
    // Windows keeps the ended parent's id (under the app); Linux and macOS hand the orphan to init, or to a nearer keeper of orphans.
    const line = said.find((l) => new RegExp(`\\b${left}\\b`).test(l))
    expect(line).toBeDefined()
    if (process.platform === 'win32') expect(line).toContain(`under the app: node.exe pid ${left}, parent ${app.pid},`)
    const closed = new Promise<void>((ok) => { app.once('close', () => ok()) })
    process.kill(left, 'SIGKILL')
    await closed
  }, 60_000)
})
