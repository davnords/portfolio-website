import * as THREE from "three"

import { MEDIA_URL, type Place, type Point } from "./config"
import { angleAt, DIAGONAL, LENS_GLSL, LENSES, LONGEST, paletteBytes, radiusAt, SHORTEST, SKY_GREY, visibility, type LensId } from "./lens"

/*
 * Looks around in 360° pictures and glides between them.
 *
 * Standing still, a full-screen shader samples the current picture by ray direction. During a glide the pictures of both
 * ends are draped over spheres pushed out to the measured distance, each is drawn from the moving camera, and the two are
 * cross-faded. Triangles stretched over a depth jump are left out; the other picture shows through there, and the
 * undistorted sphere fills what neither end has seen.
 *
 * Lens, fog and the depth colours are applied while drawing, from the same pictures and depth maps. During a glide fog and
 * depth colours use the distance from the moving camera.
 *
 * World axes here are those of the data: x east, y north, z up. A picture's centre looks north, its right quarter east.
 */

const DEG = Math.PI / 180
const SKY = 4000
/** Ground rings show up to this distance (m); farther points are reached from the list and only fade. */
export const REACH = 24

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const smooth = (x: number) => x * x * (3 - 2 * x)
const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180

const QUAD = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

/** Fog, or depth as colour, for a surface at 1 / `near` metres along `d` (world axes, unit). near = 0 is sky. */
const FINISH_GLSL = /* glsl */ `
  uniform bool showDepth;
  uniform sampler2D palette;
  uniform vec2 depthLog; // log of the near end, 1 / log(far / near)
  uniform float fog;     // extinction per metre at eye height
  vec3 finish(vec3 c, float near, vec3 d, vec3 tint) {
    if (showDepth) {
      if (near <= 0.0) return vec3(${(SKY_GREY / 255).toFixed(3)});
      return texture2D(palette, vec2(clamp((-log(near) - depthLog.x) * depthLog.y, 0.002, 0.998), 0.5)).rgb;
    }
    if (fog <= 0.0) return c;
    // thinner with height (scale 45 m), so that the sky overhead stays lighter
    float far = near > 0.0 ? 1.0 / near : 20000.0;
    float rise = max(d.z * far / 45.0, -0.8);
    float thick = fog * far * (abs(rise) < 1e-3 ? 1.0 : (1.0 - exp(-rise)) / rise);
    return mix(tint, c, exp(-thick));
  }
`

