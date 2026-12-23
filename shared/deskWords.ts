// The front desk's reading of words, without a server: what kind of work they ask for, whether they tell an agent to do
// something, whether an agent's task fits them, and which PRs and tickets they name. The server's rules
// (server/frontDesk.ts) and the page's (src/next/dock/wheel.ts: who gets a message typed with an item open) read the
// SAME functions, so the page never sends to an agent what the front desk would have sent elsewhere.
import { INTENTS, type Intent } from './frontDesk.ts'
import { normalise } from './words.ts'

export { INTENTS, type Intent }
/** The ids a message can name: the open PRs and tickets (the server's Known, the page's lists). */
export type Names = { prs: readonly { id: string }[]; tickets: readonly { id: string }[] }
const numOf = (id: string) => id.split('#').pop() ?? id

// what the words ask for, by the first word that says so (English, a little German)
export const INTENT_WORDS: [Intent, RegExp][] = [
  ['review', /\b(?:re-?review|review|look (?:at|over)|check)\b/],
  ['explain', /\b(?:explain|why|what|how|walk me through|tour|erklär\w*|warum|wieso)\b/],
  ['plan', /\b(?:plan|break (?:it |this )?down|scope)\b/],
  ['ship', /\b(?:ship|merge|land|publish|release)\b/],
  ['implement', /\b(?:implement|build|start(?: on)?|work on|pick up|begin|baue?|setze? um)\b/],
  [
    'revise',
    /\b(?:fix|address|change|rename|update|revise|refactor|rebase|resolve|remove|delete|drop|add|handle|use|make|replace|revert|split|simplify|bump|squash|ändere|entferne|füge)\b/,
  ],
]
/** What the words ask for: the kind of work, by the earliest word that names one; 'other' when none does. */
export function intentOf(text: string): Intent {
  const n = normalise(text)
  let best: { at: number; intent: Intent } | undefined
  for (const [intent, re] of INTENT_WORDS) {
    const m = re.exec(n)
    if (m && (!best || m.index < best.at)) best = { at: m.index, intent }
  }
  return best?.intent ?? 'other'
}
// reading and working are different agents' tasks; plain words ('other') go to whoever is there
const GROUP: Partial<Record<Intent, string>> = {
  review: 'read',
  explain: 'read',
  revise: 'work',
  implement: 'work',
  ship: 'work',
  plan: 'plan',
}
/** Whether an agent doing `doing` takes words that ask for `said`: the same kind of work, or plain words. */
export const fits = (said: Intent, doing: string | undefined) =>
  said === 'other' || !doing || doing === 'other' || GROUP[said] === GROUP[doing as Intent]

const LEAD = /^(?:(?:and|also|then|now|ok|okay|hey|so|just|und|dann|jetzt)\s+)+/
const VERBS = new Set(
  (
    'fix add change rename update remove delete drop review rereview rebase merge ship land implement build make use run ' +
    'rerun write explain check stop continue go proceed try revert split move refactor address resolve reply answer push ' +
    'publish approve start finish test bump clean simplify keep do dont apply create squash retry handle include exclude ' +
    'replace set yes no lgtm tell ask skip wait cover support ensure show hide enable disable allow mention note document ' +
    'log wrap extract inline convert migrate rework tweak adjust align restack undo reuse prefer avoid limit cap round ' +
    'escape sort group cache validate verify look give put take turn switch leave hold close comment post ' +
    'mach ändere füge entferne benutze nimm'
  ).split(' '),
)
/** Words that tell an agent to do something: they open with a verb and are not a question. */
export function imperative(text: string): boolean {
  if (/\?\s*$/.test(text)) return false
  const first = normalise(text).replace(LEAD, '').replace(/['’]/g, '').split(' ')[0]
  return VERBS.has(first)
}

/** What the words name: each PR mention with the PRs it could be, the tickets, and whether they say "stack". */
export function namesIn(text: string, known: Names): { prs: string[][]; tickets: string[]; stack: boolean } {
  const low = text.toLowerCase()
  const prs: string[][] = []
  const seen = new Set<string>()
  const take = (hits: string[]) => {
    const k = hits.join('|')
    if (hits.length && !seen.has(k)) {
      seen.add(k)
      prs.push(hits)
    }
  }
  // owner/repo#12 names one; "PR 12", "pull request #12", "#12" name every open PR with that number
  for (const m of low.matchAll(/([\w.-]+\/[\w.-]+)#(\d{1,7})\b/g))
    take(known.prs.filter((p) => p.id.toLowerCase() === `${m[1]}#${m[2]}`).map((p) => p.id))
  const rest = low.replace(/[\w.-]+\/[\w.-]+#\d{1,7}\b/g, ' ')
  for (const m of rest.matchAll(/(?:\b(?:pr|pull request|pull)\s*#?\s*|(?:^|[\s(,])#)(\d{1,7})\b/g))
    take(known.prs.filter((p) => numOf(p.id) === m[1]).map((p) => p.id))
  const tickets: string[] = []
  for (const m of low.matchAll(/\b([a-z][a-z0-9]{1,9})[- ]?(\d{1,6})\b/g)) {
    const hit = known.tickets.find((t) => t.id.toLowerCase() === `${m[1]}-${m[2]}`)
    if (hit && !tickets.includes(hit.id)) tickets.push(hit.id)
  }
  return { prs, tickets, stack: /\b(?:stack|stapel)\b/.test(low) }
}

/** Words that open with the work they ask for ("baue den Export", "rebase it"): an order, though its verb is in no list. */
export function opensWithWork(text: string): boolean {
  if (/\?\s*$/.test(text)) return false
  const n = normalise(text).replace(LEAD, '')
  return INTENT_WORDS.some(([intent, re]) => intent !== 'explain' && re.exec(n)?.index === 0)
}

// "guide me through…", "walk me through…", "show me around", "führ mich durch…": asked of the guide, whatever is open
const GUIDE =
  /^(?:guide me|walk me through|take me through|show me around|show me (?:how|where|what|why)|give me (?:a|the) (?:tour|walk ?through)|tour (?:me|of|through)\b|führe? mich|zeige? mir (?:wie|wo|was|warum)|erkläre? mir)/
/** Words that ask to be walked through something. */
export const guides = (text: string): boolean =>
  GUIDE.test(normalise(text).replace(/^(?:hey|ok|okay|so|now)[\s,]+/, ''))
