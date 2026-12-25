/**
 * What the transcripts and usage workers alone do with the copies of other
 * machines' conversations (machine-copies.ts): list them, note those to be cut
 * (main cuts them), and take a note that a machine is to be forgotten. It waits
 * for the drive, so nothing of the main process imports it.
 *
 * No default export (project convention).
 */
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { CUT_END, DID_RE, KEEP_MODE, META_END, forgetLead, metaOf, type CopyMeta, type MachineStore } from './machine-copies'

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

/** Note each copy `chosen` takes (by its file name) as one to be cut to its numbers, or with `note` false take that note back.
 *  The machines of those. Written before the rows go, so a stop in between loses nothing. */
export function noteCuts(root: string, chosen: (file: string) => boolean, note = true): string[] {
  const dids = new Set<string>()
  for (const { did, path, meta } of listCopies(root)) {
    if (!chosen(meta.file)) continue
    try {
      statSync(path)
      if (note) writeFileSync(`${path}${CUT_END}`, '', { mode: KEEP_MODE.file })
      else unlinkSync(`${path}${CUT_END}`)
      dids.add(did)
    } catch { /* nothing was appended to it, or it has no note */ }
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
