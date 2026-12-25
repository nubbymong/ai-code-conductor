// The feature map (src/shared/feature-map) as plain data, for the recorder and
// used-by: bundled with the checkout's own esbuild, since the map imports the
// screens' word tables (.tsx).
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')

const REPO = path.resolve(__dirname, '..', '..', '..')

function loadMap() {
  const esbuild = require(path.join(REPO, 'node_modules', 'esbuild'))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-map-'))
  const out = path.join(dir, 'feature-map.cjs')
  esbuild.buildSync({ entryPoints: [path.join(REPO, 'src', 'shared', 'feature-map', 'index.ts')], bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', outfile: out, logLevel: 'silent' })
  const { FEATURE_MAP } = require(out)
  fs.rmSync(dir, { recursive: true, force: true })
  const byId = new Map()
  const add = (elements, feature) => {
    for (const e of elements) {
      byId.set(e.id, { ...e, files: feature.files })
      if (e.items) add(e.items, feature)
    }
  }
  for (const layer of FEATURE_MAP) for (const feature of layer.features) add(feature.elements, feature)
  return byId
}

/** The one selector a map anchor gives: a test id, or a test id prefix ending "*". */
function selectorOf(anchor) {
  const id = anchor && anchor.testid
  if (!id) throw new Error(`the map anchor ${JSON.stringify(anchor)} has no test id`)
  return id.endsWith('*') ? `[data-testid^="${id.slice(0, -1)}"]` : `[data-testid="${id}"]`
}

/** The map id of the element a file and a test id name, or null: a part a walk
 *  names that way is still written with its place on the map. A whole test id
 *  wins over a family of them (an anchor ending "*"). */
function mapIdOf(byId, ref) {
  if (!ref || !ref.file || !ref.testid) return null
  let family = null
  for (const [id, element] of byId) {
    const anchor = element.anchor && element.anchor.testid
    if (!anchor || !element.files.includes(ref.file)) continue
    if (anchor === ref.testid) return id
    if (anchor.endsWith('*') && ref.testid.startsWith(anchor.slice(0, -1))) family = family || id
  }
  return family
}

module.exports = { REPO, loadMap, selectorOf, mapIdOf }
