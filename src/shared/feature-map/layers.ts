// The layers of the feature map (2.1.3-beta.42, lane FMAP): an id, the name a
// reader sees and a few words saying where on screen it is. The one file the
// app's own code may import from the map (the tip card names a tip's layer).
export const LAYERS = [
  { id: 'tab-strip', name: 'Tab strip', where: 'the strip of tabs above the terminal, with the page tab at its right end' },
  { id: 'settings', name: 'Settings', where: 'the Settings page, a group of switches under each tab' },
] as const

export type LayerId = (typeof LAYERS)[number]['id']
