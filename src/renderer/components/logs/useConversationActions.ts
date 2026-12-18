// What the Logs page does on the reader's press (LOGS40 PR 3): Resume (or Start from this), Export, Open project
// folder and Open in Tokenomics. Every one names the conversation by its id; main finds the files, the folder and the
// config from its index, so no path, folder or command crosses from here. Nothing starts without a press: the head's
// one read is the resume target WITHOUT its text (is the file there, which config, which machine), read after the
// first page and again when the conversation moved on; the press asks again, with the text, because the file may have
// gone since the head was read. What a press did is said in one word (Saved, Copied, Failed, Gone, ...), which goes
// quiet by itself.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useConfigStore, type TerminalConfig } from '../../stores/configStore'
import { useTokenomicsStore } from '../../stores/tokenomicsStore'
import { isConfigLaunchBlocked, launchBlockedReason, useLaunchConfig, useLaunchGateSettings, type LaunchGateSettings } from '../../hooks/useLaunchConfig'
import { harnessName } from '../sidebar/Badges'
import { PROVIDER_IDS } from '../../../shared/providers'
import { DEFAULT_PROVIDER_ID } from '../../../shared/providers/ids'
import type { ExportFormat, ExportRequest, ExportResult, ResumeTarget } from '../../../shared/logs-conversations'

/** How long a word of what a press did stays. */
export const FLASH_MS = 2500

/** One word of what a press did, and a way to say it: it goes quiet after FLASH_MS, and with the page. */
export function useFlash(): [string, (word: string) => void] {
  const [word, setWord] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const say = useCallback((next: string) => {
    if (timer.current) clearTimeout(timer.current)
    setWord(next)
    timer.current = next === '' ? null : setTimeout(() => { timer.current = null; setWord('') }, FLASH_MS)
  }, [])
  return [word, say]
}

/** The harnesses' names as the sidebar says them, for the lines of a reply in an export (main knows the ids, not these names). */
export function exportNames(): Record<string, string> {
  return Object.fromEntries(PROVIDER_IDS.map((id) => [id, harnessName(id)]))
}

/** What an export did, in a word; none for a dialog that was cancelled. */
function wordOfExport(res: ExportResult | null | undefined): string {
  if (res && 'written' in res) return 'Saved'
  if (res && 'copied' in res) return 'Copied'
  if (res && 'cancelled' in res) return ''
  return 'Failed'
}

/** An export asked of main, and what it did said in a word. */
export async function runExport(req: ExportRequest, say: (word: string) => void): Promise<void> {
  try {
    say(wordOfExport(await window.electronAPI.logs2.exportConversation(req)))
  } catch {
    say('Failed')
  }
}

/** Main's answer for a conversation's resume target; none when it could not be asked (the head is not an error for it). */
function askTarget(conversationId: number, text = false): Promise<ResumeTarget | null> {
  try {
    return Promise.resolve(window.electronAPI.logs2.resumeTarget(text ? { conversationId, text: true } : { conversationId })).then((t) => t ?? null, () => null)
  } catch {
    return Promise.resolve(null)
  }
}

/** The resume target as the head read it, tagged with the conversation it was read for. */
function useResumeTarget(conversationId: number, stamp: number, enabled: boolean): ResumeTarget | null {
  const [read, setRead] = useState<{ id: number; target: ResumeTarget | null } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    void askTarget(conversationId).then((target) => { if (live) setRead({ id: conversationId, target }) })
    return () => { live = false }
  }, [conversationId, stamp, enabled])
  return read && read.id === conversationId ? read.target : null
}

/** The config a conversation last ran on, when it is still one this computer can start it on: the same harness, a local one, not a bare shell. */
function configFor(configs: readonly TerminalConfig[], target: ResumeTarget): TerminalConfig | undefined {
  if (!target.configId) return undefined
  return configs.find((c) => c.id === target.configId && (c.provider ?? DEFAULT_PROVIDER_ID) === target.provider && c.sessionType === 'local' && !c.shellOnly)
}

/** Why Resume is off: its title ('' for no reason to give, while it is not read), or null when it is on. */
function resumeOff(target: ResumeTarget | null, config: TerminalConfig | undefined, gate?: LaunchGateSettings): string | null {
  if (!target) return ''
  if (target.machineId !== null) return 'Other machine'
  if (!config) return 'No config'
  return isConfigLaunchBlocked(config, gate) ? launchBlockedReason(config, gate) ?? '' : null
}

export interface ConversationActions {
  /** The button's words: Start from this when the newest file is gone. */
  resumeLabel: 'Resume' | 'Start from this'
  /** Why Resume is off (its title), or null when it can be pressed. */
  resumeOff: string | null
  resume: () => void
  exportAs: (format: ExportFormat) => void
  openFolder: () => void
  openInTokenomics: () => void
  /** What the last press did, in a word. */
  flash: string
}

export function useConversationActions(a: {
  conversationId: number
  /** Changes when the conversation moved on: the target is read again. */
  stamp: number
  /** False until the first page of its messages has landed: nothing is asked before. */
  enabled: boolean
  onNavigateToSessions?: () => void
  onOpenTokenomics?: () => void
}): ConversationActions {
  const { conversationId, onNavigateToSessions, onOpenTokenomics } = a
  const target = useResumeTarget(conversationId, a.stamp, a.enabled)
  const configs = useConfigStore((s) => s.configs)
  const gate = useLaunchGateSettings()
  const launch = useLaunchConfig()
  const [flash, say] = useFlash()
  const busy = useRef(false)

  const config = target ? configFor(configs, target) : undefined
  const off = resumeOff(target, config, gate)

  const resume = useCallback(() => {
    if (busy.current) return
    busy.current = true
    void (async () => {
      try {
        // asked again, with the text: the file may have gone since the head read, and the configs may have changed
        const fresh = await askTarget(conversationId, true)
        if (!fresh) { say('Failed'); return }
        const cfg = configFor(useConfigStore.getState().configs, fresh)
        const why = resumeOff(fresh, cfg)
        if (why !== null || !cfg) { if (why) say(why); return }
        // the newest file's id, never one the page made up; the file gone (or no folder to resume in): a new tab that opens with the words
        const opening = fresh.fileThere && fresh.uuid && fresh.cwd
          ? { resume: { uuid: fresh.uuid, cwd: fresh.cwd } }
          : fresh.startText ? { startFrom: fresh.startText } : undefined
        if (launch(cfg, opening)) onNavigateToSessions?.()
        else say('Already running')
      } finally {
        busy.current = false
      }
    })()
  }, [conversationId, launch, onNavigateToSessions, say])

  const exportAs = useCallback((format: ExportFormat) => { void runExport({ conversationId, format, names: exportNames() }, say) }, [conversationId, say])

  const openFolder = useCallback(() => {
    void (async () => {
      try {
        const res = await window.electronAPI.logs2.openProjectFolder({ conversationId })
        if (!res || 'missing' in res) say('Gone')
      } catch {
        say('Failed')
      }
    })()
  }, [conversationId, say])

  const openInTokenomics = useCallback(() => {
    void (async () => {
      const fresh = await askTarget(conversationId)
      if (!fresh?.uuid) { say('Gone'); return }
      await useTokenomicsStore.getState().selectSession(fresh.uuid)
      onOpenTokenomics?.()
    })()
  }, [conversationId, onOpenTokenomics, say])

  const startsNew = target !== null && target.machineId === null && !target.fileThere
  return { resumeLabel: startsNew ? 'Start from this' : 'Resume', resumeOff: off, resume, exportAs, openFolder, openInTokenomics, flash }
}
