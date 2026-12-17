// The current branch, read from the repository's HEAD file by the file thread instead of by starting
// git (2.1.3-beta.40, FRZ40 pull request 2).
//
// Why: the GitHub sync read each session's branch with `git rev-parse --abbrev-ref HEAD` (getBranch,
// each sync; readCurrentBranch, each registration): a program start on every call to learn one line of
// a small file.
//
// What is read: `<folder>/.git/HEAD`, or, when `<folder>/.git` is a FILE (a worktree, a submodule), the
// HEAD of the folder it names (`gitdir: <path>`, relative to the working folder or absolute). Each is a
// 'read' job of the file thread (file-thread.ts: opened, read and closed in one job, never a handle held
// between turns, at most 4 KB). The answer is exact or it is not given:
//  - `ref: refs/heads/<name>` with a name git itself would accept is the branch;
//  - a bare hash (40 or 64 hex) is a detached HEAD: no branch;
//  - everything else the FILE cannot say ASKS GIT, as before: no .git, no HEAD, a HEAD or a pointer
//    over 4 KB, a control character in it (a CR among them), `refs/heads/.invalid` (what git writes
//    for a reftable repository: the branch is not in the file), a name git refuses, a ref that is not
//    under refs/heads, a file this app may not read;
//  - a thread that does not take the job, answers an I/O error or does not answer in 10 s is NOT the
//    file saying anything: the drive (or the thread) did not answer. That is UNKNOWN, and git is not
//    started: git's start, with its working folder on that drive, held the window 37.3 s on 13 Dec 2026,
//    and this runs from the sync's timer. branchOf throws, as a failed git does, and the handlers keep
//    their old answers (getBranch: null, which the sync reads as "keep the branch it has"; the
//    registration: 'main').
// A folder INSIDE a repository (no .git of its own) asks git, which finds the repository above it.
//
// One known difference: a branch with no commit yet (a new repository) is answered by name here, where
// git said "unknown revision" and the callers fell back to 'main' or none. The name is the truth.
import { isAbsolute, join, resolve } from 'node:path'
import { defaultFileThreads, driveDidNotAnswer, type FileThreads } from '../../file-thread'
import type { RunGit } from './repo-detector'

/** HEAD and a gitdir pointer are a line; more than this is not one. */
export const HEAD_READ_MAX_BYTES = 4096
/** A thread that has not answered by then leaves the branch unknown for that look; git is not started. */
export const HEAD_READ_TIMEOUT_MS = 10_000

export type HeadBranch =
  | { kind: 'branch'; name: string }
  | { kind: 'detached' }
  | { kind: 'ask-git' }
  /** The drive or the thread did not answer: nothing is known, and git is not started. */
  | { kind: 'unknown' }

const ASK: HeadBranch = { kind: 'ask-git' }
const UNKNOWN: HeadBranch = { kind: 'unknown' }
/** What a failed read means: the drive did not answer (UNKNOWN), or the file cannot say (git is asked). */
const failedRead = (name: string): HeadBranch => (driveDidNotAnswer(name) ? UNKNOWN : ASK)
const HASH_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** One small file by the file thread: its text, or why not. Never throws. */
function readSmall(threads: FileThreads, file: string): Promise<{ ok: true; text: string } | { ok: false; name: string }> {
  return new Promise((resolveRead) => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let ended = false
    const end = (v: { ok: true; text: string } | { ok: false; name: string }): void => {
      if (ended) return
      ended = true
      if (timer) clearTimeout(timer)
      resolveRead(v)
    }
    try {
      const taken = threads.submit({ kind: 'read', file, max: HEAD_READ_MAX_BYTES }, (answer) => {
        if (answer.kind === 'text') end({ ok: true, text: answer.bytes.toString('utf8') })
        else if (answer.kind === 'toolong') end({ ok: false, name: 'EFBIG' })
        else end({ ok: false, name: answer.kind === 'error' ? answer.name : 'EANSWER' })
      })
      if (!taken) { end({ ok: false, name: 'EBUSY' }); return }
    } catch {
      end({ ok: false, name: 'ESUBMIT' })
      return
    }
    if (!ended) {
      timer = setTimeout(() => end({ ok: false, name: 'ETIMEDOUT' }), HEAD_READ_TIMEOUT_MS)
      timer.unref?.()
    }
  })
}

