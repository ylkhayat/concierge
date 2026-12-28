// Alerts in the next design: the rail's bell, and one panel that is the list. Each line is one thing that happened,
// structured: what (an icon in its tone), who (an avatar or a kind's icon and a name), the action in two or three
// words, its gist, the item's reference and its age. Hover changes a fill and nothing else. What ends or needs you also
// reaches you outside the panel (notify.ts).
import { K } from '../../design/shortcuts.ts'
import { Bell, BellOff, BellRing, Check, CheckCheck, ChevronDown, Ellipsis, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type RefObject } from 'react'
import { CATEGORIES, statusTone } from '../../../shared/alerts.ts'
import type { Alert } from '../../../server/alerts.ts'
import { useAct } from '../../act.ts'
import { Btn, Button } from '../../design/Button.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { hide, showAt } from '../../design/pop.ts'
import { TONE } from '../../design/tone.ts'
import { focusBlock } from '../../deskTime.ts'
import { api, useNow } from '../../lib.ts'
import { useAlerts } from '../../live.ts'
import { short } from '../../time.ts'
import { SOURCE_ICON, iconByName } from './alertIcons.ts'
import { useSignal } from '../../signals.ts'
import { saySignal } from '../../../shared/signals.ts'
import { countsOf, groupsOf, startFilter, type Filter, type Group, type Line } from './alertRows.ts'
import { NavParts } from './Rail.tsx'
import { setNotify, useNotifier, usePermission, usePrefs, writePrefs } from './notify.ts'
import { CODES_MATCH } from '../../settings/codes.ts'
import { decideJoin, useJoins } from '../../settings/joins.ts'
import type { SettingsTab } from '../../settings/shared.ts'

/** Marks alerts seen: the ones named, or all of them. */
type Seen = (keys?: string[]) => void
/** A row that is a button with no look of its own (its fill comes from the row it is in). */
const RowButton = (p: Omit<Parameters<typeof Btn>[0], 'variant'>) => <Btn variant="bare" {...p} />

/** The rail's button: a bell; the number is the alerts to look at, a quiet dot says there is more unseen. */
export function AlertsButton({ pop, side }: { pop: RefObject<HTMLDivElement | null>; side: boolean }) {
  const needs = useSignal('alerts') ?? 0,
    other = useSignal('alerts-unseen') ?? 0,
    held = focusBlock() // in a focus block the alerts wait, faded, until it ends
  const tip =
    [needs && saySignal('alerts', needs), other && saySignal('alerts-unseen', other)].filter(Boolean).join(', ') ||
    'Alerts: nothing new'
  return (
    <Button
      variant="ghost"
      label="Alerts"
      tip={side ? undefined : tip}
      tipSide="right"
      keys={side ? undefined : K.goAlerts}
      data-alerts-button
      aria-haspopup="dialog"
      onClick={(e) => {
        const p = pop.current
        if (!p) return
        if (p.matches(':popover-open')) hide(p)
        else showAt(p, e.currentTarget, { side: 'right', align: 'end' })
      }}
      className={`nav-item ${held ? 'opacity-40' : ''}`}
    >
      <NavParts
        icon={Bell}
        label="Alerts"
        signal={{ name: 'alerts' }}
        dot={needs === 0 && other > 0}
        keys={K.goAlerts}
      />
    </Button>
  )
}

/** Who did it: their avatar, or their kind's icon, and the name. */
function Who({ s, fresh }: { s: Line['source']; fresh: boolean }) {
  const Icon = SOURCE_ICON[s.kind]
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {s.avatar ? (
        <img src={s.avatar} alt="" className="size-4 shrink-0 rounded-full bg-fill" />
      ) : (
        <Icon aria-hidden className="size-3.5 shrink-0 text-fg-3" />
      )}
      <span className={`truncate font-medium ${fresh ? 'text-fg-1' : 'text-fg-3'}`}>{s.name}</span>
    </span>
  )
}

