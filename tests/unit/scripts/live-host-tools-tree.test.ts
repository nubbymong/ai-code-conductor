/**
 * The Windows host live file's process tree (beta.36, lane HOSTKILL):
 * tests/live/host-tools.ts treeOf, the walk that finds a process and every
 * process under it in one read of the host's process list (WMI's
 * Win32_Process), which the live file ends as the runner's own administrator
 * account (tests/live/windows-host-setup.ps1, the administrator case).
 *
 * Why: a process whose parent ended keeps that parent's id, and Windows gives
 * the id to a later process. A walk by parent id alone then takes the earlier
 * process, and all under it, as under the later one. Run 48991976750
 * (windows-x64, job 150688401158), the std-cmd round's E12: the tree read
 * under the kept holder, aicc-helper.exe 7288, held vctip.exe 2092, left by
 * the job's own cargo build, and the kill reading was "killed [7288, 2092]".
 * The product's own walk counts a child only when it was made at or after
 * its parent (helper/src/start.rs made_under, `parent_made <= child_made`).
 *
 * The fixture's ids, parent ids and names are that run's reading
 * (std-cmd-kept-tree in its windows-host-readings.json). The reading keeps no
 * creation times: the ones here are in the order the run implies (vctip.exe
 * started during the cargo build, minutes before the live file started the
 * helper), not read from the run.
 *
 * Red before lane HOSTKILL step 2: treeOf was the parent-id walk (step 1
 * moved it to TS as the PowerShell ran it), so every case below whose
 * answer leaves a process out failed (five of nine; the vctip.exe case read
 * "expected [ 7288, 2092, 8124, 6260 ] to deeply equal [ 7288, 8124, 6260 ]").
 * Step 1 declares those five `it.fails`, so its suite stays green while it
 * shows them red; step 2 makes them plain tests. Mutants this must catch: a walk by
 * parent id alone; a tie (a child made in the same microsecond as its
 * parent) left out; a child with no creation time, or one that does not
 * read, taken in; a root that is not listed, or has no creation time,
 * answered as itself; creation times compared as text, not as instants.
 */
import { describe, it, expect } from 'vitest'
import { treeOf, type ProcessRow } from '../../live/host-tools'

const row = (pid: number, parent: number, created: string | null, name: string): ProcessRow => ({ pid, parent, created, name })
const pids = (rows: readonly ProcessRow[]) => rows.map((r) => r.pid)

/** Run 48991976750's std-cmd kept tree, with creation times in the order the run implies. */
const RUN_48991976750 = [
  row(2092, 7288, '20261212153702.118000+000', 'vctip.exe'),
  row(7288, 3416, '20261212154455.731000+000', 'aicc-helper.exe'),
  row(8124, 7288, '20261212154455.902000+000', 'OpenConsole.exe'),
  row(6260, 7288, '20261212154456.164000+000', 'claude.exe'),
  row(3416, 900, '20261212154455.402000+000', 'sshd-session.exe'),
]

/** The walk the PowerShell ran before lane HOSTKILL (host-tools.ts killTreeOf
 *  and tree at the lane's base 0bb580717): by parent id alone. */
const byParentIdAlone = (rows: readonly ProcessRow[], root: number): number[] => {
  const tree = [root]
  for (let i = 0; i < tree.length; i++) for (const x of rows) if (x.parent === tree[i] && x.pid !== tree[i] && !tree.includes(x.pid)) tree.push(x.pid)
  return tree
}

