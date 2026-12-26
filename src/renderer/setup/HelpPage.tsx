// Page 5 of the setup, "There is a lot more" (2.1.3-beta.45, the approved drawing): Ask Conductor first, where a
// question is answered in place (components/ask/AskBox.tsx), then the Feature Guide. Nothing has to be done here.
import React, { useMemo, useRef } from 'react'
import { AskBox } from '../components/ask/AskBox'
import { HarnessPill, harnessName } from '../components/sidebar/Badges'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import askMarkUrl from '../assets/aicc-code-conductor.svg'
import { ASK_LABEL } from '../lib/askConductor'
import { useAskConductorChoiceShown, useAskConductorProvider } from '../lib/askConductorGate'
import { trainingSteps } from '../training-steps'
import { SetupPage } from './SetupPage'

/** Four of the guide's own cards, each with the short words and the picture the drawing has for it. */
const CARDS: ReadonlyArray<{ title: string; say: string; shot: React.ReactNode }> = [
  {
    title: 'Agent Canvas', say: 'A review surface for anything visual the agent makes.',
    shot: <><rect x="9.5" y="11.5" width="41" height="31" rx="3" className="t-b" /><rect x="14" y="17" width="19" height="3.5" rx="1.75" className="t-f" /><rect x="14" y="24" width="27" height="2.5" rx="1.25" className="t-l" /><rect x="14" y="32" width="14" height="6" rx="2" className="t-brand" /><circle cx="31" cy="31" r="4.5" className="t-peach" /></>,
  },
  {
    title: 'Machines', say: 'Every machine as a card.',
    shot: (
      <>
        {[[9.5, 11.5, 14], [32.5, 11.5, 37], [9.5, 29.5, 14], [32.5, 29.5, 37]].map(([x, y, cx]) => (
          <React.Fragment key={`${x}-${y}`}><rect x={x} y={y} width="18" height="13" rx="2.5" className="t-b" /><circle cx={cx} cy={y + 4.5} r="1.6" className="t-ok" /><rect x={x + 3} y={y + 8} width="10" height="2" rx="1" className="t-l" /></React.Fragment>
        ))}
      </>
    ),
  },
  {
    title: 'Snap Screenshot', say: 'Capture a region of any screen.',
    shot: <><rect x="9.5" y="11.5" width="41" height="31" rx="3" className="t-b" /><rect x="18.5" y="18.5" width="24" height="17" rx="1" className="t-crop" /><path d="M15 18.5h3.5V15M46 18.5h-3.5V15M15 35.5h3.5V39M46 35.5h-3.5V39" className="t-acc" /></>,
  },
  {
    title: 'Tokenomics', say: 'Track every dollar Claude and Codex cost you.',
    shot: <><rect x="9.5" y="11.5" width="41" height="31" rx="3" className="t-b" /><rect x="12.5" y="26" width="5" height="12" rx="1.2" className="t-l" /><rect x="20" y="31" width="5" height="7" rx="1.2" className="t-l" /><rect x="27.5" y="22" width="5" height="16" rx="1.2" className="t-l" /><rect x="35" y="28" width="5" height="10" rx="1.2" className="t-l" /><rect x="42.5" y="18" width="5" height="20" rx="1.2" className="t-brand" /></>,
  },
]

/** "since 2.1", as the guide's own chip says it, from the card's version. */
function since(title: string): string | null {
  const version = trainingSteps.find((s) => s.title === title)?.sinceVersion
  return version ? `since ${version.split('.').slice(0, 2).join('.')}` : null
}

const Map = ({ lit }: { lit: 'ask' | 'guide' }) => (
  <svg className="setup-hl-map" viewBox="0 0 54 38" aria-hidden="true" focusable="false">
    <rect x=".75" y=".75" width="52.5" height="36.5" rx="5" className="m-win" />
    <path d="M18.5 1v36" className="m-line" />
    {lit === 'guide' && <path d="M1 8.5h17.5" className="m-line" />}
    {lit === 'ask'
      ? <rect x="3.5" y="28" width="12.5" height="6" rx="2" className="m-lit" />
      : <rect x="11.5" y="2.6" width="5" height="4.4" rx="1.4" className="m-lit" />}
  </svg>
)

export interface HelpPageProps {
  step: number
  steps: number
  onNext: () => void
  onBack?: () => void
}

export function HelpPage({ step, steps, onNext, onBack }: HelpPageProps) {
  const askRef = useRef<HTMLDivElement>(null)
  const choice = useAskConductorChoiceShown()
  const provider = useAskConductorProvider()
  // The assistant's full name, as its package gives it.
  const fullName = useProviderAccountsStore((s) => s.snapshot?.providers.find((p) => p.providerId === provider)?.displayName)
  // The page opens with the cursor in the field, where the box draws it.
  const focusRef = useMemo(() => ({ get current() { return askRef.current?.querySelector<HTMLInputElement>('[data-testid="ask-input"]') ?? null } }), [])
  return (
    <SetupPage
      id="help" heading="There is a lot more" line="You do not have to learn it. Ask."
      step={step} steps={steps} onNext={onNext} onBack={onBack} focusRef={focusRef} wide
    >
      <div className="setup-hl">
        <section className="setup-hl-ask" aria-labelledby="setup-ask-title">
          <div className="setup-hl-head">
            <span className="setup-hl-dock">
              <button type="button" className="ask fcard focus-ring" data-testid="setup-help-ask-card" onClick={() => focusRef.current?.focus()}>
                <span className="ask-mark" aria-hidden="true" style={{ backgroundImage: `url("${askMarkUrl}")`, backgroundPosition: 'center', backgroundSize: 'contain', backgroundRepeat: 'no-repeat' }} />
                <span className="ask-t">{ASK_LABEL}</span>
                {choice && provider && <span className="ask-h"><HarnessPill harness={provider} mark label={`Runs on ${fullName ?? harnessName(provider)}`} /></span>}
              </button>
            </span>
            <span className="setup-hl-where"><Map lit="ask" /><span>Foot of the sidebar</span></span>
          </div>
          <h2 className="setup-hl-verb" id="setup-ask-title">Ask a question</h2>
          <p className="setup-hl-what">It answers from this app&apos;s own guide.</p>
          <div ref={askRef} className="setup-hl-box"><AskBox place="setup" /></div>
        </section>
        <section className="setup-hl-guide" aria-labelledby="setup-guide-title">
          <div className="setup-hl-head">
            <span className="setup-hl-gbtn" role="img" aria-label="The Feature Guide's button">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
            </span>
            <span className="setup-hl-gname">Feature Guide</span>
            <span className="setup-hl-where"><Map lit="guide" /><span>Top of the sidebar</span></span>
          </div>
          <h2 className="setup-hl-verb" id="setup-guide-title">Browse every feature</h2>
          <p className="setup-hl-what">One card for each.</p>
          <div className="setup-hl-cards" role="img" aria-label={`Four of its cards: ${CARDS.map((c) => c.title).join(', ')}`}>
            {CARDS.map((c) => (
              <span key={c.title} className="setup-fgc">
                <span className="setup-fgc-shot"><svg viewBox="0 0 60 54" aria-hidden="true" focusable="false">{c.shot}</svg></span>
                <span className="setup-fgc-m">
                  <span className="setup-fgc-t"><b>{c.title}</b>{since(c.title) && <em>{since(c.title)}</em>}</span>
                  <span className="setup-fgc-s">{c.say}</span>
                </span>
              </span>
            ))}
          </div>
        </section>
      </div>
    </SetupPage>
  )
}
