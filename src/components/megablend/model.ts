import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js"
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js"

import { MEDIA_URL, type Model, type Place } from "./config"

/*
 * A place as a real model: a light mesh with the scene's own light baked into its textures. Three draws:
 *
 *   page0..n   the building, one mesh per texture page; water0..n the water in it
 *   land       hills. They and the sky are painted by one 360° picture, projected from the point `center`
 *   solid      trunks and houses, colour per vertex; cards: leaves of the near trees; forest: far trees as pictures from 24 sides
 *
 * World axes are those of the data: x east, y north, z up, metres. Nothing is drawn while nothing changes.
 */

const DEG = Math.PI / 180
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180

export type Surface = "textured" | "clay" | "wireframe"
export type Travel = "orbit" | "fly"

export type ModelEvents = {
  /** bytes so far, bytes in all */
  onProgress: (loaded: number, total: number) => void
  onReady: () => void
  onError: (message: string) => void
  onInteract: () => void
  onMoved: (moved: boolean) => void
}

const SKY_GLSL = /* glsl */ `
  uniform sampler2D sky;
  vec3 skyAt(vec3 d) {
    d = normalize(d);
    float u = atan(d.x, d.y) / 6.283185307 + 0.5, v = acos(clamp(d.z, -1.0, 1.0)) / 3.141592654;
    // of the two ways to count round the circle take the one without a jump here, or a seam of blurred pixels shows
    float a = fract(u), b = fract(u + 0.5) - 0.5;
    return texture2D(sky, vec2(fwidth(a) < fwidth(b) + 1e-6 ? a : b, v)).rgb;
  }
`
const WORLD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`
/** Fine grain close by, where the baked pixels (about 1 cm) would look soft: one small tile laid on the main plane. */
const PAGE_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  uniform sampler2D map, grain;
  uniform float grainy;
  void main() {
    vec3 c = texture2D(map, vUv).rgb;
    vec3 n = abs(cross(dFdx(vWorld), dFdy(vWorld)));
    vec2 p = n.z > max(n.x, n.y) ? vWorld.xy : n.x > n.y ? vWorld.yz : vWorld.xz;
    float near = grainy * smoothstep(9.0, 2.0, distance(vWorld, cameraPosition));
    if (near > 0.0) c *= 1.0 + near * (texture2D(grain, p * 0.9).r + texture2D(grain, p * 3.1).r - 1.0) * 0.42;
    gl_FragColor = vec4(c, 1.0);
  }
`
const WATER_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  uniform sampler2D map, grain;
  uniform float grainy;
  ${SKY_GLSL}
  void main() {
    vec3 c = texture2D(map, vUv).rgb;
    vec3 d = normalize(vWorld - cameraPosition);
    vec2 w = (texture2D(grain, vWorld.xy * 0.13).rg + texture2D(grain, vWorld.yx * 0.31).rg - 1.0) * 0.05;
    vec3 r = reflect(d, normalize(vec3(w, 1.0)));
    float f = 0.02 + 0.98 * pow(1.0 - clamp(-d.z, 0.0, 1.0), 5.0);
    r.z = abs(r.z) + 0.02;
    gl_FragColor = vec4(mix(c, skyAt(r), grainy * f), 1.0);
  }
`
/** Open water: the picture from above for the bed, a mirror image drawn at half size, small waves that move. Towards the rim it runs over into the 360° picture. */
const RIVER_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  uniform sampler2D map, grain, mirror;
  uniform mat4 mirrorMatrix;
  uniform float time, rim;
  uniform vec3 center;
  uniform bool plain;
  ${SKY_GLSL}
  void main() {
    vec3 v = vWorld - cameraPosition;
    float far = length(v);
    vec3 d = v / far;
    vec2 p = vWorld.xy, flow = vec2(-0.9, -0.35) * time;
    vec2 w = texture2D(grain, (p + flow * 0.35) * 0.031).rg + texture2D(grain, (p.yx - flow.yx * 0.22) * 0.083).gr + texture2D(grain, (p + flow * 0.5) * 0.21).rg - 1.5;
    w *= 0.11 * smoothstep(260.0, 20.0, far) + 0.02;
    vec3 c = texture2D(map, vUv + w * 0.004).rgb;
    float f = 0.03 + 0.97 * pow(1.0 - clamp(dot(-d, normalize(vec3(w, 1.0))), 0.0, 1.0), 4.0);
    vec4 q = mirrorMatrix * vec4(vWorld + vec3(w * min(far, 60.0) * 0.06, 0.0), 1.0);
    vec2 s = q.xy / q.w;
    // small waves draw a mirror image out downwards
    vec3 r = 0.4 * texture2D(mirror, s).rgb;
    r += 0.2 * (texture2D(mirror, s + vec2(0.001, 0.004)).rgb + texture2D(mirror, s - vec2(0.001, 0.004)).rgb);
    r += 0.1 * (texture2D(mirror, s + vec2(-0.001, 0.009)).rgb + texture2D(mirror, s - vec2(-0.001, 0.009)).rgb);
    c = mix(c, r, clamp(f * 1.15, 0.0, 0.92));
    vec2 m = abs(p) / rim;
    float edge = smoothstep(0.72, 0.985, max(m.x, m.y));
    gl_FragColor = vec4(mix(c, plain ? vec3(0.60, 0.62, 0.64) : skyAt(vWorld - center), edge), 1.0);
  }
`
const LAND_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  uniform vec3 center;
  uniform bool plain;
  ${SKY_GLSL}
  void main() {
    if (plain) {
      vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      vec3 c = vec3(0.60, 0.59, 0.57) * (0.62 + 0.42 * abs(dot(n, normalize(vec3(-0.6, -0.45, 0.65)))));
      gl_FragColor = vec4(mix(c, vec3(0.80, 0.82, 0.84), smoothstep(150.0, 2300.0, distance(vWorld, cameraPosition))), 1.0);
    } else gl_FragColor = vec4(skyAt(vWorld - center), 1.0);
  }
