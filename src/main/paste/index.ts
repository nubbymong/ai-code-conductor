// The paste module (ADR-032, ADR-030 component row 8; plan 2.1.3-beta.21
// phase 2, 2.1.1): whether a press is an image paste,
// what must be written to this computer's clipboard, and which key the CLI
// gets. Every picture goes in through the CLI's own clipboard paste; no path
// is typed or pasted into any session.
//
// ONE OWNER PER JOB (ADR-032 decision 7). This module reads what the
// clipboard holds (a picture, a copied file, text) and decides from the
// session's provider table (row 14, SessionProvider.clipboardPaste) whether
// to write; the writer (./clipboard-writer.ts) writes only when needed; the
// session input module's door (row 3, pasteFromClipboard) sends the key.
// The renderer (row 2) only reports the press (paste:imageKey) and never
// sends clipboard content or a path. Snap's capture in main keeps its
// picture and answers the renderer a one-shot token for it
// (SnapPasteAnswer), bound to the session the capture named; the renderer
// reports that token on paste:imageKey (chord 'snap'), and this module
// takes the picture by it, for that session only (takeSnap), then pastes
// it (pasteSnapPicture).
//
// WHEN IT WRITES (ADR-032 decision 2). A picture already on the clipboard:
// nothing. A copied image file: nothing when the CLI reads copied files
// itself (the provider table says which), else its picture. Snap: always its
// picture, which stays on the clipboard afterwards (plan Q1) whichever
// machine the session runs on.
//
// BY KIND OF SESSION.
// - On this computer, an agent session: the CLI's own paste
//   (above).
// - A tab through the session helper on its machine: the remote route
//   (file.put, then the key; ./helper-route.ts, plan phase 5), which the IPC
//   layer registers here through setRemotePasteRoute. Until it does (a test
//   that registers none), a press and Snap say image paste there is not
//   available yet, and the text chord has nothing to paste. (The old SSH
//   path's answer, a saved file and a request for the host fetch tool, went in
//   2.1.3-beta.40 with that path and the tool.)
// - A plain terminal or a partner shell: not reported (the renderer sends
//   Alt+V to the program there as a key, plan Q3).
//
// THE PATH ROUTE is gone (deleted in 2.1.3-beta.22, ADR-032).
// 2.1.3-beta.21 kept the 2.1.3-beta.20 route behind a
// test switch for one beta so the C2 proof could run both routes in one job;
// no session on any machine is handed a picture's path now.
import { nativeImage, type NativeImage } from 'electron'
import type { ProviderId } from '../../shared/types'
import type { ClipboardPasteRule } from '../providers/types'
import { tryGetProvider } from '../providers'
import { mark } from '../log-marks'
import { notPasted, noteForPlatform, PASTE_SENTENCE, SNAP_RECTANGLE_SENTENCE, SNAP_WINDOW_SENTENCE, type PasteKeyPress, type PasteKeyResult } from '../../shared/clipboard-paste'
import { pasteFromClipboard, providerOfSession, type ClipboardPasteDoorResult } from '../session-input'
import { readClipboardImageWithRetry } from '../clipboard-image'
import { readClipboardFilePaths, pickPasteableImage } from '../clipboard-file'
import { writeClipboardPicture, type ClipboardWriteResult } from './clipboard-writer'
import { fromDoor } from './door-result'
import { logInfo } from '../debug-logger'
import { statSync } from 'fs'

/** Where a session's CLI runs, as main's own records say. */
export type PasteSessionWhere = 'local' | 'helper'

/** Plan phase 5's remote route for a tab through the session helper: the
 *  picture to the session's holder by file.put, then the key. `picture` is
 *  Snap's, or null for a press (the route reads this computer's clipboard
 *  itself). */
export interface RemotePasteRoute {
  paste(sessionId: string, request: { press: PasteKeyPress } | { snap: { picture: NativeImage; sentence: string } }): Promise<PasteKeyResult>
}

/** What the module reads, writes and asks; the IPC layer registers the real
 *  ones (src/main/ipc/paste-handlers.ts), a test hands fakes. */
