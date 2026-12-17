import { Button } from "@/components/ui/button"
import { GithubIcon, LinkedinIcon, MailIcon, DownloadIcon, YoutubeIcon, ExternalLinkIcon, FileTextIcon, PresentationIcon, QuoteIcon, ArrowUpRightIcon } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import Carousel from "@/components/ui/carousel"
import { FlipWords } from "@/components/ui/flip-words"
import { SiteNav } from "@/components/site-nav"
import { Tooltip } from "@/components/ui/tooltip-card"
import { GlobeClient } from "@/components/globe-client"
import { ImpactChart } from "@/components/impact-chart"
import type { GlobeMarker } from "@/components/ui/3d-globe"
import { cn } from "@/lib/utils"
import { VENUE_TAG_COLORS } from "@/lib/venue"
import impact from "@/data/impact.json"

function GoogleScholarIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      <path d="M21.35 11.1H12v2.8h5.35c-.25 1.4-1.6 4.1-5.35 4.1-3.25 0-5.9-2.7-5.9-6s2.65-6 5.9-6c1.85 0 3.1.8 3.8 1.5l1.95-1.9C16.4 3.2 14.4 2 12 2 6.95 2 3 6 3 12s3.95 10 9 10c5.2 0 8.65-3.7 8.65-8.9 0-.6-.1-1.3-.3-2z" />
    </svg>
  );
}

const ME = "David Nordström"

const LINK_ICONS = {
  arxiv: FileTextIcon,
  pdf: DownloadIcon,
  code: GithubIcon,
  page: ExternalLinkIcon,
  bibtex: QuoteIcon,
} as const

type PublicationLink = {
  label: string
  href: string
  icon: keyof typeof LINK_ICONS
  internal?: boolean
}

type Publication = {
  title: string
  /** rendered in place of the title when the name has styling plain text can't carry */
  display?: React.ReactNode
  authors: string[]
  venue: string
  venueTone?: "conference" | "preprint"
  tag?: keyof typeof VENUE_TAG_COLORS
  image?: string
  summary?: React.ReactNode
  links: PublicationLink[]
}

/** Renders a full author list, bolding me and keeping equal-contribution asterisks. */
function AuthorList({ authors, className }: { authors: string[]; className?: string }) {
  return (
    <p className={cn("text-sm leading-relaxed text-muted-foreground", className)}>
      {authors.map((author, i) => {
        const equalContribution = author.endsWith("*")
        const name = equalContribution ? author.slice(0, -1) : author
        return (
          <span key={author}>
            <span className={name === ME ? "font-semibold text-foreground" : undefined}>{name}</span>
            {equalContribution && <sup>*</sup>}
            {i < authors.length - 1 && ", "}
          </span>
        )
      })}
    </p>
  )
}

function VenueLine({ pub, className }: { pub: Publication; className?: string }) {
  return (
    <p
      className={cn(
        "font-mono text-xs font-medium uppercase tracking-wider",
        pub.venueTone === "preprint" ? "text-muted-foreground" : "text-foreground",
        className,
      )}
    >
      {pub.venue}
      {pub.tag && (
        <>
          <span className="mx-1.5 text-muted-foreground/60">·</span>
          <span className={VENUE_TAG_COLORS[pub.tag]}>{pub.tag}</span>
        </>
      )}
    </p>
  )
}

function PublicationLinks({ links, className }: { links: PublicationLink[]; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2", className)}>
      {links.map((link) => {
        const Icon = LINK_ICONS[link.icon]
        const linkClassName =
          "inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-brand"
        const content = (
          <>
            <Icon className="h-3.5 w-3.5 shrink-0" />
            {link.label}
          </>
        )
        return link.internal ? (
          <Link key={link.label} href={link.href} className={linkClassName}>
            {content}
          </Link>
        ) : (
          <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer" className={linkClassName}>
            {content}
          </a>
        )
      })}
    </div>
  )
}

/** Highlighted paper: teaser figure alongside the full reference. */
function SelectedPublication({ pub }: { pub: Publication }) {
  return (
    <article className="group py-7 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-6 sm:flex-row">
        {pub.image && (
          <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-border transition duration-300 group-hover:-translate-y-0.5 group-hover:shadow-lg group-hover:ring-brand/40 sm:w-56">
            <Image
              src={pub.image}
              alt={`${pub.title} teaser figure`}
              fill
              sizes="(max-width: 640px) 100vw, 224px"
              className="object-contain p-1"
            />
          </div>
        )}
        <div className="min-w-0">
          <VenueLine pub={pub} />
          <h4 className="mt-2 text-base font-semibold leading-snug tracking-tight sm:text-lg">{pub.display ?? pub.title}</h4>
          <AuthorList authors={pub.authors} className="mt-1.5" />
          {pub.summary && <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{pub.summary}</p>}
          <PublicationLinks links={pub.links} className="mt-3.5" />
        </div>
      </div>
    </article>
  )
}

