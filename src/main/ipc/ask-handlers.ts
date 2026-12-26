// The answer in place's two channels (2.1.3-beta.45, GUIDE45): ask:answer and
// ask:cancel, for the app's own window only. The run is
// ask-conductor/answer.ts; this gives it the app's own facts.
import { app, ipcMain, type BrowserWindow } from 'electron'
import * as os from 'node:os'
import { IPC } from '../../shared/ipc-channels'
import { askConductorProviderAmong } from '../../shared/ask-conductor-provider'
import { ASK_QUESTION_MAX } from '../../shared/ask-material'
import type { AskAnswer } from '../../shared/ask-answer'
import { createAskAnswers, type AskAnswerDeps, type AskAnswers } from '../ask-conductor/answer'
import { listProviderPackages, tryGetProviderPackage } from '../providers/core'
import { getAccountsService, providerOnNow } from '../provider-accounts'
import { readConfig } from '../config-manager'
import { appWindowSender } from './trusted-sender'

/** The system, as a run is told it. */
const SYSTEM_NAMES: Readonly<Record<string, string>> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }

/** What the app gives a run: Ask Conductor's own choice of assistant, the
 *  accounts service, the version and the system. */
export function appAskDeps(): AskAnswerDeps {
  const on = () => listProviderPackages().filter((p) => providerOnNow(p.id))
  return {
    assistant: () => askConductorProviderAmong(on().map((p) => p.id), readConfig('settings')),
    assistantsOn: () => on().map((p) => p.displayName),
    review: (id) => tryGetProviderPackage(id)?.review ?? null,
    accounts: () => getAccountsService(),
    version: app.getVersion(),
    system: SYSTEM_NAMES[process.platform] ?? process.platform,
    tmp: os.tmpdir(),
  }
}

let current: AskAnswers | null = null

/** A question still being answered is stopped, with everything its run started. */
export function stopAskAnswers(): void {
  current?.cancel()
}

export function registerAskHandlers(getWindow: () => BrowserWindow | null, answers: AskAnswers = createAskAnswers(appAskDeps())): void {
  current = answers
  const fromApp = appWindowSender(getWindow)
  const refused: AskAnswer = { ok: false, reason: 'no-answer' }
  ipcMain.handle(IPC.ASK_ANSWER, (event, args: unknown) => {
    if (!fromApp(event)) return refused
    const question = args && typeof args === 'object' ? (args as { question?: unknown }).question : undefined
    if (typeof question !== 'string' || question.length > ASK_QUESTION_MAX) return refused
    return answers.answer(question)
  })
  ipcMain.handle(IPC.ASK_CANCEL, (event) => {
    if (!fromApp(event)) return false
    answers.cancel()
    return true
  })
}