/** The line of a file that is exactly one line (one final newline allowed), or null. Control characters and U+FFFD anywhere else make it no line. */
function oneLine(text: string): string | null {
  const line = text.endsWith('\n') ? text.slice(0, -1) : text
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i)
    if (c < 0x20 || c === 0x7f || c === 0xfffd) return null
  }
  return line
}

/** A branch name git's check-ref-format would accept, by the rules that matter here (a name that fails any goes to git). */
function isPlainBranchName(name: string): boolean {
  if (name === '' || name === '@' || name === 'HEAD' || name.length > 255) return false
  if (/[ ~^:?*[\\]/.test(name)) return false
  if (name.includes('..') || name.includes('@{') || name.includes('//')) return false
  if (name.startsWith('/') || name.startsWith('-') || name.endsWith('/') || name.endsWith('.')) return false
  for (const part of name.split('/')) {
    if (part.startsWith('.') || part.endsWith('.lock')) return false
  }
  return true
}

function parseHead(text: string): HeadBranch {
  const line = oneLine(text)
  if (line === null) return ASK
  if (HASH_RE.test(line)) return { kind: 'detached' }
  const prefix = 'ref: refs/heads/'
  if (!line.startsWith(prefix)) return ASK
  const name = line.slice(prefix.length)
  return isPlainBranchName(name) ? { kind: 'branch', name } : ASK
}

/** Where the `.git` FILE of a worktree or submodule points: its HEAD file, or null. */
function pointedHead(cwd: string, text: string): string | null {
  const line = oneLine(text)
  const prefix = 'gitdir: '
  if (line === null || !line.startsWith(prefix)) return null
  const dir = line.slice(prefix.length)
  if (dir.trim() === '') return null
  return join(isAbsolute(dir) ? dir : resolve(cwd, dir), 'HEAD')
}

/**
 * The branch of the repository whose working folder is `cwd`, from its HEAD file. Never throws and
 * never waits on the main thread; `ask-git` is every case this does not answer with certainty.
 */
export async function branchFromHead(cwd: string, threads: FileThreads = defaultFileThreads()): Promise<HeadBranch> {
  try {
    const dotGit = join(cwd, '.git')
    const direct = await readSmall(threads, join(dotGit, 'HEAD'))
    if (direct.ok) return parseHead(direct.text)
    // `.git` is a file (a worktree): the read of `.git/HEAD` says not a folder (ENOTDIR) or not found.
    if (direct.name !== 'ENOTDIR' && direct.name !== 'ENOENT') return failedRead(direct.name)
    const pointer = await readSmall(threads, dotGit)
    if (!pointer.ok) return failedRead(pointer.name)
    const headFile = pointedHead(cwd, pointer.text)
    if (!headFile) return ASK
    const pointed = await readSmall(threads, headFile)
    return pointed.ok ? parseHead(pointed.text) : failedRead(pointed.name)
  } catch {
    return ASK
  }
}

/**
 * The branch as the GitHub handlers want it: its name; null for a detached HEAD (or git's own "HEAD");
 * and what git says, the old way, when the file cannot answer. A failure of git is thrown, as before
 * (the callers catch it), and so is a drive that did not answer: git is not started for that.
 */
export async function branchOf(cwd: string, run: () => RunGit, threads?: FileThreads): Promise<string | null> {
  const head = await branchFromHead(cwd, threads)
  if (head.kind === 'branch') return head.name
  if (head.kind === 'detached') return null
  if (head.kind === 'unknown') throw new Error('the branch could not be read: the file thread did not answer')
  const out = (await run()(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim()
  return out && out !== 'HEAD' ? out : null
}