/** Compact reference-list entry for the remaining papers. */
function AdditionalPublication({ pub }: { pub: Publication }) {
  return (
    <article className="py-5 first:pt-0 last:pb-0">
      <VenueLine pub={pub} />
      <h4 className="mt-1.5 font-medium leading-snug tracking-tight">{pub.display ?? pub.title}</h4>
      <AuthorList authors={pub.authors} className="mt-1.5" />
      <PublicationLinks links={pub.links} className="mt-3" />
    </article>
  )
}

/**
 * Every section shares one frame: a numbered label column that sticks on wide
 * screens, and the content beside it. `wide` drops the content under the label
 * for things that need the full measure.
 */
function Section({
  id,
  index,
  title,
  aside,
  wide,
  children,
}: {
  id?: string
  index: string
  title: React.ReactNode
  aside?: React.ReactNode
  wide?: boolean
  children: React.ReactNode
}) {
  return (
    <section
      id={id}
      className={cn("scroll-mt-24 border-t py-14 sm:py-20", !wide && "lg:grid lg:grid-cols-[13rem_1fr] lg:gap-12")}
    >
      <div>
        <div className={cn(!wide && "lg:sticky lg:top-28")}>
          <p className="font-mono text-xs text-brand">{index}</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
          {aside && <div className="mt-3 text-sm leading-relaxed text-muted-foreground">{aside}</div>}
        </div>
      </div>
      <div className={cn("min-w-0", wide ? "mt-10" : "mt-8 lg:mt-1")}>{children}</div>
    </section>
  )
}

/** A dated entry: a mono meta column, then the content. Stack them in a divide-y list. */
function Row({ meta, children }: { meta: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 py-5 first:pt-0 last:pb-0 sm:grid-cols-[6.5rem_1fr] sm:gap-6">
      <div className="pt-0.5 font-mono text-xs text-muted-foreground">{meta}</div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** Small external link with a diagonal arrow, for talks and side references. */
function ArrowLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="group/link inline-flex items-center gap-1 text-sm font-medium text-foreground transition-colors hover:text-brand"
    >
      {children}
      <ArrowUpRightIcon className="h-3.5 w-3.5 transition-transform group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5" />
    </a>
  )
}

const PEOPLE = {
  kahl: {
    name: "Fredrik Kahl",
    title: "Prof. Fredrik Kahl",
    photo: "/team/kahl.jpg",
    bio: "Professor at Chalmers. Legend in computer vision, very mathematical. Always supportive.",
  },
  bokman: {
    name: "Georg Bökman",
    title: "Dr. Georg Bökman",
    photo: "/team/GeorgBoekman.jpg",
    bio: "PostDoc in Amsterdam, formerly at Chalmers. Equivariance legend. Best mentor.",
  },
  edstedt: {
    name: "Johan Edstedt",
    title: "Johan Edstedt",
    photo: "/team/edstedt.jpg",
    bio: "Now at Apple, formerly at Linköping University. Image matching guy, creator of RoMa and DKM. Great guy.",
  },
} as const

/** A name with a hover card: photo and a one-line bio. */
function Person({ who }: { who: keyof typeof PEOPLE }) {
  const p = PEOPLE[who]
  return (
    <Tooltip
      content={
        <div>
          <div className="relative aspect-square w-full">
            <Image src={p.photo} alt={p.name} fill className="rounded-sm object-cover" />
          </div>
          <div className="my-3 flex flex-col">
            <p className="text-base font-bold text-neutral-900 dark:text-neutral-100">{p.title}</p>
            <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">{p.bio}</p>
          </div>
        </div>
      }
    >
      <span className="cursor-pointer font-medium text-foreground underline decoration-muted-foreground/50 decoration-dotted underline-offset-4 transition-colors hover:decoration-brand">
        {p.name}
      </span>
    </Tooltip>
  )
}

const compact = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n)

function arxiv(id: string): PublicationLink {
  return { label: `arXiv:${id}`, href: `https://arxiv.org/abs/${id}`, icon: "arxiv" }
}

function bibtex(id: string): PublicationLink {
  return { label: "BibTeX", href: `https://arxiv.org/bibtex/${id}`, icon: "bibtex" }
}

function code(repo: string): PublicationLink {
  return { label: "Code", href: `https://github.com/${repo}`, icon: "code" }
}

