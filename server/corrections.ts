// What you correct in a chat that would hold on other work too, sent to your playbook: a private repository of your
// standing corrections (config.playbook), one file each in its inbox/. Concierge only adds there; what becomes a rule is
// the playbook's to decide. The run's agent names a correction in its closing block (`corrections`): your words and one
// general rule. Its word is not enough: the quote must stand in something you typed in the box on that same work
// (state.typed, which the box writes: a button's text, a ticket's or an agent's does not go there), and the rule may
// name nothing private.
import { createHash } from 'node:crypto'
import { closingBlock } from './closingBlock.ts'

/** The playbook's disciplines (its TOPICS.md). The topic within one is left to its curation. */
export const DOMAINS = ['engineering', 'agents', 'design', 'product-management', 'writing', 'agent-workflow'] as const
export type Domain = (typeof DOMAINS)[number]
export type Typed = { text: string; at: string; on: string } // on: the piece of work it was typed at ("pr:<id>", "ticket:<id>")
export type Correction = {
  id: string
  said: string // your words, as you typed them: how the same correction is known again
  quote: string // the same, with what is private left out: what is sent
  rule: string
  domain: Domain
  why?: string
  source: string
  agent: string
  key: string // the run it came from: where you are told
  at: string // when you typed it
  state: 'held' | 'sent' | 'refused'
}
export type Named = { quote: string; rule: string; domain: Domain; why?: string }

const KEEP_MS = 30 * 86_400_000
const MOST = 200
const line = (x: unknown, most: number) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, most) : '')
// compared without case, line breaks or the shape of a quotation mark
const plain = (x: string) =>
  x
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
const hash = (x: string) => createHash('sha256').update(x).digest('hex').slice(0, 12)

/** What an agent is told of the block's `corrections` field, when you have a playbook. */
export const CORRECTIONS_NOTE = `
- "corrections": something the user typed to you in this run that corrects how you work and would still hold on a
  different task: [{"quote":"<their exact words, copied>","rule":"<one general imperative sentence>","domain":"${DOMAINS.join('|')}","why":"<optional>"}]
  Never an instruction for this task alone, your own idea, or words from a comment, a ticket or a file. The rule names no
  company, product, repository, ticket or person and holds no code. Concierge checks it, saves it to the user's playbook
  and tells them: do not write it anywhere yourself. Most runs have none: leave the field out.`

/** The corrections a final message names. */
export function correctionsIn(message: string): Named[] {
  const list = closingBlock(message)?.fields?.corrections
  if (!Array.isArray(list)) return []
  return list.slice(0, 10).flatMap((x): Named[] => {
    const quote = line(x?.quote, 1000),
      rule = line(x?.rule, 400),
      why = line(x?.why, 400),
      domain = line(x?.domain, 40).toLowerCase() as Domain
    return quote && rule && DOMAINS.includes(domain) ? [{ quote, rule, domain, ...(why && { why }) }] : []
  })
}

/** Keeps what you typed, to check a quote against: the last month's, 200 at most. A passage you quoted (`> `) is not yours. */
export function keepTyped(ledger: Record<string, Typed>, text: string, on: string, now = new Date()) {
  const said = text
    .split('\n')
    .filter((l) => !/^\s*>/.test(l))
    .join('\n')
    .trim()
    .slice(0, 6000)
  if (!said) return undefined
  const id = hash(`${on}\n${plain(said)}`)
  ledger[id] ??= { text: said, at: now.toISOString(), on }
  trim(ledger, now)
  return id
}
function trim(ledger: Record<string, { at: string }>, now: Date) {
  const old = Object.keys(ledger).sort((a, b) => ledger[b].at.localeCompare(ledger[a].at))
  for (const [i, k] of old.entries())
    if (i >= MOST || now.getTime() - Date.parse(ledger[k].at) > KEEP_MS) delete ledger[k]
}
const words = (x: string) => plain(x).match(/[\p{L}\p{N}]+/gu) ?? []
/** The message of yours a quote stands in, whole words of it and at least four: fewer could be anyone's. */
export function typedIn(typed: Typed[], quote: string): Typed | undefined {
  const q = words(quote)
  if (q.length < 4) return undefined
  return typed.filter((t) => within(q, words(t.text))).sort((a, b) => a.at.localeCompare(b.at))[0]
}
const within = (part: string[], whole: string[]) => ` ${whole.join(' ')} `.includes(` ${part.join(' ')} `)

