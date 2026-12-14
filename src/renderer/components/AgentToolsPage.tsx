// The Agent tools page (2.1.3-beta.38; the approved mockup "Agent tools" v3,
// canvas 11f15ad1, the owner's approval of 13 Dec): the tools the app gives
// its agents, one row each. A row is the tool's icon, its name, the machines
// whose sessions are using it now (a chip each: the machine's mark, its name,
// its sessions there), then its switch(es). The header is the spanner, the
// title, the one master switch and Close.
//
// Nothing else is on it: no calls, errors, state words, tool lists,
// descriptions or reasons (a review switch that cannot be on says why in its
// hover title only). The server's own state is the Services pill's and row's.
//
// Where the mockup is silent, the shipped part's behaviour is copied: the
// master off makes the rows inert and dimmed as Settings, General, Built-in
// Tools does, and every switch writes the key that page writes.
//
// The machines come from one channel (agentTools:inUse): for each row, the
// ids of the sessions whose launch has called one of its tools. The page
// reads it on open and every AGENT_TOOLS_READ_MS while it is the page shown,
// groups the ids by the machine each tab runs on, and leaves out an id this
// window holds no tab for.
import React, { useEffect, useMemo, useState } from 'react'
import PageFrame from './PageFrame'
import ToggleSwitch from './github/config/ToggleSwitch'
import { Tray, TrayRow, PLATE_CLASS, PLATE_STYLE } from './machines/parts'
import { MACHINES_PAGE_WORDS } from './machines/words'
import { MachineGlyph, PLATFORM_KIND } from './MachineMark'
import { ReviewSwitches } from './settings/CodeReviewTools'
import { SpannerIcon } from '../page-tab-meta'
import { useSettingsStore, DEFAULT_CONDUCTOR_TOOLS } from '../stores/settingsStore'
import { useSessionStore } from '../stores/sessionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { machineLabel, sessionMachine, sshTarget } from '../utils/hostAccounts'
import type { MachineKind } from '../../shared/machine-kinds'
import type { RemoteMachineView } from '../../shared/remote-machines'
import type { SshConfig } from '../../shared/types'

/** How often the page reads the channel while it is the page shown. */
export const AGENT_TOOLS_READ_MS = 10_000

export type AgentToolRow = 'vision' | 'canvas' | 'review'
export type AgentToolsInUse = Record<AgentToolRow, string[]>

const ROWS: readonly AgentToolRow[] = ['vision', 'canvas', 'review']
const NAMES: Readonly<Record<AgentToolRow, string>> = { vision: 'Vision', canvas: 'Agent Canvas', review: 'Code review' }

const icon = (children: React.ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="block" style={{ color: 'var(--text-muted)' }}>{children}</svg>
)
const ICONS: Readonly<Record<AgentToolRow, React.ReactNode>> = {
  vision: icon(<><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>),
  canvas: icon(<><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M7 8h6" /><path d="M7 11.5h9" /><path d="M9 21l3-4 3 4" /></>),
  review: icon(<><path d="M9 18l-6-6 6-6" /><path d="M15 6l6 6-6 6" /></>),
}

/** A machine using a tool: its name, its mark, its sessions there. */
export interface AgentToolMachine { key: string; name: string; kind: MachineKind; sessions: number }

type TabRef = { id: string; remoteDid?: string; sshConfig?: Pick<SshConfig, 'host' | 'port' | 'username'> }

/**
 * The machines whose tabs are among `ids`, This computer first, then by name:
 * an id this window holds no tab for is left out. A tab on a machine that is
 * not among the added machines is named by its SSH target.
 */
export function machinesUsing(ids: readonly string[], tabs: readonly TabRef[], machines: readonly RemoteMachineView[], platform: string): AgentToolMachine[] {
  const byId = new Map(tabs.map((t) => [t.id, t]))
  const out = new Map<string, AgentToolMachine>()
  for (const id of new Set(ids)) {
    const tab = byId.get(id)
    if (!tab) continue
    let chip: Omit<AgentToolMachine, 'sessions'>
    if (!tab.sshConfig) {
      chip = { key: 'this-computer', name: MACHINES_PAGE_WORDS.thisComputer, kind: PLATFORM_KIND[platform] ?? 'unknown' }
    } else {
      const m = sessionMachine(tab, machines)
      chip = m ? { key: `did:${m.did}`, name: machineLabel(m), kind: m.kind } : { key: `ssh:${sshTarget(tab.sshConfig)}`, name: sshTarget(tab.sshConfig), kind: 'unknown' }
    }
    const had = out.get(chip.key)
    out.set(chip.key, { ...chip, sessions: (had?.sessions ?? 0) + 1 })
  }
  return [...out.values()].sort((a, b) => (a.key === 'this-computer' ? -1 : b.key === 'this-computer' ? 1 : a.name.localeCompare(b.name)))
}

function MachineChip({ m }: { m: AgentToolMachine }) {
  return (
    <span role="listitem" className={PLATE_CLASS} style={PLATE_STYLE} title={`${m.name}, ${m.sessions} ${m.sessions === 1 ? 'session' : 'sessions'}`} data-testid="agent-tool-machine">
      <span className="flex" style={{ color: 'var(--text-muted)' }}><MachineGlyph kind={m.kind} /></span>
      <span className="font-medium" data-copy="data">{m.name}</span>
      <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }} data-copy="data">{m.sessions}</span>
    </span>
  )
}

