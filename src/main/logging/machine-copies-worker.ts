/**
 * What the transcripts and usage workers alone do with the copies of other
 * machines' conversations (machine-copies.ts): list them, note those to be cut
 * (main cuts them), and take a note that a machine is to be forgotten. It waits
 * for the drive, so nothing of the main process imports it.
 *
 * No default export (project convention).
 */
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { COPY_RE, CUT_END, DID_RE, KEEP_MODE, META_END, forgetLead, metaOf, noneIfGone, type CopyMeta, type MachineStore } from './machine-copies'

const names = (dir: string): string[] => { try { return readdirSync(dir) } catch { return [] } }

/** The note at `path`, as it is now; null for none. */
export const noteAt = (path: string): CopyMeta | null => { try { return metaOf(readFileSync(path, 'utf8')) } catch { return null } }

/** Every copy there is, with what is beside it (`beside`: that note's path). */
export function listCopies(root: string): Array<{ did: string; path: string; beside: string; meta: CopyMeta }> {
  const out: Array<{ did: string; path: string; beside: string; meta: CopyMeta }> = []
  for (const did of names(root).filter((n) => DID_RE.test(n))) {
    for (const name of names(join(root, did))) {
      if (!name.endsWith(META_END)) continue
      const meta = noteAt(join(root, did, name))
      if (meta) out.push({ did, path: join(root, did, meta.file), beside: join(root, did, name), meta })
    }
  }
  return out
}

/** Note each copy `chosen` takes (by its file name) as one to be cut to its numbers, with the time of this delete, or with
 *  `note` false take that note back; the machines of those. By the files in each machine's folder, as noteAllCuts goes, so a
 *  copy with no note beside it is taken too. Written before the rows go, so a stop in between loses nothing. */
export function noteCuts(root: string, chosen: (file: string) => boolean, note = true): string[] {
  const listed = (dir: string): string[] => { try { return readdirSync(dir) } catch (err) { return noneIfGone(err) } }
  const dids = new Set<string>()
  for (const did of listed(root).filter((n) => DID_RE.test(n))) {
    for (const file of listed(join(root, did)).filter((n) => COPY_RE.test(n) && chosen(n))) {
      const mark = join(root, did, `${file}${CUT_END}`)
      if (note) writeFileSync(mark, JSON.stringify({ at: Date.now() }), { mode: KEEP_MODE.file })
      else try { unlinkSync(mark) } catch { continue }
      dids.add(did)
    }
  }
  return [...dids]
}

/** The machines with a copy still to be cut. */
export const standingCuts = (root: string): string[] =>
  names(root).filter((did) => DID_RE.test(did) && names(join(root, did)).some((name) => name.endsWith(CUT_END)))

/** The machines `store` has been told to forget: `drop` deletes its rows of one, and the note goes once it has. */
export function takeForgotten(root: string, store: MachineStore, drop: (did: string) => void): number {
  const lead = forgetLead(store)
  let done = 0
  for (const name of names(root)) {
    const did = name.startsWith(lead) ? name.slice(lead.length) : ''
    if (!DID_RE.test(did)) continue
    drop(did)
    try { unlinkSync(join(root, name)) } catch { /* taken again: deleting nothing is nothing */ }
    done++
  }
  return done
}
