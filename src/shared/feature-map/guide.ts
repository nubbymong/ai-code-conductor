// Layer: Feature Guide (2.1.3-beta.45, GUIDE45): the page that shows the app itself, step by step, over its
// recorded windows (src/renderer/guide). The words and the pictures are the walks' (src/shared/guide/walks).
import type { MapFeature } from './types'

const R = 'src/renderer/guide/'

export const GUIDE_FEATURES = [
  {
    id: 'guide.page',
    name: 'The open feature',
    files: [R + 'Names.tsx', R + 'Feature.tsx', R + 'Step.tsx', R + 'Stage.tsx', R + 'Field.tsx'],
    knowledge: [],
    guide: [],
    assistants: { none: "The guide is the app's own help; it shows the same pages whatever a session runs." },
    elements: [
      { id: 'guide.page.topic', name: '[data]', anchor: { testid: 'guide-topic-*' }, kinds: ['action'], does: 'Unfolds the topic and opens its first guide; the open topic folds' },
      { id: 'guide.page.name', name: '[data]', anchor: { testid: 'guide-name-*' }, kinds: ['action'], does: 'Opens the feature, which plays through at its first visit' },
      { id: 'guide.page.step', name: '[data]', anchor: { testid: 'guide-step-*' }, kinds: ['action'], does: 'Plays that step once' },
      { id: 'guide.page.open-real', name: '[data]', anchor: { testid: 'guide-open-real' }, kinds: ['action'], does: 'Goes to the thing itself' },
      { id: 'guide.page.back', name: 'Step back', anchor: { testid: 'guide-back' }, kinds: ['action', 'hover'], does: 'Plays the step before', hover: 'Step back (Left arrow)' },
      { id: 'guide.page.play', name: 'Play or pause', anchor: { testid: 'guide-play' }, kinds: ['action', 'hover'], does: 'Plays or holds the steps', hover: 'Play or Pause (Space)' },
      { id: 'guide.page.next', name: 'Next step', anchor: { testid: 'guide-next' }, kinds: ['action', 'hover'], does: 'Plays the step after', hover: 'Next step (Right arrow)' },
      { id: 'guide.page.ask-off', name: 'Nothing can be asked', anchor: { testid: 'guide-ask-off' }, kinds: ['notice'] },
      { id: 'guide.page.surface', name: 'Feature Guide', anchor: { page: 'help' }, kinds: ['status'], states: ['shown'] },
    ],
  },
] as const satisfies readonly MapFeature[]
