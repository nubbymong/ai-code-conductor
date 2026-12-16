// The Agent tools page (2.1.3-beta.39, page v2 of the approved mockup "Agent
// tools", canvas 33df554d, the owner's approval of 15 Dec; v3 of 13 Dec was
// the page's first build). One tray: its head row is the master (the name, its
// state word On or Off, its switch), then one row for each tool the app gives
// its agents: Vision, Agent Canvas (no switch: it is on while the master is),
// the two review tools and Host screenshots. A row is the tool's icon, its
// name, the machines whose sessions are using it ("In use on", then a chip
// each: the machine's mark and its name), its state word and its switch. Every
// name and state is visible text, and every switch is labelled by the name
// beside it: nothing here needs a hover to be understood.
//
// Nothing else is on it: no calls, errors, tool lists, descriptions or
// sentences. A review switch that cannot be on says one short state word
// (Checking, Not set up, ...) and keeps its full reason as its hover title.
// The server's own state is the Services pill's and row's.
//
// The master off makes the rows inert and dimmed, every switch keeping its
// position (Agent Canvas reads Off). Every switch writes its saved key
// through the one writer (settingsStore writeConductorToolSwitch); the master
// writes conductorToolsEnabled.
//
// The machines come from one channel (agentTools:inUse): for each row, the ids
// of the sessions whose launch has called one of its tools. The page reads it
// once when it is shown and once on each window focus while it is shown, no
// timer; groups the ids by the machine each tab runs on, and leaves out an id
// this window holds no tab for. This computer's chip draws the mark the
// Machines page draws (machine-kinds.ts thisComputerKind), from the system
// main reads for it (machines.status, once each time the page is shown).
//
// This file names no harness: the review rows' names, saved keys and marks
// come from settings/CodeReviewTools.tsx (REVIEW_TOOL_ROWS, reviewToolView).
import React, { useEffect, useMemo, useState } from 'react'
import PageFrame from './PageFrame'
import ToggleSwitch from './github/config/ToggleSwitch'
import { TrayRow, PLATE_CLASS, PLATE_STYLE } from './machines/parts'
import { MACHINES_PAGE_WORDS } from './machines/words'
import { MachineGlyph } from './MachineMark'
import { HarnessPill } from './sidebar/Badges'
import { REVIEW_TOOL_ROWS, reviewToolView, type ReviewToolKey } from './settings/CodeReviewTools'
import { SpannerIcon } from '../page-tab-meta'
import { useSettingsStore, DEFAULT_CONDUCTOR_TOOLS, writeConductorToolSwitch, type ConductorToolsSettings } from '../stores/settingsStore'
import { useSessionStore } from '../stores/sessionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { machineLabel, sessionMachine, sshTarget } from '../utils/hostAccounts'
import { thisComputerKind, type MachineKind, type ThisComputerSystem } from '../../shared/machine-kinds'
import type { RemoteMachineView } from '../../shared/remote-machines'
import type { SshConfig } from '../../shared/types'
import type { AgentToolRow, AgentToolsInUse } from '../../shared/agent-tools'

const icon = (id: string, children: React.ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="block" style={{ color: 'var(--text-muted)', justifySelf: 'center' }} data-testid={`tool-${id}-icon`}>{children}</svg>
)

/** A row of the page. `id` is the mockup's id for it (and its test id's
 *  middle); `saved` is the switch it writes (none: Agent Canvas); `inUse` is
 *  the row of the in-use channel it reads (none: Host screenshots has no read);
 *  `review` is its review tool, whose rule decides whether its switch can be on. */
interface ToolRowDef {
  id: string
  name: string
  icon: React.ReactNode
  saved: keyof ConductorToolsSettings | null
  inUse: AgentToolRow | null
  review: ReviewToolKey | null
}

/** A saved key as the mockup spells an id: camel case becomes kebab case. */
const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

