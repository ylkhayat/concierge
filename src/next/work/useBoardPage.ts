// Which page of the Board is on screen, kept by the page that holds the Board (a pull request, a ticket, a stack) and not
// by the Board: the page's own keys and swipes turn it too (WorkLayout.tsx), and it is in the URL (`page`) beside the
// slide. The rules are boardPages.ts's.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { param, setParam } from '../../lib.ts'
import { isAskedFor, linkOf, opensOn, pageOfLink } from './boardPages.ts'

export type Pager = {
  /** the page asked for (the Board shows the map where it is not there: pageAt) */
  at: string
  /** `passing`: it is on the way of ← →, a swipe or a tour, and not what was asked for */
  go: (id: string, passing?: boolean) => void
  /** its page was asked for: picked by name, the address the app was opened with, or the one your role opens on. What a
   *  page does by itself and costs money (the Domain's record) it does only then */
  asked: boolean
  /** the page beside, turned to; false at the ends. The Board knows its pages and fills it in */
  turner: RefObject<((by: 1 | -1) => boolean) | undefined>
}
// where each piece of work was left, for this visit
const left = new Map<string, string>()
// the piece of work the app was opened on: the address names a page for it alone. The next one opened finds the same words
// still in the address, and nobody asked for that page there
let opened: string | undefined

export function useBoardPage(subject: string, o: { on: boolean; domainFirst: boolean }): Pager {
  opened ??= subject
  const [own, setOwn] = useState(() => ({
    subject,
    at: pageOfLink(param('page'), param('pane') ?? param('tpane') ?? param('tab')),
    asked: opened === subject,
  }))
  // (your roles are read a moment after the page: until you have chosen a page, it follows them)
  const link = own.subject === subject ? own.at : undefined
  const at = opensOn(link, left.get(subject), o.domainFirst)
  useEffect(() => {
    setParam('page', o.on ? linkOf(at, o.domainFirst) : null)
  }, [at, o.on, o.domainFirst, subject])
  const turner = useRef<((by: 1 | -1) => boolean) | undefined>(undefined)
  return {
    at,
    go: (id, passing = false) => {
      left.set(subject, id)
      setOwn({ subject, at: id, asked: !passing })
    },
    asked: isAskedFor(link, own.asked, left.get(subject), o.domainFirst),
    turner,
  }
}
