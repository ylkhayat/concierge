// Which model does the work, and how it is started. Claude and Llama run through Claude Code (`claude`): Llama by
// pointing it at Ollama, which speaks Anthropic's API, so its runs keep skills, slash commands, mid-run messages and
// resume. OpenAI runs through Codex (`codex exec`), with your ChatGPT sign-in or an API key: callers keep building
// Claude Code's flags and reading its stream, translated for Codex on the way in and out, so every run reads the same.
import { measure } from './context.ts'
import { gateEnv } from './gate.ts'
import { mayPublish, offEnv } from './publish.ts'
import { offDeny } from './launch.ts'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { launch } from './sandbox.ts'
import { capOf, runIdOf, telemetryEnv, telemetryOn, telemetryPort, watchRun } from './telemetry.ts'
import { acpProcess } from './acp.ts'
import { EventEmitter } from 'node:events'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { codexBank, copilotBank } from './bank.ts'
import { agentSkills, CLAUDE_HOME, claudeSkills, CODEX_HOME, CONCIERGE_SKILLS, link, USER_CLAUDE } from './agentHome.ts'
import { join } from 'node:path'
import { PassThrough, type Readable, type Writable } from 'node:stream'
import { config, state } from './store.ts'
import { orgSkills } from './orgSkills.ts'
import { onFallbackToken } from './claudeLogin.ts'
import { accountToken } from './sharedEnv.ts'

export type Kind = 'claude' | 'openai' | 'llama' | 'copilot' | 'gemini'
/** An account's id. The first three are their kinds (one of each, as before accounts existed); more can be added. */
export type ProviderId = string
export type Work = 'review' | 'revise' | 'exec' | 'small' // what a run is for; `small`: the quick structured calls
/**
 * Where work runs: a kind, and its own sign-in. A Claude account's lives in its own Claude Code folder
 * (CLAUDE_CONFIG_DIR), an OpenAI account's in its own Codex folder (CODEX_HOME); none: the usual ~/.claude or ~/.codex.
 * A Llama account is an Ollama: this machine's, or another at `host`.
 */
// login: who it is signed in as (identityOf), pinned when first seen with several machines: each machine must sign it in
// as that one, or it takes none of the account's work there (machines.ts)
// keyEverywhere: an added Claude account that runs on its setup token on every machine (one key, kept once and shared
// over the tailnet), never a per-machine claude.ai sign-in: nothing to sign in, nothing that lapses (claudeLogin.ts)
export type Account = {
  id: string
  label: string
  kind: Kind
  home?: string
  host?: string
  login?: string
  keyEverywhere?: boolean
}
const BUILT_IN: Account[] = [
  { id: 'claude', label: 'Claude', kind: 'claude' },
  { id: 'openai', label: 'OpenAI', kind: 'openai' },
  { id: 'llama', label: 'Llama', kind: 'llama' },
  { id: 'copilot', label: 'Copilot', kind: 'copilot' },
]
export const accounts = (): Account[] => {
  const mine = config.accounts ?? []
  return [
    ...BUILT_IN.map((b) => ({ ...b, ...mine.find((a) => a.id === b.id) })),
    ...mine.filter((a) => !BUILT_IN.some((b) => b.id === a.id)),
  ]
}
export const accountOf = (id: ProviderId): Account => accounts().find((a) => a.id === id) ?? BUILT_IN[0]
export const kindOf = (id: ProviderId): Kind => accountOf(id).kind
export const PROVIDERS = (): ProviderId[] => accounts().map((a) => a.id)

// the models each kind runs, large for agents and small for quick calls (Claude's names are Claude Code's aliases)
const MODELS: Record<Kind, { large?: string; small: string }> = {
  claude: { small: 'haiku' },
  openai: { small: 'gpt-5-mini' },
  llama: { large: 'llama3.1:8b', small: 'llama3.2:3b' },
  copilot: { large: 'auto', small: 'auto' }, // Copilot picks the best model its plan has
  gemini: { large: 'gemini-4-neon', small: 'gemini-2.5-flash' }, // agents on Gemini 4 Neon (Google's mid tier, AI Pro and Ultra)
}
export const modelOf = (p: ProviderId, size: 'large' | 'small') =>
  config.providers?.models?.[p]?.[size] ?? MODELS[kindOf(p)][size]

/**
 * Which model does each kind of work, per account (Settings → Accounts, an account's Models). Every call names its kind
 * by a word, and a Claude account turns the word into the model picked for it there; unpicked, it inherits:
 *   agents    reviews, revisions, Ship runs, explanations: no word, so Sonnet (with Opus as its advisor, below)
 *   planner   breaking a brief into a project (Plans): inherits Opus
 *   reading   deeper structured reads (the stack's check and answer, the business lens, discussions, skill reviews): Sonnet
 *   quick     small structured calls (next steps, turns, briefs, the standup, the stack tour): Haiku
 *   advisor   Claude Code's advisor: the agents' model asks it before an approach, on a repeated error, before "done":
 *             Opus (off: 'off'). Only where it ranks above the main model, so never on Haiku or an Opus main
 *   subagents what the agents' own subagents run on (CLAUDE_CODE_SUBAGENT_MODEL): Haiku. A skill's agent that names a
 *             model keeps it
 * The other tools take only agents and quick calls (modelOf large and small); their deeper reads and plans use the agents' model.
 */
export type Tier = 'agents' | 'planner' | 'reading' | 'quick' | 'advisor' | 'subagents'
const WORD: Partial<Record<string, Tier>> = { planner: 'planner', sonnet: 'reading', haiku: 'quick' }
// Sonnet doing the work with Opus advising and Haiku for its subagents: most of Opus's judgement for far less usage
const INHERIT: Record<Tier, string | undefined> = {
  agents: 'sonnet',
  planner: 'opus',
  reading: 'sonnet',
  quick: 'haiku',
  advisor: 'opus',
  subagents: 'haiku',
}
const SLOT: Record<Tier, 'large' | 'small' | 'reading' | 'planner' | 'advisor' | 'subagents'> = {
  agents: 'large',
  quick: 'small',
  reading: 'reading',
  planner: 'planner',
  advisor: 'advisor',
  subagents: 'subagents',
}
export const tierModel = (p: ProviderId, t: Tier) => config.providers?.models?.[p]?.[SLOT[t]]?.trim() || INHERIT[t]
/** Claude Code's flags with each kind's word turned into the model this account runs it on (and the agents' one added when picked). */
export function claudeModels(args: string[], p: ProviderId = 'claude'): string[] {
  const out = [...args],
    at = out.indexOf('--model')
  if (at < 0) {
    const m = tierModel(p, 'agents')
    if (m) out.push('--model', m)
  } else {
    const t = WORD[out[at + 1]]
    if (t) out[at + 1] = tierModel(p, t)!
  }
  // the advisor, for the agents and deeper reads: only above the main model (Claude Code refuses Haiku as an advisor,
  // and Opus advising Opus buys nothing)
  const main = out[out.indexOf('--model') + 1] ?? '',
    adv = tierModel(p, 'advisor')
  if (adv && adv !== 'off' && !out.includes('--advisor') && !/haiku|opus|fable/i.test(main) && main !== adv)
    out.push('--advisor', adv)
  return out
}
/** The models an account can be told to use, for its Models picker: read from the tool where it can say, else the known names. */
export async function modelsOf(p: ProviderId): Promise<{ id: string; label: string }[]> {
  const a = accountOf(p)
  if (a.kind === 'claude')
    return [
      ['claude-fable-5-2', 'Fable'],
      ['opus', 'Opus'],
      ['sonnet', 'Sonnet'],
      ['haiku', 'Haiku'],
    ].map(([id, label]) => ({ id, label }))
  if (a.kind === 'openai') {
    const { execFile } = await import('node:child_process')
    const out = await new Promise<string>((res) =>
      execFile('codex', ['debug', 'models'], { env: envOf(p), timeout: 30_000 }, (_e, so) => res(so ?? '')),
    )
    try {
      return (JSON.parse(out).models as { slug: string; display_name?: string; visibility?: string }[])
        .filter((m) => m.visibility !== 'hide')
        .map((m) => ({ id: m.slug, label: m.display_name ?? m.slug }))
    } catch {
      return []
    }
  }
  if (a.kind === 'gemini') return GEMINI_MODELS.map((id) => ({ id, label: id }))
  if (a.kind === 'llama')
    return (await ollamaState(p)).models.map((m) => ({
      id: m.replace(/:latest$/, ''),
      label: m.replace(/:latest$/, ''),
    }))
  // Copilot can't list them: auto, and every model it has run on here
  return ['auto', ...copilotSeen].map((m) => ({ id: m, label: m === 'auto' ? 'Auto' : m }))
}
const copilotSeen = new Set<string>()
export const sawCopilotModel = (m?: string) => {
  if (m && m !== 'auto') copilotSeen.add(m)
}

