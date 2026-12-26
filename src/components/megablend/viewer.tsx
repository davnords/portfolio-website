"use client"

import dynamic from "next/dynamic"
import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeftIcon, LoaderCircleIcon, MaximizeIcon, MinimizeIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { MEDIA_URL, thumbUrl, type Place, type PlaceCard } from "./config"
import { Controls, Legend, PILL, ProbeMark, type Settings } from "./controls"
import { PanoEngine, type View } from "./engine"
import { metres } from "./lens"

// the model and its loaders come only when 3D is opened
const ModelView = dynamic(() => import("./model-view").then((m) => m.ModelView), { ssr: false })

/** One place in the whole window. */
export function Viewer({ card, solid: begin = false, onClose }: { card: PlaceCard; solid?: boolean; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<PanoEngine | null>(null)
  const [place, setPlace] = useState<Place | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [point, setPoint] = useState<number | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [panel, setPanel] = useState(false)
  const first = useRef<View | null>(null)
  const mark = useRef<HTMLDivElement>(null)
  const [hint, setHint] = useState(true)
  const [touch, setTouch] = useState(false)
  const [full, setFull] = useState(false)
  const [canFull, setCanFull] = useState(false)
  const [solid, setSolid] = useState(begin)
  const stood = useRef<number | null>(null)

  useEffect(() => {
    let alive = true
    fetch(`${MEDIA_URL}/${card.id}/place.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((p: Place) => {
        if (!alive) return
        setPlace(p)
        setSettings({ depth: false, fog: 0, look: p.lights[0].id })
      })
      .catch(() => alive && setError("This place could not be loaded."))
    return () => {
      alive = false
    }
  }, [card.id])

  useEffect(() => {
    if (!place || solid || !host.current) return
    let e: PanoEngine
    try {
      e = new PanoEngine(host.current, { ...place, start: stood.current ?? place.start }, {
        onPoint: (id) => {
          stood.current = id
          setPoint(id)
        },
        onView: (v) => {
          first.current ??= v
          setView(v)
        },
        onProbe: (p) => {
          // every frame while depth is shown: past React
          const el = mark.current
          if (!el) return
          el.hidden = !p
          if (!p) return
          el.style.transform = `translate(${p.x}px, ${p.y}px)`
          el.dataset.centre = String(p.centre)
          el.lastElementChild!.textContent = p.metres === null ? "sky" : metres(p.metres)
        },
        onReady: () => setReady(true),
        onBusy: setBusy,
        onInteract: () => setHint(false),
        onError: () => setError("The pictures of this place could not be loaded."),
      })
    } catch {
      setError("This browser cannot show 3D graphics (WebGL).")
      return
    }
    engine.current = e
    // for looking at a half-finished glide from the console: __pano.hold = 0.5
    if (process.env.NODE_ENV !== "production") (window as unknown as { __pano?: PanoEngine }).__pano = e
    return () => {
      engine.current = null
      e.dispose()
    }
  }, [place, solid])

  // The two views never hold memory at the same time: changing over closes one and opens the other
  const change3d = useCallback(
    (on: boolean) => {
      if (on === solid || !place) return
      setReady(false)
      setPanel(false)
      if (mark.current) mark.current.hidden = true
      setSettings({ depth: false, fog: 0, look: place.lights[0].id })
      setSolid(on)
    },
    [solid, place],
  )

  // The page behind must not scroll; Escape leaves
  useEffect(() => {
    setTouch(window.matchMedia("(pointer: coarse)").matches)
    setCanFull(document.fullscreenEnabled)
    const before = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) onClose()
    }
    const change = () => setFull(!!document.fullscreenElement)
    window.addEventListener("keydown", key)
    document.addEventListener("fullscreenchange", change)
    return () => {
      document.body.style.overflow = before
      window.removeEventListener("keydown", key)
      document.removeEventListener("fullscreenchange", change)
    }
  }, [onClose])

  const depth = useCallback((on: boolean) => {
    setSettings((s) => s && { ...s, depth: on })
    engine.current?.setDepth(on)
  }, [])
  const fog = useCallback((value: number) => {
    setSettings((s) => s && { ...s, fog: value })
    engine.current?.setFog(value)
  }, [])
  const look = useCallback((id: string) => {
    setSettings((s) => s && { ...s, look: id })
    void engine.current?.setLight(id).then((ok) => {
      if (!ok) setSettings((s) => s && { ...s, look: engine.current?.shownLight ?? s.look })
    })
  }, [])
  const reset = useCallback(() => {
    if (!place) return
    const start = place.lights[0].id
    engine.current?.reset()
    setSettings({ depth: false, fog: 0, look: start })
    void engine.current?.setLight(start)
  }, [place])

  // D switches between image and depth, R resets
  const shown = settings?.depth ?? false
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (solid || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      if (e.key === "d") depth(!shown)
      else if (e.key === "r") reset()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [depth, reset, shown, solid])

  const untouched =
    !!place && !!settings && !!view && !settings.depth && settings.fog === 0 && settings.look === place.lights[0].id && view.lens === "normal" && Math.abs(view.mm - (first.current?.mm ?? view.mm)) < 0.05

  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={card.name} className="fixed inset-0 z-50 overflow-hidden bg-neutral-950 text-white">
      <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" />

      {/* the thumbnail stands in until the first picture is there */}
      <div className={cn("pointer-events-none absolute inset-0 transition-opacity duration-700", (ready || solid) && "opacity-0")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- served from separate file hosting */}
        <img src={thumbUrl(card.id)} alt="" className="h-full w-full scale-110 object-cover opacity-50 blur-2xl" />
        {!error && <LoaderCircleIcon className="absolute left-1/2 top-1/2 -ml-3 -mt-3 h-6 w-6 animate-spin text-white/80" />}
      </div>
      {error && (
        <p role="alert" className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-sm text-white/80">
          {error}
        </p>
      )}

      {solid && place?.model && <ModelView place={{ ...place, model: place.model }} touch={touch} />}

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-5">
        <div className={cn("pointer-events-auto flex min-w-0 items-center rounded-full p-1 pr-4", PILL)}>
          <button type="button" onClick={onClose} aria-label="Back to all places" className="mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/15">
            <ArrowLeftIcon className="h-4 w-4" />
          </button>
          <div className="min-w-0 leading-tight">
            <h1 className="truncate text-sm font-semibold">{card.name}</h1>
            <p className="truncate text-xs text-white/65">{card.country}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {place?.model && (
            <div role="group" aria-label="View" className={cn("pointer-events-auto flex rounded-full p-1", PILL)}>
              {[false, true].map((on) => (
                <button
                  key={String(on)}
                  type="button"
                  aria-pressed={solid === on}
                  onClick={() => change3d(on)}
                  className={cn(
                    "h-9 rounded-full px-3.5 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white",
                    solid === on ? "bg-white text-neutral-950" : "text-white/75 hover:text-white",
                  )}
                >
                  {on ? "3D" : "360°"}
                </button>
              ))}
            </div>
          )}
          {canFull && (
            <button
              type="button"
              aria-label={full ? "Leave full screen" : "Full screen"}
              onClick={() => (full ? document.exitFullscreen() : root.current?.requestFullscreen())}
              className={cn("pointer-events-auto hidden h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/65 sm:flex", PILL)}
            >
              {full ? <MinimizeIcon className="h-4 w-4" /> : <MaximizeIcon className="h-4 w-4" />}
            </button>
          )}
        </div>
      </div>

      <p className={cn("pointer-events-none absolute left-1/2 top-[max(5rem,calc(env(safe-area-inset-top)+4.5rem))] w-max max-w-[92vw] -translate-x-1/2 rounded-full px-3.5 py-1.5 text-center text-xs text-white/85 transition-opacity duration-700 sm:top-24", PILL, (!hint || !ready || solid) && "opacity-0")}>
        {touch ? "Drag to look, pinch to zoom, tap a ring to walk there" : "Drag to look, scroll to zoom, click a ring to walk there"}
      </p>

      <ProbeMark mark={mark} />

      {!solid && (
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
        {place && settings?.depth && !panel && <Legend range={place.depthRange} />}
        <div className="relative flex flex-col items-center gap-2 lg:flex-row lg:gap-3">
        {place && (
          <nav aria-label="Standing points" className={cn("pointer-events-auto flex rounded-full p-1", PILL)}>
            {place.points.map((p, i) => (
              <button
                key={p.id}
                type="button"
                aria-label={`Point ${i + 1}`}
                aria-current={point === p.id ? "location" : undefined}
                onClick={() => void engine.current?.go(p.id)}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-full font-mono text-xs tabular-nums transition-colors",
                  point === p.id ? "bg-white font-semibold text-neutral-950" : "text-white/75 hover:bg-white/15 hover:text-white",
                )}
              >
                {busy === p.id ? <LoaderCircleIcon className="h-3.5 w-3.5 animate-spin" /> : i + 1}
              </button>
            ))}
          </nav>
        )}
        {place && settings && view && (
          <Controls
            place={place}
            settings={settings}
            view={view}
            untouched={untouched}
            onDepth={depth}
            onLook={look}
            onLens={(l) => engine.current?.setLens(l)}
            onFocal={(mm) => engine.current?.setFocal(mm)}
            onFog={fog}
            onReset={reset}
            onPanel={setPanel}
          />
        )}
        </div>
      </div>
      )}
    </div>
  )
}
