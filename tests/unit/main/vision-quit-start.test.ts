// The quit must refuse the browser starts that begin after it (2.1.3-beta.40, VISRACE40).
//
// The boot's timers (src/main/index.ts startVisionOnce: 1.5 s after the window
// loads, and an 8 s fallback) can fire once the quit has begun and its end has
// run; a start then takes a number above the quit's, nothing overtakes it, and
// it starts a browser nothing ends. quitTeardown now says first that no start
// may begin (refuseVisionStartsAtQuit), before the stop and the end.
//
// index.ts cannot be imported in a unit test, so the teardown is cut out of its
// source and run against fakes (tests/helpers/main-index-cut.ts); nothing starts.
import { describe, it, expect } from 'vitest'
import { runCut, quitTeardownSource } from '../../helpers/main-index-cut'

const TEARDOWN = quitTeardownSource()

describe('the quit teardown and the browser starts that come after it', () => {
  it('refuses them before it stops vision and ends the browser', () => {
    const order: string[] = []
    runCut<() => void>(TEARDOWN, {
      refuseVisionStartsAtQuit: () => { order.push('refuseVisionStartsAtQuit') },
      stopGlobalVision: () => { order.push('stopGlobalVision') },
      killSpawnedBrowser: () => { order.push('killSpawnedBrowser') },
    })()
    expect(order).toEqual(['refuseVisionStartsAtQuit', 'stopGlobalVision', 'killSpawnedBrowser'])
  })
})
