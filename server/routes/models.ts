// The model picker's route and the check every message route runs on its `model` field (server/modelChoice.ts decides
// what a choice means; this reads the real accounts for it). Mounted next to the accounts routes (app/logins.ts).
//   GET /models?work=review|revise|exec&repo=owner/name   what the chat box's picker lists (Advanced), and what Auto would pick now
//   GET /pick?on=pr:<id>        the account picked for that piece of work (ownPick.ts), and what it is picked for
//   POST /pick { on, model? }   pick one for it from now on; without a model, back to Auto
import type { Context } from 'hono'
import type { Hono as App } from 'hono'
import { type AccountView, type Auto, type Choice, type Pick, modelsView, resolve, TIER } from '../modelChoice.ts'
import { levelOf } from '../level.ts'
import { modelOf, modelsOf, providerFor, tierModel, kindOf, type Work } from '../providers.ts'
import { pump, seats } from '../run/orchestrator.ts'
import { ownPick, pickedFor, setOwnPick } from '../ownPick.ts'
import { PickBody } from '../../shared/api.ts'
import { bodyOf } from './validate.ts'
import { save } from '../store.ts'
import { stale } from '../live.ts'
import { heldWhy, whyNowhere } from '../machines.ts'

export type Deps = {
  advanced: () => boolean
  /** every account; `lean`: without asking each tool for its models (Basic only needs the names) */
  /** `repo`: an account that no machine allowed that repository can run now is not usable for it (machines.ts whyNowhere) */
  accounts: (lean?: boolean, repo?: string) => Promise<AccountView[]>
  /** why no machine can work on `repo` now, whatever the account (machines.ts heldWhy) */
  held?: (repo: string) => string | undefined
  auto: (work: Work, repo?: string) => Auto
}

// what an account's tool lists: asked at most once a minute (Codex starts a process to say)
const listed = new Map<string, { at: number; models: AccountView['models'] }>()
async function modelsFor(id: string): Promise<AccountView['models']> {
  const hit = listed.get(id)
  if (hit && Date.now() - hit.at < 60_000) return hit.models
  const models = await Promise.race([
    modelsOf(id).catch(() => []),
    new Promise<[]>((r) => setTimeout(() => r([]), 4000)),
  ])
  const out = models.map((m) => ({ ...m, ...(TIER[m.id] && { tier: TIER[m.id] }) }))
  listed.set(id, { at: Date.now(), models: out })
  return out
}

/** What the account runs for this work when nothing is picked: Claude Code's agents model, the others' large one. */
export const defaultOf = (id: string) => (kindOf(id) === 'claude' ? tierModel(id, 'agents') : modelOf(id, 'large'))

export const realDeps: Deps = {
  advanced: () => levelOf() === 'advanced',
  held: heldWhy,
  accounts: async (lean, repo) =>
    Promise.all(
      seats().map(async (a) => {
        // its own state first (signed out, at its limit), then where this repository's work can go: the machines it is
        // allowed on, which of them answer now, and whether this account is signed in there
        const nowhere = repo ? whyNowhere(repo, a.id) : undefined
        const why = a.why ?? nowhere
        return {
          ...a,
          usable: a.usable && !nowhere,
          ...(why && { why }),
          models: lean ? [] : await modelsFor(a.id),
          default: defaultOf(a.id),
        }
      }),
    ),
  auto: (work, repo) => {
    const account = providerFor(work, repo)
    return { account, model: defaultOf(account) }
  },
}

/** Why nothing can be sent for `repo` now: no machine can work on it, or no account can run where it is. None: something can. */
export function offWhy(
  repo: string | undefined,
  all: AccountView[],
  deps: { held?: Deps['held'] },
): string | undefined {
  const held = repo ? deps.held?.(repo) : undefined
  if (held) return held
  if (all.length && all.every((a) => !a.usable)) {
    const whys = [...new Set(all.map((a) => a.why).filter(Boolean))]
    return whys.length === 1 ? `no account can run now: ${whys[0]}` : 'no account can run now'
  }
  return undefined
}

/** The repository a piece of work is in, where its key says it: an account must run where that may. */
const repoOfWork = (on: string) => (on.startsWith('pr:') ? on.slice(3).split('#')[0] : undefined)
/** What is picked for a piece of work, and everything the pick is for. */
function pickView(on: string) {
  const pick = ownPick(on)
  return {
    ...(pick && { model: pick }),
    covers: on.startsWith('plan:') ? ['this plan'] : pickedFor(on).map((m) => m.label),
  }
}
export type PickView = ReturnType<typeof pickView>
const WORKS: Work[] = ['review', 'revise', 'exec']
const workOf = (s: string | undefined): Work => (WORKS.includes(s as Work) ? (s as Work) : 'revise')

export function modelsRoutes(app: App, deps: Deps = realDeps) {
  app.get('/models', async (c) => {
    const advanced = deps.advanced()
    const repo = c.req.query('repo') || undefined
    const auto = deps.auto(workOf(c.req.query('work')), repo)
    // Basic lists nothing and starts no process to ask: Auto is always used there
    const all = await deps.accounts(!advanced, repo)
    return c.json(modelsView(advanced, auto, all, offWhy(repo, all, deps)))
  })
  app.get('/pick', (c) => c.json(pickView(c.req.query('on') ?? '')))
  app.post('/pick', async (c) => {
    const b = await bodyOf(c, PickBody)
    if (!b.ok) return b.res
    const { on, model } = b.body
    if (model && !deps.advanced())
      return c.json({ error: 'Picking an account for one piece of work is in Advanced (Settings)', code: 'basic' }, 422)
    // (kept as picked even where it is what the app would choose now: it stays when that changes)
    const r = model && resolve(deps.auto('revise'), model, await deps.accounts(false, repoOfWork(on)))
    if (r && !r.ok) return c.json({ error: r.error, code: r.code }, r.status)
    try {
      setOwnPick(on, r && { account: r.account, ...(model?.model && { model: model.model }) })
    } catch (e) {
      return c.json({ error: (e as Error).message }, 404)
    }
    save()
    stale('/pick')
    pump() // (what waited for the account it had may start on this one)
    return c.json(pickView(on))
  })
}

/**
 * The pick a message carries, checked: none for Auto (and always in Basic, where the picker is not shown), else the
 * account and model this one run goes to. A choice that can't be used answers 422 with why, and nothing starts.
 */
export async function pickOf(
  c: Context,
  choice: Choice | undefined,
  work: Work,
  repo?: string,
  deps: Deps = realDeps,
): Promise<{ ok: true; pick?: Pick } | { ok: false; res: Response }> {
  if (!choice || !deps.advanced()) return { ok: true }
  const r = resolve(deps.auto(work, repo), choice, await deps.accounts(false, repo))
  if (!r.ok) return { ok: false, res: c.json({ error: r.error, code: r.code }, r.status) }
  return r.auto ? { ok: true } : { ok: true, pick: { account: r.account, ...(r.model && { model: r.model }) } }
}

/** What a message's answer says of its pick: nothing for Auto; else whether this message started the run that took it. */
export const modelNote = (pick: Pick | undefined, used: boolean) =>
  pick
    ? {
        model: {
          used,
          account: pick.account,
          ...(pick.model && { model: pick.model }),
          ...(!used && {
            why: 'A run is already working or waiting: it reads your words and keeps the model it has.',
          }),
        },
      }
    : {}
