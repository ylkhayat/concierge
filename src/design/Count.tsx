// A signal, drawn: the number the server pushed (shared/signals.ts), alone or with its words, and its name on the
// element, so one name with two values on a screen is found (audit/predicates.ts `signal`). It looks like what it is
// put in (`className`). Nothing is drawn for none, nor before the server has said it.
import type { ComponentPropsWithoutRef } from 'react'
import { saySignal, scopeKey, type Scope, type SignalName } from '../../shared/signals.ts'
import { useSignal } from '../signals.ts'

export type SignalAt = { name: SignalName; scope?: Scope }

/** A number beside a name: a signal by its name, or the size of a list drawn right there (one you filtered). */
export type CountOf = SignalAt | number
export const Beside = ({ of, className }: { of: CountOf; className?: string }) =>
  typeof of === 'number' ? <span className={className}>{of}</span> : <Count {...of} className={className} />

export function Count({
  name,
  scope,
  words,
  ...span
}: SignalAt &
  Omit<ComponentPropsWithoutRef<'span'>, 'children'> & {
    /** with its words: "3 working", not 3 */
    words?: boolean
  }) {
  const n = useSignal(name, scope)
  if (!n) return null
  return (
    <span data-signal={name} data-scope={scopeKey(scope)} {...span}>
      {words ? saySignal(name, n) : n > 99 ? '99+' : n}
    </span>
  )
}