// dollars per million tokens, for OpenAI on an API key (a ChatGPT sign-in and Llama cost nothing per token)
const PRICES: Record<string, { in: number; cached: number; out: number }> = {
  'gpt-5': { in: 1.25, cached: 0.125, out: 10 },
  'gpt-5-mini': { in: 0.25, cached: 0.025, out: 2 },
  'gpt-5-codex': { in: 1.25, cached: 0.125, out: 10 },
}

export type Usage = { input: number; cached: number; output: number; premium?: number } // premium: Copilot's premium requests
export const costOf = (p: ProviderId, model: string | undefined, u: Usage) => {
  if (kindOf(p) === 'copilot') return (u.premium ?? 0) * COPILOT_PREMIUM_USD
  if (kindOf(p) !== 'openai' || openaiAuth(p) !== 'api-key') return 0
  const price = PRICES[model ?? ''] ?? PRICES['gpt-5']
  return ((u.input - u.cached) * price.in + u.cached * price.cached + u.output * price.out) / 1e6
}

// --- which account: the one set for this kind of work, unless it is over its budget or limit; then the next one up
const limited = new Map<ProviderId, number>() // an account that said it hit its limit, until when
export const markLimited = (p: ProviderId, until: number) => limited.set(p, until)
export const limitedUntil = (p: ProviderId) => ((limited.get(p) ?? 0) > Date.now() ? limited.get(p) : undefined)
/** When a limit message says to come back ("try again in 2 hours 13 minutes"); an hour when it doesn't say. */
export function limitUntil(text: string, now = Date.now()) {
  const h = Number(text.match(/(\d+)\s*hours?/i)?.[1] ?? 0),
    m = Number(text.match(/(\d+)\s*min/i)?.[1] ?? 0)
  return now + (h || m ? (h * 60 + m + 1) * 60_000 : 60 * 60_000)
}
// a Claude account's plan window, as the runner tracks it (usage.ts): it can't run while its window is spent
let claudeHeld = (_p: ProviderId) => false
export const watchClaudePlan = (held: (p: ProviderId) => boolean) => {
  claudeHeld = held
}
export const spentBy = (p: ProviderId, day: string) => state.spendBy?.[day]?.[p]?.usd ?? 0
const day = () => new Date().toLocaleDateString('en-CA') // local, like the spend it reads
export const available = (p: ProviderId) => {
  const budget = config.providers?.budgets?.[p],
    kind = kindOf(p)
  return (
    (limited.get(p) ?? 0) < Date.now() &&
    !(budget && spentBy(p, day()) >= budget) &&
    (kind !== 'openai' || openaiAuth(p) !== 'none') &&
    !(kind === 'claude' && claudeHeld(p)) &&
    (kind !== 'llama' || llamaReady(p)) &&
    (kind !== 'copilot' || copilotReady()) &&
    (kind !== 'gemini' || geminiSignedIn(p))
  )
}

// --- a Llama account takes work once its Ollama is up and has both its models; one it lacks is downloaded here
const ollamaSeen = new Map<ProviderId, { up: boolean; models: string[] }>(),
  pulling = new Map<string, number>()
const has = (models: string[], m?: string) => !!m && models.some((x) => x === m || x === `${m}:latest`)
const llamaReady = (p: ProviderId) => {
  const s = ollamaSeen.get(p)
  return !!s?.up && has(s.models, modelOf(p, 'large')) && has(s.models, modelOf(p, 'small'))
}
export const llamaPulling = (p: ProviderId) =>
  [modelOf(p, 'large'), modelOf(p, 'small')].filter((m): m is string => !!m && pulling.has(`${ollamaOf(p)} ${m}`))
/** Download a model, reading Ollama's progress as it goes (one quiet answer at the end would time out on a big one). */
async function pull(host: string, model: string): Promise<boolean> {
  try {
    const r = await fetch(`${host}/api/pull`, { method: 'POST', body: JSON.stringify({ model, stream: true }) })
    let last = ''
    for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>)
      last = Buffer.from(chunk).toString().trim().split('\n').pop() ?? last
    return /"status":"success"/.test(last)
  } catch (e) {
    console.warn(`ollama: ${model}: ${(e as Error).message}`)
    return false
  }
}
export async function watchOllamas() {
  for (const a of accounts().filter((x) => x.kind === 'llama')) {
    const s = await ollamaState(a.id)
    ollamaSeen.set(a.id, s)
    if (!s.up) continue
    for (const m of [modelOf(a.id, 'large'), modelOf(a.id, 'small')]) {
      const key = `${ollamaOf(a.id)} ${m}`
      if (!m || has(s.models, m) || pulling.has(key)) continue
      pulling.set(key, Date.now())
      console.log(`ollama: downloading ${m} for ${a.label}`)
      void pull(ollamaOf(a.id), m).then((ok) => {
        console.log(`ollama: ${m}: ${ok ? 'downloaded' : 'failed; tried again in 10 minutes'}`)
        if (ok) pulling.delete(key)
        else setTimeout(() => pulling.delete(key), 10 * 60_000)
      })
    }
  }
}
// who each Claude account is signed in as ("login:<email>|<org>", "token:<hash>"), as last read (claude auth status).
// Plan windows and limits belong to a sign-in, not to an account's name: a new sign-in (another claude.ai account, a
// replaced token, a login instead of the token) starts clean. A change of sign-in drops the account's limit.
const identities = new Map<ProviderId, string>()
export const identityOf = (p: ProviderId) => identities.get(p)
export function setIdentity(p: ProviderId, who: string) {
  const was = identities.get(p)
  identities.set(p, who)
  if (was && was !== who) {
    limited.delete(p)
    console.log(`accounts: ${accountOf(p).label} is signed in as someone else now; its plan and limits start over`)
  }
}

/**
 * The account for this work now: the one picked for it (else the top of the order) for as long as it can take work,
 * then the first in the order that can. Strictly in that order: an account is used until it is used up (its plan
 * window at the pause point, a limit, a budget, a lapsed sign-in), never left early for one further down.
 */
/** The account a kind of work is meant for: the one picked for it, else the top of the order. */
/** A repository kept to one account (config.repoAccounts): all its work runs there, and waits for it rather than going elsewhere. */
export const pinOf = (repo?: string): ProviderId | undefined => (repo && config.repoAccounts?.[repo]) || undefined
export const chosenFor = (work: Work, repo?: string): ProviderId =>
  pinOf(repo) ?? config.providers?.use?.[work] ?? config.providers?.fallback?.[0] ?? 'claude'
export function providerFor(work: Work, repo?: string): ProviderId {
  const pin = pinOf(repo)
  if (pin) return pin
  const chosen = chosenFor(work)
  if (available(chosen)) return chosen
  return (config.providers?.fallback ?? []).find((p) => p !== chosen && available(p)) ?? chosen
}

// --- each account's environment: its own sign-in folder, or its own Ollama
const OLLAMA_HERE = process.env.OLLAMA_HOST?.replace(/\/$/, '') || 'http://127.0.0.1:11434'
export const ollamaOf = (p: ProviderId) => accountOf(p).host?.replace(/\/$/, '') || OLLAMA_HERE
// the skills folder for tools that aren't Claude Code (agentHome.ts): Copilot is pointed at it, Codex has it linked in
const skillsDir = await agentSkills()
/** The Claude sign-in a nested Claude Code should use: the first Claude account that can take work now. */
function claudeFor(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const c =
    accounts().find((x) => x.kind === 'claude' && available(x.id)) ??
    accounts().find((x) => x.kind === 'claude' && x.home)
  if (!c) return {}
  const env = envOf(c.id, base)
  return {
    ...(env.CLAUDE_CONFIG_DIR && { CLAUDE_CONFIG_DIR: env.CLAUDE_CONFIG_DIR }),
    CLAUDE_CODE_OAUTH_TOKEN: env.CLAUDE_CODE_OAUTH_TOKEN,
  }
}
export function envOf(p: ProviderId, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const a = accountOf(p)
  if (a.kind === 'claude' && a.home) {
    const env: NodeJS.ProcessEnv = { ...base, CLAUDE_CONFIG_DIR: a.home }
    delete env.CLAUDE_CODE_OAUTH_TOKEN // its own login, never the first account's token
    // its login stopped working on this machine: its own fallback token, so its work goes on (claudeLogin.ts)
    if (onFallbackToken(p) || (a.keyEverywhere && accountToken(p))) env.CLAUDE_CODE_OAUTH_TOKEN = accountToken(p)
    return env
  }
  // an agent that isn't Claude still starts Claude Code now and then (a skill's `claude -p /revise`): that nested
  // session gets the sign-in of a Claude account that works here (its folder, or its fallback token), never whatever
  // the bare environment has. A Codex run's /revise found the first account's expired login and couldn't start
  if (a.kind !== 'claude') base = { ...base, ...claudeFor(base) }
  if (a.kind === 'openai' && a.home) return { ...base, CODEX_HOME: a.home }
  // a Google account: its own Gemini CLI folder, signed in with Google (its plan), the sign-in kept in a plain file
  if (a.kind === 'gemini')
    return {
      ...base,
      GEMINI_CLI_HOME: geminiHome(p),
      GOOGLE_GENAI_USE_GCA: 'true',
      GEMINI_FORCE_FILE_STORAGE: 'true',
      GEMINI_API_KEY: '',
    }
  // Copilot finds the person's skills where Claude keeps them, so a skill that loads another one works there too
  if (a.kind === 'copilot')
    return { ...base, COPILOT_SKILLS_DIRS: [base.COPILOT_SKILLS_DIRS, skillsDir].filter(Boolean).join(',') }
  return base
}

