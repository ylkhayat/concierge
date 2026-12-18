// Alerts in the next design: the rail's bell, and one panel that is the list. Each line is one thing that happened,
// structured: what (an icon in its tone), who (an avatar or a kind's icon and a name), the action in two or three
// words, its gist, the item's reference and its age. Hover changes a fill and nothing else. What ends or needs you also
// reaches you outside the panel (notify.ts).
import { Bell, BellOff, BellRing, Check, CheckCheck, ChevronDown, Ellipsis, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type RefObject } from 'react'
import { CATEGORIES } from '../../../shared/alerts.ts'
import type { Alert } from '../../../server/alerts.ts'
import { useAct } from '../../act.ts'
import { Btn, Button } from '../../design/Button.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { hide, showAt } from '../../design/pop.ts'
import { TONE, type Tone } from '../../design/tone.ts'
import { focusBlock } from '../../deskTime.ts'
import { api, useNow } from '../../lib.ts'
import { useAlerts } from '../../live.ts'
import { short } from '../../time.ts'
import { SOURCE_ICON, iconByName } from './alertIcons.ts'
import { countsOf, groupsOf, startFilter, type Filter, type Group, type Line } from './alertRows.ts'
import { setNotify, useNotifier, usePermission, usePrefs, writePrefs } from './notify.ts'
import type { SettingsTab } from '../../settings/shared.ts'

/** Marks alerts seen: the ones named, or all of them. */
type Seen = (keys?: string[]) => void
/** A row that is a button with no look of its own (its fill comes from the row it is in). */
const RowButton = (p: Omit<Parameters<typeof Btn>[0], 'variant'>) => <Btn variant="bare" {...p} />
const TONE_OF = { you: 'wait', warn: 'fail', ok: 'ok', info: 'idle' } as const satisfies Record<string, Tone>

/** The rail's button: a bell; the number is what needs you, a quiet dot says there is more unseen. */
export function AlertsButton({ pop, labelled }: { pop: RefObject<HTMLDivElement | null>; labelled: boolean }) {
  const { needs, other } = countsOf(useAlerts()),
    held = focusBlock() // in a focus block the alerts wait, faded, until it ends
  const tip = needs
    ? `${needs} need${needs === 1 ? 's' : ''} you${other ? `, ${other} more unseen` : ''}`
    : other
      ? `${other} unseen`
      : 'Alerts: nothing new'
  return (
    <Button
      variant="ghost"
      label="Alerts"
      tip={tip}
      tipSide="right"
      keys="g a"
      data-alerts-button
      aria-haspopup="dialog"
      onClick={(e) => {
        const p = pop.current
        if (!p) return
        if (p.matches(':popover-open')) hide(p)
        else showAt(p, e.currentTarget, { side: 'right', align: 'end' })
      }}
      className={`w-full flex-col gap-0.5 px-0 ${labelled ? 'h-14' : 'h-11'} ${held ? 'opacity-40' : ''}`}
    >
      <span className="relative">
        <Bell aria-hidden className="size-5" />
        {needs > 0 && (
          <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-wait px-1 text-center text-micro font-semibold tabular-nums leading-4 text-on-accent">
            {needs}
          </span>
        )}
        {needs === 0 && other > 0 && (
          <span aria-hidden className="absolute -right-1 -top-0.5 size-2 rounded-full bg-fg-3 ring-2 ring-bg-app" />
        )}
      </span>
      {labelled && <span className="text-micro font-medium">Alerts</span>}
    </Button>
  )
}

/** Who did it: their avatar, or their kind's icon, and the name. */
function Who({ s }: { s: Line['source'] }) {
  const Icon = SOURCE_ICON[s.kind]
  return (
    <span className="flex w-24 shrink-0 items-center gap-1.5">
      {s.avatar ? (
        <img src={s.avatar} alt="" className="size-4 shrink-0 rounded-full bg-fill" />
      ) : (
        <Icon aria-hidden className="size-3.5 shrink-0 text-fg-3" />
      )}
      <span className="truncate font-medium text-fg-1">{s.name}</span>
    </span>
  )
}

