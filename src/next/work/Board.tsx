// The Board slide's middle: the chat with the agent, drawn as a board instead of a transcript. The work sits at the
// centre, what it is about around it (the areas of the change, the checks, the threads, the open questions). The agent
// has a pointer on it, and one box beside the block it is on holds what it says. You talk through the page's box at the
// foot: your words show at once at the pointer, the pointer thinks, and the reply (the same run's words the Activity
// shows) lands in the box at the block it names, where the pointer glides. Earlier exchanges stay as numbered pins on
// their blocks; a pin opens its exchange again. A click on a block answers at once from what is loaded.
// The arithmetic is board.ts's (layout, placement, which block a reply is about, the answers), tested there.
import {
  CircleCheck, CircleX, Compass, FileCode, Folder, GitPullRequest, MessageCircleQuestion, MessagesSquare, SquareKanban, Target, type LucideIcon,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Md } from '../../components/Md.tsx'
import { Btn, Button } from '../../design/Button.tsx'
import { Spinner } from '../../design/Spinner.tsx'
import { calm, type Activity } from '../../lib.ts'
import {
  blockAnswer, blockOfExchange, exchangesOf, firstQuestion, layoutBoard, pointerAt,
  type Answer, type BoardBlock, type Exchange, type Known, type Question,
} from './board.ts'
import './board.css'

const BOX_MAX = 420, DOCK = 640, THINK_MS = 90_000
const QUESTIONS: [Question, string][] = [['what', 'What is this?'], ['changed', 'What changed here?'], ['why', 'Why?']]
const ICON: Record<BoardBlock['kind'], LucideIcon> = { subject: GitPullRequest, area: Folder, checks: CircleCheck, threads: MessagesSquare, question: Target, pr: GitPullRequest }
const KIND: Record<BoardBlock['kind'], string> = { subject: 'This work', area: 'Area of the change', checks: 'Where it stands', threads: 'Review', question: 'Open questions', pr: 'Pull request' }
const iconOf = (b: BoardBlock): LucideIcon => b.kind === 'subject' && b.title.startsWith('AC') ? SquareKanban
  : b.kind === 'area' && /\.\w{1,5}$/.test(b.paths[0] ?? '') ? FileCode
  : b.kind === 'checks' && b.tone === 'fail' ? CircleX
  : b.kind === 'question' && b.id.endsWith('understanding') ? Compass : ICON[b.kind]

type Focus = { at: 'block'; id: string; q: Question } | { at: 'talk'; key: string }

