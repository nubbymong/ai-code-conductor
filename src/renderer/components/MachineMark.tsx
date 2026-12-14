import React from 'react'
import type { MachineKind } from '../../shared/machine-kinds'

// A machine's mark on its Machines page card (planning #518, the approved
// mockup "machines-uniform" v4, section 3.1): its system's shape as a low
// relief in the card's own surface, at the card's top-left and wholly inside
// it. It replaces the coloured tile of 2.1.3-beta.23 (aicc_planning#464): no
// system has a hue, so no colour tells one machine from another.
//
// One box for every system: 44 by 44 px (the card head's two lines), its
// corner at the card's own padding, 12 px before the text edge. A mark is
// centred in it by what it shows, at one optical size (the size rule below),
// and carries one relief: each part is drawn three times as a plain shape,
// its shade moved 1 px down and right, its light moved 1 px up and left, then
// its face over both, so only two thin edges show. The five tones are the
// panel's own colour, lighter and darker (--mark-* in styles.css). Plain
// vector shapes only: no filter, mask, gradient or id, so nothing is mounted
// for it and any number of cards can show the same mark.
//
// The shapes are the app's own simplified marks (no vendor logo file). macOS
// is a plain laptop outline: Apple's trademark guidelines do not allow its
// logo without permission (the owner's decision, 30 Nov 2026). The mark is
// decoration: the system's name is in the card's facts, in text.

/** What a system is called, where the card has no name of its own for it. */
export const MARK_LABELS: Readonly<Record<MachineKind, string>> = {
  windows: 'Windows',
  macos: 'macOS',
  ubuntu: 'Ubuntu',
  rocky: 'Rocky Linux',
  debian: 'Debian',
  fedora: 'Fedora',
  pi: 'Raspberry Pi',
  linux: 'Linux',
  unknown: 'System not known yet',
}

/** This computer's kind from its platform, where its system was not read. */
export const PLATFORM_KIND: Readonly<Record<string, MachineKind>> = { win32: 'windows', darwin: 'macos', linux: 'linux' }

/** The box every mark stands in, in CSS px. */
export const MARK_BOX = 44
/** A mark's visible bounds never pass this: its relief adds 1 px each side, and 1 px is left spare. */
export const MARK_LIMIT = 40
/** Every mark weighs what a disc this wide does: the area of its convex outline is the disc's. */
export const MARK_DISC = 36
/** How far the light and the shade stand off a part's edge (1 device pixel at 1x, 2 at 2x). */
export const MARK_RISE = 1
/** A machine that did not answer its last Check: the whole mark this faint. */
export const MARK_DIM_OPACITY = 0.55

/** A box: its corner and size. */
export interface MarkBounds { x: number; y: number; w: number; h: number }

/** What each of the app's shapes shows in its 32 by 32 drawing box (measured
 *  from its pixels): its bounds, and the area of its convex outline. */
export const MARK_SHOWN: Readonly<Record<MachineKind, MarkBounds & { hull: number }>> = {
  windows: { x: 4.4, y: 4.4, w: 23.2, h: 23.2, hull: 537.88 },
  macos: { x: 2.7, y: 6.4, w: 26.6, h: 18.9, hull: 435.888 },
  ubuntu: { x: 2, y: 2, w: 28, h: 28, hull: 615.752 },
  rocky: { x: 2, y: 2, w: 28, h: 28, hull: 615.752 },
  debian: { x: 4.75, y: 3.6, w: 21, h: 25.6, hull: 386.534 },
  fedora: { x: 3, y: 3, w: 26, h: 26, hull: 567.506 },
  pi: { x: 5.4, y: 3.5, w: 21.2, h: 26.7, hull: 486.583 },
  linux: { x: 6, y: 3.2, w: 20, h: 26.3, hull: 403.855 },
  unknown: { x: 10.5, y: 6.55, w: 11.2, h: 18.95, hull: 141.526 },
}

/** Marks with straight sides: their size is a whole, even number of px, so the sides fall on pixels. */
const SNAP: Readonly<Partial<Record<MachineKind, true>>> = { windows: true, macos: true, fedora: true }

