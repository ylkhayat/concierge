// The chat dock: the app's ONE chat box, mounted once in the shell under the whole stage (the lists, the open item, Agents,
// Standup…), at one position and one width on every page. It never remounts on a page, tab, mode or target change: the
// textarea is the same DOM node throughout, so focus and typing survive everything. Pages REGISTER what it is for them
// (register.ts: the target, the mode, the words and controls, the composer element) and the store (store.ts) keeps what is
// per target. Where no page has it (a list with nothing open, Agents, Standup, Skills…) it is the shell's own: it takes you
// places ("/board", "/pr 104", "open the board") and sends nothing. Plans and Design keep their own composers for now.
import { useEffect, useRef } from 'react'
import { useLists } from '../../live.ts'
import { SETTINGS } from '../../copy.ts'
import { SETTINGS_INDEX } from '../../settingsIndex.ts'
import { NextSteps } from '../../components/NextSteps.tsx'
import { MODES } from '../work/chatModes.ts'
import { ChatFrame } from '../work/ChatFrame.tsx'
import type { ShellNav } from './context.ts'
import { composer, facts, focusDock } from './dom.ts'
import { changeOf, escAction, keyAction, liftOf } from './focus.ts'
import { DockHooksContext, type DockHooks, type Submit } from './hooks.ts'
import { movedTo, parseNav, routeCtxOf, toAction, type NavAction, type NavCtx } from './nav.ts'
import { decide, newRouteId, once } from './route.ts'
import { dock, useDockSnapshot } from './store.ts'

/** What the shell gives the dock: where it is and how to go (NextApp.tsx owns the places). */
export type Shell = Omit<ShellNav, 'prs' | 'tickets' | 'settings'> & {
  hide: boolean // the place has its own composer (Plans, Design): no second box
  basic: boolean
  toast: (m: string, tone?: 'ok' | 'error') => void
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
const watch = (shown: string, owner?: string) => {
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
}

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
  const live = useRef({ nav, ctx, shell })
  live.current = { nav, ctx, shell }
  const guard = useRef(once()).current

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

  const submit = useRef((text: string, o: { answering: boolean }): Submit => {
    const { nav, ctx } = live.current
    const slash = parseNav(text, nav)
    if (slash)
      return 'error' in slash
        ? { kind: 'consume', clear: false, run: () => dock.say(slash.error, undefined, 'hint') }
        : { kind: 'consume', clear: true, run: () => perform(slash.action) }
    // the box is the answer to the agent's question: plain words go to the agent, never read as a place (a "/" is still a command)
    if (o.answering) return { kind: 'send' }
    const id = newRouteId()
    const d = decide(text, routeCtxOf(nav, ctx ? (ctx.key.includes('#') ? 'pr' : 'ticket') : nav.shell.dest))
    const act = d.target ? toAction(d.target) : undefined
    const move = () => guard(id) && act && perform(act)
    if (d.action === 'navigate' && act) return { kind: 'consume', clear: true, run: move }
    if (d.action === 'both' && act) return { kind: 'both', run: move }
    const chip = d.chip && toAction(d.chip)
    if (chip)
      return {
        kind: 'send',
        offer: () =>
          dock.offer({
            label: `Open ${movedTo(chip, live.current.nav)}?`,
            routeId: id,
            why: d.route.why,
            go: () => guard(`${id}:chip`) && perform(chip),
          }),
      }
    return { kind: 'send' }
  }).current

  const hooks: DockHooks = {
    nav,
    go: perform,
    submit,
    local: ctx ? undefined : 'Nothing is open to talk to: open a pull request or a ticket, or say where to go.',
  }

  // ── focus ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const was = useRef<{ key: string; mode: string; place: string }>(undefined)
  const now = ctx
    ? { key: ctx.key, mode: ctx.mode.id, place: ctx.place }
    : { key: `app:${shell.dest}`, mode: 'app', place: '' }
  // (read in the effect, not while rendering: a render can run twice and a commit is what the person sees)
  useEffect(() => {
    const why = changeOf(was.current, now)
    was.current = now
    if (why) focusDock(why)
  })
  useEffect(() => {
    watch(now.key, ctx?.id)
  })
  // type anywhere: a printable key with nothing focused goes into the box; the page's own single keys keep their meaning
  useEffect(() => {
    let g = 0
    const on = (e: KeyboardEvent) => {
      if (e.key === 'g') g = Date.now()
      const el = (e.target as HTMLElement | null) ?? document.body
      const f = facts()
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
  // Esc in the box: its menu first (the menu's own handler), then Back from a move, then leave the box (the draft stays)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.target !== composer() || e.defaultPrevented) return // (the menu took it: it closed)
      const a = escAction({ menu: false, note: !!dock.get().note?.back, focused: true })
      if (a === 'undo') {
        e.preventDefault()
        e.stopImmediatePropagation()
        dock.undo()
      } else if (a === 'blur') (e.target as HTMLElement).blur()
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])
  // a phone: the dock rides above the keyboard
  const root = useRef<HTMLDivElement>(null)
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
  if (shell.hide) return <div ref={root} className="dock-row" data-hidden aria-hidden />
  return (
    <div ref={root} className="dock-row" data-dock data-owner={ctx?.id ?? ''} data-note={note ? '' : undefined}>
      {/* reserved: the agent watch (DockCtx.watch) lives here, in the free space left of the box; empty for now */}
      <div className="dock-watch" data-watch={ctx?.watch ? '' : undefined}>
        {ctx?.watch}
      </div>
      <DockHooksContext.Provider value={hooks}>
        <ChatFrame
          subject={ctx?.key ?? `app:${shell.dest}`}
          mode={ctx?.mode ?? MODES.app}
          label={ctx?.label}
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
                placeholder={MODES.app.placeholder}
              />
            )
          }
        />
      </DockHooksContext.Provider>
    </div>
  )
}
