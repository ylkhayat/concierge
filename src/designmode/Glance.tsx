// Dev's glance at Design.
import { type ReactNode } from 'react'
import { enc } from '../lib.ts'
import { useApi } from '../query.ts'
import { Button } from '../design/Button.tsx'
import { shotUrl, type Full } from './common.tsx'

/**
 * Dev's glance at Design: a PR's latest screens, after only, handed to `children` to frame (nothing at all when it has
 * none, so the frame doesn't show either). Clicking one opens Design.
 */
export function VisualsGlance({ id, children }: { id: string; children: (strip: ReactNode) => ReactNode }) {
  const q = useApi<Full>(`/prs/${enc(id)}/visuals`) // the server says this read stale when a capture ends (routes/design.ts)
  const set = q.data?.sets[0]
  if (!set) return null
  // the changed components in focus first: what the PR is about, before where it shows
  const shown = [...set.shots.filter((s) => s.lens === 'changed'), ...set.shots.filter((s) => s.lens !== 'changed')]
    .filter((s) => s.after ?? s.before)
    .slice(0, 4)
  const onOpen = () => {
    location.assign(`/design#${encodeURIComponent(id)}`)
  }
  return (
    <>
      {children(
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            {shown.map((s) => (
              <Button
                variant="bare"
                key={s.name}
                onClick={onOpen}
                aria-label={s.note ?? s.name}
                className="overflow-hidden rounded-ctl bg-fill ring-1 ring-line hover:ring-accent/50"
              >
                <img
                  src={shotUrl(id, set.sha, (s.after ?? s.before)!)}
                  alt={s.name}
                  loading="lazy"
                  className="aspect-16/10 w-full object-cover object-top"
                />
              </Button>
            ))}
          </div>
          {set.summary && <p className="line-clamp-3 text-meta text-fg-3">{set.summary}</p>}
        </div>,
      )}
    </>
  )
}
