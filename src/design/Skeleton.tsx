// What stands in for text that is on its way: quiet bars at the height the lines will have, so the block that loads
// doesn't jump (a bare spinner has no height; "nothing here" said while loading is a false answer).
const WIDTHS = ['92%', '78%', '85%', '60%', '88%', '70%']

/** `lines` bars, each exactly one line of `size` text tall (the bar sits inside a 1.5em line box, as the text will). */
export function Skeleton({ lines = 3, size = 'small', className = '' }: { lines?: number; size?: 'small' | 'meta' | 'body'; className?: string }) {
  return (
    <div aria-busy="true" aria-label="Loading" className={`${size === 'meta' ? 'text-meta' : size === 'body' ? 'text-body' : 'text-small'} ${className}`}>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="flex h-[1.5em] items-center"><div className="skeleton h-[0.7em]" style={{ width: lines === 1 ? '100%' : WIDTHS[i % WIDTHS.length], animationDelay: `${i * 90}ms` }} /></div>
      ))}
    </div>
  )
}
/** A block of a known height (a row, a card): the same fill, any shape the caller gives it. */
export const SkeletonBox = ({ className = '', delay = 0 }: { className?: string; delay?: number }) => <div aria-hidden className={`skeleton ${className}`} style={{ animationDelay: `${delay}ms` }} />
