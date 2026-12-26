// The Feature Guide's pictures (2.1.3-beta.45, GUIDE45). A feature's pictures
// are plain files of the build, and what lies where is one small text per
// feature and theme; scripts/guide-walks/unpack.cjs writes both before a build,
// and git ignores them. A build without them has none, and the page says so.
//
// The installed window is on file:// under a policy that lets pictures come
// from itself and from files (src/shared/csp-policy.ts): each picture is named
// by its address beside the page. Nothing is fetched by code and nothing goes
// through a blob.
import type { GuideName } from '../../shared/guide/types'
import type { GuidePack } from './player'

export type GuideTheme = 'dark' | 'light'
export type PackTexts = Readonly<Record<string, () => Promise<unknown>>>

/** The texts of the packs this build has, each loaded when its feature opens. */
const TEXTS: PackTexts = import.meta.glob('./pictures/*.json', { import: 'default' })

const PICTURE = /^[0-9a-f]{20}\.avif$/

export const pictureUrl = (name: string, base: string = document.baseURI): string => new URL(`guide-pictures/${name}`, base).href

/** A pack this feature can be drawn from: its own, of this theme, with a picture's step for each step of the walk. */
function usable(pack: GuidePack, feature: GuideName, theme: GuideTheme, steps: number): boolean {
  return pack?.v === 1 && pack.feature === feature && pack.theme === theme
    && Array.isArray(pack.steps) && pack.steps.length === steps
    && Array.isArray(pack.images) && pack.images.every((i) => PICTURE.test(i.name))
    && Array.isArray(pack.layers) && pack.layers.every((l) => l.i >= 0 && l.i < pack.images.length)
}

/** The pack of a feature in a theme, or null where the build has none that fits its walk. */
export async function loadPack(feature: GuideName, theme: GuideTheme, steps: number, texts: PackTexts = TEXTS): Promise<GuidePack | null> {
  const load = texts[`./pictures/${feature}-${theme}.json`]
  if (!load || steps === 0) return null
  try {
    const pack = (await load()) as GuidePack
    return usable(pack, feature, theme, steps) ? pack : null
  } catch {
    return null
  }
}
