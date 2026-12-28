// The front desk's live half: the read of GET /api/frontdesk (the ledger of journeys, the routed messages, the token rate), on
// the cadence the dock already reads /running with, and the three writes (a message, the person's say on one, Stop for an
// agent). The rules are desk.ts; this keeps the seats still between reads and says what became of a message in the box's
// note line. An older server answers 404: `on` is false, nothing is asked again, and the dock is exactly what it was.
import { useEffect, useRef, useState } from 'react'
import { useAct } from '../../act.ts'
import { draftOf, setDraft } from '../../draft.ts'
import { api, type ApiError } from '../../lib.ts'
import { queryClient, useApi, useLive } from '../../query.ts'
import {
  focusOf,
  heldOf,
  orderOf,
  pendingOf,
  receiptOf,
  isNewWork,
  sayTo,
  seat,
  stopPath,
  type Focus,
  type FrontDesk,
  type GuideSeat,
  type Journey,
  type Routed,
  type Seated,
  type Target,
} from './desk.ts'
import { guides as guideStore, useGuides } from './assistantStore.ts'
import { dock } from './store.ts'

const PATH = '/frontdesk'

// A switch made with the keys is said once in the agents' line (presence/AgentSwitch.tsx AgentPulse): which agent, and when. A press on a seat says
// nothing (the pointer is on it).
let said: { key: string; at: number } | undefined
const hearers = new Set<() => void>()
/** The keys went to this seat (an agent's key, or 'desk'). */
export function announce(key: string) {
  said = { key, at: Date.now() }
  for (const h of hearers) h()
}
/** The seat the keys last went to, for as long as it is said (`ms`). */
export function useAnnounced(ms = 1600): string | undefined {
  const [, tick] = useState(0)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    const h = () => {
      clearTimeout(t)
      tick((n) => n + 1)
      t = setTimeout(() => tick((n) => n + 1), ms + 20)
    }
    hearers.add(h)
    return () => {
      hearers.delete(h)
      clearTimeout(t)
    }
  }, [ms])
  return said && Date.now() - said.at < ms ? said.key : undefined
}

/** A routed message as the server just answered it, put in the read at once (nothing waits for the next one). */
const put = (r: Routed) =>
  queryClient.setQueryData<FrontDesk>(
    [PATH],
    (d) => d && { ...d, routed: [r, ...d.routed.filter((x) => x.id !== r.id)] },
  )

export type Desk = {
  /** the server has a front desk (false: an older server, or not read yet) */
  on: boolean
  /** the server has said whether it has one: until then nothing is drawn in the strip's place (one of the two then is) */
  read: boolean
  ledger: Journey[]
  /** the guides at work (guides.ts): seated beside the agents, never a place words go */
  guides?: GuideSeat[]
  /** the guide that has the page now (its cursor is the one drawn): the strip marks its seat, not the agent's */
  guide?: string
  /** the seats of the strip, an empty one `undefined` (desk.ts seat) */
  seats: (string | undefined)[]
  /** the Tab order */
  order: string[]
  focus: Focus
  rate?: FrontDesk['rate']
  /** the message decided and not yet sent: its receipt is in the box */
  pending?: Routed
  held: Routed[]
  /** every message the server still lists */
  routed: Routed[]
  /** the repositories new work can start in */
  repos: string[]
  /** words for the front desk: the server decides where they go. Rejects when they did not get there (the caller keeps
   *  them). `back`: the draft they come back to if they were taken and could not be sent on;
   *  `here`: the journey key of the item that is open (a name in the words still wins); `to`: the person chose that journey
   *  (Change on a guess of the page's), so nothing is decided and it goes there */
  send: (text: string, back: string, o?: { here?: string; to?: string }) => Promise<Routed>
  /** a message that went out of the box and then did not go: why, until the next one is sent */
  failed?: { back: string; why: string }
  undo: (r: Routed, back: string) => void
  move: (r: Routed, to: Target) => void
  cancel: (r: Routed) => void
  now: (r: Routed) => void
  stop: (j: Seated) => void
  busy: boolean
  stopping?: string
}

/** The two writes. `send` rejects when the words were not taken, so whoever holds them keeps them. */
export function useDeskWrites(onRefused?: (e: Error) => void) {
  // (`here`: the item of the page, when words typed with one open are for the front desk: wheel.ts)
  const send = useAct(
    (text: string, o?: { here?: string; to?: string }) => api(PATH, { text, ...o }) as Promise<Routed>,
    { onDone: put, onError: (e) => void (why.current = e) },
  )
  const why = useRef<Error>(undefined)
  const say = useAct(
    (r: Routed, body: { to?: string; part?: string; cancel?: true; now?: true }) =>
      api(`${PATH}/${encodeURIComponent(r.id)}`, body) as Promise<Routed>,
    { onDone: put, onError: onRefused },
  )
  return {
    send: async (text: string, o?: { here?: string; to?: string }) => {
      const r = await send.run(text, o)
      if (!r) throw why.current ?? new Error('it was not taken')
      return r
    },
    say: say.run,
    busy: send.pending || say.pending,
  }
}

