// Intent and Understanding beside the Board, as one picture (pair.ts draws it): the decision at the top (why, the way
// chosen as the one solid node, the ways set aside dim beside it, the questions still open dashed), and hanging from the
// way chosen the path (before, the numbered steps with their files, after, the one check, what it does not cover), the
// limits quiet at the foot. At rest every node is an icon and a few words. Pointing at one (or reaching it with the
// keys) shows its whole text beside it in a hover card; a click pins that card, with a remark on the line (Remarks.tsx:
// an open question is answered there) and, for a step, its file on the board. Nothing in the panel moves on hover: only
// fills and opacity change, the cards float in the top layer. A step pointed at marks its file's box on the Board, and
// the file box you are on there marks its step here.
import {
  ArrowDownRight, Ban, Check, Circle, CircleAlert, CircleDashed, CircleQuestionMark, Compass, Crosshair, ExternalLink, Eye, Flag,
  Pause, Play, RotateCcw, Shield, Sparkles, Target, Undo2, X, type LucideIcon,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent } from 'react'
import { cardOf, type Intent, type Understanding } from '../../../server/card.ts'
import type { CardView } from '../../../server/discussions.ts'
import { Btn, Button } from '../../design/Button.tsx'
import { hide, showAt } from '../../design/pop.ts'
import { HoverCard, Tip } from '../../design/Tip.tsx'
import { COST, tileOf } from '../../thread/cards.ts'
import type { Discussions } from '../../thread/Discussion.tsx'
import { Noted, Remarks } from '../../thread/Remarks.tsx'
import type { TopicCard } from '../../thread/Vitals.tsx'
import { boardMark, boardShow, onBoardFile } from './Board.tsx'
import { beatsOf, caseOf, coverOf, diagramOf, DOT, ghostAt, IN, layoutOf, proofOf, stepsAt, stepIn, type Beat, type Box, type Diagram, type DNode, type Kind, type Topic } from './pair.ts'
import './pair.css'

type CardProps = Omit<ComponentProps<typeof TopicCard>, 'topic' | 'd' | 'other' | 'fill' | 'quiet' | 'sub'>

const ICON: Partial<Record<Kind, LucideIcon>> = {
  why: CircleAlert, chosen: Check, aside: X, asides: X, open: CircleQuestionMark, opens: CircleQuestionMark, before: Undo2, after: Flag,
  check: Eye, edge: Ban, edges: Ban, within: Shield, watch: Eye, watches: Eye, gap: CircleDashed,
}
const KICK: Partial<Record<Kind, string>> = {
  why: 'Why', chosen: 'Chosen', aside: 'Set aside', asides: 'Set aside', open: 'Open question', opens: 'Open questions', before: 'Before', after: 'After',
  check: 'Check', edge: 'Not covered', edges: 'Not covered', within: 'Within', watch: 'To watch', watches: 'To watch',
}
const NAME: Record<Topic, string> = { intent: 'Intent', understanding: 'Understanding' }
const base = (f: string) => f.split('/').pop()!

// the shape a picture will have, for while it is written (its skeleton) and before it is (its ghost)
const GHOST = diagramOf(
  { status: '', problem: 'x', chosen: { label: 'x', why: '' }, setAside: [{ label: 'x', why: '' }, { label: 'x', why: '' }], open: ['x'], watch: [], sources: [] },
  { status: '', points: [{ text: 'x' }, { label: 'x', text: 'x' }, { label: 'x', text: 'x' }, { label: 'x', text: 'x' }], check: 'x', edges: [] },
)

const viewOf = <T extends Intent | Understanding>(c?: CardView): T | undefined => (c?.brief ? ((c.brief.view ?? cardOf(c.topic, c.brief)) as T) : undefined)

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
type Run = { at?: number; playing: boolean; pass: number }
/** Playing the case: the token's stop (`at`; none = at rest, the end state), going on by itself (twice through, then it
 *  rests), or paused where you stopped it and stepped by hand. */
