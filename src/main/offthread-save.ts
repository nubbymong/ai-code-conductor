// A file saved by the file thread, so no timer's save waits for the drive on the main thread
// (2.1.3-beta.40, lane FRZ40 pull request 2).
//
// Why: usage-snapshots.json and usage-history.json were saved about 62 times an hour from a 30 s
// timer, each save a stage, a flush and a rename (and, for CONFIG, a folder check) on the main
// thread. One of them froze the window for 5.5 s on 12 Dec 2026, in the mkdir of CONFIG. A drive
// that does not answer is not this app's doing; stopping with it is.
//
// What this does. A save hands the TEXT to the file thread (file-thread.ts, a `save` job: stage
// beside the file with an exclusive create and the mode, flush, rename), one at a time per file,
// and the NEWEST text wins: a save made while one is on the thread replaces the one waiting, so an
// older text is never written after a newer one and a burst of ten writes the first and the last.
// The main thread makes no file call. Until a save is on the disk, `answer(file)` is the text the
// next reader should see.
//
// What it will not do:
//  - It writes into a folder the main process has proved only. The proof is the access list the
//    main process recorded for the CONFIG folder (account-profiles.ts), by the folder's file
//    identity; the thread checks that identity again at the moment it writes. No proof (the first
//    save of a run, a folder that is not the proven one, a proof that failed) means today's path:
//    `now`, the synchronous save, once, which proves the folder as it always did. A refusal by the
//    thread is said once in app.log and the NEXT save takes today's path once.
//  - It never loses a text at a quit: `quit()` writes, on the main thread as today, the newest text
//    of every file that is not known to be on the disk, and later saves go the same way.
//    (Known limit: a job already on the thread when the quit begins may land after that write.
//    It carries the same or an older reading of figures the next reading repeats; neither file is
//    a source of truth.)
//  - It does not retry by itself: a save that failed (the thread could not take it, the drive said
//    an error) stays the newest text, read as such, and the next save sends again.
// Nothing here makes a file call: the synchronous path is handed in (`now`), so the ratchet of
// synchronous calls does not count a call it does not make.
import { dirname } from 'path'
import { defaultFileThreads, type FileAnswer, type FileThreads } from './file-thread'
import { logWarn } from './debug-logger'

/** What the main process proved of a folder, from its memory alone: the file identity recorded for it, and (POSIX) that it must be owner-only. */
export interface FolderProof {
  identity: string | null
  ownerOnly: boolean
}

/** One save: the newest text of `file`, and today's synchronous way of writing exactly that text. */
export interface SaveRequest {
  file: string
  text: string
  /** The staged file's POSIX mode (0o600 for these files). */
  mode?: number | null
  /** Today's path: the whole save on the main thread. True once written. */
  now: (text: string) => boolean
}

export interface OffThreadSaveDeps {
  /** The file thread to save on (the app's own by default). */
  threads?: () => FileThreads
  /** What is proved of `dir`, asking nothing of the file system: null when nothing is. */
  proof: (dir: string) => FolderProof | null
  log?: (message: string) => void
}

export interface OffThreadSaver {
  /** True once written (today's path) or handed on; false when today's path failed. */
  save(request: SaveRequest): boolean
  /** The newest text of `file` that is not known to be on the disk, or null: what a reader answers meanwhile. */
  answer(file: string): string | null
  /** The quit: the newest text of every file not known to be on the disk is written now, on this thread; later saves go that way too. Answers how many were written. */
  quit(): number
  /** Test seam: forget everything. */
  reset(): void
}

interface FileState {
  /** The newest text asked for and not known to be on the disk (answers a read; a quit writes it). */
  unconfirmed: SaveRequest | null
  /** The newest text not yet sent. */
  waiting: SaveRequest | null
  /** The one the thread has. */
  onThread: SaveRequest | null
  /** The next save takes today's path, once (the thread refused the folder). */
  today: boolean
  /** The first save of this name in the run sweeps its own old staging files. */
  swept: boolean
  /** A failure was said and no save has landed since. */
  failedSaid: boolean
}