/** What a system alert can do from its row: the calls the old places made (a machine asking to join, the sign-in, an update). */
function Actions({
  a,
  l,
  onSettings,
  done,
  seen,
}: {
  a: Alert
  l: Line
  onSettings: (t: SettingsTab) => void
  done: () => void
  seen: Seen
}) {
  const join = a.target.replace(/^join-/, '')
  const decide = useAct((approve: boolean) => api(`/machines/joins/${join}`, { approve }), {
    onDone: () => seen([a.key]),
  })
  if (a.kind !== 'system' || !l.fresh) return null
  if (l.action === 'machine-asks')
    return (
      <span className="flex shrink-0 items-center gap-1 pr-1">
        <Button variant="ghost" size="sm" tone="danger" act={decide} onClick={() => void decide.run(false)}>
          Deny
        </Button>
        <Button variant="quiet" size="sm" act={decide} onClick={() => void decide.run(true)}>
          Approve
        </Button>
      </span>
    )
  const go =
    l.action === 'signin-broken'
      ? { label: 'Sign in', tab: 'connections' as const }
      : l.action === 'update-available'
        ? { label: 'Update', tab: 'machines' as const }
        : undefined
  return go ? (
    <span className="flex shrink-0 pr-1">
      <Button
        variant="quiet"
        size="sm"
        onClick={() => {
          done()
          onSettings(go.tab)
        }}
      >
        {go.label}
      </Button>
    </span>
  ) : null
}

/** One update as one line. */
function LineRow({
  g,
  l,
  sub,
  now,
  open,
  onSettings,
  close,
  seen,
}: {
  g: Group
  l: Line
  sub?: boolean
  now: number
  open: () => void
  onSettings: (t: SettingsTab) => void
  close: () => void
  seen: Seen
}) {
  const Icon = iconByName(l.icon),
    a = g.alert
  return (
    <div className={`flex items-center rounded-ctl hov focus-within:bg-fill ${l.fresh ? '' : 'opacity-60'}`}>
      <RowButton
        data-row
        data-alert={a.key}
        tip={sub ? undefined : a.title}
        onClick={open}
        className={`flex min-w-0 flex-1 items-center gap-2 px-2 text-left text-small outline-none ${sub ? 'h-7' : 'h-8'}`}
      >
        <Icon aria-hidden className={`size-3.5 shrink-0 ${TONE[TONE_OF[l.tone] ?? 'idle'].text}`} />
        <Who s={l.source} />
        <span className="min-w-0 flex-1 truncate">
          <span className="text-fg-2">{l.words}</span>
          {l.detail && (
            <span className="text-fg-3">
              <span aria-hidden className="px-1 text-fg-4">
                ·
              </span>
              {l.detail}
            </span>
          )}
        </span>
        {!sub && a.kind !== 'system' && (
          <span className="w-14 shrink-0 truncate text-right font-mono text-micro text-fg-3">{a.label}</span>
        )}
        <span className="w-8 shrink-0 text-right text-micro tabular-nums text-fg-3">{short(l.at, now)}</span>
      </RowButton>
      <Actions a={a} l={l} onSettings={onSettings} done={close} seen={seen} />
    </div>
  )
}

