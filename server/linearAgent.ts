// Concierge as an agent in Linear: delegate a ticket to it (or mention it) there, and an agent starts on this machine;
// what it does, asks and ends with shows in Linear's agent panel, and what you answer there reaches the agent.
//
// Linear's side is an OAuth application of your workspace, installed as an app (actor=app) with the scopes to be
// delegated to and mentioned. Its "agent session" webhooks come in through the one door the GitHub webhooks use
// (hooks.ts: the same listener and path, told apart by Linear's signature header), signed with the app's webhook
// secret. Only tickets on your own list are worked on: a session about any other ticket is answered with why not, so a
// colleague delegating to the app can't start a run on your machine. Nothing is written back while publishing is off
// (publish.ts): what would have been said is held with the session, and sent when you press Send (routes/linearApp.ts).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { assertMayPublish } from './publish.ts'
import { readSecrets, saveSecrets } from './scrub.ts'

export type AppSecrets = {
  accessToken?: string
  refreshToken?: string
  expiresAt?: number
  appUserId?: string
  origin?: string
  state?: string
}
const AUTHORIZE = 'https://linear.app/oauth/authorize',
  TOKEN = 'https://api.linear.app/oauth/token',
  API = 'https://api.linear.app/graphql'
export const SCOPES = 'read,comments:create,issues:create,app:assignable,app:mentionable'
const env = () => ({
  id: process.env.LINEAR_APP_CLIENT_ID,
  secret: process.env.LINEAR_APP_CLIENT_SECRET,
  hook: process.env.LINEAR_APP_WEBHOOK_SECRET,
})
const kept = (): AppSecrets => readSecrets().linearApp ?? {}
const keep = (patch: AppSecrets) => saveSecrets({ linearApp: { ...kept(), ...patch } })

