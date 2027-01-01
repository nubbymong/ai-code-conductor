// The window reads each assistant's name, colour and switch from its registered
// package. The app composes the packages before anything is drawn (main.tsx
// imports providers/compose-at-load first); a test of a window module that
// reads them imports this, and they are composed the same way before its first
// case. In a hook, so the file's own mocks and the constants they read stand
// first.
import { beforeAll } from 'vitest'

beforeAll(async () => {
  const { composeRendererProviders } = await import('../../src/renderer/providers')
  composeRendererProviders()
})
