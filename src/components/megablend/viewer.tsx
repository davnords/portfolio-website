"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeftIcon, LoaderCircleIcon, MaximizeIcon, MinimizeIcon, MoonIcon, SunIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { MEDIA_URL, thumbUrl, type Place, type PlaceCard } from "./config"
import { PanoEngine } from "./engine"

const PILL = "border border-white/15 bg-black/45 text-white shadow-[0_8px_30px_-12px_rgb(0_0_0/0.5)] backdrop-blur-xl"

/** One place in the whole window. */
export function Viewer({ card, onClose }: { card: PlaceCard; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<PanoEngine | null>(null)
  const [place, setPlace] = useState<Place | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [point, setPoint] = useState<number | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [light, setLight] = useState<string | null>(null)
  const [hint, setHint] = useState(true)
  const [touch, setTouch] = useState(false)
  const [full, setFull] = useState(false)
  const [canFull, setCanFull] = useState(false)

  useEffect(() => {
    let alive = true
    fetch(`${MEDIA_URL}/${card.id}/place.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((p: Place) => {
        if (!alive) return
        setPlace(p)
        setLight(p.lights[0].id)
      })
      .catch(() => alive && setError("This place could not be loaded."))
    return () => {
      alive = false
    }
  }, [card.id])

  useEffect(() => {
    if (!place || !host.current) return
    let e: PanoEngine
    try {
      e = new PanoEngine(host.current, place, {
        onPoint: setPoint,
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
  }, [place])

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

  const change = useCallback((id: string) => {
    setLight(id)
    void engine.current?.setLight(id)
  }, [])

  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={card.name} className="fixed inset-0 z-50 overflow-hidden bg-neutral-950 text-white">
      <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" />

      {/* the thumbnail stands in until the first picture is there */}
      <div className={cn("pointer-events-none absolute inset-0 transition-opacity duration-700", ready && "opacity-0")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- served from separate file hosting */}
        <img src={thumbUrl(card.id)} alt="" className="h-full w-full scale-110 object-cover opacity-50 blur-2xl" />
        {!error && <LoaderCircleIcon className="absolute left-1/2 top-1/2 -ml-3 -mt-3 h-6 w-6 animate-spin text-white/80" />}
      </div>
      {error && (
        <p role="alert" className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-sm text-white/80">
          {error}
        </p>
      )}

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
          {place && place.lights.length > 1 && (
            <div role="group" aria-label="Light" className={cn("pointer-events-auto flex rounded-full p-1", PILL)}>
              {place.lights.map((l) => {
                const Icon = l.id === "day" ? SunIcon : MoonIcon
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={light === l.id}
                    aria-label={l.name}
                    onClick={() => change(l.id)}
                    className={cn(
                      "flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors",
                      light === l.id ? "bg-white text-neutral-950" : "text-white/75 hover:text-white",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="hidden sm:inline">{l.name}</span>
                  </button>
                )
              })}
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

      <p className={cn("pointer-events-none absolute left-1/2 top-[max(5rem,calc(env(safe-area-inset-top)+4.5rem))] w-max max-w-[92vw] -translate-x-1/2 rounded-full px-3.5 py-1.5 text-center text-xs text-white/85 transition-opacity duration-700 sm:top-24", PILL, (!hint || !ready) && "opacity-0")}>
        {touch ? "Drag to look, pinch to zoom, tap a ring to walk there" : "Drag to look, scroll to zoom, click a ring to walk there"}
      </p>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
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
      </div>
    </div>
  )
}
