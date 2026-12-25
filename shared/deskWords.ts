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

// what people say before they get to it, in any number and order: "hey,", "ok so", "and then", "can you", "let's",
// "go ahead and", "I want you to", "kannst du" (the lists of the rules that were here first, and of the cursor's)
const LEADS = /^(?:hey|hi|ok|okay|so|and|also|then|now|just|concierge|und|dann|jetzt)(?:\s*[,:;.!–—]+\s*|\s+-\s+|\s+|$)/
const POLITE =
  /^(?:(?:can|could|would|will) (?:you|we|u)|(?:i|we)(?:['’]d| would)? (?:want|like|need)(?: you)? to|let['’]?s|go ahead and|kannst du|könntest du|du sollst|lass uns)\s+/
const WRAP = '"“”‘’«»„`'
/** The words without what wraps them: a bullet or a quote mark in front, a quote mark behind. */
export const plain = (text: string): string =>
  text
    .trim()
    .replace(new RegExp(`^(?:[-–—*>•]\\s+|[${WRAP}']+)+`), '')
    .replace(new RegExp(`[${WRAP}]+$`), '')
    .trim()
/** The words from where they get to it: normalised, without the openers ("hey, can you …", "ok so …", "let's …"). */
export function opened(text: string): string {
  let n = normalise(plain(text))
  for (let was = ''; was !== n;) {
    was = n
    n = n
      .replace(/^[\s,;:.!–—-]+/, '')
      .replace(LEADS, '')
      .replace(POLITE, '')
  }
  return n
}
export const VERBS: ReadonlySet<string> = new Set(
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
  if (/\?\s*$/.test(plain(text))) return false
  const first = /^[\p{L}]+/u.exec(opened(text).replace(/['’]/g, ''))?.[0]
  return !!first && VERBS.has(first)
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
  // owner/repo#12 and a PR's own address (…/owner/repo/pull/12) name one; "PR 12", "PR-12", "pull request #12", "#12"
  // name every open PR with that number, and "PRs 12, 13 and 14" each of them
  const exact = (repo: string, n: string) =>
    take(known.prs.filter((p) => p.id.toLowerCase() === `${repo}#${n}`).map((p) => p.id))
  const byNumber = (n: string) => take(known.prs.filter((p) => numOf(p.id) === n).map((p) => p.id))
  // (found from the number backwards, one pass: a pattern that opens with "any run of word characters" is tried at
  // every character of a long message, and a pasted page of text took a third of a second to read)
  const repoAt = (end: number): string | undefined => {
    const word = (i: number) => /[\w.-]/.test(low[i] ?? '')
    let i = end
    while (word(i - 1)) i--
    if (i === end || low[i - 1] !== '/') return undefined
    let j = i - 1
    while (word(j - 1)) j--
    return j === i - 1 ? undefined : low.slice(j, end)
  }
  let rest = low
  const blank = (from: number, to: number) => (rest = rest.slice(0, from) + ' '.repeat(to - from) + rest.slice(to))
  for (const m of low.matchAll(/\/pull\/(\d{1,7})\b/g)) {
    const repo = repoAt(m.index)
    if (!repo) continue
    exact(repo, m[1])
    blank(m.index - repo.length, m.index + m[0].length)
  }
  for (const m of low.matchAll(/#(\d{1,7})\b/g)) {
    const repo = repoAt(m.index)
    if (!repo) continue
    exact(repo, m[1])
    blank(m.index - repo.length, m.index + m[0].length)
  }
  for (const m of rest.matchAll(
    /(?:\b(?:pr|pull request|pull)(s?)(?:\s*[#-]?\s*)|(?:^|[\s(,])#)(\d{1,7})\b((?:\s*(?:,|and|und|&|\+)\s*#?\d{1,7}\b)*)/g,
  )) {
    byNumber(m[2])
    if (m[1]) for (const more of m[3].matchAll(/\d+/g)) byNumber(more[0])
  }
  // a bare number right after the work asked for, with nothing it could count behind it ("review 110", "merge 110 and
  // 111 too"): the open PRs with that number. Two digits at least, and never before a noun ("fix 2 bugs", "bump 14 deps")
  for (const m of rest.matchAll(
    /\b(?:re-?review|review|merge|ship|land|rebase|revise|check|look (?:at|over)|address|open|run|start(?: on)?|pick up|work on)\s+(\d{2,7})\b((?:\s*(?:,|and|und|&|\+)\s*#?\d{2,7}\b)*)(?=\s*(?:$|[.,;!?)]|(?:too|also|as well|please|now|again|next|first|then|auch|bitte)\b))/g,
  )) {
    byNumber(m[1])
    for (const more of m[2].matchAll(/\d+/g)) byNumber(more[0])
  }
  // a ticket by its id, as it is written: AC-200, ac 200, AC200 (each known id is looked for: a key may end in a digit)
  const found: { id: string; at: number }[] = []
  for (const t of known.tickets) {
    const m = /^(.+)-(\d+)$/.exec(t.id.toLowerCase())
    if (!m) continue
    const at = low.search(new RegExp(`(?<![a-z0-9])${m[1].replace(/[^a-z0-9]/g, '\\$&')}[- ]?${m[2]}(?![a-z0-9])`))
    if (at >= 0) found.push({ id: t.id, at })
  }
  const tickets = [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.id))]
  return { prs, tickets, stack: /\b(?:stack|stapel)\b/.test(low) }
}

/** Words that open with the work they ask for ("baue den Export", "rebase it"): an order, though its verb is in no list. */
export function opensWithWork(text: string): boolean {
  if (/\?\s*$/.test(plain(text))) return false
  const n = opened(text)
  return INTENT_WORDS.some(([intent, re]) => intent !== 'explain' && re.exec(n)?.index === 0)
}

// "guide me through…", "walk me through…", "show me around", "führ mich durch…": asked of the guide, whatever is open
const GUIDE =
  /^(?:guide me|walk me through|take me through|show me around|show me (?:how|where|what|why)|give me (?:a|the) (?:tour|walk ?through)|tour (?:me|of|through)\b|führe? mich|zeige? mir (?:wie|wo|was|warum)|erkläre? mir)/
/** Words that ask to be walked through something. */
export const guides = (text: string): boolean => GUIDE.test(opened(text)) || afterMove(text).some((t) => GUIDE.test(t))

// "open PR 104 and …", "go to the files, then …", "öffne AC-200 und …": a move, and words after it
const MOVE =
  /^(?:open(?: up)?|show(?: me)?|go ?to|switch to|jump to|take me to|bring up|öffne|zeige?(?: mir)?|geh zu)\s+\S/
const THEN = /\s*(?:(?:,|;|\band\b|\bthen\b|\bund\b|\bdann\b)\s*)+/g
/** What the words after a move could be ("open PR 104 and fix the test" → "fix the test"; "open PRs 7 and 104 and fix
 *  it" → both readings); none when the words do not open with a move. */
export function afterMove(text: string): string[] {
  const n = opened(text)
  if (!MOVE.test(n)) return []
  const out: string[] = []
  // (the place moved to is a few words: what is behind a later "and" is not "after the move" any more)
  for (const m of n.matchAll(THEN)) {
    if (n.slice(0, m.index).split(' ').length > 8) break
    const rest = opened(n.slice(m.index + m[0].length))
    if (rest) out.push(rest)
  }
  return out
}
