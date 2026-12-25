/**
 * What the transcripts and usage workers alone do with the copies of other
 * machines' conversations (machine-copies.ts): list them, cut them to their
 * numbers, and take a note that a machine is to be forgotten. It waits for the
 * drive, so nothing of the main process imports it.
 *
 * No default export (project convention).
 */
import { readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { codexConversationKey } from '../../shared/codex-conversation-key'
import { DID_RE, KEEP_MODE, META_END, forgetLead, metaOf, numbersOf, type CopyMeta, type MachineStore } from './machine-copies'

const names = (dir: string): string[] => { try { return readdirSync(dir) } catch { return [] } }

/** Every copy there is, with what is beside it. */
export function listCopies(root: string): Array<{ did: string; path: string; meta: CopyMeta }> {
  const out: Array<{ did: string; path: string; meta: CopyMeta }> = []
  for (const did of names(root).filter((n) => DID_RE.test(n))) {
    for (const name of names(join(root, did))) {
      if (!name.endsWith(META_END)) continue
      let meta: CopyMeta | null = null
      try { meta = metaOf(readFileSync(join(root, did, name), 'utf8')) } catch { /* gone */ }
      if (meta) out.push({ did, path: join(root, did, meta.file), meta })
    }
  }
  return out
}

/** Cut the copies of the conversations `keys` (codexConversationKey of a copy's name), or every copy, to their numbers, in place.
 *  What is written beside one while it is read is read again. */
export function cutCopies(root: string, keys: ReadonlySet<string> | null): number {
  let cut = 0
  for (const { path, meta } of listCopies(root)) {
    if (keys && !keys.has(codexConversationKey(meta.file))) continue
    const next = `${path}.cut`
    try {
      for (let pass = 0; pass < 4; pass++) {
        const before = readFileSync(path)
        writeFileSync(next, numbersOf(before.toString('utf8'), meta.format), { mode: KEEP_MODE.file })
        if (statSync(path).size !== before.length) continue
        renameSync(next, path)
        cut++
        break
      }
    } catch { /* no file yet, or held: nothing of this one is cut */ }
    finally { try { unlinkSync(next) } catch { /* renamed, or never made */ } }
  }
  return cut
}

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
