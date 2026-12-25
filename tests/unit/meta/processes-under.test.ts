// The process tree under a holder (tests/helpers/processes-under.ts), which the
// real-CLI test of a holder killed hard reads: a real child and its child are
// kept, and a process left over from an earlier step, whose parent id has since
// been handed to the process asked about, is not taken for its child.
import { describe, it, expect } from 'vitest'
import { processesUnder, type Proc } from '../../helpers/processes-under'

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