/** A mark's fit: the scale and offset that put its shape in the box. `by`
 *  says which half of the size rule set the scale. */
export interface MarkFit { s: number; tx: number; ty: number; by: 'area' | 'limit' }

/**
 * The size rule: a mark is scaled until its convex outline has the area of a
 * MARK_DISC-wide disc, and no further than its longer side reaching
 * MARK_LIMIT. A mark with straight sides is then taken to the nearest size
 * that puts those sides on whole pixels. It is centred in the box by its
 * visible bounds.
 */
export function markFit(kind: MachineKind): MarkFit {
  const m = MARK_SHOWN[kind]
  const want = Math.sqrt((Math.PI * MARK_DISC * MARK_DISC) / 4 / m.hull)
  const long = Math.max(m.w, m.h)
  let s = Math.min(want, MARK_LIMIT / long)
  if (SNAP[kind]) s = (2 * Math.round((s * long) / 2)) / long
  return { s, tx: MARK_BOX / 2 - s * (m.x + m.w / 2), ty: MARK_BOX / 2 - s * (m.y + m.h / 2), by: want <= MARK_LIMIT / long ? 'area' : 'limit' }
}

/** Windows and macOS are all straight lines, so they are drawn on the pixel
 *  grid at the size the rule gives (in the box's own px), not scaled from the
 *  app's box: what each shows there. */
export const MARK_DRAWN_BOUNDS: Readonly<Partial<Record<MachineKind, MarkBounds>>> = {
  // Four 15 px squares 2 px apart.
  windows: { x: 6, y: 6, w: 32, h: 32 },
  // 3 px lines: the screen 30 by 22 px outside, the base 40 px wide with round ends, 3 px under it.
  macos: { x: 2, y: 8, w: 40, h: 28 },
}

/** What a mark shows in its box, before its relief's 1 px edges. */
export function markBounds(kind: MachineKind): MarkBounds {
  const drawn = MARK_DRAWN_BOUNDS[kind]
  if (drawn) return drawn
  const m = MARK_SHOWN[kind]
  const f = markFit(kind)
  return { x: f.tx + f.s * m.x, y: f.ty + f.s * m.y, w: f.s * m.w, h: f.s * m.h }
}

/** One part of a mark: a backing plate (lv 1: a disc, a body), the figure
 *  that stands on it or on the panel (lv 2), or a hole pressed into the face
 *  under it (ink, drawn once and with no edges). `disc`: cut at its plate's
 *  edge, with its light and shade. */
interface MarkPart { lv?: 1 | 2; ink?: true; disc?: true; draw: React.ReactNode }

const DEBIAN_SWIRL = 'M16.24 17.32L16.45 17.62L16.7 17.92L16.99 18.21L17.34 18.47L17.72 18.7L18.15 18.9L18.61 19.05L19.1 19.15L19.63 19.2L20.17 19.19L20.72 19.12L21.29 18.98L21.85 18.78L22.4 18.51L22.94 18.17L23.45 17.76L23.93 17.29L24.36 16.76L24.75 16.17L25.08 15.53L25.35 14.85L25.56 14.12L25.68 13.36L25.74 12.57L25.71 11.77L25.6 10.96L25.4 10.14L25.11 9.34L24.75 8.56L24.29 7.8L23.76 7.09L23.15 6.41L22.46 5.8L21.7 5.24L20.89 4.76L20.01 4.35L19.09 4.02L18.13 3.79L17.14 3.64L16.12 3.6L15.1 3.65L14.07 3.8L13.05 4.05L12.05 4.41L11.07 4.86L10.14 5.41L9.25 6.05L8.42 6.78L7.65 7.6L6.96 8.5L6.35 9.46L5.83 10.49L5.41 11.57L5.08 12.7L4.86 13.86L4.75 15.05L4.76 16.25L4.87 17.46L5.1 18.67L5.45 19.85L5.91 21.01L6.47 22.13L7.15 23.21L7.93 24.22L8.81 25.17L9.77 26.04L10.83 26.82L11.96 27.51L13.16 28.1L14.42 28.58L15.73 28.96L17.08 29.22L17.1 28.72L15.8 28.38L14.57 27.92L13.4 27.35L12.32 26.67L11.33 25.9L10.43 25.06L9.64 24.15L8.95 23.19L8.37 22.18L7.9 21.14L7.55 20.09L7.3 19.02L7.16 17.96L7.13 16.92L7.2 15.9L7.36 14.92L7.61 13.98L7.95 13.09L8.36 12.25L8.83 11.49L9.37 10.79L9.96 10.16L10.58 9.61L11.24 9.13L11.93 8.73L12.63 8.41L13.34 8.17L14.04 8L14.74 7.9L15.43 7.87L16.09 7.91L16.73 8.01L17.33 8.16L17.9 8.37L18.43 8.62L18.92 8.91L19.36 9.23L19.76 9.58L20.11 9.96L20.41 10.35L20.67 10.76L20.88 11.17L21.04 11.59L21.16 12L21.25 12.41L21.29 12.81L21.3 13.2L21.27 13.58L21.21 13.93L21.13 14.28L21.02 14.6L20.89 14.9L20.74 15.18L20.57 15.44L20.39 15.67L20.19 15.89L19.99 16.09L19.78 16.26L19.56 16.42L19.33 16.55L19.1 16.67L18.87 16.77L18.63 16.85L18.39 16.91L18.15 16.96L17.91 16.99L17.67 17L17.43 17L17.19 16.99L16.95 16.96L16.7 16.92L16.45 16.87Z'

