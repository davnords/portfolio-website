"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import type { Pair, Picture } from "./project-data"

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
const BUTTON = cn("inline-flex h-9 items-center justify-center gap-2 rounded-full border border-border px-3.5 text-sm font-medium transition-colors hover:bg-accent", FOCUS)
const LINK = "underline decoration-border underline-offset-2 transition-colors hover:text-foreground"

/** Two pictures side by side at the same height, each in its own shape: nothing is cut off. */
function Two({ pair, large }: { pair: Pair; large?: boolean }) {
  const one = (p: Picture, alt: string) => (
    <span className="block min-w-0" style={{ flexGrow: p.w / p.h, flexBasis: 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- already made in the size it is shown in */}
      <img src={p.src} width={p.w} height={p.h} alt={alt} loading={large ? "eager" : "lazy"} className="block h-auto w-full bg-muted" />
    </span>
  )
  return (
    <span className={cn("flex", large ? "flex-col gap-2 sm:flex-row" : "gap-1")}>
      {one(pair.photo, `Photo of ${pair.name}`)}
      {one(pair.render, `Render of ${pair.name}`)}
    </span>
  )
}

function Credit({ pair, title }: { pair: Pair; title?: boolean }) {
  const c = pair.credit
  return (
    <>
      Photo:{" "}
      <a href={c.url} target="_blank" rel="noopener noreferrer" className={LINK}>
        {title && c.title ? `${c.title}, by ${c.author}` : c.author}
      </a>
      ,{" "}
      {c.licenseUrl ? (
        <a href={c.licenseUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
          {c.license}
        </a>
      ) : (
        c.license
      )}
    </>
  )
}

/** Photos on the left, our renders on the right. */
export function PairWall({ pairs, first = 6 }: { pairs: Pair[]; first?: number }) {
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  return (
    <>
      <ul className="grid gap-x-6 gap-y-8 md:grid-cols-2">
        {pairs.map((p, i) => (
          <li key={p.id} className={cn(!all && i >= first && "hidden")}>
            <button type="button" onClick={() => setOpen(i)} aria-label={`Open photo and render of ${p.name}`} className={cn("block w-full cursor-zoom-in overflow-hidden rounded-lg", FOCUS)}>
              <Two pair={p} />
            </button>
            <p className="mt-2 text-sm font-medium leading-snug">
              {p.name} <span className="font-normal text-muted-foreground">{p.where}</span>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              <Credit pair={p} />
            </p>
          </li>
        ))}
      </ul>
      {pairs.length > first && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className={cn(BUTTON, "mx-auto mt-8 flex")}>
          {all ? "Show fewer" : `Show all ${pairs.length} pairs`}
        </button>
      )}
      {open !== null && <Large pair={pairs[open]} onClose={() => setOpen(null)} onStep={(d) => setOpen((open + d + pairs.length) % pairs.length)} />}
    </>
  )
}

function Large({ pair, onClose, onStep }: { pair: Pair; onClose: () => void; onStep: (d: number) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    const before = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = before
      d.close()
    }
  }, [])
  // both pictures and the text fit into the window
  const wide = pair.photo.w / pair.photo.h + pair.render.w / pair.render.h
  return (
    <dialog
      ref={dialog}
      aria-label={`Photo and render of ${pair.name}`}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onStep(-1)
        if (e.key === "ArrowRight") onStep(1)
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto overscroll-contain bg-background p-0 text-foreground backdrop:bg-black/70 sm:m-auto sm:h-fit sm:max-h-[96dvh] sm:w-[min(1600px,96vw,var(--wide))] sm:rounded-2xl sm:border sm:border-border"
      style={{ "--wide": `calc((96dvh - 150px) * ${wide.toFixed(3)} + 40px)` } as React.CSSProperties}
    >
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
        <div className="flex gap-2">
          <button type="button" onClick={() => onStep(-1)} className={BUTTON}>
            <ChevronLeftIcon className="-ml-1 h-4 w-4" />
            Previous
          </button>
          <button type="button" onClick={() => onStep(1)} className={BUTTON}>
            Next
            <ChevronRightIcon className="-mr-1 h-4 w-4" />
          </button>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className={cn(BUTTON, "w-9 px-0")}>
          <XIcon className="h-4 w-4" />
        </button>
      </div>
      <div key={pair.id} className="px-4 pb-4 sm:px-5 sm:pb-5">
        <Two pair={pair} large />
        <div className="mt-3 flex flex-wrap justify-between gap-x-6 gap-y-1 text-sm">
          <p className="font-medium">
            {pair.name} <span className="font-normal text-muted-foreground">{pair.where}</span>
          </p>
          <p className="text-muted-foreground">
            <Credit pair={pair} title />. The other picture is our render.
          </p>
        </div>
      </div>
    </dialog>
  )
}
