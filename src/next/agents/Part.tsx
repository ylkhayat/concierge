// A part of the agents' list that folds: its name, how many are in it, a chevron that says which way it is. And the
// two headings over them (Now, Earlier), each with its one quiet line.
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '../../design/Button.tsx'
import { Beside, type CountOf } from '../../design/Count.tsx'

export const Part = ({
  name,
  count,
  open,
  onToggle,
  children,
}: {
  name: string
  count: CountOf
  open: boolean
  onToggle: () => void
  children: ReactNode
}) => (
  <section aria-label={name}>
    <h3 className="section-label">
      <Button variant="ghost" size="sm" aria-expanded={open} onClick={onToggle} className="ag-fold">
        <ChevronRight aria-hidden data-open={open || undefined} className="ag-chev size-3.5" />
        <span>{name}</span>
        <Beside of={count} className="nums font-normal text-fg-4" />
      </Button>
    </h3>
    {open && children}
  </section>
)

export const Heading = ({ children, note }: { children: string; note?: ReactNode }) => (
  <h2 className="ag-heading">
    <span>{children}</span>
    <span className="nums min-w-0 truncate font-normal text-fg-3">{note}</span>
  </h2>
)
