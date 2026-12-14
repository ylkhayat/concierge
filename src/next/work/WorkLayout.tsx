// The work page's layout in the next design, for a PR and a ticket alike. It says its state once and offers one action:
//   row 1  back · id · the name on one line · the one action (a slot of one width) · "more"
//   row 2  one status chip · one sentence (who has the move and why) · the run's steps while an agent works · quiet details
//   tabs   Activity first; the others are what to read before trusting the work
//   body   ONE region that scrolls (from 1500px the overview is a pane of its own at the right; its tab stays)
//   floor  the box (when the agent asked, it is the answer box: the question is the header's sentence)
// Every row has its height whatever it holds, and whatever a click opens (the menu, the steps, a dialog) opens over the
// page. It draws; what goes in each slot is the page's (PrPage.tsx, TicketPage.tsx).
import { ArrowLeft, ChevronDown, CloudOff, ListChecks, MoreHorizontal, Reply } from 'lucide-react'
import { Children, cloneElement, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, type RefObject } from 'react'
import { Button } from '../../design/Button.tsx'
import { move, navKey } from '../../design/listNav.ts'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { isTyping } from '../../lib.ts'
import { anchorTo, hide, placeNow } from '../../design/pop.ts'
import { StateBadge, type StatusTone } from '../../design/StateBadge.tsx'
import { Tip } from '../../design/Tip.tsx'
import { Quotable, StopAbove, Transcript } from '../../ui/Thread.tsx'
import './work.css'

export type Size = 'narrow' | 'mid' | 'wide'
const NARROW = 700, WIDE = 1500
const sizeOf = (w: number): Size => (w < NARROW ? 'narrow' : w >= WIDE ? 'wide' : 'mid')

/** The page's own width as one of its three arrangements, known before the first paint (so nothing is drawn in one and
 *  redrawn in another). The stylesheet reads the same thresholds as container queries; this is for what a stylesheet
 *  can't decide: which tabs exist, and what the menu lists. */
export function useFrame(): [RefObject<HTMLDivElement | null>, Size] {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size>('mid')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => setSize((was) => { const now = sizeOf(el.clientWidth); return was === now ? was : now })
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  return [ref, size]
}

/** A look at something the user was sent to once: its border pulses (box-shadow and opacity only; the stylesheet stills it
 *  for those who asked for less motion), then goes back to rest. */
export function pulse(el: HTMLElement | null | undefined) {
  if (!el) return
  el.removeAttribute('data-pulse')
  void el.offsetWidth // (so a second press starts the pulse again)
  el.setAttribute('data-pulse', '')
  el.addEventListener('animationend', () => el.removeAttribute('data-pulse'), { once: true })
}

/** "Answer": brings the answer box into view, puts the cursor in it (with its ring) and pulses its border once. */
export function answerBox(frame: RefObject<HTMLElement | null>) {
  const box = frame.current?.querySelector<HTMLElement>('.work-box'), field = frame.current?.querySelector<HTMLTextAreaElement>('textarea[data-composer]')
  box?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  field?.focus({ preventScroll: true })
  pulse(box)
}

/** The page's own keys, said in the controls' tips (a kbd) and in the ? sheet (src/shortcuts.ts): 1 to 6 open the tabs, c
 *  writes in the box, . opens the "more" menu, Enter presses the one button of the header (only where nothing has the focus:
 *  a focused control keeps its own Enter). Not while typing, with a modifier, with something open over the page, or right
 *  after "g" (the chord's second key, "g c", is the codebase's). */
function usePageKeys(frame: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    let g = 0
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'g') g = Date.now()
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || isTyping(e) || document.querySelector('dialog[open], :popover-open')) return
      const root = frame.current
      if (!root || !root.isConnected || !root.checkVisibility()) return
      const tab = /^[1-6]$/.test(e.key) ? root.querySelectorAll<HTMLElement>('[role=tab]')[Number(e.key) - 1] : undefined
      if (tab) { e.preventDefault(); tab.click(); return }
      if (e.key === 'c' && Date.now() - g > 1000) {
        const field = root.querySelector<HTMLTextAreaElement>('textarea[data-composer]')
        if (field) { e.preventDefault(); field.focus() }
      } else if (e.key === '.') {
        const more = root.querySelector<HTMLElement>('.work-row1 [aria-label="More actions"]')
        if (more) { e.preventDefault(); more.click() }
      } else if (e.key === 'Enter' && !(e.target as HTMLElement | null)?.closest?.('a, button, input, textarea, select, summary, [role=tab], [role=menuitem], [role=option]')) {
        const go = root.querySelector<HTMLButtonElement>('.work-primary button:not(:disabled):not(.btn-danger)')
        if (go) { e.preventDefault(); go.click() }
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [frame])
}

