"use client"

import { useEffect, useState } from "react"
import { MenuIcon, XIcon } from "lucide-react"

import { ModeToggle } from "@/components/mode-toggle"
import { cn } from "@/lib/utils"

const ITEMS = [
  { id: "news", label: "News" },
  { id: "publications", label: "Publications" },
  { id: "impact", label: "Impact" },
  { id: "awards", label: "Awards" },
  { id: "experience", label: "Experience" },
  { id: "education", label: "Education" },
  { id: "talks", label: "Talks" },
  { id: "contact", label: "Contact" },
]

/** Floating pill nav; the section crossing the middle of the viewport is marked active. */
export function SiteNav() {
  const [active, setActive] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const sections = ITEMS.map((item) => document.getElementById(item.id)).filter(
      (el): el is HTMLElement => el !== null,
    )
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id)
      },
      { rootMargin: "-45% 0px -50% 0px" },
    )
    sections.forEach((el) => observer.observe(el))
    // Above the first section nothing is current.
    const onScroll = () => {
      if (sections[0] && window.scrollY < sections[0].offsetTop - window.innerHeight / 2) setActive(null)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", onScroll)
    }
  }, [])

  return (
    <header className="fixed inset-x-0 top-3 z-50 flex justify-center px-3 sm:top-4">
      <div
        className={cn(
          "border bg-background/75 p-1 shadow-[0_8px_30px_-12px_rgb(0_0_0/0.18)] backdrop-blur-xl transition-[border-radius] sm:rounded-full",
          open ? "w-full max-w-sm rounded-2xl" : "rounded-full",
        )}
      >
        <div className="flex items-center gap-1">
          <a
            href="#about"
            onClick={() => setOpen(false)}
            className="flex h-8 items-center rounded-full px-3 font-mono text-xs font-semibold tracking-tight transition-colors hover:bg-muted"
            aria-label="Back to top"
          >
            DN
          </a>
          <span className="hidden h-4 w-px bg-border sm:block" aria-hidden="true" />
          <nav className="hidden items-center sm:flex">
            {ITEMS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                aria-current={active === item.id ? "location" : undefined}
                className={cn(
                  "rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors",
                  active === item.id
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </a>
            ))}
          </nav>
          {/* Phones: the current section's name, and a menu instead of the link row */}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            className="ml-auto flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground sm:hidden"
          >
            {ITEMS.find((item) => item.id === active)?.label ?? "Menu"}
            {open ? <XIcon className="h-3.5 w-3.5" /> : <MenuIcon className="h-3.5 w-3.5" />}
          </button>
          <span className="h-4 w-px bg-border" aria-hidden="true" />
          <ModeToggle className="h-8 w-8 rounded-full border-0 bg-transparent shadow-none" />
        </div>
        {open && (
          <nav id="mobile-nav" className="grid gap-0.5 border-t px-1 pb-1 pt-2 mt-1 sm:hidden">
            {ITEMS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={() => setOpen(false)}
                className={cn(
                  "rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active === item.id ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60",
                )}
              >
                {item.label}
              </a>
            ))}
          </nav>
        )}
      </div>
    </header>
  )
}