const COMPOSE = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D panoA, panoB, depthA, depthB, viewA, viewB;
  uniform vec3 right, up, ahead, tintA, tintB;
  uniform float mixB, turnB, depthScale;
  uniform bool moving, hasA, hasB;
  const float PI = 3.141592653589793;
  ${LENS_GLSL.replace("projectionMatrix * vec4(v, 1.0)", "vec4(v, 1.0)")}
  ${FINISH_GLSL}
  /** Catmull-Rom from five bilinear reads: less blur than bilinear when one picture pixel covers several on the screen. */
  vec3 sharp(sampler2D tex, vec2 uv) {
    vec2 size = vec2(textureSize(tex, 0));
    vec2 at = uv * size, mid = floor(at - 0.5) + 0.5, f = at - mid;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w = w1 + w2;
    vec2 a = (mid - 1.0) / size, b = (mid + w2 / w) / size, c = (mid + 2.0) / size;
    vec4 s = vec4(texture2D(tex, b).rgb, 1.0) * w.x * w.y;
    s += vec4(texture2D(tex, vec2(b.x, a.y)).rgb, 1.0) * w.x * w0.y + vec4(texture2D(tex, vec2(b.x, c.y)).rgb, 1.0) * w.x * w3.y;
    s += vec4(texture2D(tex, vec2(a.x, b.y)).rgb, 1.0) * w0.x * w.y + vec4(texture2D(tex, vec2(c.x, b.y)).rgb, 1.0) * w3.x * w.y;
    return clamp(s.rgb / s.a, 0.0, 1.0);
  }
  /**
   * 1 / metres. Of the four depth pixels around, take the one whose picture colour is most like the colour here, which puts
   * the edge where the picture has it, and average only with those on the same surface: never across a jump in depth.
   */
  float nearness(sampler2D depth, sampler2D tex, vec2 uv, vec3 here) {
    vec2 depthSize = vec2(textureSize(depth, 0));
    vec2 at = uv * depthSize - 0.5, base = floor(at), f = at - base;
    vec4 q, w;
    float best = -1.0, pick = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(float(i % 2), float(i / 2));
      vec2 spot = (base + o + 0.5) / depthSize;
      vec4 raw = texture2D(depth, spot);
      q[i] = (raw.r * 65280.0 + raw.g * 255.0) / 65535.0 / depthScale;
      vec2 k = mix(1.0 - f, f, o);
      w[i] = k.x * k.y + 1e-4;
      vec3 e = texture2D(tex, spot).rgb - here;
      float score = (w[i] + 0.08) * exp(-18.0 * dot(e, e));
      if (score > best) { best = score; pick = q[i]; }
    }
    vec4 same = w * step(abs(q - pick), vec4(pick > 0.0 ? 1.25 * PI / depthSize.y + 0.06 * pick : 0.0));
    return dot(q, same) / (same.x + same.y + same.z + same.w);
  }
  /**
   * Depth as colour, with a smooth outline. Of the 16 depth pixels around, those of the nearer and of the farther surface are
   * averaged apart, so that no distance is made up in between; the line between the two is where a smooth weight of the nearer
   * ones passes one half.
   */
  vec3 depthColour(sampler2D depth, vec2 uv, vec3 d) {
    vec2 depthSize = vec2(textureSize(depth, 0));
    vec2 at = uv * depthSize - 0.5, base = floor(at), f = at - base, g = 1.0 - f;
    vec4 wx = vec4(g.x * g.x * g.x, 4.0 - 3.0 * f.x * f.x * (2.0 - f.x), 4.0 - 3.0 * g.x * g.x * (2.0 - g.x), f.x * f.x * f.x) / 6.0;
    vec4 wy = vec4(g.y * g.y * g.y, 4.0 - 3.0 * f.y * f.y * (2.0 - f.y), 4.0 - 3.0 * g.y * g.y * (2.0 - g.y), f.y * f.y * f.y) / 6.0;
    float q[16];
    float low = 1e9, high = 0.0;
    for (int i = 0; i < 16; i++) {
      vec4 raw = texture2D(depth, (base + vec2(float(i % 4) - 1.0, float(i / 4) - 1.0) + 0.5) / depthSize);
      q[i] = (raw.r * 65280.0 + raw.g * 255.0) / 65535.0 / depthScale;
      low = min(low, q[i]);
      high = max(high, q[i]);
    }
    bool jump = low <= 0.0 || high - low > 3.0 * (1.25 * PI / depthSize.y + 0.06 * high);
    float split = jump ? 0.5 * (low + high) : -1.0;
    vec2 near = vec2(0.0), far = vec2(0.0);
    for (int i = 0; i < 16; i++) {
      float w = wx[i % 4] * wy[i / 4];
      if (q[i] > split && q[i] > 0.0) near += vec2(q[i] * w, w);
      else if (q[i] > 0.0) far += vec2(q[i] * w, w);
    }
    vec3 a = finish(vec3(0.0), near.x / max(near.y, 1e-6), d, vec3(0.0));
    if (!jump) return a;
    vec3 b = finish(vec3(0.0), low > 0.0 || far.y > 0.5 * (1.0 - near.y) ? far.x / max(far.y, 1e-6) : 0.0, d, vec3(0.0));
    // one screen pixel wide: how fast the weight changes follows from the size of a depth pixel on the screen
    float pixel = clamp(length(fwidth(d)) * depthSize.y / PI, 0.05, 2.0) * 0.6;
    return mix(b, a, clamp((near.y - 0.5) / pixel + 0.5, 0.0, 1.0));
  }
  vec3 pano(sampler2D tex, sampler2D depth, bool has, vec3 d, float turn, vec3 tint) {
    vec2 uv = vec2(fract((atan(d.x, d.y) + turn) / (2.0 * PI) + 0.5), acos(clamp(d.z, -1.0, 1.0)) / PI);
    if (has && showDepth) return depthColour(depth, uv, d);
    vec3 c = sharp(tex, uv);
    if (!has || (!showDepth && fog <= 0.0)) return c;
    return finish(c, nearness(depth, tex, uv, c), d, tint);
  }
  void main() {
    vec3 r = rayAt((vUv * 2.0 - 1.0) * span);
    vec3 d = normalize(r.x * right + r.y * up + r.z * ahead);
    vec3 c = pano(panoA, depthA, hasA, d, 0.0, tintA);
    if (mixB > 0.0) c = mix(c, pano(panoB, depthB, hasB, d, turnB, tintB), mixB);
    if (moving) {
      vec4 a = texture2D(viewA, vUv), b = texture2D(viewB, vUv);
      // colours arrive multiplied by coverage at the antialiased edges
      vec4 s = a * (1.0 - mixB) + b * mixB;
      c = (s.rgb + 0.02 * c) / (s.a + 0.02);
    }
    gl_FragColor = vec4(c, 1.0);
  }
`

const MESH_VERTEX = /* glsl */ `
  ${LENS_GLSL}
  varying vec2 vUv;
  varying vec3 vRay;
  void main() {
    vUv = uv;
    vRay = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
    gl_Position = through((modelViewMatrix * vec4(position, 1.0)).xyz);
  }
`
const MESH_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec3 vRay;
  uniform sampler2D map;
  uniform vec3 tint;
  ${FINISH_GLSL}
  void main() {
    float far = length(vRay);
    gl_FragColor = vec4(finish(texture2D(map, vUv).rgb, far > ${(SKY * 0.75).toFixed(1)} ? 0.0 : 1.0 / far, vRay / far, tint), 1.0);
  }
`
const RING_VERTEX = /* glsl */ `
  ${LENS_GLSL}
  void main() { gl_Position = through((modelViewMatrix * vec4(position, 1.0)).xyz); }
`
const RING_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform vec3 color;
  uniform float opacity;
  void main() { gl_FragColor = vec4(color, opacity); }