function usePlay(beats: Beat[]) {
  const n = beats.length, key = beats.map((b) => `${b.at}${b.words}`).join('|')
  const [run, set] = useState<Run>({ playing: false, pass: 0 })
  useEffect(() => set({ playing: false, pass: 0 }), [key])
  useEffect(() => {
    if (!run.playing || run.at === undefined) return
    const t = setTimeout(() => set((c) => (!c.playing || c.at === undefined ? c : c.at + 1 < n ? { ...c, at: c.at + 1 } : c.pass === 0 ? { ...c, at: 0, pass: 1 } : { playing: false, pass: 0 })), Math.max(700, Math.min(1100, 5200 / n)))
    return () => clearTimeout(t)
  }, [run, n])
  const rest = () => set({ playing: false, pass: 0 })
  return {
    at: run.at, playing: run.playing, rest,
    toggle: () => set((c) => (c.playing ? { ...c, playing: false } : c.at !== undefined ? { ...c, playing: true } : { at: 0, playing: !reducedMotion(), pass: 0 })), // (asked for less motion: it waits at the first stop, and is stepped by hand)
    step: (by: 1 | -1) => set((c) => { const at = c.at === undefined ? (by > 0 ? 0 : n - 1) : c.at + by; return at >= n ? { playing: false, pass: 0 } : { at: Math.max(0, at), playing: false, pass: 0 } }),
    go: (i: number) => set({ at: i, playing: false, pass: 0 }),
  }
}
type Play = ReturnType<typeof usePlay>

/** The column's size, read as it changes. */
function useSize() {
  const ref = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }))
    read()
    const o = new ResizeObserver(read); o.observe(el)
    return () => o.disconnect()
  }, [])
  return [ref, size] as const
}

/** The picture of Intent and Understanding, in every state the two cards can be in. `still`: drawn only (the peek
 *  beside the Activity, which is one link to the Board as a whole). */
export function PairPicture({ d, card, still }: { d?: Discussions; card?: CardProps; still?: boolean }) {
  const ti = tileOf(d?.intent), tu = tileOf(d?.understanding)
  const i = viewOf<Intent>(d?.intent), u = viewOf<Understanding>(d?.understanding)
  const states = [ti.state, tu.state]
  const writing = states.includes('writing'), failed = states.includes('failed'), stale = states.includes('stale')
  const has = !!(i || u)
  const diagram = useMemo(() => (has ? diagramOf(i, u) : GHOST), [i, u, has])
  const theCase = useMemo(() => (has && !still ? caseOf(diagram) : undefined), [diagram, has, still])
  const beats = useMemo(() => (theCase ? beatsOf(theCase) : []), [theCase])
  const play = usePlay(beats)
  const [area, size] = useSize()
  const lay = useMemo(() => (size.w > 0 ? layoutOf(diagram, size) : undefined), [diagram, size])
  const write = card?.write
  const status = !d ? '' : writing && !has ? 'writing…' : [d.intent?.brief?.status, d.understanding?.brief?.status].filter(Boolean).join(' · ') || (failed ? 'not written' : '')
  const cost = (d?.intent?.costUsd ?? 0) + (d?.understanding?.costUsd ?? 0)
  const why = [...new Set([ti, tu].filter((t) => t.state === 'failed').map((t) => t.why?.replace(/^The card couldn.t be written:\s*/i, '')).filter(Boolean))].join(' · ')
  const staleWhy = [ti, tu].find((t) => t.state === 'stale')?.why?.replace(/^It is /, '').replace(/\.$/, '')
  return (
    <div className="pp" data-still={still ? '' : undefined} data-mode={lay?.mode} aria-label="Intent and Understanding">
      <div className="pp-head">
        <Target aria-hidden className="pp-i size-3.5 shrink-0" /><ArrowDownRight aria-hidden className="size-3 shrink-0 text-fg-4" /><Compass aria-hidden className="pp-u size-3.5 shrink-0" />
        <span className="sr-only">Intent, leading into Understanding: </span>
        {status && (still ? <span className="pp-status">{status}</span>
          : <Tip focusable side="bottom" align="start" text={`${status}${cost > 0 ? ` · $${cost.toFixed(2)} so far` : ''}`} className="pp-status-tip"><span className="pp-status">{status}</span></Tip>)}
        {writing && <span className="pp-dot" data-run aria-hidden />}
        {beats.length > 0 && <PlayHead beats={beats} play={play} />}
      </div>
      {(stale || (failed && has)) && !writing && (
        <div className="pp-note" role={failed ? 'alert' : undefined}>
          <i data-tone={failed ? 'wait' : 'idle'} aria-hidden />
          <span className="pp-note-text">{failed ? 'Update failed' : staleWhy}</span>
          {!still && write && (failed
            ? <Tip text={why || undefined}><Btn variant="ghost" size="sm" icon={RotateCcw} act={write} className="pp-note-act" onClick={() => void write.run()}>Try again</Btn></Tip>
            : <Button variant="ghost" size="sm" icon={RotateCcw} act={write} label={`Write both again · ${COST}`} tipSide="left" className="pp-note-act" onClick={() => void write.run()} />)}
        </div>
      )}
      <div ref={area} className="pp-area">
        {lay && (has ? <Drawn d={d!} diagram={diagram} lay={lay} size={size} still={still} card={card} theCase={theCase} beats={beats} play={play} tiles={{ intent: ti.state, understanding: tu.state }} />
          : <Ghost lay={lay} size={size} writing={writing || !d} />)}
        {!has && d && !writing && (
          <div className="pp-offer">
            {failed ? <p className="pp-offer-line"><i data-tone="wait" aria-hidden />Couldn’t be written{why && <span className="sr-only">: {why}</span>}</p> : <p className="pp-offer-line">Why it was done, and how it works</p>}
            {!still && write && (failed
              ? <Tip text={why || undefined}><Btn variant="outline" size="sm" icon={RotateCcw} act={write} onClick={() => void write.run()}>Try again · {COST}</Btn></Tip>
              : <Btn variant="primary" size="sm" icon={Sparkles} act={write} onClick={() => void write.run()}>Write both · {COST}</Btn>)}
          </div>
        )}
      </div>
    </div>
  )
}

