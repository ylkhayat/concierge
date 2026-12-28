// The Domain page as each page that holds a Board gives it (a pull request, a ticket, a stack): its record, the cards as
// places of the Board and how it is drawn.
import { useMemo } from 'react'
import type { BoardDomain } from './Board.tsx'
import { placesOf, type DomainCard, type Eye } from './domainCards.ts'
import { DomainPage } from './DomainPage.tsx'
import { useDomain } from './useDomain.ts'

export function useBoardDomain(
  path: string | undefined,
  o: {
    eye?: Eye // whose reading it is; a developer alone reads it as Product does
    asked: boolean // its page is on screen, and was asked for (useBoardPage.ts)
    post?: { path: string; body: object }
    onAnswer: (q: DomainCard) => void
    answering?: string // the question the chat box takes your answer to: its card is lit
  },
): BoardDomain | undefined {
  const of = useDomain(path, { eye: o.eye ?? 'product', asked: o.asked, post: o.post })
  const places = useMemo(() => placesOf(of.parts), [of.parts])
  if (!path) return undefined
  return {
    wait: !of.read && !of.failed,
    places,
    page: (at) => <DomainPage of={of} onAnswer={o.onAnswer} {...at} lit={at.lit ?? o.answering} />,
  }
}
