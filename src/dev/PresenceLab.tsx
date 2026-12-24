// The presence lab (dev server only: /?gallery=presence): the grammar of dev/overhaul/presence.md played on one made-up
// page, so each interaction is seen and judged before any real page changes. Nothing is sent anywhere. What is decided
// here (which phase follows which, where a cursor is, when a look settles) is src/next/presence/presence.ts, the same
// module the app's own strip, cursor and chat box will read; this file only draws it and lets you cause each event.
//   the page     six spots an agent can work on
//   the strip    the front desk's seat, then a seat an agent: home. A cursor rests there, in its colour
//   the chat box who your words go to, the receipt of routed words, and what a settled look opens
//   the side     every event of the agent you are on, and the table of phases
// In the address: &dwell=600|1500|3000 (how long a look must last), &on=<label> (start on that agent).
// Keys: Alt+↓ / ↑ walk the seats, Esc is the front desk.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Button } from '../design/Button.tsx'
import { Dot } from '../design/Dot.tsx'
import { Segmented } from '../design/Segmented.tsx'
import { freeHue, hueVar } from '../next/cursor/hue.ts'
import {
  attend,
  can,
  GRACE_MS,
  LOOK,
  next,
  PHASES,
  placeOf,
  settle,
  settledOf,
  waitOf,
  type Attention,
  type Event,
  type Phase,
} from '../next/presence/presence.ts'
import '../next/cursor/cursor.css'
import './presence.css'

const ARROW = 'M2 1.5 L2 17.5 L6.4 13.6 L9.4 20.2 L12.4 18.9 L9.5 12.4 L15.6 12.2 Z'
const SPOTS = ['Problem', 'Solution', 'Outcome', 'server/land.ts', 'Publish', 'CI'] as const
const SEATS = 5
const LIMIT = 3 // agents at work at once: one more waits for a machine
const DWELLS = [600, 1500, GRACE_MS] as const
const LEAVE_MS = 220

type Agent = {
  key: string
  label: string
  hue: number
  phase: Phase
  spot: number
  kids: number // other agents on the same piece of work: they sit under this seat, never in one of their own
  out?: true // arriving: it has left the chat box for its seat
  leaving?: true
}
type Msg = { id: number; text: string; to: string | 'new'; label: string; why: string; sendAt: number }
type Fly = { id: number; to: string; go: boolean }
type Pos = { x: number; y: number; s: number; ms: number }

const q = new URLSearchParams(location.search)
const START: Agent[] = [
  { key: 'a1', label: '#102', hue: 205, phase: 'working', spot: 1, kids: 0 },
  { key: 'a2', label: 'AC-200', hue: 165, phase: 'asks', spot: 4, kids: 0 },
  { key: 'a3', label: '#110', hue: 330, phase: 'queued', spot: 3, kids: 0 },
]
const ASKS: Record<string, string> = {
  'AC-200': 'Publish lands two fixes on #104. Land them now, or wait for the red check?',
}
const working = (p: Phase) => p === 'thinking' || p === 'working' || p === 'asks'

function Glyph({ hollow }: { hollow?: boolean }) {
  return (
    <svg viewBox="0 0 20 22" data-hollow={hollow ? '' : undefined} aria-hidden>
      <path d={ARROW} />
    </svg>
  )
}

