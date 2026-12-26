"use client"

import { useEffect, useRef, useState } from "react"
import { RotateCcwIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { MEDIA_URL, type Model, type Place } from "./config"
import { PILL } from "./controls"
import { ModelEngine, type Surface, type Travel } from "./model"

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-white"
const MB = (bytes: number) => (bytes / 1e6).toFixed(1)

const SURFACES: { id: Surface; name: string }[] = [
  { id: "textured", name: "Textured" },
  { id: "clay", name: "Clay" },
  { id: "wireframe", name: "Wireframe" },
]

/** The place as a 3D model, with its controls. Everything is freed when it goes. */
export function ModelView({ place, touch }: { place: Place & { model: Model }; touch: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<ModelEngine | null>(null)
  const first = useRef(place)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<[number, number]>([0, 0])
  const [surface, setSurface] = useState<Surface>("textured")
  const [busy, setBusy] = useState(false)
  const [travel, setTravel] = useState<Travel>("orbit")
  const [hint, setHint] = useState(true)
  const [moved, setMoved] = useState(false)

  useEffect(() => {
    if (!host.current) return
    let e: ModelEngine
    try {
      e = new ModelEngine(host.current, first.current, {
        onProgress: (loaded, total) => setProgress([loaded, total]),
        onReady: () => setReady(true),
        onError: setError,
        onInteract: () => setHint(false),
        onMoved: setMoved,
      })
    } catch {
      setError("This browser cannot show 3D graphics (WebGL).")
      return
    }
    engine.current = e
    if (process.env.NODE_ENV !== "production") (window as unknown as { __model?: ModelEngine }).__model = e
    return () => {
      engine.current = null
      e.dispose()
    }
  }, [])

  const paint = (s: Surface) => {
    setSurface(s)
    setBusy(true)
    engine.current
      ?.setSurface(s)
      .catch(() => {
        setSurface("textured")
        void engine.current?.setSurface("textured")
      })
      .finally(() => setBusy(false))
  }
  const go = (t: Travel) => {
    setTravel(t)
    setHint(true)
    engine.current?.setTravel(t)
    setHint(true)
  }

  const choice = <T extends string>(label: string, items: { id: T; name: string }[], value: T, set: (id: T) => void) => (
    <div role="group" aria-label={label} className="flex rounded-full bg-white/10">
      {items.map((i) => (
        <button
          key={i.id}
          type="button"
          aria-pressed={value === i.id}
          onClick={() => set(i.id)}
          className={cn("h-9 rounded-full px-3 text-[13px] font-medium transition-colors", FOCUS, value === i.id ? "bg-white text-neutral-950" : "text-white/75 hover:text-white")}
        >
          {i.name}
        </button>
      ))}
    </div>
  )

  const share = progress[1] ? progress[0] / progress[1] : 0
  return (
    <>
      <div ref={host} className={cn("absolute inset-0 cursor-grab active:cursor-grabbing", travel === "fly" && "cursor-crosshair active:cursor-crosshair")} />

      <div className={cn("pointer-events-none absolute inset-0 transition-opacity duration-700", ready && "opacity-0")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- may be served from separate file hosting */}
        <img src={`${MEDIA_URL}/${place.id}/3d/still.webp`} alt="" className="h-full w-full object-cover" />
        {!error && (
          <div className={cn("absolute bottom-10 left-1/2 w-64 -translate-x-1/2 rounded-2xl px-4 py-3", PILL, "bg-black/70")}>
            <div className="flex justify-between text-xs tabular-nums text-white/85">
              <span>{share < 1 ? "Loading 3D model" : "Preparing"}</span>
              {progress[1] > 0 && (
                <span>
                  {MB(progress[0])} / {MB(progress[1])} MB
                </span>
              )}
            </div>
            <div role="progressbar" aria-label="Loading 3D model" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/20">
              <div className="h-full rounded-full bg-white transition-[width] duration-150" style={{ width: `${share * 100}%` }} />
            </div>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className={cn("absolute left-1/2 top-1/2 w-max max-w-[90vw] -translate-x-1/2 -translate-y-1/2 rounded-full px-4 py-2 text-center text-sm", PILL)}>
          {error}
        </p>
      )}

      <p className={cn("pointer-events-none absolute left-1/2 top-[max(5rem,calc(env(safe-area-inset-top)+4.5rem))] w-max max-w-[92vw] -translate-x-1/2 rounded-full px-3.5 py-1.5 text-center text-xs text-white/85 transition-opacity duration-700 sm:top-24", PILL, (!hint || !ready) && "opacity-0")}>
        {touch ? "Drag to turn, pinch to zoom, two fingers to move" : travel === "fly" ? "W A S D or arrows to fly, Q and E down and up, Shift faster, drag to look" : "Drag to turn, scroll to zoom, right-drag to move"}
      </p>

      {ready && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 p-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <div role="toolbar" aria-label="3D view settings" aria-busy={busy} className={cn("pointer-events-auto flex items-center gap-1 rounded-full p-1", PILL)}>
            {!touch &&
              choice(
                "Move",
                [
                  { id: "orbit", name: "Orbit" },
                  { id: "fly", name: "Fly" },
                ],
                travel,
                go,
              )}
            {choice("Surface", SURFACES, surface, paint)}
            <button
              type="button"
              aria-label="Reset 3D view"
              title="Reset 3D view"
              disabled={!moved && surface === "textured" && travel === "orbit"}
              onClick={() => {
                setTravel("orbit")
                if (surface !== "textured") paint("textured")
                engine.current?.reset()
                setMoved(false)
              }}
              className={cn("flex h-9 w-9 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/15 hover:text-white disabled:pointer-events-none disabled:opacity-35", FOCUS)}
            >
              <RotateCcwIcon className="h-4 w-4" />
            </button>
          </div>
          <p className="pointer-events-auto rounded-full bg-black/45 px-2.5 py-0.5 text-[11px] leading-4 text-white/85">
            Plan data in this model:{" "}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className={cn("rounded underline underline-offset-2 hover:text-white", FOCUS)}>
              © OpenStreetMap contributors, ODbL 1.0
            </a>
            {place.id === "kapellbruecke" && ", survey: © swisstopo"}
          </p>
        </div>
      )}
    </>
  )
}
