// --- webhooks (hooks.ts): the PRs a delivery names are read at once, through afterSync, one batch at a time ----------
import { execFile } from 'node:child_process'
import { setTerminal } from '../actions.ts'
import { ghCall, pollPrs, setOnStacks, slowedUntil } from '../github.ts'
import {
  coalescer,
  listen,
  movedTrunk,
  targetsOf,
  type Handler as HookHandler,
  type Target as HookTarget,
} from '../hooks.ts'
import { pingHook } from '../hookSetup.ts'
import { fleet } from '../fleet.ts'
import { branchMoved } from '../codeRead.ts'
import { ask } from '../machines.ts'
import { bus, note, enqueueBase, pump } from '../runner.ts'
import { loadBase } from '../explain.ts'
import { git } from '../atlas.ts'
import { readSecrets } from '../scrub.ts'
import { config, save, state } from '../store.ts'
import { setting } from '../paths.ts'
import { unawaited } from '../unawaited.ts'
import { linearHookSecret, verifyLinear } from '../linearAgent.ts'
import { mayAuto } from '../publish.ts'
import { onLinearSession } from './align.ts'
import { afterSync, doPoll, health, pollAgain, setPollAgain } from './core.ts'
import { dropClosed } from './stream.ts'

export let hookBusy = false
export const hookQueue = new Map<string, HookTarget>()
export const hookCoalesce = coalescer((due) => {
  for (const t of due) hookQueue.set(t.id, { ...hookQueue.get(t.id), ...t })
  return flushHooks()
})
export async function flushHooks() {
  if (health.polling || hookBusy || !hookQueue.size || fleet.elsewhere()) return
  if (slowedUntil()) {
    setTimeout(() => unawaited('hooks', flushHooks()), slowedUntil() - Date.now() + 1000).unref()
    return
  } // GitHub said wait: after it
  hookBusy = true
  const targets = [...hookQueue.values()]
  hookQueue.clear()
  try {
    const openBefore = new Set(
      Object.values(state.prs)
        .filter((p) => !p.closed)
        .map((p) => p.id),
    )
    const { fresh } = await pollPrs(targets)
    afterSync(fresh, openBefore)
    dropClosed()
    pump()
  } catch (e) {
    console.error('hooks: reading', targets.map((t) => t.id).join(', '), (e as Error).message)
  } finally {
    hookBusy = false
    bus.emit('change')
    if (pollAgain) {
      setPollAgain(false)
      unawaited('poll prs', doPoll())
    } else if (hookQueue.size) unawaited('hooks', flushHooks())
  }
}
export const hookHandler: HookHandler = {
  secret: () => readSecrets().webhookSecret,
  linear: {
    verify: (body, sig) => verifyLinear(linearHookSecret(), body, sig),
    deliver: (p) => void onLinearSession(p),
  },
  active: () => !fleet.elsewhere(), // the funnel lives on the control plane; a worker does nothing with one
  deliver: (event, payload) => {
    const tracked = Object.values(state.prs).map((p) => ({
      id: p.id,
      repo: p.repo,
      head: p.head,
      headSha: p.headSha,
      closed: p.closed,
    }))
    // a default branch moved: every machine's own clone of it follows at once (codeRead.ts)
    const repo = movedTrunk(event, payload)
    if (repo) {
      unawaited('code', branchMoved(repo))
      unawaited('code', ask('branch-moved', { repo }))
    }
    for (const t of targetsOf(event, payload, { me: state.me?.login, tracked }).targets) hookCoalesce.add(t)
  },
}
export const hookPort = () => Number(setting('HOOKS_PORT') ?? config.hooks?.port ?? 8790)
export const startHooks = () => listen(hookPort(), hookHandler)
/**
 * Every full sync, a ping to each hook Concierge made (one REST call a repository every 10 minutes): it proves the
 * whole way (GitHub, the funnel, the secret) works, and keeps a quiet repository counted as hooked. A hook gone from
 * GitHub is forgotten, and its repository is polled again.
 */
export async function heartbeat() {
  const h = state.hooks
  if (!h?.url || fleet.elsewhere()) return
  if (!mayAuto('hooks:ping', 'the webhooks check (a ping to each repository)')) return // a write to GitHub: not while publishing is off
  for (const [repo, { id }] of Object.entries(h.repos)) {
    const r = await pingHook(ghCall, repo, id).catch((e: Error) => ({ ok: false, gone: false, text: e.message }))
    if (r.gone) {
      delete h.repos[repo]
      ;(h.problems ??= {})[repo] = {
        problem: 'error',
        text: 'Its webhook was removed on GitHub: connect it again',
        at: new Date().toISOString(),
      }
      save()
    }
  }
}

/** A line in a feed for something you did by hand (resume, cancel, dismiss): Activity tells the whole story. */
export const logged = (feed: string, text: string) => note(feed, { at: new Date().toISOString(), kind: 'you', text })

// Keep each mapped repo's base map current: when its default branch moves, re-map only what drifted.
export const baseChecked = new Map<string, number>()
export async function refreshBaseMaps() {
  for (const [repo, path] of Object.entries(config.repos)) {
    const meta = loadBase(repo),
      task = state.base[repo]
    if (!meta || meta.complete === false || task?.state === 'running' || task?.state === 'queued') continue
    if (Date.now() - (baseChecked.get(repo) ?? 0) < 30 * 60_000) continue
    baseChecked.set(repo, Date.now())
    const head = (await git(path, 'ls-remote', 'origin', `refs/heads/${meta.branch}`).catch(() => ''))
      .split('\t')[0]
      .trim()
    if (head && head !== meta.sha) enqueueBase(repo)
  }
}

/** Resume: a Terminal window on this Mac when you sit at it; elsewhere (another device, a Linux/WSL server) the command to copy. */
export function resume(c: { req: { header: (k: string) => string | undefined }; env: unknown }, cmd: string) {
  const ip = (c.env as { incoming?: { socket?: { remoteAddress?: string } } })?.incoming?.socket?.remoteAddress ?? ''
  const local = /^(::1|127\.|::ffff:127\.)/.test(ip) && !c.req.header('x-forwarded-for')
  if (process.platform === 'darwin' && local) {
    openTerminal(cmd)
    return { ok: true, opened: true, command: cmd }
  }
  return { ok: true, opened: false, command: cmd }
}
export function openTerminal(cmd: string) {
  // JSON string escaping is also a valid AppleScript string literal
  const script =
    config.terminal === 'iTerm'
      ? [
          '-e',
          `tell application "iTerm" to tell current session of (create window with default profile) to write text ${JSON.stringify(cmd)}`,
          '-e',
          'tell application "iTerm" to activate',
        ]
      : [
          '-e',
          `tell application "Terminal" to do script ${JSON.stringify(cmd)}`,
          '-e',
          'tell application "Terminal" to activate',
        ]
  execFile('osascript', script)
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startWebhookIntake() {
  if (readSecrets().webhookSecret) void startHooks().catch(() => {})
  /** Open the configured terminal running `cmd`. Callers pass only config paths and our own UUIDs. */
  setTerminal(openTerminal)
  setOnStacks(() => bus.emit('change'))
  bus.on('poll', () => unawaited('poll prs', doPoll()))
}
