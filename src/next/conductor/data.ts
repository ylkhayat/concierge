// The conductors as the page reads and writes them. One read, GET /conductors (every view whole, newest change first),
// kept in the shared cache under its path: it is read again while one is live (a step moves, a run ends), and when the
// server says that path stale (the stream names it). Nothing polls while nothing is live. Every write answers with the
// conductor's new view, which goes into the cache at once; a refusal is read quietly (model.ts refusalOf): the page then
// shows it read-only, hides the control, or reads again. PUT is not in lib.ts's `api` (the app has none), so the writes go
// through `send` here, with the same error shape `api` throws.
import { roleHeader } from '../../lib.ts'
import { queryClient, useApi } from '../../query.ts'
import { refusalOf, SAY, isLive, type Spec, type Targets, type View } from './model.ts'

export const PATH = '/conductors'
type List = { conductors: View[] }
const POLL_MS = 2500

/** The list, read while `on` (the card is open, or the strip wants it); polled only while a conductor is live. */
export function useConductors(on = true) {
  const q = useApi<List>(PATH, {
    enabled: on,
    staleTime: 5000,
    refetchInterval: (x) => (x.state.data?.conductors.some(isLive) ? POLL_MS : false),
  })
  return { list: q.data?.conductors ?? NONE, ready: q.data !== undefined, failed: q.isError && q.data === undefined }
}
const NONE: View[] = []

/** What the cache holds now, for a handler. */
export const conductorsNow = (): View[] => queryClient.getQueryData<List>([PATH])?.conductors ?? NONE

/** A view the server sent goes in at once (the stream only confirms it). */
export function keep(v: View) {
  queryClient.setQueryData<List>([PATH], (old) => ({
    conductors: [v, ...(old?.conductors ?? []).filter((x) => x.id !== v.id)],
  }))
}

async function send(method: 'POST' | 'PUT', path: string, body: unknown): Promise<View> {
  const r = await fetch(`/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...roleHeader() },
    body: JSON.stringify(body),
  })
  const text = await r.text()
  let json: Record<string, unknown> = {}
  try {
    json = text ? JSON.parse(text) : {}
  } catch {
    throw new Error(r.ok ? `Unreadable answer from ${path}` : `${r.status} ${text.slice(0, 200) || r.statusText}`)
  }
  if (!r.ok)
    throw Object.assign(new Error(String(json.error ?? r.statusText)), {
      code: json.code as string | undefined,
      status: r.status,
    })
  return json as unknown as View
}

/** A write, its answer kept and a refusal said quietly: the sentence for a follower, a hidden control, a stale step. */
async function write(method: 'POST' | 'PUT', path: string, body: unknown): Promise<View> {
  try {
    const v = await send(method, path, body)
    keep(v)
    return v
  } catch (e) {
    const why = refusalOf(e)
    if (why !== 'other') void queryClient.invalidateQueries({ queryKey: [PATH] })
    const say = SAY[why]
    throw say ? Object.assign(new Error(say), { code: (e as { code?: string }).code }) : e
  }
}

const at = (id: string) => `${PATH}/${encodeURIComponent(id)}`
export const conductor = {
  /** A goal and what it is about: a draft to approve (Basic and Advanced alike). Caps are Advanced's, so never sent here. */
  draft: (goal: string, targets: Targets) => write('POST', PATH, { goal, ...(hasAny(targets) && { targets }) }),
  approve: (id: string) => write('POST', `${at(id)}/approve`, {}),
  press: (id: string, step: string, body: Record<string, unknown>) =>
    write('POST', `${at(id)}/steps/${encodeURIComponent(step)}/press`, body),
  stop: (id: string) => write('POST', `${at(id)}/stop`, {}),
  editPlan: (id: string, steps: Spec[]) => write('PUT', `${at(id)}/plan`, { steps }),
  setCaps: (id: string, caps: { usd: number; runs: number }) => write('PUT', `${at(id)}/caps`, caps),
}
const hasAny = (t: Targets) => !!(t.tickets?.length || t.prs?.length)
