import { atlasUrl, type Land, type LibraryData } from "./library-data"

export type Mode = "map" | "kinds" | "colours"

export type Hover = {
  scene: number
  /** scenes under this picture, more than 1 for a group on the map */
  count: number
  /** middle and size of the picture in the canvas */
  x: number
  y: number
  size: number
  touch: boolean
}

type Events = {
  onHover: (h: Hover | null) => void
  onOpen: (scene: number) => void
  onHeight: (h: number) => void
  onHint: (kind: "wheel" | "touch") => void
  onError: () => void
}

type Label = { x: number; y: number; width: number; text: string; count: number }
type Group = { rep: number; all: number[] }

/* Equal Earth projection onto a plane 1000 wide */
const WIDE = 1000
function equalEarth(lon: number, lat: number): [number, number] {
  const h = Math.asin((Math.sqrt(3) / 2) * Math.sin((lat * Math.PI) / 180))
  const h2 = h * h
  const h6 = h2 * h2 * h2
  const x = (2 * Math.sqrt(3) * ((lon * Math.PI) / 180) * Math.cos(h)) / (3 * (9 * 0.003796 * h6 * h2 + 7 * 0.000893 * h6 - 3 * 0.081106 * h2 + 1.340264))
  const y = h * (0.003796 * h6 * h2 + 0.000893 * h6 - 0.081106 * h2 + 1.340264)
  return [WIDE / 2 + x * 184.72, 250 - y * 184.72]
}
const TOP = equalEarth(0, 84)[1]

const DEEPEST = 130
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2)

/** One picture per scene on a canvas. The three layouts only give the pictures other places to go to. */
export class LibraryEngine {
  private readonly ctx: CanvasRenderingContext2D
  private readonly n: number
  private mode: Mode = "map"
  private shown: number[]
  private visible: Uint8Array
  /** scenes in the order they are laid out, for stepping from one to the next */
  order: number[]

  private W = 0
  private H = 0
  private dpr = 1
  private thumb = 44

  // where a picture comes from, goes to and is now; on the map x and y are in map units, with an offset in pixels
  private readonly from: Float32Array
  private readonly to: Float32Array
  private readonly off: Float32Array
  private readonly now: Float32Array
  private readonly delay: Float32Array
  private fromMap = false
  private t0 = 0
  private span = 0
  private spread = 0
  private started = false

  private readonly world: Float32Array
  private readonly rings: { path: Path2D; box: [number, number, number, number] }[]
  private readonly globe = new Path2D()
  private view = { k: 1, x: 0, y: 0 }
  private least = 1
  /** lower end of the map: further south only when there are scenes */
  private readonly bottom: number
  private level: number | null = null
  private groups: Group[] = []
  private readonly count: Uint16Array
  private flight = 0
  private mapShade = 1

  private labels: Label[] = []
  private hover = -1
  private marked = -1
  private markedAt = 0

  private atlas: HTMLCanvasElement | null = null
  private cell = 96
  private colours = { land: "#ddd", sea: "#f5f5f5", line: "#ddd", back: "#fff", text: "#000", soft: "#777" }
  private font = "sans-serif"

  private frame = 0
  private alive = true
  private engaged = false
  private touched = false
  private drag: { x: number; y: number; moved: number } | null = null
  private pinch: { x: number; y: number; d: number } | null = null
  private single: { x: number; y: number } | null = null
  private readonly calm = window.matchMedia("(prefers-reduced-motion: reduce)")
  private readonly stop = new AbortController()
  private readonly sizes: ResizeObserver
  private readonly theme: MutationObserver

