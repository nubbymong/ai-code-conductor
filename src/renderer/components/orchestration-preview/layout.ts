import { chapters, detours, ids, people } from './scenario'
export type Point = { x: number; y: number }
export type Wire = { id: string; points: Point[]; path: string; active: boolean }
export type Layout = { w: number; h: number; wires: Wire[] }

// One token draws every wire that is not in its chapter's list, in WebGL and in the SVG fallback alike,
// so a lost context does not change the look. It is the name of the app's colour token, without its dashes.
export const INACTIVE_WIRE = 'text-muted'

// The same pixels drive WebGL, the SVG fallback and the one-shot handoff.
function line(a: Point, b: Point, active: boolean, id: string, centre = (a.y + b.y) / 2): Wire {
  const points = [a]
  if (a.x === b.x) {
    points.push({ x: a.x, y: centre })
  } else {
    const dir = Math.sign(centre - a.y)
    const dx = Math.sign(b.x - a.x)
    const radius = Math.min(12, Math.abs(centre - a.y), Math.abs(b.x - a.x) / 2)
    const bend = (from: Point, control: Point, to: Point) => {
      points.push(from)
      for (let i = 1; i <= 10; i++) {
        const t = i / 10,
          k = 1 - t
        points.push({
          x: k * k * from.x + 2 * k * t * control.x + t * t * to.x,
          y: k * k * from.y + 2 * k * t * control.y + t * t * to.y,
        })
      }
    }
    bend({ x: a.x, y: centre - radius * dir }, { x: a.x, y: centre }, { x: a.x + radius * dx, y: centre })
    bend(
      { x: b.x - radius * dx, y: centre },
      { x: b.x, y: centre },
      { x: b.x, y: centre + radius * Math.sign(b.y - centre) },
    )
  }
  points.push(b)
  return { id, points, path: 'M' + points.map((p) => p.x + ' ' + p.y).join(' L'), active }
}
// A rounded detour keeps the review on the outer margin, clear of Leo’s work.
function outside(start: Point, end: Point, width: number, y: number): Wire {
  const via = [start, { x: width - 4, y: start.y }, { x: width - 4, y }, { x: 4, y }, { x: 4, y: end.y }, end]
  const points: Point[] = [start]
  for (let i = 1; i < via.length - 1; i++) {
    const corner = via[i]
    const near = (other: Point) => ({
      x: corner.x + Math.sign(other.x - corner.x) * Math.min(7, Math.abs(other.x - corner.x) / 2),
      y: corner.y + Math.sign(other.y - corner.y) * Math.min(7, Math.abs(other.y - corner.y) / 2),
    })
    const a = near(via[i - 1]),
      b = near(via[i + 1])
    for (let j = 0; j <= 8; j++) {
      const t = j / 8,
        k = 1 - t
      points.push({
        x: k * k * a.x + 2 * k * t * corner.x + t * t * b.x,
        y: k * k * a.y + 2 * k * t * corner.y + t * t * b.y,
      })
    }
  }
  points.push(end)
  return {
    id: 'review-verifier',
    active: false,
    points,
    path: 'M' + points.map((p) => p.x + ' ' + p.y).join(' L'),
  }
}

export function layout(el: HTMLElement, step: number): Layout {
  const wires: Wire[] = []
  const bounds = el.getBoundingClientRect()
  const box = (name: string) =>
    el.querySelector<HTMLElement>('[data-node="' + name + '"]')!.getBoundingClientRect()
  const point = (name: string, bottom: boolean, fraction = 0.5): Point => {
    const r = box(name)
    return { x: r.left - bounds.left + r.width * fraction, y: (bottom ? r.bottom : r.top) - bounds.top }
  }
  const { label, wires: active } = chapters[step]
  const enabled = (id: string) => active.some((key) => key === id)
  const detour = detours.includes(label)
  function connect(a: string, b: string, id = a + '-' + b) {
    wires.push(line(point(a, true), point(b, false), enabled(id), id))
  }
  // In a single column, records are grouped by person without graphical connectors.
  if (box('maya').left !== box('leo').left) {
    for (const person of ids(people)) {
      if (enabled('approval-to-coordinator') && person === 'jess') {
        wires.push(line(point(person, false), point('head', true), true, 'approval-to-coordinator'))
      } else connect('head', person)
      connect(person, person + '-first')
      if (label !== 'Plan' && label !== 'Machines' && (!detour || person === 'leo')) {
        connect(person + '-first', person + '-last')
      }
    }
    if (enabled('initial-request')) {
      const a = point('maya-last', true),
        b = point('jess-last', true)
      wires.push(line(a, b, true, 'initial-request', Math.max(a.y, b.y) + 14))
    }
    if (enabled('web-review')) {
      const a = point('maya-first', true, 0.7),
        b = point('jess-first', true, 0.3)
      const route = (Math.max(a.y, b.y) + point('leo-last', false).y) / 2
      wires.push(line(a, b, true, 'web-review', route))
    }
    if (detour) {
      const side = (name: string, fraction: number) => {
        const p = point(name, false, fraction)
        return { x: p.x, y: p.y + box(name).height / 2 }
      }
      const start = point('runner', true),
        end = point('jess-last', true)
      const bottom = Math.max(start.y, end.y, point('leo-last', true).y)
      wires.push(outside(side('jess-first', 1), side('maya-last', 0), bounds.width, bottom + 17))
      connect('maya-last', 'runner', 'request-checks')
      wires.push(line(start, end, enabled('evidence-approval'), 'evidence-approval', bottom + 7))
    }
  }
  return { w: Math.ceil(bounds.width), h: Math.ceil(bounds.height), wires }
}