/** An item with several fresh updates: its title once, the newest three under it, the rest on "+N earlier" in place. */
function GroupRows({
  g,
  now,
  open,
  onSettings,
  close,
  seen,
}: {
  g: Group
  now: number
  open: () => void
  onSettings: (t: SettingsTab) => void
  close: () => void
  seen: Seen
}) {
  const [more, setMore] = useState(false),
    a = g.alert
  const worst = g.lines.find((l) => l.tone === 'you') ?? g.lines.find((l) => l.tone === 'warn') ?? g.lines[0]
  const Icon = iconByName(worst.icon),
    rest = g.lines.slice(g.shown.length)
  return (
    <div role="group" aria-label={a.title}>
      <RowButton
        data-row
        data-alert={a.key}
        onClick={open}
        className="flex h-8 w-full min-w-0 items-center gap-2 rounded-ctl px-2 text-left text-small outline-none hov focus-visible:bg-fill"
      >
        <Icon aria-hidden className={`size-3.5 shrink-0 ${TONE[TONE_OF[worst.tone] ?? 'idle'].text}`} />
        <span className="min-w-0 flex-1 truncate font-medium text-fg-1">{a.title}</span>
        <span className="w-14 shrink-0 truncate text-right font-mono text-micro text-fg-3">{a.label}</span>
        <span className="w-8 shrink-0 text-right text-micro tabular-nums text-fg-3">{short(g.at, now)}</span>
      </RowButton>
      <div className="ml-5">
        {g.shown.map((l) => (
          <LineRow
            key={l.key}
            g={g}
            l={l}
            sub
            now={now}
            open={open}
            onSettings={onSettings}
            close={close}
            seen={seen}
          />
        ))}
        {g.earlier > 0 && (
          <>
            {more && (
              <div className="max-h-28 overflow-y-auto overscroll-contain">
                {rest.map((l) => (
                  <LineRow
                    key={l.key}
                    g={g}
                    l={l}
                    sub
                    now={now}
                    open={open}
                    onSettings={onSettings}
                    close={close}
                    seen={seen}
                  />
                ))}
              </div>
            )}
            <Button
              variant="ghost"
              size="sm"
              icon={ChevronDown}
              iconClass={more ? 'rotate-180' : ''}
              aria-expanded={more}
              onClick={() => setMore(!more)}
              className="w-full justify-start text-fg-3"
            >
              {more ? 'Fewer' : `+${g.earlier} earlier`}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

const STATES = {
  on: {
    icon: BellRing,
    cls: 'text-accent-text',
    tip: 'Notifications are on: what ends or needs you shows on your desktop while this page is in the background',
  },
  off: {
    icon: BellOff,
    cls: '',
    tip: 'Switch on to get a desktop notification when something ends or needs you while this page is in the background. In front, it shows here and as a toast',
  },
  blocked: {
    icon: BellOff,
    cls: 'text-fail-text',
    tip: "The browser blocks notifications for this site. Allow them in the address bar's site settings, then switch on",
  },
  unsupported: {
    icon: BellOff,
    cls: 'text-fg-4',
    tip: "This browser can't show desktop notifications; the panel and toasts still work",
  },
} as const satisfies Record<string, { icon: LucideIcon; cls: string; tip: string }>

/** "Notify me": the one place the browser is asked for permission, and what the state is. */
function NotifySwitch() {
  const prefs = usePrefs(),
    perm = usePermission()
  const state =
    perm === 'unsupported'
      ? 'unsupported'
      : perm === 'denied'
        ? 'blocked'
        : prefs.on && perm === 'granted'
          ? 'on'
          : 'off'
  const flip = useAct(() => setNotify(state !== 'on'))
  const S = STATES[state]
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={S.icon}
      iconClass={S.cls}
      tip={S.tip}
      tipSide="bottom"
      aria-pressed={state === 'on'}
      onClick={() => void flip.run()}
      act={flip}
      why="none"
      disabled={state === 'unsupported'}
    >
      Notify me
    </Button>
  )
}

export function AlertsPopover({
  pop,
  onOpen,
  onSettings,
  isOpen,
}: {
  pop: RefObject<HTMLDivElement | null>
  onOpen: (a: Alert) => void
  onSettings: (t: SettingsTab) => void
  isOpen: (a: Alert) => boolean
}) {
  const alerts = useAlerts(),
    now = useNow(),
    prefs = usePrefs()
  const mark = useAct((keys?: string[]) => api('/alerts/seen', keys ? { keys } : {}))
  const seen: Seen = (keys) => void mark.run(keys)
  useNotifier(alerts, { open: onOpen, onItem: isOpen }) // mounted for the page's life: the notifications go on while the panel is shut
  const [pick, setPick] = useState<Filter>()
  const counts = countsOf(alerts),
    filter = pick ?? startFilter(alerts),
    groups = groupsOf(alerts, filter)
  // opened: the first row takes the focus (so j / k / Enter work at once); shut: the filter goes back to its default
  useEffect(() => {
    const p = pop.current
    const on = (e: Event) => {
      if (e.target !== p) return
      if ((e as ToggleEvent).newState === 'open') p?.querySelector<HTMLElement>('[data-alert]')?.focus()
      else setPick(undefined)
    }
    p?.addEventListener('toggle', on)
    return () => p?.removeEventListener('toggle', on)
  }, [pop])
  const close = () => hide(pop.current)
  const choose = (a: Alert) => () => {
    seen([a.key])
    close()
    onOpen(a)
  }
  const menu: MenuItem[] = [
    { heading: 'Notify me about' },
    ...CATEGORIES.map((c) => ({
      id: c.id,
      label: c.label,
      icon: prefs.cats[c.id] ? Check : Blank,
      onSelect: () => writePrefs({ ...prefs, cats: { ...prefs.cats, [c.id]: !prefs.cats[c.id] } }),
    })),
    { separator: true },
    {
      id: 'seen',
      label: 'Mark all seen',
      icon: CheckCheck,
      onSelect: () => seen(),
      disabled: counts.needs + counts.other === 0,
    },
  ]
  // j / k walk the rows, e marks the one you are on seen (Enter opens it: the row is a button)
  const onKey = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const rows = [...(pop.current?.querySelectorAll<HTMLElement>('[data-alert]') ?? [])],
      at = rows.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'j' || e.key === 'k') {
      e.preventDefault()
      rows[e.key === 'j' ? Math.min(rows.length - 1, at + 1) : Math.max(0, at - 1)]?.focus()
    } else if (e.key === 'e' && at >= 0) {
      e.preventDefault()
      seen([rows[at].dataset.alert!])
      // the list is drawn again when the server answers: the focus goes to the row that took this one's place
      setTimeout(() => {
        const now = [...(pop.current?.querySelectorAll<HTMLElement>('[data-alert]') ?? [])]
        now[Math.min(at, now.length - 1)]?.focus()
      }, 250)
    }
  }
  const tab = (id: Filter, label: string, n?: number) => (
    <Button
      variant="ghost"
      size="sm"
      role="tab"
      aria-selected={filter === id}
      onClick={() => setPick(id)}
      className={filter === id ? 'bg-fill text-fg-1' : 'text-fg-3'}
    >
      {label}
      {n ? <span className="tabular-nums text-fg-3">{n}</span> : null}
    </Button>
  )
  return (
    <div
      ref={pop}
      popover="auto"
      role="dialog"
      aria-label="Alerts"
      onKeyDown={onKey}
      className="pop rail-pop hidden h-144 max-h-full w-128 max-w-full flex-col overflow-hidden rounded-card bg-surface-2 shadow-e2 open:flex"
    >
      <header className="flex h-11 shrink-0 items-center gap-1 px-3">
        <h2 className="text-small font-semibold text-fg-1">Alerts</h2>
        <span className="flex-1" />
        <NotifySwitch />
        <Menu
          variant="ghost"
          size="sm"
          icon={Ellipsis}
          label="Alert settings"
          tipSide="bottom"
          side="bottom"
          align="end"
          items={menu}
        />
      </header>
      <div role="tablist" aria-label="Show" className="flex shrink-0 items-center gap-1 px-2.5 pb-1.5">
        {tab('needs', 'Needs you', counts.needs)}
        {tab('all', 'All')}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5">
        {groups.length === 0 ? (
          <Empty
            icon={filter === 'needs' ? CheckCheck : Bell}
            title={filter === 'needs' ? 'Nothing needs you' : 'Nothing yet'}
            className="h-full"
          />
        ) : (
          groups.map((g) =>
            g.grouped ? (
              <GroupRows
                key={g.key}
                g={g}
                now={now}
                open={choose(g.alert)}
                onSettings={onSettings}
                close={close}
                seen={seen}
              />
            ) : (
              <LineRow
                key={g.key}
                g={g}
                l={g.lines[0]}
                now={now}
                open={choose(g.alert)}
                onSettings={onSettings}
                close={close}
                seen={seen}
              />
            ),
          )
        )}
      </div>
    </div>
  )
}
/** An icon's place with nothing in it: a menu row that is off keeps its text where the on ones have a check. */
const Blank = (() => <span aria-hidden className="size-3.5 shrink-0" />) as unknown as LucideIcon
