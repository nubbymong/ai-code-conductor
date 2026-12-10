/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5;
 * D4, D5 and D7): main's side of the status line's one Restart.
 *
 * - `program-update:reading`: the newest stable release main has read of
 *   each harness that has a reading (ProviderLocalUpdate.latestRelease: read
 *   from its publisher, anonymously, at start-up and every few hours, only
 *   while that harness is on and set up), the harnesses with an install step
 *   on this computer, and those whose session must end before it. It is
 *   pushed again (`program-update:changed`) when it changes.
 * - `program-update:run`: a restart's install step, where the tab runs. A
 *   tab open through the session helper on another machine, or an SSH tab on
 *   the usual path naming an added machine, runs its CLI's own updater there
 *   through that machine's session helper (remote-helper updateRemoteProgram);
 *   any other runs the updater on this computer (program-update.ts), for the
 *   install discovery resolved, and discovery runs again once it passed (a
 *   launch runs only the executable discovery proved). The renderer names
 *   the tab, its harness and, for a usual-path SSH tab, its machine: never a
 *   program, a path, an argument or a version. The version is main's own
 *   reading. One step at a time per tab.
 *
 * Both answer only the app's own window (trusted-sender.ts).
 */
import { ipcMain, type BrowserWindow } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { REMOTE_DID_RE } from '../../shared/remote-machines'
import { safeUpdateVersion, UPDATE_FAILURE_WORDS, type ProgramUpdateReading, type ProgramUpdateResult } from '../../shared/program-update'
import { listProviderPackages, tryGetProviderPackage, type AccountsService } from '../providers/core'
import type { ProviderId } from '../../shared/types'
import { appWindowSender } from './trusted-sender'
import { runLocalUpdate } from '../program-update'
import { runsThroughRemoteHelper, updateRemoteProgram } from '../remote-helper'
import { logInfo, logWarn } from '../debug-logger'

const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/
/** The first read, a little after start-up, and how often it is read again. */
export const LATEST_FIRST_MS = 30_000
export const LATEST_EVERY_MS = 4 * 60 * 60 * 1000

export interface ProgramUpdateDeps {
  getWindow: () => BrowserWindow | null
  getService: () => AccountsService | null
  platform: NodeJS.Platform
  /** The local step's runner (tests). */
  runLocal?: typeof runLocalUpdate
  /** The remote step (tests). */
  runRemote?: typeof updateRemoteProgram
  throughHelper?: (sessionId: string) => boolean
}

/** The harnesses' readings and the install steps, for one app run. */
export class ProgramUpdates {
  private readonly latest = new Map<string, string>()
  private readonly running = new Set<string>()
  constructor(private readonly d: ProgramUpdateDeps) {}

  reading(): ProgramUpdateReading {
    const localInstall: string[] = []
    const localEndsFirst: string[] = []
    for (const p of listProviderPackages()) {
      const u = p.setup?.update
      if (!u) continue
      localInstall.push(p.id)
      if (u.endsFirst(this.d.platform === 'win32' ? 'win32' : this.d.platform === 'darwin' ? 'darwin' : 'linux')) localEndsFirst.push(p.id)
    }
    return { latest: Object.fromEntries(this.latest), localInstall, localEndsFirst }
  }

  /** Read each harness's newest release again; true when one changed. Only a
   *  harness that is on and set up is read (no answer is never a yes). */
  async readLatest(): Promise<boolean> {
    const svc = this.d.getService()
    let changed = false
    for (const p of listProviderPackages()) {
      const read = p.setup?.update?.latestRelease
      if (!read) continue
      if (!svc || svc.launchRefusal(p.id) !== null) continue
      let v: string | null = null
      try { v = await read() } catch { v = null }
      if (!safeUpdateVersion(v)) continue
      if (this.latest.get(p.id) !== v) { this.latest.set(p.id, v); changed = true; logInfo(`[program-update] newest ${p.displayName} release read: ${v}`) }
    }
    return changed
  }

