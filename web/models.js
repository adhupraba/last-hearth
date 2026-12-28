// LAST HEARTH — pre-rendered 3D sprite atlas ("Diablo pipeline").
//
// Every object is a real 3D mesh built procedurally at boot (spheres, tapered limbs, boxes,
// gable prisms, cylinders) and rasterised by a small software 3D renderer with key + fill
// lighting, painter depth sort and 2x supersampling into crisp directional sprite sheets.
// The world renderer (world.js) then composites those 3D-lit sprites over the textured ground
// with soft shadows, dynamic lights, fog and animated fire.
//
// Model space: +x = forward, +y = up, +z = right. Origin at ground centre. 1 unit = 1 metre.

const CY = 0.8829, SY = 0.4695 // camera yaw (cos/sin)
const PSIN = 0.8192, PCOS = 0.5736 // camera pitch (sin/cos)
export const BAKE_PPM = 24 // sprite pixels per metre at 1x
const SS = 2
const PPM = BAKE_PPM * SS

// ---------------------------------------------------------------- colour + vector helpers

const _colCache = new Map()
function C(col) {
  let c = _colCache.get(col)
  if (c) return c
  if (col[0] === '#') {
    const h = col.slice(1)
    c = h.length === 3 ? [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)]
      : [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  } else {
    const m = col.match(/[0-9.]+/g) || [0, 0, 0]
    c = [+m[0], +m[1], +m[2]]
  }
  _colCache.set(col, c)
  return c
}
const rgbStr = (r, g, b) => `rgb(${Math.max(0, Math.min(255, Math.round(r)))},${Math.max(0, Math.min(255, Math.round(g)))},${Math.max(0, Math.min(255, Math.round(b)))})`

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = a => Math.hypot(a[0], a[1], a[2])
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

function cv(w, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h))
  return [c, c.getContext('2d')]
}

function silhouette(src, color) {
  const [c, x] = cv(src.width, src.height)
  x.drawImage(src, 0, 0)
  x.globalCompositeOperation = 'source-in'
  x.fillStyle = color
  x.fillRect(0, 0, c.width, c.height)
  return c
}

function weatherCanvas(img, seed, strength) {
  if (strength <= 0) return img
  const x = img.getContext('2d')
  const W = img.width, H = img.height
  let sd = (seed * 2654435761) >>> 0
  const R = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296 }
  x.save()
  x.globalCompositeOperation = 'source-atop'
  // fine grain speckle (stone, plaster, dirt)
  const n = Math.round(W * H * 0.055 * strength)
  for (let i = 0; i < n; i++) {
    const X = R() * W, Y = R() * H, sz = 0.6 + R() * 1.2
    const dark = R() < 0.55
    x.fillStyle = dark ? `rgba(18,14,10,${(0.05 + R() * 0.08).toFixed(3)})` : `rgba(255,246,226,${(0.03 + R() * 0.06).toFixed(3)})`
    x.fillRect(X, Y, sz, sz)
  }
  // rain / rust streaks running down from ledges
  const streaks = Math.round(3 + W * 0.035 * strength)
  for (let i = 0; i < streaks; i++) {
    const X = 4 + R() * (W - 8), Y0 = H * (0.18 + R() * 0.45), len = H * (0.12 + R() * 0.3)
    const g = x.createLinearGradient(0, Y0, 0, Y0 + len)
    const rusty = R() < 0.35
    g.addColorStop(0, rusty ? 'rgba(96,52,24,0.16)' : 'rgba(16,14,12,0.15)')
    g.addColorStop(1, 'rgba(16,14,12,0)')
    x.fillStyle = g
    x.fillRect(X, Y0, 1.2 + R() * 2.2, len)
  }
  // grime rising from the base + top sheen
  const bg = x.createLinearGradient(0, H * 0.72, 0, H)
  bg.addColorStop(0, 'rgba(12,12,14,0)')
  bg.addColorStop(1, `rgba(10,10,12,${(0.30 * Math.min(1, strength)).toFixed(3)})`)
  x.fillStyle = bg
  x.fillRect(0, H * 0.72, W, H * 0.28)
  const tg = x.createLinearGradient(0, 0, 0, H * 0.22)
  tg.addColorStop(0, `rgba(255,250,235,${(0.10 * Math.min(1, strength)).toFixed(3)})`)
  tg.addColorStop(1, 'rgba(255,250,235,0)')
  x.fillStyle = tg
  x.fillRect(0, 0, W, H * 0.22)
  x.restore()
  return img
}

// ---------------------------------------------------------------- mesh builder

class Mesh {
  constructor() { this.t = [] }

  tri(a, b, c, col, n, opt) {
    this.t.push({ a, b, c, col, n: n || null, glow: opt && opt.glow ? 1 : 0, two: opt && opt.two || 0, one: opt && opt.one || 0 })
  }

  quad(a, b, c, d, col, n, opt) {
    this.tri(a, b, c, col, n, opt)
    this.tri(a, c, d, col, n, opt)
  }

  /** box: centre x,z; base y0; size w (x) h (y) d (z); optional ry rotation */
  box(cx, y0, cz, w, h, d, col, opt = {}) {
    const ry = opt.ry || 0, cw = Math.cos(ry), sw = Math.sin(ry), hw = w / 2, hd = d / 2
    const P = (x, y, z) => [cx + x * cw + z * sw, y0 + y, cz - x * sw + z * cw]
    const N = (x, y, z) => [x * cw + z * sw, y, -x * sw + z * cw]
    const side = opt.side || col, top = opt.top === null ? null : (opt.top || col), o = { glow: opt.glow }
    const CELL = 1.25
    // subdivide every face into ~1.25 m cells so painter depth-sorting stays local
    const face = (fn, nu, nv, color, n) => {
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const u0 = i / nu, u1 = (i + 1) / nu, v0 = j / nv, v1 = (j + 1) / nv
        this.quad(fn(u0, v0), fn(u1, v0), fn(u1, v1), fn(u0, v1), color, n, o)
      }
    }
    const nx = Math.max(1, Math.ceil(w / CELL)), nz = Math.max(1, Math.ceil(d / CELL)), ny = Math.max(1, Math.ceil(h / CELL))
    if (top) face((u, v) => P(-hw + u * w, h, -hd + v * d), nx, nz, top, N(0, 1, 0))
    face((u, v) => P(-hw + u * w, v * h, -hd), nx, ny, side, N(0, 0, -1))
    face((u, v) => P(hw - u * w, v * h, hd), nx, ny, side, N(0, 0, 1))
    face((u, v) => P(-hw, v * h, hd - u * d), nz, ny, side, N(-1, 0, 0))
    face((u, v) => P(hw, v * h, -hd + u * d), nz, ny, side, N(1, 0, 0))
    if (opt.bottom) face((u, v) => P(-hw + u * w, 0, hd - v * d), nx, nz, side, N(0, -1, 0))
  }

  /** ellipsoid / sphere: centre, radii (rx, ry, rz), colour */
  sphere(cx, cy, cz, rx, ry, rz, col, opt = {}) {
    const LON = opt.lon || 9, LAT = opt.lat || 5
    const o = { glow: opt.glow }
    const pt = (i, j) => {
      const th = (j / LON) * Math.PI * 2
      const ph = -Math.PI / 2 + (i / LAT) * Math.PI
      const cp = Math.cos(ph)
      return [cx + rx * cp * Math.cos(th), cy + ry * Math.sin(ph), cz + rz * cp * Math.sin(th)]
    }
    const nrm = (p) => norm([(p[0] - cx) / (rx * rx), (p[1] - cy) / (ry * ry), (p[2] - cz) / (rz * rz)])
    for (let i = 0; i < LAT; i++) {
      for (let j = 0; j < LON; j++) {
        const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1)
        const nn = norm(add(add(nrm(a), nrm(b)), add(nrm(c), nrm(d))))
        if (i > 0) this.tri(a, b, d, col, nn, o)
        if (i < LAT - 1) this.tri(b, c, d, col, nn, o)
        else if (i === 0) this.tri(a, b, d, col, nn, o)
      }
    }
  }

  /** tapered cylinder / limb between two 3D points */
  limb(p0, p1, r0, r1, col, opt = {}) {
    const SIDES = opt.sides || 8
    const ax = sub(p1, p0), L = len(ax)
    if (L < 1e-5) return
    const dir = mul(ax, 1 / L)
    const ref = Math.abs(dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0]
    const u = norm(cross(dir, ref)), v = cross(dir, u)
    const ring = (c, r) => {
      const pts = []
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2
        pts.push([c[0] + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * r, c[1] + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * r, c[2] + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * r])
      }
      return pts
    }
    const A = ring(p0, r0), B = ring(p1, r1)
    const o = { glow: opt.glow }
    for (let k = 0; k < SIDES; k++) {
      const k2 = (k + 1) % SIDES
      const a = (k + 0.5) / SIDES * Math.PI * 2
      const n = norm([(u[0] * Math.cos(a) + v[0] * Math.sin(a)), (u[1] * Math.cos(a) + v[1] * Math.sin(a)), (u[2] * Math.cos(a) + v[2] * Math.sin(a))])
      this.quad(A[k], A[k2], B[k2], B[k], col, n, o)
    }
    if (opt.capA !== false) for (let k = 0; k < SIDES; k++) this.tri(p0, A[(k + 1) % SIDES], A[k], col, mul(dir, -1), o)
    if (opt.capB !== false && r1 > 0.002) for (let k = 0; k < SIDES; k++) this.tri(p1, B[k], B[(k + 1) % SIDES], col, dir, o)
  }

  /** gable roof prism: ridge along x; base at y0; width w (x), depth d (z), height h */
  prism(cx, y0, cz, w, h, d, col, opt = {}) {
    const hw = w / 2, hd = d / 2, o = { glow: opt.glow }
    const side = opt.side || col
    const nx = opt.nx || 6, ns = opt.ns || 2
    const gable = opt.gable || shadeSide(side, 0.84)
    const gableN = opt.gableN || [0.25, 0.9, 0.35]
    const ridge = opt.ridge || null
    const P = (x, tz, ty) => [cx + x, y0 + ty, cz + tz]
    // slopes are subdivided into strips so painter depth-sorting stays clean
    for (let i = 0; i < nx; i++) {
      const x0 = -hw + (i / nx) * w, x1 = -hw + ((i + 1) / nx) * w
      for (let j = 0; j < ns; j++) {
        const t0 = j / ns, t1 = (j + 1) / ns // 0 = eave, 1 = ridge
        const z0 = hd * (1 - t0), y0s = h * t0, z1 = hd * (1 - t1), y1s = h * t1
        // front (+z) slope
        this.quad(P(x0, z0, y0s), P(x1, z0, y0s), P(x1, z1, y1s), P(x0, z1, y1s), col, norm([0, hd, h]), o)
        // back (-z) slope: up-biased normal keeps the far plane softly lit
        const bk = shadeSide(col, 0.86)
        this.quad(P(x1, -z0, y0s), P(x0, -z0, y0s), P(x0, -z1, y1s), P(x1, -z1, y1s), bk, norm([0, 6.0, -4.0]), o)
      }
      // gable end strips (left / right walls of the roof volume, triangular halves)
      if (i === 0) {
        this.tri(P(x0, hd, 0), P(x0, -hd, 0), P(x0, 0, h), gable, gableN, o)
      }
      if (i === nx - 1) {
        this.tri(P(x1, -hd, 0), P(x1, hd, 0), P(x1, 0, h), gable, gableN, o)
      }
      if (ridge) {
        const len = (x1 - x0) + 0.02
        this.box(cx + (x0 + x1) / 2, y0 + h - 0.04, cz, len, 0.11, 0.24, ridge, { top: shadeSide(ridge, 1.12) })
      }
    }
    if (opt.bottom) this.quad(P(-hw, -hd, 0), P(hw, -hd, 0), P(hw, hd, 0), P(-hw, hd, 0), shadeSide(side, 0.4), [0, -1, 0], o)
  }
}

