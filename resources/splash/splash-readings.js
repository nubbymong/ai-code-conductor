/* The boot splash's readings (2.1.3-beta.42, WAIT42 PR 6, #825). Loaded by splash.js only when the address says ?readings=1, which main sets only when
   CCC_SPLASH_READINGS=1: off by default, and not even fetched without it.

   What it reads: a histogram of the page's frame times (the gap between two drawn frames), and, where the card has it (EXT_disjoint_timer_query_webgl2),
   the GPU's own time for each frame. Once a second it says them on the console, one line, which main writes into its log ([splash-readings]).
   The budget it is read against: 2 ms of GPU a frame. Nothing here changes what is drawn. No network, no storage. */
const TAG = '[splash-readings]'
const EDGES = [8, 12, 17, 25, 34]   // frame-time buckets, ms: <8, <12, <17, <25, <34, 34 and over

export function startReadings(gl) {
  const hist = new Array(EDGES.length + 1).fill(0)
  let last = 0, frames = 0, worst = 0, gpuSum = 0, gpuN = 0, gpuMax = 0
  const ext = gl && typeof gl.getExtension === 'function' ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null
  let open = null
  const pending = []
  const settle = () => {
    while (pending.length) {
      const q = pending[0]
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break
      pending.shift()
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
        gpuSum += ms; gpuN++; if (ms > gpuMax) gpuMax = ms
      }
      gl.deleteQuery(q)
    }
  }
  const say = () => {
    const gpu = ext ? (gpuN ? 'gpu ' + (gpuSum / gpuN).toFixed(2) + ' ms avg, ' + gpuMax.toFixed(2) + ' ms max over ' + gpuN : 'gpu no reading yet') : 'gpu no timer query on this card'
    console.log(TAG + ' frames ' + frames + ' worst ' + worst.toFixed(1) + ' ms; <8 ' + hist[0] + ', <12 ' + hist[1] + ', <17 ' + hist[2] + ', <25 ' + hist[3] + ', <34 ' + hist[4] + ', 34+ ' + hist[5] + '; ' + gpu)
  }
  const timer = setInterval(say, 1000)
  return {
    // Called by splash.js around each render.
    beginGpu() {
      if (!ext || open) return
      open = gl.createQuery()
      gl.beginQuery(ext.TIME_ELAPSED_EXT, open)
    },
    endGpu() {
      if (!ext || !open) return
      gl.endQuery(ext.TIME_ELAPSED_EXT)
      pending.push(open)
      open = null
      settle()
    },
    // Called by splash.js after each drawn frame, with performance.now().
    frame(now) {
      if (last) {
        const dt = now - last
        let b = 0
        while (b < EDGES.length && dt >= EDGES[b]) b++
        hist[b]++
        if (dt > worst) worst = dt
      }
      last = now
      frames++
    },
    stop() { clearInterval(timer); say() },
  }
}
