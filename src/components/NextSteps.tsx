import {
  ArrowRightLeft,
  ChevronDown,
  CircleHelp,
  GitPullRequest,
  Layers,
  Reply,
  Send,
  Split,
  Workflow,
  CloudOff,
} from 'lucide-react'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Direction } from '../../server/moves.ts'
import type { Routed, RouteTo } from '../../server/handover.ts'
import { laneOf, type Lane } from '../../server/lanes.ts'
import { api, sendKey, useNow } from '../lib.ts'
import { clockOf } from '../next/dock/watch.ts'
import { useDraft } from '../draft.ts'
import { armedCls } from '../arm.tsx'
import { useAct } from '../act.ts'
import { Btn, Why } from '../design/Btn.tsx'
import { laned, sayNow, settle } from '../mine.ts'
import { useMention, useSlash, type Command } from '../ui/Slash.tsx'
import { refresh } from '../query.ts'
import { Menu } from '../design/Menu.tsx'
import { Tip } from '../design/Tip.tsx'
import { fitHints, hintsOf } from '../next/work/composerHints.ts'
import { Button } from '../design/Button.tsx'
import { focusDock } from '../next/dock/dom.ts'
import { DockHooksContext, type DockHooks, type Submit } from '../next/dock/hooks.ts'
import { navItems } from '../next/dock/nav.ts'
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
type Reply =
  | { model?: { used: boolean }; sent?: string; handedOver?: number[]; askAuthor?: number[]; passedTo?: string[] }
  | undefined
const HOW: Record<string, string> = {
  now: 'the agent reads it between steps',
  after: 'the agent takes it up as this turn ends',
  queued: 'it waits in the queue: the agent reads it the moment it starts',
}

