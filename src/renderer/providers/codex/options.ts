// Codex's own options (codexOptions) in the window: a tab's record holds the
// object itself, its indexing opt-out with it (the `options` member,
// providers/core/options.ts).
import type { Session } from '../../stores/sessionStore'
import type { OptionsPart } from '../core'

export const codexOptionsPart: OptionsPart = {
  field: 'codexOptions',
  toRecord: (options) => ({ codexOptions: options }),
  // A record that holds them keeps them: no other harness's fields are in them.
  toSaved: (record) => (record as Session).codexOptions,
}
