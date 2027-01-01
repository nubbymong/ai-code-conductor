// Claude Code's own options as main keeps them: the field of a config and of a
// saved tab, the fields an earlier version saved beside a record's others, and
// the checks of the two flat fields a tab brought back asks with
// (sanitize-restored-spawn-options.ts). Rides on the launch part (spawn.ts).
import type { HarnessOptionsPart } from '../core'
import { claudeExtraArgsProblem } from '../../../shared/extra-args'
import { PERMISSION_MODES } from '../../sanitize-restored-spawn-options'

export const CLAUDE_OPTIONS_PART: HarnessOptionsPart = {
  field: 'claudeOptions',
  earlierFields: ['model', 'effortLevel', 'legacyVersion', 'disableAutoMemory', 'agentIds'],
  restoredFields(request, log, launch) {
    // Phase 5 started PERSISTING these two, so a corrupt-but-parseable file can
    // now carry values the strict parse rejects — which would wedge the whole
    // spawn this helper exists to rescue (#413 review, S2). Dropped, never
    // coerced: an absent value means "emit no flag", the least-privilege shape,
    // and dropping preserves this helper's only-removes-or-floors property.
    if (request.permissionMode !== undefined) {
      const ok =
        request.permissionMode === '' || (PERMISSION_MODES as readonly string[]).includes(request.permissionMode)
      if (!ok) {
        log('[pty] #397: dropping an invalid persisted permissionMode; the session launches with the default')
        request.permissionMode = undefined
      }
    }
    if (request.extraArgs !== undefined) {
      // The cap, charset, trailing backslash and the table's rule the schema
      // applies (claudeExtraArgsProblem, src/shared/extra-args.ts), with the
      // kind of machine the launch runs on when the door gives it
      // (a drive path is a folder of the session's own on a Mac
      // or Linux machine). The log says why, and so does `extraArgsLeftOut`,
      // which the door hands to the tab (S34); the tab's mark reads its saved
      // arguments against the same rule (src/shared/extra-args-marks.ts).
      const problem = claudeExtraArgsProblem(request.extraArgs, { host: launch.host })
      if (problem !== null) {
        log(`[pty] #397: dropping invalid persisted extraArgs; the session launches without them: ${problem}`)
        request.extraArgs = undefined
        launch.extraArgsLeftOut?.(problem)
      }
    }
  },
}
