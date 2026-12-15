// How it works, as a small sequence picture (Flow.tsx draws it): a few actors as lifelines, the messages between them top
// to bottom, Before and Now over the same actors. Pure: the picture the page falls back on when the agent wrote none
// (drawn from the steps), the heights it takes at each size, and where every actor, arrow and label goes.
import { FLOW_MAX, type Msg, type Picture } from '../../../server/sequence.ts'

export type Side = 'before' | 'now'
type Step = { id: string; label: string; file?: string; changed?: boolean }
type Src = { steps: Step[]; after?: { label: string }; before?: { label: string } }
type Dim = { row: number; head: number; chip: number }
const DIM: Record<'comfortable' | 'compact' | 'dense', Dim> = {
  comfortable: { row: 32, head: 24, chip: 22 },
  compact: { row: 26, head: 24, chip: 22 },
  dense: { row: 22, head: 22, chip: 20 },
}
const PAD = 8,
  END = 24,
  PX = 10
const cut = (s: string, n: number) => s.split(' ').filter(Boolean).slice(0, n).join(' ')
const SMALL = /^(the|a|an|of|on|in|to|for|with|and|or|at|by|from|as|is|its|it|then|so)$/i
/** At most `n` words, never ending on a small one ("pauses the" is "pauses"). */
const few = (s: string, n: number) => {
  const w = s.split(' ').filter(Boolean)
  if (w.length <= n) return s
  const k = w.slice(0, n)
  while (k.length > 1 && SMALL.test(k[k.length - 1])) k.pop()
  return k.join(' ')
}

/** A picture drawn from what a card has without one: the actors are the files' short names (4 at most), each step one
 *  message from its file's actor to the next step's, the card's "before" one bad message. Nothing to draw: undefined. */
export function deriveFlow(d: Src): Picture | undefined {
  const steps = d.steps.slice(0, FLOW_MAX.msgs)
  if (!steps.length) return undefined
  const words = (f: string) =>
    f
      .replace(/\.\w+$/, '')
      .replace(/[-_.]+/g, ' ')
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .trim()
      .toLowerCase()
  const nice = (b: string) => {
    const t = b.charAt(0).toUpperCase() + b.slice(1)
    return t.length > FLOW_MAX.actor ? `${t.slice(0, FLOW_MAX.actor - 1)}…` : t
  }
  const stem = (f?: string) => (f ? words(f.split('/').pop() ?? '') : '')
  const area = (f?: string) => {
    const p = f?.split('/') ?? []
    return p.length > 1 ? words(p[p.length - 2]) : ''
  }
  // the actor of a file: its name in words; when there are more files than lifelines, the folder it is in (its area)
  const stems = new Set(steps.map((s) => stem(s.file)).filter(Boolean))
  const byArea =
    stems.size > FLOW_MAX.actors &&
    new Set(steps.map((s) => area(s.file) || stem(s.file)).filter(Boolean)).size <= FLOW_MAX.actors
  const name = (f?: string) => nice(byArea ? area(f) || stem(f) : stem(f))
  const named = steps.map((s) => (s.file ? name(s.file) : ''))
  const actors: string[] = []
  const at = (n: string) => {
    const k = actors.findIndex((a) => a.toLowerCase() === n.toLowerCase())
    if (k >= 0) return k
    if (actors.length < FLOW_MAX.actors) {
      actors.push(n)
      return actors.length - 1
    }
    return actors.length - 1
  }
  // (a step with no file is the actor before it, else the one after it, else its own first words; never a generic "Change")
  const who = steps.map((s, k) => {
    const n =
      named[k] ||
      named.slice(0, k).reverse().find(Boolean) ||
      named.slice(k + 1).find(Boolean) ||
      nice(few(s.label, 2).toLowerCase())
    return at(n)
  })
  if (actors.length < 2) {
    actors.unshift('Caller')
    who.forEach((_, k) => {
      who[k] += 1
    })
  }
  const num = (id: string) => Number(id.split(':')[1])
  const now: Msg[] = steps.map((s, k) => {
    const to = k + 1 < steps.length ? who[k + 1] : who[k]
    return {
      from: who[k],
      to,
      say: terse(s.label, actors[who[k]]),
      step: num(s.id),
      ...(s.changed && { mark: 'changed' as const }),
    }
  })
  if (d.after) now[now.length - 1] = { ...now[now.length - 1], end: cut(d.after.label, FLOW_MAX.end) }
  const first = who[0],
    other = who.find((w) => w !== first) ?? (first === 0 ? 1 : 0)
  const before: Msg[] | undefined = d.before
    ? [{ from: first, to: other, say: 'the old way', mark: 'bad', end: cut(d.before.label, FLOW_MAX.end) }]
    : undefined
  return { actors, ...(before && { before }), now }
}

