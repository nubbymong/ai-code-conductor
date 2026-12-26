// Stand-ins for the onboarding pages, for tests that drive the REAL harness
// (OnboardingHarness) and care about which pages it walks, not what each page
// shows. Each renders its id and the buttons the harness hands it.
import React from 'react'

type Nav = { onNext?: () => void; onBack?: () => void }

export function stub(id: string) {
  return function StubPage(props: Nav) {
    return (
      <div data-testid="page" data-page={id}>
        <button type="button" data-testid="stub-next" onClick={() => props.onNext?.()}>Next</button>
        {props.onBack && <button type="button" data-testid="stub-back" onClick={() => props.onBack?.()}>Back</button>}
      </div>
    )
  }
}

/** Codex setup, reduced to the harness contract it uses: step aside for a
 *  terminal, see each return, and a Back only when the harness gives one. */
export function CodexSetupStub(props: Nav & { stepAside: () => void; returns: number }) {
  return (
    <div data-testid="page" data-page="codexSetup" data-returns={props.returns}>
      <button type="button" data-testid="stub-next" onClick={() => props.onNext?.()}>Next</button>
      {props.onBack && <button type="button" data-testid="stub-back" onClick={() => props.onBack?.()}>Back</button>}
      <button type="button" data-testid="stub-step-aside" onClick={props.stepAside}>Run</button>
    </div>
  )
}
