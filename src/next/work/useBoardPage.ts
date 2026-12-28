// Which page of the Board is on screen, kept by the page that holds the Board (a pull request, a ticket, a stack) and not
// by the Board: the page's own keys and swipes turn it too (WorkLayout.tsx), and it is in the URL (`page`) beside the
// slide. The rules are boardPages.ts's.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { param, setParam } from '../../lib.ts'
import { linkOf, opensOn, pageOfLink } from './boardPages.ts'

export type Pager = {
  /** the page asked for (the Board shows the map where it is not there: pageAt) */
  at: string
  go: (id: string) => void
  /** the page beside, turned to; false at the ends. The Board knows its pages and fills it in */
  turner: RefObject<((by: 1 | -1) => boolean) | undefined>
}
// where each piece of work was left, for this visit
const left = new Map<string, string>()

export function useBoardPage(subject: string, o: { on: boolean; domainFirst: boolean }): Pager {
  const [own, setOwn] = useState(() => ({
    subject,
    at: pageOfLink(param('page'), param('pane') ?? param('tpane') ?? param('tab')),
  }))
  // (your roles are read a moment after the page: until you have chosen a page, it follows them)
  const at = opensOn(own.subject === subject ? own.at : undefined, left.get(subject), o.domainFirst)
  useEffect(() => {
    setParam('page', o.on ? linkOf(at, o.domainFirst) : null)
  }, [at, o.on, o.domainFirst, subject])
  const turner = useRef<((by: 1 | -1) => boolean) | undefined>(undefined)
  return {
    at,
    go: (id) => {
      left.set(subject, id)
      setOwn({ subject, at: id })
    },
    turner,
  }
}