// --- OpenAI's sign-in per account, as Codex has it (a ChatGPT login or an API key), read now and then
const auths = new Map<ProviderId, 'chatgpt' | 'api-key' | 'none'>()
export const openaiAuth = (p: ProviderId = 'openai') => auths.get(p) ?? 'none'
/** Who Codex is signed in as: the ChatGPT login's email (its id token says), or which API key (a hash, never the key). */
function codexLogin(env: NodeJS.ProcessEnv): string | undefined {
  try {
    const j = JSON.parse(readFileSync(join(env.CODEX_HOME ?? CODEX_HOME, 'auth.json'), 'utf8')) as {
      OPENAI_API_KEY?: string | null
      tokens?: { id_token?: string }
    }
    const claims = j.tokens?.id_token
      ? (JSON.parse(Buffer.from(j.tokens.id_token.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
          email?: string
        })
      : undefined
    if (claims?.email) return `login:${claims.email}|?`
    if (j.OPENAI_API_KEY) return `key:${createHash('sha256').update(j.OPENAI_API_KEY).digest('hex').slice(0, 12)}`
  } catch {
    /* not signed in, or a format this doesn't know: no identity, so nothing is compared */
  }
  return undefined
}
/** An identity in words: the login's email (and organization), or which kind of key. */
export function loginText(who?: string): string {
  if (!who) return 'not signed in'
  if (who.startsWith('login:')) {
    const [email, org] = who.slice(6).split('|')
    return org && org !== '?' ? `${email} (${org})` : email
  }
  return who.startsWith('token:') ? 'a setup token' : who.startsWith('key:') ? 'an API key' : who
}
export const readOpenaiAuth = () =>
  Promise.all(
    accounts()
      .filter((a) => a.kind === 'openai')
      .map(
        (a) =>
          new Promise<void>((resolve) =>
            execFile('codex', ['login', 'status'], { timeout: 20_000, env: envOf(a.id) }, (e, out, err) => {
              const t = `${out}${err}`
              auths.set(a.id, e ? 'none' : /ChatGPT/i.test(t) ? 'chatgpt' : /API key/i.test(t) ? 'api-key' : 'none')
              const who = auths.get(a.id) === 'none' ? undefined : codexLogin(envOf(a.id))
              if (who) setIdentity(a.id, who)
              resolve()
            }),
          ),
      ),
  ).then(() => {})

// --- a slash command is a Claude Code thing: for Codex it becomes "follow this skill's file"
const SKILL_DIRS = () => [
  join(homedir(), '.claude', 'skills'),
  join(homedir(), '.claude', 'commands'),
  CONCIERGE_SKILLS,
] // your skill sources' last
function skillPath(name: string): string | undefined {
  const bare = name.split(':').pop()!
  for (const d of SKILL_DIRS())
    for (const f of [join(d, bare, 'SKILL.md'), join(d, `${bare}.md`)]) if (existsSync(f)) return f
  const org = orgSkills().find((s) => s.name === bare)
  if (org) return org.file
  // a plugin's skill: ~/.claude/plugins/**/skills/<name>/SKILL.md, a few levels down
  const walk = (d: string, depth: number): string | undefined => {
    if (depth < 0) return undefined
    for (const e of (() => {
      try {
        return readdirSync(d, { withFileTypes: true })
      } catch {
        return []
      }
    })()) {
      if (!e.isDirectory()) continue
      const f = join(d, e.name, 'skills', bare, 'SKILL.md')
      if (existsSync(f)) return f
      const deeper = walk(join(d, e.name), depth - 1)
      if (deeper) return deeper
    }
    return undefined
  }
  return walk(join(CLAUDE_HOME, 'plugins'), 4)
}
export function forCodex(prompt: string, instructions?: string): string {
  const [first, ...rest] = prompt.split('\n')
  const cmd = first.match(/^\/([\w:.-]+)\s*(.*)$/)
  let body = prompt
  if (cmd) {
    const file = skillPath(cmd[1])
    body =
      (file
        ? `Follow the skill \`${cmd[1]}\`: its instructions are in ${file}. Read the whole file first, then do what it says`
        : `Run the workflow named /${cmd[1]}`) +
      (cmd[2] ? ` with these arguments: ${cmd[2]}` : '') +
      '.' +
      (rest.length ? `\n${rest.join('\n')}` : '')
  }
  return instructions ? `<instructions>\n${instructions}\n</instructions>\n\n${body}` : body
}

// --- Claude Code's flags, as Codex's
type Parsed = {
  mcp?: string
  prompt?: string
  system?: string
  append?: string
  resume?: string
  session?: string
  model?: string
  schema?: string
  addDirs: string[]
  json: boolean
  readOnly: boolean
}
function parse(args: string[]): Parsed {
  const o: Parsed = { addDirs: [], json: false, readOnly: false }
  for (let i = 0; i < args.length; i++) {
    const a = args[i],
      v = args[i + 1]
    if (a === '-p') {
      o.prompt = v
      i++
    } else if (a === '--system-prompt') {
      o.system = v
      i++
    } else if (a === '--append-system-prompt') {
      o.append = v
      i++
    } else if (a === '--resume') {
      o.resume = v
      i++
    } else if (a === '--model') {
      o.model = v
      i++
    } else if (a === '--json-schema') {
      o.schema = v
      i++
    } else if (a === '--add-dir') {
      o.addDirs.push(v)
      i++
    } else if (a === '--output-format') {
      o.json = v === 'json'
      i++
    } else if (a === '--tools') {
      // `--tools ''`: a quick call with no tools; a list with no Edit or Write: it only reads
      const tools: string[] = []
      while (i + 1 < args.length && !args[i + 1].startsWith('--')) tools.push(args[++i])
      o.readOnly = !tools.some((t) => /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t))
    } else if (a === '--allowedTools') {
      while (args[i + 1] && !args[i + 1].startsWith('--')) i++
    } else if (a === '--session-id') {
      o.session = v
      i++
    } else if (a === '--mcp-config') {
      o.mcp = v
      i++
    } // the run's part of the connection bank (bank.ts)
    else if (['--max-budget-usd', '--input-format', '--setting-sources', '--settings', '--permission-mode'].includes(a))
      i++
  }
  return o
}

// the models this account may run, as Codex last fetched them (a ChatGPT sign-in offers its own list, and refuses the
// API's names such as gpt-5-mini). Read at most once a minute
const IN_DOCKER = existsSync('/.dockerenv')
const offeredSeen = new Map<string, { at: number; models: { slug: string; description?: string }[] }>()
function offered(p: ProviderId) {
  const home = accountOf(p).home ?? CODEX_HOME,
    hit = offeredSeen.get(home)
  if (hit && Date.now() - hit.at < 60_000) return hit.models
  let models: { slug: string; description?: string }[] = []
  try {
    models =
      (JSON.parse(readFileSync(join(home, 'models_cache.json'), 'utf8')) as { models?: typeof models }).models ?? []
  } catch {
    /* none yet */
  }
  offeredSeen.set(home, { at: Date.now(), models })
  return models
}
/** The model to ask Codex for: the one set (or the default) when the account offers it; else, for quick calls, the
 *  account's own fast current model; else none, and Codex runs its default. */
export function codexModel(want: string | undefined, small: boolean, models: { slug: string; description?: string }[]) {
  if (!want || !models.length || models.some((m) => m.slug === want)) return want
  if (!small) return undefined
  return models.find(
    (m) => /fast|affordable|easier|simpler/i.test(m.description ?? '') && !/legacy|previous/i.test(m.description ?? ''),
  )?.slug
}

