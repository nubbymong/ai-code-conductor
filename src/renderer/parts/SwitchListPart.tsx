/**
 * SwitchListPart - the Switch account list as a picture (2.1.3-beta.45, after an update): the accounts not in use and the one in use, each with the
 * share of its week used and the hours to its reset.
 *
 * The list's own classes (sw, sw-gh, sw-row) and its own row pieces (the tick, the colour dot, the share pill, the hours). The menu reads the accounts
 * and switches a session; this part takes rows and switches nothing.
 */
import React from 'react'
import { ResetHours, RowDot, RowTick, SharePill } from '../components/switch-account/SwitchRows'
import { switchBand } from '../components/switch-account/model'
import { COL_RESETS_IN, COL_USED_WEEK, IN_USE, NOT_IN_USE } from '../components/accounts/words'

export interface SwitchPartRow {
  name: string
  /** Primary, or nothing. */
  role?: string
  colour: string
  /** Share of the week used, in percent. */
  used: number
  /** Hours to the reset. */
  hours: number
  /** The account this session is on: ticked. */
  current?: boolean
}

function Row({ row }: { row: SwitchPartRow }) {
  const figures = { used: row.used, approx: false, band: switchBand(row.used), usedTitle: '', hours: row.hours, hoursTitle: '' }
  return (
    <span className="sw-row" data-action={row.current ? 'current' : 'switch'} aria-current={row.current ? 'true' : undefined} data-row={row.name}>
      <span className="sw-mark"><RowTick on={!!row.current} colour={row.colour} big /></span>
      <RowDot colour={row.colour} big />
      <span className="sw-name">
        <span className="sw-n">{row.name}</span>
        {row.role && <span className="sw-role">{row.role}</span>}
      </span>
      <span />
      <SharePill row={figures} big />
      <ResetHours row={figures} />
    </span>
  )
}

export default function SwitchListPart({ free, used, width }: { free: readonly SwitchPartRow[]; used: readonly SwitchPartRow[]; width?: number }) {
  return (
    <div className="sw" style={{ position: 'relative', zIndex: 'auto', width: width ?? 400 }} aria-hidden="true" data-testid="switch-list-part">
      <div className="sw-body">
        <div className="sw-scroll">
          <div>
            <div className="sw-gh">
              <span className="sw-gh-n">{NOT_IN_USE}</span>
              <span className="sw-col">{COL_USED_WEEK}</span><span className="sw-col">{COL_RESETS_IN}</span>
            </div>
            {free.map((r) => <Row key={r.name} row={r} />)}
          </div>
          <div className="sw-sep" />
          <div>
            <div className="sw-gh"><span className="sw-gh-n">{IN_USE}</span></div>
            {used.map((r) => <Row key={r.name} row={r} />)}
          </div>
        </div>
      </div>
    </div>
  )
}
