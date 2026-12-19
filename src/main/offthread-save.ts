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
//  - It assumes it is the ONLY writer of a file it keeps (the two usage files are). A file that others
//    write too (the account identity files: the exit-time backup, a capture, a sign-out's removal) is
//    saved with `keep: false`: its text is a reading, never kept past its landing, never answered to
//    a read, never written at a quit (the quit would put an older credential over a newer one, or a
//    signed-out account's tokens back), never sent again after a failure (the next reading makes a new
//    one: `lost` tells its owner). And whoever else writes such a file calls `forget(file, after)`:
//    what is held for it is dropped, and a job that is already out on the thread (it may still land an
//    older text over what the writer wrote) is followed by `after`, which puts the file as the writer
//    wants it again.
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
  /**
   * False: this text is a reading of a file that others write too, and it is NOT kept (see the head of
   * this file). Default true: the newest text of a file only this saver writes.
   */
  keep?: boolean
  /** A text that is not kept ended without being written (not taken, an error, a refusal, no answer, or the quit began): its owner reads its source again. Called at most once. */
  lost?: () => void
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
  /**
   * Somebody else made `file` what it should be (a synchronous write, a removal): nothing this saver
   * holds for it is answered, sent or written at a quit any more. A job that is already out on the thread
   * may still land an older text; `after` is called with its answer once it has, so the writer can put
   * the file right again (check `kind === 'saved'`: only then did the job change the file). Nothing is
   * called when no job is out. The last writer has the only word: a later forget of the same file
   * replaces the hook of an earlier one (a forget with none leaves none). Never throws.
   */
  forget(file: string, after?: (landed: FileAnswer) => void): void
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
  /** What to call when the job that is out now has landed (forget): the last writer's hook, or none. */
  after: Array<(landed: FileAnswer) => void>
}

export function createOffThreadSaver(deps: OffThreadSaveDeps): OffThreadSaver {
  const threads = deps.threads ?? defaultFileThreads
  const log = deps.log ?? ((m: string) => logWarn(m))
  const files = new Map<string, FileState>()
  /** Requests somebody superseded (forget): their landing changes nothing and tells nobody it was lost. */
  const forgotten = new WeakSet<SaveRequest>()
  let closing = false

  const say = (m: string): void => { try { log(m) } catch { /* a line never stops a save */ } }
  const stateOf = (file: string): FileState => {
    let st = files.get(file)
    if (!st) {
      st = { unconfirmed: null, waiting: null, onThread: null, today: false, swept: false, failedSaid: false, after: [] }
      files.set(file, st)
    }
    return st
  }
  const proofOf = (dir: string): FolderProof | null => {
    try { return deps.proof(dir) } catch { return null }
  }

  /** A text that is not kept ended without being written: dropped, and its owner told. */
  function lose(st: FileState, req: SaveRequest): void {
    if (st.waiting === req) st.waiting = null
    if (st.unconfirmed === req) st.unconfirmed = null
    if (forgotten.has(req)) return
    try { req.lost?.() } catch { /* the owner's note never stops the next save */ }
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
    if (closing && st.waiting) {
      // A reading that is not kept is not written once the quit began: the exit-time backups run from
      // the current files, and this one may be older than what they wrote.
      if (st.waiting.keep === false) { lose(st, st.waiting); return true }
      return writeNow(st, st.waiting)
    }
    if (st.onThread || !st.waiting) return true
    const req = st.waiting
    const proof = proofOf(dirname(req.file))
    if (proof === null || (st.today && req.keep !== false)) {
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
      // the newest one, a read answers it, a quit writes it, and the next save sends again. A reading
      // that is not kept is dropped and its owner is told.
      st.onThread = null
      if (req.keep === false) { lose(st, req); say('[save] the file thread did not take a save; its owner reads the file again later'); return true }
      if (!st.failedSaid) { st.failedSaid = true; say('[save] the file thread did not take a save; it is tried again at the next one') }
      return true
    }
    st.swept = true
    return true
  }

  function landed(st: FileState, req: SaveRequest, answer: FileAnswer): void {
    st.onThread = null
    if (forgotten.has(req)) {
      // Somebody else wrote the file since this job went out: it may have written an older text over theirs.
      if (answer.kind === 'saved') st.failedSaid = false
    } else if (answer.kind === 'saved') {
      st.failedSaid = false
      if (st.unconfirmed === req) st.unconfirmed = null
    } else if (answer.kind === 'refused') {
      // The folder at the path is not the one that was proved: nothing was written. The next save
      // takes today's path once, which proves the folder as it always did (a reading that is not kept
      // is not taken that way: its owner reads again, and the saver is asked with the folder's proof then).
      if (req.keep === false) {
        say('[save] the folder is not the one that was proved; the reading is dropped and read again later')
        lose(st, req)
      } else {
        st.today = true
        say('[save] the folder is not the one that was proved; the next save is made on the main thread once')
      }
    } else {
      // An error, or no answer: the text stays the newest one and the next save sends again. The folder's
      // proof is NOT forgotten: the thread checks the folder's identity again at every save and another
      // folder is refused, so a drive that said an error is no reason to put the next timer's save back
      // on the main thread (its folder check, its program start and its waits), which is the very thing
      // a drive that does not answer must not be able to make this app do.
      if (!st.failedSaid) {
        st.failedSaid = true
        say(`[save] a save was not written (${answer.kind === 'error' ? answer.name : 'no answer'}); ${req.keep === false ? 'its owner reads the file again later' : 'it is tried again at the next one'}`)
      }
      if (req.keep === false) lose(st, req)
    }
    // What the last writer asked to follow this landing (forget) goes first.
    const hooks = st.after
    st.after = []
    for (const hook of hooks) { try { hook(answer) } catch { /* the writer's own failure never stops the saver */ } }
    // What was asked for while this one was on the thread (the newest only) goes now.
    pump(st)
  }

  return {
    save(request) {
      const st = stateOf(request.file)
      if (request.keep !== false) st.unconfirmed = request
      st.waiting = request
      return pump(st)
    },
    forget(file, after) {
      try {
        const st = files.get(file)
        if (!st) return
        if (st.waiting) forgotten.add(st.waiting)
        if (st.unconfirmed) forgotten.add(st.unconfirmed)
        if (st.onThread) {
          forgotten.add(st.onThread)
          // The LAST writer made the file what it should be, so its hook is the only one that matters: an
          // earlier writer's rewrite run after a later one's removal would make the removed folder again.
          st.after = after ? [after] : []
        }
        st.waiting = null
        st.unconfirmed = null
      } catch { /* never throws */ }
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
