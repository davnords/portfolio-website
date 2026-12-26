import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ModeToggle } from "@/components/mode-toggle"
import { Comparison } from "@/components/megablend/comparison"
import { Places } from "@/components/megablend/places"
import { SOURCES } from "@/components/megablend/sources"

export const metadata: Metadata = {
  title: "MegaBlend: Replicating Real Places with GPT Astra 6.3",
  description: "Metric Blender copies of real places that can be rendered with any camera, in any light and season.",
  robots: { index: false, follow: false },
}

function SectionHeading({ eyebrow, title, lead }: { eyebrow: string; title: string; lead?: React.ReactNode }) {
  return (
    <div className="mb-10">
      <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{eyebrow}</p>
      <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
      {lead && <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground">{lead}</p>}
    </div>
  )
}

export default function MegablendPage() {
  return (
    <main className="min-h-screen bg-background">
      <header className="fixed top-0 z-40 w-full border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/" className="flex items-center gap-2 text-muted-foreground hover:text-foreground">
              <ArrowLeftIcon className="h-4 w-4" />
              Back
            </Link>
          </Button>
          <ModeToggle />
        </div>
      </header>

      {/* ---------------------------------------------------------- hero */}
      <section className="mx-auto w-full max-w-4xl px-4 pb-12 pt-32 text-center sm:px-6 sm:pb-16 sm:pt-40">
        <h1>
          <span className="block text-6xl font-bold tracking-tighter sm:text-8xl md:text-9xl">
            Mega<span className="text-muted-foreground/60">Blend</span>
          </span>
          <span className="mt-5 block text-balance text-2xl font-semibold leading-tight tracking-tight text-muted-foreground sm:text-3xl md:text-4xl">
            Replicating Real Places <span className="text-foreground">with GPT Astra 6.3</span>
          </span>
        </h1>
        <p className="mx-auto mt-8 max-w-xl leading-relaxed text-muted-foreground">
          MegaBlend rebuilds real places as Blender scenes in true metres. They can be rendered with any camera, in any
          light and season, as training data for 3D vision.
        </p>
      </section>

      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
        {/* ----------------------------------------------------------- viewer */}
        <section id="explore" className="scroll-mt-20 pb-16 sm:pb-20">
          <SectionHeading
            eyebrow="Explore"
            title="Look around inside the scenes"
            lead="Pick a place, look in every direction, and walk from point to point. Each point is a 360° render with exact depth, so moving between two of them shows the real parallax. Switch to depth, change the lens, or let fog come in. At Beiteddine Palace, the Painted Mosque, the Chapel Bridge and the Great Buddha Hall, 3D opens the scene itself as a model to turn, zoom and fly through."
          />
          <Places />
        </section>

        {/* ------------------------------------------------- photo and render */}
        <section className="border-t border-border py-16 sm:py-20">
          <SectionHeading
            eyebrow="Compare"
            title="Real photo, rendered scene"
            lead="Drag the divider to go from a photograph to our Blender scene, seen by the same camera under its own sky."
          />
          <Comparison />
        </section>

        {/* ---------------------------------------------------------- sources */}
        <section className="border-t border-border py-16 sm:py-20">
          <SectionHeading eyebrow="Credits" title="Map, terrain and model sources" />
          <dl className="grid gap-x-10 gap-y-6 text-sm leading-relaxed sm:grid-cols-2">
            {SOURCES.map((s) => (
              <div key={s.place}>
                <dt className="font-semibold">{s.place}</dt>
                <dd className="mt-1 text-muted-foreground">
                  {s.credits.map((c, i) => (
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
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </main>
  )
}
