// Page 2 of the setup, "Your sessions" (2.1.3-beta.45, the approved drawing): a saved config becomes a running
// session, and the marks of a card, drawn with the app's own card, pill and saved row from plain values. It is all
// shown and nothing is asked; the pictures are still.
import React from 'react'
import { CardStatePill, HarnessGlyph, rgbChannels, type CardConn, type CardState } from '../components/sidebar/Badges'
import SessionCardPart from '../parts/SessionCardPart'
import { SetupPage } from './SetupPage'

/** The assistant the example cards are drawn with: a picture of the app, not a choice. */
const EXAMPLE_HARNESS = 'claude'
const EXAMPLE_ACCOUNT = { name: 'jane@example.com', color: 'var(--status-success)' }
const EXAMPLE_MODEL = 'Opus 5.6'

interface Example { name: string; state: CardState; conn: CardConn; machine: string; color: string; contextPercent: number; title: string; say: string; where?: string }

const NEEDS_YOU: Example = { name: 'Checkout flow', state: 'waiting', conn: 'local', machine: 'Local', color: '#c071e0', contextPercent: 38, title: 'Needs you', say: 'it asked, or it finished' }
const OTHERS: readonly Example[] = [
  { name: 'API tests', state: 'working', conn: 'local', machine: 'Local', color: '#6ea8fe', contextPercent: 61, title: 'Working', say: 'busy now' },
  { name: 'Docs site', state: 'idle', conn: 'local', machine: 'Local', color: '#e8915c', contextPercent: 12, title: 'Idle', say: 'ready for you' },
  { name: 'Billing export', state: 'ended', conn: 'local', machine: 'Local', color: '#5ec9a4', contextPercent: 74, title: 'Ended', say: 'its program stopped' },
  { name: 'Search index', state: 'disconnected', conn: 'helper', machine: 'Build server', color: '#9a8cf0', contextPercent: 47, title: 'Disconnected', say: 'lost its machine', where: 'Another machine over SSH' },
]

const card = (e: Example, uxId: string) => (
  <SessionCardPart
    name={e.name} state={e.state} conn={e.conn} machine={e.machine} harness={EXAMPLE_HARNESS} color={e.color}
    label={`A session card: ${e.name}, ${e.title.toLowerCase()}`} contextPercent={e.contextPercent} account={EXAMPLE_ACCOUNT}
    model={EXAMPLE_MODEL} effort="high" uxId={uxId} where={e.where}
  />
)

const mark = (e: Example, hero: boolean) => (
  <div className={hero ? 'setup-bm hero' : 'setup-bm'}>
    <span className="setup-bm-pill"><CardStatePill conn={e.conn} state={e.state} where={e.where} /></span>
    <span className="setup-bm-t"><strong>{e.title}</strong><span>{e.say}</span></span>
  </div>
)

export interface SessionsPageProps { step: number; steps: number; onNext: () => void; onBack?: () => void }

export function SessionsPage({ step, steps, onNext, onBack }: SessionsPageProps) {
  return (
    <SetupPage id="sessions" heading="Your sessions" step={step} steps={steps} onNext={onNext} onBack={onBack} wide>
      <div className="setup-ss">
        <div className="setup-ss-hero">
          <div className="setup-ss-from">
            <span className="setup-ss-lab">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="20" y2="17" /></g><g fill="currentColor"><circle cx="9" cy="7" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="8" cy="17" r="1.6" /></g></svg>
              <span>Saved config</span>
            </span>
            <span className="setup-zoom">
              <span className="q2-row" role="img" aria-label="Checkout flow, a saved config" data-harness={EXAMPLE_HARNESS} style={{ ['--own' as string]: `rgb(${rgbChannels(NEEDS_YOU.color).split(' ').join(',')})` } as React.CSSProperties}>
                <span className="sv-dot" />
                <span className="q2-lead"><span className="q2-face q2-logo"><HarnessGlyph harness={EXAMPLE_HARNESS} /></span></span>
                <span className="q2-name">{NEEDS_YOU.name}</span>
              </span>
            </span>
          </div>
          <span className="setup-ss-arrow" aria-hidden="true">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v15" /><polyline points="6 13 12 19 18 13" /></g></svg>
          </span>
          <div className="setup-ss-to">
            <span className="setup-ss-lab">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l2 6 4-14 2 8h6" /></svg>
              <span>Running</span>
            </span>
            <span className="setup-zoom">{card(NEEDS_YOU, 'setup-sessions-needs-you-card')}</span>
          </div>
          <div className="setup-ss-now">
            {mark(NEEDS_YOU, true)}
            <p className="setup-ss-here">This computer</p>
            <p className="setup-ss-glow">A question glows until answered, a finished reply until opened.</p>
          </div>
        </div>
        <div className="setup-ss-rest">
          {OTHERS.map((e) => (
            <div key={e.name} className="setup-ss-tile">
              {mark(e, false)}
              {card(e, `setup-sessions-${e.state}-card`)}
            </div>
          ))}
        </div>
      </div>
      <p className="setup-ss-close">Close a tab to end its session. Close the app, and you can bring sessions back next time.</p>
    </SetupPage>
  )
}
