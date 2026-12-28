// What the button of the row you are on will do, beside the Inbox's list (from 1100px): said whole, before the press.
// For Publish, the fixes it will push and the replies it will post, word for word, as the server holds them; for the
// others, what the agent will be given (the open threads, the checks that failed, the error) or what is asked of you.
// It has the row's own button, and its title opens the page. Nothing here decides anything: the pane is read only.
import { GitCommitHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import type { HeldPr } from '../../../server/held.ts'
import type { PrView } from '../../../server/index.ts'
import type { Publishing } from '../../../shared/publish.ts'
import { JOIN_MS, type SetupItem } from '../../../shared/setup.ts'
import { ActBtn, Button } from '../../design/Button.tsx'
import { ErrorState } from '../../design/Empty.tsx'
import { Kbd } from '../../design/Kbd.tsx'
import { K } from '../../design/shortcuts.ts'
import { PublishSay } from '../../design/PublishButton.tsx'
import { SkeletonText } from '../../design/Skeleton.tsx'
import { StateChip } from '../../design/StateMark.tsx'
import { useNow } from '../../lib.ts'
import { useApi } from '../../query.ts'
import { decideJoin } from '../../settings/joins.ts'
import { openSetup } from '../../setup.ts'
import { ago } from '../../time.ts'
import { Properties, Property, SectionLabel } from '../kit/Row.tsx'
import { usePressed } from './acts.ts'
import { useCurrent } from './current.ts'
import { RowButton, useRowPublish } from './RowButton.tsx'
import { plainClick } from './Rows.tsx'
import { useItems } from './useInbox.ts'
import { useVerbs, type Facts } from './useVerb.ts'
import type { Item } from './waiting.ts'

const FEW = 8 // open threads said here; the rest are on its page

const Part = ({ name, count, children }: { name: string; count?: number; children: ReactNode }) => (
  <section className="pv-part">
    <SectionLabel count={count} className="px-0">
      {name}
    </SectionLabel>
    {children}
  </section>
)
const Said = ({ who, at, quote, children }: { who?: string; at?: string; quote?: string; children?: ReactNode }) => (
  <li className="pv-said">
    <p className="pv-who">
      {who && <b>{who}</b>}
      {at && <span className="pv-at">{at}</span>}
    </p>
    {quote && <p className="pv-quote">“{quote}”</p>}
    {children && <p className="wrap-anywhere">{children}</p>}
  </li>
)

/** The fixes and the replies one Publish sends: of the whole stack, where it is one, less what stays held (its sentence
 *  says which: shared/publish.ts). */
function Held({ pr, view }: { pr: PrView; view?: Publishing }) {
  // (another count is another answer: what is held changed)
  const q = useApi<{ prs: HeldPr[] }>(`/prs/${encodeURIComponent(pr.id)}/held?of=${pr.held?.fixes}.${pr.held?.replies}`)
  if (!q.data)
    return q.error ? (
      <ErrorState quiet {...{ title: "Couldn't read what is held" }} retry={() => void q.refetch()} />
    ) : (
      <SkeletonText blocks={2} />
    )
  const { prs } = q.data,
    many = prs.length > 1,
    goes = (ids: string[] | undefined, p: HeldPr) => !ids || ids.includes(p.id)
  const fixes = prs.filter((p) => goes(view?.lands, p)).flatMap((p) => p.fixes.map((f) => ({ ...f, of: p.number }))),
    replies = prs.filter((p) => goes(view?.posts, p)).flatMap((p) => p.replies.map((r) => ({ ...r, of: p.number })))
  return (
    <div className="pv-parts">
      {fixes.length > 0 && (
        <Part name="Fixes it will push" count={fixes.length}>
          <ul>
            {fixes.map((f, i) => (
              <li key={i} className="pv-fix">
                <GitCommitHorizontal aria-hidden />
                <span className="wrap-anywhere text-fg-1">{f.subject}</span>
                <span className="nums whitespace-nowrap">
                  <span className="text-ok-text">+{f.add}</span> <span className="text-fail-text">−{f.del}</span>
                </span>
                <span className="pv-files">
                  {many && `#${f.of} · `}
                  {f.files.join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {replies.length > 0 && (
        <Part
          name={fixes.length ? 'Replies it will post, after the fixes land' : 'Replies it will post'}
          count={replies.length}
        >
          <ul>
            {replies.map((r, i) => (
              <Said
                key={i}
                who={r.to && `To ${r.to}`}
                at={[many && `#${r.of}`, r.at ?? 'on the pull request'].filter(Boolean).join(' · ')}
                quote={r.quote}
              >
                {r.body}
              </Said>
            ))}
          </ul>
        </Part>
      )}
    </div>
  )
}

function Threads({ pr }: { pr: PrView }) {
  const open = pr.threads?.filter((t) => !t.resolved) ?? []
  if (!open.length) return null
  return (
    <Part name="Open threads" count={open.length}>
      <ul>
        {open.slice(0, FEW).map((t, i) => {
          const last = t.talk.at(-1)
          return (
            <Said
              key={t.thread ?? i}
              who={t.by}
              at={t.path && `${t.path}${t.line ? `:${t.line}` : ''}`}
              quote={t.gist ?? t.said}
            >
              {t.talk.length > 1 && last?.said && `${last.mine ? 'You' : last.by}: ${last.gist ?? last.said}`}
            </Said>
          )
        })}
      </ul>
      {open.length > FEW && <p className="pv-more">and {open.length - FEW} more on its page</p>}
    </Part>
  )
}

/** What is wrong with Concierge itself: a machine that asks to join, with the code its screen must show; else its words. */
function SetupBody({ at }: { at: SetupItem }) {
  const now = useNow(),
    { join } = at
  if (!join)
    return (
      <div className="pv-parts">
        <p className="pv-why wrap-anywhere">{at.text}</p>
      </div>
    )
  const left = Math.max(1, Math.ceil((Date.parse(join.at) + JOIN_MS - now) / 60_000))
  return (
    <div className="pv-parts">
      <p className="pv-why">{at.text}</p>
      <p className="pv-code">
        <b>{join.code}</b>
        <span>The same code must be on its screen now.</span>
      </p>
      <Part name="Who asks">
        <Properties>
          <Property name="Tailscale login">{join.login ?? 'Not known'}</Property>
          <Property name="Address">{join.ip}</Property>
        </Properties>
      </Part>
      <Part name="What it gets">
        <p className="text-fg-2">The machine key and your shared keys.</p>
      </Part>
      <Part name="If you do nothing">
        <p className="text-fg-2">
          The request ends in {left} minute{left === 1 ? '' : 's'}. The machine can ask again.
        </p>
      </Part>
    </div>
  )
}

function Body({ item, of, view }: { item: Item; of: Facts['of']; view?: Publishing }) {
  const { pr, ticket } = of,
    now = useNow(),
    { state } = item.state
  if (of.setup) return <SetupBody at={of.setup} />
  if (state === 'publish' && pr) return <Held pr={pr} view={view} />
  const error = pr ? pr.job?.state === 'failed' && pr.job.error : ticket?.run?.state === 'failed' && ticket.run.error
  const asked = state === 'asks' ? ticket?.lastComment : undefined
  const red = state === 'ci' ? pr?.ci?.failing : undefined
  const members = item.kind === 'stack' ? (of.members ?? []) : []
  return (
    <div className="pv-parts">
      {pr?.flow.why && <p className="pv-why">{pr.flow.why}</p>}
      {asked && (
        <Part name="Asked on the ticket">
          <ul>
            <Said who={asked.by} at={ago(asked.at, now)}>
              {asked.body}
            </Said>
          </ul>
        </Part>
      )}
      {(state === 'failed' || state === 'cut') && error && (
        <Part name="What failed">
          <p className="wrap-anywhere text-fg-2">{error}</p>
        </Part>
      )}
      {!!red?.length && (
        <Part name="Failing checks" count={red.length}>
          <ul>
            {red.map((c) => (
              <li key={c} className="wrap-anywhere text-fg-2">
                {c}
              </li>
            ))}
          </ul>
        </Part>
      )}
      {pr && <Threads pr={pr} />}
      {members.length > 1 && (
        <Part name="In the stack" count={members.length}>
          <ul>
            {members.map((m) => (
              <li key={m.id} className="flex min-w-0 gap-2 text-fg-2">
                <span className="nums shrink-0 text-fg-3">#{m.number}</span>
                <span className="wrap-anywhere">{m.title}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}
    </div>
  )
}

export function Preview({
  focus,
  hrefOf,
  onOpen,
}: {
  focus?: string
  hrefOf: (id: string) => string
  onOpen: (id: string) => void
}) {
  const cur = useCurrent(),
    verbs = useVerbs(focus),
    any = !!useItems(focus)?.length,
    now = useNow(),
    item = cur?.item
  const { error } = usePressed(item?.key, item?.state.state ?? '')
  const at = item && verbs(item),
    pub = useRowPublish(at?.of, at?.verb)
  if (!cur)
    return (
      <section aria-label="What its button does" aria-busy="true" className="pv">
        <SkeletonText blocks={2} />
      </section>
    )
  if (!item)
    return (
      <section aria-label="What its button does" className="pv">
        <p className="pv-rest">
          {any
            ? 'Nothing is likely to need you soon.'
            : 'The work you are on shows here: what its button will do, and what it will send, before you press it.'}
        </p>
      </section>
    )
  const { of, verb } = verbs(item),
    { setup } = of,
    open = (i: Item) => (setup ? void openSetup(setup) : onOpen(i.open))
  const { soon } = item // (you are on no row: it is only shown, with nothing to press but the way to its page)
  const left = ('gone' in item && item.gone) || (item.kind === 'setup' && !setup) // it left the open headings: its state says why, there is nothing to press
  return (
    <section
      aria-label={soon ? `Next up: ${item.ref}` : `${item.ref || item.title}: what its button does`}
      className="pv"
    >
      <div key={item.key} className="pv-in">
        <header className="pv-head">
          {soon && <p className="pv-soon">Next up: {soon}</p>}
          <p className="pv-from">
            {item.kind === 'setup' ? `Setup · ${ago(item.at, now)}` : item.ref}
            {item.kind !== 'setup' && item.from && ` · ${item.from}`}
          </p>
          <h2 className="type-title">
            <a href={setup ? undefined : hrefOf(item.open)} onClick={plainClick(() => open(item))} className="pv-title">
              {item.title}
            </a>
          </h2>
          <div className="pv-do">
            <StateChip at={item.state} />
            <span className="flex-1" />
            {setup?.join && !left ? (
              <ActBtn variant="ghost" run={() => decideJoin(setup.join!.id, false)}>
                Deny
              </ActBtn>
            ) : (
              <Button variant="ghost" onClick={() => open(item)}>
                Open
                {!soon && <Kbd keys={K.inboxOpen} />}
              </Button>
            )}
            {!soon && (pub || (!left && verb.word !== 'Open')) && (
              <RowButton item={item} verb={verb} pub={pub} words="beside" onOpen={open} size="md" />
            )}
          </div>
          {soon ? null : pub ? (
            <PublishSay pub={pub} whole className="pv-say" />
          ) : (
            !left && verb.tip && verb.word !== 'Open' && <p className="pv-tip">{verb.off ?? `${verb.tip}.`}</p>
          )}
          {error && (
            <p role="alert" className="pv-tip text-fail-text">
              {error}
            </p>
          )}
        </header>
        <Body item={item} of={of} view={pub?.view} />
      </div>
    </section>
  )
}
