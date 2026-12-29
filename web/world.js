// LAST HEARTH — pre-rendered 3D world renderer (Canvas 2D, Diablo-style pipeline).
//
// Blood (lh.render.build_world_ops) exports one JSON op-list per tick: ground rectangles,
// build pads, lights and depth-sorted sprite anchors (with facing vectors for units).
// web/models.js bakes every object from a real 3D mesh into lit, anti-aliased 8-direction
// sprite sheets at boot. This module composites the frame: affine-textured ground, soft
// shadows, painter-sorted 3D sprites, rotated autogun barrel, animated hearth fire, dynamic
// lights, night grade, fog and vignette.
// The Blood `ui` layer stays on top for HUD, menus and vector FX (tracers, particles, rings).

import { buildAtlas3D, BAKE_PPM } from './models.js'

const PITCH_SIN = 0.8192
const PITCH_COS = 0.5736
const YAW_SIN = 0.4695
const YAW_COS = 0.8829
const BILL_Y = 0.92

// ---------------------------------------------------------------- small helpers

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6D2B79F5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function cv(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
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

function lg(x, x0, y0, x1, y1, stops) {
  const g = x.createLinearGradient(x0, y0, x1, y1)
  for (const [t, c] of stops) g.addColorStop(t, c)
  return g
}

function rg(x, x0, y0, r0, x1, y1, r1, stops) {
  const g = x.createRadialGradient(x0, y0, r0, x1, y1, r1)
  for (const [t, c] of stops) g.addColorStop(t, c)
  return g
}

function poly(x, pts, fill, stroke, lw) {
  x.beginPath()
  pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)))
  x.closePath()
  if (fill) { x.fillStyle = fill; x.fill() }
  if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw || 1; x.lineJoin = 'round'; x.stroke() }
}

function rrect(x, X, Y, W, H, R) {
  const r = Math.min(R, Math.abs(W) / 2, Math.abs(H) / 2)
  x.beginPath()
  x.moveTo(X + r, Y)
  x.lineTo(X + W - r, Y); x.quadraticCurveTo(X + W, Y, X + W, Y + r)
  x.lineTo(X + W, Y + H - r); x.quadraticCurveTo(X + W, Y + H, X + W - r, Y + H)
  x.lineTo(X + r, Y + H); x.quadraticCurveTo(X, Y + H, X, Y + H - r)
  x.lineTo(X, Y + r); x.quadraticCurveTo(X, Y, X + r, Y)
  x.closePath()
}

function circ(x, X, Y, R, fill, stroke, lw) {
  x.beginPath(); x.arc(X, Y, R, 0, Math.PI * 2)
  if (fill) { x.fillStyle = fill; x.fill() }
  if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw || 1; x.stroke() }
}

function ell(x, X, Y, RX, RY, fill, stroke, lw) {
  x.beginPath(); x.ellipse(X, Y, RX, RY, 0, 0, Math.PI * 2)
  if (fill) { x.fillStyle = fill; x.fill() }
  if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw || 1; x.stroke() }
}

function speckle(x, rand, n, w, h, colors, rmin, rmax, alpha) {
  for (let i = 0; i < n; i++) {
    const X = rand() * w, Y = rand() * h, R = rmin + rand() * (rmax - rmin)
    x.globalAlpha = alpha * (0.4 + rand() * 0.6)
    x.fillStyle = colors[(rand() * colors.length) | 0]
    x.beginPath(); x.arc(X, Y, R, 0, Math.PI * 2); x.fill()
  }
  x.globalAlpha = 1
}

function tileTex(sz, base, paint) {
  const [c, x] = cv(sz, sz)
  x.fillStyle = base; x.fillRect(0, 0, sz, sz)
  paint(x, sz)
  return c
}

// ---------------------------------------------------------------- ground textures