/** The header's one button, with its key said in its tip. Not Stop (an Enter must never end a run). */
function withKey(n: ReactNode): ReactNode {
  if (!isValidElement(n)) return n
  const el = n as ReactElement<{ variant?: string; tone?: string; children?: ReactNode; keys?: string }>
  if (el.props.variant) return el.props.tone === 'danger' ? n : cloneElement(el, { keys: '↵' })
  if (el.type === Fragment || el.type === 'fieldset') return cloneElement(el, undefined, ...Children.toArray(el.props.children).map(withKey))
  return n
}

export type WorkTab<Id extends string> = {
  id: Id; label: string
  dot?: StatusTone; count?: number // it holds something open: a dot in its tone, and how many
  word?: string // what its dot means, in words for who can't see it (the tab's tip says it in a line)
  tip?: string // where it stands, in a line
  fill?: boolean // its content scrolls itself (a map)
}
const DOT: Record<StatusTone, string> = { idle: 'var(--fg-4)', run: 'var(--st-run)', wait: 'var(--st-wait)', ok: 'var(--st-ok)', fail: 'var(--st-fail)' }

/** What floats beside a button of the header (the run's steps): the kit's popover, opened by a kit button. */
export function Pop({ label, icon, tip, children }: { label: string; icon?: typeof ListChecks; tip?: string; children: ReactNode }) {
  const id = 'wp' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const button = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null)
  const place = { side: 'bottom', align: 'start' } as const
  // it hangs from its button, below the row of tabs (the stylesheet's margin): it covers the page, never the tabs
  const anchor = () => button.current
  useLayoutEffect(() => { const a = anchor(); if (pop.current && a) anchorTo(pop.current, a, place) })
  const toggle = () => {
    const p = pop.current, a = anchor()
    if (!p || !a) return
    if (p.matches(':popover-open')) return hide(p)
    try { p.showPopover() } catch { return }
    placeNow(p, a, place)
  }
  return (
    <>
      <Button ref={button} variant="outline" size="sm" icon={icon} tip={tip} popoverTarget={id} aria-haspopup="dialog" className="shrink-0 tabular-nums" onClick={(e) => { e.preventDefault(); toggle() }}>{label}{/^\d+ of \d+$/.test(label) && <span className="sr-only"> steps</span>}<ChevronDown aria-hidden className="size-3 shrink-0 text-fg-4" /></Button>
      <div ref={pop} id={id} popover="auto" role="dialog" aria-label={label} className="pop work-pop work-under">{children}</div>
    </>
  )
}

