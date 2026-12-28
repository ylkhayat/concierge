// The chat dock: the app's ONE chat box, mounted once in the shell in a row under the whole stage (the lists, the open item,
// Agents, Standup…), so nothing of a page is ever under it. The box itself stands on the pane it serves (place.ts): centred on
// the page's main pane with that pane's gutter, the same edges as the board lane above it and the page's reading column. It
// never remounts on a page, tab, mode or target change: the textarea is the same DOM node throughout, so focus and typing
// survive everything. Pages REGISTER what it is for them (register.ts: the target, the mode, the words and controls, the
// composer element) and the store (store.ts) keeps what is per target. Where no page has it (a list with nothing open, Agents,
// Standup, Skills…) it is the shell's own: it takes you places ("/board", "/pr 104", "open the board") and asks the assistant
// (assistant.ts): plain words there are a question, after the slash commands and the router's tier 0 have had their say, unless
// the page declared words of its own (verbs.ts: on Skills they are a change across skills; `/change` drafts one anywhere). Who
// gets plain words is ONE decision on every page, with an item open or not, answering or not (wheel.ts): a question or a
// guide is the guide's (a journey with a seat of its own: guides.ts), an instruction for the open item is its agent's, an
// answer is the answer, and other work goes to the server's front desk, which finds or starts its agent while the page
// stays where it is. The guide's answer is the card above the box (AssistantCard.tsx). A plan is an agent target too (its words go to the planner), and so is what is open in
// Design (its words go to the designer). Its look is dock.css.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLists } from '../../live.ts'
import { useHeldRows } from '../inbox/heldStore.ts'
import { useInbox } from '../inbox/useInbox.ts'
import type { Item as InboxItem } from '../inbox/waiting.ts'
import { SETTINGS } from '../../copy.ts'
import { SETTINGS_INDEX } from '../../settingsIndex.ts'
import { NextSteps } from '../../components/NextSteps.tsx'
import { ConductorCard } from '../conductor/ConductorCard.tsx'
import { DRAFT_KEY, PLACEHOLDER } from '../conductor/target.ts'
import { useConductorTarget } from '../conductor/useTarget.ts'
import { MODES } from '../work/chatModes.ts'
import { ChatFrame } from '../work/ChatFrame.tsx'
import { useModelChoice } from '../work/useModelChoice.ts'
import { AssistantCard } from './AssistantCard.tsx'
import { cursor } from '../cursor/cursor.ts'
import { collect, doorOf, ready } from '../cursor/places.ts'
import { askOf, codebaseGuide, goAction } from './assistant.ts'
import { assistant, guides, useCard } from './assistantStore.ts'
import type { Guide } from './guides.ts'
import { hueOf } from '../cursor/hue.ts'
import type { ShellNav } from './context.ts'
import { isPlanKey } from '../../plans/dock.ts'
import { isDesignKey } from '../design/dock.ts'
import { AgentPulse, AgentSwitch } from '../presence/AgentSwitch.tsx'
import { useListWidth } from './listWidth.ts'
import { setDraft } from '../../draft.ts'
import { param, setParam } from '../../lib.ts'
import { AgentWatch } from './AgentWatch.tsx'
import { DESK, escOf, isGuide, pageOf, step, stepAsks, type Focus, type Seated } from './desk.ts'
import { WaitingLine } from './ToLine.tsx'
import { pageSaid, placeSaid, said as SAYS, waitingOf, type Peek } from './to.ts'
import { DOOR, SAID, stepOf, wheelOf, type Door, type Open } from './wheel.ts'
import { hereOf, watchOf } from './watch.ts'
import './dock.css'
import { refresh, useApi, useLive } from '../../query.ts'
import type { Run } from '../agents/agentRows.ts'
import { composer, facts, focusDock } from './dom.ts'
import { stack, useStackShown } from './stack.ts'
import { changeOf, escAction, keyAction, liftOf, pageKeys } from './focus.ts'
import { DockHooksContext, type DockHooks, type Submit } from './hooks.ts'
import { DeskNote, GuessNote, HeldNote, placeItems } from './parts.tsx'
import { announce, useDesk } from './useDesk.ts'
import { movedTo, parseNav, routeCtxOf, toAction, type NavAction, type NavCtx } from './nav.ts'
import { decide, newRouteId, once } from './route.ts'
import { dock, useDockSnapshot } from './store.ts'
import { subjectOf } from './subject.ts'
import { dockVerbs, verbsHere, type Suggest } from './verbs.ts'
import { commandAsk, submitOf } from '../../components/skillHealth/chat.ts'
import { useSendChange } from '../../components/skillHealth/Change.tsx'

/** What the shell gives the dock: where it is and how to go (NextApp.tsx owns the places). */
export type Shell = Omit<ShellNav, 'prs' | 'tickets' | 'settings'> & {
  basic: boolean
  toast: (m: string, tone?: 'ok' | 'error') => void
}