/** The machine an alert says is asking to join, while it still waits: its code is what you compare before you approve. */
function useAsk(a: Alert, l: Line) {
  const asks = l.action === 'machine-asks' && l.fresh
  const id = a.target.replace(/^join-/, '')
  // (staleTime 0: a new alert's row asks again, as the list kept from an earlier one hasn't this machine in it)
  return useJoins({ enabled: asks, staleTime: 0 }).data?.joins.find((j) => asks && j.id === id)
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
  const ask = useAsk(a, l)
  const deny = useAct((id: string) => decideJoin(id, false), { onDone: () => seen([a.key]) })
  if (a.kind !== 'system' || !l.fresh) return null
  // (no code to compare, as the ask is over or can't be read: nothing here lets a machine in)
  if (l.action === 'machine-asks')
    return ask ? (
      <span className="arow-act">
        {/* (these lie over the end of the row's words, where the code is: said again beside them) */}
        <span aria-hidden className="text-small whitespace-nowrap text-fg-1">
          code {ask.code}
        </span>
        <Button variant="ghost" size="sm" tone="danger" act={deny} onClick={() => void deny.run(ask.id)}>
          Deny
        </Button>
        <Confirm
          variant="quiet"
          size="sm"
          confirm={CODES_MATCH}
          detail={`Only if the screen of ${ask.name} shows ${ask.code}: it gets the machine key and your shared keys.`}
          // (seen as part of it: once answered the ask is gone, and this button with it, before its onDone)
          run={() => decideJoin(ask.id, true).then(() => seen([a.key]))}
        >
          Approve
        </Confirm>
      </span>
    ) : null
  const go =
    l.action === 'signin-broken'
      ? { label: 'Sign in', tab: 'connections' as const }
      : l.action === 'update-available'
        ? { label: 'Update', tab: 'machines' as const }
        : undefined
  return go ? (
    <span className="arow-act">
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
    a = g.alert,
    code = useAsk(a, l)?.code,
    detail = code ? [l.detail, `code ${code}`].filter(Boolean).join(' · ') : l.detail
  return (
    <div className="row-wash arow-wrap rounded-ctl">
      <RowButton
        data-row
        data-alert={a.key}
        onClick={open}
        className="arow h-8 w-full px-2 text-left text-small outline-none"
      >
        {/* one column grid for every row (tone | who | words | ref | age): a group's line draws its tone a size
            smaller in the same column, so its words stay on the top level's edge */}
        <span className="flex size-4 items-center justify-center">
          <Icon
            aria-hidden
            className={`${sub ? 'size-3' : 'size-3.5'} ${l.fresh ? TONE[statusTone(l)].text : 'text-fg-4'}`}
          />
        </span>
        <Who s={l.source} fresh={l.fresh} />
        <span className="min-w-0 truncate">
          <span className={l.fresh ? 'text-fg-1' : 'text-fg-3'}>{l.words}</span>
          {detail && (
            <span className="text-fg-3">
              <span aria-hidden className="px-1 text-fg-4">
                ·
              </span>
              {detail}
            </span>
          )}
        </span>
        <span className="truncate text-right font-mono text-micro text-fg-3">
          {!sub && a.kind !== 'system' ? a.label : ''}
        </span>
        <span className="text-right text-micro tabular-nums text-fg-3">{short(l.at, now)}</span>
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
  const worst =
    g.lines.find((l) => l.tone === 'you') ??
    g.lines.find((l) => statusTone(l) === 'fail') ??
    g.lines.find((l) => l.tone === 'warn') ??
    g.lines[0]
  const Icon = iconByName(worst.icon),
    rest = g.lines.slice(g.shown.length)
  return (
    <div role="group" aria-label={a.title}>
      <RowButton
        data-row
        data-alert={a.key}
        onClick={open}
        className="row-wash arow h-8 w-full rounded-ctl px-2 text-left text-small outline-none"
      >
        <span className="flex size-4 items-center justify-center">
          <Icon aria-hidden className={`size-3.5 ${TONE[statusTone(worst)].text}`} />
        </span>
        {/* the title starts on the source column's edge and runs through the words' */}
        <span className="arow-title min-w-0 truncate font-medium text-fg-1">{a.title}</span>
        <span className="truncate text-right font-mono text-micro text-fg-3">{a.label}</span>
        <span className="text-right text-micro tabular-nums text-fg-3">{short(g.at, now)}</span>
      </RowButton>
      <div>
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
              className="w-full justify-start pl-8 text-fg-3"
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
  },
  off: {
    icon: BellOff,
    cls: '',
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
} as const satisfies Record<string, { icon: LucideIcon; cls: string; tip?: string }>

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
      tip={'tip' in S ? S.tip : undefined} // only what stops it: the browser blocks it, or can't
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
  return (
    <div
      ref={pop}
      popover="auto"
      role="dialog"
      aria-label="Alerts"
      onKeyDown={onKey}
      className="pop rail-pop alerts-pop hidden flex-col overflow-hidden rounded-card bg-surface-2 shadow-e2 open:flex"
    >
      {/* one 40px head: the name, the two lists (the bell's number is the count: not said again), notify, settings */}
      <header className="flex h-page-bar shrink-0 items-center gap-2 px-3">
        <h2 className="text-small font-semibold text-fg-1">Alerts</h2>
        <Segmented
          size="sm"
          as="tab"
          label="Show"
          value={filter}
          onChange={setPick}
          options={[
            { id: 'needs', label: 'Unread' },
            { id: 'all', label: 'All' },
          ]}
        />
        <span className="flex-1" />
        <NotifySwitch />
        <Menu variant="ghost" size="sm" icon={Ellipsis} label="Alert settings" side="bottom" align="end" items={menu} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5">
        <Slot
          hold={false}
          state={groups.length === 0 ? 'empty' : 'ready'}
          empty={
            <Empty
              icon={filter === 'needs' ? CheckCheck : Bell}
              title={filter === 'needs' ? 'No alert to look at' : 'Nothing yet'}
              className="min-h-32"
            />
          }
        >
          {groups.map((g) =>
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
          )}
        </Slot>
      </div>
    </div>
  )
}
/** An icon's place with nothing in it: a menu row that is off keeps its text where the on ones have a check. */
const Blank = (() => <span aria-hidden className="size-3.5 shrink-0" />) as unknown as LucideIcon
