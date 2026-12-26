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

/** A real photo and a render of the same place under one slider. */
export function Comparison() {
  return (
    <div className="space-y-12">
      {PAIRS.map((p) => (
        <figure key={p.id}>
          <Slider photo={`${DIR}/${p.id}_photo.webp`} render={`${DIR}/${p.id}_render.webp`} name={p.name} width={p.width} height={p.height} />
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
