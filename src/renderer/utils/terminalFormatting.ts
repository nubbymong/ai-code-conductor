/**
 * Strip the narrow set of escape sequences that fight our xterm
 * preferences: cursor blink mode and cursor-style (DECSCUSR). Claude's
 * TUI sometimes asks for a blinking block cursor that overrides the
 * user's `cursorBlink: false` / `cursorStyle: 'bar'` settings. It runs
 * for agent tabs, which draw no terminal cursor: nothing seen rests on it.
 *
 * Reverse-video, backgrounds, and spinner glyphs are NO LONGER
 * stripped here. With ConPTY + alternate-screen rendering
 * (CLAUDE_CODE_NO_FLICKER=1), Claude's TUI repaints faithfully and
 * the historical "yellow flashing block" symptom goes away at the
 * PTY-fidelity layer rather than via downstream byte rewrites.
 */
export function stripCursorSequences(data: string): string {
  return data
    .replace(/\x1b\[\?12[hl]/g, '')     // blink on/off
    .replace(/\x1b\[\d+ q/g, '')        // cursor style
}

export function formatTokens(n: number): string {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'm'
  if (n >= 1000) return Math.round(n / 1000) + 'k'
  return n.toString()
}

export function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  const s = sec % 60
  const totalMin = Math.floor(sec / 60)
  const m = totalMin % 60
  const totalHr = Math.floor(totalMin / 60)
  const h = totalHr % 24
  const d = Math.floor(totalHr / 24)
  // Roll up so a long-lived / resumed Claude session reads "1d 4h" instead of
  // an unreadable "1731m 38s". Two units max, largest-first; seconds only
  // appear under a minute. (#496 follow-up.)
  if (d > 0) return `${d}d ${h}h`
  if (totalHr > 0) return `${totalHr}h ${m}m`
  if (totalMin > 0) return `${totalMin}m ${s}s`
  return `${s}s`
}

/** A reset time in its two parts, which the status strip draws apart: the day (null for a time today) and the time. */
export function formatResetTimeParts(iso: string): { day: string | null; time: string } {
  try {
    const d = new Date(iso)
    const now = new Date()
    const isToday = d.toDateString() === now.toDateString()
    const day = isToday ? null : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
    return { day, time: d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase() }
  } catch { return { day: null, time: '' } }
}

export function formatResetTime(iso: string): string {
  const { day, time } = formatResetTimeParts(iso)
  return day === null ? time : `${day} ${time}`
}