/** Where it stands, for Settings: what is still missing, in the order to do it. */
export function appStatus() {
  const e = env(),
    k = kept()
  return { keys: !!(e.id && e.secret && e.hook), installed: !!k.accessToken, appUserId: k.appUserId }
}
export const callbackOf = (origin: string) => `${origin}/api/linear/app/callback`
/** The address to send you to, to install the app in your workspace (a workspace admin approves it there). */
export function installUrl(origin: string): string {
  const { id } = env()
  if (!id)
    throw new Error(
      "Add the Linear app's client id, client secret and webhook secret first (Settings → Connections → Keys)",
    )
  const state = randomBytes(16).toString('hex')
  keep({ state, origin })
  return `${AUTHORIZE}?${new URLSearchParams({ response_type: 'code', client_id: id, redirect_uri: callbackOf(origin), state, actor: 'app', scope: SCOPES, prompt: 'consent' })}`
}
const token = async (body: Record<string, string>) => {
  const { id, secret } = env()
  const r = await fetch(TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...body, client_id: id ?? '', client_secret: secret ?? '' }),
    signal: AbortSignal.timeout(20_000),
  })
  const j = (await r.json().catch(() => ({}))) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error_description?: string
    error?: string
  }
  if (!r.ok || !j.access_token)
    throw new Error(`Linear didn't give a token (${j.error_description ?? j.error ?? r.status})`)
  keep({
    accessToken: j.access_token,
    ...(j.refresh_token && { refreshToken: j.refresh_token }),
    expiresAt: Date.now() + (j.expires_in ?? 86_000) * 1000,
  })
}
/** The answer to the install: the code becomes the app's token, kept beside the other secrets (never shown). */
export async function finishInstall(code: string, state: string) {
  const k = kept()
  if (!k.state || state !== k.state || !k.origin)
    throw new Error('That install link is not the one Concierge made: start again from Settings')
  await token({ grant_type: 'authorization_code', code, redirect_uri: callbackOf(k.origin) })
  keep({ state: undefined })
  const me = await appGql<{ viewer: { id: string } }>('query { viewer { id } }')
  keep({ appUserId: me.viewer.id })
}
/** A call to Linear as the app. Its token lasts a day: renewed with the refresh token when it is about to end. */
export async function appGql<T>(query: string, variables: object = {}): Promise<T> {
  if (/^\s*mutation\b/.test(query)) assertMayPublish('a reply in Linear') // the switch (publish.ts)
  let k = kept()
  if (!k.accessToken) throw new Error("The Linear app isn't installed")
  if (k.refreshToken && (k.expiresAt ?? 0) - Date.now() < 5 * 60_000) {
    await token({ grant_type: 'refresh_token', refresh_token: k.refreshToken })
    k = kept()
  }
  const r = await fetch(API, {
    method: 'POST',
    headers: { authorization: `Bearer ${k.accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  })
  const j = (await r.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[] }
  if (!j.data) throw new Error(`Linear: ${j.errors?.[0]?.message ?? r.status}`)
  return j.data
}

/** Does Linear's signature (hex HMAC-SHA256 of the raw body) sign this delivery, sent within the last minute? */
export function verifyLinear(
  secret: string | undefined,
  body: Buffer,
  signature: string | undefined,
  now = Date.now(),
): boolean {
  if (!secret || !signature || !/^[0-9a-f]{64}$/.test(signature)) return false
  const want = createHmac('sha256', secret).update(body).digest(),
    got = Buffer.from(signature, 'hex')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return false
  try {
    const at = Number((JSON.parse(body.toString('utf8')) as { webhookTimestamp?: number }).webhookTimestamp)
    return !at || Math.abs(now - at) <= 60_000
  } catch {
    return false
  }
}
export const linearHookSecret = () => env().hook
/** The address the app was installed from: where "Open in Concierge" leads. */
export const appOrigin = () => kept().origin

// --- a session: what Linear tells, and what is said back -----------------------------------------------------------
type Payload = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
export type SessionEvent = { kind: 'created' | 'prompted' | 'stop'; session: string; ticket?: string; text?: string }
/** What a delivery asks for (none: not an agent session, or one with nothing to act on). */
export function readEvent(p: Payload): SessionEvent | undefined {
  const s = p?.agentSession,
    session: string | undefined = s?.id ?? p?.agentSessionId
  if (!session || (p.type && p.type !== 'AgentSessionEvent')) return undefined
  const ticket: string | undefined = s?.issue?.identifier
  const act = p.agentActivity,
    text: string | undefined = act?.content?.body ?? act?.body ?? s?.comment?.body
  if (p.action === 'created') return { kind: 'created', session, ticket, text }
  if (p.action === 'prompted')
    return (act?.signal ?? act?.content?.signal) === 'stop'
      ? { kind: 'stop', session, ticket }
      : { kind: 'prompted', session, ticket, text }
  return undefined
}
export type Content = { type: 'thought' | 'response' | 'elicitation' | 'error'; body: string }
const ACTIVITY = 'mutation($input: AgentActivityCreateInput!) { agentActivityCreate(input: $input) { success } }'
/** Say it in Linear, or throw (a press of yours wants the reason). */
export const send = (session: string, content: Content) =>
  appGql(ACTIVITY, { input: { agentSessionId: session, content } }).then(() => {})
export const say = (session: string, content: Content) =>
  send(session, content).then(
    () => {},
    (e: Error) => console.warn(`linear agent: ${content.type} not sent (${e.message.split('\n')[0]})`),
  )
export const linkBack = (session: string, url: string) =>
  appGql(
    'mutation($id: String!, $d: AgentSessionUpdateInput!) { agentSessionUpdate(id: $id, input: $d) { success } }',
    { id: session, d: { externalUrls: [{ label: 'Open in Concierge', url }] } },
  ).then(
    () => {},
    () => {},
  )

export type RunEnd = { id: string; state: string; summary?: string; asks?: string; prs?: string[] }
/** What a finished run says in Linear (`open` false: only that it ended and where to read it). */
export function endWords(r: RunEnd, open: boolean, url: string): Content | undefined {
  if (r.state === 'running' || r.state === 'queued') return undefined
  const where = `[Open it in Concierge](${url})`
  if (r.state === 'failed')
    return {
      type: 'error',
      body: open && r.summary ? `${r.summary.slice(0, 1500)}\n\n${where}` : `The run failed. ${where}`,
    }
  if (r.state === 'cancelled' || r.state === 'interrupted') return { type: 'response', body: `Stopped. ${where}` }
  if (r.asks)
    return {
      type: 'elicitation',
      body: open ? `${r.asks.slice(0, 3000)}\n\n${where}` : `The agent has a question for you. ${where}`,
    }
  const prs = r.prs?.length ? `\n\n${r.prs.join('\n')}` : ''
  return {
    type: 'response',
    body: open ? `${(r.summary ?? 'Done.').slice(0, 3000)}${prs}\n\n${where}` : `The agent finished.${prs} ${where}`,
  }
}
