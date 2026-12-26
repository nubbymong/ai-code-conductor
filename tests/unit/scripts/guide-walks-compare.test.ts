/**
 * [host] Which steps of the Feature Guide look different from the pictures that
 * shipped (scripts/guide-walks/compare.py): each step's picture at rest, built
 * from the pack's layers, compared part by part with the packer's own reading
 * of what changed.
 *
 * Its check makes its own pictures, packs them with pack.py and compares the
 * packs. It runs here where Python has Pillow and numpy. CI's test jobs have
 * neither, so the check runs in the packing job of guide-walks.yml, which
 * installs them at the versions of scripts/guide-walks/requirements.txt, and by
 * hand (python -B scripts/guide-walks/compare.py --self-test).
 */
import { describe, it, expect } from 'vitest'
import { execFileSync } from 'child_process'
import { join, resolve } from 'path'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
const python = process.platform === 'win32' ? 'python' : 'python3'
const hasPillow = (() => {
  try {
    execFileSync(python, ['-c', 'import numpy, PIL.Image; PIL.Image.init(); assert ".avif" in PIL.Image.registered_extensions()'], { stdio: 'ignore', timeout: 60000 })
    return true
  } catch { return false }
})()

describe('the pictures at rest against the ones that shipped', () => {
  it.runIf(hasPillow)('names the steps that look different, are new or are gone, and none that only got there another way', () => {
    const out = execFileSync(python, ['-B', join(WALKS, 'compare.py'), '--self-test'], { encoding: 'utf8', timeout: 180000 })
    expect(out).toContain('self-test: ok')
  }, 190000)
})
