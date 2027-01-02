// The Machines page's right bar, by machine (2.1.3-beta.32, lane L6; the
// approved mockup v3's "this-computer" and remote panels): This computer's
// (its helper's state when it is not Ready, Running, VMs and containers,
// Accounts, Software) and another machine's (Needs Check when it does, its
// name and address, Running, VMs and containers as of its last Check (plan
// 3.4, D34: "Checked <day>" when that was not today), Accounts, Connection,
// Software with Last seen and Check; Remove in the head's menu, asked first).
import React, { useState } from 'react'
import { useOnChange } from '../../stores/paneOcclusionStore'
import type { MachineReasonCode, SetupNeedId } from '../../../shared/machine-reason-words'
import { MACHINE_ACTIONS, MACHINE_REASON_WORDS, MACHINE_WORDS, accountsSignedInLine, accountsStaySignedInLine, checkedLine, lastCheckLine } from '../../../shared/machine-reason-words'
import type { SetupModel } from '../../../shared/machine-setup-rows'
import type { MachineToolStamp, MachineToolsReading } from '../../../shared/machine-tools'
import type { SelfTestResult } from '../../../shared/machines'
import type { ProviderId } from '../../../shared/providers'
import { REMOTE_MACHINE_NAME_MAX } from '../../../shared/remote-machines'
import { LineButton } from '../rows/RowParts'
import { RightBarSection } from '../RightBar'
import ToggleSwitch from '../github/config/ToggleSwitch'
import { AccountsSection, Question, RunningSection, type BarSession } from './BarParts'
import { SetupSection } from './SetupParts'
import type { AccountRow, DotTone } from './model'
import { Dot, FormRow, HarnessMark, ReasonLine, ToolRows } from './parts'
import { MACHINES_PAGE_WORDS as W, selfTestAtText } from './words'

/** The accounts part both bars share. */
export interface BarAccounts {
  rows: readonly AccountRow[]
  open: boolean
  onToggle: () => void
  onOpenAccounts: () => void
  onOpenAccount: (row: AccountRow) => void
}

/** A reason from main, as its one line. */
export interface Reason { code?: MachineReasonCode; data?: string; text?: string; /** When it last answered (Unreachable): Last seen and the time. */ seen?: string; /** It holds a setting's place: it wraps, never cut. */ wrap?: boolean }

/** The Helper row's value, on either bar: the version, or Not read, quiet, as the rows beside it say it. */
function HelperVersion({ version, testId }: { version?: string; testId?: string }): React.ReactElement {
  return version
    ? <span data-copy="data" data-testid={testId}>{version}</span>
    : <span style={{ color: 'var(--text-muted)' }} data-reason="code" data-testid={testId}>{MACHINE_WORDS.notRead}</span>
}

