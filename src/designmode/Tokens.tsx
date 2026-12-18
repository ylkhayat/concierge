// Design's Components and Tokens views of a project, and the token sheet.
import { Check, ExternalLink, Eye, Square } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Activity } from '../../server/runner.ts'
import type { Shot, VisualSet } from '../../server/visuals.ts'
import type { VisualsTask } from '../../server/store.ts'
import { api, designNow } from '../lib.ts'
import type { Token, TokenBook } from '../../server/tokens.ts'
import type { DraftChange, TokenDraft } from '../../server/tokenDraft.ts'
import { draftCss, valueWith } from '../tokenCss.ts'
import { refresh, remember, useApi } from '../query.ts'
import { useAct } from '../act.ts'
import { Btn, Button, Why } from '../design/Button.tsx'
import { baselineKey, BodyLoading, busy, useNarrow, type Toast } from './common.tsx'
import { PageSkeleton } from './Board.tsx'
import { DraftChat, Conversation, TalkButton } from './Conversation.tsx'
import { Impact } from './Review.tsx'
import { DesignDock, useShip } from '../next/design/DesignDock.tsx'

/**
 * Design's Components or Tokens view of a project: what Design read of it, and a conversation of its own beside it
 * (runner.ts enqueueChat): ask about a component or a token, or for a change, which comes back as a PR.
 */
