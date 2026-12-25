// "The agent may publish": one switch for the whole fleet (state.settings.publish, replicated, so every machine agrees).
//
//   off (the default; missing or unreadable is off)  nothing an agent or an automation does leaves the machine: no push,
//        no GitHub or Linear write. Agents still edit, commit locally, mark fixes and draft replies. Your own publishing
//        clicks still work: the click is the approval, for the one operation it starts (a grant, below)
//   on   what you started by talking is published without asking: a run you started ends with fixes marked or replies
//        drafted, and Concierge publishes them itself (the same path as the Publish click)
//
// Enforced where things leave, never by prompt alone: every outward sender on the server asks assertMayPublish (github.ts
// ghSend/ghCall/graphql mutations, linear.ts gql mutations, every git push and gh write the server spawns), and each agent
// run gets its right in its environment and flags (gate.ts gateEnv and the gh/git wrappers, launch.ts reach).
//
// The enforcement itself is behind a second switch, state.settings.publishGate, also replicated: while it is off every
// check here says yes, as before this existed (the first of the two commits that brought it ships that way).
//
// A grant: the click that starts a publishing operation runs it inside withGrant(what, fn). The grant lives in the async
// context of that call (AsyncLocalStorage), so it reaches exactly what the click's own call chain does, and nothing
// that was started elsewhere: it is never global and never stored. The queue (pump), the bus and agent runs start
// outside it (noGrant), so work that a click merely wakes never inherits it. An agent run that a publishing click starts
// (Post, Approve, Push & reply, a Go's push order, a Storybook PR) carries its right as a field of its job/run instead.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Hono } from 'hono'
import { state } from './store.ts'

export type Grant = { by: 'click' | 'switch'; what: string; repo?: string }

const scope = new AsyncLocalStorage<Grant>()

/** Whether publishing is enforced at all (the second, internal switch): on unless set to false, the way back if the
 *  enforcement itself goes wrong. False: everything may publish, as before the switch. */
export const gateOn = (): boolean => (state?.settings as { publishGate?: unknown } | undefined)?.publishGate !== false
/** The switch: true only when it is set to true. Missing, unknown or unreadable: off. */
export const publishOn = (): boolean => {
  try {
    return (state?.settings as { publish?: unknown } | undefined)?.publish === true
  } catch {
    return false
  }
}
/** The grant of the click this call chain belongs to, if any. */
export const currentGrant = (): Grant | undefined => scope.getStore()

/** May this call chain publish now (for `repo`, when the sender knows it)? */
export function mayPublish(grant: Grant | undefined = currentGrant(), repo?: string): boolean {
  if (!gateOn() || publishOn()) return true
  if (!grant) return false
  return !grant.repo || !repo || grant.repo === repo
}

/** Refused by the switch: the sentence says what was not sent. */
export class PublishOff extends Error {
  readonly code = 'publish-off'
  readonly what: string
  constructor(what: string) {
    super(`Publishing is off: ${what} was not sent.`)
    this.what = what
  }
}
export const isPublishOff = (e: unknown): e is PublishOff =>
  e instanceof PublishOff || (e as { code?: string })?.code === 'publish-off'

/** Throws PublishOff unless this may go out: the guard every outward sender calls. */
export function assertMayPublish(what: string, grant: Grant | undefined = currentGrant(), repo?: string) {
  if (!mayPublish(grant, repo)) throw new PublishOff(what)
}

/** Run a publishing operation a click started: what it sends (and what that sends) may go out, nothing else. */
export function withGrant<T>(what: string, fn: () => T, o: { repo?: string; by?: Grant['by'] } = {}): T {
  return scope.run({ by: o.by ?? 'click', what, ...(o.repo && { repo: o.repo }) }, fn)
}
/** Run outside any grant: what is started here (the queue, the bus, agent runs) never inherits the click's. */
export const noGrant = <T>(fn: () => T): T => scope.exit(fn)

// --- what an automatic path that was held back owes: shown as "waiting for publishing" (health), retried when it is on
const owed = new Map<string, { what: string; at: string }>()
const logged = new Set<string>()
/**
 * An automatic path asks first: may it publish now? When not, what it owed is remembered under `key` (shown, and logged
 * once per key, never an error toast), and the caller skips quietly. Returns whether it may go on.
 */