function TabBar<Id extends string>({ tabs, tab, onTab, panel, row }: { tabs: WorkTab<Id>[]; tab: Id; onTab: (t: Id) => void; panel: string; row: RefObject<HTMLDivElement | null> }) {
  // one stop for the keyboard: Tab reaches the open one, the arrows (and Home, End) move along the row
  const onKey = (e: KeyboardEvent) => {
    const nav = navKey(e.key, 'row')
    if (!nav) return
    e.preventDefault()
    const to = tabs[move(nav, tabs.findIndex((t) => t.id === tab), tabs.length)]
    if (!to) return
    onTab(to.id)
    requestAnimationFrame(() => row.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
  }
  // the open tab is in sight where the row scrolls sideways
  useLayoutEffect(() => { row.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [tab])
  return (
    <div ref={row} role="tablist" aria-label="What to read" className="work-tabs" onKeyDown={onKey}>
      {tabs.map((t, i) => {
        return (
          <Button key={t.id} variant="ghost" role="tab" aria-selected={tab === t.id} aria-controls={panel} tabIndex={tab === t.id ? 0 : -1} tip={t.tip ?? t.label} keys={i < 6 ? String(i + 1) : undefined} tipSide="bottom" className="work-tab" onClick={() => onTab(t.id)}>
            {t.label}
            {/* every tab keeps the dot's room (a dot, or a dot and a count), so no tab moves when a mark arrives and the gaps are even */}
            <span className="work-dot" style={{ '--dot': DOT[t.dot ?? 'wait'] } as React.CSSProperties}>{(t.dot || !!t.count) && <i aria-hidden />}{!!t.count && <span aria-hidden>{t.count}</span>}{(t.dot || !!t.count) && <span className="sr-only"> {t.word ?? t.tip ?? 'open'}</span>}</span>
          </Button>
        )
      })}
    </div>
  )
}

export function WorkLayout<Id extends string>({ frame, subject, back, crumb, name, primary, primaryWait, more, chip, say, sayTip, ledger, canStop, meta, tabs, tab, onTab, children, pane, side, ask, box, held, loading, follow, onAsk }: {
  frame: RefObject<HTMLDivElement | null>
  subject: string // the PR or ticket shown: another one simply appears
  back?: { label: string; go: () => void } // to the list, where the list is not beside the page
  crumb: { text: string; href: string; tip: string }
  name: string
  primary?: ReactNode // the one action, chosen by state; none when nothing waits
  primaryWait?: boolean // who has the move isn't read yet: the slot holds its place
  more: MenuItem[]
  chip: { tone: StatusTone; label: string; hint?: string }
  say: { lead: string; rest: string; time: string }; sayTip: string // the sentence, and the same in full for the pointer and the keyboard
  ledger?: { label: string; body: ReactNode } // while an agent works: its plan and steps, one click away
  canStop?: boolean // the header already has Stop: the ledger doesn't offer a second
  meta?: ReactNode // quiet details, on one line
  tabs: WorkTab<Id>[]; tab: Id; onTab: (t: Id) => void
  children: ReactNode // the activity: the timeline
  pane?: ReactNode // the open tab's content, when it isn't the activity
  side?: ReactNode // wide: the overview, a pane of its own
  ask?: { q: string; on: boolean; set: (on: boolean) => void } // what the agent asked: while `on` the box is its answer box (the question is its label); one link tells the agent something else instead, and back
  box: ReactNode // the composer
  held?: string // why no machine can work on its application now: the box says so instead
  loading?: boolean; follow?: unknown
  onAsk?: (quote: string) => void // a passage selected in a tab, quoted into the box
}) {
  usePageKeys(frame)
  const tabsRow = useRef<HTMLDivElement>(null), sideRef = useRef<HTMLElement>(null)
  const panel = 'wk' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const current = tabs.find((t) => t.id === tab) ?? tabs[0]
  const activity = current.id === 'activity'
  return (
    <div ref={frame} className="work" data-work={subject}>
      <header className="work-head">
        <div className="work-row1">
          {back && <Button variant="ghost" size="sm" icon={ArrowLeft} label={back.label} tipSide="bottom" className="work-back" onClick={back.go} />}
          <Tip text={crumb.tip} side="bottom"><a href={crumb.href} target="_blank" rel="noreferrer" className="work-crumb">{crumb.text}</a></Tip>
          <Tip focusable text={name} side="bottom" align="start" className="work-name"><h1>{name}</h1></Tip>
          <div className="work-primary">{primaryWait ? <span aria-hidden className="work-skel" /> : withKey(primary)}</div>
          <Menu variant="ghost" size="sm" icon={MoreHorizontal} label="More actions" keys="." tipSide="bottom" align="end" items={more} />
        </div>
        <div className="work-row2">
          <StateBadge tone={chip.tone} label={chip.label} hint={chip.hint} className="work-chip" />
          <Tip focusable text={sayTip} side="bottom" align="start" className="work-say"><p role="status"><b>{say.lead}</b>{say.rest && ` · ${say.rest}`}</p></Tip>
          {ledger && <StopAbove.Provider value={!!canStop}><Pop label={ledger.label} icon={ListChecks} tip="The run’s plan, its steps and what it left running">{ledger.body}</Pop></StopAbove.Provider>}
          <div className="work-meta">{meta}</div>
        </div>
      </header>
      <TabBar tabs={tabs} tab={current.id} onTab={(t) => { if (side && t === 'overview') { sideRef.current?.focus(); pulse(sideRef.current) } else onTab(t) }} panel={panel} row={tabsRow} />
      <div className="work-body">
        <div className="work-main">
          {/* the activity stays drawn while another tab is read, so it is where you left it when you come back */}
          <section id={activity ? panel : undefined} role="tabpanel" aria-label="Activity" hidden={!activity} className="work-view">
            <Transcript follow={follow} subject={subject} loading={loading}>{children}</Transcript>
          </section>
          {!activity && (
            <section id={panel} role="tabpanel" aria-label={current.label} className="work-view">
              <Quotable key={current.id} onAsk={onAsk} fill={current.fill} once={`${subject}:${current.id}`}>{pane}</Quotable>
            </section>
          )}
          <footer className="work-foot">
            <div className="work-foot-in">
              {held
                ? <p className="work-held"><CloudOff aria-hidden className="mt-0.5 size-3.5 shrink-0 text-wait-text" /><span>Actions are off here: no machine can work on this application now ({held}). Everything stays to read; they come back when a machine it is allowed on is online.</span></p>
                : (
                  <div className="work-box" data-asking={ask?.on ? '' : undefined} role={ask?.on ? 'group' : undefined} aria-label={ask?.on ? `Your answer to: ${ask.q}` : undefined}>
                    {ask && (
                      <div className="work-ask">
                        <Reply aria-hidden className="size-3.5 shrink-0" />
                        <span className="work-ask-q">{ask.on ? 'Your answer to the agent’s question' : 'The agent is waiting on an answer'}</span>
                        <Button variant="ghost" size="sm" className="work-ask-switch" onClick={() => { ask.set(!ask.on); requestAnimationFrame(() => frame.current?.querySelector<HTMLTextAreaElement>('textarea[data-composer]')?.focus({ preventScroll: true })) }}>{ask.on ? 'Tell the agent something else instead' : 'Answer its question instead'}</Button>
                      </div>
                    )}
                    {box}
                  </div>
                )}
            </div>
          </footer>
        </div>
        {side && <aside ref={sideRef} tabIndex={-1} aria-label="Overview" className="work-side">{side}</aside>}
      </div>
    </div>
  )
}
