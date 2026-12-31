import { K } from '../design/shortcuts.ts'
import { ChevronDown, GitPullRequest, Layers, Send, Split, TriangleAlert, Workflow } from 'lucide-react'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Direction } from '../../server/moves.ts'
import type { Routed, RouteTo } from '../../server/handover.ts'
import { laneOf, type Lane } from '../../server/lanes.ts'
import { api, sendKey } from '../lib.ts'
import { give, typedBy, useDraft } from '../draft.ts'
import { armedCls } from '../arm.tsx'
import { useAct } from '../act.ts'
import { Btn, Why } from '../design/Btn.tsx'
import { heardOf, laned, sayNow, settle } from '../mine.ts'
import { useMention, useSlash, type Command } from '../ui/Slash.tsx'
import { refresh, useApi } from '../query.ts'
import { Menu } from '../design/Menu.tsx'
import { Dot } from '../design/Dot.tsx'
import { hintsOf } from '../next/work/composerHints.ts'
import { Button } from '../design/Button.tsx'
import { focusDock } from '../next/dock/dom.ts'
import { DockHooksContext, type DockHooks, type Submit } from '../next/dock/hooks.ts'
import { navItems } from '../next/dock/nav.ts'
import type { FrontDesk } from '../../shared/frontDesk.ts'
import {
  KeysHelp,
  Note,
  RouteNote,
  SendButton,
  SendTo,
  SentNote,
  TO,
  Working,
  type Asked,
} from '../next/dock/parts.tsx'
import { answerTo, keptSaid, notSent, said as SAYS, talkSaid, type Peek } from '../next/dock/to.ts'
import { Reason, ToLine, useAddress, WaitingLine, type Other } from '../next/dock/ToLine.tsx'
import { useDeskWrites } from '../next/dock/useDesk.ts'
import { dock, useDockSnapshot, useSlice } from '../next/dock/store.ts'

/**
 * The box: your own words to the agent, always there under the conversation. What the agent offers lives in the Next
 * card (Moves.tsx); here you write, and one Send tells it. Your words show in the conversation the moment you send
 * (mine.ts) and the box is yours again; if the send fails they come back into the box with the reason under it.
 * The box is never unmounted by a run starting or ending and keeps one draft per thread: it used to be hidden while
 * /next was read and to remount under another key, which took the focus from wherever you were typing.
 */
// words held back from a handed ticket's box (you chose Keep editing): back in the box, no error
const KEPT = new Error('kept')
// how long the routing decision shows before the words go: time to send them the other way
const ROUTE_MS = 5000
// the next design's field: six lines of 20px and its padding, and the height past which it counts as grown (dock.css)
const GROWN_MAX = 140
const GROWN_FROM = 44
type Reply =
  | { model?: { used: boolean }; sent?: string; handedOver?: number[]; askAuthor?: number[]; passedTo?: string[] }
  | undefined
const HOW: Record<string, string> = {
  now: 'the agent reads it between steps',
  after: 'the agent takes it up as this turn ends',
  queued: 'it waits in the queue: the agent reads it the moment it starts',
}

/** What a page puts just left of Send (work page: the publishing switch, src/next/work/WorkLayout.tsx). */
export const BesideSend = createContext<ReactNode>(null)
/** Stop, while the agent of the page runs: a button of its own with its word, before the controls. Send keeps its place. */
export const StopNow = createContext<ReactNode>(null)
/** The agent's question this box can answer (the next design: ChatFrame.tsx gives it; the Send-to chip says and switches it). */
export const AskNow = createContext<Asked | undefined>(undefined)
/** Nothing can be sent from this box now (no machine can work on its repository, or no account runs where it does): the
 *  box stays as it is, its controls off, and its header says why in a line (`fix`: where to change it). ChatFrame.tsx */
export const OffNow = createContext<{ why: string; fix?: ReactNode } | undefined>(undefined)
/** The model control in the box's header row, right side (the chat frame's one slot for it: ChatFrame.tsx); none: not drawn. */
export const ModelSlot = createContext<ReactNode>(null)
/** The request field the model control picked for the next message (`{ model }`, or none for Auto): added to every send to the agent. */
export const ModelBody = createContext<() => Record<string, unknown> | undefined>(() => undefined)