function buildTextures() {
  const T = {}

  T.grassA = tileTex(256, '#33483b', (x, S) => {
    const R = rng(11)
    // soft mottling
    for (let i = 0; i < 26; i++) {
      const X = R() * S, Y = R() * S, r = 22 + R() * 34
      const col = R() < 0.5 ? 'rgba(22,42,32,0.20)' : 'rgba(74,102,74,0.16)'
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        x.fillStyle = rg(x, X + ox, Y + oy, 0, X + ox, Y + oy, r, [[0, col], [1, 'rgba(0,0,0,0)']])
        x.fillRect(X + ox - r, Y + oy - r, r * 2, r * 2)
      }
    }
    // grass blades (wrapped via small stroke helper)
    const greens = ['#4f6f50', '#42604a', '#5d7c56', '#2e4638', '#6a8a5e', '#3a5744']
    const blade = (X, Y) => {
      const len = 3 + R() * 6, lean = (R() - 0.5) * 4
      x.strokeStyle = greens[(R() * greens.length) | 0]
      x.globalAlpha = 0.55 + R() * 0.35
      x.lineWidth = 0.9 + R() * 0.7
      x.beginPath(); x.moveTo(X, Y); x.quadraticCurveTo(X + lean * 0.3, Y - len * 0.6, X + lean, Y - len); x.stroke()
    }
    for (let i = 0; i < 520; i++) {
      const X = R() * S, Y = R() * S
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) blade(X + ox, Y + oy)
    }
    x.globalAlpha = 1
    // tiny clover / flowers
    for (let i = 0; i < 26; i++) {
      const X = R() * S, Y = R() * S
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        x.fillStyle = R() < 0.7 ? 'rgba(214,220,150,0.75)' : 'rgba(230,226,205,0.7)'
        x.beginPath(); x.arc(X + ox, Y + oy, 1.1, 0, Math.PI * 2); x.fill()
      }
    }
  })

  T.dirtLot = tileTex(256, '#48423a', (x, S) => {
    const R = rng(23)
    for (let i = 0; i < 22; i++) {
      const X = R() * S, Y = R() * S, r = 24 + R() * 30
      const col = R() < 0.5 ? 'rgba(30,26,22,0.22)' : 'rgba(106,94,74,0.16)'
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        x.fillStyle = rg(x, X + ox, Y + oy, 0, X + ox, Y + oy, r, [[0, col], [1, 'rgba(0,0,0,0)']])
        x.fillRect(X + ox - r, Y + oy - r, r * 2, r * 2)
      }
    }
    speckle(x, R, 340, S, S, ['#6c6152', '#3a342c', '#84775f', '#2c2721'], 0.8, 2.6, 0.55)
    // pebbles
    for (let i = 0; i < 40; i++) {
      const X = R() * S, Y = R() * S, r = 1.6 + R() * 2.6
      x.fillStyle = R() < 0.5 ? '#77705f' : '#5c564a'
      x.beginPath(); x.ellipse(X, Y, r, r * 0.7, R() * 3, 0, Math.PI * 2); x.fill()
      x.fillStyle = 'rgba(255,250,235,0.18)'
      x.beginPath(); x.ellipse(X - r * 0.25, Y - r * 0.25, r * 0.5, r * 0.3, 0, 0, Math.PI * 2); x.fill()
    }
    // sparse weeds
    for (let i = 0; i < 22; i++) {
      const X = R() * S, Y = R() * S
      x.strokeStyle = '#4d6a48'; x.lineWidth = 1.4; x.globalAlpha = 0.7
      for (let k = 0; k < 4; k++) { x.beginPath(); x.moveTo(X, Y); x.lineTo(X + (R() - 0.5) * 6, Y - 4 - R() * 4); x.stroke() }
    }
    x.globalAlpha = 1
  })

  T.asphalt = tileTex(256, '#2b313a', (x, S) => {
    const R = rng(37)
    speckle(x, R, 1500, S, S, ['#3c434e', '#20252c', '#4a515c', '#181c21', '#565d66'], 0.5, 1.6, 0.5)
    // tar repairs / cracks
    for (let i = 0; i < 7; i++) {
      let X = R() * S, Y = R() * S
      x.strokeStyle = 'rgba(12,14,18,0.65)'; x.lineWidth = 1.6 + R() * 1.6
      x.beginPath(); x.moveTo(X, Y)
      for (let k = 0; k < 6; k++) { X += (R() - 0.5) * 26; Y += 6 + R() * 16; x.lineTo(X, Y) }
      x.stroke()
    }
    for (let i = 0; i < 6; i++) {
      const X = R() * S, Y = R() * S, r = 16 + R() * 22
      x.fillStyle = rg(x, X, Y, 0, X, Y, r, [[0, 'rgba(10,12,16,0.35)'], [1, 'rgba(0,0,0,0)']])
      x.fillRect(X - r, Y - r, r * 2, r * 2)
    }
  })

  T.railGround = tileTex(256, '#46382e', (x, S) => {
    const R = rng(53)
    for (let i = 0; i < 20; i++) {
      const X = R() * S, Y = R() * S, r = 22 + R() * 30
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        x.fillStyle = rg(x, X + ox, Y + oy, 0, X + ox, Y + oy, r, [[0, R() < 0.5 ? 'rgba(26,20,16,0.24)' : 'rgba(96,72,50,0.18)'], [1, 'rgba(0,0,0,0)']])
        x.fillRect(X + ox - r, Y + oy - r, r * 2, r * 2)
      }
    }
    // dense ballast pebbles
    speckle(x, R, 700, S, S, ['#6a5a48', '#3a3028', '#806a52', '#2a231e', '#93795c'], 1.0, 3.0, 0.6)
    for (let i = 0; i < 90; i++) {
      const X = R() * S, Y = R() * S, r = 1.5 + R() * 2.2
      x.fillStyle = R() < 0.5 ? '#6f6050' : '#4c4036'
      x.beginPath(); x.ellipse(X, Y, r, r * 0.7, R() * 3, 0, Math.PI * 2); x.fill()
      x.fillStyle = 'rgba(255,240,220,0.15)'
      x.beginPath(); x.ellipse(X - r * 0.2, Y - r * 0.2, r * 0.45, r * 0.28, 0, 0, Math.PI * 2); x.fill()
    }
    // dry weeds
    for (let i = 0; i < 16; i++) {
      const X = R() * S, Y = R() * S
      x.strokeStyle = 'rgba(150,132,84,0.65)'; x.lineWidth = 1.2
      for (let k = 0; k < 3; k++) { x.beginPath(); x.moveTo(X, Y); x.lineTo(X + (R() - 0.5) * 7, Y - 4 - R() * 4); x.stroke() }
    }
  })

  T.railRoad = tileTex(256, '#37332f', (x, S) => {
    const R = rng(67)
    speckle(x, R, 900, S, S, ['#45403a', '#282521', '#544d45', '#1c1a17'], 0.6, 1.8, 0.45)
    // expansion seams + rust stains
    for (const yy of [64, 192]) {
      x.strokeStyle = 'rgba(14,12,10,0.6)'; x.lineWidth = 2.4
      x.beginPath(); x.moveTo(0, yy); x.lineTo(S, yy); x.stroke()
      x.strokeStyle = 'rgba(120,110,95,0.18)'; x.lineWidth = 1
      x.beginPath(); x.moveTo(0, yy + 2); x.lineTo(S, yy + 2); x.stroke()
    }
    for (let i = 0; i < 9; i++) {
      const X = R() * S, Y = R() * S, r = 14 + R() * 22
      x.fillStyle = rg(x, X, Y, 0, X, Y, r, [[0, R() < 0.5 ? 'rgba(124,70,36,0.22)' : 'rgba(12,11,10,0.3)'], [1, 'rgba(0,0,0,0)']])
      x.fillRect(X - r, Y - r, r * 2, r * 2)
    }
  })

  T.quarGround = tileTex(256, '#2e3944', (x, S) => {
    const R = rng(71)
    for (let i = 0; i < 22; i++) {
      const X = R() * S, Y = R() * S, r = 24 + R() * 30
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        x.fillStyle = rg(x, X + ox, Y + oy, 0, X + ox, Y + oy, r, [[0, R() < 0.5 ? 'rgba(18,26,36,0.22)' : 'rgba(74,94,110,0.16)'], [1, 'rgba(0,0,0,0)']])
        x.fillRect(X + ox - r, Y + oy - r, r * 2, r * 2)
      }
    }
    speckle(x, R, 500, S, S, ['#3e4c59', '#222c36', '#516472', '#1a222b'], 0.5, 1.4, 0.4)
    for (let i = 0; i < 12; i++) {
      const X = R() * S, Y = R() * S, r = 10 + R() * 18
      x.fillStyle = rg(x, X, Y, 0, X, Y, r, [[0, 'rgba(90,120,130,0.18)'], [1, 'rgba(0,0,0,0)']])
      x.fillRect(X - r, Y - r, r * 2, r * 2)
    }
  })

  T.quarRoad = tileTex(256, '#262d37', (x, S) => {
    const R = rng(83)
    speckle(x, R, 1100, S, S, ['#36414e', '#1b2129', '#43505c', '#141920'], 0.5, 1.5, 0.45)
    for (let i = 0; i < 8; i++) {
      const X = R() * S, Y = R() * S, r = 16 + R() * 26
      x.fillStyle = rg(x, X, Y, 0, X, Y, r, [[0, 'rgba(96,126,148,0.16)'], [1, 'rgba(0,0,0,0)']])
      x.fillRect(X - r, Y - r, r * 2, r * 2)
    }
    for (let i = 0; i < 5; i++) {
      let X = R() * S, Y = R() * S
      x.strokeStyle = 'rgba(10,13,17,0.6)'; x.lineWidth = 1.4 + R() * 1.4
      x.beginPath(); x.moveTo(X, Y)
      for (let k = 0; k < 5; k++) { X += (R() - 0.5) * 24; Y += 8 + R() * 14; x.lineTo(X, Y) }
      x.stroke()
    }
  })

  // concrete slab lot (quarantine yard, medical/checkpoint concrete)
  T.quarLot = tileTex(256, '#3a424c', (x, S) => {
    const R = rng(97)
    speckle(x, R, 500, S, S, ['#48525d', '#2c333c', '#55616d'], 0.5, 1.4, 0.4)
    // slab joints on a 128 grid
    for (const p of [0, 128]) {
      x.strokeStyle = 'rgba(14,18,22,0.6)'; x.lineWidth = 2.5
      x.beginPath(); x.moveTo(p, 0); x.lineTo(p, S); x.stroke()
      x.beginPath(); x.moveTo(0, p); x.lineTo(S, p); x.stroke()
      x.strokeStyle = 'rgba(150,165,178,0.16)'; x.lineWidth = 1
      x.beginPath(); x.moveTo(p + 2, 0); x.lineTo(p + 2, S); x.stroke()
      x.beginPath(); x.moveTo(0, p + 2); x.lineTo(S, p + 2); x.stroke()
    }
    for (let i = 0; i < 10; i++) {
      const X = R() * S, Y = R() * S, r = 12 + R() * 20
      x.fillStyle = rg(x, X, Y, 0, X, Y, r, [[0, 'rgba(20,26,32,0.32)'], [1, 'rgba(0,0,0,0)']])
      x.fillRect(X - r, Y - r, r * 2, r * 2)
    }
  })

  // rail lot: packed cinder / cinders dirt
  T.railLot = tileTex(256, '#3d3530', (x, S) => {
    const R = rng(101)
    for (let i = 0; i < 20; i++) {
      const X = R() * S, Y = R() * S, r = 22 + R() * 28
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        x.fillStyle = rg(x, X + ox, Y + oy, 0, X + ox, Y + oy, r, [[0, R() < 0.5 ? 'rgba(20,16,13,0.25)' : 'rgba(88,72,56,0.2)'], [1, 'rgba(0,0,0,0)']])
        x.fillRect(X + ox - r, Y + oy - r, r * 2, r * 2)
      }
    }
    speckle(x, R, 520, S, S, ['#584c40', '#2c2620', '#6e5f4c', '#211c18'], 0.8, 2.4, 0.5)
    for (let i = 0; i < 14; i++) {
      const X = R() * S, Y = R() * S
      x.strokeStyle = 'rgba(128,110,80,0.5)'; x.lineWidth = 1.2
      for (let k = 0; k < 3; k++) { x.beginPath(); x.moveTo(X, Y); x.lineTo(X + (R() - 0.5) * 6, Y - 4 - R() * 4); x.stroke() }
    }
  })

  return T
}