export function codexArgs(
  p: ProviderId,
  claudeArgs: string[],
): { args: string[]; stdin: string; json: boolean; env?: Record<string, string> } {
  const o = parse(claudeArgs)
  const small = !!o.schema || o.readOnly || o.model === 'haiku'
  const model = codexModel(modelOf(p, small ? 'small' : 'large'), small, offered(p))
  const bank = o.mcp ? codexBank(p) : undefined
  const conf = [
    `approval_policy="never"`,
    // runs push branches and read GitHub: the network is on; quick calls need neither files nor shell
    // in Docker the container is the sandbox: Codex's own (bubblewrap) needs user namespaces Docker doesn't allow
    IN_DOCKER
      ? `sandbox_mode="danger-full-access"`
      : o.readOnly
        ? `sandbox_mode="read-only"`
        : `sandbox_mode="workspace-write"`,
    `sandbox_workspace_write.network_access=true`,
    ...(o.addDirs.length ? [`sandbox_workspace_write.writable_roots=${JSON.stringify(o.addDirs)}`] : []),
    ...(bank?.conf ?? []), // the connection bank, as Codex takes it: overrides for this run, its keys by variable
  ].flatMap((c) => ['-c', c])
  let schemaFile: string[] = []
  if (o.schema) {
    const f = join(tmpdir(), `concierge-schema-${process.pid}-${Date.now()}.json`)
    writeFileSync(f, o.schema)
    schemaFile = ['--output-schema', f]
  }
  const common = [
    '--json',
    '--skip-git-repo-check',
    ...(model ? ['-m', model] : []),
    ...conf,
    ...schemaFile,
    ...(small ? ['--ephemeral'] : []),
  ]
  const args = o.resume ? ['exec', 'resume', o.resume, ...common, '-'] : ['exec', ...common, '-']
  return {
    args,
    stdin: forCodex(o.prompt ?? '', [o.system, o.append].filter(Boolean).join('\n\n') || undefined),
    json: o.json,
    env: bank?.env,
  }
}

/**
 * Codex's events as Claude Code's stream lines: a session start, tool calls and their results, what it says, and one
 * result with its tokens and cost. `json`: only that result, as one object at the end (Claude's --output-format json).
 */
export function translator(p: ProviderId, model: string | undefined, json: boolean) {
  let session: string | undefined,
    last = '',
    error = '',
    turns = 0
  const usage: Usage = { input: 0, cached: 0, output: 0 }
  const started = new Set<string>()
  const toolUse = (id: string, name: string, input: object) => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id, name, input }] },
  })
  const toolResult = (id: string, content: string, isError = false) => ({
    type: 'user',
    message: {
      content: [{ type: 'tool_result', tool_use_id: id, content: content.slice(0, 4000), is_error: isError }],
    },
  })
  const result = () => {
    const r = {
      type: 'result',
      subtype: error && !last ? 'error_during_execution' : 'success',
      is_error: !!error && !last,
      result: last || error,
      num_turns: turns,
      session_id: session,
      provider: p,
      model,
      usage: { input_tokens: usage.input, cache_read_input_tokens: usage.cached, output_tokens: usage.output },
      total_cost_usd: costOf(p, model, usage),
      structured_output: undefined as unknown,
    }
    try {
      r.structured_output = JSON.parse(last)
    } catch {
      /* not JSON: a plain answer */
    }
    return r
  }
  const one = (e: any): object[] => {
    const it = e.item ?? {}
    if (e.type === 'thread.started') {
      session = e.thread_id
      return [{ type: 'system', subtype: 'init', session_id: session, model, provider: p }]
    }
    if (e.type === 'item.started' && it.type === 'command_execution') {
      started.add(it.id)
      return [toolUse(it.id, 'Bash', { command: it.command })]
    }
    if (e.type === 'item.started' && it.type === 'mcp_tool_call') {
      started.add(it.id)
      return [toolUse(it.id, `mcp__${it.server}__${it.tool}`, it.arguments ?? {})]
    }
    if (e.type === 'item.completed') {
      if (it.type === 'agent_message') {
        last = String(it.text ?? '')
        return [{ type: 'assistant', message: { content: [{ type: 'text', text: last }] } }]
      }
      if (it.type === 'command_execution')
        return [
          ...(started.has(it.id) ? [] : [toolUse(it.id, 'Bash', { command: it.command })]),
          toolResult(it.id, String(it.aggregated_output ?? ''), it.exit_code != null && it.exit_code !== 0),
        ]
      if (it.type === 'mcp_tool_call')
        return [
          ...(started.has(it.id) ? [] : [toolUse(it.id, `mcp__${it.server}__${it.tool}`, it.arguments ?? {})]),
          toolResult(it.id, JSON.stringify(it.result ?? it.error ?? '').slice(0, 4000), it.status === 'failed'),
        ]
      if (it.type === 'file_change')
        return (it.changes ?? []).flatMap((c: any, i: number) => [
          toolUse(`${it.id}-${i}`, c.kind === 'add' ? 'Write' : 'Edit', { file_path: c.path }),
          toolResult(`${it.id}-${i}`, 'done'),
        ])
      if (it.type === 'web_search') return [toolUse(it.id, 'WebSearch', { query: it.query })]
      return []
    }
    if (e.type === 'turn.completed') {
      turns++
      usage.input += e.usage?.input_tokens ?? 0
      usage.cached += e.usage?.cached_input_tokens ?? 0
      usage.output += (e.usage?.output_tokens ?? 0) + (e.usage?.reasoning_output_tokens ?? 0)
      return []
    }
    if (e.type === 'turn.failed') {
      error = String(e.error?.message ?? 'the turn failed')
      return []
    }
    if (e.type === 'error' && !/^Reconnecting/.test(String(e.message))) {
      error = String(e.message)
      return []
    }
    return []
  }
  return {
    line: (raw: string): string[] => {
      let e: any
      try {
        e = JSON.parse(raw)
      } catch {
        return []
      }
      const out = one(e)
      return json ? [] : out.map((m) => JSON.stringify(m))
    },
    end: (): string[] => [JSON.stringify(result())],
    usage,
    get session() {
      return session
    },
  }
}

// --- GitHub Copilot: its CLI (`copilot -p`), with Claude Code's flags translated and its events read back as Claude's
const COPILOT_PREMIUM_USD = 0.04 // a premium request past the plan's allowance: what the budget counts each one as
// whether Copilot's CLI answers here (it signs in with the GitHub token, or its own `copilot login`): asked at first,
// and again every 5 minutes while it doesn't, so one failed check (a slow start) never leaves it unusable until a
// restart; why not, in a few words, for the page
let copilotThere: boolean | undefined,
  copilotAt = 0,
  copilotWhy: string | undefined,
  copilotChecking = false
// (a slow machine takes its time to start it: the check waits 2 minutes, and anything that ran on it and ended well
// counts as proof too, so a check that timed out never keeps a working Copilot out)
const checkCopilot = () => {
  if (copilotThere || copilotChecking || Date.now() - copilotAt < 5 * 60_000) return
  copilotAt = Date.now()
  copilotChecking = true
  execFile('copilot', ['--version'], { timeout: 120_000 }, (e, _out, err) => {
    copilotChecking = false
    if (copilotThere) return
    copilotThere = !e
    copilotWhy = !e
      ? undefined
      : (e as NodeJS.ErrnoException).code === 'ENOENT'
        ? "its CLI isn't in this image: rebuild it (bin/update --force)"
        : `its CLI didn't answer (${(err || e.message).trim().split('\n')[0].slice(0, 120)})`
  })
}
export const copilotReady = () => {
  checkCopilot()
  return !!copilotThere
}
export const copilotProblem = () => {
  checkCopilot()
  return copilotThere
    ? undefined
    : copilotChecking
      ? 'checking its CLI (a minute or two after a restart)'
      : (copilotWhy ?? 'checking its CLI')
}
/** Copilot just did some work: it is there, whatever the check said. */
const copilotWorked = () => {
  copilotThere = true
  copilotWhy = undefined
}
setTimeout(checkCopilot, 3_000).unref() // at start, not only when something asks