function shadeSide(col, k) {
  const c = C(col)
  return rgbStr(c[0] * k, c[1] * k, c[2] * k)
}

// ---------------------------------------------------------------- rasteriser

const L1 = norm([-0.5, 0.78, 0.42]) // warm key from upper-left-front
const L2 = norm([0.62, 0.22, -0.34]) // cool fill from right-back
const L3 = norm([0.1, 0.2, 1.0]) // front bounce

function shadeCol(col, n, glow) {
  const c = C(col)
  if (glow) return `rgb(${c[0]},${c[1]},${c[2]})`
  const b = 0.42 + 0.64 * Math.max(0, dot(n, L1)) + 0.16 * Math.max(0, dot(n, L2)) + 0.10 * Math.max(0, dot(n, L3))
  const k = Math.min(1.32, b)
  return `rgb(${Math.round(Math.min(255, c[0] * k))},${Math.round(Math.min(255, c[1] * k))},${Math.round(Math.min(255, c[2] * k))})`
}

/**
 * Bake one mesh into a sprite at 1x (24 px/m).
 * opts: { face: radians (camera-space yaw), pads: {name:[x,y,z]} }
 * returns { img, ax, ay, pads: {name:[px,py]} }
 */
function bake(mesh, opts = {}) {
  const face = opts.face || 0
  const cf = Math.cos(face), sf = Math.sin(face)
  const cam = (p) => {
    const u0 = p[0] * CY - p[2] * SY
    const v0 = p[0] * SY + p[2] * CY
    return [u0 * cf - v0 * sf, p[1], u0 * sf + v0 * cf]
  }
  const camN = (n) => {
    const u0 = n[0] * CY - n[2] * SY
    const v0 = n[0] * SY + n[2] * CY
    return [u0 * cf - v0 * sf, n[1], u0 * sf + v0 * cf]
  }
  const proj = (p) => {
    const q = cam(p)
    return [q[0] * PPM, (q[2] * PSIN - q[1] * PCOS) * PPM, q[2]]
  }
  const list = []
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9
  for (const t of mesh.t) {
    const A = proj(t.a), B = proj(t.b), Cc = proj(t.c)
    const n = camN(t.n || norm(cross(sub(t.b, t.a), sub(t.c, t.a))))
    const depth = (A[2] + B[2] + Cc[2]) / 3
    const fill = shadeCol(t.col, n, t.glow)
    list.push({ A, B, C: Cc, depth, fill })
    minX = Math.min(minX, A[0], B[0], Cc[0]); maxX = Math.max(maxX, A[0], B[0], Cc[0])
    minY = Math.min(minY, A[1], B[1], Cc[1]); maxY = Math.max(maxY, A[1], B[1], Cc[1])
  }
  const pad = 3 * SS
  const ox = -minX + pad, oy = -minY + pad
  const W = Math.ceil(maxX - minX) + pad * 2, H = Math.ceil(maxY - minY) + pad * 2
  const [big, g] = cv(W, H)
  list.sort((p, q) => p.depth - q.depth)
  g.lineJoin = 'round'
  for (const t of list) {
    g.beginPath()
    g.moveTo(t.A[0] + ox, t.A[1] + oy)
    g.lineTo(t.B[0] + ox, t.B[1] + oy)
    g.lineTo(t.C[0] + ox, t.C[1] + oy)
    g.closePath()
    g.fillStyle = t.fill
    g.fill()
    g.strokeStyle = t.fill
    g.lineWidth = 0.9
    g.stroke()
  }
  // downscale to 1x with smooth filtering for anti-aliased edges
  const w1 = Math.max(1, Math.round(W / SS)), h1 = Math.max(1, Math.round(H / SS))
  const [img, x1] = cv(w1, h1)
  x1.imageSmoothingEnabled = true
  x1.imageSmoothingQuality = 'high'
  x1.drawImage(big, 0, 0, w1, h1)
  const pads = {}
  if (opts.pads) for (const k of Object.keys(opts.pads)) {
    const pr = proj(opts.pads[k])
    pads[k] = [(pr[0] + ox) / SS, (pr[1] + oy) / SS]
  }
  return { img, ax: ox / SS, ay: oy / SS, pads, w: w1, h: h1 }
}

/** Bake a directional unit model into a shared-size 8-direction (x frames) sheet. */
function bakeUnit(buildFn, opts = {}) {
  const frames = opts.frames || 1
  const dirs = opts.dirs || 8
  const raws = []
  for (let f = 0; f < frames; f++) {
    const row = []
    for (let d = 0; d < dirs; d++) {
      const mesh = buildFn(f)
      row.push(bake(mesh, { face: (d * Math.PI * 2) / dirs }))
    }
    raws.push(row)
  }
  // shared canvas box so every sprite has the same anchor
  let L = 0, T = 0, R = 0, B = 0
  for (const row of raws) for (const r of row) {
    L = Math.max(L, r.ax); T = Math.max(T, r.ay)
    R = Math.max(R, r.w - r.ax); B = Math.max(B, r.h - r.ay)
  }
  const ax = Math.ceil(L), ay = Math.ceil(T), w = Math.ceil(L + R), h = Math.ceil(T + B)
  const outFrames = []
  for (const row of raws) {
    const imgs = [], whites = [], reds = []
    for (const r of row) {
      const [c, x] = cv(w, h)
      x.drawImage(r.img, Math.round(ax - r.ax), Math.round(ay - r.ay))
      imgs.push(c)
      whites.push(silhouette(c, '#ffffff'))
      reds.push(silhouette(c, '#ff5347'))
    }
    outFrames.push({ imgs, whites, reds })
  }
  return { unit: true, frames: outFrames, dirs, ax, ay, w, h }
}

