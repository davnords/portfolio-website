'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { ExpandIcon, PauseIcon, PlayIcon, RotateCcwIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Segmented } from './charts'
import { RECON_SCENES, type ReconSceneId } from './recon-scenes'

/*
 * Replays a recorded end-to-end run from public/projects/vggt-mu/recon/<scene>.{json,bin}:
 * LoMa features, VGGT-μ cameras in one forward pass, matching, then five rounds of
 * triangulation and bundle adjustment (a GPU reimplementation of Keystone). The data
 * format is documented in the brief that came with the export: every array in the
 * json is an {o, n, t} view into the bin, cameras are OpenCV (x right, y down,
 * z forward) with camera-to-world quaternions [x, y, z, w], points are u16 in [-L, L]³.
 *
 * The clock always shows the run's real GPU seconds. In cinematic mode each stage
 * gets screen time of its own and a badge says how much it is slowed down or sped up.
 */

const DATA = '/projects/vggt-mu/recon/'


const TITLES: Record<ReconSceneId, string> = {
  courtyard: 'ETH3D · courtyard',
  terrace: 'ETH3D · terrace',
  relief: 'ETH3D · relief',
  delivery_area: 'ETH3D · delivery area',
  facade: 'ETH3D · facade',
  kings: "Cambridge · King's College",
}

const STAGES = [
  { name: 'Decoding + LoMa features', short: 'LoMa', color: '#60a5fa' },
  { name: 'VGGT-μ · all cameras, one forward pass', short: 'VGGT-μ', color: '#f43f5e' },
  { name: 'Matching + RANSAC', short: 'Matching', color: '#a78bfa' },
  { name: 'Triangulation + bundle adjustment', short: 'Refinement', color: '#34d399' },
]

/* ------------------------------------------------------------------ data */

const TYPES = { f32: Float32Array, u16: Uint16Array, u8: Uint8Array, i32: Int32Array, u32: Uint32Array }
type Ref = { o: number; n: number; t: keyof typeof TYPES }
type RawEvent = {
  kind: 'features' | 'vggt' | 'matches' | 'triangulate' | 'ba' | 'done'
  t: number
  round?: number
  auc?: number[]
  num_points?: number
  num_obs?: number
  num_pairs?: number
  num_matches?: number
  focal?: number[]
  centers?: Ref
  quats?: Ref
  errors?: Ref
  edges?: Ref
  points?: Ref
  colors?: Ref
  index?: Ref
}
type Meta = {
  name: string
  num_images: number
  sizes: [number, number][]
  thumbs: string[]
  frustum: number
  final_points: number
  box: number
  events: RawEvent[]
}

type Snap = {
  kind: RawEvent['kind']
  t: number
  round: number
  centers: Float32Array
  quats: Float32Array
  errors: Float32Array
  auc: number[]
  numPoints: number
  numObs: number
  points?: Float32Array
  colors?: Float32Array
  /** for a bundle adjustment: each point's index in the previous snapshot of its round, or -1 */
  prev?: Int32Array
  baseIndex?: ArrayLike<number>
}

type Recon = {
  id: ReconSceneId
  N: number
  /** frustum depth and the image-plane half extents at that depth, per camera */
  depth: number
  half: Float32Array
  tFeat: number
  tVggt: number
  tMatch: number
  tEnd: number
  rounds: number
  pairs: number
  matches: number
  edges: Int32Array
  snaps: Snap[]
  pts: Snap[]
  finalPoints: number
  atlas: { canvas: HTMLCanvasElement; cols: number; rows: number; aspect: number }
  center: THREE.Vector3
  radius: number
  /** azimuth that puts the viewer behind the cameras */
  az0: number
}

const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

async function loadRecon(id: ReconSceneId): Promise<Recon> {
  const [meta, buf] = await Promise.all([
    fetch(`${DATA}${id}.json`).then((r) => r.json() as Promise<Meta>),
    fetch(`${DATA}${id}.bin`).then((r) => r.arrayBuffer()),
  ])
  const arr = <T extends ArrayLike<number>>(r: Ref) => new TYPES[r.t](buf, r.o, r.n) as unknown as T
  const L = meta.box
  const N = meta.num_images

  const snaps: Snap[] = []
  const pts: Snap[] = []
  let base: { colors: Uint8Array; n: number } | null = null
  let prevPts: Snap | null = null
  for (const e of meta.events) {
    if (!e.centers || !e.quats || !e.errors) continue
    const s: Snap = {
      kind: e.kind,
      t: e.t,
      round: e.round ?? 0,
      centers: arr<Float32Array>(e.centers),
      quats: arr<Float32Array>(e.quats),
      errors: arr<Float32Array>(e.errors),
      auc: e.auc ?? [0, 0, 0],
      numPoints: e.num_points ?? 0,
      numObs: e.num_obs ?? 0,
    }
    if (e.points) {
      const q = arr<Uint16Array>(e.points)
      const P = new Float32Array(q.length)
      for (let i = 0; i < q.length; i++) P[i] = ((q[i] / 65535) * 2 - 1) * L
      s.points = P
      const n = P.length / 3
      let rgb: ArrayLike<number>
      if (e.kind === 'triangulate' && e.colors) {
        base = { colors: arr<Uint8Array>(e.colors), n }
        rgb = base.colors
      } else {
        // bundle adjustment: colours and previous positions come from the round's triangulation
        const index = arr<ArrayLike<number>>(e.index!)
        const c8 = new Uint8Array(n * 3)
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c8[3 * i + k] = base!.colors[3 * index[i] + k]
        rgb = c8
        s.baseIndex = index
        const where = new Int32Array(base!.n).fill(-1)
        if (prevPts?.baseIndex) for (let j = 0; j < prevPts.baseIndex.length; j++) where[prevPts.baseIndex[j]] = j
        else for (let j = 0; j < base!.n; j++) where[j] = j
        s.prev = new Int32Array(n)
        for (let i = 0; i < n; i++) s.prev[i] = where[index[i]]
      }
      const lin = new Float32Array(n * 3)
      for (let i = 0; i < n * 3; i++) lin[i] = srgbToLinear(rgb[i] / 255)
      s.colors = lin
      prevPts = s
      pts.push(s)
    }
    snaps.push(s)
  }
  const find = (k: RawEvent['kind']) => meta.events.find((e) => e.kind === k)!
  const matchEv = find('matches')

  // thumbnails into one atlas
  const imgs = await Promise.all(
    meta.thumbs.map(async (b64) => {
      const im = new Image()
      im.src = 'data:image/jpeg;base64,' + b64
      await im.decode()
      return im
    }),
  )
  const tw = imgs[0].naturalWidth
  const th = imgs[0].naturalHeight
  const cols = Math.ceil(Math.sqrt(N))
  const rows = Math.ceil(N / cols)
  const canvas = document.createElement('canvas')
  canvas.width = cols * tw
  canvas.height = rows * th
  const ctx = canvas.getContext('2d')!
  imgs.forEach((im, i) => ctx.drawImage(im, (i % cols) * tw, Math.floor(i / cols) * th, tw, th))

  // framing from the final cloud and cameras: median centre, robust radius
  const last = pts[pts.length - 1]
  const P = last.points!
  const n = P.length / 3
  const med = (k: number) => {
    const v = new Float32Array(n)
    for (let i = 0; i < n; i++) v[i] = P[3 * i + k]
    v.sort()
    return v[Math.floor(n / 2)]
  }
  const fin = snaps[snaps.length - 1]
  const camMid = new THREE.Vector3()
  for (let i = 0; i < N; i++) camMid.add(new THREE.Vector3(fin.centers[3 * i], fin.centers[3 * i + 1], fin.centers[3 * i + 2]))
  camMid.divideScalar(N)
  const center = new THREE.Vector3(med(0), med(1), med(2)).lerp(camMid, 0.5)
  const dist = new Float32Array(n)
  for (let i = 0; i < n; i++) dist[i] = Math.hypot(P[3 * i] - center.x, P[3 * i + 1] - center.y, P[3 * i + 2] - center.z)
  dist.sort()
  let radius = dist[Math.floor(0.7 * n)]
  for (let i = 0; i < N; i++) {
    const d = Math.hypot(fin.centers[3 * i] - center.x, fin.centers[3 * i + 1] - center.y, fin.centers[3 * i + 2] - center.z)
    radius = Math.max(radius, 0.85 * d)
  }
  // frustum half extents: half-width = depth · w / 2f; for the small scenes, scaled to the scene so they read on video
  const depth = N > 300 ? meta.frustum * 1.1 : radius * 0.058
  const focal = find('vggt').focal!
  const half = new Float32Array(2 * N)
  for (let i = 0; i < N; i++) {
    const [w, h] = meta.sizes[i]
    half[2 * i] = (depth * w) / (2 * focal[i])
    half[2 * i + 1] = (depth * h) / (2 * focal[i])
  }

  const fwd = new THREE.Vector3()
  const q = new THREE.Quaternion()
  for (let i = 0; i < N; i++) fwd.add(new THREE.Vector3(0, 0, 1).applyQuaternion(q.fromArray(fin.quats, 4 * i)))
  const az0 = Math.atan2(-fwd.x, -fwd.z)

  return {
    id,
    N,
    depth,
    half,
    tFeat: find('features').t,
    tVggt: find('vggt').t,
    tMatch: matchEv.t,
    tEnd: find('done').t,
    rounds: Math.max(...pts.map((s) => s.round)),
    pairs: matchEv.num_pairs!,
    matches: matchEv.num_matches!,
    edges: arr<Int32Array>(matchEv.edges!),
    snaps,
    pts,
    finalPoints: meta.final_points,
    atlas: { canvas, cols, rows, aspect: tw / th },
    center,
    radius,
    az0,
  }
}

