// Your answers to an agent's questions, as one message: each question with the answer you picked, then what you added.
// Written in a form the agent reads plainly ("Q: … / A: …", then "Notes: …") and the feed reads back into its parts,
// so the bubble shows them as a short list instead of one run-on line (ActivityFeed's YouSaid). Pure (answersSaid.test.ts).

export type AnswersSaid = { pairs: { q: string; a: string }[]; notes?: string }

/** The message for answers and notes. */
export function answersText(pairs: { q: string; a: string }[], notes?: string): string {
  return [
    ...pairs.map((x) => `Q: ${x.q.replace(/\s+/g, ' ').trim()}\nA: ${x.a.replace(/\s+/g, ' ').trim()}`),
    ...(notes?.trim() ? [`Notes: ${notes.trim()}`] : []),
  ].join('\n\n')
}

/** The answers and notes a message holds, when it is one (it starts with a question and its answer). */
export function answersSaid(text: string): AnswersSaid | undefined {
  const parts = text.split(/\n\n+/)
  const pairs: AnswersSaid['pairs'] = []
  let at = 0
  for (; at < parts.length; at++) {
    const m = /^Q: (.+)\nA: ([\s\S]+)$/.exec(parts[at])
    if (!m) break
    pairs.push({ q: m[1], a: m[2] })
  }
  if (!pairs.length) return
  const rest = parts.slice(at).join('\n\n')
  if (rest && !rest.startsWith('Notes: ')) return
  return { pairs, ...(rest && { notes: rest.slice('Notes: '.length) }) }
}
