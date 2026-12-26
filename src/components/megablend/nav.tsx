"use client"

import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"

/** Links to the parts of the page. The part being read is marked. */
export function Nav({ parts }: { parts: { id: string; name: string }[] }) {
  const [now, setNow] = useState<string | null>(null)
  useEffect(() => {
    const read = () => {
      let on: string | null = null
      for (const p of parts) if ((document.getElementById(p.id)?.getBoundingClientRect().top ?? 1e9) < window.innerHeight * 0.4) on = p.id
      setNow(on)
    }
    read()
    window.addEventListener("scroll", read, { passive: true })
    window.addEventListener("resize", read)
    return () => {
      window.removeEventListener("scroll", read)
      window.removeEventListener("resize", read)
    }
  }, [parts])
  return (
    <nav aria-label="On this page" className="flex items-center gap-0.5 sm:gap-1">
      {parts.map((p) => (
        <a
          key={p.id}
          href={`#${p.id}`}
          aria-current={now === p.id ? "true" : undefined}
          className={cn(
            "rounded-full px-2 py-1.5 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:px-3 sm:text-sm",
            now === p.id ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {p.name}
        </a>
      ))}
    </nav>
  )
}
