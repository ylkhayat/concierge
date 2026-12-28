// The work's record in the words of the business (server/domain.ts), as the page that owns the Board reads it: for a pull
// request, a ticket or a stack. The cards are known as soon as the record is, whatever page of the Board is on screen, so
// the agent can be told them. It is written when its page is opened and there is none, once.
import { useEffect, useMemo, useRef } from 'react'
import type { Domain } from '../../../server/domain.ts'
import { useAct, type Act } from '../../act.ts'
import { api } from '../../lib.ts'
import { refresh, useApi } from '../../query.ts'
import { partsOf, type DomainPart, type Eye } from './domainCards.ts'

type Read = {
  domain: Domain | null
  stale: boolean // it was written for an earlier commit
  writing: boolean
  explained?: boolean // whether the change has been explained (else it reads only the description and the tickets)
}
export type DomainRead = {
  read?: Read
  parts: DomainPart[]
  writing: boolean
  failed?: Error // the read did not come
  again: () => void
  /** it was asked for and is not coming: what is left is to ask again */
  stopped: boolean
  /** has it written: the button that asks shows how that went */
  ask: Act<[], unknown>
}

/** `path`: its address; `post`: how it is written, where that is not by an empty one to the same address (a stack's);
 *  `on`: its page is on screen. */
export function useDomain(
  path: string | undefined,
  o: { eye: Eye; on: boolean; post?: { path: string; body: object } },
): DomainRead {
  const post = o.post ?? { path: path ?? '', body: {} }
  const q = useApi<Read>(path)
  const ask = useAct(() => api(post.path, post.body), { onDone: () => path && refresh(path) })
  const none = !!q.data && !q.data.domain && !q.data.writing
  const asked = useRef<string>(undefined)
  useEffect(() => {
    if (!o.on || !none || !path || asked.current === path) return
    asked.current = path
    void ask.run()
  })
  const d = q.data?.domain
  const parts = useMemo(() => (d ? partsOf(d, o.eye) : []), [d, o.eye])
  return {
    read: q.data,
    parts,
    writing: !!q.data?.writing || ask.pending,
    ...(q.isError && !q.data && { failed: q.error as Error }),
    again: () => void q.refetch(),
    stopped: none && asked.current === path && !ask.pending && !ask.done,
    ask,
  }
}
