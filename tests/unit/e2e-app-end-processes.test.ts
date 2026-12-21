// HOST QUARANTINE: starts two Node processes, one left on the other's output, and reads the process list. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.40, lane SNAPEND40: the end reading of tests/e2e/helpers/app-end.ts
 * with real processes, as tests/unit/e2e-app-end.test.ts pins it with stand-ins.
 * A Node child starts a second one on its own output and is ended alone, as a
 * program of the app's is left when the app is ended: the reading names the
 * second, and the first's close comes once the second is gone. The second is
 * asked to end through a stop file (tests/helpers/started-processes.ts), never
 * by number, and ends by itself after 60 s should this test be stopped; its
 * output is this test's pipe, never a console.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawn, type ChildProcess } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { askToStop, endSpawned, stopWhen } from '../helpers/started-processes'
import { listRunning, readAppEnd, watchClose } from '../e2e/helpers/app-end'

const IMAGE = basename(process.execPath)

describe('with real processes', () => {
  let child: ChildProcess | undefined
  let left: number | undefined
  let dir: string | undefined
  afterEach(async () => {
    if (left !== undefined && dir !== undefined) await askToStop({ pid: left, stopFile: join(dir, 'stop'), image: IMAGE })
    if (child) await endSpawned(child)
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
    child = undefined
    left = undefined
    dir = undefined
  })

  it('names a program left running on the output of one that was ended, and closes once that program ends', async () => {
    const since = Date.now()
    dir = mkdtempSync(join(tmpdir(), 'app-end-'))
    const stopFile = join(dir, 'stop')
    const holder = `${stopWhen(1)}; setTimeout(() => process.exit(0), 60000) // app-end-holder`
    // Detached: libuv ends a Windows child that is not, with its parent. The stop file is the first argument of both.
    child = spawn(process.execPath, ['-e', `const c = require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(holder)}, process.argv[1]], { detached: true, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] }); c.unref(); process.stdout.write('left ' + c.pid + ';'); setInterval(() => {}, 1000)`, stopFile], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const app = child
    const watch = watchClose(app)
    const held = await new Promise<number>((ok) => {
      let out = ''
      app.stdout!.on('data', (b: Buffer) => { out += b.toString(); const m = /left (\d+);/.exec(out); if (m) ok(Number(m[1])) })
    })
    left = held
    app.stderr!.resume()
    app.kill('SIGKILL')
    const said: string[] = []
    // The list gets a limit of its own: the end's (END_LIST_LIMIT_MS) is a share of the hook's 30 s, and under a full test part (about 600 test files) the list
    // took longer than the end's then (CI run 50190705036, windows-2025). This test pins what the reading names, not how fast the list answers.
    expect(await readAppEnd({ child: app, watch, since, ended: [], scrub: (s) => s, say: (l) => said.push(l), waitMs: 1_000, list: () => listRunning(30_000) })).toBe(false)
    expect(said[0]).toContain('has exited')
    // Windows keeps the ended parent's id (under the app); Linux and macOS hand the orphan to init, or to a nearer keeper of orphans.
    const line = said.find((l) => new RegExp(`\\b${held}\\b`).test(l))
    expect(line, said.join('\n')).toBeDefined()
    if (process.platform === 'win32') expect(line).toContain(`under the app: ${IMAGE} pid ${held}, parent ${app.pid},`)
    const closed = new Promise<void>((ok) => { app.once('close', () => ok()) })
    expect(await askToStop({ pid: held, stopFile, image: IMAGE }, 10_000)).toBe(true)
    left = undefined
    await closed
  }, 60_000)
})