/** Reads the channel on open and every AGENT_TOOLS_READ_MS while `active`. */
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
    const timer = setInterval(() => { void read() }, AGENT_TOOLS_READ_MS)
    return () => { live = false; clearInterval(timer) }
  }, [active])
  return inUse
}

export default function AgentToolsPage({ active = true, onClose }: { active?: boolean; onClose: () => void }) {
  const settings = useSettingsStore((s) => s.settings)
  const sessions = useSessionStore((s) => s.sessions)
  const machines = useHostAccountsStore((s) => s.machines)
  const machinesLoaded = useHostAccountsStore((s) => s.loaded)
  const inUse = useAgentToolsInUse(active)
  const masterOn = settings.conductorToolsEnabled !== false
  const tools = { ...DEFAULT_CONDUCTOR_TOOLS, ...(settings.conductorTools || {}) }
  const platform = typeof window !== 'undefined' ? window.electronPlatform ?? '' : ''

  useEffect(() => {
    if (active && !machinesLoaded) void useHostAccountsStore.getState().load()
  }, [active, machinesLoaded])

  const using = useMemo(() => {
    const out = {} as Record<AgentToolRow, AgentToolMachine[]>
    for (const row of ROWS) out[row] = machinesUsing(inUse?.[row] ?? [], sessions, machines, platform)
    return out
  }, [inUse, sessions, machines, platform])

  const save = (updates: Parameters<ReturnType<typeof useSettingsStore.getState>['updateSettings']>[0]) => {
    void useSettingsStore.getState().updateSettings(updates)
  }
  const writeTool = (key: 'vision' | 'canvas', on: boolean) => {
    save({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, ...(settings.conductorTools || {}), [key]: on } })
  }

  return (
    <PageFrame
      icon={<SpannerIcon size={14} strokeWidth={1.6} />}
      iconAccent="sky"
      title="Agent tools"
      actions={<ToggleSwitch state={masterOn ? 'on' : 'off'} onToggle={() => save({ conductorToolsEnabled: !masterOn })} label="Agent tools" title="Agent tools" />}
      onClose={onClose}
    >
      <div className="max-w-3xl mx-auto p-5">
        <section aria-label="Bundled">
          <div className="flex items-center gap-1.5 h-6 px-1">
            <h2 className="m-0 text-[10px] leading-4 font-medium" style={{ color: 'var(--color-subtext1)' }} data-testid="agent-tools-group-name">Bundled</h2>
            <span className="text-[10px] leading-4 tabular-nums" style={{ color: 'var(--color-overlay1)' }} data-testid="agent-tools-group-count">{ROWS.length}</span>
          </div>
          <div inert={!masterOn} className={masterOn ? undefined : 'opacity-40'} data-testid="agent-tools-list">
            <Tray label="Bundled">
              {ROWS.map((row) => (
                <TrayRow
                  key={row}
                  testId={`agent-tool-${row}`}
                  style={{ display: 'grid', gridTemplateColumns: '16px 104px minmax(0, 1fr) auto', columnGap: 10, minHeight: 44, padding: '6px 12px' }}
                >
                  {ICONS[row]}
                  <span className="min-w-0 truncate text-[13px] leading-5 font-semibold" style={{ color: 'var(--text-primary)' }} data-testid={`agent-tool-${row}-name`}>{NAMES[row]}</span>
                  <span role="list" aria-label="In use" className="flex flex-wrap items-center gap-2 min-w-0 min-h-6">
                    {using[row].map((m) => <MachineChip key={m.key} m={m} />)}
                  </span>
                  <span className="flex items-center justify-end gap-3 min-w-0">
                    {row === 'review'
                      ? <ReviewSwitches />
                      : <ToggleSwitch state={tools[row] !== false ? 'on' : 'off'} onToggle={() => writeTool(row, tools[row] === false)} label={NAMES[row]} title={NAMES[row]} />}
                  </span>
                </TrayRow>
              ))}
            </Tray>
          </div>
        </section>
      </div>
    </PageFrame>
  )
}
