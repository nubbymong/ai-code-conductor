// Claude Code's part of the config editor (2.1.3-beta.39; the member
// providers/core/config-form.ts describes): its options' values, its
// permission list, the rule its extra CLI arguments are held to and where each
// of its option fields is set. The model and effort lists are the model
// control's (./model-control.ts); this file reads and writes only the saved
// values.
import type { TerminalConfig } from '../../stores/configStore'
import type { ArgWarning, ConfigForm, FormValues, PermissionChoice } from '../core'
import type { ModelRegistry } from '../../../shared/model-registry'
import { effortsForModel, PERMISSION_MODES } from '../../lib/claude-cli-options'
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
const OPTION_PLACES: Record<keyof Opts, string> = {
  model: 'field-model',
  effortLevel: 'field-effort',
  permissionMode: 'permissions-mode',
  extraArgs: 'startup-arguments',
  loggingEnabled: 'session-logs',
  disableAutoMemory: 'session-auto-memory',
  legacyVersion: 'carried: stored; ignored at launch',
  agentIds: 'carried: stored; no screen sets it',
}

export const claudeConfigForm: ConfigForm<TerminalConfig> = {
  rows: { 'session-auto-memory': 'both', 'session-logs': 'local' },
  optionPlaces: {
    ...OPTION_PLACES,
    ...Object.fromEntries(CLAUDE_OPTIONS_RETIRED.map((k) => [k, 'carried: retired; round-trips'])),
  },
  permissions: PERMISSIONS,
  defaultPermission: 'default',
  hasAccount: false,
  read: (config, registry): FormValues => {
    const o = config?.claudeOptions
    // An edit reopens what is stored ('' is Default), never the new-config model.
    const model = config ? (o?.model ?? config.model ?? '') : 'opus'
    const saved = o?.effortLevel ?? ''
    return {
      model,
      effort: effortRuns(registry, model, saved) ? saved : '',
      permission: o?.permissionMode ?? 'default',
      extraArgs: o?.extraArgs ?? '',
      logging: o?.loggingEnabled !== false,
      autoMemory: o?.disableAutoMemory !== true,
    }
  },
  effortRuns,
  write: (active, v, initial) => {
    if (!active) return { claudeOptions: initial?.claudeOptions }
    return {
      claudeOptions: {
        // Spread-then-set keeps the fields the editor does not set (legacyVersion, agentIds, the retired one).
        ...initial?.claudeOptions,
        model: v.model || undefined,
        effortLevel: (v.effort || undefined) as ClaudeOptions['effortLevel'],
        // 'default' is the no-op sentinel: only a real override is stored.
        permissionMode: v.permission && v.permission !== 'default' ? v.permission : undefined,
        extraArgs: v.extraArgs.trim() || undefined,
        // Default-on: only false is stored.
        loggingEnabled: v.logging ? undefined : false,
        disableAutoMemory: v.autoMemory ? undefined : true,
      },
    }
  },
  fromRecord: (record) => {
    const r = record as { model?: string; effortLevel?: string }
    return { model: r.model ?? '', effort: r.effortLevel ?? '' }
  },
  launchHost: ({ ssh, platform, systems }) => ssh ? claudeLaunchHostOf(ssh, null, systems as never) : claudeLaunchHostOf(null, platform, null),
  extraArgsProblem: (value, host) => claudeExtraArgsProblem(value, { host: host as never }),
  extraArgsWarnings: (value, host) => warningsOf(claudeExtraArgsMarks(value.trim(), { host: host as never }).warnings),
}
