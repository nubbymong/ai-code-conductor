// The config editor (2.1.3-beta.39, the approved "Config editor v1"; ADR-056):
// the one dialog that makes and edits a saved config, replacing the session
// dialog. One frame: a head with the identity chip and the harness tabs; a
// body of Name and Colour, Machine, Folder, Account, Model and Effort, then
// More, five groups whose rows say what is set in one line; a footer. The frame
// is the shared overlay, so the browser and account panes stay hidden under it.
//
// A state is a word under its field (its sentence on a hover), in one tone
// wherever it is said. A value not given yet is said once the user has started
// (a field left, a value changed) and at once on a saved config; a refusal is
// said at once. What holds Save is its hover and a quiet status node, and a
// state inside a shut group (a refusal, or a setting that weakens a safety:
// notes.ts) is on the group's line and, with More shut, on More's.
//
// What is held here is the draft (config-editor/draft.ts) and what the stores
// say (the added machines, the Accounts snapshot, the model registry). The
// rules are the draft module's, pure; each field is its own file. Nothing here
// names a harness: the tabs come from the registry and each harness's own part
// is its descriptor's `configForm`. Escape does not close it: it holds unsaved
// input. A change of the one that is open is a "Next start" note, never a
// line of text. See the CONTEXT.d fragment for what a later step adds.
import { savingASecret } from './NoKeyStoreAsk'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useConfigStore, type TerminalConfig } from '../stores/configStore'
import { useRegistryStore } from '../stores/registryStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { registryForAccount } from '../../shared/model-registry'
import { sessionServedModels } from '../utils/accountChip'
import { useSettingsStore } from '../stores/settingsStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { forgetConfigAccount } from '../stores/configAccountsStore'
import { trackUsage } from '../stores/tipsStore'
import { useResolvedTheme } from '../hooks/useThemeController'
import { buildLaunchSession, useLaunchGateSettings, usePersistentHeldReason } from '../hooks/useLaunchConfig'
import { IDENTITY_COLOR_KEYS, resolveIdentityColor, type IdentityColorKey } from '../../shared/identity-colors'
import { machineSystemsOfCards } from '../../shared/remote-os'
import { PROVIDER_IDS } from '../../shared/providers'
import type { ProviderId } from '../../shared/types'
import { getRendererProvider, takesAccount } from '../providers/core'
import { HarnessPill } from './sidebar/Badges'
import { NdButton, NdFooter, NdTitle } from './ui/NoticeDialogParts'
import { DialogOverlay } from './ui/Dialog'
import { ColourDots, KindSwitch, MoreSection } from './ui/DialogFormParts'
import { DELETE_WHILE_RUNNING_REASON } from './sidebar/sessionsPanelState'
import { OPEN_MACHINES_EVENT, type OpenMachinesDetail } from './machines/useMachineFocus'
import { openAccountsFor } from '../utils/launchAccount'
import { notesOf } from './config-editor/notes'
import { entryChange, entryMake, entryOnMachine, formOfEntry, machineAt } from './config-editor/container-entry'
import { harnessTabs, firstChoosable } from './config-editor/harness'
import { GROUP_NAMES, groupOf, groupsFor, rowsFor, type Harness } from './config-editor/places'
import { holdsValue, summaryNames, summaryParts } from './config-editor/summaries'
import {
  argsProblem, hostOf, openDraft, persistent, problems, runtimeFormOf, savesSudo, toConfig,
  type Draft, type Problem, type SaveCtx,
} from './config-editor/draft'
import { AccountField, useAccountView, type AccountAction } from './config-editor/AccountField'
import { MachineField, editorTargetParts, sameTarget } from './config-editor/MachineField'
import { Pill, stateId, toneOf } from './config-editor/Pill'
import { HINTS } from './config-editor/hints'
import { ModelEffortFields } from './config-editor/ModelEffortFields'
import { Groups } from './config-editor/groups'

/** The one launch the editor's ticked "confirm sign-in" covers: the caller grants it to the session it starts. Never saved with the config. */
export interface ConfigEditorLaunchAck {
  accountId: string
}

