/** Room before a store gives its space back (LOG1, TKST43): each folder in
 *  `dirs` holds at least `needBytes` free. A SQLite VACUUM writes its copy in
 *  the temp folder and its log beside the file, so both are asked. No way to
 *  ask, or an ask that throws, answers no.
 *
 *  `statfs` is handed in by the worker that asks, so this file makes no file
 *  call of its own. */
export function hasDiskRoom(
  statfs: ((dir: string) => { bavail: number | bigint; bsize: number | bigint }) | undefined,
  dirs: readonly string[],
  needBytes: number,
): boolean {
  if (!statfs) return false
  try {
    return dirs.every((dir) => { const s = statfs(dir); return Number(s.bavail) * Number(s.bsize) >= needBytes })
  } catch {
    return false
  }
}
