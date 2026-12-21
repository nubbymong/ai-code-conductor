/**
 * 2.1.3-beta.42 (lane MACP41, stage 7): the Windows `setup` script, which reads
 * whether the PC's ssh server starts by itself and whether the PC sleeps. It is
 * a script of its own, not two more lines of the probe, because the probe's
 * command has 19 characters of room under WINDOWS_SCRIPT_MAX.
 *
 * What the text is pinned to, so a change that makes it write, reads another
 * thing, or starts a program from the PATH is red:
 *  - the sshd service's `Start` value, read from the registry (read-only);
 *  - `powercfg /query SCHEME_CURRENT <SUB_SLEEP> <STANDBYIDLE>`, started by its
 *    full path in the system folder, through ProcessStartInfo (the script has
 *    no cmdlet, no pipeline and no call operator), bounded by WaitForExit and
 *    ended when it does not finish;
 *  - nothing the PC printed reaches the line but the hex of the Start value
 *    and the values of eight hex digits that end powercfg's lines (the
 *    labels are the PC's language, and are not kept).
 * The general rules of the Windows table (no cmdlet, no pipeline, the length)
 * are tested for every script in scripts-windows.test.ts; this adds the
 * script's own.
 */
import { describe, it, expect } from 'vitest'
import { WINDOWS_SCRIPT_MAX, WINDOWS_SCRIPT_NAMES, windowsScriptCommand, windowsScriptSpec, windowsScriptText } from '../../../src/main/remote-helper/scripts-windows'
import { SCRIPT_NAMES } from '../../../src/main/remote-helper/scripts'

const N = '0123456789abcdef0123456789abcdef'
const D = 'a'.repeat(32)
const I = 'b'.repeat(32)
const VALUES = [N, D, I]

describe('the Windows setup script', () => {
  it('is in both tables, takes the first three values and no more, and is not loaded', () => {
    expect(WINDOWS_SCRIPT_NAMES).toContain('setup')
    expect(SCRIPT_NAMES).toContain('setup')
    const spec = windowsScriptSpec('setup')
    expect(spec.values).toEqual([])
    expect(spec.loaded).toBeFalsy()
  })

  it('makes a command inside the length the command may hold, in both forms', () => {
    for (const form of [1, 2] as const) expect(windowsScriptText('setup', VALUES, form).length, `form ${form}`).toBeLessThanOrEqual(WINDOWS_SCRIPT_MAX)
    expect(windowsScriptCommand('setup', VALUES).length).toBeGreaterThan(0)
  })

  const text = (): string => windowsScriptText('setup', VALUES)

  it('reads the sshd service\'s Start value, by the registry\'s read, and prints it as hex under the key setup-start', () => {
    expect(text()).toContain("[Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\sshd', 'Start', '')")
    expect(text()).toMatch(/AiccOut 'setup-start' \(AiccHex \(\[Microsoft\.Win32\.Registry\]::GetValue\(/)
  })

  it('asks powercfg for the sleep timeout of the current scheme, by its full path in the system folder, with these arguments and no others', () => {
    expect(text()).toContain("[Environment]::SystemDirectory + '\\powercfg.exe'")
    expect(text()).toContain("'/query SCHEME_CURRENT 238c9fa8-0aad-41ed-83f4-97be242c8f20 29f6c1db-86da-48c5-9fdb-f2b67b1f44da'")
    expect((text().match(/powercfg/g) ?? []).length).toBe(1)
  })

  it('starts nothing through a shell, with no window, its input closed, and waits for it only up to a bound it then ends it at', () => {
    const t = text()
    expect(t).toContain('$s.UseShellExecute = $false')
    expect(t).toContain('$s.CreateNoWindow = $true')
    expect(t).toContain('$x.StandardInput.Close()')
    const wait = /WaitForExit\((\d+)\)/.exec(t)
    expect(wait, 'WaitForExit with a bound').not.toBeNull()
    expect(Number(wait![1])).toBeGreaterThan(0)
    expect(Number(wait![1])).toBeLessThanOrEqual(8000)
    expect(t).toContain('$x.Kill()')
    expect(t).not.toMatch(/WaitForExit\(\)/)
  })

  it('keeps only the values of eight hex digits that end powercfg\'s lines, never its words', () => {
    expect(text()).toContain("[regex]::Matches($o.Result, '0x[0-9a-fA-F]{8}(?=\\r?$)', [Text.RegularExpressions.RegexOptions]::Multiline)")
    expect(text()).toMatch(/AiccOut 'setup-sleep' \(\$m -join ' '\)/)
  })

  it('prints these two keys and no other result line but the end line', () => {
    const keys = [...text().matchAll(/AiccOut '?([a-z-]+)'? /g)].map((m) => m[1])
    expect(keys.sort()).toEqual(['end', 'setup-sleep', 'setup-start'])
  })

  it('changes nothing: no write to the registry, no service control, no setting, no file', () => {
    expect(text()).not.toMatch(/SetValue|CreateSubKey|DeleteValue|DeleteSubKey|\bsc\.exe\b|ServiceController|\bStart-Service\b|\bSet-|\bNew-|\bRemove-|Out-File|WriteAllText|File\]::Write|\/change|\/setacvalueindex|\/setdcvalueindex|\/hibernate|\/s\b/)
  })

  it('a failed or cut read is an empty value, not a thrown error: the whole of the powercfg step is inside a try', () => {
    const t = text()
    const at = t.indexOf('powercfg')
    expect(at).toBeGreaterThan(0)
    expect(t.lastIndexOf('try {', at)).toBeGreaterThan(-1)
    expect(t).toMatch(/\} catch \{ \}; AiccOut 'setup-sleep'/)
  })
})
