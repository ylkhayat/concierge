import { Clock, CornerDownLeft, GitPullRequest, Keyboard, ListTodo, Search, Zap, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isTyping, type PrView, type TicketView } from '../lib.ts'
import { CommandPalette } from './CommandPalette.tsx'
import { score } from './paletteRank.ts'
import type { SheetGroup } from './ShortcutSheet.tsx'

/** A row of ⌘K. The new design draws `icon`, `keys` and `group` (Go to or Commands); the old one only the words. */
export type Command = {
  id: string
  label: string
  hint?: string
  icon?: LucideIcon
  keys?: string
  group?: 'Go to' | 'Commands'
  run: () => void
}
type Entry = {
  key: string
  icon: typeof Search
  ref?: string
  label: string
  hint?: string
  group: string
  run: () => void
}

const RECENT = 'palette:recent'
const recent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[]
  } catch {
    return []
  }
}
const remember = (key: string) => {
  try {
    localStorage.setItem(RECENT, JSON.stringify([key, ...recent().filter((k) => k !== key)].slice(0, 6)))
  } catch {
    /* private window */
  }
}

type Props = {
  keys: [string, string][] // every key the app answers to (shortcuts.ts), for the old design's ? sheet
  sheet?: SheetGroup[] // the new design's ? sheet, in groups: it has its own palette (CommandPalette.tsx)
  prs: PrView[]
  tickets: TicketView[]
  commands: Command[]
  onPr: (id: string) => void
  onTicket: (id: string) => void
}
export function Palette(p: Props) {
  return p.sheet ? <CommandPalette {...p} sheet={p.sheet} /> : <OldPalette {...p} />
}

/**
 * ⌘K: jump to any PR or ticket, or run a command, by typing a few letters of it; with nothing typed, what you opened
 * last and the commands. Every word typed must appear in the entry (number, id, title, repo), in any order. ? lists
 * every shortcut.
 */