// how many runs the agents popover lists (the rest are a count), and the box's height at rest (dock.css --dock-box)
const WATCH_ROWS = 8
const BOX_REST = 130
const GUESS_MS = 8000 // how long "Asked the guide · Change" stays (the chip's own time: store.ts CHIP_MS)
// `/change`, on any page (Advanced: Skills is): a row of the slash list like Conductor's
const CHANGE: Suggest = {
  id: 'change',
  label: 'Change across skills',
  hint: 'one instruction, drafted across your skills',
  fill: '/change ',
  group: 'Ask',
}
const SETTING_PAGES = Object.keys(SETTINGS).map((id) => ({ id, label: String(SETTINGS[id as keyof typeof SETTINGS]) }))
const find = (q: string) => {
  const w = q.toLowerCase()
  return SETTINGS_INDEX.filter((f) => `${f.say} ${f.has}`.toLowerCase().includes(w)).map((f) => ({
    page: f.page as string,
    say: f.say,
  }))
}
// the dev check of a hand-over: how often the box showed the shell's own face, and how many pages held it at once
const watch = (shown: string, owner?: string, subject?: string) => {
  const w = ((window as unknown as { __dock?: Record<string, unknown> }).__dock ??= {
    renders: 0,
    fallback: 0,
    owner: '',
  })
  w.renders = (w.renders as number) + 1
  if (!owner) w.fallback = (w.fallback as number) + 1
  w.owner = owner ?? ''
  w.max = dock.stats.maxRegistrants
  w.registrants = dock.registrants()
  w.shown = shown
  w.subject = subject
}

/** The page as the dock's router reads it (route.ts). */
const dockRoute = (nav: NavCtx, ctx?: { key: string }) =>
  routeCtxOf(
    nav,
    ctx
      ? isDesignKey(ctx.key)
        ? 'design'
        : ctx.key.includes('#')
          ? 'pr'
          : isPlanKey(ctx.key)
            ? 'plan'
            : 'ticket'
      : nav.shell.dest,
  )

