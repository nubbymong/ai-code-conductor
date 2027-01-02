// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mountEditor, stubBridge, resetStores, type Mounted } from '../../helpers/config-editor'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'

// 2.1.3-beta.39: the config editor draws the identity colours straight from
// the curated key list (the session dialog's IDENTITY_SWATCHES re-export is gone).
let mounted: Mounted | null = null
beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { mounted?.unmount(); mounted = null })

describe('the identity colours the editor offers', () => {
  it('offers exactly the curated identity keys', async () => {
    mounted = await mountEditor()
    const keys = [...mounted.el.querySelectorAll('[data-ux-id^="colour-"]')].map((d) => d.getAttribute('data-ux-id')!.replace('colour-', ''))
    expect(keys).toEqual([...IDENTITY_COLOR_KEYS])
  })
  it('offers no reserved status/brand/link hue', async () => {
    mounted = await mountEditor()
    const keys = [...mounted.el.querySelectorAll('[data-ux-id^="colour-"]')].map((d) => d.getAttribute('data-ux-id')!.replace('colour-', ''))
    for (const banned of ['red', 'green', 'teal', 'amber', 'yellow', 'sky', 'blue', 'copper']) {
      expect(keys).not.toContain(banned)
    }
  })
})