// ---------------------------------------------------------------- colour palette

const OUTLINE_DARK = '#14171d'
const SKIN = '#e8c39a'
const CLASS_COLS = [
  { main: '#ffb454', dark: '#a9691f', light: '#ffd694', trim: '#3a2c1c' },
  { main: '#6fd3e0', dark: '#2f7f8f', light: '#b8eef5', trim: '#1e3340' },
  { main: '#ff7a4a', dark: '#a64220', light: '#ffb090', trim: '#3a2418' },
  { main: '#7bd88f', dark: '#3d7a4c', light: '#bdf0c7', trim: '#1f3527' },
]

// ---------------------------------------------------------------- Warden (player) models

function wardenMesh(cls, mode, frame = 0) {
  const m = new Mesh()
  const Cc = CLASS_COLS[cls]
  const pants = '#2c3340', boots = '#171a20', gear = '#2e333c', metal = '#8b95a2', gunmetal = '#4a525c'
  const ph = (frame / 4) * Math.PI * 2
  const stride = Math.sin(ph) * 0.24

  // legs: 4-frame stride cycle
  for (const s of [-1, 1]) {
    const sw = stride * s
    const lift = Math.max(0, Math.sin(ph) * s) * 0.07
    const hip = [0.0, 0.86 + lift * 0.12, s * 0.13]
    const knee = [sw * 0.55 + 0.03, 0.48 + lift * 0.55, s * 0.14]
    const foot = [sw + 0.05, 0.10 + lift, s * 0.15]
    m.limb(hip, knee, 0.105, 0.085, pants, { sides: 8 })
    m.limb(knee, foot, 0.085, 0.07, pants, { sides: 8 })
    m.box(foot[0], lift, foot[2], 0.30, 0.12, 0.16, boots)
  }
  // coat skirt (flared) + torso
  m.limb([0, 0.62, 0], [0, 0.90, 0], 0.30, 0.26, Cc.dark, { sides: 10, capB: false })
  m.sphere(0, 1.14, 0, 0.27, 0.30, 0.215, Cc.main, { lon: 10, lat: 6 })
  m.limb([0, 1.30, 0], [0.0, 1.42, 0], 0.21, 0.16, Cc.light, { sides: 8, capA: false, capB: false })
  // belt + buckle
  m.box(0, 0.92, 0, 0.50, 0.07, 0.40, gear)
  m.box(0.24, 0.93, 0, 0.05, 0.075, 0.1, '#e8c15a')
  // shoulder pads
  for (const s of [-1, 1]) m.sphere(-0.02, 1.38, s * 0.28, 0.14, 0.11, 0.13, Cc.light, { lon: 8, lat: 5 })
  // backpack + bedroll
  m.box(-0.22, 0.96, 0, 0.16, 0.34, 0.30, gear)
  m.limb([-0.22, 1.30, -0.15], [-0.22, 1.30, 0.15], 0.075, 0.075, '#5b5344', { sides: 7 })
  // arms reaching forward to the weapon
  const handR = [0.47, 1.04, -0.10], handL = [0.34, 1.00, 0.06]
  m.limb([0.0, 1.34, -0.29], [0.22, 1.16, -0.24], 0.085, 0.075, Cc.main, { sides: 7 })
  m.limb([0.22, 1.16, -0.24], handR, 0.07, 0.06, Cc.dark, { sides: 7 })
  m.limb([0.0, 1.34, 0.29], [0.18, 1.10, 0.24], 0.085, 0.075, Cc.main, { sides: 7 })
  m.limb([0.18, 1.10, 0.24], handL, 0.07, 0.06, Cc.dark, { sides: 7 })
  m.sphere(handR[0], handR[1], handR[2], 0.062, 0.06, 0.06, SKIN, { lon: 6, lat: 4 })
  m.sphere(handL[0], handL[1], handL[2], 0.062, 0.06, 0.06, SKIN, { lon: 6, lat: 4 })
  // head + face
  m.sphere(0.03, 1.57, 0, 0.135, 0.145, 0.13, SKIN, { lon: 9, lat: 6 })
  m.box(0.155, 1.55, 0, 0.03, 0.04, 0.14, '#3a2b22') // brow shade
  // class headgear
  if (cls === 0) { // vanguard: helmet + visor
    m.sphere(0.0, 1.66, 0, 0.155, 0.105, 0.15, Cc.dark, { lon: 9, lat: 4 })
    m.box(0.135, 1.545, 0, 0.07, 0.06, 0.24, '#241c15')
    m.box(0.172, 1.555, 0, 0.012, 0.028, 0.1, '#ffd694', { glow: true })
  } else if (cls === 1) { // ranger cap + brim
    m.sphere(-0.01, 1.67, 0, 0.15, 0.09, 0.145, Cc.main, { lon: 9, lat: 4 })
    m.box(0.17, 1.615, 0, 0.2, 0.028, 0.22, Cc.dark)
  } else if (cls === 2) { // engineer welding mask
    m.box(0.11, 1.47, 0, 0.1, 0.22, 0.24, gear)
    m.limb([0.17, 1.57, -0.065], [0.19, 1.57, -0.065], 0.035, 0.035, '#ffc35a', { sides: 6, glow: true })
    m.limb([0.17, 1.57, 0.065], [0.19, 1.57, 0.065], 0.035, 0.035, '#ffc35a', { sides: 6, glow: true })
    m.sphere(-0.02, 1.66, 0, 0.15, 0.085, 0.14, Cc.dark, { lon: 9, lat: 4 })
  } else { // medic hood + white cross
    m.sphere(-0.02, 1.64, 0, 0.16, 0.12, 0.15, Cc.main, { lon: 9, lat: 5 })
    m.sphere(-0.06, 1.58, 0, 0.15, 0.14, 0.15, Cc.dark, { lon: 8, lat: 5 })
    m.box(0.27, 1.12, 0, 0.03, 0.11, 0.035, '#f2f7f0')
    m.box(0.27, 1.155, 0, 0.03, 0.035, 0.11, '#f2f7f0')
  }
  // neck scarf
  m.limb([0, 1.42, 0], [0, 1.47, 0], 0.15, 0.13, '#e9dfc8', { sides: 8 })
  // weapon
  if (mode === 'gun') {
    const by = 1.06
    m.box(0.5, by - 0.045, -0.02, 0.46, 0.09, 0.075, gunmetal) // receiver
    m.limb([0.72, by, -0.02], [1.20, by, -0.02], 0.032, 0.028, '#2d333b', { sides: 7 }) // barrel
    m.box(0.36, by - 0.02, -0.04, 0.2, 0.075, 0.06, '#3c2f22') // stock
    m.box(0.60, by - 0.17, -0.02, 0.08, 0.16, 0.055, '#2a3038') // magazine
    m.box(0.55, by + 0.05, -0.02, 0.12, 0.04, 0.03, '#1c2026') // sight
    m.limb([1.2, by, -0.02], [1.26, by, -0.02], 0.04, 0.04, '#20252b', { sides: 7 }) // muzzle
  } else {
    // melee implement: sledge (vanguard) / crowbar (medic/ranger) / wrench (engineer)
    const hx = 0.52, hy = 1.06
    if (cls === 0) {
      m.limb([hx - 0.12, hy, 0], [hx + 0.6, hy + 0.12, 0], 0.028, 0.03, '#6b543a', { sides: 6 })
      m.box(hx + 0.64, hy + 0.02, 0, 0.16, 0.14, 0.2, metal)
    } else if (cls === 2) {
      m.limb([hx, hy - 0.05, 0], [hx + 0.6, hy + 0.16, 0], 0.028, 0.028, metal, { sides: 6 })
      m.box(hx + 0.64, hy + 0.1, 0, 0.1, 0.11, 0.2, metal)
    } else {
      m.limb([hx - 0.1, hy - 0.02, 0], [hx + 0.62, hy + 0.12, 0], 0.03, 0.03, '#8a3f34', { sides: 6 })
      m.limb([hx + 0.62, hy + 0.12, 0], [hx + 0.72, hy + 0.2, 0.05], 0.032, 0.028, '#8a3f34', { sides: 6 })
    }
  }
  return m
}

