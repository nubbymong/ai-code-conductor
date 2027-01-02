/**
 * Whether the Resume sessions window is up (2.1.3-beta.43, WAIT42 PR 8, #825). It covers the whole shell, so the global shortcuts
 * (hooks/useKeyboardShortcuts.ts) leave what is under it alone, as under the onboarding pages: a close, a tab switch or a paste would act on a
 * session the window dims.
 */
let up = 0

/** The window says it is up; returns how it says it has gone. */
export function markResumeWindowUp(): () => void {
  up += 1
  let held = true
  return () => { if (held) { held = false; up -= 1 } }
}

export function resumeWindowUp(): boolean {
  return up > 0
}
