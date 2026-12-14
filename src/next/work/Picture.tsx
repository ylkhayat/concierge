// The picture: the second slide of a work page. Intent and Understanding side by side, each helping the other give the
// whole of it, each scrolling inside its own column; above them one slim strip with where it stands (a few facts) and
// what it is in one minute. And the same in a few words, for its peek beside the activity.
import { ArrowRight, RotateCcw } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { Btn, Button } from '../../design/Button.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { Skeleton, SkeletonBox } from '../../design/Skeleton.tsx'
import { Tip } from '../../design/Tip.tsx'
import { COST, pairAction, tileOf } from '../../thread/cards.ts'
import type { Discussions, Topic } from '../../thread/Discussion.tsx'
import { TopicCard } from '../../thread/Vitals.tsx'
import { cardMark } from './parts.tsx'

export type FactTone = 'ok' | 'wait' | 'fail' | 'run' | 'idle'
/** One thing about where it stands, in a few words: its tone is its dot. */
export type Fact = { k: string; tone: FactTone; text: string }
/** What it is, in one minute: a line, and the way to the whole of it. */
export type Minute = { label: string; text?: string; more?: string; risk?: 'low' | 'medium' | 'high'; loading?: boolean; empty: string; go?: { label: string; run: () => void } }
type CardProps = Omit<ComponentProps<typeof TopicCard>, 'topic' | 'd' | 'other' | 'fill' | 'quiet' | 'sub'>

const SUB: Record<Topic, string> = { intent: 'What this change is meant to do', understanding: 'What you should know before you trust it' }
const NAME: Record<Topic, string> = { intent: 'Intent', understanding: 'Understanding' }

const FactChip = ({ f }: { f: Fact }) => (
  <Tip text={`${f.k}: ${f.text}`} side="bottom"><span className="work-fact" data-tone={f.tone}><i aria-hidden /><span className="sr-only">{f.k}: </span>{f.text}</span></Tip>
)

export function Picture({ facts, minute, scope, d, card }: { facts: Fact[]; minute: Minute; scope?: ReactNode; d?: Discussions; card: CardProps }) {
  // one cause is said once, over both: the two cards fail together (a budget reached, a machine gone)
  const failed = [d?.intent, d?.understanding].filter((c) => tileOf(c).state === 'failed')
  const why = [...new Set(failed.map((c) => tileOf(c).why?.replace(/^The card couldn.t be written:\s*/i, '')).filter(Boolean))].join(' · ')
  const over = pairAction(d?.intent, d?.understanding) === 'over' && !!(d?.intent?.brief || d?.understanding?.brief)
  return (
    <div className="work-pic">
      <div className="work-pic-strip">
        <div className="work-pic-row">
          <span className="work-pic-label">Where it stands</span>
          <div className="work-pic-facts">{facts.map((f) => <FactChip key={f.k} f={f} />)}</div>
          {scope}
        </div>
        <div className="work-pic-row">
          <span className="work-pic-label">{minute.label}</span>
          {minute.loading ? <SkeletonBox className="h-3.5 min-w-0 flex-1 rounded-chip" />
            : minute.text ? <Tip focusable text={minute.more ? `${minute.text} ${minute.more}` : minute.text} side="bottom" align="start" className="work-pic-minute"><p>{minute.text}</p></Tip>
            : <p className="work-pic-minute text-fg-3">{minute.empty}</p>}
          {minute.risk && <span className="work-risk" data-risk={minute.risk}>{minute.risk} risk</span>}
          {minute.go && <Button variant="ghost" size="sm" className="work-pic-go" onClick={minute.go.run}>{minute.go.label}<ArrowRight aria-hidden className="size-3.5" /></Button>}
          {over && <Confirm variant="ghost" size="sm" icon={RotateCcw} className="work-startover shrink-0" confirm={`Confirm: start both over (${COST})`} run={() => card.write.run(true)} detail="Forgets both cards and what was asked, and writes both from scratch. Your remarks stay.">Start over</Confirm>}
        </div>
      </div>
      {failed.length > 0 && (
        <div role="alert" className="work-failed work-pic-failed">
          <p>{failed.length > 1 ? 'Intent and Understanding couldn’t be written' : `${NAME[failed[0] === d?.intent ? 'intent' : 'understanding']} couldn’t be written`}{why && `: ${why}`}</p>
          <Btn variant="outline" size="sm" icon={RotateCcw} act={card.write} onClick={() => void card.write.run()}>Try again · {COST}</Btn>
        </div>
      )}
      <div className="work-pic-cols">
        {(['intent', 'understanding'] as const).map((t) => (
          <section key={t} aria-label={NAME[t]} className="work-pic-col">
            {d ? <TopicCard {...card} fill quiet sub={SUB[t]} topic={t} d={d[t]} other={d[t === 'intent' ? 'understanding' : 'intent']} />
              : <div className="card h-full p-4"><Skeleton lines={7} size="body" /></div>}
          </section>
        ))}
      </div>
    </div>
  )
}

/** The picture in a few words, at the activity's right: each card's state and open questions, the facts, the minute. */
export function PicturePeek({ facts, minute, d }: { facts: Fact[]; minute: Minute; d?: Discussions }) {
  return (
    <>
      <div className="work-peek-head"><span>The picture</span></div>
      {(['intent', 'understanding'] as const).map((t) => {
        const m = cardMark(d?.[t]), tile = tileOf(d?.[t])
        return (
          <div key={t} className="work-peek-card" data-topic={t}>
            <p className="work-peek-name">{NAME[t]}{m.count ? <span className="work-peek-open">{m.count} open</span> : m.dot === 'run' ? <span className="work-peek-open" data-run>writing</span> : null}</p>
            <p className="work-peek-text">{d ? tile.text : '…'}</p>
          </div>
        )
      })}
      <ul className="work-peek-facts">{facts.slice(0, 4).map((f) => <li key={f.k} data-tone={f.tone}><i aria-hidden />{f.text}</li>)}</ul>
      <div className="work-peek-minute">
        <p className="work-peek-name">{minute.label}{minute.risk && <span className="work-risk" data-risk={minute.risk}>{minute.risk}</span>}</p>
        <p className="work-peek-text">{minute.loading ? '…' : minute.text ?? minute.empty}</p>
      </div>
    </>
  )
}
