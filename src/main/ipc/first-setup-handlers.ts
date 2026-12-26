// The channels of the one short setup (2.1.3-beta.45): the installer's line, the first sign-in on this computer, the
// data folder and the two reads of its pages. What each does lives behind it (assistant-run.ts, the accounts service,
// first-setup-folder.ts).
//
// The boundary rules:
// - Only the app's own window, and only its main frame, is served (trusted-sender.ts).
// - Every payload is validated with a strict schema before anything is done. A refusal is thrown and echoes nothing.
// - Lines of an installer or of a sign-in go only to the window that asked for it.
// - A window that goes away (destroyed, or its process gone) stops the installer run and gives up the sign-in it asked for.
import { release } from 'os'
import { dialog, ipcMain } from 'electron'
import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { isProviderId } from '../../shared/providers'
import type { ProviderId } from '../../shared/providers'
import type { AccountsService } from '../providers/core'
import { REAL_PORTS, startAssistantRun, stopAssistantRun, type AssistantRunPorts } from '../assistant-run'
import { chooseSetupFolder, computerName, firstSetupFolder, folderThere, recordFoldersInUse } from '../first-setup-folder'
import { logError } from '../debug-logger'
import { askScreenPermission, openScreenSettings, realScreenDeps, screenPermission } from '../mac-permission'
import { appWindowSender } from './trusted-sender'

const providerId = z.string().max(40).refine((v): v is ProviderId => isProviderId(v)).transform((v) => v as ProviderId)

export const FIRST_SETUP_SCHEMAS = {
  none: z.undefined(),
  run: z.object({ providerId, recipeId: z.string().min(1).max(80), method: z.enum(['package-manager', 'installer', 'script']) }).strict(),
  provider: z.object({ providerId }).strict(),
  dir: z.object({ dir: z.string().max(1024) }).strict(),
} as const

/** How long after the answer the app is asked to start again, so that the window has the answer first. */
const RESTART_AFTER_MS = 250

export interface FirstSetupHandlerDeps {
  getWindow(): BrowserWindow | null
  getService(): AccountsService | null
  /** Ends the app and starts it again. */
  restart(): void
}

export function registerFirstSetupHandlers(deps: FirstSetupHandlerDeps): void {
  const trusted = appWindowSender(deps.getWindow)

  const watched = new Set<number>()
  const watch = (wc: WebContents): void => {
    if (watched.has(wc.id)) return
    const id = wc.id
    watched.add(id)
    const gone = (): void => {
      stopAssistantRun()
      deps.getService()?.releaseRenderer(id)
    }
    wc.once('destroyed', () => { watched.delete(id); gone() })
    wc.on('render-process-gone', gone)
  }

  const send = (wc: WebContents, channel: string, data: unknown): void => {
    try {
      if (!wc.isDestroyed()) wc.send(channel, data)
    } catch (err) {
      logError(`[first-setup] ${channel} was not sent:`, err instanceof Error ? err.message : String(err))
    }
  }

  /** One request and answer: trusted sender, strict schema, then what it does. */
  function handle<S extends z.ZodTypeAny>(channel: string, schema: S, fn: (input: z.infer<S>, e: IpcMainInvokeEvent) => unknown): void {
    ipcMain.handle(channel, async (e, payload: unknown) => {
      const parsed = trusted(e) ? schema.safeParse(payload) : null
      if (!parsed?.success) throw new Error('refused')
      try {
        return await fn(parsed.data, e)
      } catch (err) {
        // The error only, and only to the log: it can name a folder.
        logError(`[first-setup] ${channel} failed:`, err instanceof Error ? err.message : String(err))
        throw new Error('failed')
      }
    })
  }

  const S = FIRST_SETUP_SCHEMAS
  /** An update runs only where the accounts service lists it for the install it found. */
  const ports: AssistantRunPorts = { ...REAL_PORTS, offeredUpdates: (id) => deps.getService()?.installRecipes(id) ?? [] }
  const noService = { ok: false, code: 'registry-unavailable', message: 'The account list is not available right now.' } as const

  handle(IPC.FIRST_SETUP_RUN, S.run, (request, e) => {
    const sender = e.sender
    watch(sender)
    const about = { providerId: request.providerId }
    return startAssistantRun(request, {
      line: (line) => send(sender, IPC.FIRST_SETUP_RUN_LINE, { ...about, line }),
      ended: (outcome) => send(sender, IPC.FIRST_SETUP_RUN_ENDED, { ...about, outcome }),
    }, ports)
  })
  handle(IPC.FIRST_SETUP_STOP_RUN, S.none, () => { stopAssistantRun() })

  handle(IPC.FIRST_SETUP_SIGN_IN, S.provider, (input, e) => {
    const service = deps.getService()
    if (!service) return noService
    const sender = e.sender
    watch(sender)
    return service.firstSignIn(input, sender.id, (line) => send(sender, IPC.FIRST_SETUP_SIGN_IN_LINE, { providerId: input.providerId, line }))
  })
  handle(IPC.FIRST_SETUP_CANCEL_SIGN_IN, S.provider, (input, e) => deps.getService()?.cancelFirstSignIn(input, e.sender.id) ?? noService)

  handle(IPC.FIRST_SETUP_FOLDER, S.none, () => firstSetupFolder())
  handle(IPC.FIRST_SETUP_PICK_FOLDER, S.none, async () => {
    const win = deps.getWindow()
    if (!win) return null
    const picked = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
    return picked.canceled ? null : picked.filePaths[0] ?? null
  })
  handle(IPC.FIRST_SETUP_USE_FOLDER, S.dir, async ({ dir }) => {
    const answer = await chooseSetupFolder(dir)
    if (answer.ok && answer.restart) setTimeout(() => deps.restart(), RESTART_AFTER_MS)
    return answer
  })
  handle(IPC.FIRST_SETUP_COMPUTER_NAME, S.none, () => computerName())
  /** Darwin 22 is macOS 13. */
  const older = (): boolean => process.platform === 'darwin' && Number(release().split('.')[0]) < 23
  handle(IPC.FIRST_SETUP_SCREEN, S.none, async () => ({ state: await screenPermission(realScreenDeps()), older: older() }))
  handle(IPC.FIRST_SETUP_ASK_SCREEN, S.none, async () => ({ state: await askScreenPermission(realScreenDeps()), older: older() }))
  handle(IPC.FIRST_SETUP_SCREEN_SETTINGS, S.none, () => openScreenSettings(realScreenDeps()))
  handle(IPC.FIRST_SETUP_REOPEN, S.none, () => { setTimeout(() => deps.restart(), RESTART_AFTER_MS) })
  handle(IPC.FIRST_SETUP_FOLDER_THERE, S.dir, ({ dir }) => folderThere(dir))
  handle(IPC.FIRST_SETUP_FINISHED, S.none, () => recordFoldersInUse())
}