export function copilotArgs(
  p: ProviderId,
  claudeArgs: string[],
): { args: string[]; json: boolean; model: string; session?: string } {
  const o = parse(claudeArgs)
  const small = !!o.schema || o.readOnly || o.model === 'haiku'
  const model = modelOf(p, small ? 'small' : 'large') ?? 'auto'
  // no slash commands and no schema flag: the skill goes in as its text, the schema as an instruction
  const prompt =
    forCodex(o.prompt ?? '', [o.system, o.append].filter(Boolean).join('\n\n') || undefined) +
    (o.schema
      ? `\n\nAnswer with only one JSON object, nothing before or after it, matching this JSON schema:\n${o.schema}`
      : '')
  const args = [
    '-p',
    prompt,
    '--output-format',
    'json',
    '--no-ask-user',
    '--no-color',
    '--model',
    model,
    // what it does before it answers, cut to what a run needs: no update check or telemetry at every start, and for a
    // quick call (no tools to speak of) no built-in GitHub servers to connect to, no instruction files (a reasoning effort fails with the auto model)
    '--no-auto-update',
    '--disable-client-telemetry',
    ...(small ? ['--disable-builtin-mcps', '--no-custom-instructions'] : []),
    // a run works like Claude's (no one is there to approve): every tool, and files outside its folder too (the skill
    // it is told to read lives in ~/.claude). Read-only: reading only, anywhere
    ...(o.readOnly ? ['--allow-tool=read', '--allow-all-paths'] : ['--allow-all']),
    ...o.addDirs.flatMap((d) => ['--add-dir', d]),
    ...(o.mcp ? ['--additional-mcp-config', `@${copilotBank(o.mcp)}`] : []), // the connection bank, as Copilot reads it
    ...(o.resume ? ['--resume', o.resume] : o.session ? ['--session-id', o.session] : []),
  ]
  return { args, json: o.json, model, session: o.resume ?? o.session }
}

// Copilot's tools by Claude Code's names, so the feed and the refusals read the same
const COPILOT_TOOL: Record<string, (a: any) => [string, object]> = {
  bash: (a) => ['Bash', { command: a.command ?? a.cmd }],
  shell: (a) => ['Bash', { command: a.command ?? a.cmd }],
  view: (a) => ['Read', { file_path: a.path }],
  read: (a) => ['Read', { file_path: a.path }],
  edit: (a) => ['Edit', { file_path: a.path }],
  str_replace: (a) => ['Edit', { file_path: a.path }],
  create: (a) => ['Write', { file_path: a.path }],
  grep: (a) => ['Grep', { pattern: a.pattern }],
  glob: (a) => ['Glob', { pattern: a.pattern }],
}

/** Copilot's events as Claude Code's stream lines, and one result at the end (its premium requests as the cost). */
export function copilotTranslator(p: ProviderId, model: string, json: boolean, sessionArg?: string) {
  let session = sessionArg,
    last = '',
    error = '',
    turns = 0,
    used: string | undefined
  const usage: Usage = { input: 0, cached: 0, output: 0, premium: 0 }
  const toolUse = (id: string, name: string, input: object) => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id, name, input }] },
  })
  const toolResult = (id: string, content: string, isError = false) => ({
    type: 'user',
    message: {
      content: [{ type: 'tool_result', tool_use_id: id, content: content.slice(0, 4000), is_error: isError }],
    },
  })
  const result = () => {
    const r = {
      type: 'result',
      subtype: error && !last ? 'error_during_execution' : 'success',
      is_error: !!error && !last,
      result: last || error,
      num_turns: turns,
      session_id: session,
      provider: p,
      model: (sawCopilotModel(used), used ?? model),
      usage: { input_tokens: 0, output_tokens: 0 },
      total_cost_usd: costOf(p, model, usage),
      structured_output: undefined as unknown,
    }
    // a structured answer: the JSON object in its last message (it may come fenced)
    const m = last.match(/\{[\s\S]*\}/)
    try {
      if (m) r.structured_output = JSON.parse(m[0])
    } catch {
      /* not JSON: a plain answer */
    }
    return r
  }
  const one = (e: any): object[] => {
    const d = e.data ?? {}
    switch (e.type) {
      case 'session.start':
        session = d.sessionId ?? session
        return [{ type: 'system', subtype: 'init', session_id: session, model, provider: p }]
      case 'session.resume':
        return [{ type: 'system', subtype: 'init', session_id: session, model, provider: p }]
      case 'session.auto_mode_resolved':
        used = d.chosenModel
        return []
      case 'tool.execution_start': {
        const [name, input] = (COPILOT_TOOL[d.toolName] ?? ((a: any): [string, object] => [d.toolName, a ?? {}]))(
          d.arguments ?? {},
        )
        return [toolUse(d.toolCallId, name, input)]
      }
      case 'tool.execution_complete':
        return [toolResult(d.toolCallId, String(d.result?.content ?? d.error?.message ?? ''), d.success === false)]
      case 'assistant.message':
        if (!d.content) return []
        last = String(d.content)
        return [{ type: 'assistant', message: { content: [{ type: 'text', text: last }] } }]
      case 'assistant.turn_end':
        turns++
        return []
      case 'session.usage_checkpoint':
        usage.premium = d.totalPremiumRequests ?? usage.premium
        return []
      case 'session.error':
        error = String(d.message ?? 'Copilot failed')
        return []
      default:
        return []
    }
  }
  return {
    line: (raw: string): string[] => {
      let e: any
      try {
        e = JSON.parse(raw)
      } catch {
        return []
      }
      const out = one(e)
      return json ? [] : out.map((m) => JSON.stringify(m))
    },
    end: (): string[] => [JSON.stringify(result())],
    usage,
    get session() {
      return session
    },
  }
}

// --- Gemini: a Google account's plan through the Gemini CLI (`gemini -p`), Claude Code's flags translated and its
// stream-json events read back as Claude's. Its folder is the account's (GEMINI_CLI_HOME): sign-in, sessions, skills
export const GEMINI_MODELS = [
  'gemini-4-neon',
  'auto-gemini-3',
  'gemini-3-pro-preview',
  'gemini-3-flash-preview',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
]
export const geminiHome = (p: ProviderId) => accountOf(p).home ?? join(homedir(), '.concierge-gemini', p)
const geminiCreds = (p: ProviderId) => join(geminiHome(p), '.gemini', 'oauth_creds.json')
export const geminiSignedIn = (p: ProviderId) => {
  try {
    return !!JSON.parse(readFileSync(geminiCreds(p), 'utf8')).refresh_token
  } catch {
    return false
  }
}

export function geminiArgs(
  p: ProviderId,
  claudeArgs: string[],
): { args: string[]; prompt: string; json: boolean; model?: string } {
  const o = parse(claudeArgs)
  const small = !!o.schema || o.readOnly || o.model === 'haiku'
  const model = modelOf(p, small ? 'small' : 'large')
  const prompt =
    forCodex(o.prompt ?? '', [o.system, o.append].filter(Boolean).join('\n\n') || undefined) +
    (o.schema
      ? `\n\nAnswer with only one JSON object, nothing before or after it, matching this JSON schema:\n${o.schema}`
      : '')
  // no one is there to approve: every tool (yolo), or reading only (plan); the run's folder is trusted
  const args = [
    '-p',
    ' ',
    '-o',
    'stream-json',
    '--skip-trust',
    '--approval-mode',
    o.readOnly ? 'plan' : 'yolo',
    ...(model ? ['-m', model] : []),
    ...(o.addDirs.length ? ['--include-directories', o.addDirs.join(',')] : []),
    ...(o.resume ? ['--resume', o.resume] : o.session ? ['--session-id', o.session] : []),
  ]
  // ponytail: the connection bank (bank.ts) isn't handed to Gemini runs yet; add a settings.json mcpServers per run when needed
  return { args, prompt, json: o.json, model }
}

