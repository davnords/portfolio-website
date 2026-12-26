import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"

import { ModeToggle } from "@/components/mode-toggle"
import { Bars, Growth } from "@/components/megablend/charts"
import { Comparison } from "@/components/megablend/comparison"
import { Library } from "@/components/megablend/library"
import { pictureUrl, sceneHash, type Credit } from "@/components/megablend/library-data"
import { Nav } from "@/components/megablend/nav"
import { PairWall } from "@/components/megablend/pairs"
import { Places } from "@/components/megablend/places"
import { conditions, heroScenes, layers, librarySources, pairs, shownScenes, stats, walks } from "@/components/megablend/project-data"
import { Conditions, Frames } from "@/components/megablend/shots"
import { SOURCES } from "@/components/megablend/sources"

export const metadata: Metadata = {
  title: "MegaBlend: Replicating Real Places with GPT Astra 6.3",
  description: "Metric Blender copies of real places that can be rendered with any camera, in any light and season.",
  robots: { index: false, follow: false },
}

const number = (n: number) => n.toLocaleString("en-US")
const ranked = <T extends { n: number }>(list: T[]) => [...list].sort((a, b) => b.n - a.n)
const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"

const PARTS = [
  { id: "library", name: "Map" },
  { id: "numbers", name: "Numbers" },
  { id: "quality", name: "Quality" },
  { id: "data", name: "Data" },
  { id: "explore", name: "3D" },
]

const STEPS = [
  { name: "Collect", text: "Photos with free licences, maps and height data give the shape, size and look of the place." },
  { name: "Build", text: "The agent writes the scene in Blender as code, in true metres." },
  { name: "Compare", text: "It renders the scene, holds the renders against the photos, and revises." },
  { name: "Check", text: "Scale, holes, floating parts, camera clearance and labels are tested." },
]

function Section({ id, title, lead, children }: { id?: string; title: string; lead?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-16 border-t border-border py-14 sm:py-20">
      <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
      {lead && <p className="mt-2 max-w-2xl leading-relaxed text-muted-foreground">{lead}</p>}
      <div className="mt-8">{children}</div>
    </section>
  )
}

function Credits({ list }: { list: Credit[] }) {
  return list.map((c, i) => (
    <span key={i} className="block">
      {c.url ? (
        <a
          href={c.url}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-border underline-offset-2 transition-colors hover:text-foreground"
        >
          {c.text}
        </a>
      ) : (
        c.text
      )}
    </span>
  ))
}