/* ------------------------------------------------------------------ timeline */

type Mode = 'cinematic' | 'real'
type Seg = { stage: number; r0: number; r1: number; p0: number; p1: number }
type Timeline = { segs: Seg[]; pEnd: number; stageEnd: number[] }
const PRE = 0.9

function buildTimeline(rec: Recon, mode: Mode): Timeline {
  const segs: Seg[] = [{ stage: -1, r0: 0, r1: 0, p0: 0, p1: PRE }]
  let p = PRE
  const push = (stage: number, r0: number, r1: number, dur: number) => {
    segs.push({ stage, r0, r1, p0: p, p1: p + dur })
    p += dur
  }
  if (mode === 'real') {
    push(0, 0, rec.tFeat, rec.tFeat)
    push(1, rec.tFeat, rec.tVggt, (rec.tVggt - rec.tFeat))
    push(2, rec.tVggt, rec.tMatch, (rec.tMatch - rec.tVggt))
    push(3, rec.tMatch, rec.tEnd, (rec.tEnd - rec.tMatch))
  } else {
    const big = rec.N > 300
    push(0, 0, rec.tFeat, big ? 3.2 : 2.6)
    push(1, rec.tFeat, rec.tVggt, big ? 4.2 : 3.6)
    push(2, rec.tVggt, rec.tMatch, big ? 3.4 : 2.8)
    // refinement: every snapshot interval gets a floor plus a share of its real duration
    const marks = [rec.tMatch, ...rec.pts.map((s) => s.t), rec.tEnd]
    const total = big ? 10 : 8
    const span = rec.tEnd - rec.tMatch
    const k = marks.length - 1
    for (let i = 0; i < k; i++) push(3, marks[i], marks[i + 1], total * (0.45 / k + (0.55 * (marks[i + 1] - marks[i])) / span))
  }
  const stageEnd = [0, 1, 2, 3].map((s) => Math.max(...segs.filter((g) => g.stage === s).map((g) => g.p1)))
  return { segs, pEnd: p, stageEnd }
}

function segAt(tl: Timeline, p: number) {
  if (p <= 0) return tl.segs[0]
  for (const s of tl.segs) if (p < s.p1) return s
  return tl.segs[tl.segs.length - 1]
}
function realAt(tl: Timeline, p: number) {
  const s = segAt(tl, p)
  if (p >= tl.pEnd) return s.r1
  return s.r0 + (s.r1 - s.r0) * Math.min(1, Math.max(0, (p - s.p0) / (s.p1 - s.p0)))
}
function presAt(tl: Timeline, r: number) {
  for (const s of tl.segs) if (s.stage >= 0 && r <= s.r1) return s.p0 + (s.p1 - s.p0) * (s.r1 > s.r0 ? (r - s.r0) / (s.r1 - s.r0) : 1)
  return tl.pEnd
}

/* ------------------------------------------------------------------ shaders */

const POINTS_VS = /* glsl */ `
attribute vec3 color;
attribute float seed;
uniform float uSize;
uniform float uScale;
uniform float uReveal;
uniform float uMax;
varying vec3 vColor;
varying float vFlash;
varying float vVis;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = uReveal - seed;
  vVis = step(0.0, d);
  vFlash = vVis * (1.0 - smoothstep(0.0, 0.14, d));
  vColor = color;
  gl_PointSize = vVis * clamp(uSize * uScale / -mv.z, 1.5, uMax) * (1.0 + 0.9 * vFlash);
  gl_Position = projectionMatrix * mv;
}`
const POINTS_FS = /* glsl */ `
uniform float uOpacity;
uniform vec3 uFlash;
varying vec3 vColor;
varying float vFlash;
varying float vVis;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r = length(q);
  if (r > 0.5 || vVis < 0.5) discard;
  float a = smoothstep(0.5, 0.25, r);
  vec3 c = mix(vColor, uFlash, 0.5 * vFlash) * (1.0 + 0.7 * vFlash);
  gl_FragColor = vec4(c, a * uOpacity);
  #include <colorspace_fragment>
}`

const EDGES_VS = /* glsl */ `
attribute float aEnd;
attribute float aW;
attribute float aSeed;
uniform float uReveal;
varying float vEnd;
varying float vW;
varying float vSeed;
varying float vFlash;
varying float vVis;
void main() {
  float d = uReveal - aSeed;
  vVis = step(0.0, d);
  vFlash = vVis * (1.0 - smoothstep(0.0, 0.1, d));
  vEnd = aEnd;
  vW = aW;
  vSeed = aSeed;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const EDGES_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying float vEnd;
varying float vW;
varying float vSeed;
varying float vFlash;
varying float vVis;
void main() {
  if (vVis < 0.5) discard;
  float ph = fract(uTime * 0.45 + vSeed * 17.3);
  float pulse = smoothstep(0.06, 0.0, abs(vEnd - ph));
  vec3 c = uColor * (0.6 + 0.4 * vW + 2.0 * vFlash) + vec3(1.0) * pulse * 0.8;
  float a = uOpacity * ((0.25 + 0.75 * vW) * (1.0 + 2.0 * vFlash) + pulse);
  gl_FragColor = vec4(c * a, a);
  #include <colorspace_fragment>
}`

