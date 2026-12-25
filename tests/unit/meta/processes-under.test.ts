// The process tree under a holder (tests/helpers/processes-under.ts), which the
// real-CLI test of a holder killed hard reads: a real child and its child are
// kept, and a process left over from an earlier step, whose parent id has since
// been handed to the process asked about, is not taken for its child.
import { describe, it, expect } from 'vitest'
import { parseProcessList, processListCommand, processesUnder, stillRunning, type Proc } from '../../helpers/processes-under'

const proc = (pid: number, ppid: number, name: string, born: number): Proc => ({ pid, ppid, name, born })
const names = (all: Proc[], root: number): string[] => processesUnder(all, root).map((p) => p.name)

describe('processesUnder', () => {
  it('keeps a child and its child, and leaves out an older process that names the same parent id', () => {
    const all = [
      proc(100, 4, 'holder', 5000),
      // Left from an earlier step: its parent ended, and the id it names is the holder's now.
      proc(90, 100, 'leftover', 1000),
      proc(91, 90, 'leftover-child', 1100),
      proc(200, 100, 'shell', 6000),
      proc(300, 200, 'program', 7000),
      proc(400, 999, 'stranger', 8000),
    ]
    expect(names(all, 100)).toEqual(['shell', 'program'])
  })

  it('reads a creation time of 0 as a time before all others: such a child of a dated parent is left out, and every child of an undated one is kept', () => {
    const all = [
      proc(100, 4, 'holder', 5000),
      proc(201, 100, 'undated-child', 0),
      proc(500, 4, 'undated-parent', 0),
      proc(501, 500, 'dated', 10),
      proc(502, 500, 'undated', 0),
    ]
    expect(names(all, 100)).toEqual([])
    expect(names(all, 500)).toEqual(['dated', 'undated'])
  })
})

// What a run waits for after it asks its program to end: the programs it read
// under it, by id and start time, and the one reading of the list both suites use.
describe('stillRunning', () => {
  const run = [proc(100, 4, 'node.exe', 5000), proc(200, 100, 'native.exe', 6000)]

  it('names those the list still holds, and no other program that now has one of their ids', () => {
    const now = [proc(200, 100, 'native.exe', 6000), proc(100, 4, 'other.exe', 9000), proc(300, 4, 'stranger', 100)]
    expect(stillRunning(run, now).map((p) => p.name)).toEqual(['native.exe'])
    expect(stillRunning(run, [proc(300, 4, 'stranger', 100)])).toEqual([])
  })
})

describe('parseProcessList', () => {
  it('reads Windows\'s list: each row\'s id, parent, name and start time', () => {
    const json = '[{"ProcessId":4,"ParentProcessId":0,"Name":"System","Born":0},{"ProcessId":200,"ParentProcessId":100,"Name":"native.exe","Born":134000000000000000}]'
    expect(parseProcessList('win32', json)).toEqual([proc(4, 0, 'System', 0), proc(200, 100, 'native.exe', 134000000000000000)])
  })

  it('reads ps\'s list, a program by its file name, with no start time', () => {
    expect(parseProcessList('linux', '    1     0 init\n  200   100 /usr/local/bin/native\n\n')).toEqual([proc(1, 0, 'init', 0), proc(200, 100, 'native', 0)])
  })

  it('asks Windows PowerShell of the system folder for the list, and ps elsewhere', () => {
    const win = processListCommand('win32', 'C:\\Windows')
    expect(win.file.split(/[\\/]/).slice(-4)).toEqual(['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'])
    expect(win.args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-Command'])
    expect(win.args[3]).toContain('Get-CimInstance Win32_Process')
    expect(processListCommand('darwin')).toEqual({ file: 'ps', args: ['-A', '-o', 'pid=,ppid=,comm='] })
  })
})
