import { BrandMark } from '../components/BrandMark'

const CHECK = String.fromCodePoint(0x2713)

// The flow's last page. Its button settles the flow (stamp completion + retire
// legacy popups) via the harness's onDone and reveals the app. There is no
// config write here — the first config is created through the real config
// editor once the app is revealed.
export function FinishStep({ onSkip }: { onSkip: () => void }) {
  return (
    <>
      <div className="hero">
        <BrandMark className="mark" />
        <h1 className="word">You're all set</h1>
        <div className="sub">AI Code Conductor</div>
        <p className="lede">Everything you chose is saved and running.</p>
        <p className="setup">Need a refresher later? The Feature Guide button in the sidebar explains every feature.</p>
        <div className="privacy">
          <span className="lock">{CHECK}</span>
          <span>Every choice here can be changed in Settings whenever you like.</span>
        </div>
      </div>
      {/* On the RIGHT, where every page's way forward is. */}
      <div className="foot foot-finish">
        <button className="skip" onClick={onSkip} type="button">Skip to the app</button>
      </div>
    </>
  )
}