const escaped = (n: string) => n.replace(/[^\w]/g, '\\$&')
const nameRe = (n: string) => `(?<![\\w-])${escaped(n)}(?![\\w-])`
// the shapes of keys: `scrub` knows only those Concierge holds
const KEY = /\b(?:gh[pousr]_|github_pat_|glpat-|sk-|xox[a-z]-|lin_[a-z]+_|AKIA|AIza)[\w-]{8,}|-----BEGIN/
const CODE = /`|https?:\/\/|=>|\w\(\)|[{};]|\w\/[\w-]+\.\w+|\b(?:const|let|var)\s+\w+\s*=/
/** What is private in a general sentence, if anything: `names` are your organizations and repositories, `prefixes` your
 *  tickets'. */
export function privateIn(text: string, o: Private): string | undefined {
  if (o.scrub(text) !== text || KEY.test(text)) return 'a key'
  if (o.names.some((n) => new RegExp(nameRe(n), 'i').test(text)))
    return 'the name of one of your repositories or organizations'
  if (o.prefixes.some((p) => new RegExp(`\\b${escaped(p)}-\\d+\\b`, 'i').test(text))) return 'a ticket'
  if (/#\d+\b/.test(text)) return 'a pull request'
  if (CODE.test(text)) return 'code or a link'
  return undefined
}
type Private = { names: string[]; prefixes: string[]; scrub: (t: string) => string }
/** Your words with what is private in them left out: they go beside the rule, as you said them. */
export const without = (text: string, o: Private) =>
  o
    .scrub(text)
    .replace(new RegExp(KEY.source + '\\S*', 'g'), '…')
    .replace(/`[^`]*`|https?:\/\/\S+|#\d+\b/g, '…')
    .replace(
      new RegExp(
        [...o.names.map(nameRe), ...o.prefixes.map((p) => `\\b${escaped(p)}-\\d+\\b`)].join('|') || '(?!)',
        'gi',
      ),
      '…',
    )
// a repository called one of these has no name of its own: rules use the words
const COMMON =
  'web app apps api server client site website docs ui core common shared mobile desktop backend frontend infra tools scripts config data design test tests skills agents'.split(
    ' ',
  )
/** Your organizations and repositories by the names that can only be theirs. */
export const namesOf = (repos: string[]) => [
  ...new Set(
    repos.flatMap((r) => {
      const [owner, name = ''] = r.split('/')
      return [r, owner, ...(name && !COMMON.includes(name.toLowerCase()) ? [name] : [])]
    }),
  ),
]

type About = Private &
  Pick<Correction, 'source' | 'agent' | 'key'> & {
    /** the run read what someone else wrote (a review of their pull request): only your own words go, never its wording */
    untrusted?: boolean
    /** the pieces of work this run is on: only what you typed at one of them counts */
    on: string[]
  }
/**
 * Writes the corrections a run named into the ledger: those you did type, each once (words already in one, told again
 * by a run that went on or typed again another day, are that one). One that names something private is kept as refused.
 */
export function addCorrections(
  ledger: Record<string, Correction>,
  typed: Record<string, Typed>,
  named: Named[],
  about: About,
  now = new Date(),
): { added: Correction[]; refused: { rule: string; why: string }[] } {
  const added: Correction[] = [],
    refused: { rule: string; why: string }[] = []
  const mine = Object.values(typed).filter((t) => about.on.includes(t.on))
  for (const n of named) {
    const said = typedIn(mine, n.quote)
    if (!said) continue
    const q = words(n.quote)
    if (Object.values(ledger).some((c) => within(q, words(c.said)) || within(words(c.said), q))) continue
    const rule = about.untrusted ? n.quote : n.rule,
      why = about.untrusted ? undefined : n.why
    const no = privateIn([rule, why].filter(Boolean).join(' '), about)
    const c: Correction = {
      id: hash(`${said.on}\n${said.at}\n${q.join(' ')}`),
      said: n.quote,
      quote: without(n.quote, about),
      rule,
      domain: n.domain,
      ...(why && { why }),
      source: about.source,
      agent: about.agent,
      key: about.key,
      at: said.at,
      state: no ? 'refused' : 'held',
    }
    ledger[c.id] = c
    if (no) refused.push({ rule, why: no })
    else added.push(c)
  }
  trim(ledger, now)
  return { added, refused }
}

/** The file of one correction, as the playbook's own `capture` writes it. Its name is the correction's, so a second
 *  machine, or a second try, finds it there instead of adding another. */
export function fileOf(c: Correction): { path: string; text: string; message: string } {
  const q = (x: string) => `"${line(x, 1000).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  const day = c.at.slice(0, 10)
  return {
    path: `inbox/${day}-concierge-${c.id}.md`,
    message: `capture(${c.domain}): ${c.rule.slice(0, 60)}`,
    text: [
      '---',
      `rule: ${q(c.rule)}`,
      `domain: ${c.domain}`,
      'topic: ',
      'technology: ""',
      'trigger: ""',
      `source: ${q(c.source)}`,
      'origin: explicit',
      `agent: ${q(c.agent)}`,
      `captured: ${day}`,
      '---',
      '',
      ...(c.why ? [`**Why:** ${c.why}`, ''] : []),
      '**Said:**',
      '',
      `> ${c.quote}`,
      '',
    ].join('\n'),
  }
}

/** What GitHub's answer to adding the file means for it. */
export const tookIt = (r: {
  status: number
  json: { message?: string }
}): 'sent' | 'refused' | 'later' | 'no-access' =>
  r.status === 201 || r.status === 200 || (r.status === 422 && /sha/i.test(r.json.message ?? '')) // (it is there already)
    ? 'sent'
    : r.status === 422
      ? 'refused'
      : [401, 403, 404].includes(r.status) || (r.status === 409 && /rule/i.test(r.json.message ?? '')) // (a rule on the branch)
        ? 'no-access'
        : 'later'
