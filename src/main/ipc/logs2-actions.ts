/**
 * logs2-actions.ts: the actions on a conversation (LOGS40): what Resume needs, Export, Rename and
 * Open project folder.
 *
 * Every one names the conversation by its id and nothing else. Main finds the files, the folder and
 * the config from the index (the log worker's conversation-place), and never takes a path, a folder
 * or a command from the page: every request here is a strict schema that has no such field. A file is
 * written only where main's own dialog says; the folder opened is only the one the index holds, and
 * only while it is still a folder on this computer; one that macOS may take for a bundle is shown in Finder instead.
 *
 * An export is read in steps (EXPORT_STEP_ROWS rows a step) with a pause between, because the worker
 * answers one question at a time: a page read waits behind one step, never behind a whole export.
 *
 * Like logs2-handlers.ts, this file never imports transcripts-db: it reaches the worker through the
 * supervisor's query (the `query` it is given).
 *
 * No default export (project convention).
 */
import { dialog, shell, clipboard, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { randomBytes } from 'crypto'
import { constants, promises as fsp } from 'fs'
import type { FileHandle } from 'fs/promises'
import { basename, dirname, extname, join, relative, resolve, isAbsolute } from 'path'
import { renameWithRetryAsync } from '../atomic-write'
import { getDataDirectory } from '../data-paths'
import { logWarn } from '../debug-logger'
import { IPC } from '../../shared/ipc-channels'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import type { ConversationPlace, ExportFormat, ExportListEntry, ExportResult, OpenFolderResult, ResumeTarget } from '../../shared/logs-conversations'
import { buildPlainLines, dayKey, plainText, type LogRow, type PlainLine } from '../../shared/logs-plain'
import {
  EXPORT_STEP_ROWS, JSON_TAIL, exportFileName, jsonHead, jsonRows, markdownBody, markdownHead, startFromText,
} from '../../shared/logs-export'

type HandleFn = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => void
type QueryFn = (kind: string, args: Record<string, unknown>) => Promise<unknown[]>

// ---------------------------------------------------------------------------
// Requests: the id, the format, and the names of the harnesses; nothing that is a path
// ---------------------------------------------------------------------------

const idSchema = z.object({ conversationId: z.number().int().positive() }).strict()
/** A provider id to the name its replies carry ('Claude'); the page's own names, so Copy text reads as Plain does. */
const namesSchema = z.record(z.string().min(1).max(40), z.string().max(40)).refine((o) => Object.keys(o).length <= 8)
const exportSchema = z.union([
  z.object({ conversationId: z.number().int().positive(), format: z.enum(['markdown', 'json', 'text']), names: namesSchema.optional() }).strict(),
  // LOGS40 PR 4: Export first (before Keep for deletes): the conversations older than one of the three ages.
  z.object({ all: z.literal(true), format: z.literal('markdown'), names: namesSchema.optional(), olderThanDays: z.union([z.literal(365), z.literal(90), z.literal(30)]).optional() }).strict(),
])
/** The resume target of a conversation: its id, and whether the text a new tab opens with is wanted (the press asks for it, the head does not). */
const targetSchema = z.object({ conversationId: z.number().int().positive(), text: z.boolean().optional() }).strict()
const renameSchema = z.object({ conversationId: z.number().int().positive(), name: z.string().max(200) }).strict()

/** The canonical form of an id a harness resumes a conversation by (the spawn schema's own). */
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

/** The pause between two steps: the turn of whatever else is waiting. */
const pause = (): Promise<void> => new Promise((r) => setImmediate(r))

/** A whole path on this computer: with its drive on Windows, from the root elsewhere, and never one on the network. */
function isLocalAbsolute(path: string): boolean {
  if (/^[\\/]{2}/.test(path)) return false
  return process.platform === 'win32' ? /^[A-Za-z]:[\\/]/.test(path) : path.startsWith('/')
}

/** `child` is inside `folder` (never `folder` itself). */
function isInside(folder: string, child: string): boolean {
  const rel = relative(folder, child)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * Whether macOS may take `folder` for a bundle (an app, a workflow), which opening would start: its real name has an
 * extension (what each one stands for is the system's own list, so any counts), or it holds a bundle's own files.
 */
async function mayBeBundle(folder: string): Promise<boolean> {
  if (process.platform !== 'darwin') return false
  if (extname(basename(resolve(folder))) !== '' || extname(basename(await fsp.realpath(folder))) !== '') return true
  for (const name of ['Info.plist', 'PkgInfo']) if (await fsp.stat(join(folder, 'Contents', name)).then(() => true, () => false)) return true
  return false
}

const isDivider = (r: LogRow): boolean => r.kind === 'relaunch' && r.idx < 0

/** All of `bytes` into `fh`, after what is in it or from `at`: one write may take a part of them (a drive that is nearly full). */
async function writeAll(fh: FileHandle, bytes: Buffer, at: number | null = null): Promise<void> {
  for (let done = 0; done < bytes.length;) {
    const { bytesWritten } = await fh.write(bytes, done, bytes.length - done, at === null ? null : at + done)
    if (bytesWritten === 0) throw new Error('no room for the export')
    done += bytesWritten
  }
}

/**
 * `file` opened and given the whole content of `from` (null: nothing) in place of its own, on the disk when this answers.
 * `opened` is called once it is open: from there on its own content is no longer whole.
 */
async function fillFile(file: string, flags: 'r+' | 'wx', from: string | null, opened: () => void = () => {}, mode = 0o666): Promise<void> {
  const to = await fsp.open(file, flags, mode)
  try {
    opened()
    let at = 0
    if (from !== null) {
      const source = await fsp.open(from, 'r')
      try {
        const buf = Buffer.alloc(64 * 1024)
        for (let n = 0; (n = (await source.read(buf, 0, buf.length, at)).bytesRead) > 0; at += n) await writeAll(to, buf.subarray(0, n), at)
      } finally {
        await source.close()
      }
    }
    await to.truncate(at)
    await to.sync()
  } finally {
    await to.close()
  }
}

/** The names an export's own files have, all of this run's with the same eight characters first: any other was left by a run that ended in the middle. */
const PART_RUN = randomBytes(4).toString('hex')
const partName = (): string => `.export-${PART_RUN}${randomBytes(4).toString('hex')}.part`
const LEFT_PART_RE = /^\.export-([0-9a-f]{8})[0-9a-f]{8}\.(part|old)$/

/** macOS: the app's own folder where an export to a picked file is made, and that file's old content kept while it is written over.
 *  In one the app makes at its setup (and the uninstaller knows), not one more beside it. */
const partsFolder = (): string => join(getDataDirectory(), 'sessions', 'export-parts')

/** An old content that may exist nowhere else gets a name nothing removes, and the log says the name it has. */
async function keepOld(old: string): Promise<void> {
  const kept = old.replace(/old$/, 'kept')
  const is = await fsp.rename(old, kept).then(() => kept, () => old)
  logWarn(`[logs] an export failed and the file it was written over could not be put back; its content is kept in the app's data folder: sessions/export-parts/${basename(is)}`)
}

/**
 * What a run that ended in the middle left there (macOS; no other system has the folder): its unfinished export goes. Its
 * old content is kept: the file that run was writing over may be half written, and then this is the only whole copy.
 * Two exports started together look one after the other, so each is kept, and named in the log, once.
 */
let clearing: Promise<void> = Promise.resolve()
const clearLeftParts = (): Promise<void> => (clearing = clearing.then(clearLeftPartsNow))
async function clearLeftPartsNow(): Promise<void> {
  if (process.platform !== 'darwin') return
  for (const name of await fsp.readdir(partsFolder()).catch(() => [])) {
    const m = LEFT_PART_RE.exec(name)
    if (!m || m[1] === PART_RUN) continue
    if (m[2] === 'old') await keepOld(join(partsFolder(), name))
    else await fsp.unlink(join(partsFolder(), name)).catch(() => undefined)
  }
}

/** A file or folder of that name is already there. */
const isExists = (err: unknown): boolean => (err as NodeJS.ErrnoException | null)?.code === 'EEXIST'

/**
 * `carriesStartFrom`: whether a harness's launch keeps the opening text of a Start from this (a launch that does
 * not drops it, and the new tab opens empty); logs2-handlers.ts answers it from the harness packages' own declaration.
 * `mayHaveFullAccess`: the harness's reading of a conversation's file (#852), none where it reads none.
 */
export function registerLogs2Actions(handle: HandleFn, query: QueryFn, getWindow: () => BrowserWindow | null, carriesStartFrom: (provider: string) => boolean = () => false, mayHaveFullAccess: (provider: string, file: string) => Promise<boolean> | undefined = () => undefined): void {
  const placeOf = async (conversationId: number): Promise<ConversationPlace | null> => ((await query('conversation-place', { conversationId }))[0] as ConversationPlace | undefined) ?? null

  const harnessNamer = (names: Record<string, string> | undefined) => (provider: string | undefined): string => {
    const id = provider ?? DEFAULT_PROVIDER_ID
    return names?.[id] ?? id
  }

  /** The rows of a conversation from its start, a step at a time; `onPart` gets each step, and says whether it is the last. */
  async function eachPart(conversationId: number, onPart: (rows: LogRow[], atEnd: boolean) => Promise<void> | void): Promise<void> {
    let anchor: 'head' | { runId: number; idx: number } = 'head'
    let held: LogRow[] | null = null
    for (;;) {
      const rows = (await query('read-messages', { conversationId, anchor, dir: 'newer', limit: EXPORT_STEP_ROWS })) as LogRow[]
      if (rows.length === 0) break
      // a step is held until the next is read, so the last one can be told (a rotation that ends the conversation says nothing)
      if (held) await onPart(held, false)
      held = rows
      if (rows.filter((r) => !isDivider(r)).length < EXPORT_STEP_ROWS) break
      const last = rows[rows.length - 1]
      anchor = { runId: last.runId, idx: last.idx }
      await pause()
    }
    if (held) await onPart(held, true)
  }

  /** The lines of Plain for each step of a conversation, the day told once however many steps it takes. */
  async function eachLines(conversationId: number, harnessName: (p: string | undefined) => string, now: number, onLines: (lines: PlainLine[], rows: LogRow[]) => Promise<void> | void, yearAlways = false): Promise<void> {
    let afterDay: string | null = null
    await eachPart(conversationId, async (rows, atEnd) => {
      const lines = buildPlainLines(rows, { harnessName, now, atEnd, afterDay, yearAlways })
      if (lines.length > 0) afterDay = dayKey(lines[lines.length - 1].ts)
      await onLines(lines, rows)
    })
  }

  /**
   * One conversation, written in steps to a new file in `folder` that `place` gives its name (on macOS: writes into the file
   * picked) once it is whole: until then nothing that was there is touched, and a failure, also of `place`, removes the new file only. Its own name is short (a
   * long folder has room for it) and made by the open itself. A file names the year of each day: it is read years later.
   */
  async function writeFile(folder: string, format: 'markdown' | 'json', target: { conversationId: number; title: string; provider?: string }, harnessName: (p: string | undefined) => string, place: (part: string) => Promise<void>, mode = 0o666): Promise<void> {
    const part = join(folder, partName())
    const fh = await fsp.open(part, 'wx', mode)
    let open = true
    try {
      let first = true
      await writeAll(fh, Buffer.from(format === 'json' ? jsonHead(target.title, target.provider) : markdownHead(target.title)))
      await eachLines(target.conversationId, harnessName, Date.now(), async (lines, rows) => {
        const text = format === 'json' ? jsonRows(rows, first) : markdownBody(lines)
        if (text === '') return
        first = false
        await writeAll(fh, Buffer.from(text))
      }, true)
      // Nothing of it was there to write (it was deleted since it was listed): a file with only its heading is no export.
      if (first) throw new Error('nothing to export')
      if (format === 'json') await writeAll(fh, Buffer.from(JSON_TAIL))
      await fh.sync() // on the disk before it has its name: what it was exported for may be deleted next (Export first)
      open = false
      await fh.close()
      await place(part)
    } catch (err) {
      if (open) await fh.close().catch(() => undefined)
      await fsp.unlink(part).catch(() => undefined)
      throw err
    }
  }

  /**
   * Where an export to the file the user picked goes: that file, or the one a link of that name leads to, and the mode it
   * has. One that may not be written is refused here, before anything is read: a rename would go over it on Linux.
   */
  async function pickedFile(file: string): Promise<{ file: string; mode?: number }> {
    const there = await fsp.lstat(file).catch(() => null)
    if (!there) return { file }
    const real = there.isSymbolicLink() ? await fsp.realpath(file).catch(() => null) : file
    if (real === null) return { file }
    await fsp.access(real, constants.W_OK)
    return { file: real, mode: (await fsp.stat(real)).mode & 0o777 }
  }

  /** One file at a time is written over, so two exports to the same one are not mixed. */
  let writingOver: Promise<void> = Promise.resolve()

  /**
   * macOS, where nothing may be made beside the file the user picked: the finished `part` (in the app's own folder) is
   * written into it. One that is there has its old content kept in that folder first, and put back when the writing fails;
   * a new one that fails is left empty. Only the two files in the app's own folder are removed, also at a failure; an old
   * content that could not be put back exists nowhere else, so it stays there under a name nothing removes.
   */
  async function writeOver(part: string, file: string): Promise<void> {
    const old = (await fsp.stat(file).then((s) => s.isFile(), () => false)) ? part.replace(/part$/, 'old') : null
    let keep = false
    try {
      if (old !== null) await fillFile(old, 'wx', file, undefined, 0o600)
      let opened = false
      try {
        await fillFile(file, old === null ? 'wx' : 'r+', part, () => { opened = true })
      } catch (err) {
        if (opened) await fillFile(file, 'r+', old).catch(() => { keep = old !== null })
        throw err
      }
    } finally {
      if (old !== null) await (keep ? keepOld(old) : fsp.unlink(old).catch(() => undefined))
      await fsp.unlink(part).catch(() => undefined)
    }
  }

  /** The finished `part` gets its name in `folder`: the first that is free, taken by an empty file of ours (wx), so none is gone over, whoever made it and when. */
  async function placeNew(part: string, folder: string, stem: string): Promise<void> {
    for (let n = 1; ; n++) {
      const file = resolve(folder, n === 1 ? `${stem}.md` : `${stem} (${n}).md`)
      if (!isInside(folder, file)) throw new Error('export file outside the folder') // the name is cleaned of every separator; this is the guard behind it
      try {
        await (await fsp.open(file, 'wx')).close()
      } catch (err) {
        if (isExists(err)) continue
        throw err
      }
      try {
        return await renameWithRetryAsync(part, file)
      } catch (err) {
        await fsp.unlink(file).catch(() => undefined)
        throw err
      }
    }
  }

  const showSave = (opts: Electron.SaveDialogOptions): Promise<Electron.SaveDialogReturnValue> => {
    const win = getWindow()
    return win && !win.isDestroyed() ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts)
  }
  const showOpen = (opts: Electron.OpenDialogOptions): Promise<Electron.OpenDialogReturnValue> => {
    const win = getWindow()
    return win && !win.isDestroyed() ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts)
  }

  async function exportOne(conversationId: number, format: ExportFormat, names: Record<string, string> | undefined): Promise<ExportResult> {
    const place = await placeOf(conversationId)
    if (!place) return { missing: true }
    const harnessName = harnessNamer(names)
    if (format === 'text') {
      // Copy text: exactly the lines Plain shows
      const parts: string[] = []
      await eachLines(conversationId, harnessName, Date.now(), (lines) => {
        if (lines.length > 0) parts.push(plainText(lines))
      })
      clipboard.writeText(parts.join('\n'))
      return { copied: true }
    }
    const ext = format === 'json' ? 'json' : 'md'
    const picked = await showSave({
      defaultPath: `${exportFileName(place.firstTs, place.title)}.${ext}`,
      filters: [format === 'json' ? { name: 'JSON', extensions: ['json'] } : { name: 'Markdown', extensions: ['md'] }],
    })
    if (picked.canceled || !picked.filePath) return { cancelled: true }
    const to = await pickedFile(picked.filePath)
    const target = { conversationId, title: place.title, provider: place.provider }
    if (process.platform !== 'darwin') {
      await writeFile(dirname(to.file), format, target, harnessName, (part) => renameWithRetryAsync(part, to.file), to.mode)
      return { written: 1 }
    }
    await clearLeftParts()
    await fsp.mkdir(partsFolder(), { recursive: true, mode: 0o700 })
    await writeFile(partsFolder(), format, target, harnessName, (part) => {
      const mine = writingOver.then(() => writeOver(part, to.file))
      writingOver = mine.catch(() => undefined)
      return mine
    }, 0o600)
    return { written: 1 }
  }

  /** One Export all at a time: a second press (a page opened again meanwhile) is told so and starts nothing. */
  let exportingAll = false

  /** A folder of its own for one Export all inside `parent`: named of the day, a number added when that name is taken. */
  async function makeExportFolder(parent: string): Promise<string> {
    const stem = `Transcripts ${dayKey(Date.now())}`
    for (let n = 1; ; n++) {
      const folder = resolve(parent, n === 1 ? stem : `${stem} (${n})`)
      if (!isInside(parent, folder)) throw new Error('export folder outside the chosen one')
      try {
        await fsp.mkdir(folder)
        return folder
      } catch (err) {
        if (!isExists(err)) throw err
      }
    }
  }

  async function exportAll(names: Record<string, string> | undefined, olderThanDays: number | undefined): Promise<ExportResult> {
    if (exportingAll) return { busy: true }
    exportingAll = true
    try {
      return await exportAllRun(names, olderThanDays)
    } finally {
      exportingAll = false
    }
  }

  async function exportAllRun(names: Record<string, string> | undefined, olderThanDays: number | undefined): Promise<ExportResult> {
    const list = (await query('export-list', olderThanDays === undefined ? {} : { olderThanDays })) as ExportListEntry[]
    if (list.length === 0) return { written: 0 }
    const picked = await showOpen({ properties: ['openDirectory', 'createDirectory'] })
    const chosen = picked.filePaths?.[0]
    if (picked.canceled || !chosen) return { cancelled: true }
    await clearLeftParts()
    // a folder of its own inside the one picked: the files of this export are together, and a second export is not doubled into the first
    const folder = await makeExportFolder(resolve(chosen))
    const harnessName = harnessNamer(names)
    let written = 0
    let failed = 0
    for (const c of list) {
      try {
        await writeFile(folder, 'markdown', { conversationId: c.conversationId, title: c.title }, harnessName, (part) => placeNew(part, folder, exportFileName(c.firstTs, c.title)))
        written++
      } catch {
        // one that cannot be written (the worker, the drive) does not stop the rest; it is counted
        failed++
      }
      await pause()
    }
    return failed > 0 ? { written, failed } : { written }
  }

  async function resumeTarget(conversationId: number, wantText: boolean): Promise<ResumeTarget | null> {
    const place = await placeOf(conversationId)
    if (!place) return null
    const newest = place.files[0]
    // A conversation of another machine is named by the id Tokenomics stored it by (Open in Tokenomics).
    const uuid = newest && (place.machineId !== null || UUID_RE.test(newest.key)) ? newest.key : null
    const base = { uuid, cwd: place.projectCwd, configId: place.configId, provider: place.provider, machineId: place.machineId }
    // a conversation of another machine is resumed there (the page turns it off): nothing of this computer is looked at
    if (place.machineId !== null) return { ...base, fileThere: false }
    let fileThere = false
    if (uuid && newest) {
      try { fileThere = (await fsp.stat(newest.path)).isFile() } catch { /* gone */ }
    }
    if (fileThere) {
      // the press asked: the new tab knows nothing of what it is handed, so main says what the harness reads of it
      const fullAccess = wantText && newest ? await mayHaveFullAccess(place.provider, newest.path) : undefined
      return { ...base, fileThere, ...(fullAccess === undefined ? {} : { fullAccess }) }
    }
    // the file is gone: a new tab can open with its words only on a harness whose launch keeps them (the head is told, and reads nothing)
    const canStartFrom = carriesStartFrom(place.provider)
    if (!wantText || !canStartFrom) return { ...base, fileThere, canStartFrom }
    // the press asked: the words a new tab opens with (the summary the harness kept, else its first prompt and the last messages)
    let lines: PlainLine[] = []
    if ((place.summary?.trim() ?? '') === '') {
      const tail = (await query('read-messages', { conversationId, anchor: 'tail', dir: 'older', limit: EXPORT_STEP_ROWS })) as LogRow[]
      lines = buildPlainLines(tail, { harnessName: () => 'Assistant', atEnd: true })
    }
    const startText = startFromText({ summary: place.summary, firstPrompt: place.firstPrompt, lines })
    return { ...base, fileThere, canStartFrom, ...(startText === '' ? {} : { startText }) }
  }

  async function openProjectFolder(conversationId: number): Promise<OpenFolderResult> {
    const place = await placeOf(conversationId)
    if (place && place.machineId !== null) return { otherMachine: true }
    const cwd = place?.projectCwd
    // only the folder the index holds, only on this computer, only while it is a folder
    if (!place || !cwd || !isLocalAbsolute(cwd)) return { missing: true }
    try {
      if (!(await fsp.stat(cwd)).isDirectory()) return { missing: true }
      if (await mayBeBundle(cwd)) {
        shell.showItemInFolder(cwd)
        return { opened: true }
      }
    } catch {
      return { missing: true }
    }
    return (await shell.openPath(cwd)) === '' ? { opened: true } : { missing: true }
  }

  handle(IPC.LOGS2_RESUME_TARGET, async (_e, args: unknown) => {
    const { conversationId, text } = targetSchema.parse(args)
    return resumeTarget(conversationId, text === true)
  })

  handle(IPC.LOGS2_EXPORT, async (_e, args: unknown) => {
    const req = exportSchema.parse(args)
    return 'all' in req ? exportAll(req.names, req.olderThanDays) : exportOne(req.conversationId, req.format, req.names)
  })

  handle(IPC.LOGS2_RENAME_CONVERSATION, async (_e, args: unknown) => {
    const { conversationId, name } = renameSchema.parse(args)
    return (await query('rename-conversation', { conversationId, name }))[0] ?? null
  })

  handle(IPC.LOGS2_OPEN_PROJECT_FOLDER, async (_e, args: unknown) => openProjectFolder(idSchema.parse(args).conversationId))
}