const QUADS_VS = /* glsl */ `
attribute vec2 luv;
attribute vec3 state;
varying vec2 vUv;
varying vec2 vL;
varying vec3 vS;
void main() {
  vUv = uv;
  vL = luv;
  vS = state;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const QUADS_FS = /* glsl */ `
uniform sampler2D map;
uniform vec3 uScan;
varying vec2 vUv;
varying vec2 vL;
varying vec3 vS;
void main() {
  vec3 c = texture2D(map, vUv).rgb;
  float y = 1.0 - vL.y;
  float scan = vS.y;
  // not yet processed: dim; the scan line sweeps top to bottom
  c *= mix(0.42, 1.0, step(y, scan));
  float line = (scan > 0.0 && scan < 1.0) ? exp(-pow((y - scan) * 28.0, 2.0)) : 0.0;
  c += uScan * line * 1.6;
  vec2 e = min(vL, 1.0 - vL);
  c += uScan * smoothstep(0.035, 0.0, min(e.x, e.y)) * vS.z * 0.9;
  gl_FragColor = vec4(c, vS.x);
  #include <colorspace_fragment>
}`

/* ------------------------------------------------------------------ helpers */

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}
const easeOutBack = (x: number) => {
  const t = clamp01(x)
  const c = 1.9
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2
}
const fmt = (n: number) =>
  n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : Math.round(n).toLocaleString('en-US')

// camera error in degrees, log scale: green ≤ 1°, amber 3°, red ≥ 10°
const ERR_G = new THREE.Color('#34d399')
const ERR_A = new THREE.Color('#fbbf24')
const ERR_R = new THREE.Color('#f43f5e')
function errColor(e: number, out: THREE.Color) {
  const x = clamp01(Math.log10(Math.max(e, 1e-3)))
  return x < 0.477 ? out.lerpColors(ERR_G, ERR_A, x / 0.477) : out.lerpColors(ERR_A, ERR_R, (x - 0.477) / 0.523)
}

function dispose(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh
    m.geometry?.dispose()
    const mat = m.material as THREE.Material | THREE.Material[] | undefined
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
    else mat?.dispose()
  })
}

/* ------------------------------------------------------------------ scene objects for one recording */

type Cloud = { points: THREE.Points; mat: THREE.ShaderMaterial; pos: Float32Array; col: Float32Array; colorsOf: Snap | null }

type Built = {
  group: THREE.Group
  texture: THREE.Texture
  frusta: LineSegments2
  frustaPos: Float32Array
  frustaCol: Float32Array
  frustaBuf: THREE.InstancedInterleavedBuffer
  frustaColBuf: THREE.InstancedInterleavedBuffer
  quads: THREE.Mesh
  quadPos: Float32Array
  quadState: Float32Array
  edges: THREE.LineSegments
  edgePos: Float32Array
  edgeMat: THREE.ShaderMaterial
  ghosts: THREE.LineSegments | null
  clouds: [Cloud, Cloud]
  /** each camera's current centre, for the match graph */
  centers: Float32Array
  /** grid layout of the mosaic, in view space at unit depth */
  grid: { cols: number; rows: number; tileH: number; x0: number; y0: number; step: number }
}

function makeCloud(max: number): Cloud {
  const g = new THREE.BufferGeometry()
  const pos = new Float32Array(max * 3)
  const col = new Float32Array(max * 3)
  const seed = new Float32Array(max)
  for (let i = 0; i < max; i++) seed[i] = Math.random()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1))
  g.setDrawRange(0, 0)
  const mat = new THREE.ShaderMaterial({
    vertexShader: POINTS_VS,
    fragmentShader: POINTS_FS,
    uniforms: {
      uSize: { value: 0.03 },
      uScale: { value: 500 },
      uMax: { value: 8 },
      uReveal: { value: 1 },
      uOpacity: { value: 0 },
      uFlash: { value: new THREE.Color('#ffe9c7') },
    },
    transparent: true,
    depthWrite: false,
  })
  const points = new THREE.Points(g, mat)
  points.frustumCulled = false
  return { points, mat, pos, col, colorsOf: null }
}

function build(rec: Recon, aspect: number): Built {
  const { N } = rec
  const group = new THREE.Group()

  const texture = new THREE.CanvasTexture(rec.atlas.canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4

  // frusta: 8 fat segments per camera (4 image-plane edges, then 4 to the apex)
  const fgeo = new LineSegmentsGeometry()
  const frustaPos = new Float32Array(N * 8 * 6)
  const frustaCol = new Float32Array(N * 8 * 6)
  fgeo.setPositions(frustaPos)
  fgeo.setColors(frustaCol)
  const frustaBuf = (fgeo.attributes.instanceStart as THREE.InterleavedBufferAttribute).data as THREE.InstancedInterleavedBuffer
  const frustaColBuf = (fgeo.attributes.instanceColorStart as THREE.InterleavedBufferAttribute).data as THREE.InstancedInterleavedBuffer
  frustaBuf.setUsage(THREE.DynamicDrawUsage)
  frustaColBuf.setUsage(THREE.DynamicDrawUsage)
  const fmat = new LineMaterial({ linewidth: N > 300 ? 1.1 : 1.8, vertexColors: true, transparent: true, worldUnits: false })
  const frusta = new LineSegments2(fgeo, fmat)
  frusta.frustumCulled = false
  frusta.renderOrder = 2
  group.add(frusta)

  // image planes
  const qgeo = new THREE.BufferGeometry()
  const quadPos = new Float32Array(N * 4 * 3)
  const quadState = new Float32Array(N * 4 * 3)
  const uv = new Float32Array(N * 4 * 2)
  const luv = new Float32Array(N * 4 * 2)
  const idx: number[] = []
  const { cols, rows } = rec.atlas
  for (let i = 0; i < N; i++) {
    const c = i % cols
    const r = Math.floor(i / cols)
    // corners: top-left, top-right, bottom-right, bottom-left (OpenCV y is down)
    const L = [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ]
    L.forEach(([lu, lv], k) => {
      uv[8 * i + 2 * k] = (c + lu) / cols
      uv[8 * i + 2 * k + 1] = 1 - (r + 1 - lv) / rows
      luv[8 * i + 2 * k] = lu
      luv[8 * i + 2 * k + 1] = lv
    })
    idx.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3)
  }
  qgeo.setAttribute('position', new THREE.BufferAttribute(quadPos, 3).setUsage(THREE.DynamicDrawUsage))
  qgeo.setAttribute('state', new THREE.BufferAttribute(quadState, 3).setUsage(THREE.DynamicDrawUsage))
  qgeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  qgeo.setAttribute('luv', new THREE.BufferAttribute(luv, 2))
  qgeo.setIndex(idx)
  const quads = new THREE.Mesh(
    qgeo,
    new THREE.ShaderMaterial({
      vertexShader: QUADS_VS,
      fragmentShader: QUADS_FS,
      uniforms: { map: { value: texture }, uScan: { value: new THREE.Color(STAGES[0].color) } },
      transparent: true,
      side: THREE.DoubleSide,
    }),
  )
  quads.frustumCulled = false
  quads.renderOrder = 1
  group.add(quads)

  // match graph, weighted by the number of verified matches
  const E = rec.edges.length / 3
  const egeo = new THREE.BufferGeometry()
  const edgePos = new Float32Array(E * 6)
  const aEnd = new Float32Array(E * 2)
  const aW = new Float32Array(E * 2)
  const aSeed = new Float32Array(E * 2)
  let maxM = 1
  for (let m = 0; m < E; m++) maxM = Math.max(maxM, rec.edges[3 * m + 2])
  for (let m = 0; m < E; m++) {
    const w = Math.log(1 + rec.edges[3 * m + 2]) / Math.log(1 + maxM)
    aEnd[2 * m + 1] = 1
    aW[2 * m] = aW[2 * m + 1] = w * w
    aSeed[2 * m] = aSeed[2 * m + 1] = m / E
  }
  egeo.setAttribute('position', new THREE.BufferAttribute(edgePos, 3).setUsage(THREE.DynamicDrawUsage))
  egeo.setAttribute('aEnd', new THREE.BufferAttribute(aEnd, 1))
  egeo.setAttribute('aW', new THREE.BufferAttribute(aW, 1))
  egeo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1))
  const edgeMat = new THREE.ShaderMaterial({
    vertexShader: EDGES_VS,
    fragmentShader: EDGES_FS,
    uniforms: {
      uColor: { value: new THREE.Color(STAGES[2].color) },
      uOpacity: { value: 0 },
      uReveal: { value: 0 },
      uTime: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const edges = new THREE.LineSegments(egeo, edgeMat)
  edges.frustumCulled = false
  group.add(edges)

  // where VGGT-μ put each camera, left behind as a ghost while refinement moves them
  let ghosts: THREE.LineSegments | null = null
  if (N <= 100) {
    const v = rec.snaps[0]
    const pos: number[] = []
    const q = new THREE.Quaternion()
    const C = new THREE.Vector3()
    for (let i = 0; i < N; i++) {
      q.fromArray(v.quats, 4 * i)
      C.fromArray(v.centers, 3 * i)
      const hw = rec.half[2 * i]
      const hh = rec.half[2 * i + 1]
      const k = [
        [-hw, -hh],
        [hw, -hh],
        [hw, hh],
        [-hw, hh],
      ].map(([x, y]) => new THREE.Vector3(x, y, rec.depth).applyQuaternion(q).add(C))
      for (let j = 0; j < 4; j++) pos.push(...k[j].toArray(), ...k[(j + 1) % 4].toArray(), ...C.toArray(), ...k[j].toArray())
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    ghosts = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#f43f5e', transparent: true, opacity: 0, depthWrite: false }))
    ghosts.frustumCulled = false
    group.add(ghosts)
  }

  const maxPts = Math.max(...rec.pts.map((s) => s.points!.length / 3))
  const clouds: [Cloud, Cloud] = [makeCloud(maxPts), makeCloud(maxPts)]
  clouds.forEach((c) => group.add(c.points))

  return {
    group,
    texture,
    frusta,
    frustaPos,
    frustaCol,
    frustaBuf,
    frustaColBuf,
    quads,
    quadPos,
    quadState,
    edges,
    edgePos,
    edgeMat,
    ghosts,
    clouds,
    centers: new Float32Array(3 * N),
    grid: layoutGrid(N, rec.atlas.aspect, aspect),
  }
}

/** Mosaic layout in view space at unit depth, for a 50° vertical field of view. */
function layoutGrid(N: number, tileAspect: number, viewAspect: number) {
  const hv = Math.tan((50 * Math.PI) / 360)
  const W = 2 * hv * viewAspect * (viewAspect < 1 ? 0.9 : 0.6)
  const H = 2 * hv * 0.62
  // clear of the overlay on the left
  const shift = viewAspect < 1 ? 0 : hv * viewAspect * 0.27
  let best = { cols: 1, rows: N, tileH: 0 }
  for (let c = 1; c <= N; c++) {
    const r = Math.ceil(N / c)
    const tileH = Math.min(W / c / tileAspect, H / r)
    if (tileH > best.tileH) best = { cols: c, rows: r, tileH }
  }
  const step = best.tileH
  const tileH = step * (N > 300 ? 0.9 : 0.93)
  // slightly below centre, leaving room for the overlay at the top
  return {
    ...best,
    tileH,
    step,
    x0: (-(best.cols - 1) * step * tileAspect) / 2 + shift,
    y0: ((best.rows - 1) * step) / 2 - 0.08 * hv,
  }
}

function setCloud(cloud: Cloud, snap: Snap, from: Snap | null, a: number) {
  const P = snap.points!
  const n = P.length / 3
  const pos = cloud.pos
  if (from && snap.prev) {
    const Q = from.points!
    const prev = snap.prev
    for (let i = 0; i < n; i++) {
      const j = prev[i]
      for (let k = 0; k < 3; k++) pos[3 * i + k] = j >= 0 ? Q[3 * j + k] + a * (P[3 * i + k] - Q[3 * j + k]) : P[3 * i + k]
    }
  } else pos.set(P)
  const g = cloud.points.geometry
  if (cloud.colorsOf !== snap) {
    cloud.col.set(snap.colors!)
    g.attributes.color.needsUpdate = true
    cloud.colorsOf = snap
  }
  g.attributes.position.needsUpdate = true
  g.setDrawRange(0, n)
}

/* ------------------------------------------------------------------ the player */

type Hud = {
  time: HTMLSpanElement | null
  stage: HTMLSpanElement | null
  dot: HTMLSpanElement | null
  rate: HTMLSpanElement | null
  stat1: HTMLParagraphElement | null
  stat2: HTMLParagraphElement | null
  auc1: HTMLSpanElement | null
  auc3: HTMLSpanElement | null
  acc: HTMLDivElement | null
  head: HTMLDivElement | null
  fill: HTMLDivElement | null
  final: HTMLDivElement | null
  title: HTMLDivElement | null
}

type Engine = {
  renderer: THREE.WebGLRenderer
  composer: EffectComposer
  bloom: UnrealBloomPass
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  rec: Recon | null
  built: Built | null
  tl: Timeline | null
  p: number
  playing: boolean
  directed: boolean
  rateSmooth: number
}

export function ReconPlayer() {
  const boxRef = useRef<HTMLDivElement>(null)
  const mountRef = useRef<HTMLDivElement>(null)
  const eng = useRef<Engine | null>(null)
  const hud = useRef<Hud>({
    time: null,
    stage: null,
    dot: null,
    rate: null,
    stat1: null,
    stat2: null,
    auc1: null,
    auc3: null,
    acc: null,
    head: null,
    fill: null,
    final: null,
    title: null,
  })
  const [sceneId, setSceneId] = useState<ReconSceneId>('courtyard')
  const [rec, setRec] = useState<Recon | null>(null)
  const [error, setError] = useState(false)
  const [mode, setMode] = useState<Mode>('cinematic')
  const [playing, setPlaying] = useState(true)
  const [interacted, setInteracted] = useState(false)

  // ---- renderer, once ----
  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    // the composer's float target skips colour management on the clear colour, so keep it black
    renderer.setClearColor(0x000000)
    mount.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 500)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    // wheel-zoom waits for a click, so scrolling the page past the player is never captured
    controls.enableZoom = false
    const composer = new EffectComposer(renderer)
    composer.addPass(new RenderPass(scene, camera))
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.45, 0.9)
    composer.addPass(bloom)
    composer.addPass(new OutputPass())

    const e: Engine = {
      renderer,
      composer,
      bloom,
      scene,
      camera,
      controls,
      rec: null,
      built: null,
      tl: null,
      p: 0,
      playing: true,
      directed: true,
      rateSmooth: 1,
    }
    eng.current = e
    // dev only: lets the console seek (__recon.p = …, __recon.playing = false)
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __recon?: Engine }).__recon = e
    // grabbing the view hands the camera to the viewer until the next restart
    controls.addEventListener('start', () => (e.directed = false))

    const resize = () => {
      const w = mount.clientWidth
      const h = mount.clientHeight
      renderer.setSize(w, h)
      composer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      if (e.rec && e.built) e.built.grid = layoutGrid(e.rec.N, e.rec.atlas.aspect, camera.aspect)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(mount)

    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (e.rec && e.built && e.tl) {
        if (e.playing) e.p += dt
        const holdEnd = e.tl.pEnd + 6
        if (e.p > holdEnd) restartEngine(e)
        step(e, dt, now / 1000)
      }
      if (e.directed) camera.updateMatrixWorld()
      else controls.update()
      composer.render()
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      controls.dispose()
      dispose(scene)
      e.built?.texture.dispose()
      composer.dispose()
      renderer.dispose()
      mount.removeChild(renderer.domElement)
      eng.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- load a recording ----
  useEffect(() => {
    let cancelled = false
    setRec(null)
    setError(false)
    loadRecon(sceneId)
      .then((r) => !cancelled && setRec(r))
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [sceneId])

  // ---- build its scene objects ----
  useEffect(() => {
    const e = eng.current
    if (!e) return
    if (e.built) {
      e.scene.remove(e.built.group)
      dispose(e.built.group)
      e.built.texture.dispose()
      e.built = null
    }
    e.rec = rec
    if (!rec) return
    e.built = build(rec, e.camera.aspect)
    e.scene.add(e.built.group)
    e.tl = buildTimeline(rec, mode)
    restartEngine(e)
    e.playing = true
    setPlaying(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec])

  // ---- retime, keeping the current moment ----
  useEffect(() => {
    const e = eng.current
    if (!e || !e.rec || !e.tl) return
    const r = e.p < PRE ? null : realAt(e.tl, e.p)
    const after = e.p - e.tl.pEnd
    e.tl = buildTimeline(e.rec, mode)
    e.p = r === null ? e.p : after > 0 ? e.tl.pEnd + after : presAt(e.tl, r)
  }, [mode])

  useEffect(() => {
    if (eng.current) eng.current.playing = playing
  }, [playing])

  // ---- the per-frame update ----
  function step(e: Engine, dt: number, now: number) {
    const rec = e.rec!
    const B = e.built!
    const tl = e.tl!
    const p = e.p
    const tc = p < PRE ? 0 : realAt(tl, p)
    const N = rec.N
    const cam = e.camera

    // director: start wide behind the cameras, settle in while the cameras land, drift while refining
    if (e.directed) {
      const d0 = (rec.radius / Math.tan((25 * Math.PI) / 180)) * 0.92
      const pV = tl.stageEnd[0]
      const pR = tl.stageEnd[2]
      const dist = d0 * (1.28 - 0.22 * smooth((p - pV) / (tl.stageEnd[1] - pV)) - 0.1 * smooth((p - pR) / (tl.pEnd - pR)) + 0.12 * smooth((p - tl.pEnd) / 5))
      const az = rec.az0 - 0.5 + (1.0 * p) / (tl.pEnd + 6)
      // a long walk along a facade reads better from higher up
      const el = (rec.N > 300 ? 0.85 : 0.5) - 0.16 * smooth((p - pV) / (tl.stageEnd[1] - pV)) + 0.04 * Math.sin(p * 0.35)
      cam.position.set(
        rec.center.x + dist * Math.cos(el) * Math.sin(az),
        rec.center.y + dist * Math.sin(el),
        rec.center.z + dist * Math.cos(el) * Math.cos(az),
      )
      cam.lookAt(rec.center)
      e.controls.target.copy(rec.center)
    }
    cam.updateMatrixWorld()

    // stage progress, in real seconds
    const uFeat = clamp01(tc / rec.tFeat)
    const uV = p < PRE ? 0 : clamp01((tc - rec.tFeat) / (rec.tVggt - rec.tFeat))
    const uM = clamp01((tc - rec.tVggt) / (rec.tMatch - rec.tVggt))

    // camera snapshot pair
    const snaps = rec.snaps
    let k = snaps.findIndex((s) => s.t > tc)
    if (k < 0) k = snaps.length
    const from = snaps[Math.max(0, k - 1)]
    const to = k === 0 || k === snaps.length ? from : snaps[k]
    const a = k === 0 || k === snaps.length ? 1 : smooth((tc - from.t) / Math.max(to.t - from.t, 1e-6))

    // ---- cameras: tile in the mosaic → flight → VGGT-μ pose → refined pose ----
    const G = B.grid
    const qFlip = _q3.setFromAxisAngle(_x, Math.PI)
    const qGrid = _q4.copy(cam.quaternion).multiply(qFlip)
    const appearSpan = 0.6
    const blue = _c1.set(STAGES[0].color)
    let visible = 0
    for (let i = 0; i < N; i++) {
      const app = clamp01((uFeat - (appearSpan * i) / N) / 0.1)
      if (app <= 0 && uV <= 0) break
      visible = i + 1
      const scan = (uFeat - (appearSpan * i) / N - 0.06) / 0.3
      const f = smooth((uV - (0.5 * i) / N) / 0.5)
      const land = smooth((f - 0.75) / 0.25)

      // refined pose
      _c.set(
        from.centers[3 * i] + a * (to.centers[3 * i] - from.centers[3 * i]),
        from.centers[3 * i + 1] + a * (to.centers[3 * i + 1] - from.centers[3 * i + 1]),
        from.centers[3 * i + 2] + a * (to.centers[3 * i + 2] - from.centers[3 * i + 2]),
      )
      _qa.fromArray(from.quats, 4 * i)
      _qb.fromArray(to.quats, 4 * i)
      _q.slerpQuaternions(_qa, _qb, a)

      const hw = rec.half[2 * i]
      const hh = rec.half[2 * i + 1]
      let s = 1
      if (f < 1) {
        // the tile's pose: a camera behind the screen whose image plane fills the tile
        const col = i % G.cols
        const row = Math.floor(i / G.cols)
        const sg = G.tileH / 2 / hh
        _v.set(G.x0 + col * G.step * rec.atlas.aspect, G.y0 - row * G.step, -1).applyMatrix4(cam.matrixWorld)
        _v2.set(0, 0, rec.depth * sg).applyQuaternion(qGrid)
        _v.sub(_v2)
        // arc up and out of the screen on the way
        _v2.set(0, 1, 0).multiplyScalar(Math.sin(Math.PI * f) * rec.radius * 0.35)
        _c.lerpVectors(_v, _c, f).add(_v2)
        _q.slerpQuaternions(qGrid, _q, f)
        s = sg + (1 - sg) * f
      }
      const pop = f > 0 ? 1 : easeOutBack(app)

      // corners and apex
      _v.set(0, 0, rec.depth * s).applyQuaternion(_q).add(_c) // image-plane centre
      for (let j = 0; j < 4; j++) {
        const sx = j === 0 || j === 3 ? -1 : 1
        const sy = j < 2 ? -1 : 1
        _k[j].set(sx * hw * s * pop, sy * hh * s * pop, 0).applyQuaternion(_q).add(_v)
        B.quadPos.set([_k[j].x, _k[j].y, _k[j].z], 12 * i + 3 * j)
        B.quadState.set([f > 0 ? 1 : clamp01(app * 1.5), uV > 0 ? 2 : scan, (1 - f) * (scan > 0 && scan < 1.2 ? 1 : 0.35)], 12 * i + 3 * j)
      }

      // colour: the scan blue in the mosaic, the pose error once landed
      const err = from.errors[i] + a * (to.errors[i] - from.errors[i])
      errColor(err, _c2)
      _c2.lerp(blue, 1 - land)
      if (f <= 0) _c2.multiplyScalar(scan > 0 && scan < 1.2 ? 1 : 0.35)
      const base = 48 * i
      for (let j = 0; j < 4; j++) {
        const A = _k[j]
        const Bv = _k[(j + 1) % 4]
        B.frustaPos.set([A.x, A.y, A.z, Bv.x, Bv.y, Bv.z], base + 6 * j)
        // apex segments grow back from the image plane to the optical centre as the camera lands
        const t = Math.max(0.002, land)
        B.frustaPos.set([A.x, A.y, A.z, A.x + t * (_c.x - A.x), A.y + t * (_c.y - A.y), A.z + t * (_c.z - A.z)], base + 24 + 6 * j)
      }
      for (let j = 0; j < 16; j++) B.frustaCol.set([_c2.r, _c2.g, _c2.b], base + 3 * j)
      B.centers[3 * i] = _c.x
      B.centers[3 * i + 1] = _c.y
      B.centers[3 * i + 2] = _c.z
    }
    B.frustaBuf.needsUpdate = true
    B.frustaColBuf.needsUpdate = true
    B.frusta.geometry.instanceCount = visible * 8
    B.quads.geometry.setDrawRange(0, visible * 6)
    B.quads.geometry.attributes.position.needsUpdate = true
    B.quads.geometry.attributes.state.needsUpdate = true
    const fmat = B.frusta.material as LineMaterial
    fmat.opacity = 1
    fmat.resolution.set(e.renderer.domElement.width, e.renderer.domElement.height)

    // ---- match graph: edges appear during matching, fade in the first round ----
    const E = rec.edges.length / 3
    if (tc > rec.tVggt && uV >= 1) {
      for (let m = 0; m < E; m++) {
        const i = 3 * rec.edges[3 * m]
        const j = 3 * rec.edges[3 * m + 1]
        B.edgePos[6 * m] = B.centers[i]
        B.edgePos[6 * m + 1] = B.centers[i + 1]
        B.edgePos[6 * m + 2] = B.centers[i + 2]
        B.edgePos[6 * m + 3] = B.centers[j]
        B.edgePos[6 * m + 4] = B.centers[j + 1]
        B.edgePos[6 * m + 5] = B.centers[j + 2]
      }
      B.edges.geometry.attributes.position.needsUpdate = true
      const firstBa = rec.pts.find((s) => s.kind === 'ba')!
      const fade = 1 - smooth((tc - rec.tMatch) / Math.max(firstBa.t - rec.tMatch, 0.05))
      B.edgeMat.uniforms.uReveal.value = uM * 1.001
      B.edgeMat.uniforms.uOpacity.value = (N > 300 ? 0.14 : 0.32) * fade
      B.edgeMat.uniforms.uTime.value = now
      B.edges.visible = fade > 0
    } else B.edges.visible = false

    // ---- points ----
    const [A, Bc] = B.clouds
    const scale = (e.renderer.domElement.height / 2) * cam.projectionMatrix.elements[5]
    const size = (N > 300 ? 0.02 : 0.034) * (rec.radius / 5)
    for (const c of B.clouds) {
      c.mat.uniforms.uScale.value = scale
      c.mat.uniforms.uSize.value = size
      c.mat.uniforms.uMax.value = 5 * e.renderer.getPixelRatio()
    }
    const P = rec.pts
    let pk = P.findIndex((s) => s.t > tc)
    if (pk < 0) pk = P.length
    const cur = pk > 0 ? P[pk - 1] : null
    const nxt = pk < P.length ? P[pk] : null
    A.mat.uniforms.uOpacity.value = 0
    Bc.mat.uniforms.uOpacity.value = 0
    if (cur && nxt && nxt.kind === 'ba' && nxt.prev) {
      const u = smooth((tc - cur.t) / Math.max(nxt.t - cur.t, 1e-6))
      setCloud(A, nxt, cur, u)
      A.mat.uniforms.uOpacity.value = 1
      if (cur.kind === 'triangulate') {
        // a fresh triangulation sparkles in; the previous round's cloud gives way
        const r = clamp01((tc - cur.t) / Math.max(nxt.t - cur.t, 1e-6) / 0.6)
        A.mat.uniforms.uReveal.value = r * 1.15
        const before = P[pk - 2]
        if (before) {
          setCloud(Bc, before, null, 1)
          Bc.mat.uniforms.uReveal.value = 1.2
          Bc.mat.uniforms.uOpacity.value = 1 - smooth(r)
        }
      } else A.mat.uniforms.uReveal.value = 1.2
    } else if (cur) {
      setCloud(A, cur, null, 1)
      A.mat.uniforms.uOpacity.value = 1
      A.mat.uniforms.uReveal.value = cur.kind === 'triangulate' ? 0 : 1.2
      if (cur.kind === 'triangulate' && P[pk - 2]) {
        setCloud(Bc, P[pk - 2], null, 1)
        Bc.mat.uniforms.uReveal.value = 1.2
        Bc.mat.uniforms.uOpacity.value = 1
      }
    }

    if (B.ghosts) (B.ghosts.material as THREE.LineBasicMaterial).opacity = 0.35 * smooth((tc - rec.tMatch) / 0.05) * (1 - smooth((p - tl.pEnd) / 1.5))

    // bloom eases off once the cloud is dense, so colours stay true
    e.bloom.strength = 0.5 - 0.25 * smooth((tc - rec.tMatch) / Math.max(rec.tEnd - rec.tMatch, 0.1))

    // ---- overlay ----
    const H = hud.current
    const seg = segAt(tl, p)
    const stage = p < PRE ? 0 : Math.max(0, seg.stage)
    const done = p >= tl.pEnd
    if (H.time) H.time.textContent = tc.toFixed(2)
    if (H.dot) H.dot.style.background = done ? STAGES[3].color : STAGES[stage].color
    if (H.dot) H.dot.style.boxShadow = `0 0 14px ${done ? STAGES[3].color : STAGES[stage].color}`
    if (H.head) H.head.style.left = `${(100 * tc) / rec.tEnd}%`
    if (H.fill) H.fill.style.width = `${(100 * tc) / rec.tEnd}%`
    const rate = seg.p1 > seg.p0 && seg.stage >= 0 ? (seg.r1 - seg.r0) / (seg.p1 - seg.p0) : 0
    if (rate > 0) e.rateSmooth = Math.exp(Math.log(e.rateSmooth) + (Math.log(rate) - Math.log(e.rateSmooth)) * Math.min(1, dt * 6))
    if (H.rate) {
      const r = e.rateSmooth
      const txt =
        done || p < PRE
          ? ''
          : mode === 'real'
            ? 'real time'
            : r < 0.9
              ? `slow motion ${r < 0.1 ? r.toFixed(2) : r.toFixed(1)}×`
              : r > 1.1
                ? `fast forward ${r.toFixed(r < 10 ? 1 : 0)}×`
                : 'real time'
      H.rate.textContent = txt
      H.rate.style.opacity = txt ? '1' : '0'
    }

    let stageText = p < PRE ? 'Ready' : STAGES[stage].name
    let s1 = ''
    let s2 = ''
    if (p < PRE) s1 = `${N.toLocaleString('en-US')} images`
    else if (stage === 0) {
      s1 = `${Math.min(N, Math.ceil(N * clamp01(uFeat / 0.66))).toLocaleString('en-US')} / ${N.toLocaleString('en-US')} images`
      s2 = '4,096 keypoints each'
    } else if (stage === 1) {
      s1 = `${N.toLocaleString('en-US')} cameras`
      s2 = 'in a single forward pass'
    } else if (stage === 2) {
      s1 = `${fmt(rec.pairs * uM)} image pairs`
      s2 = `${fmt(rec.matches * uM)} verified matches`
    } else {
      const sn = cur ?? P[0]
      const phase = cur && cur.kind === 'triangulate' ? 'triangulation' : 'bundle adjustment'
      stageText = done ? 'Done' : `Round ${sn.round}/${rec.rounds} · ${phase}`
      s1 = `${fmt(sn.numPoints)} points`
      s2 = `${fmt(sn.numObs)} observations`
    }
    if (H.stage && H.stage.textContent !== stageText) H.stage.textContent = stageText
    if (H.stat1 && H.stat1.textContent !== s1) H.stat1.textContent = s1
    if (H.stat2 && H.stat2.textContent !== s2) H.stat2.textContent = s2

    const showAcc = tc >= rec.tVggt && uV >= 1
    if (H.acc) H.acc.style.opacity = showAcc ? '1' : '0'
    if (showAcc) {
      const auc = from.auc.map((x, j) => x + a * (to.auc[j] - x))
      if (H.auc1) H.auc1.textContent = auc[0].toFixed(1)
      if (H.auc3) H.auc3.textContent = auc[1].toFixed(1)
    }
    const fin = smooth((p - tl.pEnd - 0.4) / 0.6)
    if (H.final) {
      H.final.style.opacity = String(fin)
      H.final.style.transform = `translateY(${(1 - fin) * 12}px) scale(${0.96 + 0.04 * fin})`
    }
  }

  const scene = RECON_SCENES.find((s) => s.id === sceneId)!
  const kings = sceneId === 'kings'
  const finalAuc = rec ? rec.snaps[rec.snaps.length - 1].auc[0] : 0
  const startAuc = rec ? rec.snaps[0].auc[0] : 0
  const stageSegs = useMemo(
    () =>
      rec
        ? [
            [0, rec.tFeat],
            [rec.tFeat, rec.tVggt],
            [rec.tVggt, rec.tMatch],
            [rec.tMatch, rec.tEnd],
          ].map(([r0, r1], i) => ({ ...STAGES[i], left: (100 * r0) / rec.tEnd, w: (100 * (r1 - r0)) / rec.tEnd, dur: r1 - r0 }))
        : [],
    [rec],
  )

  return (
    <div className="overflow-hidden rounded-2xl border border-border">
      <div
        ref={boxRef}
        className="relative aspect-[4/3] w-full overflow-hidden bg-[#05070b] text-white sm:aspect-[16/9] [&:fullscreen]:aspect-auto"
        style={{ containerType: 'size' }}
        onPointerDown={() => setInteracted(true)}
      >
        <div ref={mountRef} className="absolute inset-0" />
        {/* vignette, and scrims that keep the overlay legible over the cloud */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: [
              'linear-gradient(to bottom, rgba(0,0,0,0.6), transparent 34%)',
              'linear-gradient(to top, rgba(0,0,0,0.75), transparent 24%)',
              'radial-gradient(ellipse 75% 70% at 50% 48%, transparent 55%, rgba(0,0,0,0.6) 100%)',
            ].join(','),
          }}
        />

        {!rec && !error && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-xs text-white/50">
            loading {scene.label}…
          </p>
        )}
        {error && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/60">Could not load this recording.</p>}

        {rec && (
          <div className={'pointer-events-none absolute inset-0'}>
            {/* title + clock */}
            <div ref={(el) => void (hud.current.title = el)} className="absolute" style={{ left: '3.2cqw', top: '4.5cqh' }}>
              <p className="font-mono uppercase tracking-[0.22em] text-rose-400" style={{ fontSize: 'max(9px, 1.45cqh)' }}>
                VGGT-μ <span className="text-white/35">+</span> GPU Keystone
              </p>
              <p className="mt-[0.6cqh] font-semibold tracking-tight" style={{ fontSize: 'max(13px, 2.9cqh)' }}>
                {TITLES[sceneId]}
              </p>
              <p className="text-white/55" style={{ fontSize: 'max(10px, 1.75cqh)' }}>
                {rec.N.toLocaleString('en-US')} images · one NVIDIA GH200 · end to end
              </p>

              <p className="mt-[2.6cqh] flex items-baseline font-mono font-bold leading-none tracking-tighter tabular-nums" style={{ fontSize: 'max(30px, 10cqh)' }}>
                <span ref={(el) => void (hud.current.time = el)}>0.00</span>
                <span className="ml-[0.4cqw] text-white/40" style={{ fontSize: '0.42em' }}>
                  s
                </span>
              </p>
              <p className="mt-[1.4cqh] flex items-center gap-[0.8cqw] font-semibold" style={{ fontSize: 'max(11px, 2.05cqh)' }}>
                <span ref={(el) => void (hud.current.dot = el)} className="inline-block h-[1.1cqh] min-h-[7px] w-[1.1cqh] min-w-[7px] rounded-full" />
                <span ref={(el) => void (hud.current.stage = el)}>Ready</span>
              </p>
              <span
                ref={(el) => void (hud.current.rate = el)}
                className="mt-[1cqh] inline-block rounded-full border border-white/15 bg-white/5 px-[0.9cqw] py-[0.2cqh] font-mono text-white/60 transition-opacity"
                style={{ fontSize: 'max(9px, 1.4cqh)' }}
              />
              <div className="mt-[1cqh] font-mono tabular-nums leading-relaxed text-white/60" style={{ fontSize: 'max(10px, 1.7cqh)' }}>
                <p ref={(el) => void (hud.current.stat1 = el)} className="text-white/85" />
                <p ref={(el) => void (hud.current.stat2 = el)} />
              </div>
            </div>

            {/* accuracy */}
            {!kings && (
              <div
                ref={(el) => void (hud.current.acc = el)}
                className="absolute text-right transition-opacity duration-700"
                style={{ right: '3.2cqw', top: '4.5cqh', opacity: 0 }}
              >
                <p className="uppercase tracking-[0.14em] text-white/50" style={{ fontSize: 'max(9px, 1.35cqh)' }}>
                  Pose accuracy vs. ground truth
                </p>
                <div className="mt-[0.8cqh] flex justify-end gap-[2.6cqw]">
                  <div>
                    <span ref={(el) => void (hud.current.auc1 = el)} className="font-mono font-bold tabular-nums tracking-tight" style={{ fontSize: 'max(20px, 6cqh)' }}>
                      –
                    </span>
                    <p className="text-white/50" style={{ fontSize: 'max(9px, 1.5cqh)' }}>
                      AUC@1°
                    </p>
                  </div>
                  <div className="text-white/70">
                    <span ref={(el) => void (hud.current.auc3 = el)} className="font-mono font-bold tabular-nums tracking-tight" style={{ fontSize: 'max(20px, 6cqh)' }}>
                      –
                    </span>
                    <p className="text-white/50" style={{ fontSize: 'max(9px, 1.5cqh)' }}>
                      AUC@3°
                    </p>
                  </div>
                </div>
                <div className="mt-[1.4cqh] flex items-center justify-end gap-[0.6cqw] text-white/50" style={{ fontSize: 'max(9px, 1.35cqh)' }}>
                  camera error <span>≤1°</span>
                  <span className="inline-block h-[0.8cqh] min-h-[5px] w-[9cqw] rounded-full" style={{ background: 'linear-gradient(90deg,#34d399,#fbbf24 48%,#f43f5e)' }} />
                  <span>≥10°</span>
                </div>
              </div>
            )}
            {kings && (
              <div className="absolute text-right text-white/50" style={{ right: '3.2cqw', top: '4.5cqh', fontSize: 'max(9px, 1.45cqh)' }}>
                <p className="uppercase tracking-[0.14em]">1,220 video frames · 1920 × 1080</p>
              </div>
            )}

            {/* timeline, in real-time proportions */}
            <div className="absolute" style={{ left: '3.2cqw', right: '3.2cqw', bottom: '4.5cqh' }}>
              <div className="relative flex h-[0.75cqh] min-h-[4px] overflow-hidden rounded-full bg-white/10">
                {stageSegs.map((s) => (
                  <div key={s.name} style={{ width: `${s.w}%`, background: s.color, opacity: 0.22 }} />
                ))}
                {/* the lit part: stage colours clipped to the clock */}
                <div ref={(el) => void (hud.current.fill = el)} className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: 0 }}>
                  <div className="flex h-full" style={{ width: '93.6cqw' }}>
                    {stageSegs.map((s) => (
                      <div key={s.name} style={{ width: `${s.w}%`, background: s.color }} />
                    ))}
                  </div>
                </div>
              </div>
              <div className="relative">
                <div
                  ref={(el) => void (hud.current.head = el)}
                  className="absolute -top-[1.5cqh] h-[2.2cqh] min-h-[10px] w-[2px] -translate-x-1/2 rounded bg-white shadow-[0_0_10px_white]"
                />
              </div>
              {/* stage labels at their real-time positions; a stage too short for its label gets it above the bar */}
              <div className="relative mt-[1cqh] h-[2cqh] min-h-[12px] whitespace-nowrap text-white/50" style={{ fontSize: 'max(9px, 1.35cqh)' }}>
                {stageSegs.map((s) => (
                  <span
                    key={s.name}
                    className="absolute"
                    style={{ left: `${s.left}%`, top: s.w < 12 ? 'calc(-3.2cqh - 12px)' : 0 }}
                  >
                    <span style={{ color: s.color }}>●</span> {s.short} <span className="font-mono text-white/35">{s.dur.toFixed(1)} s</span>
                  </span>
                ))}
              </div>
            </div>

            {/* final card */}
            <div ref={(el) => void (hud.current.final = el)} className="absolute inset-x-0 bottom-[13cqh] flex justify-center" style={{ opacity: 0 }}>
              <div className="rounded-[2cqh] border border-white/10 bg-black/55 px-[3.5cqw] py-[2.4cqh] text-center backdrop-blur-md">
                <p className="font-mono font-bold leading-none tracking-tighter" style={{ fontSize: 'max(28px, 9cqh)' }}>
                  {rec.tEnd.toFixed(1)}
                  <span className="text-white/40" style={{ fontSize: '0.45em' }}>
                    {' '}
                    s
                  </span>
                </p>
                <p className="mt-[1.4cqh] font-medium" style={{ fontSize: 'max(11px, 2.2cqh)' }}>
                  {rec.N.toLocaleString('en-US')} images <span className="text-white/40">→</span> {rec.finalPoints.toLocaleString('en-US')} points
                  {!kings && (
                    <>
                      <span className="text-white/30"> · </span>
                      AUC@1° <span className="text-rose-400">{Math.round(startAuc)}</span> <span className="text-white/40">→</span>{' '}
                      <span className="text-emerald-400">{Math.round(finalAuc)}</span>
                    </>
                  )}
                </p>
                <p className="mt-[0.8cqh] text-white/50" style={{ fontSize: 'max(10px, 1.6cqh)' }}>
                  end to end on one GH200 · LoMa → VGGT-μ → GPU Keystone refinement
                </p>
              </div>
            </div>
          </div>
        )}

        {rec && !interacted && (
          <p className="pointer-events-none absolute bottom-[11cqh] right-[3.2cqw] text-[11px] text-white/40">drag to orbit · click, then scroll to zoom</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
        <div className="flex flex-wrap gap-1.5">
          {RECON_SCENES.map((s) => (
            <button
              key={s.id}
              onClick={() => setSceneId(s.id)}
              className={cn(
                'rounded-full border px-3 py-1 transition-colors',
                s.id === sceneId ? 'border-foreground/20 bg-foreground text-background' : 'border-border hover:text-foreground',
              )}
            >
              {s.label}
              <span className="ml-1.5 opacity-60">{s.sub}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 sm:ml-auto">
          <button
            onClick={() => setPlaying((p) => !p)}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-border hover:text-foreground"
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <PauseIcon className="h-3.5 w-3.5" /> : <PlayIcon className="ml-0.5 h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => {
              if (eng.current) restartEngine(eng.current)
              setPlaying(true)
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-border hover:text-foreground"
            aria-label="Restart"
          >
            <RotateCcwIcon className="h-3.5 w-3.5" />
          </button>
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'cinematic', label: 'Cinematic' },
              { value: 'real', label: 'Real time' },
            ]}
          />
          <button
            onClick={() => boxRef.current?.requestFullscreen()}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-border hover:text-foreground"
            aria-label="Full screen"
          >
            <ExpandIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}

function restartEngine(e: Engine) {
  e.p = 0
  e.directed = true
  e.rateSmooth = 1
  for (const c of e.built?.clouds ?? []) c.colorsOf = null
}

// scratch objects for the frame loop
const _x = new THREE.Vector3(1, 0, 0)
const _v = new THREE.Vector3()
const _v2 = new THREE.Vector3()
const _c = new THREE.Vector3()
const _k = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
const _q = new THREE.Quaternion()
const _qa = new THREE.Quaternion()
const _qb = new THREE.Quaternion()
const _q3 = new THREE.Quaternion()
const _q4 = new THREE.Quaternion()
const _c1 = new THREE.Color()
const _c2 = new THREE.Color()
