// The roles a person joins: developer, product, design. One person can be all three, at once: there is no "working as"
// to switch. A joined role adds what is its own (Design's places, the Board's Domain page first, its skills and what its runs use),
// and nothing is refused because of the role you are in.
import { Code2, Lightbulb, Palette, type LucideIcon } from 'lucide-react'
import { useApi } from './query.ts'

export type Role = 'developer' | 'product' | 'design'
// rail: the role's own workspaces
// pending: shown as coming soon, never joined
export const ROLES: Record<
  Role,
  { label: string; short: string; icon: LucideIcon; hint: string; rail: string[]; pending?: boolean }
> = {
  developer: {
    label: 'Developer',
    short: 'Dev',
    icon: Code2,
    hint: "The code: Explain's tour, business, technical and norms views, the turns, the tools",
    rail: ['review', 'exec', 'running', 'standup', 'skills'],
  },
  product: {
    label: 'Product',
    short: 'PM',
    icon: Lightbulb,
    hint: "The domain: contexts, entities, rules and the user's journey; nothing technical",
    rail: ['plans', 'skills'],
  },
  design: {
    label: 'Design',
    short: 'Design',
    icon: Palette,
    hint: 'The experience: what the pull requests look like before and after, the screens and their states, the words people see',
    rail: ['design', 'review', 'skills'],
  },
}
/** The roles you can be in now (not the ones still coming). */
export const ready = (rs: Role[]) => rs.filter((r) => !ROLES[r].pending)
/** What a set of joined roles reads a piece of work for. Nothing is switched: what each role adds is there once you
 *  joined it, on every tab. */
export const reads = (joined: Role[]) => ({
  /** the code's own views (the technical lenses, the turns): a developer's */
  code: joined.includes('developer'),
  /** the Board's Domain page and whose words it speaks: product's, else design's; none for a developer alone */
  domain: joined.includes('product')
    ? ('product' as const)
    : joined.includes('design')
      ? ('design' as const)
      : undefined,
})

/** The roles you joined (server: they follow you to every machine). */
export type RolesView = {
  joined: Role[]
  setups: Partial<Record<Role, { slots?: Partial<Record<'review' | 'revise' | 'exec' | 'plan', string>> }>>
  base: Record<'review' | 'revise' | 'exec' | 'plan', string>
  owners: Record<string, Role | 'shared'>
}

/** The roles you joined, the developer's until the server says. */
export function useJoined(): Role[] {
  const j = ready(useApi<RolesView>('/roles', { staleTime: 60_000 }).data?.joined ?? [])
  return j.length ? j : ['developer']
}