const GEMINI_TOOL: Record<string, (a: any) => [string, object]> = {
  run_shell_command: (a) => ['Bash', { command: a.command }],
  read_file: (a) => ['Read', { file_path: a.absolute_path ?? a.file_path ?? a.path }],
  replace: (a) => ['Edit', { file_path: a.file_path ?? a.absolute_path }],
  write_file: (a) => ['Write', { file_path: a.file_path ?? a.absolute_path }],
  search_file_content: (a) => ['Grep', { pattern: a.pattern }],
  grep_search: (a) => ['Grep', { pattern: a.pattern }],
  glob: (a) => ['Glob', { pattern: a.pattern }],
}
/** Gemini's stream-json events as Claude Code's stream lines, and one result at the end (a Google plan costs nothing per token). */
export function geminiTranslator(p: ProviderId, model: string | undefined, json: boolean) {
  let session: string | undefined,
    text = '',
    last = '',
    error = '',
    turns = 0,
    used = model
  const usage: Usage = { input: 0, cached: 0, output: 0 }
  const flush = (): object[] => {
    if (!text) return []
    last = text
    text = ''
    turns++
    return [{ type: 'assistant', message: { content: [{ type: 'text', text: last }] } }]
  }
  const result = () => {
    const r = {
      type: 'result',
      subtype: error && !last ? 'error_during_execution' : 'success',
      is_error: !!error && !last,
      result: last || error,
      num_turns: turns,
      session_id: session,
      provider: p,
      model: used,
      usage: {
        input_tokens: usage.input - usage.cached,
        cache_read_input_tokens: usage.cached,
        output_tokens: usage.output,
      },
      total_cost_usd: 0,
      structured_output: undefined as unknown,
    }
    const m = last.match(/\{[\s\S]*\}/)
    try {
      if (m) r.structured_output = JSON.parse(m[0])
    } catch {
      /* not JSON: a plain answer */
    }
    return r
  }
  const one = (e: any): object[] => {
    switch (e.type) {
      case 'init':
        session = e.session_id
        used = e.model ?? used
        return [{ type: 'system', subtype: 'init', session_id: session, model: used, provider: p }]
      case 'message':
        if (e.role !== 'assistant') return []
        text += String(e.content ?? '')
        if (!e.delta) return flush()
        return []
      case 'tool_use': {
        const [name, input] = (GEMINI_TOOL[e.tool_name] ?? ((a: any): [string, object] => [e.tool_name, a ?? {}]))(
          e.parameters ?? {},
        )
        return [
          ...flush(),
          { type: 'assistant', message: { content: [{ type: 'tool_use', id: e.tool_id, name, input }] } },
        ]
      }
      case 'tool_result':
        return [
          {
            type: 'user',
            message: {
              content: [
                {
                  type: 'tool_result',
                  tool_use_id: e.tool_id,
                  content: String(e.output ?? e.error?.message ?? '').slice(0, 4000),
                  is_error: e.status === 'error',
                },
              ],
            },
          },
        ]
      case 'error':
        error = String(e.message ?? 'Gemini failed')
        return []
      case 'result': {
        const s = e.stats ?? {}
        Object.assign(usage, { input: s.input_tokens ?? 0, cached: s.cached ?? 0, output: s.output_tokens ?? 0 })
        if (e.status === 'error') error = String(e.error?.message ?? 'Gemini failed')
        return flush()
      }
      default:
        return []
    }
  }
  return {
    line: (raw: string): string[] => {
      // a lapsed or revoked Google sign-in: the CLI asks to open a browser (and takes the prompt as the answer)
      if (/Opening authentication page|Authentication cancelled|Manual authorization is required/.test(raw)) {
        error = 'The Google sign-in lapsed: sign in again in Settings → Accounts'
        return []
      }
      let e: any
      try {
        e = JSON.parse(raw)
      } catch {
        return []
      }
      const out = one(e)
      return json ? [] : out.map((m) => JSON.stringify(m))
    },
    end: (): string[] => [...(json ? [] : flush().map((m) => JSON.stringify(m))), JSON.stringify((flush(), result()))],
    usage,
    get session() {
      return session
    },
  }
}

