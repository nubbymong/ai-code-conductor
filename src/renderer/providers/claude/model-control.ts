// Claude Code's model and effort control (2.1.3-beta.38, lane PICKM38;
// ADR-053): the member the status strip's Model and Effort controls read
// (shared/providers/model-control.ts). How a choice is applied is unchanged:
// a model types "/model <value>" and a level "/effort <value>" at Claude
// Code's ready, empty prompt (lib/claudePrompt.ts typeAtClaudePrompt, the
// line and its newline), and a level is kept on the session only once it was
// typed. A value outside isWritablePickerValue builds no line.
//
// The rows are the registry's (resources/model-registry.json, which the
// release gate and Sentinel hold to Claude Code's model configuration
// article): its alias rows in its order on top, each with the version it runs
// today at its end, and every pinned version under More versions.
import type { RendererModelControl } from '../core'
import type { Session } from '../../stores/sessionStore'
import type { ModelRegistry } from '../../../shared/model-registry'
import {
  buildModelPickerRows, familyDisplayLabel, isWritablePickerValue, resolvePickedModelId, usableEntries,
} from '../../../shared/model-registry'
import { NOT_OFFERED, type LevelChoice, type ModelChoice } from '../../../shared/providers/model-control'
import { effortsForModel, isModelActive, shortModelName } from '../../lib/claude-cli-options'
import { typeAtClaudePrompt } from '../../lib/claudePrompt'

/** The version an alias runs today: the label of the pinned entry that names
 *  it, less its family's name ("Opus 5.5" for opus: "5.5"). */
function aliasVersion(registry: ModelRegistry, alias: string): string | undefined {
  const entry = usableEntries(registry).find((m) => Array.isArray(m.aliases) && m.aliases.includes(alias))
  if (!entry || typeof entry.label !== 'string' || !entry.label) return undefined
  const family = typeof entry.family === 'string' ? familyDisplayLabel(registry, entry.family) : ''
  return family && entry.label.startsWith(`${family} `) ? entry.label.slice(family.length + 1) : entry.label
}

function models(registry: ModelRegistry): ModelChoice[] {
  return buildModelPickerRows(registry).map((r) => {
    if (r.kind !== 'alias') return { id: r.value, label: r.label, older: true }
    const end = aliasVersion(registry, r.value)
    return { id: r.value, label: r.label, older: false, ...(end ? { end } : {}) }
  })
}

/** What the record reads of its model: the status line's name, else the id it started with. */
const modelReading = (s: Session): string => s.modelName ?? s.model ?? ''

export const claudeModelControl: RendererModelControl = {
  models: (registry) => models(registry),
  // The levels the model runs; a model the registry cannot place exactly
  // runs every level (the spawn-time id places it, and a label read off the
  // status line keeps it placed after a /model).
  levels: (registry, s): LevelChoice[] => effortsForModel(registry, resolvePickedModelId(registry, s.modelName, s.model))
    .filter((e) => !e.disabled)
    .map((e) => ({ id: e.value, label: e.label || e.value })),
  current: (registry, s) => {
    const reading = modelReading(s)
    const name = shortModelName(reading, registry)
    const rows = models(registry)
    const ticked = [...rows.filter((r) => !r.older), ...rows.filter((r) => r.older)].find((r) => isModelActive(r.id, reading, registry))
    return {
      model: ticked?.id ?? null,
      name: reading && name !== 'default' ? name : null,
      level: s.reasoningEffort || s.effortLevel || null,
      byDefault: false,
      picker: false,
    }
  },
  // These values are written into a live terminal as a slash command, with
  // no schema in front of them, and the pinned rows come from a registry a
  // hand-edited overlay can change: held to the charset the --model IPC
  // boundary enforces (ADR-009 MINOR on #404).
  applyModel: (_registry, _s, id) => (isWritablePickerValue(id) ? { kind: 'line', line: `/model ${id}\n` } : { kind: 'refused', why: NOT_OFFERED }),
  applyLevel: (_registry, _s, id) => (isWritablePickerValue(id)
    ? { kind: 'line', line: `/effort ${id}\n`, keep: { effortLevel: id as Session['effortLevel'] } }
    : { kind: 'refused', why: NOT_OFFERED }),
  send: (s, what) => {
    if (what.kind !== 'line') return { typed: false, reason: null }
    const typing = typeAtClaudePrompt(s.id, what.line)
    return typing.typed ? { typed: true } : { typed: false, reason: typing.reason ?? null }
  },
}