  /** The install step for `input`, where its tab runs. */
  async run(input: unknown): Promise<ProgramUpdateResult> {
    const refused: ProgramUpdateResult = { ok: false, reason: UPDATE_FAILURE_WORDS.refused, line: UPDATE_FAILURE_WORDS.refused }
    if (!input || typeof input !== 'object' || Array.isArray(input)) return refused
    const o = input as Record<string, unknown>
    if (typeof o.sessionId !== 'string' || !SESSION_ID_RE.test(o.sessionId)) return refused
    if (typeof o.providerId !== 'string' || !tryGetProviderPackage(o.providerId as ProviderId)) return refused
    if (o.did !== undefined && (typeof o.did !== 'string' || !REMOTE_DID_RE.test(o.did))) return refused
    const sessionId = o.sessionId
    const providerId = o.providerId as ProviderId
    const did = o.did as string | undefined
    if (this.running.has(sessionId)) return refused
    this.running.add(sessionId)
    try {
      const version = this.latest.get(providerId) ?? null
      const through = (this.d.throughHelper ?? runsThroughRemoteHelper)(sessionId)
      if (through || did !== undefined) return await (this.d.runRemote ?? updateRemoteProgram)(sessionId, providerId, did, version)
      return await this.runHere(providerId, version)
    } finally {
      this.running.delete(sessionId)
    }
  }

  /** The step on this computer. */
  private async runHere(providerId: ProviderId, version: string | null): Promise<ProgramUpdateResult> {
    const p = tryGetProviderPackage(providerId)
    const u = p?.setup?.update
    // Claude Code installs its own update here: a restart applies it.
    if (!p || !u) return { ok: true, skipped: true }
    const svc = this.d.getService()
    if (!svc) return { ok: false, reason: UPDATE_FAILURE_WORDS.refused, line: UPDATE_FAILURE_WORDS.refused }
    if (!safeUpdateVersion(version)) return { ok: false, reason: UPDATE_FAILURE_WORDS.notVersion, line: UPDATE_FAILURE_WORDS.notVersion }
    const platform = this.d.platform === 'win32' ? 'win32' : this.d.platform === 'darwin' ? 'darwin' : 'linux'
    const argv = u.argv(platform, svc.installedCli(providerId), version)
    if (!Array.isArray(argv)) {
      const why = (argv as { refused: string }).refused
      return { ok: false, reason: why, line: why }
    }
    logInfo(`[program-update] install step of ${p.displayName} to ${version} on this computer`)
    const r = await (this.d.runLocal ?? runLocalUpdate)(argv, this.d.platform)
    if (!r.ok) { logWarn(`[program-update] the install step of ${p.displayName} failed (${r.reason}): ${r.line}`); return r }
    // A launch runs only the executable discovery proved: prove the new one.
    try {
      const again = await svc.checkAgain(providerId)
      if (again.ok && again.installation.version) return { ok: true, version: again.installation.version }
    } catch (err) {
      logWarn(`[program-update] the check after the install step did not run: ${(err as Error).message}`)
    }
    return { ok: true }
  }
}

export function registerProgramUpdateHandlers(getWindow: () => BrowserWindow | null, getService: () => AccountsService | null, platform: NodeJS.Platform = process.platform): ProgramUpdates {
  const trusted = appWindowSender(getWindow)
  const updates = new ProgramUpdates({ getWindow, getService, platform })
  const push = () => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(IPC.PROGRAM_UPDATE_CHANGED, updates.reading())
  }
  const readNow = () => { void updates.readLatest().then((changed) => { if (changed) push() }, () => { /* read again later */ }) }
  const first = setTimeout(readNow, LATEST_FIRST_MS)
  const every = setInterval(readNow, LATEST_EVERY_MS)
  ;(first as unknown as { unref?: () => void }).unref?.()
  ;(every as unknown as { unref?: () => void }).unref?.()
  ipcMain.handle(IPC.PROGRAM_UPDATE_READING, (event): ProgramUpdateReading | null => (trusted(event) ? updates.reading() : null))
  ipcMain.handle(IPC.PROGRAM_UPDATE_RUN, async (event, input: unknown): Promise<ProgramUpdateResult> => {
    if (!trusted(event)) { logWarn('[program-update] install step refused: not the app window'); return { ok: false, reason: UPDATE_FAILURE_WORDS.refused, line: UPDATE_FAILURE_WORDS.refused } }
    return updates.run(input)
  })
  return updates
}
