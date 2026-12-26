"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronLeftIcon, ChevronRightIcon, MapPinIcon, Rotate3dIcon, XIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { cellStyle, pictureUrl, type LibraryData } from "./library-data"

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
const BUTTON = cn("inline-flex h-9 items-center justify-center gap-2 rounded-full border border-border px-3.5 text-sm font-medium transition-colors hover:bg-accent", FOCUS)

type Props = {
  data: LibraryData
  index: number
  /** also one of the places with a 360° view and a 3D model */
  featured: boolean
  onClose: () => void
  onStep: (d: number) => void
  onMap: () => void
}

/** One scene of the library: its renders and what it is. */
export function LibraryPanel({ data, index, featured, onClose, onStep, onMap }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const s = data.scenes[index]
  const kind = data.kinds.find((k) => k.id === s.kind)?.name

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
  useEffect(() => {
    dialog.current!.scrollTop = 0
  }, [index])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="library-scene"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onStep(-1)
        if (e.key === "ArrowRight") onStep(1)
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto overscroll-contain bg-background p-0 text-foreground backdrop:bg-black/70 sm:m-auto sm:h-fit sm:max-h-[94dvh] sm:w-[min(1040px,94vw)] sm:rounded-2xl sm:border sm:border-border"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-background px-4 py-2.5 sm:px-5">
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
      <div className="grid gap-6 p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_260px]">
        <Pictures key={s.id} data={data} index={index} />
        <div className="text-sm leading-relaxed">
          <h3 id="library-scene" className="text-xl font-bold leading-snug tracking-tight">
            {s.name}
          </h3>
          <p className="mt-1 text-muted-foreground">{s.where}</p>
          {kind && <p className="mt-3 inline-block rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">{kind}</p>}
          {s.about && <p className="mt-4">{s.about}</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={onMap} className={BUTTON}>
              <MapPinIcon className="h-4 w-4" />
              Show on map
            </button>
            {featured && (
              // the places above listen to the address
              <button type="button" onClick={() => (window.location.hash = `${s.id}-3d`)} className={cn(BUTTON, "border-foreground bg-foreground text-background hover:bg-foreground/85")}>
                <Rotate3dIcon className="h-4 w-4" />
                Open in 3D
              </button>
            )}
          </div>
          {!!s.credits?.length && (
            <details key={s.id} className="mt-6 text-xs text-muted-foreground">
              <summary className={cn("w-fit cursor-pointer rounded font-semibold hover:text-foreground", FOCUS)}>Sources ({s.credits.length})</summary>
              {s.credits.map((c, i) => (
                <p key={i} className="mt-1 break-words">
                  {c.url ? (
                    <a href={c.url} target="_blank" rel="noopener noreferrer" className="underline decoration-border underline-offset-2 transition-colors hover:text-foreground">
                      {c.text}
                    </a>
                  ) : (
                    c.text
                  )}
                </p>
              ))}
            </details>
          )}
        </div>
      </div>
    </dialog>
  )
}

function Pictures({ data, index }: { data: LibraryData; index: number }) {
  const s = data.scenes[index]
  const [view, setView] = useState(0)
  const [there, setThere] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const count = Math.max(1, s.n)
  return (
    <div>
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
        {/* the small picture stands in until the render is there */}
        <div aria-hidden className="absolute inset-x-0 top-1/2 aspect-square -translate-y-1/2 scale-105 blur-md" style={cellStyle(data, index)} />
        {/* eslint-disable-next-line @next/next/no-img-element -- already made in the size it is shown in */}
        <img
          key={view}
          src={pictureUrl(s.id, view)}
          alt={count > 1 ? `Render ${view + 1} of ${count} of ${s.name}` : `Render of ${s.name}`}
          onLoad={() => setThere(view)}
          onError={() => setFailed(true)}
          className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-300 motion-reduce:transition-none", there === view ? "opacity-100" : "opacity-0")}
        />
        {failed && there !== view && <p className="absolute inset-x-0 bottom-3 text-center text-xs text-white [text-shadow:0_1px_3px_rgb(0_0_0)]">This picture could not be loaded.</p>}
      </div>
      {count > 1 && (
        <div role="group" aria-label="Views" className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
          {Array.from({ length: count }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`View ${i + 1}`}
              aria-pressed={i === view}
              onClick={() => {
                setFailed(false)
                setView(i)
              }}
              className={cn("relative aspect-[4/3] overflow-hidden rounded-md bg-muted transition-opacity", FOCUS, i === view ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : "opacity-75 hover:opacity-100")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- small already */}
              <img src={pictureUrl(s.id, i)} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
