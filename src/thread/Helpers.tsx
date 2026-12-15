// The stack agent's helpers, live, at the end of its feed: one chip per helper (working ones first, the finished ones
// folded behind a count), and a click opens that helper's own terminal: what it says, runs and gets back, as it
// happens (server/background.ts keeps its newest lines from the run's stream). None: nothing shows. One: it is open.
import { ChevronRight, SquareTerminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { HelperLine } from '../../server/background.ts'
import { useApi } from '../query.ts'

type H = {
  id: string
  what: string
  at: string
  endedAt?: string
  state: 'working' | 'done'
  last?: HelperLine
  lines: number
  summary?: string
}
const label = (h: H) => h.what.match(/#\d+/)?.[0] ?? (h.what.length > 24 ? `${h.what.slice(0, 24)}…` : h.what)
const ago = (at: string, to?: string) => {
  const s = Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(at)) / 1000))
  return s < 60
    ? `${s}s`
    : s < 3600
      ? `${Math.floor(s / 60)}m`
      : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

export function Helpers({ run, live }: { run: string; live: boolean }) {
  const list = useApi<{ helpers: H[] }>(`/exec/${run}/helpers`, { refetchInterval: live ? 3000 : false })
  const all = list.data?.helpers ?? []
  const [open, setOpen] = useState<string>()
  const [showDone, setShowDone] = useState(false)
  if (!all.length) return null
  const working = all.filter((h) => h.state === 'working'),
    done = all.filter((h) => h.state === 'done')
  const shown = open ?? (working.length === 1 && all.length === 1 ? all[0].id : undefined)
  const chip = (h: H) => (
    <button
      key={h.id}
      onClick={() => setOpen(shown === h.id ? undefined : h.id)}
      aria-expanded={shown === h.id}
      title={`${h.what}${h.last ? `\n${h.last.text}` : ''}${h.summary ? `\n${h.summary}` : ''}`}
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-micro ring-1 transition-colors ${shown === h.id ? 'bg-accent-soft text-accent-text ring-accent/40' : `bg-surface-2 ring-line hover:text-fg-1 ${h.state === 'done' ? 'text-fg-4' : 'text-fg-2'}`}`}
    >
      <span className={`size-1.5 rounded-full ${h.state === 'working' ? 'animate-pulse bg-run' : 'bg-ok'}`} />
      {label(h)}
      <span className="text-fg-4">{ago(h.at, h.endedAt)}</span>
    </button>
  )
  const current = all.find((h) => h.id === shown)
  // nothing working and none open: one quiet line, the finished ones behind it
  if (!working.length && !showDone && !current)
    return (
      <button
        onClick={() => setShowDone(true)}
        className="mt-3 inline-flex items-center gap-1.5 text-meta text-fg-3 hover:text-fg-1"
      >
        <SquareTerminal className="size-3.5" />
        Helpers · {done.length} done
        <ChevronRight className="size-3" />
      </button>
    )
  return (
    <section className="mt-3 flex flex-col gap-2 rounded-ctl bg-surface-1 p-2.5 ring-1 ring-line">
      <p className="flex items-center gap-1.5 text-meta text-fg-3">
        <SquareTerminal className="size-3.5" />
        Helpers
        <span className="text-fg-4">
          · {working.length} working{done.length ? ` · ${done.length} done` : ''}
        </span>
      </p>
      <div className="flex flex-wrap gap-1">
        {working.map(chip)}
        {done.length > 0 &&
          (showDone ? (
            done.map(chip)
          ) : (
            <button
              onClick={() => setShowDone(true)}
              className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-micro text-fg-3 hover:text-fg-1"
            >
              {done.length} done
              <ChevronRight className="size-3" />
            </button>
          ))}
      </div>
      {current && <Terminal run={run} h={current} />}
    </section>
  )
}

const TONE: Record<HelperLine['kind'], string> = {
  tool: 'text-fg-2',
  text: 'text-fg-1 font-sans',
  out: 'text-fg-4',
  error: 'text-fail-text',
}

function Terminal({ run, h }: { run: string; h: H }) {
  const lines = useApi<{ lines: HelperLine[] }>(`/exec/${run}/helpers/${encodeURIComponent(h.id)}`, {
    refetchInterval: h.state === 'working' ? 2000 : false,
  })
  const box = useRef<HTMLDivElement>(null),
    pinned = useRef(true)
  const l = lines.data?.lines ?? []
  // pinned to the newest line; scrolling up to read stops that, back down starts it again
  useEffect(() => {
    const b = box.current
    if (b && pinned.current) b.scrollTop = b.scrollHeight
  }, [l.length])
  return (
    <div className="flex flex-col gap-1">
      <p className="truncate text-meta text-fg-3" title={h.what}>
        <span className="text-fg-2">{h.what}</span> ·{' '}
        {h.state === 'working' ? `working ${ago(h.at)}` : `done after ${ago(h.at, h.endedAt)}`}
      </p>
      <div
        ref={box}
        onScroll={(e) => {
          const b = e.currentTarget
          pinned.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40
        }}
        className="max-h-72 overflow-auto rounded-ctl bg-surface-2 p-2 font-mono text-micro leading-relaxed ring-1 ring-line"
      >
        {!l.length ? (
          <p className="text-fg-4">
            {h.state === 'working'
              ? 'Nothing from it yet: its lines show as it works.'
              : (h.summary ?? 'It ended before this page saw any of its lines.')}
          </p>
        ) : (
          l.map((x, i) => (
            <p key={i} className={`whitespace-pre-wrap break-words ${TONE[x.kind]}`}>
              {x.kind === 'tool' ? (
                <>
                  <span className="text-run-text">$ </span>
                  {x.text}
                </>
              ) : (
                x.text
              )}
            </p>
          ))
        )}
        {h.state === 'done' && h.summary && l.length > 0 && (
          <p className="mt-1 border-t border-line pt-1 font-sans text-ok-text">{h.summary}</p>
        )}
      </div>
    </div>
  )
}
