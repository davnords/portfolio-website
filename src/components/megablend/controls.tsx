"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import { CheckIcon, CloudFogIcon, CloudRainIcon, LeafIcon, MoonIcon, RotateCcwIcon, SnowflakeIcon, SunIcon, type LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import type { Light, Place } from "./config"
import type { View } from "./engine"
import { LENSES, LONGEST, marks, metres, PALETTE_CSS, SHORTEST, SKY_GREY, visibility, type LensId } from "./lens"

export const PILL = "border border-white/15 bg-black/45 text-white shadow-[0_8px_30px_-12px_rgb(0_0_0/0.5)] backdrop-blur-xl"
const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-white"
const SLIDER = cn("h-6 w-full cursor-pointer accent-white", FOCUS, "rounded-full")

const ICONS: Record<string, LucideIcon> = { evening: MoonIcon, rain: CloudRainIcon, snow: SnowflakeIcon, autumn: LeafIcon }
const icon = (look: string) => ICONS[look] ?? SunIcon

type Panel = "look" | "lens" | "fog"

export type Settings = { depth: boolean; fog: number; look: string }

type Props = {
  place: Place
  settings: Settings
  view: View
  /** nothing differs from how the place opened */
  untouched: boolean
  onDepth: (on: boolean) => void
  onLook: (id: string) => void
  onLens: (lens: LensId) => void
  onFocal: (mm: number) => void
  onFog: (fog: number) => void
  onReset: () => void
  /** a panel opened or closed: it takes the place of the legend */
  onPanel: (open: boolean) => void
}

/** One bar for all settings. Look, lens and fog open a small panel above it, one at a time. */
export function Controls({ place, settings, view, untouched, onDepth, onLook, onLens, onFocal, onFog, onReset, onPanel }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<Panel | null>(null)
  const look = place.lights.find((l) => l.id === settings.look) ?? place.lights[0]

  useEffect(() => {
    onPanel(!!open)
    panel.current?.querySelector<HTMLElement>("input, [aria-pressed=true]")?.focus({ preventScroll: true })
  }, [open, onPanel])

  // A press elsewhere or Escape closes the panel. Escape is caught first here, so that it does not also leave the place.
  useEffect(() => {
    if (!open) return
    const press = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      root.current?.querySelector<HTMLElement>("[aria-expanded=true]")?.focus()
      setOpen(null)
    }
    window.addEventListener("pointerdown", press, true)
    window.addEventListener("keydown", key, true)
    return () => {
      window.removeEventListener("pointerdown", press, true)
      window.removeEventListener("keydown", key, true)
    }
  }, [open])

  const opener = (panel: Panel, label: string, active: boolean, children: React.ReactNode) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={open === panel}
      onClick={() => setOpen(open === panel ? null : panel)}
      className={cn(
        "flex h-9 min-w-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium transition-colors",
        FOCUS,
        open === panel ? "bg-white/25 text-white" : active ? "bg-white/15 text-white" : "text-white/75 hover:bg-white/15 hover:text-white",
      )}
    >
      {children}
    </button>
  )
  const Look = icon(look.id)

  return (
    // on a narrow screen the panel opens above the point numbers, unless the window is too low for that
    <div ref={root} className="pointer-events-auto lg:relative [@media(max-height:25rem)]:relative">
      {open && (
        <div ref={panel} className={cn("absolute bottom-full left-1/2 mb-2 w-72 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-2xl p-3", PILL, "bg-black/70")}>
          {open === "look" && <Looks lights={place.lights} value={look.id} onChange={onLook} />}
          {open === "lens" && (
            <div className="space-y-3">
              <div role="group" aria-label="Lens" className="flex rounded-full bg-white/10 p-1">
                {LENSES.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={view.lens === l.id}
                    onClick={() => onLens(l.id)}
                    className={cn("h-8 flex-1 rounded-full text-[13px] font-medium transition-colors", FOCUS, view.lens === l.id ? "bg-white text-neutral-950" : "text-white/75 hover:text-white")}
                  >
                    {l.name}
                  </button>
                ))}
              </div>
              <label className="block text-xs text-white/75">
                <span className="flex justify-between">
                  Focal length
                  <span className="tabular-nums text-white">
                    {Math.round(view.mm)} mm, {Math.round(view.across)}° across
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={Math.log(view.mm / SHORTEST) / Math.log(LONGEST / SHORTEST)}
                  aria-valuetext={`${Math.round(view.mm)} millimetres`}
                  onChange={(e) => onFocal(SHORTEST * Math.pow(LONGEST / SHORTEST, Number(e.target.value)))}
                  className={cn("mt-1", SLIDER)}
                />
              </label>
            </div>
          )}
          {open === "fog" && (
            <label className="block text-xs text-white/75">
              <span className="flex justify-between">
                Fog
                <span className="tabular-nums text-white">{settings.fog > 0 ? `visibility ${metres(visibility(settings.fog))}` : "none"}</span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={settings.fog}
                aria-valuetext={settings.fog > 0 ? `visibility ${metres(visibility(settings.fog))}` : "none"}
                onChange={(e) => onFog(Number(e.target.value))}
                className={cn("mt-1", SLIDER)}
              />
              {settings.depth && <span className="block pt-1 text-white/60">Shown in the image, not in depth.</span>}
            </label>
          )}
        </div>
      )}

      <div role="toolbar" aria-label="View settings" className={cn("flex items-center gap-1 rounded-full p-1", PILL)}>
        <div role="group" aria-label="Show" className="flex rounded-full bg-white/10">
          {[false, true].map((on) => (
            <button
              key={String(on)}
              type="button"
              aria-pressed={settings.depth === on}
              onClick={() => onDepth(on)}
              className={cn("h-9 rounded-full px-3 text-[13px] font-medium transition-colors", FOCUS, settings.depth === on ? "bg-white text-neutral-950" : "text-white/75 hover:text-white")}
            >
              {on ? "Depth" : "Image"}
            </button>
          ))}
        </div>
        {place.lights.length > 1 &&
          opener(
            "look",
            `Light and weather: ${look.name}`,
            false,
            <>
              <Look className="h-4 w-4" />
              <span className="hidden sm:inline">{look.name}</span>
            </>,
          )}
        {opener("lens", "Lens and focal length", view.lens !== "normal", <span className="tabular-nums">{Math.round(view.mm)} mm</span>)}
        {opener("fog", "Fog", settings.fog > 0, <CloudFogIcon className="h-4 w-4" />)}
        <button
          type="button"
          aria-label="Reset view settings"
          title="Reset view settings"
          disabled={untouched}
          onClick={() => {
            setOpen(null)
            onReset()
          }}
          className={cn("flex h-9 w-9 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/15 hover:text-white disabled:pointer-events-none disabled:opacity-35", FOCUS)}
        >
          <RotateCcwIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