// ---------------------------------------------------------------- WorldView (3D baked sprites)

const DIR_STEP = Math.PI / 4
// screen-space angle of a world +x vector (the direction the baker faces sprites at face=0)
const ANG_X = Math.atan2(YAW_SIN * PITCH_SIN, YAW_COS)

// shadow footprint radius (metres) for the soft ground blob under each sprite kind
function shadowRadius(s) {
  const k = s.k
  if (k === 'z') return s.zk === 4 ? 1.15 : (s.zk === 3 ? 0.68 : 0.46)
  if (k === 'hearth') return 1.75
  if (k === 'crate') return 0.56
  if (k === 'pgun' || k === 'pmelee' || k === 'pdown') return 0.46
  if (k === 'barricade') return 0.95
  if (k === 'autogun') return 0.58
  if (k === 'flamevent') return 0.66
  if (k === 'shockcoil') return 0.58
  if (k === 'generator') return 0.72
  if (k === 'medbay') return 1.18
  if (k.startsWith('house')) return 2.95
  if (k.startsWith('tree')) return 1.05
  if (k.startsWith('car')) return 2.05
  if (k.startsWith('cont')) return 2.85
  if (k.startsWith('tent')) return 2.15
  if (k === 'pole0') return 0.24
  if (k === 'wall0') return 3.1
  return 0.9
}

