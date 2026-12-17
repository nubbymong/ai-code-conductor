import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from 'three'
import type { Layout, Point } from './layout'

// An orthographic model in logical pixels. One batched mesh for all participant paths and junctions.
// The SVG fallback and the GPU share the same rounded paths.
type V = [number, number, number]
type Ink = (key: string) => Color
const mix = (a: Color, b: Color, t: number) => a.clone().lerp(b, t)
class Batch {
  pos: number[] = []
  rgb: number[] = []
  vertex(v: V, c: Color) {
    this.pos.push(...v)
    this.rgb.push(c.r, c.g, c.b)
  }
  face(a: V, b: V, c: V, col: Color, c2 = col, c3 = col) {
    this.vertex(a, col)
    this.vertex(b, c2)
    this.vertex(c, c3)
  }
  quad(a: V, b: V, c: V, d: V, col: Color, k = col, l = col, m = col) {
    this.face(a, b, c, col, k, l)
    this.face(a, c, d, col, l, m)
  }
  disc(x: number, y: number, z: number, r: number, c: Color, edge = c) {
    const pt = (q: number): V => [
      x + Math.cos((q * Math.PI) / 16) * r,
      y + Math.sin((q * Math.PI) / 16) * r,
      z,
    ]
    for (let i = 0; i < 32; i++) this.face([x, y, z], pt(i), pt(i + 1), c, edge, edge)
  }
  line(pts: Point[], width: number, z: number, col: Color, round = true) {
    const r = width / 2
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        d = Math.hypot(b.x - a.x, b.y - a.y)
      if (d < 0.001) continue
      const dx = ((b.y - a.y) / d) * r,
        dy = ((a.x - b.x) / d) * r
      this.quad(
        [a.x + dx, a.y + dy, z],
        [b.x + dx, b.y + dy, z],
        [b.x - dx, b.y - dy, z],
        [a.x - dx, a.y - dy, z],
        col,
      )
    }
    if (round) for (const p of pts) this.disc(p.x, p.y, z, r, col)
  }
  geometry() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.rgb, 3))
    return g
  }
}
function build(l: Layout, ink: Ink) {
  const batch = new Batch()
  const line = mix(ink('border-strong'), ink('text-secondary'), 0.29)
  for (const wire of l.wires) {
    const pts = wire.points
    batch.line(pts, wire.active ? 2 : 1.5, 1, wire.active ? ink('brand') : line, false)
    for (const p of [pts[0], pts[pts.length - 1]]) {
      batch.disc(p.x, p.y, 2, 5, ink('surface-base'))
      batch.disc(p.x, p.y, 3, 3, ink(wire.active ? 'brand' : 'text-secondary'))
    }
  }
  return batch.geometry()
}
// A natural loss may already have been marked restorable before teardown.
// This listener retains neither a React owner nor a disposed Three renderer.
function retireRestoredContext(event: Event) {
  const canvas = event.currentTarget as HTMLCanvasElement
  canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
}

export function createStage(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
    preserveDrawingBuffer: false,
  })
  if (!gl) return null
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
  } catch (error) {
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    throw error
  }
  const scene = new Scene(),
    camera = new OrthographicCamera(0, 1, 0, 1, 1, 300)
  const material = new MeshBasicMaterial({ vertexColors: true, side: 2 })
  const mesh = new Mesh(new BufferGeometry(), material)
  mesh.frustumCulled = false
  camera.position.z = 150
  scene.add(mesh)
  return {
    draw(l: Layout) {
      const vars = getComputedStyle(canvas)
      const palette = new Map<string, Color>()
      const ink: Ink = (key) => {
        if (!palette.has(key)) palette.set(key, new Color(vars.getPropertyValue('--' + key).trim()))
        return palette.get(key)!
      }
      const ratio = Math.min(window.devicePixelRatio || 1, 1.65, Math.sqrt(2400000 / (l.w * l.h)))
      if (camera.right !== l.w || camera.bottom !== l.h || ratio !== renderer.getPixelRatio()) {
        renderer.setPixelRatio(ratio)
        renderer.setSize(l.w, l.h, false)
        camera.right = l.w
        camera.bottom = l.h
        camera.updateProjectionMatrix()
      }
      mesh.geometry.dispose()
      mesh.geometry = build(l, ink)
      renderer.render(scene, camera)
    },
    dispose() {
      mesh.geometry.dispose()
      material.dispose()
      try {
        if (gl.isContextLost()) {
          canvas.addEventListener('webglcontextrestored', retireRestoredContext, { once: true })
        } else {
          renderer.forceContextLoss()
        }
      } finally {
        renderer.dispose()
      }
    },
  }
}
