import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import type { Credit, Scene } from "./library-data"

/* What the page says about the dataset, read from the files next to the pictures while the page is built.
   Any file or field may be missing: its part of the page is then left out. */

const PUBLIC = join(process.cwd(), "public")
const BASE = "/projects/megablend"

export type Count = { name: string; n: number }
export type Stats = {
  asOf?: string
  goal?: number
  /** places in the library, and how many of them the page shows */
  places?: number
  shown?: number
  countries?: number
  continents?: number
  photos?: number
  renders?: number
  kinds?: (Count & { id: string })[]
  regions?: (Count & { id: string })[]
  topCountries?: Count[]
  settings?: Count[]
  challenges?: Count[]
  growth?: { date: string; n: number }[]
  stages?: (Count & { about?: string })[]
  hero?: string[]
}

export type Picture = { src: string; w: number; h: number }
export type Pair = {
  id: string
  name: string
  where: string
  photo: Picture
  render: Picture
  credit: { title?: string; author: string; license: string; licenseUrl?: string; url: string }
}
/** nearest and farthest depth in metres */
export type Range = [number, number]
export type Shot = { id: string; name: string; where: string; range?: Range; items: (Picture & { label: string })[] }
export type Walk = { id: string; name: string; where: string; frames: { colour: Picture; depth: Picture; focal35?: number; range?: Range }[] }

function read<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(join(PUBLIC, BASE, file), "utf8")) as T
  } catch {
    return null
  }
}

/** Address of a file named in one of the lists, which may be given from the list's own folder or from the one above. */
function address(src: string, folder: string) {
  if (/^(https?:)?\//.test(src)) return src
  return [`${BASE}/${folder}/${src}`, `${BASE}/${src}`].find((p) => existsSync(join(PUBLIC, p))) ?? null
}

/** Files that are not there are left out, whatever the list says. */
const picture = <T extends Picture>(p: T): T | null => {
  const src = address(p.src, "data")
  return src ? { ...p, src } : null
}
const shots = (list: Shot[] | undefined): Shot[] =>
  (list ?? []).map((s) => ({ ...s, items: s.items.flatMap((i) => picture(i) ?? []) })).filter((s) => s.items.length > 1)

const library = read<{ scenes: Scene[]; sources?: Credit[] }>("library/scenes.json")
const data = read<{ layers?: Shot[]; walks?: Walk[]; conditions?: Shot[] }>("data/data.json")

export const stats: Stats = read<Stats>("library/stats.json") ?? {}
export const librarySources = library?.sources ?? []
/** scenes that can be opened on this page */
export const shownScenes = library?.scenes.length ?? 0
export const shownCountries = new Set(library?.scenes.map((s) => s.country)).size

export const heroScenes = (stats.hero ?? []).flatMap((id) => {
  const s = library?.scenes.find((s) => s.id === id)
  return s ? [{ id: s.id, name: s.name, country: s.country }] : []
})

export const pairs: Pair[] = (read<Pair[]>("pairs/pairs.json") ?? []).flatMap((p) => {
  const [photo, render] = [address(p.photo.src, "pairs"), address(p.render.src, "pairs")]
  return photo && render ? [{ ...p, photo: { ...p.photo, src: photo }, render: { ...p.render, src: render } }] : []
})

export const layers = shots(data?.layers)
export const walks: Walk[] = (data?.walks ?? []).map((w) => ({
  ...w,
  frames: w.frames.flatMap((f) => {
    const [colour, depth] = [picture(f.colour), picture(f.depth)]
    return colour && depth ? [{ ...f, colour, depth }] : []
  }),
}))
export const conditions = shots(data?.conditions)