`

type Entry = {
  point: Point
  textures: Map<string, { small?: THREE.Texture; full?: THREE.Texture }>
  mesh?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  /** distance per depth pixel, metres */
  depth?: { w: number; h: number; range: Float32Array }
  /** fine depth as it came: 1 / metres in the two bytes red and green */
  fine?: THREE.Texture
  jobs: Map<string, Promise<void>>
}

type Move = {
  from: number
  to: number
  fromLight: string
  start: number
  duration: number
  glide: boolean
  turn: number
  pitch: number
}

export type Marker = { id: number; x: number; y: number; hidden: boolean }

export type View = { lens: LensId; mm: number; /** degrees across the view */ across: number }
/** Distance under the pointer, or in the middle of the view on a touch screen. metres = null: sky or unknown. */
export type Probe = { x: number; y: number; metres: number | null; centre: boolean }

export type EngineEvents = {
  onView: (view: View) => void
  onProbe: (probe: Probe | null) => void
  onPoint: (id: number) => void
  onReady: () => void
  onBusy: (id: number | null) => void
  onInteract: () => void
  onError: (message: string) => void
}

export class PanoEngine {
  private renderer: THREE.WebGLRenderer
  private camera = new THREE.PerspectiveCamera(60, 1, 0.08, 6000)
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private targets: THREE.WebGLRenderTarget[]
  private rings = new THREE.Group()
  private side = new THREE.Vector3()
  private entries = new Map<number, Entry>()
  private blank = new THREE.DataTexture(new Uint8Array([12, 12, 12, 255]), 1, 1)
  private move: Move | null = null
  private current: number
  /** the look on screen, and the one asked for */
  private light: string
  private wish: string
  private yaw: number
  private pitch: number
  private lens: LensId = "normal"
  private mm: Record<LensId, number>
  private home: Record<LensId, number>
  private showDepth = false
  private fog = 0
  private pointer: { x: number; y: number } | null = null
  private probed = false
  /** Values every material reads: one object each, so that setting them once is enough. */
  private shared = {
    lens: { value: 0 },
    span: { value: new THREE.Vector2(1, 1) },
    showDepth: { value: false },
    fog: { value: 0 },
    palette: { value: new THREE.DataTexture(paletteBytes(), 256, 1) },
    depthLog: { value: new THREE.Vector2() },
  }
  private spin = { yaw: 0, pitch: 0 }
  private pointers = new Map<number, { x: number; y: number }>()
  private pinch = 0
  private dragged = 0
  private hover: number | null = null
  private keys = new Set<string>()
  private frame = 0
  private last = 0
  private dirty = true
  private dead = false
  private wanted: number | null = null
  private abort = new AbortController()
  private resizer: ResizeObserver
  private readonly small: boolean
  private readonly calm: boolean

  constructor(
    private host: HTMLElement,
    private place: Place,
    private events: EngineEvents,
  ) {
    this.small = Math.min(window.innerWidth, window.innerHeight) < 600 || window.matchMedia("(pointer: coarse)").matches
    this.calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.small ? 2 : 1.75))
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace // pictures are finished sRGB: pass them through
    this.renderer.autoClear = false
    this.renderer.setClearColor(0x000000, 0)
    const canvas = this.renderer.domElement
    canvas.className = "absolute inset-0 h-full w-full touch-none select-none outline-none"
    canvas.tabIndex = 0
    canvas.setAttribute("aria-label", `View inside ${place.name}. Drag or use the arrow keys to look around.`)
    host.appendChild(canvas)
    this.blank.needsUpdate = true

    const palette = this.shared.palette.value
    palette.minFilter = palette.magFilter = THREE.LinearFilter
    palette.needsUpdate = true
    const [near, far] = place.depthRange
    this.shared.depthLog.value.set(Math.log(near), 1 / Math.log(far / near))

    this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { samples: this.small ? 0 : 4 }))
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: QUAD,
        fragmentShader: COMPOSE,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          panoA: { value: this.blank },
          panoB: { value: this.blank },
          viewA: { value: this.targets[0].texture },
          viewB: { value: this.targets[1].texture },
          right: { value: new THREE.Vector3() },
          up: { value: new THREE.Vector3() },
          ahead: { value: new THREE.Vector3() },
          ...this.shared,
          depthA: { value: this.blank },
          depthB: { value: this.blank },
          depthScale: { value: place.depthScale },
          hasA: { value: false },
          hasB: { value: false },
          tintA: { value: new THREE.Vector3() },
          tintB: { value: new THREE.Vector3() },
          mixB: { value: 0 },
          turnB: { value: 0 },
          moving: { value: false },
        },
      }),
    )
    this.quad.frustumCulled = false

    const start = place.points.find((p) => p.id === place.start) ?? place.points[0]
    this.current = start.id
    this.light = this.wish = place.lights[0].id
    this.yaw = start.yaw
    this.pitch = clamp(start.pitch, -20, 20)
    // open with the framing of the place's main view
    const main = clamp(DIAGONAL / 2.36 / Math.tan((start.fov / 2) * DEG), this.small ? 26 : 23.5, this.small ? 32 : 38)
    this.home = Object.fromEntries(LENSES.map((l) => [l.id, l.mm ?? main])) as Record<LensId, number>
    this.mm = { ...this.home }
    this.camera.up.set(0, 0, 1)
    this.buildRings()

    canvas.addEventListener("pointerdown", this.down)
    canvas.addEventListener("pointermove", this.moved)
    canvas.addEventListener("pointerup", this.lift)
    canvas.addEventListener("pointercancel", this.lift)
    canvas.addEventListener("pointerleave", this.leave)
    canvas.addEventListener("wheel", this.wheel, { passive: false })
    canvas.addEventListener("keydown", this.key)
    canvas.addEventListener("keyup", this.key)
    canvas.addEventListener("blur", this.blur)
    this.resizer = new ResizeObserver(() => this.resize())
    this.resizer.observe(host)
    this.resize()
    canvas.focus({ preventScroll: true })
    void this.begin()
    this.frame = requestAnimationFrame(this.tick)
  }

  dispose() {
    this.dead = true
    this.abort.abort()
    cancelAnimationFrame(this.frame)
    this.resizer.disconnect()
    for (const id of [...this.entries.keys()]) this.release(id)
    this.targets.forEach((t) => t.dispose())
    this.quad.geometry.dispose()
    this.quad.material.dispose()
    this.blank.dispose()
    this.shared.palette.value.dispose()
    this.rings.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        o.material.dispose()
      }
    })
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }

  /* ---------------------------------------------------------------- loading */

  get shownLight() {
    return this.light
  }

  private point(id: number) {
    return this.place.points.find((p) => p.id === id)!
  }

  private entry(id: number) {
    let e = this.entries.get(id)
    if (!e) {
      e = { point: this.point(id), textures: new Map(), jobs: new Map() }
      this.entries.set(id, e)
    }
    return e
  }

  private url(pattern: string, id: number, light = "") {
    return `${MEDIA_URL}/${this.place.id}/${pattern.replace("{point}", String(id)).replace("{light}", light)}`
  }

  private async bitmap(url: string) {
    const r = await fetch(url, { signal: this.abort.signal })
    if (!r.ok) throw new Error(`${r.status} for ${url}`)
    return createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" })
  }

  /** Runs a loading job once; a failed job may be tried again. */
  private once(e: Entry, key: string, job: () => Promise<void>) {
    let p = e.jobs.get(key)
    if (!p) {
      p = job().catch((err) => {
        e.jobs.delete(key)
        throw err
      })
      e.jobs.set(key, p)
    }
    return p
  }

  private loadFine(id: number) {
    const e = this.entry(id)
    return this.once(e, "fine", async () => {
      const image = await this.bitmap(this.url(this.place.files.fine, id))
      if (this.dead || this.entries.get(id) !== e) return image.close()
      // nearest pixel only: the two bytes of a value must not be averaged
      e.fine = this.texture(image, THREE.NearestFilter)
      this.dirty = true
    })
  }

  private texture(image: ImageBitmap, filter: THREE.MagnificationTextureFilter) {
    const t = new THREE.Texture(image)
    t.flipY = false
    t.generateMipmaps = false
    t.minFilter = t.magFilter = filter
    t.wrapS = THREE.RepeatWrapping
    t.needsUpdate = true
    t.onUpdate = () => image.close()
    this.renderer.initTexture(t)
    return t
  }

  private loadPicture(id: number, light: string, size: "small" | "full") {
    const e = this.entry(id)
    return this.once(e, `${size} ${light}`, async () => {
      const image = await this.bitmap(this.url(size === "small" ? this.place.files.small : this.place.files.picture, id, light))
      if (this.dead || this.entries.get(id) !== e) return image.close()
      const slot = e.textures.get(light) ?? {}
      slot[size] = this.texture(image, THREE.LinearFilter)
      e.textures.set(light, slot)
      this.dirty = true
    })
  }

  private loadDepth(id: number) {
    const e = this.entry(id)
    return this.once(e, "depth", async () => {
      const image = await this.bitmap(this.url(this.place.files.depth, id))
      if (this.dead || this.entries.get(id) !== e) return image.close()
      const { width: w, height: h } = image
      const canvas = document.createElement("canvas")
      canvas.width = w
      canvas.height = h
      const g = canvas.getContext("2d", { willReadFrequently: true })!
      g.drawImage(image, 0, 0)
      image.close()
      const px = g.getImageData(0, 0, w, h).data
      const range = new Float32Array(w * h)
      for (let i = 0; i < range.length; i++) {
        const q = px[4 * i] * 256 + px[4 * i + 1]
        range[i] = q ? Math.min(SKY, (this.place.depthScale * 65535) / q) : SKY
      }
      e.depth = { w, h, range }
      e.mesh = new THREE.Mesh(
        drape(e.depth, this.small ? 2 : 1),
        new THREE.ShaderMaterial({
          vertexShader: MESH_VERTEX,
          fragmentShader: MESH_FRAGMENT,
          uniforms: { ...this.shared, map: { value: this.blank }, tint: { value: new THREE.Vector3() } },
          side: THREE.DoubleSide,
        }),
      )
      e.mesh.position.set(...e.point.pos)
      e.mesh.updateMatrixWorld()
      e.mesh.frustumCulled = false
      this.dirty = true
    })
  }

  private release(id: number) {
    const e = this.entries.get(id)
    if (!e) return
    e.textures.forEach((t) => {
      t.small?.dispose()
      t.full?.dispose()
    })
    e.fine?.dispose()
    e.mesh?.geometry.dispose()
    e.mesh?.material.dispose()
    this.entries.delete(id)
  }

  private near(id: number) {
    const a = this.point(id).pos
    return this.place.points
      .filter((p) => p.id !== id)
      .map((p) => ({ id: p.id, far: Math.hypot(p.pos[0] - a[0], p.pos[1] - a[1], p.pos[2] - a[2]) }))
      .filter((p) => p.far <= REACH)
      .sort((p, q) => p.far - q.far)
  }

  private async begin() {
    try {
      await this.loadPicture(this.current, this.light, "small")
      if (this.dead) return
      this.events.onReady()
      this.events.onPoint(this.current)
      await this.settle()
    } catch (err) {
      if (!this.dead) this.events.onError(err instanceof Error ? err.message : "The pictures could not be loaded")
    }
  }

  /** Full picture here, then what a move to each neighbour needs, then let go of everything else. */
  private async settle() {
    const here = this.current
    const light = this.light
    const stay = () => !this.dead && !this.move && this.current === here && this.light === light
    const near = this.near(here)
    const keep = new Set([here, ...near.map((p) => p.id)])
    for (const id of [...this.entries.keys()]) if (!keep.has(id) && id !== this.wanted) this.release(id)
    // Full-size pictures only here and at the nearest points (32 MB of graphics memory each)
    const full = new Set([here, ...near.slice(0, this.small ? 0 : 2).map((p) => p.id)])
    this.entries.forEach((e, id) =>
      e.textures.forEach((t, k) => {
        if (t.full && (!full.has(id) || k !== light) && id !== this.wanted) {
          t.full.dispose()
          t.full = undefined
          e.jobs.delete(`full ${k}`)
        }
      }),
    )
    await this.loadPicture(here, light, "full")
    if (this.deep) await this.loadFine(here)
    await this.loadDepth(here)
    for (const p of near) {
      if (!stay()) return
      await Promise.all([this.loadPicture(p.id, light, "small"), this.loadDepth(p.id)])
    }
    for (const id of full) {
      if (!stay()) return
      await this.loadPicture(id, light, "full")
    }
  }

  private quiet = (err: unknown) => {
    if (!this.dead) console.warn(err)
  }

  /* ---------------------------------------------------------------- moving */

  async go(id: number) {
    if (id === this.current || this.move || this.wanted !== null) return
    this.wanted = id
    this.events.onBusy(id)
    const a = this.point(this.current)
    const b = this.point(id)
    const far = Math.hypot(b.pos[0] - a.pos[0], b.pos[1] - a.pos[1], b.pos[2] - a.pos[2])
    const glide = far <= REACH && !this.calm
    try {
      await Promise.all([
        this.loadPicture(id, this.light, "small"),
        ...(glide || this.deep ? [this.loadDepth(id), this.loadDepth(this.current)] : []),
        ...(this.deep ? [this.loadFine(id)] : []),
        // the sharp picture too, if it comes quickly
        Promise.race([this.loadPicture(id, this.light, "full"), new Promise((r) => setTimeout(r, 1500))]),
      ])
    } catch (err) {
      this.wanted = null
      if (!this.dead) this.events.onBusy(null)
      return this.quiet(err)
    }
    if (this.dead) return
    this.events.onBusy(null)
    this.move = {
      from: this.current,
      to: id,
      fromLight: this.light,
      start: performance.now(),
      duration: glide ? 1100 + 70 * far : 700,
      glide,
      turn: glide || far <= REACH ? 0 : wrap(b.yaw - this.yaw),
      pitch: this.pitch,
    }
    this.spin.yaw = this.spin.pitch = 0
    this.events.onPoint(id)
  }

  /** Fades to another look once its picture is here. Resolves to false if it could not be loaded. */
  async setLight(light: string): Promise<boolean> {
    this.wish = light
    const here = this.current
    if (light === this.light || this.move || this.wanted !== null) return true // after a move, finish() comes back to it
    try {
      await this.loadPicture(here, light, "small")
      await Promise.race([this.loadPicture(here, light, "full"), new Promise((r) => setTimeout(r, 1200))])
    } catch (err) {
      if (this.wish === light) this.wish = this.light
      this.quiet(err)
      return this.dead
    }
    if (this.dead || this.wish !== light || this.move || this.wanted !== null || this.current !== here) return true
    this.move = { from: here, to: here, fromLight: this.light, start: performance.now(), duration: this.calm ? 1 : 900, glide: false, turn: 0, pitch: this.pitch }
    this.light = light
    return true
  }

  /* ---------------------------------------------------------------- settings: kept from point to point */

  setLens(lens: LensId) {
    this.lens = lens
    this.optics()
  }

  setFocal(mm: number) {
    this.mm[this.lens] = clamp(mm, SHORTEST, LONGEST)
    this.optics()
  }

  setDepth(on: boolean) {
    this.showDepth = on
    this.needDepth()
  }

  /** 0 none to 1 thick */
  setFog(fog: number) {
    this.fog = fog
    this.needDepth()
  }

  reset() {
    this.mm = { ...this.home }
    this.showDepth = false
    this.fog = 0
    this.setLens("normal")
  }

  private needDepth() {
    this.dirty = true
    if (this.deep && !this.move) Promise.all([this.loadFine(this.current), this.loadDepth(this.current)]).catch(this.quiet)
  }

  /** The drawing needs distances. */
  private get deep() {
    return this.showDepth || this.fog > 0
  }

  /** Freeze a glide part of the way (for checking pictures of it). */
  hold: number | null = null

  private finish() {
    const m = this.move!
    this.current = m.to
    this.yaw = wrap(this.yaw + m.turn)
    this.move = null
    this.wanted = null
    this.dirty = true
    this.settle().catch(this.quiet)
    if (this.wish !== this.light) void this.setLight(this.wish)
  }

  /* ---------------------------------------------------------------- input */

  private touchNow() {
    this.dirty = true
    this.events.onInteract()
  }

  private get degreesPerPixel() {
    return 1 / DEG / this.focalPixels
  }

  private look(dYaw: number, dPitch: number) {
    this.yaw = wrap(this.yaw + dYaw)
    this.pitch = clamp(this.pitch + dPitch, -85, 85)
    this.dirty = true
  }

  private down = (e: PointerEvent) => {
    this.renderer.domElement.setPointerCapture(e.pointerId)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.pointers.size === 1) this.dragged = 0
    this.pinch = 0
    this.spin.yaw = this.spin.pitch = 0
  }

  private moved = (e: PointerEvent) => {
    this.pointer = { x: e.clientX, y: e.clientY }
    if (this.showDepth) this.dirty = true
    const p = this.pointers.get(e.pointerId)
    if (!p) return this.setHover(this.hit(e.clientX, e.clientY))
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    p.x = e.clientX
    p.y = e.clientY
    this.dragged += Math.abs(dx) + Math.abs(dy)
    if (this.pointers.size === 1) {
      const k = this.degreesPerPixel
      this.look(-dx * k, dy * k)
      this.spin.yaw = 0.6 * this.spin.yaw - 0.4 * dx * k * 60
      this.spin.pitch = 0.6 * this.spin.pitch + 0.4 * dy * k * 60
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (this.pinch) this.zoomBy(d / this.pinch)
      this.pinch = d
      this.dragged = 100
    }
    if (this.dragged > 6) this.touchNow()
  }

  private lift = (e: PointerEvent) => {
    const had = this.pointers.delete(e.pointerId)
    this.pinch = 0
    if (!had || this.pointers.size) return
    if (this.dragged <= 6) {
      this.spin.yaw = this.spin.pitch = 0
      const id = e.type === "pointerup" ? this.hit(e.clientX, e.clientY) : null
      if (id !== null) {
        this.events.onInteract()
        void this.go(id)
      }
    } else if (this.calm) this.spin.yaw = this.spin.pitch = 0
  }

  private leave = () => {
    this.pointer = null
    this.dirty = true
    this.setHover(null)
  }

  private wheel = (e: WheelEvent) => {
    e.preventDefault()
    this.zoomBy(Math.exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 30 : 1), -120, 120) * 0.0016))
    this.touchNow()
  }

  private zoomBy(f: number) {
    this.setFocal(this.mm[this.lens] * f)
  }

  private key = (e: KeyboardEvent) => {
    if (e.type === "keydown" && (e.key === "+" || e.key === "=" || e.key === "-")) return this.zoomBy(e.key === "-" ? 0.9 : 1.1)
    if (!e.key.startsWith("Arrow")) return
    e.preventDefault()
    if (e.type === "keydown") this.keys.add(e.key)
    else this.keys.delete(e.key)
    this.touchNow()
  }

  private blur = () => this.keys.clear()

  private setHover(id: number | null) {
    if (id === this.hover) return
    this.hover = id
    this.renderer.domElement.style.cursor = id === null ? "grab" : "pointer"
    this.dirty = true
  }

  /* ---------------------------------------------------------------- rings on the ground */

  private buildRings() {
    for (const p of this.place.points) {
      const g = new THREE.Group()
      const material = (opacity: number, color = 0xffffff) =>
        new THREE.ShaderMaterial({
          vertexShader: RING_VERTEX,
          fragmentShader: RING_FRAGMENT,
          uniforms: { ...this.shared, color: { value: new THREE.Color(color) }, opacity: { value: opacity } },
          transparent: true,
          depthTest: false,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      const shade = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.52, 64), material(0.28, 0x000000))
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.47, 64), material(0.95))
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.34, 48), material(0.18))
      shade.renderOrder = 1
      dot.renderOrder = 2
      ring.renderOrder = 3
      g.add(shade, dot, ring)
      g.children.forEach((o) => (o.frustumCulled = false))
      g.position.set(p.pos[0], p.pos[1], p.floor + 0.02)
      g.userData.id = p.id
      this.rings.add(g)
    }
  }

  /** Something nearer stands between here and a neighbour's ring. Those rings are drawn faintly: the glide still works. */
  private covered(p: Point) {
    const d = this.entries.get(this.current)?.depth
    if (!d) return false
    const o = this.point(this.current).pos
    const v = [p.pos[0] - o[0], p.pos[1] - o[1], p.floor + 0.05 - o[2]]
    const r = Math.hypot(v[0], v[1], v[2])
    const col = Math.floor(((Math.atan2(v[0], v[1]) / (2 * Math.PI) + 0.5) % 1) * d.w)
    const row = clamp(Math.floor((Math.acos(v[2] / r) / Math.PI) * d.h), 0, d.h - 1)
    return d.range[row * d.w + col] < 0.82 * r
  }

  private placeRings() {
    const eye = this.camera.position
    for (const g of this.rings.children) {
      const p = this.point(g.userData.id)
      const far = Math.hypot(p.pos[0] - eye.x, p.pos[1] - eye.y)
      g.visible = !this.move && p.id !== this.current && far <= REACH
      if (!g.visible) continue
      const hot = this.hover === p.id
      // far rings lie almost edge-on: let them grow a little so that they can be seen and hit
      g.scale.setScalar(clamp(far / 7, 1, 2.6) * (hot ? 1.18 : 1))
      // and tip towards the eye, so that no ring shrinks to a line
      const down = Math.atan2(eye.z - g.position.z, far)
      const side = this.side.set(p.pos[1] - eye.y, eye.x - p.pos[0], 0).normalize()
      g.quaternion.setFromAxisAngle(side, Math.max(0, 13 * DEG - down))
      const fade = this.covered(p) ? 0.4 : 1
      const [shade, dot, ring] = g.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[]
      shade.material.uniforms.opacity.value = 0.3 * fade
      dot.material.uniforms.opacity.value = (hot ? 0.5 : 0.18) * fade
      ring.material.uniforms.opacity.value = 0.95 * fade
    }
  }

  private hit(clientX: number, clientY: number) {
    if (this.move) return null
    const box = this.host.getBoundingClientRect()
    let best: number | null = null
    let score = this.small ? 34 : 26
    for (const g of this.rings.children) {
      if (!g.visible) continue
      const at = this.toScreen(g.position)
      const edge = this.toScreen(this.side.copy(this.camera.position).sub(g.position).cross(this.camera.up).setLength(0.5 * g.scale.x).add(g.position))
      if (!at || !edge) continue
      const size = Math.hypot(edge.x - at.x, edge.y - at.y)
      const d = Math.max(0, Math.abs(clientX - box.left - at.x) - size) + Math.max(0, Math.abs(clientY - box.top - at.y) - size * 0.4)
      if (d < score) {
        score = d
        best = g.userData.id
      }
    }
    return best
  }

  /* ---------------------------------------------------------------- drawing */

  private resize() {
    const w = Math.max(1, this.host.clientWidth)
    const h = Math.max(1, this.host.clientHeight)
    this.renderer.setSize(w, h, false)
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    const k = this.small ? 0.75 : 1
    this.targets.forEach((t) => t.setSize(Math.round(size.x * k), Math.round(size.y * k)))
    this.camera.aspect = w / h
    this.optics()
    this.draw()
  }

  private get focalPixels() {
    return (this.mm[this.lens] * Math.hypot(this.host.clientWidth, this.host.clientHeight)) / DIAGONAL
  }

  private optics() {
    const f = Math.max(1, this.focalPixels)
    const span = this.shared.span.value.set(this.host.clientWidth / 2 / f, this.host.clientHeight / 2 / f)
    this.shared.lens.value = LENSES.findIndex((l) => l.id === this.lens)
    this.camera.fov = (2 * Math.atan(span.y)) / DEG
    this.camera.updateProjectionMatrix()
    this.dirty = true
    this.events.onView({ lens: this.lens, mm: this.mm[this.lens], across: Math.min(360, (2 * angleAt(this.lens, span.x)) / DEG) })
  }

  /** Where the lens puts a point of the world, in pixels from the top left. Null: not in front of it. */
  private toScreen(p: THREE.Vector3) {
    const v = p.clone().applyMatrix4(this.camera.matrixWorldInverse)
    const side = Math.hypot(v.x, v.y)
    const r = radiusAt(this.lens, Math.atan2(side, -v.z)) * this.focalPixels
    if (!Number.isFinite(r)) return null
    const k = side > 1e-6 ? r / side : 0
    return { x: this.host.clientWidth / 2 + v.x * k, y: this.host.clientHeight / 2 - v.y * k }
  }

  /** The reverse: direction in the world seen at a pixel. */
  private toRay(x: number, y: number) {
    const px = (x - this.host.clientWidth / 2) / this.focalPixels
    const py = (this.host.clientHeight / 2 - y) / this.focalPixels
    const r = Math.hypot(px, py)
    const t = angleAt(this.lens, r)
    const k = r > 1e-6 ? Math.sin(t) / r : 0
    return new THREE.Vector3(px * k, py * k, -Math.cos(t)).transformDirection(this.camera.matrixWorld)
  }

  /** Distance from the camera along a ray. During a glide: the first place where the ray passes behind the depth map of an end. */
  private measure(ray: THREE.Vector3) {
    const m = this.move
    const e = this.entries.get(m && (this.hold ?? (performance.now() - m.start) / m.duration) > 0.5 ? m.to : (m?.from ?? this.current))
    if (!e?.depth) return null
    const { w, h, range } = e.depth
    const read = (v: THREE.Vector3) => {
      const col = Math.floor((Math.atan2(v.x, v.y) / (2 * Math.PI) + 0.5) * w) % w
      return range[clamp(Math.floor((Math.acos(clamp(v.z / v.length(), -1, 1)) / Math.PI) * h), 0, h - 1) * w + col]
    }
    const offset = this.camera.position.clone().sub(new THREE.Vector3(...e.point.pos))
    if (offset.length() < 1e-3) {
      const d = read(ray)
      return d < SKY ? d : null
    }
    const behind = (d: number) => {
      const v = offset.clone().addScaledVector(ray, d)
      return v.length() >= read(v)
    }
    for (let a = 0.3, b = 0.3; b < SKY; a = b) {
      b *= 1.04
      if (!behind(b)) continue
      for (let i = 0; i < 6; i++) {
        const c = (a + b) / 2
        if (behind(c)) b = c
        else a = c
      }
      return b
    }
    return null
  }

  private probe() {
    if (!this.showDepth) {
      if (this.probed) this.events.onProbe(null)
      this.probed = false
      return
    }
    const box = this.host.getBoundingClientRect()
    const centre = this.small || !this.pointer
    const x = centre ? box.width / 2 : this.pointer!.x - box.left
    const y = centre ? box.height / 2 : this.pointer!.y - box.top
    this.probed = true
    this.events.onProbe({ x, y, metres: this.measure(this.toRay(x, y)), centre })
  }

  private picture(id: number, light: string) {
    const t = this.entries.get(id)?.textures.get(light)
    return t?.full ?? t?.small ?? this.blank
  }

  private tick = (now: number) => {
    if (this.dead) return
    this.frame = requestAnimationFrame(this.tick)
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    if (this.keys.size) {
      const s = 60 * dt
      const on = (k: string) => (this.keys.has(k) ? s : 0)
      this.look(on("ArrowRight") - on("ArrowLeft"), on("ArrowUp") - on("ArrowDown"))
    }
    if (!this.pointers.size && (Math.abs(this.spin.yaw) > 0.5 || Math.abs(this.spin.pitch) > 0.5)) {
      this.look(this.spin.yaw * dt, this.spin.pitch * dt)
      const f = Math.exp(-4.5 * dt)
      this.spin.yaw *= f
      this.spin.pitch *= f
    }
    if (this.move && this.hold === null && now - this.move.start >= this.move.duration) this.finish()
    if (this.dirty || this.move) this.draw()
  }

  private draw() {
    this.dirty = false
    const m = this.move
    const t = m ? (this.hold ?? clamp((performance.now() - m.start) / m.duration, 0, 1)) : 0
    const at = this.point(m ? m.from : this.current).pos
    const to = this.point(m ? m.to : this.current).pos
    const s = m?.glide ? smooth(t) : 0
    this.camera.position.set(at[0] + (to[0] - at[0]) * s, at[1] + (to[1] - at[1]) * s, at[2] + (to[2] - at[2]) * s)
    const a = this.yaw * DEG
    const e = this.pitch * DEG
    const u = this.quad.material.uniforms
    u.ahead.value.set(Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e))
    u.right.value.set(Math.cos(a), -Math.sin(a), 0)
    u.up.value.crossVectors(u.right.value, u.ahead.value)
    this.camera.lookAt(u.ahead.value.clone().add(this.camera.position))
    this.camera.updateMatrixWorld()

    u.panoA.value = this.picture(m ? m.from : this.current, m ? m.fromLight : this.light)
    u.panoB.value = m ? this.picture(m.to, this.light) : this.blank
    u.mixB.value = m ? (m.glide ? smooth(clamp((t - 0.12) / 0.76, 0, 1)) : smooth(t)) : 0
    u.turnB.value = m ? m.turn * DEG : 0
    const tint = (light: string) => this.place.lights.find((l) => l.id === light)!.fog.map((c) => c / 255) as [number, number, number]
    u.tintA.value.set(...tint(m ? m.fromLight : this.light))
    u.tintB.value.set(...tint(this.light))
    const depths = [this.entries.get(m ? m.from : this.current)?.fine, m ? this.entries.get(m.to)?.fine : undefined]
    u.hasA.value = !!depths[0]
    u.hasB.value = !!depths[1]
    u.depthA.value = depths[0] ?? this.blank
    u.depthB.value = depths[1] ?? this.blank
    this.shared.showDepth.value = this.showDepth
    this.shared.fog.value = this.fog > 0 ? 3.9 / visibility(this.fog) : 0
    u.moving.value = false
    if (m?.glide) {
      const ends = [this.entries.get(m.from)?.mesh, this.entries.get(m.to)?.mesh]
      const pictures = [u.panoA.value, u.panoB.value]
      if (ends[0] && ends[1]) {
        ends.forEach((mesh, k) => {
          mesh!.material.uniforms.map.value = pictures[k]
          mesh!.material.uniforms.tint.value.copy(k ? u.tintB.value : u.tintA.value)
          this.renderer.setRenderTarget(this.targets[k])
          this.renderer.clear()
          this.renderer.render(mesh!, this.camera)
        })
        this.renderer.setRenderTarget(null)
        u.moving.value = true
      }
    }
    this.renderer.clear()
    this.renderer.render(this.quad, this.flat)
    this.placeRings()
    this.renderer.render(this.rings, this.camera)
    this.probe()
  }
}

/** Sphere pushed out to the measured distances, without the triangles that bridge a jump in depth. */
function drape(depth: { w: number; h: number; range: Float32Array }, step: number) {
  const { w, h, range } = depth
  const cols = Math.floor(w / step)
  const rows = Math.floor(h / step)
  const position = new Float32Array((cols + 1) * rows * 3)
  const uv = new Float32Array((cols + 1) * rows * 2)
  const near = new Float32Array((cols + 1) * rows) // inverse distance
  for (let j = 0; j < rows; j++) {
    const row = Math.min(h - 1, j * step + (step >> 1))
    const polar = ((row + 0.5) / h) * Math.PI
    for (let i = 0; i <= cols; i++) {
      const col = i * step + (step >> 1)
      const az = ((col + 0.5) / w - 0.5) * 2 * Math.PI
      const r = range[row * w + (col % w)]
      const k = j * (cols + 1) + i
      position[3 * k] = r * Math.sin(polar) * Math.sin(az)
      position[3 * k + 1] = r * Math.sin(polar) * Math.cos(az)
      position[3 * k + 2] = r * Math.cos(polar)
      uv[2 * k] = (col + 0.5) / w
      uv[2 * k + 1] = (row + 0.5) / h
      near[k] = 1 / r
    }
  }
  // On any plane at least h metres away the inverse distance changes by at most angle / h. More is a jump.
  const cell = (Math.PI / rows) * 1.25
  const index = new Uint32Array(cols * (rows - 1) * 6)
  let n = 0
  const add = (a: number, b: number, c: number) => {
    const lo = Math.min(near[a], near[b], near[c])
    const hi = Math.max(near[a], near[b], near[c])
    // anything against the sky is a jump too, however far away it is
    if ((hi - lo > cell && hi > 1.06 * lo) || (lo < 1.01 / SKY && hi > 1.3 * lo)) return
    index[n++] = a
    index[n++] = b
    index[n++] = c
  }
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i
      const c = a + cols + 1
      add(a, c, a + 1)
      add(a + 1, c, c + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(position, 3))
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2))
  g.setIndex(new THREE.BufferAttribute(index.slice(0, n), 1))
  return g
}