// signing a Google account in from the page: Google's sign-in with the Gemini CLI's own app (the "enter the code" kind:
// Google shows a code, it is pasted on the page), then the tokens go where the CLI keeps them. The app's id is read
// from the installed CLI, never kept here. One sign-in at a time
let gsign: { p: ProviderId; verifier: string; client: { id: string; secret: string } } | undefined
const GEMINI_REDIRECT = 'https://codeassist.google.com/authcode'
async function geminiClient(): Promise<{ id: string; secret: string }> {
  const { realpath, readdir, readFile } = await import('node:fs/promises')
  const which = await new Promise<string>((res, rej) =>
    execFile('which', ['gemini'], (e, out) =>
      e
        ? rej(new Error("The Gemini CLI isn't installed here: rebuild the image (bin/update --force)"))
        : res(out.trim()),
    ),
  )
  const dir = join(await realpath(which), '..')
  for (const f of (await readdir(dir)).filter((x) => x.endsWith('.js'))) {
    const t = await readFile(join(dir, f), 'utf8')
    const id = t.match(/var OAUTH_CLIENT_ID = "([^"]+)"/)?.[1],
      secret = t.match(/var OAUTH_CLIENT_SECRET = "([^"]+)"/)?.[1]
    if (id && secret) return { id, secret }
  }
  throw new Error("Couldn't read the Gemini CLI's sign-in app: its version may have changed how it signs in")
}
export async function startGeminiLogin(p: ProviderId): Promise<{ url: string }> {
  const client = await geminiClient()
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  gsign = { p, verifier, client }
  const q = new URLSearchParams({
    client_id: client.id,
    redirect_uri: GEMINI_REDIRECT,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope:
      'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: randomBytes(16).toString('hex'),
  })
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` }
}
export async function finishGeminiLogin(p: ProviderId, code: string) {
  if (!gsign || gsign.p !== p) throw new Error('Start the sign-in again: this one is gone')
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code: code.trim(),
      client_id: gsign.client.id,
      client_secret: gsign.client.secret,
      redirect_uri: GEMINI_REDIRECT,
      grant_type: 'authorization_code',
      code_verifier: gsign.verifier,
    }),
  })
  const t = (await r.json()) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    scope?: string
    token_type?: string
    id_token?: string
    error_description?: string
    error?: string
  }
  if (!r.ok || !t.refresh_token)
    throw new Error(`Google refused the code: ${t.error_description ?? t.error ?? r.status}`)
  const { mkdir, writeFile } = await import('node:fs/promises')
  await mkdir(join(geminiHome(p), '.gemini'), { recursive: true })
  await writeFile(
    geminiCreds(p),
    JSON.stringify(
      {
        access_token: t.access_token,
        refresh_token: t.refresh_token,
        scope: t.scope,
        token_type: t.token_type,
        id_token: t.id_token,
        expiry_date: Date.now() + (t.expires_in ?? 3600) * 1000,
      },
      null,
      2,
    ),
    { mode: 0o600 },
  )
  gsign = undefined
}

// --- Llama: Claude Code on Ollama (its Anthropic-compatible API), with Claude's model names swapped for Ollama's
export function llamaArgs(args: string[], p: ProviderId = 'llama'): string[] {
  const out = [...args],
    at = out.indexOf('--model')
  const small = at >= 0 && out[at + 1] === 'haiku'
  if (at >= 0) out[at + 1] = modelOf(p, small ? 'small' : 'large')!
  else out.push('--model', modelOf(p, 'large')!)
  return out
}
function llama(
  p: ProviderId,
  args: string[],
  opts: { cwd: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal },
  stdio: ['pipe' | 'ignore', 'pipe', 'pipe'],
): AgentProcess {
  const env: NodeJS.ProcessEnv = {
    ...(opts.env ?? process.env),
    ANTHROPIC_BASE_URL: ollamaOf(p),
    ANTHROPIC_AUTH_TOKEN: 'ollama',
    ANTHROPIC_API_KEY: '',
    // its own quick calls (titles, summaries) go to the small model too, not to a Claude model Ollama doesn't have
    ANTHROPIC_DEFAULT_HAIKU_MODEL: modelOf(p, 'small'),
    ANTHROPIC_SMALL_FAST_MODEL: modelOf(p, 'small'),
  }
  delete env.CLAUDE_CODE_OAUTH_TOKEN
  const child = launch('llama', 'claude', llamaArgs(args, p), { cwd: opts.cwd, env, signal: opts.signal, stdio })
  // Claude Code prices every run as if Claude did it: a local model costs nothing
  const out = new PassThrough()
  const proc = Object.assign(new EventEmitter(), {
    stdout: out,
    stderr: child.stderr!,
    stdin: child.stdin,
    pid: child.pid,
    kill: child.kill.bind(child),
  }) as AgentProcess
  let buf = ''
  const fix = (l: string) => {
    if (!l.includes('"type":"result"')) return l
    try {
      return JSON.stringify({ ...JSON.parse(l), total_cost_usd: 0, provider: p })
    } catch {
      return l
    }
  }
  child.stdout!.on('data', (chunk: Buffer) => {
    buf += chunk
    const lines = buf.split('\n')
    buf = lines.pop()!
    if (lines.length) out.write(lines.map(fix).join('\n') + '\n')
  })
  child.on('error', (e) => proc.emit('error', e))
  child.on('close', (code, signal) => out.end(buf ? fix(buf) + '\n' : '', () => proc.emit('close', code, signal)))
  return proc
}

/** A run's tokens, from its result (Claude's and Codex's alike): what it read, cached reads included, and wrote. */
export const tokensOf = (r: any): { input: number; output: number } | undefined =>
  r?.usage && {
    input:
      (r.usage.input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0),
    output: r.usage.output_tokens ?? 0,
  }

/** A started agent, whichever provider: Claude Code's own process, or Codex's with its output translated. */
export type AgentProcess = Pick<ChildProcess, 'kill' | 'pid'> &
  EventEmitter & {
    stdout: Readable
    stderr: Readable
    stdin?: Writable | null
  }

/**
 * Start an agent with Claude Code's flags. Claude: `claude` with them as they are. OpenAI or Llama: `codex exec`, with
 * the prompt (a slash command turned into its skill's file, the system prompt in front) on stdin, and its events as
 * Claude's stream lines; `close` comes only after the last of them.
 */
export function spawnAgent(p: ProviderId, args: string[], opts: AgentOpts): AgentProcess {
  // OpenTelemetry (telemetry.ts), only when switched on and listening, and only for a CLI that has env for it: that
  // child's env gains envForRun's, and the run is watched so its live cost can stop it past its own cap. Otherwise
  // this is spawnProcess, untouched (no env change, no signal change).
  const run = telemetryRunEnv(opts.runId, kindOf(p))
  if (!run) return spawnProcess(p, args, opts)
  const ctrl = new AbortController()
  const child = spawnProcess(p, args, {
    ...opts,
    env: { ...(opts.env ?? process.env), ...run.env },
    signal: opts.signal ? AbortSignal.any([opts.signal, ctrl.signal]) : ctrl.signal,
  })
  const stop = watchRun(run.id, { provider: p, kind: kindOf(p), capUsd: capOf(args), abort: () => ctrl.abort() })
  child.once('close', stop)
  return child
}
type AgentOpts = {
  viaCli?: boolean // the ACP fallback: this run goes over the CLI whatever the transport says
  cwd: string
  env?: NodeJS.ProcessEnv
  stdin?: boolean
  signal?: AbortSignal
  purpose?: string
  publish?: boolean // whether this run may publish (publish.ts); left out: what the switch says now (no click's grant)
  runId?: string // the run this child works for (telemetry.ts tags its numbers with it); left out: a new one
}
function spawnProcess(p: ProviderId, args: string[], opts: AgentOpts): AgentProcess {
  // stdin stays open only for a run that takes messages mid-way (runAgent): `claude -p` otherwise waits for it to end
  const stdio: ['pipe' | 'ignore', 'pipe', 'pipe'] = [opts.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe']
  // publishing (publish.ts): without the right, gh and git that never send, its pre-push refusing, no service key it would
  // write with, every connector's writes refused by name (Claude Code), and no bank for a tool that can't be held to a list
  const publish = opts.publish ?? mayPublish(undefined)
  if (!publish) args = withoutPublishing(kindOf(p), args)
  const kind = kindOf(p),
    env = gateEnv(publish ? envOf(p, opts.env) : offEnv(envOf(p, opts.env)), publish) // the push gate (gate.ts): a push that doesn't typecheck is refused
  if (kind === 'claude') {
    let a = claudeModels(args, p)
    // what holds for every launch (launch.ts): connectors that start have their tools deferred (ToolSearch), never
    // loaded whole; a prompt too long for one argument (128 KB on Linux) goes in on stdin; its context is measured
    // its subagents run on the subagents' model (a skill's agent that names one keeps it); a quick call has none to start
    const sub = tierModel(p, 'subagents')
    const e = {
      ...(a.includes('--strict-mcp-config') ? env : { ...env, ENABLE_TOOL_SEARCH: env.ENABLE_TOOL_SEARCH ?? 'true' }),
      ...(sub && !env.CLAUDE_CODE_SUBAGENT_MODEL && { CLAUDE_CODE_SUBAGENT_MODEL: sub }),
    }
    const at = a.indexOf('-p'),
      prompt = at >= 0 ? a[at + 1] : undefined
    const big = !opts.stdin && prompt !== undefined && !prompt.startsWith('--') && Buffer.byteLength(prompt) > 100_000
    if (big) a = [...a.slice(0, at + 1), ...a.slice(at + 2)]
    // its own process group, ended with it (proc.ts startChild): its MCP servers (npm exec mongodb-mcp-server…) outlive
    // `claude` otherwise, reparent to the server (pid 1 in the container) and pile up: 63 of them, 8 GB, had the machine choking
    const child = launch('claude', 'claude', a, {
      cwd: opts.cwd,
      env: e,
      signal: opts.signal,
      stdio: [big ? 'pipe' : stdio[0], 'pipe', 'pipe'],
    }) as AgentProcess
    if (big) {
      child.stdin!.on('error', () => {})
      child.stdin!.end(prompt)
    }
    if (opts.purpose) {
      let buf = ''
      child.stdout.on('data', (c: Buffer) => {
        buf += c
        const lines = buf.split('\n')
        buf = lines.pop()!
        for (const l of lines) measure(opts.purpose!, l)
      })
      child.stdout.on('end', () => measure(opts.purpose!, buf))
    }
    return child
  }
  if (kind === 'llama') return llama(p, args, { ...opts, env }, stdio)
  if (kind === 'gemini') {
    if (!opts.viaCli && transportOf(p) === 'acp')
      return acpSpawn(p, args, opts, env, publish, () => spawnProcess(p, args, { ...opts, viaCli: true }))
    const g = geminiArgs(p, args)
    // the prompt on stdin (it can be larger than one argument may be); -p only says "headless"
    const child = launch('gemini', 'gemini', g.args, {
      cwd: opts.cwd,
      env,
      signal: opts.signal,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    child.stdin!.on('error', () => {})
    child.stdin!.end(g.prompt)
    return translated(child, geminiTranslator(p, g.model, g.json))
  }
  if (kind === 'copilot') {
    if (!opts.viaCli && transportOf(p) === 'acp')
      return acpSpawn(p, args, opts, env, publish, () => spawnProcess(p, args, { ...opts, viaCli: true }))
    const c = copilotArgs(p, args)
    if (!publish && !c.args.includes('--disable-builtin-mcps')) c.args.push('--disable-builtin-mcps') // its own GitHub server writes
    const child = launch('copilot', 'copilot', c.args, {
      cwd: opts.cwd,
      env,
      signal: opts.signal,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.on('close', (code) => {
      if (code === 0) copilotWorked()
    })
    return translated(child, copilotTranslator(p, c.model, c.json, c.session))
  }
  const c = codexArgs(p, args)
  const model = c.args[c.args.indexOf('-m') + 1]
  const child = launch('openai', 'codex', c.args, {
    cwd: opts.cwd,
    env: c.env ? { ...env, ...c.env } : env,
    signal: opts.signal,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  child.stdin!.on('error', () => {})
  child.stdin!.end(c.stdin)
  return translated(child, translator(p, model, c.json))
}

/**
 * How an account's agent is spoken to: its CLI's own headless mode (every provider, by default), or ACP (acp.ts), which
 * only Gemini and Copilot have: `config.providers.transport[account]`, off until set.
 */
export type Transport = 'cli' | 'acp'
export const ACP_KINDS = ['gemini', 'copilot']
/** ACP for Gemini and Copilot unless that account is pinned to 'cli' (POST /providers {transport: {id: 'cli'}}). */
export function transportOf(p: ProviderId): Transport {
  return ACP_KINDS.includes(kindOf(p)) && config.providers?.transport?.[p] !== 'cli' ? 'acp' : 'cli'
}

/**
 * The same run over ACP: Claude Code's flags read as for the CLI path (the prompt, the model, the folders, resume), the
 * agent started in its ACP mode, and what it may do decided here (acp.ts decide) from the same facts the CLI path hands
 * it as flags: read-only or not, may it publish (offDeny), the folders it may write in.
 */
export function acpRun(p: ProviderId, claudeArgs: string[], cwd: string, publish: boolean) {
  const o = parse(claudeArgs),
    kind = kindOf(p)
  const small = !!o.schema || o.readOnly || o.model === 'haiku'
  const model = modelOf(p, small ? 'small' : 'large') ?? (kind === 'copilot' ? 'auto' : undefined)
  const prompt =
    forCodex(o.prompt ?? '', [o.system, o.append].filter(Boolean).join('\n\n') || undefined) +
    (o.schema
      ? `\n\nAnswer with only one JSON object, nothing before or after it, matching this JSON schema:\n${o.schema}`
      : '')
  const argv =
    kind === 'copilot'
      ? [
          '--acp',
          '--stdio',
          '--no-ask-user',
          '--no-auto-update',
          '--disable-client-telemetry',
          ...(model ? ['--model', model] : []),
          ...(small || !publish ? ['--disable-builtin-mcps'] : []),
          ...(small ? ['--no-custom-instructions'] : []),
          ...o.addDirs.flatMap((d) => ['--add-dir', d]),
        ]
      : [
          '--acp',
          '--skip-trust',
          ...(model ? ['-m', model] : []),
          ...(o.addDirs.length ? ['--include-directories', o.addDirs.join(',')] : []),
        ]
  return {
    file: kind,
    argv,
    prompt,
    model,
    resume: o.resume,
    json: o.json,
    policy: {
      readOnly: o.readOnly,
      publish,
      roots: [cwd, ...o.addDirs],
      deny: publish ? [] : offDeny(),
      allow: [] as string[],
    },
  }
}

function acpSpawn(
  p: ProviderId,
  args: string[],
  opts: { cwd: string; signal?: AbortSignal },
  env: NodeJS.ProcessEnv,
  publish: boolean,
  fallback: () => AgentProcess,
): AgentProcess {
  const r = acpRun(p, args, opts.cwd, publish)
  const proc = acpProcess({
    ...r,
    fallback,
    provider: p,
    kind: kindOf(p),
    cwd: opts.cwd,
    env,
    signal: opts.signal,
    price: (u) => costOf(p, r.model, u),
  })
  if (kindOf(p) === 'copilot')
    proc.on('close', (code) => {
      if (code === 0) copilotWorked()
    })
  return proc
}

/**
 * A run's flags when it may not publish. Claude Code (a Claude account, or Llama through it): every connector's writes and
 * the shell's publishing commands refused by name (launch.ts offDeny), on top of what the caller set. The other tools
 * can't be held to a list: no connection bank (--mcp-config), and Copilot without its built-in GitHub servers. (An agent
 * run on them is refused before it gets here: runner.ts runAgent.)
 */
export function withoutPublishing(kind: string, args: string[]): string[] {
  if (kind === 'claude' || kind === 'llama') return [...args, '--disallowedTools', ...offDeny()]
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--mcp-config') {
      i++
      continue
    }
    out.push(args[i])
  }
  return out
}

/** Another CLI's process with its output translated to Claude Code's stream: `close` only after the last line. */
function translated(child: ChildProcess, t: { line: (raw: string) => string[]; end: () => string[] }): AgentProcess {
  const out = new PassThrough()
  const proc = Object.assign(new EventEmitter(), {
    stdout: out,
    stderr: child.stderr!,
    stdin: null,
    pid: child.pid,
    kill: child.kill.bind(child),
  }) as AgentProcess
  let buf = ''
  child.stdout!.on('data', (chunk: Buffer) => {
    buf += chunk
    const lines = buf.split('\n')
    buf = lines.pop()!
    const outLines = lines.flatMap(t.line)
    if (outLines.length) out.write(outLines.join('\n') + '\n')
  })
  child.on('error', (e) => proc.emit('error', e))
  child.on('close', (code, signal) => {
    if (buf) t.line(buf).forEach((l) => out.write(l + '\n'))
    out.end(t.end().join('\n') + '\n', () => proc.emit('close', code, signal))
  })
  return proc
}

// --- signing in to OpenAI from the page: Codex's device sign-in (a link and a one-time code), so it works from any
// browser, the machine running Concierge included or not
let signin: { child: ChildProcess; url?: string; code?: string; done?: boolean; ok?: boolean } | undefined
export function startOpenaiLogin(p: ProviderId = 'openai'): Promise<{ url: string; code: string }> {
  signin?.child.kill()
  const child = spawn('codex', ['login', '--device-auth'], { stdio: ['ignore', 'pipe', 'pipe'], env: envOf(p) })
  const s: NonNullable<typeof signin> = { child }
  signin = s
  const stop = setTimeout(() => child.kill(), 15 * 60_000) // the code expires in 15 minutes
  child.on('close', async () => {
    clearTimeout(stop)
    await readOpenaiAuth()
    s.done = true
    s.ok = openaiAuth(p) !== 'none'
  })
  return new Promise((resolve, reject) => {
    let out = ''
    const give = setTimeout(() => reject(new Error('No sign-in code came back')), 30_000)
    const read = (c: Buffer) => {
      out = (out + c).replace(/\u001b\[[0-9;]*m/g, '').slice(-5000)
      const url = out.match(/https:\/\/auth\.openai\.com\/\S+/)?.[0],
        code = out.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,5}\b/)?.[0]
      if (url && code && !s.url) {
        s.url = url
        s.code = code
        clearTimeout(give)
        resolve({ url, code })
      }
    }
    child.stdout!.on('data', read)
    child.stderr!.on('data', read)
  })
}
export const openaiLoginState = () => signin && { done: !!signin.done, ok: !!signin.ok }

/** Ollama on this machine: up, and the models it has (Llama's agents run on one of them). */
export async function ollamaState(p: ProviderId = 'llama'): Promise<{ up: boolean; models: string[] }> {
  try {
    const r = await fetch(`${ollamaOf(p)}/api/tags`, { signal: AbortSignal.timeout(3000) })
    return { up: r.ok, models: ((await r.json()) as { models?: { name: string }[] }).models?.map((m) => m.name) ?? [] }
  } catch {
    return { up: false, models: [] }
  }
}

/**
 * A new account's sign-in folder: empty but for links to what you set up once in ~/.claude (skills, commands, agents,
 * plugins, settings, CLAUDE.md) or ~/.codex (its config, skills), so every account works the same. Its login is its own.
 */
export async function prepareHome(home: string, kind: 'claude' | 'openai' | 'gemini') {
  const { mkdir } = await import('node:fs/promises')
  await mkdir(home, { recursive: true })
  if (kind === 'gemini') {
    await mkdir(join(home, '.gemini'), { recursive: true })
    await link(await agentSkills(), join(home, '.gemini', 'skills'))
    return
  }
  if (kind === 'openai') {
    await link(join(CODEX_HOME, 'config.toml'), join(home, 'config.toml'), true)
    await link(await agentSkills(), join(home, 'skills'))
    return
  }
  // yours: what you wrote. Concierge's own Claude folder: the settings as adapted for it, and the plugins installed for
  // this machine. A copy another machine sent in a link's place (links don't travel) is replaced by the link
  await link(await claudeSkills(), join(home, 'skills')) // yours and Concierge's (agentHome.ts): never written into yours
  for (const name of ['commands', 'agents', 'CLAUDE.md'])
    await link(join(USER_CLAUDE, name), join(home, name), name === 'CLAUDE.md')
  for (const name of ['plugins', 'settings.json'])
    await link(join(CLAUDE_HOME, name), join(home, name), name === 'settings.json')
}

// --- an OpenAI account's ChatGPT plan windows: Codex writes them into its session files as it works (a 5-hour one
// and a weekly one), read from the newest that has them
const codexWindows = new Map<ProviderId, import('./usage.ts').Usage>()
export const codexWindowsOf = (p: ProviderId) => codexWindows.get(p)
export async function readCodexWindows() {
  const { readdir, readFile, stat } = await import('node:fs/promises')
  for (const a of accounts().filter((x) => x.kind === 'openai')) {
    const root = join(a.home ?? CODEX_HOME, 'sessions')
    // sessions/<year>/<month>/<day>/rollout-*.jsonl: the newest day first, a few files at most
    const files: { f: string; t: number }[] = []
    const walk = async (d: string, depth: number) => {
      for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
        if (e.isDirectory() && depth > 0) await walk(join(d, e.name), depth - 1)
        else if (e.name.endsWith('.jsonl'))
          files.push({ f: join(d, e.name), t: (await stat(join(d, e.name)).catch(() => undefined))?.mtimeMs ?? 0 })
      }
    }
    await walk(root, 3)
    for (const { f, t } of files.sort((x, y) => y.t - x.t).slice(0, 5)) {
      const text = await readFile(f, 'utf8').catch(() => '')
      const at = text.lastIndexOf('"rate_limits":{"limit_id"')
      const m = at >= 0 ? text.slice(at, text.indexOf('\n', at)) : ''
      const win = (k: 'primary' | 'secondary') => {
        const x = m.match(new RegExp(`"${k}":(\\{[^}]*\\})`))?.[1]
        if (!x) return undefined
        const o = JSON.parse(x) as { used_percent?: number; resets_at?: number; resets_in_seconds?: number }
        const resetsAt =
          o.resets_at ?? (o.resets_in_seconds != null ? Math.round(t / 1000) + o.resets_in_seconds : undefined)
        return o.used_percent != null && resetsAt ? { used: o.used_percent / 100, resetsAt } : undefined
      }
      const five = win('primary'),
        seven = win('secondary')
      if (five || seven) {
        codexWindows.set(a.id, { five, seven, at: new Date(t).toISOString() })
        break
      }
    }
  }
}

/** The id and env to run a child under OpenTelemetry; nothing when it is off, not listening, or the CLI has no env for it. */
function telemetryRunEnv(runId: string | undefined, kind: string) {
  if (!telemetryOn() || !telemetryPort()) return
  const id = runIdOf(runId),
    env = telemetryEnv(id, kind)
  return Object.keys(env).length ? { id, env } : undefined
}