function wardenDownMesh(cls) {
  const m = new Mesh()
  const Cc = CLASS_COLS[cls]
  m.limb([-0.62, 0.16, 0.05], [-0.1, 0.2, 0.02], 0.15, 0.17, Cc.dark, { sides: 9 })
  m.sphere(-0.1, 0.24, 0.02, 0.2, 0.19, 0.19, Cc.main, { lon: 9, lat: 5 })
  m.sphere(-0.48, 0.22, 0.06, 0.14, 0.13, 0.14, SKIN, { lon: 9, lat: 5 })
  m.sphere(-0.54, 0.3, 0.06, 0.15, 0.1, 0.15, Cc.dark, { lon: 8, lat: 4 })
  m.limb([0.05, 0.18, 0.04], [0.58, 0.12, 0.0], 0.12, 0.09, '#2c3340', { sides: 8 })
  m.limb([0.58, 0.12, 0.0], [0.88, 0.1, 0.0], 0.09, 0.08, '#171a20', { sides: 7 })
  m.limb([-0.2, 0.24, -0.14], [-0.42, 0.14, -0.3], 0.075, 0.06, Cc.main, { sides: 6 })
  return m
}

// ---------------------------------------------------------------- zombie + boss models

function zombieMesh(kind, frame) {
  if (kind === 4) return bossMesh(0, frame)
  const m = new Mesh()
  const P = kind === 0
    ? { s0: '#d4e2a0', s1: '#96ad6c', cloth: '#6d7582', cloth2: '#3f4650', eye: '#ffe58a', wound: '#6e2f2f', pants: '#343a44' }
    : kind === 1
      ? { s0: '#f2a58f', s1: '#c66a5b', cloth: '#584646', cloth2: '#372b2b', eye: '#ffd6a4', wound: '#5c1f1f', pants: '#2e2424' }
      : kind === 2
        ? { s0: '#c8f29f', s1: '#7fbd6a', cloth: '#63736a', cloth2: '#3f4c44', eye: '#dcff7a', wound: '#7a3f52', pants: '#3a443c', sac: '#b6f06a' }
        : { s0: '#d2b2ea', s1: '#8a6ba1', cloth: '#4a3d56', cloth2: '#2f2538', eye: '#ffbe62', wound: '#5a2440', pants: '#2c2434' }

  const big = kind === 3
  const zph = (frame / 4) * Math.PI * 2
  const zstride = Math.sin(zph)
  const hunch = kind === 1 ? 0.34 : 0.18
  const scale = big ? 1.45 : 1.0
  const hipY = 0.86 * scale, shY = 1.36 * scale, headY = 1.58 * scale
  const legR = big ? 0.14 : 0.095
  // legs
  for (const s of [-1, 1]) {
    const hip = [0, hipY, s * 0.14 * scale]
    const step = 0.17 * zstride * s
    const lift = Math.max(0, Math.sin(zph) * s) * 0.05 * scale
    const foot = [step, 0.08 + lift, s * 0.15 * scale]
    const knee = [step * 0.5 + 0.05, hipY * 0.55 + lift * 0.5, s * 0.15 * scale]
    m.limb(hip, knee, legR * 1.05, legR * 0.95, P.pants, { sides: 8 })
    m.limb(knee, foot, legR * 0.95, legR * 0.8, P.pants, { sides: 8 })
    m.box(foot[0], lift, foot[2], 0.26 * scale, 0.1, 0.17 * scale, big ? '#26202c' : '#1b1d22')
    // bare shin / torn cuff
    m.limb([foot[0] * 0.7, 0.3 * scale + lift * 0.4, s * 0.15 * scale], foot, legR * 0.7, legR * 0.72, P.s1, { sides: 6 })
  }
  // torso (hunched forward) + shirt
  m.sphere(0.04, hipY + 0.12 * scale, 0, 0.25 * scale, 0.2 * scale, 0.22 * scale, P.s1, { lon: 9, lat: 5 })
  m.limb([0.0, hipY + 0.2 * scale, 0], [hunch * 0.5, shY, 0], 0.25 * scale, 0.29 * scale, P.cloth, { sides: 9 })
  m.sphere(hunch * 0.45, shY, 0, 0.30 * scale, 0.16 * scale, 0.24 * scale, P.cloth2, { lon: 9, lat: 5 })
  // exposed skin patch on chest/belly
  if (kind === 2) {
    // bloated spitter belly + glowing sacs
    m.sphere(0.16, hipY + 0.26, 0, 0.36, 0.32, 0.34, P.s1, { lon: 10, lat: 6 })
    for (const [sx, sy, sz, r] of [[0.36, hipY + 0.3, 0.14, 0.13], [0.44, hipY + 0.12, -0.1, 0.1], [0.24, hipY + 0.5, -0.12, 0.11]]) {
      m.sphere(sx, sy, sz, r, r, r, P.sac, { lon: 7, lat: 4, glow: true })
    }
  } else {
    m.sphere(0.2 * scale, hipY + 0.3 * scale, 0, 0.16 * scale, 0.18 * scale, 0.16 * scale, P.s1, { lon: 8, lat: 5 })
    m.sphere(0.24 * scale, hipY + 0.42 * scale, 0.09 * scale, 0.06 * scale, 0.05 * scale, 0.07 * scale, P.wound, { lon: 6, lat: 4 })
  }
  // shoulders
  for (const s of [-1, 1]) m.sphere(hunch * 0.35, shY + 0.04 * scale, s * 0.28 * scale, 0.14 * scale, 0.12 * scale, 0.13 * scale, big ? P.s1 : P.cloth2, { lon: 8, lat: 4 })
  // arms reaching forward
  const armSway = Math.sin(zph) * 0.05
  const armR = big ? 0.115 : 0.07, reach = (big ? 0.62 : 0.5) + armSway * (big ? 1.4 : 1), armY = shY - 0.06
  for (const s of [-1, 1]) {
    const sh = [hunch * 0.4, armY, s * 0.3 * scale]
    const el = [hunch * 0.4 + reach * 0.55, armY - 0.06 - armSway * 0.4, s * 0.3 * scale]
    const hand = [hunch * 0.4 + reach, armY - 0.02 - armSway * 0.7, s * 0.24 * scale + s * 0.02]
    m.limb(sh, el, armR * 1.15, armR, P.s1, { sides: 7 })
    m.limb(el, hand, armR, armR * 0.82, P.s0, { sides: 7 })
    m.sphere(hand[0] + 0.04, hand[1], hand[2], armR * 1.05, armR * 0.9, armR * 1.05, P.s0, { lon: 6, lat: 4 })
    // claws
    for (const cz of [-0.05, 0.05]) m.limb([hand[0] + 0.06, hand[1] - 0.01, hand[2] + cz * 0.7], [hand[0] + 0.14, hand[1] - 0.03 - Math.abs(cz) * 0.2, hand[2] + cz], 0.02, 0.006, '#d9d2b8', { sides: 5 })
  }
  // head (tilted forward)
  const hx = hunch + 0.1, hy = headY - 0.02, hz = 0.02
  m.sphere(hx, hy, hz, 0.14, 0.15, 0.135, P.s0, { lon: 10, lat: 6 })
  // brow shade + jaw
  m.sphere(hx + 0.1, hy - 0.075, hz, 0.075, 0.055, 0.085, P.wound, { lon: 6, lat: 4 })
  m.sphere(hx - 0.03, hy + 0.09, hz, 0.14, 0.07, 0.13, P.s1, { lon: 8, lat: 4 })
  // glowing eyes
  for (const s of [-1, 1]) m.sphere(hx + 0.125, hy + 0.03, hz + s * 0.055, 0.028, 0.026, 0.028, P.eye, { lon: 5, lat: 3, glow: true })
  if (kind === 1) { // runner hair / spikes
    for (const [ax, ay, az] of [[-0.09, 0.13, 0.05], [-0.1, 0.14, -0.04], [-0.04, 0.15, 0.0]]) m.limb([hx + ax, hy + ay - 0.05, hz + az], [hx + ax - 0.05, hy + ay + 0.07, hz + az], 0.03, 0.005, '#3a2a22', { sides: 5 })
  }
  if (big) { // brute shoulder growths
    for (const s of [-1, 1]) m.limb([-0.05, shY + 0.1, s * 0.26], [0.02, shY + 0.34, s * 0.36], 0.11, 0.02, '#efe6cf', { sides: 6 })
  }
  return m
}

