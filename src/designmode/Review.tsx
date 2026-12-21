// One PR's visuals: its screens before and after, through the lenses (changed, affected, all).
import { Dot } from '../design/Dot.tsx'
import {
  Check,
  ChevronRight,
  Crosshair,
  ExternalLink,
  Eye,
  EyeOff,
  Images,
  LayoutGrid,
  LayoutTemplate,
  MessageSquare,
  Square,
  Camera,
  Wand,
} from 'lucide-react'
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { Activity } from '../../server/runner.ts'
import type { Kind, Mark, Shot, VisualSet } from '../../server/visuals.ts'
import { api, designNow, enc } from '../lib.ts'
import '../next/views/views.css'
import { PageHead } from '../next/kit/PageHead.tsx'
import type { MenuItem } from '../design/Menu.tsx'
import { refresh, remember, useApi } from '../query.ts'
import { Md } from '../components/Md.tsx'
import { Tabs } from '../components/Tabs.tsx'
import { useAct } from '../act.ts'
import { Btn, Button, Why } from '../design/Button.tsx'
import { Tip } from '../design/Tip.tsx'
import {
  away,
  baselineKey,
  busy,
  PageLoading,
  shotUrl,
  useNarrow,
  standing,
  TONE,
  modeWord,
  KindChip,
  KIND_LABEL,
  type Toast,
  type Full,
} from './common.tsx'
import { Blueprint } from './Board.tsx'
import { Conversation, TalkButton } from './Conversation.tsx'
import { ago } from '../time.ts'
import { DesignDock, useShip } from '../next/design/DesignDock.tsx'

