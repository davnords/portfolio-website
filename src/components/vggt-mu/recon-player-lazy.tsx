'use client'

import dynamic from 'next/dynamic'
import { useInView } from '@/components/poincar3/reveal'

// three.js is heavy: fetch it only once the player is about to scroll into view
const ReconPlayer = dynamic(() => import('./recon-player').then((m) => m.ReconPlayer), {
  ssr: false,
  loading: () => <div className="aspect-[4/3] animate-pulse rounded-2xl border border-border bg-[#05070b] sm:aspect-[16/9]" />,
})

export function LazyReconPlayer() {
  const { ref, seen } = useInView<HTMLDivElement>(0)
  return (
    <div ref={ref}>
      {seen ? <ReconPlayer /> : <div className="aspect-[4/3] rounded-2xl border border-border bg-[#05070b] sm:aspect-[16/9]" />}
    </div>
  )
}
