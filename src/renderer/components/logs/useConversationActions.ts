// What the Logs page does on the reader's press (LOGS40 PR 3): Resume (or Start from this), Export, Open project
// folder and Open in Tokenomics. Every one names the conversation by its id; main finds the files, the folder and the
// config from its index, so no path, folder or command crosses from here. Nothing starts without a press: the head's
// one read is the resume target WITHOUT its text (is the file there, which config, which machine), read after the
// first page and again when the conversation moved on; the press asks again, with the text, because the file may have
// gone since the head was read. What a press did is said in one word (Saved, Copied, Failed, Gone, ...): a word that
// says a press did not do what it said stays until the next press, the others go quiet by themselves.
//
// What cannot work is said BEFORE the press, not after: Resume is off, with its reason beside it, for a conversation
// of another machine, a config that is gone or switched off, a conversation that is live, a config that runs one at
// a time and is running, a file that is gone where the harness's launch does not carry the words (a new tab would open
// empty), and a file with no folder to resume in.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useConfigStore, type TerminalConfig } from '../../stores/configStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useTokenomicsStore } from '../../stores/tokenomicsStore'
import {
  isConfigLaunchBlocked, isMultiSpawnLaunchBlocked, launchBlockedReason, launchBlockedTag, liveSessionCount, useLaunchConfig, useLaunchGateSettings,
  type LaunchGateSettings, type LaunchOpening,
} from '../../hooks/useLaunchConfig'
import { harnessName } from '../sidebar/Badges'
import { tryGetRendererProvider } from '../../providers/core'
import { numOf } from './list-words'
import { PROVIDER_IDS } from '../../../shared/providers'
import { DEFAULT_PROVIDER_ID } from '../../../shared/providers/ids'
import type { ExportFormat, ExportRequest, ExportResult, ResumeTarget } from '../../../shared/logs-conversations'

/** How long a word of what a press did stays, when it is one that goes by itself. */
export const FLASH_MS = 2500

/** The words that say a press did not do what it said: red, and kept until the next press. */
const BAD_WORDS: ReadonlySet<string> = new Set([
  'Failed', 'Gone', 'Already running', 'Other machine', 'No config', 'File gone', 'No folder', 'Nothing to export',
])

/** Whether a word says a press did not do what it said (it is drawn in the danger colour). */
export const isBadWord = (word: string): boolean => BAD_WORDS.has(word)

/** The word on screen, whether it is a bad one, and whether it is kept (it has a button to put it away). */
export interface FlashState { word: string; bad: boolean; kept: boolean }
const NO_FLASH: FlashState = { word: '', bad: false, kept: false }

/** How a word is said: `keep` a count the reader is to read, `bad` a press that did not do what it said (kept too). */
export interface SayHow { keep?: boolean; bad?: boolean }

/**
 * One word of what a press did, and a way to say it. A word that goes by itself is quiet after FLASH_MS and when the
 * page is hidden (it would be stale on return); a bad word, or one said with `keep`, stays until the next press or
 * until it is dismissed.
 */
export function useFlash(): [FlashState, (word: string, how?: SayHow) => void, () => void] {
  const [flash, setFlash] = useState<FlashState>(NO_FLASH)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const kept = useRef(false)
  useEffect(() => () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (!kept.current) setFlash(NO_FLASH)
  }, [])
  const say = useCallback((word: string, how?: SayHow) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (word === '') { kept.current = false; setFlash(NO_FLASH); return }
    const bad = how?.bad ?? isBadWord(word)
    const keep = bad || how?.keep === true
    kept.current = keep
    setFlash({ word, bad, kept: keep })
    if (!keep) timer.current = setTimeout(() => { timer.current = null; setFlash(NO_FLASH) }, FLASH_MS)
  }, [])
  const dismiss = useCallback(() => say(''), [say])
  return [flash, say, dismiss]
}

/** The harnesses' names as the sidebar says them, for the lines of a reply in an export (main knows the ids, not these names). */
export function exportNames(): Record<string, string> {
  return Object.fromEntries(PROVIDER_IDS.map((id) => [id, harnessName(id)]))
}

/** What an export did, in a word (and how to say it); none for a dialog that was cancelled. */
function wordOfExport(res: ExportResult | null | undefined, all: boolean): { word: string } & SayHow {
  if (!res) return { word: 'Failed' }
  if ('written' in res) {
    if (!all) return { word: 'Saved' }
    if (res.written === 0 && !res.failed) return { word: 'Nothing to export' }
    const saved = `${numOf(res.written)} saved`
    return res.failed ? { word: `${saved}, ${numOf(res.failed)} failed`, keep: true, bad: true } : { word: saved, keep: true }
  }
  if ('copied' in res) return { word: 'Copied' }
  // Another run is going on in main (this page was opened again meanwhile): the word is not kept, since nothing here would ever clear it.
  if ('busy' in res) return { word: 'Exporting' }
  if ('cancelled' in res) return { word: '' }
  return { word: 'Gone' }
}

