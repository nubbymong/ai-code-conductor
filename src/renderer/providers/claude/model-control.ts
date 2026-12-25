// Claude Code's model and effort control (2.1.3-beta.38, lane PICKM38;
// ADR-053): the member the status strip's Model and Effort controls read
// (shared/providers/model-control.ts). How a choice is applied is unchanged:
// a model types "/model <value>" and a level "/effort <value>" at Claude
// Code's ready, empty prompt (lib/claudePrompt.ts typeAtClaudePrompt, which
// adds the Enter), and a level is kept on the session only once it was
// typed. A value outside isWritablePickerValue builds no line.
//
// The rows are the registry's (resources/model-registry.json, which the
// release gate and Sentinel hold to Anthropic's list of models,
// docs/versioning.md): its alias rows in its order on top, each with the
// version it runs today at its end, and every pinned version under More
// versions.
import type { Session, SessionModelControl } from '../../stores/sessionStore'
import type { ModelRegistry } from '../../../shared/model-registry'
import {
  buildModelPickerRows, familyDisplayLabel, isWritablePickerValue, resolvePickedModelId, usableEntries,
} from '../../../shared/model-registry'
import { DEFAULT_CHOICE, NOT_OFFERED, type LevelChoice, type ModelChoice } from '../../../shared/providers/model-control'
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

/** A start record (the config editor's draft, 2.1.3-beta.39): nothing runs, so a pick is
 *  saved for the next start, Default is a choice, and no line is typed. */
const forNextStart = (s: Session): boolean => s.neverStarted === true

/** The levels of the model a record reads (a model the registry cannot place runs every level). */
const levelsOf = (registry: ModelRegistry, s: Session): LevelChoice[] => effortsForModel(registry, resolvePickedModelId(registry, s.modelName, s.model))
  .filter((e) => !e.disabled)
  .map((e) => ({ id: e.value, label: e.label || e.value }))

// Claude Code takes an Enter as a key only in a read under 64 characters, and a line typed into a live session reaches
// it as one read with its Enter: a longer one would stay typed and unsent, so it is not typed.
const fitsOneRead = (line: string): boolean => `${line}\r`.length < 64

export const claudeModelControl: SessionModelControl = {
  models: (registry) => models(registry),
  // The levels the model runs; a model the registry cannot place exactly
  // runs every level (the spawn-time id places it, and a label read off the
  // status line keeps it placed after a /model).
  levels: (registry, s): LevelChoice[] => levelsOf(registry, s),
  current: (registry, s) => {
    if (forNextStart(s)) {
      const saved = s.model ?? ''
      const rows = models(registry)
      const ticked = saved ? [...rows.filter((r) => !r.older), ...rows.filter((r) => r.older)].find((r) => isModelActive(r.id, saved, registry)) : undefined
      return {
        model: saved ? (ticked?.id ?? null) : DEFAULT_CHOICE,
        name: saved ? shortModelName(saved, registry) : null,
        level: s.effortLevel || DEFAULT_CHOICE,
        byDefault: true,
        picker: false,
      }
    }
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
  applyModel: (registry, s, id) => {
    if (forNextStart(s)) {
      if (id !== DEFAULT_CHOICE && !isWritablePickerValue(id)) return { kind: 'refused', why: NOT_OFFERED }
      // A level the new model cannot run is dropped with the pick, as the old editor's did.
      const runs = !s.effortLevel || effortsForModel(registry, resolvePickedModelId(registry, id) ?? id).some((e) => e.value === s.effortLevel && !e.disabled)
      return { kind: 'nextStart', save: { model: id, ...(runs ? {} : { effortLevel: undefined }) } }
    }
    return isWritablePickerValue(id) && fitsOneRead(`/model ${id}`) ? { kind: 'line', line: `/model ${id}` } : { kind: 'refused', why: NOT_OFFERED }
  },
  applyLevel: (registry, s, id) => {
    if (forNextStart(s)) {
      if (id === DEFAULT_CHOICE) return { kind: 'nextStart', save: { effortLevel: undefined } }
      return levelsOf(registry, s).some((l) => l.id === id) ? { kind: 'nextStart', save: { effortLevel: id as Session['effortLevel'] } } : { kind: 'refused', why: NOT_OFFERED }
    }
    return isWritablePickerValue(id) && fitsOneRead(`/effort ${id}`)
      ? { kind: 'line', line: `/effort ${id}`, keep: { effortLevel: id as Session['effortLevel'] } }
      : { kind: 'refused', why: NOT_OFFERED }
  },
  send: (s, what) => {
    if (what.kind !== 'line') return { typed: false, reason: null }
    const typing = typeAtClaudePrompt(s.id, what.line)
    return typing.typed ? { typed: true } : { typed: false, reason: typing.reason ?? null }
  },
}
