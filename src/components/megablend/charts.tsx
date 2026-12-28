"use client"

import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { askLibrary } from "./library-data"
import type { Count } from "./project-data"

/* One series everywhere, so one colour everywhere: the first of the site's checked chart colours. */
const INK = "var(--series-1)"
const number = (n: number) => n.toLocaleString("en-US")

function Figure({ title, note, className, children }: { title: string; note?: string; className?: string; children: React.ReactNode }) {
  return (
    <figure className={cn("min-w-0 rounded-xl border border-border p-5 sm:p-6", className)}>
      <figcaption className="mb-5">
        <h3 className="font-semibold tracking-tight">{title}</h3>
        {note && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}
      </figcaption>
      {children}
    </figure>
  )
}

/** Bars with their names and values. With a field, a row filters the library above. */
export function Bars({ title, note, rows, field, className }: { title: string; note?: string; rows: (Count & { id?: string })[]; field?: "kind" | "region"; className?: string }) {
  const most = Math.max(...rows.map((r) => r.n), 1)
  return (
    <Figure title={title} note={note} className={className}>
      <ul className={cn("text-sm", field ? "-mx-2" : "space-y-1")}>
        {rows.map((r) => {
          const inner = (
            <>
              <span className="min-w-0 leading-snug">{r.name}</span>
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-3.5 min-w-[2px] rounded-r transition-opacity group-hover:opacity-80" style={{ width: `calc((100% - 3rem) * ${r.n / most})`, background: INK }} />
                <span className="tabular-nums text-muted-foreground">{number(r.n)}</span>
              </span>
            </>
          )
          const grid = "grid w-full grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] items-center gap-3 text-left sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]"
          return (
            <li key={r.name}>
              {field && r.id ? (
                <button
                  type="button"
                  onClick={() => askLibrary({ [field]: r.id })}
                  aria-label={`${r.name}, ${number(r.n)}. Show them in the library`}
                  className={cn(grid, "group rounded-md px-2 py-1.5 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring")}
                >
                  {inner}
                </button>
              ) : (
                <div className={cn(grid, "py-1")}>{inner}</div>
              )}
            </li>
          )
        })}
      </ul>
    </Figure>
  )
}

const day = (d: string) => Date.parse(`${d}T00:00:00Z`)
const date = (d: string | number, long = false) =>
  new Date(typeof d === "string" ? day(d) : d).toLocaleDateString("en-GB", { day: "numeric", month: long ? "long" : "short", ...(long && { year: "numeric" }), timeZone: "UTC" })

/** Places over time, with the goal as a dashed line. */
export function Growth({ rows, goal, className }: { rows: { date: string; n: number }[]; goal?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(1000)
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    const seen = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))))
    seen.observe(box.current!)
    return () => seen.disconnect()
  }, [])

  const H = W < 600 ? 230 : 280
  const pad = { l: 38, r: 46, t: 26, b: 28 }
  const last = rows[rows.length - 1]
  const [t0, t1] = [day(rows[0].date), day(last.date)]
  const top = Math.max(goal ?? 0, ...rows.map((r) => r.n)) * 1.02
  const x = (d: string) => pad.l + ((day(d) - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r)
  const y = (n: number) => H - pad.b - (n / top) * (H - pad.t - pad.b)
  const line = rows.map((r, i) => `${i ? "L" : "M"}${x(r.date).toFixed(1)} ${y(r.n).toFixed(1)}`).join("")
  const step = [50, 100, 250, 500, 1000, 2500].find((s) => top / s <= 5) ?? 5000
  const levels = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).filter((v) => !goal || v < goal * 0.95)
  // even steps back from the last day
  const days = Math.round((t1 - t0) / 864e5)
  const every = Math.max(1, Math.ceil(days / (W < 600 ? 4 : 8)))
  const dates = Array.from({ length: Math.floor(days / every) + 1 }, (_, i) => new Date(t1 - i * every * 864e5).toISOString().slice(0, 10)).reverse()
  const near = at === null ? null : rows[at]

  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    let best = 0
    rows.forEach((r, i) => {
      if (Math.abs(x(r.date) - px) < Math.abs(x(rows[best].date) - px)) best = i
    })
    setAt(best)
  }

  return (
    <Figure title="Places over time" note="Places in the library at the end of each day" className={className}>
      <div ref={box} className="relative">
        <svg
          width="100%"
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          tabIndex={0}
          role="img"
          aria-label={`${number(last.n)} places on ${date(last.date, true)}, up from ${number(rows[0].n)} on ${date(rows[0].date, true)}${goal ? `. Our first milestone is ${number(goal)} places` : ""}. The table below has every day.`}
          className="block touch-pan-y rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0
            if (!d) return
            e.preventDefault()
            setAt((i) => Math.min(rows.length - 1, Math.max(0, (i ?? rows.length - 1) + (i === null ? 0 : d))))
          }}
        >
          {levels.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="hsl(var(--border))" />
              <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
                {number(v)}
              </text>
            </g>
          ))}
          {dates.map((d, i) => (
            <text key={d} x={x(d)} y={H - 8} textAnchor={d === rows[0].date ? "start" : i === dates.length - 1 ? "end" : "middle"} className="fill-muted-foreground text-[11px]">
              {date(d)}
            </text>
          ))}
          {goal && (
            <>
              <line x1={pad.l} x2={W - pad.r} y1={y(goal)} y2={y(goal)} stroke="hsl(var(--muted-foreground))" strokeWidth={1.5} strokeDasharray="6 4" />
              <text x={pad.l} y={y(goal) - 8} className="fill-foreground text-xs font-medium">
                First milestone · {number(goal)}
              </text>
            </>
          )}
          <path d={`${line}L${x(last.date)} ${y(0)}L${x(rows[0].date)} ${y(0)}Z`} fill={INK} opacity={0.1} />
          <path d={line} fill="none" stroke={INK} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(last.date)} cy={y(last.n)} r={5} fill={INK} stroke="hsl(var(--background))" strokeWidth={2} />
          <text x={x(last.date) + 10} y={y(last.n) + 5} className="fill-foreground text-sm font-semibold">
            {number(last.n)}
          </text>
          {near && (
            <>
              <line x1={x(near.date)} x2={x(near.date)} y1={pad.t} y2={y(0)} stroke="hsl(var(--muted-foreground))" />
              <circle cx={x(near.date)} cy={y(near.n)} r={5} fill={INK} stroke="hsl(var(--background))" strokeWidth={2} />
            </>
          )}
        </svg>
        {near && (
          <div
            className="pointer-events-none absolute top-6 w-max rounded-lg border border-border bg-popover px-3 py-2 text-popover-foreground shadow-lg"
            style={x(near.date) < W / 2 ? { left: x(near.date) + 12 } : { right: W - x(near.date) + 12 }}
          >
            <p className="text-sm font-semibold">{number(near.n)} places</p>
            <p className="text-xs text-muted-foreground">{date(near.date, true)}</p>
          </div>
        )}
      </div>
      <details className="mt-3 text-sm">
        <summary className="w-fit cursor-pointer rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">Every day as a table</summary>
        <div className="mt-3 max-h-64 overflow-y-auto">
          <table className="tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="pr-10 font-normal">Day</th>
                <th className="text-right font-normal">Places</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.date}>
                  <td className="pr-10">{date(r.date, true)}</td>
                  <td className="text-right">{number(r.n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Figure>
  )
}