/** Play, and one dot a stop of the case: the head's right end (it takes no room from the status, which gives way). */
function PlayHead({ beats, play }: { beats: Beat[]; play: Play }) {
  const on = play.at !== undefined
  return (
    <span className="pp-play" data-board-keys role="group" aria-label="Play one case through the picture" onKeyDown={(e) => playKey(e, play)}>
      <span className="pp-scrub" data-on={on ? '' : undefined}>
        {beats.map((b, k) => <Button key={k} variant="ghost" size="sm" aria-label={`Stop ${k + 1} of ${beats.length}`} aria-current={play.at === k ? 'step' : undefined} data-at={play.at === k ? '' : undefined} data-mark={b.mark} className="pp-scrub-dot" onClick={() => play.go(k)}><i /></Button>)}
      </span>
      <Button variant="ghost" size="sm" icon={play.playing ? Pause : Play} label={play.playing ? 'Pause' : 'Play it'} keys="Space" tipSide="bottom" className="pp-play-btn" onClick={play.toggle} />
    </span>
  )
}
/** The keys of a case being played: ← → step it by hand, Space plays and pauses, Esc rests it at its end. */
function playKey(e: KeyboardEvent, play: Play, plain = false): boolean {
  if ((e.target as HTMLElement).closest('textarea, input')) return false
  const by = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, 1 | -1>)[e.key]
  if (by && play.at !== undefined) { e.preventDefault(); e.stopPropagation(); play.step(by); return true }
  if (e.key === 'Escape' && play.at !== undefined) { e.preventDefault(); e.stopPropagation(); play.rest(); return true }
  if (e.key === ' ' && plain) { e.preventDefault(); e.stopPropagation(); play.toggle(); return true }
  return false
}