function OldPalette({ prs, tickets, commands, keys: allKeys, onPr, onTicket }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const [sheet, setSheet] = useState(false) // the shortcut sheet, opened by ?: its box stays empty
  useEffect(() => {
    const show = (text: string, keys = false) => {
      setQ(text)
      setSheet(keys)
      setAt(0)
      dialog.current!.showModal()
    }
    const k = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        if (dialog.current!.open) dialog.current!.close()
        else show('')
      } else if (e.key === '?' && !isTyping(e) && !dialog.current!.open) {
        e.preventDefault()
        show('', true)
      }
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])

  const all: Entry[] = [
    ...commands.map((c) => ({
      key: `c:${c.id}`,
      icon: Zap,
      label: c.label,
      hint: c.hint,
      group: 'Commands',
      run: c.run,
    })),
    ...prs
      .filter((p) => !p.closed)
      .map((p) => ({
        key: p.id,
        icon: GitPullRequest,
        ref: `#${p.number}`,
        label: p.title,
        hint: `${p.repo.split('/')[1]} · ${p.mine ? 'yours' : p.author.login}`,
        group: 'Pull requests',
        run: () => onPr(p.id),
      })),
    ...tickets.map((t) => ({
      key: t.id,
      icon: ListTodo,
      ref: t.id,
      label: t.title,
      hint: t.state,
      group: 'Tickets',
      run: () => onTicket(t.id),
    })),
  ]
  const keys = sheet || q.trimStart().startsWith('?')
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const hits: Entry[] = keys
    ? []
    : words.length
      ? all
          .map((e) => [e, score(e, words)] as const)
          .filter(([, s]) => s > 0)
          .sort((a, b) => b[1] - a[1])
          .map(([e]) => e)
          .slice(0, 50)
      : // nothing typed: what you opened last, then the commands
        [
          ...recent()
            .map((k) => all.find((e) => e.key === k))
            .filter((e): e is Entry => !!e)
            .map((e) => ({ ...e, group: 'Recent', icon: e.icon === Zap ? Zap : Clock })),
          ...all.filter((e) => e.group === 'Commands'),
        ]
  // ranked results can alternate between kinds: then no headings (they would repeat), and each row ends in its kind
  const mixed =
    new Set(hits.map((h) => h.group)).size < hits.filter((e, i) => i === 0 || hits[i - 1].group !== e.group).length
  const KIND: Record<string, string> = { 'Pull requests': 'PR', Tickets: 'Ticket', Commands: 'Command' }
  const pick = (e?: Entry) => {
    if (!e) return
    remember(e.key)
    dialog.current!.close()
    e.run()
  }

  return (
    <dialog
      ref={dialog}
      onClick={(e) => e.target === dialog.current && dialog.current!.close()}
      className="palette m-auto mt-[calc(12vh/var(--z))] w-[min(640px,calc(100vw/var(--z)-32px))] overflow-hidden rounded-card bg-surface-1 p-0 text-fg-1 shadow-e3 backdrop:bg-zinc-950/30 backdrop:backdrop-blur-[2px]"
    >
      <label className="flex items-center gap-2.5 border-b border-line px-4 py-3">
        {keys ? <Keyboard className="size-4 text-fg-4" /> : <Search className="size-4 text-fg-4" />}
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setSheet(false)
            setAt(0)
          }}
          placeholder="Jump to a PR or ticket, or run a command… (? for shortcuts)"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setAt((i) => Math.min(i + 1, hits.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setAt((i) => Math.max(i - 1, 0))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              pick(hits[at])
            }
          }}
          className="w-full bg-transparent text-reading outline-none placeholder:text-fg-4"
        />
        <kbd className="rounded-chip border border-line px-1.5 font-sans text-micro text-fg-4">esc</kbd>
      </label>
      {keys ? (
        <dl className="grid max-h-[calc(55vh/var(--z))] grid-cols-[auto_1fr] gap-x-6 gap-y-2 overflow-y-auto px-5 py-4 text-body">
          {allKeys
            .flatMap(([k, what]) => {
              // "g r · g e" for "Review, Ship": one row a key, so each key sits beside its own name
              const ks = k.split(' · '),
                ws = what.split(', ')
              return ks.length > 1 && ks.length === ws.length
                ? ks.map((x, i) => [x, ws[i]] as const)
                : [[k, what] as const]
            })
            .map(([k, what]) => [
              <dt key={`k${k}`} className="text-right">
                <kbd className="rounded-chip bg-hover px-1.5 py-0.5 font-sans text-small text-fg-1 ring-1 ring-line">
                  {k}
                </kbd>
              </dt>,
              <dd key={`d${k}`} className="text-fg-2">
                {what}
              </dd>,
            ])}
        </dl>
      ) : (
        <ul className="max-h-[calc(50vh/var(--z))] overflow-y-auto p-1.5">
          {hits.map((e, i) => (
            <li key={`${e.group}:${e.key}`}>
              {!mixed && (i === 0 || hits[i - 1].group !== e.group) && (
                <p className="px-3 pb-1 pt-2 text-meta font-medium text-fg-4">{e.group}</p>
              )}
              <button
                onMouseMove={() => setAt(i)}
                onClick={() => pick(e)}
                ref={(el) => {
                  if (i === at) el?.scrollIntoView({ block: 'nearest' })
                }}
                className={`flex w-full items-center gap-2.5 rounded-ctl px-3 py-2 text-left text-body ${i === at ? 'sel text-fg-1' : 'text-fg-2'}`}
              >
                <e.icon className="size-4 shrink-0 text-fg-4" />
                {e.ref && <span className="shrink-0 text-small tabular-nums text-fg-4">{e.ref}</span>}
                {/* a PR or ticket gives its title the room; a command keeps its name whole and lets its hint be cut */}
                <span className={e.ref ? 'min-w-0 flex-1 truncate' : 'shrink-0'}>{e.label}</span>
                {!e.ref && !e.hint && <span className="flex-1" />}
                {e.hint && (
                  <span
                    className={
                      e.ref ? 'shrink-0 text-meta text-fg-4' : 'min-w-0 flex-1 truncate text-right text-meta text-fg-4'
                    }
                  >
                    {e.hint}
                  </span>
                )}
                {mixed && KIND[e.group] && (
                  <span className="w-12 shrink-0 text-right text-micro text-fg-4">{KIND[e.group]}</span>
                )}
                {i === at && <CornerDownLeft className="size-3.5 shrink-0 text-fg-4" />}
              </button>
            </li>
          ))}
          {!hits.length && (
            <li className="px-3 py-6 text-center text-body text-fg-3">
              Nothing matches. <span className="text-fg-4">Try an id like AC-1221 or #4729.</span>
            </li>
          )}
        </ul>
      )}
    </dialog>
  )
}
