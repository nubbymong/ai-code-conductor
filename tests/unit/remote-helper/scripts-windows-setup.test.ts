/**
 * 2.1.3-beta.42 (lane MACP41, stage 7): the Windows `setup` script, which reads
 * whether the PC's ssh server starts by itself and whether the PC sleeps. It is
 * a script of its own, not two more lines of the probe, because the probe's
 * command has 19 characters of room under WINDOWS_SCRIPT_MAX.
 *
 * What the text is pinned to, so a change that makes it write, reads another
 * thing, or starts a program from the PATH is red:
 *  - the sshd service's `Start` value, read from the registry (read-only), and
 *    how many processes named sshd are running (the service is the one that
 *    answered only when one is: review of stage 7);
 *  - `powercfg /query SCHEME_CURRENT <SUB_SLEEP> <STANDBYIDLE>` and the same for
 *    HIBERNATEIDLE (review of stage 7), each started by its full path in the
 *    system folder, through ProcessStartInfo (the script has no cmdlet, no
 *    pipeline and no call operator), bounded by WaitForExit and ended when it
 *    does not finish;
 *  - nothing the PC printed reaches the line but the hex of the Start value,
 *    a count of processes and the values of eight hex digits that end powercfg's
 *    lines (the labels are the PC's language, and are not kept).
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

  it('counts the processes named sshd and prints the count as a plain number under setup-sshd, read inside a try', () => {
    expect(text()).toContain("[Diagnostics.Process]::GetProcessesByName('sshd').Length")
    expect(text()).toMatch(/\$q = ''; try \{ \$q = \[string\] \[Diagnostics\.Process\]::GetProcessesByName\('sshd'\)\.Length \} catch \{ \}; AiccOut 'setup-sshd' \$q/)
  })

  it('asks powercfg for the sleep timeout and the hibernate timeout of the current scheme, by its full path in the system folder, with these arguments and no others', () => {
    expect(text()).toContain("[Environment]::SystemDirectory + '\\powercfg.exe'")
    expect(text()).toContain("'/query SCHEME_CURRENT 238c9fa8-0aad-41ed-83f4-97be242c8f20 ' + $g")
    expect((text().match(/powercfg/g) ?? []).length).toBe(1)
    expect(text()).toContain("AiccOut 'setup-sleep' (AiccPower '29f6c1db-86da-48c5-9fdb-f2b67b1f44da')")
    expect(text()).toContain("AiccOut 'setup-hibernate' (AiccPower '9d7815a6-7ee4-497e-8888-515a05f02364')")
    expect((text().match(/AiccPower '/g) ?? []).length).toBe(2)
  })

  it('names no variable that PowerShell would read as one of the script\'s own (N, D, I: variable names are not case sensitive)', () => {
    const own = [...text().matchAll(/\$([A-Za-z_]+)\b/g)].map((m) => m[1])
    for (const name of own) if (name.toLowerCase() === 'n' || name.toLowerCase() === 'd' || name.toLowerCase() === 'i') expect(name, 'only the script\'s own uppercase N, D and I').toBe(name.toUpperCase())
    expect(own).not.toContain('n')
    expect(own).not.toContain('d')
    expect(own).not.toContain('i')
  })

  it('starts nothing through a shell, with no window, its input closed, and waits for it only up to a bound it then ends it at', () => {
    const t = text()
    expect(t).toContain('$s.UseShellExecute = $false')
    expect(t).toContain('$s.CreateNoWindow = $true')
    expect(t).toContain('$x.StandardInput.Close()')
    const wait = /WaitForExit\((\d+)\) -and \$o\.Wait\((\d+)\)/.exec(t)
    expect(wait, 'WaitForExit with a bound').not.toBeNull()
    expect(Number(wait![1])).toBeGreaterThan(0)
    // Two powercfg runs, each at its bound at the most, end inside the exec's own limit with the rest of the script.
    expect(2 * (Number(wait![1]) + Number(wait![2]))).toBeLessThanOrEqual(10_000)
    expect(t).toContain('$x.Kill()')
    expect(t).not.toMatch(/WaitForExit\(\)/)
  })

  it('keeps only the values of eight hex digits that end powercfg\'s lines, never its words', () => {
    expect(text()).toContain("[regex]::Matches($o.Result, '0x[0-9a-fA-F]{8}(?=\\r?$)', [Text.RegularExpressions.RegexOptions]::Multiline)")
    expect(text()).toMatch(/\$m -join ' ' \}/)
  })

  it('prints these two keys and no other result line but the end line', () => {
    const keys = [...text().matchAll(/AiccOut '?([a-z-]+)'? /g)].map((m) => m[1])
    expect(keys.sort()).toEqual(['end', 'setup-hibernate', 'setup-sleep', 'setup-sshd', 'setup-start'])
  })

  it('changes nothing: no write to the registry, no service control, no setting, no file', () => {
    expect(text()).not.toMatch(/SetValue|CreateSubKey|DeleteValue|DeleteSubKey|\bsc\.exe\b|ServiceController|\bStart-Service\b|\bSet-|\bNew-|\bRemove-|Out-File|WriteAllText|File\]::Write|\/change|\/setacvalueindex|\/setdcvalueindex|\/hibernate|\/s\b/)
  })

  it('a failed or cut read is an empty value, not a thrown error: the whole of the powercfg step is inside a try, in a function that returns the values', () => {
    const t = text()
    const at = t.indexOf('powercfg')
    expect(at).toBeGreaterThan(0)
    expect(t.lastIndexOf('try {', at)).toBeGreaterThan(t.lastIndexOf('function AiccPower', at))
    expect(t).toMatch(/\} catch \{ \}; \$m -join ' ' \}/)
  })
})
