import React from 'react'
import { useSentinelStore } from '../../stores/sentinelStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { isSentinelEnabled } from '../../../shared/sentinel-enabled'
import type { SentinelProvider } from '../../../shared/sentinel-types'
import { harnessMark } from '../../../shared/sentinel-result'

/**
 * Sentinel's result for one assistant, on that assistant's own group in the
 * title bar (2.1.3-beta.36, lane SVS; the approved Services and Sentinel v4,
 * canvas 2db7e0ab91292cecba6c3577, its .jg-mark): a count, red while a
 * finding of it is breaking, amber while its worst is a warning, and nothing
 * otherwise (an info finding raises none). It sits over the group's logo and
 * takes no room (styles.css .cap-mark), says no word (its hover names the
 * result), and a press opens Sentinel at that assistant's row. While it has
 * nothing to say it is there all the same, shut and out of reach, so it
 * eases in and out in its place.
 */
export default function HarnessMark({ harness }: { harness: SentinelProvider }) {
  const snap = useSentinelStore((s) => s.snap)
  const openAt = useSentinelStore((s) => s.openAt)
  const enabled = useSettingsStore((s) => isSentinelEnabled(s.settings.sentinelEnabled))
  const mark = enabled ? harnessMark(snap, harness) : null
  // Shut, it keeps its last count and colour while it fades.
  const last = React.useRef(mark)
  if (mark) last.current = mark
  const shown = mark ?? last.current
  return (
    <button
      type="button"
      className="cap-mark titlebar-no-drag"
      data-sen-mark={harness}
      data-tone={shown?.tone === 'warn' ? 'warn' : undefined}
      data-off={mark ? undefined : ''}
      tabIndex={mark ? 0 : -1}
      aria-hidden={mark ? undefined : true}
      aria-haspopup="dialog"
      aria-label={mark?.tip}
      title={mark?.tip}
      data-testid={`sentinel-mark-${harness}`}
      onClick={() => { if (mark) openAt(harness) }}
    >
      {shown ? String(shown.count) : ''}
    </button>
  )
}