/** The paper writes the name as \mathsf{A}\cdot LoMa: a sans-serif A and a centred dot. */
const ALOMA = (
  <span className="whitespace-nowrap">
    A<span className="mx-[0.06em]">·</span>LoMa
  </span>
)

const SELECTED_PUBLICATIONS: Publication[] = [
  {
    title: "LoMa: Local Feature Matching Revisited",
    authors: [
      `${ME}*`,
      "Johan Edstedt*",
      "Georg Bökman",
      "Jonathan Astermark",
      "Anders Heyden",
      "Viktor Larsson",
      "Mårten Wadenbäck",
      "Michael Felsberg",
      "Fredrik Kahl",
    ],
    venue: "ECCV 2026",
    tag: "Oral",
    image: "/projects/loma/teaser.png",
    summary: (
      <>
        Revisits local feature matching with large data mixtures and scaled compute.{" "}
        <span className="font-semibold text-foreground">+18.6 mAA</span> on HardMatch over ALIKED+LightGlue.
      </>
    ),
    links: [
      arxiv("2604.04931"),
      { label: "PDF", href: "/papers/LoMa.pdf", icon: "pdf" },
      code("davnords/loma"),
      { label: "Project page", href: "/loma", icon: "page", internal: true },
      { label: "HardMatch", href: "/loma/hardmatch", icon: "page", internal: true },
      bibtex("2604.04931"),
    ],
  },
  {
    title: "Poincar3: Multi-View Self-Distillation for 3D Representation Learning",
    authors: [ME, "Thibaut Loiseau", "Vincent Lepetit", "Michael Felsberg", "Guillaume Bourmaud", "Fredrik Kahl"],
    venue: "ICLR 2027",
    image: "/projects/poincar3/attention_grid.jpg",
    summary:
      "Multi-view self-distillation trained from scratch, with no RGB reconstruction and no 3D labels. Outperforms DINOv3, MuM, and Muskie on correspondence, pose estimation, and 3D reconstruction.",
    links: [
      arxiv("2609.39227"),
      code("davnords/poincar3"),
      { label: "Project page", href: "/poincar3", icon: "page", internal: true },
      { label: "BibTeX", href: "/poincar3#bibtex", icon: "bibtex", internal: true },
    ],
  },
  {
    title: "MuM: Multi-View Masked Image Modeling for 3D Vision",
    authors: [ME, "Johan Edstedt", "Fredrik Kahl", "Georg Bökman"],
    venue: "CVPR 2026",
    image: "/projects/mum/teaser.png",
    summary:
      "Feature encoder for 3D vision via multi-frame MAE. Beats DINOv3 and CroCo v2 on matching, reconstruction, and pose estimation.",
    links: [
      arxiv("2511.17309"),
      { label: "PDF", href: "/papers/MuM.pdf", icon: "pdf" },
      code("davnords/mum"),
      { label: "Project page", href: "/mum", icon: "page", internal: true },
      bibtex("2511.17309"),
    ],
  },
  {
    title: "Quick ViTs: Speeding up Vision Transformers through Equivariance",
    authors: [ME, "Johan Edstedt", "Fredrik Kahl", "Georg Bökman"],
    venue: "ECCV 2026",
    image: "/projects/octic/method.png",
    summary:
      "Builds 8-fold symmetry into Vision Transformers, reducing compute while improving performance through equivariance.",
    links: [arxiv("2505.15441"), code("davnords/octic-vits"), bibtex("2505.15441")],
  },
]

