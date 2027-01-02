// Codex's own options as main keeps them: the field of a config and of a saved
// tab, the checks of that object in what a tab brought back asks with
// (sanitize-restored-spawn-options.ts), and what a start does with it. Rides on
// the launch part (spawn.ts).
import type { HarnessOptionsPart } from '../core'
import { codexExtraArgsProblem } from '../../../shared/extra-args'
import { codexEffortRuns } from '../../../shared/model-registry'
import type { CodexOptions } from '../../../shared/types'
import { getRegistry } from '../../model-registry-service'
import { CODEX_MODEL_MAX, CODEX_MODEL_RE, CODEX_EFFORTS, CODEX_PRESETS } from '../../sanitize-restored-spawn-options'

type Asked = { readonly codexOptions?: CodexOptions }

export const CODEX_OPTIONS_PART: HarnessOptionsPart = {
  field: 'codexOptions',
  // P3.8 round 1 (J2): a Codex session starts on an effort its model runs. A
  // saved config launched from the list skips the dialog that drops one it
  // cannot run, so the launch drops it too: the model's own default then
  // applies. Only ever removes (the door has held the value to its list).
  runnable(request, say) {
    const own = (request as Asked).codexOptions
    if (!own?.reasoningEffort || codexEffortRuns(getRegistry(), own.model, own.reasoningEffort)) return request
    say('the Codex effort is not one its model runs; starting on the model default')
    return { ...request, codexOptions: { ...own, reasoningEffort: undefined } }
  },
  // P3.8 round 3 (PB1): the permissions preset this run launched with, main's
  // record of what it started, so the window's pill compares a choice for the
  // next start with what is running. #852: the chosen preset, also where a
  // resumed conversation is given other rights on top of it.
  launchedChoice(request) {
    const own = (request as Asked).codexOptions
    return own ? { codexPreset: own.permissionsPreset } : undefined
  },
  restoredOptions(request, own, log) {
    if (own) {
      if (!request.codexOptions || typeof request.codexOptions !== 'object') {
        log('[pty] #397: restored codex session had no codexOptions; defaulting to read-only')
        request.codexOptions = { permissionsPreset: 'read-only' }
      } else if (!(CODEX_PRESETS as readonly string[]).includes(request.codexOptions.permissionsPreset)) {
        log('[pty] #397: restored codex session had an invalid permissionsPreset; defaulting to read-only')
        request.codexOptions = { ...request.codexOptions, permissionsPreset: 'read-only' }
      }
    }
    // A non-Codex session never reads codexOptions, but the strict parse still
    // checks it: a malformed leftover (not an object, or no valid preset) is
    // dropped rather than left to wedge the session.
    if (!own && request.codexOptions !== undefined
        && (!request.codexOptions || typeof request.codexOptions !== 'object' || !(CODEX_PRESETS as readonly string[]).includes(request.codexOptions.permissionsPreset))) {
      log('[pty] #397: dropping unusable Codex options left on a non-Codex session')
      request.codexOptions = undefined
    }
    // Whatever the provider: the strict parse bounds codexOptions.model for
    // every session, so a stale value left on a restored Claude session would
    // otherwise wedge it too.
    if (request.codexOptions && typeof request.codexOptions === 'object') {
      const model = request.codexOptions.model
      if (model !== undefined && model !== '' && !(typeof model === 'string' && model.length <= CODEX_MODEL_MAX && CODEX_MODEL_RE.test(model))) {
        log('[pty] #397: dropping an invalid persisted Codex model; the session launches with the default model')
        request.codexOptions = { ...request.codexOptions, model: undefined }
      }
      // P3.8: the same for the effort, which the strict parse holds to
      // CODEX_EFFORTS; dropped, the session starts on its model's own default.
      const effort = request.codexOptions.reasoningEffort
      if (effort !== undefined && !(CODEX_EFFORTS as readonly unknown[]).includes(effort)) {
        log('[pty] dropping an invalid persisted Codex reasoning effort; the session launches with the model default')
        request.codexOptions = { ...request.codexOptions, reasoningEffort: undefined }
      }
      // P3.11 (row 62): extra CLI arguments the strict parse refuses are
      // dropped; the session launches without them.
      const extraArgs = request.codexOptions.extraArgs
      if (extraArgs !== undefined && codexExtraArgsProblem(extraArgs) !== null) {
        log('[pty] dropping invalid persisted Codex extra CLI arguments; the session launches without them')
        request.codexOptions = { ...request.codexOptions, extraArgs: undefined }
      }
      // #852: the window asks for Standard or nothing (never saved).
      if (request.codexOptions.resumePermissions !== undefined && request.codexOptions.resumePermissions !== 'standard') {
        log('[pty] dropping an invalid Codex resume permissions request')
        request.codexOptions = { ...request.codexOptions, resumePermissions: undefined }
      }
    }
  },
}