  constructor(private readonly canvas: HTMLCanvasElement, private readonly box: HTMLElement, private readonly data: LibraryData, land: Land, private readonly on: Events) {
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("no canvas")
    this.ctx = ctx
    const n = (this.n = data.scenes.length)
    this.shown = data.scenes.map((_, i) => i)
    this.order = this.shown
    this.visible = new Uint8Array(n).fill(1)
    this.from = new Float32Array(n * 4)
    this.to = new Float32Array(n * 4)
    this.now = new Float32Array(n * 4)
    this.off = new Float32Array(n * 2)
    this.delay = Float32Array.from({ length: n }, (_, i) => ((i * 7919) % 101) / 101)
    this.count = new Uint16Array(n)
    this.world = new Float32Array(n * 2)
    data.scenes.forEach((s, i) => this.world.set(equalEarth(s.lon, s.lat), i * 2))

    this.bottom = equalEarth(0, Math.max(-90, Math.min(-58, ...data.scenes.map((s) => s.lat - 4))))[1]

    this.rings = land.map((ring) => {
      const path = new Path2D()
      const box: [number, number, number, number] = [1e9, 1e9, -1e9, -1e9]
      for (let i = 0; i < ring.length; i += 2) {
        const [x, y] = equalEarth(ring[i], ring[i + 1])
        if (i) path.lineTo(x, y)
        else path.moveTo(x, y)
        box[0] = Math.min(box[0], x)
        box[1] = Math.min(box[1], y)
        box[2] = Math.max(box[2], x)
        box[3] = Math.max(box[3], y)
      }
      path.closePath()
      return { path, box }
    })
    for (let i = 0; i <= 120; i++) {
      const [x, y] = i <= 60 ? equalEarth(-180, -90 + i * 3) : equalEarth(180, 90 - (i - 60) * 3)
      if (i) this.globe.lineTo(x, y)
      else this.globe.moveTo(x, y)
    }
    this.globe.closePath()

    this.readTheme()
    this.theme = new MutationObserver(() => {
      this.readTheme()
      this.draw()
    })
    this.theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] })
    this.listen()
    this.sizes = new ResizeObserver(() => this.resize())
    this.sizes.observe(box)
    this.resize()
    this.loadAtlas()
  }

  dispose() {
    this.alive = false
    cancelAnimationFrame(this.frame)
    this.stop.abort()
    this.sizes.disconnect()
    this.theme.disconnect()
    if (this.atlas) this.atlas.width = this.atlas.height = 0
    this.canvas.width = this.canvas.height = 0
  }

  // ---- what the page can ask for

  setMode(mode: Mode) {
    if (mode === this.mode) return
    this.leave()
    const wasMap = this.mode === "map"
    this.flight = 0
    this.mode = mode
    this.canvas.style.touchAction = mode === "map" ? "pan-y" : "auto"
    this.engaged = false
    this.arrange(900, 0.35, wasMap)
  }

  setShown(shown: number[]) {
    this.leave()
    this.shown = shown
    this.visible.fill(0)
    for (const i of shown) this.visible[i] = 1
    this.arrange(550, 0.2, this.mode === "map")
    // results somewhere else on the map: go there
    const { view: v, world, W, H } = this
    const inside = (i: number) => {
      const [x, y] = [world[i * 2] * v.k + v.x, world[i * 2 + 1] * v.k + v.y]
      return x > 0 && y > 0 && x < W && y < H
    }
    if (this.mode === "map" && shown.length && !shown.some(inside)) this.fit(shown, this.least * 12)
  }

  zoomBy(f: number) {
    const v = this.view
    const k = clamp(v.k * f, this.least, this.least * DEEPEST)
    let [x, y] = [(this.W / 2 - v.x) / v.k, (this.H / 2 - v.y) / v.k]
    if (f > 1 && this.shown.length) {
      // rather than into empty land, towards the nearest scene
      const far = (i: number) => Math.max(Math.abs(this.world[i * 2] - x) / this.W, Math.abs(this.world[i * 2 + 1] - y) / this.H) * k
      const best = this.shown.reduce((a, b) => (far(b) < far(a) ? b : a))
      if (far(best) > 0.45) [x, y] = [this.world[best * 2], this.world[best * 2 + 1]]
    }
    this.fly(k, x, y)
  }

  reset() {
    this.fly(this.least, WIDE / 2, (TOP + this.bottom) / 2)
  }

  /** Goes to a scene on the map, close enough for it to stand alone. */
  showOnMap(i: number) {
    const [x, y] = [this.world[i * 2], this.world[i * 2 + 1]]
    let near = 1e9
    for (const j of this.shown) if (j !== i) near = Math.min(near, Math.hypot(this.world[j * 2] - x, this.world[j * 2 + 1] - y))
    this.marked = i
    this.markedAt = performance.now() + 700
    this.fly(clamp((this.thumb * 1.6) / Math.max(near, 1e-6), this.least * 5, this.least * DEEPEST), x, y)
    window.setTimeout(() => this.alive && this.marked === i && ((this.marked = -1), this.draw()), 5000)
  }

  leave() {
    if (this.hover < 0) return
    this.hover = -1
    this.on.onHover(null)
    this.draw()
  }

  // ---- layouts

  private resize() {
    const W = this.box.clientWidth
    if (!W || W === this.W) return
    const v = this.view
    const [cx, cy] = [(this.W / 2 - v.x) / v.k, (this.H / 2 - v.y) / v.k]
    const zoom = v.k / this.least
    const first = !this.W
    this.W = W
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.thumb = W < 600 ? 32 : 42
    this.least = W / (WIDE * 1.02)
    if (this.mode === "map") this.H = this.mapHeight()
    v.k = first ? this.least : zoom * this.least
    v.x = first ? 0 : W / 2 - cx * v.k
    v.y = first ? 0 : this.H / 2 - cy * v.k
    this.leave()
    this.arrange(0, 0, this.mode === "map")
  }

  /** Room for half a picture and its number above the northernmost land */
  private margin() {
    return this.thumb / 2 + 8
  }

  private mapHeight() {
    return Math.round(clamp((this.bottom - TOP) * this.least + 2 * this.margin(), 300, 680))
  }

  /** Gives every picture its new place and lets it move there. */
  private arrange(span: number, spread: number, fromMap: boolean) {
    if (!this.W) return
    const { from, to, now, view: v, n } = this
    this.fromMap = fromMap && this.mode === "map"
    for (let i = 0; i < n * 4; i += 4) {
      from[i] = this.fromMap ? (now[i] - v.x) / v.k : now[i]
      from[i + 1] = this.fromMap ? (now[i + 1] - v.y) / v.k : now[i + 1]
      from[i + 2] = now[i + 2]
      from[i + 3] = now[i + 3]
    }
    this.off.fill(0)
    this.count.fill(1)
    for (let i = 0; i < n; i++) to[i * 4 + 3] = 0
    this.labels = []
    let height: number
    if (this.mode === "map") {
      height = this.mapHeight()
      this.H = height
      this.keepInside()
      this.level = null
      this.group()
      this.order = [...this.shown].sort((a, b) => {
        const [s, t] = [this.data.scenes[a], this.data.scenes[b]]
        return s.country.localeCompare(t.country) || s.name.localeCompare(t.name)
      })
    } else {
      height = Math.round(this.mode === "kinds" ? this.byKind() : this.byColour())
      // a picture that leaves shrinks where it is
      for (let i = 0; i < n; i++)
        if (!this.visible[i]) {
          to[i * 4] = now[i * 4]
          to[i * 4 + 1] = now[i * 4 + 1]
          to[i * 4 + 2] = now[i * 4 + 2] * 0.6
        }
    }
    const quick = this.calm.matches || !this.started
    this.span = quick ? 0 : span
    this.spread = quick ? 0 : spread
    this.started = true
    this.t0 = performance.now()
    // while things move, the canvas is as tall as the taller of the two layouts
    this.setCanvas(Math.max(height, this.span ? this.H : 0))
    this.H = height
    this.on.onHeight(height)
    if (this.span) this.draw()
    else this.paint()
  }

  private setCanvas(h: number) {
    const [w, t] = [Math.round(this.W * this.dpr), Math.round(h * this.dpr)]
    if (this.canvas.width === w && this.canvas.height === t) return
    this.canvas.width = w
    this.canvas.height = t
    this.canvas.style.width = `${this.W}px`
    this.canvas.style.height = `${h}px`
  }

  /** Width of a picture with its gap: as large as the page has room for. */
  private wallCell(n: number) {
    const phone = this.W < 600
    return clamp(Math.sqrt((this.W * (phone ? 1500 : 800)) / Math.max(n, 1)), phone ? 34 : 32, phone ? 84 : 92)
  }

  private put(i: number, x: number, y: number, size: number) {
    this.to[i * 4] = x
    this.to[i * 4 + 1] = y
    this.to[i * 4 + 2] = size
    this.to[i * 4 + 3] = 1
  }

  /** Hue from red to red, with the wine reds next to the reds */
  private hue(i: number) {
    return (this.data.scenes[i].hue + 15) % 360
  }

  private byKind() {
    const pad = this.W < 600 ? 10 : 16
    const blocks = this.data.kinds.map((k) => ({ name: k.name, all: this.shown.filter((i) => this.data.scenes[i].kind === k.id) })).filter((b) => b.all.length)
    blocks.sort((a, b) => b.all.length - a.all.length)
    const columns = Math.min(this.W >= 860 ? 3 : this.W >= 560 ? 2 : 1, Math.max(blocks.length, 1))
    const gap = 24
    const width = (this.W - 2 * pad - gap * (columns - 1)) / columns
    const across = Math.max(1, Math.round(width / this.wallCell(this.shown.length)))
    const cell = width / across
    const ends = new Array<number>(columns).fill(pad)
    this.order = []
    for (const b of blocks) {
      const c = ends.indexOf(Math.min(...ends))
      const x = pad + c * (width + gap)
      const y = ends[c]
      this.labels.push({ x, y: y + 13, width, text: b.name, count: b.all.length })
      b.all.sort((p, q) => this.hue(p) - this.hue(q))
      b.all.forEach((i, k) => this.put(i, x + ((k % across) + 0.5) * cell, y + 26 + (Math.floor(k / across) + 0.5) * cell, cell - 2))
      this.order.push(...b.all)
      ends[c] = y + 26 + Math.ceil(b.all.length / across) * cell + 22
    }
    return Math.max(...ends) - 22 + pad
  }

  private byColour() {
    const pad = this.W < 600 ? 10 : 16
    const width = this.W - 2 * pad
    const across = Math.max(1, Math.round(width / this.wallCell(this.shown.length)))
    const cell = width / across
    const light = (i: number) => this.data.scenes[i].light
    const some = this.shown.filter((i) => !this.data.scenes[i].grey).sort((a, b) => this.hue(a) - this.hue(b))
    const none = this.shown.filter((i) => this.data.scenes[i].grey).sort((a, b) => light(b) - light(a))
    let y = pad
    this.order = []
    if (some.length) {
      this.labels.push({ x: pad, y: y + 13, width, text: "By main colour", count: some.length })
      y += 26
      // the colours run along the longer side, and across it from light to dark
      const down = Math.ceil(some.length / across)
      const upright = this.W < 600
      const line = upright ? across : down
      for (let a = 0; a < some.length; a += line) {
        const part = some.slice(a, a + line).sort((p, q) => light(q) - light(p))
        part.forEach((i, k) => {
          const [col, row] = upright ? [k, a / line] : [a / line, k]
          this.put(i, pad + (col + 0.5) * cell, y + (row + 0.5) * cell, cell - 2)
        })
        this.order.push(...part)
      }
      y += down * cell + 22
    }
    if (none.length) {
      this.labels.push({ x: pad, y: y + 13, width, text: "Almost without colour", count: none.length })
      y += 26
      none.forEach((i, k) => this.put(i, pad + ((k % across) + 0.5) * cell, y + (Math.floor(k / across) + 0.5) * cell, cell - 2))
      this.order.push(...none)
      y += Math.ceil(none.length / across) * cell + 22
    }
    return y - 22 + pad
  }

  // ---- map

  private keepInside() {
    const v = this.view
    v.k = clamp(v.k, this.least, this.least * DEEPEST)
    const side = (a: number, b: number, room: number, at: number, free: number) => {
      const size = (b - a) * v.k
      return size + 2 * free <= room ? (room - size) / 2 - a * v.k : clamp(at, room - free - b * v.k, free - a * v.k)
    }
    v.x = side(0, WIDE, this.W, v.x, this.W * 0.02)
    v.y = side(TOP, this.bottom, this.H, v.y, this.margin())
  }

  private levelOf(k: number) {
    return Math.round(Math.log2(k / this.least) * 3)
  }

  /** Scenes closer together than a picture share one. This depends on the zoom only, so nothing changes while the map is dragged. */
  private group() {
    const level = this.levelOf(this.view.k)
    if (level === this.level) return false
    this.level = level
    const { world, thumb, to, off, count } = this
    const last = level >= this.levelOf(this.least * DEEPEST)
    const near = (thumb * 1.12) / (this.least * 2 ** (level / 3))
    const groups: Group[] = []
    for (const i of this.shown) {
      let best: Group | null = null
      let d = near
      for (const g of groups) {
        const e = Math.hypot(world[g.rep * 2] - world[i * 2], world[g.rep * 2 + 1] - world[i * 2 + 1])
        if (e < d) {
          d = e
          best = g
        }
      }
      if (best) best.all.push(i)
      else groups.push({ rep: i, all: [i] })
    }
    this.groups = []
    for (const g of groups) {
      const across = Math.ceil(Math.sqrt(g.all.length))
      const rows = Math.ceil(g.all.length / across)
      g.all.forEach((i, k) => {
        to.set([world[g.rep * 2], world[g.rep * 2 + 1], thumb, last || i === g.rep ? 1 : 0], i * 4)
        // as close as it goes: neighbours side by side
        off[i * 2] = last ? ((k % across) - (across - 1) / 2) * (thumb + 6) : 0
        off[i * 2 + 1] = last ? (Math.floor(k / across) - (rows - 1) / 2) * (thumb + 6) : 0
        count[i] = last ? 1 : g.all.length
      })
      if (last) this.groups.push(...g.all.map((i) => ({ rep: i, all: [i] })))
      else this.groups.push(g)
    }
    for (let i = 0; i < this.n; i++) if (!this.visible[i]) to.set([world[i * 2], world[i * 2 + 1], thumb * 0.6, 0], i * 4)
    return true
  }

  private moved() {
    this.keepInside()
    const { from, now, view: v } = this
    if (this.levelOf(v.k) !== this.level) {
      for (let i = 0; i < this.n * 4; i += 4) {
        from[i] = (now[i] - v.x) / v.k
        from[i + 1] = (now[i + 1] - v.y) / v.k
        from[i + 2] = now[i + 2]
        from[i + 3] = now[i + 3]
      }
      this.group()
      this.fromMap = true
      this.t0 = performance.now()
      this.span = this.calm.matches ? 0 : 260
      this.spread = 0
    }
    this.draw()
  }

  private zoomAt(f: number, x: number, y: number) {
    this.flight = 0
    this.leave()
    const v = this.view
    const k = clamp(v.k * f, this.least, this.least * DEEPEST)
    // the pictures move with the map before they are grouped anew
    this.follow(() => {
      v.x = x - ((x - v.x) * k) / v.k
      v.y = y - ((y - v.y) * k) / v.k
      v.k = k
      this.keepInside()
    })
    this.moved()
  }

  /** Changes the view and takes the present places of the pictures along. */
  private follow(change: () => void) {
    const { now, view: v } = this
    const [k, x, y] = [v.k, v.x, v.y]
    change()
    for (let i = 0; i < this.n * 4; i += 4) {
      now[i] = ((now[i] - x) / k) * v.k + v.x
      now[i + 1] = ((now[i + 1] - y) / k) * v.k + v.y
    }
  }

  private fly(k: number, cx: number, cy: number) {
    this.leave()
    k = clamp(k, this.least, this.least * DEEPEST)
    const v = this.view
    const a = { k: v.k, x: (this.W / 2 - v.x) / v.k, y: (this.H / 2 - v.y) / v.k }
    const start = performance.now()
    const span = this.calm.matches ? 0 : clamp(450 + 130 * Math.abs(Math.log2(k / a.k)), 450, 1100)
    const me = (this.flight = start || 1)
    const step = (t: number) => {
      if (!this.alive || this.flight !== me) return
      const u = span ? clamp((t - start) / span, 0, 1) : 1
      const q = ease(u)
      const m = Math.abs(k / a.k - 1) < 0.01 ? q : (1 - (a.k / k) ** q) / (1 - a.k / k)
      this.follow(() => {
        v.k = a.k * (k / a.k) ** q
        v.x = this.W / 2 - (a.x + (cx - a.x) * m) * v.k
        v.y = this.H / 2 - (a.y + (cy - a.y) * m) * v.k
        this.keepInside()
      })
      this.moved()
      if (u < 1) requestAnimationFrame(step)
      else this.flight = 0
    }
    step(start)
  }

  private fit(all: number[], most: number, least = 0) {
    const xs = all.map((j) => this.world[j * 2])
    const ys = all.map((j) => this.world[j * 2 + 1])
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const k = Math.min((this.W - this.thumb * 3) / Math.max(x1 - x0, 1e-3), (this.H - this.thumb * 3) / Math.max(y1 - y0, 1e-3))
    this.fly(clamp(k, least, most), (x0 + x1) / 2, (y0 + y1) / 2)
  }

  private press(i: number) {
    const g = this.mode === "map" ? this.groups.find((g) => g.rep === i) : undefined
    if (!g || g.all.length < 2) return this.on.onOpen(i)
    this.fit(g.all, this.least * DEEPEST, Math.min(this.view.k * 2, this.least * DEEPEST))
  }

  // ---- pointer

  private at(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  private find(x: number, y: number) {
    const { now, to } = this
    let best = -1
    let least = 1e9
    for (let i = 0; i < this.n; i++) {
      const p = i * 4
      if (!to[p + 3] || now[p + 3] < 0.5) continue
      const d = Math.max(Math.abs(now[p] - x), Math.abs(now[p + 1] - y))
      if (d <= now[p + 2] / 2 + 1 && d < least) {
        least = d
        best = i
      }
    }
    return best
  }

  private point(i: number) {
    if (i === this.hover) return
    this.hover = i
    this.canvas.style.cursor = i >= 0 ? "pointer" : this.mode === "map" ? "grab" : "default"
    const p = i * 4
    this.on.onHover(i < 0 ? null : { scene: i, count: this.mode === "map" ? this.count[i] : 1, x: this.now[p], y: this.now[p + 1], size: this.now[p + 2], touch: this.touched })
    this.draw()
  }

  private listen() {
    const c = this.canvas
    const signal = this.stop.signal
    c.style.touchAction = "pan-y"
    c.style.cursor = "grab"
    c.addEventListener("pointerdown", (e) => {
      this.touched = e.pointerType === "touch"
      if (this.touched || e.button) return
      this.drag = { x: e.clientX, y: e.clientY, moved: 0 }
      if (this.mode === "map") {
        this.engaged = true
        c.setPointerCapture(e.pointerId)
      }
    }, { signal })
    c.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return
      const d = this.drag
      if (!d || this.mode !== "map" || !e.buttons) return this.point(this.find(...this.at(e)))
      const [dx, dy] = [e.clientX - d.x, e.clientY - d.y]
      d.moved += Math.hypot(dx, dy)
      d.x = e.clientX
      d.y = e.clientY
      if (d.moved < 5) return
      this.leave()
      this.flight = 0
      c.style.cursor = "grabbing"
      this.pan(dx, dy)
    }, { signal })
    c.addEventListener("pointerup", () => (c.style.cursor = this.hover >= 0 ? "pointer" : this.mode === "map" ? "grab" : "default"), { signal })
    c.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "touch") return
      this.engaged = false
      this.leave()
    }, { signal })
    c.addEventListener("click", (e) => {
      const far = (this.drag?.moved ?? 0) >= 5
      this.drag = null
      if (far) return
      const i = this.find(...this.at(e))
      if (i < 0) return this.leave()
      // a finger cannot hover: the first tap tells the name, the second opens
      const single = this.mode !== "map" || this.count[i] < 2
      if (this.touched && single && i !== this.hover) this.point(i)
      else this.press(i)
    }, { signal })
    c.addEventListener("dblclick", (e) => {
      const [x, y] = this.at(e)
      const v = this.view
      if (this.mode === "map" && !this.touched && this.find(x, y) < 0) this.fly(v.k * 2.2, (x - v.x) / v.k, (y - v.y) / v.k)
    }, { signal })
    c.addEventListener("wheel", (e) => {
      if (this.mode !== "map") return
      const key = e.ctrlKey || e.metaKey
      if (!key && !this.engaged) return this.on.onHint("wheel")
      if (!key && e.deltaY > 0 && this.view.k <= this.least * 1.001) return // all the way out: the page scrolls on
      e.preventDefault()
      this.zoomAt(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 20 : 1), -120, 120) * (e.ctrlKey && Math.abs(e.deltaY) < 30 ? 0.01 : 0.0035)), ...this.at(e))
    }, { passive: false, signal })

    // two fingers move the map, one scrolls the page
    const both = (e: TouchEvent) => {
      const [[ax, ay], [bx, by]] = [this.at(e.touches[0]), this.at(e.touches[1])]
      return { x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.max(Math.hypot(ax - bx, ay - by), 10) }
    }
    c.addEventListener("touchstart", (e) => {
      this.touched = true
      if (this.mode !== "map") return
      this.single = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null
      if (e.touches.length !== 2) return
      e.preventDefault()
      this.leave()
      this.pinch = both(e)
    }, { passive: false, signal })
    c.addEventListener("touchmove", (e) => {
      if (this.mode !== "map") return
      if (this.single && e.touches.length === 1 && Math.abs(e.touches[0].clientX - this.single.x) > 24) {
        this.single = null
        this.on.onHint("touch")
      }
      if (!this.pinch || e.touches.length !== 2) return
      if (e.cancelable) e.preventDefault()
      const [a, b] = [this.pinch, both(e)]
      this.pinch = b
      this.zoomAt(b.d / a.d, b.x, b.y)
      this.pan(b.x - a.x, b.y - a.y)
    }, { passive: false, signal })
    const end = (e: TouchEvent) => {
      if (e.touches.length < 2) this.pinch = null
    }
    c.addEventListener("touchend", end, { signal })
    c.addEventListener("touchcancel", end, { signal })
  }

  private pan(dx: number, dy: number) {
    this.follow(() => {
      this.view.x += dx
      this.view.y += dy
      this.keepInside()
    })
    this.moved()
  }

  // ---- drawing

  private readTheme() {
    const css = getComputedStyle(document.documentElement)
    const hsl = (name: string) => `hsl(${css.getPropertyValue(name).trim()})`
    const dark = document.documentElement.classList.contains("dark")
    this.colours = { land: dark ? "hsl(0 0% 21%)" : "hsl(0 0% 82%)", sea: dark ? "hsl(0 0% 8.5%)" : "hsl(0 0% 95.5%)", line: hsl("--border"), back: hsl("--background"), text: hsl("--foreground"), soft: hsl("--muted-foreground") }
    this.font = getComputedStyle(document.body).fontFamily || "sans-serif"
  }

  private loadAtlas() {
    const img = new Image()
    img.onload = () => {
      if (!this.alive) return
      // rounded corners once for all, at the size this screen needs
      const { cell, cols } = this.data
      const size = (this.cell = Math.min(cell, this.dpr > 1.25 ? 96 : 64))
      const a = document.createElement("canvas")
      a.width = cols * size
      a.height = Math.ceil(this.n / cols) * size
      const g = a.getContext("2d")
      if (!g) return
      g.imageSmoothingQuality = "high"
      g.beginPath()
      for (let i = 0; i < this.n; i++) rounded(g, (i % cols) * size, Math.floor(i / cols) * size, size, size, size * 0.14)
      g.fill()
      g.globalCompositeOperation = "source-in"
      g.drawImage(img, 0, 0, cols * cell, Math.ceil(this.n / cols) * cell, 0, 0, a.width, a.height)
      this.atlas = a
      this.draw()
    }
    img.onerror = () => this.alive && this.on.onError()
    img.decoding = "async"
    img.src = atlasUrl(this.data)
  }

  private draw() {
    if (this.frame || !this.alive) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.paint()
    })
  }

  private paint() {
    const { ctx, dpr, now, from, to, off, view: v, n, W } = this
    if (!W) return
    const t = performance.now()
    const all = this.span ? clamp((t - this.t0) / this.span, 0, 1) : 1
    const map = this.mode === "map"
    if (all >= 1) this.setCanvas(this.H)
    const height = this.canvas.height / dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, height)

    // coastlines fade with the change of layout
    const shade = map ? Math.max(this.mapShade, all) : Math.min(this.mapShade, 1 - Math.min(1, all * 2))
    this.mapShade = shade
    if (shade > 0) this.paintLand(shade)

    for (let i = 0; i < n; i++) {
      const p = i * 4
      const u = all >= 1 ? 1 : ease(clamp((all - this.delay[i] * this.spread) / (1 - this.spread), 0, 1))
      const x1 = map ? to[p] * v.k + v.x + off[i * 2] : to[p]
      const y1 = map ? to[p + 1] * v.k + v.y + off[i * 2 + 1] : to[p + 1]
      const x0 = this.fromMap && map ? from[p] * v.k + v.x : from[p]
      const y0 = this.fromMap && map ? from[p + 1] * v.k + v.y : from[p + 1]
      now[p] = x0 + (x1 - x0) * u
      now[p + 1] = y0 + (y1 - y0) * u
      now[p + 2] = from[p + 2] + (to[p + 2] - from[p + 2]) * u
      now[p + 3] = from[p + 3] + (to[p + 3] - from[p + 3]) * u
    }
    for (let i = 0; i < n; i++) if (i !== this.hover && i !== this.marked) this.picture(i, map, 1, height)
    if (map) for (const g of this.groups) if (g.rep !== this.hover) this.badge(g.rep, 1)
    ctx.globalAlpha = 1

    if (this.labels.length) {
      ctx.globalAlpha = clamp((all - 0.5) * 2, 0, 1)
      ctx.textBaseline = "middle"
      for (const l of this.labels) this.label(l)
      ctx.globalAlpha = 1
    }
    let busy = all < 1
    if (this.marked >= 0) {
      this.picture(this.marked, map, 1.15, height)
      if (!this.calm.matches && t < this.markedAt + 1800) {
        busy = true
        const u = (Math.max(0, t - this.markedAt) % 900) / 900
        const p = this.marked * 4
        const s = now[p + 2] * (1.15 + u * 0.9)
        if (t > this.markedAt) {
          ctx.globalAlpha = 1 - u
          ctx.strokeStyle = this.colours.text
          ctx.lineWidth = 2
          ctx.beginPath()
          rounded(ctx, now[p] - s / 2, now[p + 1] - s / 2, s, s, s * 0.16)
          ctx.stroke()
          ctx.globalAlpha = 1
        }
      }
    }
    if (this.hover >= 0) this.picture(this.hover, map, map ? 1.25 : Math.max(1.12, Math.min(1.6, 60 / now[this.hover * 4 + 2])), height)
    if (this.hover >= 0 && map) this.badge(this.hover, 1.25)
    ctx.globalAlpha = 1
    if (busy) this.draw()
  }

  private paintLand(alpha: number) {
    const { ctx, dpr, view: v, W, colours } = this
    const height = this.canvas.height / dpr
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.setTransform(dpr * v.k, 0, 0, dpr * v.k, dpr * v.x, dpr * v.y)
    ctx.fillStyle = colours.sea
    ctx.fill(this.globe)
    ctx.fillStyle = colours.land
    for (const r of this.rings) {
      const [a, b, c, d] = r.box
      if (c * v.k + v.x < 0 || a * v.k + v.x > W || d * v.k + v.y < 0 || b * v.k + v.y > height || Math.max(c - a, d - b) * v.k < 0.7) continue
      ctx.fill(r.path)
    }
    ctx.restore()
  }

  private picture(i: number, map: boolean, grow: number, height: number) {
    const { ctx, now, data } = this
    const p = i * 4
    const alpha = now[p + 3]
    const size = now[p + 2] * grow
    let [x, y] = [now[p], now[p + 1]]
    if (alpha < 0.02 || x < -size || y < -size || x > this.W + size || y > height + size) return
    const lifted = grow > 1
    if (lifted && !map) {
      x = clamp(x, size / 2 + 3, this.W - size / 2 - 3)
      y = clamp(y, size / 2 + 3, height - size / 2 - 3)
    }
    ctx.globalAlpha = alpha
    const [l, t] = [x - size / 2, y - size / 2]
    if (map || lifted) {
      const edge = lifted ? 2.5 : 1.5
      ctx.fillStyle = lifted ? this.colours.text : this.colours.back
      ctx.beginPath()
      rounded(ctx, l - edge, t - edge, size + 2 * edge, size + 2 * edge, size * 0.14 + edge)
      ctx.fill()
    }
    if (this.atlas) {
      ctx.imageSmoothingQuality = "medium"
      ctx.drawImage(this.atlas, (i % data.cols) * this.cell, Math.floor(i / data.cols) * this.cell, this.cell, this.cell, l, t, size, size)
    } else {
      // the main colour until the pictures are there
      const s = data.scenes[i]
      ctx.fillStyle = `hsl(${s.hue} ${s.grey ? 3 : 28}% ${Math.round(s.light * 100)}%)`
      ctx.fillRect(l, t, size, size)
    }
  }

  /** How many scenes a picture on the map stands for */
  private badge(i: number, grow: number) {
    const { ctx, now, count } = this
    const p = i * 4
    if (count[i] < 2 || !this.to[p + 3] || now[p + 3] < 0.02) return
    const size = now[p + 2] * grow
    const [r, t] = [now[p] + size / 2, now[p + 1] - size / 2]
    if (r < 0 || t > this.H || r - size > this.W || t + size < 0) return
    ctx.globalAlpha = now[p + 3]
    ctx.font = `600 11px ${this.font}`
    ctx.textBaseline = "middle"
    const text = String(count[i])
    const w = Math.max(18, ctx.measureText(text).width + 10)
    const [x, y] = [r + 5 - w, t - 6]
    ctx.fillStyle = this.colours.back
    ctx.beginPath()
    rounded(ctx, x - 1.5, y - 1.5, w + 3, 21, 10.5)
    ctx.fill()
    ctx.fillStyle = this.colours.text
    ctx.beginPath()
    rounded(ctx, x, y, w, 18, 9)
    ctx.fill()
    ctx.fillStyle = this.colours.back
    ctx.textAlign = "center"
    ctx.fillText(text, x + w / 2, y + 9.5)
    ctx.textAlign = "left"
    ctx.globalAlpha = 1
  }

  private label(l: Label) {
    const { ctx } = this
    const count = String(l.count)
    ctx.font = `400 12px ${this.font}`
    const side = ctx.measureText(count).width + 8
    ctx.font = `600 13px ${this.font}`
    let text = l.text
    while (text.length > 3 && ctx.measureText(text).width > l.width - side) text = text.replace(/.…?$/, "…")
    ctx.fillStyle = this.colours.text
    ctx.fillText(text, l.x + 1, l.y)
    const w = ctx.measureText(text).width
    ctx.font = `400 12px ${this.font}`
    ctx.fillStyle = this.colours.soft
    ctx.fillText(count, l.x + w + 9, l.y)
  }
}

function rounded(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  if (g.roundRect) g.roundRect(x, y, w, h, r)
  else g.rect(x, y, w, h)
}
