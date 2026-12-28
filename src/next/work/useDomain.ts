// The work's record in the words of the business (server/domain.ts), as the page that owns the Board reads it: for a pull
// request, a ticket or a stack. The cards are known as soon as the record is, whatever page of the Board is on screen, so
// the agent can be told them. It is written when its page is asked for and there is none, once: never by passing
// through it, nor again after a write that failed, which is the person's to ask for.
import { useEffect, useMemo, useRef } from 'react'
import type { Domain } from '../../../server/domain.ts'
import { useAct, type Act } from '../../act.ts'
import { api } from '../../lib.ts'
import { refresh, useApi } from '../../query.ts'
import { writesItself } from './boardPages.ts'
import { partsOf, type DomainPart, type Eye } from './domainCards.ts'

type Read = {
  domain: Domain | null
  stale: boolean // it was written for an earlier commit
  writing: boolean
  failed?: string // why the last write for this commit failed
  most?: number // what a write may cost at most, in dollars
  explained?: boolean // whether the change has been explained (else it reads only the description and the tickets)
}
export type DomainRead = {
  read?: Read
  parts: DomainPart[]
  writing: boolean
  failed?: Error // the read did not come
  again: () => void
  /** there is none and none is being written: the page's button has it written */
  stopped: boolean
  /** has it written: the button that asks shows how that went */
  ask: Act<[], unknown>
}

/** `path`: its address; `post`: how it is written, where that is not by an empty one to the same address (a stack's);
 *  `asked`: its page is on screen, and was asked for. */
export function useDomain(
  path: string | undefined,
  o: { eye: Eye; asked: boolean; post?: { path: string; body: object } },
): DomainRead {
  const post = o.post ?? { path: path ?? '', body: {} }
  const q = useApi<Read>(path)
  // (over once the page has read what came of it: being written, or refused with why)
  const send = async (auto: boolean) => {
    await api(post.path, { ...post.body, auto })
    if (path) await refresh(path)
  }
  const ask = useAct(() => send(false)),
    first = useAct(() => send(true))
  const none = !!q.data && !q.data.domain && !q.data.writing
  const asked = useRef<string>(undefined)
  useEffect(() => {
    if (!path || !writesItself(q.data, o.asked, asked.current === path)) return
    asked.current = path
    void first.run()
  })
  const d = q.data?.domain
  const parts = useMemo(() => (d ? partsOf(d, o.eye) : []), [d, o.eye])
  return {
    read: q.data,
    parts,
    writing: !!q.data?.writing || ask.pending || first.pending,
    ...(q.isError && !q.data && { failed: q.error as Error }),
    again: () => void q.refetch(),
    stopped: none && !ask.pending && !first.pending && (!o.asked || !!q.data?.failed || asked.current === path),
    ask,
  }
}