export interface PasteDeps {
  platform: NodeJS.Platform
  /** Where the session's CLI runs, or null: no such session. */
  where(sessionId: string): PasteSessionWhere | null
  /** The provider whose CLI the session runs, or null (a plain shell). */
  provider(sessionId: string): ProviderId | null
  /** That provider's clipboard paste table (row 14). */
  rule(id: ProviderId): ClipboardPasteRule | undefined
  /** The config folder the session's launch gave its CLI (its account's own;
   *  null on this computer's own sign-in), so the table reads that account's
   *  own keybindings. */
  accountDir(sessionId: string): string | null
  /** The picture on the clipboard (retried for Windows' delayed render), or null. */
  readPicture(): Promise<NativeImage | null>
  /** The files copied to the clipboard (Windows and macOS), or none. */
  readFiles(): Promise<string[]>
  /** A file's size, or null when it is gone or not a plain file. */
  fileSize(path: string): number | null
  /** A copied image file's picture, or null when it does not decode. */
  decodeFile(path: string): NativeImage | null
  /** Write a picture onto this computer's clipboard. */
  write(picture: NativeImage): Promise<ClipboardWriteResult>
  /** The session input module's door. */
  door(sessionId: string, key: string, sentence: string | null): Promise<ClipboardPasteDoorResult>
  /** The picture a Snap token names, once, for the session `sessionId`
   *  (screenshot-capture takeSnapForPaste): its bitmap, kept in memory, or
   *  null (a token kept for another session included). */
  takeSnap(token: string, sessionId: string): { picture: NativeImage } | null
}

const realDeps = (): PasteDeps => ({
  platform: process.platform,
  where: () => null,
  provider: (sessionId) => providerOfSession(sessionId),
  rule: (id) => tryGetProvider(id)?.clipboardPaste,
  accountDir: () => null,
  readPicture: () => readClipboardImageWithRetry(),
  readFiles: () => readClipboardFilePaths(),
  fileSize: (path) => {
    try {
      const st = statSync(path)
      return st.isFile() ? st.size : null
    } catch { return null }
  },
  decodeFile: (path) => {
    try {
      const img = nativeImage.createFromPath(path)
      return img.isEmpty() ? null : img
    } catch { return null }
  },
  write: (picture) => writeClipboardPicture(picture),
  door: (sessionId, key, sentence) => pasteFromClipboard(sessionId, key, sentence),
  takeSnap: () => null,
})

let deps: PasteDeps = realDeps()
let remoteRoute: RemotePasteRoute | null = null

/** The IPC layer's registration: where a session runs (the PTY manager's and
 *  the remote helper's records). */
export function setPasteDeps(partial: Partial<PasteDeps>): void {
  deps = { ...deps, ...partial }
}

/** Test seam: back to the real reads and writes. */
export function _resetPasteForTest(): void {
  deps = realDeps()
  remoteRoute = null
}

/** Plan phase 5: the remote route for tabs through the session helper. */
export function setRemotePasteRoute(route: RemotePasteRoute | null): void {
  remoteRoute = route
}

/** What the clipboard holds, for a paste. */
type Holds =
  | { kind: 'picture' }
  | { kind: 'file'; path: string }
  | { kind: 'none'; reason: 'no-picture' | 'too-large' }

async function clipboardHolds(): Promise<Holds> {
  let picture: NativeImage | null = null
  try { picture = await deps.readPicture() } catch { picture = null }
  if (picture && !picture.isEmpty()) return { kind: 'picture' }
  let files: string[] = []
  try { files = await deps.readFiles() } catch { files = [] }
  const picked = pickPasteableImage(files, (p) => deps.fileSize(p))
  if ('path' in picked) return { kind: 'file', path: picked.path }
  return { kind: 'none', reason: picked.error === 'too-large' ? 'too-large' : 'no-picture' }
}

// The door's answer as the press's: fromDoor, in ./door-result.ts (one mapping for this module and the helper tab's route).

/** The key for `sessionId`'s CLI by its table, then the door. */
async function sendKey(sessionId: string, rule: ClipboardPasteRule, sentence: string | null): Promise<PasteKeyResult> {
  if (await rule.clipboardToolMissing?.(deps.platform)) return notPasted('no-clipboard-tool')
  let accountDir: string | null = null
  try { accountDir = deps.accountDir(sessionId) } catch { accountDir = null }
  const key = rule.key({ platform: deps.platform, accountDir })
  if (key.bytes === null) return notPasted('no-key')
  return fromDoor(await deps.door(sessionId, key.bytes, sentence))
}

function validPress(press: unknown): press is PasteKeyPress {
  if (!press || typeof press !== 'object') return false
  const p = press as Record<string, unknown>
  if (typeof p.sessionId !== 'string' || p.sessionId.length === 0 || p.sessionId.length > 200 || typeof p.focused !== 'boolean') return false
  if (p.chord === 'image' || p.chord === 'text') return p.snap === undefined
  if (p.chord !== 'snap' || p.focused) return false
  const snap = p.snap as Record<string, unknown> | undefined
  return !!snap && typeof snap.token === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(snap.token) && (snap.item === 'rectangle' || snap.item === 'window')
}

/** Every answer of this module leaves through here, the helper route's too:
 *  logged, and its hint line naming the image paste key as this computer's
 *  keyboard does (Option+V on a Mac; final read, F-4). */