export function Aspect({
  view,
  repo,
  feed,
  toast,
}: {
  view: 'components' | 'tokens'
  repo: string
  feed: Activity[]
  toast: Toast
}) {
  const narrow = useNarrow() // no room for a column: the conversation is a sheet, always a tap away
  const name = repo.split('/')[1]
  const base = useApi<{ sets: VisualSet[] }>(`/visuals/repos/${repo}`)
  const tokens = useApi<{ sha?: string; books: TokenBook[] }>(view === 'tokens' ? `/visuals/tokens/${repo}` : undefined)
  const chatPath = `/visuals/chat/${view}/${repo}`
  // the chat's task changes over the live stream (the server says /visuals stale as one starts and ends), not on a timer
  const chat = useApi<{ task?: VisualsTask & { prUrl?: string } }>(chatPath)
  const t = chat.data?.task
  const talkKey = `design-talk:${view}`
  const [talk, setTalkNow] = useState(() => {
    try {
      return localStorage.getItem(talkKey) !== '0'
    } catch {
      return true
    }
  })
  const [sheet, setSheet] = useState(false) // narrow: the conversation is a sheet, opened from the header
  const talkOpen = narrow ? sheet : talk
  const talkTo = { open: talkOpen, onClose: () => setSheet(false), onHide: () => setTalk(false) }
  const setTalk = (on: boolean) => {
    setTalkNow(on)
    try {
      localStorage.setItem(talkKey, on ? '1' : '0')
    } catch {
      /* private window */
    }
  }
  const told = (msg?: string) => ({
    onDone: () => {
      void refresh(chatPath)
      if (msg) toast(msg)
    },
  })
  const stop = useAct(() => api(chatPath, { cancel: true }), told('Stopped'))
  const sayChat = useAct((text: string) => api(chatPath, { say: text }), told())
  const set = base.data?.sets[0],
    parts = set?.impact?.changed ?? []
  const books = tokens.data?.books ?? []
  // Tokens: a draft, previewed at once; a PR only on "Make the PR"
  const draftPath = `/visuals/tokens/${repo}/draft`
  const draftQ = useApi<TokenDraft>(view === 'tokens' ? draftPath : undefined)
  const [draft, setDraft] = useState<TokenDraft>()
  useEffect(() => {
    if (draftQ.data) setDraft(draftQ.data)
  }, [draftQ.data])
  const changes = draft?.changes ?? []
  const keep = (d: TokenDraft) => {
    setDraft(d)
    remember(draftPath, d)
  }
  // the draft's own writes: what was said, discarded, confirmed. Each is a control's write (its pending, its reason)
  const kept = { onDone: (d: unknown) => keep(d as TokenDraft) }
  const addTurn = (text: string) =>
    setDraft((d) => ({
      changes: [],
      ...d,
      turns: [...(d?.turns ?? []), { who: 'you', text, at: new Date().toISOString() }],
      busy: true,
      error: undefined,
    }))
  const say = useAct((text: string) => (addTurn(text), api(draftPath, { say: text })), {
    ...kept,
    onError: (e) => setDraft((d) => d && { ...d, busy: false, error: e.message }),
  }) // it used to stay "Drafting…" for ever
  // the new design: the box is the dock's, its words go where `say` / `sayChat` send them, and a refusal rejects (the words come back)
  // the new design: the box is the dock's; a refusal rejects (the words come back)
  const nx = designNow() === 'next'
  const shipDraft = useShip<TokenDraft>(draftPath, {
    before: addTurn,
    onDone: keep,
    onError: (e) => setDraft((d) => d && { ...d, busy: false, error: e.message }),
  })
  const shipChat = useShip(chatPath, { onDone: () => void refresh(chatPath) })
  const discard = useAct(() => api(draftPath, { discard: true }), kept)
  const confirm = useAct(() => api(draftPath, { confirm: true }), {
    onDone: (d) => {
      keep(d as TokenDraft)
      void refresh(chatPath)
      toast('Making the PR')
    },
  })
  // an edit on the sheet: drawn now, kept a moment later (a colour dragged is many edits). The edits wait in a line and one
  // write at a time takes them in order, so one still on its way never drops the next
  const sends = useRef(new Map<string, ReturnType<typeof setTimeout>>()),
    line = useRef(new Map<string, DraftChange>())
  const save = useAct(async () => {
    let last: TokenDraft | undefined
    for (let next = line.current.entries().next(); !next.done; next = line.current.entries().next()) {
      const [k, c] = next.value
      line.current.delete(k)
      last = (await api(draftPath, { set: c })) as TokenDraft
    }
    if (last && !line.current.size && !sends.current.size) keep(last) // the server's draft, once nothing newer is waiting
  })
  const edit = (c: DraftChange) => {
    setDraft((d) => {
      const rest = (d?.changes ?? []).filter((x) => !(x.book === c.book && x.name === c.name && x.theme === c.theme))
      return { turns: [], ...d, changes: c.value.trim() && c.value.trim() !== c.was ? [...rest, c] : rest }
    })
    const k = `${c.book}|${c.name}|${c.theme}`
    clearTimeout(sends.current.get(k))
    sends.current.set(
      k,
      setTimeout(() => {
        sends.current.delete(k)
        line.current.set(k, c)
        void save.run()
      }, 300),
    )
  }
  const count = view === 'tokens' ? books.reduce((n, b) => n + b.tokens.length, 0) : parts.length
  return (
    <div className="flex h-full min-h-0">
      {nx && (
        <DesignDock
          kind={view}
          id={repo}
          ship={view === 'tokens' ? shipDraft : shipChat}
          stop={busy(t) ? stop : undefined}
          toast={toast}
        />
      )}
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="space-y-3 p-4 max-lg:pb-16">
          <header className="card px-4 py-3.5">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-meta text-fg-3">
                  {repo} · {view}
                </p>
                <h2 className="text-title font-semibold text-fg-1">
                  {view === 'tokens' ? `The design tokens of ${name}` : `The components of ${name}`}
                </h2>
                <p
                  className={`mt-0.5 text-meta ${t?.state === 'failed' ? 'text-wait-text' : busy(t) ? 'text-run-text' : 'text-fg-3'}`}
                >
                  {t?.state === 'running'
                    ? `Answering${t.machine ? ` on ${t.machine}` : ''}…`
                    : t?.state === 'queued'
                      ? 'Waiting for a machine with its checkout'
                      : t?.state === 'failed'
                        ? `It didn't finish: ${t.error ?? 'it failed'}`
                        : view === 'tokens'
                          ? books.length
                            ? `${count} tokens in ${books.length} app${books.length === 1 ? '' : 's'}, read from its built Storybook`
                            : tokens.data
                              ? 'No tokens read yet'
                              : tokens.isError
                                ? 'Couldn’t read its tokens'
                                : 'Reading its tokens…'
                          : set
                            ? `${count} components, from its Storybook · ${new Date(set.at).toLocaleString()}`
                            : base.data
                              ? 'No components read yet'
                              : base.isError
                                ? 'Couldn’t read its components'
                                : 'Reading its components…'}
                </p>
              </div>
              <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">
                <TalkButton
                  narrow={narrow}
                  open={talkOpen}
                  onClick={() => (narrow ? setSheet(true) : setTalk(true))}
                  tip={`Talk about its ${view}`}
                />
                {view === 'tokens' && changes.length > 0 && (
                  <>
                    <Btn variant="ghost" size="sm" act={discard}>
                      Discard
                    </Btn>
                    <Btn
                      variant="primary"
                      size="sm"
                      icon={Check}
                      act={confirm}
                      disabled={busy(t)}
                      tip={
                        busy(t)
                          ? 'Its agent is still on the last one'
                          : 'The agent changes the code to these values and opens a PR'
                      }
                    >
                      Make the PR · {changes.length}
                    </Btn>
                  </>
                )}
                <Why>{save.error}</Why>
                {t?.prUrl && (
                  <a
                    href={t.prUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-outline btn-sm inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="size-3.5" />
                    Open the PR
                  </a>
                )}
                {busy(t) && (
                  <Btn variant="outline" size="sm" icon={Square} act={stop}>
                    Stop
                  </Btn>
                )}
              </div>
            </div>
          </header>
          {view === 'tokens' ? (
            !tokens.data ? (
              tokens.isError ? (
                <ReadFailed what="tokens" again={() => void tokens.refetch()} />
              ) : (
                <BodyLoading />
              )
            ) : books.length ? (
              <>
                {set && <DraftPreview repo={repo} set={set} books={books} changes={changes} />}
                {books.map((b) => (
                  <TokenSheet key={b.book} book={b} changes={changes.filter((c) => c.book === b.book)} onEdit={edit} />
                ))}
              </>
            ) : (
              <p className="card px-4 py-3 text-small text-fg-3">
                No tokens yet: they are read from the Storybook its map is built with. Make its map in the Map view.
              </p>
            )
          ) : !base.data ? (
            base.isError ? (
              <ReadFailed what="components" again={() => void base.refetch()} />
            ) : (
              <BodyLoading />
            )
          ) : set ? (
            <Impact key={set.sha} pr={baselineKey(repo)} set={set} noBoard />
          ) : (
            <p className="card px-4 py-3 text-small text-fg-3">
              No components yet: they are read with its map. Make its map in the Map view.
            </p>
          )}
        </div>
      </div>
      {(talk || narrow) && view === 'tokens' && (
        <DraftChat
          talk={talkTo}
          draft={draft}
          task={t}
          say={nx ? undefined : say}
          confirm={confirm}
          discard={discard}
        />
      )}
      {(talk || narrow) && view !== 'tokens' && (
        <Conversation
          talk={talkTo}
          id={`design-${view}:${repo}`}
          feed={feed}
          live={busy(t)}
          say={nx ? undefined : sayChat}
          toast={toast}
          hint={
            'Ask about a component (its states, its props, where it is used), or for a change: a new state, a story, a fix. A change comes back as a PR.'
          }
          placeholder={'Which states does RuleCard have?'}
        />
      )}
    </div>
  )
}

/** A read that failed: said once, with the way to ask again (the header says what, this says it can be retried). */
function ReadFailed({ what, again }: { what: string; again: () => void }) {
  return (
    <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
      <p className="min-w-0 flex-1 text-small text-wait-text">The {what} didn’t load. Nothing was lost; try again.</p>
      <Btn variant="outline" size="sm" onClick={again}>
        Try again
      </Btn>
    </div>
  )
}

export const TOKEN_GROUPS: { kinds: Token['kind'][]; label: string }[] = [
  { kinds: ['color'], label: 'Colour' },
  { kinds: ['font', 'text', 'weight', 'leading', 'tracking'], label: 'Type' },
  { kinds: ['spacing', 'size'], label: 'Space and size' },
  { kinds: ['radius'], label: 'Radius' },
  { kinds: ['shadow'], label: 'Shadow' },
  { kinds: ['motion'], label: 'Motion' },
  { kinds: ['other'], label: 'Other' },
]
/** A token's value as the page reads it: bare channels wrapped the way the app uses them. */
export const cssOf = (t: Token) => (t.rgb ? `rgb(var(${t.name}))` : t.hsl ? `hsl(var(${t.name}))` : `var(${t.name})`)

/**
 * One app's tokens, drawn as what they are: colours as swatches (a column per theme), type as samples at its size,
 * radii and shadows on a tile, space as a bar. Each is drawn inside its theme's own values, so a token made of another
 * (var(--accent)) shows as the page shows it.
 */
export function TokenSheet({
  book,
  changes,
  onEdit,
}: {
  book: TokenBook
  changes: DraftChange[]
  onEdit: (c: DraftChange) => void
}) {
  const themes = book.themes
  // each theme's values with the draft's: a token made of another (var(--accent)) follows its change too
  const scope = (th: string, orig = false) =>
    Object.fromEntries(
      book.tokens.flatMap((t) => {
        const v = orig
          ? (t.values[th] ?? t.values.default)
          : (valueWith(t, th, changes) ?? valueWith(t, 'default', changes))
        return v === undefined ? [] : [[t.name, v]]
      }),
    ) as CSSProperties
  const base = scope('default')
  const changed = (t: Token) => changes.some((c) => c.name === t.name)
  const put = (t: Token, th: string, value: string) =>
    onEdit({ book: book.book, name: t.name, theme: th, value, was: t.values[th] })
  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-baseline gap-2 border-b border-line px-4 py-2.5">
        <h3 className="text-body font-semibold capitalize text-fg-1">{book.book}</h3>
        <span className="text-meta text-fg-3">
          {book.tokens.length} tokens{themes.length > 1 ? ` · ${themes.join(', ')}` : ''}
        </span>
        {changes.length > 0 && <span className="text-meta text-accent-text">· {changes.length} changed</span>}
      </header>
      <div className="space-y-5 px-4 py-4">
        {TOKEN_GROUPS.map((g) => {
          const ts = book.tokens.filter((t) => g.kinds.includes(t.kind))
          if (!ts.length) return null
          return (
            <div key={g.label}>
              <h4 className="label mb-2 text-fg-4">
                {g.label} · {ts.length}
              </h4>
              {g.kinds[0] === 'color' ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
                  {ts.map((t) => {
                    const ths = themes.filter((th) => th in t.values)
                    return (
                      <div
                        key={t.name}
                        className={`overflow-hidden rounded-ctl bg-fill/40 ring-1 ${changed(t) ? 'ring-accent/70' : 'ring-line/70'}`}
                        title={Object.entries(t.values)
                          .map(([th, v]) => `${th}: ${v}`)
                          .join('\n')}
                      >
                        <div className="flex h-14">
                          {themes
                            .filter((th) => th === 'default' || th in t.values)
                            .map((th) => (
                              <span key={th} style={{ ...scope(th), background: cssOf(t) }} className="relative flex-1">
                                {changed(t) && (
                                  <span
                                    style={{ ...scope(th, true), background: cssOf(t) }}
                                    aria-label="Before"
                                    className="absolute inset-x-0 bottom-0 h-2.5"
                                  />
                                )}
                              </span>
                            ))}
                        </div>
                        <div className="px-2 py-1.5">
                          <p className="truncate font-mono text-micro text-fg-1">
                            {t.name}
                            {t.uses ? <span className="text-fg-4"> · {t.uses}×</span> : null}
                          </p>
                          {ths.map((th) => (
                            <EditValue
                              key={th}
                              label={ths.length > 1 ? th : undefined}
                              value={valueWith(t, th, changes) ?? ''}
                              was={t.values[th]}
                              color={t}
                              onCommit={(v) => put(t, th, v)}
                            />
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="divide-y divide-line/70 rounded-ctl bg-fill/40 ring-1 ring-line/70">
                  {ts.map((t) => (
                    <TokenRow
                      key={t.name}
                      t={t}
                      scope={base}
                      value={valueWith(t, 'default', changes) ?? Object.values(t.values)[0]}
                      onCommit={(v) => put(t, 'default' in t.values ? 'default' : Object.keys(t.values)[0], v)}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

// the app's own values only on the sample: on the row they would replace Concierge's tokens of the same name (--font-mono)
export function TokenRow({
  t,
  scope,
  value,
  onCommit,
}: {
  t: Token
  scope: CSSProperties
  value: string
  onCommit: (v: string) => void
}) {
  const v = `var(${t.name})`
  const sample =
    t.kind === 'font' ? (
      <span style={{ ...scope, fontFamily: v }} className="truncate whitespace-nowrap text-body text-fg-1">
        Aa Bb Cc 123
      </span>
    ) : t.kind === 'text' ? (
      <span style={{ ...scope, fontSize: v }} className="leading-none text-fg-1">
        Aa
      </span>
    ) : t.kind === 'weight' ? (
      <span style={{ ...scope, fontWeight: v }} className="truncate whitespace-nowrap text-body text-fg-1">
        Aa Bb
      </span>
    ) : t.kind === 'tracking' ? (
      <span style={{ ...scope, letterSpacing: v }} className="text-small text-fg-1">
        TRACKING
      </span>
    ) : t.kind === 'radius' ? (
      <span className="block text-accent">
        <span style={{ ...scope, borderRadius: v }} className="block size-9 bg-current opacity-35" />
      </span>
    ) : t.kind === 'shadow' ? (
      <span style={{ ...scope, boxShadow: v }} className="block h-9 w-14 rounded-ctl bg-surface-1" />
    ) : t.kind === 'spacing' || t.kind === 'size' ? (
      <span className="block w-full min-w-0 text-accent">
        <span
          style={{ ...scope, width: `min(100%, ${v})` }}
          className="block h-2 min-w-px rounded-full bg-current opacity-60"
        />
      </span>
    ) : null
  return (
    <div className="grid grid-cols-[minmax(0,14rem)_minmax(0,1fr)_9rem] items-center gap-3 px-3 py-2">
      <span className="truncate font-mono text-micro text-fg-1" title={t.name}>
        {t.name}
      </span>
      <span className="flex min-w-0 items-center overflow-hidden">
        {sample ?? <span className="truncate font-mono text-micro text-fg-3">{value}</span>}
      </span>
      <EditValue value={value} was={t.values.default ?? Object.values(t.values)[0]} onCommit={onCommit} right />
    </div>
  )
}

export const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i
export const hex6 = (v: string) => (v.length === 4 ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v)
export const toHex = (n: number[]) => `#${n.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`
/** A colour token's value as a picker's hex, when it is one plainly: hex, or bare rgb channels. */
export function pickable(v: string, t: Token): string | undefined {
  if (HEX.test(v.trim())) return hex6(v.trim())
  if (t.rgb) {
    const n = v.trim().split(/\s+/).slice(0, 3).map(Number)
    if (n.length === 3 && n.every((x) => x >= 0 && x <= 255)) return toHex(n)
  }
  return undefined
}
export const fromHex = (h: string, t: Token) =>
  t.rgb ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(' ') : h

/**
 * A token's value, edited in place: a click makes it a field (Enter keeps it, Escape leaves it), a colour also takes a
 * picker, drawn as you drag. A changed one shows what it was; a click on that puts it back.
 */
export function EditValue({
  value,
  was,
  label,
  color,
  right,
  onCommit,
}: {
  value: string
  was?: string
  label?: string
  color?: Token
  right?: boolean
  onCommit: (v: string) => void
}) {
  const [editing, setEditing] = useState(false),
    [text, setText] = useState(value)
  const changed = was !== undefined && value !== was
  const pick = color ? pickable(value, color) : undefined
  const done = (keep: boolean) => {
    setEditing(false)
    if (keep && text.trim() && text.trim() !== value) onCommit(text.trim())
  }
  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-1 ${right ? 'justify-end' : ''}`}>
      {label && <span className="shrink-0 text-micro text-fg-4">{label}</span>}
      {pick && color && (
        <input
          type="color"
          value={pick}
          onChange={(e) => onCommit(fromHex(e.target.value, color))}
          aria-label="Pick a colour"
          className="size-3.5 shrink-0 cursor-pointer rounded-chip border-0 bg-transparent p-0"
        />
      )}
      {editing ? (
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => done(true)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') done(true)
            if (e.key === 'Escape') done(false)
          }}
          className="min-w-0 flex-1 rounded-chip bg-surface-2 px-1 font-mono text-micro text-fg-1 outline-none ring-1 ring-accent/50"
        />
      ) : (
        <Button
          variant="bare"
          onClick={() => {
            setText(value)
            setEditing(true)
          }}
          tip="Change it: the preview shows it at once"
          className={`min-w-0 truncate rounded-chip px-0.5 text-left font-mono text-micro hover:bg-surface-2 ${changed ? 'text-accent-text' : 'text-fg-4'}`}
        >
          {value}
        </Button>
      )}
      {changed && !editing && (
        <Button
          variant="bare"
          onClick={() => onCommit(was!)}
          tip={`Put it back: ${was}`}
          className={`min-w-0 basis-full truncate font-mono text-micro text-fg-4 line-through hover:text-fg-2 ${right ? 'text-right' : 'text-left'}`}
        >
          {was}
        </Button>
      )}
    </div>
  )
}

/**
 * The draft on the app's own screens: each kept page (the board's), with the draft's values set after its own, as they
 * change. Held, "Before" shows them without it.
 */
export function DraftPreview({
  repo,
  set,
  books,
  changes,
}: {
  repo: string
  set: VisualSet
  books: TokenBook[]
  changes: DraftChange[]
}) {
  const slug = baselineKey(repo).replace(/[^\w.-]+/g, '-'),
    base = `/api/visuals/sb/${slug}/${set.sha}`
  const kept = useApi<string[]>(`/visuals/snaps/${slug}/${set.sha}`)
  const [before, setBefore] = useState(false)
  const touched = [...new Set(changes.map((c) => c.book))].join('|')
  const screens = useMemo(() => {
    const seen = new Set<string>(),
      on = new Set(touched.split('|'))
    const all = set.shots.filter((sh) => {
      const k = `${sh.book}/${sh.story}`
      if (!sh.book || !sh.story || seen.has(k) || !kept.data?.includes(k)) return false
      seen.add(k)
      return true
    })
    return [...all.filter((sh) => on.has(sh.book!)), ...all.filter((sh) => !on.has(sh.book!))].slice(0, 10)
  }, [set, kept.data, touched])
  const css = useMemo(
    () =>
      Object.fromEntries(
        books.map((b) => [
          b.book,
          draftCss(
            b.tokens,
            changes.filter((c) => c.book === b.book),
          ),
        ]),
      ),
    [books, changes],
  )
  if (!kept.data || !screens.length) return null
  const n = changes.length
  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <h3 className="text-body font-semibold text-fg-1">Preview</h3>
        <span className="min-w-0 flex-1 text-meta text-fg-3">
          {n
            ? `${n} change${n === 1 ? '' : 's'} on its screens: nothing reaches the code until you make the PR`
            : 'Change a value below, or say what you want: its screens show it at once'}
        </span>
        {n > 0 && (
          <Btn
            variant="outline"
            size="sm"
            icon={Eye}
            onPointerDown={() => setBefore(true)}
            onPointerUp={() => setBefore(false)}
            onPointerLeave={() => setBefore(false)}
            onKeyDown={(e) => {
              if (e.key === ' ') setBefore(true)
            }}
            onKeyUp={() => setBefore(false)}
            aria-pressed={before}
            tip="Hold to see them as they are"
            className={before ? 'text-accent-text' : ''}
          >
            Hold to compare
          </Btn>
        )}
      </header>
      <div className="flex gap-3 overflow-x-auto p-3">
        {screens.map((sh) => (
          <DraftScreen
            key={`${sh.book}/${sh.story}`}
            src={`${base}/${sh.book}/__snap__/${sh.story}.html`}
            shot={sh}
            css={before ? '' : (css[sh.book!] ?? '')}
          />
        ))}
      </div>
    </section>
  )
}

/** One kept page, small, with the draft's stylesheet last in it. */
export function DraftScreen({ src, shot, css }: { src: string; shot: Shot; css: string }) {
  const W = shot.width ?? 1280,
    H = shot.height ?? Math.round(W * 0.625),
    cw = 300,
    k = cw / W
  const page = useRef<HTMLIFrameElement>(null),
    [ready, setReady] = useState(false)
  useEffect(() => {
    try {
      const d = page.current?.contentDocument
      if (!ready || !d?.documentElement) return
      d.documentElement.style.zoom = String(k)
      let st = d.getElementById('concierge-draft')
      if (!st) {
        st = d.createElement('style')
        st.id = 'concierge-draft'
        ;(d.body ?? d.documentElement).append(st)
      }
      st.textContent = css
    } catch {
      /* not readable */
    }
  }, [ready, css, k])
  return (
    <figure className="shrink-0">
      <div
        style={{ width: cw, height: Math.min(cw * (H / W), 240) }}
        className="relative overflow-hidden rounded-ctl bg-surface-2 ring-1 ring-line"
      >
        <iframe
          ref={page}
          src={src}
          title={shot.name}
          tabIndex={-1}
          aria-hidden
          loading="lazy"
          sandbox="allow-same-origin"
          onLoad={() => setReady(true)}
          style={{ width: cw, height: cw * (H / W), border: 0, pointerEvents: 'none', opacity: ready ? 1 : 0 }}
        />
        {!ready && (
          <div className="absolute inset-0">
            <PageSkeleton />
          </div>
        )}
      </div>
      <figcaption className="mt-1 max-w-75 truncate text-micro text-fg-3">{shot.name}</figcaption>
    </figure>
  )
}
