// The presence lab (dev server only: /?gallery=presence): the grammar of dev/overhaul/presence.md played on one made-up
// page, so each interaction is seen and judged before any real page changes. Nothing is sent anywhere. What is decided
// here (which phase follows which, where an agent shows, when a look settles) is src/next/presence/presence.ts, the same
// module the app's own list, page and chat box will read; this file only draws it and lets you cause each event.
//   the agents   a row an agent: its domain and its task, and a dot for how it stands. The ones that need you are first
//   the page     six spots; the spot of the agent you are on is marked, in place (nothing travels)
//   the chat box who your words go to, the receipt of routed words, and what a settled look opens
//   the side     every event of the agent you are on, and the table of phases
// In the address: &dwell=600|1500|3000 (how long a look must last), &on=<domain> (start on that agent).
// Keys: Alt+↓ / ↑ walk the rows, Esc is the front desk.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Button } from '../design/Button.tsx'
import { Dot } from '../design/Dot.tsx'
import { Segmented } from '../design/Segmented.tsx'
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
import './presence.css'

const SPOTS = ['Problem', 'Solution', 'Outcome', 'server/land.ts', 'Publish', 'CI'] as const
const ROOM = 7 // rows the list has room for in the lab
const LIMIT = 3 // agents at work at once: one more waits for a machine
const DWELLS = [600, 1500, GRACE_MS] as const
const LEAVE_MS = 300

type Agent = {
  key: string
  domain: string // the part of the product it is in: "Billing", "Stacks"
  task: string // what it is doing there, as a verb and its object
  phase: Phase
  spot: number
  kids: number // other agents on the same piece of work: a count on this row, never a row of their own
  ask?: string
  leaving?: true
  hit?: number // your words just reached it
}
type Msg = { id: number; text: string; to: string | 'new'; name: string; why: string; sendAt: number }

const q = new URLSearchParams(location.search)
const START: Agent[] = [
  { key: 'a1', domain: 'Stacks', task: 'Retry the land when a lease is refused', phase: 'working', spot: 1, kids: 0 },
  {
    key: 'a2',
    domain: 'Billing',
    task: 'Publish the invoice fixes',
    phase: 'asks',
    spot: 4,
    kids: 0,
    ask: 'Two fixes are ready. Land them now, or wait for the red check?',
  },
  { key: 'a3', domain: 'Fix ledger', task: 'Rename the patch fields', phase: 'queued', spot: 3, kids: 0 },
]
const MORE: [string, string][] = [
  ['Board', 'Review the camera follower'],
  ['CI', 'Fix the red check on main'],
  ['Settings', 'Draft replies on the skills page'],
  ['Front desk', 'Prove the routing rules'],
]
const working = (p: Phase) => p === 'thinking' || p === 'working' || p === 'asks'
/** The ones that need you first (a question, then a failure, then an ending to read); the rest in the order they came. */
const RANK: Partial<Record<Phase, number>> = { asks: 0, failed: 1, done: 2 }
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