function bossMesh(variant, frame) {
  const m = new Mesh()
  const P = [
    { s0: '#b48cd0', s1: '#7a5892', dark: '#4a3160', bone: '#efe6cf', crack: '#ff5a45', eye: '#ff6a52', cloth: '#5f2b2b' }, // butcher
    { s0: '#ada3cc', s1: '#6a628c', dark: '#3d375c', bone: '#e6dfcf', crack: '#ffb04a', eye: '#ffc25a', cloth: '#3e4a5c' }, // breaker
    { s0: '#a4cbaa', s1: '#639176', dark: '#395a45', bone: '#e9efd9', crack: '#b6f06a', eye: '#d6ff7a', cloth: '#5a6070' }, // patient zero
  ][variant % 3]
  const sw = Math.sin((frame / 4) * Math.PI * 2)
  const S = 1.0 // model is ~3.2 m tall
  // legs
  for (const s of [-1, 1]) {
    const hip = [0, 1.15, s * 0.34]
    const knee = [0.08 * sw * s + 0.1, 0.62, s * 0.38]
    const foot = [0.2 * sw * s, 0.14, s * 0.4]
    m.limb(hip, knee, 0.24, 0.2, P.s1, { sides: 9 })
    m.limb(knee, foot, 0.2, 0.17, P.dark, { sides: 9 })
    m.box(foot[0] + 0.1, 0, foot[2], 0.5, 0.18, 0.32, '#1c1d24')
  }
  // torso hulking
  m.sphere(0.02, 1.5, 0, 0.52, 0.42, 0.5, P.s1, { lon: 11, lat: 6 })
  m.sphere(0.1, 2.05, 0, 0.66, 0.5, 0.74, P.s1, { lon: 12, lat: 7 })
  m.sphere(0.14, 2.36, 0, 0.56, 0.36, 0.72, P.s0, { lon: 11, lat: 6 })
  // chest cloth / plates
  m.box(0.52, 1.45, 0, 0.16, 0.85, 0.6, P.cloth)
  // glowing cracks (thin glowing boxes/strips on chest)
  for (const [x, y, z, l, ry] of [[0.55, 2.2, 0.16, 0.5, 0.3], [0.58, 1.9, -0.2, 0.42, -0.4], [0.6, 1.7, 0.05, 0.3, 0.1]]) {
    m.box(x, y, z, 0.05, l, 0.055, P.crack, { ry, glow: true })
  }
  // shoulders + arms
  for (const s of [-1, 1]) {
    m.sphere(0.02, 2.42, s * 0.74, 0.36, 0.34, 0.36, P.s0, { lon: 10, lat: 5 })
    const sh = [0.05, 2.36, s * 0.8]
    const elbow = [0.3, 1.95, s * 0.95]
    const hand = [0.62 + 0.08 * sw, 1.55 + Math.max(0, sw) * 0.06, s * 0.98]
    m.limb(sh, elbow, 0.25, 0.22, P.s1, { sides: 9 })
    m.limb(elbow, hand, 0.22, 0.2, P.s0, { sides: 9 })
    m.sphere(hand[0] + 0.06, hand[1], hand[2], 0.2, 0.18, 0.2, P.s1, { lon: 8, lat: 5 })
    // claws
    for (const cz of [-0.12, 0, 0.12]) m.limb([hand[0] + 0.2, hand[1], hand[2] + cz], [hand[0] + 0.46, hand[1] - 0.08, hand[2] + cz * 1.1], 0.07, 0.012, P.bone, { sides: 5 })
    if (variant % 3 === 0) m.limb([0.0, 2.7, s * 0.72], [-0.04, 3.16, s * 0.82], 0.13, 0.02, P.bone, { sides: 6 })
    if (variant % 3 === 1) m.sphere(0.02, 2.5, s * 0.78, 0.36, 0.16, 0.34, '#5d6b7c', { lon: 9, lat: 4 })
  }
  // head
  m.sphere(0.22, 2.86, 0, 0.3, 0.3, 0.3, P.s1, { lon: 10, lat: 6 })
  m.sphere(0.44, 2.78, 0, 0.16, 0.15, 0.2, P.dark, { lon: 8, lat: 4 })
  // jaw + teeth
  m.box(0.5, 2.6, 0, 0.14, 0.12, 0.24, '#1d1218')
  for (let k = -1; k <= 1; k++) m.limb([0.56, 2.68, k * 0.07], [0.6, 2.58, k * 0.07], 0.022, 0.008, P.bone, { sides: 5 })
  // eyes
  for (const s of [-1, 1]) m.sphere(0.48, 2.92, s * 0.11, 0.055, 0.05, 0.055, P.eye, { lon: 5, lat: 3, glow: true })
  // horns / spikes
  m.limb([0.12, 3.08, 0.16], [-0.08, 3.5, 0.3], 0.1, 0.015, P.bone, { sides: 6 })
  m.limb([0.12, 3.08, -0.16], [-0.08, 3.5, -0.3], 0.1, 0.015, P.bone, { sides: 6 })
  m.limb([0.02, 3.12, 0], [-0.14, 3.42, 0], 0.09, 0.015, P.bone, { sides: 6 })
  if (variant % 3 === 2) { // patient zero: acid vents on back
    for (const s of [-1, 1]) m.sphere(-0.4, 2.4, s * 0.32, 0.16, 0.16, 0.16, P.crack, { lon: 7, lat: 4, glow: true })
  }
  return m
}

// ---------------------------------------------------------------- structures

