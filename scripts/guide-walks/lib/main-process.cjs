// The app's main process, reached from the recorder over the Node inspector the
// stage's launcher opens (scripts/readme-shots/stage/launch.js, which sizes the
// window the same way). For what a walk gives the app where it reads it, and no
// change of the product.
'use strict'

const http = require('http')

const PORT = 9229

const getJson = (url) => new Promise((resolve, reject) => {
  http.get(url, (res) => { let b = ''; res.on('data', (c) => { b += c }); res.on('end', () => { try { resolve(JSON.parse(b)) } catch (e) { reject(e) } }) }).on('error', reject)
})

/** Runs `body`, the text of a function's body that may call require, in the
 *  app's main process and gives what it returns; throws what it throws. */
async function inMain(body, { port = PORT, timeout = 30000 } = {}) {
  const list = await getJson(`http://127.0.0.1:${port}/json/list`)
  const ws = new WebSocket(list[0].webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('the main process inspector did not answer')) })
  const expression = `(() => { const require = process.mainModule ? process.mainModule.require.bind(process.mainModule) : globalThis.require; ${body} })()`
  const answer = await new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error('the main process inspector did not answer in time')), timeout)
    ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id === 1) { clearTimeout(late); resolve(m) } })
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, includeCommandLineAPI: true } }))
  })
  ws.close()
  const failed = answer.error?.message || answer.result?.exceptionDetails?.exception?.description || answer.result?.exceptionDetails?.text
  if (failed) throw new Error(`the main process did not take it: ${String(failed).split('\n')[0]}`)
  return answer.result?.result?.value
}

module.exports = { inMain, PORT }
