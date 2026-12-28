// The Domain page as each page that holds a Board gives it (a pull request, a ticket, a stack): its record, the cards as
// places of the Boardand how it is drawn.
import { useMemo } from 'react'
import type { BoardDomain } from './Board.tsx'
import { placesOf, type DomainCard, type Eye } from './domainCards.ts'
import { DomainPage } from './DomainPage.tsx'
import { useDomain } from './useDomain.ts'

export function useBoardDomain(
  path: string | undefined,
  o: {
    eye?: Eye // whose reading it is; a developer alone reads it as Product does
    on: boolean // its page is on screen
    post?: { path: string; body: object }
    onAnswer: (q: DomainCard) => void
    answering?: string // the question the chat box takes your answer to: its card is lit
  },
): BoardDomain | undefined {
  const of = useDomain(path, { eye: o.eye ?? 'product', on: o.on, post: o.post })
  const places = useMemo(() => placesOf(of.parts), [of.parts])
  if (!path) return undefined
  return {
    wait: !of.read && !of.failed,
    places,
    page: (at) => <DomainPage of={of} onAnswer={o.onAnswer} {...at} lit={at.lit ?? o.answering} />,
  }
}
