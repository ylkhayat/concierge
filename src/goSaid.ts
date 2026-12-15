// A go, as the conversation shows it. What Concierge sends the agent when you choose a direction (server/moves.ts
// planGo) is written for the agent: "I chose…", lists, and an instruction about the steps that come later. Shown raw it
// read as a wall of text ending in a step's JSON. Here the same message is read back into its parts, so the bubble
// says what you chose, what the agent does, what you decided, what is left out and what Concierge runs afterwards.
// The format is Concierge's own (one writer, planGo), and a message that doesn't fit it is shown as it is.
export type GoSaid = {
  title: string
  does: string[]
  decided: { q: string; a: string }[]
  not: string[]
  later: { kind?: string; text: string }[]
  failed: string[]
  words: string[]
}

const items = (body: string) =>
  body
    .split('\n')
    .map((l) => l.replace(/^- /, '').trim())
    .filter(Boolean)
/** Steps listed after an instruction sentence: plain "- publish: text" lines, or (older messages) each step's JSON. */
const steps = (body: string): GoSaid['later'] => {
  const json = [...body.matchAll(/\{[^{}]*\}/g)].flatMap((m) => {
    try {
      const x = JSON.parse(m[0]) as { act?: string; text?: string }
      return x.text ? [{ kind: x.act, text: x.text }] : []
    } catch {
      return []
    }
  })
  if (json.length) return json
  return body
    .split('\n')
    .filter((l) => l.startsWith('- '))
    .map((l) => {
      const m = /^- (\w+): (.+)$/.exec(l)
      return m ? { kind: m[1], text: m[2] } : { text: l.slice(2) }
    })
}

export function goSaid(text: string): GoSaid | undefined {
  const parts = text.split(/\n\n+/),
    head = /^I chose: (.+?)\.?$/.exec(parts[0] ?? '')
  if (!head) return
  const g: GoSaid = { title: head[1], does: [], decided: [], not: [], later: [], failed: [], words: [] }
  for (const p of parts.slice(1)) {
    const nl = p.indexOf('\n'),
      first = nl < 0 ? p : p.slice(0, nl),
      body = nl < 0 ? '' : p.slice(nl + 1)
    if (first.startsWith('Go ahead with')) g.does.push(...items(body))
    else if (first === 'My decisions:')
      g.decided.push(
        ...items(body).map((l) => {
          const i = l.lastIndexOf(': ')
          return i < 0 ? { q: l, a: '' } : { q: l.slice(0, i), a: l.slice(i + 2) }
        }),
      )
    else if (first.startsWith('Not now')) g.not.push(...items(body))
    else if (first.startsWith('These come after your work') || first.startsWith('Once that is done, ask Concierge'))
      g.later.push(...steps(p))
    else if (first.startsWith("Concierge couldn't run all of it")) g.failed.push(...items(body))
    else if (first.startsWith('Carry these through to done') || /^This is the \d+\w+ time I choose this/.test(first))
      continue // Concierge's own instruction to the agent, not your words
    else g.words.push(p)
  }
  return g
}