const DISC = <g fill="currentColor"><circle cx="16" cy="16" r="14" /></g>
const berry = (cx: number, cy: number, r: number): MarkPart => ({ lv: 2, draw: <g fill="currentColor"><circle cx={cx} cy={cy} r={r} /></g> })

/** Each mark's parts, painted in order: in the app's 32 by 32 box, but for
 *  Windows and macOS, drawn in the 44 px box itself (MARK_DRAWN_BOUNDS). No
 *  colour is left in a shape: every fill and stroke is currentColor. */
const PARTS: Readonly<Record<MachineKind, readonly MarkPart[]>> = {
  windows: [
    { lv: 2, draw: <g fill="currentColor"><rect x="6" y="6" width="15" height="15" rx="1" /><rect x="23" y="6" width="15" height="15" rx="1" /><rect x="6" y="23" width="15" height="15" rx="1" /><rect x="23" y="23" width="15" height="15" rx="1" /></g> },
  ],
  // A neutral glyph, not a logo: a laptop's screen and base, outlines only.
  macos: [
    { lv: 2, draw: <g fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><rect x="8.5" y="9.5" width="27" height="19" rx="2.5" /><path d="M3.5 34.5H40.5" /></g> },
  ],
  ubuntu: [
    { lv: 1, draw: DISC },
    // The ring is three arcs (a relief has no colour to cut a whole ring with):
    // its length 2 x pi x 6.2, each arc a third less the 1.5 cut, the first cut centred on 0 degrees.
    { lv: 2, draw: <circle cx="16" cy="16" r="6.2" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="11.485 1.5" strokeDashoffset="-0.75" /> },
    { lv: 2, draw: <g fill="currentColor"><circle cx="5.8" cy="16" r="2.5" /><circle cx="21.1" cy="7.17" r="2.5" /><circle cx="21.1" cy="24.83" r="2.5" /></g> },
  ],
  rocky: [
    { lv: 1, draw: DISC },
    // The mountain's lines run past the disc and are cut at its edge, light and shade with them.
    { lv: 2, disc: true, draw: <g fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="miter"><path d="M3.2 24.6L18.4 9.4L30.3 21.3" /><path d="M11.7 16.1L24.5 28.9" /></g> },
  ],
  debian: [
    { lv: 2, draw: <g fill="currentColor"><path d={DEBIAN_SWIRL} /></g> },
  ],
  fedora: [
    { lv: 1, draw: <g fill="currentColor"><path d="M16 3A13 13 0 0 1 29 16A13 13 0 0 1 16 29H5.6Q3 29 3 26.4V16A13 13 0 0 1 16 3Z" /></g> },
    { lv: 2, draw: <g fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round"><path d="M21.8 10.8C21.8 9 20.4 7.6 18.6 7.6C16.7 7.6 15.3 9 15.3 10.9V20.9C15.3 22.9 13.8 24.5 11.8 24.5C9.9 24.5 8.5 23.1 8.5 21.3C8.5 19.6 9.8 18.3 11.5 18.3" /><path d="M11.4 14.9H19.3" /></g> },
  ],
  pi: [
    { lv: 1, draw: <g fill="currentColor"><path d="M16 9.4C10 9 5 13.6 5.4 18.8C5.8 23.8 11 30 16 30.2C21 30 26.2 23.8 26.6 18.8C27 13.6 22 9 16 9.4Z" /></g> },
    { lv: 2, draw: <g fill="currentColor"><path d="M15.4 10C11.6 10.2 7.6 8 6.4 3.6C10.8 3 14.8 5.4 15.4 10Z" /><path d="M16.6 10C20.4 10.2 24.4 8 25.6 3.6C21.2 3 17.2 5.4 16.6 10Z" /></g> },
    // The drupelets overlap their neighbours, so each is a part of its own:
    // the one painted later lies in front, lit along its own top-left.
    berry(12.3, 13.2, 3.3), berry(19.7, 13.2, 3.3), berry(9.3, 18.6, 3.3), berry(16, 18.4, 3.4), berry(22.7, 18.6, 3.3), berry(12.5, 23.7, 3.2), berry(19.5, 23.7, 3.2), berry(16, 27.5, 2.4),
  ],
  linux: [
    { lv: 1, draw: <g fill="currentColor"><ellipse cx="10.4" cy="27.4" rx="4.4" ry="2.1" /><ellipse cx="21.6" cy="27.4" rx="4.4" ry="2.1" /></g> },
    { lv: 1, draw: <g fill="currentColor"><path d="M16 3.2C12.6 3.2 10.6 5.8 10.6 9C10.6 11.4 10 12.8 8.6 15.2C7 18 6.2 20.4 6.2 22.6C6.2 26 9.4 27.6 16 27.6C22.6 27.6 25.8 26 25.8 22.6C25.8 20.4 25 18 23.4 15.2C22 12.8 21.4 11.4 21.4 9C21.4 5.8 19.4 3.2 16 3.2Z" /></g> },
    { lv: 2, draw: <g fill="currentColor"><path d="M16 13C12.6 13 10.2 17.2 10.2 21C10.2 24.6 12.5 26.3 16 26.3C19.5 26.3 21.8 24.6 21.8 21C21.8 17.2 19.4 13 16 13Z" /></g> },
    { lv: 2, draw: <g fill="currentColor"><ellipse cx="13.9" cy="8.2" rx="1.6" ry="2" /><ellipse cx="18.1" cy="8.2" rx="1.6" ry="2" /></g> },
    { ink: true, draw: <g fill="currentColor"><circle cx="14.3" cy="8.5" r=".75" /><circle cx="17.7" cy="8.5" r=".75" /></g> },
    { lv: 2, draw: <g fill="currentColor"><path d="M16 9.9L19.2 11.5L16 13.3L12.8 11.5Z" /></g> },
  ],
  // Not a system's logo: one thin stroke, stopped at the height limit, so it reads lighter on purpose.
  unknown: [
    { lv: 2, draw: <g fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M11.8 12.2a4.3 4.3 0 1 1 6.6 3.6c-1.5 1-2.4 1.9-2.4 3.7" /><path d="M16 24v.01" strokeWidth="3" /></g> },
  ],
}

/** A length as the transform writes it: four decimals at most. */
const num = (n: number): string => String(Math.round(n * 10000) / 10000)

/** A part in the box's own px: drawn there, or the app's shape fitted in it. */
function placed(kind: MachineKind, draw: React.ReactNode): React.ReactNode {
  if (MARK_DRAWN_BOUNDS[kind]) return draw
  const f = markFit(kind)
  return <g transform={`translate(${num(f.tx)} ${num(f.ty)}) scale(${num(f.s)})`}>{draw}</g>
}

/** The relief of one part: its shade, its light, then its face over both. */
function relief(kind: MachineKind, p: MarkPart, key: number): React.ReactNode {
  const g = placed(kind, p.draw)
  if (p.ink) return <g key={key} style={{ color: 'var(--mark-ink)' }}>{g}</g>
  const copies = (
    <>
      <g transform={`translate(${MARK_RISE} ${MARK_RISE})`} style={{ color: 'var(--mark-shade)' }}>{g}</g>
      <g transform={`translate(${-MARK_RISE} ${-MARK_RISE})`} style={{ color: 'var(--mark-light)' }}>{g}</g>
      <g style={{ color: p.lv === 1 ? 'var(--mark-plate)' : 'var(--mark-figure)' }} data-face="">{g}</g>
    </>
  )
  return p.disc
    ? <g key={key} style={{ clipPath: `circle(${MARK_DISC / 2}px at ${MARK_BOX / 2}px ${MARK_BOX / 2}px) view-box` }}>{copies}</g>
    : <React.Fragment key={key}>{copies}</React.Fragment>
}

/** How strong a plate part (lv 1) shows under its figure in a flat glyph. */
export const GLYPH_PLATE_OPACITY = 0.4

/**
 * 2.1.3-beta.38 (the Agent tools page's machine chips, the approved mockup
 * "Agent tools" v3): `kind`'s mark flat and in one colour (currentColor), at
 * `size` px, with no relief: a plate part (lv 1) faint under its figure, a
 * hole (ink) left out, the box cut square round what it shows. Named for a
 * screen reader by the system's name. A kind this build does not know draws
 * the unknown mark.
 */
export function MachineGlyph({ kind, size = 14 }: { kind: MachineKind; size?: number }) {
  const known: MachineKind = Object.prototype.hasOwnProperty.call(PARTS, kind) ? kind : 'unknown'
  const b = markBounds(known)
  const side = Math.max(b.w, b.h) + 2
  const x = b.x + b.w / 2 - side / 2
  const y = b.y + b.h / 2 - side / 2
  return (
    <svg
      role="img"
      aria-label={MARK_LABELS[known]}
      width={size}
      height={size}
      viewBox={`${num(x)} ${num(y)} ${num(side)} ${num(side)}`}
      focusable="false"
      className="block shrink-0"
      data-testid="machine-glyph"
      data-kind={known}
    >
      {PARTS[known].map((p, i) => {
        if (p.ink) return null
        const g = placed(known, p.draw)
        const clip = p.disc ? { clipPath: `circle(${MARK_DISC / 2}px at ${MARK_BOX / 2}px ${MARK_BOX / 2}px) view-box` } : {}
        return <g key={i} style={{ ...clip, opacity: p.lv === 1 ? GLYPH_PLATE_OPACITY : undefined }}>{g}</g>
      })}
    </svg>
  )
}

/**
 * `kind`'s mark in its 44 px box at the card's top-left padding corner: the
 * card it stands in is `relative isolate`, and the mark sits behind the
 * card's content, takes no click and no room. A machine that did not answer
 * its last Check has a fainter mark (`dim`), by one rule for every system;
 * the unknown mark is never dimmed. A kind this build does not know draws
 * the unknown mark.
 */
export function MachineMark({ kind, dim = false }: { kind: MachineKind; dim?: boolean }) {
  const known: MachineKind = Object.prototype.hasOwnProperty.call(PARTS, kind) ? kind : 'unknown'
  const faint = dim && known !== 'unknown'
  return (
    <span className="absolute left-4 top-4 w-11 h-11 z-[-1] pointer-events-none" aria-hidden="true">
      <svg
        className="block w-11 h-11 overflow-visible"
        viewBox={`0 0 ${MARK_BOX} ${MARK_BOX}`}
        focusable="false"
        style={faint ? { opacity: MARK_DIM_OPACITY } : undefined}
        data-testid="machine-mark"
        data-kind={known}
        data-dim={faint ? 'true' : undefined}
      >
        {PARTS[known].map((p, i) => relief(known, p, i))}
      </svg>
    </span>
  )
}
