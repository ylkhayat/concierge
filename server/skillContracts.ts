// Every format Concierge reads back from a skill's run, in one list. Concierge's own prompts state each of them (a skill
// no longer has to), and the skill health checks use the list: a skill that restates one can drop it, and a proposed
// edit never cuts the one a skill still has to produce itself (render.py's lines). Pure data and text, no I/O.

/** One output format Concierge parses from a run. */
export type Contract = {
  id: string
  label: string
  /** the code that reads it */
  readBy: string
  /** which run's prompt states it (`contractNote`, or the named constant) */
  stated: string
  /** the format, written exactly as Concierge's prompt states it */
  format: string
  /** a line of a skill that states or depends on it */
  markers: RegExp[]
  /** only the skill can produce it (a script of its own writes it): a skill edit must never cut it */
  skillOwned?: boolean
}

export const CONTRACTS: Contract[] = [
  {
    id: 'exec-outcome',
    label: 'Ticket outcome lines',
    readBy: 'server/exec.ts closingFacts',
    stated: "contractNote('exec'), exec.ts MULTI_NOTE",
    format: '`<ID> <branch> <sha> shipped`',
    markers: [/<ID>\s+<branch>\s+<(?:short-)?sha>\s+(?:shipped|ready)/, /<ID>\s+refined\b/, /<ID>\s+failed:/],
  },
  {
    id: 'handover',
    label: 'Handover line',
    readBy: 'server/exec.ts handoversIn',
    stated: 'execRuns.ts handoverNote, stackSkill.ts stackContract',
    format: 'HANDOVER <ID>: <what to do there',
    markers: [/\bHANDOVER\s+</],
  },
  {
    id: 'stack-end',
    label: 'Stack run ending',
    readBy: 'server/next.ts, server/side.ts',
    stated: 'stackSkill.ts stackContract',
    format: '`STACK needs you: <one question, its options and your pick>`',
    markers: [/\bSTACK done\b/, /\bSTACK needs you\b/],
  },
  {
    id: 'stack-pr-state',
    label: "A stack PR's state line",
    readBy: 'server/exec.ts closingFacts (byStack)',
    stated: 'stackSkill.ts stackContract',
    format: '`PR #<n>: marked <sha>`',
    markers: [/PR #<n>:\s*(?:working|marked|checked|check failed|nothing to change|needs you)/],
  },
  {
    id: 'fix-ref',
    label: 'Fix mark for Publish',
    readBy: 'server/worktree/fixes.ts, server/side.ts fixRef',
    stated: 'stackSkill.ts stackContract',
    format: 'concierge-wt submit --done "$wt"',
    markers: [/refs\/concierge\/fix\//, /concierge-wt submit/],
  },
  {
    id: 'worktree-pool',
    label: 'Worktrees from the pool',
    readBy: 'server/worktree/pool.ts (concierge-wt)',
    stated: 'worktree/pool.ts WT_NOTE',
    format: '`wt=$(concierge-wt origin/<branch or ref>)`',
    markers: [/\bconcierge-wt\b/],
  },
  {
    id: 'deck-next',
    label: 'Next moves block',
    readBy: 'server/next.ts expandResult',
    stated: 'next.ts DECIDE_NOTE',
    format: 'one fenced block tagged deck-next holding JSON',
    markers: [/\bdeck-next\b/],
  },
  {
    id: 'deck-replies',
    label: 'Drafted replies block',
    readBy: 'server/replies.ts repliesIn',
    stated: 'replies.ts REPLIES_NOTE',
    format: 'one fenced block tagged deck-replies holding a JSON array',
    markers: [/\bdeck-replies\b/],
  },
  {
    id: 'deck-watch',
    label: 'Watch block',
    readBy: 'server/watch.ts',
    stated: 'watch.ts WATCH_NOTE',
    format: 'one fenced block tagged deck-watch holding a JSON array',
    markers: [/\bdeck-watch\b/],
  },
  {
    id: 'crit-url',
    label: 'crit link',
    readBy: 'server/run/orchestrator.ts CRIT_URL',
    stated: "contractNote('review')",
    format: 'crit is at http://localhost:<port>',
    markers: [/crit is at/i],
  },
  {
    id: 'norm-finding',
    label: 'NORM finding lines',
    readBy: 'server/crit.ts normOf',
    stated: "contractNote('review')",
    format: '`Norm: <the convention>`',
    markers: [/!\[norm\]/, /^\s*[-*]?\s*`?Norm:/m, /^\s*[-*]?\s*`?Source: </m],
    skillOwned: true,
  },
  {
    id: 'blocking-badge',
    label: 'Blocking badge',
    readBy: 'server/crit.ts (blocking count)',
    stated: "contractNote('review')",
    format: '`![blocking]`',
    markers: [/!\[blocking\]/],
    skillOwned: true,
  },
  {
    id: 'verdict-badges',
    label: 'Thread verdict badges',
    readBy: 'server/github.ts waitsOnYou',
    stated: "contractNote('revise')",
    format: "`![fixed]`, `![already fixed]`, `![won't fix]` or `![withdrawn]`",
    markers: [/!\[(?:fixed|already fixed|won't fix|withdrawn)\]/],
  },
  {
    id: 'plan-op',
    label: 'Plan map op lines',
    readBy: 'server/plans.ts opOf',
    stated: 'plans.ts PROTOCOL',
    format: 'Each op line is alone on its line, exactly: @op {json}',
    markers: [/@op\s*\{/],
  },
  {
    id: 'blueprint-shots',
    label: 'Blueprint shot names',
    readBy: 'server/visuals.ts (manifest)',
    stated: 'visuals.ts SCREEN',
    format: '"after":"after-board-<story-id>.png","thumb":"thumb-board-<story-id>.png"',
    markers: [/after-board-/, /thumb-board-/],
  },
  {
    id: 'slide-limits',
    label: 'Slide word limits',
    readBy: 'src (Explain slides fit a laptop screen)',
    stated: "contractNote('explainChange')",
    format: '`title` at most 7 words',
    markers: [/`(?:title|what|why|focus|push|solution|caption|check|overview|label)`[^.]*\bat most \d+(?: words)?\b/],
  },
]

/** The contracts a line of a skill touches. */
export const contractsIn = (line: string, list = CONTRACTS) => list.filter((c) => c.markers.some((m) => m.test(line)))

/**
 * The formats Concierge states itself for a run, so the skill it follows may drop them. Appended to that run's prompt
 * (exec: a ticket run; review and revise: a PR run; explainChange: the explain call's format).
 */
export function contractNote(kind: 'exec' | 'review' | 'revise' | 'explainChange', o: { crit?: boolean } = {}): string {
  if (kind === 'exec')
    return '\n\nThe lines Concierge reads from this run (whatever your skill says): as each ticket ends, its outcome: `<ID> <branch> <sha> shipped` (`ready` inside a stack), `<ID> refined` (you asked on the ticket) or `<ID> failed: <why>`. Wherever you are asked for such a line, write it as an entry of "tickets" in a deck-next block that closes that message (on the way too: {"tickets":[{"id":"AB-1","state":"shipped","branch":"…","sha":"…"}]}): a line outside the block is not read.'
  if (kind === 'explainChange')
    return '\n\nThe slides must fit a laptop screen: `title` at most 7 words; `what`, `why` and `focus` at most 20 words each; a `check` question at most 12 words; `push` and `solution` at most 45 words; each shape `label` at most 4 words; a `caption` at most 12 words; `overview` lines at most 15 words.'
  const crit = o.crit ? ' Print the line `crit is at http://localhost:<port>` once crit is up.' : ''
  if (kind === 'review')
    return `\n\nThe lines Concierge reads from this review (whatever your skill says):${crit} A finding that must change before merge carries the badge \`![blocking]\`. A NORM finding (code that works and differs from a written convention) carries \`![norm]\`, then \`Norm: <the convention>\` and \`Source: <https link to where it is written>\` on lines of their own, and \`Align: <the fix>\` when there is one.`
  return `\n\nThe lines Concierge reads from this revise (whatever your skill says):${crit} A reply that closes a reviewer's thread starts with its verdict badge: \`![fixed]\`, \`![already fixed]\`, \`![won't fix]\` or \`![withdrawn]\`.`
}