`
const SKY_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  uniform vec3 center;
  uniform bool plain;
  ${SKY_GLSL}
  void main() {
    vec3 d = vWorld - center;
    gl_FragColor = vec4(plain ? mix(vec3(0.80, 0.82, 0.84), vec3(0.56, 0.62, 0.69), smoothstep(0.0, 0.7, normalize(d).z)) : skyAt(d), 1.0);
  }
`
const SOLID_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  void main() {
    vUv = uv;
    vColor = color.rgb;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const GREY = "vec3(dot(c, vec3(0.3, 0.6, 0.1)) * 0.75 + 0.22)"
const SOLID_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  uniform bool plain;
  void main() {
    vec3 c = vColor;
    gl_FragColor = vec4(plain ? ${GREY} : c, 1.0);
  }
`
const LEAF_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  uniform sampler2D map;
  uniform bool plain;
  uniform float cut;
  void main() {
    vec4 t = texture2D(map, vUv);
    // smaller mip levels wash the leaves out: raise their coverage again, and keep the edge one pixel wide
    vec2 e = fwidth(vUv) * vec2(textureSize(map, 0));
    float a = t.a * (1.0 + 0.28 * max(0.0, log2(max(e.x, e.y))));
    a = clamp((a - cut) / max(fwidth(a), 0.02) + 0.5, 0.0, 1.0);
    if (a < 0.1) discard;
    vec3 c = t.rgb * vColor;
    gl_FragColor = vec4(plain ? ${GREY} : c, a);
  }
`
const FOREST_VERTEX = /* glsl */ `
  attribute vec3 at;
  attribute vec2 kind; // half size in metres, row pair in the picture
  uniform float rows;
  varying vec2 vUv;
  varying vec3 vColor;
  void main() {
    vec3 d = normalize(cameraPosition - at);
    float side = mod(floor(atan(d.x, d.y) / 0.785398163 + 0.5), 8.0);
    float up = degrees(asin(clamp(d.z, -1.0, 1.0)));
    float k = side + 8.0 * (up < 19.0 ? 0.0 : up < 45.0 ? 1.0 : 2.0);
    vec3 x = normalize(vec3(-d.y, d.x, 0.0)), y = cross(d, x);
    vec2 cell = vec2(mod(k, 12.0), kind.y * 2.0 + floor(k / 12.0));
    vUv = (cell + vec2(position.x, -position.y) * 0.495 + 0.5) / vec2(12.0, rows);
    vColor = vec3(1.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(at + (x * position.x + y * position.y) * kind.x, 1.0);
  }
`

/** Grey noise that repeats. */
function grainTexture() {
  const n = 256
  const v = new Float32Array(n * n * 2)
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let c = 0; c < 2; c++)
    for (const [cells, weight] of [[16, 0.2], [32, 0.25], [64, 0.3], [128, 0.3], [256, 0.35]]) {
      const g = Float32Array.from({ length: cells * cells }, random)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const u = (x * cells) / n, w = (y * cells) / n
          const i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j
          const at = (p: number, q: number) => g[(q % cells) * cells + (p % cells)]
          v[(y * n + x) * 2 + c] += weight * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b - 0.5)
        }
    }
  const data = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) data.set([255 * clamp(0.5 + v[i * 2], 0, 1), 255 * clamp(0.5 + v[i * 2 + 1], 0, 1), 0, 255], i * 4)
  const t = new THREE.DataTexture(data, n, n)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

