/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D14, D42, D33): what a status line gives, the same from both mappings. Scan A of the parity list
 * (remote-parity.test.ts) names each field only one side gives; this is its control, kept apart from the list, so that taking
 * an entry off the list cannot hide a field one side still lacks. Three fields were one-sided for the app only: the effort level and
 * the fast mode of Claude Code's tab on a machine (kept and mapped from the status the CLI posts there, as its local line maps them)
 * and the cost of the second assistant's (its counts times this computer's prices, the same sum its local telemetry makes). PR 8
 * gave a machine's side the rest: the limit of each model and the extra usage from the machine's own saved copy, and the second
 * assistant's limits by name, their time and its credits from its session there. What stays one-sided stays for a reason the list
 * gives: the account's email is read by this computer from the account itself, never from a status.
 */
import { describe, it, expect } from 'vitest'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { STATUS_DRIVERS } from '../../wp1/remote-parity-drivers'

const RECEIVER_STAMPS = ['sessionId', 'timestamp']
const CONVERSATION = ['transcriptPath', 'conversationId']
/** The fields still given by one side only, each for the reason the list names (D8). */
const STILL_ONE_SIDED: Readonly<Record<string, readonly string[]>> = {
  claude: ['accountEmail'],
}

describe('the fields of a status, the same from both mappings', () => {
  for (const id of PROVIDER_IDS) {
    it(`${id}: only the fields the list names for another reason are given by one side`, () => {
      const driver = STATUS_DRIVERS[id]
      expect(driver, `provider ${id} has no status driver`).toBeDefined()
      const local = driver.local()
      const remote = driver.remote()
      const one = [...local.filter((x) => !remote.includes(x)), ...remote.filter((x) => !local.includes(x))]
        .filter((n) => !RECEIVER_STAMPS.includes(n) && !CONVERSATION.includes(n))
        .sort()
      expect(one).toEqual([...(STILL_ONE_SIDED[id] ?? [])].sort())
    })
  }
})
