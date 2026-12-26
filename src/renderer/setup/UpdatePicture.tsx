// Page 1's picture (2.1.3-beta.45, the approved drawing): the app's own window drawn from its own parts (the session
// card, the status strip), and the chosen line's part lifted out of it. Nothing here can be pressed: it is a picture,
// with demo names only. The one thing it takes from the app is this computer's name, from the settings.
import React from 'react'
import SessionCardPart from '../parts/SessionCardPart'
import StatusLinePart from '../parts/StatusLinePart'
import { APP_NAME } from '../../shared/app-name'
import { useSettingsStore } from '../stores/settingsStore'
import type { Harness } from '../components/sidebar/Badges'
import type { Pick, PickId } from './update-words'

const lifted = (on: boolean): { 'data-lifted'?: 'true' } => (on ? { 'data-lifted': 'true' } : {})

/** The demo cards. `as` names the harness a card shows while a line is lit, where it differs. */
const CARDS: ReadonlyArray<{ name: string; state: 'waiting' | 'working' | 'idle'; color: string; pct: number; label: string; harness: Harness; as?: Partial<Record<PickId, Harness>> }> = [
  { name: 'Checkout flow', state: 'waiting', color: '#89b4fa', pct: 42, label: 'Checkout flow, waiting for you', harness: 'claude', as: { away: 'codex' } },
  { name: 'API tests', state: 'working', color: '#a6e3a1', pct: 18, label: 'API tests, working', harness: 'claude' },
  { name: 'Docs site', state: 'idle', color: '#f9e2af', pct: 61, label: 'Docs site, idle', harness: 'claude' },
]

function Head({ title, machine, on }: { title: string; machine: string; on: boolean }) {
  return (
    <div className="up-head" {...lifted(on)}>
      <b>{title}</b>
      <span className="up-cap">Local <em>{machine}</em></span>
    </div>
  )
}

function FrontView({ pick, computer }: { pick: PickId; computer: string }) {
  return (
    <>
      <Head title="Checkout flow" machine={computer} on={pick === 'here'} />
      <div className="up-term">
        <div>&gt; add the delivery step to checkout</div>
        <div>&bull; Added DeliveryStep and its tests.</div>
        <div className="up-ask" {...lifted(pick === 'needs')}>
          <b>Run the test suite?</b>
          <span>1. Yes&nbsp;&nbsp;2. No</span>
        </div>
      </div>
      {pick === 'switch' && (
        <div className="up-switch" data-lifted="true">
          {[['Work', 62], ['Home', 18]].map(([name, pct]) => (
            <div key={name} className="up-acct"><span>{name}</span><span className="up-track"><i style={{ width: `${pct}%` }} /></span><span>{pct}% this week</span></div>
          ))}
        </div>
      )}
      <StatusLinePart
        label="The status line of Checkout flow" account={{ name: 'Work', color: '#89b4fa' }} figure="84k / 200k" contextPercent={42}
        meters={[{ label: '5h', percent: 31 }, { label: 'week', percent: 62 }]} controls={['Sonnet', 'High']}
      />
      {pick === 'back' && (
        <div className="up-cover" data-lifted="true">
          <b>Restoring sessions</b>
          <span>6 of 6 sessions back</span>
        </div>
      )}
    </>
  )
}

function MachinesView() {
  return (
    <>
      <div className="up-head"><b>Machines</b></div>
      <div className="up-machine" data-lifted="true">
        <b>build-server</b>
        <span className="up-mut">Linux &middot; jane@build-server.example.com</span>
        <div className="up-row">Search index <span className="up-mut">Working</span></div>
        <div className="up-row">Deploy scripts <span className="up-mut">Idle</span></div>
      </div>
    </>
  )
}

function AwayView() {
  return (
    <>
      <div className="up-head"><b>Release notes</b><span className="up-cap">SSH <em>build-server</em></span></div>
      <div className="up-term" data-lifted="true">
        <div>&#8250; write the release notes from the merged changes</div>
        <div>&bull; Read 31 merged changes.</div>
        <div className="up-mut">&bull; Checking 14 links&hellip;</div>
      </div>
      <StatusLinePart
        label="The status line of a Codex session" account={{ name: 'Team', color: '#cba6f7' }} figure="31k / 400k" contextPercent={8}
        meters={[{ label: '5h', percent: 12 }]} controls={['GPT', 'Medium']}
      />
    </>
  )
}

export function UpdatePicture({ pick }: { pick: Pick | undefined }) {
  const computer = useSettingsStore((s) => s.settings.localMachineName).trim() || 'STUDIO-PC'
  const id: PickId = pick?.id ?? 'needs'
  // The lines with a view of their own; every other line is shown on the front view.
  const view: Partial<Record<PickId, React.ReactNode>> = { machines: <MachinesView />, away: <AwayView /> }
  return (
    <div className="up-pic" role="img" aria-label={pick?.say ?? 'The app'} data-testid="update-picture" data-part={id}>
      <div className="up-app" aria-hidden="true" inert>
        <div className="up-title">{APP_NAME}</div>
        <div className="up-body">
          <div className="up-side">
            {CARDS.map((c, i) => (
              <div key={c.name} {...lifted(id === 'needs' && i === 0)}>
                <SessionCardPart
                  name={c.name} state={c.state} conn="local" machine="Local" harness={c.as?.[id] ?? c.harness}
                  color={c.color} label={c.label} contextPercent={c.pct}
                />
              </div>
            ))}
          </div>
          <div className="up-main">
            {view[id] ?? <FrontView pick={id} computer={computer} />}
          </div>
        </div>
      </div>
    </div>
  )
}
