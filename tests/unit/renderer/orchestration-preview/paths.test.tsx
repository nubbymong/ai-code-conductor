// @vitest-environment jsdom
/**
 * The Advanced Orchestration Preview's wire surface, 2.1.3-beta.39: unmounting
 * the pane releases its one stage and lets go of the document's theme. The round
 * 5 build's own test, ported to the app's harness (createRoot and act from react).
 */
import React from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, mount } from './dom'

const stage = vi.hoisted(() => ({ draw: vi.fn(), dispose: vi.fn() }))
vi.mock('../../../../src/renderer/components/orchestration-preview/scene', () => ({ createStage: () => stage }))
const { OrchestrationPreview } = await import('../../../../src/renderer/components/orchestration-preview/OrchestrationPreview')

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('unmount releases the active stage and disconnects the host theme', async () => {
  vi.stubGlobal('WebGL2RenderingContext', class {})
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const lane = this.dataset.node
    if (lane) return new DOMRect(lane.startsWith('leo') ? 320 : 40, 50, 210, 65)
    return new DOMRect(10, 10, 960, 510)
  })
  const pane = mount(<OrchestrationPreview />)
  expect(pane.container.querySelector('.nc')?.hasAttribute('data-theme')).toBe(false)
  expect(stage.draw).toHaveBeenCalled()
  pane.unmount()
  expect(stage.dispose).toHaveBeenCalledTimes(1)
  stage.draw.mockClear()
  document.documentElement.dataset.theme = 'light'
  await Promise.resolve()
  delete document.documentElement.dataset.theme
  expect(stage.draw).not.toHaveBeenCalled()
})
