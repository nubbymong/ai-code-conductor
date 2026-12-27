/**
 * AskCardPart - the Ask Conductor card at the foot of the sidebar, as a picture (2.1.3-beta.45, after an update).
 * The dock's own classes, mark and name; the dock starts a session and this part does not.
 */
import React from 'react'
import { ASK_LABEL } from '../lib/askConductor'
import askMarkUrl from '../assets/aicc-code-conductor.svg'

export default function AskCardPart() {
  return (
    <div className="dock" aria-hidden="true" data-testid="ask-card-part">
      <span className="ask fcard">
        <img src={askMarkUrl} alt="" className="ask-mark" />
        <span className="ask-t">{ASK_LABEL}</span>
      </span>
    </div>
  )
}
