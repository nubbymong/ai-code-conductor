import React from 'react'
import type { MachineKind } from '../../shared/machine-kinds'

// The mark a Machines page card leads with (2.1.3-beta.23, aicc_planning#464;
// the approved mockup "machines-464"): each system's familiar shape and
// colour, drawn here as the app's own simplified marks (no vendor logo file),
// in a rounded tile tinted with the mark's hue. macOS is the exception: Apple's
// trademark guidelines do not allow its logo without permission, so a Mac gets
// a plain laptop outline (the owner's decision, 30 Nov 2026), and its card
// names it "macOS" beside it. A machine that did not answer its last Check has
// its mark greyed; one whose system is not known yet has a question mark in a
// dashed tile. No mark uses an id (a gradient or a clip), so any number of
// cards can show the same one.

/** What a mark is called, for its tile's label and hover text. */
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

/** The hue each tile is tinted with. */
const HUES: Readonly<Record<MachineKind, string>> = {
  windows: '#2aa3ff', macos: '#c9d1da', ubuntu: '#e95420', rocky: '#10b981', debian: '#e21c5f', fedora: '#51a2da', pi: '#d2245a', linux: '#f2b632', unknown: '',
}

const DEBIAN_SWIRL = 'M16.24 17.32L16.45 17.62L16.7 17.92L16.99 18.21L17.34 18.47L17.72 18.7L18.15 18.9L18.61 19.05L19.1 19.15L19.63 19.2L20.17 19.19L20.72 19.12L21.29 18.98L21.85 18.78L22.4 18.51L22.94 18.17L23.45 17.76L23.93 17.29L24.36 16.76L24.75 16.17L25.08 15.53L25.35 14.85L25.56 14.12L25.68 13.36L25.74 12.57L25.71 11.77L25.6 10.96L25.4 10.14L25.11 9.34L24.75 8.56L24.29 7.8L23.76 7.09L23.15 6.41L22.46 5.8L21.7 5.24L20.89 4.76L20.01 4.35L19.09 4.02L18.13 3.79L17.14 3.64L16.12 3.6L15.1 3.65L14.07 3.8L13.05 4.05L12.05 4.41L11.07 4.86L10.14 5.41L9.25 6.05L8.42 6.78L7.65 7.6L6.96 8.5L6.35 9.46L5.83 10.49L5.41 11.57L5.08 12.7L4.86 13.86L4.75 15.05L4.76 16.25L4.87 17.46L5.1 18.67L5.45 19.85L5.91 21.01L6.47 22.13L7.15 23.21L7.93 24.22L8.81 25.17L9.77 26.04L10.83 26.82L11.96 27.51L13.16 28.1L14.42 28.58L15.73 28.96L17.08 29.22L17.1 28.72L15.8 28.38L14.57 27.92L13.4 27.35L12.32 26.67L11.33 25.9L10.43 25.06L9.64 24.15L8.95 23.19L8.37 22.18L7.9 21.14L7.55 20.09L7.3 19.02L7.16 17.96L7.13 16.92L7.2 15.9L7.36 14.92L7.61 13.98L7.95 13.09L8.36 12.25L8.83 11.49L9.37 10.79L9.96 10.16L10.58 9.61L11.24 9.13L11.93 8.73L12.63 8.41L13.34 8.17L14.04 8L14.74 7.9L15.43 7.87L16.09 7.91L16.73 8.01L17.33 8.16L17.9 8.37L18.43 8.62L18.92 8.91L19.36 9.23L19.76 9.58L20.11 9.96L20.41 10.35L20.67 10.76L20.88 11.17L21.04 11.59L21.16 12L21.25 12.41L21.29 12.81L21.3 13.2L21.27 13.58L21.21 13.93L21.13 14.28L21.02 14.6L20.89 14.9L20.74 15.18L20.57 15.44L20.39 15.67L20.19 15.89L19.99 16.09L19.78 16.26L19.56 16.42L19.33 16.55L19.1 16.67L18.87 16.77L18.63 16.85L18.39 16.91L18.15 16.96L17.91 16.99L17.67 17L17.43 17L17.19 16.99L16.95 16.96L16.7 16.92L16.45 16.87Z'