function logged(sessionId: string, what: string, result: PasteKeyResult): PasteKeyResult {
  if (result.outcome === 'pasted' || result.outcome === 'sent') mark('paste')
  logInfo(`[paste] ${sessionId}: ${what}: ${result.outcome}${result.outcome === 'not-pasted' ? ` (${result.reason})` : ''}`)
  return result.outcome === 'not-pasted' ? { ...result, note: noteForPlatform(result.note, deps.platform) } : result
}

/**
 * One press of the image paste key, or of the text paste chord with no text
 * on the clipboard (paste:imageKey). Never rejects; the log names no picture
 * and no path.
 */
export async function pasteImageKey(press: PasteKeyPress): Promise<PasteKeyResult> {
  if (!validPress(press)) return notPasted('session-gone')
  const { sessionId, chord, focused } = press
  // Snap (plan 2.1.5): the picture its capture kept, by the token it
  // answered, for the session the capture named only.
  if (chord === 'snap' && press.snap) {
    let kept: { picture: NativeImage } | null = null
    try { kept = deps.takeSnap(press.snap.token, sessionId) } catch { kept = null }
    if (!kept) return logged(sessionId, 'Snap', notPasted('no-picture'))
    return pasteSnapPicture(sessionId, kept.picture, press.snap.item === 'window' ? SNAP_WINDOW_SENTENCE : SNAP_RECTANGLE_SENTENCE)
  }
  const what = `${chord === 'image' ? 'the image paste key' : 'the text paste chord'} ${focused ? 'in the terminal' : 'from outside the terminal'}`
  try {
    const where = deps.where(sessionId)
    if (where === null) return logged(sessionId, what, notPasted('session-gone'))
    if (where === 'helper') {
      if (remoteRoute) return logged(sessionId, what, await remoteRoute.paste(sessionId, { press }))
      // With no route registered (a test): the text chord says nothing to
      // paste; any other press says image paste is not available yet.
      return logged(sessionId, what, notPasted(chord === 'text' ? 'no-picture' : 'not-available'))
    }
    const provider = deps.provider(sessionId)
    const rule = provider ? deps.rule(provider) : undefined
    if (!provider || !rule) return logged(sessionId, what, notPasted('not-available'))
    const holds = await clipboardHolds()
    if (holds.kind === 'none') return logged(sessionId, what, notPasted(holds.reason))
    // The line says what the clipboard held: a copied
    // file is not a picture, and a CLI that reads copied files gets it as it
    // is. This module alone knows; the CLI's own line does not say.
    const held = `${what}, with ${holds.kind === 'picture' ? 'a picture' : 'a copied image file'} on the clipboard`
    // Q2: the text chord pastes a picture only when the clipboard holds one.
    if (chord === 'text' && holds.kind !== 'picture') return logged(sessionId, held, notPasted('no-picture'))
    if (holds.kind === 'file' && !rule.readsCopiedFile(deps.platform)) {
      const picture = deps.decodeFile(holds.path)
      if (!picture) return logged(sessionId, held, notPasted('no-picture'))
      const written = await deps.write(picture)
      if (written !== 'written') return logged(sessionId, held, notPasted('not-written'))
    }
    return logged(sessionId, held, await sendKey(sessionId, rule, focused ? null : PASTE_SENTENCE))
  } catch {
    return logged(sessionId, what, notPasted('session-gone'))
  }
}

/**
 * Snap's picture (plan 2.1.5): main's capture keeps it in memory and answers
 * the renderer a one-shot token for it (SnapPasteAnswer); the renderer
 * reports that token on paste:imageKey (chord 'snap'), and pasteImageKey
 * takes the picture by it (takeSnap), then calls this. Since 2.1.3-beta.32
 * a Snap writes no file. A session on this computer gets the picture on this
 * computer's clipboard (plan Q1), then its CLI's key, then the sentence and
 * Enter; a tab through the session helper gets the remote route's own paste.
 * The renderer is sent no path. Never rejects.
 */
export async function pasteSnapPicture(sessionId: string, picture: NativeImage, sentence: string): Promise<PasteKeyResult> {
  const what = 'Snap'
  try {
    const where = deps.where(sessionId)
    if (where === null) return logged(sessionId, what, notPasted('session-gone'))
    if (where === 'helper') {
      if (remoteRoute) return logged(sessionId, what, await remoteRoute.paste(sessionId, { snap: { picture, sentence } }))
      return logged(sessionId, what, notPasted('not-available'))
    }
    const written = await deps.write(picture)
    if (written !== 'written') return logged(sessionId, what, notPasted('not-written'))
    const provider = deps.provider(sessionId)
    const rule = provider ? deps.rule(provider) : undefined
    if (!provider || !rule) return logged(sessionId, what, notPasted('not-available'))
    return logged(sessionId, what, await sendKey(sessionId, rule, sentence))
  } catch {
    return logged(sessionId, what, notPasted('session-gone'))
  }
}
