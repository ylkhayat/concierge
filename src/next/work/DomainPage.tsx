// The Board's Domain page: the work in the words of the business (server/domain.ts), as cards in the Board's look. What
// is to be decided comes first, each question with its Answer (it aims the chat box, and your words stay on the card as
// a note); then the parts, in the order the role reads them (domainCards.ts). The page measures its own box and lays the
// parts out by it (domainPage.css): one column, then parts of several columns, then two groups side by side. It does not
// pan or zoom: what is longer than the window scrolls.
import {
  Box,
  CircleCheck,
  CircleHelp,
  Footprints,
  Map as MapIcon,
  Minus,
  Monitor,
  PenLine,
  Plus,
  Reply,
  Scale,
  Shapes,
  StickyNote,
  WholeWord,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useContext, type ReactNode } from 'react'
import { Btn, Button } from '../../design/Button.tsx'
import { ErrorState } from '../../design/Empty.tsx'
import { Spinner } from '../../design/Spinner.tsx'
import { SkeletonBox } from '../../design/Skeleton.tsx'
import { useBasic } from '../../level.ts'
import { attrsOf, type Address } from '../../../shared/boardAddress.ts'
import { NotePin } from './BoxNotes.tsx'
import { besideOf, type Change, type DomainCard, type DomainPart, type PartId } from './domainCards.ts'
import { answerStands, NotesCtx } from './notes.ts'
import type { DomainRead } from './useDomain.ts'
import './domainPage.css'

const ICON: Record<PartId, LucideIcon> = {
  questions: CircleHelp,
  areas: Shapes,
  journey: Footprints,
  rules: Scale,
  events: Zap,
  screens: Monitor,
  words: WholeWord,
}
const CHANGE: Record<Change, LucideIcon> = { added: Plus, changed: PenLine, removed: Minus }
// the parts read beside the main ones where the page is wide enough for two groups
const ASIDE: readonly PartId[] = ['questions', 'rules', 'words']

const Changed = ({ is }: { is?: Change }) => {
  if (!is) return null
  const I = CHANGE[is]
  return (
    <span className="xb-change dp-change" data-c={is === 'added' ? 'new' : is}>
      <I aria-hidden className="size-3" />
      {is}
    </span>
  )
}

export function DomainPage({
  of,
  lit,
  addrOf,
  onAnswer,
  onSolution,
}: {
  of: DomainRead
  /** the card a tour's step or the agent's pointer is on */
  lit?: string
  addrOf?: (key: string) => Address | undefined
  /** the chat box takes your answer to this question */
  onAnswer?: (q: DomainCard) => void
  /** back to the Solution on the map: what it is, said once, there */
  onSolution?: () => void
}) {
  const notes = useContext(NotesCtx)
  const d = of.read?.domain
  if (of.failed)
    return (
      <ErrorState
        className="h-full"
        title="Couldn’t read it in the business’s own words"
        error={of.failed}
        retry={of.again}
      />
    )
  if (!d) return <Waiting of={of} />
  /** What every card has: its key and address on the element, and whether the agent is on it. */
  const at = (c: DomainCard) => {
    const a = addrOf?.(c.key)
    return {
      'data-key': c.key,
      ...(a && attrsOf(a)),
      'data-lit': lit === c.key ? '' : undefined,
      'data-gone': c.change === 'removed' ? '' : undefined,
    }
  }
  const pin = (c: DomainCard) => <NotePin n={c} by=".dp-card, .dp-row" />
  const cards: Record<PartId, (p: DomainPart) => ReactNode> = {
    questions: (p) =>
      p.cards.map((c) => {
        const said = notes?.list.findLast((n) => n.box === c.key && n.by === 'you')
        const stands = said && answerStands(said, !!notes?.agent)
        return (
          <li key={c.key} className="dp-card dp-ask" {...at(c)}>
            {stands?.sent ? (
              <CircleCheck aria-hidden className="dp-mark size-3.5" data-done="" />
            ) : stands ? (
              <StickyNote aria-hidden className="dp-mark size-3.5" />
            ) : (
              <CircleHelp aria-hidden className="dp-mark size-3.5" />
            )}
            <div className="dp-say">
              <p className="dp-name">{c.title}</p>
              {said && stands && (
                <>
                  <p className="dp-text">
                    <b>Your answer</b> {said.text}
                  </p>
                  <p className="dp-text">{stands.words}</p>
                </>
              )}
            </div>
            {pin(c)}
            {onAnswer && (
              <Button size="sm" variant="outline" icon={Reply} onClick={() => onAnswer(c)}>
                Answer
              </Button>
            )}
          </li>
        )
      }),
    areas: (p) =>
      p.cards.map((c) => (
        <li key={c.key} className="dp-area" {...at(c)}>
          <div className="dp-top">
            <h4 className="dp-name">{c.title}</h4>
            {pin(c)}
          </div>
          {c.text && <p className="dp-text">{c.text}</p>}
          {!!c.things?.length && (
            <ul className="dp-things">
              {c.things.map((t) => (
                <li key={t.key} className="dp-card" {...at(t)}>
                  <div className="dp-top">
                    <Box aria-hidden className="dp-mark size-3.5" />
                    <h5 className="dp-name">{t.title}</h5>
                    {pin(t)}
                    <Changed is={t.change} />
                  </div>
                  {t.text && <p className="dp-text">{t.text}</p>}
                </li>
              ))}
            </ul>
          )}
        </li>
      )),
    journey: (p) =>
      p.cards.map((c, i) => (
        <li key={c.key} className="dp-card" data-same={c.change ? undefined : ''} {...at(c)}>
          <div className="dp-top">
            <span className="xb-tile-n" aria-hidden>
              {i + 1}
            </span>
            <span className="dp-actor">{c.actor}</span>
            {pin(c)}
            <Changed is={c.change} />
          </div>
          <p className="dp-name">{c.title}</p>
        </li>
      )),
    rules: (p) =>
      p.cards.map((c) => (
        <li key={c.key} className="dp-row" {...at(c)}>
          <p className="dp-name">{c.title}</p>
          {pin(c)}
          <Changed is={c.change} />
        </li>
      )),
    events: (p) => p.cards.map(row),
    screens: (p) => p.cards.map(row),
    words: (p) => p.cards.map(row),
  }
  function row(c: DomainCard) {
    return (
      <li key={c.key} className="dp-row" {...at(c)}>
        <div className="dp-say">
          <p className="dp-name">{c.title}</p>
          {c.text && <p className="dp-text">{c.text}</p>}
          {c.states && <p className="dp-text">States: {c.states}</p>}
        </div>
        {pin(c)}
      </li>
    )
  }
  const beside = besideOf(d)
  const part = (p: DomainPart) => {
    const I = ICON[p.id]
    return (
      <section key={p.id} className="dp-part" data-part={p.id} aria-label={p.title}>
        <h3 className="dp-h">
          <I aria-hidden className="size-3.5" />
          {p.title}
          <span className="nums">{p.cards.length}</span>
        </h3>
        <ul className="dp-cards">{cards[p.id](p)}</ul>
        {p.id === 'areas' && beside.length > 0 && (
          <p className="dp-beside">
            Next to it, not changed:{' '}
            {beside.map((c, i) => (
              <span key={c.name}>
                {i > 0 && '; '}
                <b>{c.name}</b>
                {c.meaning && ` (${c.meaning})`}
              </span>
            ))}
          </p>
        )}
      </section>
    )
  }
  const main = of.parts.filter((p) => !ASIDE.includes(p.id)),
    aside = of.parts.filter((p) => ASIDE.includes(p.id)),
    first = of.parts.filter((p) => p.id === 'questions')
  return (
    <div className="dp" data-key="domain">
      <div className="dp-lead">
        <MapIcon aria-hidden className="size-3.5" />
        This work, in the words of the business.
        {onSolution && (
          <Button variant="ghost" size="sm" className="xb-link" onClick={onSolution}>
            See the Solution on the map
          </Button>
        )}
        <DomainStands of={of} />
      </div>
      <div className="dp-parts">
        {/* (the questions are read first in one column; in two groups they head the second one) */}
        <div className="dp-first">{first.map(part)}</div>
        <div className="dp-main">{main.map(part)}</div>
        <div className="dp-aside">{aside.filter((p) => p.id !== 'questions').map(part)}</div>
      </div>
    </div>
  )
}

