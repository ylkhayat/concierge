// What stands in for text that is on its way: quiet bars at the height the lines will have, so the block that loads
// doesn't jump (a bare spinner has no height; "nothing here" said while loading is a false answer).
const WIDTHS = ['92%', '78%', '85%', '60%', '88%', '70%']

/** `lines` bars, each exactly one line of `size` text tall (the bar sits inside a 1.5em line box, as the text will). */
export function Skeleton({
  lines = 3,
  size = 'small',
  className = '',
  error,
  retry,
}: {
  lines?: number
  size?: 'small' | 'meta' | 'body'
  className?: string
  error?: unknown
  retry?: () => void
}) {
  // the read failed: said in the same place and at the same height (bars that move for ever say "wait" about nothing)
  if (error)
    return (
      <div
        role="alert"
        style={{ minHeight: `${lines * 1.5}em` }}
        className={`${size === 'meta' ? 'text-meta' : size === 'body' ? 'text-body' : 'text-small'} ${className}`}
      >
        <span className="text-fail-text">
          Couldn’t load this: {error instanceof Error ? error.message : String(error)}
        </span>
        {retry && (
          <button type="button" onClick={retry} className="btn-quiet ml-2">
            Try again
          </button>
        )}
      </div>
    )
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className={`${size === 'meta' ? 'text-meta' : size === 'body' ? 'text-body' : 'text-small'} ${className}`}
    >
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="flex h-[1.5em] items-center">
          <div
            className="skeleton h-[0.7em]"
            style={{ width: lines === 1 ? '100%' : WIDTHS[i % WIDTHS.length], animationDelay: `${i * 90}ms` }}
          />
        </div>
      ))}
    </div>
  )
}
/** A block of a known height (a row, a card): the same fill, any shape the caller gives it. */
export const SkeletonBox = ({ className = '', delay = 0 }: { className?: string; delay?: number }) => (
  <div aria-hidden className={`skeleton ${className}`} style={{ animationDelay: `${delay}ms` }} />
)

/** A list being read (Review, Ship): the list's own structure (its tabs when it has them, the filter, a heading, rows)
 *  at their real heights, so the list that arrives lands on it. It used to be five blocks under an empty gap. */
export const ListSkeleton = ({ tabs }: { tabs?: boolean }) => (
  <div aria-busy="true" aria-label="Loading the list" className="flex h-full flex-col">
    {tabs && (
      <div className="px-3 pt-3">
        <SkeletonBox className="h-[39.5px]" />
      </div>
    )}
    <div className="px-3 py-2.5">
      <SkeletonBox className="h-[31.5px]" />
    </div>
    <div className="px-2 pb-4">
      <div className="px-2.5 pb-1.5 pt-3">
        <SkeletonBox className="h-[15px] w-24" />
      </div>
      {[0, 1, 2, 3, 4].map((i) => (
        <SkeletonBox key={i} className="mb-0.5 h-[53px]" delay={i * 120} />
      ))}
    </div>
  </div>
)

/** A PR, a stack or a ticket opened by its link while the list it is found in is still being read: the thread's own
 *  shape (header, conversation over its box, the panel beside), so the page that arrives lands on it. Today's page
 *  used to show for that moment, and the thread then replaced it. */
export function ThreadSkeleton() {
  return (
    <div aria-busy="true" aria-label="Opening" className="@container/thread flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-line px-3 pb-2 pt-2 sm:px-5 lg:px-7">
        <Skeleton lines={1} size="meta" className="w-40" />
        <div className="flex h-[1.375em] items-center text-reading">
          <SkeletonBox className="h-[0.8em] w-2/3" />
        </div>
        <div className="flex items-center gap-2.5 py-0.5">
          {[6, 8, 5].map((w, i) => (
            <span key={i} style={{ width: `${w}rem` }}>
              <SkeletonBox className="h-5" delay={i * 90} />
            </span>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="mx-auto mt-auto w-full max-w-[760px] space-y-4 px-3 py-5 sm:px-5">
            <Skeleton lines={3} size="body" />
            <Skeleton lines={2} size="body" />
            <Skeleton lines={4} size="body" />
          </div>
          <div className="shrink-0 border-t border-line px-3 pb-3 pt-2 sm:px-5 sm:pb-4">
            <SkeletonBox className="h-20" />
          </div>
        </div>
        <div className="hidden w-[42%] shrink-0 border-l border-line @[1100px]/thread:block">
          <div className="border-b border-line px-4 py-2.5">
            <Skeleton lines={1} className="w-48" />
          </div>
          <Skeleton lines={6} className="p-4" />
        </div>
      </div>
    </div>
  )
}

// --- the new design's skeletons: still bars at the real heights (frame.css: .skel-row), so what arrives lands on them
const BAR = ['w-3/5', 'w-2/5', 'w-1/2', 'w-2/3', 'w-1/3', 'w-3/5']
/** `rows` rows of a list on their way, at the row's own height (`size`: the ListRow's) with its lead mark and one
 *  trailing slot. `label`: a section label's bar over them. */
export function SkeletonRows({
  rows = 6,
  size = 'md',
  label,
  className = '',
}: {
  rows?: number
  size?: 'sm' | 'md' | '2'
  label?: boolean
  className?: string
}) {
  return (
    <div aria-busy="true" aria-label="Loading" className={className}>
      {label && (
        <div className="section-label">
          <span className="skel-bar w-20" />
        </div>
      )}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} data-size={size} className="skel-row">
          <span className="skel-bar size-4 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1">
            <span className={`skel-bar block ${BAR[i % BAR.length]}`} />
            {size === '2' && <span className="skel-bar mt-2 block w-1/4" />}
          </span>
          <span className="skel-bar w-8 shrink-0" />
        </div>
      ))}
    </div>
  )
}
/** A reading pane on its way: a heading's bar and paragraphs of still lines on the reading column. */
export function SkeletonText({ blocks = 3, className = '' }: { blocks?: number; className?: string }) {
  return (
    <div aria-busy="true" aria-label="Loading" className={`flex flex-col gap-6 ${className}`}>
      {Array.from({ length: blocks }, (_, b) => (
        <div key={b} className="flex flex-col gap-3">
          {(b % 2 ? ['w-full', 'w-4/5'] : ['w-full', 'w-11/12', 'w-3/5']).map((w, i) => (
            <span key={i} className={`skel-bar ${w}`} />
          ))}
        </div>
      ))}
    </div>
  )
}