/** The skeleton (being written) or the ghost (not yet) of a picture: its shape at its final size, no words. */
function Ghost({ lay, size, writing }: { lay: ReturnType<typeof layoutOf>; size: { w: number; h: number }; writing: boolean }) {
  const top = Math.max(0, Math.round((size.h - lay.height) / 2))
  return (
    <div className="pp-stage" data-ghost={writing ? 'writing' : 'none'} aria-hidden style={{ width: size.w, height: lay.height, transform: `translateY(${top}px)` }}>
      <Wires lay={lay} w={size.w} />
      {lay.boxes.map((b) => <span key={b.id} className="pp-node" data-kind={b.kind} style={{ transform: `translate(${b.x}px, ${b.y}px)`, width: b.w, height: b.h }}>{badge(b)}<span className="pp-box"><span className={writing ? 'skeleton pp-bone' : 'pp-bone'} /></span></span>)}
    </div>
  )
}

function Wires({ lay, w }: { lay: ReturnType<typeof layoutOf>; w: number }) {
  return (
    <svg className="pp-wires" width={w} height={lay.height} aria-hidden>
      {lay.wires.map((x) => <path key={x.id} d={x.d} data-strong={x.strong ? '' : undefined} data-faint={x.faint ? '' : undefined} />)}
    </svg>
  )
}

const badge = (b: Box) => {
  const n = b.node, I = ICON[b.kind]
  if (b.kind === 'stepdots' || b.kind === 'gap' || b.kind === 'aside' || b.kind === 'asides' || b.kind === 'open' || b.kind === 'opens' || b.kind === 'edge' || b.kind === 'edges' || b.kind === 'within' || b.kind === 'watch' || b.kind === 'watches') return I ? <I aria-hidden className="pp-glyph" /> : null
  return <i className="pp-badge" aria-hidden>{b.kind === 'step' ? <b>{n?.n}</b> : I ? <I className="size-3" strokeWidth={2.25} /> : null}</i>
}

