"use client"

import { useState } from "react"
import Image from "next/image"

import { cn } from "@/lib/utils"
import { Slider } from "./slider"

const DIR = "/projects/megablend/compare"

/* Every render is taken from its photo's own camera, so that a slider can swap one for the other in place. */
const PAIRS = [
  {
    id: "beiteddine",
    name: "Beiteddine Palace, Lebanon",
    width: 1186,
    height: 882,
    photo: {
      title: "Beit el dine",
      url: "https://commons.wikimedia.org/wiki/File:Beit_el_dine.JPG",
      author: "Wissam.lahham",
      licence: "public domain",
      licenceUrl: "https://creativecommons.org/publicdomain/mark/1.0/",
    },
  },
  {
    id: "sarena",
    name: "Painted Mosque, Tetovo, North Macedonia",
    width: 1190,
    height: 784,
    photo: {
      title: "Šarena džamija in Tetovo",
      url: "https://www.flickr.com/photos/184004307@N07/50495740036/",
      author: "eastogg",
      licence: "CC BY 2.0",
      licenceUrl: "https://creativecommons.org/licenses/by/2.0/",
    },
  },
  {
    id: "kapellbruecke",
    name: "Chapel Bridge, Lucerne, Switzerland",
    width: 1181,
    height: 772,
    photo: {
      title: "Ansichten von Luzern",
      url: "https://commons.wikimedia.org/wiki/File:20240906.Ansichten_von_Luzern.-016.8.jpg",
      author: "Bybbisch94",
      licence: "CC BY 4.0",
      licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
    },
  },
  {
    id: "vianden",
    name: "Vianden Castle, Luxembourg",
    width: 1200,
    height: 673,
    photo: {
      title: "Vianden castel town",
      url: "https://commons.wikimedia.org/wiki/File:Vianden_castel_town.jpg",
      author: "Lexe-I",
      licence: "CC BY 2.0",
      licenceUrl: "https://creativecommons.org/licenses/by/2.0/",
    },
  },
  {
    id: "todaiji",
    name: "Great Buddha Hall, Tōdai-ji, Japan",
    width: 1200,
    height: 811,
    note: "The middle gate, which would stand in front of this view, is cut away in the render.",
    photo: {
      title: "Nara, Tōdai-ji temple",
      url: "https://commons.wikimedia.org/wiki/File:Nara,_T%C5%8Ddai-ji_temple,_%E6%9D%B1%E5%A4%A7%E5%AF%BA,_school_kids.jpg",
      author: "Marie-Sophie Mejan",
      licence: "CC BY 4.0",
      licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
    },
  },
]

const LINK = "underline decoration-border underline-offset-2 transition-colors hover:text-foreground"

/** A real photo and a render of the same place under one slider, and a picker for the place. */
export function Comparison() {
  const [at, setAt] = useState(0)
  const p = PAIRS[at]
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px] lg:gap-6">
      <figure className="min-w-0">
        <Slider key={p.id} photo={`${DIR}/${p.id}_photo.webp`} render={`${DIR}/${p.id}_render.webp`} name={p.name} width={p.width} height={p.height} />
        <figcaption className="mt-3 text-sm leading-relaxed text-muted-foreground">
          <span className="font-semibold text-foreground">{p.name}.</span> {p.note} Photo:{" "}
          <a href={p.photo.url} target="_blank" rel="noopener noreferrer" className={LINK}>
            {p.photo.title}
          </a>{" "}
          by {p.photo.author},{" "}
          <a href={p.photo.licenceUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
            {p.photo.licence}
          </a>
          , cropped and resized.
        </figcaption>
      </figure>
      <div role="group" aria-label="Place" className="grid grid-cols-5 content-start gap-2 lg:grid-cols-1 lg:gap-3">
        {PAIRS.map((q, i) => (
          <button
            key={q.id}
            type="button"
            aria-pressed={i === at}
            aria-label={q.name}
            onClick={() => setAt(i)}
            className={cn(
              "group flex items-center gap-3 rounded-md text-left text-sm leading-snug outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              i === at ? "font-medium" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Image
              src={`${DIR}/${q.id}_render.webp`}
              alt=""
              width={q.width}
              height={q.height}
              sizes="96px"
              className={cn("aspect-[4/3] w-full rounded-md object-cover transition-opacity lg:w-24", i === at ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : "opacity-75 group-hover:opacity-100")}
            />
            <span className="hidden lg:block">{q.name.split(",")[0]}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
