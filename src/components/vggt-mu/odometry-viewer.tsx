'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { PauseIcon, PlayIcon, RotateCcwIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MU } from './palette'
import { Segmented } from './charts'

/*
 * Live odometry: every method runs once on the sequence, and its trajectory is replayed at
 * the speed it ran (RTX 4090), from the poses it exposed while running. Exported by
 * VGGT-Mu's experiments/export_odometry_viewer.py to public/projects/vggt-mu/data/<scene>/:
 * odometry.json, tracks.bin (float32) and thumbs.jpg. Poses are camera-to-world, OpenCV
 * axes, Sim(3)-aligned to the ground truth; rows are [frame, x, y, z, qx, qy, qz, qw] and
 * events [time_ms, first row, row count], each event setting (or, with NaN, clearing) the
 * poses of its frames.
 */

const DATA = '/projects/vggt-mu/data/'

/** The scene's SfM points, for context: shared with the Cambridge scenes, same frame as the ground truth. */
const POINTS: Record<string, string> = {
  odometry_GreatCourt: 'cambridge_GreatCourt/points.bin',
  odometry_StMarysChurch: 'cambridge_StMarysChurch/points.bin',
  odometry_KingsCollege: 'cambridge_KingsCollege/points.bin',
}
type Speed = '1' | '2' | '4'

const COLORS: Record<string, string> = {
  'vggt-mu': MU,
  'orb-slam3': '#c08a3e',
  'droid-slam': '#5b7bd0',
  'vggt-slam-2': '#3f9a8f',
}
const colorOf = (id: string) => COLORS[id] ?? COLORS[id.split('@')[0]] ?? '#888888'
const GT = '#9a9a9a'

type Block = { offset: number; count: number }
type Method = {
  id: string
  name: string
  finish_ms: number
  fps: number
  poses: number
  median_t_m: number | null
  median_r_deg: number | null
  rows: Block
  events: Block
}
type Meta = {
  dataset: string
  sequence: string
  frames: number
  duration_s: number
  bin: string
  gt: Block
  methods: Method[]
  atlas: { file: string; cols: number; tile: [number, number]; count: number; stride: number }
}

/** One method's replay state: the poses it exposes at the current time. */
type Track = {
  m: Method
  color: THREE.Color
  rows: Float32Array
  events: Float32Array
  pos: Float32Array
  quat: Float32Array
  next: number
  latest: number
  line: Line2
  head: THREE.Group
  group: THREE.Group
}

type Loaded = { meta: Meta; tracks: Track[]; gt: THREE.Group; end: number; atlas: HTMLImageElement; drawn: number }

function resetTrack(tr: Track) {
  tr.pos.fill(NaN)
  tr.quat.fill(NaN)
  tr.next = 0
  tr.latest = -1
}

/** Apply the events up to ``t`` ms; true if anything changed. */
function advance(tr: Track, t: number) {
  const ev = tr.events
  const start = tr.next
  while (tr.next < tr.m.events.count && ev[3 * tr.next] <= t) {
    const first = ev[3 * tr.next + 1]
    const count = ev[3 * tr.next + 2]
    for (let r = first; r < first + count; r++) {
      const o = 8 * r
      const f = tr.rows[o]
      for (let k = 0; k < 3; k++) tr.pos[3 * f + k] = tr.rows[o + 1 + k]
      for (let k = 0; k < 4; k++) tr.quat[4 * f + k] = tr.rows[o + 4 + k]
    }
    tr.next++
  }
  if (tr.next === start) return false
  tr.latest = -1
  for (let f = tr.pos.length / 3 - 1; f >= 0; f--) {
    if (!Number.isNaN(tr.pos[3 * f])) {
      tr.latest = f
      break
    }
  }
  return true
}

/** A polyline through the frames that have a pose, in frame order. */
function polyline(pos: Float32Array) {
  const pts: number[] = []
  for (let f = 0; f < pos.length / 3; f++) {
    if (!Number.isNaN(pos[3 * f])) pts.push(pos[3 * f], pos[3 * f + 1], pos[3 * f + 2])
  }
  return pts
}