/** An export asked of main, and what it did said in a word. An Export all says it is under way at once, and the count when it ends. Answers main's answer, null where it failed. */
export async function runExport(req: ExportRequest, say: (word: string, how?: SayHow) => void): Promise<ExportResult | null> {
  const all = 'all' in req
  if (all) say('Exporting', { keep: true, bad: false })
  try {
    const res = (await window.electronAPI.logs2.exportConversation(req)) ?? null
    const w = wordOfExport(res, all)
    say(w.word, w)
    return res
  } catch {
    say('Failed')
    return null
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

/** What the head has of the resume target: not read yet, read and failed, or read. */
type TargetRead = { kind: 'unread' } | { kind: 'failed' } | { kind: 'read'; target: ResumeTarget }
const UNREAD: TargetRead = { kind: 'unread' }
const FAILED: TargetRead = { kind: 'failed' }

/** The resume target as the head read it, tagged with the conversation it was read for. */
function useResumeTarget(conversationId: number, stamp: number, enabled: boolean): TargetRead {
  const [read, setRead] = useState<{ id: number; target: ResumeTarget | null } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    void askTarget(conversationId).then((target) => { if (live) setRead({ id: conversationId, target }) })
    return () => { live = false }
  }, [conversationId, stamp, enabled])
  if (!read || read.id !== conversationId) return UNREAD
  return read.target ? { kind: 'read', target: read.target } : FAILED
}

/** The config a conversation last ran on, when it is still one this computer can start it on: the same harness, a local one, not a bare shell. */
function configFor(configs: readonly TerminalConfig[], target: ResumeTarget): TerminalConfig | undefined {
  if (!target.configId) return undefined
  return configs.find((c) => c.id === target.configId && (c.provider ?? DEFAULT_PROVIDER_ID) === target.provider && c.sessionType === 'local' && !c.shellOnly)
}

/**
 * The state of the Resume button. `off`: null when it can be pressed, '' while the target is not read (a real disabled
 * button: there is nothing to say), else the reason, which is its title. `why`: the word shown beside the button.
 */
export interface ResumeState { label: 'Resume' | 'Start from this'; off: string | null; why: string }

export function resumeState(read: TargetRead, a: { config?: TerminalConfig; gate?: LaunchGateSettings; live: boolean; running: number }): ResumeState {
  if (read.kind === 'unread') return { label: 'Resume', off: '', why: '' }
  // a read that failed leaves the button on: the press asks again, and says Failed if it still cannot
  if (read.kind === 'failed') return { label: 'Resume', off: null, why: '' }
  const t = read.target
  const label = t.machineId === null && !t.fileThere && t.canStartFrom === true ? 'Start from this' : 'Resume'
  const refuse = (title: string, why = title): ResumeState => ({ label, off: title, why })
  if (t.machineId !== null) return refuse('Other machine')
  if (!a.config) return refuse('No config')
  if (isConfigLaunchBlocked(a.config, a.gate)) return refuse(launchBlockedReason(a.config, a.gate) ?? '', launchBlockedTag(a.config, a.gate))
  if (a.live) return refuse('Live')
  if (isMultiSpawnLaunchBlocked(a.config, a.running)) return refuse('Already running')
  if (t.fileThere) return t.uuid && t.cwd ? { label, off: null, why: '' } : refuse('No folder')
  if (t.canStartFrom !== true) return refuse('File gone')
  return { label, off: null, why: '' }
}

export interface ConversationActions {
  /** The button's words: Start from this when the newest file is gone and the harness carries the words. */
  resumeLabel: 'Resume' | 'Start from this'
  /** Why Resume is off (its title; '' while not read), or null when it can be pressed. */
  resumeOff: string | null
  /** The word beside the button while it is off for a reason. */
  resumeWhy: string
  /** Why Open project folder is off (another machine, no folder), or null. */
  folderOff: string | null
  /** Why Open in Tokenomics is off (Tokenomics has no record of it), or null. */
  tokenomicsOff: string | null
  resume: () => void
  exportAs: (format: ExportFormat) => void
  openFolder: () => void
  openInTokenomics: () => void
  /** What the last press did, in a word. */
  flash: FlashState
  say: (word: string, how?: SayHow) => void
  dismissFlash: () => void
}

