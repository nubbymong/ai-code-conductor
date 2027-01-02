// ./pty-spawn-waits-for-spawn-folders.test.ts as a Mac runs it, so Windows and Linux see what only a Mac start does.
import { afterAll } from 'vitest'

const real = process.platform
Object.defineProperty(process, 'platform', { value: 'darwin' })
afterAll(() => { Object.defineProperty(process, 'platform', { value: real }) })

await import('./pty-spawn-waits-for-spawn-folders.test')