const MOST_WORDS = 3,
  MOST_CHARS = 22
/** What a step says in a sketch: its verb and object in at most three words (22 letters), without the leading word that is its
 *  own actor or a file or function name ("Brainrunner reads meetingdone calls" is "reads meetingdone calls"). */
export function terse(label: string, actor = ''): string {
  let w = label.split(/\s+/).filter((x) => x && !/^(the|a|an|its|it)$/i.test(x))
  const flat = actor.toLowerCase().replace(/[^a-z\d]/g, '')
  const filey = (x: string) =>
    /[_./()]|[a-z][A-Z]|\d/.test(x) ||
    (flat.length >= 4 &&
      x.length >= 4 &&
      (flat.startsWith(x.toLowerCase().replace(/[^a-z\d]/g, '')) ||
        x
          .toLowerCase()
          .replace(/[^a-z\d]/g, '')
          .startsWith(flat)))
  while (w.length > 2 && filey(w[0])) w = w.slice(1)
  let k = Math.min(MOST_WORDS, w.length),
    out = few(w.slice(0, k).join(' '), k)
  while (out.length > MOST_CHARS && k > 1) {
    k--
    out = few(w.slice(0, k).join(' '), k)
  }
  return out.length > MOST_CHARS ? `${out.slice(0, MOST_CHARS - 1)}…` : out
}

export const rowsOf = (f: Picture) => Math.max(f.before?.length ?? 0, f.now.length, 1)
/** One height for both sides: the taller one's rows. */
export function flowHeight(f: Picture, mode: keyof typeof DIM, tight = false): number {
  const m = DIM[mode],
    row = m.row - (tight ? 2 : 0)
  return PAD + m.head + 6 + m.chip + 4 + rowsOf(f) * row + END + PAD - 2
}

export type Geo = {
  w: number
  h: number
  compact: boolean
  narrow: boolean
  row: number
  head: number
  chip: number
  top: number
  endY: number
  actors: { name: string; text: string; short: boolean; cut: boolean; x: number; w: number }[]
  side: Record<Side, { msgs: Item[]; loop?: string; end?: { text: string; bad: boolean; x: number } }>
}
export type Item = {
  msg: Msg
  i: number
  y: number
  rowY: number
  x1: number
  x2: number
  self: boolean
  path: string
  len: number
  label: { x: number; w: number; text: string; align: 'center' | 'left' | 'right' }
  hit: { x: number; w: number }
}
const initials = (n: string) =>
  n
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 3)
    .toUpperCase() || n.slice(0, 2)
const CH = (mode: keyof typeof DIM) => (mode === 'dense' ? 5.9 : 6.5) // an average character of a message's words, in px