/** How the record stands, at the end of the page's first line: for which commit it was written, and the way to refresh it. */
function DomainStands({ of }: { of: DomainRead }) {
  if (!of.read?.domain) return null
  if (of.writing)
    return (
      <span role="status" className="xb-updating dp-end">
        <i aria-hidden />
        Writing it again
      </span>
    )
  return (
    <span className="dp-end">
      {of.read.failed && (
        <span role="alert" className="dp-why">
          Not written again: {of.read.failed}
        </span>
      )}
      <span className="dp-stands" data-old={of.read.stale ? '' : undefined}>
        {of.read.stale ? 'Written for an earlier commit' : 'Written for this commit'}
      </span>
      {of.read.stale && (
        <Btn size="sm" variant="outline" act={of.ask}>
          Refresh
        </Btn>
      )}
    </span>
  )
}

/** Not there yet: the page's own shape, still, with one line that says what is going on. */
function Waiting({ of }: { of: DomainRead }) {
  const basic = useBasic()
  return (
    <div className="dp" aria-busy={!of.stopped}>
      {of.stopped ? (
        <p className="dp-lead">
          {of.read?.failed ? (
            <span role="alert" className="dp-why">
              Not written: {of.read.failed}
            </span>
          ) : (
            'Not written for this commit.'
          )}
          <Btn size="sm" variant="outline" act={of.ask}>
            {of.read?.failed ? 'Try again' : 'Write it'}
          </Btn>
          {!basic && of.read?.most !== undefined && <span>It costs ${of.read.most.toFixed(2)} at most.</span>}
        </p>
      ) : (
        <p className="dp-lead" role="status">
          <Spinner size="sm" />
          {of.read
            ? `Writing it in the words of the business${of.read.explained === false ? ', from the description and the tickets only: the change is not explained yet' : ''}`
            : 'Reading it in the words of the business'}
        </p>
      )}
      <div className="dp-parts" aria-hidden>
        <div className="dp-first">
          <div className="dp-part">
            <SkeletonBox className="dp-skel-h" />
            <SkeletonBox className="dp-skel-row" />
          </div>
        </div>
        <div className="dp-main">
          {['dp-skel-tall', 'dp-skel-mid', 'dp-skel-mid'].map((c, i) => (
            <div key={i} className="dp-part">
              <SkeletonBox className="dp-skel-h" />
              <SkeletonBox className={c} />
            </div>
          ))}
        </div>
        <div className="dp-aside">
          <div className="dp-part">
            <SkeletonBox className="dp-skel-h" />
            <SkeletonBox className="dp-skel-tall" />
          </div>
        </div>
      </div>
    </div>
  )
}
