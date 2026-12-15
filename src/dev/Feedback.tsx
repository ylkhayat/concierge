// Prototypes of ways to tell Concierge what you know (dev server: /?gallery=feedback). Mock data, nothing is sent.
// a source marks · b one-tap responses · e assumptions first · f takeaway first. Not wired into the real cards.
import { useState } from 'react'

type Src = 'pr' | 'code' | 'guess'
const LINES: { text: string; src: Src }[] = [
  { text: 'Teams removed members to save money and lost their data and history.', src: 'pr' },
  { text: 'A paused state keeps everything the member made; billing only has to skip it.', src: 'code' },
  { text: 'Paused seats probably still count toward the plan minimum.', src: 'guess' },
  { text: 'Notifications already skip paused members, the same check as sign-in.', src: 'code' },
  { text: 'Admins likely wanted a pause, not an export.', src: 'guess' },
]
const SRC = { pr: 'stated in the PR', code: 'read from the code', guess: "the agent's guess" } as const

const Panel = ({
  id,
  title,
  hint,
  children,
}: {
  id: string
  title: string
  hint: string
  children: React.ReactNode
}) => (
  <section className="space-y-3 rounded-card bg-surface-1 p-5 ring-1 ring-line">
    <header>
      <h2 className="text-body font-semibold text-fg-1">
        <span className="mr-2 font-mono text-meta text-fg-4">{id}</span>
        {title}
      </h2>
      <p className="text-small text-fg-3">{hint}</p>
    </header>
    {children}
  </section>
)

function Sources() {
  return (
    <ul className="space-y-2">
      {LINES.map((l) => (
        <li
          key={l.text}
          className={`flex items-baseline gap-3 rounded-ctl px-2 py-1 ${l.src === 'guess' ? 'bg-wait/10 ring-1 ring-wait/30' : ''}`}
        >
          <span
            className={`w-28 shrink-0 text-micro ${l.src === 'guess' ? 'font-semibold text-wait-text' : 'text-fg-4'}`}
          >
            {SRC[l.src]}
          </span>
          <span className={`text-small ${l.src === 'guess' ? 'text-fg-1' : 'text-fg-2'}`}>{l.text}</span>
        </li>
      ))}
    </ul>
  )
}

const ACTS = ['Knew this', 'New to me', 'Doubt it', 'Wrong'] as const
function OneTap() {
  const [said, setSaid] = useState<Record<number, string>>({})
  const [note, setNote] = useState<Record<number, string>>({})
  return (
    <ul className="space-y-3">
      {LINES.map((l, i) => (
        <li key={l.text} className="space-y-1">
          <p className="text-small text-fg-2">{l.text}</p>
          {/* the row is reserved: a note replaces the buttons' hint in place, nothing below moves */}
          <div className="flex h-8 items-center gap-1.5">
            {ACTS.map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={said[i] === a}
                onClick={() => setSaid({ ...said, [i]: said[i] === a ? '' : a })}
                className={`h-7 rounded-ctl px-2.5 text-meta ring-1 ${said[i] === a ? (a === 'Wrong' ? 'bg-fail/10 text-fail-text ring-fail/30' : 'bg-accent-soft text-accent-text ring-line-strong') : 'text-fg-3 ring-line hover:bg-hover'}`}
              >
                {a}
              </button>
            ))}
            {said[i] === 'Wrong' && (
              <input
                autoFocus
                aria-label="What is wrong"
                placeholder="What is wrong? (one line)"
                value={note[i] ?? ''}
                onChange={(e) => setNote({ ...note, [i]: e.target.value })}
                className="h-7 min-w-0 flex-1 rounded-ctl bg-fill px-2 text-meta text-fg-1 ring-1 ring-line-strong"
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

const ASSUMED = [
  'Paused seats still count toward the plan minimum.',
  'A pause does not end by itself.',
  'Billing runs once a day, so a pause lands at the next run.',
]
function Assumptions() {
  const [v, setV] = useState<Record<number, 'ok' | 'no'>>({})
  const left = ASSUMED.length - Object.keys(v).length
  return (
    <div className="space-y-2">
      <p className="text-meta text-fg-3" aria-live="polite">
        {left
          ? `${left} of ${ASSUMED.length} assumptions wait on you`
          : 'All answered. The agent builds on your answers.'}
      </p>
      {ASSUMED.map((t, i) => (
        <div key={t} className="flex items-center gap-3 rounded-ctl bg-fill px-3 py-2">
          <span className="flex-1 text-small text-fg-1">{t}</span>
          {(['ok', 'no'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={v[i] === k}
              onClick={() => setV({ ...v, [i]: k })}
              className={`h-7 w-20 rounded-ctl text-meta ring-1 ${v[i] === k ? (k === 'ok' ? 'bg-ok/10 text-ok-text ring-ok/30' : 'bg-fail/10 text-fail-text ring-fail/30') : 'text-fg-3 ring-line hover:bg-hover'}`}
            >
              {k === 'ok' ? 'Correct' : 'Not so'}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

function Takeaway() {
  const [pushed, setPushed] = useState(false)
  return (
    <div className="space-y-3">
      {/* one line is always reserved: before the push it holds a quiet placeholder, after it the sentence */}
      <p
        className={`flex h-9 items-center rounded-ctl px-3 text-small ${pushed ? 'bg-accent-soft text-fg-1' : 'bg-fill text-fg-4'}`}
      >
        {pushed
          ? 'Since you last looked: the pause now also skips the nightly digest, and the minimum-seats rule is untouched.'
          : 'The takeaway of the next push appears here.'}
      </p>
      <button
        type="button"
        onClick={() => setPushed(!pushed)}
        className="h-7 rounded-ctl px-2.5 text-meta text-fg-3 ring-1 ring-line hover:bg-hover"
      >
        {pushed ? 'Reset' : 'Simulate a push'}
      </button>
    </div>
  )
}

export function Feedback() {
  return (
    <div className="mx-auto max-w-3xl space-y-5 px-6 py-8">
      <h1 className="text-display font-semibold text-fg-1">Feedback prototypes</h1>
      <Panel
        id="a"
        title="Where each line comes from"
        hint="Quiet label per line; the agent's guesses are the ones that draw the eye."
      >
        <Sources />
      </Panel>
      <Panel
        id="b"
        title="One tap per line"
        hint="Knew this, New to me, Doubt it, Wrong (opens a one-line note in the reserved row)."
      >
        <OneTap />
      </Panel>
      <Panel
        id="e"
        title="Assumptions first"
        hint="What the agent assumed without evidence, confirmed or denied in one tap."
      >
        <Assumptions />
      </Panel>
      <Panel id="f" title="Takeaway first" hint="After a push: one sentence on what changed, in a reserved line.">
        <Takeaway />
      </Panel>
    </div>
  )
}
