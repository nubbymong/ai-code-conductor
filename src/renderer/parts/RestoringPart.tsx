/**
 * RestoringPart - the Restoring cover as a picture (2.1.3-beta.45, after an update): the mark, the word, the number and every session ticked.
 *
 * It is the cover's own waiting part (WaitCover) over the cover's own tray and chips (rs-cover, rs-tray, sc-chip, ChipBody, EndMark), in the state
 * the cover ends in, and it does not fade in (settled): a picture holds still. RestoringCover reads the sessions and the run; this part takes names.
 */
import React from 'react'
import { WaitCover } from '../components/ui/Waiting'
import { ChipBody, EndMark } from '../components/SessionChips'
import { RESTORING_WORDS, trayColumns } from '../components/RestoringCover'
import type { ProviderId } from '../../shared/types'

export interface RestoringPartChip {
  name: string
  machine: string
  /** The session's own colour. */
  color: string
  provider: ProviderId
}

export default function RestoringPart({ chips, width }: { chips: readonly RestoringPartChip[]; width?: string }) {
  const columns = trayColumns(chips.length)
  return (
    <div className="rs-cover" style={{ ['--wt-phase' as string]: '0ms' } as React.CSSProperties} aria-hidden="true" data-testid="restoring-part">
      <WaitCover word="Restoring" done={chips.length} total={chips.length} unit={RESTORING_WORDS.unit} state="done" seconds={false} appearAfterMs={0} settled testId="restoring-part-wait" />
      <div className="rs-under">
        <div className="rs-tray" data-cols={columns} style={{ width: width ?? 'min(540px, 100%)' }}>
          {chips.map((c) => (
            <span key={c.name} className="sc-chip" data-st="ready" data-tick="" style={{ ['--own' as string]: c.color } as React.CSSProperties}>
              <ChipBody tab={{ id: c.name, sessionType: 'local', label: c.name, provider: c.provider }} machine={c.machine} part="restoring-part-chip" end={<EndMark state="tick" />} />
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
