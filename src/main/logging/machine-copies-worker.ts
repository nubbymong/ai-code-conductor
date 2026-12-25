/**
 * What the transcripts and usage workers alone do with the copies of other
 * machines' conversations (machine-copies.ts): list them, note those to be cut
 * and cut them to their numbers, and take a note that a machine is to be
 * forgotten. It waits for the drive, so nothing of the main process imports it.
 *
 * No default export (project convention).
 */
import { existsSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { CUT_END, DID_RE, KEEP_MODE, META_END, forgetLead, metaOf, numbersOf, type CopyMeta, type MachineStore } from './machine-copies'

const names = (dir: string): string[] => { try { return readdirSync(dir) } catch { return [] } }

/** Every copy there is, with what is beside it (`beside`: that note's path). */
export function listCopies(root: string): Array<{ did: string; path: string; beside: string; meta: CopyMeta }> {
  const out: Array<{ did: string; path: string; beside: string; meta: CopyMeta }> = []
  for (const did of names(root).filter((n) => DID_RE.test(n))) {
    for (const name of names(join(root, did))) {
      if (!name.endsWith(META_END)) continue
      let meta: CopyMeta | null = null
      try { meta = metaOf(readFileSync(join(root, did, name), 'utf8')) } catch { /* gone */ }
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

/** A copy's numbers, each account of its note moved to where its lines then lie. */
function cutText(bytes: Buffer, meta: CopyMeta): { text: string; accounts: Array<[number, string]> } {
  const marks: Array<[number, string]> = meta.accounts[0]?.[0] === 0 ? meta.accounts : [[0, ''], ...meta.accounts]
  const accounts: Array<[number, string]> = []
  let text = ''
  let at = 0
  marks.forEach(([from, account], i) => {
    accounts.push([at, account])
    const part = numbersOf(bytes.toString('utf8', from, marks[i + 1]?.[0] ?? bytes.length), meta.format)
    text += part
    at += Buffer.byteLength(part)
  })
  return { text, accounts }
}

/** Cut the noted copies of machine `did` to their numbers, in place. Only the machine's own turn in main calls for it, so
 *  nothing is appended meanwhile. A note goes once its cut is done and the note beside the copy says the new length; what it
 *  is to say is kept in the cut's note first, so a cut that stopped half way is finished. */
export function cutNoted(root: string, did: string): number {
  let cut = 0
  for (const { path, beside, meta } of listCopies(root).filter((c) => c.did === did)) {
    const note = `${path}${CUT_END}`
    if (!existsSync(note)) continue
    try {
      let next: Pick<CopyMeta, 'len' | 'accounts'> | null = null
      try { next = JSON.parse(readFileSync(note, 'utf8')) as Pick<CopyMeta, 'len' | 'accounts'> } catch { /* not begun */ }
      if (!next || statSync(path).size !== next.len) {
        const { text, accounts } = cutText(readFileSync(path).subarray(0, meta.len), meta)
        next = { len: Buffer.byteLength(text), accounts }
        writeFileSync(`${path}.cut`, text, { mode: KEEP_MODE.file })
        writeFileSync(note, JSON.stringify(next), { mode: KEEP_MODE.file })
        renameSync(`${path}.cut`, path)
      }
      writeFileSync(`${beside}.tmp`, JSON.stringify({ ...meta, ...next }), { mode: KEEP_MODE.file })
      renameSync(`${beside}.tmp`, beside)
      unlinkSync(note)
      cut++
    } catch { /* held by another program: the note stands, and is taken up again */ }
    finally { try { unlinkSync(`${path}.cut`) } catch { /* renamed, or never made */ } }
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
