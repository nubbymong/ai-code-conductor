// The walk of a web page in a session: the made-up page it opens is served by
// the recorder itself (../stand-in/shop-page.cjs).
'use strict'

const shop = require('../stand-in/shop-page.cjs')

module.exports = async () => { await shop.serve() }
