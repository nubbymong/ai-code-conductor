import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useCommandStore, type CustomCommand } from '../../stores/commandStore'
import { useCommandBarStore, CORE_TOOL_IDS, type CoreToolId } from '../../stores/commandBarStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useConfigStore } from '../../stores/configStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useMagicButtonStore } from '../../stores/magicButtonStore'
import { sessionCapabilities, type SessionCapabilities } from '../../lib/session-capabilities'
import { storedPlaceWord } from '../../lib/command-place'
import { SHOWS_IN_WORDS } from '../../lib/shows-in-words'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { tabMachine, type WhereTab } from '../../utils/tabWhere'
import type { HostMachineRef } from '../../utils/hostAccounts'
import { stripSpoofableText } from '../../../shared/safe-text'
import { cardConnOf } from '../sidebar/cardState'
import { effectiveKind } from '../command-bar/layout'
import { CommandChip } from '../command-bar/chips'
import { ConfirmCard } from '../command-bar/menus'
import { commandSecretKeys } from '../../../shared/command-secret'
import { writeButtonSecrets } from '../../lib/command-secret-save'
import { configListOf } from '../../../shared/command-shows-in'
import { savedSnapEngine, SNAP_ENGINE_DEFAULT_WINDOWS } from '../../../shared/snap-engine'
import { picturesStateText, type PicturesSummaryAnswer } from '../../../shared/pictures'
import { Toggle } from '../SettingsPage'
import CommandDialog from '../CommandDialog'

/**
 * Settings → Custom Commands (ADR-018 D11), kept deliberately SMALL -- owner:
 * "useful, not Nth-degree optionality". Four cards and nothing else:
 *   1. Command bar  -- one row / two rows then fold; show the command bar
 *   2. Core tools   -- where hidden tools come back (Logs notes the privacy toggle)
 *   3. Snap         -- the pictures an earlier build kept, while there are
 *                      some: their count and size, and Clear (2.1.3-beta.32,
 *                      planning #554: auto-delete went, the app keeps none
 *                      now); on Windows, which Snap takes the picture (New /
 *                      Previous). The card is not drawn when it has neither.
 *                      (Its button colour went in 2.1.3-beta.22: the Snap
 *                      button had long stopped being drawn in it.)
 *   4. Commands     -- a plain searchable list: Edit / Delete, "Needs review" filter;
 *                      and what prompt buttons do: send, or type only (#333)
 * Explicitly NOT here: density, default-icon style, applies-to chips, bulk
 * operations, a sections panel, a secrets list, import/export.
 */

const TOOL_LABEL: Record<CoreToolId, string> = { snap: 'Snap', canvas: 'Canvas', logs: 'Logs', browser: 'Browser', artifacts: 'Artifacts', partner: 'Partner', notes: 'Notes' }
const TOOL_NOTE: Partial<Record<CoreToolId, string>> = {
  snap: 'not in terminal-only sessions',
  logs: 'also needs General → Index conversation logs',
  artifacts: 'local sessions with an account only',
}

function Card({ title, sub, children, testId }: { title: string; sub?: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="settings-card overflow-hidden" data-testid={testId}>
      <div className="px-4 py-2.5 border-b settings-divider">
        <h3 className="text-xs font-semibold text-subtext0 uppercase tracking-wider">{title}</h3>
        {sub && <p className="text-[11px] text-overlay0 mt-0.5">{sub}</p>}
      </div>
      <div className="p-4">{children}</div>
    </div>
  )
}

const GENERIC_CAPS = sessionCapabilities({ provider: 'claude', sessionType: 'local' } as never)

