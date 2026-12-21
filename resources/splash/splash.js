/* The boot splash page's script (2.1.3-beta.42, WAIT42 PR 6, #825; design "Restoring sessions" v3). Its base is the page that shipped before (the same
   particles, the same three forms: AI, </>, the mark; the ring that sweeps on; the word that wipes in), uplifted as DESIGN.md section 3 says.
   The window is the card (720 x 430), so every length is one of its own pixels; the particles' world is those pixels too (x right, y up, from the
   card's middle), seen by a camera 900 px away, so a point on the z = 0 plane lands on its own pixel and the crisp mark is laid over the particles
   exactly.
   Three ways it can be asked to look: the whole show (WebGL); the finished mark at once, with nothing moving (no WebGL, or ?still=1, which main
   sets when the system asks for reduced motion, or the system's own prefers-reduced-motion); and the hand-over, the fragment #dock: the mark
   glides to the cover's place (the empty 40 x 40 place of the line's block), 450 ms, and the word and the build line go. main fades the window then.
   Debug readings (frame times, the GPU's time for a frame) are made only when the address says ?readings=1: splash-readings.js is not even loaded
   without it. */
import * as THREE from './three.module.min.js'

/** The particle count: one number. If the splash is over its budget on a weak card, only this goes down. */
const PARTICLES = 14000
/** The motes of dust that keep drifting once the mark stands. */
const DUST = 520
/** The mark's place in the cover, in the card's own pixels, if the page cannot measure it (the row of the line's block: x 340, y 165, 40 x 40). */
const COVER_MARK = { x: 340, y: 165, w: 40, h: 40 }

const query = new URLSearchParams(location.search)
const STILL_FLAG = query.get('still') === '1'
const READINGS_FLAG = query.get('readings') === '1'
let readings = null