function Drawn({ d, diagram, lay, size, still, card, tiles, theCase, beats, play }: { d: Discussions; diagram: Diagram; lay: ReturnType<typeof layoutOf>; size: { w: number; h: number }; still?: boolean; card?: CardProps; tiles: Record<Topic, string>; theCase?: ReturnType<typeof caseOf>; beats: Beat[]; play: Play }) {
  const [cur, setCur] = useState<string>(), [hot, setHot] = useState<string>(), [pin, setPin] = useState<string>(), [lit, setLit] = useState<string[]>([])
  const stage = useRef<HTMLDivElement>(null), pop = useRef<HTMLDivElement>(null)
  const order = useMemo(() => lay.order.filter((id) => !id.startsWith('gap:')), [lay])
  const byId = useMemo(() => new Map(lay.boxes.filter((b) => b.node).map((b) => [b.id, b])), [lay])
  const top = Math.max(0, Math.round((size.h - lay.height) / 2))
  const nodeEl = (id: string) => stage.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
  // the Board: a step pointed at marks its file there; the file box you are on there marks its step here
  const fileOf = (id?: string) => (id ? byId.get(id)?.node?.file : undefined)
  useEffect(() => { if (!still) boardMark(fileOf(hot ?? pin)) }, [hot, pin, still]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => (still ? undefined : () => { boardMark(undefined) }), [still])
  // the Board's file box you are on (selected) or pointing at: every step at that file lights
  const [onBox, setOnBox] = useState<string>(), [overBox, setOverBox] = useState<string>()
  useEffect(() => (still ? undefined : onBoardFile(setOnBox)), [still])
  useEffect(() => {
    if (still) return
    const over = (e: PointerEvent) => { const k = (e.target as Element).closest?.('.xb-stage [data-node]')?.getAttribute('data-node') ?? undefined; setOverBox((o) => (o === k ? o : k)) }
    document.addEventListener('pointerover', over)
    return () => document.removeEventListener('pointerover', over)
  }, [still])
  useEffect(() => setLit(stepsAt(diagram, overBox ?? onBox)), [diagram, overBox, onBox])
  // a card pinned: beside its node, one at a time; Esc or a press outside closes it, the keys go back to the node
  useLayoutEffect(() => {
    const p = pop.current, a = pin ? nodeEl(pin) : undefined
    if (!p) return
    if (!pin || !a) { hide(p); return }
    showAt(p, a, placeOf(a))
    if (byId.get(pin)?.kind === 'open' || byId.get(pin)?.kind === 'opens') requestAnimationFrame(() => p.querySelector<HTMLElement>('[data-remark="mark"][aria-expanded="false"]')?.click()) // an open question: its answer field, ready
  }, [pin]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pin) return
    const out = (e: PointerEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !nodeEl(pin)?.contains(t)) setPin(undefined) }
    // Esc folds an open remark field first (the field's own Esc), then closes the card
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !pop.current?.querySelector('[data-remark="box"]')) { e.preventDefault(); e.stopImmediatePropagation(); const was = pin; setPin(undefined); nodeEl(was)?.focus({ preventScroll: true }) } }
    document.addEventListener('pointerdown', out, true); window.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('pointerdown', out, true); window.removeEventListener('keydown', esc, true) }
  }, [pin]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (pin && !byId.has(pin)) setPin(undefined) }, [byId, pin])
  const onKey = (e: KeyboardEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('.pp-node')?.dataset.id
    if (beats.length && playKey(e, play, !id || play.at !== undefined)) return // a case being played takes the arrows and Space; with none, Space plays it unless a node has the focus (it pins)
    if ((e.key === 'Enter' || e.key === ' ') && id) { e.preventDefault(); setCur(id); setPin(pin === id ? undefined : id); return } // (said here, not left to the button: one toggle per press)
    const by = ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 } as Record<string, 1 | -1>)[e.key]
    if (!by || (e.target as HTMLElement).closest('textarea')) return
    e.preventDefault(); e.stopPropagation()
    const to = stepIn(order, cur, by)
    if (to) { setCur(to); nodeEl(to)?.focus({ preventScroll: true }) }
  }
  // the token at rest on a step: that step's own card (the one pointing shows) opens beside it
  const beat = play.at !== undefined ? beats[play.at] : undefined
  useEffect(() => {
    if (!beat) return
    const el = nodeEl(beat.at)
    if (el) { try { el.focus({ preventScroll: true, focusVisible: true } as FocusOptions) } catch { el.focus({ preventScroll: true }) } setCur(beat.at) }
  }, [play.at]) // eslint-disable-line react-hooks/exhaustive-deps
  // back at rest: the card the token left open closes
  useEffect(() => { if (play.at === undefined && stage.current?.contains(document.activeElement) && (document.activeElement as HTMLElement)?.closest('.pp-node') && !pin) (document.activeElement as HTMLElement).blur() }, [play.at]) // eslint-disable-line react-hooks/exhaustive-deps
  const ghost = ghostAt(beats, play.at), proof = useMemo(() => proofOf(beats), [beats]), cover = useMemo(() => coverOf(diagram), [diagram])
  const notes = (t: Topic) => d[t]?.remarks ?? {}
  const repo = card?.prId?.split('#')[0], sha = /^[0-9a-f]{7,40}$/.exec(d.understanding?.brief?.version.split(':')[0] ?? '')?.[0]
  const href = (f: string, lines?: string) => { const [a, z] = (lines ?? '').split(/[-–]/).map((x) => Number(x.trim())); return repo && sha ? `https://github.com/${repo}/blob/${sha}/${f}${a ? `#L${a}${z ? `-L${z}` : ''}` : ''}` : undefined }
  const pinned = pin ? byId.get(pin)?.node : undefined
  const dotsAt = (hot && byId.get(hot)?.kind === 'step' ? hot : undefined) ?? (cur && byId.get(cur)?.kind === 'step' ? cur : undefined) ?? lit.find((x) => byId.get(x)?.kind === 'step')
  const dotStep = dotsAt ? byId.get(dotsAt)?.node : undefined

  const item = (b: Box) => {
    if (b.kind === 'gap') return <GapNode key={b.id} b={b} topic={b.id === 'gap:intent' ? 'intent' : 'understanding'} state={tiles[b.id === 'gap:intent' ? 'intent' : 'understanding']} card={still ? undefined : card} />
    if (b.kind === 'stepdots') return <span key={b.id} className="pp-dotsline" style={{ transform: `translate(${b.x}px, ${b.y}px)`, width: b.w, height: b.h }}>{/* the same three slots at rest and on a step, each of a set size: only their words change */}<b>{dotStep?.n}</b><span className="pp-dotsline-l" data-rest={dotStep ? undefined : ''}>{dotStep ? dotStep.label : `${diagram.steps.length} steps`}</span><code>{dotStep?.file ? base(dotStep.file) : ''}</code></span>
    const n = b.node!
    const said = !!notes(n.topic)[n.id]?.text?.trim() || !!n.of?.some((x) => notes(x.topic)[x.id]?.text?.trim())
    const inner = <>{badge(b)}<NodeWords b={b} proof={still ? undefined : proof[b.id]} cover={still ? undefined : cover[b.id]} />{n.changed && <i className="pp-new" aria-hidden />}{said && <i className="pp-said" aria-hidden />}</>
    const style = { transform: `translate(${b.x}px, ${b.y}px)`, width: b.w, height: b.h }
    const attrs = { 'data-id': b.id, 'data-kind': b.kind, 'data-mode': lay.mode, 'data-play': beat?.at === b.id ? '' : undefined, 'data-proof': proof[b.id], 'data-hot': hot === b.id ? '' : undefined, 'data-lit': lit.includes(b.id) ? '' : undefined, 'data-pinned': pin === b.id ? '' : undefined }
    if (still) return <span key={b.id} className="pp-node" {...attrs} style={style}>{inner}</span>
    const said2 = `${KICK[n.kind] ?? `Step ${n.n}`}: ${n.text}${n.file ? `, in ${base(n.file)}` : ''}${n.changed ? ', new since you last looked' : ''}`
    return (
      // (its card lines up with the column's right edge, whatever the node's own width: --pp-dx, pair.css)
      <span key={b.id} className="contents" style={{ '--pp-dx': `${Math.max(0, Math.round(size.w - b.x - b.w))}px` } as React.CSSProperties}>
      <HoverCard {...placeAt(b, lay.height)} off={pin === b.id} card={<NodeCard n={n} sources={n.kind === 'why' || n.kind === 'chosen' ? diagram.sources : undefined} hint />}>
        <Btn variant="ghost" size="sm" className="pp-node" {...attrs} style={style} aria-label={said2} aria-expanded={pin === b.id} tabIndex={(cur ?? order[0]) === b.id ? 0 : -1}
             onPointerEnter={() => setHot(b.id)} onPointerLeave={() => setHot((h) => (h === b.id ? undefined : h))}
             onFocus={() => { setCur(b.id); setHot(b.id) }} onBlur={() => setHot((h) => (h === b.id ? undefined : h))}
             onClick={() => { setCur(b.id); setPin(pin === b.id ? undefined : b.id) }}>{inner}</Btn>
      </HoverCard>
      </span>
    )
  }
  return (
    <>
      <div ref={stage} className="pp-stage" data-col data-board-keys={still ? undefined : ''} role={still ? undefined : 'group'} aria-label={still ? undefined : 'The picture: arrows walk it, Enter pins a node'} onKeyDown={still ? undefined : onKey}
           style={{ width: size.w, height: lay.height, transform: `translateY(${top}px)`, '--pp-col': `${size.w}px`, '--pp-tw': size.w >= 380 ? '9.5rem' : '6rem' } as React.CSSProperties}>
        <Wires lay={lay} w={size.w} />
        {lay.boxes.map(item)}
        {!still && beat && <Token at={beat.at} words={beat.words} kind={beat.mark} beside={ghost?.at === beat.at} byId={byId} dense={lay.mode === 'dense'} />}
        {!still && beat && ghost && <Token at={ghost.at} words={ghost.words} kind="ghost" byId={byId} dense={lay.mode === 'dense'} />}
      </div>
      {!still && (
        <div ref={pop} popover="manual" role="dialog" aria-label={pinned ? `${KICK[pinned.kind] ?? `Step ${pinned.n}`}, pinned` : undefined} className="pop hover-card pp-pin" style={{ '--pp-col': `${size.w}px`, '--pp-dx': `${pin && byId.get(pin) ? Math.max(0, Math.round(size.w - byId.get(pin)!.x - byId.get(pin)!.w)) : 0}px` } as React.CSSProperties}>
          {pinned && (
            <Remarks target={d[pinned.topic]!.target} topic={pinned.topic} notes={notes(pinned.topic)} onChange={card?.onChange ?? (() => {})} onSend={card?.onSteer} openOn="click">
              <NodeCard n={pinned} sources={pinned.kind === 'why' || pinned.kind === 'chosen' ? diagram.sources : undefined} noted />
              <div className="pp-pin-acts">
                {pinned.file && <Button variant="ghost" size="sm" icon={Crosshair} onClick={() => { boardShow(pinned.file!); setPin(undefined) }}>On the board</Button>}
                {pinned.file && href(pinned.file, pinned.lines) && <a className="pp-pin-link" href={href(pinned.file, pinned.lines)} target="_blank" rel="noreferrer">{base(pinned.file)}{pinned.lines ? ` ${pinned.lines}` : ''}<ExternalLink aria-hidden className="size-3" /></a>}
                <Button variant="ghost" size="sm" icon={X} label="Close" keys="Esc" tipSide="bottom" className="ml-auto" onClick={() => { const was = pin; setPin(undefined); if (was) nodeEl(was)?.focus({ preventScroll: true }) }} />
              </div>
            </Remarks>
          )}
        </div>
      )}
    </>
  )
}