/** `open`: goes to what a sent message became (new work's ticket), offered beside its receipt. */
export function useDesk(hereKey: string | undefined, open?: (t: Target) => void): Desk {
  const q = useApi<FrontDesk>(PATH, { retry: false, staleTime: 0 })
  // (an older server: asked once, never again)
  const gone = useRef(false)
  if ((q.error as ApiError | null)?.status === 404) gone.current = true
  const read = () => (gone.current ? undefined : q.refetch())
  useLive([PATH, '/running'], read, 10_000)
  const d = q.data
  const on = !!d && Array.isArray(d.ledger)
  const ledger = on ? d.ledger : NONE
  const routed = on ? (d.routed ?? []) : []
  // the seats as they were, and as they are now (the same answer whenever nothing changed: safe to work out while rendering)
  const seats = useRef<(string | undefined)[]>([])
  const guided = useGuides()
  const seated: Seated[] = guided.seats.length ? [...ledger, ...guided.seats] : ledger
  seats.current = seat(seats.current, seated)
  const pending = pendingOf(routed)

  // the server sends a decided message at its moment: read again just after, so the line can say "Sent"
  useEffect(() => {
    if (!pending?.sendAt) return
    const t = setTimeout(read, Math.max(0, Date.parse(pending.sendAt) - Date.now()) + 250)
    return () => clearTimeout(t)
  }, [pending?.id, pending?.sendAt]) // eslint-disable-line react-hooks/exhaustive-deps
  // what became of a message this page was showing: said once, in the note line
  const shown = useRef(new Map<string, Routed['verdict']>())
  const from = useRef(new Map<string, string>()) // message id → the draft it was typed in
  const [failed, setFailed] = useState<{ back: string; why: string }>()
  useEffect(() => {
    const was = shown.current
    const next = new Map<string, Routed['verdict']>()
    for (const r of routed) {
      next.set(r.id, r.verdict)
      const before = was.get(r.id)
      // (typed here, and it did not go: the words are back in the box they came from and the box says why; the server's
      // copy goes, so they are in one place)
      const back = from.current.get(r.id)
      if (before && before !== r.verdict && r.verdict === 'failed' && back && restore(back, r.text)) {
        setFailed({ back, why: r.error ?? 'it failed' })
        void writes.say(r, { cancel: true })
        continue
      }
      if (before && before !== r.verdict && (r.verdict === 'sent' || r.verdict === 'failed'))
        dock.say(
          receiptOf(r),
          r.verdict === 'sent' && isNewWork(r) && r.target && open ? () => open(r.target!) : undefined,
          r.verdict === 'sent' ? 'move' : 'hint',
          'Open',
        )
    }
    shown.current = next
  })

  const writes = useDeskWrites((e) => (dock.say(e.message, undefined, 'hint'), void read()))
  const line = useRef<Promise<unknown>>(Promise.resolve())
  const stopped = useRef<string>(undefined)
  const stop = useAct((j: Journey) => api(stopPath(j.run!), {}), {
    onDone: () => void read(),
    onError: (e) => dock.say(e.message, undefined, 'hint'),
  })

  return {
    on,
    read: !q.isPending,
    ledger,
    seats: seats.current,
    guides: guided.seats,
    guide: guided.on,
    order: orderOf(seats.current, seated),
    focus: focusOf(ledger, hereKey),
    rate: on ? d.rate : undefined,
    pending,
    held: heldOf(routed),
    routed,
    repos: (on && d.repos) || NO_REPOS,
    // (one after the other: a second message typed while the first is still being routed waits its turn, and both go; the
    // server may take seconds over one when it asks the small model)
    send: (text, back, o) => {
      setFailed(undefined)
      const mine = line.current.then(async () => {
        const r = await writes.send(text, o)
        from.current.set(r.id, back)
        shown.current.set(r.id, r.verdict)
        return r
      })
      line.current = mine.catch(() => undefined)
      return mine
    },
    failed,
    undo: (r, back) =>
      void writes.say(r, { cancel: true }).then((x) => {
        if (x?.verdict === 'cancelled') restore(from.current.get(r.id) ?? back, r.text)
      }),
    move: (r, to) => void writes.say(r, sayTo(to)),
    cancel: (r) => void writes.say(r, { cancel: true }),
    now: (r) => void writes.say(r, { now: true }),
    stop: (j) => {
      if (j.kind === 'guide') return void guideStore.stop(j.key)
      if (!j.run) return
      stopped.current = j.key
      void stop.run(j)
    },
    busy: writes.busy,
    stopping: stop.pending ? stopped.current : undefined,
  }
}
const NONE: Journey[] = []
const NO_REPOS: string[] = []
/** Words back into a box's draft (draft.ts), shown at once if that box is the one on screen and it is empty. */
function restore(key: string, text: string): boolean {
  if (draftOf(key).trim()) return false
  setDraft(key, text)
  dispatchEvent(new CustomEvent(`draft:${key}`))
  return true
}
