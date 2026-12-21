// What the box talks to, as the chip at the left of its toolbar names it: what a click selected on the page (a PR, a ticket, a
// stack, a skill source, a skill, a change, a plan), else the page in general. Only clicks set it (a page's selection, or the
// item open); words never do. Pure (subject.test.ts); the chip is SendTo (parts.tsx), the dock gives it (ChatDock.tsx).
import { isDesignKey } from '../design/dock.ts'
import { isPlanKey, NEW_PLAN, planKey } from '../../plans/dock.ts'
import type { Verbs } from './verbs.ts'

export type Kind = 'general' | 'pr' | 'ticket' | 'stack' | 'source' | 'skill' | 'change' | 'plan' | 'design'
export type Said = { kind: Kind; label: string }
export const GENERAL: Said = { kind: 'general', label: 'General' }

/** The open item's name, from its dock key, when its page gives none: "PR #42", "AC-200", "Stack app#103", "Plan". */
export function keySubject(key: string): Said {
  if (key.startsWith('stack:ticket:')) return { kind: 'stack', label: `Stack ${key.slice('stack:ticket:'.length)}` }
  if (key.startsWith('stack:')) {
    const [repo, n] = key.slice('stack:'.length).split('#')
    return { kind: 'stack', label: `Stack ${repo.split('/').pop()}#${n}` }
  }
  if (isPlanKey(key)) return { kind: 'plan', label: key === planKey(NEW_PLAN) ? 'New plan' : 'Plan' }
  if (isDesignKey(key)) return { kind: 'design', label: 'Design' }
  const pr = /#(\d+)$/.exec(key)
  if (pr) return { kind: 'pr', label: `PR #${pr[1]}` }
  return { kind: 'ticket', label: key }
}

/** What the box talks to here: the page's selection (verbs), else the item open (its page's name for it, else its key's), else
 *  the page in general. */
export function subjectOf(o: { key?: string; named?: string; verbs?: Verbs }): Said {
  if (o.verbs?.subject) return { kind: o.verbs.subject.kind, label: o.verbs.subject.label }
  if (!o.key) return GENERAL
  const k = keySubject(o.key)
  return o.named ? { ...k, label: o.named } : k
}
