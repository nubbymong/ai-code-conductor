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
    guide: ['machines', 'remote-sessions'],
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
  {
    // 2.1.3-beta.44: a machine left out of Transcripts and Tokenomics: the switch in its bar, and the same tick in the menu at the
    // bar's head. Its question's two buttons are the page's shared ones (BarParts Question), which are not mapped yet.
    id: 'machines.transcripts',
    name: 'Transcripts of a machine',
    files: [R + 'components/machines/Bars.tsx', R + 'components/machines/machineMenus.ts', R + 'components/MachinesPage.tsx', 'src/main/logging/machine-conversations.ts'],
    knowledge: [
      { section: 'machines', starts: 'Transcripts and Tokenomics of a machine (part of the remote sessions preview, from 2.1.3-beta.44)', covers: 'turn off Transcripts and usage in its bar, or untick Read transcripts and usage in the menu at the head of the bar' },
    ],
    guide: ['transcripts'],
    tour: [],
    elements: [
      {
        id: 'machines.transcripts.read', name: 'Transcripts and usage', anchor: { testid: 'machines-bar-transcripts' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], when: { place: ['machine'] }, does: 'Reads this machine\'s conversations, or leaves it out (it asks first)',
      },
      {
        id: 'machines.transcripts.menu', name: 'Machine menu', anchor: { menu: 31, testid: 'machines-bar-menu-menu' }, kinds: [],
        items: [
          {
            id: 'machines.transcripts.menu.read', name: 'Read transcripts and usage', anchor: { menu: 31, item: 'transcripts' }, kinds: ['choice'],
            states: ['ticked', 'unticked'], does: 'The same as the switch in the bar',
          },
          { id: 'machines.transcripts.menu.remove', name: 'Remove…', anchor: { menu: 31, item: 'remove' }, kinds: ['action'], does: 'Removes the machine, after asking' },
        ],
      },
      {
        id: 'machines.transcripts.saved', name: 'Machines left out', anchor: { setting: 'transcriptsMachinesOff' }, kinds: ['choice'],
        states: ['ticked', 'unticked'], does: 'The machines left out, saved with the settings',
      },
    ],
  },
] as const satisfies readonly MapFeature[]
