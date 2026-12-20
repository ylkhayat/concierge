// A diagram the Board draws itself. The agent (or the maker) gives the data only: who talks to whom, in what order, and
// what is new, changed or missing. The look is ours, designed once: responsive (an svg that fills its frame), the
// theme's tokens only, the words on the marks themselves, no legend, no captions. Pure: data in, an HTML fragment out
// (served like any visual: sandboxed, server/boardVisuals.ts).
import * as v from 'valibot'
import { Flow, FLOW_HINT, flowHtml, soundFlow } from './flow.ts'

const short = (n: number) =>
  v.pipe(
    v.string(),
    v.transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, n)),
    v.minLength(1),
  )
const Step = v.object({
  from: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(5)),
  to: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(5)),
  label: v.optional(short(28)),
  state: v.optional(v.picklist(['new', 'changed', 'gap'])),
})
const Sequence = v.object({
  kind: v.literal('sequence'),
  actors: v.pipe(v.array(short(16)), v.minLength(2), v.maxLength(6)),
  panels: v.pipe(
    v.array(v.object({ title: v.optional(short(24)), steps: v.pipe(v.array(Step), v.minLength(1), v.maxLength(8)) })),
    v.minLength(1),
    v.maxLength(2),
  ),
})
type Sequence = v.InferOutput<typeof Sequence>
export const Diagram = v.variant('kind', [Sequence, Flow])
export type Diagram = v.InferOutput<typeof Diagram>

/** How to write one, for the agent and the maker. */
const SEQUENCE_HINT =
  '{"kind":"sequence","actors":[NAME,…],"panels":[{"title":"Before","steps":[{"from":I,"to":I,"label":WORDS,"state":"new"|"changed"|"gap"}]},{"title":"After","steps":[…]}]}: ' +
  '2 to 6 actors (short names), 1 or 2 panels (two for a before and after, on the same actors), at most 8 steps a panel in the order they happen; from and to are indexes into actors (the same index: the actor does it itself); ' +
  'label at most 4 words, said on the arrow; state only where it matters: new (added by the change), changed, gap (it is missing or it fails)'
export const DIAGRAM_HINT = `one of two. A flow that plays (the one to choose for how a system behaves, a before and after, a path a request takes): ${FLOW_HINT}. Or, for a plain order of calls between a few actors, a sequence: ${SEQUENCE_HINT}`

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const COL = 150,
  TOP = 74,
  ROW = 56
const INK = { new: 'var(--accent)', changed: 'var(--warn)', gap: 'var(--bad)' }
const WORD = { new: 'new', changed: 'changed', gap: 'missing' }

const CSS =
  '.dg{display:flex;flex-wrap:wrap;gap:12px 40px;justify-content:center;padding:8px 12px 12px}' +
  '.dg-p{flex:1 1 320px;min-width:0;max-width:760px}' +
  '.dg-h{margin:0 0 4px;font:590 11px/1.4 var(--font);letter-spacing:.07em;text-transform:uppercase;color:var(--fg-3)}' +
  '.dg svg{display:block;width:100%;height:auto;overflow:visible}' +
  '.dg-a{font:590 12.5px var(--font);fill:var(--fg-1);text-anchor:middle}' +
  '.dg-l{stroke:var(--line);stroke-width:1;stroke-dasharray:3 4}' +
  '.dg-t{font:12px var(--font);fill:var(--fg-1)}.dg-w{fill:var(--fg-3)}' +
  '.dg-s{opacity:0;animation:dg-in .45s ease-out forwards;animation-delay:calc(var(--i)*.35s + .15s)}' +
  '@keyframes dg-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}'

function panel(d: Sequence, p: Sequence['panels'][number]): string {
  const n = d.actors.length,
    W = COL * n,
    H = TOP + (p.steps.length - 1) * ROW + 30
  const x = (i: number) => COL / 2 + Math.min(i, n - 1) * COL
  const heads = d.actors
    .map(
      (a, i) =>
        `<text class="dg-a" x="${x(i)}" y="20">${esc(a)}</text><line class="dg-l" x1="${x(i)}" y1="34" x2="${x(i)}" y2="${H - 6}"/>`,
    )
    .join('')
  const steps = p.steps
    .map((s, i) => {
      const y = TOP + i * ROW,
        ink = s.state ? INK[s.state] : 'var(--fg-3)',
        a = x(s.from),
        b = x(s.to)
      const word = s.state ? `<tspan class="dg-w"> · ${WORD[s.state]}</tspan>` : ''
      const text = (tx: number, anchor: string) =>
        s.label || s.state
          ? `<text class="dg-t" x="${tx}" y="${a === b ? y + 4 : y - 10}" text-anchor="${anchor}">${esc(s.label ?? '')}${word}</text>`
          : ''
      let mark: string
      if (a === b) {
        // the actor does it itself: a small block on its line, the words beside it (inside the picture at either edge)
        const last = s.from >= n - 1
        mark = `<rect x="${a - 7}" y="${y - 12}" width="14" height="24" rx="4" fill="none" stroke="${ink}" stroke-width="2"/>${text(last ? a - 16 : a + 16, last ? 'end' : 'start')}`
      } else {
        const dir = b > a ? 1 : -1,
          tip = b - dir * 2
        const head =
          s.state === 'gap'
            ? `<path d="M ${tip - 5} ${y - 5} L ${tip + 5} ${y + 5} M ${tip + 5} ${y - 5} L ${tip - 5} ${y + 5}" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>`
            : `<path d="M ${tip} ${y} l ${-dir * 9} -5 v 10 z" fill="${ink}"/>`
        mark =
          `<line x1="${a}" y1="${y}" x2="${tip - dir * (s.state === 'gap' ? 8 : 7)}" y2="${y}" stroke="${ink}" stroke-width="2" stroke-linecap="round"${s.state === 'gap' ? ' stroke-dasharray="5 5"' : ''}/>` +
          `<circle cx="${a}" cy="${y}" r="3" fill="${ink}"/>${head}${text((a + b) / 2, 'middle')}`
      }
      return `<g class="dg-s" style="--i:${i}">${mark}</g>`
    })
    .join('')
  return (
    `<section class="dg-p">${p.title ? `<h4 class="dg-h">${esc(p.title)}</h4>` : ''}` +
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(p.title ?? 'Sequence')}">${heads}${steps}</svg></section>`
  )
}

/** The diagram as an HTML fragment: one svg a panel, side by side where there is room, one under the other where not. */
export const diagramHtml = (d: Diagram): string =>
  d.kind === 'flow'
    ? flowHtml(d)
    : `<style>${CSS}</style><div class="dg">${d.panels.map((p) => panel(d, p)).join('')}</div>`

/** A diagram from what a model wrote (an object, or its JSON as text, fenced or not): none when it is not one. */
export function diagramOf(raw: unknown): Diagram | undefined {
  let x = raw
  if (typeof x === 'string') {
    const m = /\{[\s\S]*\}/.exec(x)
    try {
      x = m ? JSON.parse(m[0]) : undefined
    } catch {
      return undefined
    }
  }
  const r = v.safeParse(Diagram, x)
  if (!r.success) return undefined
  return r.output.kind === 'flow' ? soundFlow(r.output) : r.output
}