export function ThisComputerBar({ problem, onRefresh, rows, empty, busy, headingRef, tools, toolsFailed, accounts, helperVersion, selfTest, selfTestRunning, selfTestJustPassed, canSelfTest, onRunSelfTest, outlivesApp, clock }: {
  /** The helper's reason when it is not Ready (Failed), or the read's (Not read). */
  problem: Reason | null
  /** The read failed: Refresh beside its line. */
  onRefresh?: () => void
  rows: readonly BarSession[]
  empty: string
  busy: boolean
  headingRef: React.Ref<HTMLHeadingElement>
  tools: readonly MachineToolStamp[] | null
  toolsFailed: MachineReasonCode | null
  accounts: BarAccounts
  helperVersion?: string
  selfTest: SelfTestResult | undefined
  selfTestRunning: boolean
  selfTestJustPassed: boolean
  canSelfTest: boolean
  onRunSelfTest: () => void
  /** False where the helper cannot outlive the app here. */
  outlivesApp?: boolean
  clock: (ms: number) => string
}) {
  const stTone: DotTone = selfTestRunning || !selfTest ? 'none' : selfTest.ok ? 'green' : 'red'
  return (
    <div data-testid="machines-bar-this">
      {problem && (
        <RightBarSection testId="machines-bar-problem">
          <div className="flex items-center gap-2 min-w-0 min-h-7">
            <ReasonLine code={problem.code} data={problem.data} fallback={problem.text} tone="secondary" testId="machines-bar-problem-line" />
            {onRefresh && <span className="ml-auto"><LineButton onClick={onRefresh} disabled={busy} testId="machines-bar-refresh">{MACHINE_ACTIONS.refresh}</LineButton></span>}
          </div>
        </RightBarSection>
      )}
      <RunningSection machine={W.thisComputer} rows={rows} empty={empty} busy={busy} headingRef={headingRef} testId="machines-bar-running" />
      <RightBarSection heading={W.vmsAndContainers} testId="machines-bar-tools">
        {/* Read after the page (plan 3.5): Reading until it lands, then its rows fade in. */}
        <ToolRows tools={tools} failed={toolsFailed} none={W.noTools} pending={MACHINE_WORDS.reading} testId="machines-bar-tool" />
      </RightBarSection>
      <AccountsSection machine={W.thisComputer} {...accounts} busy={busy} testId="machines-bar-accounts" />
      <RightBarSection heading={W.software} testId="machines-bar-software">
        <FormRow label={W.helper} labelTitle={W.sessionHelper} testId="machines-bar-helper">
          <HelperVersion version={helperVersion} testId="machines-version" />
        </FormRow>
        <FormRow label={W.selfTest} testId="machines-bar-self-test">
          <span role="status" aria-live="polite" className="flex items-center gap-2 min-w-0" data-testid="machines-self-test-result">
            {(selfTestRunning || (canSelfTest && selfTest)) && <Dot tone={stTone} label={selfTestRunning ? W.testRunning : selfTest?.ok ? 'Passed' : 'Failed'} />}
            {selfTestRunning
              ? <span>{W.testRunning}</span>
              : !canSelfTest
                // Section 3.4: "Self-test: Not available", and no action, while the helper is not running.
                ? <span style={{ color: 'var(--text-muted)' }}>{MACHINE_REASON_WORDS['self-test-not-available'].line}</span>
                : selfTestJustPassed && selfTest?.ok
                  ? <span>{W.passedNow}</span>
                  : selfTest && (
                    <>
                      <span className="shrink-0">{selfTestAtText(selfTest.ok, '')}<span data-copy="data">{clock(selfTest.at)}</span></span>{' '}
                      {!selfTest.ok && <ReasonLine bare code={selfTest.detailCode === 'self-test-failed' ? null : selfTest.detailCode} data={selfTest.detailData} fallback={selfTest.detailCode ? null : selfTest.detail} testId="machines-self-test-why" />}
                    </>
                  )}
          </span>
          {canSelfTest && (
            <span className="ml-auto">
              <LineButton onClick={onRunSelfTest} disabled={busy} testId="machines-run-self-test">{W.runSelfTest}</LineButton>
            </span>
          )}
        </FormRow>
        {outlivesApp === false && (
          <FormRow label={MACHINE_WORDS.outlivesRow} testId="machines-bar-outlives">
            <span>{MACHINE_WORDS.outlivesNo}</span>
          </FormRow>
        )}
      </RightBarSection>
    </div>
  )
}

/** One harness on another machine: its version, or its reason (no build, not found). */
export interface HarnessRow { provider: ProviderId; version?: string; code?: MachineReasonCode; name: string }

/** One row of a machine's Connection section: a code's "<row>: <line>". */
export interface ConnectionRow { code: MachineReasonCode; title?: string; warn?: boolean }