/** The case's token, on the picture's own layer (nothing reflows): a soft pill at the right of the step it is resting on, with
 *  its state (a dot passing through, ✓ at the end), or the old behaviour's ghost, stopped dim with ✕ where it broke.
 *  It moves by transform alone. In the dense layout it is a dot over the badge, the state an icon. */
function Token({ at, words, kind, beside, byId, dense }: { at: string; words: string; kind: 'start' | 'pass' | 'end' | 'ghost'; beside?: boolean; byId: Map<string, Box>; dense: boolean }) {
  const b = byId.get(at)
  if (!b) return null
  const Mark = kind === 'end' ? Check : kind === 'ghost' ? X : null
  const x = dense ? (b.kind === 'step' ? b.x + (DOT - 16) / 2 : 3) : 0
  const y = b.y + (b.h - (dense ? 16 : 20)) / 2
  return (
    <span className="pp-tok" data-kind={kind} data-dense={dense ? '' : undefined} data-beside={beside ? '' : undefined} style={{ transform: `translate(${beside && !dense ? 'calc(-1 * (var(--pp-tw, 6rem) + 4px))' : `${x}px`}, ${y}px)` }} aria-hidden>
      {Mark ? <Mark className="size-3" strokeWidth={2.5} /> : <i />}
      {!dense && <span>{words}</span>}
    </span>
  )
}

