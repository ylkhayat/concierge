// ⌘K: one overlay 640px wide at 12vh, a 48px search row, the entries
// in groups under 28px headings (Recent, Go to, Pull requests, Tickets, Commands), rows of 36px with the place's OWN
// icon, its name, a quiet hint and its keys as chips; the row you are on is a fill. A 32px foot says the keys. The
// input keeps the focus (a combobox): the rows are options, walked with the arrows. Look: shell.css (.cmdk*).
import { K } from '../design/shortcuts.ts'
import { CircleDot, Clock, GitPullRequest, Search, Zap, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Kbd } from '../design/Kbd.tsx'
import { isTyping, type PrView, type TicketView } from '../lib.ts'
import { rankEntries, type PaletteEntry } from './paletteRank.ts'
import type { SheetGroup } from '../design/shortcuts.ts'
import { ShortcutSheet } from './ShortcutSheet.tsx'
import type { Command } from './Palette.tsx'

type Entry = PaletteEntry & { icon: LucideIcon; keys?: string; run: () => void }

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
    localStorage.setItem(RECENT, JSON.stringify([key, ...recent().filter((k) => k !== key)].slice(0, 5)))
  } catch {
    /* private window */
  }
}

export function CommandPalette({
  prs,
  tickets,
  commands,
  sheet,
  onPr,
  onTicket,
}: {
  prs: PrView[]
  tickets: TicketView[]
  commands: Command[]
  sheet: () => SheetGroup[]
  onPr: (id: string) => void
  onTicket: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const [sheetOpen, setSheetOpen] = useState(false)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        if (dialog.current!.open) dialog.current!.close()
        else {
          setQ('')
          setAt(0)
          dialog.current!.showModal()
          input.current?.focus()
        }
      } else if (e.key === '?' && !isTyping(e) && !dialog.current!.open) {
        e.preventDefault()
        setSheetOpen(true)
      }
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])

  const all: Entry[] = [
    ...commands.map((c) => ({
      key: `c:${c.id}`,
      icon: c.icon ?? Zap,
      label: c.label,
      hint: c.hint,
      keys: c.keys,
      group: c.group ?? 'Commands',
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
      icon: CircleDot,
      ref: t.id,
      label: t.title,
      hint: t.state,
      group: 'Tickets',
      run: () => onTicket(t.id),
    })),
  ]
  const hits = rankEntries(all, q, recent()).map((e) =>
    e.group === 'Recent' && !e.key.startsWith('c:') ? { ...e, icon: Clock } : e,
  )
  const pick = (e?: Entry) => {
    if (!e) return
    remember(e.key)
    dialog.current!.close()
    e.run()
  }
  const optionId = (i: number) => `cmdk-${i}`

  return (
    <>
      <ShortcutSheet open={sheetOpen} onClose={() => setSheetOpen(false)} groups={sheetOpen ? sheet() : []} />
      <dialog
        ref={dialog}
        aria-label="Search or run a command"
        onClick={(e) => e.target === dialog.current && dialog.current!.close()}
        className="palette cmdk"
      >
        <label className="cmdk-input">
          <Search aria-hidden className="size-4 shrink-0 text-fg-4" />
          <input
            ref={input}
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="cmdk-list"
            aria-activedescendant={hits.length ? optionId(at) : undefined}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setAt(0)
            }}
            placeholder="Search or run a command"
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
              } else if (e.key === '?' && !q) {
                e.preventDefault()
                dialog.current!.close()
                setSheetOpen(true)
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-body text-fg-1 outline-none placeholder:text-fg-4"
          />
          <Kbd keys={K.dialogOut} className="shrink-0" />
        </label>
        <div id="cmdk-list" role="listbox" aria-label="Results" className="cmdk-list">
          {hits.map((e, i) => (
            <div key={`${e.group}:${e.key}`} role="presentation">
              {(i === 0 || hits[i - 1].group !== e.group) && (
                <p role="presentation" className="cmdk-head">
                  {e.group}
                </p>
              )}
              <div
                id={optionId(i)}
                role="option"
                aria-selected={i === at}
                onMouseMove={() => i !== at && setAt(i)}
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => pick(e)}
                ref={(el) => {
                  if (i === at) el?.scrollIntoView({ block: 'nearest' })
                }}
                className={`cmdk-row ${i === at ? 'sel text-fg-1' : 'text-fg-2'}`}
              >
                <e.icon aria-hidden className="size-4 shrink-0 text-fg-3" />
                {e.ref && <span className="w-16 shrink-0 truncate font-mono text-meta text-fg-4">{e.ref}</span>}
                {/* a PR or ticket gives its title the room; a command keeps its name whole and lets its hint be cut */}
                {e.ref ? (
                  <>
                    <span className="min-w-0 flex-1 truncate">{e.label}</span>
                    {e.hint && <span className="max-w-48 shrink-0 truncate text-meta text-fg-3">{e.hint}</span>}
                  </>
                ) : (
                  <>
                    <span className="shrink-0">{e.label}</span>
                    <span className="min-w-0 flex-1 truncate text-right text-meta text-fg-3">{e.hint}</span>
                  </>
                )}
                {e.keys && <Kbd keys={e.keys} className="shrink-0" />}
              </div>
            </div>
          ))}
          {!hits.length && (
            <p className="cmdk-none">
              Nothing matches. <span className="text-fg-4">Try an id like AC-1221 or #4729.</span>
            </p>
          )}
        </div>
        <footer className="cmdk-foot">
          <span className="cmdk-key">
            <Kbd keys={K.dialogMove} /> Move
          </span>
          <span className="cmdk-key">
            <Kbd keys={K.dialogOpen} /> Open
          </span>
          <span className="cmdk-key">
            <Kbd keys={K.help} /> Shortcuts
          </span>
        </footer>
      </dialog>
    </>
  )
}
