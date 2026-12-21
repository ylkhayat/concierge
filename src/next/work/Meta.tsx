// The page's quiet details (who reviews it, its size, its run, the ticket it ships): a name and a value each. The
// layout shows them as the context pane's first block (ultra) and, under it, as the "Details" dialog the menu opens
// (WorkLayout.tsx, `DetailList` below): never in the header.
import { ArrowUpRight } from 'lucide-react'
import { isValidElement, type ReactNode } from 'react'
import { Button } from '../../design/Button.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Properties, Property } from '../kit/Row.tsx'

/** One detail: its name, and its value as the page draws it (a chip, people, figures). */
export type MetaItem = { name: string; node: ReactNode }

/** The details as names and values, one row each (the kit's Properties). */
export const DetailList = ({ items }: { items: MetaItem[] }) => (
  <Properties>
    {items.map((d) => (
      <Property key={d.name} name={d.name}>
        {d.node}
      </Property>
    ))}
  </Properties>
)

/** The words a node says, flattened (a chip's label is a fragment of strings and numbers). */
export function textOf(n: ReactNode): string {
  if (n === null || n === undefined || typeof n === 'boolean') return ''
  if (typeof n === 'string' || typeof n === 'number') return String(n)
  if (Array.isArray(n)) return n.map(textOf).join('')
  if (isValidElement(n)) return textOf((n.props as { children?: ReactNode }).children)
  return ''
}

/** What a chip of the hooks' row is, in two words, for the "+N" that holds it: from its own label. */
export function nameOfChip(label: string): string {
  if (/^crit/i.test(label)) return 'Crit'
  if (/^Linear/.test(label)) return 'Linear state'
  if (/^(Production|Dev|Reading Sentry)/.test(label)) return 'Environment'
  if (/^Explain/.test(label)) return 'Explain'
  if (/\bfiles?\b.*[+−]/.test(label)) return 'Size'
  if (/drift/.test(label)) return 'Norms'
  if (/\d+\s?(s|m|h)\b|\$\d/.test(label)) return 'Run time'
  return label.split(' · ')[0] || 'Details'
}

/** A description pane with nothing in it (the PR's, the ticket's): one line on the column's edge, and the one way to
 *  read or write it where it lives. */
export const NoDescription = ({ where, go }: { where: string; go: () => void }) => (
  <Empty
    align="start"
    {...{ title: 'No description' }}
    className="px-0"
    action={
      <Button variant="ghost" size="sm" icon={ArrowUpRight} onClick={go}>
        {where}
      </Button>
    }
  />
)