export function PresenceLab() {
  const [agents, setAgents] = useState<Agent[]>(START)
  const [dwell, setDwell] = useState<number>(() =>
    DWELLS.includes(Number(q.get('dwell')) as never) ? Number(q.get('dwell')) : GRACE_MS,
  )
  // (settled from the start: nothing drains while the page loads)
  const [att, setAtt] = useState<Attention>(() => ({
    on: START.find((a) => a.domain === q.get('on'))?.key ?? 'desk',
    since: 0,
    settled: true,
  }))
  const [msg, setMsg] = useState<Msg>()
  const [text, setText] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const ids = useRef(START.length)
  const on = agents.find((a) => a.key === att.on)
  const rows = agents
    .map((a, i) => ({ a, i }))
    .sort((x, y) => (RANK[x.a.phase] ?? 9) - (RANK[y.a.phase] ?? 9) || x.i - y.i)
    .map((x) => x.a)
  const order = rows.filter((a) => !a.leaving).map((a) => a.key)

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
        // (it works on the next thing: the page's mark fades to the next spot)
        const spot = e === 'work' ? (a.spot + 1) % SPOTS.length : a.spot
        return { ...a, phase, spot, ...(phase === 'gone' && { leaving: true as const }) }
      }),
    )
    // what there is to read changed: the look starts again
    setAtt((a) => (a.on === key ? { on: key, since: Date.now(), settled: false } : a))
  }, [])
  // gone: its row fades, then it is out of the list
  useEffect(() => {
    const gone = agents.filter((a) => a.leaving).map((a) => a.key)
    if (!gone.length) return
    const t = setTimeout(() => {
      setAgents((all) => all.filter((a) => !gone.includes(a.key)))
      setAtt((a) => (gone.includes(a.on) ? attend(a, 'desk', Date.now()) : a))
    }, LEAVE_MS)
    return () => clearTimeout(t)
  }, [agents])

  // ── a new agent: its row comes in where it will stay ──
  const spawn = useCallback((named?: { domain: string; task: string }) => {
    const n = ++ids.current
    const key = `a${n}`
    const [domain, task] = MORE[n % MORE.length]
    setAgents((all) => [
      ...all,
      { key, domain, task, ...named, phase: 'arriving', spot: n % SPOTS.length, kids: 0, hit: Date.now() },
    ])
    setTimeout(() => {
      setAgents((all) => {
        const busy = all.filter((x) => x.key !== key && working(x.phase)).length
        return all.map((x) =>
          x.key === key && x.phase === 'arriving'
            ? { ...x, phase: next('arriving', busy >= LIMIT ? 'queue' : 'seated') }
            : x,
        )
      })
    }, 700)
  }, [])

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
    (m: Pick<Msg, 'to' | 'text'>) => {
      if (m.to === 'new') return spawn({ domain: 'New work', task: cut(m.text, 48) })
      // they reach its row: the row answers once, in place
      setAgents((all) => all.map((a) => (a.key === m.to ? { ...a, hit: Date.now() } : a)))
      const a = agents.find((x) => x.key === m.to)
      if (a?.phase === 'asks') send(a.key, 'answer')
      else if (a?.phase === 'done') send(a.key, 'think')
    },
    [agents, send, spawn],
  )
  const say = () => {
    const words = text.trim()
    if (!words) return
    setText('')
    // the agent you are on: you chose it, the words go at once
    if (on) return deliver({ to: on.key, text: words })
    const named = agents.find((a) => !a.leaving && words.toLowerCase().includes(a.domain.toLowerCase()))
    setMsg({
      id: Date.now(),
      text: words,
      to: named?.key ?? 'new',
      name: named ? `${named.domain} · ${named.task}` : 'a new agent',
      why: named ? `${named.domain} is named` : 'no agent is on it',
      sendAt: Date.now() + waitOf('routed'),
    })
  }
  useEffect(() => {
    if (!msg || now < msg.sendAt) return
    setMsg(undefined)
    deliver(msg)
  }, [msg, now, deliver])

  // ── what the page says: one sentence of where you are and what happens next ──
  const left = msg ? Math.max(0, Math.ceil((msg.sendAt - now) / 1000)) : 0
  const asking = agents.filter((a) => a.phase === 'asks').length
  const nowLine = msg
    ? msg.to === 'new'
      ? `A new agent starts in ${left} s.`
      : `Your words go to ${msg.name.split(' · ')[0]} in ${left} s.`
    : !on
      ? `Front desk. ${order.length} agent${order.length === 1 ? '' : 's'}${asking ? `, ${asking} waiting for you` : ''}.`
      : att.settled || !settledOf(on.phase)
        ? `${on.domain} is ${LOOK[on.phase].words}.`
        : on.phase === 'asks'
          ? `${on.domain} is waiting for you. Stay, and its question opens.`
          : on.phase === 'done'
            ? `${on.domain} finished. Stay, and its row goes.`
            : `${on.domain} failed. Stay, and the reason opens.`
  const draining = !att.settled && !!on && !!settledOf(on.phase)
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
        <div className="pl-stage">
          {/* the agents: a row each, its domain and its task. Nothing else */}
          <nav className="pl-list" aria-label="Agents">
            <h2 className="pl-list-head">
              <span>Agents</span>
              <span className="nums">{order.length}</span>
            </h2>
            <div className="pl-rows" style={{ '--room': ROOM } as CSSProperties}>
              {rows.map((a) => {
                const focused = att.on === a.key
                return (
                  <button
                    key={a.key}
                    type="button"
                    className="pl-row"
                    data-on={focused ? '' : undefined}
                    data-phase={a.phase}
                    data-leaving={a.leaving ? '' : undefined}
                    aria-pressed={focused}
                    title={`${a.domain} · ${a.task}: ${LOOK[a.phase].words}`}
                    onClick={() => go(a.key)}
                  >
                    <Dot
                      tone={LOOK[a.phase].tone}
                      live={LOOK[a.phase].motion === 'breathe'}
                      hollow={a.phase === 'queued'}
                      label={LOOK[a.phase].words}
                    />
                    <span className="pl-row-domain">{a.domain}</span>
                    <span className="pl-row-task">{a.task}</span>
                    {a.kids > 0 && <span className="pl-row-kids nums">+{a.kids}</span>}
                    {a.hit && <span key={a.hit} className="pl-hit" />}
                    {focused && draining && <span key={att.since} className="pl-drain" />}
                  </button>
                )
              })}
            </div>
          </nav>

          <div className="pl-work">
            <div className="pl-page" aria-label="A made-up page">
              {SPOTS.map((s, i) => {
                const here = on && placeOf(on.phase, true) === 'spot' && on.spot === i ? on : undefined
                return (
                  <div key={s} className="pl-spot" data-spot={i} data-here={here ? here.phase : undefined}>
                    <span className="pl-spot-head">
                      <span className="min-w-0 truncate text-small font-medium text-fg-2">{s}</span>
                      {/* who is here, said where you are looking: it fades in, in place */}
                      {here && (
                        <span key={here.key} className="pl-tag">
                          <Dot tone={LOOK[here.phase].tone} live={LOOK[here.phase].motion === 'breathe'} />
                          <span className="min-w-0 truncate">{here.domain}</span>
                        </span>
                      )}
                    </span>
                    <span className="pl-lines" aria-hidden />
                  </div>
                )
              })}
            </div>

            <div className="pl-box" data-agent={on ? '' : undefined}>
              <div className="pl-to">
                {on ? (
                  <span key={on.key} className="pl-to-name">
                    <span className="text-fg-3">{on.domain}</span>
                    <span className="min-w-0 truncate font-medium text-fg-1">{on.task}</span>
                  </span>
                ) : (
                  <span key="desk" className="pl-to-name">
                    <span className="font-medium text-fg-1">Front desk</span>
                    <span className="min-w-0 truncate text-fg-3">Your words go to the right agent</span>
                  </span>
                )}
                {on && (
                  <Button variant="ghost" size="sm" keys="Escape" onClick={() => go('desk')}>
                    Front desk
                  </Button>
                )}
              </div>
              {/* one slot, always there at its height: the receipt of routed words, or what a settled look opened */}
              <div className="pl-slot">
                {msg ? (
                  <div className="pl-card" key={msg.id}>
                    <span className="pl-card-words">
                      → {msg.name}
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
                    <span className="pl-card-words">
                      {sett.open === 'question'
                        ? (on.ask ?? 'Two ways forward. Which one?')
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
                  placeholder={on ? `Say something to ${on.domain}` : 'Say what you want done'}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <Button variant="primary" size="sm" type="submit" disabled={!text.trim()}>
                  Send
                </Button>
              </form>
            </div>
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
              <Button variant="quiet" size="sm" disabled={order.length >= ROOM} onClick={() => spawn()}>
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
            <p className="text-meta text-fg-4">Alt+↓ / ↑ walk the rows. Esc is the front desk.</p>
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
                    <td>{placeOf(p, true) === 'spot' ? 'marked on the page' : 'its row only'}</td>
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
