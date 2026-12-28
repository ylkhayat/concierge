import { Bookmark } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib.ts'

/** Bookmark a PR or ticket: it leads its list until it's done. */
export function PinButton({
  pinKey,
  on: given,
  className,
  toast,
}: {
  pinKey: string
  on?: boolean
  className: string
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  // shown at once, before the server answers; back as it was if it refuses; the list's own word wins once it comes
  const [mine, setMine] = useState<boolean>()
  useEffect(() => setMine(undefined), [given])
  const on = mine ?? given
  const click = () => {
    setMine(!on)
    api('/pins', { key: pinKey, on: !on }).then(
      () => toast(on ? 'Bookmark removed' : 'Bookmarked: it stays on top'),
      (e: Error) => {
        setMine(undefined)
        toast(e.message, 'error')
      },
    )
  }
  return (
    <button
      className={className}
      onClick={click}
      aria-pressed={!!on}
      aria-label={on ? 'Remove bookmark' : 'Bookmark'}
      title={on ? 'Remove the bookmark' : 'Bookmark: keep it on top of the list'}
    >
      <Bookmark className={`size-3.5 ${on ? 'fill-current text-accent' : ''}`} />
    </button>
  )
}
