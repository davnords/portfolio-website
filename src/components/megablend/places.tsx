"use client"

import dynamic from "next/dynamic"
import { useCallback, useEffect, useState } from "react"
import { Rotate3dIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { MEDIA_URL, thumbUrl, type PlaceCard } from "./config"

// three.js is heavy: fetch it only once a place is opened
const Viewer = dynamic(() => import("./viewer").then((m) => m.Viewer), {
  ssr: false,
  loading: () => <div className="fixed inset-0 z-50 bg-neutral-950" />,
})

/** Cards for all places. The open one is kept in the address (#sarena), so that the back button and shared links work. */
export function Places() {
  const [places, setPlaces] = useState<PlaceCard[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    const read = () => setOpen(decodeURIComponent(window.location.hash.slice(1)) || null)
    read()
    window.addEventListener("popstate", read)
    window.addEventListener("hashchange", read)
    return () => {
      window.removeEventListener("popstate", read)
      window.removeEventListener("hashchange", read)
    }
  }, [])

  useEffect(() => {
    fetch(`${MEDIA_URL}/index.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { places: PlaceCard[] }) => setPlaces(d.places))
      .catch(() => setFailed(true))
  }, [])

  const show = useCallback((id: string | null) => {
    window.history.pushState(null, "", id ? `#${id}` : window.location.pathname)
    setOpen(id)
  }, [])
  const close = useCallback(() => show(null), [show])

  // #vianden opens the 360° view, #vianden-3d the model
  const solid = open?.endsWith("-3d") ?? false
  const id = solid ? open!.slice(0, -3) : open
  const card = id ? places?.find((p) => p.id === id) : undefined

  if (failed) return <p className="text-sm text-muted-foreground">The places could not be loaded. Please try again later.</p>
  return (
    <>
      {/* two large cards, then rows of three */}
      <ul className="grid gap-3 sm:grid-cols-6 sm:gap-4">
        {(places ?? Array.from({ length: 5 }, () => null)).map((p, i) => (
          <li key={p?.id ?? i} className={i < 2 ? "sm:col-span-3" : "sm:col-span-2"}>
            {p ? (
              <a
                href={`#${p.id}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return
                  e.preventDefault()
                  show(p.id)
                }}
                className="group relative block aspect-[8/5] overflow-hidden rounded-xl border border-border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- may be served from separate file hosting */}
                <img
                  loading="lazy"
                  src={thumbUrl(p.id)}
                  alt={`${p.name}, ${p.country}, rendered`}
                  className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04] motion-reduce:transition-none"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent p-4 pt-16 text-white">
                  <h3 className={cn("font-semibold leading-snug tracking-tight", i < 2 && "sm:text-lg")}>{p.name}</h3>
                  <p className="mt-0.5 text-xs text-white/75">
                    {p.country}
                    {p.looks.length > 1 && ` · ${p.looks.join(", ").toLowerCase()}`}
                  </p>
                </div>
                <span className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-xl transition-colors group-hover:bg-white group-hover:text-neutral-950">
                  <Rotate3dIcon className="h-4 w-4" />
                </span>
              </a>
            ) : (
              <div className="aspect-[8/5] animate-pulse rounded-xl bg-muted" />
            )}
          </li>
        ))}
      </ul>
      {card && <Viewer key={open} card={card} solid={solid} onClose={close} />}
    </>
  )
}