export function createOffThreadSaver(deps: OffThreadSaveDeps): OffThreadSaver {
  const threads = deps.threads ?? defaultFileThreads
  const log = deps.log ?? ((m: string) => logWarn(m))
  const files = new Map<string, FileState>()
  let closing = false

  const say = (m: string): void => { try { log(m) } catch { /* a line never stops a save */ } }
  const stateOf = (file: string): FileState => {
    let st = files.get(file)
    if (!st) {
      st = { unconfirmed: null, waiting: null, onThread: null, today: false, swept: false, failedSaid: false }
      files.set(file, st)
    }
    return st
  }
  const proofOf = (dir: string): FolderProof | null => {
    try { return deps.proof(dir) } catch { return null }
  }

  /** Today's path, for the newest text: only when nothing of this file is on the thread, so no older text can land after it. */
  function writeNow(st: FileState, req: SaveRequest): boolean {
    st.waiting = null
    let ok = false
    try { ok = req.now(req.text) } catch { ok = false }
    if (ok && st.unconfirmed === req) st.unconfirmed = null
    return ok
  }

  function pump(st: FileState): boolean {
    // After the quit began every save is written here and now: the thread is being ended, and a job
    // still out on it is the older text (see the head of this file).
    if (closing && st.waiting) return writeNow(st, st.waiting)
    if (st.onThread || !st.waiting) return true
    const req = st.waiting
    const proof = proofOf(dirname(req.file))
    if (proof === null || st.today) {
      st.today = false
      return writeNow(st, req)
    }
    const first = !st.swept
    st.waiting = null
    st.onThread = req
    let sent = false
    try {
      sent = threads().submit({
        kind: 'save',
        file: req.file,
        text: req.text,
        mode: req.mode ?? null,
        folder: { identity: proof.identity, ownerOnly: proof.ownerOnly },
        sweep: first,
      }, (answer) => landed(st, req, answer))
    } catch {
      sent = false
    }
    if (!sent) {
      // The thread did not take it (it is not started, a quit has begun, 64 jobs wait): the text stays
      // the newest one, a read answers it, a quit writes it, and the next save sends again.
      st.onThread = null
      if (!st.failedSaid) { st.failedSaid = true; say('[save] the file thread did not take a save; it is tried again at the next one') }
      return true
    }
    st.swept = true
    return true
  }

  function landed(st: FileState, req: SaveRequest, answer: FileAnswer): void {
    st.onThread = null
    if (answer.kind === 'saved') {
      st.failedSaid = false
      if (st.unconfirmed === req) st.unconfirmed = null
    } else if (answer.kind === 'refused') {
      // The folder at the path is not the one that was proved: nothing was written. The next save
      // takes today's path once, which proves the folder as it always did.
      st.today = true
      say('[save] the folder is not the one that was proved; the next save is made on the main thread once')
    } else {
      // An error, or no answer: the text stays the newest one and the next save sends again. The folder's
      // proof is NOT forgotten: the thread checks the folder's identity again at every save and another
      // folder is refused, so a drive that said an error is no reason to put the next timer's save back
      // on the main thread (its folder check, its program start and its waits), which is the very thing
      // a drive that does not answer must not be able to make this app do.
      if (!st.failedSaid) {
        st.failedSaid = true
        say(`[save] a save was not written (${answer.kind === 'error' ? answer.name : 'no answer'}); it is tried again at the next one`)
      }
    }
    // What was asked for while this one was on the thread (the newest only) goes now.
    pump(st)
  }

  return {
    save(request) {
      const st = stateOf(request.file)
      st.unconfirmed = request
      st.waiting = request
      return pump(st)
    },
    answer(file) {
      return files.get(file)?.unconfirmed?.text ?? null
    },
    quit() {
      closing = true
      let written = 0
      for (const st of files.values()) {
        const req = st.unconfirmed
        if (!req) continue
        st.waiting = null
        let ok = false
        try { ok = req.now(req.text) } catch { ok = false }
        if (ok) { st.unconfirmed = null; written++ }
      }
      return written
    },
    reset() {
      files.clear()
      closing = false
    },
  }
}
