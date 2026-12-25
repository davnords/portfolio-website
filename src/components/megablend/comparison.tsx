import Image from "next/image"

import { Slider } from "./slider"

const DIR = "/projects/megablend/compare"

/* aligned: the render is taken from the photo's own camera, so that a slider can swap one for the other in place. */
const PAIRS = [
  {
    id: "beiteddine",
    name: "Beiteddine Palace, Lebanon",
    width: 1186,
    height: 882,
    aligned: true,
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
    aligned: true,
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
    aligned: true,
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
    aligned: true,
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
    width: 1100,
    height: 550,
    aligned: false,
    note: "Here the render is not from the photo's viewpoint: both stand on the axis of the hall, at different distances.",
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

/** A real photo and a render of the same place: with a slider where both share the camera, else side by side. */
export function Comparison() {
  return (
    <div className="space-y-12">
      {PAIRS.map((p) => (
        <figure key={p.id}>
          {p.aligned ? (
            <Slider photo={`${DIR}/${p.id}_photo.webp`} render={`${DIR}/${p.id}_render.webp`} name={p.name} width={p.width} height={p.height} />
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
              {(["photo", "render"] as const).map((kind) => (
                <div key={kind} className="relative overflow-hidden rounded-xl border border-border">
                  <Image
                    src={`${DIR}/${p.id}_${kind}.webp`}
                    alt={kind === "photo" ? `Photo of ${p.name}` : `Our render of ${p.name}`}
                    width={p.width}
                    height={p.height}
                    sizes="(max-width: 640px) 100vw, 500px"
                    className="h-auto w-full"
                  />
                  <span className="absolute left-3 top-3 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur">
                    {kind === "photo" ? "Photo" : "Render"}
                  </span>
                </div>
              ))}
            </div>
          )}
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
      ))}
    </div>
  )
}
