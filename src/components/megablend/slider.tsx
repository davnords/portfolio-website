"use client"

import { useRef, useState } from "react"
import Image from "next/image"
import { ChevronsLeftRightIcon } from "lucide-react"

import { cn } from "@/lib/utils"

type Props = { photo: string; render: string; name: string; width: number; height: number }

const LABEL = "pointer-events-none absolute top-3 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur transition-opacity"

/** Photo on the left of a divider, render on the right. Drag anywhere on the picture, or use the arrow keys. */
export function Slider({ photo, render, name, width, height }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [at, setAt] = useState(50)

  const follow = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    setAt(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
  }
  const image = { width, height, sizes: "(max-width: 1024px) 100vw, 992px", draggable: false }

  return (
    <div
      ref={box}
      // up and down still scrolls the page on a touch screen
      className="relative cursor-ew-resize touch-pan-y select-none overflow-hidden rounded-xl border border-border"
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        input.current?.focus({ preventScroll: true })
        e.preventDefault()
        if (e.pointerType === "mouse") follow(e)
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && follow(e)}
      onClick={(e) => e.detail && follow(e as unknown as React.PointerEvent)}
    >
      <Image {...image} src={render} alt={`Our render of ${name}`} className="block h-auto w-full" />
      <Image {...image} src={photo} alt={`Photo of ${name}`} className="absolute inset-0 h-full w-full" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }} />
      <span className={cn(LABEL, "left-3", at < 12 && "opacity-0")}>Photo</span>
      <span className={cn(LABEL, "right-3", at > 88 && "opacity-0")}>Render</span>
      <input
        ref={input}
        type="range"
        min={0}
        max={100}
        step={1}
        value={Math.round(at)}
        onChange={(e) => setAt(Number(e.target.value))}
        aria-label={`Photo or render of ${name}`}
        aria-valuetext={`${Math.round(at)} % photo`}
        className="peer sr-only"
      />
      <div
        className="pointer-events-none absolute inset-y-0 -ml-px w-0.5 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.25)] peer-focus-visible:[&>span]:ring-4 peer-focus-visible:[&>span]:ring-white/60"
        style={{ left: `${at}%` }}
      >
        <span className="absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-black/10 bg-white text-neutral-950 shadow-lg">
          <ChevronsLeftRightIcon className="h-5 w-5" />
        </span>
      </div>
    </div>
  )
}