const ADDITIONAL_PUBLICATIONS: Publication[] = [
  {
    title: "VGGT-μ: Lightweight Relative Pose Regression at Scale",
    authors: [
      "Ludvig Dillén*",
      `${ME}*`,
      "Xinyue Zhang",
      "Yaroslava Lochman",
      "Janne Heikkilä",
      "Fredrik Kahl",
      "Viktor Larsson",
    ],
    venue: "Pre-print, 2026",
    venueTone: "preprint",
    links: [
      arxiv("2611.36151"),
      code("davnords/vggt-mu"),
      { label: "Project page", href: "/vggt-mu", icon: "page", internal: true },
      bibtex("2611.36151"),
    ],
  },
  {
    title: "ALoMa: Affine Correspondences Beyond Patches",
    display: <>{ALOMA}: Affine Correspondences Beyond Patches</>,
    authors: [ME, "Georg Bökman", "Viktor Larsson", "Fredrik Kahl", "Jonathan Ventura"],
    venue: "Pre-print, 2026",
    venueTone: "preprint",
    links: [arxiv("2611.18170"), code("davnords/loma"), bibtex("2611.18170")],
  },
  {
    title: "RoMa v2: Harder Better Faster Denser Feature Matching",
    authors: [
      "Johan Edstedt",
      ME,
      "Yushan Zhang",
      "Georg Bökman",
      "Jonathan Astermark",
      "Viktor Larsson",
      "Anders Heyden",
      "Fredrik Kahl",
      "Mårten Wadenbäck",
      "Michael Felsberg",
    ],
    venue: "ECCV 2026",
    tag: "Oral",
    links: [arxiv("2511.15706"), code("Parskatt/romav2"), bibtex("2511.15706")],
  },
  {
    title: "RoMa-Ω: What Feed-Forward 3D Models Know About Image Matching",
    authors: [ME, "Xinyue Zhang", "Thibaut Loiseau", "Vincent Lepetit", "Fredrik Kahl"],
    venue: "ECCV 2026",
    tag: "Workshop",
    links: [arxiv("2609.09507"), code("davnords/roma-omega"), bibtex("2609.09507")],
  },
  {
    title: "Flopping for FLOPs: Leveraging Equivariance for Computational Efficiency",
    authors: ["Georg Bökman", ME, "Fredrik Kahl"],
    venue: "ICML 2025",
    tag: "Spotlight",
    links: [arxiv("2502.05169"), code("georg-bn/flopping-for-flops"), bibtex("2502.05169")],
  },
  {
    title: "Who Handles Orientation? Investigating Invariance in Feature Matching",
    authors: [ME, "Johan Edstedt", "Fredrik Kahl", "Georg Bökman"],
    venue: "CVPR 2026",
    tag: "Workshop",
    links: [arxiv("2604.11809"), code("davnords/loma"), bibtex("2604.11809")],
  },
]

const SUPERVISED_PUBLICATIONS: (Publication & { role: React.ReactNode })[] = [
  {
    title: "Does VGGT Know What It Does Not Know?",
    authors: ["Adityan Thirumani Srinivasan", ME],
    venue: "Pre-print, 2026",
    venueTone: "preprint",
    role: (
      <>
        Advised <span className="font-medium text-foreground">Adityan Thirumani Srinivasan</span> on his first research
        project, carried out during his final year of high school. The paper shows that a linear probe on VGGT&apos;s
        frozen features predicts pose failure far better than the model&apos;s own confidence.
      </>
    ),
    links: [arxiv("2610.35806"), bibtex("2610.35806")],
  },
]

/** Where the papers were presented; pins on the hero globe. */
const CONFERENCES: GlobeMarker[] = [
    {
      lat: 37.784,
      lng: -122.401,
      src: "/logos/iclr2027.svg",
      label: "ICLR 2027",
      name: "International Conference on Learning Representations",
      location: "San Francisco, CA, USA",
      dates: "April 2027",
      papers: [
        {
          title: "Poincar3: Multi-View Self-Distillation for 3D Representation Learning",
          href: "/poincar3",
        },
      ],
    },
    {
      lat: 39.74,
      lng: -104.99,
      src: "/logos/cvpr2026.png",
      label: "CVPR 2026",
      name: "Computer Vision and Pattern Recognition",
      location: "Denver, CO, USA",
      dates: "June 2026",
      papers: [
        {
          title: "MuM: Multi-View Masked Image Modeling for 3D Vision",
          href: "https://arxiv.org/abs/2511.17309",
        },
        {
          title: "Who Handles Orientation? Investigating Invariance in Feature Matching",
          track: "Workshop",
          href: "https://arxiv.org/abs/2604.11809",
        },
      ],
    },
    {
      lat: 49.2827,
      lng: -123.121,
      src: "/logos/icmlbg.jpg",
      label: "ICML 2025",
      name: "International Conference on Machine Learning",
      location: "Vancouver, Canada",
      dates: "July 2025",
      papers: [
        {
          title: "Flopping for FLOPs: Leveraging Equivariance for Computational Efficiency",
          track: "Spotlight",
          href: "https://arxiv.org/abs/2502.05169",
        },
      ],
    },
    {
      lat: 55.61,
      lng: 13.0,
      src: "/logos/eccv2026.png",
      label: "ECCV 2026",
      name: "European Conference on Computer Vision",
      location: "Malmö, Sweden",
      dates: "September 2026",
      papers: [
        {
          title: "LoMa: Local Feature Matching Revisited",
          track: "Oral",
          href: "https://arxiv.org/abs/2604.04931",
        },
        {
          title: "RoMa v2: Harder Better Faster Denser Feature Matching",
          track: "Oral",
          href: "https://arxiv.org/abs/2511.15706",
        },
        {
          title: "Quick ViTs: Speeding up Vision Transformers through Equivariance",
          href: "https://arxiv.org/abs/2505.15441",
        },
        {
          title: "RoMa-\u03a9: What Feed-Forward 3D Models Know About Image Matching",
          track: "Workshop",
          href: "https://arxiv.org/abs/2609.09507",
        },
      ],
    },
  ]

