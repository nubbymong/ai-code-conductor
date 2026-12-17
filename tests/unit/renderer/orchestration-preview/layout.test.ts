// @vitest-environment jsdom
/**
 * The Advanced Orchestration Preview's wires, 2.1.3-beta.39: one geometry for
 * the WebGL scene, the SVG fallback and the one-shot packet. The round 5 build's
 * own tests, ported as they were. Three aligned lanes with the same ports as the
 * board; no WebGL context is needed.
 */
import { expect, test } from 'vitest'
import { layout } from '../../../../src/renderer/components/orchestration-preview/layout'
import { chapters, snapshot } from '../../../../src/renderer/components/orchestration-preview/scenario'

function board() {
  const root = document.createElement('div')
  const node = (name: string, x: number, y: number) => {
    const box = document.createElement('div')
    box.dataset.node = name
    box.getBoundingClientRect = () => new DOMRect(x - 40, y, 80, 40)
    root.appendChild(box)
  }
  node('head', 150, 0)
  for (const [i, name] of ['maya', 'leo', 'jess'].entries()) {
    node(name, 50 + i * 100, 60)
    node(name + '-first', 50 + i * 100, 120)
    node(name + '-last', 50 + i * 100, 180)
  }
  root.getBoundingClientRect = () => new DOMRect(0, 0, 300, 300)
  node('runner', 50, 234)
  return root
}

test('the decision travels from Jess to the Coordinator, in the same direction as the approval message', () => {
  const step = chapters.findIndex((c) => c.label === 'Mission control')
  expect(snapshot(step).latest).toMatchObject({ from: 'jess', to: 'coordinator', state: 'Approved' })
  const packet = layout(board(), step).wires.find((w) => w.active && w.points.some((p) => p.y === 40))!
  expect(packet.points[0]).toEqual({ x: 250, y: 60 })
  expect(packet.points.at(-1)).toEqual({ x: 150, y: 40 })
})

test('verification routes the review below the team and shows the runner as a separate hop', () => {
  const diagram = layout(
    board(),
    chapters.findIndex((chapter) => chapter.label === 'Verification'),
  )
  const lines = diagram.wires.filter((w) => w.active)
  for (const wire of diagram.wires) {
    expect(wire.points.every(({ x, y }) => x >= 0 && x <= diagram.w && y >= 0 && y <= diagram.h)).toBe(true)
  }
  expect(lines.map((l) => l.id)).toEqual(['review-verifier', 'request-checks', 'evidence-approval'])
  const [review, request, evidence] = lines
  expect(review.points.some((p) => p.y > 274)).toBe(true)
  expect(request.points.at(-1)).toEqual({ x: 50, y: 234 })
  expect(evidence.points[0].y).toBe(274)
  expect(evidence.points.at(-1)).toEqual({ x: 250, y: 220 })
})
