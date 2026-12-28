// The Board's head, one for the map, the domain and every picture, on a pull request, a ticket and a stack: at its left
// where you are inside the page, in its middle the page itself, at its right what the page says of its own state. The
// control in the middle has one width whatever the page is called, so it stands still while the pages slide under it.
import { ChevronLeft, ChevronRight, ImageIcon, Map as MapIcon, Shapes, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '../../design/Button.tsx'
import { Select } from '../../design/Menu.tsx'
import { K } from '../../design/shortcuts.ts'
import { pageAt, pageBeside, type BoardPage } from './boardPages.ts'
import './boardPages.css'

const ICON: Record<BoardPage['kind'], LucideIcon> = { map: MapIcon, domain: Shapes, picture: ImageIcon }
const SAYS: Record<BoardPage['kind'], string> = {
  map: 'What it is and how it works',
  domain: 'In the words of the business',
  picture: 'A picture the agent drew',
}

export function BoardHead({
  pages,
  at,
  go,
  left,
  right,
}: {
  pages: BoardPage[]
  at: string
  go: (id: string) => void
  /** where you are inside the page: the way back on the map */
  left?: ReactNode
  /** how the page stands: being written, older than the work */
  right?: ReactNode
}) {
  const here = pageAt(at, pages),
    n = pages.indexOf(here) + 1,
    prev = pageBeside(here.id, -1, pages),
    next = pageBeside(here.id, 1, pages),
    I = ICON[here.kind]
  return (
    <div className="xb-maphead pane-head">
      <div className="bp-head">
        <div className="bp-side">{left}</div>
        {/* (the names beside it in full are in its list; at a narrow width the arrows stand alone; at the ends the
            arrow's place is kept) */}
        <div className="bp-pager" role="group" aria-label="Pages of the board">
          {prev ? (
            <Button
              variant="ghost"
              size="sm"
              className="bp-beside"
              label={`Previous page: ${prev.title}`}
              onClick={() => go(prev.id)}
            >
              <ChevronLeft aria-hidden className="size-3.5 shrink-0" />
              <span className="bp-name">{prev.title}</span>
            </Button>
          ) : (
            <span className="bp-beside" />
          )}
          <Select
            size="sm"
            align="center"
            label="Page"
            className="bp-select"
            value={here.id}
            onChange={go}
            options={pages.map((p, i) => ({
              value: p.id,
              label: p.title,
              icon: ICON[p.kind],
              hint: SAYS[p.kind],
              aside: `${i + 1} of ${pages.length}`,
            }))}
          >
            <I aria-hidden className="size-3.5 shrink-0 text-fg-3" />
            <span className="min-w-0 flex-1 truncate text-left font-medium">{here.title}</span>
            <span className="nums shrink-0 text-fg-3">
              {n} of {pages.length}
            </span>
          </Select>
          {next ? (
            <Button
              variant="ghost"
              size="sm"
              className="bp-beside"
              data-next
              keys={K.paneArrows}
              label={`Next page: ${next.title}`}
              onClick={() => go(next.id)}
            >
              <span className="bp-name">{next.title}</span>
              <ChevronRight aria-hidden className="size-3.5 shrink-0" />
            </Button>
          ) : (
            <span className="bp-beside" />
          )}
        </div>
        <div className="bp-side" data-end>
          {right}
        </div>
      </div>
    </div>
  )
}