function Looks({ lights, value, onChange }: { lights: Light[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="group" aria-label="Light and weather" className="flex flex-col">
      {lights.map((l) => {
        const Icon = icon(l.id)
        return (
          <button
            key={l.id}
            type="button"
            aria-pressed={value === l.id}
            onClick={() => onChange(l.id)}
            className={cn("flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm transition-colors", FOCUS, value === l.id ? "bg-white/15 font-medium" : "text-white/75 hover:bg-white/10 hover:text-white")}
          >
            <Icon className="h-4 w-4" />
            {l.name}
            {value === l.id && <CheckIcon className="ml-auto h-4 w-4" />}
          </button>
        )
      })}
    </div>
  )
}

/** Palette with distances in metres. */
export function Legend({ range }: { range: [number, number] }) {
  return (
    <div role="img" aria-label={`Depth colours from ${metres(range[0])} (yellow) to ${metres(range[1])} (violet), sky grey`} className={cn("flex w-80 max-w-[calc(100vw-1.5rem)] items-start gap-3 rounded-2xl px-4 pb-2 pt-3 text-[11px] tabular-nums text-white/85", PILL)}>
      <div className="flex-1">
        <div className="h-2 rounded-full" style={{ background: PALETTE_CSS }} />
        <div className="relative mt-1 h-4">
          {marks(range).map(({ m, at }, i, all) => (
            <span key={m} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${at * 100}%` }}>
              {m}
              {i === all.length - 1 && " m"}
            </span>
          ))}
        </div>
      </div>
      <div className="text-center">
        <div className="mx-auto h-2 w-6 rounded-full" style={{ background: `rgb(${SKY_GREY} ${SKY_GREY} ${SKY_GREY})` }} />
        <span className="mt-1 block h-4">sky</span>
      </div>
    </div>
  )
}

/** The distance at the pointer, or at a small cross in the middle on a touch screen. Moved directly by the viewer. */
export function ProbeMark({ mark }: { mark: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={mark} hidden className="group pointer-events-none absolute left-0 top-0">
      <span className="absolute -left-2.5 -top-2.5 hidden h-5 w-5 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgb(0_0_0/0.45)] group-data-[centre=true]:block" />
      <span className={cn("absolute left-4 top-3 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium tabular-nums", PILL, "bg-black/70")} />
    </div>
  )
}