export function ChatDock({ shell }: { shell: Shell }) {
  const { ctx, note } = useDockSnapshot()
  const lists = useLists((all, exec) => ({
    prs: (all ?? []).map((p) => ({ id: p.id, title: p.title })),
    tickets: (exec?.tickets ?? []).map((t) => ({ id: t.id, title: t.title })),
  }))
  const nav: NavCtx = {
    page: ctx?.nav,
    shell: { ...shell, ...lists, settings: SETTING_PAGES },
    find,
  }
  const card = useCard()
  // the card's place in the stack above the box (stack.ts): stamped when this question's card first shows on this page
  const cardOn = card?.key === (ctx ? ctx.key : `app:${shell.dest}`)
  const cardSince = useRef<{ q: string; at: number }>(undefined)
  useEffect(() => {
    if (cardOn && card) {
      if (cardSince.current?.q !== card.q) cardSince.current = { q: card.q, at: Date.now() }
      stack.want('card', cardSince.current.at)
    } else {
      cardSince.current = undefined
      stack.want('card', undefined)
    }
  }, [cardOn, card?.q]) // eslint-disable-line react-hooks/exhaustive-deps
  const stacked = useStackShown()
  // the cursor is out while it thinks: the card waits for the answer
  const waiting = useSyncExternalStore(cursor.subscribe, cursor.get, cursor.get).phase === 'thinking'
  // the agents at work, as the Agents page reads them (/running, shared with it): the watch is the ones you are not on, the status
  // line is the one you are on
  const runsQ = useApi<{ runs: Run[] }>('/running')
  useLive(['/running'], () => runsQ.refetch(), 10_000)
  const hereKey = ctx?.key
  const watched = watchOf(runsQ.data?.runs, hereKey, { max: WATCH_ROWS })
  const here = hereOf(runsQ.data?.runs, hereKey)
  // the front desk (desk.ts), on a server that has one: the journeys and their seats, the focus (the item the box is bound
  // to), the messages routed and held. An older server: `desk.on` is false and everything below is as it was
  // (what new work became: its ticket's page)
  const desk = useDesk(hereKey, (t) =>
    t.kind === 'ticket' ? shell.goTicket(t.id) : t.kind === 'pr' && shell.goPr(t.id),
  )
  // the Board's lane height (whether its page is the one on screen is the stylesheet's to say: dock.css)
  const stripH = useSyncExternalStore(stack.subscribe, stack.getHeight, stack.getHeight)
  const model = useModelChoice(ctx?.key ?? `app:${shell.dest}`) // (the same pick the box's switcher shows: Advanced only, else Auto)
  const cond = useConductorTarget(ctx?.key ?? `app:${shell.dest}`) // (Send to: Conductor, per page: src/next/conductor)
  // "Start here" as the Inbox shows it (the list on screen, else the live one): the server answers "what is most important" from it
  const heldInbox = useHeldRows<InboxItem & { gone?: boolean }>('inbox')
  const liveInbox = useInbox()
  const startItem = (heldInbox?.filter((r) => !r.gone) ?? liveInbox)?.[0]
  // the page's own words, where no agent has the box (verbs.ts): its placeholder, its suggestions, what plain words do there
  const verbs = verbsHere(useSyncExternalStore(dockVerbs.subscribe, dockVerbs.get, dockVerbs.get), {
    dest: shell.dest,
    agent: !!ctx,
    key: ctx?.key,
  })
  // what the box talks to (subject.ts): what a click selected here, else the item open, else the page in general; General is
  // the page's selection dropped, or the open item closed back to its list
  const subject = subjectOf({ key: ctx?.key, named: ctx?.subject, verbs })
  const general = verbs?.clear ?? ctx?.clear ?? (ctx && shell.hasList ? shell.toList : undefined)
  const sendChange = useSendChange((m, tone) => dock.say(m, undefined, tone)) // (`/change`, from any page)
  // the item the box is bound to, as the rules read it (wheel.ts), and its journey's key for the front desk (`here`)
  const kind: Open['kind'] | undefined = !ctx
    ? undefined
    : isDesignKey(ctx.key) || isPlanKey(ctx.key)
      ? 'other'
      : ctx.key.startsWith('stack:')
        ? 'stack'
        : ctx.key.includes('#')
          ? 'pr'
          : 'ticket'
  const mineJ =
    desk.focus.at === 'agent' ? desk.ledger.find((j) => j.key === (desk.focus as { key: string }).key) : undefined
  const open: Open | undefined = ctx &&
    kind && { kind, ids: [ctx.key, ...(mineJ ? [mineJ.id, ...(mineJ.members ?? [])] : [])], work: mineJ?.intent }
  const hereJ =
    mineJ?.key ?? (kind === 'pr' || kind === 'ticket' ? `${kind}:${ctx!.key}` : kind === 'stack' ? ctx!.key : undefined)
  // (the draft words come back to when they are not sent: the open item's own, src/draft.ts)
  const backKey = ctx && (kind === 'pr' || kind === 'ticket') ? `${kind}:${ctx.key}` : `app:${shell.dest}`
  // where the page sent words on a guess (wheel.ts `sure: false`): said in the note line, with the other doors under Change
  const [guess, setGuess] = useState<{
    text: string
    to: Door
    or: Door[]
    why: string
    page: string
    guide?: string
  }>()
  useEffect(() => {
    if (!guess) return
    const t = setTimeout(() => setGuess(undefined), GUESS_MS)
    return () => clearTimeout(t)
  }, [guess])
  const live = useRef({
    nav,
    ctx,
    shell,
    model,
    cond,
    startItem,
    verbs,
    sendChange,
    desk,
    general,
    open,
    hereJ,
    backKey,
    subject,
  })
  live.current = {
    nav,
    ctx,
    shell,
    model,
    cond,
    startItem,
    verbs,
    sendChange,
    desk,
    general,
    open,
    hereJ,
    backKey,
    subject,
  }
  const guard = useRef(once()).current
  const why = useRef<string>(undefined)

  /** The one place a move is made: the page's own panes, or the shell's places. Says it, with the way back. */
  const perform = useRef((a: NavAction) => {
    const { nav, ctx, shell } = live.current
    const before = nav.page?.mode
    let back: (() => void) | undefined
    const here = shell.here()
    switch (a.kind) {
      case 'pane':
        nav.page?.go(a.id)
        back = before ? () => nav.page?.go(before) : undefined
        break
      case 'pr':
        shell.goPr(a.id)
        back = here
        break
      case 'ticket':
        shell.goTicket(a.id)
        back = here
        break
      case 'dest':
        shell.goDest(a.id, a.arg)
        back = here
        break
      case 'settings':
        shell.openSettings(a.page)
        back = here
        break
      case 'list':
        shell.toList()
        back = here
        break
    }
    dock.say(`Moved to ${movedTo(a, nav)}`, back)
    void ctx
  }).current

  /** Asks: a guide starts (guides.ts), a journey with a seat in the strip and a cursor in its own colour. The cursor comes out of
   *  the box at once and answers on the page itself: it goes to the places the answer names and says each part there
   *  (src/next/cursor). An answer with nothing to point at is the card's. A question on the page of the guide that is shown
   *  continues that guide. `leg`: the answer was behind a door the cursor opened (a tab, a group, another page): asked again
   *  there, twice at most. Only the guide that is shown moves the page: one that waits elsewhere keeps its answer for its seat. */
  const byCursor = useRef(false) // the page is changing because the cursor opened it
  const askNow = useRef(async (q: string, leg = 0, on?: Guide, kept?: string): Promise<Guide | undefined> => {
    const { ctx, shell, desk } = live.current
    const key = ctx?.key ?? `app:${shell.dest}`
    const was = on ?? guides.shown()
    let g: Guide
    if (was && guides.has(was) && was.page === key) {
      g = was
      g.q = q
      g.cur.think({ ask: q, stop: () => g.card.close() })
    } else
      g = guides.start(
        q,
        key,
        // (the colours already in the strip: the agents' own, by their items)
        desk.ledger.filter((j) => j.run && j.state !== 'idle').map((j) => hueOf(pageOf(j)?.id ?? j.id)),
      )
    // (what is still loading is not there to point at: the cursor waits for it, and may be stopped meanwhile)
    const mine = g.cur.get()
    await ready()
    if (g.cur.get() !== mine || !guides.has(g)) return g
    const { model, nav, startItem } = live.current
    const map = shell.dest === 'codebase' ? codebaseGuide.host : undefined
    const places = map ? undefined : collect()
    await g.card.ask(
      key,
      {
        text: q,
        page: {
          view: shell.dest,
          target: shell.dest === 'codebase' ? codebaseGuide.repo : (shell.openPr ?? shell.openTicket),
          mode: nav.page?.mode,
          ...(startItem && { start: startItem.key, startWhy: startItem.why }),
          ...(kept && { kept }),
          ...(places?.sent.length && { places: places.sent }),
        },
        ...(model.body && { model: model.body.model }),
      },
      // the answer's one place, for words typed here: through the dock's own move (validated against what this page offers),
      // and only while this guide has the page
      (go) => {
        const a = guides.shown() === g ? goAction(go, live.current.nav) : undefined
        if (a) perform(a)
        return !!a
      },
      (steps, more) => {
        const find = map?.find ?? places?.find
        // (stopped or asked again meanwhile, or none of it is on screen any more: the card says it)
        if (!find || g.cur.get() !== mine || !(map || steps.some((s) => find(s.at)))) return false
        g.cur.play({
          steps,
          find,
          reveal: map?.reveal,
          // (the Codebase map is walked by hand, Back and Next: nothing is timed, the map is big and every box is worth a look)
          ...(map && { manual: true }),
          lost: () => g.card.unwalk(),
          ...(places && {
            open: (s) => {
              const el = places.find(s.at),
                door = el && doorOf(el)
              if (!door) return
              byCursor.current = true
              door.click()
              void ready(400).then(() => (byCursor.current = false))
            },
          }),
          ...(more &&
            leg < 2 && {
              then: () => void ready(500).then(() => g.cur.get().phase === 'tour' && void askNow(q, leg + 1, g)),
            }),
        })
        return true
      },
    )
    if (g.cur.get() === mine) g.cur.rest()
    // (an answer on the Codebase map is kept: its list of what was asked is read again)
    if (map) refresh('/assistant/kept')
    return g
  }).current
  useEffect(() => {
    codebaseGuide.again = (q, kept) => void askNow(q, 0, undefined, kept)
    return () => void (codebaseGuide.again = undefined)
  }, [askNow])

  /** Who the words being typed are for, for the To line: `submit`'s own rules, with nothing done. */
  const peek = useRef((text: string, o: { answering: boolean }): Peek => {
    const { nav, ctx, verbs, desk, open, hereJ, cond } = live.current
    const t = text.trim()
    if (cond.on) return { said: SAYS.conductor }
    if (t && askOf(t) !== undefined) return { said: SAYS.guide }
    if (t.startsWith('/')) return { said: SAYS.command }
    const w = wheelOf({
      text,
      desk: desk.on,
      open,
      answering: o.answering,
      names: { prs: nav.shell.prs, tickets: nav.shell.tickets },
      about: nav.shell.dest === 'codebase' && !!codebaseGuide.repo,
    })
    if (t && !o.answering) {
      const d = decide(text, dockRoute(nav, ctx))
      const act = d.target ? toAction(d.target) : undefined
      if (d.action === 'navigate' && act) return { said: placeSaid(movedTo(act, nav)) }
      if (d.action === 'both' && act) {
        const s = stepOf({ wheel: w, action: 'both', target: d.target, desk: desk.on, open })
        if (s.words === 'desk') return { ask: hereJ ? { here: hereJ } : {} }
      }
    }
    if (t ? verbs?.words?.(text) : !ctx && verbs?.words && verbs.subject)
      return { said: pageSaid(live.current.subject.label) }
    // (nothing typed: the open item's agent, else whoever the words will be for)
    if (!t) return open ? page() : { ask: {} }
    if (w.to === 'guide') return { said: SAYS.guide }
    return w.to === 'desk' ? { ask: hereJ ? { here: hereJ } : {} } : page()
    function page(): Peek {
      return hereJ ? { ask: { open: true, here: hereJ } } : { said: pageSaid(live.current.subject.label) }
    }
  }).current
  const submit = useRef((text: string, o: { answering: boolean; to?: string }): Submit => {
    const { nav, ctx, shell, verbs, sendChange } = live.current
    // the person chose who gets them: nothing is read from the words (the open item's own agent: the page's own path)
    if (o.to) {
      const { desk, hereJ, backKey } = live.current,
        to = o.to
      if (to === hereJ) return { kind: 'send' }
      return { kind: 'desk', send: () => desk.send(text, backKey, { ...(hereJ && { here: hereJ }), to }) }
    }
    // `?` and `/ask`: the assistant, on any page (never the agent's)
    const explicit = askOf(text)
    if (explicit !== undefined)
      return explicit
        ? { kind: 'consume', clear: true, run: () => void askNow(explicit) }
        : {
            kind: 'consume',
            clear: false,
            run: () => dock.say('Ask after the ?, for example “? what needs me”', undefined, 'hint'),
          }
    // the page's own commands, then `/change <words>` anywhere (a change across skills, drafted, then opened on Skills)
    const own = verbs?.command?.(text)
    if (own) return own
    const change = commandAsk(text)
    if (change)
      return submitOf(shell.basic ? { error: 'A change across skills is in Advanced' } : change, {
        say: (m, tone) => dock.say(m, undefined, tone),
        send: sendChange,
        go: shell.dest === 'skills' ? undefined : () => shell.goDest('skills'),
      })
    const slash = parseNav(text, nav)
    if (slash)
      return 'error' in slash
        ? { kind: 'consume', clear: false, run: () => dock.say(slash.error, undefined, 'hint') }
        : { kind: 'consume', clear: true, run: () => perform(slash.action) }
    // Send to: Conductor (or `/conductor <goal>`, `/ship <ticket|pr>`): a goal, drafted as a plan for you to approve
    const goal = live.current.cond.submit(text, { prs: nav.shell.prs, tickets: nav.shell.tickets })
    if (goal) return goal
    // (a slash that is no command, or nothing typed: as it was, the page's own send says what it says)
    if (!text.trim() || text.trim().startsWith('/')) return { kind: 'send' }
    // who gets them (wheel.ts): one decision, whatever is open and whether an agent waits for an answer
    const { desk, open, hereJ, backKey } = live.current
    const w = wheelOf({
      text,
      desk: desk.on,
      open,
      answering: o.answering,
      names: { prs: nav.shell.prs, tickets: nav.shell.tickets },
      about: nav.shell.dest === 'codebase' && !!codebaseGuide.repo,
    })
    const toDesk = (): Submit => ({
      kind: 'desk',
      send: () => live.current.desk.send(text, backKey, hereJ ? { here: hereJ } : undefined),
    })
    const id = newRouteId()
    let chip: NavAction | undefined
    // while the box is the answer to the agent's question nothing is read as a place (a "/" is still a command)
    if (!o.answering) {
      const d = decide(text, dockRoute(nav, ctx))
      const act = d.target ? toAction(d.target) : undefined
      const move = () => guard(id) && act && perform(act)
      if (d.action === 'navigate' && act) return { kind: 'consume', clear: true, run: move }
      // a move with words after it. Words for other work ("open PR 104 and fix the test") are the front desk's and nothing
      // moves; with an item open the rest goes to its agent and the page moves; where no agent has the box it is just the move
      // (stepOf, wheel.ts: words after a move to other work are the front desk's too, a guide asked for after one the guide's)
      if (d.action === 'both' && act) {
        const s = stepOf({ wheel: w, action: 'both', target: d.target, desk: desk.on, open })
        if (s.words === 'desk') return toDesk()
        if (s.page === 'moves') return ctx ? { kind: 'both', run: move } : { kind: 'consume', clear: true, run: move }
      }
      chip = d.chip && toAction(d.chip)
      if (chip) why.current = d.route.why
    }
    // the page's own words when they are an instruction (Skills: a change); what is asked is left to the cursor
    const mine = verbs?.words?.(text)
    if (mine) return mine
    // the front desk: the server says which agent has that work or starts one (the receipt is the box's note line, and the
    // new agent's seat appears in the strip); the page does not move
    if (w.to === 'desk') return toDesk()
    // the guide: a journey of its own beside the agents; the open item's agent is told nothing and keeps waiting
    if (w.to === 'guide')
      return {
        kind: 'consume',
        clear: true,
        run: () => {
          void askNow(text)
          // (said at once, while it thinks: the guide that just took the page is the one a Change ends)
          if (!w.sure && w.or.length)
            setGuess({
              text,
              to: w.to,
              or: w.or,
              why: w.why,
              page: ctx?.key ?? `app:${shell.dest}`,
              guide: guides.shown()?.key,
            })
        },
      }
    if (chip) {
      const c = chip
      return {
        kind: 'send',
        offer: () =>
          dock.offer({
            label: `Open ${movedTo(c, live.current.nav)}?`,
            routeId: id,
            why: why.current,
            go: () => guard(`${id}:chip`) && perform(c),
          }),
      }
    }
    return { kind: 'send' }
  }).current

  // (the preview's screens start a guide by the address, ?guide=<words>, held at its first step: a still picture)
  const asked = useRef(typeof location !== 'undefined' ? new URLSearchParams(location.search).get('guide') : null)
  useEffect(() => {
    const q = asked.current
    if (!q || !desk.read || ((shell.openPr ?? shell.openTicket) && !ctx)) return
    asked.current = null
    void askNow(q).then((g) => g?.cur.act({ do: 'input' }))
  })

  /** The person focuses an agent (a seat pressed, Tab) or the front desk (Esc, the end of Tab): the agent's item opens, as a
   *  line of the watch always opened it; the front desk is the open item closed. Quiet: the strip marks where you are. */
  const focusOn = useRef((f: Focus | Seated): boolean => {
    const { nav, shell, desk, general, ctx } = live.current
    // a guide's seat: it has the page again (its cursor is the one drawn), on the page it walks
    const guide =
      'at' in f
        ? f.at === 'agent'
          ? desk.guides?.find((x) => x.key === f.key)
          : undefined
        : isGuide(f)
          ? f
          : undefined
    if (guide) {
      const g = guides.focus(guide.key)
      if (!g) return false
      const to = g.page
      if (to !== (ctx?.key ?? `app:${shell.dest}`)) {
        if (to.startsWith('app:')) shell.goDest(to.slice(4))
        else if (nav.shell.prs.some((x) => x.id === to)) shell.goPr(to)
        else if (nav.shell.tickets.some((x) => x.id === to)) shell.goTicket(to)
      }
      return true
    }
    // an agent or the front desk: the guide that had the page waits in its seat (guides.ts), and moves nothing meanwhile
    const parked = !!guides.shown()
    if (parked) guides.focus(undefined)
    if ('at' in f && f.at !== 'agent') {
      if (f.at === 'desk') general?.()
      return f.at === 'desk' && (!!general || (parked && desk.focus.at === 'desk'))
    }
    const j = 'at' in f ? desk.ledger.find((x) => x.key === f.key) : isGuide(f) ? undefined : f
    const page = j && pageOf(j)
    // (validated: only a page the lists know, through the shell's own handlers)
    if (!j || !page || !(page.go === 'pr' ? nav.shell.prs : nav.shell.tickets).some((x) => x.id === page.id)) {
      dock.say(`${j?.label ?? 'It'} is not in your lists`, undefined, 'hint')
      return false
    }
    if (page.go === 'pr') shell.goPr(page.id)
    else shell.goTicket(page.id)
    return true
  }).current
  /** The keys between agents (design/shortcuts.ts: Alt+↓ / ↑ anywhere, Tab / Shift+Tab in the box): the next seat in the
   *  order of the strip, the front desk at the ring's ends. `asks`: only the agents that wait on the person (no front desk
   *  in that ring). False when there is nowhere to go: the key is then the browser's, and nothing is said. */
  const walk = useRef((back: boolean, asks = false): boolean => {
    const { desk, nav, general } = live.current
    if (!desk.on) return false
    // (only what can be gone to is walked: an agent whose item is not in the lists is its seat's press and its hint,
    // and the front desk only where the open item can be closed)
    const by = new Map<string, Seated>([...desk.ledger, ...(desk.guides ?? [])].map((j) => [j.key, j]))
    const order = desk.order.filter((k) => {
      const j = by.get(k)
      if (isGuide(j)) return true
      const p = j && pageOf(j)
      return !!p && (p.go === 'pr' ? nav.shell.prs : nav.shell.tickets).some((x) => x.id === p.id)
    })
    // (where the walk starts: the guide that has the page, else what the box is bound to)
    const from: Focus = desk.guide ? { at: 'agent', key: desk.guide } : desk.focus
    let to = asks ? stepAsks(order, (k) => by.get(k)?.state === 'asks', from, back) : step(order, from, back)
    if (to?.at === 'desk' && desk.focus.at !== 'desk' && !general) to = step(order, DESK, back)
    if (!to || (to.at === 'agent' && from.at === 'agent' && to.key === from.key)) return false
    if (!focusOn(to)) return false
    announce(to.at === 'agent' ? to.key : 'desk')
    return true
  }).current
  // Alt+↓ / ↑ (with Shift: the agents that wait on you), from anywhere, a field included. Heard last (the window, after the
  // page): a control that takes the combination itself (an account's place in Settings) keeps it. Not under a dialog, and
  // not in a native select (Alt+↓ opens its list on Windows).
  // Alt+A: the look over the agents (AgentSwitch.tsx), from anywhere, a field included; again closes it
  const [switching, setSwitching] = useState(() => param('switch') === 'open')
  const listW = useListWidth()
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.code !== 'KeyA' || e.isComposing) return
      e.preventDefault()
      setSwitching((v) => !v)
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])
  const kept = useRef(0)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
      if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
      if ((e.target as HTMLElement | null)?.closest?.('select')) return
      const inBox = document.activeElement === composer()
      if (!walk(e.key === 'ArrowUp', e.shiftKey)) return
      e.preventDefault()
      // the focus stays where it was: the page that opens does not take it into the box (in the box, it stays there)
      if (!inBox) kept.current = performance.now() + 600
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [walk])
  // (words held for the open item are the line over the box; held for another one they get their receipt here)
  const pending = desk.pending && !waitingOf(desk.routed, hereJ).includes(desk.pending) ? desk.pending : undefined
  const hooks: DockHooks = {
    reading: !desk.read,
    desk: desk.on
      ? {
          // Tab in the text field: the next agent, at the end the front desk (no agents: the key is the browser's)
          tab: (back) => walk(back),
          receipt: pending ? (
            <DeskNote
              key={pending.id}
              r={pending}
              items={placeItems(pending, desk)}
              busy={desk.busy}
              onUndo={() => desk.undo(pending, backKey)}
            />
          ) : (
            // the page's own guess (a question taken for the guide's): the other doors, one menu away
            guess &&
            guess.page === (ctx?.key ?? `app:${shell.dest}`) && (
              <GuessNote
                said={SAID[guess.to]}
                why={guess.why}
                busy={desk.busy}
                items={[
                  { heading: 'Send it to' },
                  ...guess.or.map((d) => ({
                    id: d,
                    label: d === 'desk' ? DOOR[d].label : (mineJ?.label ?? subject.label ?? DOOR[d].label),
                    hint: DOOR[d].hint,
                    onSelect: () => {
                      // (the guide was the wrong door: it ends, and the words go where the person says)
                      if (guess.guide) guides.stop(guess.guide)
                      setGuess(undefined)
                      // (these words left the box for the guide: if they do not get there, they come back to it)
                      desk
                        .send(
                          guess.text,
                          backKey,
                          hereJ ? { here: hereJ, ...(d !== 'desk' && { to: hereJ }) } : undefined,
                        )
                        .catch((e: Error) => {
                          setDraft(backKey, guess.text)
                          dispatchEvent(new CustomEvent(`draft:${backKey}`))
                          dock.say(`Not sent: ${e.message}`, undefined, 'hint')
                        })
                    },
                  })),
                ]}
              />
            )
          ),
          peek,
          here: hereJ,
          hold: (text) => live.current.desk.send(text, backKey, { here: hereJ, to: hereJ }),
          waits: !!hereJ && waitingOf(desk.routed, hereJ).length > 0,
          failed: desk.failed?.back === backKey ? desk.failed.why : undefined,
          over: (
            <WaitingLine
              routed={desk.routed}
              here={hereJ}
              busy={desk.busy}
              onNow={desk.now}
              onDrop={(r) => desk.undo(r, backKey)}
            />
          ),
          // (a held message waits AT the front desk: with an item open the strip's amber dot says it, and its popover has it)
          held: !ctx && desk.held[0] && (
            <HeldNote
              r={desk.held[0]}
              more={desk.held.length - 1}
              items={placeItems(desk.held[0], desk)}
              busy={desk.busy}
            />
          ),
        }
      : undefined,
    nav,
    go: perform,
    submit,
    working: here && { words: here.words, since: here.since },
    local: ctx ? undefined : 'Nothing is open to talk to: open a pull request or a ticket, or say where to go.',
    conductor: { on: cond.on, set: cond.set, placeholder: PLACEHOLDER, draft: DRAFT_KEY },
    suggest: [...(verbs?.suggest ?? []), ...(shell.basic ? [] : [CHANGE])],
    subject: { said: subject, general },
  }

  // ── focus ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const was = useRef<{ key: string; mode: string; place: string }>(undefined)
  const now = ctx
    ? { key: ctx.key, mode: cond.on ? 'conductor' : ctx.mode.id, place: ctx.place }
    : { key: `app:${shell.dest}`, mode: cond.on ? 'conductor' : 'app', place: '' }
  // (read in the effect, not while rendering: a render can run twice and a commit is what the person sees)
  useEffect(() => {
    const why = changeOf(was.current, now)
    was.current = now
    if (why && performance.now() > kept.current) focusDock(why)
  })
  useEffect(() => {
    watch(now.key, ctx?.id, subject.label)
  })
  // an answer belongs to the page it was asked on: it stays across its tabs and modes, and goes when the page does
  // (and so does the cursor, unless it is the one that opened the page)
  const at = useRef(now.key)
  // (a guide that still has steps to show is not ended by leaving: it keeps its seat and waits there, guides.ts moved)
  useEffect(() => {
    if (at.current !== now.key) {
      guides.moved(now.key, byCursor.current)
      setGuess(undefined)
    }
    at.current = now.key
  })
  // type anywhere: a printable key with nothing focused goes into the box; the page's own single keys keep their meaning
  useEffect(() => {
    let g = 0
    const on = (e: KeyboardEvent) => {
      if (e.key === 'g') g = Date.now()
      const el = (e.target as HTMLElement | null) ?? document.body
      const f = facts(),
        { shell } = live.current
      const a = keyAction({
        key: e.key,
        mod: e.ctrlKey || e.metaKey || e.altKey,
        typing: f.active === 'field' || f.active === 'dock',
        dialog: f.dialog,
        popover: f.popover,
        touring: f.touring,
        owns: !!el.closest?.('[role=tablist],[role=listbox],[role=menu],[role=radiogroup],[data-board-keys]'),
        filter: !!document.querySelector('input[data-filter]'),
        sinceG: e.key === 'g' ? 1e9 : Date.now() - g,
        keys: pageKeys({ page: shell.dest, item: shell.hasList, pr: !!shell.openPr }),
      })
      if (a === 'none') return
      const box = composer()
      if (!box || box.disabled) return
      if (a === 'focus') e.preventDefault()
      box.focus({ preventScroll: true }) // (a printable key then lands in it)
    }
    addEventListener('keydown', on, true)
    return () => removeEventListener('keydown', on, true)
  }, [])
  // Esc in the box (or on the card's own buttons): a menu or tip that is open first (its own Esc), then the assistant's card, then
  // Back from a move, then leave the box (the draft stays). Heard before the page's own handlers (capture), so what a page does
  // with Esc after it cannot swallow it.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector(':popover-open:not([popover=manual])'))
        return
      // the cursor first, wherever the focus is (its card goes with it)
      if (cursor.close()) {
        assistant.close()
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      const inCard = !!t?.closest?.('[data-assistant], [data-conductor-card]')
      if ((t !== composer() && !inCard) || t?.closest?.('.cond-answer')) return // (an answer being typed leaves with its own Esc)
      const { cond, desk, general } = live.current
      const a = escAction({
        menu: false,
        card: !!assistant.get() || cond.open,
        note: !!dock.get().note?.back,
        focused: !inCard,
        agent: desk.on && escOf(desk.focus) === 'desk' && !!general,
      })
      if (a === 'close-card') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (assistant.get()) assistant.close()
        else cond.close()
        if (inCard) focusDock('sent')
      } else if (a === 'undo') {
        e.preventDefault()
        e.stopImmediatePropagation()
        dock.undo()
      } else if (a === 'desk') {
        // from a focused agent: the front desk (its item closed), the box still yours to type in
        e.preventDefault()
        e.stopImmediatePropagation()
        focusOn(DESK)
      } else if (a === 'blur') t?.blur()
    }
    addEventListener('keydown', on, true)
    return () => removeEventListener('keydown', on, true)
  }, [])
  const root = useRef<HTMLDivElement>(null)
  // Where the box stands is the stylesheet's (the shell's `dock` area, dock.css): nothing here places it. What is read is
  // only what the dock's own content decides, written on the document for the page to read:
  //   --dock-grow  how far a tall draft has grown the box over its rest height: the layers above it (the card, the Board's
  //                ask strip) ride up with it, so the stack stays one (box, strip, card) and nothing is under anything
  //   --dock-over  how tall the card open over the box is (the assistant's or the conductor's), and its 8px gap: a page's
  //                scroll region ends clear of it (.dock-clear). Its one writer.
  useEffect(() => {
    const row = root.current
    if (!row) return
    const doc = document.documentElement.style
    const put = (name: string, px: number) => {
      const v = `${px}px`
      if (px <= 0) doc.removeProperty(name)
      else if (doc.getPropertyValue(name) !== v) doc.setProperty(name, v)
    }
    let box: HTMLElement | null = null,
      card: HTMLElement | null = null
    const read = () => {
      put('--dock-grow', box ? Math.max(0, Math.round(box.offsetHeight - BOX_REST)) : 0)
      put('--dock-over', card ? card.offsetHeight + 8 : 0)
    }
    const size = new ResizeObserver(read)
    // (the box is mounted by the page's frame, maybe after the row, and a card comes and goes: found again when the row's
    // children change)
    const find = () => {
      const b = row.querySelector<HTMLElement>('.work-stack'),
        c = row.querySelector<HTMLElement>('.dock-card > *')
      if (b === box && c === card) return
      for (const el of [box, card]) if (el) size.unobserve(el)
      box = b
      card = c
      for (const el of [box, card]) if (el) size.observe(el)
      read()
    }
    const watch = new MutationObserver(find)
    watch.observe(row, { childList: true, subtree: true })
    find()
    return () => {
      watch.disconnect()
      size.disconnect()
      doc.removeProperty('--dock-grow')
      doc.removeProperty('--dock-over')
    }
  }, [])
  // a phone: the dock rides above the keyboard
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const lift = () =>
      root.current?.style.setProperty(
        '--dock-lift',
        `${matchMedia('(pointer: coarse)').matches ? liftOf(innerHeight, vv) : 0}px`,
      )
    vv.addEventListener('resize', lift)
    vv.addEventListener('scroll', lift)
    return () => {
      vv.removeEventListener('resize', lift)
      vv.removeEventListener('scroll', lift)
    }
  }, [])

  // (the keys of a closed dialog: back to the box, when it was opened from there: the shell's dialogs close to where they were)
  return (
    <div
      ref={root}
      className="dock-row"
      data-dock
      data-owner={ctx?.id ?? ''}
      data-note={note ? '' : undefined}
      style={{ ['--strip-h' as string]: `${stripH}px` }}
    >
      {/* the agents at work elsewhere: the foot of the list column (dock.css shows it where the window has one) */}
      <div
        className="dock-watch"
        style={listW ? { ['--desk-w' as string]: `${listW}px` } : undefined}
        data-desk={desk.on && !ctx?.watch ? '' : undefined}
        data-watch={
          ctx?.watch || (desk.on ? desk.seats.length || desk.held.length : desk.read && watched.lines.length)
            ? ''
            : undefined
        }
      >
        {ctx?.watch ??
          (desk.on ? (
            // a server with a front desk: one line says agents are at work, and opens the look over them (AgentSwitch.tsx)
            <div className="desk-cell">
              <AgentPulse desk={desk} onOpen={() => setSwitching(true)} />
            </div>
          ) : !desk.read ? null : (
            <AgentWatch
              lines={watched.lines}
              more={watched.more}
              advanced={!shell.basic}
              open={(l) => {
                if (l.go === 'plan') {
                  // (a planner at work: its plan's page, which reads the plan from the address)
                  setParam('plan', l.id)
                  return void perform({ kind: 'dest', id: 'plans' })
                }
                // (validated: only a page the lists know, through the dock's own move)
                const known = (l.go === 'pr' ? nav.shell.prs : nav.shell.tickets).some((x) => x.id === l.id)
                if (known) perform({ kind: l.go, id: l.id })
                else dock.say(`${l.label} is not in your lists`, undefined, 'hint')
              }}
            />
          ))}
      </div>
      {/* the box's column, in the shell's `dock` area: the card over it, and the box (.dock-col) */}
      <div className="dock-pane">
        {card?.key === now.key && !waiting ? (
          <AssistantCard
            // a new question, or the card turning into its line, is a new element: a card that resizes is a layout shift, one that appears is not
            key={`${card.q}:${card.went || card.walked ? 'line' : 'full'}`}
            card={card}
            nav={nav}
            go={perform}
            advanced={!shell.basic}
            line={stacked.card === 'line' || !!card.went || !!card.walked}
          />
        ) : (
          cond.open && <ConductorCard nav={nav} go={perform} advanced={!shell.basic} target={cond} />
        )}
        <DockHooksContext.Provider value={hooks}>
          <ChatFrame
            subject={ctx?.key ?? `app:${shell.dest}`}
            mode={cond.on ? MODES.conductor : (ctx?.mode ?? MODES.app)}
            basic={shell.basic}
            ask={ctx?.ask}
            stop={ctx?.stop}
            held={ctx?.held}
            box={
              ctx?.box ?? (
                <NextSteps
                  thread={`app:${shell.dest}`}
                  replyUrl=""
                  toast={shell.toast}
                  stepper
                  placeholder={verbs?.placeholder ?? MODES.app.placeholder}
                />
              )
            }
          />
        </DockHooksContext.Provider>
      </div>
      {desk.on && <AgentSwitch open={switching} onClose={() => setSwitching(false)} desk={desk} onGo={focusOn} />}
    </div>
  )
}
