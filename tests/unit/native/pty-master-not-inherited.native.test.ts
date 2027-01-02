// HOST QUARANTINE: starts a real terminal (node-pty) and a child process. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * [CI] Linux: a terminal closes with the app (2.1.3-beta.38, #791), on the
 * real node-pty binary this checkout built, under Electron-as-Node.
 *
 * A child the app starts while a terminal is open must not hold the
 * terminal's master: if it does, the terminal outlives a killed app, and its
 * CLI runs on, unseen, beside the session the user resumes. node-pty marks
 * the master close-on-exec in the app only with the line
 * scripts/node-pty-close-on-exec.mjs adds to its Linux source before the
 * build (tests/unit/scripts/node-pty-close-on-exec.test.ts holds every build
 * path to it); on macOS libuv starts every child with nothing inherited.
 *
 * Here: a terminal is opened with node-pty, then a plain child is started with
 * child_process, which asks itself whether the master's number is open in it.
 * In the same child a CONTROL: a descriptor handed over on purpose through the
 * stdio list must read open, so the case cannot pass by seeing nothing.
 *
 * It runs in the test job's native step (macOS and Linux) and is skipped on
 * Windows, where node-pty compiles no unix source and the app's long-lived
 * children go through the session helper.
 */
import { describe, it, expect, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'

const require = createRequire(import.meta.url)

describe.skipIf(process.platform === 'win32')('a terminal\'s master is not inherited by a child the app starts (macOS, Linux)', () => {
  it('a plain child started while a terminal is open finds the master closed, and finds a descriptor handed to it on purpose open', async () => {
    const pty = require('node-pty') as typeof import('node-pty')
    const term = pty.spawn('/bin/sh', ['-c', 'exec sleep 30'], { name: 'xterm-256color', cols: 80, rows: 24, cwd: os.tmpdir(), env: { PATH: '/usr/bin:/bin' } })
    const control = fs.openSync(process.execPath, 'r')
    try {
      // node-pty's "fd" getter: the app's own copy of the master (not in its typings).
      const master = (term as unknown as { fd: unknown }).fd
      expect(typeof master).toBe('number')
      // Above 3, so it can be neither the child's stdio nor the control.
      expect(master as number).toBeGreaterThan(3)
      const probe = `for n in ${master as number} 3; do if [ -e /dev/fd/$n ]; then echo "$n open"; else echo "$n closed"; fi; done`
      const r = spawnSync('/bin/sh', ['-c', probe], { stdio: ['ignore', 'pipe', 'pipe', control], encoding: 'utf8', env: { PATH: '/usr/bin:/bin' }, timeout: 15_000 })
      expect(r.status, String(r.stderr)).toBe(0)
      expect(String(r.stdout).trim().split('\n')).toEqual([`${master as number} closed`, '3 open'])
    } finally {
      fs.closeSync(control)
      const exited = new Promise<void>((done) => { term.onExit(() => done()) })
      term.kill()
      await Promise.race([exited, new Promise<void>((done) => { setTimeout(done, 5_000) })])
    }
  })
})