function structureMesh(key) {
  const m = new Mesh()
  const wood = '#8a6a48', woodD = '#6a5036', steel = '#6f7a87', steelD = '#3c434d', iron = '#4b4f55', brass = '#b0763f'
  if (key === 'barricade') {
    for (const x of [-0.72, 0.72]) {
      m.box(x, 0, 0, 0.14, 1.12, 0.2, woodD)
      m.box(x, 1.12, 0, 0.2, 0.08, 0.26, wood)
    }
    for (let i = 0; i < 3; i++) {
      const y = 0.12 + i * 0.30
      m.box(i % 2 ? 0.04 : -0.04, y, 0.1, 1.62, 0.24, 0.09, i % 2 ? wood : '#987650', { ry: i === 1 ? 0.03 : 0 })
      // bolts
      for (const bx of [-0.62, 0.62]) m.limb([bx, y + 0.12, 0.155], [bx, y + 0.12, 0.18], 0.035, 0.035, '#cfc8b8', { sides: 6 })
    }
    // diagonal steel brace
    m.limb([-0.62, 0.22, -0.12], [0.6, 0.92, -0.12], 0.045, 0.045, steel, { sides: 6 })
    return m
  }
  if (key === 'autogun_base') {
    // tripod legs + pedestal + pivot dome + ammo box
    for (let k = 0; k < 3; k++) {
      const a = k * 2.094 + 0.5
      m.limb([Math.cos(a) * 0.46, 0.04, Math.sin(a) * 0.46], [0.0, 0.62, 0.0], 0.07, 0.06, steelD, { sides: 7 })
      m.box(Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46, 0.2, 0.06, 0.2, '#2f353d')
    }
    m.limb([0, 0.5, 0], [0, 0.9, 0], 0.26, 0.22, steel, { sides: 10 })
    m.sphere(0, 1.04, 0, 0.24, 0.2, 0.24, steelD, { lon: 10, lat: 5 })
    m.sphere(0, 1.04, 0, 0.15, 0.23, 0.15, steel, { lon: 8, lat: 4 })
    m.box(-0.48, 0.25, 0.18, 0.3, 0.36, 0.24, '#4c5a3e')
    m.limb([-0.33, 0.42, 0.18], [0.0, 0.72, 0.1], 0.035, 0.035, '#2b3038', { sides: 6 })
    return m
  }
  if (key === 'autogun_barrel') {
    // heavy twin-barrel gun; pivot at origin; points +x
    m.box(0.12, -0.13, 0, 0.34, 0.26, 0.26, steel)
    m.limb([0.28, 0.0, 0.09], [1.08, 0.0, 0.09], 0.05, 0.045, '#3a414a', { sides: 8 })
    m.limb([0.28, 0.0, -0.09], [1.08, 0.0, -0.09], 0.05, 0.045, '#3a414a', { sides: 8 })
    m.box(0.92, -0.08, 0, 0.12, 0.18, 0.34, steelD)
    m.limb([0.42, 0.16, 0], [0.82, 0.16, 0], 0.035, 0.035, '#2c3138', { sides: 6 })
    m.sphere(0.06, 0.22, 0, 0.075, 0.065, 0.075, '#ffb454', { lon: 6, lat: 4, glow: true })
    return m
  }
  if (key === 'flamevent') {
    // squat fuel tank on feet + chimney burner + gauge
    m.limb([0, 0.12, 0], [0, 0.86, 0], 0.5, 0.46, '#6d6259', { sides: 12 })
    m.sphere(0, 0.86, 0, 0.46, 0.16, 0.46, '#8a7a6c', { lon: 12, lat: 4 })
    m.limb([0, 0.22, 0], [0, 0.30, 0], 0.52, 0.52, iron, { sides: 12, capA: false, capB: false })
    m.limb([0, 0.56, 0], [0, 0.64, 0], 0.49, 0.49, iron, { sides: 12, capA: false, capB: false })
    m.limb([0, 0.40, 0], [0, 0.465, 0], 0.495, 0.495, '#e0b23a', { sides: 12, capA: false, capB: false })
    for (const a of [-1, 1]) m.box(a * 0.34, 0, 0.34, 0.18, 0.14, 0.18, '#2e2a26')
    // burner stack
    m.limb([0, 0.96, 0], [0, 1.26, 0], 0.17, 0.14, iron, { sides: 9 })
    m.sphere(0, 1.29, 0, 0.15, 0.07, 0.15, '#ff9a3c', { lon: 9, lat: 4, glow: true })
    // side pipe
    m.limb([0.46, 0.5, 0.1], [0.76, 0.5, 0.1], 0.075, 0.075, '#56504a', { sides: 7 })
    m.limb([0.76, 0.5, 0.1], [0.76, 1.0, 0.1], 0.075, 0.06, '#4a4540', { sides: 7 })
    // gauge
    m.limb([0.2, 0.72, 0.42], [0.22, 0.72, 0.5], 0.10, 0.10, '#ded7c6', { sides: 10 })
    m.limb([0.2, 0.72, 0.5], [0.21, 0.72, 0.52], 0.05, 0.05, '#e5484d', { sides: 8, glow: true })
    return m
  }
  if (key === 'shockcoil') {
    m.box(0, 0, 0, 0.84, 0.48, 0.84, steelD, { top: steel })
    for (const y of [0.14, 0.34]) m.box(0, y, 0, 0.88, 0.07, 0.88, brass)
    // mast
    m.limb([0, 0.48, 0], [0, 1.05, 0], 0.2, 0.13, '#7b8694', { sides: 10 })
    m.limb([0, 1.05, 0], [0, 1.62, 0], 0.13, 0.075, '#939eac', { sides: 10 })
    // copper coils (stacked tori-ish rings)
    for (let k = 0; k < 4; k++) {
      const y = 0.62 + k * 0.2, r = 0.28 - k * 0.025
      m.limb([0, y, 0], [0, y + 0.11, 0], r + 0.05, r + 0.05, k % 2 ? '#d49a5a' : brass, { sides: 12, capA: false, capB: false })
    }
    // ceramic insulators
    for (const y of [1.1, 1.3]) m.limb([0, y, 0], [0, y + 0.07, 0], 0.19, 0.19, '#ddd6c6', { sides: 10 })
    // orb
    m.sphere(0, 1.82, 0, 0.19, 0.19, 0.19, '#b99cff', { lon: 12, lat: 7, glow: true })
    m.sphere(0, 1.82, 0, 0.1, 0.1, 0.1, '#f3eaff', { lon: 8, lat: 5, glow: true })
    return m
  }
  if (key === 'generator') {
    m.box(0, 0, 0, 1.1, 0.86, 0.78, '#57614f', { top: null, side: '#4a5344' })
    m.box(0, 0.86, 0, 1.0, 0.1, 0.7, '#65705d')
    // cooling fins on the side
    for (let k = 0; k < 5; k++) m.box(0.2 + k * 0.12, 0.2, 0.42, 0.055, 0.42, 0.06, '#2a322a')
    // amber status panel + top lamp
    m.box(0, 0.36, 0.42, 0.34, 0.14, 0.05, '#ffbe62', { glow: true })
    m.sphere(-0.22, 1.02, 0.1, 0.07, 0.06, 0.07, '#ffb454', { lon: 6, lat: 4, glow: true })
    // exhaust stack
    m.limb([-0.5, 0.3, -0.2], [-0.5, 1.1, -0.2], 0.09, 0.075, '#8b959e', { sides: 8 })
    m.limb([-0.5, 1.1, -0.2], [-0.5, 1.2, -0.2], 0.13, 0.12, '#4c545c', { sides: 8 })
    // cable
    m.limb([0.52, 0.25, 0.2], [0.72, 0.04, 0.36], 0.035, 0.03, '#14161a', { sides: 6 })
    return m
  }
  if (key === 'medbay') {
    const canvas = '#e9e6d6', canvasD = '#c4c8ba'
    m.box(0, 0, 0, 1.7, 1.05, 1.5, canvas, { top: null, side: canvasD })
    m.prism(0, 1.05, 0, 1.95, 1.2, 1.7, '#d7d6c6', { side: '#efecdc', gable: '#c9c8b8' })
    // green stripe + cross
    m.box(0, 0.22, 0.765, 1.72, 0.14, 0.04, '#4f9e63')
    m.box(0, 0.42, 0.79, 0.13, 0.46, 0.04, '#57b56d', { glow: true })
    m.box(0, 0.56, 0.79, 0.36, 0.14, 0.04, '#57b56d', { glow: true })
    // doorway
    m.box(0.55, 0, 0.762, 0.42, 0.86, 0.03, '#1c2420')
    // lantern
    m.limb([-0.62, 0.86, 0.78], [-0.62, 0.96, 0.78], 0.06, 0.05, '#ffe6a8', { sides: 7, glow: true })
    return m
  }
  if (key === 'hearth') {
    // stone dais (octagonal, two steps) + iron bowl + coals
    m.limb([0, 0, 0], [0, 0.24, 0], 1.72, 1.66, '#7e8288', { sides: 10 })
    m.limb([0, 0.24, 0], [0, 0.44, 0], 1.5, 1.42, '#8b8f95', { sides: 10 })
    // brazier bowl
    m.limb([0, 0.44, 0], [0, 0.82, 0], 1.02, 1.24, '#4c5158', { sides: 12 })
    m.limb([0, 0.82, 0], [0, 0.94, 0], 1.3, 1.3, '#8b939c', { sides: 12, capA: false })
    m.limb([0, 0.70, 0], [0, 0.84, 0], 1.24, 1.24, '#2f3339', { sides: 12, capA: false, capB: false })
    // rim ring
    m.limb([0, 0.92, 0], [0, 1.0, 0], 1.34, 1.3, '#a3abb4', { sides: 12, capA: false, capB: false })
    // coals bed
    m.limb([0, 0.86, 0], [0, 0.9, 0], 1.05, 1.05, '#ff9a3c', { sides: 12, glow: true })
    m.sphere(0, 0.92, 0, 0.6, 0.07, 0.6, '#ffd27a', { lon: 10, lat: 3, glow: true })
    // grate bars
    for (const a of [-2, -1, 0, 1, 2]) m.box(a * 0.16, 0.95, 0, 0.07, 0.07, 1.2, '#2b1d16')
    // rivets around the bowl
    for (let k = 0; k < 10; k++) {
      const a = k * Math.PI / 5
      m.sphere(Math.cos(a) * 1.2, 0.66, Math.sin(a) * 1.2, 0.06, 0.06, 0.06, '#c9d0d8', { lon: 5, lat: 3 })
    }
    return m
  }
  if (key === 'crate' || key === 'crate_open') {
    m.box(0, 0, 0, 0.72, 0.66, 0.72, '#8a6c46', { top: null, side: '#7a5e3c' })
    // iron corners
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.box(sx * 0.31, 0, sz * 0.31, 0.12, 0.7, 0.12, '#4c545c')
    // slat ridges
    for (const y of [0.2, 0.42]) m.box(0, y, 0.375, 0.66, 0.035, 0.035, '#5c4528')
    if (key === 'crate') {
      m.box(0, 0.66, 0, 0.78, 0.1, 0.78, '#b39267')
      m.sphere(0, 0.4, 0.39, 0.09, 0.09, 0.04, '#e8c15a', { lon: 4, lat: 4 })
    } else {
      m.box(-0.3, 0.7, 0, 0.1, 0.5, 0.74, '#7a5e3c')
      m.box(0, 0.6, 0, 0.62, 0.04, 0.62, '#241c12', { top: '#1b140d' })
    }
    return m
  }
  return m
}

// ---------------------------------------------------------------- props