export function Board({ blocks, known, feed, working, onAbout }: {
  blocks: BoardBlock[]
  known?: Known // the explanation's facts, when there is one: an area answers from them
  feed: Activity[] // the conversation (your words included the moment you send them)
  working: boolean // the agent is at work now: a question without a reply yet is being thought about
  onAbout?: (name?: string) => void // the block you are on, for the box's "Ask about …"
}) {
  const root = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const read = () => setArea((a) => (a.w === el.clientWidth && a.h === el.clientHeight ? a : { w: el.clientWidth, h: el.clientHeight }))
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  // the box has a lane of its own at the board's right (the blocks are laid out in what is left), so it never covers
  // one; on a narrow board it docks to the column's foot instead
  const docked = area.w > 0 && area.w < DOCK
  const lane = docked ? 0 : area.w >= 980 ? 360 : 300
  const boardH = area.h, fieldW = area.w - lane
  const rects = useMemo(() => layoutBoard(blocks, { w: fieldW, h: boardH }), [blocks, fieldW, boardH])

  // the chat, as exchanges; each remembers the block you were on when you asked (a reply that names none lands there)
  const talks = useMemo(() => exchangesOf(feed), [feed])
  const asked = useRef(new Map<string, string>())
  const [focus, setFocus] = useState<Focus | undefined>(() => (talks.length ? { at: 'talk', key: talks.at(-1)!.key } : undefined))
  const focusRef = useRef(focus); focusRef.current = focus
  const last = talks.at(-1)
  useEffect(() => {
    if (!last) return
    if (!asked.current.has(last.key)) { const f = focusRef.current; asked.current.set(last.key, f?.at === 'block' ? f.id : f?.at === 'talk' ? asked.current.get(f.key) ?? 'subject' : 'subject') }
    setFocus({ at: 'talk', key: last.key }) // a new question, or its reply: the agent turns to it
  }, [last?.key, !!last?.reply]) // eslint-disable-line react-hooks/exhaustive-deps
  const placeOf = (x: Exchange) => blockOfExchange(x, blocks, asked.current.get(x.key))
  const talk = focus?.at === 'talk' ? talks.find((x) => x.key === focus.key) : undefined
  const thinking = !!talk && !talk.reply && talk === last && (working || Date.now() - Date.parse(talk.at) < THINK_MS)

  const target = focus?.at === 'block' ? focus.id : talk ? (talk.reply ? placeOf(talk) : asked.current.get(talk.key) ?? 'subject') : 'subject'
  const on = blocks.find((b) => b.id === target) ?? blocks.find((b) => b.kind === 'subject')
  useEffect(() => { onAbout?.(focus?.at === 'block' && on && on.kind !== 'subject' ? on.title : undefined) }, [focus?.at, on?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const pins = useMemo(() => {
    const m = new Map<string, Exchange[]>()
    for (const x of talks) if (x.reply) { const id = placeOf(x); m.set(id, [...(m.get(id) ?? []), x]) }
    return m
  }, [talks, blocks]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (b: BoardBlock) => setFocus({ at: 'block', id: b.id, q: b.kind === 'area' && known ? firstQuestion({ name: b.title, paths: b.paths }, known) : 'what' })

  // --- what the box says -----------------------------------------------------------------------------------------------
  const head = (kicker: ReactNode, title: ReactNode) => <header className="xb-head"><p className="xb-kicker">{kicker}</p><h3 className="xb-title">{title}</h3></header>
  const answerOf = (a: Answer) => <>{a.body && <Md text={a.body} className="xb-md" />}{a.points && <ul className="xb-points">{a.points.map((p, i) => <li key={i}><Md text={p} className="xb-md" /></li>)}</ul>}</>
  const body: ReactNode = talk ? (
    <>
      {head(<><MessageCircleQuestion aria-hidden className="size-3.5" />You asked · {talk.n}</>, <span className="xb-ask-text">{plain(talk.ask)}</span>)}
      {talk.reply ? <Md text={talk.reply} className="xb-md" /> : thinking ? <p className="xb-p xb-wait"><Spinner size="sm" />The agent is on it…</p> : <p className="xb-p text-fg-3">No reply yet.</p>}
    </>
  ) : on ? (
    <>
      {head(KIND[on.kind], focus?.at === 'block' ? blockAnswer(on, focus.q, known).title : on.title)}
      {focus ? answerOf({ ...blockAnswer(on, focus.at === 'block' ? focus.q : 'what', known), title: '' }) : <>{on.sub && <p className="xb-p xb-lead">{on.sub}</p>}{on.body && <Md text={on.body} className="xb-md" />}</>}
      {!focus && <p className="xb-p text-fg-3">Click a block to ask about it, or write below: the answer lands here, on the part it is about.</p>}
    </>
  ) : null
  const chips = focus?.at === 'block' && on?.kind === 'area' && known && QUESTIONS.map(([k, label]) => (
    <Button key={k} variant="outline" size="sm" aria-pressed={focus.q === k} className="xb-chip" onClick={() => setFocus({ ...focus, q: k })}>{label}</Button>
  ))
  const box = (
    <div className="xb-box-in">
      <div className="xb-scroll" key={focus ? (focus.at === 'talk' ? `${focus.key}:${!!talk?.reply}` : `${focus.id}:${focus.q}`) : 'start'}>{body}</div>
      {chips && <div className="xb-chips">{chips}</div>}
    </div>
  )

  // --- where the pointer and the box go ---------------------------------------------------------------------------------
  const r = on && rects.get(on.id)
  const bw = lane - 16, [boxH, setBoxH] = useState(200)
  const boxRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const o = new ResizeObserver(() => setBoxH(el.offsetHeight)); o.observe(el); setBoxH(el.offsetHeight)
    return () => o.disconnect()
  }, [docked])
  const h = Math.min(boxH, BOX_MAX, boardH - 24) // (its top by the block's: a longer answer grows down, nothing moves)
  const placed = r && !docked ? { x: fieldW, y: Math.max(12, Math.min(boardH - 12 - h, r.y - 12)) } : undefined
  const tip = r ? pointerAt(r, 'right') : { x: fieldW / 2, y: boardH / 2 }

  // it glides when it goes somewhere else (not when the board is laid out anew for a new size)
  const [glide, setGlide] = useState(false)
  const was = useRef(target)
  useLayoutEffect(() => {
    if (was.current === target) return
    was.current = target
    if (calm()) return
    setGlide(true)
    const t = setTimeout(() => setGlide(false), 400)
    return () => clearTimeout(t)
  }, [target])

  const lit = (id: string) => id === on?.id
  const centre = blocks.find((b) => b.kind === 'subject'), c = centre && rects.get(centre.id)
  return (
    <div className="xb xb-talk" data-docked={docked ? '' : undefined}>
      <div ref={root} className="xb-stage" data-glide={glide ? '' : undefined}>
        {area.w > 0 && (
          <>
            <svg className="xb-edges" width={area.w} height={boardH} aria-hidden>
              {c && blocks.filter((b) => b !== centre).map((b) => {
                const q = rects.get(b.id)
                if (!q) return null
                const above = q.y + q.h <= c.y, x1 = c.x + c.w / 2, y1 = above ? c.y : c.y + c.h, x2 = q.x + q.w / 2, y2 = above ? q.y + q.h : q.y, my = (y1 + y2) / 2
                return <path key={b.id} d={`M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`} data-on={lit(b.id) ? '' : undefined} />
              })}
            </svg>
            {blocks.map((b) => {
              const q = rects.get(b.id)
              if (!q) return null
              const I = iconOf(b), here = pins.get(b.id) ?? []
              return (
                <div key={b.id} className="xb-block" data-kind={b.kind} data-tone={b.tone} data-lit={lit(b.id) ? '' : undefined} data-dim={on && !lit(b.id) ? '' : undefined}
                     style={{ transform: `translate(${q.x}px, ${q.y}px)`, width: q.w, height: q.h }}>
                  <Btn variant="bare" className="xb-block-hit" aria-label={`${b.title}${b.sub ? `: ${b.sub}` : ''}`} onClick={() => choose(b)}>
                    <span className="xb-block-top"><I aria-hidden className="size-3.5 shrink-0" /><span className="xb-block-name">{b.title}</span>{b.tone && b.kind !== 'subject' && <i className="xb-tone" aria-hidden />}</span>
                    {b.sub && <span className="xb-block-sub">{b.sub}</span>}
                  </Btn>
                  {here.length > 0 && (
                    <span className="xb-pins">
                      {here.slice(-4).map((x) => <Btn key={x.key} variant="ghost" size="sm" className="xb-pin" aria-current={talk?.key === x.key} aria-label={`Exchange ${x.n}: ${plain(x.ask)}`} onClick={() => setFocus({ at: 'talk', key: x.key })}>{x.n}</Btn>)}
                    </span>
                  )}
                </div>
              )
            })}
            {!docked && (
              <section ref={boxRef} className="xb-box" aria-label="The agent" aria-live="polite" style={{ width: bw, maxHeight: Math.min(BOX_MAX, boardH - 24), transform: `translate(${placed?.x ?? fieldW}px, ${placed?.y ?? 12}px)` }}>{box}</section>
            )}
            <div className="xb-pointer" data-thinking={thinking ? '' : undefined} style={{ transform: `translate(${Math.max(4, Math.min(area.w - 80, tip.x))}px, ${Math.max(4, Math.min(boardH - 30, tip.y))}px)` }} aria-hidden>
              <svg viewBox="0 0 20 22" className="xb-cursor"><path d="M2 1.5 L2 17.5 L6.4 13.6 L9.4 20.2 L12.4 18.9 L9.5 12.4 L15.6 12.2 Z" /></svg>
              <span className="xb-tag">{thinking ? <><Spinner size="sm" />Thinking</> : 'Agent'}</span>
              {thinking && talk && <span className="xb-bubble">{plain(talk.ask).slice(0, 90)}</span>}
            </div>
          </>
        )}
      </div>
      {docked && <section ref={boxRef} className="xb-dock" aria-label="The agent" aria-live="polite">{box}</section>}
    </div>
  )
}

const plain = (s: string) => s.replace(/[*_`>#]+/g, '').replace(/\s+/g, ' ').trim()