interface Props {
  /** `argSecret` is the Terminal-only secret argument: handed to the caller so it can be written to the OS keychain
   *  under `<configId>_argsecret`. It is never part of the config object and never persisted to the config file. */
  onConfirm: (config: Omit<TerminalConfig, 'id'>, password?: string, sudoPassword?: string, argSecret?: string, launchAck?: ConfigEditorLaunchAck) => void
  onCancel: () => void
  initial?: Partial<TerminalConfig>
  /** Live sessions of the config being edited (0 / absent = none): edits shape future launches, and the footer says so. */
  liveSessionCount?: number
  /** The row menu's Duplicate and Delete, on an edit. */
  onDuplicate?: () => void
  onDelete?: () => void
}

/** What the Next start pill says on its hover: the sessions that run keep the settings they launched with (turning Index transcripts off still stops their indexing at once); an edit applies from now on; and the two things a restart after an edit does. */
const liveNote = (n: number): string =>
  `${n === 1 ? 'A session launched from this config is running.' : `${n} sessions launched from this config are running.`} They keep the settings they launched with (but turning Index transcripts off stops indexing them at once); your edits apply to sessions started from now on. Restarting a live SSH session after changing its connection details will be refused, and a restarted shell whose command line changed will run without its secret argument.`

const colourName = (k: string): string => k.charAt(0).toUpperCase() + k.slice(1).replace(/-/g, ' ')

