// Page 1 of the setup, "Your assistants" (2.1.3-beta.45, the approved drawing). One row for each package; Next holds
// until one assistant is ready, and leaving the page saves which are on (save-provider-choice.ts).
import React, { useEffect, useState } from 'react'
import { APP_NAME } from '../../shared/app-name'
import { providerView, useProviderAccountsStore } from '../stores/providerAccountsStore'
import { saveSwitchedOn } from '../onboarding/save-provider-choice'
import { AddProviderAccountDialog } from '../components/settings/accounts/AddProviderAccountDialog'
import { SetupPage } from './SetupPage'
import { AssistantRow } from './AssistantRow'
import { SKIP_FOR_NOW_OFFERED, SKIP_FOR_NOW_WORD } from './skip-for-now'
import { unansweredIds, underWayIds } from './assistant-row'
import type { Assistants } from './useAssistants'

/** "A", "A and B", "A, B and C". */
export function joined(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** The line under the heading: what the page still needs, and what can wait. */
export function needLine(ready: number, installed: boolean, total: number): { need: string; rest: string } {
  const later = total > 2 ? 'the others' : 'the other'
  if (ready === 0) return { need: installed ? 'Sign in with your account.' : 'Install one and sign in with your account.', rest: ` You can add ${later} later.` }
  if (ready < total) return { need: ready === 1 ? 'One is ready, and one is enough.' : `${ready} are ready, and one is enough.`, rest: ` You can add ${later} now or later.` }
  return { need: total === 2 ? 'Both are ready.' : total === 1 ? 'It is ready.' : 'All are ready.', rest: '' }
}

export interface AssistantsPageProps {
  assistants: Assistants
  step: number
  steps: number
  onNext: () => void
  onBack?: () => void
  /** Goes on without a first session. Shown only while Skip for now is offered. */
  onSkip?: () => void
}

export function AssistantsPage({ assistants, step, steps, onNext, onBack, onSkip }: AssistantsPageProps) {
  const { rows, ready } = assistants
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const [asked, setAsked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | undefined>(undefined)
  const held = ready.length === 0
  const installed = rows.some((r) => r.view.found || r.view.state === 'signin' || r.view.state === 'nopath' || r.view.state === 'signing-in' || r.view.state === 'adding')
  const text = needLine(ready.length, installed, rows.length)

  // A button that went with its row's work leaves the focus nowhere: it goes to the main button.
  useEffect(() => {
    if (ready.length === 0 || document.activeElement !== document.body) return
    document.querySelector<HTMLButtonElement>('[data-testid="setup-next"]')?.focus()
  }, [ready.length])

  const askWhy = () => {
    setAsked(true)
    document.querySelector<HTMLButtonElement>('.setup-arow .setup-act')?.focus()
  }

  const next = async () => {
    if (saving) return
    setSaving(true)
    setProblem(undefined)
    const r = await saveSwitchedOn(rows.map((x) => x.id), new Set(ready), underWayIds(rows), unansweredIds(rows))
    setSaving(false)
    if (!r.ok) { setProblem(r.message); return }
    onNext()
  }

  return (
    <>
      <SetupPage
        id="assistants" heading="Your assistants" brand step={step} steps={steps}
        onBack={onBack} onNext={() => { void next() }} held={held} onHeldPress={askWhy}
        underNext={SKIP_FOR_NOW_OFFERED && onSkip && (
          <button type="button" className="setup-quiet" data-testid="setup-skip" onClick={onSkip}>{SKIP_FOR_NOW_WORD}</button>
        )}
        line={(
          <>
            {APP_NAME} runs {joined(rows.map((r) => r.name))} side by side.<br />
            <span className={asked && held ? 'why-on' : undefined} data-testid="setup-assistants-need">{text.need}</span>
            <span data-testid="setup-assistants-other">{text.rest}</span>
          </>
        )}
      >
        {rows.map((row) => (
          <AssistantRow
            key={row.id} row={row} provider={providerView(snapshot, row.id)}
            onPress={() => { setAsked(false); if (row.view.action) assistants.press(row.id, row.view.action.do) }}
            onSignIn={() => { setAsked(false); assistants.press(row.id, 'sign-in') }}
            onStop={() => assistants.stop(row.id)}
            onWay={(method) => assistants.way(row.id, method)}
          />
        ))}
        {problem && <p className="setup-problem" role="alert" data-testid="setup-assistants-problem">{problem}</p>}
      </SetupPage>
      {assistants.dialog && (
        <AddProviderAccountDialog provider={assistants.dialog.provider} initialMethod={assistants.dialog.method} overlayZ="z-[110]" onClose={assistants.closeDialog} />
      )}
    </>
  )
}
