import { MEDIA_URL } from "./config"

/** The list, the small pictures and the renders of the whole scene library. */
export const LIBRARY_URL = "/projects/megablend/library"

export type Named = { id: string; name: string }

export type Credit = { text: string; url?: string }

export type Scene = {
  id: string
  name: string
  where: string
  country: string
  /** ids in kinds and regions */
  region: string
  kind: string
  lat: number
  lon: number
  /** main colour: 0 to 360 degrees, 0 to 1 */
  hue: number
  light: number
  /** nearly colourless */
  grey?: boolean
  /** number of pictures, the main render included */
  n: number
  about?: string
  credits?: Credit[]
}

export type LibraryData = {
  /** width of a cell of the atlas in pixels; the position in scenes is the cell, row by row */
  cell: number
  cols: number
  atlas: string
  kinds: Named[]
  regions: Named[]
  scenes: Scene[]
  /** maps and heights that all scenes rest on, shown with the credits of the page */
  sources?: Credit[]
}

/** Flat rings: lon, lat, lon, lat, ... */
export type Land = number[][]

const json = <T,>(url: string): Promise<T> => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))

export async function loadLibrary() {
  const [data, land, places] = await Promise.all([
    json<LibraryData>(`${LIBRARY_URL}/scenes.json`),
    // the wall layouts work without the coastlines, and the panel without the 3D places
    json<Land>(`${LIBRARY_URL}/land.json`).catch((): Land => []),
    json<{ places: Named[] }>(`${MEDIA_URL}/index.json`).catch(() => ({ places: [] as Named[] })),
  ])
  return { data, land, featured: new Set(places.places.map((p) => p.id)) }
}

export const atlasUrl = (d: LibraryData) => `${LIBRARY_URL}/${d.atlas}`
/** 0 is the main render, the others are further views */
export const pictureUrl = (id: string, i: number) => (i ? `${LIBRARY_URL}/v/${id}-${i}.webp` : `${LIBRARY_URL}/c/${id}.webp`)

/** One cell of the atlas as a background, whatever the size of the element (which must be square). */
export function cellStyle(d: LibraryData, i: number): React.CSSProperties {
  const rows = Math.ceil(d.scenes.length / d.cols)
  const at = (k: number, n: number) => `${n > 1 ? (k / (n - 1)) * 100 : 0}%`
  return {
    backgroundImage: `url("${atlasUrl(d)}")`,
    backgroundSize: `${d.cols * 100}% ${rows * 100}%`,
    backgroundPosition: `${at(i % d.cols, d.cols)} ${at(Math.floor(i / d.cols), rows)}`,
  }
}

/** Lower case without accents, for searching */
export const plain = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .replace(/ł/gi, "l")
    .replace(/ø/gi, "o")
    .toLowerCase()

/* The open scene is kept in the address as #scene=ID, apart from the ids of the 3D places. */
const KEY = "#scene="
export function sceneInHash(): string | null {
  const h = window.location.hash
  if (!h.startsWith(KEY)) return null
  try {
    return decodeURIComponent(h.slice(KEY.length)) || null
  } catch {
    return null
  }
}
export const sceneHash = (id: string) => KEY + encodeURIComponent(id)

/* Charts further down ask the library for a filter. It may not be loaded yet, so the wish waits here. */
export type Wish = { kind?: string; region?: string }
let wish: Wish | null = null
export const WISH = "megablend:library"
export function askLibrary(w: Wish) {
  wish = w
  window.dispatchEvent(new Event(WISH))
  document.getElementById("library")?.scrollIntoView({ block: "start" })
}
export function takeWish() {
  const w = wish
  wish = null
  return w
}
