// The one way a page has a number about the work: a signal by its name (shared/signals.ts), as the server last pushed
// it, for the scope the place shows. Nothing is counted here.
import { scopeKey, type Next, type Scope, type SignalName } from '../shared/signals.ts'
import { useSignalsOf } from './live.ts'

/** A signal's number; undefined until the server has said it (never a 0 that is not known yet). */
export const useSignal = (name: SignalName, scope?: Scope): number | undefined =>
  useSignalsOf((s) => s.counts[scopeKey(scope)]?.[name] ?? 0)

/** Every number of one scope (a page that lays several out itself); undefined until the server has said them. */
export const useSignals = (scope?: Scope): Partial<Record<SignalName, number>> | undefined =>
  useSignalsOf((s) => s.counts[scopeKey(scope)] ?? NONE)
const NONE = {}

/** What is likely to need you next, and why; undefined when nothing is, or while it is not said yet. */
export const useNext = (scope?: Scope): Next | undefined =>
  useSignalsOf((s) => s.next[scopeKey(scope)] ?? null) ?? undefined