/** The rows in the mockup's order. The two review rows are the rule's own
 *  (REVIEW_TOOL_ROWS: the name, the saved key, the harness whose mark leads). */
const ROWS: readonly ToolRowDef[] = [
  {
    id: 'vision', name: 'Vision', saved: 'vision', inUse: 'vision', review: null,
    icon: icon('vision', <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>),
  },
  {
    id: 'canvas', name: 'Agent Canvas', saved: null, inUse: 'canvas', review: null,
    icon: icon('canvas', <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M7 8h6" /><path d="M7 11.5h9" /><path d="M9 21l3-4 3 4" /></>),
  },
  ...REVIEW_TOOL_ROWS.map((r): ToolRowDef => ({
    id: kebab(r.key), name: r.title, saved: r.key, inUse: r.key, review: r.key,
    icon: <HarnessPill harness={r.harness} decorative mark style={{ justifySelf: 'center' }} data-testid={`tool-${kebab(r.key)}-icon`} />,
  })),
  {
    id: 'host-screenshots', name: 'Host screenshots', saved: 'hostTransfer', inUse: null, review: null,
    icon: icon('host-screenshots', <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>),
  },
]

/** A machine using a tool: its id (this-computer, the machine's id, or its SSH
 *  target when it is not among the added machines), its name, its mark and its
 *  sessions there (in the hover only). */
interface AgentToolMachine { id: string; name: string; kind: MachineKind; sessions: number }

type TabRef = { id: string; remoteDid?: string; sshConfig?: Pick<SshConfig, 'host' | 'port' | 'username'> }

/**
 * The machines whose tabs are among `ids`, This computer first (its mark
 * `thisKind`), then by name: an id this window holds no tab for is left out.
 * A tab on a machine that is not among the added machines is named by its
 * SSH target.
 */
function machinesUsing(ids: readonly string[], tabs: readonly TabRef[], machines: readonly RemoteMachineView[], thisKind: MachineKind): AgentToolMachine[] {
  const byId = new Map(tabs.map((t) => [t.id, t]))
  const out = new Map<string, AgentToolMachine>()
  for (const id of new Set(ids)) {
    const tab = byId.get(id)
    if (!tab) continue
    let chip: Omit<AgentToolMachine, 'sessions'>
    if (!tab.sshConfig) {
      chip = { id: 'this-computer', name: MACHINES_PAGE_WORDS.thisComputer, kind: thisKind }
    } else {
      const m = sessionMachine(tab, machines)
      chip = m ? { id: m.did, name: machineLabel(m), kind: m.kind } : { id: `ssh:${sshTarget(tab.sshConfig)}`, name: sshTarget(tab.sshConfig), kind: 'unknown' }
    }
    const had = out.get(chip.id)
    out.set(chip.id, { ...chip, sessions: (had?.sessions ?? 0) + 1 })
  }
  return [...out.values()].sort((a, b) => (a.id === 'this-computer' ? -1 : b.id === 'this-computer' ? 1 : a.name.localeCompare(b.name)))
}

/** A machine's chip: its mark and its name. The number of sessions is the
 *  hover's, not the face's. */
function MachineChip({ row, m }: { row: string; m: AgentToolMachine }) {
  return (
    <span role="listitem" className={PLATE_CLASS} style={PLATE_STYLE} title={`${m.name}, ${m.sessions} ${m.sessions === 1 ? 'session' : 'sessions'}`} data-testid={`tool-${row}-machine-${m.id}`}>
      <span className="flex" style={{ color: 'var(--text-muted)' }}><MachineGlyph kind={m.kind} /></span>
      <span className="font-medium" data-copy="data">{m.name}</span>
    </span>
  )
}

/** Reads the channel once when the page is shown and once on each window
 *  focus while it is: no timer, and while `active` is false (the page is not
 *  the one shown) no read and no listener. */
function useAgentToolsInUse(active: boolean): AgentToolsInUse | null {
  const [inUse, setInUse] = useState<AgentToolsInUse | null>(null)
  useEffect(() => {
    if (!active) return
    let live = true
    const read = async () => {
      try {
        const next = await window.electronAPI?.agentTools?.inUse()
        if (live) setInUse(next ?? null)
      } catch { /* the chips keep what they had */ }
    }
    void read()
    const onFocus = () => { void read() }
    window.addEventListener('focus', onFocus)
    return () => { live = false; window.removeEventListener('focus', onFocus) }
  }, [active])
  return inUse
}

/** This computer's system as main reads it, once each time the page is
 *  shown, so its chip draws the mark the Machines page draws; undefined until
 *  it answers, and after a read that fails or says no system. */
function useThisComputerSystem(active: boolean): ThisComputerSystem | undefined {
  const [system, setSystem] = useState<ThisComputerSystem | undefined>(undefined)
  useEffect(() => {
    const read = window.electronAPI?.machines?.status
    if (!active || typeof read !== 'function') return
    let live = true
    read().then((s) => { if (live && s?.system) setSystem(s.system) }, () => { /* the platform's mark stands */ })
    return () => { live = false }
  }, [active])
  return system
}

/** A state word: On or Off, Always on, or for a review that cannot run its
 *  short reason. The app's state word: 12 px (in px, as the names beside it
 *  are, so Font & Size scales both alike), regular, secondary, and muted when
 *  the thing is off or cannot run. */
function StateWord({ id, word, muted }: { id: string; word: string; muted: boolean }) {
  return (
    <span className="text-[12px] leading-4 whitespace-nowrap" style={{ color: muted ? 'var(--text-muted)' : 'var(--text-secondary)' }} data-testid={`${id}-state`}>{word}</span>
  )
}

export default function AgentToolsPage({ active = true, onClose }: { active?: boolean; onClose: () => void }) {
  const settings = useSettingsStore((s) => s.settings)
  const sessions = useSessionStore((s) => s.sessions)
  const machines = useHostAccountsStore((s) => s.machines)
  const machinesLoaded = useHostAccountsStore((s) => s.loaded)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const accountsLoaded = useProviderAccountsStore((s) => s.loaded)
  const inUse = useAgentToolsInUse(active)
  const system = useThisComputerSystem(active)
  const masterOn = settings.conductorToolsEnabled !== false
  const tools = { ...DEFAULT_CONDUCTOR_TOOLS, ...(settings.conductorTools || {}) }
  const platform = typeof window !== 'undefined' ? window.electronPlatform : undefined
  const thisKind = thisComputerKind(system, platform)

  useEffect(() => {
    if (active && !machinesLoaded) void useHostAccountsStore.getState().load()
  }, [active, machinesLoaded])

  const using = useMemo(() => {
    const out: Record<string, AgentToolMachine[]> = {}
    for (const row of ROWS) out[row.id] = row.inUse ? machinesUsing(inUse?.[row.inUse] ?? [], sessions, machines, thisKind) : []
    return out
  }, [inUse, sessions, machines, thisKind])

  const save = (updates: Parameters<ReturnType<typeof useSettingsStore.getState>['updateSettings']>[0]) => {
    void useSettingsStore.getState().updateSettings(updates)
  }

  return (
    <PageFrame
      icon={<SpannerIcon size={14} strokeWidth={1.6} />}
      iconAccent="sky"
      title="Agent tools"
      onClose={onClose}
    >
      {/* The column's padding and the head row's are px, as the rows' are: a rem
          size follows Font & Size and left the master switch out of the rows'
          column (by up to 3.6 px at a global scale of 1.3). */}
      <div className="max-w-[680px] mx-auto" style={{ padding: 20 }}>
        <section
          aria-labelledby="at-master-name"
          className="flex flex-col p-[3px] rounded-[9px] border"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--surface-panel)' }}
          data-testid="mcp-tools"
        >
          <div className="flex items-center" style={{ columnGap: 10, minHeight: 48, padding: '6px 12px' }} data-testid="tools-head">
            <h2 id="at-master-name" className="m-0 min-w-0 text-[14px] leading-5 font-semibold" style={{ color: 'var(--text-primary)' }} data-testid="tools-label">Agent tools</h2>
            <span className="flex items-center justify-end gap-2 ml-auto">
              <StateWord id="tools-master" word={masterOn ? 'On' : 'Off'} muted={!masterOn} />
              <ToggleSwitch
                state={masterOn ? 'on' : 'off'}
                onToggle={() => save({ conductorToolsEnabled: !masterOn })}
                label="Agent tools"
                labelledBy="at-master-name"
                testId="tools-master-switch"
              />
            </span>
          </div>
          <div
            role="list"
            aria-label="Tools"
            inert={!masterOn}
            className={`flex flex-col gap-px -mx-[3px] px-[3px] pt-[3px] border-t transition-opacity duration-[220ms]${masterOn ? '' : ' opacity-40'}`}
            style={{ borderColor: 'var(--border-subtle)' }}
            data-testid="tools-list"
          >
            {ROWS.map((row) => {
              const id = `tool-${row.id}`
              const here = using[row.id]
              // Agent Canvas has no switch: it is on while the master is, and
              // reads Off with it. A review that cannot run draws its reason's
              // short word and keeps the whole reason as the title of the
              // row's end (the word and the switch), so pointing at either
              // says it. With the master off the rows are inert and dim and
              // move nothing (the dimming is this page's own; the rule has no
              // master), so a review that cannot run keeps its place, its word
              // and its reason.
              const view = row.review ? reviewToolView(snapshot, row.review, { platform: platform ?? '', loaded: accountsLoaded, settings }) : null
              const blocked = !!view?.disabled
              const why = blocked && view?.message ? view.message : undefined
              const saved = row.saved ? tools[row.saved] !== false : false
              const on = saved && !blocked
              const word = row.saved === null ? (masterOn ? 'Always on' : 'Off') : blocked ? (view?.reason ?? 'Unavailable') : saved ? 'On' : 'Off'
              const muted = row.saved === null ? !masterOn : !on
              return (
                <TrayRow
                  key={row.id}
                  testId={id}
                  style={{ display: 'grid', gridTemplateColumns: '18px 124px minmax(0, 1fr) auto', columnGap: 10, minHeight: 44, padding: '6px 12px' }}
                >
                  {row.icon}
                  <span id={`at-n-${row.id}`} className="min-w-0 truncate text-[13px] leading-5 font-semibold" style={{ color: 'var(--text-primary)' }} data-testid={`${id}-name`}>{row.name}</span>
                  <span
                    className="flex flex-wrap items-center gap-2 min-w-0 min-h-6"
                    {...(here.length > 0 ? { role: 'list', 'aria-label': 'In use on' } : {})}
                    data-testid={`${id}-in-use`}
                  >
                    {here.length > 0 && <span className="text-[11px] leading-5 whitespace-nowrap" style={{ color: 'var(--text-muted)' }} aria-hidden="true" data-testid={`${id}-in-use-label`}>In use on</span>}
                    {here.map((m) => <MachineChip key={m.id} row={row.id} m={m} />)}
                  </span>
                  <span className="flex items-center justify-end gap-2 ml-auto" title={why}>
                    <StateWord id={id} word={word} muted={muted} />
                    {row.saved !== null && (
                      <ToggleSwitch
                        state={on ? 'on' : 'off'}
                        disabled={blocked}
                        onToggle={() => { if (!blocked && row.saved) void writeConductorToolSwitch(row.saved, !saved) }}
                        label={row.name}
                        labelledBy={`at-n-${row.id}`}
                        title={why}
                        testId={`${id}-switch`}
                      />
                    )}
                  </span>
                </TrayRow>
              )
            })}
          </div>
        </section>
      </div>
    </PageFrame>
  )
}
