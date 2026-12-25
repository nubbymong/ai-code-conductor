/** A process of one read of the process list. `born` grows with the time it was
 *  started; 0 where the list does not say (on Unix, and on Windows for a process
 *  with no creation date). */
export interface Proc { pid: number; ppid: number; name: string; born: number }

/** Every process under `root` in `all`. A parent id outlives its owner on Windows
 *  and is handed out again, so a process born before the one that now holds that
 *  id is no child of it (on Unix an orphan is given a new parent, and `born`
 *  stays 0). */
export function processesUnder(all: readonly Proc[], root: number): Proc[] {
  const out: Proc[] = []
  const from = [root]
  while (from.length > 0) {
    const at = from.shift() as number
    const since = all.find((p) => p.pid === at)?.born ?? 0
    for (const p of all) if (p.ppid === at && p.born >= since && p.pid !== root && !out.some((x) => x.pid === p.pid)) { out.push(p); from.push(p.pid) }
  }
  return out
}