function propMesh(key) {
  const m = new Mesh()
  if (key.startsWith('house')) {
    const v = +key.slice(-1)
    const W = [['#ddd1bc', '#b8ab95', '#8f8370', '#a34a3a', '#7e3327', '#5f4034'], ['#c6ced4', '#a2aab2', '#7c848c', '#5b6674', '#434c58', '#47505c'], ['#d4cbae', '#b0a688', '#867d62', '#9a763d', '#71552b', '#6a563c']][v]
    const [wallT, wallS, wallD, roofA, roofB, brick] = W
    const w = 5.0, d = 4.0, hw = w / 2, hd = d / 2, wallH = 2.35, roofH = 1.95
    // foundation + steps
    m.box(0, 0, 0, w + 0.24, 0.26, d + 0.24, '#7c7d79', { top: '#9a9a92', side: '#666762' })
    // walls: brick body + lighter corner trims
    m.box(0, 0.26, 0, w, wallH, d, wallS, { top: null, side: wallS })
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.box(sx * (hw - 0.08), 0.26, sz * (hd - 0.08), 0.2, wallH, 0.2, wallT)
    // horizontal siding / courses as subtle boxes on front
    if (v !== 1) for (let k = 0; k < 5; k++) m.box(0, 0.5 + k * 0.42, hd + 0.01, w - 0.2, 0.05, 0.05, shadeSide(wallT, 0.92))
    // roof prism + ridge cap + eaves
    m.prism(0, 0.26 + wallH, 0, w + 0.5, roofH, d + 0.5, roofA, { side: roofB, gable: shadeSide(wallT, 0.8), ridge: shadeSide(roofA, 1.04), nx: 6, ns: 2 })
    // fascia boards under the eaves (front / back)
    for (const sgn of [-1, 1]) m.box(0, 0.26 + wallH - 0.05, sgn * (hd + 0.28), w + 0.58, 0.13, 0.1, shadeSide(roofB, 0.82))
    // warm interior light spill above door
    m.box(-0.95 + (v - 1) * 0.2, 1.95, hd + 0.09, 0.36, 0.12, 0.06, '#ffd98a', { glow: true })
    // chimney
    const chx = 1.2 + (v - 1) * 0.15
    m.box(chx, 0.26 + wallH + 0.35, -0.9, 0.5, 1.15, 0.5, brick)
    m.box(chx, 0.26 + wallH + 1.5, -0.9, 0.62, 0.14, 0.62, shadeSide(brick, 1.12))
    // door + frame + step
    const dx = -0.95 + (v - 1) * 0.2
    m.box(dx, 0.26, hd, 0.82, 1.62, 0.1, '#5d4630')
    m.box(dx, 0.26, hd + 0.015, 0.62, 1.42, 0.11, '#6f5238')
    m.box(dx, 0.26 + 0.72, hd + 0.05, 0.06, 0.06, 0.05, '#e8c15a')
    m.box(dx, 1.86, hd + 0.03, 1.0, 0.1, 0.14, shadeSide(wallT, 0.85))
    m.box(dx, 0, hd + 0.42, 1.1, 0.16, 0.5, '#9a978c', { top: '#b8b5a8' })
    // windows (frames + warm glowing panes + sills)
    for (const wx of [0.55, 1.72 + (v === 1 ? 0.1 : 0)]) {
      if (wx > hw - 0.5) continue
      m.box(wx, 1.02, hd + 0.02, 0.78, 0.72, 0.08, shadeSide(wallT, 0.7))
      m.box(wx, 1.08, hd + 0.05, 0.6, 0.6, 0.07, '#ffd98a', { glow: true })
      m.box(wx, 1.06, hd + 0.09, 0.05, 0.62, 0.04, '#3a3229')
      m.box(wx, 1.34, hd + 0.09, 0.62, 0.05, 0.04, '#3a3229')
      m.box(wx, 0.96, hd + 0.09, 0.9, 0.07, 0.16, '#8d7a5e')
    }
    // side windows on +z? (camera sees front + right side): right side faces +z here? Model front = +x. Roof ridge along x -> gable ends face ±x; camera yaw sees front (+x) and right (+z)? We painted front as +z earlier; for 3D: our bake camera looks from front-left? Let's keep details on +z (camera-facing) and +x side.
    for (const wz of [-0.85, 0.6]) {
      m.box(hw + 0.02, 1.02, wz, 0.08, 0.72, 0.72, shadeSide(wallT, 0.7))
      m.box(hw + 0.05, 1.08, wz, 0.07, 0.6, 0.56, '#ffd98a', { glow: true })
    }
    return m
  }
  if (key.startsWith('tree')) {
    const v = +key.slice(-1)
    const bark = '#6b5038', barkD = '#4a3524'
    const leafDark = v === 0 ? '#2b5036' : '#2f4e2b'
    const leafMid = v === 0 ? '#3d6c46' : '#466e3d'
    const leafLit = v === 0 ? '#5b8f5e' : '#699457'
    const leafHi = v === 0 ? '#7aa86c' : '#86aa64'
    // trunk + roots + branches
    m.limb([0, 0, 0], [0, 0.34, 0], 0.3, 0.22, barkD, { sides: 9 })
    m.limb([0, 0.34, 0], [0.02, 1.5, 0], 0.21, 0.15, bark, { sides: 9 })
    m.limb([0.01, 1.25, 0], [0.5, 1.95, 0.16], 0.1, 0.06, bark, { sides: 7 })
    m.limb([0.0, 1.4, 0], [-0.46, 2.05, -0.14], 0.1, 0.06, bark, { sides: 7 })
    m.limb([0.0, 1.5, 0], [0.05, 2.25, -0.35], 0.09, 0.05, bark, { sides: 7 })
    // layered foliage clusters
    const blobs = v === 0
      ? [[0, 2.55, 0, 1.15, 0.85, 1.15, leafDark], [0.45, 2.95, 0.25, 0.86, 0.72, 0.86, leafMid], [-0.48, 2.85, -0.18, 0.84, 0.7, 0.82, leafMid], [0.05, 3.35, -0.1, 0.74, 0.62, 0.72, leafLit], [-0.55, 3.25, 0.32, 0.58, 0.52, 0.58, leafLit], [0.62, 2.5, -0.35, 0.66, 0.58, 0.66, leafMid], [-0.2, 2.2, 0.55, 0.6, 0.52, 0.6, leafMid], [0.3, 3.72, 0.05, 0.44, 0.4, 0.44, leafHi]]
      : [[0, 2.65, 0, 0.95, 0.92, 0.95, leafDark], [0.36, 3.12, 0.12, 0.72, 0.74, 0.72, leafMid], [-0.38, 2.95, -0.12, 0.7, 0.7, 0.7, leafMid], [0.06, 3.62, -0.06, 0.58, 0.6, 0.58, leafLit], [-0.42, 3.4, 0.28, 0.48, 0.48, 0.48, leafLit], [0.55, 2.6, -0.25, 0.6, 0.56, 0.6, leafMid], [-0.1, 3.98, 0.06, 0.36, 0.36, 0.36, leafHi]]
    for (const [x, y, z, rx, ry, rz, col] of blobs) m.sphere(x, y, z, rx, ry, rz, col, { lon: 10, lat: 6 })
    return m
  }
  if (key.startsWith('car')) {
    const v = +key.slice(-1)
    const body = v === 0 ? ['#8d98a6', '#6a7686', '#3a4350'] : ['#a08a70', '#76634c', '#493b2c']
    const [bL, bM, bD] = body
    // chassis
    m.box(0, 0.24, 0, 3.9, 0.62, 1.8, bM, { top: null, side: bD })
    // hood + trunk shoulders (clear of the cabin volume)
    m.box(1.38, 0.86, 0, 1.1, 0.15, 1.72, bM, { top: bL, side: bM })
    m.box(-1.42, 0.86, 0, 1.02, 0.13, 1.72, bM, { top: bL, side: bM })
    // cabin + roof slab
    m.box(-0.15, 0.86, 0, 1.95, 0.62, 1.66, bM, { top: null, side: bM })
    m.box(-0.15, 1.44, 0, 1.72, 0.1, 1.48, bL, { top: bL, side: bM })
    // windows (dark glass) front/back/side
    m.box(0.86, 0.94, 0, 0.06, 0.5, 1.42, '#3a536b', { side: '#4a6a85' })
    m.box(-1.16, 0.94, 0, 0.06, 0.46, 1.36, '#31485e')
    for (const s of [-1, 1]) for (const wx of [-0.55, 0.32]) m.box(wx, 0.96, s * 0.84, 0.78, 0.42, 0.06, '#3d5a75', { side: '#4f7392' })
    // wheels
    for (const wx of [-1.28, 1.28]) for (const s of [-1, 1]) {
      m.limb([wx, 0.34, s * 0.82], [wx, 0.34, s * 0.98], 0.33, 0.33, '#17191e', { sides: 12 })
      m.limb([wx, 0.34, s * 0.98], [wx, 0.34, s * 1.0], 0.16, 0.16, '#8c96a3', { sides: 10 })
    }
    // bumpers + headlights + taillights
    m.box(1.96, 0.3, 0, 0.12, 0.22, 1.78, '#23272e')
    m.box(-1.96, 0.3, 0, 0.12, 0.22, 1.78, '#23272e')
    for (const s of [-1, 1]) {
      m.sphere(1.97, 0.68, s * 0.62, 0.05, 0.11, 0.16, '#ffe6a8', { lon: 6, lat: 4, glow: true })
      m.box(-1.97, 0.6, s * 0.62, 0.05, 0.14, 0.22, '#c94a3c', { glow: true })
    }
    return m
  }
  if (key.startsWith('cont')) {
    const v = +key.slice(-1)
    const [cL, cM, cD] = [['#c9743f', '#9a5229', '#6a3418'], ['#448696', '#2d5f6c', '#18404a'], ['#b89e40', '#857226', '#544612']][v]
    const L = 6.0
    m.box(0, 0, 0, L - 0.2, 2.6, 2.3, cM, { top: null, side: cD })
    // corrugated ribs (vertical strips on all sides)
    for (let k = 0; k < 14; k++) {
      const x = -2.75 + k * 0.42
      m.box(x, 0.12, 1.16, 0.12, 2.36, 0.06, shadeSide(cD, 0.88))
      m.box(x + 0.1, 0.12, 1.17, 0.06, 2.36, 0.05, cL)
    }
    // top/bottom rails + corner posts
    m.box(0, 2.6, 0, L, 0.14, 2.38, shadeSide(cL, 0.92))
    m.box(0, 0, 0, L, 0.14, 2.38, shadeSide(cD, 0.8))
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.box(sx * (L / 2 - 0.06), 0, sz * 1.11, 0.16, 2.62, 0.16, '#2c3036')
    // door bars on the +x end (facing camera-right)
    for (const z of [-0.3, 0.3]) m.limb([L / 2 - 0.02, 0.1, z], [L / 2 - 0.02, 2.5, z], 0.035, 0.035, '#20242a', { sides: 6 })
    for (const y of [0.6, 1.9]) m.box(L / 2 - 0.02, y, 0, 0.05, 0.1, 0.7, '#c9c2b2')
    return m
  }
  if (key.startsWith('tent')) {
    const v = +key.slice(-1)
    const cA = v === 0 ? '#d8d4c6' : '#b65a50', cB = v === 0 ? '#a8a496' : '#8d3d36', cC = v === 0 ? '#8a8676' : '#6a2d28'
    m.box(0, 0, 0, 3.6, 1.25, 3.1, cB, { top: null, side: cC })
    m.prism(0, 1.25, 0, 3.9, 1.25, 3.4, cA, { side: cB, gable: cB })
    // doorway (front +x)
    m.box(1.82, 0, 0, 0.1, 1.24, 0.1, cC)
    m.box(1.78, 0.05, 0, 0.06, 1.1, 0.72, '#181a1f')
    // stripes & emblem
    if (v === 0) {
      m.box(0, 0.42, 1.57, 3.6, 0.2, 0.04, '#b8433f')
      m.sphere(1.6, 1.7, 0.2, 0.05, 0.26, 0.26, '#7bd88f', { lon: 6, lat: 4, glow: true })
    } else {
      m.box(0, 0.5, 1.57, 3.6, 0.12, 0.04, '#efe8d8')
      m.box(1.84, 0.72, 0.2, 0.05, 0.4, 0.14, '#f4f1e6', { glow: true })
      m.box(1.84, 0.86, 0.2, 0.05, 0.14, 0.4, '#f4f1e6', { glow: true })
    }
    // ropes/poles
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.limb([sx * 1.85, 0, sz * 1.6], [sx * 2.15, 0.86, sz * 1.95], 0.025, 0.02, '#c9c0a8', { sides: 5 })
    return m
  }
  if (key === 'pole0') {
    m.limb([0, 0, 0], [0, 0.34, 0], 0.16, 0.12, '#5f6872', { sides: 9 })
    m.limb([0, 0.34, 0], [0, 4.1, 0], 0.075, 0.06, '#77818d', { sides: 8 })
    m.limb([0, 4.0, 0], [0.86, 4.24, 0], 0.05, 0.045, '#5c6672', { sides: 6 })
    m.box(1.0, 4.14, 0, 0.5, 0.14, 0.26, '#3c434c')
    m.box(1.0, 4.02, 0, 0.36, 0.1, 0.18, '#ffe2a6', { glow: true })
    return m
  }
  if (key === 'wall0') {
    m.box(0, 0, 0, 6.0, 0.62, 0.6, '#847c6e', { top: null, side: '#6f685c' })
    m.box(0, 0.62, 0, 6.14, 0.14, 0.72, '#c2bbab', { top: '#d2ccbe' })
    for (let k = 0; k < 5; k++) m.box(-2.4 + k * 1.2, 0.76, 0, 0.06, 0.05, 0.74, '#8f887a')
    return m
  }
  return m
}

