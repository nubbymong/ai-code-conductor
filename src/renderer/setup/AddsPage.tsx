// Page 3 of the setup, "What the app adds" (2.1.3-beta.45, the approved drawing): the status line under a session,
// the agent tools and the Agent Canvas, then that the assistants' own settings stay as they are. All shown, nothing
// asked. The assistants' names and marks come from their packages.
import React from 'react'
import { HarnessGlyph } from '../components/sidebar/Badges'
import StatusLinePart from '../parts/StatusLinePart'
import { joined } from './AssistantsPage'
import { SetupPage } from './SetupPage'

export interface AddsPageProps {
  /** The assistants, in the order of their packages. */
  assistants: ReadonlyArray<{ id: string; name: string }>
  step: number
  steps: number
  onNext: () => void
  onBack?: () => void
}

const Mark = ({ id }: { id: string }) => (
  <span className="setup-pmark" data-harness={id} aria-hidden="true"><HarnessGlyph harness={id} /></span>
)

export function AddsPage({ assistants, step, steps, onNext, onBack }: AddsPageProps) {
  const [first, second] = assistants
  const names = joined(assistants.map((a) => a.name))
  return (
    <SetupPage id="adds" heading="What the app adds" headingMark step={step} steps={steps} onNext={onNext} onBack={onBack} wide>
      <div className="setup-ad">
        <div className="setup-ad-item setup-ad-hero">
          <div className="setup-sv">
            <div className="setup-term" aria-hidden="true">
              <div className="setup-term-rule" />
              <div className="setup-term-line">&gt; <span className="setup-caret" /></div>
              <div className="setup-term-rule" />
              <div className="setup-term-line setup-term-mut">{'  ? for shortcuts'}</div>
            </div>
            <StatusLinePart
              label="A session's terminal with the status line under it: the account, the context, the 5-hour and weekly limits, then model and effort"
              account={{ name: 'jane@example.com', color: 'var(--status-success)' }}
              figure="380k / 1.0m" contextPercent={38}
              meters={[{ label: '5h', percent: 12 }, { label: 'Weekly', percent: 31 }]}
              controls={['Opus 5.6', 'High', 'Compact', 'Restart']}
            />
          </div>
          <p className="setup-ad-cap"><b>Status line</b><span>Account, context and limits, live.</span></p>
        </div>
        <div className="setup-ad-two">
          <div className="setup-ad-item">
            <div className="setup-at" role="img" aria-label={first && second ? `${first.name} asks ${second.name} for a review, and a session reads a web page` : 'A session reads a web page'}>
              <div className="setup-at-ask" aria-hidden="true">
                {first && <Mark id={first.id} />}
                {second && (
                  <>
                    <span className="setup-at-wire">
                      <span className="setup-at-diff"><i /><i /><i /></span>
                      <span className="setup-at-line" />
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12h15" /><polyline points="13 6 19 12 13 18" /></g></svg>
                    </span>
                    <Mark id={second.id} />
                    <span className="setup-at-ok"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polyline fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" points="20 6 9 17 4 12" /></svg></span>
                  </>
                )}
              </div>
              <div className="setup-at-web" aria-hidden="true">
                <div className="setup-at-bar"><i /><i /><i /><span className="setup-at-url"><b /></span></div>
                <div className="setup-at-page"><span className="setup-at-h" /><span className="setup-at-p" /><span className="setup-at-p s" /><span className="setup-at-b" /></div>
                <span className="setup-at-cur"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" stroke="#0a0e13" strokeWidth="1.2" strokeLinejoin="round" d="M5 3l14 8.2-6.2 1.6L9.9 19z" /></svg></span>
              </div>
            </div>
            <p className="setup-ad-cap"><b>Agent tools</b><span>A browser. With both assistants, one reviews the other.</span></p>
          </div>
          <div className="setup-ad-item">
            <div className="setup-cv" role="img" aria-label="A mockup on the Agent Canvas, with a note pinned to its button">
              <div className="setup-cv-page" aria-hidden="true">
                <div className="setup-cv-nav"><i /><span /><span /></div>
                <div className="setup-cv-body"><span className="setup-cv-h" /><span className="setup-cv-p" /><span className="setup-cv-p s" /><span className="setup-cv-btn"><span className="setup-cv-pin">1</span></span></div>
              </div>
              <div className="setup-cv-note" aria-hidden="true"><span className="setup-cv-pin">1</span><span className="setup-cv-note-t">Make this bigger</span></div>
            </div>
            <p className="setup-ad-cap"><b>Agent Canvas</b><span>The assistant shows a mockup. You pin notes on it.</span></p>
          </div>
        </div>
        <p className="setup-ad-own">
          {assistants.map((a) => <Mark key={a.id} id={a.id} />)}
          <span>Your own {names} settings stay as they are.</span>
        </p>
      </div>
    </SetupPage>
  )
}