export function useConversationActions(a: {
  conversationId: number
  /** Changes when the conversation moved on: the target is read again. */
  stamp: number
  /** False until the first page of its messages has landed: nothing is asked before. */
  enabled: boolean
  /** The conversation is being written now: a second tab on it would open a blank one. */
  live: boolean
  /** Tokenomics has a record of the conversation's files (the head read a cost or a model for them). */
  inTokenomics: boolean
  onNavigateToSessions?: () => void
  onOpenTokenomics?: () => void
}): ConversationActions {
  const { conversationId, onNavigateToSessions, onOpenTokenomics } = a
  const read = useResumeTarget(conversationId, a.stamp, a.enabled)
  const configs = useConfigStore((s) => s.configs)
  const gate = useLaunchGateSettings()
  const launch = useLaunchConfig()
  const [flash, say, dismissFlash] = useFlash()
  const busy = useRef(false)

  const target = read.kind === 'read' ? read.target : null
  const config = target ? configFor(configs, target) : undefined
  // subscribed: the button turns on again the moment the config's tab closes
  const running = useSessionStore((s) => (config ? liveSessionCount(s.sessions, config.id) : 0))
  const state = resumeState(read, { config, gate, live: a.live, running })
  const off = state.off

  const resume = useCallback(() => {
    if (busy.current || off !== null) return
    busy.current = true
    void (async () => {
      try {
        // asked again, with the text: the file may have gone since the head read, and the configs may have changed
        const fresh = await askTarget(conversationId, true)
        if (!fresh) { say('Failed'); return }
        const cfg = configFor(useConfigStore.getState().configs, fresh)
        // what the press can know of is the target's own (live and running are the head's, and the launch below is the backstop for a race)
        const now = resumeState({ kind: 'read', target: fresh }, { config: cfg, live: false, running: 0 })
        if (now.off !== null || !cfg) { if (now.why) say(now.why); return }
        // the newest file's id, never one the page made up; the file gone: a new tab that opens with the words. With neither, no tab: an unrelated new conversation under the word Resume is worse than none
        let opening: LaunchOpening
        if (fresh.fileThere) {
          if (!fresh.uuid || !fresh.cwd) { say('Gone'); return }
          opening = { resume: { uuid: fresh.uuid, cwd: fresh.cwd } }
          // #852: a pick as the resume list's is: a yes only where this start takes the resume words (asked of the
          // harness's own rule, as for a pick) and the conversation may have had full access.
          if (fresh.fullAccess !== undefined) {
            const rights = cfg.provider && tryGetRendererProvider(cfg.provider)?.conversationRights?.(cfg, true)
            opening = { ...opening, fullAccessGiven: fresh.fullAccess && !!rights && Object.keys(rights.request).length > 0 }
          }
        } else {
          if (!fresh.startText) { say('Gone'); return }
          opening = { startFrom: fresh.startText }
        }
        if (launch(cfg, opening)) onNavigateToSessions?.()
        else say('Already running')
      } finally {
        busy.current = false
      }
    })()
  }, [conversationId, launch, off, onNavigateToSessions, say])

  const exportAs = useCallback((format: ExportFormat) => { void runExport({ conversationId, format, names: exportNames() }, say) }, [conversationId, say])

  const openFolder = useCallback(() => {
    void (async () => {
      try {
        const res = await window.electronAPI.logs2.openProjectFolder({ conversationId })
        if (res && 'opened' in res) return
        say(res && 'otherMachine' in res ? 'Other machine' : 'Gone')
      } catch {
        say('Failed')
      }
    })()
  }, [conversationId, say])

  const openInTokenomics = useCallback(() => {
    void (async () => {
      const fresh = await askTarget(conversationId)
      if (!fresh?.uuid) { say('Gone'); return }
      // the page opens fresh when it is shown, and lets go of whatever is picked: it is asked to open on this session instead
      useTokenomicsStore.getState().openSessionWhenPageOpens(fresh.uuid)
      onOpenTokenomics?.()
    })()
  }, [conversationId, onOpenTokenomics, say])

  const folderOff = target === null ? null : target.machineId !== null ? 'Other machine' : target.cwd === null ? 'No folder' : null
  return {
    resumeLabel: state.label, resumeOff: off, resumeWhy: state.why, folderOff, tokenomicsOff: a.inTokenomics ? null : 'No data',
    resume, exportAs, openFolder, openInTokenomics, flash, say, dismissFlash,
  }
}