export default function MegablendPage() {
  const { places, goal, countries, continents, photos, renders, kinds, regions, topCountries, settings, challenges, growth, stages, asOf } = stats
  const figures = [
    { n: places, name: "places" },
    { n: countries, name: "countries" },
    { n: continents, name: "continents" },
    { n: stages?.find((s) => s.name === "Finished and checked")?.n, name: "finished and checked" },
    { n: goal, name: "places is the goal" },
  ].filter((f): f is { n: number; name: string } => !!f.n)
  const parts = PARTS.filter((p) => p.id !== "data" || layers.length + walks.length + conditions.length > 0)
  const day = asOf && new Date(`${asOf}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

  return (
    <main className="min-h-screen overflow-x-clip bg-background">
      <header className="fixed top-0 z-40 w-full border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
          <Link href="/" aria-label="Back" className={`flex h-9 items-center gap-2 rounded-full px-2 text-sm text-muted-foreground transition-colors hover:text-foreground ${FOCUS}`}>
            <ArrowLeftIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Back</span>
          </Link>
          <Nav parts={parts} />
          <ModeToggle />
        </div>
      </header>

      {/* ---------------------------------------------------------- hero */}
      <section className="pt-14">
        <div className="mx-auto w-full max-w-6xl px-4 pb-8 pt-10 sm:px-6 sm:pt-10">
          <h1 className="text-balance tracking-tight">
            <span className="block text-5xl font-bold tracking-tighter sm:text-7xl">
              Mega<span className="text-muted-foreground/60">Blend</span>
            </span>
            <span className="mt-2 block text-xl font-semibold text-muted-foreground sm:text-2xl">
              Replicating Real Places <span className="text-foreground">with GPT Astra 6.3</span>
            </span>
          </h1>
          <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground">
            Real places rebuilt as Blender scenes in true metres, ready to be rendered with any camera, in any light and weather, as training data for 3D vision.
          </p>
        </div>
        {heroScenes.length > 0 && (
          <ul className="grid grid-cols-3 gap-1 sm:grid-cols-4 lg:grid-cols-6">
            {heroScenes.slice(0, 6).map((s, i) => (
              <li key={s.id} className={i >= 4 ? "sm:hidden lg:block" : undefined}>
                <a href={sceneHash(s.id)} className="group relative block aspect-[4/3] overflow-hidden bg-muted outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  {/* eslint-disable-next-line @next/next/no-img-element -- already small */}
                  <img src={pictureUrl(s.id, 0)} alt={`Render of ${s.name}, ${s.country}`} width={720} height={540} className="h-full w-full object-cover" />
                  <span className="absolute inset-x-0 bottom-0 hidden bg-gradient-to-t from-black/70 to-transparent p-3 pt-8 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 sm:block">
                    {s.name}, {s.country}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
        {figures.length > 0 && (
          <dl className="mx-auto flex w-full max-w-6xl flex-wrap gap-x-10 gap-y-4 px-4 py-7 sm:justify-between sm:px-6">
            {figures.map((f) => (
              <div key={f.name} className="flex flex-col-reverse">
                <dt className="text-sm text-muted-foreground">{f.name}</dt>
                <dd className="text-3xl font-bold tracking-tight sm:text-4xl">{number(f.n)}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        {/* ---------------------------------------------------------- library */}
        <section id="library" className="scroll-mt-14 border-t border-border pb-14 pt-8 sm:pb-20">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">The library</h2>
            <p className="text-sm text-muted-foreground">
              {places && places > shownScenes ? `${number(shownScenes)} of ${number(places)} places shown. ` : ""}Every picture is a render.
            </p>
          </div>
          <Library />
        </section>

        {/* ---------------------------------------------------------- numbers */}
        <Section id="numbers" title="The dataset in numbers" lead={<>{places ? `All ${number(places)} places` : "All places"}{day && `, as of ${day}`}. Press a kind of place or a part of the world to see those shown in the library.</>}>
          <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
            {growth && growth.length > 1 && <Growth rows={growth} goal={goal} className="lg:col-span-2" />}
            <div className="flex flex-col gap-4 sm:gap-5">
              {kinds && <Bars title="Kinds of place" rows={ranked(kinds)} field="kind" />}
              {challenges && <Bars title="What makes them hard" note="A place can have several of these" rows={ranked(challenges)} className="lg:flex-1" />}
            </div>
            <div className="flex flex-col gap-4 sm:gap-5">
              {regions && <Bars title="Parts of the world" rows={ranked(regions)} field="region" />}
              {topCountries && <Bars title="Countries with the most places" rows={topCountries.slice(0, 7)} />}
              {settings && <Bars title="Inside or outside" rows={settings} className="lg:flex-1" />}
            </div>
            {(photos || renders) && (
              <dl className="grid grid-cols-2 gap-4 rounded-xl border border-border p-5 sm:p-6 lg:col-span-2 lg:gap-5">
                {[
                  { n: photos, name: "photos of the real places" },
                  { n: renders, name: "renders of the scenes" },
                ].map(
                  (f) =>
                    f.n && (
                      <div key={f.name} className="flex flex-col-reverse justify-end">
                        <dt className="text-sm text-muted-foreground">{f.name}</dt>
                        <dd className="text-3xl font-bold tracking-tight">{number(f.n)}</dd>
                      </div>
                    ),
                )}
              </dl>
            )}
          </div>
        </Section>

        {/* ---------------------------------------------------------- quality */}
        <Section id="quality" title="Real photo, rendered scene" lead="Drag the divider to go from the photograph to our scene, seen from the same spot.">
          <Comparison />
          {pairs.length > 0 && (
            <div className="mt-14">
              <h3 className="mb-5 text-lg font-semibold tracking-tight">
                More pairs <span className="font-normal text-muted-foreground">photo on the left, render on the right</span>
              </h3>
              <PairWall pairs={pairs} />
            </div>
          )}
        </Section>

        {/* ---------------------------------------------------------- data */}
        {layers.length + walks.length + conditions.length > 0 && (
          <Section id="data" title="What every scene gives" lead="Every render comes with its exact camera and depth in metres, and the same camera can look again in other weather.">
            <div className="space-y-14">
              {(layers.length > 0 || walks.length > 0) && <Frames layers={layers} walks={walks} />}
              {conditions.length > 0 && <Conditions title="One camera, other weather and light" shots={conditions} />}
            </div>
          </Section>
        )}

        {/* ---------------------------------------------------------- 3D */}
        <Section id="explore" title="Step inside" lead="Look around in 360° with exact depth, walk from point to point, or open the scene as a 3D model to turn and fly through.">
          <Places />
        </Section>

        {/* ---------------------------------------------------------- method */}
        <Section title="How a scene is made">
          <ol className="grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.name} className="border-t-2 border-foreground pt-3">
                <h3 className="font-semibold">
                  {i + 1}. {s.name}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
              </li>
            ))}
          </ol>
        </Section>

        {/* ---------------------------------------------------------- progress */}
        {places && goal && (
          <Section title="Where we are" lead={<>Work in progress{day && `, as of ${day}`}.</>}>
            <div className="flex items-baseline justify-between gap-4">
              <p>
                <span className="text-4xl font-bold tracking-tight sm:text-5xl">{number(places)}</span> <span className="text-muted-foreground">of {number(goal)} places</span>
              </p>
              <p className="text-muted-foreground">{Math.round((places / goal) * 100)}%</p>
            </div>
            <div role="img" aria-label={`${number(places)} of ${number(goal)} places`} className="mt-4 h-2 overflow-hidden rounded-full" style={{ background: "color-mix(in srgb, var(--series-1) 20%, transparent)" }}>
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, (places / goal) * 100)}%`, background: "var(--series-1)" }} />
            </div>
            {stages && (
              <dl className="mt-10 grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
                {stages.map((s) => (
                  <div key={s.name}>
                    <dt className="text-sm font-medium">{s.name}</dt>
                    <dd>
                      <span className="mt-1 block text-2xl font-bold tracking-tight">{number(s.n)}</span>
                      {s.about && <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{s.about}</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </Section>
        )}

        {/* ---------------------------------------------------------- credits */}
        <section className="border-t border-border py-10 text-sm leading-relaxed">
          <h2 className="mb-3 font-semibold">Credits</h2>
          <details>
            <summary className={`w-fit cursor-pointer rounded text-muted-foreground hover:text-foreground ${FOCUS}`}>The 3D places</summary>
            <dl className="mb-6 mt-4 grid gap-x-10 gap-y-6 sm:grid-cols-2">
              {SOURCES.map((s) => (
                <div key={s.place}>
                  <dt className="font-semibold">{s.place}</dt>
                  <dd className="mt-1 text-muted-foreground">
                    <Credits list={s.credits} />
                  </dd>
                </div>
              ))}
            </dl>
          </details>
          {librarySources.length > 0 && (
            <details className="mt-2">
              <summary className={`w-fit cursor-pointer rounded text-muted-foreground hover:text-foreground ${FOCUS}`}>Maps and heights of the library</summary>
              <div className="mt-4 gap-x-10 text-muted-foreground sm:columns-2 [&>span]:mb-2 [&>span]:break-inside-avoid">
                <Credits list={librarySources} />
              </div>
              <p className="mt-3 text-muted-foreground">Further sources of a single scene are listed where it opens in the library.</p>
            </details>
          )}
        </section>
      </div>
    </main>
  )
}
