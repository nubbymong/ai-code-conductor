// Layer: the Machines page (2.1.3-beta.42, lane MACP41 stage 8; the map starts here with the one part that stage adds). A remote
// machine's Setup section: what its last Check found missing, one row for each setting with its place on that machine, and the one
// count on its card that opens the bar there. The rest of the page is not mapped yet: its sites are counted in their own files.
// Its three presses (the count, Check again, Copy command) are drawn by the page's shared button parts, which the judge's scan does not
// read as sites of their own, so they are not elements here: machines-setup.test.tsx and machines-setup-copy.test.tsx hold them.
// Stage 9: a tab's notice Nobody signed in there leads here with its row lit once (lib/pictureToast.ts). Its button is the tab
// notice's one action, which every notice shares and which is not mapped yet: picture-toast-machines.test.tsx holds it.
import type { MapFeature } from './types'

const R = 'src/renderer/'

export const MACHINES_FEATURES = [
  {
    id: 'machines.setup',
    name: 'Machine setup',
    files: [R + 'components/machines/SetupParts.tsx', R + 'lib/pictureToast.ts', 'src/shared/machine-setup-rows.ts', 'src/shared/machine-reason-words.ts'],
    knowledge: [
      { section: 'machines', starts: 'What a machine needs (part of the remote sessions preview, from 2.1.3-beta.42)', covers: 'Setup has one row for each missing setting' },
      { section: 'machines', starts: 'What a machine needs (part of the remote sessions preview, from 2.1.3-beta.42)', covers: 'has one button, Open Machines, which shows the Machines page' },
    ],
    guide: [],
    tour: [],
    elements: [
      {
        id: 'machines.setup.name', name: 'Setup label', anchor: { testid: 'machines-bar-setup-name' }, kinds: ['hover'],
        when: { place: ['machine'] }, hover: 'The ability the setting is for, where the label is short (Image paste and Snap)',
      },
      {
        id: 'machines.setup.path', name: 'Setup place', anchor: { testid: 'machines-bar-setup-path' }, kinds: ['hover'],
        when: { place: ['machine'] }, hover: 'What limits that place, or the switch full name where the path stops before it',
      },
      {
        id: 'machines.setup.works-item', name: 'Works name', anchor: { testid: 'machines-bar-setup-works-item' }, kinds: ['hover'],
        when: { place: ['machine'] }, hover: 'The ability the name stands for (Keep the session after a disconnect), or which value was read (plugged in)',
      },
    ],
  },
] as const satisfies readonly MapFeature[]