export function mayAuto(key: string, what: string): boolean {
  if (mayPublish(undefined)) {
    owed.delete(key)
    return true
  }
  if (!owed.has(key)) owed.set(key, { what, at: new Date().toISOString() })
  if (!logged.has(key)) {
    logged.add(key)
    console.log(`publishing is off: ${what} waits`)
  }
  return false
}
/** What waits for publishing to be turned on (newest last). */
export const waitingForPublish = () => [...owed.values()].slice(-20)
/** For tests. */
export const forgetOwed = () => {
  owed.clear()
  logged.clear()
}

// --- the commands the server runs itself: which of them leave the machine
/** A git command that sends to a remote (push and its plumbing), ignoring git's own options in front. */
export function gitSends(args: string[]): boolean {
  let i = 0
  while (i < args.length && args[i].startsWith('-'))
    i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path'].includes(args[i]) ? 2 : 1
  return ['push', 'send-pack', 'http-push'].includes(args[i] ?? '')
}
/** A gh command that writes to GitHub (read ones say no): the same rules the agents' gh wrapper follows (gate.ts GH_GATE). */
export function ghWrites(args: string[]): boolean {
  const [a = '', b = ''] = args
  if (a === 'api') {
    const all = ` ${args.join(' ')} `
    const method = (/ (?:-X|--method)[ =]?(\w+) /.exec(all)?.[1] ?? '').toUpperCase()
    // GraphQL goes by POST either way: a query reads, a mutation writes
    if (args.slice(1).some((x) => x === 'graphql')) return /\bmutation\b/.test(all)
    if (method) return method !== 'GET'
    // fields without a method: gh sends a POST
    return / (?:-f|-F|--field|--raw-field|--input)[ =]/.test(all) || / -[fF]\S/.test(all)
  }
  if (a === 'auth') return b === 'token' || args.includes('--show-token') // a token handed out is a write waiting to happen
  const reads: Record<string, string[]> = {
    pr: ['view', 'list', 'diff', 'checks', 'status', 'checkout'],
    issue: ['view', 'list', 'status'],
    run: ['view', 'list', 'watch', 'download'],
    repo: ['view', 'list', 'clone'],
    release: ['view', 'list', 'download'],
    workflow: ['view', 'list'],
    label: ['list'],
    search: ['*'],
    browse: ['*'],
    status: ['*'],
    stack: ['view', 'list', 'status'],
    cache: ['list'],
    ruleset: ['view', 'list', 'check'],
    project: ['view', 'list', 'field-list', 'item-list'],
    gist: ['view', 'list'],
    secret: ['list'],
    variable: ['list', 'get'],
    org: ['list'],
  }
  const ok = reads[a]
  if (!ok) return !['help', 'version', '--version', 'completion', 'config', 'extension', 'alias'].includes(a)
  return !(ok.includes('*') || ok.includes(b) || b === '' || b.startsWith('-'))
}
/** Before the server runs `cmd args`: refused (PublishOff) when it would send and may not now. */
export function assertCommand(cmd: string, args: string[], repo?: string) {
  const name = cmd.split('/').pop()
  if (name === 'git' && gitSends(args))
    assertMayPublish(
      `git ${args
        .filter((x) => !x.startsWith('-'))
        .slice(0, 2)
        .join(' ')}`,
      currentGrant(),
      repo,
    )
  else if (name === 'gh' && ghWrites(args)) assertMayPublish(`gh ${args.slice(0, 2).join(' ')}`, currentGrant(), repo)
}

// --- a run without the right gets no key it would only write with: the services' own (Linear, Sentry, chat and mail
// services, deploy hosts), the connection bank's bearer keys, Concierge's password. GitHub's stays (gh reads with it,
// and its writes are refused by the gh wrapper), as do the provider's sign-in and what builds and tests need (a package
// registry's token installs private packages). ponytail: by name; a key under a name not listed here is still handed on
const WRITE_KEYS =
  /^(LINEAR_|SENTRY_|SLACK_|NOTION_|JIRA_|ATLASSIAN_|CONFLUENCE_|DISCORD_|TEAMS_|VERCEL_|NETLIFY_|SENDGRID_|TWILIO_|POSTMARK_|MAILGUN_|RESEND_|CONCIERGE_BANK_|CONCIERGE_PASSWORD$)|WEBHOOK|SMTP/i