const splash = (() => {
  const $ = (s) => document.querySelector(s)
  const card = $('#splash')
  const stage = $('#sp-stage'), glow = $('#sp-aura'), ring = $('#sp-ring'), ai = $('#sp-ai'), word = $('#sp-word'), ondt = $('#sp-ondt')
  const T = THREE
  const W = 720, H = 430, CX = 360, D = 900
  const FY = 125                      // the forms' middle, above the line
  // the brand mark's own units (viewBox 0 0 810 331)
  const RCX = 199.5, RCY = 165        // the ring's middle
  const BOX = { x: 61, y: 59, s: 210 }   // the app mark's own box (#aicc)
  const WB = { x: 267, y: 146.3, w: 476.6, h: 61.3 }  // the word's place
  const MS = 0.74, MDX = 27           // today's finished lockup: the mark 26% smaller, nudged toward the word
  const SL = 0.70                     // the finished lockup: px for one unit
  const LOCK = { tx: CX - 436.55 * SL, ty: FY - RCY * SL }
  const S3 = 150 / 195                // the mark alone, in the middle: its ring 150 px
  const S4 = SL * MS
  const C4 = { x: LOCK.tx + SL * (RCX + MDX), y: LOCK.ty + SL * RCY }
  // when what happens, in seconds from the splash's start
  const TM = { ring0: 2.35, ring1: 2.8, glide0: 2.85, glide1: 3.25, word0: 2.92, word1: 3.4, crisp0: 3.25, crisp1: 3.6 }
  const FORMED_MS = 3600                // the mark has formed (TM.crisp1); the finished mark then stands until main hands over (splash-plan.ts SPLASH_MIN_MS, 5.2 s)
  const DOCK_MS = 450

  const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)
  const ease = (x) => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10) }
  const sm = (a, b, x) => ease((x - a) / (b - a))
  const still = () => STILL_FLAG || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)

  /* ---------- the word: real type, fitted to its place in the mark's drawing ---------- */
  const fitWord = () => {
    ondt.style.fontSize = WB.h * 1.36 + 'px'
    ondt.style.left = WB.x + 'px'
    ondt.style.top = WB.y + WB.h / 2 + 'px'
    ondt.style.transform = 'translateY(-54%) scaleX(1)'
    const ls = ondt.style.letterSpacing
    ondt.style.letterSpacing = '.05em'   // measured as it stands when finished
    const kx = WB.w / Math.max(1, ondt.offsetWidth || WB.w)
    ondt.style.transform = 'translateY(-54%) scaleX(' + kx.toFixed(5) + ')'
    ondt.style.letterSpacing = ls
  }
  word.style.transform = 'translate(' + LOCK.tx + 'px,' + LOCK.ty + 'px) scale(' + SL + ')'
  fitWord()
  if (document.fonts && document.fonts.load) document.fonts.load('italic 600 100px Montserrat').then(fitWord, () => {})

  /* ---------- the crisp parts over the particles: the ring, the letters, the word ---------- */
  let dockTo = null
  // t: seconds; h: 0..1 of the way from the lockup to the app's own mark (the hand-over)
  const lay = (t, h) => {
    const me = sm(TM.glide0, TM.glide1, t)
    let S = S3 + (S4 - S3) * me
    let bx = CX + (C4.x - CX) * me - S * (RCX - BOX.x)
    let by = FY + (C4.y - FY) * me - S * (RCY - BOX.y)
    if (h > 0 && dockTo) {
      const e = ease(h)
      const fx = C4.x + S4 * (BOX.x + BOX.s / 2 - RCX), fy = C4.y + S4 * (BOX.y + BOX.s / 2 - RCY)
      const Sd = dockTo.w / BOX.s
      S = S4 * Math.pow(Sd / S4, e)
      bx = fx + (dockTo.x + dockTo.w / 2 - fx) * e - S * BOX.s / 2
      by = fy + (dockTo.y + dockTo.h / 2 - fy) * e - S * BOX.s / 2
    }
    const tf = 'translate(' + bx.toFixed(3) + 'px,' + by.toFixed(3) + 'px) scale(' + S.toFixed(5) + ')'
    ring.style.transform = tf
    ai.style.transform = tf
    ring.style.opacity = clamp((t - TM.ring0) * 8).toFixed(3)
    const de = clamp((t - TM.ring0 - 0.03) / (TM.ring1 - TM.ring0 - 0.03))
    if (de < 1) {
      const ang = de * de * (3 - 2 * de) * 372
      const mk = 'conic-gradient(from -100deg at ' + ((RCX - BOX.x) / BOX.s * 100).toFixed(2) + '% ' + ((RCY - BOX.y) / BOX.s * 100).toFixed(2) + '%, #000 ' + (ang - 2).toFixed(1) + 'deg, transparent ' + (ang + 14).toFixed(1) + 'deg)'
      ring.style.webkitMaskImage = mk; ring.style.maskImage = mk
    } else { ring.style.webkitMaskImage = 'none'; ring.style.maskImage = 'none' }
    ai.style.opacity = sm(TM.crisp0, TM.crisp1, t).toFixed(3)
    // the word wipes in as the mark arrives, and out again as the mark leaves for its place
    const wp = clamp((t - TM.word0) / (TM.word1 - TM.word0)) * (1 - clamp(h * 2.4))
    const wpe = wp * wp * (3 - 2 * wp)
    word.style.opacity = clamp(wp * 4).toFixed(3)
    ondt.style.letterSpacing = (0.05 + 0.09 * (1 - wpe)).toFixed(4) + 'em'
    if (wpe < 1) { const wm = 'linear-gradient(90deg,#000 ' + (wpe * 130 - 16).toFixed(1) + '%,transparent ' + (wpe * 130).toFixed(1) + '%)'; word.style.webkitMaskImage = wm; word.style.maskImage = wm } else { word.style.webkitMaskImage = 'none'; word.style.maskImage = 'none' }
    // the light behind the form comes up with it, then breathes slowly
    glow.style.opacity = ((0.25 + 0.75 * sm(0.3, 3.2, t)) * (0.86 + 0.14 * Math.sin(t * 0.8)) * (1 - ease(h))).toFixed(3)
  }

  /* ---------- the particles ---------- */
  let gl = null   // { renderer, scene, camera, uni, uniDust }
  const initGl = () => {
    if (!T || typeof requestAnimationFrame !== 'function' || !window.WebGLRenderingContext) return null
    const N = PARTICLES, ND = DUST
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false })
    renderer.setClearColor(0x000000, 0)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(W, H, false)
    stage.appendChild(renderer.domElement)
    const scene = new T.Scene()
    const camera = new T.PerspectiveCamera(2 * Math.atan(H / 2 / D) * 180 / Math.PI, W / H, 10, 4000)
    camera.position.set(0, 0, D); camera.lookAt(0, 0, 0)

    // A form is drawn on a canvas twice the card's size and read back as points: [x px, y px, tone].
    const K = 2
    const sample = (draw, units) => {
      const c = document.createElement('canvas'); c.width = units ? 1620 : W * K; c.height = units ? 662 : H * K
      const ctx = c.getContext('2d', { willReadFrequently: true })
      draw(ctx)
      const d = ctx.getImageData(0, 0, c.width, c.height).data, pts = []
      let guard = 0
      while (pts.length < N && guard < N * 400) {
        guard++
        const px = Math.random() * c.width, py = Math.random() * c.height
        const i = ((py | 0) * c.width + (px | 0)) * 4
        if (d[i + 3] > 100) pts.push([px / 2, py / 2, d[i] < 200 && d[i + 2] > 200 ? 1 : 0])
      }
      if (!pts.length) throw new Error('nothing to sample')
      while (pts.length < N) pts.push(pts[(Math.random() * pts.length) | 0])
      return pts
    }
    const letters = (ctx, font, chars, gap) => {
      ctx.font = font; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'
      let tw = gap * (chars.length - 1); for (const q of chars) tw += ctx.measureText(q.ch).width
      let x = (W * K - tw) / 2
      for (const q of chars) { ctx.fillStyle = q.col; ctx.fillText(q.ch, x, FY * K); x += ctx.measureText(q.ch).width + gap }
    }
    const ptsA = sample((ctx) => letters(ctx, 'italic bold 362px "Segoe UI", Arial, sans-serif', [{ ch: 'A', col: '#2F9BFF' }, { ch: 'I', col: '#e0e0e0' }], 24))
    const ptsB = sample((ctx) => letters(ctx, 'bold 327px "Segoe UI", Arial, sans-serif', [{ ch: '<', col: '#2F9BFF' }, { ch: '/', col: '#e0e0e0' }, { ch: '>', col: '#2F9BFF' }], 0))
    const ptsM = sample((ctx) => { ctx.scale(2, 2); ctx.fillStyle = '#e0e0e0'; ctx.fill(new Path2D($('#sp-ai .sp-i').getAttribute('d'))); ctx.fillStyle = '#2F9BFF'; ctx.fill(new Path2D($('#sp-ai .sp-a').getAttribute('d')), 'evenodd') }, true)
    // each particle keeps ONE tone through the three forms
    const split = (pts) => [pts.filter((q) => !q[2]), pts.filter((q) => q[2])]
    const [wA, bA] = split(ptsA), [wM, bM] = split(ptsM)
    let wi = 0, bi = 0, wmi = 0, bmi = 0
    const f3 = () => new Float32Array(N * 3)
    const start = f3(), t1 = f3(), t2 = f3(), t3 = f3(), t4 = f3(), col = f3(), seed = new Float32Array(N)
    const wx = (px) => px - CX, wy = (py) => H / 2 - py
    for (let i = 0; i < N; i++) {
      const r = Math.pow(Math.random(), 0.5), th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1)
      start[i * 3] = 300 * r * Math.sin(ph) * Math.cos(th); start[i * 3 + 1] = wy(FY) - 40 + 170 * r * Math.sin(ph) * Math.sin(th); start[i * 3 + 2] = 190 * r * Math.cos(ph)
      const fin = ptsB[i], blue = fin[2]
      const a = blue ? (bA.length ? bA[bi++ % bA.length] : fin) : (wA.length ? wA[wi++ % wA.length] : fin)
      t1[i * 3] = wx(a[0]); t1[i * 3 + 1] = wy(a[1]); t1[i * 3 + 2] = (Math.random() - 0.5) * 9
      t2[i * 3] = wx(fin[0]); t2[i * 3 + 1] = wy(fin[1]); t2[i * 3 + 2] = (Math.random() - 0.5) * 9
      const m = blue ? (bM.length ? bM[bmi++ % bM.length] : null) : (wM.length ? wM[wmi++ % wM.length] : null)
      if (m) {
        t3[i * 3] = wx(CX + (m[0] - RCX) * S3); t3[i * 3 + 1] = wy(FY + (m[1] - RCY) * S3); t3[i * 3 + 2] = (Math.random() - 0.5) * 7
        t4[i * 3] = wx(C4.x + (m[0] - RCX) * S4); t4[i * 3 + 1] = wy(C4.y + (m[1] - RCY) * S4); t4[i * 3 + 2] = (Math.random() - 0.5) * 4
      } else { t3[i * 3 + 1] = t4[i * 3 + 1] = wy(FY) }
      if (blue) { col[i * 3] = 0.184; col[i * 3 + 1] = 0.608; col[i * 3 + 2] = 1.0 } else { col[i * 3] = 0.85; col[i * 3 + 1] = 0.86; col[i * 3 + 2] = 0.88 }
      seed[i] = Math.random()
    }
    const geo = new T.BufferGeometry()
    const set = (name, arr, n) => geo.setAttribute(name, new T.BufferAttribute(arr, n))
    set('position', start.slice(), 3); set('aStart', start, 3); set('aT1', t1, 3); set('aT2', t2, 3); set('aT3', t3, 3); set('aT4', t4, 3); set('aCol', col, 3); set('aSeed', seed, 1)
    const uni = { uT: { value: 0 }, uPr: { value: renderer.getPixelRatio() }, uSway: { value: 0 }, uZoom: { value: 1 }, uFin: { value: 0 }, uOut: { value: 1 }, uMid: { value: H / 2 - FY }, uSheen: { value: -400 } }
    const mat = new T.ShaderMaterial({
      uniforms: uni, transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending,
      vertexShader: `
      attribute vec3 aStart,aT1,aT2,aT3,aT4,aCol; attribute float aSeed;
      uniform float uT,uPr,uSway,uZoom,uFin,uOut,uMid,uSheen;
      varying float vA; varying vec3 vC;
      float ss(float a,float b,float x){ x=clamp((x-a)/(b-a),0.,1.); return x*x*x*(x*(x*6.-15.)+10.); }
      // from a to b along a soft arc, and through depth on the way
      vec3 go(vec3 a,vec3 b,float m,float sgn,float amp,float s){
        vec3 tr=b-a; float L=length(tr.xy);
        vec3 q=mix(a,b,m);
        q.xy+=normalize(vec2(-tr.y,tr.x)+vec2(0.0001))*sgn*sin(m*3.14159)*min(amp,0.09*L)*(0.4+0.6*fract(s*11.3));
        q.z+=sin(m*3.14159)*(fract(s*31.7)-0.5)*min(150.,0.7*L);
        return q;
      }
      void main(){
        float t=uT, s=aSeed;
        float sgn=sign(fract(s*7.0)-0.5);
        // free: a slow drift
        vec3 p=aStart+vec3(sin(t*(0.42+0.5*fract(s*13.7))+s*40.)*16., cos(t*(0.46+0.45*fract(s*7.7))+s*80.)*12., sin(t*(0.36+0.4*fract(s*5.3))+s*60.)*26.);
        float m1=ss(0.05+s*0.25, 0.60+s*0.25, t);      // into AI
        float m2=ss(1.05+s*0.15, 1.55+s*0.15, t);      // AI into </>
        float m3=ss(1.90+s*0.13, 2.40+s*0.13, t);      // </> into the mark, in the middle
        float m4=ss(2.85, 3.25, t);                    // the mark glides to its place in the lockup
        vec3 q=go(p,aT1,m1,sgn,20.,s);
        if(m2>0.) q=go(aT1,aT2,m2,sgn,16.,s+0.31);
        if(m3>0.) q=go(aT2,aT3,m3,-sgn,16.,s+0.57);
        if(m4>0.) q=mix(aT3,aT4,m4);
        float st=max(max(m1,m2),max(m3,m4));
        // settled: it only breathes
        q.xy+=vec2(sin(t*1.3+s*41.),cos(t*1.1+s*57.))*0.35*st;
        // finished: the crisp mark takes over. One particle in eighteen stays, and drifts slowly round the mark
        // (behind it: the mark is drawn over them), each on its own small orbit and in its own time.
        float keep=step(0.944,fract(s*4.71));
        float oa=s*50.+t*(0.10+0.22*fract(s*3.3))*sgn;
        q.xy+=vec2(cos(oa),sin(oa)*0.8)*(5.+34.*fract(s*7.7))*uFin*keep;
        q.z+=sin(oa*0.7)*30.*uFin*keep;
        // the whole form turns a little, and comes in a little: depth
        q.y-=uMid;
        q.xy*=uZoom;
        float cs=cos(uSway), sn=sin(uSway);
        q=vec3(q.x*cs-q.z*sn, q.y, q.x*sn+q.z*cs);
        q.y+=uMid;
        vec4 mv=modelViewMatrix*vec4(q,1.);
        float persp=900./(-mv.z);
        // most are fine and even; one in sixteen is a brighter, larger spark
        float spark=step(0.9375,fract(s*9.13));
        gl_PointSize=(1.2+1.1*fract(s*5.19)+0.9*spark)*uPr*persp;
        float bright=0.34+0.30*fract(s*17.9)+0.36*spark;
        // the closer the form is packed, the fainter each one, so a form never burns out to white
        bright*=mix(1.,0.80,m2)*mix(1.,0.46,m3)*mix(1.,0.62,m4);
        // light: a soft band passes over the form, slowly
        float band=(q.x*0.94+(q.y-uMid)*0.34-uSheen)/70.;
        bright*=0.86+0.42*exp(-band*band);
        float glint=0.30+0.70*(0.5+0.5*sin(t*(0.5+0.9*fract(s*3.3))+s*50.));
        float alive=smoothstep(0.02,0.6,m1)*bright*clamp(persp,0.6,1.35);
        vA=mix(alive,keep*glint*(0.34+0.5*exp(-band*band)),uFin)*uOut;
        vC=aCol;
        gl_Position=projectionMatrix*mv;
      }`,
      fragmentShader: `
      varying float vA; varying vec3 vC;
      void main(){
        float d=length(gl_PointCoord-0.5);
        float a=(1.-smoothstep(0.16,0.5,d))*vA;
        if(a<0.008) discard;
        gl_FragColor=vec4(vC,a);
      }`,
    })
    scene.add(new T.Points(geo, mat))

    // dust: a few far and near motes all over the card, drifting slowly. It is the depth, and what still lives once the mark stands.
    const dpos = new Float32Array(ND * 3), dseed = new Float32Array(ND)
    for (let i = 0; i < ND; i++) { dpos[i * 3] = (Math.random() - 0.5) * 900; dpos[i * 3 + 1] = (Math.random() - 0.5) * 560; dpos[i * 3 + 2] = -420 + Math.random() * 640; dseed[i] = Math.random() }
    const dgeo = new T.BufferGeometry()
    dgeo.setAttribute('position', new T.BufferAttribute(dpos, 3)); dgeo.setAttribute('aSeed', new T.BufferAttribute(dseed, 1))
    const uniDust = { uT: { value: 0 }, uPr: uni.uPr, uSway: { value: 0 }, uA: { value: 1 } }
    scene.add(new T.Points(dgeo, new T.ShaderMaterial({
      uniforms: uniDust, transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending,
      vertexShader: `
      attribute float aSeed; uniform float uT,uPr,uSway,uA; varying float vA; varying float vSoft;
      void main(){
        float s=aSeed;
        vec3 p=position+vec3(sin(uT*(0.10+0.12*fract(s*13.7))+s*40.)*30., cos(uT*(0.08+0.11*fract(s*7.7))+s*80.)*20., sin(uT*(0.07+0.09*fract(s*5.3))+s*60.)*46.);
        float cs=cos(uSway), sn=sin(uSway);
        p=vec3(p.x*cs-p.z*sn, p.y, p.x*sn+p.z*cs);
        vec4 mv=modelViewMatrix*vec4(p,1.);
        float persp=900./(-mv.z);
        float near=smoothstep(1.0,1.28,persp);          // the near ones are large and soft
        gl_PointSize=(1.1+1.6*fract(s*5.19)+7.*near*fract(s*2.3))*uPr*persp;
        vSoft=near;
        vA=uA*(0.07+0.20*fract(s*9.13))*(0.55+0.45*sin(uT*(0.25+0.5*fract(s*3.1))+s*30.))*mix(1.,0.42,near);
        gl_Position=projectionMatrix*mv;
      }`,
      fragmentShader: `
      varying float vA; varying float vSoft;
      void main(){
        float d=length(gl_PointCoord-0.5);
        float a=(1.-smoothstep(mix(0.18,0.0,vSoft),0.5,d))*vA;
        if(a<0.004) discard;
        gl_FragColor=vec4(0.56,0.70,0.94,a);
      }`,
    })))
    return { renderer, scene, camera, uni, uniDust }
  }
  try { gl = still() ? null : initGl() } catch (e) { gl = null; if (window.console) console.warn('[splash] particles not drawn:', e && e.message) }
  if (!gl) card.setAttribute('data-nofx', '')

  /* ---------- running it ---------- */
  let now = null, t0 = 0, raf = 0, drawnAt = -1e9, dockAt = -1, dockDone = null, live = false
  const draw = (t, h) => {
    lay(t, h)
    if (!gl) return
    const u = gl.uni
    u.uT.value = t
    u.uSway.value = 0.045 * Math.sin(t * 0.9) * (1 - sm(2.85, 3.3, t))
    u.uZoom.value = 1.035 - 0.035 * sm(0, 2.3, t)
    u.uFin.value = sm(TM.crisp0, TM.crisp1 + 0.3, t)
    u.uOut.value = 1 - clamp(h * 4)
    u.uSheen.value = -430 + ((t * 0.21) % 1) * 1500   // it crosses the form in about 1.2 s, once every 4.8 s
    gl.uniDust.uT.value = t
    gl.uniDust.uSway.value = 0.05 * Math.sin(t * 0.33)
    gl.uniDust.uA.value = (0.35 + 0.65 * sm(0, 1.2, t)) * (1 - ease(h))
    if (readings) readings.beginGpu()
    gl.renderer.render(gl.scene, gl.camera)
    if (readings) readings.endGpu()
  }
  const loop = () => {
    if (!live) return
    raf = requestAnimationFrame(loop)
    const ms = now() - t0
    const t = ms / 1000
    const h = dockAt < 0 ? 0 : clamp((now() - dockAt) / DOCK_MS)
    // No more frames than the eye needs, whatever the screen's rate: 60 a second while the forms gather or the mark
    // travels, 30 once the mark stands and only glints.
    const every = ms > FORMED_MS + 400 && dockAt < 0 ? 32 : 15.5
    if (ms - drawnAt < every && !(dockAt >= 0 && h >= 1)) return
    drawnAt = ms
    draw(t, h)
    if (readings) readings.frame(performance.now())
    if (dockAt >= 0 && h >= 1 && dockDone) { const f = dockDone; dockDone = null; f() }
  }
  const stop = () => { live = false; drawnAt = -1e9; if (raf) cancelAnimationFrame(raf); raf = 0; dockAt = -1; dockDone = null; card.removeAttribute('data-dock') }
  return {
    FORMED_MS, DOCK_MS,
    drawn: () => !!gl,
    context: () => (gl ? gl.renderer.getContext() : null),
    // clock: a function that gives the time in ms (the mockup's own, which H can hold). formed: begin with the mark standing.
    start(clock, o = {}) {
      stop()
      now = clock
      fitWord()
      t0 = now() - (o.formed ? FORMED_MS + 700 : 0)
      dockTo = null
      // the still form: the finished mark alone; no particle is drawn (in the app: no WebGL context is made)
      if (!gl || still()) { card.setAttribute('data-nofx', ''); lay(9, 0); return }
      card.removeAttribute('data-nofx')
      live = true
      draw((now() - t0) / 1000, 0)
      raf = requestAnimationFrame(loop)
    },
    // The hand-over: the mark goes to this place (the card's own pixels), then `done`.
    dock(rect, done) {
      dockTo = rect
      card.setAttribute('data-dock', '')
      if (!live) { lay(9, 1); done(); return }
      dockAt = now(); dockDone = done
    },
    stop,
  }
})()

// ---- running it, in the window ----
document.body.classList.remove('nojs')
const place = () => {
  // The cover's mark place, measured: the line's block leaves it empty (visibility: hidden) so the mark can land on it.
  const el = document.getElementById('sp-markplace')
  const r = el ? el.getBoundingClientRect() : null
  return r && r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : COVER_MARK
}
splash.start(() => performance.now())
const dockIfAsked = () => { if (location.hash === '#dock') splash.dock(place(), () => {}) }
window.addEventListener('hashchange', dockIfAsked)
dockIfAsked()
if (READINGS_FLAG) {
  import('./splash-readings.js').then((m) => { readings = m.startReadings(splash.context()) }).catch(() => { readings = null })
}