// ---------------------------------------------------------------- atlas assembly

function rotMesh(m, ang) {
  const c = Math.cos(ang), sn = Math.sin(ang)
  const rp = p => [p[0] * c + p[2] * sn, p[1], -p[0] * sn + p[2] * c]
  const rn = n => [n[0] * c + n[2] * sn, n[1], -n[0] * sn + n[2] * c]
  const out = new Mesh()
  for (const t of m.t) out.tri(rp(t.a), rp(t.b), rp(t.c), t.col, t.n ? rn(t.n) : null, { glow: t.glow })
  return out
}

function setOut(o) {
  // auto-outline sprite: bake adds soft edge; optionally strengthen silhouette via shadow
  return o
}

function staticSprite(mesh, pads, weather = 0, seed = 1) {
  const r = bake(mesh, { face: 0, pads })
  if (weather > 0) weatherCanvas(r.img, seed, weather)
  return { img: r.img, white: silhouette(r.img, '#ffffff'), red: silhouette(r.img, '#ff5347'), ax: r.ax, ay: r.ay, pads: r.pads, w: r.w, h: r.h }
}


const WEATHER = {
  house0: 1.0, house1: 1.0, house2: 1.0, cont0: 0.9, cont1: 0.9, cont2: 0.9, wall0: 1.1,
  barricade: 0.7, autogun_base: 0.5, flamevent: 0.8, shockcoil: 0.6, generator: 0.7,
  medbay: 0.8, hearth: 0.85, crate: 0.5, crate_open: 0.5, tent0: 0.8, tent1: 0.8,
  car0: 0.7, car1: 0.7, tree0: 0.22, tree1: 0.22, pole0: 0.3,
}

function keySeed(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

function buildAtlas3D() {
  const A = {}
  // ---- Wardens: 4 classes x (gun | melee) x 8 dirs x 4 stride frames + downed
  for (let c = 0; c < 4; c++) {
    A['player_gun_' + c] = bakeUnit(f => wardenMesh(c, 'gun', f), { frames: 4 })
    A['player_melee_' + c] = bakeUnit(f => wardenMesh(c, 'melee', f), { frames: 4 })
    A['player_down_' + c] = bakeUnit(() => wardenDownMesh(c), { frames: 1 })
  }
  // ---- zombies: 4 kinds x 8 dirs x 4 stride frames + 3 bosses
  A.z0 = bakeUnit(f => zombieMesh(0, f), { frames: 4 })
  A.z1 = bakeUnit(f => zombieMesh(1, f), { frames: 4 })
  A.z2 = bakeUnit(f => zombieMesh(2, f), { frames: 4 })
  A.z3 = bakeUnit(f => zombieMesh(3, f), { frames: 4 })
  for (let v = 0; v < 3; v++) A['boss' + v] = bakeUnit(f => bossMesh(v, f), { frames: 4 })
  // ---- structures
  const W = k => WEATHER[k] || 0
  const bakeStatic = (key, mesh, pads) => {
    A[key] = staticSprite(mesh, pads, W(key), keySeed(key) % 100000)
  }
  bakeStatic('barricade', structureMesh('barricade'))
  bakeStatic('autogun_base', structureMesh('autogun_base'), { pivot: [0, 1.04, 0] })
  bakeStatic('autogun_barrel', structureMesh('autogun_barrel'), { pivot: [0, 0, 0] })
  bakeStatic('flamevent', structureMesh('flamevent'))
  bakeStatic('shockcoil', structureMesh('shockcoil'))
  bakeStatic('generator', structureMesh('generator'))
  bakeStatic('medbay', structureMesh('medbay'))
  bakeStatic('hearth', structureMesh('hearth'), { flame: [0, 1.35, 0], coals: [0, 0.95, 0] })
  bakeStatic('crate', structureMesh('crate'))
  bakeStatic('crate_open', structureMesh('crate_open'))
  for (const k of ['house0', 'house1', 'house2', 'tree0', 'tree1', 'car0', 'car1', 'cont0', 'cont1', 'cont2', 'tent0', 'tent1', 'pole0', 'wall0']) {
    bakeStatic(k, propMesh(k))
  }
  for (const k of ['car0', 'car1', 'cont0', 'cont1', 'cont2']) {
    A[k + 'r'] = staticSprite(rotMesh(propMesh(k), Math.PI / 2), null, W(k), (keySeed(k) + 7) % 100000)
  }
  return A
}

export { buildAtlas3D }
