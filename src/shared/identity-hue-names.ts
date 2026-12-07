// The words a person reads for each identity colour (2.1.3-beta.31,
// nubbymong/aicc_planning#534, the approved v3 mockup).
//
// The colour KEYS in identity-colors.ts are frozen identifiers, stored in
// config, and no longer hues: "indigo" is drawn green, "plum" gold, "pink"
// orange. A swatch that read its key aloud told the user the wrong colour.
// This map is the name each key is SHOWN and SPOKEN as. It changes no stored
// value: a key is still what is saved, and a name is never parsed back.
//
// One entry per key, named for the hue identity-colors.ts draws (its comments
// give each one's angle on the wheel). If a hex there is re-tuned far enough
// to change its hue, its name here changes with it.

import { IDENTITY_COLOR_KEYS, type IdentityColorKey } from './identity-colors'

export const IDENTITY_HUE_NAMES: Readonly<Record<IdentityColorKey, string>> = {
  'slate-blue': 'Sky', // cyan-blue ~195
  'pink': 'Orange', // orange-coral ~25
  'indigo': 'Green', // green ~140
  'violet': 'Purple', // purple-magenta ~300
  'plum': 'Gold', // amber-gold ~50
  'lavender': 'Blue', // blue ~225
  'rose': 'Rose', // rose-red ~352
  'orchid': 'Teal', // teal-green ~168
  'mauve': 'Violet', // violet ~268
  'periwinkle': 'Lime', // lime-olive ~95
}

/** The name a person reads for a colour key. A key this build does not know
 *  (a newer config read by an older app) reads as the plain word "Colour",
 *  never as the stored key. */
export function identityHueName(key: IdentityColorKey | string): string {
  return (IDENTITY_HUE_NAMES as Readonly<Record<string, string>>)[key] ?? 'Colour'
}

/** The swatches in the order every picker draws them (IDENTITY_COLOR_KEYS),
 *  each with its name. */
export const IDENTITY_HUE_SWATCHES: ReadonlyArray<{ key: IdentityColorKey; name: string }> =
  IDENTITY_COLOR_KEYS.map((key) => ({ key, name: IDENTITY_HUE_NAMES[key] }))

const MIDDOT = String.fromCharCode(0xb7)

/** The words on one swatch, for any picker (the Settings identity editor, the
 *  Accounts page's right bar):
 *  - `label`, its accessible name: "Set colour to Green", with " (current)"
 *    on the one in use when the picker says so;
 *  - `title`, its tooltip: the name, and, when other accounts already wear
 *    it, a middle dot and who ("used by Work, Docs"), as the add mode draws
 *    it. */
export function swatchWords(
  key: IdentityColorKey,
  opts: { current?: boolean; usedBy?: readonly string[] } = {},
): { label: string; title: string } {
  const name = identityHueName(key)
  const used = (opts.usedBy ?? []).filter((n) => n.trim() !== '')
  return {
    label: `Set colour to ${name}${opts.current ? ' (current)' : ''}`,
    title: used.length ? `${name} ${MIDDOT} used by ${used.join(', ')}` : name,
  }
}