export const offEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([k]) => !WRITE_KEYS.test(k)))

// --- on: what you started by talking is published when it ends
export const AUTO_TRIES = [5_000, 30_000, 120_000]
/**
 * A run ended. Publishing on (and enforced), your own PR, done, started by your words (not by itself, and not by a
 * publishing click, which publishes on its own): Publish what it left, by the same path as your click (`publish`), once
 * per run (`once`, the effects ledger). What it left is collected as its process closes, on the machine it ran on, so
 * it looks a few times (`ready`). Returns whether it will look.
 */
export function publishWhenDone(
  run: { mine: boolean; done: boolean; byYou: boolean; clicked?: boolean },
  key: string,
  d: {
    ready: () => boolean
    publish: () => Promise<unknown>
    once: (key: string) => boolean
    tries?: number[]
    repo?: string
  },
): boolean {
  if (!gateOn() || !publishOn() || !run.mine || !run.done || !run.byYou || run.clicked) return false
  const tries = d.tries ?? AUTO_TRIES
  const at = (i: number) =>
    setTimeout(() => {
      if (!publishOn()) return // turned off meanwhile: it stays ready for your click
      if (!d.ready()) {
        if (i + 1 < tries.length) at(i + 1)
        return
      }
      if (!d.once(`autopub:${key}`)) return
      void noGrant(() =>
        withGrant('Publish, because publishing is on', d.publish, { by: 'switch', ...(d.repo && { repo: d.repo }) }),
      ).catch(() => {})
    }, tries[i]).unref()
  at(0)
  return true
}

// --- the routes that are your clicks
// Your own publishing clicks (publish.ts): each of these routes is an act you approve by pressing it, so what it sends
// goes out while publishing is off, for that one operation (its grant, kept to the PR's repository when the path names
// one). Only a page's request gets it (a browser says how it made the request, Sec-Fetch-Mode); a script on this machine
// (an agent's curl) doesn't, and nor does Concierge calling itself (a Go's own steps go under the Go's grant already).
// Everything else that would send while publishing is off is refused where it sends.
export const CLICKS: [RegExp, string][] = [
  [/^\/api\/prs\/[^/]+\/(publish|actions|rerequest|go|submit)$/, 'your click'],
  [/^\/api\/stacks\/(publish|[^/]+\/go)$/, 'your Publish'],
  [/^\/api\/exec\/([^/]+\/go|action|tickets\/[^/]+\/actions)$/, 'your click'],
  [/^\/api\/handover\/new$/, 'your handover'],
  // (applying a plan's draft is not one: it changes the plan here and sends nothing)
  [/^\/api\/plans\/[^/]+\/(create|vision|github-project|sync|prd\/publish)$/, 'your plan in Linear or GitHub'],
  [/^\/api\/hooks\/(connect|disconnect|test|off)$/, 'your webhooks setting'],
  [/^\/api\/linear\/app\/sessions\/[^/]+\/send$/, 'your reply in Linear'],
]
export function clickGrants(app: Hono<any, any, any>) {
  app.use('*', async (c, next) => {
    const hit =
      c.req.method === 'POST' && c.req.header('sec-fetch-mode') ? CLICKS.find(([re]) => re.test(c.req.path)) : undefined
    if (!hit) return next()
    const id = /^\/api\/prs\/([^/]+)\//.exec(c.req.path)?.[1],
      repo = id ? decodeURIComponent(id).split('#')[0] : undefined
    return withGrant(hit[1], () => next(), { ...(repo?.includes('/') && { repo }) })
  })
}

// --- what a run is told
export const OFF_NOTE =
  '\n\nPublishing is off: nothing leaves this machine in this run. Commit locally, mark fixes, draft replies; do not push, post, open or edit anything on GitHub or Linear. Tell the person what is ready to publish.'
export const ON_NOTE =
  'Publishing is on: Concierge publishes what you mark and draft when you finish; you need not ask.'
