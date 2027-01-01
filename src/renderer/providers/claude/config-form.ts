// Claude Code's part of the config editor (2.1.3-beta.39; the member
// providers/core/config-form.ts describes): the rows of its options, its
// permission list and the rule its extra CLI arguments are held to. The model
// and effort lists are the model control's (./model-control.ts); the core
// reads and writes the saved values by these rows.
import { rowsOfFields, type ArgWarning, type ConfigForm, type FieldRow, type PermissionChoice } from '../core'
import { HINTS } from '../../components/config-editor/hints'
import type { ModelRegistry } from '../../../shared/model-registry'
import { effortsForModel, PERMISSION_MODES } from './cli-options'
import { claudeExtraArgsProblem } from '../../../shared/extra-args'
import { BYPASS_IN_CYCLE_WARNING, CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING, claudeExtraArgsMarks, claudeLaunchHostOf } from '../../../shared/extra-args-marks'
import { CLAUDE_OPTIONS_RETIRED, type ClaudeOptionRetired, type ClaudeOptions } from '../../../shared/types'

/** The two modes that switch permission prompts off say the whole consequence on a rest of the pointer. */
const DANGER_HINT: Readonly<Record<string, string>> = {
  bypassPermissions: 'Skips every permission prompt, including file writes and shell commands. Only use this in a folder you could throw away.',
  dontAsk: 'Accepts everything without asking. Same risk as Bypass for anything inside the working directory.',
}

const PERMISSIONS: readonly PermissionChoice[] = PERMISSION_MODES.map((m) => ({
  value: m.value,
  label: m.label,
  hint: DANGER_HINT[m.value] ?? m.hint,
  ...(m.value in DANGER_HINT ? { tone: 'danger' as const } : {}),
}))

/** The state word of each warning the rule gives for an accepted argument (shared/extra-args-marks.ts): the warning itself is the hover. */
const WARNING_WORDS: ReadonlyArray<readonly [string, string]> = [
  [CHANNEL_WARNING, 'Channel'],
  [DEVELOPMENT_CHANNEL_WARNING, 'Development channel'],
  [BYPASS_IN_CYCLE_WARNING, 'Bypass in cycle'],
]
const warningsOf = (warnings: readonly string[]): ArgWarning[] =>
  warnings.map((title) => ({ word: WARNING_WORDS.find(([w]) => w === title)?.[1] ?? 'Warning', title }))

const effortRuns = (registry: ModelRegistry, model: string, effort: string): boolean =>
  effort === '' || effortsForModel(registry, model).some((r) => r.value === effort && !r.disabled)

type Opts = Omit<ClaudeOptions, ClaudeOptionRetired>

/** The fields no row sets that a config still holds, each with why. */
const CARRIED = {
  legacyVersion: 'stored; ignored at launch',
  agentIds: 'stored; no screen sets it',
} as const satisfies Partial<Record<keyof Opts, string>>

/** The row of each field the editor sets, in the order a save writes them; the compiler holds this list and the one above to the options' fields. */
const FIELD_ROWS: Record<Exclude<keyof Opts, keyof typeof CARRIED>, FieldRow> = {
  model: { control: 'model', row: 'field-model', where: 'both', newConfig: 'opus', earlier: 'model' },
  effortLevel: { control: 'effort', row: 'field-effort', where: 'both' },
  // 'default' is the no-op sentinel: only a real override is stored.
  permissionMode: { control: 'list', row: 'permissions-mode', where: 'both', group: 'permissions', label: 'Mode', testId: 'permissions-mode-select', choices: PERMISSIONS, absent: 'default', omitsAbsent: true, holds: 'permission' },
  extraArgs: { control: 'arguments', row: 'startup-arguments', where: 'both' },
  loggingEnabled: { control: 'switch', row: 'session-logs', where: 'both', group: 'session', label: 'Index transcripts', hint: HINTS.logs, testId: 'logging-enabled', holds: 'logging' },
  disableAutoMemory: { control: 'switch', row: 'session-auto-memory', where: 'both', group: 'session', label: 'Auto memory', hint: HINTS.autoMemory, testId: 'auto-memory', inverted: true, holds: 'autoMemory' },
}

export const claudeConfigForm: ConfigForm = {
  rows: rowsOfFields(FIELD_ROWS),
  carried: {
    ...CARRIED,
    ...Object.fromEntries(CLAUDE_OPTIONS_RETIRED.map((k) => [k, 'retired; round-trips'])),
  },
  notSaved: 'keep',
  keepsUnset: true,
  effortRuns,
  launchHost: ({ ssh, platform, systems }) => ssh ? claudeLaunchHostOf(ssh, null, systems as never) : claudeLaunchHostOf(null, platform, null),
  extraArgsProblem: (value, host) => claudeExtraArgsProblem(value, { host: host as never }),
  extraArgsWarnings: (value, host) => warningsOf(claudeExtraArgsMarks(value.trim(), { host: host as never }).warnings),
}