/** Where a node's card opens: inside the column, at the column's width (pair.css), under the node in the picture's upper
 *  half and over it in its lower half, so it covers other nodes of the picture and not the board's answer box beside it
 *  (the browser flips it when the window has no room there). */
const placeAt = (b: Box, height: number) => ({ side: b.y + b.h / 2 < height / 2 ? 'bottom' : 'top', align: 'end' }) as const
/** A pinned card opens under its node (folding its remark field then only moves its foot); the browser flips it up when the window has no room. */
function placeOf(_a: HTMLElement) { return { side: 'bottom', align: 'end' } as const }

/** A node's few words, by its kind and the layout's size: a step's file as a small chip, on its own line when there is room. */
function NodeWords({ b, proof, cover }: { b: Box; proof?: 'fail' | 'ok'; cover?: 'tested' | 'open' }) {
  const n = b.node!
  if (b.kind === 'step' && b.w <= DOT) return null // a numbered dot: its number is its badge
  // a step's file as a chip: under its words when there is a second line, beside them when the box is wide enough to
  // keep the words whole, else only in its card (and on the board, which marks it)
  const two = !!n.file && b.kind === 'step' && b.h >= 38
  const file = n.file && b.kind === 'step' && (two || b.w - IN >= 250) ? <code className="pp-file">{base(n.file)}</code> : undefined
  const label = <span className="pp-label">{b.short && n.short ? n.short : n.label}</span>
  const marks = (proof || cover) && b.w > DOT ? (
    <span className="pp-marks" aria-hidden>
      {cover && <i data-cover={cover}>{cover === 'tested' ? <Check strokeWidth={2.5} /> : <Circle strokeWidth={2} />}</i>}
      {proof && <i data-proof={proof}>{proof === 'ok' ? <Check strokeWidth={2.5} /> : <X strokeWidth={2.5} />}</i>}
    </span>
  ) : null
  return (
    <span className="pp-box" data-two={two ? '' : undefined} data-wrap={b.wrap ? '' : undefined}>
      {two ? <span className="pp-line">{label}{marks}</span> : <>{label}{marks}</>}
      {file}
    </span>
  )
}