export function PresenceLab() {
  const [agents, setAgents] = useState<Agent[]>(START)
  const [seats, setSeats] = useState<(string | undefined)[]>(() => [
    ...START.map((a) => a.key),
    ...Array<undefined>(SEATS - START.length).fill(undefined),
  ])
  const [dwell, setDwell] = useState<number>(() =>
    DWELLS.includes(Number(q.get('dwell')) as never) ? Number(q.get('dwell')) : GRACE_MS,
  )
  // (settled from the start: nothing drains while the page loads)
  const [att, setAtt] = useState<Attention>(() => ({
    on: START.find((a) => a.label === q.get('on'))?.key ?? 'desk',
    since: 0,
    settled: true,
  }))
  const [msg, setMsg] = useState<Msg>()
  const [flies, setFlies] = useState<Fly[]>([])
  const [text, setText] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [pos, setPos] = useState<Record<string, Pos>>({})
  const [size, setSize] = useState(0)
  const stage = useRef<HTMLDivElement>(null)
  const ids = useRef(START.length)
  const by = new Map(agents.map((a) => [a.key, a]))
  const on = by.get(att.on)
  const order = seats.filter((k): k is string => !!k && !!by.get(k) && !by.get(k)!.leaving)

  // ── time: one clock for the dwell and for words on their way ──
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(t)
  }, [])
  useEffect(() => setAtt((a) => settle(a, now, dwell)), [now, dwell])

  // ── an event of one agent ──
  const send = useCallback((key: string, e: Event) => {
    setAgents((all) =>
      all.map((a) => {
        if (a.key !== key || !can(a.phase, e)) return a
        const phase = next(a.phase, e)
        // (it works on the next thing: its cursor goes on)
        const spot = e === 'work' && a.phase !== 'arriving' ? (a.spot + 1) % SPOTS.length : a.spot
        return { ...a, phase, spot, ...(phase === 'gone' && { leaving: true as const }) }
      }),
    )
    // what there is to read changed: the look starts again
    setAtt((a) => (a.on === key ? { on: key, since: Date.now(), settled: false } : a))
  }, [])
  // gone: it fades where it is, then its seat is empty (the seat stays, so no other moves)
  useEffect(() => {
    const gone = agents.filter((a) => a.leaving).map((a) => a.key)
    if (!gone.length) return
    const t = setTimeout(() => {
      setAgents((all) => all.filter((a) => !gone.includes(a.key)))
      setSeats((s) => s.map((k) => (k && gone.includes(k) ? undefined : k)))
      setAtt((a) => (gone.includes(a.on) ? attend(a, 'desk', Date.now()) : a))
    }, LEAVE_MS)
    return () => clearTimeout(t)
  }, [agents])

  // ── a new agent: born in the chat box, it travels to its seat ──
  const spawn = useCallback(
    (label?: string) => {
      const free = seats.indexOf(undefined)
      if (free < 0) return
      const n = ++ids.current
      const key = `a${n}`
      const a: Agent = {
        key,
        label: label ?? `#${100 + n * 3}`,
        hue: freeHue(
          agents.map((x) => x.hue),
          n,
        ),
        phase: 'arriving',
        spot: n % SPOTS.length,
        kids: 0,
      }
      setAgents((all) => [...all, a])
      setSeats((s) => s.map((k, i) => (i === free ? key : k)))
      setTimeout(() => setAgents((all) => all.map((x) => (x.key === key ? { ...x, out: true } : x))), 60)
      setTimeout(() => {
        setAgents((all) => {
          const busy = all.filter((x) => x.key !== key && working(x.phase)).length
          return all.map((x) =>
            x.key === key && x.phase === 'arriving'
              ? { ...x, phase: next('arriving', busy >= LIMIT ? 'queue' : 'seated') }
              : x,
          )
        })
      }, 760)
    },
    [agents, seats],
  )

  // ── your look ──
  const go = useCallback((key: string) => setAtt((a) => attend(a, key, Date.now())), [])
  const sett = on && att.settled ? settledOf(on.phase) : undefined
  // a settled look on an agent that finished: it has been seen
  useEffect(() => {
    if (on && sett && 'event' in sett) send(on.key, sett.event)
  }, [on, sett, send])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return go('desk')
      if (!e.altKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
      e.preventDefault()
      const ring = ['desk', ...order]
      const i = Math.max(0, ring.indexOf(att.on))
      go(ring[(i + (e.key === 'ArrowDown' ? 1 : ring.length - 1)) % ring.length])
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [att.on, order, go])

  // ── your words ──
  const deliver = useCallback(
    (m: Pick<Msg, 'to' | 'label'>) => {
      if (m.to === 'new') return spawn(m.label)
      const id = Date.now()
      setFlies((f) => [...f, { id, to: m.to, go: false }])
      setTimeout(() => setFlies((f) => f.map((x) => (x.id === id ? { ...x, go: true } : x))), 40)
      setTimeout(() => {
        setFlies((f) => f.filter((x) => x.id !== id))
        const a = agents.find((x) => x.key === m.to)
        if (a?.phase === 'asks') send(a.key, 'answer')
        else if (a?.phase === 'done') send(a.key, 'think')
      }, 620)
    },
    [agents, send, spawn],
  )
  const say = () => {
    const words = text.trim()
    if (!words) return
    setText('')
    // the agent you are on: you chose it, the words go at once
    if (on) return deliver({ to: on.key, label: on.label })
    const named = agents.find((a) => !a.leaving && words.toLowerCase().includes(a.label.toLowerCase()))
    const fresh = /#\d+|[A-Z]{2,}-\d+/.exec(words)?.[0]
    setMsg({
      id: Date.now(),
      text: words,
      to: named?.key ?? 'new',
      label: named?.label ?? fresh ?? `#${100 + (ids.current + 1) * 3}`,
      why: named ? `${named.label} is named` : 'no agent is on it',
      sendAt: Date.now() + waitOf('routed'),
    })
  }
  useEffect(() => {
    if (!msg || now < msg.sendAt) return
    setMsg(undefined)
    deliver(msg)
  }, [msg, now, deliver])

  // ── where each cursor is: read from the seats and the spots, so the layer follows any size ──
  useLayoutEffect(() => {
    const root = stage.current
    if (!root) return
    const o = root.getBoundingClientRect()
    const at = (sel: string, dx = 0, dy = 0, s = 1): Omit<Pos, 'ms'> | undefined => {
      const el = root.querySelector(sel)
      if (!el) return undefined
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left - o.left + dx), y: Math.round(r.top - o.top + dy), s }
    }
    const want: Record<string, Omit<Pos, 'ms'> | undefined> = {}
    for (const a of agents) {
      const place = a.phase === 'arriving' ? (a.out ? 'seat' : 'box') : placeOf(a.phase, att.on === a.key)
      want[a.key] =
        place === 'spot'
          ? at(`[data-spot="${a.spot}"]`, 18, 40)
          : place === 'box'
            ? at('[data-box-glyph]', 0, 0, 0.62)
            : (at(`[data-glyph="${a.key}"]`, 0, 0, 0.62) ?? pos[a.key])
    }
    for (const f of flies) want[`fly${f.id}`] = f.go ? at(`[data-glyph="${f.to}"]`) : at('[data-box-glyph]')
    const out: Record<string, Pos> = {}
    let changed = Object.keys(pos).length !== Object.keys(want).length
    for (const [k, w] of Object.entries(want)) {
      if (!w) continue
      const p = pos[k]
      if (p && p.x === w.x && p.y === w.y && p.s === w.s) out[k] = p
      else {
        // (a longer way takes longer, within the lengths of something travelling)
        const d = p ? Math.hypot(w.x - p.x, w.y - p.y) : 0
        out[k] = { ...w, ms: p ? Math.round(Math.min(720, Math.max(280, 200 + d * 0.5))) : 0 }
        changed = true
      }
    }
    if (changed) setPos(out)
  }, [agents, att.on, flies, size]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!stage.current) return
    const ro = new ResizeObserver(() => setSize((n) => n + 1))
    ro.observe(stage.current)
    return () => ro.disconnect()
  }, [])

  // ── what the page says: one sentence of where you are and what happens next ──
  const left = msg ? Math.max(0, Math.ceil((msg.sendAt - now) / 1000)) : 0
  const asking = agents.filter((a) => a.phase === 'asks').length
  const nowLine = msg
    ? msg.to === 'new'
      ? `A new agent starts on ${msg.label} in ${left} s.`
      : `Your words go to ${msg.label} in ${left} s.`
    : !on
      ? `Front desk. ${order.length} agent${order.length === 1 ? '' : 's'}${asking ? `, ${asking} waiting for you` : ''}.`
      : att.settled
        ? `${on.label} is ${LOOK[on.phase].words}.`
        : on.phase === 'asks'
          ? `${on.label} is waiting for you. Stay, and its question opens.`
          : on.phase === 'done'
            ? `${on.label} finished. Stay, and it leaves its seat.`
            : on.phase === 'failed'
              ? `${on.label} failed. Stay, and the reason opens.`
              : `${on.label} is ${LOOK[on.phase].words}.`
  const draining = !att.settled && (!on || !!settledOf(on.phase))
  const hue = on ? hueVar(on.hue) : {}
  const act = (e: Event, words: string) => (
    <Button variant="quiet" size="sm" disabled={!on || !can(on.phase, e)} onClick={() => on && send(on.key, e)}>
      {words}
    </Button>
  )

  return (
    <div className="pl" style={{ '--dwell': `${dwell}ms` } as CSSProperties}>
      <header className="pl-head">
        <div className="min-w-0">
          <h1 className="text-title font-semibold text-fg-1">Presence</h1>
          <p className="text-small text-fg-3">
            One grammar for every agent on every page. Cause an event on the right, and watch what the screen does.
          </p>
        </div>
        <div className="pl-head-acts">
          <span className="text-meta text-fg-4">A look settles after</span>
          <Segmented
            size="sm"
            label="How long a look must last"
            value={String(dwell)}
            options={DWELLS.map((d) => ({ id: String(d), label: `${d / 1000} s` }))}
            onChange={(v) => setDwell(Number(v))}
          />
        </div>
      </header>

      <div className="pl-main">
        <div ref={stage} className="pl-stage">
          <div className="pl-page" aria-label="A made-up page">
            {SPOTS.map((s, i) => {
              const here = on && placeOf(on.phase, true) === 'spot' && on.spot === i ? on : undefined
              return (
                <div
                  key={s}
                  className="pl-spot"
                  data-spot={i}
                  data-here={here ? here.phase : undefined}
                  style={here ? hueVar(here.hue) : undefined}
                >
                  <span className="text-small font-medium text-fg-2">{s}</span>
                  <span className="pl-lines" aria-hidden />
                </div>
              )
            })}
          </div>

          <div className="pl-foot">
            <div className="pl-strip" role="group" aria-label="Who the chat box talks to">
              <button
                type="button"
                className="pl-seat"
                data-on={!on ? '' : undefined}
                aria-pressed={!on}
                title="Front desk: routes your words"
                onClick={() => go('desk')}
              >
                <span className="pl-glyph">
                  <Glyph />
                </span>
                {!on && draining && <span key={att.since} className="pl-drain" />}
              </button>
              {seats.map((k, i) => {
                const a = k ? by.get(k) : undefined
                if (!a) return <span key={i} className="pl-seat" data-empty="" />
                const focused = att.on === a.key
                return (
                  <button
                    key={i}
                    type="button"
                    className="pl-seat"
                    style={hueVar(a.hue)}
                    data-on={focused ? '' : undefined}
                    data-phase={a.phase}
                    aria-pressed={focused}
                    title={`${a.label}: ${LOOK[a.phase].words}`}
                    onClick={() => go(a.key)}
                  >
                    {/* its place at home: an outline while its cursor is out on the page */}
                    <span className="pl-glyph" data-glyph={a.key}>
                      <Glyph hollow />
                    </span>
                    <span className="pl-seat-name">{a.label}</span>
                    <span className="pl-seat-mark">
                      {a.phase === 'asks' && <Dot tone="wait" />}
                      {a.phase === 'done' && <Dot tone="ok" />}
                      {a.phase === 'failed' && <Dot tone="fail" />}
                    </span>
                    {a.kids > 0 && <span className="pl-kids nums">+{a.kids}</span>}
                    {focused && draining && <span key={att.since} className="pl-drain" />}
                  </button>
                )
              })}
            </div>

            <div className="pl-box" style={hue} data-agent={on ? '' : undefined}>
              <div className="pl-to">
                <span className="pl-glyph" data-box-glyph>
                  <Glyph />
                </span>
                <span className="min-w-0 truncate text-small text-fg-2">
                  {on ? (
                    <>
                      <span className="font-medium text-fg-1">{on.label}</span> · {LOOK[on.phase].words}
                    </>
                  ) : (
                    <>
                      <span className="font-medium text-fg-1">Front desk</span> · routes your words
                    </>
                  )}
                </span>
              </div>
              {/* one slot, always there at its height: the receipt of routed words, or what a settled look opened */}
              <div className="pl-slot">
                {msg ? (
                  <div className="pl-card" key={msg.id}>
                    <span className="min-w-0 truncate text-small text-fg-1">
                      → {msg.label} · {msg.to === 'new' ? 'new agent' : 'steering its agent'}
                      <span className="text-fg-4"> · {msg.why}</span>
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => (setText(msg.text), setMsg(undefined))}>
                      Undo
                    </Button>
                    <Button variant="quiet" size="sm" onClick={() => setMsg({ ...msg, sendAt: 0 })}>
                      Send now
                    </Button>
                    <span className="pl-drain" data-grace="" />
                  </div>
                ) : on && sett && 'open' in sett ? (
                  <div className="pl-card" data-opened={sett.open}>
                    <Dot tone={sett.open === 'question' ? 'wait' : 'fail'} />
                    <span className="min-w-0 truncate text-small text-fg-1">
                      {sett.open === 'question'
                        ? (ASKS[on.label] ?? 'Two ways forward. Which one?')
                        : 'The push was refused: someone else moved the branch.'}
                    </span>
                    {sett.open === 'question' ? (
                      <Button variant="primary" size="sm" onClick={() => send(on.key, 'answer')}>
                        Answer
                      </Button>
                    ) : (
                      <>
                        <Button variant="primary" size="sm" onClick={() => send(on.key, 'retry')}>
                          Retry
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => send(on.key, 'stop')}>
                          Set aside
                        </Button>
                      </>
                    )}
                  </div>
                ) : null}
              </div>
              <form
                className="pl-say"
                onSubmit={(e) => {
                  e.preventDefault()
                  say()
                }}
              >
                <input
                  aria-label="Message"
                  className="pl-input"
                  placeholder={on ? `Say something to ${on.label}` : 'Say what you want done, or name an agent'}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <Button variant="primary" size="sm" type="submit" disabled={!text.trim()}>
                  Send
                </Button>
              </form>
            </div>
          </div>

          {/* the cursors, over the page and the strip: they take no clicks and no room */}
          <div className="pl-layer" aria-hidden>
            {agents.map((a) => {
              const p = pos[a.key]
              if (!p) return null
              const place = a.phase === 'arriving' ? 'box' : placeOf(a.phase, att.on === a.key)
              return (
                <div
                  key={a.key}
                  className="pl-cur"
                  data-motion={LOOK[a.phase].motion}
                  data-phase={a.phase}
                  data-place={place}
                  data-leaving={a.leaving ? '' : undefined}
                  style={{
                    ...hueVar(a.hue),
                    transform: `translate(${p.x}px, ${p.y}px) scale(${p.s})`,
                    transitionDuration: `${p.ms}ms`,
                  }}
                >
                  <Glyph />
                  <span className="pl-tag">
                    {a.label} · {LOOK[a.phase].words}
                  </span>
                </div>
              )
            })}
            {flies.map((f) => {
              const p = pos[`fly${f.id}`]
              return p ? (
                <span
                  key={f.id}
                  className="pl-fly"
                  data-go={f.go ? '' : undefined}
                  style={{ transform: `translate(${p.x}px, ${p.y}px)`, transitionDuration: `${p.ms || 1}ms` }}
                />
              ) : null
            })}
          </div>
        </div>

        <aside className="pl-side">
          <p className="pl-now" role="status">
            {nowLine}
          </p>

          <section className="pl-group">
            <h2 className="text-micro text-fg-4">The agent you are on</h2>
            <div className="pl-acts">
              {act('work', 'Works on the page')}
              {act('think', on?.phase === 'queued' ? 'A machine is free' : 'Thinks')}
              {act('ask', 'Asks you')}
              {act('answer', 'You answer')}
              {act('finish', 'Finishes')}
              {act('fail', 'Fails')}
              {act('retry', 'Retry')}
              {act('stop', 'Stop')}
              <Button
                variant="quiet"
                size="sm"
                disabled={!on}
                onClick={() =>
                  on && setAgents((all) => all.map((a) => (a.key === on.key ? { ...a, kids: a.kids + 1 } : a)))
                }
              >
                A second agent on this work
              </Button>
            </div>
          </section>

          <section className="pl-group">
            <h2 className="text-micro text-fg-4">Anywhere</h2>
            <div className="pl-acts">
              <Button variant="quiet" size="sm" disabled={!seats.includes(undefined)} onClick={() => spawn()}>
                A new agent starts
              </Button>
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  const a = agents.find((x) => x.key !== att.on && can(x.phase, 'ask'))
                  if (a) send(a.key, 'ask')
                }}
              >
                Another agent asks
              </Button>
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  const a = agents.find((x) => x.key !== att.on && can(x.phase, 'finish'))
                  if (a) send(a.key, 'finish')
                }}
              >
                Another agent finishes
              </Button>
            </div>
            <p className="text-meta text-fg-4">Alt+↓ / ↑ walk the seats. Esc is the front desk.</p>
          </section>

          <section className="pl-group">
            <h2 className="text-micro text-fg-4">Every phase</h2>
            <table className="pl-table">
              <tbody>
                {PHASES.filter((p) => p !== 'gone').map((p) => (
                  <tr key={p} data-now={on?.phase === p ? '' : undefined}>
                    <td>
                      <Dot tone={LOOK[p].tone} hollow={p === 'queued'} />
                    </td>
                    <td className="text-fg-1">{LOOK[p].words}</td>
                    <td>
                      {placeOf(p, true) === 'spot'
                        ? 'on the page'
                        : placeOf(p, true) === 'box'
                          ? 'from the box'
                          : 'in its seat'}
                    </td>
                    <td>until {LOOK[p].leaves}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </aside>
      </div>
    </div>
  )
}
