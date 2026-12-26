"use client"

import { useState } from "react"

import { cn } from "@/lib/utils"
import type { Range, Shot, Walk } from "./project-data"

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"

function Tabs({ label, shots, at, onPick }: { label: string; shots: { id: string; name: string }[]; at: number; onPick: (i: number) => void }) {
  if (shots.length < 2) return null
  return (
    <div role="group" aria-label={label} className="mb-4 flex flex-wrap gap-1.5">
      {shots.map((s, i) => (
        <button
          key={s.id}
          type="button"
          aria-pressed={i === at}
          onClick={() => onPick(i)}
          className={cn("h-8 rounded-full border px-3 text-[13px] transition-colors", FOCUS, i === at ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:bg-accent hover:text-foreground")}
        >
          {s.name}
        </button>
      ))}
    </div>
  )
}

const Heading = ({ title, shot }: { title: string; shot: Shot }) => (
  <p className="mb-4 text-sm text-muted-foreground">
    <span className="block text-base font-semibold tracking-tight text-foreground">{title}</span>
    {shot.name}, {shot.where}
  </p>
)

const metres = (m: number) => `${m < 100 ? m : Math.round(m).toLocaleString("en-US")} m`

/** The colours of the depth pictures, from near to far. */
function Scale({ range }: { range: Range }) {
  return (
    <span className="flex items-center gap-2 whitespace-nowrap tabular-nums" aria-label={`Depth from ${metres(range[0])} to ${metres(range[1])}`}>
      {metres(range[0])}
      <span className="h-2 w-full min-w-10 max-w-24 rounded-full" style={{ background: "linear-gradient(90deg, #7a0403, #d93806, #fe9b2d, #d1e834, #61fc6c, #1bcfd4, #4675ed, #30123b)" }} />
      {metres(range[1])}
    </span>
  )
}

/** One place at a time: a view as colour, depth and so on, and frames of a walk through the scene. */
export function Frames({ layers, walks }: { layers: Shot[]; walks: Walk[] }) {
  const places = layers.length ? layers : walks
  const [at, setAt] = useState(0)
  const [depth, setDepth] = useState(false)
  const shot = layers.find((s) => s.id === places[at].id)
  const walk = walks.find((w) => w.id === places[at].id)
  return (
    <div>
      <Tabs label="Scene" shots={places} at={at} onPick={setAt} />
      {shot && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
          {shot.items.map((p, i) => (
            <li key={p.src} className={cn(i === 0 && shot.items.length % 2 === 1 && "col-span-2 sm:col-span-1")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- already made in the size it is shown in */}
              <img src={p.src} width={p.w} height={p.h} alt={`${p.label}: ${shot.name}`} loading="lazy" className="block h-auto w-full rounded-lg bg-muted" />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
                <span>{p.label}</span>
                {p.label === "Depth" && shot.range && (
                  <span className="text-xs text-muted-foreground">
                    <Scale range={shot.range} />
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {walk && walk.frames.length > 0 && (
        <div className="mt-10">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              <span className="block text-base font-semibold tracking-tight text-foreground">A walk through one scene</span>
              {walk.name}: frames as they come out for training, camera noise included
            </p>
            <div role="group" aria-label="Show the frames as" className="flex h-9 rounded-full border border-border p-[3px]">
              {["Colour", "Depth"].map((name, i) => (
                <button key={name} type="button" aria-pressed={depth === !!i} onClick={() => setDepth(!!i)} className={cn("rounded-full px-3.5 text-sm font-medium transition-colors", FOCUS, depth === !!i ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
                  {name}
                </button>
              ))}
            </div>
          </div>
          <ul key={walk.id} tabIndex={0} aria-label={`Frames of a walk through ${walk.name}`} className={cn("-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:scroll-px-0 sm:px-0", FOCUS)}>
            {walk.frames.map((f, i) => {
              const p = depth ? f.depth : f.colour
              return (
                <li key={f.colour.src} className="w-[min(78vw,420px)] flex-none snap-start">
                  {/* eslint-disable-next-line @next/next/no-img-element -- already made in the size it is shown in */}
                  <img src={p.src} width={p.w} height={p.h} alt={`${walk.name}, frame ${i + 1}, ${depth ? "depth" : "colour"}`} loading="lazy" className="block h-auto w-full rounded-lg bg-muted" />
                  <div className="mt-2 flex h-5 items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {i + 1} of {walk.frames.length}
                      {f.focal35 && `, ${f.focal35} mm lens`}
                    </span>
                    {depth && f.range && <Scale range={f.range} />}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

/** One camera, one large picture, and a picker for the weather and light. */
export function Conditions({ title, shots }: { title: string; shots: Shot[] }) {
  const [at, setAt] = useState(0)
  const [look, setLook] = useState(0)
  const shot = shots[at]
  const now = shot.items[Math.min(look, shot.items.length - 1)]
  return (
    <div>
      <Heading title={title} shot={shot} />
      <Tabs
        label="Scene"
        shots={shots}
        at={at}
        onPick={(i) => {
          setAt(i)
          setLook(0)
        }}
      />
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_220px] lg:gap-6">
        <div className="relative overflow-hidden rounded-xl bg-muted" style={{ aspectRatio: `${now.w} / ${now.h}` }}>
          {shot.items.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element -- already made in the size it is shown in
            <img
              key={p.src}
              src={p.src}
              alt={p === now ? `${shot.name}: ${p.label}` : ""}
              aria-hidden={p !== now}
              loading="lazy"
              className={cn("absolute inset-0 h-full w-full object-contain transition-opacity duration-500 motion-reduce:transition-none", p === now ? "opacity-100" : "opacity-0")}
            />
          ))}
        </div>
        <div role="group" aria-label="Weather and light" className="grid grid-cols-3 content-start gap-2 lg:grid-cols-1 lg:gap-3">
          {shot.items.map((p, i) => (
            <button key={p.src} type="button" aria-pressed={p === now} onClick={() => setLook(i)} className={cn("items-center gap-3 rounded-md text-left lg:flex", FOCUS)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- the large picture again */}
              <img src={p.src} alt="" loading="lazy" className={cn("block aspect-[4/3] w-full rounded-md bg-muted object-cover lg:w-28", p === now && "ring-2 ring-foreground ring-offset-2 ring-offset-background")} />
              <span className={cn("mt-1.5 block text-xs leading-snug lg:mt-0 lg:text-sm", p === now ? "font-medium" : "text-muted-foreground")}>{p.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
