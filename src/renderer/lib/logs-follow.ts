// src/renderer/lib/logs-follow.ts
//
// The one place that tells main whether a Logs view is on screen (2.1.3-beta.39).
//
// Logs does no work while none is: the log worker reads live transcripts once a
// minute instead of every second, and a Logs view that is not on screen does not
// re-read either. A view that IS on screen (the Logs page, or a session's Logs
// pane) holds this count while it is, and main hears two words only: follow ON when
// the first view appears, follow OFF when the last one goes. Every other acquire and
// release is the renderer's own bookkeeping and sends nothing.
//
// The count is the renderer's; main keeps one bit and drops it when the window
// leaves (src/main/ipc/logs2-handlers.ts), so a renderer that reloads cannot leave
// the worker following.

let holders = 0

function tell(on: boolean): void {
  try {
    void window.electronAPI.logs2.setFollow(on).catch(() => { /* main is going away: its own leave sends OFF */ })
  } catch { /* no bridge (a test window): nothing to tell */ }
}

/**
 * One Logs view is on screen. Returns the release; call it when the view leaves
 * the screen (an effect's cleanup). A release made twice counts once.
 */
export function acquireLogsFollow(): () => void {
  let held = true
  if (++holders === 1) tell(true)
  return () => {
    if (!held) return
    held = false
    if (--holders === 0) tell(false)
  }
}