export function CustomCommandsTab() {
  // ---- 1. command bar ---------------------------------------------------------
  const barState = useCommandBarStore((s) => s.state)
  const setOverflow = useCommandBarStore((s) => s.setOverflow)
  const setBarCollapsed = useCommandBarStore((s) => s.setBarCollapsed)
  const showCoreTool = useCommandBarStore((s) => s.showCoreTool)
  const overflow = barState.overflow
  const hidden = barState.hiddenCoreTools
  const loggingEnabled = useSettingsStore((s) => s.settings.loggingEnabled)
  // #333: what a prompt button does, in every session (main reads it at each press).
  const promptButtons = useSettingsStore((s) => s.settings.commandPromptButtons) === 'type' ? 'type' : 'send'
  const updateSettings = useSettingsStore((s) => s.updateSettings)

  // ---- 2. core tools ------------------------------------------------------------
  const sessions = useSessionStore((s) => s.sessions)
  /** The tab whose toast says a failed secret write (none: the console only). */
  const activeSessionId = useSessionStore((s) => s.activeSessionId)
  const sessionLabel = (id: string) => sessions.find((s) => s.id === id)?.label ?? 'a closed session'

  // ---- 3. snap --------------------------------------------------------------------
  const snap = useMagicButtonStore((s) => s.settings)
  const updateSnap = useMagicButtonStore((s) => s.updateSettings)
  // Snap on Windows: the saved choice, or the default when none is saved
  // (src/shared/snap-engine.ts). macOS and Linux have the previous Snap only.
  const isWindows = (window as unknown as { electronPlatform?: string }).electronPlatform === 'win32'
  const snapEngine = savedSnapEngine(snap.snapEngineWindows) ?? SNAP_ENGINE_DEFAULT_WINDOWS
  // 2.1.3-beta.32 (plan D17, D18; planning #554): the pictures an earlier
  // build kept in the shared screenshots folder. One line while there are
  // some: their count and size, and Clear. Nothing goes without the press.
  // The card is always drawn: the Snap button's menu opens this page from
  // "Screenshot settings…" on every system, and macOS and Linux have no other
  // Snap setting, so with nothing to clear their card says so in a state, not
  // a sentence.
  const [pictures, setPictures] = useState<PicturesSummaryAnswer | null>(null)
  const [clearing, setClearing] = useState(false)
  const readPictures = useCallback(async () => {
    try { setPictures(await window.electronAPI.pictures.summary()) } catch { setPictures(null) }
  }, [])
  useEffect(() => { void readPictures() }, [readPictures])
  const clearPictures = async () => {
    setClearing(true)
    try { await window.electronAPI.pictures.clear() } catch { /* the line reads the folder again below */ }
    await readPictures()
    setClearing(false)
  }
  const picturesText = picturesStateText(pictures)
  // The states: "Not readable" on every system (a folder that cannot be read
  // is worth saying anywhere); "No pictures" off Windows only, since the
  // Windows card holds the engine choice besides.
  const noPicturesText = pictures === null ? null : !pictures.ok ? 'Not readable' : (!isWindows && picturesText === null ? 'No pictures' : null)

  // ---- 4. commands ------------------------------------------------------------------
  const { commands, sections, removeCommand, updateCommand } = useCommandStore()
  const configs = useConfigStore((s) => s.configs)
  const [query, setQuery] = useState('')
  const [onlyReview, setOnlyReview] = useState(false)
  const [editing, setEditing] = useState<CustomCommand | null>(null)
  const [deleting, setDeleting] = useState<CustomCommand | null>(null)

  const configById = useMemo(() => new Map(configs.map((c) => [c.id, c])), [configs])
  /** The saved configs, in their order, for the dialog's Selected configs. */
  const configRefs = useMemo(() => configs.map((c) => ({ id: c.id, label: c.label })), [configs])
  const machines = useHostAccountsStore((s) => s.machines)
  /** The configs a Selected configs button lists (2.1.3-beta.38), else null. */
  const listOf = (cmd: CustomCommand) => (cmd.scope === 'config' ? configListOf(cmd) : null)
  /** A button's one config: none for All configs, and none for Selected
   *  configs, whose configs can be on different machines. */
  const configOf = (cmd: CustomCommand) => (cmd.scope === 'config' && cmd.configId && !listOf(cmd) ? configById.get(cmd.configId) : undefined)
  /** What a button's config can do, its machine named as the sidebar names
   *  it (Command buttons v1); an All configs or Selected configs button's,
   *  none in particular. */
  const capsFor = (cmd: CustomCommand): SessionCapabilities => {
    const cfg = configOf(cmd)
    if (!cfg) return GENERIC_CAPS
    const machine = cfg.sessionType === 'ssh' && cfg.sshConfig
      ? stripSpoofableText(tabMachine(cfg as unknown as WhereTab, (machines ?? []) as readonly HostMachineRef[]), 120)
      : undefined
    return sessionCapabilities({ provider: cfg.provider, sessionType: cfg.sessionType, shellOnly: cfg.shellOnly, configId: cfg.id, sshConfig: cfg.sshConfig } as never, machine)
  }
  const q = query.trim().toLowerCase()
  const rows = commands.filter((c) => (!onlyReview || !!c.needsReview?.length) && (!q || c.label.toLowerCase().includes(q) || (c.prompt || '').toLowerCase().includes(q)))
  const reviewCount = commands.filter((c) => c.needsReview?.length).length

  /** Every key the button holds goes with it: its own, held or not, and each
   *  named secret's (shared/command-secret commandSecretKeys). */
  const deleteCommand = (cmd: CustomCommand) => {
    for (const key of commandSecretKeys(cmd, { withOwn: true })) void window.electronAPI.credentials.delete(key)
    removeCommand(cmd.id)
    setDeleting(null)
  }
  /** What the Delete card says of a button's secrets: none, its one, or its N. */
  const secretsGo = (cmd: CustomCommand): string => {
    const n = commandSecretKeys(cmd).length
    return n === 0 ? '' : n === 1 ? ' Its secret is removed from the keychain.' : ` Its ${n} secrets are removed from the keychain.`
  }

  return (
    <div className="space-y-4" data-testid="custom-commands-tab">
      <Card title="Command bar" sub="How the row behaves. Two rows take about two terminal lines." testId="settings-command-bar">
        <div className="space-y-2" role="radiogroup" aria-label="Overflow">
          {([['fold', 'One row — buttons that don\'t fit fold into "N more"'], ['wrap2', 'Two rows, then fold']] as const).map(([value, label]) => (
            <label key={value} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-surface0/30 transition-colors cursor-pointer">
              <input type="radio" name="command-bar-overflow" checked={overflow === value} onChange={() => setOverflow(value)} className="accent-blue" data-testid={`settings-overflow-${value}`} />
              <span className="text-sm text-text leading-tight">{label}</span>
            </label>
          ))}
        </div>
        <div className="flex items-center gap-3 px-3 py-2 mt-1 rounded-lg hover:bg-surface0/30 transition-colors">
          <Toggle on={!barState.barCollapsed} onClick={() => setBarCollapsed(!barState.barCollapsed)} label="Show the command bar" />
          <div className="min-w-0">
            <div className="text-sm text-text leading-tight">Show the command bar</div>
            <div className="text-[11px] text-overlay0 leading-tight">Off hides the whole row under every session; the bar's right-click menu has the same switch.</div>
          </div>
        </div>
      </Card>

      <Card title="Core tools" sub="Hidden tools come back here. A tool that cannot work in a kind of session is greyed there, not hidden." testId="settings-core-tools">
        <div className="space-y-0.5">
          {CORE_TOOL_IDS.map((tool) => {
            const everywhere = hidden.everywhere.includes(tool)
            const inSessions = Object.entries(hidden.bySession).filter(([, tools]) => tools.includes(tool)).map(([id]) => id)
            const note = tool === 'logs' && !loggingEnabled ? 'off — General → Index conversation logs is off' : TOOL_NOTE[tool]
            return (
              <div key={tool} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-surface0/30 transition-colors" data-testid={`settings-core-${tool}`}>
                <span className="text-sm text-text w-20 shrink-0">{TOOL_LABEL[tool]}</span>
                <span className="text-[11px] text-overlay0 flex-1 min-w-0 truncate" data-testid={`settings-core-${tool}-status`}>
                  {everywhere ? 'Hidden everywhere' : inSessions.length ? `Hidden in ${inSessions.length} session${inSessions.length === 1 ? '' : 's'} (${inSessions.map(sessionLabel).join(', ')})` : 'Shown'}
                  {note ? ` · ${note}` : ''}
                </span>
                {(everywhere || inSessions.length > 0) && (
                  <button type="button" onClick={() => showCoreTool(tool, 'everywhere')} className="text-[11px] text-blue hover:text-blue/80 shrink-0" data-testid={`settings-core-${tool}-show`}>
                    Show everywhere
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </Card>

      <Card title="Snap" testId="settings-snap">
        <div className="space-y-3">
          {picturesText !== null && (
            <div className="flex items-center gap-3" data-testid="settings-snap-pictures">
              <span className="text-sm text-text tabular-nums" data-testid="settings-snap-pictures-state">{picturesText}</span>
              <button
                type="button"
                onClick={() => { void clearPictures() }}
                disabled={clearing}
                className="text-[11px] text-blue hover:text-blue/80 disabled:opacity-40 shrink-0"
                data-testid="settings-snap-pictures-clear"
              >
                Clear
              </button>
            </div>
          )}
          {noPicturesText !== null && (
            <div className="text-sm text-text" data-testid="settings-snap-pictures-none">{noPicturesText}</div>
          )}
          {isWindows && (
            <div data-testid="settings-snap-engine">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1" role="radiogroup" aria-label="Snap on Windows">
                <span className="text-sm text-text">Snap on Windows:</span>
                {([['new', 'New'], ['previous', 'Previous']] as const).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2 cursor-pointer select-none">
                    <input type="radio" name="snap-engine-windows" checked={snapEngine === value} onChange={() => updateSnap({ snapEngineWindows: value })} className="accent-blue" data-testid={`settings-snap-engine-${value}`} />
                    <span className="text-sm text-text leading-tight">{label}</span>
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-overlay0 leading-tight mt-1">New: a rectangle or the whole screen, with no drawing tools. Previous: the earlier Snap. If the new one cannot take a picture, the previous one opens instead.</p>
            </div>
          )}
        </div>
      </Card>

      <Card title="Commands" sub="Every button across every config. Right-click on the bar edits one; this is where you find many." testId="settings-commands">
        <div className="mb-3" data-testid="settings-prompt-buttons">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1" role="radiogroup" aria-label="Prompt buttons">
            <span className="text-sm text-text">Prompt buttons:</span>
            {([['send', 'Send the prompt'], ['type', 'Type it only']] as const).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2 cursor-pointer select-none">
                <input type="radio" name="command-prompt-buttons" checked={promptButtons === value} onChange={() => { void updateSettings({ commandPromptButtons: value }) }} className="accent-blue" data-testid={`settings-prompt-buttons-${value}`} />
                <span className="text-sm text-text leading-tight">{label}</span>
              </label>
            ))}
          </div>
          <p className="text-[11px] text-overlay0 leading-tight mt-1">Applies to every session, on this computer and over SSH. Shell line buttons always run.</p>
        </div>
        <div className="flex items-center gap-3 mb-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a command…"
            className="flex-1 max-w-[320px] h-7 px-2.5 bg-surface0 text-text text-sm rounded border border-surface1 outline-none focus:border-blue"
            data-testid="settings-commands-search"
          />
          <label className="flex items-center gap-2 text-[11px] text-overlay1 cursor-pointer select-none">
            <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} className="accent-blue" data-testid="settings-commands-review-filter" />
            Needs review{reviewCount ? ` (${reviewCount})` : ''}
          </label>
        </div>
        {rows.length === 0 ? (
          <div className="text-[11px] text-overlay0 px-1" data-testid="settings-commands-empty">{commands.length === 0 ? 'No command buttons yet — add one from the bar\'s Add button.' : 'Nothing matches.'}</div>
        ) : (
          <div className="space-y-0.5">
            {rows.map((cmd) => {
              const caps = capsFor(cmd)
              const kind = effectiveKind(cmd, caps)
              // Question 7: the chip, then its kind and place in words, then
              // where it shows; no sentence.
              const kindWord = kind === 'page' ? 'Page' : kind === 'shell' ? 'Command' : 'Prompt'
              // A Selected configs button's place reads as an All configs
              // button's: it follows the tab it is pressed on.
              const list = listOf(cmd)
              const placeWord = storedPlaceWord(list ? { ...cmd, scope: 'global' } : cmd, kind, caps)
              const showsIn = cmd.scope === 'global' ? SHOWS_IN_WORDS.global : list ? `${list.length} configs` : (configById.get(cmd.configId ?? '')?.label ?? 'Deleted config')
              const showsInNames = list ? list.map((id) => configById.get(id)?.label ?? 'Deleted config').join(', ') : undefined
              const section = sections.find((s) => s.id === cmd.sectionId)?.name
              return (
                <div key={cmd.id} className="flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-surface0/30 transition-colors" data-testid="settings-command-row" data-command-id={cmd.id}>
                  <CommandChip cmd={cmd} caps={caps} onClick={() => setEditing(cmd)} onContextMenu={(e) => { e.preventDefault(); setEditing(cmd) }} tabIndex={-1} />
                  <span className="text-[11px] text-overlay0 flex-1 min-w-0 truncate" data-testid="settings-command-words">
                    {[kindWord, placeWord].filter(Boolean).map((w) => `${w} · `).join('')}
                    <span title={showsInNames} data-testid="settings-command-shows-in">{showsIn}</span>
                    {section ? ` · ${section}` : ''}
                  </span>
                  <button type="button" onClick={() => setEditing(cmd)} className="text-[11px] text-blue hover:text-blue/80 shrink-0" data-testid="settings-command-edit">Edit</button>
                  <button type="button" onClick={() => setDeleting(cmd)} className="text-[11px] text-red hover:text-red/80 shrink-0" data-testid="settings-command-delete">Delete</button>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      {editing && (
        <CommandDialog
          initial={editing}
          configId={editing.configId}
          configName={editing.configId ? configById.get(editing.configId)?.label : undefined}
          configs={configRefs}
          capabilities={capsFor(editing)}
          machineConn={configOf(editing) ? cardConnOf(configOf(editing) as never) : undefined}
          onConfirm={(data, argSecret, namedValues) => {
            const id = editing.id
            updateCommand(id, { ...data, needsReview: undefined })
            // The button's secrets by the one list of its keys
            // (lib/command-secret-save), as the command bar writes them; a
            // failed write says Secret not saved on the active tab's toast.
            writeButtonSecrets(editing, { ...editing, ...data, id }, { ...namedValues, ...(argSecret ? { [id]: argSecret } : {}) }, { who: 'CustomCommands', sessionId: activeSessionId })
            setEditing(null)
          }}
          onCancel={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmCard
          testId="confirm-delete"
          title={`Delete "${deleting.label}"?`}
          body={deleting.scope === 'global' ? <>This button shows in <b>{SHOWS_IN_WORDS.global}</b> — it disappears from every config.{secretsGo(deleting)}</> : <>It disappears from {(listOf(deleting)?.length ?? 1) > 1 ? `its ${listOf(deleting)?.length} configs` : 'its config'}.{secretsGo(deleting)}</>}
          actions={[{ label: 'Delete', danger: true, testId: 'confirm-delete-ok', onClick: () => deleteCommand(deleting) }]}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  )
}