type Pose = { target: THREE.Vector3; yaw: number; pitch: number; dist: number }
type Page = { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; index: number }

export class ModelEngine {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(45, 1, 0.12, 30000)
  private ktx: KTX2Loader
  private pages: Page[] = []
  private lit = new Map<number, THREE.Texture>()
  private clay = new Map<number, THREE.Texture>()
  private clayJob: Promise<void> | null = null
  private lines = new THREE.Group()
  private forest: THREE.Mesh | null = null
  private free: Uint8Array | null = null
  /** open water with its mirror image, at places that have some */
  private river: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null
  private mirror: THREE.WebGLRenderTarget | null = null
  private mirrorCamera = new THREE.PerspectiveCamera()
  private awake = 0
  private clock = 0
  private drawn = 0
  private readonly still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  private surface: Surface = "textured"
  private travel: Travel = "orbit"
  private shared: Record<string, THREE.IUniform>
  private model: Model
  /** where the camera should be, and where it is on its way there */
  private goal: Pose
  private now: Pose
  private eye = new THREE.Vector3()
  private speed = new THREE.Vector3()
  private look = { yaw: 0, pitch: 0 }
  private keys = new Set<string>()
  private pointers = new Map<number, { x: number; y: number; pan: boolean }>()
  private pinch = 0
  private frame = 0
  private last = 0
  private dirty = true
  private dead = false
  private slow = 0
  private ratio: number
  private abort = new AbortController()
  private resizer: ResizeObserver
  private readonly small: boolean

  constructor(
    private host: HTMLElement,
    private place: Place & { model: Model },
    private events: ModelEvents,
  ) {
    this.model = place.model
    this.small = Math.min(window.innerWidth, window.innerHeight) < 600 || window.matchMedia("(pointer: coarse)").matches
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" })
    this.ratio = Math.min(window.devicePixelRatio, this.small ? 2 : 1.75)
    this.renderer.setPixelRatio(this.ratio)
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace // the baked pictures are finished: pass them through
    const canvas = this.renderer.domElement
    canvas.className = "absolute inset-0 h-full w-full touch-none select-none outline-none"
    canvas.tabIndex = 0
    canvas.setAttribute("aria-label", `3D model of ${place.name}. Drag to turn it, scroll to zoom, arrow keys to move.`)
    host.appendChild(canvas)
    this.ktx = new KTX2Loader().setTranscoderPath(`${MEDIA_URL}/basis/`).detectSupport(this.renderer)
    this.shared = { sky: { value: null }, center: { value: new THREE.Vector3(...this.model.center) }, plain: { value: false }, grain: { value: grainTexture() }, grainy: { value: 1 } }
    this.goal = this.start()
    this.now = this.start()

    canvas.addEventListener("pointerdown", this.down)
    canvas.addEventListener("pointermove", this.moved)
    canvas.addEventListener("pointerup", this.lift)
    canvas.addEventListener("pointercancel", this.lift)
    canvas.addEventListener("wheel", this.wheel, { passive: false })
    canvas.addEventListener("contextmenu", this.menu)
    canvas.addEventListener("keydown", this.key)
    canvas.addEventListener("keyup", this.key)
    canvas.addEventListener("blur", this.blur)
    canvas.addEventListener("webglcontextlost", this.lost)
    this.resizer = new ResizeObserver(() => this.resize())
    this.resizer.observe(host)
    this.resize()
    canvas.focus({ preventScroll: true })
    void this.load().catch((e) => {
      if (this.dead) return
      console.error(e)
      this.events.onError("The 3D model could not be loaded.")
    })
  }