function setLine(line: Line2, pts: number[]) {
  line.geometry.dispose()
  const g = new LineGeometry()
  // Line2 needs at least one segment; an empty trajectory is hidden instead
  if (pts.length >= 6) g.setPositions(pts)
  line.geometry = g
  line.visible = pts.length >= 6
}

function makeLine(color: THREE.Color | string, width: number, opacity = 1) {
  const material = new LineMaterial({ color: new THREE.Color(color).getHex(), linewidth: width, transparent: opacity < 1, opacity, depthWrite: opacity === 1 })
  const line = new Line2(new LineGeometry(), material)
  line.visible = false
  return line
}

/** The current camera: a frustum and a dot, posed in place by ``placeHead``. */
function makeHead(color: THREE.Color, size: number) {
  const s = size
  const w = s * 0.75
  const h = s * 0.5
  const c = [0, 0, 0]
  const k = [
    [-w, -h, s],
    [w, -h, s],
    [w, h, s],
    [-w, h, s],
  ]
  const pos: number[] = []
  for (let i = 0; i < 4; i++) pos.push(...c, ...k[i], ...k[i], ...k[(i + 1) % 4])
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  const group = new THREE.Group()
  group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color })))
  group.add(new THREE.Mesh(new THREE.SphereGeometry(size * 0.22, 16, 12), new THREE.MeshBasicMaterial({ color })))
  group.visible = false
  return group
}

function placeHead(tr: Track) {
  const f = tr.latest
  tr.head.visible = f >= 0
  if (f < 0) return
  tr.head.position.set(tr.pos[3 * f], tr.pos[3 * f + 1], tr.pos[3 * f + 2])
  tr.head.quaternion.set(tr.quat[4 * f], tr.quat[4 * f + 1], tr.quat[4 * f + 2], tr.quat[4 * f + 3])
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

/** points.bin: count x 3 float32 xyz, then count x 3 uint8 rgb; only points near the path. */
async function pointCloud(url: string, maxDist: number, center: THREE.Vector3) {
  const buf = await (await fetch(url)).arrayBuffer()
  const n = buf.byteLength / 15
  const xyz = new Float32Array(buf, 0, 3 * n)
  const rgb = new Uint8Array(buf, 12 * n, 3 * n)
  const pos: number[] = []
  const col: number[] = []
  const p = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    p.set(xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2])
    if (p.distanceTo(center) > maxDist) continue
    pos.push(p.x, p.y, p.z)
    col.push(rgb[3 * i] / 255, rgb[3 * i + 1] / 255, rgb[3 * i + 2] / 255)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return new THREE.Points(g, new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.5 }))
}

function seconds(ms: number) {
  const s = Math.max(0, ms) / 1000
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')} min`
}

type Three = {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  root: THREE.Group
}

