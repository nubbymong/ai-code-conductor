// The tips walk needs one tip that is due, the same one every time: tips are
// switched on, and every tip but the three the walk shows is put away, so the
// foot of the sidebar offers the Memory tip first, then the two about
// Tokenomics.
'use strict'

const fs = require('fs')
const path = require('path')

const SHOWN = ['tip.memory-visualiser', 'tip.tokenomics', 'tip.tokenomics-tokens']

module.exports = function states({ stage }) {
  const config = path.join(stage.RES, 'CONFIG')
  const change = (name, edit) => {
    const file = path.join(config, name)
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    edit(data)
    fs.writeFileSync(file, JSON.stringify(data, null, 2))
  }
  const library = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'tips-library.ts'), 'utf8')
  const ids = [...library.matchAll(/id: '(tip\.[^']+)'/g)].map((m) => m[1])
  const gone = SHOWN.filter((id) => !ids.includes(id))
  if (gone.length) throw new Error(`the tips walk shows tips that are gone: ${gone.join(', ')}`)
  change('settings.json', (s) => { s.showTips = true })
  change('usage-tracking.json', (u) => {
    u.tipsDismissed = Object.fromEntries(ids.filter((id) => !SHOWN.includes(id)).map((id) => [id, 1]))
  })
}
