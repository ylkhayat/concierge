#!/usr/bin/env node
// Concierge's end-of-turn check for the runs it starts (exec.ts goalSettings, handGoalSettings): may the agent end its
// turn yet? A Claude Code Stop hook of type command. It was a prompt hook: a small model read the whole conversation
// again at every turn's end, with a system prompt of its own, so none of it came from the run's prompt cache (13% of
// what exec runs cost, a fifth of a stack run's). What it decided is plain to read: the closing deck-next block, the
// tickets' outcome lines, the background tasks, the crit line. So this reads them, in no time and for nothing.
//
//   node stop-check.mjs <spec>   spec: base64url JSON {done, ids?, settled?, crit?}; the hook's JSON on stdin
//
// Prints {"decision":"block","reason":...} when something is missing; prints nothing (the turn may end) otherwise, and
// on anything it cannot read: a broken check never holds an agent. After three blocks in a row it lets the agent stop,
// as the model's "impossible" did: what it did not say is then the run's report.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const BLOCK = /```deck-next[^\n]*\n([\s\S]*?)\n```(?:\s*<?https?:\/\/\S+>?)*\s*$/
const MAX_BLOCKS = 3
const low = (x) => (typeof x === 'string' ? x.trim().toLowerCase() : '')

/** The closing deck-next block of a message, parsed; undefined when there is none or it is not a JSON object. */
export function closingBlock(message) {
  const m = BLOCK.exec(message ?? '')
  if (!m) return undefined
  try {
    const r = JSON.parse(m[1])
    return r && typeof r === 'object' && !Array.isArray(r) ? r : undefined
  } catch {
    return undefined
  }
}

const OUTCOMES = new Set(['shipped', 'ready', 'refined', 'failed'])
/** The tickets of `ids` with no outcome yet: neither in the block's "tickets" nor as an outcome line. */
export function withoutOutcome(ids, message, block) {
  const has = new Set(
    (Array.isArray(block?.tickets) ? block.tickets : [])
      .filter((t) => OUTCOMES.has(low(t?.state)))
      .map((t) => String(t?.id ?? '').trim()),
  )
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return ids.filter(
    (id) =>
      !has.has(id) &&
      !new RegExp(`^\\s*${esc(id)}\\s+(\\S+\\s+\\S+\\s+(shipped|ready)\\b|refined\\b|failed:)`, 'mi').test(message),
  )
}

/** It asks the person something it cannot go on without: the block says it waits on them, or offers a decision. */
function asksYou(block) {
  if (!block) return false
  if (['needs-you', 'yours', 'blocked', 'failed'].includes(low(block.state))) return true
  if (typeof block.question === 'string' && block.question.trim()) return true
  return (Array.isArray(block.directions) ? block.directions : []).some((d) =>
    (Array.isArray(d?.steps) ? d.steps : []).some((s) => low(s?.act) === 'decide'),
  )
}

const ENDS = {
  exec: (s) =>
    `a closing deck-next block whose "tickets" has every ticket (${(s.ids ?? []).join(', ')}) with its state (shipped, ready, refined or failed)`,
  prep: () => 'a closing deck-next block with "prep": "<branch>" or "none"',
  side: () => 'a closing deck-next block with "state": "done" or "failed" and "why"',
  stack: () => 'a closing deck-next block with "state": "done" or "needs-you", and "prs" with an entry per PR',
  review: (s) =>
    s.crit
      ? 'the line `crit is at http://localhost:<port>` printed in this run, and a closing deck-next block with your next steps or decisions for the person'
      : 'a closing deck-next block with its "state" and the steps or decisions for the person',
}

/**
 * What still keeps the agent from ending its turn, in one sentence; '' when it may end it. `input`: the Stop hook's
 * JSON (last_assistant_message, background_tasks). `transcript`: the conversation so far, as text (for the crit line).
 */
export function missing(spec, input, transcript = '') {
  const msg = String(input?.last_assistant_message ?? '')
  const block = closingBlock(msg)
  const kind = spec?.done === 'revise' ? 'review' : (spec?.done ?? 'exec')
  if (asksYou(block)) return ''
  const want = (ENDS[kind] ?? ENDS.exec)(spec ?? {})
  let gap = ''
  if (!block)
    gap = 'there is no closing deck-next block (a fenced ```deck-next block holding a JSON object, last in the message)'
  else if (kind === 'exec') {
    const left = withoutOutcome(spec.ids ?? [], msg, block)
    if (left.length) gap = `no outcome yet for ${left.join(', ')}`
  } else if (kind === 'prep') {
    if (!(typeof block.prep === 'string' && block.prep.trim()) && !/^PREP \S+/m.test(msg)) gap = 'it has no "prep"'
  } else if (kind === 'side') {
    if (!['done', 'failed'].includes(low(block.state)) || !String(block.why ?? '').trim())
      gap = 'it needs "state" ("done" or "failed") and "why"'
  } else if (kind === 'stack') {
    if (!['done', 'needs-you'].includes(low(block.state)) || !Array.isArray(block.prs))
      gap = 'it needs "state" ("done" or "needs-you") and "prs"'
  } else if (kind === 'review' && spec.crit) {
    if (!/crit is at https?:\/\/localhost/i.test(`${transcript}\n${msg}`) && !/ready in crit/i.test(msg))
      gap = 'crit is not up yet: start it and print `crit is at http://localhost:<port>`'
  }
  if (gap) return `Before you end your turn, finish with ${want}: ${gap}.`
  const tasks = Array.isArray(input?.background_tasks) ? input.background_tasks : []
  if (spec?.settled && tasks.length) {
    const names = tasks.map((t) => String(t?.description ?? t?.command ?? t?.id ?? 'a task').slice(0, 80))
    return `Background tasks still run (${names.join('; ')}): wait for them to end (or stop them), then finish.`
  }
  return ''
}

/** How many times in a row this check has held the agent: the conversation's last prompts that were its feedback. */
export function blocksInARow(transcript) {
  let n = 0
  const lines = String(transcript ?? '')
    .trimEnd()
    .split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    let e
    try {
      e = JSON.parse(lines[i])
    } catch {
      continue
    }
    const c = e?.type === 'user' ? e.message?.content : undefined
    if (typeof c !== 'string') continue // a tool's result, or not the person's turn
    if (!c.slice(0, 1200).includes('Stop hook feedback')) break // as is, or inside the reminder that relays it
    n++
  }
  return n
}

function main() {
  let spec, input
  try {
    spec = JSON.parse(Buffer.from(process.argv[2] ?? '', 'base64url').toString('utf8') || '{}')
    input = JSON.parse(readFileSync(0, 'utf8'))
  } catch {
    return // unreadable: let it end
  }
  let transcript = ''
  try {
    if (input.transcript_path) transcript = readFileSync(input.transcript_path, 'utf8')
  } catch {
    /* no transcript: judged on the last message alone */
  }
  const reason = missing(spec, input, transcript)
  if (reason && blocksInARow(transcript) < MAX_BLOCKS)
    process.stdout.write(JSON.stringify({ decision: 'block', reason }) + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
