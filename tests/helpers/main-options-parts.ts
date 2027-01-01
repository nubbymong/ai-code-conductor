// The two packages' options parts stood in main's registry, for a test of main's
// own checks (a restored start, a saved file's read) that composes no package:
// each of those checks asks the registered packages (harnessOptionsParts), and
// the part rides on a package's launch part. The launch part stood in here
// owns no field of a request, so a start's other checks answer as they do with
// no package at all.
import { registerProvider, tryGetProvider } from '../../src/main/providers'
import { CLAUDE_OPTIONS_PART } from '../../src/main/providers/claude/options'
import { CODEX_OPTIONS_PART } from '../../src/main/providers/codex/options'
import type { SessionProvider } from '../../src/main/providers/types'

const NO_LAUNCH_FIELDS = { owner: 'a test', keys: [], windowKeys: [], requires: [], parse: () => ({ ok: true, part: {} }) }

export function standMainOptionsParts(): void {
  for (const [id, options] of [['claude', CLAUDE_OPTIONS_PART], ['codex', CODEX_OPTIONS_PART]] as const) {
    if (!tryGetProvider(id)) registerProvider({ id, spawnPart: { ...NO_LAUNCH_FIELDS, options } } as unknown as SessionProvider)
  }
}