export function NextSteps({
  more: moreBody,
  thread,
  replyUrl,
  toast,
  placeholder,
  commands,
  stepper,
  route,
  attach,
  handover,
  offered,
  nextUrl,
  answering,
  asking,
  shipTo,
  sendsTo,
  card,
}: {
  thread: string // the PR or ticket ("pr:<id>", "ticket:<id>"): whose draft the box keeps, and whose conversation shows your words at once
  /** words to the agent by a send of the page's own, not a POST to `replyUrl` (Plans: the planner's `say`, and a new plan made from the words) */
  shipTo?: (words: string) => Promise<unknown>
  /** where the words go when there is no choice to make: said in the header row's slot, in place of the Send-to picker (Plans: "The planner") */
  sendsTo?: string
  /** the words are your answer to a question on a card of the page (the Board's Domain page): they go to it as they are,
   *  whatever they say and whatever the agent is doing. `key`: which question; `agent`: there is one to send them to, else they
   *  are kept as a note */
  card?: { key: string; agent: boolean; send: (words: string) => Promise<unknown> }
  more?: () => Record<string, unknown> | undefined // more for the reply's body (the Board: what is drawn); none: as before
  replyUrl: string
  placeholder?: string
  asking?: string // (the next design) the question the agent waits on: the box keeps a slot of one height for it, which holds the question in full while answering and the Send-to picker otherwise, so the box does not change size between the two
  answering?: boolean // the box is the answer to what the agent asked (the next design): it goes to the agent, with no choice of where, and Send reads Answer
  // the ticket handed over to its PR (handover.ts): what you send to the agent is routed first, to that PR's agent or
  // to a new PR stacked on it; the decision shows a moment before it goes, with the other way one click away
  handover?: { routeUrl: string; main: number; open: boolean }
  attach?: import('../thread/Vitals.tsx').Attach // the discussions' suggestions you picked: over the box, sent with your words
  // one box for everything : you just send; then a small model reads your words with the agent's last
  // reply and routes them (laneModel.ts): an instruction to the agent, scope to Intent, a question to Understanding
  // (read-only, so a question never reaches the agent as an instruction). A line under the box says where it went, and
  // one click sends it elsewhere. `force`: the conversation is filtered to one discussion, so words go there.
  // `context`: what the agent said last, for the reading. `unsettled`: Intent still open, said beside an instruction.
  route?: {
    send: (lane: Exclude<Lane, 'ship'>, text: string) => Promise<unknown>
    force?: Exclude<Lane, 'ship'>
    context?: () => string | undefined
    unsettled?: string
  }
  commands?: Command[] // what `/` in the box lists and runs ; none: `/` is just text
  stepper?: boolean // the dock's box: two rows to start with
  offered?: Direction[] // what the agent offers now (the Next card's read): the context your words are routed with
  nextUrl?: string // the thread's /next: read again when a send took steps away (a handover)
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  const beside = useContext(BesideSend)
  const asked = useContext(AskNow)
  const model = useContext(ModelSlot)
  const modelBody = useContext(ModelBody)
  const hooks = useContext(DockHooksContext)
  const toConductor = hooks?.conductor // (Send to: Conductor: the box holds a goal, in a draft of its own)
  const [text, setText] = useDraft(toConductor?.on ? toConductor.draft : thread)
  const typed = useRef(text)
  typed.current = text
  const fill = (t: string) => {
    give(thread, t)
    setText(t)
  }
  const box = useRef<HTMLTextAreaElement>(null)
  // the dock adds its moves to the page's commands: the panes, the places, a PR or ticket by number, a settings search
  const moves = useMemo(
    () =>
      hooks
        ? navItems(text, hooks.nav)
            .map((i): Command => ({
              id: i.id,
              label: i.label,
              hint: i.hint,
              group: i.group,
              cmd: i.cmd,
              run: () => (i.fill ? fill(i.fill) : hooks.go(i.action)),
            }))
            .concat(
              hooks.conductor && /^\/\S*$/.test(text)
                ? [
                    {
                      id: 'conductor',
                      label: 'Conductor',
                      hint: 'a goal, drafted as a plan you approve',
                      group: 'Ask',
                      cmd: '/conductor your goal',
                      run: () => setText('/conductor '),
                    },
                    {
                      id: 'conductor-ship',
                      label: 'Ship',
                      hint: 'a ticket or pull request, to the end',
                      group: 'Ask',
                      cmd: '/ship AI-1659',
                      run: () => setText('/ship '),
                    },
                  ]
                : [],
            )
            .concat(
              // the page's own suggestions and the shell's commands (verbs.ts): each fills the box
              /^\/\S*$/.test(text)
                ? (hooks.suggest ?? []).map((x): Command => ({
                    id: x.id,
                    label: x.label,
                    hint: x.hint,
                    group: x.group ?? 'Here',
                    cmd: `${x.fill.trim()} …`,
                    run: () => fill(x.fill),
                  }))
                : [],
            )
            .concat(
              // the assistant is always one row of the list: `?` or `/ask`, then the question (it is a model run, so never silent)
              /^\/\S*$/.test(text)
                ? [
                    {
                      id: 'ask-assistant',
                      label: 'The assistant',
                      hint: 'a question about what is here',
                      group: 'Ask',
                      cmd: '? your question',
                      run: () => setText('? '),
                    },
                  ]
                : [],
            )
        : [],
    [hooks, text, setText],
  )
  const slash = useSlash(card ? undefined : hooks ? [...(commands ?? []), ...moves] : commands, text, () => setText(''))
  const mention = useMention(text, setText)
  // what is per target (the box is one box for every target: the dock's store keeps these by the target's key)
  const [sentTo, setSentTo] = useSlice<{ lane: Lane; text: string; how?: string }>(thread, 'sentTo') // where your last words went, to send them elsewhere
  // where your words go: Auto (read to find the lane) or one you picked, kept for this box until you change it
  const [pin, setPinState] = useState<Lane | 'auto'>(() => {
    try {
      return (localStorage.getItem('send-lane') as Lane | 'auto' | null) ?? 'auto'
    } catch {
      return 'auto'
    }
  })
  const setPin = (l: Lane | 'auto') => {
    setPinState(l)
    try {
      localStorage.setItem('send-lane', l)
    } catch {
      /* private window */
    }
  }
  // who gets the words (dock/ToLine.tsx): the server's word for them, or the one the person picked, for this message only
  const desk = hooks?.desk
  // (the phone's sheet is this box with no dock around it: its item's own agent, by the same line)
  const alone = !hooks && beside == null && !shipTo && !handover && /^(pr|ticket):/.test(thread)
  const [chosen, setChosen] = useState<{ thread: string; id: string }>()
  const picked = chosen?.thread === thread ? chosen.id : undefined
  const talk = /^lane:(intent|understanding)$/.exec(picked ?? '')?.[1] as Exclude<Lane, 'ship'> | undefined
  const journey = picked && !talk && picked !== 'guide' ? picked : undefined
  // (a question of a card was picked: whoever was chosen before is not whom this is for)
  const cardWas = useRef<string>(undefined)
  useEffect(() => {
    if (cardWas.current === card?.key) return
    cardWas.current = card?.key
    if (!card) return
    toConductor?.set(false)
    setChosen(undefined)
  })
  const peek: Peek | undefined = card
    ? card.agent
      ? { ask: { open: true, here: desk ? desk.here : thread } }
      : { said: keptSaid }
    : desk
      ? toConductor?.on
        ? { said: SAYS.conductor }
        : (route?.force ?? talk)
          ? { said: talkSaid(TO[(route?.force ?? talk)!].label) }
          : picked === 'guide'
            ? { said: { ...SAYS.guide, why: 'You chose it. No agent is told.' } }
            : journey
              ? { ask: {} }
              : desk.peek(text, { answering: !!answering })
      : alone
        ? { ask: { open: true, here: thread } }
        : undefined
  const own = desk?.here ?? (alone ? thread : undefined)
  const address = useAddress(peek && 'ask' in peek ? peek.ask : undefined, text, journey)
  const addr = card ? answerTo(address) : address
  // they are for the item of this page (its own path takes them), and its agent is in the middle of a run: they wait
  const mine = !!own && !!peek && 'ask' in peek && (journey ? journey === own : !!peek.ask.open)
  const wait = mine && addr?.to?.effect === 'held'
  const writes = useDeskWrites((e) => toast(e.message, 'error'))
  const deskQ = useApi<FrontDesk>('/frontdesk', { enabled: alone, retry: false })
  const saidWho = peek && 'said' in peek ? peek.said : undefined
  const others: Other[] = desk
    ? [
        ...(asked
          ? [
              asked.on
                ? { id: 'tell', label: 'Its agent, not as the answer', icon: TO.ship.icon, does: 'continues its run' }
                : { id: 'answer', label: 'Answer its question', icon: TO.ship.icon, does: 'continues its run' },
            ]
          : []),
        { id: 'guide', label: 'Guide', icon: TO.auto.icon, does: SAYS.guide.does },
        ...(route && !route.force
          ? (['intent', 'understanding'] as const).map((l) => ({
              id: `lane:${l}`,
              label: TO[l].label,
              icon: TO[l].icon,
              does: talkSaid('').does,
            }))
          : []),
        ...(toConductor ? [{ id: 'conductor', label: 'Conductor', icon: Workflow, does: SAYS.conductor.does }] : []),
        ...(hooks?.subject?.general
          ? [{ id: 'general', label: 'General', icon: TO.auto.icon, does: 'closes this item' }]
          : []),
      ]
    : []
  const choose = (id: string) => {
    if (card) asked?.set(false) // (someone else was picked: the words are no answer to the card any more)
    if (id !== 'conductor') toConductor?.set(false)
    if (id === 'conductor') toConductor?.set(true)
    else if (id === 'tell' || id === 'answer') asked?.set(id === 'answer')
    else if (id === 'general') hooks?.subject?.general?.()
    else setChosen({ thread, id })
    requestAnimationFrame(() => box.current?.focus({ preventScroll: true }))
  }
  const toLine = peek && (
    <ToLine
      at={addr}
      said={saidWho?.who === 'page' && sendsTo ? { ...saidWho, name: sendsTo } : saidWho}
      pick={picked}
      onPick={choose}
      others={others}
    />
  )
  const [placing, setPlacing] = useSlice<string>(thread, 'placing') // words sent on Auto whose lane is still being found
  // a handed ticket's words, routed and about to go: where, why, and how to settle the send that waits on it
  const [routed, setRouted] = useSlice<{
    text: string
    d: Routed
    done: (r: unknown) => void
    fail: (e: Error) => void
  }>(thread, 'routed')
  // words to the agent: straight to the reply URL, or on a handed ticket routed first and sent once the moment passes
  const ship = (words: string): Promise<Reply> =>
    !handover
      ? ((shipTo?.(words) as Promise<Reply> | undefined) ??
        api(replyUrl, { text: words, ...moreBody?.(), ...modelBody() }))
      : api(handover.routeUrl, { text: words }).then(
          (d: Routed) =>
            new Promise<Reply>((done, fail) => setRouted({ text: words, d, done: done as (r: unknown) => void, fail })),
        )
  // the routed words go (the moment passed, or you chose a way): a write of its own, so its buttons answer on themselves
  const routing = useAct((r: NonNullable<typeof routed>, to: RouteTo) =>
    api(replyUrl, { text: r.text, to, ...modelBody() }).then((x: Reply) => {
      toast(
        to === 'pr'
          ? `Sent to #${r.d.pr}’s agent`
          : handover?.open
            ? `Starting a new PR stacked on #${r.d.pr}`
            : 'Starting a new PR',
      )
      r.done(x)
    }, r.fail),
  )
  const go = (to: RouteTo) => {
    const r = routed
    if (!r) return
    setRouted(undefined)
    void routing.run(r, to)
  }
  const keep = () => {
    const r = routed
    setRouted(undefined)
    r?.fail(KEPT)
  }
  useEffect(() => {
    if (!routed) return
    const t = setTimeout(() => go(routed.d.to), ROUTE_MS)
    return () => clearTimeout(t)
  }, [routed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sentTo) return
    const t = setTimeout(() => setSentTo(undefined), 30_000)
    return () => clearTimeout(t)
  }, [sentTo])
  // the box grows with what you write (up to 240px, then it scrolls), and shrinks back once it is sent
  // (the next design's box is one line that grows upward over the page to six, then scrolls: nothing under it moves)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    if (beside != null) {
      // (empty: one row, whatever the placeholder does when the box is narrow)
      const h = text ? Math.min(el.scrollHeight, GROWN_MAX) : 0
      el.style.height = h ? `${h}px` : ''
      if (h > GROWN_FROM) el.dataset.grown = ''
      else delete el.dataset.grown
      return
    }
    el.style.height = `${Math.min(el.scrollHeight + 2, 240)}px`
  }, [text]) // eslint-disable-line react-hooks/exhaustive-deps
  const offers = offered?.length
    ? offered
        .map(
          (x) =>
            `${x.title}: ${x.steps.map((m) => m.text + (m.options?.length ? ` (${m.options.map((o) => o.label).join(' / ')})` : '')).join('; ')}`,
        )
        .join('\n')
    : undefined
  const extra = card ? 0 : (attach?.count ?? 0) // (an answer to a card goes alone)
  // where your words go: the filter's discussion; else read with the agent's last reply (a small model), else the rules
  const where = async (words: string): Promise<Lane> => {
    const context = [route?.context?.(), offers && `It asked:\n${offers}`].filter(Boolean).join('\n\n') || undefined
    try {
      const r = (await api('/lane', { text: words, asked: context })) as { lane: Lane; sure: number }
      if (r.sure >= 0.5) return r.lane
    } catch {
      /* the rules then */
    }
    return laneOf(words, false)
  }
  // words to a lane: the agent (as a reply), or a discussion beside it
  const deliver = (lane: Lane, words: string): Promise<unknown> =>
    lane === 'ship' ? ship(words) : route!.send(lane, words)
  // words that didn't go: back in the box, above anything written since
  const back = (words: string) => setText([words, typed.current.trim()].filter(Boolean).join('\n\n'))
  /**
   * One send, from the click (Enter, the button) to the server's answer: no second one meanwhile. With a To line your
   * words stay in the box until they are taken, then show in the conversation; without one they show there at once and
   * come back if it fails. Either way why is under them.
   */
  // what you typed, for your playbook to quote a correction from (server/corrections.ts), one after the other. One that
  // fails says nothing: your message goes on
  const unheard = useRef<{ text: string; on: string }[]>([])
  const hear = useAct(async () => {
    for (let t = unheard.current.shift(); t; t = unheard.current.shift()) await api('/typed', t)
  })
  const running = useRef(0) // which of the pooled acts the run now starting belongs to
  const runSend = async (words: string, via?: (said: string) => Promise<unknown>): Promise<void> => {
    const idx = running.current // (this run's act: read before anything awaits)
    const own = typedBy(thread, words)
    if (own) {
      unheard.current.push({ text: own, on: via ? (journey ?? thread) : thread })
      void hear.run()
    }
    // suggestions picked over the box: their steers and your words go to the agent as one message
    const said = extra ? (attach!.merge?.(words) ?? [attach!.words(), words].filter(Boolean).join('\n\n')) : words
    // (`via`: the front desk takes them. With a To line they stay in the box, dimmed, until they are taken: a failure
    // finds them where they were)
    const keep = !!peek
    const fixed: Lane | undefined =
      extra || via
        ? 'ship'
        : peek
          ? (route?.force ?? talk ?? 'ship')
          : !route
            ? 'ship'
            : (route.force ?? (answering ? 'ship' : pin !== 'auto' ? pin : undefined))
    const turn = { lane: fixed && fixed !== 'ship' ? fixed : undefined }
    const had = heardOf(thread, said)
    let id = said && !keep ? sayNow(thread, said, turn) : undefined
    if (!keep) setText('')
    setSentTo(undefined)
    let went = false
    try {
      let lane = fixed
      // Auto: where it fits is found while your words already show, and said when it lands
      if (!lane) {
        setPlacing(words)
        lane = await where(words)
        if (id && lane !== 'ship') laned(thread, id, lane)
      }
      const r = (said ? await (via ? via(said) : deliver(lane, said)) : undefined) as Reply
      went = true
      if (keep) {
        setText('')
        setChosen((c) => (c?.thread === thread ? undefined : c)) // (the page may have changed meanwhile: its pick stays)
        if (said && !via) id = sayNow(thread, said, { ...turn, had })
      }
      if (extra) {
        await attach!.run()
        attach!.done()
      }
      // what happened elsewhere is said; that it went shows here, under the box
      const elsewhere = [
        r?.passedTo?.length &&
          `${r.passedTo.join(', ')} ${r.passedTo.length === 1 ? 'is' : 'are'} in another run: it got your answer too.`,
        r?.handedOver?.length && `Handed over to ${r.handedOver.map((n) => `#${n}`).join(', ')}'s agent.`,
        r?.askAuthor?.length &&
          `${r.askAuthor.map((n) => `#${n}`).join(', ')} isn't yours: the agent drafts a comment to its author instead.`,
      ]
        .filter(Boolean)
        .join(' ')
      if (elsewhere) toast(elsewhere)
      if (r?.model?.used === false) toast('Told to the run already working: it keeps its model')
      if (r?.handedOver?.length && nextUrl) void refresh(nextUrl) // a handover took steps away: the card reads again
      // a discussion's turn is on the page with its answer; words handed on whole never come to this conversation
      if (id) settle(thread, id, true, lane !== 'ship' || (r?.handedOver?.length && !r.sent) ? 0 : undefined)
      if (said && !via) setSentTo({ lane, text: said, how: lane === 'ship' ? HOW[r?.sent ?? ''] : undefined })
    } catch (e) {
      if (id) settle(thread, id, went) // (went, and what came after it failed: your turn stays, and the reason shows)
      if (!went && !keep) back(words)
      if (e === KEPT) {
        acts[idx]?.reset()
        return
      } // you chose to keep editing: nothing failed
      throw e
    } finally {
      setPlacing(undefined)
      focusDock('sent') // the box is ready for the next words, whatever the send did
    }
  }
  // One send at a time PER TARGET: the box is one box for every target, so a send under way on one PR must not hold another
  // PR's send back (useAct runs one at a time). A few acts are lent to targets, each to the one that started it.
  const acts = [useAct(runSend), useAct(runSend), useAct(runSend)]
  const idle = useAct(async () => undefined)
  const lent = useRef<(string | undefined)[]>([])
  const at = lent.current.indexOf(thread)
  const send = at >= 0 ? acts[at] : idle
  const start = (words: string, via?: (said: string) => Promise<unknown>) => {
    let i = lent.current.indexOf(thread)
    if (i < 0) i = acts.findIndex((a, n) => !a.pending && !(lent.current[n] && a.error))
    if (i < 0) i = acts.findIndex((a) => !a.pending)
    if (i < 0 || acts[i].pending) return // (three sends are under way: the fourth waits for you to press again)
    lent.current[i] = thread
    running.current = i
    void acts[i].run(words, via)
  }
  // sent to the wrong place: the same words, to another lane
  const moving = useAct((l: Lane, t: string) => deliver(l, t).then(() => setSentTo({ lane: l, text: t })))
  const dockHooks = useContext(DockHooksContext)
  const snap = useDockSnapshot()
  const off = useContext(OffNow)
  const blocked = send.pending || !!routed || !!off || (!text.trim() && !extra)
  const stop = useContext(StopNow)
  // the next design's work page: where a message went is said in the keys' line (the box keeps its height after a send)
  const inLine = beside != null // (the next design's page puts the publishing switch beside Send: its mark here)
  const after = (
    <>
      {placing && !routed && (
        <span className="flex min-w-0 items-center gap-1.5 text-micro text-fg-3">
          <Split className="size-3 shrink-0 animate-pulse text-accent" />
          <span className="truncate">
            Sent · finding where “{placing.slice(0, 60)}
            {placing.length > 60 ? '…' : ''}” fits best…
          </span>
        </span>
      )}
      {routed && <RouteBar d={routed.d} open={!!handover?.open} onGo={go} onKeep={keep} />}
    </>
  )
  // words that are exactly an action's name ("publish") run that action: sent as a message, the agent answered
  // that publishing is not its to do, and nothing was published
  const named = (t: string) => {
    const w = t.trim().replace(/^\//, '').toLowerCase()
    const id =
      (
        {
          push: 'publish',
          'smart publish': 'publish',
          'push and reply': 'publish',
          'push and post': 'publish',
          'smart rebase': 'rebase',
        } as Record<string, string>
      )[w] ?? w
    return w && !extra
      ? commands?.find((c) => c.label.toLowerCase() === w || c.id.toLowerCase().replace(/-/g, ' ') === id)
      : undefined
  }
  const fire = () => {
    if (blocked) return
    if (card) return void start(text.trim(), card.send)
    const c = named(text)
    if (c) {
      setText('')
      toast(`Running: ${c.label}`)
      void c.run()
      return
    }
    const sent = text.trim()
    if (!dockHooks)
      return void start(
        sent,
        alone && (wait || (journey && journey !== thread))
          ? (said) => writes.send(said, { here: thread, to: journey ?? thread })
          : undefined,
      )
    if (desk && talk) return void start(sent)
    // (picked suggestions or answers go with plain words; a "?" or a "/" is still the dock's: the assistant, a place)
    const r: Submit =
      extra && !/^[/?]/.test(sent) && (!journey || mine)
        ? { kind: 'send' }
        : dockHooks.submit(picked === 'guide' ? `? ${sent}` : sent, { answering: !!answering, to: journey })
    if (r.kind === 'consume') {
      if (r.clear) {
        setText('')
        setChosen(undefined)
      }
      r.run()
      focusDock('sent')
      return
    }
    if (r.kind === 'desk') return void start(sent, r.send)
    if (dockHooks.local) return void dock.say(dockHooks.local, undefined, 'hint') // (no page has the box: nothing to send to)
    start(sent, wait ? desk?.hold : undefined) // (bound to the page it was typed on, even when the move below takes you elsewhere)
    if (r.kind === 'both') r.run()
    else r.offer?.()
  }

  if (inLine) {
    // the keys wait behind the "?" at the toolbar's right end (the row keeps one shape)
    const hints = hintsOf({ answering: answering !== undefined, commands: !!commands })
    const err = send.error ?? routing.error ?? moving.error
    const answers = !!answering && asking !== undefined
    // the status slot: ONE line, one thing at a time. Why a send failed, why nothing can be sent, where the words are going
    // or went, a move and its way back, an offer, what the agent of this page is doing
    // (with the Conductor as the target the agent's "Sent to" and "Working" are not about these words)
    const failed = err ?? desk?.failed
    const why = saidWho?.why ?? addr?.why
    const status = failed ? (
      peek ? (
        <span className="to-failed" role="alert">
          <TriangleAlert aria-hidden />
          <span>{notSent(failed)}</span>
        </span>
      ) : (
        <Why>{failed}</Why>
      )
    ) : off ? (
      <Note lead={<Dot tone="wait" />} action={off.fix}>
        Off for now: {off.why}
      </Note>
    ) : peek && send.pending && !routed ? (
      <Reason>Sending</Reason>
    ) : placing && !routed ? (
      <Note lead={<Split aria-hidden className="dock-ico animate-pulse" />}>Finding where your words fit…</Note>
    ) : routed ? (
      <RouteNote d={routed.d} open={!!handover?.open} onGo={go} onKeep={keep} />
    ) : dockHooks?.desk?.receipt ? (
      // the front desk's receipt for the words just sent (desk.ts): where they go, Undo, Change
      dockHooks.desk.receipt
    ) : snap.note ? (
      <Note
        moved={snap.note.tone === 'move'}
        action={
          snap.note.back && (
            <Button variant="ghost" size="sm" keys={K.chatOut} onClick={() => dock.undo()}>
              {snap.note.label ?? 'Back'}
            </Button>
          )
        }
      >
        {snap.note.text}
      </Note>
    ) : snap.chip ? (
      <span className="work-note">
        <Button
          variant="ghost"
          size="sm"
          tip={snap.chip.why ?? 'Not moved: it was sent as a message'}
          onClick={() => (snap.chip!.go(), dock.clearChip())}
        >
          {snap.chip.label}
        </Button>
      </span>
    ) : dockHooks?.desk?.held ? (
      // a message held at the front desk stays in sight until it is placed or dropped
      dockHooks.desk.held
    ) : toConductor?.on && !peek ? null : sentTo && !send.pending && !(peek && text.trim()) ? (
      <>
        {!peek && dockHooks?.working && <Working {...dockHooks.working} />}
        <SentNote
          to={sentTo}
          unsettled={route?.unsettled}
          busy={moving.pending}
          onMove={route ? (l) => void moving.run(l, sentTo.text) : undefined}
        />
      </>
    ) : peek ? (
      <Reason>{why}</Reason>
    ) : dockHooks?.working ? (
      <Working {...dockHooks.working} />
    ) : null
    const ready = !blocked || send.pending
    return (
      <div className="work-row">
        {attach?.chips && <div className="work-chips">{attach.chips}</div>}
        <div className="to-row" data-control="to" inert={!!off || send.pending}>
          {toLine ??
            (!hooks?.reading && (answers || (route && !route.force) || toConductor || sendsTo) ? (
              <SendTo
                pin={pin}
                onPin={setPin}
                lanes={!!route && !route.force}
                conductor={toConductor}
                to={sendsTo}
                ask={asked}
                subject={hooks?.subject}
              />
            ) : null)}
        </div>
        {/* the command and mention lists open above the box, as wide as it (anchored on this row, which spans it) */}
        <div className="work-ta" style={mention.open ? mention.anchor : slash.anchor}>
          {slash.menu}
          {mention.menu}
          <textarea
            ref={box}
            data-composer
            className="work-ta-in"
            value={text}
            onChange={(e) => setText(e.target.value)}
            readOnly={!!peek && send.pending}
            data-sending={peek && send.pending ? '' : undefined}
            rows={1}
            onKeyDown={(e) => {
              if (mention.onKeyDown(e) || slash.onKeyDown(e)) return
              // Tab walks the agents (desk.ts), only here in the text field and only with no list open in it (above); with no
              // agents, or on a server with no front desk, it is the browser's
              if (
                e.key === 'Tab' &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey &&
                !e.nativeEvent.isComposing &&
                dockHooks?.desk?.tab(e.shiftKey)
              )
                return void e.preventDefault()
              if (sendKey(e)) {
                e.preventDefault()
                fire()
              }
            }}
            maxLength={6000}
            disabled={!!off}
            placeholder={
              off
                ? answers
                  ? asking.split('\n')[0] // (the question stays in sight: the status line says why it can't be answered now)
                  : 'Can’t send right now'
                : toConductor?.on
                  ? toConductor.placeholder
                  : answers
                    ? asking.split('\n')[0]
                    : (placeholder ?? 'Tell the agent…')
            }
          />
        </div>
        <div className="dock-bar">
          <div className="work-slot" data-note={status ? '' : undefined}>
            {status}
          </div>
          {peek && dockHooks?.working && !toConductor?.on && (
            <span className="work-now">
              <Working {...dockHooks.working} />
            </span>
          )}
          {stop && (
            <span className="work-stop" data-control="stop">
              {stop}
            </span>
          )}
          <div className="work-controls" inert={!!off}>
            {model && <span data-control="model">{model}</span>}
            <span data-control="publish">{beside}</span>
          </div>
          <span data-control="hints" className="work-hints">
            <KeysHelp keys={hints.map((h) => h.keys)} />
          </span>
          <span className="work-sendslot">
            <SendButton
              act={send}
              ready={ready}
              onClick={fire}
              label={
                extra ? `Send · ${extra} picked${text.trim() ? ' + your words' : ''}` : answering ? 'Answer' : 'Send'
              }
            />
          </span>
        </div>
      </div>
    )
  }
  return (
    <div className="space-y-2">
      {alone && deskQ.data && (
        <WaitingLine
          routed={deskQ.data.routed ?? []}
          here={thread}
          busy={writes.busy}
          onNow={(r) => void writes.say(r, { now: true })}
          onDrop={(r) =>
            void writes.say(r, { cancel: true }).then((x) => {
              if (x?.verdict === 'cancelled') back(r.text)
            })
          }
        />
      )}
      {attach?.chips}
      {alone && <div className="to-row to-tall">{toLine}</div>}
      {asking !== undefined ? (
        <div className="work-slot">
          {answering ? (
            <div className="work-q">
              <p>{asking}</p>
            </div>
          ) : (
            route && !route.force && <LanePicker pin={pin} onPin={setPin} lanes />
          )}
        </div>
      ) : (
        route && !route.force && !answering && <LanePicker pin={pin} onPin={setPin} lanes />
      )}
      <div className="relative" style={mention.open ? mention.anchor : slash.anchor}>
        {slash.menu}
        {mention.menu}
        <textarea
          ref={box}
          data-composer
          value={text}
          onChange={(e) => setText(e.target.value)}
          readOnly={alone && send.pending}
          rows={1}
          onKeyDown={(e) => {
            if (mention.onKeyDown(e) || slash.onKeyDown(e)) return
            if (sendKey(e)) {
              e.preventDefault()
              fire()
            }
          }}
          maxLength={6000}
          placeholder={placeholder ?? 'Tell the agent what to do next…'}
          className="max-h-[240px] min-h-10 w-full resize-none rounded-ctl bg-surface-1 px-3 py-2 text-body [field-sizing:content] @[1100px]/thread:min-h-[4.75rem] outline-none ring-1 ring-line transition-all duration-300 placeholder:text-fg-3 hover:ring-line-strong focus:ring-2 focus:ring-accent/50"
        />
      </div>
      {/* why a send failed: under the box that has your words; else why they go where they go */}
      {alone ? (
        <p className="to-why" data-failed={send.error ? '' : undefined} role={send.error ? 'alert' : undefined}>
          {send.error ? notSent(send.error) : send.pending ? 'Sending' : addr?.why}
        </p>
      ) : (
        <Why>{send.error ?? routing.error ?? moving.error}</Why>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {/* the box's keys, under it (in the placeholder they were gone at the first letter, and a bare ↵ said nothing) */}
        {inLine && (placing || routed) ? (
          <div className="work-sent min-w-0 flex-1 overflow-hidden">{after}</div>
        ) : inLine && sentTo && !send.pending ? (
          <div className="work-sent min-w-0 flex-1 overflow-hidden">
            <SentTo
              to={sentTo}
              unsettled={route?.unsettled}
              busy={moving.pending}
              onMove={route ? (l) => void moving.run(l, sentTo.text) : undefined}
            />
          </div>
        ) : (
          <span className="min-w-0 flex-1 truncate text-micro text-fg-3 max-sm:invisible">
            {answering !== undefined ? 'c to write here · ' : ''}
            {commands ? '/ for actions · @ to link a ticket or PR · ' : ''}↵ to send
          </span>
        )}
        {beside}
        <Btn
          variant={blocked && !send.pending ? 'quiet' : 'primary'}
          icon={Send}
          className={asking !== undefined ? 'work-send' : undefined}
          act={send}
          why="none"
          disabled={blocked && !send.pending}
          onClick={fire}
        >
          {extra ? `Send · ${extra} picked${text.trim() ? ' + your words' : ''}` : answering ? 'Answer' : 'Send'}
        </Btn>
        {!inLine && after}
        {!inLine && sentTo && !send.pending && (
          <SentTo
            to={sentTo}
            unsettled={route?.unsettled}
            busy={moving.pending}
            onMove={route ? (l) => void moving.run(l, sentTo.text) : undefined}
          />
        )}
      </div>
    </div>
  )
}

/**
 * Where a handed ticket's words go, shown a moment before they do: its PR's agent, or a new PR stacked on it, with why
 * (a rule, or the small model). The button that sends now drains as the moment passes; the other way is one click.
 */
function RouteBar({
  d,
  open,
  onGo,
  onKeep,
}: {
  d: Routed
  open: boolean
  onGo: (to: RouteTo) => void
  onKeep: () => void
}) {
  const other: RouteTo = d.to === 'pr' ? 'stack' : 'pr'
  // the moment left, as a number too: the draining bar is motion, which some people have turned off
  const [left, setLeft] = useState(5)
  useEffect(() => {
    const t = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000)
    return () => clearInterval(t)
  }, [])
  const say = (to: RouteTo) => (to === 'pr' ? `#${d.pr}’s agent` : open ? `a new PR stacked on #${d.pr}` : 'a new PR')
  const sendNow = (
    <button
      type="button"
      onClick={() => onGo(d.to)}
      className={`${armedCls} rounded-chip px-1.5 py-0.5 font-medium text-fg-1 ring-1 ring-line`}
    >
      Send now<span className="ml-1 tabular-nums text-fg-3">{left}s</span>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 origin-right animate-[arm_5s_linear_forwards] bg-current opacity-[0.12]"
      />
    </button>
  )
  return (
    <div role="status" className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-micro text-fg-3">
      <span className="inline-flex items-center gap-1 rounded-chip bg-run/12 px-1.5 py-0.5 font-semibold text-run-text">
        {d.to === 'pr' ? <GitPullRequest className="size-3" /> : <Layers className="size-3" />}
        {d.to === 'pr' ? `Goes to #${d.pr}’s agent` : open ? `Starts a new PR stacked on #${d.pr}` : 'Starts a new PR'}
      </span>
      <span className="min-w-0 truncate">
        {d.why}
        {d.by === 'model' ? ' · read by a small model' : ''}
      </span>
      <span className="flex-1" />
      {sendNow}
      {!(other === 'pr' && d.fixed) && (
        <button
          type="button"
          onClick={() => onGo(other)}
          className="rounded-chip px-1.5 py-0.5 font-medium text-fg-2 ring-1 ring-line transition-colors hover:text-fg-1"
        >
          To {say(other)} instead
        </button>
      )}
      <button
        type="button"
        onClick={onKeep}
        className="rounded-chip px-1.5 py-0.5 font-medium text-fg-3 transition-colors hover:text-fg-1"
      >
        Keep editing
      </button>
    </div>
  )
}

/** Each lane's name and colour: the chip over the box, the box's edge, and the turns in the conversation. */
export const LANE: Record<
  Lane,
  { label: string; hint: string; cls: string; bar: string; ring: string; fill: string; text: string }
> = {
  ship: {
    label: 'Ship',
    hint: 'An instruction: the coding agent acts on it',
    cls: 'bg-accent-soft text-accent-text',
    bar: 'border-accent',
    ring: 'ring-accent/40 focus:ring-accent/60',
    fill: 'bg-accent text-on-accent',
    text: 'text-accent-text',
  },
  intent: {
    label: 'Intent',
    hint: 'What it is meant to do: a read-only discussion toward a decision record',
    cls: 'bg-wait/14 text-wait-text',
    bar: 'border-wait',
    ring: 'ring-wait/40 focus:ring-wait/60',
    fill: 'bg-wait text-white',
    text: 'text-wait-text',
  },
  understanding: {
    label: 'Understanding',
    hint: 'What it does: a read-only discussion, nothing changes',
    cls: 'bg-run/12 text-run-text',
    bar: 'border-run',
    ring: 'ring-run/40 focus:ring-run/60',
    fill: 'bg-run text-white',
    text: 'text-run-text',
  },
}
const LANES = Object.keys(LANE) as Lane[]
const WHERE: Record<Lane, string> = { ship: 'the agent', intent: 'Intent', understanding: 'Understanding' }

/** Where your last words went, once sent: the lane in its colour, how the agent gets them, and the other two lanes a
 *  click away if that was wrong (only where words are routed). */
function SentTo({
  to,
  unsettled,
  busy,
  onMove,
}: {
  to: { lane: Lane; text: string; how?: string }
  unsettled?: string
  busy?: boolean
  onMove?: (l: Lane) => void
}) {
  return (
    <div role="status" className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-micro text-fg-3">
      <span className={`rounded-chip px-1.5 py-0.5 font-semibold ${LANE[to.lane].cls}`}>Sent to {WHERE[to.lane]}</span>
      {to.how && <span>{to.how}</span>}
      {to.lane === 'ship' && unsettled && (
        <span className="text-wait-text" title="An instruction before the intent is agreed can build the wrong thing">
          {unsettled}
        </span>
      )}
      {onMove && (
        <>
          <span>Not right?</span>
          {LANES.filter((l) => l !== to.lane).map((l) => (
            <Btn
              key={l}
              variant="bare"
              busy={busy}
              why="none"
              onClick={() => onMove(l)}
              className="rounded-chip px-1.5 py-0.5 font-medium text-fg-2 ring-1 ring-line transition-colors hover:text-fg-1"
            >
              Send to {WHERE[l]}
            </Btn>
          ))}
        </>
      )}
    </div>
  )
}

/**
 * Where your words go, before you send: Auto (a small model reads them with the agent's last reply, in the background:
 * the box is yours again at once) or a lane you pick, which sends them straight there. Kept until you change it.
 */
function LanePicker({
  pin,
  onPin,
  lanes,
  conductor,
  to,
}: {
  to?: string // where plain words go on a page that says it (Plans: "The planner", Design: "The designer"), in place of "Ask or go"
  pin: Lane | 'auto'
  onPin: (l: Lane | 'auto') => void
  lanes: boolean // the page has the agent's lanes (a PR or ticket); else the box is the shell's own: the assistant, or the conductor
  conductor?: NonNullable<DockHooks['conductor']>
}) {
  // one quiet control: four chips under every box were four choices to read before typing, and the first is right
  // almost every time
  const name = (l: Lane | 'auto') => (l === 'auto' ? 'Pick for me' : l === 'ship' ? 'The agent' : LANE[l].label)
  const here = conductor?.on ? 'Conductor' : lanes ? name(pin) : (to ?? 'Ask or go')
  const pick = (f: () => void) => () => {
    conductor?.set(false)
    f()
  }
  return (
    <Menu
      variant="ghost"
      size="sm"
      align="start"
      side="top"
      label="Send to"
      className="-ml-1.5 text-fg-3"
      items={[
        ...(lanes
          ? [
              {
                id: 'auto',
                label: 'Pick for me',
                icon: Split,
                hint: 'Found from what you write; it says where it went',
                onSelect: pick(() => onPin('auto')),
              },
              // (named as the answer names them: "Sent to the agent"; "Ship" was also the view's name and a card's)
              ...LANES.map((l) => ({
                id: l,
                label: name(l),
                hint: LANE[l].hint,
                onSelect: pick(() => onPin(l)),
              })),
            ]
          : [
              {
                id: 'ask',
                label: to ?? 'Ask or go',
                icon: Split,
                hint: to
                  ? `Your words go to ${to.toLowerCase()}`
                  : 'Your words ask the assistant or take you somewhere',
                onSelect: pick(() => undefined),
              },
            ]),
        ...(conductor
          ? [
              {
                id: 'conductor',
                label: 'Conductor',
                icon: Workflow,
                hint: 'A goal: it drafts a plan, you approve it, it runs the work',
                onSelect: () => conductor.set(true),
              },
            ]
          : []),
      ]}
    >
      <span className="lane-prefix">Send to:</span> <span className="font-medium text-fg-2">{here}</span>
      <ChevronDown className="size-3" />
    </Menu>
  )
}