export class WorldView {
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.tex = buildTextures()
    this.atlas = buildAtlas3D()
    this.ground = new Map()
    const [sc, sx] = cv(128, 64)
    const g = sx.createRadialGradient(64, 32, 2, 64, 32, 60)
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.55, 'rgba(0,0,0,0.32)'); g.addColorStop(1, 'rgba(0,0,0,0)')
    sx.save(); sx.translate(0, 0); sx.scale(1, 0.5); sx.fillStyle = g; sx.fillRect(0, 0, 128, 128); sx.restore()
    this.shadow = sc
    this.cssW = 0
    this.cssH = 0
    this.dpr = 1
    this.last = null
    this.lastHearth = null
    this.stats = { frames: 0, sprites: 0, atlasKeys: Object.keys(this.atlas).length }
  }

  groundFor(mapId, ground) {
    let gc = this.ground.get(mapId)
    if (gc) return gc
    const P = 24, MX = 16, MY = 16, GW = 88, GH = 72
    const [g, x] = cv(GW * P, GH * P)
    x.setTransform(P, 0, 0, P, MX * P, MY * P)
    const mapTex = [
      { ground: 'grassA', lot: 'dirtLot', road: 'asphalt' },
      { ground: 'railGround', lot: 'railLot', road: 'railRoad' },
      { ground: 'quarGround', lot: 'quarLot', road: 'quarRoad' },
    ][mapId % 3]
    const pat = (name, tileM) => {
      const t = this.tex[name] || this.tex.grassA
      const pp = x.createPattern(t, 'repeat')
      if (pp && pp.setTransform) {
        const k = tileM / t.width
        try { pp.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0])) } catch {}
      }
      return pp
    }
    // outer wilds: same base ground texture out to the horizon of the view
    x.fillStyle = pat(mapTex.ground, 3.4)
    x.fillRect(-MX, -MY, GW, GH)
    for (const q of ground) {
      if (q.t !== 'base') continue
      x.fillStyle = pat(mapTex.ground, 3.4)
      x.fillRect(q.x0 / 100, q.z0 / 100, (q.x1 - q.x0) / 100, (q.z1 - q.z0) / 100)
    }
    for (const q of ground) {
      if (q.t !== 'lot') continue
      x.fillStyle = pat(mapTex.lot, 3.0)
      x.globalAlpha = 0.94
      x.fillRect(q.x0 / 100, q.z0 / 100, (q.x1 - q.x0) / 100, (q.z1 - q.z0) / 100)
    }
    x.globalAlpha = 1
    const railMap = (mapId % 3) === 1
    for (const q of ground) {
      if (q.t !== 'road') continue
      const rx0 = q.x0 / 100, rz0 = q.z0 / 100, rx1 = q.x1 / 100, rz1 = q.z1 / 100
      const rw = rx1 - rx0, rd = rz1 - rz0
      x.fillStyle = pat(mapTex.road, 3.2)
      x.fillRect(rx0, rz0, rw, rd)
      x.strokeStyle = 'rgba(6,8,12,0.55)'; x.lineWidth = 0.14
      x.strokeRect(rx0, rz0, rw, rd)
      // Old Rail: wide corridors are railway tracks — sleepers + twin steel rails
      if (railMap && Math.min(rw, rd) >= 2.4) {
        if (rw >= rd) {
          const zc = (rz0 + rz1) / 2, half = Math.max(0.5, rd / 2 - 0.72)
          for (let sx = rx0 + 0.35; sx < rx1 - 0.2; sx += 0.74) {
            x.fillStyle = '#3d3025'; x.fillRect(sx, zc - half, 0.24, half * 2)
            x.fillStyle = 'rgba(170,138,100,0.28)'; x.fillRect(sx, zc - half, 0.07, half * 2)
            x.fillStyle = 'rgba(8,7,6,0.55)'; x.fillRect(sx + 0.24, zc - half, 0.07, half * 2)
          }
          for (const off of [-0.56, 0.56]) {
            x.fillStyle = '#1f2429'; x.fillRect(rx0, zc + off - 0.08, rw, 0.16)
            x.fillStyle = '#8c97a3'; x.fillRect(rx0, zc + off - 0.05, rw, 0.08)
            x.fillStyle = 'rgba(240,244,250,0.6)'; x.fillRect(rx0, zc + off - 0.035, rw, 0.022)
          }
        } else {
          const xc = (rx0 + rx1) / 2, half = Math.max(0.5, rw / 2 - 0.72)
          for (let sz = rz0 + 0.35; sz < rz1 - 0.2; sz += 0.74) {
            x.fillStyle = '#3d3025'; x.fillRect(xc - half, sz, half * 2, 0.24)
            x.fillStyle = 'rgba(170,138,100,0.28)'; x.fillRect(xc - half, sz, half * 2, 0.07)
            x.fillStyle = 'rgba(8,7,6,0.55)'; x.fillRect(xc - half, sz + 0.24, half * 2, 0.07)
          }
          for (const off of [-0.56, 0.56]) {
            x.fillStyle = '#1f2429'; x.fillRect(xc + off - 0.08, rz0, 0.16, rd)
            x.fillStyle = '#8c97a3'; x.fillRect(xc + off - 0.05, rz0, 0.08, rd)
            x.fillStyle = 'rgba(240,244,250,0.6)'; x.fillRect(xc + off - 0.035, rz0, 0.022, rd)
          }
        }
      }
    }
    if (!railMap) {
      x.fillStyle = 'rgba(232,226,200,0.55)'
      for (const q of ground) {
        if (q.t !== 'dash') continue
        x.fillRect(q.x0 / 100, q.z0 / 100, (q.x1 - q.x0) / 100, (q.z1 - q.z0) / 100)
      }
    } else {
      x.fillStyle = 'rgba(232,226,200,0.28)'
      for (const q of ground) {
        if (q.t !== 'dash') continue
        const dw = (q.x1 - q.x0) / 100, dd = (q.z1 - q.z0) / 100
        if (Math.max(dw, dd) > 1.5) continue
        x.fillRect(q.x0 / 100, q.z0 / 100, dw, dd)
      }
    }
    // soft dark border around the playable field
    x.strokeStyle = 'rgba(5,8,12,0.55)'; x.lineWidth = 0.6
    x.strokeRect(0, 0, 56, 40)
    this.ground.set(mapId, g)
    return g
  }

  resize() {
    const w = Math.max(1, window.innerWidth || 1280)
    const h = Math.max(1, window.innerHeight || 720)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (w === this.cssW && h === this.cssH && dpr === this.dpr) return
    this.cssW = w; this.cssH = h; this.dpr = dpr
    this.canvas.width = Math.round(w * dpr)
    this.canvas.height = Math.round(h * dpr)
  }

  clear() {
    this.resize()
    const c = this.ctx
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    c.fillStyle = '#05070a'
    c.fillRect(0, 0, this.cssW, this.cssH)
  }

  draw(ops) {
    this.last = ops
    this.resize()
    const c = this.ctx
    const W = this.cssW, H = this.cssH, dpr = this.dpr
    const zoom = ops.zoom / 100
    const s = zoom / BAKE_PPM // baked pixel -> screen pixel
    const camX = ops.cx / 100, camZ = ops.cz / 100
    const dark = Math.min(1, Math.max(0, ops.dark / 1000))
    const tick = ops.tick || 0
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
    c.imageSmoothingEnabled = true
    c.fillStyle = '#05070a'
    c.fillRect(0, 0, W, H)

    const proj = (x, z, y = 0) => {
      const dx = x - camX, dz = z - camZ
      const rx = dx * YAW_COS - dz * YAW_SIN
      const rz = dx * YAW_SIN + dz * YAW_COS
      return [rx * zoom + W / 2, (rz * PITCH_SIN - y * PITCH_COS) * zoom + H / 2]
    }

    // ---------- textured ground (affine world->screen; cached per map at 32 px/m)
    const a = zoom * YAW_COS, b = zoom * YAW_SIN * PITCH_SIN, cc = -zoom * YAW_SIN, dd = zoom * YAW_COS * PITCH_SIN
    const e = W / 2 - (camX * YAW_COS - camZ * YAW_SIN) * zoom
    const f = H / 2 - (camX * YAW_SIN + camZ * YAW_COS) * PITCH_SIN * zoom
    c.save()
    c.setTransform(dpr * a, dpr * b, dpr * cc, dpr * dd, dpr * e, dpr * f)
    c.drawImage(this.groundFor(ops.map, ops.ground || []), -16, -16, 88, 72)
    c.restore()

    // ---------- build pads (ground rings)
    for (const p of (ops.pads || [])) {
      const [sx, sy] = proj(p.x / 100, p.z / 100, 0.03)
      const near = p.n === 1
      c.save()
      c.translate(sx, sy); c.scale(1, PITCH_SIN)
      const r = 1.36 * zoom
      c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2)
      c.strokeStyle = near ? 'rgba(255,180,84,0.95)' : 'rgba(220,214,196,0.22)'
      c.lineWidth = near ? 3.2 : 2.2
      c.setLineDash(near ? [] : [8, 9])
      c.stroke(); c.setLineDash([])
      if (near) {
        c.fillStyle = 'rgba(255,180,84,0.13)'; c.fill()
        c.beginPath(); c.arc(0, 0, r * 0.72, 0, Math.PI * 2); c.strokeStyle = 'rgba(255,200,120,0.55)'; c.lineWidth = 1.6; c.stroke()
        for (let k = 0; k < 4; k++) {
          const ang = k * Math.PI / 2 + Math.PI / 4
          const cxp = Math.cos(ang) * r * 0.86, cyp = Math.sin(ang) * r * 0.86
          c.save(); c.translate(cxp, cyp); c.rotate(ang + Math.PI / 4)
          c.fillStyle = 'rgba(255,190,96,0.95)'; c.fillRect(-3.2, -3.2, 6.4, 6.4)
          c.restore()
        }
      } else {
        c.beginPath(); c.arc(0, 0, r * 0.9, 0, Math.PI * 2); c.strokeStyle = 'rgba(220,214,196,0.14)'; c.lineWidth = 1.4; c.stroke()
      }
      c.restore()
    }

    const sprites = ops.sprites || []
    const lights = ops.lights || []
    if (lights.length) this.lastHearth = [lights[0].x / 100, lights[0].z / 100]
    this.stats.sprites = sprites.length

    // ---------- soft ground shadows
    for (const sp of sprites) {
      const [sx, sy] = proj(sp.x / 100, sp.z / 100, 0)
      const R = shadowRadius(sp) * zoom * 1.12
      c.globalAlpha = 0.92
      c.drawImage(this.shadow, sx - R, sy - R * 0.52, R * 2, R * 1.06)
    }
    c.globalAlpha = 1

    // ragdoll ground shadows (shrink/fade as the body flies)
    const ragdolls = ops.ragdolls || []
    const gibs = ops.gibs || []
    for (const r of ragdolls) {
      const [gx, gy] = proj(r.x / 100, r.z / 100, 0)
      const zk = r.k | 0
      const rm = (zk === 4 ? 1.15 : (zk === 3 ? 0.68 : 0.48)) * zoom * 1.1
      const lift = Math.min(1, (r.y / 100) * 0.35)
      c.globalAlpha = 0.8 * (1 - lift * 0.6) * Math.min(1, (r.a || 0) / 300)
      c.drawImage(this.shadow, gx - rm, gy - rm * 0.52, rm * 2, rm * 1.06)
    }
    c.globalAlpha = 1

    // ---------- sprites + ragdolls depth-sorted together
    const order = []
    for (const sp of sprites) order.push({ d: (sp.x / 100) * YAW_SIN + (sp.z / 100) * YAW_COS, sp })
    for (const r of ragdolls) order.push({ d: (r.x / 100) * YAW_SIN + (r.z / 100) * YAW_COS + 0.12, rag: r })
    for (const g of gibs) order.push({ d: (g.x / 100) * YAW_SIN + (g.z / 100) * YAW_COS + 0.08, gib: g })
    order.sort((a, b) => a.d - b.d)
    for (const it of order) {
      if (it.rag) {
        try { this.drawRagdoll(c, it.rag, (it.rag.x / 100), (it.rag.z / 100), s, zoom, proj, dark) } catch (err) {}
        continue
      }
      if (it.gib) {
        try { this.drawGib(c, it.gib, s, zoom, proj, dark) } catch (err) {}
        continue
      }
      const sp = it.sp
      const [sx, sy] = proj(sp.x / 100, sp.z / 100, 0)
      try {
        if (sp.k === 'z') this.drawZombie(c, sp, sx, sy, s, dark)
        else if (sp.k === 'pgun' || sp.k === 'pmelee' || sp.k === 'pdown') this.drawPlayer(c, sp, sx, sy, s, dark)
        else if (sp.k === 'hearth') this.drawHearth(c, sp, sx, sy, s, zoom, tick)
        else if (sp.k === 'autogun') this.drawAutogun(c, sp, sx, sy, s)
        else if (sp.k === 'crate') this.drawCrate(c, sp, sx, sy, s, zoom, tick)
        else this.drawStatic(c, this.atlas[sp.k], sx, sy, s, (sp.fl | 0) / 1000)
      } catch (err) { /* never let one sprite kill the frame */ }
    }

    // ---------- night grade (multiply)
    if (dark > 0.01) {
      c.save()
      c.globalCompositeOperation = 'multiply'
      c.fillStyle = `rgb(${Math.round(255 * (1 - 0.68 * dark))},${Math.round(255 * (1 - 0.60 * dark))},${Math.round(255 * (1 - 0.42 * dark))})`
      c.fillRect(0, 0, W, H)
      c.restore()
      // cool moonlit lift so shadow areas read navy instead of black
      c.save()
      c.globalCompositeOperation = 'lighter'
      const mg = c.createLinearGradient(0, 0, 0, H)
      mg.addColorStop(0, `rgba(70,110,180,${0.12 * dark})`); mg.addColorStop(1, `rgba(24,44,96,${0.05 * dark})`)
      c.fillStyle = mg; c.fillRect(0, 0, W, H)
      c.restore()
    }

    // ---------- fog modifier (radial darkness around the Hearth)
    if (ops.fog) {
      const hx = (this.lastHearth ? this.lastHearth[0] : 28)
      const hz = (this.lastHearth ? this.lastHearth[1] : 24)
      const [fx, fy] = proj(hx, hz, 0.4)
      const R1 = 15 * zoom, R0 = 7.5 * zoom
      const g = c.createRadialGradient(fx, fy, R0, fx, fy, R1)
      g.addColorStop(0, 'rgba(9,12,19,0)'); g.addColorStop(0.55, 'rgba(9,12,19,0.55)'); g.addColorStop(1, 'rgba(8,10,17,0.88)')
      c.fillStyle = g; c.fillRect(0, 0, W, H)
    }

    // ---------- dynamic additive lights
    if (lights.length) {
      c.save()
      c.globalCompositeOperation = 'lighter'
      for (const l of lights) {
        const lx = l.x / 100, lz = l.z / 100, ly = l.y / 100
        const [sx, sy] = proj(lx, lz, ly)
        const rpx = (l.r / 100) * zoom * 1.55
        const base = (l.a / 1000) * (0.32 + 0.68 * dark)
        const flick = 0.86 + 0.14 * Math.sin(tick * 0.43 + lx * 1.7)
        const A = Math.min(0.85, base * flick)
        if (A <= 0.01) continue
        const col = parseInt(l.c, 16)
        const rr = (col >> 16) & 255, gg = (col >> 8) & 255, bb = col & 255
        const g = c.createRadialGradient(sx, sy, 0, sx, sy, rpx)
        g.addColorStop(0, `rgba(${rr},${gg},${bb},${0.46 * A})`)
        g.addColorStop(0.35, `rgba(${rr},${gg},${bb},${0.20 * A})`)
        g.addColorStop(1, `rgba(${rr},${gg},${bb},0)`)
        c.fillStyle = g
        c.fillRect(sx - rpx, sy - rpx, rpx * 2, rpx * 2)
      }
      c.restore()
    }

    // ---------- vignette
    c.save()
    const vg = c.createRadialGradient(W / 2, H * 0.46, Math.min(W, H) * 0.34, W / 2, H * 0.5, Math.max(W, H) * 0.72)
    vg.addColorStop(0, 'rgba(4,6,11,0)'); vg.addColorStop(1, 'rgba(3,5,9,0.62)')
    c.fillStyle = vg; c.fillRect(0, 0, W, H)
    c.restore()

    this.stats.frames++
  }

  // ---- static baked sprite (anchor at ground origin)
  drawStatic(c, spr, sx, sy, s, flash) {
    if (!spr) return
    const x = sx - spr.ax * s, y = sy - spr.ay * s, w = spr.w * s, h = spr.h * s
    c.drawImage(spr.img, x, y, w, h)
    if (flash > 0.01 && spr.white) {
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, flash)
      c.drawImage(spr.white, x, y, w, h)
      c.restore()
    }
  }

  // ---- directional 3D unit sprite (players / zombies / bosses)
  drawUnit(c, unit, sx, sy, s, dir, frame, alpha, whiteFlash, redMul, scale, halo, lift, tilt) {
    if (!unit) return
    const fr = unit.frames[((frame % unit.frames.length) + unit.frames.length) % unit.frames.length]
    const nd = fr.imgs.length
    const d = ((dir % nd) + nd) % nd
    const img = fr.imgs[d]
    const x = -unit.ax * s, y = -unit.ay * s, w = unit.w * s, h = unit.h * s
    const put = (im, a, comp, sc) => {
      c.save()
      c.globalAlpha = Math.max(0, Math.min(1, a))
      if (comp) c.globalCompositeOperation = comp
      c.translate(sx, sy)
      if (tilt) c.rotate(tilt)
      if (sc && sc !== 1) c.scale(sc, sc)
      c.drawImage(im, x, y, w, h)
      c.restore()
    }
    if (halo > 0) put(fr.reds[d], 0.42 * halo, 'lighter', scale * 1.1)
    put(img, alpha, null, scale)
    if (lift > 0.01) put(img, alpha * lift, 'lighter', scale)
    if (redMul > 0) put(fr.reds[d], redMul, 'lighter', scale)
    if (whiteFlash > 0.01) put(fr.whites[d], whiteFlash, 'lighter', scale)
  }

  dirOf(fx, fz) {
    if (!fx && !fz) return 0
    let d = Math.round(Math.atan2(fz, fx) / DIR_STEP)
    return ((d % 8) + 8) % 8
  }

  // thrown body: tumbling 3D sprite rotated around its torso centre
  drawRagdoll(c, r, wx, wz, s, zoom, proj, dark) {
    const zk = r.k | 0
    const unit = zk === 4 ? this.atlas.boss0 : this.atlas['z' + (zk % 4)]
    if (!unit) return
    const fr = unit.frames[Math.min(1, unit.frames.length - 1)]
    const img = fr.imgs[2 % fr.imgs.length]
    const hero = zk === 4 ? 1.05 : (zk === 3 ? 1.16 : 1.2)
    const [sx, sy] = proj(wx, wz, (r.y || 0) / 100)
    const ox = -unit.ax * s, oy = -unit.ay * s, w = unit.w * s, h = unit.h * s
    const cyOff = 0.62 * zoom * PITCH_COS
    const a = Math.max(0, Math.min(1, ((r.a || 0) / 1000) * 2.4))
    c.save()
    c.globalAlpha = a
    c.translate(sx, sy - cyOff * hero)
    c.rotate((r.r || 0) / 100)
    c.scale(hero, hero)
    c.drawImage(img, ox, oy + cyOff, w, h)
    if (dark > 0.05) {
      // same night self-illumination lift as living units so thrown bodies stay readable
      c.globalCompositeOperation = 'lighter'
      c.globalAlpha = a * 0.42 * dark
      c.drawImage(img, ox, oy + cyOff, w, h)
    }
    c.restore()
  }

  // flying gib chunk (meat / skin / bone) with a small ground shadow
  drawGib(c, g, s, zoom, proj, dark) {
    const t = g.t | 0, zk = g.k | 0
    const skin = ['#93ad6f', '#c66a5b', '#7fbd6a', '#8a6ba1', '#8a6ba1'][zk] || '#93ad6f'
    const cols = t === 0 ? ['#7e1f24', '#a82a30', '#c8464c']
      : t === 1 ? ['#5f7a48', skin, '#cfd9b8']
      : t === 2 ? ['#b9b19c', '#e9dfc8', '#fffaf0']
      : ['#431216', '#61191e', '#7e262c']
    const wx = (g.x / 100), wz = (g.z / 100)
    const rad = Math.max(1.7, ((g.s || 10) / 100) * zoom * 1.15)
    const a = Math.max(0, Math.min(1, ((g.a || 0) / 1000) * 2.6))
    const [gx, gy] = proj(wx, wz, 0)
    const [sx, sy] = proj(wx, wz, (g.y || 0) / 100)
    c.save()
    c.globalAlpha = a
    c.fillStyle = 'rgba(0,0,0,0.26)'
    c.beginPath(); c.ellipse(gx, gy, rad * 0.95, rad * 0.45, 0, 0, Math.PI * 2); c.fill()
    c.translate(sx, sy)
    c.rotate((g.r || 0) / 100)
    c.fillStyle = cols[0]; c.strokeStyle = 'rgba(18,8,10,0.82)'
    c.lineWidth = Math.max(0.8, rad * 0.18)
    c.beginPath(); c.ellipse(0, 0, rad * 1.15, rad * 0.78, 0, 0, Math.PI * 2); c.fill(); c.stroke()
    c.fillStyle = cols[1]
    c.beginPath(); c.ellipse(-rad * 0.3, -rad * 0.28, rad * 0.48, rad * 0.3, -0.3, 0, Math.PI * 2); c.fill()
    if (t === 2) { c.fillStyle = cols[2]; c.fillRect(-rad * 0.9, -rad * 0.16, rad * 1.8, rad * 0.32) }
    if (dark > 0.05) {
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = a * 0.3 * dark; c.fillStyle = cols[0]
      c.beginPath(); c.ellipse(0, 0, rad * 1.15, rad * 0.78, 0, 0, Math.PI * 2); c.fill()
    }
    c.restore()
  }

  drawZombie(c, sp, sx, sy, s, dark) {
    const zk = sp.zk | 0
    const unit = zk === 4 ? this.atlas['boss' + ((sp.bk | 0) % 3)] : this.atlas['z' + (zk % 4)]
    if (!unit) return
    const dir = this.dirOf((sp.fx || 0) / 100, (sp.fz || 0) / 100)
    const atk = (sp.atk | 0) / 1000
    const wp = sp.wp || 0
    const walkF = wp > 0.05 ? Math.floor((wp / (Math.PI / 2)) + 0.5) % 4 : 0
    const frame = atk > 0.3 ? 1 : walkF
    const el = sp.el === 1, en = sp.en === 1
    const fl = Math.min(1, (sp.fl | 0) / 1000)
    const hero = zk === 4 ? 1.06 : (zk === 3 ? 1.16 : 1.28)
    const scale = hero * (el ? 1.08 : 1) * (1 + atk * 0.04)
    const lift = 0.50 * (dark || 0)
    const lx = (sp.lx || 0) / 100, lz = (sp.lz || 0) / 100
    const tilt = -(lx * YAW_COS - lz * YAW_SIN) * 0.95
    this.drawUnit(c, unit, sx, sy, s, dir, frame, 1, fl, en ? 0.34 : 0, scale, el ? 1 : 0, lift, tilt)
  }

  drawPlayer(c, sp, sx, sy, s, dark) {
    const cls = (sp.cls | 0) % 4
    const mode = sp.k === 'pdown' ? 'player_down_' : (sp.k === 'pmelee' ? 'player_melee_' : 'player_gun_')
    const unit = this.atlas[mode + cls]
    if (!unit) return
    const alpha = (sp.al | 0) / 1000
    const fl = Math.min(1, (sp.fl | 0) / 1000)
    const dir = sp.k === 'pdown' ? 0 : this.dirOf((sp.fx || 0) / 100, (sp.fz || 0) / 100)
    const wp = sp.wp || 0
    const pframe = sp.k === 'pdown' ? 0 : (wp > 0.05 ? Math.floor((wp / (Math.PI / 2)) + 0.5) % 4 : 0)
    if (sp.ab === 1) {
      // ability aura on the ground
      c.save(); c.globalCompositeOperation = 'lighter'
      c.translate(sx, sy); c.scale(1, PITCH_SIN)
      const g = c.createRadialGradient(0, 0, 2, 0, 0, 1.6 * (s * BAKE_PPM) * 1.2)
      g.addColorStop(0, 'rgba(255,214,150,0.5)'); g.addColorStop(1, 'rgba(255,180,84,0)')
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, 2.2 * s * BAKE_PPM, 0, Math.PI * 2); c.fill()
      c.restore()
    }
    const plx = (sp.lx || 0) / 100, plz = (sp.lz || 0) / 100
    const ptilt = sp.k === 'pdown' ? 0 : -(plx * YAW_COS - plz * YAW_SIN) * 0.9
    this.drawUnit(c, unit, sx, sy, s, dir, pframe, alpha, fl, 0, sp.k === 'pdown' ? 1.1 : 1.34, 0, 0.36 * (dark || 0), ptilt)
  }

  drawAutogun(c, sp, sx, sy, s) {
    const base = this.atlas.autogun_base, barrel = this.atlas.autogun_barrel
    if (!base || !barrel) return
    const bx = sx - base.ax * s, by = sy - base.ay * s
    c.drawImage(base.img, bx, by, base.w * s, base.h * s)
    if (base.pads && base.pads.pivot) {
      const px = bx + base.pads.pivot[0] * s, py = by + base.pads.pivot[1] * s
      const ax = (sp.ax || 0) / 100, az = (sp.az || 0) / 100
      const gx = ax * YAW_COS - az * YAW_SIN
      const gy = (ax * YAW_SIN + az * YAW_COS) * PITCH_SIN
      const delta = Math.atan2(gy, gx) - ANG_X
      c.save()
      c.translate(px, py)
      c.rotate(delta)
      c.drawImage(barrel.img, -barrel.ax * s, -barrel.ay * s, barrel.w * s, barrel.h * s)
      c.restore()
    }
    if (sp.oc === 1) {
      c.save(); c.globalCompositeOperation = 'lighter'
      const cx = sx, cy = sy - 1.2 * PITCH_COS * s * BAKE_PPM
      const R = 2.2 * s * BAKE_PPM
      const g = c.createRadialGradient(cx, cy, 1, cx, cy, R)
      g.addColorStop(0, 'rgba(190,150,255,0.42)'); g.addColorStop(1, 'rgba(160,120,255,0)')
      c.fillStyle = g; c.fillRect(cx - R, cy - R, R * 2, R * 2)
      c.restore()
    }
    const fl = Math.min(1, (sp.fl | 0) / 1000)
    if (fl > 0.01 && base.white) {
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = fl
      c.drawImage(base.white, bx, by, base.w * s, base.h * s)
      c.restore()
    }
  }

  drawCrate(c, sp, sx, sy, s, zoom, tick) {
    const kd = sp.kd | 0
    const opened = sp.op === 1
    const spr = opened ? this.atlas.crate_open : this.atlas.crate
    if (!spr) return
    const gain = 1.24
    c.drawImage(spr.img, sx - spr.ax * s * gain, sy - spr.ay * s * gain, spr.w * s * gain, spr.h * s * gain)
    if (!opened) {
      // coloured loot marker above the crate (matches the light colour)
      const bob = Math.sin(tick * 0.08 + (sp.x | 0) * 0.01) * 2.2
      const col = kd === 1 ? '#b59cff' : (kd === 2 ? '#8fe8a2' : '#ffd980')
      const bx = sx, by = sy - 1.15 * zoom * 0.9 + bob
      c.save(); c.globalCompositeOperation = 'lighter'
      // coloured band ring around the crate base
      c.strokeStyle = col; c.globalAlpha = 0.26; c.lineWidth = 2
      c.beginPath(); c.ellipse(sx, sy, 0.5 * zoom, 0.5 * zoom * PITCH_SIN, 0, 0, Math.PI * 2); c.stroke()
      c.globalAlpha = 1
      c.translate(bx, by); c.rotate(Math.PI / 4)
      c.fillStyle = col; c.fillRect(-3.2, -3.2, 6.4, 6.4)
      c.globalAlpha = 0.4; c.fillRect(-5.8, -5.8, 11.6, 11.6)
      c.restore()
    }
  }

  drawHearth(c, sp, sx, sy, s, zoom, tick) {
    const spr = this.atlas.hearth
    if (!spr) return
    const x = sx - spr.ax * s, y = sy - spr.ay * s
    c.drawImage(spr.img, x, y, spr.w * s, spr.h * s)
    const low = (sp.low | 0) / 1000
    const fl = (sp.flash | 0) / 1000
    // flame anchor from baked pad (top of the brazier bowl)
    let fx0 = sx, fy0 = sy - 1.2 * zoom * 0.62
    if (spr.pads && spr.pads.flame) { fx0 = x + spr.pads.flame[0] * s; fy0 = y + spr.pads.flame[1] * s }
    const t = tick
    const cr = low > 0.55
    const flameH = (1.35 - low * 0.5) * zoom
    const fw = 1.35 * zoom
    c.save()
    c.globalCompositeOperation = 'lighter'
    // glow halo
    const g = c.createRadialGradient(fx0, fy0 - flameH * 0.35, 2, fx0, fy0 - flameH * 0.35, 2.0 * zoom)
    g.addColorStop(0, cr ? 'rgba(255,110,70,0.42)' : 'rgba(255,186,104,0.42)')
    g.addColorStop(0.45, cr ? 'rgba(255,90,50,0.15)' : 'rgba(255,150,60,0.15)')
    g.addColorStop(1, 'rgba(255,120,40,0)')
    c.fillStyle = g
    c.fillRect(fx0 - 2.2 * zoom, fy0 - flameH * 0.35 - 2.2 * zoom, 4.4 * zoom, 4.4 * zoom)
    // flame tongues
    const tongues = 5
    for (let i = 0; i < tongues; i++) {
      const k = (i - (tongues - 1) / 2) / ((tongues - 1) / 2)
      const sway = Math.sin(t * 0.33 + i * 1.7) * fw * 0.2
      const hgt = flameH * (1.0 - Math.abs(k) * 0.46) * (0.78 + 0.22 * Math.sin(t * 0.47 + i * 2.3))
      const bx = fx0 + k * fw * 0.62
      const bw = fw * 0.27
      const tipx = fx0 + k * fw * 0.26 + sway
      const tipy = fy0 - hgt
      const fg = c.createLinearGradient(0, fy0, 0, tipy)
      if (cr) {
        fg.addColorStop(0, 'rgba(255,170,110,0.92)'); fg.addColorStop(0.5, 'rgba(255,84,44,0.82)'); fg.addColorStop(1, 'rgba(190,26,16,0)')
      } else {
        fg.addColorStop(0, 'rgba(255,196,96,0.95)'); fg.addColorStop(0.35, 'rgba(255,142,52,0.92)'); fg.addColorStop(0.78, 'rgba(255,84,28,0.72)'); fg.addColorStop(1, 'rgba(190,34,14,0)')
      }
      c.fillStyle = fg
      c.beginPath()
      c.moveTo(bx - bw, fy0)
      c.quadraticCurveTo(bx - bw * 0.85, fy0 - hgt * 0.5, tipx, tipy)
      c.quadraticCurveTo(bx + bw * 0.85, fy0 - hgt * 0.45, bx + bw, fy0)
      c.quadraticCurveTo(bx, fy0 + bw * 0.4, bx - bw, fy0)
      c.closePath(); c.fill()
    }
    // hot inner core
    {
      const ch = flameH * (0.42 + 0.06 * Math.sin(t * 0.6))
      const cg = c.createLinearGradient(0, fy0, 0, fy0 - ch)
      cg.addColorStop(0, cr ? 'rgba(255,214,170,0.85)' : 'rgba(255,244,200,0.9)')
      cg.addColorStop(0.55, cr ? 'rgba(255,120,70,0.6)' : 'rgba(255,196,96,0.65)')
      cg.addColorStop(1, 'rgba(255,140,50,0)')
      c.fillStyle = cg
      c.beginPath(); c.ellipse(fx0 + Math.sin(t * 0.5) * fw * 0.06, fy0 - ch * 0.4, fw * 0.24, ch * 0.55, 0, 0, Math.PI * 2); c.fill()
    }
    // sparks
    for (let i = 0; i < 8; i++) {
      const t2 = ((t * 0.9 + i * 53) % 90) / 90
      const px = fx0 + Math.sin(i * 2.3 + t * 0.11) * fw * (0.25 + t2 * 0.7)
      const py = fy0 - flameH * (0.25 + t2 * 1.1)
      c.globalAlpha = (1 - t2) * 0.8
      c.fillStyle = i % 2 ? '#ffd27a' : '#ff9a45'
      c.fillRect(px - 1.1, py - 1.1, 2.2, 2.2)
    }
    c.restore()
    if (fl > 0.02 && spr.red) {
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(0.7, fl)
      c.drawImage(spr.red, x, y, spr.w * s, spr.h * s)
      c.restore()
    }
  }
}

export function buildWorld(canvas) {
  try {
    return new WorldView(canvas)
  } catch (err) {
    console.error('world renderer failed to build', err)
    return null
  }
}
