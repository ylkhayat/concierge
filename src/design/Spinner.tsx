// The one sign that something is working: a ring that turns. Everywhere the same ring (recipes.css `spinner`), also
// the one a busy button draws over its label ([data-busy]). Beside words that already say what is going on it is
// decoration (hidden from a screen reader); alone, give it `label` and it is announced.
const SIZE = { xs: 'size-3', sm: 'size-3.5', md: 'size-4', lg: 'size-5' }

export function Spinner({
  size = 'sm',
  label,
  className = '',
}: {
  size?: keyof typeof SIZE
  label?: string
  className?: string
}) {
  return (
    <span
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`spinner ${SIZE[size]} ${className}`}
    />
  )
}

/** A whole area that is being fetched and has no shape yet to hold (a page behind a lazy import): the ring, centred,
 *  in a box at least `min-h-40` tall. Where the shape is known, a Skeleton is the answer, not this. */
export const Waiting = ({ label = 'Loading' }: { label?: string }) => (
  <div className="flex h-full min-h-40 items-center justify-center text-fg-3">
    <Spinner size="lg" label={label} />
  </div>
)
