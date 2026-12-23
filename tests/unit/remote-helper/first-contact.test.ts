/**
 * The first contact with a machine: the `probe` script, the one exec an Add or
 * a Check sends before it knows what the machine's ssh shell is.
 *
 * - Its text closes its own input before it does anything else. The text is
 *   itself read from that input (`sh -s`), so no program it starts can take
 *   what follows, nor wait on an input that ssh holds open.
 */
import { describe, it, expect } from 'vitest'
import { scriptText } from '../../../src/main/remote-helper/scripts'

describe('the first-contact script', () => {
  it('closes its own input before anything else, so no program it starts reads or waits on the input its text came on', () => {
    expect(scriptText('probe').startsWith('exec </dev/null; ')).toBe(true)
  })
})