  dispose() {
    this.dead = true
    this.abort.abort()
    cancelAnimationFrame(this.frame)
    this.resizer.disconnect()
    const seen = new Set<{ dispose: () => void }>([...this.lit.values(), ...this.clay.values(), this.shared.grain.value])
    if (this.shared.sky.value) seen.add(this.shared.sky.value)
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
      if (m.geometry) seen.add(m.geometry)
      if (m.material) {
        seen.add(m.material)
        if (m.material.uniforms?.map?.value) seen.add(m.material.uniforms.map.value)
      }
    })
    seen.forEach((x) => x.dispose())
    this.scene.clear()
    this.mirror?.dispose()
    this.ktx.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }

  /* ---------------------------------------------------------------- loading */

  private async load() {
    const { files, pages } = this.model
    // without packed textures every picture would take four to eight times the memory
    const packed = ["WEBGL_compressed_texture_astc", "EXT_texture_compression_bptc", "WEBGL_compressed_texture_etc", "WEBGL_compressed_texture_s3tc"].some((x) => this.renderer.extensions.has(x))
    const small = this.small || !packed || this.renderer.capabilities.maxTextureSize < 8192
    const end = small ? "_s" : ""
    const names = ["scene.glb", "free.bin", "spray.ktx2", "tree.ktx2", `sky${end}.ktx2`, ...Array.from({ length: pages }, (_, i) => `page${i}${end}.ktx2`)]
    const total = names.reduce((s, n) => s + (files[n] ?? 0), 0)
    let loaded = 0
    const data = new Map<string, ArrayBuffer>()
    await Promise.all(
      names.map(async (n) => {
        data.set(
          n,
          await this.fetch(n, (bytes) => {
            loaded += bytes
            this.events.onProgress(Math.min(loaded, total), total)
          }),
        )
      }),
    )
    const texture = async (n: string) => this.texture(data.get(n)!)
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.get("scene.glb")!, "")
    this.free = new Uint8Array(data.get("free.bin")!)
    const [spray, tree, sky] = await Promise.all([texture("spray.ktx2"), texture("tree.ktx2"), texture(`sky${end}.ktx2`)])
    sky.wrapS = THREE.RepeatWrapping
    this.shared.sky.value = sky
    for (let i = 0; i < pages; i++) this.lit.set(i, await texture(`page${i}${end}.ktx2`))
    if (this.dead) return
    this.build(gltf.scene, spray, tree)
    // compile and upload before the first picture, so that the start does not stutter
    this.place3d(this.now)
    await this.renderer.compileAsync(this.scene, this.camera)
    if (this.dead) return
    this.draw()
    this.events.onReady()
    this.frame = requestAnimationFrame(this.tick)
  }

  private async fetch(name: string, onBytes?: (n: number) => void) {
    const r = await fetch(`${MEDIA_URL}/${this.place.id}/3d/${name}`, { signal: this.abort.signal })
    if (!r.ok || !r.body) throw new Error(`${r.status} for ${name}`)
    const reader = r.body.getReader()
    const parts: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      size += value.length
      onBytes?.(value.length)
    }
    const all = new Uint8Array(size)
    let at = 0
    for (const p of parts) {
      all.set(p, at)
      at += p.length
    }
    return all.buffer
  }

  private texture(data: ArrayBuffer) {
    return new Promise<THREE.CompressedTexture>((done, fail) =>
      this.ktx.parse(
        data,
        (t) => {
          t.colorSpace = THREE.NoColorSpace
          t.anisotropy = Math.min(this.small ? 4 : 8, this.renderer.capabilities.getMaxAnisotropy())
          t.needsUpdate = true
          done(t)
        },
        fail,
      ),
    )
  }

  private build(source: THREE.Object3D, spray: THREE.Texture, tree: THREE.Texture) {
    const u = this.shared
    const meshes: THREE.Object3D[] = []
    source.updateMatrixWorld(true)
    source.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) meshes.push(o)
    })
    for (const o of meshes as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      const name = o.name.replace(/_\d+$/, "")
      const n = Number(/^(?:page|water)(\d+)$/.exec(name)?.[1] ?? -1)
      const matrix = o.matrixWorld.clone()
      const g = o.geometry
      let mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
      if (n >= 0) {
        const water = name.startsWith("water")
        const uniforms: Record<string, THREE.IUniform> = { map: { value: this.lit.get(n) }, grain: u.grain, grainy: u.grainy }
        const river = water ? this.model.river : undefined
        if (water) uniforms.sky = u.sky
        if (river) {
          this.mirror = new THREE.WebGLRenderTarget(4, 4, { samples: this.small ? 0 : 4 })
          Object.assign(uniforms, { center: u.center, plain: u.plain, mirror: { value: this.mirror.texture }, mirrorMatrix: { value: new THREE.Matrix4() }, time: { value: 0 }, rim: { value: river } })
        }
        mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: WORLD_VERTEX, fragmentShader: river ? RIVER_FRAGMENT : water ? WATER_FRAGMENT : PAGE_FRAGMENT, uniforms }))
        if (river) this.river = mesh
        // lines of the wireframe lie on the faces
        mesh.material.polygonOffset = true
        mesh.material.polygonOffsetFactor = mesh.material.polygonOffsetUnits = 1
        this.pages.push({ mesh, index: n })
      } else if (name === "land") {
        mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: WORLD_VERTEX, fragmentShader: LAND_FRAGMENT, uniforms: { sky: u.sky, center: u.center, plain: u.plain } }))
        mesh.renderOrder = 2
      } else if (name === "solid") {
        mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: SOLID_VERTEX, fragmentShader: SOLID_FRAGMENT, uniforms: { plain: u.plain }, vertexColors: true, side: THREE.DoubleSide }))
      } else if (name === "cards") {
        const m = this.leaves(SOLID_VERTEX.replace("vColor = color.rgb", "vColor = color.rgb * 2.0"), spray, 0.42)
        m.vertexColors = true
        mesh = new THREE.Mesh(g, m)
        mesh.renderOrder = 1
      } else if (name === "forest") {
        const points = g.getAttribute("position")
        const kinds = g.getAttribute("uv")
        const count = points.count
        const at = new Float32Array(count * 3)
        const kind = new Float32Array(count * 2)
        const p = new THREE.Vector3()
        for (let i = 0; i < count; i++) {
          p.fromBufferAttribute(points, i).applyMatrix4(matrix).toArray(at, i * 3)
          kind[i * 2] = kinds.getX(i) * 16
          kind[i * 2 + 1] = Math.round(kinds.getY(i) * 16)
        }
        const quad = new THREE.PlaneGeometry(2, 2)
        const inst = new THREE.InstancedBufferGeometry()
        inst.setIndex(quad.index)
        inst.setAttribute("position", quad.getAttribute("position"))
        inst.setAttribute("at", new THREE.InstancedBufferAttribute(at, 3))
        inst.setAttribute("kind", new THREE.InstancedBufferAttribute(kind, 2))
        inst.instanceCount = count
        const m = this.leaves(FOREST_VERTEX, tree, 0.42)
        m.uniforms.rows = { value: this.model.treeRows }
        mesh = new THREE.Mesh(inst, m)
        mesh.renderOrder = 1
        this.forest = mesh
        matrix.identity()
      } else continue
      mesh.name = name
      mesh.matrixAutoUpdate = false
      mesh.matrix.copy(matrix)
      mesh.frustumCulled = n >= 0
      this.scene.add(mesh)
    }
    const dome = new THREE.Mesh(new THREE.SphereGeometry(20000, 48, 24), new THREE.ShaderMaterial({ vertexShader: WORLD_VERTEX, fragmentShader: SKY_FRAGMENT, uniforms: { sky: u.sky, center: u.center, plain: u.plain }, side: THREE.BackSide, depthWrite: false }))
    dome.position.set(...this.model.center)
    dome.renderOrder = 3
    dome.frustumCulled = false
    this.scene.add(dome)
    this.lines.visible = false
    this.scene.add(this.lines)
    this.resize()
  }

  private leaves(vertexShader: string, map: THREE.Texture, cut: number) {
    return new THREE.ShaderMaterial({ vertexShader, fragmentShader: LEAF_FRAGMENT, uniforms: { map: { value: map }, plain: this.shared.plain, cut: { value: cut } }, side: THREE.DoubleSide, alphaToCoverage: true })
  }

  /** What is on the card: triangles, draw calls, bytes of textures. For the console and for tests. */
  get stats() {
    const bytes = (t: THREE.Texture | null) => ((t?.mipmaps ?? []) as { data: ArrayBufferView }[]).reduce((s, m) => s + m.data.byteLength, 0)
    const { triangles, calls } = this.renderer.info.render
    const textures = [this.shared.sky.value, ...this.lit.values(), ...this.clay.values()]
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material
      if ((o.name === "cards" || o.name === "forest") && m) textures.push(m.uniforms.map.value)
    })
    return { triangles, calls, textureMB: textures.reduce((s, t) => s + bytes(t), 0) / 1e6, ratio: this.ratio }
  }

  /* ---------------------------------------------------------------- surface */

  async setSurface(surface: Surface) {
    this.surface = surface
    if (surface !== "textured") {
      this.clayJob ??= Promise.all(
        Array.from({ length: this.model.pages }, async (_, i) => {
          this.clay.set(i, await this.texture(await this.fetch(`clay${i}.ktx2`)))
        }),
      ).then(
        () => undefined,
        (e) => {
          this.clayJob = null
          throw e
        },
      )
      await this.clayJob
      if (this.dead || this.surface !== surface) return
    }
    if (surface === "wireframe" && !this.lines.children.length) this.drawLines()
    const plain = surface !== "textured"
    this.shared.plain.value = plain
    this.shared.grainy.value = plain ? 0 : 1
    for (const p of this.pages) p.mesh.material.uniforms.map.value = (plain ? this.clay : this.lit).get(p.index)
    this.lines.visible = surface === "wireframe"
    if (this.forest) this.forest.visible = surface !== "wireframe"
    const cards = this.scene.getObjectByName("cards")
    if (cards) cards.visible = surface !== "wireframe"
    this.dirty = true
  }

  /** Every edge of every triangle, as it is in the file. */
  private drawLines() {
    this.scene.children.slice().forEach((o) => {
      if (!(o instanceof THREE.Mesh) || !/^(page|water|land|solid|cards)/.test(o.name)) return
      const index = o.geometry.index!.array
      const edges = new Set<number>()
      const n = o.geometry.getAttribute("position").count
      for (let i = 0; i < index.length; i += 3)
        for (let k = 0; k < 3; k++) {
          const a = index[i + k], b = index[i + ((k + 1) % 3)]
          edges.add(a < b ? a * n + b : b * n + a)
        }
      const pairs = new Uint32Array(edges.size * 2)
      let i = 0
      for (const e of edges) {
        pairs[i++] = Math.floor(e / n)
        pairs[i++] = e % n
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute("position", o.geometry.getAttribute("position"))
      g.setIndex(new THREE.BufferAttribute(pairs, 1))
      const building = /^(page|water)/.test(o.name)
      const line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: building ? 0x16324f : o.name === "cards" ? 0x3f7d4e : 0x5b6a78, transparent: true, opacity: building ? 0.5 : 0.28 }))
      line.matrixAutoUpdate = false
      line.matrix.copy(o.matrix)
      line.frustumCulled = false
      line.renderOrder = 4
      this.lines.add(line)
    })
  }

  /* ---------------------------------------------------------------- camera */

  private start(): Pose {
    const s = this.model.start
    return { target: new THREE.Vector3(...s.target), yaw: s.yaw, pitch: s.pitch, dist: s.dist }
  }

  reset() {
    this.setTravel("orbit")
    this.goal = this.start()
    this.goal.yaw = this.now.yaw + wrap(this.goal.yaw - this.now.yaw)
    this.wake()
  }

  setTravel(travel: Travel) {
    if (travel === this.travel) return
    this.travel = travel
    this.keys.clear()
    this.speed.set(0, 0, 0)
    if (travel === "fly") {
      const f = this.model.fly
      this.eye.copy(this.camera.position)
      this.look = { yaw: this.now.yaw + 180, pitch: -this.now.pitch }
      if (!this.open(this.eye)) {
        this.eye.set(...f.start)
        this.look = { yaw: f.yaw, pitch: 0 }
      }
    } else {
      // turn round the point in front of the camera
      const d = 14
      const ahead = this.ahead()
      this.goal = { target: this.eye.clone().addScaledVector(ahead, d), yaw: this.look.yaw - 180, pitch: -this.look.pitch, dist: d }
      this.limit(this.goal)
      this.now = { ...this.goal, target: this.goal.target.clone() }
    }
    this.renderer.domElement.focus({ preventScroll: true })
    this.wake()
  }

  private ahead() {
    const y = this.look.yaw * DEG, p = this.look.pitch * DEG
    return new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.cos(y) * Math.cos(p), Math.sin(p))
  }

  /** Is this spot in the air that can be reached from the court? */
  private open(p: THREE.Vector3) {
    const { origin, cell, size } = this.model.free
    const [x, y, z] = [p.x, p.y, p.z].map((v, i) => Math.floor((v - origin[i]) / cell))
    if (!this.free || x < 0 || y < 0 || z < 0 || x >= size[0] || y >= size[1] || z >= size[2]) return false
    const i = x + size[0] * (y + size[1] * z)
    return !!(this.free[i >> 3] & (1 << (i & 7)))
  }

  /** Far out the camera stays on the finished sides; close by it may turn freely. */
  private limit(p: Pose) {
    const { box, sides, dist } = this.model.limits
    p.target.set(clamp(p.target.x, box[0][0], box[1][0]), clamp(p.target.y, box[0][1], box[1][1]), clamp(p.target.z, box[0][2], box[1][2]))
    p.dist = clamp(p.dist, dist[0], dist[1])
    const middle = (sides[0] + sides[1]) / 2
    const room = (sides[1] - sides[0]) / 2 + 180 * clamp((24 - p.dist) / 12, 0, 1)
    if (room < 180) {
      const off = wrap(p.yaw - middle)
      if (Math.abs(off) > room) p.yaw += Math.sign(off) * room - off
    }
    // not under the ground
    const low = Math.asin(clamp((this.model.limits.low - p.target.z + p.dist * 0.04) / p.dist, -0.95, 0.95)) / DEG
    p.pitch = clamp(p.pitch, Math.max(low, -40), 88)
  }

  private place3d(p: Pose) {
    const y = p.yaw * DEG, e = p.pitch * DEG
    this.camera.position.set(Math.sin(y) * Math.cos(e), Math.cos(y) * Math.cos(e), Math.sin(e)).multiplyScalar(p.dist).add(p.target)
    this.aim(p.yaw + 180, -p.pitch)
  }

  private aim(yaw: number, pitch: number) {
    this.camera.rotation.set((90 + pitch) * DEG, 0, -yaw * DEG, "ZXY")
    this.camera.updateMatrixWorld()
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight
    if (!w || !h) return
    this.renderer.setPixelRatio(this.ratio)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    // hold about 55 degrees across the shorter side
    this.camera.fov = w > h ? 44 : (2 * Math.atan(Math.tan(27 * DEG) / Math.max(w / h, 0.5))) / DEG
    this.camera.updateProjectionMatrix()
    const k = this.ratio * (this.small ? 0.3 : 0.5)
    this.mirror?.setSize(Math.max(4, Math.round(w * k)), Math.max(4, Math.round(h * k)))
    this.dirty = true
  }

  /* ---------------------------------------------------------------- input */

  private wake() {
    this.events.onInteract()
    this.events.onMoved(true)
    this.dirty = true
  }

  private lost = () => {
    if (!this.dead) this.events.onError("The browser stopped the 3D view. Please go back to 360° and open it again.")
  }

  private menu = (e: Event) => e.preventDefault()

  private down = (e: PointerEvent) => {
    this.renderer.domElement.setPointerCapture(e.pointerId)
    this.renderer.domElement.focus({ preventScroll: true })
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey })
    this.pinch = 0
  }

  private moved = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    p.x = e.clientX
    p.y = e.clientY
    if (!dx && !dy) return
    const h = this.host.clientHeight
    if (this.travel === "fly") {
      const k = this.camera.fov / h
      this.look.yaw -= dx * k * 1.2
      this.look.pitch = clamp(this.look.pitch + dy * k * 1.2, -85, 85)
    } else if (this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()]
      const gap = Math.hypot(a.x - b.x, a.y - b.y)
      if (this.pinch) this.goal.dist *= this.pinch / gap
      this.pinch = gap
      this.pan(dx / 2, dy / 2)
    } else if (p.pan) this.pan(dx, dy)
    else {
      this.goal.yaw += (dx / h) * 200
      this.goal.pitch += (dy / h) * 130
    }
    this.limit(this.goal)
    this.wake()
  }

  /** Move the point looked at along the ground, as if it hung on the pointer. */
  private pan(dx: number, dy: number) {
    const k = (2 * Math.tan((this.camera.fov / 2) * DEG) * this.goal.dist) / this.host.clientHeight
    const y = this.goal.yaw * DEG
    const steep = Math.max(Math.sin(Math.abs(this.goal.pitch) * DEG), 0.35)
    const t = this.goal.target
    t.x += Math.cos(y) * dx * k - (Math.sin(y) * dy * k) / steep
    t.y += -Math.sin(y) * dx * k - (Math.cos(y) * dy * k) / steep
  }

  private lift = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId)
    this.pinch = 0
  }

  private wheel = (e: WheelEvent) => {
    e.preventDefault()
    const d = clamp(e.deltaY * (e.deltaMode === 1 ? 18 : 1), -160, 160)
    if (this.travel === "fly") this.step(this.ahead().multiplyScalar(-d * 0.012))
    else {
      const before = this.goal.dist
      this.goal.dist *= Math.exp(d * (e.ctrlKey ? 0.008 : 0.0016))
      this.limit(this.goal)
      // zooming in goes towards the pointer
      const k = 1 - this.goal.dist / before
      if (k > 0) {
        const r = this.renderer.domElement.getBoundingClientRect()
        this.pan(-(e.clientX - r.left - r.width / 2) * k, -(e.clientY - r.top - r.height / 2) * k)
        this.limit(this.goal)
      }
    }
    this.wake()
  }

  private key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (!/^(w|a|s|d|q|e|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Shift|\+|=|-)$/.test(k)) return
    if (e.type === "keyup") this.keys.delete(k)
    else {
      this.keys.add(k)
      this.wake()
    }
    if (k !== "Shift") e.preventDefault()
  }

  private blur = () => this.keys.clear()

  private step(by: THREE.Vector3) {
    // along each axis alone, so that the camera slides along walls
    for (const axis of ["x", "y", "z"] as const) {
      const before = this.eye[axis]
      this.eye[axis] += by[axis]
      if (!this.open(this.eye)) this.eye[axis] = before
    }
  }

  /* ---------------------------------------------------------------- frames */

  private tick = (t: number) => {
    if (this.dead) return
    this.frame = requestAnimationFrame(this.tick)
    const gap = t - this.last
    const dt = Math.min(gap / 1000, 0.05)
    this.last = t
    const on = (...k: string[]) => (k.some((x) => this.keys.has(x)) ? 1 : 0)
    const side = on("d", "ArrowRight") - on("a", "ArrowLeft")
    const front = on("w", "ArrowUp") - on("s", "ArrowDown")
    let moving = false
    if (this.travel === "fly") {
      const y = this.look.yaw * DEG
      const want = this.ahead().multiplyScalar(front).add(new THREE.Vector3(Math.cos(y) * side, -Math.sin(y) * side, on("e") - on("q")))
      if (want.lengthSq() > 1) want.normalize()
      want.multiplyScalar(this.keys.has("Shift") ? 11 : 4)
      this.speed.lerp(want, 1 - Math.exp(-dt * 9))
      moving = this.speed.lengthSq() > 1e-4
      if (moving) {
        this.step(this.speed.clone().multiplyScalar(dt))
        this.dirty = true
      }
      if (this.dirty) {
        this.camera.position.copy(this.eye)
        this.aim(this.look.yaw, this.look.pitch)
      }
    } else {
      const g = this.goal, n = this.now
      if (side || front) {
        g.yaw += side * dt * -45
        g.pitch += front * dt * 35
        this.limit(g)
      }
      const zoom = on("-") - on("+", "=")
      if (zoom) {
        g.dist *= Math.exp(zoom * dt * 1.2)
        this.limit(g)
      }
      const k = 1 - Math.exp(-dt * 12)
      const off = Math.abs(g.yaw - n.yaw) + Math.abs(g.pitch - n.pitch) + Math.abs(Math.log(g.dist / n.dist)) * 50 + g.target.distanceTo(n.target) * 4
      if (off > 0.02) {
        n.yaw += (g.yaw - n.yaw) * k
        n.pitch += (g.pitch - n.pitch) * k
        n.dist *= Math.pow(g.dist / n.dist, k)
        n.target.lerp(g.target, k)
        this.dirty = moving = true
      }
      if (this.dirty) this.place3d(n)
    }
    // the river runs on for a while after the last touch, at half the rate, and then comes to rest
    let runs = false
    if (this.river && !this.still) {
      if (this.dirty) this.awake = t
      const ease = clamp((25000 - (t - this.awake)) / 4000, 0, 1)
      this.clock += dt * ease
      this.river.material.uniforms.time.value = this.clock
      runs = ease > 0 && t - this.drawn > 30
    }
    if (!this.dirty && !runs) {
      this.slow = 0
      return
    }
    const turned = this.dirty
    this.dirty = false
    this.drawn = t
    this.draw(turned)
    // a device that cannot keep up gets fewer pixels, not fewer pictures per second
    if (moving && gap < 200) {
      this.slow = this.slow * 0.94 + gap * 0.06
      if (this.slow > 26 && this.ratio > 0.8) {
        this.ratio = Math.max(0.75, this.ratio * 0.85)
        this.slow = 0
        this.resize()
      }
    }
  }

  private draw(turned = true) {
    if (this.river && this.mirror && turned) this.reflect(this.river, this.mirror)
    this.renderer.render(this.scene, this.camera)
  }

  /** The scene as the water shows it: seen from under its surface (z = 0), without what lies below. */
  private reflect(river: THREE.Mesh, target: THREE.WebGLRenderTarget) {
    const c = this.camera, m = this.mirrorCamera
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion)
    m.position.set(c.position.x, c.position.y, -c.position.z)
    // turned upside down, so that faces do not become their own backs
    m.up.set(-up.x, -up.y, up.z)
    m.lookAt(m.position.x + ahead.x, m.position.y + ahead.y, m.position.z - ahead.z)
    m.updateMatrixWorld()
    m.projectionMatrix.copy(c.projectionMatrix)
    this.river!.material.uniforms.mirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse)
    // the near plane is laid on the water
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0.03).applyMatrix4(m.matrixWorldInverse)
    const e = m.projectionMatrix.elements
    const k = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
    const q = new THREE.Vector4((Math.sign(k.x) + e[8]) / e[0], (Math.sign(k.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14])
    k.multiplyScalar(2 / k.dot(q))
    e[2] = k.x
    e[6] = k.y
    e[10] = k.z + 1
    e[14] = k.w
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert()
    const lines = this.lines.visible, trees = this.forest?.visible ?? false
    river.visible = this.lines.visible = false
    // the far trees are the dearest part of the picture and hardly show in the water of a phone
    if (this.forest) this.forest.visible = trees && !this.small
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, m)
    this.renderer.setRenderTarget(null)
    river.visible = true
    if (this.forest) this.forest.visible = trees
    this.lines.visible = lines
  }

  /** For tests and stills: put the camera at once. */
  pose(p: Partial<{ target: [number, number, number]; yaw: number; pitch: number; dist: number }>) {
    if (p.target) this.goal.target.set(...p.target)
    if (p.yaw !== undefined) this.goal.yaw = p.yaw
    if (p.pitch !== undefined) this.goal.pitch = p.pitch
    if (p.dist !== undefined) this.goal.dist = p.dist
    this.limit(this.goal)
    this.now = { ...this.goal, target: this.goal.target.clone() }
    this.dirty = true
  }
}