/** The canvas and controls of one odometry scene, shown inside the Explore viewer. */
export function OdometryScene({ sceneId }: { sceneId: string }) {
  const mountRef = useRef<HTMLDivElement>(null)
  const three = useRef<Three | null>(null)
  const loaded = useRef<Loaded | null>(null)
  const insetRef = useRef<HTMLCanvasElement>(null)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [error, setError] = useState(false)
  const [interacted, setInteracted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<Speed>('1')
  const [time, setTime] = useState(0)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [showGt, setShowGt] = useState(true)
  // per-method readouts, refreshed with the clock
  const [latest, setLatest] = useState<Record<string, number>>({})

  const timeRef = useRef(0)
  const playingRef = useRef(false)
  const speedRef = useRef(1)
  playingRef.current = playing
  speedRef.current = Number(speed)

  // ---- renderer, once ----
  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    mount.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 1e5)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    // wheel-zoom waits for a click, so scrolling the page past the viewer is never captured
    controls.enableZoom = false
    controls.autoRotate = true
    controls.autoRotateSpeed = 0.3
    const root = new THREE.Group()
    scene.add(root)
    three.current = { renderer, scene, camera, controls, root }

    const resize = () => {
      const w = mount.clientWidth
      const h = mount.clientHeight
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      root.traverse((o) => {
        const mat = (o as Line2).material
        if (mat instanceof LineMaterial) mat.resolution.set(w, h)
      })
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(mount)

    let raf = 0
    let last = performance.now()
    let shownAt = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const d = loaded.current
      if (d) {
        if (playingRef.current) {
          timeRef.current = Math.min(d.end, timeRef.current + (now - last) * speedRef.current)
          if (timeRef.current >= d.end) setPlaying(false)
        }
        // the slider and the restart button move the clock outside this loop, so compare
        // with the time last drawn: going back replays the events from the start
        const t = timeRef.current
        const rewound = t < d.drawn
        d.drawn = t
        for (const tr of d.tracks) {
          if (rewound) resetTrack(tr)
          if (advance(tr, t) || rewound) {
            setLine(tr.line, polyline(tr.pos))
            tr.line.material.resolution.set(mount.clientWidth, mount.clientHeight)
            placeHead(tr)
          }
        }
        // React readouts at ~15 Hz; the scene itself updates every frame
        if (now - shownAt > 66) {
          shownAt = now
          setTime(t)
          setLatest(Object.fromEntries(d.tracks.map((tr) => [tr.m.id, tr.latest])))
        }
      }
      last = now
      controls.update()
      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      controls.dispose()
      dispose(scene)
      renderer.dispose()
      mount.removeChild(renderer.domElement)
      three.current = null
    }
  }, [])

  useEffect(() => {
    const t = three.current
    if (!t) return
    t.controls.enableZoom = interacted
    t.controls.autoRotate = !interacted
  }, [interacted])

  // ---- load a scene ----
  useEffect(() => {
    const t = three.current
    if (!t) return
    let cancelled = false
    setMeta(null)
    setError(false)
    setPlaying(false)
    loaded.current = null
    timeRef.current = 0
    setTime(0)
    for (const c of [...t.root.children]) {
      t.root.remove(c)
      dispose(c)
    }
    const dir = DATA + sceneId + '/'
    ;(async () => {
      const meta: Meta = await (await fetch(dir + 'odometry.json')).json()
      const buf = await (await fetch(dir + meta.bin)).arrayBuffer()
      const atlas = await new Promise<HTMLImageElement>((ok, bad) => {
        const im = new Image()
        im.onload = () => ok(im)
        im.onerror = bad
        im.src = dir + meta.atlas.file
      })
      if (cancelled) return
      const N = meta.frames
      const gt = new Float32Array(buf, meta.gt.offset, 8 * N)

      // orient: "up" is minus the mean camera y axis, then frame the ground-truth path
      const up = new THREE.Vector3()
      const centres: THREE.Vector3[] = []
      for (let f = 0; f < N; f++) {
        if (Number.isNaN(gt[8 * f + 1])) continue
        centres.push(new THREE.Vector3(gt[8 * f + 1], gt[8 * f + 2], gt[8 * f + 3]))
        up.add(new THREE.Vector3(0, -1, 0).applyQuaternion(new THREE.Quaternion(gt[8 * f + 4], gt[8 * f + 5], gt[8 * f + 6], gt[8 * f + 7])))
      }
      t.root.quaternion.setFromUnitVectors(up.normalize(), new THREE.Vector3(0, 1, 0))
      const box = new THREE.Box3()
      centres.forEach((c) => box.expandByPoint(c.clone().applyQuaternion(t.root.quaternion)))
      const mid = box.getCenter(new THREE.Vector3())
      const radius = box.getSize(new THREE.Vector3()).length() / 2 || 1
      t.controls.target.copy(mid)
      t.camera.position.copy(mid).add(new THREE.Vector3(0, 1.25 * radius, 1.05 * radius))
      t.camera.near = radius / 1000
      t.camera.far = radius * 100
      t.camera.updateProjectionMatrix()

      // ground truth: only between consecutive frames, so its gaps stay gaps
      const segs: number[] = []
      for (let f = 0; f + 1 < N; f++) {
        if (Number.isNaN(gt[8 * f + 1]) || Number.isNaN(gt[8 * (f + 1) + 1])) continue
        segs.push(gt[8 * f + 1], gt[8 * f + 2], gt[8 * f + 3], gt[8 * f + 9], gt[8 * f + 10], gt[8 * f + 11])
      }
      const gtLine = new LineSegments2(
        new LineSegmentsGeometry().setPositions(segs),
        new LineMaterial({ color: new THREE.Color(GT).getHex(), linewidth: 1.5, transparent: true, opacity: 0.8, depthWrite: false }),
      )
      const gtGroup = new THREE.Group()
      gtGroup.add(gtLine)
      t.root.add(gtGroup)
      if (POINTS[sceneId]) {
        const centre = new THREE.Box3().setFromPoints(centres).getCenter(new THREE.Vector3())
        const pts = await pointCloud(DATA + POINTS[sceneId], 1.6 * radius, centre)
        if (cancelled) return dispose(pts)
        t.root.add(pts)
      }

      const tracks: Track[] = meta.methods.map((m) => {
        const color = new THREE.Color(colorOf(m.id))
        const line = makeLine(color, m.id.startsWith('vggt-mu') ? 3 : 2)
        const head = makeHead(color, radius * 0.035)
        // ours is drawn last, on top
        line.renderOrder = m.id.startsWith('vggt-mu') ? 2 : 1
        const group = new THREE.Group()
        group.add(line, head)
        t.root.add(group)
        const tr: Track = {
          m,
          color,
          rows: new Float32Array(buf, m.rows.offset, 8 * m.rows.count),
          events: new Float32Array(buf, m.events.offset, 3 * m.events.count),
          pos: new Float32Array(3 * N),
          quat: new Float32Array(4 * N),
          next: 0,
          latest: -1,
          line,
          head,
          group,
        }
        resetTrack(tr)
        return tr
      })
      const mount = mountRef.current
      if (mount) t.root.traverse((o) => {
        const mat = (o as Line2).material
        if (mat instanceof LineMaterial) mat.resolution.set(mount.clientWidth, mount.clientHeight)
      })
      const end = Math.max(...meta.methods.map((m) => m.finish_ms)) + 500
      loaded.current = { meta, tracks, gt: gtGroup, end, atlas, drawn: 0 }
      setMeta(meta)
      setPlaying(true)
    })().catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [sceneId])

  // ---- visibility ----
  useEffect(() => {
    const d = loaded.current
    if (!d) return
    d.gt.visible = showGt
    for (const tr of d.tracks) tr.group.visible = !hidden.has(tr.m.id)
  }, [hidden, showGt, meta])

  // ---- the frame VGGT-μ is on, out of the thumbnail atlas ----
  const oursId = meta?.methods.find((m) => m.id.startsWith('vggt-mu'))?.id ?? ''
  const oursLatest = latest[oursId] ?? -1
  useEffect(() => {
    const cv = insetRef.current
    const d = loaded.current
    if (!cv || !d || oursLatest < 0) return
    const a = d.meta.atlas
    const i = Math.min(a.count - 1, Math.round(oursLatest / a.stride))
    const [w, h] = a.tile
    cv.width = w
    cv.height = h
    cv.getContext('2d')?.drawImage(d.atlas, (i % a.cols) * w, Math.floor(i / a.cols) * h, w, h, 0, 0, w, h)
  }, [oursLatest, meta])

  const end = loaded.current?.end ?? 1
  const N = meta?.frames ?? 0
  const status = (m: Method) => {
    const f = latest[m.id] ?? -1
    if (time >= m.finish_ms) {
      if (m.median_t_m === null) return <span className="text-muted-foreground">lost track, no trajectory</span>
      return (
        <>
          done in <span className="font-semibold text-foreground">{seconds(m.finish_ms)}</span> · {Math.round(m.fps)} fps ·{' '}
          {m.poses < N ? `${Math.round((100 * m.poses) / N)}% of frames · ` : ''}
          {m.median_t_m < 1 ? `${Math.round(100 * m.median_t_m)} cm` : `${m.median_t_m.toFixed(2)} m`}, {m.median_r_deg!.toFixed(1)}°
        </>
      )
    }
    return f >= 0 ? <>frame {(f + 1).toLocaleString('en-US')}</> : <span className="text-muted-foreground">starting…</span>
  }

  return (
    <>
      <div className="relative aspect-[4/3] w-full sm:aspect-[16/9]" onPointerDown={() => setInteracted(true)}>
        <div ref={mountRef} className="absolute inset-0" />
        {!meta && !error && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-xs text-muted-foreground">
            loading…
          </p>
        )}
        {error && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Could not load this scene.</p>}

        {meta && (
          <div className="pointer-events-none absolute left-3 top-3 max-w-[340px] rounded-lg border border-border bg-background/85 px-3 py-2 text-[11px] leading-relaxed backdrop-blur">
            <p>
              {N.toLocaleString('en-US')} frames, {seconds(1000 * meta.duration_s)} of video. Each method replayed at the speed
              it ran on one RTX 4090, from the poses it reported while running:
            </p>
            <ul className="my-1 space-y-0.5">
              {meta.methods
                .filter((m) => !hidden.has(m.id))
                .map((m) => (
                  <li key={m.id} className="flex items-baseline gap-1.5">
                    <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: colorOf(m.id) }} />
                    <span className={cn('shrink-0', m.id.startsWith('vggt-mu') && 'font-semibold text-rose-600 dark:text-rose-400')}>{m.name}</span>
                    <span className="text-muted-foreground">{status(m)}</span>
                  </li>
                ))}
            </ul>
            <p className="text-muted-foreground/70">Sim(3)-aligned to the ground truth (grey) · points: the dataset&apos;s SfM model, for context</p>
          </div>
        )}

        {meta && oursLatest >= 0 && (
          <div className="pointer-events-none absolute bottom-3 right-3 w-40 overflow-hidden rounded-lg border border-border bg-background/90 backdrop-blur sm:w-52">
            <canvas ref={insetRef} className="block w-full" />
            <p className="px-2.5 py-1 font-mono text-[10px] text-muted-foreground">VGGT-μ input · frame {(oursLatest + 1).toLocaleString('en-US')}</p>
          </div>
        )}
        {!interacted && meta && (
          <p className="pointer-events-none absolute bottom-3 left-3 text-[11px] text-muted-foreground">drag to orbit · click, then scroll to zoom</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-border px-4 py-3">
        <button
          onClick={() => {
            if (timeRef.current >= end) timeRef.current = 0
            setPlaying((p) => !p)
          }}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-foreground"
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? <PauseIcon className="h-3.5 w-3.5" /> : time >= end ? <RotateCcwIcon className="h-3.5 w-3.5" /> : <PlayIcon className="ml-0.5 h-3.5 w-3.5" />}
        </button>
        <input
          type="range"
          min={0}
          max={end}
          step={10}
          value={time}
          onChange={(e) => {
            setPlaying(false)
            timeRef.current = Number(e.target.value)
            setTime(timeRef.current)
          }}
          className="h-1 min-w-[120px] flex-1 cursor-pointer accent-rose-600"
          aria-label="Time"
        />
        <span className="w-[72px] shrink-0 whitespace-nowrap text-right font-mono text-[11px] tabular-nums text-muted-foreground">{seconds(time)}</span>
        <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 sm:w-auto">
          <Segmented
            value={speed}
            onChange={setSpeed}
            options={[
              { value: '1', label: '1×' },
              { value: '2', label: '2×' },
              { value: '4', label: '4×' },
            ]}
          />
          {meta?.methods.map((m) => (
            <label key={m.id} className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={!hidden.has(m.id)}
                onChange={(e) => {
                  const next = new Set(hidden)
                  if (e.target.checked) next.delete(m.id)
                  else next.add(m.id)
                  setHidden(next)
                }}
                style={{ accentColor: colorOf(m.id) }}
              />
              {m.name}
            </label>
          ))}
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={showGt} onChange={(e) => setShowGt(e.target.checked)} style={{ accentColor: GT }} />
            ground truth
          </label>
        </div>
      </div>
    </>
  )
}