/** Where everything goes, for a width and a size. `compact`: the labels cut to two words, the actors to their initials. */
export function geoOf(
  f: Picture,
  w: number,
  mode: keyof typeof DIM,
  tight = false,
  extra: (side: Side, i: number) => number = () => 0,
): Geo {
  const m = DIM[mode],
    row = m.row - (tight ? 2 : 0),
    n = f.actors.length,
    colW = (w - 2 * PX) / n
  const compact = mode === 'dense' || colW < 62
  const narrow = colW < 70,
    cw = Math.min(colW - 4, 104)
  const actors = f.actors.map((name, k) => {
    const cutOff = name.length * (narrow ? 5.8 : 6.6) + (narrow ? 10 : 14) > cw,
      short = w < 260 && (mode === 'dense' || cutOff)
    return {
      name,
      text: short ? initials(name) : name,
      short,
      cut: cutOff && !short,
      x: PX + colW * (k + 0.5),
      w: short ? Math.min(cw, 40) : cw,
    }
  })
  const top = PAD + m.head + 6 + m.chip + 4
  const rows = rowsOf(f),
    endY = top + rows * row
  const one = (msgs: Msg[], sd: Side): Item[] =>
    msgs.map((msg, i) => {
      const rowY = top + i * row,
        y = rowY + row - (mode === 'dense' ? 6 : 7),
        a = actors[msg.from].x,
        b = actors[msg.to].x
      const text = compact ? few(msg.say, 2) : msg.say,
        est = Math.min(Math.ceil(text.length * CH(mode) + 6 + extra(sd, i)), w - 2 * 4)
      const self = msg.from === msg.to
      if (self) {
        const right = a + 30 + est <= w - 4,
          s = right ? 1 : -1,
          top2 = y - 9
        const path = `M${a + s * 3} ${top2} H${a + s * 15} Q${a + s * 19} ${top2} ${a + s * 19} ${top2 + 4} V${y - 4} Q${a + s * 19} ${y} ${a + s * 15} ${y} H${a + s * 7} M${a + s * 11} ${y - 3} L${a + s * 7} ${y} L${a + s * 11} ${y + 3}`
        const lx = right ? a + 26 : a - 26 - est
        const s2 = right ? 1 : -1,
          l = Math.max(4, lx),
          hx = Math.max(2, Math.min(a - 8, l)),
          hz = Math.min(w - 2, Math.max(a + 24, l + est))
        return {
          msg,
          i,
          y,
          rowY,
          x1: a,
          x2: a + s2 * 16,
          self,
          path,
          len: 1,
          label: { x: l, w: est, text, align: right ? 'left' : 'right' },
          hit: { x: hx, w: hz - hx },
        }
      }
      const s = b > a ? 1 : -1,
        x1 = a + s * 4,
        x2 = b - s * 4
      const path = `M${x1} ${y} H${x2} M${x2 - s * 5} ${y - 3} L${x2} ${y} L${x2 - s * 5} ${y + 3}`
      const lx = Math.max(4, Math.min(w - 4 - est, Math.min(x1, x2) - 2))
      const left = Math.min(lx, Math.min(a, b) - 4),
        right = Math.max(lx + est, Math.max(a, b) + 4)
      return {
        msg,
        i,
        y,
        rowY,
        x1,
        x2,
        self,
        path,
        len: Math.abs(x2 - x1),
        label: { x: lx, w: est, text, align: 'left' },
        hit: { x: Math.max(2, left), w: Math.min(w - 4, right) - Math.max(2, left) },
      }
    })
  const now = one(f.now, 'now'),
    before = f.before ? one(f.before, 'before') : []
  const endOf = (msgs: Msg[]) => [...msgs].reverse().find((x) => x.end)
  const side = (items: Item[], msgs: Msg[], bad: boolean): Geo['side'][Side] => {
    const e = endOf(msgs)
    return {
      msgs: items,
      ...(bad && loopOf(items, w) && { loop: loopOf(items, w) }),
      ...(e?.end && { end: { text: e.end, bad, x: PX } }),
    }
  }
  return {
    w,
    h: flowHeight(f, mode, tight),
    compact,
    narrow,
    row,
    head: m.head,
    chip: m.chip,
    top,
    endY,
    actors,
    side: { before: side(before, f.before ?? [], true), now: side(now, f.now, false) },
  }
}

const AGAIN = /\b(same|again|back|loop|stuck|repeat|forever|never)\b/i
/** A bracket from the bad message back up to where it started again, when the old way looped: a message said twice (same
 *  parts, same words), else an ending that says it came back. Undefined when it did not loop. */
function loopOf(items: Item[], w: number): string | undefined {
  if (items.length < 2) return undefined
  let j = -1,
    t = -1
  items.forEach((it, k) => {
    if (j >= 0) return
    const e = items.findIndex(
      (o, q) =>
        q < k &&
        o.msg.from === it.msg.from &&
        o.msg.to === it.msg.to &&
        o.msg.say.toLowerCase() === it.msg.say.toLowerCase(),
    )
    if (e >= 0) {
      j = k
      t = e
    }
  })
  if (j < 0) {
    const bad = items.findIndex((it) => it.msg.mark === 'bad'),
      b = bad >= 0 ? bad : items.length - 1
    if (b > 0 && items.some((it) => it.msg.end && AGAIN.test(it.msg.end))) {
      j = b
      t = 0
    }
  }
  if (j <= t || t < 0) return undefined
  const A = items[j],
    B = items[t],
    xs = (it: Item) => Math.max(it.x1, it.x2),
    xa = xs(A) + 5,
    xb = xs(B) + 5,
    xr = Math.min(w - 5, Math.max(xa, xb) + 12)
  return `M${xa} ${A.y} H${xr - 4} Q${xr} ${A.y} ${xr} ${A.y - 4} V${B.y + 4} Q${xr} ${B.y} ${xr - 4} ${B.y} H${xb} M${xb + 5} ${B.y - 3} L${xb} ${B.y} L${xb + 5} ${B.y + 3}`
}

/** The arrow `at` (in the side's order) has been reached by a token at `at`: nothing yet when `at` is before it. */
export const reached = (i: number, at: number | undefined) => at === undefined || i <= at
