// HOST QUARANTINE: starts a real process (mkfifo). [CI] [VM] only -- never run on the owner's machine.
// A named pipe where an instructions file should be does not hold a start (#866): no open waits for a writer.
// POSIX only: Windows has no pipe at a plain path.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('../../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/debug-logger')>()),
  logInfo: () => {},
  logWarn: () => {},
}))

import { bringAccountInstructions } from '../../../src/main/account-settings'
import type { ProviderSettingsPart } from '../../../src/main/providers/core'

const part: ProviderSettingsPart = { file: 'prefs.txt', accountFolder: '.acct', whole: false, choices: [], instructions: { file: 'RULES.md' } } as unknown as ProviderSettingsPart

describe.skipIf(process.platform === 'win32')('a named pipe at the instructions file (#866)', () => {
  let tmp = ''
  let userDir = ''
  let home = ''
  let dest = ''
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-instructions-fifo-'))
    userDir = path.join(tmp, 'user')
    home = path.join(tmp, 'home')
    dest = path.join(home, '.acct', 'RULES.md')
    fs.mkdirSync(userDir)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
  })
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

  it('the user\'s: the start goes on and nothing is brought', () => {
    execFileSync('mkfifo', [path.join(userDir, 'RULES.md')])
    bringAccountInstructions(part, userDir, home)
    expect(fs.existsSync(dest)).toBe(false)
  })

  it('the account\'s: the start goes on and the pipe is left as it is', () => {
    fs.writeFileSync(path.join(userDir, 'RULES.md'), 'USERLINE\n')
    execFileSync('mkfifo', [dest])
    bringAccountInstructions(part, userDir, home)
    expect(fs.lstatSync(dest).isFIFO()).toBe(true)
  })
})
