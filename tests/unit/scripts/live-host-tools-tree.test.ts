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
 * The fixture's ids, parent ids and names for 7288, 2092, 8124 and 6260 are
 * that run's reading (std-cmd-kept-tree in its windows-host-readings.json).
 * Row 3416 (sshd-session.exe, parent 900) is not in it: the reading gives
 * 3416 only as 7288's parent id, so that row's name and its parent are added
 * for context (no case's answer holds it). The reading keeps no creation times: the
 * ones here are in the order the run implies (vctip.exe started during the
 * cargo build, minutes before the live file started the helper), not read
 * from the run.
 *
 * Red before lane HOSTKILL step 2: treeOf was the parent-id walk (step 1
 * moved it to TS as the PowerShell ran it), so every case below whose
 * answer leaves a process out failed (five of nine; the vctip.exe case read
 * "expected [ 7288, 2092, 8124, 6260 ] to deeply equal [ 7288, 8124, 6260 ]").
 * Step 1 declared those five `it.fails`, so its suite stayed green while it
 * showed them red; step 2 made them plain tests. Mutants this must catch: a
 * walk by parent id alone; a tie (a child made in the same microsecond as
 * its parent) left out; a child with no creation time, or one that does not
 * read, taken in; a root that is not listed, or has no creation time,
 * answered as itself; creation times compared as text, not as instants.
 *
 * Step 2 also moves the walk out of the host's scripts: tree and controlWith
 * print the host's process list and end nothing, readTree walks it with
 * treeOf, and killTree ends exactly the processes of that walk, each only
 * while its id still names the process the walk read: its handle opened
 * first (an id cannot pass to another process while a handle to its own is
 * open), then its CreationDate read again and compared, the kill skipped
 * and the skip printed when they differ. Mutants this must catch: a kill
 * before the second read, or with no compare; a kill by id after the
 * compare (a new handle, not the one compared); a script that walks or ends
 * on its own; a tree of none, or of more than MOST_ENDED, or with a process
 * whose creation time does not read, sent; the live file ending a tree it
 * did not walk with readTree.
 *
 * Step 3 pins the live file's waits: every spawnSync has a time limit
 * (reg.exe's three calls had none, and spawnSync holds the whole process
 * while it runs), and a tab's end, or its End, is awaited only within a
 * limit that fails by name. Red before step 3: both tests, on the step-2
 * live file ("spawnSync(REG, ['query', ...], { encoding: 'utf8',
 * windowsHide: true })" had no timeout; "await t.pty.ended" had no limit).
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { MOST_ENDED, treeOf, windowsCommand, windowsTools, type ProcessRow } from '../../live/host-tools'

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

  it('leaves out vctip.exe 2092: it was made before the helper took the id 7288, so it is not under it', () => {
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

  it('leaves out a child made one microsecond before its parent, and everything under it', () => {
    const rows = [
      row(10, 1, '20261212100000.000001+000', 'root.exe'),
      row(11, 10, '20261212100000.000000+000', 'earlier.exe'),
      row(12, 11, '20261212100005.000000+000', 'under-earlier.exe'),
      row(13, 10, '20261212100001.000000+000', 'later.exe'),
    ]
    expect(pids(treeOf(rows, 10))).toEqual([10, 13])
  })

  it('reads a creation time as an instant, its offset from UTC applied, never as text', () => {
    // 15:00 at UTC+60 is 14:00 UTC, before the root's 14:30 UTC: as text it would read later.
    const rows = [row(10, 1, '20261212143000.000000+000', 'root.exe'), row(11, 10, '20261212150000.000000+060', 'earlier.exe'), row(12, 10, '20261212140000.000000-060', 'later.exe')]
    expect(pids(treeOf(rows, 10))).toEqual([10, 12])
  })

  it('leaves out a child whose creation time the list did not give, or that does not read as one, and everything under it: it cannot be shown to be under its parent', () => {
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

  it('answers nothing for a root the list does not have, or one with no creation time: nothing can be shown to be under it', () => {
    const rows = [row(10, 1, null, 'no-time.exe'), row(11, 10, '20261212100001.000000+000', 'child.exe'), row(21, 20, '20261212100001.000000+000', 'orphan.exe')]
    expect(treeOf(rows, 10)).toEqual([])
    expect(treeOf(rows, 20)).toEqual([])
  })
})

const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
const t = windowsTools()
/** The process list as the host's script prints it (tree, controlWith). */
const listed = (rows: readonly ProcessRow[]) => rows.map((r) => `AICC-PROW ${hex(String(r.pid))} ${hex(String(r.parent))} ${r.created === null ? '-' : hex(r.created)} ${hex(r.name)}`).join('\r\n')

describe('tree, controlWith and readTree: the host prints its process list, the walk is treeOf\'s, here', () => {
  const LIST = "$all = @([Management.ManagementObjectSearcher]::new('SELECT ProcessId, ParentProcessId, CreationDate, Name FROM Win32_Process').Get())"

  it('tree prints every process with its parent\'s id, its CreationDate and its name, and walks and ends nothing there', () => {
    const body = t.tree(7288).join('\n')
    expect(body).toContain(LIST)
    expect(body).toContain("[Console]::Out.WriteLine('AICC-PROW ' + (Hex ([string]$x['ProcessId'])) + ' ' + (Hex ([string]$x['ParentProcessId'])) + ' ' + (Hex ([string]$x['CreationDate'])) + ' ' + (Hex ([string]$x['Name'])))")
    expect(body).not.toMatch(/Kill\(|ParentProcessId'\] -eq|\$tree/)
    for (const bad of [0, -1, 1.5]) expect(() => t.tree(bad), String(bad)).toThrow(/positive whole number/)
  })

  it('controlWith reads the list after its word\'s processes, and ends nothing there: the live file ends the control with killTree', () => {
    const body = t.controlWith('aicc-e2e-x')
    expect(body.indexOf(LIST)).toBeGreaterThan(body.findIndex((l) => l.includes('AICC-PWITH')))
    expect(body.join('\n')).not.toMatch(/Kill\(|ParentProcessId'\] -eq|\$tree/)
  })

  it('readTree walks the printed list with treeOf: run 48991976750\'s list answers the helper, its console and its CLI, not vctip.exe', () => {
    expect(pids(t.readTree(listed(RUN_48991976750), 7288))).toEqual([7288, 8124, 6260])
    expect(t.readTree(listed(RUN_48991976750), 7288)[0]).toEqual(RUN_48991976750[1])
    // A row with no CreationDate reads back as null; a root not listed answers nothing.
    expect(t.readTree(listed([row(5, 1, null, 'x.exe')]), 5)).toEqual([])
    expect(t.readTree(listed(RUN_48991976750), 4242)).toEqual([])
    expect(t.readTree('', 7288)).toEqual([])
    expect(() => t.readTree(listed(RUN_48991976750), 0)).toThrow(/positive whole number/)
  })
})

describe('killTree: ends the walk\'s processes, each only while its id still names the process the walk read', () => {
  const walked = treeOf(RUN_48991976750, 7288)
  const body = t.killTree(walked)
  const text = body.join('\n')
  const at = (s: string) => {
    const i = text.indexOf(s)
    expect(i, s).toBeGreaterThanOrEqual(0)
    return i
  }

  it('is given each process of the walk by its id and its CreationDate, in the walk\'s order', () => {
    expect(body[0]).toContain('$kp = [long[]]@(7288, 8124, 6260); $kc = [string[]]@(\'20261212154455.731000+000\', \'20261212154455.902000+000\', \'20261212154456.164000+000\')')
    expect(text).not.toMatch(/ManagementObjectSearcher\]::new\('SELECT ProcessId, ParentProcessId/)
  })

  it('opens the process first, then reads its CreationDate again, and ends it through that handle only when the two match; a skip prints its reason', () => {
    const open = at('$p = [Diagnostics.Process]::GetProcessById([int]$n); $null = $p.Handle')
    const reread = at("[Management.ManagementObjectSearcher]::new('SELECT CreationDate FROM Win32_Process WHERE ProcessId = ' + $n).Get()")
    const compare = at("elseif ([string]$r[0]['CreationDate'] -ne $kc[$i]) { $why = 'id reused: made ' + [string]$r[0]['CreationDate'] }")
    const kill = at("if ($why -eq '') { $held.Add($p); try { $p.Kill();")
    expect(open).toBeLessThan(reread)
    expect(reread).toBeLessThan(compare)
    expect(compare).toBeLessThan(kill)
    // One kill, through the handle opened before the compare: no second
    // GetProcessById, no kill by id.
    expect(text.match(/\.Kill\(\)/g)).toEqual(['.Kill()'])
    expect(text.match(/GetProcessById/g)).toEqual(['GetProcessById'])
    expect(text).toContain("if ($r.Count -eq 0) { $why = 'gone' }")
    expect(text).toContain("catch [ArgumentException] { $why = 'gone' } catch { $why = 'not opened: ' + $_.Exception.Message }")
    expect(text).toContain("if ($why -ne '') { [Console]::Out.WriteLine('AICC-SKIPPED ' + (Hex ([string]$n)) + ' ' + (Hex $why)) }")
    // Still running half a second later: read through the same handles.
    expect(body.slice(-2)).toEqual(['[Threading.Thread]::Sleep(500)', "foreach ($p in $held) { $on = $false; try { $on = -not $p.HasExited } catch { }; if ($on) { [Console]::Out.WriteLine('AICC-LEFT ' + (Hex ([string]$p.Id))) } }"])
  })

  it('refuses a tree of none or of more than MOST_ENDED, and a process whose creation time does not read', () => {
    expect(MOST_ENDED).toBe(16)
    expect(() => t.killTree([])).toThrow(/1 to 16 processes, not 0/)
    const many = Array.from({ length: 17 }, (_, i) => row(100 + i, 99, '20261212100000.000000+000', 'x.exe'))
    expect(() => t.killTree(many)).toThrow(/1 to 16 processes, not 17/)
    expect(() => t.killTree(many.slice(0, 16))).not.toThrow()
    expect(() => t.killTree([row(5, 1, null, 'x.exe')])).toThrow(/process 5 has no creation time/)
    expect(() => t.killTree([row(5, 1, "20261212100000.000000+000'); Stop-Computer; ('", 'x.exe')])).toThrow(/process 5 has no creation time/)
    expect(() => t.killTree([row(0, 1, '20261212100000.000000+000', 'x.exe')])).toThrow(/positive whole number/)
  })

  it('fits cmd.exe\'s command line (8191 characters) at MOST_ENDED processes with the longest ids, so it runs under every ssh shell of the rounds', () => {
    const most = Array.from({ length: MOST_ENDED }, (_, i) => row(4294967280 + i, 4294967279, '20261212100000.000000-720', 'x.exe'))
    expect(windowsCommand(t.killTree(most)).command.length).toBeLessThanOrEqual(8191)
  })
})

describe('the live file ends a tree only as readTree walked it', () => {
  const live = readFileSync(join(__dirname, '..', '..', 'live', 'remote-windows-host.live.ts'), 'utf8').split('\r\n').join('\n')

  it('ends the kept holder\'s tree read again just before, and the control\'s from the list the control read, both through killTree', () => {
    expect(live.match(/TOOLS\.killTree\(/g)).toHaveLength(2)
    expect(live).toContain('const fresh = onHost(account(\'administrator\'), TOOLS.tree(victim))\n')
    expect(live).toContain('const doomed = TOOLS.readTree(fresh.out, victim)\n')
    // Every tree read is walked with its own root (a third reader, E11's, names the holder's tree).
    expect(live.match(/TOOLS\.readTree\(/g)).toHaveLength(4)
    for (const m of live.match(/TOOLS\.readTree\([^)]*\)/g) ?? []) expect(m, m).toMatch(/^TOOLS\.readTree\(\w+\.out, /)
    expect(live).toContain('const killed = onHost(account(\'administrator\'), TOOLS.killTree(doomed))\n')
    expect(live).toContain('const controlTree = TOOLS.readTree(control.out, controlPid!)\n')
    expect(live).toContain('const ended = onHost(account(\'administrator\'), TOOLS.killTree(controlTree))\n')
    expect(live).toContain('expect(ended.status, ended.err).toBe(0)\n')
  })

  // Review of lane HOSTKILL, finding 2: killTree's re-check holds an id to the
  // walk it is given, and E12 makes two walks (the holder's family, then
  // `fresh`). Had the holder ended between them and its id passed to a new
  // process, the second walk's root would be that process, and it would be
  // ended while E12 still passed (the holder gone, nothing left).
  it('E12 checks that the second read\'s root is the process the first read found, before it ends anything', () => {
    const found = live.indexOf('const found = family.find((p) => p.pid === victim)\n')
    const same = live.search(/expect\(doomed\[0\]\?\.created, [^\n]*\)\.toBe\(found!\.created\)\n/)
    expect(found).toBeGreaterThan(-1)
    expect(same).toBeGreaterThan(-1)
    expect(live.indexOf('const doomed = TOOLS.readTree(fresh.out, victim)\n')).toBeLessThan(found)
    expect(found).toBeLessThan(same)
    expect(same).toBeLessThan(live.indexOf('const killed = onHost(account(\'administrator\'), TOOLS.killTree(doomed))\n'))
    // The first read must have given the root a creation time, or the compare says nothing.
    expect(live).toMatch(/expect\(found\?\.created, [^\n]*\)\.toBeTruthy\(\)\n/)
  })

  // Run 49022983150 (windows-arm64, job 150788788943): the restart check's
  // cliUnder still called readTree with no root ("a process id is a positive
  // whole number, not undefined"). Every live file is read here, not one.
  it('every live file that reads a tree walks it from a root it names: readTree always has two arguments, tree one', () => {
    const dir = join(__dirname, '..', '..', 'live')
    const files = readdirSync(dir).filter((f) => /\.(?:live\.)?ts$/.test(f) && f !== 'host-tools.ts')
    expect(files).toContain('remote-restart.live.ts')
    const reads: string[] = []
    for (const f of files) {
      const text = readFileSync(join(dir, f), 'utf8')
      for (const m of text.match(/\bTOOLS\.readTree\([^)]*\)/g) ?? []) reads.push(`${f}: ${m}`)
      for (const m of text.match(/\bTOOLS\.tree\(/g) ?? []) reads.push(`${f}: ${m}`)
    }
    const treeReads = reads.filter((r) => r.includes('TOOLS.readTree('))
    expect(treeReads.map((r) => r.split(':')[0]).sort()).toEqual(['remote-restart.live.ts', 'remote-windows-host.live.ts', 'remote-windows-host.live.ts', 'remote-windows-host.live.ts', 'remote-windows-host.live.ts'])
    for (const r of treeReads) expect(r, r).toMatch(/TOOLS\.readTree\(\w+\.out, /)
    expect(reads.filter((r) => r.endsWith('TOOLS.tree(')).length).toBe(4)
  })
})

describe('the live file waits for nothing with no limit (lane HOSTKILL step 3)', () => {
  const live = readFileSync(join(__dirname, '..', '..', 'live', 'remote-windows-host.live.ts'), 'utf8').split('\r\n').join('\n')

  it('gives every spawnSync a time limit: reg.exe\'s three calls go through reg, ended at 30 s with a failure that says so', () => {
    const calls = live.match(/spawnSync\([^\n]*/g) ?? []
    expect(calls.length).toBeGreaterThanOrEqual(3)
    for (const c of calls) expect(c, c).toMatch(/timeout: (?:\d[\d_]*|REG_MS)\b/)
    expect(live).toContain('const REG_MS = 30_000\n')
    expect(live).toContain('const r = spawnSync(REG, [...args], { encoding: \'utf8\', windowsHide: true, timeout: REG_MS })\n')
    expect(live).toContain('did not end within ${REG_MS / 1000} s and was ended')
    expect(live.match(/\breg\(\['(?:query|delete|add)'/g)).toEqual(["reg(['query'", "reg(['delete'", "reg(['add'"])
    expect(live).not.toMatch(/spawnSync\(REG, \['/)
  })

  it('waits for a tab\'s end, or its End, only within a limit that fails by name', () => {
    expect(live).not.toMatch(/await [\w!.]+\.pty\.(?:ended|end\(\))/)
    expect(live.match(/within\([\w!.]+\.pty\.(?:ended|end\(\)), TAB_END_MS, /g)).toHaveLength(4)
    expect(live).toContain('const TAB_END_MS = 60_000\n')
    expect(live).toContain('reject(new Error(`timed out after ${ms / 1000} s waiting for ${what}`)), ms)')
  })

  // Review of lane HOSTKILL, finding 1: before the lane an End that never
  // settled in the kept round's cleanup hung until vitest's 300 s test limit
  // and failed the round; a limit that only noted it made the round pass. A
  // late End is noted always, and fails the round when the round itself
  // passed; over the round's own failure it is only noted (it would hide it).
  // The throw comes last, after the cleanup's own lines ran.
  it('a late End in the kept round\'s cleanup fails the round that passed, and is only noted over one that failed', () => {
    const at = (s: string): number => live.indexOf(s)
    expect(live).not.toMatch(/\.catch\(\(e: Error\) => note\(/)
    expect(at('let roundOk = false\n')).toBeGreaterThan(-1)
    expect(at('let endLate: Error | undefined\n')).toBeGreaterThan(-1)
    expect(live).toMatch(/\n {4}ran\('E12', r\.name\)\n {4}roundOk = true\n {2}\} finally \{\n/)
    expect(live).toMatch(/try \{ await within\(second\.pty\.end\(\), TAB_END_MS, [^\n]*\) \} catch \(e\) \{ endLate = e as Error \}\n/)
    const tail = live.slice(at('roundOk = true\n'))
    const throws = tail.indexOf('if (roundOk) throw endLate\n')
    expect(throws).toBeGreaterThan(-1)
    expect(tail.indexOf('note(`${id}-end-in-cleanup`, endLate.message)\n')).toBeGreaterThan(-1)
    expect(tail.indexOf('note(`${id}-end-in-cleanup`, endLate.message)\n')).toBeLessThan(throws)
    expect(tail.indexOf('inUse = 0\n')).toBeLessThan(throws)
    expect(tail.indexOf('fs.writeFileSync(path.join(OUT, `${id}.txt`)')).toBeLessThan(throws)
  })
})
