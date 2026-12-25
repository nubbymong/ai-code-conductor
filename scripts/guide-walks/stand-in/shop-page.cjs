// The web page of the walks that open one in a session (web-page, excalidraw):
// a made-up shop's checkout, served inside the recording run on this computer's
// own addresses only, so no real site is ever shown. It ends with the recorder.
// Every name, thing and price on it is made up.
'use strict'

const http = require('http')

const PORT = 5173
const TITLE = 'Larkspur shop'

// The promo code field stands where the Excalidraw walk draws round it.
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${TITLE}</title>
<style>
  body { margin: 0; width: 100%; height: 100vh; overflow: hidden; background: #f6f5f2; color: #24221f; font: 14px/1.4 system-ui, 'Segoe UI', sans-serif; }
  header { height: 64px; display: flex; align-items: center; justify-content: space-between; padding: 0 40px; background: #ffffff; border-bottom: 1px solid #e3e0da; }
  header b { font-size: 18px; }
  header span { color: #6c675f; }
  .at { position: absolute; margin: 0; }
  h1 { left: 525px; top: 92px; font-size: 22px; }
  dl { left: 525px; top: 140px; width: 300px; display: grid; grid-template-columns: 1fr auto; row-gap: 10px; }
  dd { margin: 0; text-align: right; }
  .total { font-weight: 600; border-top: 1px solid #d9d5ce; padding-top: 10px; }
  label { left: 525px; top: 340px; font-weight: 600; font-size: 13px; }
  input { left: 525px; top: 360px; box-sizing: border-box; width: 194px; height: 34px; padding: 0 10px; border: 1px solid #c9c4bb; border-radius: 6px; font: inherit; }
  .apply { left: 740px; top: 360px; height: 34px; padding: 0 18px; border: 1px solid #c9c4bb; border-radius: 6px; background: #ffffff; font: inherit; }
  small { left: 525px; top: 452px; color: #6c675f; font-size: 13px; }
  .pay { left: 525px; top: 486px; width: 300px; height: 40px; border: 0; border-radius: 6px; background: #2f5d50; color: #ffffff; font: 600 14px system-ui, 'Segoe UI', sans-serif; }
</style>
</head>
<body>
  <header><b>${TITLE}</b><span>Shop &nbsp; Basket (2) &nbsp; Account</span></header>
  <h1 class="at">Checkout</h1>
  <dl class="at">
    <dt>Linen apron</dt><dd>$24.00</dd>
    <dt>Enamel mug</dt><dd>$12.00</dd>
    <dt>Delivery</dt><dd>$4.00</dd>
    <dt class="total">Total</dt><dd class="total">$40.00</dd>
  </dl>
  <label class="at" for="promo">Promo code</label>
  <input class="at" id="promo" placeholder="SPRING20">
  <button class="at apply" type="button">Apply</button>
  <small class="at">Promo codes take up to 20 percent off.</small>
  <button class="at pay" type="button">Pay $40.00</button>
</body>
</html>
`

let servers = null

/** Serve the page on 127.0.0.1 and ::1 (`localhost` is either), once; `port` 0
 *  takes one of the system's choosing, the same for both is not needed then. */
function serve(port = PORT) {
  if (!servers) {
    const answer = (req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(PAGE)
    }
    servers = Promise.all(['127.0.0.1', '::1'].map((host) => new Promise((resolve, reject) => {
      const server = http.createServer(answer)
      server.on('error', reject)
      server.on('close', () => { servers = null })
      server.listen(port, host, () => { server.unref(); resolve(server) })
    })))
  }
  return servers
}

module.exports = { serve, PAGE, TITLE, PORT }
