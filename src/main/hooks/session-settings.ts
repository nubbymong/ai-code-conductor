// The settings of one session's own file, built by ONE function for a session on this computer and for one on another machine
// (2.1.3-beta.42, lane PARI42, PR 6; D17, D18, D44). The local writer (per-session-settings.ts writeLocalSessionSettings) and the
// remote launch (providers/claude/remote-launch.ts claudeRemoteSettings) each used to build the object themselves, so a setting
// added to the first was missed by the second. What differs between the two goes in as a value: the status line's command (the
// bridge here, the session helper's status mode there) and the tools allowed (Ask Conductor's extra entry is a local session's).
//
// What the user's part is made of goes through here too: where a session takes an account's copy (on this computer an added
// account, on another machine any account), what the provider's settings part composes for it (accountUserSettings), for both.
//
// Pure, with no import that reaches Electron: the remote launch loads this file under plain Node too
// (tests/live/remote-helper-device.live.ts, tests/unit/remote-helper/no-electron-import.test.ts).
import type { ProviderSettingsPart } from '../providers/core'

/**
 * Canvas tools that may skip the approval prompt.
 *
 * ONLY the three READS, and only because they read CCC's own state: the snapshot
 * of a page this app rendered, the notes the user wrote in this app's own
 * UI, and the decisions not yet with the agent. None takes a path or any other
 * argument that widens what it can touch.
 *
 * `canvas_render` is deliberately NOT here. It accepts `htmlPath`, an absolute
 * path the MODEL supplies, read with the app's privileges. Pre-allowing it
 * removed the last human gate on that read — adversarial review (2026-08-14)
 * drove it to a private key with no prompt and nothing on screen. The read is
 * now confined to the session's project directory (resolveInsideCanvasRoot),
 * but confinement and prompt-suppression should not land in the same change:
 * the prompt costs one keypress per render and it is the thing that would have
 * caught that. The UX problem it was added for — a 37 KB document flooding the
 * approval prompt — is already fixed by `htmlPath` being one line.
 */
// 2.1.3-beta.31: canvas_inbox too. It takes no argument but
// the session the connection is bound to, and lists that session's own canvas
// decisions not yet with the agent, so the agent can always pull one.
export const CANVAS_TOOL_PERMISSIONS: readonly string[] = ['mcp__conductor__canvas_snapshot', 'mcp__conductor__canvas_review', 'mcp__conductor__canvas_inbox']

// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the read-only
// app_state tool, pre-allowed for an Ask Conductor launch alone (the only
// session it is offered to, ask-conductor/app-state-tool.ts). It takes no
// argument and changes nothing; every other session's file stays as it was.
// An Ask Conductor session runs on this computer only: no remote launch asks for it.
export const ASK_TOOL_PERMISSIONS: readonly string[] = ['mcp__conductor__app_state']

/** The text of a settings file as an object: empty for no text, for text that is not JSON and for anything but an object. */
export function settingsObjectOf(text: string | null): Record<string, unknown> {
  if (text === null) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {}
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
}

/**
 * The user's part of the settings of a session that takes an account's copy: what the provider's settings part composes
 * from the user's own file for an account (ProviderSettingsPart.compose, which the account's copy is written with), on
 * this computer as on another machine. Nothing where the part takes none of it.
 */
export function accountUserSettings(part: Pick<ProviderSettingsPart, 'compose'>, userText: string | null): Record<string, unknown> {
  try {
    return settingsObjectOf(part.compose(userText, null).text)
  } catch {
    return {}
  }
}

/** What differs between the two launches, as values. */
export interface SessionSettingsParts {
  /** v1.5.12: force `disableWorkflows: true` so Claude Code's dynamic-workflow feature is off at boot
   *  (the app's setting disableClaudeWorkflows). Off: the user's own value stays. */
  readonly workflowsOff: boolean
  /** The app's status line, the one command Claude Code runs for the status line of this session: the local bridge here, the
   *  helper's status mode on a machine. Overrides any statusLine the user's settings carry. Absent (the app's status line is
   *  switched off, or its command cannot be set up): the user's own statusLine stays. */
  readonly statusLine?: Readonly<Record<string, unknown>> | null
  /** Tools allowed without a question (the canvas reads; Ask Conductor's own for an Ask session): unioned into
   *  permissions.allow, additive only — the user's deny and ask lists are never touched and a deny still wins under Claude's
   *  permission semantics. Empty: no entry is written. */
  readonly allowTools: readonly string[]
}

/**
 * The session's settings: a full clone of the user's own settings (`user`), with the three things the app sets over them.
 *
 * Claude Code's `--settings` flag may either REPLACE user settings entirely or MERGE onto them; both assumptions live in the
 * codebase comments and the docs are ambiguous. Copying every top-level key (not just the keys CCC cares about) is safe under
 * both semantics. The hooks are overlaid after this by each launch's own writer.
 *
 * Shape-defensive: a malformed `permissions` value in the user's settings is left exactly as it was (never "repaired" into
 * shape), and so is a `permissions.allow` that is not a list.
 */
export function sessionSettings(user: Readonly<Record<string, unknown>>, parts: SessionSettingsParts): Record<string, unknown> {
  const sesCfg: Record<string, unknown> = { ...user }

  // v1.5.12: opt-in disable of CC's dynamic workflows feature. Overrides any
  // existing value in the user's settings.json -- the CCC toggle is the
  // authoritative source for newly spawned sessions. Set to undefined would
  // leave the user's value alone, which is what we want for the off path.
  if (parts.workflowsOff) {
    sesCfg.disableWorkflows = true
  }

  // U2: the statusLine PER-SESSION rather than via a global ~/.claude/settings.json
  // write. Overrides any statusLine inherited from the user's settings so external
  // `claude` runs outside CCC keep their native line.
  if (parts.statusLine) {
    sesCfg.statusLine = parts.statusLine
  }

  // Union the tools into permissions.allow, preserving everything the user already has there.
  if (parts.allowTools.length > 0) {
    const permissions = sesCfg.permissions
    if (permissions === undefined) {
      sesCfg.permissions = { allow: [...parts.allowTools] }
    } else if (permissions && typeof permissions === 'object' && !Array.isArray(permissions)) {
      const perm = { ...(permissions as Record<string, unknown>) }
      const allow = Array.isArray(perm.allow) ? perm.allow : perm.allow === undefined ? [] : null
      if (allow !== null) {
        const merged = [...allow]
        for (const tool of parts.allowTools) if (!merged.includes(tool)) merged.push(tool)
        perm.allow = merged
        sesCfg.permissions = perm
      }
    }
  }

  return sesCfg
}