/** One PR's visuals: its screens before and after (one capture at a time, newest first), its switch, and the conversation. */
export function VisualsView({ id, feed, toast }: { id: string; feed: Activity[]; toast: Toast }) {
  const path = `/prs/${enc(id)}/visuals`
  // its task's state comes over the live stream (the server says this read and /visuals stale as a capture starts and ends)
  const q = useApi<Full>(path)
  const p = q.data
  const narrow = useNarrow(),
    [sheet, setSheet] = useState(false) // below a laptop the conversation is a sheet, opened from the header
  const [sha, setSha] = useState<string>()
  const set = p?.sets.find((s) => s.sha === sha) ?? p?.sets[0]
  // each control is its own write: the one pressed spins, ticks, or says why it failed beside it. The answer is the PR's
  // visuals as they now are (the same as the read), so the page shows it in that same moment
  const told = (msg?: (v: Full) => string | undefined) => ({
    onDone: (v: Full) => {
      remember(path, v)
      void refresh('/visuals')
      const m = msg?.(v)
      if (m) toast(m)
    },
  })
  // the new design: Stopped carries Undo (capture again); a stop is one slip of the pointer from "Capture now"
  const stop = useAct((): Promise<Full> => api(path, { cancel: true }), {
    onDone: (v: Full) => {
      remember(path, v)
      void refresh('/visuals')
      toast('Stopped', 'ok', designNow() === 'next' ? { undo: () => void capture.run() } : undefined)
    },
  })
  const capture = useAct(
    (): Promise<Full> => api(path, { capture: true }),
    told(() => 'Capturing its screens'),
  )
  const setting = useAct(
    (v: 'repo' | 'on' | 'off'): Promise<Full> =>
      api(path, { override: v === 'repo' ? null : v }).then((r: Full) => Object.assign(r, { asked: v })),
    told((r) => {
      const v = (r as Full & { asked?: string }).asked
      return v === 'repo'
        ? `Follows ${r.repo}: ${modeWord[r.mode]}`
        : v === 'on'
          ? 'Captured for every commit'
          : 'Not captured'
    }),
  )
  const say = useAct((text: string) => api(path, { say: text }), told())
  const nx = designNow() === 'next'
  // the new design: the box is the dock's (also while the PR is being read: the box does not go and come back)
  const ship = useShip<Full>(path, { onDone: (v) => remember(path, v) })
  const dockBox = nx && (
    <DesignDock kind="pr" id={id} ship={ship} stop={busy(p?.task) ? stop : undefined} toast={toast} />
  )
  // the new design, where the conversation is a sheet: its way in is in the header's menu, with a dot while the agent has said something you have not opened it for
  const talked = `design:talked:${id}`
  const said = feed.filter((a) => a.kind === 'text').length
  const [seen, setSeen] = useState(() => {
    try {
      return Number(localStorage.getItem(talked) ?? 0)
    } catch {
      return 0
    }
  })
  const openTalk = () => {
    setSheet(true)
    setSeen(said)
    try {
      localStorage.setItem(talked, String(said))
    } catch {
      /* private window */
    }
  }
  const unread = nx && narrow && said > seen
  if (!p)
    return (
      <>
        {dockBox}
        <PageLoading />
      </>
    )
  const s = standing(p, set?.sha)
  // the new design: one heading with the one primary; the switch, the way to GitHub and the rest are in its menu
  const more: MenuItem[] = [
    ...(narrow
      ? [
          {
            id: 'talk',
            label: 'Conversation',
            icon: MessageSquare,
            hint: unread ? 'New remarks' : undefined,
            onSelect: openTalk,
          } as MenuItem,
          { separator: true } as MenuItem,
        ]
      : []),
    {
      heading: `Captures for this PR: ${p.override === 'on' ? 'on, every commit' : p.override === 'off' ? 'off' : `like ${p.repo.split('/')[1]} (${p.mode})`}`,
    },
    ...(
      [
        ['repo', `Like its repository (${p.mode})`],
        ['on', 'On: every commit'],
        ['off', 'Off'],
      ] as const
    ).map(([v, label]): MenuItem => ({
      id: `set:${v}`,
      label,
      icon: (p.override ?? 'repo') === v ? Check : undefined,
      onSelect: () => void setting.run(v),
    })),
    { separator: true },
    {
      id: 'github',
      label: 'Open the PR on GitHub',
      icon: ExternalLink,
      onSelect: () => {
        window.open(p.url, '_blank', 'noopener')
      },
    },
  ]
  return (
    <div className={`flex h-full min-h-0 ${nx ? 'flat' : ''}`}>
      {dockBox}
      {nx && (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <PageHead
            wrap
            className="dm-head"
            name={
              <Tip text={p.title} side="bottom" align="start">
                <h1 className="truncate text-title font-semibold text-fg-1">{p.title}</h1>
              </Tip>
            }
            sub={`${p.repo.split('/')[1]}#${p.number}`}
            primary={
              <>
                {busy(p.task) ? (
                  <Btn variant="outline" size="sm" icon={Square} act={stop}>
                    Stop
                  </Btn>
                ) : (
                  <Btn variant="primary" size="sm" icon={Camera} act={capture} className="shrink-0 whitespace-nowrap">
                    Capture now
                  </Btn>
                )}
              </>
            }
            more={more}
            moreDot={unread}
            moreLabel={unread ? 'More about this PR (new remarks in the conversation)' : 'More about this PR'}
          />
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="space-y-3 px-pane-pad pb-6">
              {setting.error && <Why>{setting.error}</Why>}
              <p className="truncate text-meta text-fg-3">
                <Dot tone={s.tone} className="mr-1.5 inline-block align-middle" />
                {s.text}
                {p.ui?.is && ` · ${p.ui.why.charAt(0).toUpperCase() + p.ui.why.slice(1)}`}
              </p>
              {p.sets.length > 1 && (
                <Tabs
                  size="sm"
                  label="Capture"
                  value={set!.sha}
                  onChange={(x) => setSha(x)}
                  options={p.sets.slice(0, 6).map((x) => ({
                    id: x.sha,
                    label: `${x.sha.slice(0, 7)}${x.sha === p.headSha ? ' · latest' : ''}`,
                    title: new Date(x.at).toLocaleString(),
                  }))}
                />
              )}
              {set ? (
                <Impact key={set.sha} pr={p.id} set={set} />
              ) : (
                <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                  <Images className="size-6 text-fg-4" />
                  <p className="text-small text-fg-3">
                    {busy(p.task)
                      ? 'Its screens show here as soon as they are captured.'
                      : 'No screens yet. Capture now, or say below what to capture.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {!nx && (
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-5xl space-y-3 p-4 max-lg:pb-16">
            <header className="card px-4 py-3.5">
              <div className="flex flex-wrap items-start gap-3">
                {/* the title keeps a readable measure: the actions go under it before it is squeezed into a few words a line */}
                <div className="min-w-0 flex-1 basis-80">
                  <p className="text-meta text-fg-3">
                    {p.repo}#{p.number} · {p.author}
                    {p.tickets.length ? ` · ${p.tickets.join(', ')}` : ''}
                  </p>
                  <h2 className="text-title font-semibold text-fg-1">{p.title}</h2>
                  <p className={`mt-0.5 text-meta ${TONE[s.tone]}`}>{s.text}</p>
                  {p.ui?.is && (
                    <p className="text-meta text-fg-4" title={p.ui.files.join('\n')}>
                      {p.ui.why.charAt(0).toUpperCase() + p.ui.why.slice(1)}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Tabs
                    size="sm"
                    label="Visuals for this PR"
                    value={p.override ?? 'repo'}
                    onChange={(v) => void setting.run(v)}
                    options={[
                      { id: 'repo' as const, label: `Like its repository (${p.mode})` },
                      { id: 'on' as const, label: 'On' },
                      { id: 'off' as const, label: 'Off' },
                    ]}
                  />
                  <Why>{setting.error}</Why>
                  {busy(p.task) ? (
                    <Btn variant="outline" size="sm" icon={Square} act={stop}>
                      Stop
                    </Btn>
                  ) : (
                    <Btn variant="primary" size="sm" icon={Camera} act={capture}>
                      Capture now
                    </Btn>
                  )}
                  {narrow && <TalkButton narrow open={sheet} onClick={() => setSheet(true)} />}
                  <Tip text="Open the PR on GitHub">
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Open the PR on GitHub"
                      className="btn-ghost btn-sm inline-flex items-center gap-1"
                    >
                      <ExternalLink className="size-3.5" />
                    </a>
                  </Tip>
                </div>
              </div>
            </header>

            {p.sets.length > 1 && (
              <Tabs
                size="sm"
                label="Capture"
                value={set!.sha}
                onChange={(x) => setSha(x)}
                options={p.sets.slice(0, 6).map((x) => ({
                  id: x.sha,
                  label: `${x.sha.slice(0, 7)}${x.sha === p.headSha ? ' · latest' : ''}`,
                  title: new Date(x.at).toLocaleString(),
                }))}
              />
            )}
            {set?.source === 'app' && (
              <a
                href={`#${encodeURIComponent(baselineKey(p.repo))}`}
                className="card flex items-center gap-3 px-4 py-3 text-small transition-colors hover:bg-hover"
              >
                <Wand className="size-4 shrink-0 text-accent-text" />
                <span className="min-w-0 flex-1 text-fg-2">
                  <b className="font-medium text-fg-1">Captured from the running app.</b> Give {p.repo.split('/')[1]} a
                  Storybook and every component is captured on its own, in each state, from then on.
                </span>
                <span className="shrink-0 font-medium text-accent-text">Set it up</span>
              </a>
            )}
            {set ? (
              <Impact key={set.sha} pr={p.id} set={set} />
            ) : (
              <div className="card flex flex-col items-center gap-2 px-4 py-10 text-center">
                <Images className="size-6 text-fg-4" />
                <p className="text-small text-fg-3">
                  {busy(p.task)
                    ? 'Its screens show here as soon as they are captured.'
                    : 'No screens yet. Capture now, or say below what to capture.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
      {/* the new design, wide: a column of its own only once there is something said in it (the sheet is always one tap away) */}
      {(!nx || narrow || feed.length > 0 || busy(p.task)) && (
        <Conversation
          id={id}
          feed={feed}
          live={busy(p.task)}
          say={nx ? undefined : say}
          toast={toast}
          talk={{ open: sheet, onClose: () => setSheet(false) }}
        />
      )}
    </div>
  )
}

/** The marks layer: shown or not, for this browser (the eye in a capture's lens bar). */
export const MARKS_KEY = 'design:marks'
export function useMarks(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(MARKS_KEY) !== 'off'
    } catch {
      return true
    }
  })
  return [
    on,
    (v) => {
      setOn(v)
      try {
        localStorage.setItem(MARKS_KEY, v ? 'on' : 'off')
      } catch {
        /* private window */
      }
    },
  ]
}

/**
 * An image with its annotations: each changed part outlined in the accent, numbered, its words on hover, the focused
 * one lit and the others quiet. A mark is a way in: clicking it focuses that changed component.
 */
export function Marked({
  src,
  alt,
  marks,
  numbers,
  focus,
  onPart,
  compact,
}: {
  src: string
  alt: string
  marks: Mark[]
  numbers: Map<string, number>
  focus?: string
  onPart?: (part: string) => void
  compact?: boolean
}) {
  return (
    <span className="relative block overflow-hidden rounded-chip bg-surface-1 shadow-e1 ring-1 ring-line">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className={`block w-full ${compact ? 'max-h-72 object-contain object-left-top' : ''}`}
      />
      {marks.map((m, i) => {
        const n = m.part ? numbers.get(m.part) : undefined,
          lit = !focus || focus === m.part
        return (
          <Button
            variant="bare"
            key={i}
            type="button"
            onClick={(e) => {
              e.preventDefault()
              if (m.part) onPart?.(m.part)
            }}
            aria-label={[m.part, m.label].filter(Boolean).join(': ') || `Mark ${i + 1}`}
            style={{
              left: `${m.x}%`,
              top: `${m.y}%`,
              width: `${m.w}%`,
              height: `${m.h}%`,
              animationDelay: `${i * 60}ms`,
            }}
            className={`group/mark absolute animate-[mark-in_320ms_var(--ease-spring)_both] rounded-chip ring-1 transition-[box-shadow,background-color,opacity] duration-200 ${lit ? 'bg-accent/6 ring-accent/80' : 'opacity-40 ring-accent/50'} hover:bg-accent/12 hover:opacity-100`}
          >
            <span className="absolute -left-2.5 -top-2.5 flex size-5 items-center justify-center rounded-full bg-accent text-micro font-semibold text-on-accent shadow-e1 ring-2 ring-surface-1">
              {n ?? i + 1}
            </span>
            {m.label && (
              <span className="pointer-events-none absolute left-0 top-full z-10 mt-1.5 hidden w-max max-w-56 rounded-ctl bg-surface-2 px-2 py-1 text-left text-micro text-fg-1 shadow-e2 ring-1 ring-line group-hover/mark:block">
                <b className="font-semibold">{m.part}</b>
                {m.part ? ' · ' : ''}
                {m.label}
              </span>
            )}
          </Button>
        )
      })}
    </span>
  )
}

/** One capture's before and after, side by side (one alone when it is new or gone), each opening full size, its marks over it. */
export function ShotPair({
  pr,
  sha,
  shot,
  compact,
  marks = true,
  numbers = new Map(),
  focus,
  onPart,
}: {
  pr: string
  sha: string
  shot: Shot
  compact?: boolean
  marks?: boolean
  numbers?: Map<string, number>
  focus?: string
  onPart?: (part: string) => void
}) {
  const nx = designNow() === 'next'
  return (
    <div
      className={`grid min-w-0 ${nx ? 'overflow-hidden rounded-ctl' : 'gap-3'} ${shot.before && shot.after ? (nx ? 'sm:grid-cols-2 sm:divide-x sm:divide-line' : 'sm:grid-cols-2') : ''}`}
    >
      {(['before', 'after'] as const).map((side) =>
        shot[side] ? (
          <figure
            key={side}
            className={`min-w-0 ${nx ? 'bg-transparent' : 'rounded-ctl bg-fill/45 ring-1 ring-line/60'}`}
          >
            <figcaption className="flex items-center gap-2 px-3 pt-2.5 label text-fg-4">
              {/* a baseline's captures are all "new": the word says nothing there */}
              {side === 'before' ? 'Before' : shot.before ? 'After' : pr.startsWith('repo:') ? null : 'New'}
              {shot.viewport ? (
                <span className="min-w-0 truncate font-normal normal-case">
                  {shot.viewport}
                  {shot.width && !compact ? ` · ${shot.width}px` : ''}
                </span>
              ) : null}
              <Tip text="Open full size" side="bottom">
                <a
                  href={shotUrl(pr, sha, shot[side]!)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open full size"
                  className="ml-auto text-fg-4 hover:text-fg-1"
                >
                  <ExternalLink className="size-3" />
                </a>
              </Tip>
            </figcaption>
            <div className="p-3 pt-2">
              <Marked
                src={shotUrl(pr, sha, shot[side]!)}
                alt={`${shot.name}, ${side}`}
                compact={compact}
                numbers={numbers}
                focus={focus}
                onPart={onPart}
                marks={marks ? (shot.marks ?? []).filter((m) => (m.side ?? 'after') === side) : []}
              />
            </div>
          </figure>
        ) : null,
      )}
    </div>
  )
}

/**
 * The lens switch: one accent pill that glides to the lens you pick (the rail's own motion), each lens with its count.
 * Keys ← and → move between them.
 */
export function LensSwitch<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T
  onChange: (v: T) => void
  options: { id: T; label: string; count?: number; icon: typeof Crosshair }[]
}) {
  const box = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ left: number; width: number }>()
  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-lens="${value}"]`)
    if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth })
  }, [value, options.length])
  const move = (d: number) => {
    const i = options.findIndex((o) => o.id === value)
    const n = options[(i + d + options.length) % options.length]
    if (n) onChange(n.id)
  }
  return (
    <div
      ref={box}
      role="tablist"
      aria-label="Lens"
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') move(1)
        if (e.key === 'ArrowLeft') move(-1)
      }}
      className="relative inline-flex rounded-panel bg-fill/70 p-1 ring-1 ring-line"
    >
      <span
        aria-hidden
        className="sel pointer-events-none absolute inset-y-1 rounded-ctl shadow-e1 transition-[left,width,opacity] duration-300 ease-spring"
        style={{ left: pill?.left, width: pill?.width, opacity: pill ? 1 : 0 }}
      />
      {options.map((o) => (
        <Button
          variant="bare"
          key={o.id}
          data-lens={o.id}
          role="tab"
          aria-selected={value === o.id}
          tabIndex={value === o.id ? 0 : -1}
          onClick={() => onChange(o.id)}
          className={`relative z-10 inline-flex items-center gap-1.5 rounded-ctl px-3 py-1.5 text-small font-medium transition-colors duration-200 ${value === o.id ? 'text-accent-text' : 'text-fg-3 hover:text-fg-1'}`}
        >
          <o.icon className="size-3.5" />
          {o.label}
          {o.count !== undefined && (
            <span className={`tabular-nums text-micro ${value === o.id ? 'text-accent-text/80' : 'text-fg-4'}`}>
              {o.count}
            </span>
          )}
        </Button>
      ))}
    </div>
  )
}

/** Every capture as it came, one after the other: the whole set, for a capture made before the lenses. */
export function Gallery({ pr, set }: { pr: string; set: VisualSet }) {
  return (
    <div className="space-y-3">
      {set.shots.map((s) => (
        <section key={`${s.name}:${s.viewport ?? ''}`} className="card overflow-hidden">
          <header className="flex flex-wrap items-baseline gap-2 border-b border-line px-4 py-2">
            <h3 className="text-small font-semibold text-fg-1">{s.name}</h3>
            {s.note && <p className="min-w-0 flex-1 text-meta text-fg-3">{s.note}</p>}
          </header>
          <div className="p-4">
            <ShotPair pr={pr} sha={set.sha} shot={s} />
          </div>
        </section>
      ))}
    </div>
  )
}

/**
 * A capture through two lenses. Changed: each component the PR edits, in focus. Affected: where those changes show,
 * the components, layouts and screens that use them, each with the changed ones that reach it. A changed component
 * focuses the affected lens on itself.
 */
export function Impact({ pr, set, noBoard }: { pr: string; set: VisualSet; noBoard?: boolean }) {
  const im = set.impact
  const lensed = !!im || set.shots.some((x) => x.lens)
  type Lens = 'board' | 'changed' | 'affected' | 'all'
  const ORDER: Lens[] = ['board', 'changed', 'affected', 'all']
  const screens = noBoard ? [] : set.shots.filter((x) => x.domain && (x.after ?? x.before)) // the board: whole screens, by domain and step (a baseline shows its own, as its page)
  const [lens, setLensNow] = useState<Lens>(screens.length ? 'board' : lensed ? 'changed' : 'all')
  const [from, setFrom] = useState(1) // the side the next lens slides in from
  const setLens = (l: Lens) => {
    setFrom(ORDER.indexOf(l) >= ORDER.indexOf(lens) ? 1 : -1)
    setLensNow(l)
  }
  const [focus, setFocus] = useState<string>()
  const [marks, setMarks] = useMarks()
  const changed =
    im?.changed ??
    [...new Set(set.shots.filter((x) => x.lens === 'changed' && x.part).map((x) => x.part!))].map((name) => ({
      name,
      file: '',
      kind: 'component' as Kind,
    }))
  const affected = im?.affected ?? []
  const shotsOf = (name: string, l: 'changed' | 'affected') =>
    set.shots.filter((x) => x.part === name && (x.lens ?? 'affected') === l)
  const usedIn = (name: string) => affected.filter((a) => a.via.includes(name))
  const shown = focus ? usedIn(focus) : affected
  // every changed component keeps one number, on every image and in every list: the same 3 is the same component
  const numbers = new Map(changed.map((c, i) => [c.name, i + 1]))
  const toPart = (part: string) => {
    setFocus(part)
    if (lens === 'changed') setLens('affected')
  }
  const marked = set.shots.some((x) => x.marks?.length)
  return (
    <div className="space-y-3">
      {set.summary && (
        <div className="card dm-summary px-4 py-3 text-small text-fg-2">
          <Md text={set.summary} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!noBoard && (
          <LensSwitch
            value={lens}
            onChange={setLens}
            options={[
              ...(screens.length
                ? [{ id: 'board' as const, label: 'Map', count: screens.length, icon: LayoutGrid }]
                : []),
              ...(lensed
                ? [
                    { id: 'changed' as const, label: 'Changed', count: changed.length, icon: Crosshair },
                    { id: 'affected' as const, label: 'Affected', count: affected.length, icon: LayoutTemplate },
                  ]
                : []),
              { id: 'all' as const, label: 'All', count: set.shots.length, icon: Images },
            ]}
          />
        )}
        {marked && lens !== 'board' && (
          <Button
            variant="bare"
            onClick={() => setMarks(!marks)}
            aria-pressed={marks}
            tip={marks ? 'Hide the annotations' : 'Show where each change sits'}
            className={`inline-flex items-center gap-1.5 rounded-ctl px-2 py-1 text-meta font-medium transition-colors ${marks ? 'text-accent-text' : 'text-fg-3 hover:text-fg-1'}`}
          >
            {marks ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}Marks
          </Button>
        )}
        {!noBoard && (
          <span className="ml-auto text-meta text-fg-4">
            from {set.source === 'storybook' ? 'its Storybook stories' : 'the running app'} · {ago(set.at)}
          </span>
        )}
      </div>
      {/* each lens slides in from its side; the key restarts the motion on every switch */}
      <div
        key={lens}
        style={{ '--lens-from': from } as CSSProperties}
        className="animate-[lens-in_280ms_var(--ease-snappy)_both]"
      >
        {lens === 'changed' && (
          <div className={`grid items-start gap-3 ${designNow() === 'next' ? 'dm-grid' : 'xl:grid-cols-2'}`}>
            {!changed.length && (
              <p className="card px-4 py-3 text-small text-fg-3">
                The capture named no changed component. Ask in the conversation to capture them in focus.
              </p>
            )}
            {changed.map((c) => {
              const shots = shotsOf(c.name, 'changed'),
                users = usedIn(c.name)
              return (
                <section key={c.name} className="card overflow-hidden">
                  <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
                    <span className="flex size-5 items-center justify-center rounded-full bg-accent text-micro font-semibold text-on-accent">
                      {numbers.get(c.name)}
                    </span>
                    <h3 className="text-small font-semibold text-fg-1">{c.name}</h3>
                    <KindChip kind={c.kind} />
                    {users.length > 0 && (
                      <Button
                        variant="bare"
                        onClick={() => {
                          setFocus(c.name)
                          setLens('affected')
                        }}
                        className="ml-auto text-meta font-medium text-accent-text hover:underline"
                      >
                        Used in {users.length}
                      </Button>
                    )}
                    {c.file && (
                      <p className="w-full truncate font-mono text-micro text-fg-4" title={c.file}>
                        {c.file}
                      </p>
                    )}
                  </header>
                  {shots.length ? (
                    [
                      ...shots.reduce(
                        (m, x) => m.set(x.name, [...(m.get(x.name) ?? []), x]),
                        new Map<string, Shot[]>(),
                      ),
                    ].map(([name, xs]) => {
                      const state = name.startsWith(`${c.name} · `) ? name.slice(c.name.length + 3) : name,
                        note = xs.find((x) => x.note)?.note
                      const widths = [...xs].sort((a, b) => (a.width ?? 0) - (b.width ?? 0)),
                        beside = widths.length === 2 && !widths.some((x) => x.before && x.after)
                      return (
                        <div key={name} className="px-4 pb-4 pt-3">
                          <p className="mb-2 text-meta text-fg-3">
                            <span className="font-medium text-fg-1">{state}</span>
                            {note ? ` · ${note}` : ''}
                          </p>
                          <div
                            className={`grid items-start gap-3 ${beside ? 'grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]' : ''}`}
                          >
                            {widths.map((x) => (
                              <ShotPair
                                key={x.viewport ?? ''}
                                pr={pr}
                                sha={set.sha}
                                shot={x}
                                compact
                                marks={marks}
                                numbers={numbers}
                                onPart={toPart}
                              />
                            ))}
                          </div>
                        </div>
                      )
                    })
                  ) : (
                    <p className="px-4 py-3 text-meta text-fg-3">
                      Not captured on its own: see where it shows under Affected.
                    </p>
                  )}
                </section>
              )
            })}
          </div>
        )}

        {lens === 'affected' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Focus on a changed component">
              <span className="text-meta text-fg-3">Reached by</span>
              <Button
                variant="bare"
                onClick={() => setFocus(undefined)}
                aria-pressed={!focus}
                className={`rounded-full px-2 py-0.5 text-meta ring-1 ${!focus ? 'bg-accent/10 text-accent-text ring-accent/30' : 'text-fg-3 ring-line hover:text-fg-1'}`}
              >
                Any change
              </Button>
              {changed.map((c) => (
                <Button
                  variant="bare"
                  key={c.name}
                  onClick={() => setFocus(focus === c.name ? undefined : c.name)}
                  aria-pressed={focus === c.name}
                  className={`inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 text-meta ring-1 transition-colors ${focus === c.name ? 'bg-accent/10 text-accent-text ring-accent/30' : 'text-fg-3 ring-line hover:text-fg-1'}`}
                >
                  <span
                    className={`flex size-4 items-center justify-center rounded-full text-micro font-semibold ${focus === c.name ? 'bg-accent text-on-accent' : 'bg-fill text-fg-2'}`}
                  >
                    {numbers.get(c.name)}
                  </span>
                  {c.name}
                  <span className="text-fg-4">{usedIn(c.name).length}</span>
                </Button>
              ))}
            </div>
            {!shown.length && (
              <p className="card px-4 py-3 text-small text-fg-3">
                {focus
                  ? `Nothing else uses ${focus}.`
                  : 'The changes stay inside the changed components: nothing else uses them.'}
              </p>
            )}
            {(['layout', 'screen', 'component'] as Kind[]).map((k) => {
              const rows = shown
                .filter((a) => a.kind === k)
                .sort((a, b) => a.depth - b.depth || a.name.localeCompare(b.name))
              if (!rows.length) return null
              return (
                <section key={k} className="space-y-2">
                  <h3 className="label px-0.5 text-fg-4">
                    {KIND_LABEL[k]}s · {rows.length}
                  </h3>
                  {rows.map((a) => {
                    const shots = shotsOf(a.name, 'affected')
                    return (
                      <details
                        key={a.file}
                        className="card group/aff overflow-hidden"
                        open={shots.length > 0 && rows.length <= 3}
                      >
                        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-2.5 hover:bg-hover">
                          <ChevronRight className="size-3.5 text-fg-4 transition-transform group-open/aff:rotate-90" />
                          <span className="text-small font-medium text-fg-1">{a.name}</span>
                          <span className="text-meta text-fg-3">{away(a.depth)}</span>
                          <span className="flex flex-wrap gap-1">
                            {a.via.map((v) => (
                              <span
                                key={v}
                                className={`inline-flex items-center gap-1 rounded-full py-px pl-0.5 pr-1.5 text-micro ring-1 ${v === focus ? 'bg-accent/10 text-accent-text ring-accent/30' : 'text-fg-3 ring-line'}`}
                              >
                                <span
                                  className={`flex size-3.5 items-center justify-center rounded-full font-semibold ${v === focus ? 'bg-accent text-on-accent' : 'bg-fill text-fg-2'}`}
                                >
                                  {numbers.get(v)}
                                </span>
                                {v}
                              </span>
                            ))}
                          </span>
                          <span className="ml-auto flex items-center gap-1 text-micro text-fg-4">
                            {shots.length ? (
                              <>
                                <Images className="size-3" />
                                {shots.length}
                              </>
                            ) : (
                              'not captured'
                            )}
                          </span>
                          <span className="w-full truncate font-mono text-micro text-fg-4" title={a.file}>
                            {a.file}
                          </span>
                        </summary>
                        {shots.map((x) => (
                          <div key={`${x.name}:${x.viewport ?? ''}`} className="border-t border-line">
                            {x.note && <p className="px-4 pt-2 text-meta text-fg-3">{x.note}</p>}
                            <div className="px-4 pb-4 pt-2">
                              <ShotPair
                                pr={pr}
                                sha={set.sha}
                                shot={x}
                                marks={marks}
                                numbers={numbers}
                                focus={focus}
                                onPart={setFocus}
                              />
                            </div>
                          </div>
                        ))}
                        {!shots.length && (
                          <p className="border-t border-line px-4 py-2.5 text-meta text-fg-3">
                            Not captured. Ask for it in the conversation: “capture {a.name}”.
                          </p>
                        )}
                      </details>
                    )
                  })}
                </section>
              )
            })}
          </div>
        )}

        {lens === 'board' && (
          <Blueprint
            pr={pr}
            set={set}
            screens={screens}
            parts={changed}
            numbers={numbers}
            onStates={() => setLens('changed')}
          />
        )}
        {lens === 'all' && <Gallery pr={pr} set={set} />}
      </div>
    </div>
  )
}