describe('treeOf: a process and every process under it, each made at or after its parent', () => {
  it('the fixture is run 48991976750\'s reading: the walk by parent id alone takes vctip.exe 2092 under the helper, as that run\'s kill did ("killed [7288, 2092]")', () => {
    expect(byParentIdAlone(RUN_48991976750, 7288)).toEqual([7288, 2092, 8124, 6260])
  })

  it.fails('leaves out vctip.exe 2092: it was made before the helper took the id 7288, so it is not under it', () => {
    const tree = treeOf(RUN_48991976750, 7288)
    expect(pids(tree)).toEqual([7288, 8124, 6260])
    expect(tree.map((r) => r.name)).toEqual(['aicc-helper.exe', 'OpenConsole.exe', 'claude.exe'])
  })

  it('walks a chain down, the root first, each one\'s children in turn, and never up or across', () => {
    const rows = [
      row(100, 1, '20261212100000.000000+000', 'root.exe'),
      row(200, 100, '20261212100001.000000+000', 'child.exe'),
      row(300, 200, '20261212100002.000000+000', 'grandchild.exe'),
      row(250, 100, '20261212100003.000000+000', 'second-child.exe'),
      row(1, 0, '20261212090000.000000+000', 'parent.exe'),
      row(400, 1, '20261212100004.000000+000', 'sibling.exe'),
    ]
    expect(pids(treeOf(rows, 100))).toEqual([100, 200, 250, 300])
    expect(pids(treeOf(rows, 200))).toEqual([200, 300])
  })

  it('counts a child made in the same microsecond as its parent (a tie), as made_under does', () => {
    const rows = [row(10, 1, '20261212100000.000001+000', 'root.exe'), row(11, 10, '20261212100000.000001+000', 'tie.exe')]
    expect(pids(treeOf(rows, 10))).toEqual([10, 11])
  })

  it.fails('leaves out a child made one microsecond before its parent, and everything under it', () => {
    const rows = [
      row(10, 1, '20261212100000.000001+000', 'root.exe'),
      row(11, 10, '20261212100000.000000+000', 'earlier.exe'),
      row(12, 11, '20261212100005.000000+000', 'under-earlier.exe'),
      row(13, 10, '20261212100001.000000+000', 'later.exe'),
    ]
    expect(pids(treeOf(rows, 10))).toEqual([10, 13])
  })

  it.fails('reads a creation time as an instant, its offset from UTC applied, never as text', () => {
    // 15:00 at UTC+60 is 14:00 UTC, before the root's 14:30 UTC: as text it would read later.
    const rows = [row(10, 1, '20261212143000.000000+000', 'root.exe'), row(11, 10, '20261212150000.000000+060', 'earlier.exe'), row(12, 10, '20261212140000.000000-060', 'later.exe')]
    expect(pids(treeOf(rows, 10))).toEqual([10, 12])
  })

  it.fails('leaves out a child whose creation time the list did not give, or that does not read as one, and everything under it: it cannot be shown to be under its parent', () => {
    const rows = [
      row(10, 1, '20261212100000.000000+000', 'root.exe'),
      row(11, 10, null, 'no-time.exe'),
      row(12, 11, '20261212100005.000000+000', 'under-no-time.exe'),
      row(13, 10, '2026-12-12 10:00:01', 'not-dmtf.exe'),
      row(14, 10, '20261312100001.000000+000', 'month-13.exe'),
      row(15, 10, '20261212100002.000000+000', 'kept.exe'),
    ]
    expect(pids(treeOf(rows, 10))).toEqual([10, 15])
  })

  it('answers the root alone when nothing is under it', () => {
    const rows = [row(10, 1, '20261212100000.000000+000', 'root.exe'), row(11, 1, '20261212100001.000000+000', 'beside.exe')]
    expect(treeOf(rows, 10)).toEqual([rows[0]])
  })

  it.fails('answers nothing for a root the list does not have, or one with no creation time: nothing can be shown to be under it', () => {
    const rows = [row(10, 1, null, 'no-time.exe'), row(11, 10, '20261212100001.000000+000', 'child.exe'), row(21, 20, '20261212100001.000000+000', 'orphan.exe')]
    expect(treeOf(rows, 10)).toEqual([])
    expect(treeOf(rows, 20)).toEqual([])
  })
})