/** What a page puts just left of Send (the new design's work page: the publishing switch, src/next/work/WorkLayout.tsx). */
export const BesideSend = createContext<ReactNode>(null)
/** What stands where Send is while the box is empty (the next design: Stop, while the agent runs; your words bring Send back). */
export const InsteadOfSend = createContext<ReactNode>(null)
/** What stands beside the question the box answers (the next design: the icon that says something else instead). */
export const BesideAsk = createContext<ReactNode>(null)
/** The mode chip at the left of the box's header row (the chat frame: src/next/work/ChatFrame.tsx). */
/** What the agent of this page is doing, quietly, in the status slot: "Working · reading the diff · 0:42". One line, never wraps. */
function Working({ words, since }: { words: string; since?: string }) {
  const now = useNow(1000)
  return (
    <span className="work-working" role="status">
      <i className="dock-watch-dot" aria-hidden />
      {/* (the words are a node of their own, new for each: a changed word is a new thing, not an old one that grew; the clock keeps the right end) */}
      <span className="work-working-w">
        Working · <span key={words}>{words}</span>
      </span>
      {since && <time className="work-working-t">{clockOf(now - Date.parse(since))}</time>}
    </span>
  )
}
export const ModeChip = createContext<ReactNode>(null)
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
}: {
  thread: string // the PR or ticket ("pr:<id>", "ticket:<id>"): whose draft the box keeps, and whose conversation shows your words at once
  /** words to the agent by a send of the page's own, not a POST to `replyUrl` (Plans: the planner's `say`, and a new plan made from the words) */
  shipTo?: (words: string) => Promise<unknown>
  /** where the words go when there is no choice to make: said in the header row's slot, in place of the Send-to picker (Plans: "The planner") */
  sendsTo?: string
  more?: () => Record<string, unknown> | undefined // more for the reply's body (the new design's Board: what is drawn); none: as before
  replyUrl: string
  placeholder?: string
  asking?: string // (the next design) the question the agent waits on: the box keeps a slot of one height for it, which holds the question in full while answering and the Send-to picker otherwise, so the box does not change size between the two
  answering?: boolean // the box is the answer to what the agent asked (the next design): it goes to the agent, with no choice of where, and Send reads Answer
  // the ticket handed over to its PR (handover.ts): what you send to the agent is routed first, to that PR's agent or
  // to a new PR stacked on it; the decision shows a moment before it goes, with the other way one click away
  handover?: { routeUrl: string; main: number; open: boolean }
  attach?: import('../thread/Vitals.tsx').Attach // the discussions' suggestions you picked: over the box, sent with your words
  // one box for everything (the new design): you just send; then a small model reads your words with the agent's last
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
  commands?: Command[] // what `/` in the box lists and runs (the new design); none: `/` is just text
  stepper?: boolean // the dock's box: two rows to start with
  offered?: Direction[] // what the agent offers now (the Next card's read): the context your words are routed with
  nextUrl?: string // the thread's /next: read again when a send took steps away (a handover)
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  const beside = useContext(BesideSend)
  const mode = useContext(ModeChip)
  const model = useContext(ModelSlot)
  const modelBody = useContext(ModelBody)
  const hooks = useContext(DockHooksContext)
  const toConductor = hooks?.conductor // (Send to: Conductor: the box holds a goal, in a draft of its own)
  const [text, setText] = useDraft(toConductor?.on ? toConductor.draft : thread)
  const [focused, setFocused] = useState(false) // the next design's box: the agent's long question shows in full while you are in it
  const typed = useRef(text)
  typed.current = text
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
              run: () => (i.fill ? setText(i.fill) : hooks.go(i.action)),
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
  const slash = useSlash(hooks ? [...(commands ?? []), ...moves] : commands, text, () => setText(''))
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
  // (the next design's box is two lines that grow upward over the board, to 40% of the window: nothing under it moves)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    const next = beside != null
    // (empty: one row, whatever the placeholder does when the box is narrow)
    const h = next && !text ? 36 : Math.min(el.scrollHeight + 2, next ? Math.round(innerHeight * 0.4) : 240)
    el.style.height = `${next ? Math.max(36, h) : h}px`
    if (next) {
      if (h > 48) el.dataset.grown = ''
      else delete el.dataset.grown
    }
  }, [text])
  const asked = offered?.length
    ? offered
        .map(
          (x) =>
            `${x.title}: ${x.steps.map((m) => m.text + (m.options?.length ? ` (${m.options.map((o) => o.label).join(' / ')})` : '')).join('; ')}`,
        )
        .join('\n')
    : undefined
  const extra = attach?.count ?? 0
  // where your words go: the filter's discussion; else read with the agent's last reply (a small model), else the rules
  const where = async (words: string): Promise<Lane> => {
    const context = [route?.context?.(), asked && `It asked:\n${asked}`].filter(Boolean).join('\n\n') || undefined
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
   * One send, from the click (Enter, the button) to the server's answer: no second one meanwhile. Your words show in
   * the conversation at once and the box empties; they come back if it fails, with why under the box.
   */
  const running = useRef(0) // which of the pooled acts the run now starting belongs to
  const runSend = async (words: string): Promise<void> => {
    const idx = running.current // (this run's act: read before anything awaits)
    // suggestions picked over the box: their steers and your words go to the agent as one message
    const said = extra ? (attach!.merge?.(words) ?? [attach!.words(), words].filter(Boolean).join('\n\n')) : words
    const fixed: Lane | undefined = extra
      ? 'ship'
      : !route
        ? 'ship'
        : (route.force ?? (answering ? 'ship' : pin !== 'auto' ? pin : undefined))
    const id = said ? sayNow(thread, said, { lane: fixed && fixed !== 'ship' ? fixed : undefined }) : undefined
    setText('')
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
      const r = (said ? await deliver(lane, said) : undefined) as Reply
      went = true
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
      if (said) setSentTo({ lane, text: said, how: lane === 'ship' ? HOW[r?.sent ?? ''] : undefined })
    } catch (e) {
      if (id) settle(thread, id, went) // (went, and what came after it failed: your turn stays, and the reason shows)
      if (!went) back(words)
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
  const start = (words: string) => {
    let i = lent.current.indexOf(thread)
    if (i < 0) i = acts.findIndex((a, n) => !a.pending && !(lent.current[n] && a.error))
    if (i < 0) i = acts.findIndex((a) => !a.pending)
    if (i < 0 || acts[i].pending) return // (three sends are under way: the fourth waits for you to press again)
    lent.current[i] = thread
    running.current = i
    void acts[i].run(words)
  }
  // sent to the wrong place: the same words, to another lane
  const moving = useAct((l: Lane, t: string) => deliver(l, t).then(() => setSentTo({ lane: l, text: t })))
  const dockHooks = useContext(DockHooksContext)
  const snap = useDockSnapshot()
  const off = useContext(OffNow)
  const blocked = send.pending || !!routed || !!off || (!text.trim() && !extra)
  const instead = useContext(InsteadOfSend)
  // the next design's work page: where a message went is said in the keys' line (the box keeps its height after a send)
  const inLine = beside != null // (the next design's page puts the publishing switch beside Send: its mark here)
  const after = (
    <>
      {placing && !routed && (
        <span className="flex min-w-0 items-center gap-1.5 text-micro text-fg-3 animate-[detail-in_200ms_var(--ease-snappy)]">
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
  // words that are exactly an action's name ("smart publish") run that action: sent as a message, the agent answered
  // that publishing is not its to do, and nothing was published
  const named = (t: string) => {
    const w = t.trim().replace(/^\//, '').toLowerCase()
    const id =
      (
        {
          publish: 'smart publish',
          push: 'smart publish',
          'push and reply': 'smart publish',
          'push and post': 'smart publish',
          'smart rebase': 'rebase',
        } as Record<string, string>
      )[w] ?? w
    return w && !extra
      ? commands?.find((c) => c.label.toLowerCase() === w || c.id.toLowerCase().replace(/-/g, ' ') === id)
      : undefined
  }
  const fire = () => {
    if (blocked) return
    const c = named(text)
    if (c) {
      setText('')
      toast(`Running: ${c.label}`)
      void c.run()
      return
    }
    if (!dockHooks) return void start(text.trim())
    const sent = text.trim()
    // (picked suggestions or answers go with plain words; a "?" or a "/" is still the dock's: the assistant, a place)
    const r: Submit =
      extra && !/^[/?]/.test(sent) ? { kind: 'send' } : dockHooks.submit(sent, { answering: !!answering })
    if (r.kind === 'consume') {
      if (r.clear) setText('')
      r.run()
      focusDock('sent')
      return
    }
    if (dockHooks.local) return void dock.say(dockHooks.local, undefined, 'hint') // (no page has the box: nothing to send to)
    start(sent) // (bound to the page it was typed on, even when the move below takes you elsewhere)
    if (r.kind === 'both') r.run()
    else r.offer?.()
  }

  if (inLine) {
    // the keys, said short beside the box (at most two that fit), the rest in the tip behind a "?" (never cut mid-word)
    const hints = hintsOf({ answering: answering !== undefined, commands: !!commands })
    const fit = fitHints(hints, 0) // (every key waits in the "?" tip: the header row keeps one shape)
    // (with the Conductor as the target the agent's "Sent to" and "Working" are not about these words: the slot keeps the Send to menu)
    const note =
      placing && !routed ? (
        <span className="work-note">
          <Split className="size-3 shrink-0 animate-pulse text-accent" />
          <span className="truncate">
            Finding where “{placing.slice(0, 40)}
            {placing.length > 40 ? '…' : ''}” fits best…
          </span>
        </span>
      ) : routed ? (
        <RouteBar compact d={routed.d} open={!!handover?.open} onGo={go} onKeep={keep} />
      ) : snap.note ? (
        <span className="work-note" data-moved={snap.note.tone === 'move' ? '' : undefined}>
          <ArrowRightLeft aria-hidden className="size-3 shrink-0 text-fg-3" />
          <span className="truncate">{snap.note.text}</span>
          {snap.note.back && (
            <Button variant="ghost" size="sm" tip="Go back (Esc)" onClick={() => dock.undo()}>
              Back
            </Button>
          )}
        </span>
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
      ) : toConductor?.on ? null : sentTo && !send.pending ? (
        <span className="work-sentrow">
          <SentTo
            compact
            to={sentTo}
            unsettled={route?.unsettled}
            busy={moving.pending}
            onMove={route ? (l) => void moving.run(l, sentTo.text) : undefined}
          />
          {dockHooks?.working && <Working {...dockHooks.working} />}
        </span>
      ) : dockHooks?.working ? (
        <span className="work-note">
          <Working {...dockHooks.working} />
        </span>
      ) : null
    const longAsk = !!answering && !!asking && (asking.length > 150 || asking.includes('\n'))
    const err = send.error ?? routing.error ?? moving.error
    return (
      <div className="work-row" style={{ display: 'contents' }}>
        {attach?.chips && <div className="work-chips">{attach.chips}</div>}
        {/* the suggestion list opens above the header row (anchored on it), never over the mode and where words go */}
        <div className="work-chead" style={mention.open ? mention.anchor : slash.anchor}>
          {mode}
          <div className="work-slot" data-note={note || off ? '' : undefined}>
            {off ? (
              <span className="work-off" role="status">
                <CloudOff aria-hidden className="size-3.5 shrink-0" />
                <Tip
                  focusable
                  text={`Nothing can be sent from here now: ${off.why}`}
                  side="top"
                  align="start"
                  className="work-off-w"
                >
                  <span>Off for now: {off.why}</span>
                </Tip>
                {off.fix}
              </span>
            ) : note ? (
              <div className="work-sent">{note}</div>
            ) : answering && asking !== undefined ? (
              <>
                <Reply aria-hidden className="size-3.5 shrink-0 text-wait-text" />
                <Tip focusable text={asking} side="top" align="start" className="work-q">
                  <p>{asking}</p>
                </Tip>
              </>
            ) : (
              (((route && !route.force) || toConductor) && (
                <LanePicker
                  pin={pin}
                  onPin={setPin}
                  lanes={!!route && !route.force}
                  conductor={toConductor}
                  to={sendsTo}
                />
              )) ||
              (sendsTo && (
                <span className="work-to">
                  <span className="lane-prefix">Send to:</span> <span className="font-medium text-fg-2">{sendsTo}</span>
                </span>
              ))
            )}
          </div>
          {longAsk && focused && !text && (
            <div className="work-qpop" role="note">
              {asking}
            </div>
          )}
          <div className="work-controls" inert={!!off}>
            <span data-control="ask">
              <BesideAskSlot />
            </span>
            <span data-control="publish">{beside}</span>
            {model && <span data-control="model">{model}</span>}
            <span data-control="hints" className="work-hints">
              <Tip
                focusable
                text={fit.more.map((h) => h.long).join(' · ')}
                side="top"
                align="end"
                className="work-keys"
              >
                <CircleHelp aria-label="Keys" className="size-3.5" />
              </Tip>
            </span>
          </div>
        </div>
        <div className="work-ta" data-note={note ? '' : undefined}>
          {slash.menu}
          {mention.menu}
          <textarea
            ref={box}
            data-composer
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={1}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (mention.onKeyDown(e) || slash.onKeyDown(e)) return
              if (sendKey(e)) {
                e.preventDefault()
                fire()
              }
            }}
            maxLength={6000}
            disabled={!!off}
            placeholder={
              off
                ? 'Nothing can run here right now'
                : toConductor?.on
                  ? toConductor.placeholder
                  : (placeholder ?? 'Tell the agent…')
            }
          />
        </div>
        <span className="work-sendslot">
          {instead && !text.trim() && !extra && !send.pending ? (
            instead
          ) : (
            <Btn
              variant={blocked && !send.pending ? 'ghost' : 'primary'}
              icon={Send}
              className="work-send"
              act={send}
              why="none"
              disabled={blocked && !send.pending}
              onClick={fire}
              label={
                extra ? `Send · ${extra} picked${text.trim() ? ' + your words' : ''}` : answering ? 'Answer' : 'Send'
              }
              tipSide="top"
            />
          )}
        </span>
        {err && (
          <div className="work-why">
            <Why>{err}</Why>
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="space-y-2">
      {attach?.chips}
      {asking !== undefined ? (
        <div className="work-slot">
          {answering ? (
            <Tip focusable text={asking} side="top" align="start" className="work-q">
              <p>{asking}</p>
            </Tip>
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
      {/* why a send failed: under the box that has your words again */}
      <Why>{send.error ?? routing.error ?? moving.error}</Why>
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
        {instead && !text.trim() && !extra && !send.pending ? (
          instead
        ) : (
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
        )}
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

function BesideAskSlot() {
  return <>{useContext(BesideAsk)}</>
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
  compact,
}: {
  d: Routed
  open: boolean
  onGo: (to: RouteTo) => void
  onKeep: () => void
  compact?: boolean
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
      className={`${armedCls} ${compact ? 'shrink-0 ' : ''}rounded-chip px-1.5 py-0.5 font-medium text-fg-1 ring-1 ring-line`}
    >
      Send now<span className="ml-1 tabular-nums text-fg-3">{left}s</span>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 origin-right animate-[arm_5s_linear_forwards] bg-current opacity-[0.12]"
      />
    </button>
  )
  // (in the next design's row: where it goes in one line, Send now, and the rest one menu away; the row never changes its widths)
  if (compact) {
    return (
      <div role="status" className="flex min-w-0 items-center gap-1.5 text-micro text-fg-3">
        <Tip
          text={`${d.to === 'pr' ? `Goes to #${d.pr}’s agent` : open ? `Starts a new PR stacked on #${d.pr}` : 'Starts a new PR'}: ${d.why}`}
          focusable
        >
          <span className="inline-flex min-w-0 items-center gap-1 rounded-chip bg-run/12 px-1.5 py-0.5 font-semibold text-run-text">
            {d.to === 'pr' ? <GitPullRequest className="size-3 shrink-0" /> : <Layers className="size-3 shrink-0" />}
            <span className="truncate">{d.to === 'pr' ? `#${d.pr}’s agent` : 'New PR'}</span>
          </span>
        </Tip>
        {sendNow}
        <Menu
          variant="ghost"
          size="sm"
          side="top"
          align="end"
          label="Other ways"
          items={[
            ...(!(other === 'pr' && d.fixed)
              ? [{ id: 'other', label: `To ${say(other)} instead`, onSelect: () => onGo(other) }]
              : []),
            { id: 'keep', label: 'Keep editing', onSelect: onKeep },
          ]}
        >
          <ChevronDown className="size-3" />
        </Menu>
      </div>
    )
  }
  return (
    <div
      role="status"
      className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-micro text-fg-3 animate-[detail-in_200ms_var(--ease-snappy)]"
    >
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
  compact,
}: {
  to: { lane: Lane; text: string; how?: string }
  unsettled?: string
  busy?: boolean
  onMove?: (l: Lane) => void
  compact?: boolean
}) {
  // (in the next design's row: the lane's chip, and the other two lanes one menu away; how the agent gets it is the chip's tip)
  if (compact) {
    return (
      <div role="status" className="flex min-w-0 items-center gap-1 text-micro text-fg-3">
        <Tip
          text={[to.how, to.lane === 'ship' && unsettled].filter(Boolean).join(' · ') || `Sent to ${WHERE[to.lane]}`}
          focusable
        >
          <span
            className={`sent-chip min-w-0 shrink-0 whitespace-nowrap rounded-chip px-1.5 py-0.5 text-center font-semibold ${LANE[to.lane].cls}`}
          >
            <span className="sent-pre">Sent to </span>
            {WHERE[to.lane]}
          </span>
        </Tip>
        {onMove && (
          <Menu
            variant="ghost"
            size="sm"
            side="top"
            align="start"
            label="Not right? Send it elsewhere"
            busy={busy}
            className="shrink-0"
            items={LANES.filter((l) => l !== to.lane).map((l) => ({
              id: l,
              label: `Send to ${WHERE[l]}`,
              hint: LANE[l].hint,
              onSelect: () => onMove(l),
            }))}
          >
            <ChevronDown className="size-3" />
          </Menu>
        )}
      </div>
    )
  }
  return (
    <div
      role="status"
      className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-micro text-fg-3 animate-[detail-in_200ms_var(--ease-snappy)]"
    >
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