export default function ConfigEditor({ onConfirm, onCancel, initial, liveSessionCount = 0, onDuplicate, onDelete }: Props) {
  const isEdit = !!initial
  const registry = useRegistryStore((s) => s.registry)
  const theme = useResolvedTheme()
  const gate = useLaunchGateSettings()
  const tabs = useMemo(() => harnessTabs(gate), [gate])
  const machines = useHostAccountsStore((s) => s.machines)
  const machinesLoaded = useHostAccountsStore((s) => s.loaded)
  // The group list: a change of it redraws the lines that name one.
  useConfigStore((s) => s.groups)

  const persistentReason = usePersistentHeldReason()
  // 2.1.3-beta.44: a new config starts on a model the default account of its harness is served.
  const registryOf = (id: ProviderId) => registryForAccount(registry, sessionServedModels(id, {}, useProviderAccountsStore.getState().snapshot))
  const [d, setD] = useState<Draft>(() => openDraft(initial, { registry, registryOf, firstChoosable: firstChoosable(tabs), defaultFolder: useSettingsStore.getState().settings.defaultWorkingDirectory, firstHarnessOff: !!persistentReason }))
  const update = (f: (d: Draft) => Draft) => setD(f)
  const baseline = useRef('')
  if (baseline.current === '') baseline.current = JSON.stringify(d)
  const dirty = JSON.stringify(d) !== baseline.current
  // The More fold: open on an edit, shut on a new config.
  const [more, setMore] = useState(isEdit)
  // The fields the user has been in: a value not given yet is said only for these.
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set())
  const touch = (row: string) => setTouched((t) => (t.has(row) ? t : new Set(t).add(row)))
  // Delete takes two presses: the first asks, the second deletes.
  const [sure, setSure] = useState(false)
  const saving = useRef(false)
  const [refusal, setRefusal] = useState<Problem | null>(null)

  // The added machines: the Machines page's own store is read here when this opens, and the folder rule
  // says Checking until that read has answered (a read that fails ends the wait too).
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    let live = true
    void Promise.resolve(useHostAccountsStore.getState().load()).catch(() => undefined).finally(() => { if (live) setAsked(true) })
    return () => { live = false }
  }, [])
  const loading = !(machinesLoaded || asked)
  const systems = loading ? null : machineSystemsOfCards(machines)

  const onMachine = d.where === 'machine'
  const rows = useMemo(() => rowsFor(d.harness, d.where), [d.harness, d.where])
  const groupIds = useMemo(() => groupsFor(d.harness, d.where), [d.harness, d.where])
  const form = d.harness === 'terminal' ? undefined : getRendererProvider(d.harness).configForm
  const accountProvider: ProviderId | null = d.harness !== 'terminal' && takesAccount(form) ? d.harness : null
  const account = useAccountView(d, accountProvider, isEdit, initial)

  // The entry the config's machine keeps for the container named: where there is one the four settings follow it
  // and a save writes what changed to it (the one save door); where the machine keeps none, the save makes it.
  const user = d.user.trim() || 'root'
  const entryFound = onMachine && d.runtime.type === 'container' ? entryOnMachine(machines, d.host.trim(), d.port, user, d.runtime.container) : null
  const machineHere = onMachine && d.runtime.type === 'container' && !entryFound ? machineAt(machines, d.host.trim(), d.port, user) : null
  const entryKey = entryFound ? JSON.stringify([entryFound.did, entryFound.entry]) : ''
  useEffect(() => {
    if (!entryFound) return
    const f = formOfEntry(entryFound.entry)
    setD((x) => {
      const next = { ...x, runtime: { ...x.runtime, engine: f.engine, mode: f.mode, sudo: f.sudo, shell: f.shell } }
      // What the entry's own values moved is not a change the user made.
      if (JSON.stringify(x) === baseline.current) baseline.current = JSON.stringify(next)
      return next
    })
    // The entry's own change is what moves the four; the form's edits do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryKey])

  const rules = { registry, isEdit, initial, platform: window.electronPlatform, systems, account: account.holds }
  const probs = problems(d, rules)
  const held = probs.length > 0
  // What is said on the screen: a refusal at once; a value not given yet once the user has started (a field
  // left, a value changed) or at once on a saved config, since Save is held and a disabled button cannot be pressed.
  const started = isEdit || dirty || touched.size > 0
  const said = probs.filter((p) => !p.missing || started)
  const problemOf = (row: string): Problem | undefined => said.find((p) => p.row === row)
  const refused = (row: string): true | undefined => (problemOf(row) && !problemOf(row)?.missing ? true : undefined)
  const firstHeld = probs[0]
  const heldWord = firstHeld ? (firstHeld.title ? `${firstHeld.word}: ${firstHeld.title}` : firstHeld.word) : undefined
  // An edit with a change not saved yet holds the doors that leave the editor.
  const doorsHeld = isEdit && dirty

  const hostWords = hostOf(d, rules)
  const args = d.harness !== 'terminal' ? d.values[d.harness]?.extraArgs.trim() ?? '' : ''
  const argsRefused = !!argsProblem(d, rules)
  const warnings = form && args && !argsRefused ? form.extraArgsWarnings(args, hostWords) : []
  // What the draft says that does not hold Save, and what one chip of the arguments says of itself.
  const notes = notesOf(d, warnings)
  const chipNote = (chip: string): string | undefined => {
    if (!form) return undefined
    if (argsRefused) return form.extraArgsProblem(chip, hostWords) ?? undefined
    const w = form.extraArgsWarnings(chip, hostWords)
    return w.length ? w.map((x) => x.title).join(' ') : undefined
  }

  const saveCtx: SaveCtx = { ...rules, accountId: account.accountId, machineAccountId: account.machineAccountId, entry: entryFound, ackAccountId: undefined }
  // The draft as a record that has not started, for the Model and Effort menus.
  const record = useMemo(() => {
    if (d.harness === 'terminal') return null
    const out = toConfig(d, saveCtx).config
    const s = buildLaunchSession({ id: 'draft', ...out } as TerminalConfig, { sessionId: 'draft' })
    return s ? { ...s, neverStarted: true } : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, registry, gate, account.accountId, account.machineAccountId])
  // 2.1.3-beta.44: the Model menu offers what the account chosen here is served. A harness with no account field here:
  // the account the config last ran on, else (on this computer) its default.
  const served = useProviderAccountsStore((s) => {
    if (accountProvider) return s.snapshot?.accounts.find((a) => a.id === (account.accountId || account.machineShownId))?.servedModels
    return record ? sessionServedModels(d.harness as ProviderId, record, s.snapshot) : undefined
  })

  const openMachines = (detail: OpenMachinesDetail) => {
    onCancel()
    window.dispatchEvent(new CustomEvent(OPEN_MACHINES_EVENT, { detail }))
  }
  const openAccounts = (a: AccountAction) => {
    onCancel()
    openAccountsFor(a.where)
  }

  const submit = (e: React.FormEvent, entrySaved = false) => {
    e.preventDefault()
    if (held) return
    // What the form changed of a container entry's four goes to the entry first, through the one save door
    // (an entry the added machine lacks is made by it); the config is saved after it, and not at all where the
    // door refuses a CHANGE. A MAKE the door refuses leaves the config to save as it always did.
    const runtime = runtimeFormOf(d)
    const change = entrySaved ? null
      : entryFound ? entryChange(entryFound, runtime)
      : machineHere ? entryMake(machineHere, d.runtime.container.trim(), runtime)
      : null
    if (change) {
      if (saving.current) return
      saving.current = true
      setRefusal(null)
      void window.electronAPI.machines.remote.saveContainer(change)
        .then((r) => {
          if (r.ok) { void Promise.resolve(useHostAccountsStore.getState().load({ force: true })).catch(() => undefined); submit(e, true) }
          else if (!entryFound) submit(e, true)
          else setRefusal({ row: 'container-save', word: 'Not saved', title: r.message || undefined })
        })
        .catch(() => setRefusal({ row: 'container-save', word: 'Not saved' }))
        .finally(() => { saving.current = false })
      return
    }

    const out = toConfig(d, { ...saveCtx, ackAccountId: account.askAck && account.acked ? account.accountId : undefined })
    if (out.password || out.sudoPassword || out.argSecret) savingASecret(() => finish(out))
    else finish(out)
  }

  const finish = (out: ReturnType<typeof toConfig>): void => {
    // Both gate a tip's "you have already found this" variant: recorded on save, not on every keystroke.
    if (d.harness !== 'terminal' && d.values[d.harness]?.effort) trackUsage('sessions.effort-level')
    if (onMachine) trackUsage('sessions.session-type')
    // The tip that points at a second harness's own options is found once a config of one is saved (the id is `sessions.<harness>-config`).
    if (d.harness !== 'terminal' && (PROVIDER_IDS as readonly string[]).indexOf(d.harness) > 0) trackUsage(`sessions.${d.harness}-config`)

    // On an edit, delete any keychain entry that is NOT (re)saved. Gated only on "not saving", not on the config's
    // flag (which can lie); credentials.delete is idempotent. Runs on confirm, never before.
    if (initial?.id) {
      // An account picked here is the config's from now on: its record lets go, so its next start takes the pick.
      if (accountProvider && (d.accountPick !== null || d.machineAccountPick !== null)) void forgetConfigAccount(initial.id, accountProvider)
      if (out.drop.password) void window.electronAPI.credentials.delete(initial.id)
      if (out.drop.sudo) void window.electronAPI.credentials.delete(initial.id + '_sudo')
      if (out.drop.argSecret) void window.electronAPI.credentials.delete(initial.id + '_argsecret')
    }
    onConfirm(
      out.config,
      out.password,
      out.sudoPassword,
      out.argSecret,
      account.askAck && account.acked && accountProvider ? { accountId: account.accountId } : undefined,
    )
  }

  const colourKey = d.colorKey
  const identityColour = resolveIdentityColor(colourKey, theme)
  // Whether this save writes a sudo password: the Sudo password row and the Secrets line say Saved only then.
  const sudoSaved = savesSudo(d, saveCtx)
  const lines = summaryParts(d, { ...summaryNames(), sudoSaved })
  const heldNames = groupIds.filter((g) => holdsValue(d, g, sudoSaved)).map((g) => GROUP_NAMES[g])
  const inGroups = said.find((p) => groupOf(p.row, d.harness) !== null) ?? notes.find((p) => groupOf(p.row, d.harness) !== null)

  const matched = onMachine ? machines.find((m) => { const t = editorTargetParts(m.target); return !!t && sameTarget(d, t) }) : undefined
  const folderValue = onMachine ? d.remotePath : d.folder

  const browse = async () => {
    const path = await window.electronAPI.dialog.openFolder()
    if (path) update((x) => ({ ...x, folder: path }))
  }

  return (
    <DialogOverlay testId="config-editor">
      <form
        onSubmit={submit}
        className="nd-dlg cb-dlg ce-dlg border"
        style={{ background: 'var(--surface-raised)', border: '1px solid var(--border-subtle)' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="config-editor-title"
        data-ux-id="dialog"
        data-testid="config-editor-window"
      >
        <div className="ce-head" data-ux-id="header">
          <NdTitle
            id="config-editor-title"
            title={isEdit ? 'Edit config' : 'New config'}
            testId="config-editor-title"
            uxId="title"
            where={(
              <span className="ce-ident" data-ux-id="header-identity" title={d.label.trim() || undefined}>
                {d.label.trim() && <span className="ce-chip" style={{ ['--c' as string]: identityColour }} aria-hidden="true" />}
                <span data-user-text>{d.label.trim()}</span>
              </span>
            )}
          />
          <KindSwitch
            label="Harness"
            uxId="harness"
            testId="config-editor-tabs"
            value={d.harness}
            onPick={(k) => update((x) => ({ ...x, harness: k as Harness }))}
            items={tabs.map((t) => ({
              key: t.key,
              word: t.word,
              glyph: <HarnessPill harness={t.glyph} mark decorative />,
              disabled: !!t.held,
              title: t.held,
              uxId: `tab-${t.key}`,
              testId: `config-editor-tab-${t.key}`,
            }))}
          />
        </div>

        <div className="ce-form">
          <div className="ce-body">
            <div className="cb-form">
              <div className="ce-pair">
                <div className="cb-field" data-ux-id="field-name" title={HINTS.name}>
                  <div className="ce-labrow"><label className="cb-lab" htmlFor="config-editor-name">Name</label></div>
                  <input
                    id="config-editor-name"
                    className="cb-input"
                    value={d.label}
                    onChange={(e) => { touch('field-name'); update((x) => ({ ...x, label: e.target.value })) }}
                    onBlur={() => touch('field-name')}
                    aria-invalid={refused('field-name')}
                    aria-describedby={problemOf('field-name') ? stateId('field-name') : undefined}
                    autoFocus
                    data-user-text
                    data-testid="config-editor-name"
                  />
                  <Pill problem={problemOf('field-name')} over />
                </div>
                <div className="cb-field">
                  <div className="ce-labrow"><span className="cb-lab">Colour</span></div>
                  <ColourDots
                    uxId="field-colour"
                    testId="config-editor-colour"
                    items={IDENTITY_COLOR_KEYS.map((k) => ({
                      key: k,
                      colour: resolveIdentityColor(k, theme),
                      name: colourName(k),
                      on: colourKey === k,
                      uxId: `colour-${k}`,
                      testId: `config-editor-colour-${k}`,
                    }))}
                    onPick={(k) => update((x) => ({ ...x, colorKey: k as IdentityColorKey }))}
                  />
                </div>
              </div>

              <MachineField
                d={d}
                update={update}
                machines={machines}
                isNew={!isEdit}
                initial={initial}
                held={doorsHeld}
                loading={loading}
                persistentOn={persistent(d).on}
                onAddMachine={() => openMachines({ add: true })}
                onTouch={touch}
                problems={said}
              />
              {refusal && <Pill problem={refusal} tone="danger" />}

              <div className="cb-field" data-ux-id="field-folder" title={onMachine ? HINTS.folderMachine : d.harness === 'terminal' ? HINTS.folderTerminal : HINTS.folderLocal}>
                <div className="ce-labrow"><label className="cb-lab" htmlFor="config-editor-folder">Folder</label></div>
                <div className="ce-inrow">
                  <input
                    id="config-editor-folder"
                    className="cb-input cb-input--mono"
                    value={folderValue}
                    onChange={(e) => { const v = e.target.value; touch('field-folder'); update((x) => (x.where === 'machine' ? { ...x, remotePath: v } : { ...x, folder: v })) }}
                    onBlur={() => touch('field-folder')}
                    placeholder={onMachine ? '~' : undefined}
                    aria-invalid={refused('field-folder')}
                    aria-describedby={problemOf('field-folder') ? stateId('field-folder') : undefined}
                    data-user-text
                    data-testid="config-editor-folder"
                  />
                  {!onMachine && <NdButton onClick={() => { void browse() }} data-ux-id="btn-browse" testId="config-editor-browse">Browse</NdButton>}
                </div>
                <Pill problem={problemOf('field-folder')} over />
              </div>

              <AccountField
                d={d}
                view={account}
                set={(patch) => update((x) => ({ ...x, ...patch }))}
                state={account.shown ? <Pill problem={account.shown} /> : null}
                held={doorsHeld}
                onAction={openAccounts}
              />

              {rows.has('field-model') && <ModelEffortFields d={d} update={update} registry={registryForAccount(registry, served)} record={record} effort={rows.has('field-effort')} />}

              <MoreSection
                id="config-editor-groups"
                uxId="more"
                open={more}
                onToggle={() => setMore(!more)}
                held={heldNames}
                attention={inGroups ? { word: inGroups.word, title: inGroups.title, tone: toneOf(inGroups) } : undefined}
                trayUxId="groups"
                testId="config-editor-more"
              >
                <Groups
                  d={d}
                  update={update}
                  rows={rows}
                  groups={groupIds}
                  lines={lines}
                  problems={said}
                  machine={matched}
                  target={`${user}@${d.host.trim()}`}
                  held={doorsHeld}
                  onOpenMachine={(did) => openMachines(did ? { did } : {})}
                  notes={notes}
                  chipNote={chipNote}
                  isNew={!isEdit}
                  persistentReason={persistentReason}
                  sudoSaved={sudoSaved}
                />
              </MoreSection>
            </div>
          </div>

          <NdFooter
            left={isEdit ? (
              <span className="ce-foot-left" data-ux-id="footer-left">
                <NdButton disabled={dirty} title={dirty ? 'Save first' : undefined} onClick={() => onDuplicate?.()} data-ux-id="btn-duplicate" testId="config-editor-duplicate">Duplicate</NdButton>
                <NdButton
                  quiet={!sure}
                  danger={sure}
                  disabled={liveSessionCount > 0}
                  title={liveSessionCount > 0 ? DELETE_WHILE_RUNNING_REASON : sure ? 'Press again to delete this config' : undefined}
                  onClick={() => { if (sure) onDelete?.(); else setSure(true) }}
                  onBlur={() => setSure(false)}
                  data-ux-id="btn-delete"
                  testId="config-editor-delete"
                >
                  {sure ? 'Confirm' : 'Delete'}
                </NdButton>
              </span>
            ) : undefined}
            testId="config-editor-footer"
            uxId="footer"
          >
            {isEdit && liveSessionCount > 0 && <span className="nd-state" data-ux-id="state-next-start" title={liveNote(liveSessionCount)}>Next start</span>}
            <span className="sr-only" id="config-editor-held" role="status" data-ux-id="state-save-held">{firstHeld?.word ?? ''}</span>
            <NdButton onClick={onCancel} data-ux-id="btn-cancel" testId="config-editor-cancel">Cancel</NdButton>
            <NdButton go type="submit" disabled={held} title={heldWord} aria-describedby={held ? 'config-editor-held' : undefined} data-ux-id="btn-save" testId="config-editor-submit">{isEdit ? 'Save' : 'Create'}</NdButton>
          </NdFooter>
        </div>
      </form>
    </DialogOverlay>
  )
}
