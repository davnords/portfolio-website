"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ChevronDownIcon, GlobeIcon, LayoutGridIcon, MinusIcon, PaletteIcon, PlusIcon, RotateCcwIcon, SearchIcon, ShuffleIcon, XIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { loadLibrary, plain, sceneHash, sceneInHash, takeWish, WISH, type Land, type LibraryData, type Named } from "./library-data"
import { LibraryEngine, type Hover, type Mode } from "./library-engine"
import { LibraryPanel } from "./library-panel"

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
const BUTTON = cn("inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border bg-background px-4 text-sm font-medium transition-colors hover:bg-accent", FOCUS)

const MODES: { id: Mode; name: string; icon: typeof GlobeIcon }[] = [
  { id: "map", name: "Map", icon: GlobeIcon },
  { id: "kinds", name: "Kinds", icon: LayoutGridIcon },
  { id: "colours", name: "Colours", icon: PaletteIcon },
]

type Loaded = { data: LibraryData; land: Land; featured: Set<string> }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The whole scene library. Its data is fetched when the section comes near, or at once when the address names a scene. */
export function Library() {
  const root = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (sceneInHash()) {
      setNear(true)
      root.current?.scrollIntoView({ block: "start", behavior: "instant" })
      return
    }
    const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "500px 0px" })
    seen.observe(root.current!)
    const hash = () => sceneInHash() && setNear(true)
    const asked = () => setNear(true)
    window.addEventListener(WISH, asked)
    window.addEventListener("hashchange", hash)
    return () => {
      seen.disconnect()
      window.removeEventListener(WISH, asked)
      window.removeEventListener("hashchange", hash)
    }
  }, [])

  useEffect(() => {
    if (!near) return
    let alive = true
    loadLibrary()
      .then((l) => alive && setLoaded(l))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [near])

  return (
    <div ref={root} className="scroll-mt-24">
      {failed ? (
        <p className="text-sm text-muted-foreground">The library could not be loaded. Please try again later.</p>
      ) : loaded ? (
        <Browser {...loaded} />
      ) : (
        <div className="h-[600px] rounded-xl bg-muted motion-safe:animate-pulse" />
      )}
    </div>
  )
}

function Pick({ label, every, all, counts, value, onChange }: { label: string; every: string; all: Named[]; counts: Map<string, number>; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <span className="relative min-w-0 flex-1 basis-36 lg:max-w-[210px]">
      <select
        aria-label={label}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className={cn("h-10 w-full appearance-none truncate rounded-full border border-border bg-background pl-4 pr-9 text-base sm:text-sm", value === null ? "text-muted-foreground" : "font-medium", FOCUS)}
      >
        <option value="">{every}</option>
        {all.map((o) => (
          <option key={o.id} value={o.id} className="text-foreground">
            {o.name} ({counts.get(o.id) ?? 0})
          </option>
        ))}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  )
}

