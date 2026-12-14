// Codex renderer provider package: public entry point (WP1, design 7.1).
// Descriptor and copy only; every action is a provider-neutral request.
import type { RendererModelControl, RendererProviderDescriptor } from '../core'
import { defaultProviderActions } from '../core'
import type { Session } from '../../stores/sessionStore'
import { buildEffortRows, buildModelPickerRows, codexModelShown, type ModelRegistry } from '../../../shared/model-registry'
import { codexModelLine, CODEX_MODEL_LINE_MIN_VERSION } from '../../../shared/codex-screen'
import { compareVersions } from '../../../shared/version-order'
import { DEFAULT_CHOICE, NOT_OFFERED, type LevelChoice, type ModelChoice, type ModelReading, type ModelSent } from '../../../shared/providers/model-control'
import { codexOlderModels } from '../../codex-models'
import {
  codexModelSources, codexNextStartPatch, codexOnAnotherMachine, typeCodexCommandOnMachine, typeIntoCodexComposer,
} from '../../lib/codexComposer'

// 2.1.3-beta.38 (lane PICKM38; ADR-053): Codex's model and effort control,
// the member the status strip's Model and Effort read. The rows are the
// registry's Codex models (the installed Codex's own list, in its order, once
// main has read it), the older versions of each line folded under More
// versions (codex-models.ts codexOlderModels); the levels are those the model
// runs. On a live run of Codex 0.164.0 or later a pick types a /model line
// that applies at once (shared/codex-screen.ts codexModelLine, typed by the
// composer door with its gates unchanged); on an older or unknown version,
// or on another machine, either control opens Codex's own picker (a bare
// /model); with no live run a pick is saved for the next start.

/** A run that is going: the strip's Permissions pill's rule. */
const liveRun = (s: Session): boolean => !s.ptyExited && !s.neverStarted

/** The registry's Codex rows, each id once. */
const rowsOf = (registry: ModelRegistry) => buildModelPickerRows(registry, 'codex')

/** The levels `model` runs ('' or null: Codex's own default model, which the
 *  registry cannot place, runs every level). */
function levelsOf(registry: ModelRegistry, model: string | null): LevelChoice[] {
  return buildEffortRows(registry, model || null, 'codex').filter((e) => e.supported).map((e) => ({ id: e.value, label: e.label || e.value }))
}

/** The row a name (an id or a label, as the footer or a report names it) is,
 *  by the footer gate's match (either case, a space for a hyphen). */
function rowIdOf(registry: ModelRegistry, name: string | null): string | null {
  if (!name) return null
  const key = (v: string): string => v.toLowerCase().replace(/ /g, '-')
  const want = key(name)
  return rowsOf(registry).find((r) => key(r.value) === want || key(r.label) === want)?.value ?? null
}

/** The model the session's run or its next start is on, as a row id (or
 *  Default for a next start on Codex's own), and its name. */
function modelNow(registry: ModelRegistry, s: Session): { id: string | null; name: string | null; level: string | null } {
  const src = codexModelSources(s)
  if (!liveRun(s)) {
    const saved = src.configured ?? ''
    // A saved 'none' is the model's own default, as an absent level is.
    const level = src.configuredLevel && src.configuredLevel !== 'none' ? src.configuredLevel : DEFAULT_CHOICE
    return { id: saved || DEFAULT_CHOICE, name: saved ? codexModelShown(registry, { configured: saved }, { configuredLevel: false }).name : null, level }
  }
  const shown = codexModelShown(registry, src, { configuredLevel: true })
  return { id: rowIdOf(registry, shown.name), name: shown.name, level: shown.level }
}

/** True when the run takes the /model line (Codex 0.164.0 or later, on this
 *  computer, its version known: launchedCliVersion). */
function takesLine(s: Session): boolean {
  const v = s.launchedCliVersion
  return !codexOnAnotherMachine(s) && typeof v === 'string' && compareVersions(v, CODEX_MODEL_LINE_MIN_VERSION) >= 0
}