/** Each mark, in a 32 by 32 box. */
const MARKS: Readonly<Record<MachineKind, React.ReactNode>> = {
  windows: (
    <g fill="#2f9bff">
      <rect x="4.4" y="4.4" width="10.9" height="10.9" rx=".7" />
      <rect x="16.7" y="4.4" width="10.9" height="10.9" rx=".7" />
      <rect x="4.4" y="16.7" width="10.9" height="10.9" rx=".7" />
      <rect x="16.7" y="16.7" width="10.9" height="10.9" rx=".7" />
    </g>
  ),
  // A neutral glyph, not a logo: a laptop's screen and base, outlines only.
  macos: (
    <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="7" y="7.5" width="18" height="12.5" rx="1.6" />
      <path d="M3.8 24.2H28.2" />
    </g>
  ),
  ubuntu: (
    <>
      <circle cx="16" cy="16" r="14" fill="#e95420" />
      <circle cx="16" cy="16" r="6.2" fill="none" stroke="#fff" strokeWidth="3" />
      <g stroke="#e95420" strokeWidth="1.5"><path d="M19 16H25.5" /><path d="M14.5 18.6L11.25 24.23" /><path d="M14.5 13.4L11.25 7.77" /></g>
      <g fill="#fff" stroke="#e95420" strokeWidth="1.3"><circle cx="5.8" cy="16" r="2.5" /><circle cx="21.1" cy="7.17" r="2.5" /><circle cx="21.1" cy="24.83" r="2.5" /></g>
    </>
  ),
  rocky: (
    <>
      <circle cx="16" cy="16" r="14" fill="#10b981" />
      {/* The mountain's lines stop at the circle's edge (no clip). */}
      <g fill="none" stroke="#fff" strokeWidth="3.2" strokeLinejoin="miter"><path d="M4.6 23.2L18.4 9.4L28.9 19.9" /><path d="M11.7 16.1L23.1 27.5" /></g>
    </>
  ),
  debian: <path fill="#ee2a66" d={DEBIAN_SWIRL} />,
  fedora: (
    <>
      <path fill="#51a2da" d="M16 3A13 13 0 0 1 29 16A13 13 0 0 1 16 29H5.6Q3 29 3 26.4V16A13 13 0 0 1 16 3Z" />
      <g fill="none" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21.8 10.8C21.8 9 20.4 7.6 18.6 7.6C16.7 7.6 15.3 9 15.3 10.9V20.9C15.3 22.9 13.8 24.5 11.8 24.5C9.9 24.5 8.5 23.1 8.5 21.3C8.5 19.6 9.8 18.3 11.5 18.3" />
        <path d="M11.4 14.9H19.3" />
      </g>
    </>
  ),
  pi: (
    <>
      <g fill="#6cc04a"><path d="M15.4 10C11.6 10.2 7.6 8 6.4 3.6C10.8 3 14.8 5.4 15.4 10Z" /><path d="M16.6 10C20.4 10.2 24.4 8 25.6 3.6C21.2 3 17.2 5.4 16.6 10Z" /></g>
      <path fill="#8a1540" d="M16 9.4C10 9 5 13.6 5.4 18.8C5.8 23.8 11 30 16 30.2C21 30 26.2 23.8 26.6 18.8C27 13.6 22 9 16 9.4Z" />
      <g fill="#dc2863"><circle cx="12.3" cy="13.2" r="3.3" /><circle cx="19.7" cy="13.2" r="3.3" /><circle cx="9.3" cy="18.6" r="3.3" /><circle cx="16" cy="18.4" r="3.4" /><circle cx="22.7" cy="18.6" r="3.3" /><circle cx="12.5" cy="23.7" r="3.2" /><circle cx="19.5" cy="23.7" r="3.2" /><circle cx="16" cy="27.5" r="2.4" /></g>
    </>
  ),
  linux: (
    <>
      <g fill="#f5b92e"><ellipse cx="10.4" cy="27.4" rx="4.4" ry="2.1" /><ellipse cx="21.6" cy="27.4" rx="4.4" ry="2.1" /></g>
      <path fill="#14171b" stroke="#aeb7c2" strokeWidth=".8" d="M16 3.2C12.6 3.2 10.6 5.8 10.6 9C10.6 11.4 10 12.8 8.6 15.2C7 18 6.2 20.4 6.2 22.6C6.2 26 9.4 27.6 16 27.6C22.6 27.6 25.8 26 25.8 22.6C25.8 20.4 25 18 23.4 15.2C22 12.8 21.4 11.4 21.4 9C21.4 5.8 19.4 3.2 16 3.2Z" />
      <path fill="#f4f6f8" d="M16 13C12.6 13 10.2 17.2 10.2 21C10.2 24.6 12.5 26.3 16 26.3C19.5 26.3 21.8 24.6 21.8 21C21.8 17.2 19.4 13 16 13Z" />
      <g fill="#f4f6f8"><ellipse cx="13.9" cy="8.2" rx="1.6" ry="2" /><ellipse cx="18.1" cy="8.2" rx="1.6" ry="2" /></g>
      <g fill="#14171b"><circle cx="14.3" cy="8.5" r=".75" /><circle cx="17.7" cy="8.5" r=".75" /></g>
      <path fill="#f5a02a" d="M16 9.9L19.2 11.5L16 13.3L12.8 11.5Z" />
    </>
  ),
  unknown: (
    <g fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11.8 12.2a4.3 4.3 0 1 1 6.6 3.6c-1.5 1-2.4 1.9-2.4 3.7" />
      <path d="M16 24v.01" strokeWidth="3" />
    </g>
  ),
}

/**
 * The tile: `kind`'s mark, greyed when `dim` (the machine did not answer
 * its last Check), at `size` pixels (44 on a card). Its label names the
 * system, and says when it is not reachable.
 */
export function MachineMark({ kind, dim = false, size = 44 }: { kind: MachineKind; dim?: boolean; size?: number }) {
  const known = Object.prototype.hasOwnProperty.call(MARKS, kind) ? kind : 'unknown'
  const label = dim && known !== 'unknown' ? `${MARK_LABELS[known]}, not reachable` : MARK_LABELS[known]
  const hue = HUES[known]
  const tile: React.CSSProperties = known === 'unknown'
    ? { background: 'transparent', border: '1.5px dashed var(--border-strong)', color: 'var(--text-muted)' }
    : {
        background: `color-mix(in srgb, ${hue} 14%, var(--surface-overlay))`,
        border: `1px solid color-mix(in srgb, ${hue} 34%, transparent)`,
        color: 'var(--text-primary)',
        ...(dim ? { filter: 'grayscale(1)', opacity: 0.7 } : {}),
      }
  const glyph = Math.round((size * 30) / 44)
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="flex-none inline-flex items-center justify-center"
      style={{ width: size, height: size, borderRadius: Math.round(size / 4), ...tile }}
      data-testid="machine-mark"
      data-kind={known}
      data-dim={dim && known !== 'unknown' ? 'true' : undefined}
    >
      <svg width={glyph} height={glyph} viewBox="0 0 32 32" aria-hidden="true" focusable="false">{MARKS[known]}</svg>
    </span>
  )
}