function Browser({ data, land, featured }: Loaded) {
  const { scenes } = data
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<LibraryEngine | null>(null)
  const [mode, setMode] = useState<Mode>("map")
  const [query, setQuery] = useState("")
  const [kind, setKind] = useState<string | null>(null)
  const [region, setRegion] = useState<string | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  const [height, setHeight] = useState(480)
  const [hint, setHint] = useState<string | null>(null)
  const [noPictures, setNoPictures] = useState(false)
  const [noCanvas, setNoCanvas] = useState(false)
  const [listed, setListed] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const hintTimer = useRef(0)

  const keys = useMemo(() => scenes.map((s) => plain(`${s.name} ${s.where} ${s.country}`)), [scenes])
  const byId = useMemo(() => new Map(scenes.map((s, i) => [s.id, i])), [scenes])
  const words = useMemo(() => plain(query).split(/\s+/).filter(Boolean), [query])

  // each row of chips counts what the other filters leave
  const { shown, kinds, regions } = useMemo(() => {
    const shown: number[] = []
    const kinds = new Map<string, number>()
    const regions = new Map<string, number>()
    scenes.forEach((s, i) => {
      if (!words.every((w) => keys[i].includes(w))) return
      const [k, r] = [!kind || s.kind === kind, !region || s.region === region]
      if (r) kinds.set(s.kind, (kinds.get(s.kind) ?? 0) + 1)
      if (k) regions.set(s.region, (regions.get(s.region) ?? 0) + 1)
      if (k && r) shown.push(i)
    })
    return { shown, kinds, regions }
  }, [scenes, keys, words, kind, region])
  const countries = useMemo(() => new Set(shown.map((i) => scenes[i].country)).size, [shown, scenes])
  const filtered = !!(words.length || kind || region)

  const sorted = useMemo(
    () => (listed ? [...shown].sort((a, b) => scenes[a].country.localeCompare(scenes[b].country) || scenes[a].name.localeCompare(scenes[b].name)) : []),
    [listed, shown, scenes],
  )

  // ---- the open scene is in the address
  useEffect(() => {
    const read = () => {
      const id = sceneInHash()
      setOpen(id === null ? null : (byId.get(id) ?? null))
    }
    read()
    window.addEventListener("popstate", read)
    window.addEventListener("hashchange", read)
    return () => {
      window.removeEventListener("popstate", read)
      window.removeEventListener("hashchange", read)
    }
  }, [byId])
  const show = useCallback(
    (i: number, step = false) => {
      window.history[step ? "replaceState" : "pushState"](null, "", sceneHash(scenes[i].id))
      setOpen(i)
    },
    [scenes],
  )
  const close = useCallback(() => {
    window.history.replaceState(null, "", window.location.pathname + window.location.search)
    setOpen(null)
  }, [])

  // ---- canvas
  const first = useRef(true)
  useEffect(() => {
    let e: LibraryEngine
    try {
      e = new LibraryEngine(canvas.current!, box.current!, data, land, {
        onHover: setHover,
        onOpen: (i) => show(i),
        onHeight: setHeight,
        onHint: (k) => {
          setHint(k === "touch" ? "Use two fingers to move the map" : "Click the map first, or hold Ctrl or Cmd, to zoom with the wheel")
          window.clearTimeout(hintTimer.current)
          hintTimer.current = window.setTimeout(() => setHint(null), 1600)
        },
        onError: () => setNoPictures(true),
      })
    } catch {
      setNoCanvas(true)
      return
    }
    engine.current = e
    first.current = true
    return () => {
      engine.current = null
      window.clearTimeout(hintTimer.current)
      e.dispose()
    }
  }, [data, land, show])
  useEffect(() => engine.current?.setMode(mode), [mode])
  useEffect(() => {
    // the engine starts with everything
    if (first.current) first.current = false
    else engine.current?.setShown(shown)
  }, [shown])

  const clear = () => {
    setQuery("")
    setKind(null)
    setRegion(null)
  }
  // a bar of a chart was pressed
  useEffect(() => {
    const read = () => {
      const w = takeWish()
      if (!w) return
      setQuery("")
      setKind(w.kind ?? null)
      setRegion(w.region ?? null)
    }
    read()
    window.addEventListener(WISH, read)
    return () => window.removeEventListener(WISH, read)
  }, [])
  const surprise = () => {
    const from = shown.length ? shown : scenes.map((_, i) => i)
    show(from[Math.floor(Math.random() * from.length)])
  }
  const onMap = (i: number) => {
    close()
    if (!shown.includes(i)) clear()
    setMode("map")
    box.current?.scrollIntoView({ block: "center", behavior: "instant" })
    // after the effects above have given the engine its new layout
    window.setTimeout(() => engine.current?.showOnMap(i), 60)
  }
  const step = (d: number) => {
    if (open === null) return
    const order = engine.current?.order
    const list = order?.includes(open) ? order : scenes.map((_, i) => i)
    show(list[(list.indexOf(open) + d + list.length) % list.length], true)
  }

  const total = `${plural(scenes.length, "scene", "scenes")} shown, in ${plural(new Set(scenes.map((s) => s.country)).size, "country", "countries")}`
  const line = filtered ? (shown.length ? `${shown.length} of ${plural(scenes.length, "scene", "scenes")}, in ${plural(countries, "country", "countries")}` : "No scene matches") : total
  const tip = hover && scenes[hover.scene]
  const below = hover ? hover.y - hover.size / 2 < 76 : false

  return (
    <div>
      {/* ---- layout, search and filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Arrange the scenes" className="flex h-10 w-full rounded-full border border-border p-[3px] sm:w-auto">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={mode === m.id}
              onClick={() => setMode(m.id)}
              className={cn(
                "inline-flex flex-1 items-center justify-center gap-2 rounded-full px-3.5 text-sm font-medium transition-colors sm:flex-none",
                FOCUS,
                mode === m.id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <m.icon className="h-4 w-4" />
              {m.name}
            </button>
          ))}
        </div>
        <div className="relative min-w-0 flex-1 basis-40">
          <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name or country"
            aria-label="Search the scenes by name or country"
            className={cn("h-10 w-full rounded-full border border-border bg-background pl-10 pr-4 text-base placeholder:text-muted-foreground sm:text-sm", FOCUS)}
          />
        </div>
        <button type="button" onClick={surprise} className={cn(BUTTON, "lg:order-last")}>
          <ShuffleIcon className="h-4 w-4" />
          Surprise me
        </button>
        <Pick label="Kind of place" every="All kinds" all={data.kinds} counts={kinds} value={kind} onChange={setKind} />
        <Pick label="Part of the world" every="Whole world" all={data.regions} counts={regions} value={region} onChange={setRegion} />
      </div>
      <p className="my-2 flex min-h-7 items-center gap-3 text-sm text-muted-foreground">
        <span aria-live="polite" className="tabular-nums">
          {line}
        </span>
        {filtered && (
          <button type="button" onClick={clear} className={cn("inline-flex items-center gap-1 rounded text-foreground underline-offset-2 hover:underline", FOCUS)}>
            <XIcon className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </p>

      {/* ---- pictures */}
      {noCanvas ? (
        <p className="text-sm text-muted-foreground">This browser cannot draw the pictures. The list below has all scenes.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <div ref={box} className="relative transition-[height] duration-700 ease-in-out motion-reduce:transition-none" style={{ height }}>
            <canvas
              ref={canvas}
              role="img"
              aria-label={mode === "map" ? "World map with a picture of every scene. The list below has the same scenes." : `All scenes as small pictures, sorted by ${mode === "kinds" ? "kind of place" : "main colour"}. The list below has the same scenes.`}
              className="absolute left-0 top-0 select-none [-webkit-touch-callout:none]"
            />
            {!shown.length && (
              <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm">
                <span className="rounded-full bg-background px-4 py-2">No scene matches. Try a shorter search or clear the filters.</span>
              </p>
            )}
            {tip && (
              <div
                className={cn("absolute z-10 w-max max-w-[220px]", hover.touch ? "cursor-pointer" : "pointer-events-none")}
                style={{
                  left: Math.min(Math.max(hover.x, 114), (box.current?.clientWidth ?? 0) - 114),
                  top: below ? hover.y + hover.size / 2 + 14 : hover.y - hover.size / 2 - 14,
                  transform: `translate(-50%, ${below ? "0" : "-100%"})`,
                }}
                onClick={() => show(hover.scene)}
              >
                <div className="rounded-lg border border-border bg-popover px-3 py-2 text-center text-popover-foreground shadow-lg">
                  <p className="text-[13px] font-semibold leading-snug">{tip.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {tip.country}
                    {hover.count > 1 && `, and ${hover.count - 1} more nearby`}
                  </p>
                  {hover.touch && <p className="mt-1 text-xs font-medium underline underline-offset-2">Open</p>}
                </div>
              </div>
            )}
            {mode === "map" && (
              <div className="absolute bottom-3 right-3 z-10 flex overflow-hidden sm:left-3 sm:right-auto sm:flex-col rounded-lg border border-border bg-background shadow-sm">
                {[
                  { name: "Zoom in", icon: PlusIcon, act: () => engine.current?.zoomBy(2) },
                  { name: "Zoom out", icon: MinusIcon, act: () => engine.current?.zoomBy(0.5) },
                  { name: "Show the whole world", icon: RotateCcwIcon, act: () => engine.current?.reset() },
                ].map((b) => (
                  <button key={b.name} type="button" aria-label={b.name} title={b.name} onClick={b.act} className="flex h-9 w-9 items-center justify-center outline-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <b.icon className="h-4 w-4" />
                  </button>
                ))}
              </div>
            )}
            <p
              aria-hidden
              className={cn(
                "pointer-events-none absolute bottom-16 left-1/2 z-10 w-max max-w-[90%] -translate-x-1/2 rounded-full bg-foreground px-4 py-2 text-center text-xs text-background transition-opacity duration-300 sm:bottom-4",
                hint && mode === "map" ? "opacity-100" : "opacity-0",
              )}
            >
              {hint ?? "\u00a0"}
            </p>
          </div>
        </div>
      )}
      {noPictures && <p className="mt-2 text-sm text-muted-foreground">The small pictures could not be loaded. The colours stand for the scenes.</p>}

      {/* ---- the same as text */}
      <details className="mt-4 text-sm" onToggle={(e) => setListed(e.currentTarget.open)}>
        <summary className={cn("w-fit cursor-pointer rounded text-muted-foreground hover:text-foreground", FOCUS)}>{filtered ? "Results as a list" : "All scenes as a list"}</summary>
        <ul className="mt-4 max-h-[480px] gap-x-8 overflow-y-auto rounded-xl border border-border p-4 sm:columns-2 lg:columns-3">
          {sorted.map((i) => (
            <li key={scenes[i].id} className="break-inside-avoid pb-2">
              <button type="button" onClick={() => show(i)} className={cn("rounded text-left leading-snug hover:underline", FOCUS)}>
                {scenes[i].name} <span className="text-muted-foreground">{scenes[i].country}</span>
              </button>
            </li>
          ))}
        </ul>
      </details>

      {open !== null && (
        <LibraryPanel data={data} index={open} featured={featured.has(scenes[open].id)} onClose={close} onStep={step} onMap={() => onMap(open)} />
      )}
    </div>
  )
}