const codexModelControl: RendererModelControl = {
  models: (registry, s): ModelChoice[] => {
    const rows = rowsOf(registry)
    const older = codexOlderModels(rows.map((r) => r.value))
    const out: ModelChoice[] = rows.map((r) => ({ id: r.value, label: r.label, older: older.has(r.value) }))
    // A next start saved on a model the list no longer offers keeps its row,
    // marked, so the menu shows what is saved (the session dialog's rule).
    const saved = liveRun(s) ? null : codexModelSources(s).configured
    if (saved && !out.some((m) => m.id === saved)) out.push({ id: saved, label: `${saved} (not in the list)`, older: false })
    return out
  },
  levels: (registry, s) => levelsOf(registry, modelNow(registry, s).id),
  current: (registry, s): ModelReading => {
    const now = modelNow(registry, s)
    const live = liveRun(s)
    return { model: now.id, name: now.name, level: now.level, byDefault: !live, picker: live && !takesLine(s) }
  },
  applyModel: (registry, s, id) => {
    if (!liveRun(s)) {
      const offered = id === DEFAULT_CHOICE || codexModelControl.models(registry, s).some((m) => m.id === id)
      return offered ? { kind: 'nextStart', save: codexNextStartPatch(s, registry, { model: id }) } : { kind: 'refused', why: NOT_OFFERED }
    }
    if (!takesLine(s)) return { kind: 'picker' }
    const line = codexModelLine(id, modelNow(registry, s).level, { slugs: rowsOf(registry).map((r) => r.value), levels: levelsOf(registry, id).map((l) => l.id) })
    return line ? { kind: 'line', line } : { kind: 'refused', why: NOT_OFFERED }
  },
  applyLevel: (registry, s, id) => {
    const levels = codexModelControl.levels(registry, s).map((l) => l.id)
    if (!liveRun(s)) {
      return id === DEFAULT_CHOICE || levels.includes(id) ? { kind: 'nextStart', save: codexNextStartPatch(s, registry, { level: id }) } : { kind: 'refused', why: NOT_OFFERED }
    }
    if (!takesLine(s)) return { kind: 'picker' }
    const line = codexModelLine(null, id, { slugs: rowsOf(registry).map((r) => r.value), levels })
    return line ? { kind: 'line', line } : { kind: 'refused', why: NOT_OFFERED }
  },
  // The composer door, its gates unchanged: on this computer typed only into
  // the ready, empty composer, Enter pressed once it shows exactly the line;
  // on another machine main types the bare /model there (its stricter read).
  send: (s, what) => {
    if (codexOnAnotherMachine(s)) {
      if (what.kind !== 'picker') return { typed: false, reason: NOT_OFFERED }
      return typeCodexCommandOnMachine(s.id, '/model').then((n): ModelSent => (n === null ? { typed: true } : { typed: false, reason: n }))
    }
    const typing = typeIntoCodexComposer(s.id, what.kind === 'picker' ? '/model' : what.line)
    return typing.typed ? { typed: true, cancel: typing.cancel } : { typed: false, reason: typing.reason ?? null }
  },
}

export const codexDescriptor: RendererProviderDescriptor = {
  id: 'codex',
  displayName: 'Codex CLI',
  shortName: 'Codex',
  // P4.11 (row 54): stable from the release where parity lands; the field
  // stays and the Providers card reads it (WP1.21).
  maturity: 'stable',
  accentToken: '--provider-accent-codex',
  copy: {
    enableQuestion: 'Do you use Codex?',
    enabledSubtitle: 'OpenAI’s Codex CLI side by side with Claude: same workbench, sessions and status line, with its own isolated accounts.',
    cliMissing: 'We couldn’t find the Codex CLI',
    cliMissingHint: 'Install it with the official npm package, then re-check.',
    notSignedIn: 'Not signed in yet',
    signedInHint: 'Signed in through the Codex CLI itself; the Conductor never sees your password or key.',
  },
  setupSteps: [
    { id: 'detect', kind: 'detect', title: 'Find the Codex CLI', capability: 'cli.discovery' },
    { id: 'install', kind: 'install', title: 'Install or update the CLI', capability: 'install.recipes' },
    { id: 'auth', kind: 'auth', title: 'Sign in', capability: 'auth.browser' },
    { id: 'verify', kind: 'verify', title: 'Check the connection', capability: 'auth.status' },
  ],
  authMethods: [
    { method: 'browser', label: 'Sign in with ChatGPT', capability: 'auth.browser' },
    { method: 'device', label: 'Sign in with a device code (beta)', capability: 'auth.device' },
    { method: 'apiKey', label: 'Use an OpenAI API key', capability: 'auth.apiKey' },
  ],
  // 2.1.3-beta.25 phase 2: on another machine, through the session helper
  // only, as the main package's remote launch says (helperOnly).
  remoteHelperOnly: true,
  // 2.1.3-beta.25 plan phase 4: its accounts sign in on a machine, each a
  // registry account, as main's package says (RemoteAccounts.accountOption).
  remoteAccounts: 'registry',
  // Fix round 1: its sign-in there in its own words: Codex's device sign-in,
  // no Remote Control, and its sign-ins ended at ChatGPT (main's cliName, endItThere).
  remoteSignInWords: {
    cli: 'Codex',
    signIn: 'Codex\'s own device sign-in',
    approve: 'approve its code in a browser',
    home: '~/.codex',
    endItThere: 'in your ChatGPT account settings on chatgpt.com',
  },
  // 2.1.3-beta.38 (lane PICKM38): the status strip's Model and Effort.
  modelControl: codexModelControl,
  actions: (ctx) => defaultProviderActions(codexDescriptor, ctx),
}