export function RemoteBar({ name, address, needsCheck, setup, setupHeadingRef, lit, onLitDone, onCopy, rows, tools, toolsAge, busy, checking, accounts, onSignOut, connection, helperVersion, harnesses, lastSeen, tone, stateWord, onCheck, onRename, removing, signedIn, sameComputerListed, onRemoveConfirm, onRemoveKeep, read, onRead, stoppingRead, onStopReadConfirm, onStopReadKeep }: {
  name: string
  address: string
  /** Why it needs a Check, or did not answer: its reason. */
  needsCheck: Reason | null
  /** What its last Check found missing (MACP41 stage 8); null where nothing is, and then the bar has no Setup section. */
  setup: SetupModel | null
  /** MACP41 stage 9: the Setup row to light once (a tab's notice brought the user here), and what to call when it has faded. */
  lit?: SetupNeedId
  onLitDone?: () => void
  /** Its Setup heading: the card's count puts the focus here. */
  setupHeadingRef: React.Ref<HTMLHeadingElement>
  /** Copy command's text, as the table gives it. */
  onCopy: (text: string) => void
  rows: readonly BarSession[]
  /** Its VMs and containers as of its last Check; undefined when that Check
   *  read none (a helper without the tools mode, or a mode that failed). */
  tools: MachineToolsReading | undefined
  /** How old that reading is, when it is not from today ("yesterday"). */
  toolsAge: string | null
  busy: boolean
  checking: boolean
  accounts: BarAccounts
  onSignOut: (row: AccountRow, confirmMachineOwn: boolean) => Promise<'done' | 'confirm'>
  connection: readonly ConnectionRow[]
  helperVersion: string
  harnesses: readonly HarnessRow[]
  lastSeen: string | null
  tone: DotTone
  stateWord: string
  onCheck: () => void
  /** Renames it; false when main refused (the field puts the name back). */
  onRename: (name: string) => Promise<boolean>
  /** Remove asked: 'ask' (the question), 'not-answering' (asked again), or null. */
  removing: 'ask' | 'not-answering' | null
  /** The accounts signed in there (Remove's question names how many). */
  signedIn: number
  /** Another entry is the same computer: Remove signs none of them out. */
  sameComputerListed?: boolean
  onRemoveConfirm: () => void
  onRemoveKeep: () => void
  /** 2.1.3-beta.44: whether its transcripts are read, and the switch; turning it off asks first (stoppingRead). */
  read: boolean
  onRead: (read: boolean) => void
  stoppingRead: boolean
  onStopReadConfirm: () => void
  onStopReadKeep: () => void
}) {
  const [draft, setDraft] = useState(name)
  useOnChange(() => { setDraft(name) }, [name])
  const commit = () => {
    const n = draft.trim()
    if (n === name) return
    // A name main refuses goes back to the machine's name, so the next blur
    // does not send it again.
    void onRename(n).then((ok) => { if (!ok) setDraft(name) })
  }
  return (
    <div data-testid="machines-bar-remote">
      {removing && (
        <RightBarSection testId="machines-bar-remove">
          <Question
            action={MACHINE_ACTIONS.remove}
            name={name}
            confirm={removing === 'not-answering' ? MACHINE_ACTIONS.removeAnyway : MACHINE_ACTIONS.remove}
            line={removing === 'not-answering' ? MACHINE_WORDS.removeUnreachable : undefined}
            more={removing === 'ask' && signedIn > 0 ? (sameComputerListed ? accountsStaySignedInLine : accountsSignedInLine)(signedIn) : undefined}
            onConfirm={onRemoveConfirm}
            onKeep={onRemoveKeep}
            testId="machines-remove-question"
          />
        </RightBarSection>
      )}
      {stoppingRead && (
        <RightBarSection testId="machines-bar-stop-reading">
          <Question action={W.stopReading} name={name} confirm={W.stopReading} line={`Its transcripts and usage are removed from this computer. ${name} keeps its own.`} onConfirm={onStopReadConfirm} onKeep={onStopReadKeep} testId="machines-transcripts-question" />
        </RightBarSection>
      )}
      {needsCheck && (
        <RightBarSection heading={stateWord} testId="machines-bar-needs-check">
          <div className={`flex ${needsCheck.wrap ? 'items-start' : 'items-center'} gap-2 min-w-0`}>
            {needsCheck.seen !== undefined
              ? <span className="min-w-0 truncate text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }} data-testid="machines-bar-needs-check-line"><span>{lastCheckLine('').trim()} </span><span data-copy="data">{needsCheck.seen}</span></span>
              : <ReasonLine code={needsCheck.code} data={needsCheck.data} fallback={needsCheck.text} tone="secondary" wrap={needsCheck.wrap} testId="machines-bar-needs-check-line" />}
            <span className="ml-auto">
              <LineButton onClick={onCheck} disabled={busy || checking} aria-label={`${MACHINE_ACTIONS.check} ${name}`} testId="machines-bar-needs-check-button">{MACHINE_ACTIONS.check}</LineButton>
            </span>
          </div>
        </RightBarSection>
      )}
      {setup && <SetupSection model={setup} name={name} busy={busy} checking={checking} onCheck={onCheck} onCopy={onCopy} headingRef={setupHeadingRef} lit={lit} onLitDone={onLitDone} />}
      <RightBarSection testId="machines-bar-identity">
        <FormRow label={W.name} htmlFor="machines-bar-name" input>
          <input
            id="machines-bar-name"
            value={draft}
            maxLength={REMOTE_MACHINE_NAME_MAX}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); commit() }
              else if (e.key === 'Escape' && draft !== name) { e.preventDefault(); setDraft(name) }
            }}
            onBlur={commit}
            className="w-full h-8 px-2.5 rounded-[8px] border text-[12.5px] outline-none focus-ring"
            style={{ borderColor: 'var(--border-strong)', background: 'var(--surface-base)', color: 'var(--text-primary)' }}
            data-testid="machines-bar-name"
          />
        </FormRow>
        <FormRow label={W.address} testId="machines-bar-address">
          <span className="min-w-0 truncate font-mono text-[11px]" title={address} data-copy="data">{address}</span>
        </FormRow>
        <FormRow label={W.transcripts} wrap testId="machines-bar-transcripts-row">
          <ToggleSwitch label={W.transcripts} state={read ? 'on' : 'off'} onToggle={() => onRead(!read)} testId="machines-bar-transcripts" />
        </FormRow>
      </RightBarSection>
      <RunningSection machine={name} rows={rows} empty={MACHINE_WORDS.noSessions} busy={busy} testId="machines-bar-running" />
      <RightBarSection heading={W.vmsAndContainers} aside={tools && toolsAge ? <span data-testid="machines-bar-tools-age">{checkedLine('').trim()} <span data-copy="data">{toolsAge}</span></span> : undefined} testId="machines-bar-tools">
        {tools
          ? <ToolRows tools={tools.tools} none={W.noTools} testId="machines-bar-tool" />
          : <p className="text-[12px] leading-5 min-h-6" style={{ color: 'var(--text-muted)' }} data-testid="machines-bar-tool-not-read">{MACHINE_WORDS.notRead}</p>}
      </RightBarSection>
      <AccountsSection machine={name} {...accounts} onSignOut={onSignOut} busy={busy} testId="machines-bar-accounts" />
      {connection.length > 0 && (
        <RightBarSection heading={W.connection} testId="machines-bar-connection">
          {connection.map((c) => {
            const w = MACHINE_REASON_WORDS[c.code]
            return (
              <FormRow key={c.code} label={w.row ?? W.connection} testId={`machines-bar-connection-${c.code}`}>
                <span title={c.title} style={{ color: c.warn ? 'var(--status-warning)' : undefined }} data-reason="code">{w.line}</span>
                {w.action && <span className="ml-auto"><LineButton onClick={onCheck} disabled={busy || checking} testId={`machines-bar-connection-${c.code}-action`}>{w.action}</LineButton></span>}
              </FormRow>
            )
          })}
        </RightBarSection>
      )}
      <RightBarSection heading={W.software} testId="machines-bar-software">
        <FormRow label={W.helper} labelTitle={W.sessionHelper} testId="machines-bar-helper">
          <HelperVersion version={helperVersion} />
        </FormRow>
        {harnesses.map((h) => (
          <FormRow key={h.provider} label={<HarnessMark provider={h.provider} />} testId={`machines-bar-harness-${h.provider}`}>
            {h.version
              ? <span data-copy="data">{h.version}</span>
              : <span style={{ color: 'var(--text-muted)' }} data-reason="code">{h.code ? MACHINE_REASON_WORDS[h.code].line : MACHINE_WORDS.notRead}</span>}
          </FormRow>
        ))}
        <FormRow label={W.lastSeen} testId="machines-bar-seen">
          <Dot tone={tone} label={stateWord} />
          <span data-copy="data">{lastSeen ?? MACHINE_WORDS.notRead}</span>
          <span className="ml-auto">
            <LineButton onClick={onCheck} disabled={busy || checking} aria-label={`${MACHINE_ACTIONS.check} ${name}`} testId="machines-bar-check">{checking ? W.checking : MACHINE_ACTIONS.check}</LineButton>
          </span>
        </FormRow>
      </RightBarSection>
    </div>
  )
}
