// Concierge's mark ("Blink": one dome, one lit slot), drawn once in brand/logo.svg; scripts/brand.mjs writes its paths
// to logoPaths.ts. The dome takes the text colour around it (white on dark, ink on light); only the slot has a colour
// of its own. A square of `size` px and nothing else: no margin, no position, no motion.
import { useId } from 'react'
import { DOME, EMBER, SLOT, STOPS, VIEW } from './logoPaths.ts'

export function Logo({ size, className }: { size: number; className?: string }) {
  const ember = useId()
  return (
    <svg width={size} height={size} viewBox={`0 0 ${VIEW} ${VIEW}`} aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={ember} {...EMBER} gradientUnits="userSpaceOnUse">
          {STOPS.map(([at, color]) => (
            <stop key={at} offset={at} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <path fill="currentColor" fillRule="evenodd" d={DOME} />
      <path fill={`url(#${ember})`} d={SLOT} />
    </svg>
  )
}
