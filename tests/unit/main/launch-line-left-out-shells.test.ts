// HOST QUARANTINE: starts real shells. Runs on CI only, never on a
// developer machine.
//
// The statement a launch line runs on an added account (terminal-launch-line.ts
// leftOutStatement), in the shells it is typed into: each shell removes the
// names the variable lists and no other, whatever its field separator is set
// to, and goes on when the variable is gone or empty. A listed name the shell
// holds read only stops the line there, with the shell's own words. Every
// environment is made up here; only whether a made-up name is there is printed.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi } from 'vitest'
import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { LEFT_OUT_ENV, leftOutStatement, leftOutValue } from '../../../src/main/terminal-launch-line'

const WIN = process.platform === 'win32'
const NAMES = ['MADEUP_SIGN_IN_KEY', 'MADEUP_NOT_SET', 'MADEUP_SIGN_IN_URL']
const made: Record<string, string> = { MADEUP_SIGN_IN_KEY: 'x', MADEUP_SIGN_IN_URL: 'y', MADEUP_KEPT: 'z' }
const value = leftOutValue(NAMES, [], process.platform) as string

describe.skipIf(WIN)('in a shell of the sh family', () => {
  const shells = ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/dash', '/bin/ksh'].filter((s) => !WIN && fs.existsSync(s))
  const report = `for n in MADEUP_SIGN_IN_KEY MADEUP_SIGN_IN_URL MADEUP_KEPT ${LEFT_OUT_ENV}; do if printenv "$n" >/dev/null; then echo "$n there"; else echo "$n gone"; fi; done`
  const shellRun = (shell: string, script: string, variable: string | undefined) => {
    const env: Record<string, string> = { PATH: '/usr/bin:/bin', ...made, ...(variable === undefined ? {} : { [LEFT_OUT_ENV]: variable }) }
    return spawnSync(shell, ['-c', script], { env, encoding: 'utf8', timeout: 20_000 })
  }
  /** What the shell says is there after the statement, with `before` run first (what a shell's own files set). */
  const run = (shell: string, variable: string | undefined, before = ''): string => shellRun(shell, `${before}${leftOutStatement(false)}${report}`, variable).stdout.trim()
  const REMOVED = ['MADEUP_SIGN_IN_KEY gone', 'MADEUP_SIGN_IN_URL gone', 'MADEUP_KEPT there', `${LEFT_OUT_ENV} gone`].join('\n')

  it('there is at least one to run', () => {
    expect(shells.length).toBeGreaterThan(0)
  })

  it.each(shells)('%s removes what the variable lists, and the variable', (shell) => {
    expect(run(shell, value)).toBe(REMOVED)
  })

  it.each(shells.flatMap((s) => [[s, 'a newline alone', "IFS='\n'; "], [s, 'empty', 'IFS=; ']]))('%s removes them with its field separator set to %s', (shell, _set, before) => {
    expect(run(shell, value, before)).toBe(REMOVED)
  })

  it.each(shells)('%s does not go on past the statement when a listed name is read only there, and says which', (shell) => {
    const r = shellRun(shell, `readonly MADEUP_SIGN_IN_KEY; ${leftOutStatement(false)}echo started`, value)
    expect(r.stdout).not.toContain('started')
    expect(r.status).not.toBe(0)
    expect(r.stderr).toContain('MADEUP_SIGN_IN_KEY')
  })

  it.each(shells)('%s goes on, removing nothing, when the variable is gone or empty', (shell) => {
    for (const variable of [undefined, '']) {
      expect(run(shell, variable)).toBe(['MADEUP_SIGN_IN_KEY there', 'MADEUP_SIGN_IN_URL there', 'MADEUP_KEPT there', `${LEFT_OUT_ENV} gone`].join('\n'))
    }
  })
})

describe.runIf(WIN)('in Windows PowerShell', () => {
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  // The cmdlet is named with its module, as the app's own lines name theirs (PS_SET_LOCATION): named bare, and with no
  // module loaded yet, Windows PowerShell first looks through every module on the runner's module path for it.
  const report = `foreach ($m in 'MADEUP_SIGN_IN_KEY','MADEUP_SIGN_IN_URL','MADEUP_KEPT','${LEFT_OUT_ENV}') { "$m $(if (Microsoft.PowerShell.Management\\Test-Path -LiteralPath "env:$m") { 'there' } else { 'gone' })" }`
  const run = (variable: string | undefined): string => {
    const env: Record<string, string> = { SystemRoot: process.env.SystemRoot || 'C:\\Windows', ...made, ...(variable === undefined ? {} : { [LEFT_OUT_ENV]: variable }) }
    const script = `${leftOutStatement(true)}${report}`
    const r = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { env, encoding: 'utf8', timeout: 60_000, windowsHide: true })
    return r.stdout.trim().replace(/\r\n/g, '\n')
  }

  it('removes what the variable lists, and the variable', () => {
    expect(run(value)).toBe(['MADEUP_SIGN_IN_KEY gone', 'MADEUP_SIGN_IN_URL gone', 'MADEUP_KEPT there', `${LEFT_OUT_ENV} gone`].join('\n'))
  })

  it('goes on, removing nothing, when the variable is gone or empty', () => {
    for (const variable of [undefined, '']) {
      // An empty variable may stay: there is nothing in it.
      expect(run(variable).split('\n').slice(0, 3)).toEqual(['MADEUP_SIGN_IN_KEY there', 'MADEUP_SIGN_IN_URL there', 'MADEUP_KEPT there'])
    }
  })
})