/** What a node says in full: its kind, its whole text, the why, an example, where it is, and (the decision) its sources. */
function NodeCard({ n, sources, hint, noted }: { n: DNode; sources?: string[]; hint?: boolean; noted?: boolean }) {
  const I = ICON[n.kind]
  const line = (x: DNode) => {
    const body = <><p className="pp-card-text">{x.text}</p>{x.why && <p className="pp-card-why"><b>{x.kind === 'aside' ? 'Not, because' : 'Because'}</b> {x.why}</p>}{x.example && <p className="pp-card-why"><b>For example</b> {x.example}</p>}</>
    return noted ? <Noted key={x.id} id={x.id}><div className="pp-card-line">{body}</div></Noted> : <div key={x.id} className="pp-card-line">{body}</div>
  }
  return (
    <div className="pp-card">
      <p className="pp-card-kick">
        {n.kind === 'step' ? <i className="pp-badge" aria-hidden><b>{n.n}</b></i> : I && <I aria-hidden className="size-3.5" data-kind={n.kind} />}
        <span>{KICK[n.kind] ?? `Step ${n.n}`}</span>
        {n.file && <code className="pp-file">{base(n.file)}{n.lines ? ` ${n.lines}` : ''}</code>}
        {n.changed && <span className="pp-card-new">new since you looked</span>}
      </p>
      {n.of ? n.of.map(line) : line(n)}
      {!!sources?.length && <p className="pp-card-src">From {sources.join(' · ')}</p>}
      {hint && <p className="pp-card-hint">Click to pin{n.kind === 'open' ? ' and answer' : ' and remark'}</p>}
    </div>
  )
}

/** The half not written yet: one dashed node, with what writes it and what that costs (both are written together). */
function GapNode({ b, topic, state, card }: { b: Box; topic: Topic; state: string; card?: CardProps }) {
  const write = card?.write
  return (
    <div className="pp-gap" style={{ transform: `translate(${b.x}px, ${b.y}px)`, width: b.w, height: b.h }}>
      <i className="pp-badge" aria-hidden>{topic === 'intent' ? <Target className="size-3" /> : <Compass className="size-3" />}</i>
      <span className="pp-gap-box">
        <span className="pp-gap-words"><b>{NAME[topic]}</b> · {state === 'writing' ? 'writing…' : state === 'failed' ? 'couldn’t be written' : 'not written yet'}</span>
        {write && state !== 'writing' && <Btn variant="outline" size="sm" icon={state === 'failed' ? RotateCcw : Sparkles} act={write} className="pp-gap-act" onClick={() => void write.run()}>{state === 'failed' ? 'Try again' : 'Write'} · {COST}</Btn>}
      </span>
    </div>
  )
}