const SOCIALS = [
  { label: "GitHub Profile", href: "https://github.com/davnords", icon: GithubIcon },
  { label: "Google Scholar Profile", href: "https://scholar.google.com/citations?user=-vJPE04AAAAJ", icon: GoogleScholarIcon },
  { label: "Email", href: "mailto:davnords@chalmers.se", icon: MailIcon },
  { label: "LinkedIn Profile", href: "https://www.linkedin.com/in/david-nordstrom-807b64183", icon: LinkedinIcon },
]

const Strong = ({ children }: { children: React.ReactNode }) => (
  <span className="font-semibold text-foreground">{children}</span>
)

export default function Home() {
  return (
    <main className="min-h-screen overflow-x-clip bg-background">
      <SiteNav />

      {/* Hero — full bleed so the dot lattice and globe run to the viewport edge */}
      <section id="about" className="relative overflow-hidden">
        <div
          className="bg-dots pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_70%_60%_at_30%_40%,black,transparent)]"
          aria-hidden="true"
        />
        <div className="relative mx-auto flex min-h-[92vh] w-full max-w-6xl flex-col justify-center px-5 pb-20 pt-32 sm:px-8">
          {/* Globe — hidden on mobile, bleeding off the right edge on desktop.
              Positioned with top/right rather than a transform, which would
              create a stacking context just like a z-index. */}
          {/* No z-index here on purpose: it would trap the marker card in its own
              stacking context, below the hero copy. */}
          <div className="absolute -right-80 top-[calc(50%-340px)] hidden h-[720px] w-[720px] md:block lg:-right-56">
            <GlobeClient
              className="h-full w-full"
              /* Anchored to the globe's visible top-left quadrant — the rest of
                 the 720px container is clipped off-screen by the hero section. */
              cardClassName="left-16 bottom-[336px]"
              markers={CONFERENCES}
              config={{
                atmosphereColor: "#4da6ff",
                atmosphereIntensity: 20,
                bumpScale: 5,
                autoRotateSpeed: 0.3,
              }}
            />
          </div>

          <div className="relative z-10 max-w-2xl">
            <div className="flex items-center gap-4">
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl ring-1 ring-border">
                <Image src="/profile.jpg" alt="David Nordström" fill sizes="64px" className="object-cover" priority />
              </div>
              <div className="font-mono text-xs uppercase leading-relaxed tracking-wider text-muted-foreground">
                <p>PhD Student · Chalmers</p>
                <p className="flex items-center gap-2">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60 motion-reduce:hidden" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </span>
                  Gothenburg, Sweden
                </p>
              </div>
            </div>

            <h1 className="mt-10 text-5xl font-semibold leading-[0.95] tracking-[-0.045em] sm:text-7xl md:text-8xl">
              David
              <br />
              Nordström
            </h1>

            <p className="mt-8 max-w-xl text-lg leading-relaxed text-muted-foreground sm:text-xl">
              Deep learning for{" "}
              <span className="font-serif text-[1.2em] italic text-foreground">3D computer vision</span>: feature
              matching, multi-view geometry, and networks that respect symmetry.
            </p>
            <div className="mt-3 flex items-baseline text-lg text-muted-foreground sm:text-xl">
              I do
              <FlipWords
                duration={1500}
                words={["Deep Learning", "Computer Vision", "3DV", "Feature Matching", "SSL"]}
                className="font-medium text-brand dark:text-brand"
              />
            </div>
            <div className="mt-5 text-sm text-muted-foreground">
              Supervised by <Person who="kahl" /> and <Person who="bokman" />.
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-2">
              <Button className="rounded-full" asChild>
                <a href="/Resume_David_Nordstrom.pdf" download>
                  <DownloadIcon className="h-4 w-4" />
                  Resume
                </a>
              </Button>
              {SOCIALS.map(({ label, href, icon: Icon }) => (
                <Button key={label} variant="ghost" size="icon" className="rounded-full" asChild>
                  <a href={href} {...(href.startsWith("http") && { target: "_blank", rel: "noopener noreferrer" })}>
                    <Icon className="h-4 w-4" />
                    <span className="sr-only">{label}</span>
                  </a>
                </Button>
              ))}
            </div>

            {/* Headline numbers, from the same nightly snapshot as the Impact chart */}
            <a
              href="#impact"
              className="group mt-14 grid grid-cols-2 gap-x-5 gap-y-2 font-mono text-xs text-muted-foreground sm:inline-flex sm:flex-wrap sm:items-center"
            >
              {[
                [impact.totals.citations, "citations"],
                [impact.totals.hIndex, "h-index"],
                [impact.totals.stars, "GitHub stars"],
                [impact.totals.papers, "papers"],
              ].map(([value, label]) => (
                <span key={label}>
                  <span className="text-sm font-medium text-foreground">{compact(value as number)}</span> {label}
                </span>
              ))}
              <ArrowUpRightIcon className="hidden h-3.5 w-3.5 rotate-90 transition-transform group-hover:translate-y-0.5 sm:block" />
            </a>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
        <Section id="news" index="01" title="News">
          <div className="divide-y">
            <Row meta={<time dateTime="2026-12">Dec 2026</time>}>
              <p className="text-sm leading-relaxed text-muted-foreground">
                <Strong>Poincar3</Strong> accepted at ICLR 2027, now titled{" "}
                <em>Poincar3: Multi-View Self-Distillation for 3D Representation Learning</em>.{" "}
                <Link href="/poincar3" className="font-medium text-foreground underline underline-offset-4 hover:text-brand">
                  Project page
                </Link>
                .
              </p>
            </Row>
            <Row meta={<time dateTime="2026-09">Sep 2026</time>}>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Pre-print released for <Strong>Poincar3</Strong>, emerging multi-view geometry from self-distillation
                without labels.{" "}
                <Link href="/poincar3" className="font-medium text-foreground underline underline-offset-4 hover:text-brand">
                  Project page
                </Link>
                .
              </p>
            </Row>
            <Row meta={<time dateTime="2026-06">Jun 2026</time>}>
              <p className="text-sm leading-relaxed text-muted-foreground">
                3 papers accepted at ECCV 2026: <Strong>LoMa</Strong>{" "}
                <span className={cn("font-semibold", VENUE_TAG_COLORS.Oral)}>(Oral)</span>, <Strong>Quick ViTs</Strong>,
                and <Strong>RoMa v2</Strong> <span className={cn("font-semibold", VENUE_TAG_COLORS.Oral)}>(Oral)</span>.
                Also, <Strong>RoMa-Ω</Strong> accepted at the SFM-DL workshop.
              </p>
            </Row>
            <Row meta={<time dateTime="2026-02">Feb 2026</time>}>
              <p className="text-sm leading-relaxed text-muted-foreground">
                <Strong>MuM</Strong> accepted at CVPR 2026. Our paper on Multi-View Masked Image Modeling for 3D Vision.
              </p>
            </Row>
            <Row meta={<time dateTime="2025-11">Nov 2025</time>}>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Pre-prints released for <Strong>MuM</Strong> and <Strong>RoMa v2</Strong>.
              </p>
            </Row>
            <Row meta={<time dateTime="2025-05">May 2025</time>}>
              <p className="text-sm leading-relaxed text-muted-foreground">
                <Strong>&quot;Flopping for FLOPs&quot;</Strong> accepted as{" "}
                <span className={cn("font-semibold", VENUE_TAG_COLORS.Spotlight)}>Spotlight</span> Paper at ICML 2025.
              </p>
            </Row>
          </div>
        </Section>

        <Section
          id="publications"
          index="02"
          title="Publications"
          aside={
            <a
              href="https://scholar.google.com/citations?user=-vJPE04AAAAJ"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 transition-colors hover:text-brand"
            >
              <GoogleScholarIcon className="h-3.5 w-3.5 shrink-0" />
              Full list on Scholar
              <ArrowUpRightIcon className="h-3 w-3 shrink-0" />
            </a>
          }
        >
          <h3 className="mb-6 font-mono text-xs uppercase tracking-widest text-muted-foreground">Selected</h3>
          <div className="divide-y">
            {SELECTED_PUBLICATIONS.map((pub) => (
              <SelectedPublication key={pub.title} pub={pub} />
            ))}
          </div>

          <h3 className="mb-6 mt-16 font-mono text-xs uppercase tracking-widest text-muted-foreground">Other</h3>
          <div className="divide-y">
            {ADDITIONAL_PUBLICATIONS.map((pub) => (
              <AdditionalPublication key={pub.title} pub={pub} />
            ))}
          </div>
          <p className="mt-8 text-xs text-muted-foreground">
            <sup>*</sup> Equal contribution.
          </p>
        </Section>

        <Section id="supervision" index="03" title="Supervision" aside="Students I have advised, and the work that came out of it.">
          <div className="divide-y">
            {SUPERVISED_PUBLICATIONS.map((pub) => (
              <article key={pub.title} className="py-5 first:pt-0 last:pb-0">
                <VenueLine pub={pub} />
                <h3 className="mt-1.5 text-lg font-semibold leading-snug tracking-tight">{pub.title}</h3>
                <AuthorList authors={pub.authors} className="mt-1.5" />
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{pub.role}</p>
                <PublicationLinks links={pub.links} className="mt-3.5" />
              </article>
            ))}
          </div>
        </Section>

        <Section id="impact" index="04" title="Impact" wide>
          <ImpactChart />
        </Section>

        <Section id="awards" index="05" title="Awards">
          <div className="divide-y">
            <Row meta="2025–2026">
              <h3 className="font-semibold tracking-tight">Conference Distinctions</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                <span className={cn("font-semibold", VENUE_TAG_COLORS.Oral)}>Oral</span> at ECCV 2026 (2 papers) and{" "}
                <span className={cn("font-semibold", VENUE_TAG_COLORS.Spotlight)}>Spotlight</span> at ICML 2025.
              </p>
            </Row>
            <Row meta="2026">
              <h3 className="font-semibold tracking-tight">Outstanding Reviewer, NeurIPS 2026</h3>
              <p className="mt-1 text-sm text-muted-foreground">Selected for outstanding reviewing contributions.</p>
            </Row>
            <Row meta="2026">
              <h3 className="font-semibold tracking-tight">SSBA Best Paper Award</h3>
              <p className="mt-1 text-sm text-muted-foreground">Swedish Society for Automated Image Analysis.</p>
            </Row>
          </div>
        </Section>

        <Section id="experience" index="06" title="Experience">
          <div className="divide-y">
            <Row meta="Mar–Jul 2026">
              <h3 className="font-semibold tracking-tight">Computer Vision Research Intern</h3>
              <School logo="/logos/ericsson.svg" name="Ericsson Research, Stockholm" />
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Visual relocalization with 3D Gaussian Splatting: methods for estimating the 6DoF pose of a query image
                relative to a map of 3D Gaussian splats. The work led to a paper and a patent application.
              </p>
            </Row>
            <Row meta={<>Aug 2024 – <span className="text-brand">now</span></>}>
              <h3 className="font-semibold tracking-tight">AI Engineer</h3>
              <School logo="/logos/kliva.png" name="Kliva, remote" />
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Geometry extraction from zoning plans, an LLM chat interface built on MCP, and a cashflow engine.
              </p>
            </Row>
          </div>
        </Section>

        <Section id="education" index="07" title="Education">
          <div className="divide-y">
            <Row meta={<span className="text-brand">PhD · now</span>}>
              <h3 className="font-semibold tracking-tight">Geometric Deep Learning and 3D Computer Vision</h3>
              <School logo="/logos/chalmers.png" name="Chalmers University of Technology" />
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Research focus on equivariant neural networks, efficient deep learning architectures and 3D computer
                vision.
              </p>
            </Row>
            <Row meta="M.Sc.">
              <h3 className="font-semibold tracking-tight">Engineering Mathematics</h3>
              <School logo="/logos/chalmers.png" name="Chalmers University of Technology" />
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Exchange semesters at UC Berkeley and Seoul National University.
              </p>
            </Row>
            <Row meta="B.Sc.">
              <h3 className="font-semibold tracking-tight">Industrial Engineering</h3>
              <School logo="/logos/chalmers.png" name="Chalmers University of Technology" />
              <p className="mt-2 text-sm text-muted-foreground">
                <span className="font-mono text-xs font-medium text-foreground">5.0 / 5.0</span> GPA
              </p>
            </Row>
            <Row meta="B.Sc.">
              <h3 className="font-semibold tracking-tight">Economics</h3>
              <School logo="/logos/gu.png" name="University of Gothenburg" />
              <p className="mt-2 text-sm text-muted-foreground">Completed in parallel with Industrial Engineering.</p>
            </Row>
          </div>
        </Section>

        <Section id="teaching" index="08" title="Teaching">
          <div className="divide-y">
            <Row meta="Fall 2025">
              <h3 className="font-semibold tracking-tight">Computer Vision</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                <span className="font-mono text-xs">EEN020</span> · Chalmers University of Technology
              </p>
            </Row>
            <Row meta="Fall 2025">
              <h3 className="font-semibold tracking-tight">Deep Machine Learning</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                <span className="font-mono text-xs">SSY340</span> · Chalmers University of Technology
              </p>
            </Row>
          </div>
        </Section>

        <Section id="talks" index="09" title="Talks">
          <div className="divide-y">
            <Row meta={<time dateTime="2026-10">Oct 2026</time>}>
              <h3 className="font-semibold leading-snug tracking-tight">
                Learning to Understand 3D in the Age of Feed-forward Reconstruction
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                Invited talk at &Eacute;cole des Ponts ParisTech (ENPC), Paris, while visiting Vincent Lepetit.
              </p>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                <ArrowLink href="/talks/learning-to-understand-3d-enpc/deck.html">
                  <PresentationIcon className="h-3.5 w-3.5" />
                  Slides
                </ArrowLink>
              </div>
            </Row>
            <Row meta={<time dateTime="2026-09">Sep 2026</time>}>
              <h3 className="font-semibold leading-snug tracking-tight">Learning to Understand 3D</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                Invited talk at the Workshop on Geometry, Learning and 3D Understanding, a pre-ECCV mini-workshop at
                the Centre for Mathematical Sciences, Lund University.
              </p>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                <ArrowLink href="/talks/learning-to-understand-3d-lund.pdf">
                  <FileTextIcon className="h-3.5 w-3.5" />
                  Slides
                </ArrowLink>
                <ArrowLink href="https://vlarsson.github.io/workshop26/">Workshop page</ArrowLink>
              </div>
            </Row>
            <Row meta="Lecture">
              <h3 className="font-semibold leading-snug tracking-tight">Feedforward 3D Reconstruction</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                Guest lecture in the Computer Vision course at Chalmers University of Technology.
              </p>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                <ArrowLink href="https://www.youtube.com/watch?v=z0Um97MSJoA">
                  <YoutubeIcon className="h-3.5 w-3.5" />
                  Video
                </ArrowLink>
              </div>
            </Row>
          </div>
        </Section>

        <Section id="gallery" index="10" title="Gallery" wide>
          <div className="relative w-full overflow-hidden pb-20 pt-4">
            <Carousel slides={[
              { title: "SSBA26 Award",                button: "View", src: "/gallery/ssba_award.jpeg" },
              { title: "CVPR 2026",                   button: "View", src: "/gallery/cvpr_26.jpg" },
              { title: "WASP in Singapore",           button: "View", src: "/gallery/singapore_wasp.jpg" },
              { title: "ICML 2025",                  button: "View", src: "/gallery/icml_25.jpeg" },
              { title: "WASP Winter Conference 2026", button: "View", src: "/gallery/wasp_winter_conference_26.jpg" },
              { title: "SSBA26 Presentation",         button: "View", src: "/gallery/ssba_present.jpeg" },
            ]} />
          </div>
        </Section>

        <Section index="11" title="Thanks">
          <div className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            My research is the result of a great collaboration with <Person who="bokman" /> and{" "}
            <Person who="edstedt" />, and my main supervisor <Person who="kahl" />. They have been instrumental to all
            of my work. I am also grateful for the funding from the Wallenberg AI, Autonomous Systems and Software
            Program <span className="font-medium text-foreground">(WASP)</span>, which has given me many great
            opportunities.
          </div>
        </Section>

        <section id="contact" className="scroll-mt-24 border-t py-20 sm:py-28">
          <p className="font-mono text-xs text-brand">12</p>
          <h2 className="mt-4 max-w-3xl text-4xl font-semibold leading-[1.05] tracking-[-0.035em] sm:text-6xl">
            Always open to research{" "}
            <span className="font-serif font-normal italic">collaborations</span> and discussions.
          </h2>
          <div className="mt-10 flex flex-wrap items-center gap-3">
            <Button size="lg" className="rounded-full" asChild>
              <a href="mailto:davnords@chalmers.se">
                <MailIcon className="h-4 w-4" />
                davnords@chalmers.se
              </a>
            </Button>
            <Button size="lg" variant="outline" className="rounded-full" asChild>
              <a href="/Resume_David_Nordstrom.pdf" download>
                <DownloadIcon className="h-4 w-4" />
                Download Resume
              </a>
            </Button>
          </div>
        </section>
      </div>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-5 py-8 font-mono text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>© {new Date().getFullYear()} David Nordström</p>
          <a
            href="https://github.com/davnords/portfolio-website"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
          >
            <GithubIcon className="h-3.5 w-3.5" />
            This site is open source
          </a>
        </div>
      </footer>
    </main>
  )
}

/** Institution line under a role or degree; the logo is optional. */
function School({ logo, name }: { logo?: string; name: string }) {
  return (
    <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
      {logo && (
        <Image src={logo} alt="" width={20} height={20} className="h-5 w-5 rounded-full bg-white object-contain p-0.5 ring-1 ring-border" />
      )}
      {name}
    </p>
  )
}
