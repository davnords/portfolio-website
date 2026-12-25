/*
 * Lenses and the depth palette, shared by the shaders, the pointer and the legend.
 *
 * Image positions are in units of the focal length, from the centre of the view. A lens says how far off the axis a ray at
 * angle t lands: normal r = tan t; wide tan t = r / (1 - BARREL r^2), the usual division model of barrel distortion;
 * fisheye r = t (equidistant).
 */

export type LensId = "normal" | "wide" | "fisheye"

/** mm: focal length a lens starts with. Null: the framing of the place's main view. */
export const LENSES: { id: LensId; name: string; mm: number | null }[] = [
  { id: "normal", name: "Normal", mm: null },
  { id: "wide", name: "Wide", mm: 16 },
  { id: "fisheye", name: "Fisheye", mm: 14 },
]

export const SHORTEST = 14
/** Beyond this one picture pixel covers more than three on the screen. */
export const LONGEST = 50
/** Diagonal of a full-frame sensor (mm). Focal lengths compare diagonals, so they hold for any window shape. */
export const DIAGONAL = 43.27
export const BARREL = 0.14

/** Angle off the axis (radians) at image radius r. */
export function angleAt(lens: LensId, r: number) {
  if (lens === "normal") return Math.atan(r)
  return lens === "wide" ? Math.atan2(r, 1 - BARREL * r * r) : r
}

/** Image radius of a ray at angle t. Infinite where the lens cannot see. */
export function radiusAt(lens: LensId, t: number) {
  const s = Math.sin(t)
  const c = Math.cos(t)
  if (lens === "normal") return c > 0.01 ? s / c : Infinity
  return lens === "wide" ? (2 * s) / (c + Math.sqrt(c * c + 4 * BARREL * s * s)) : t
}

export const LENS_GLSL = /* glsl */ `
  uniform int lens;
  uniform vec2 span; // half the view in focal lengths
  const float BARREL = ${BARREL};
  /** Ray through an image position, camera axes: x right, y up, z ahead. */
  vec3 rayAt(vec2 p) {
    float r = length(p);
    if (lens == 0 || r < 1e-6) return normalize(vec3(p, 1.0));
    float t = lens == 1 ? atan(r, 1.0 - BARREL * r * r) : r;
    return vec3(p / r * sin(t), cos(t));
  }
  /** Clip position of a point in view space, z backwards as in three.js. */
  vec4 through(vec3 v) {
    if (lens == 0) return projectionMatrix * vec4(v, 1.0);
    float side = length(v.xy), far = length(v), t = atan(side, -v.z);
    float r = lens == 1 ? 2.0 * sin(t) / (cos(t) + sqrt(cos(t) * cos(t) + 4.0 * BARREL * sin(t) * sin(t))) : t;
    vec2 p = side > 1e-6 ? v.xy / side * r : vec2(0.0);
    // what lies behind is clipped, or triangles across the back would cover the view
    return vec4(p / span, t > 2.6 ? 2.0 : 1.0 - 0.16 / max(far, 1e-4), 1.0);
  }
`

/** Viridis, near to far: even steps in distance (log scale) look like even steps in colour. */
const VIRIDIS = [
  [253, 231, 37],
  [170, 220, 50],
  [93, 201, 99],
  [39, 173, 129],
  [33, 145, 140],
  [44, 114, 142],
  [59, 82, 139],
  [71, 45, 123],
  [68, 1, 84],
]
export const PALETTE_CSS = `linear-gradient(to right, ${VIRIDIS.map((c) => `rgb(${c.join(" ")})`).join(", ")})`
export const SKY_GREY = 150

export function paletteBytes(n = 256) {
  const out = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * (VIRIDIS.length - 1)
    const k = Math.min(VIRIDIS.length - 2, Math.floor(x))
    for (let c = 0; c < 3; c++) out[4 * i + c] = Math.round(VIRIDIS[k][c] + (VIRIDIS[k + 1][c] - VIRIDIS[k][c]) * (x - k))
    out[4 * i + 3] = 255
  }
  return out
}

/** Round metre marks for the legend between near and far, with their place from 0 to 1. */
export function marks([near, far]: [number, number]) {
  const at = (m: number) => Math.log(m / near) / Math.log(far / near)
  const all = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].filter((m) => at(m) > 0.04 && at(m) < 0.96)
  const step = Math.ceil(all.length / 6)
  return all.filter((_, i) => i % step === 0).map((m) => ({ m, at: at(m) }))
}

export const metres = (m: number) => (m < 10 ? `${m.toFixed(1)} m` : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`)

/** How far one can see at a fog setting from 0 (none) to 1. */
export const visibility = (fog: number) => 1200 * Math.pow(40 / 1200, fog)
