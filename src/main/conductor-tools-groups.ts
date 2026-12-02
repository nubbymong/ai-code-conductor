// The built-in tools' per-group switches (Settings, General, Built-in Tools)
// as the saved settings hold them, read by one rule: only true or false
// counts, and anything else reads as absent, so that group is on (settings
// saved before the switches existed keep them on).
//
// Pure, with no import that reaches Electron: the checked settings read on
// this computer (conductor-tools-switch.ts) and a launch on another machine
// (providers/codex/remote-launch.ts, which core asks under plain Node too)
// both read the switches by it.

/** The saved group switches in `raw` (the settings' `conductorTools`). */
export function conductorToolGroupSwitches(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    // A plain assignment to `__proto__` already ignores a boolean; the name
    // is skipped so a later rewrite (defineProperty, fromEntries) cannot
    // carry it as a key of its own either.
    if (typeof value === 'boolean' && key !== '__proto__') out[key] = value
  }
  return out
}
