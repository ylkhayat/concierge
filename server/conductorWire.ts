// The conductor's Deps (conductor.ts) bound to the functions the app already has, and the one Engine the server runs. Each
// line here is a call an existing path already makes: enqueueExec / enqueue (start), tell / sendReply (words), driveStack
// (the stack's one agent), restackChain, landStack under withGrant, cancelExec / cancel (stop, SIGTERM through the
// children registry). Nothing here starts a process of its own.
import { config, conductors, jobs, save, state, type ExecRun, type Pr } from './store.ts'
import { bus, cancel, cancelExec, children, enqueue, enqueueExec, note, ticketBusy, tell } from './runner.ts'
import { fleet } from './fleet.ts'
import { levelOf } from './level.ts'
import { overBudget } from './store.ts'
import { withGrant } from './publish.ts'
import { landStack, restackChain } from './actions.ts'
import { every } from './every.ts'
import { busyPr } from './app/drive.ts'
import { driveKey, driveOf } from './app/handoff.ts'
import { driveStack, sendReply, stackRunOf } from './app/stackMoves.ts'
import { continueExec } from './app/answers.ts'
import { treeChain } from './app/selfCheck.ts'
import { Engine, type Deps, type PrInfo, type RunInfo, type RunRef, type Tag } from './conductor.ts'

const exec = (ref: RunRef): ExecRun | undefined => (ref.startsWith('exec:') ? state.execs[ref.slice(5)] : undefined)
const prOfRef = (ref: RunRef): Pr | undefined => (ref.startsWith('pr:') ? state.prs[ref.slice(3)] : undefined)
const mine = (t: Tag, x: { conductor?: string; step?: string; attempt?: number }) =>
  x.conductor === t.conductor && x.step === t.step && x.attempt === t.attempt

const runInfo = (ref: RunRef): RunInfo => {
  const r = exec(ref)
  if (r)
    return {
      state: r.state === 'interrupted' ? 'queued' : r.state,
      costUsd: r.costUsd ?? 0,
      ...(r.machine && { machine: r.machine }),
    }
  const p = prOfRef(ref)
  if (p?.job)
    return {
      state: p.job.state === 'interrupted' ? 'queued' : p.job.state,
      costUsd: Math.max(0, (p.job.sessionCostUsd ?? 0) - (p.job.sessionCostBefore ?? 0)),
      ...(p.job.machine && { machine: p.job.machine }),
    }
  return { state: 'gone', costUsd: 0 }
}
const prInfo = (id: string): PrInfo | undefined => {
  const p = state.prs[id]
  if (!p || p.closed) return undefined
  const chain = treeChain(p).map((r) => `${r.repo}#${r.number}`)
  const sr = stackRunOf(p)
  return {
    id: p.id,
    mine: !!p.mine,
    repo: p.repo,
    busy: busyPr(p),
    driven: !!state.driven?.[p.id],
    ...(sr && { stackRun: `exec:${sr.id}` }),
    chain: chain.length ? chain : [p.id],
    ...(p.ci && {
      ci:
        p.ci.state === 'success'
          ? ('green' as const)
          : p.ci.state === 'failure'
            ? ('red' as const)
            : ('pending' as const),
    }),
    reviewed: !!p.job?.reviewDone && p.job.headSha === p.headSha,
  }
}
const say = (ref: RunRef, text: string) => {
  const key = ref.startsWith('exec:') ? ref : ref.slice(3)
  note(key, { at: new Date().toISOString(), kind: 'event', text })
}

export const realDeps: Deps = {
  jobs,
  table: conductors,
  get ledger() {
    return (state.effects ??= {})
  },
  saved: () => save(),
  mayWrite: () => fleet.mayWrite() && !fleet.elsewhere(),
  machine: () => fleet.machine ?? 'local',
  now: () => Date.now(),
  level: levelOf,
  defaults: () => ({
    capUsd: (config as { conductorCapUsd?: number }).conductorCapUsd ?? 2,
    maxRuns: (config as { conductorMaxRuns?: number }).conductorMaxRuns ?? 6,
  }),
  overBudget,
  run: runInfo,
  tagged: (t) => {
    const e = Object.values(state.execs).find((r) => mine(t, r))
    if (e) return `exec:${e.id}`
    const p = Object.values(state.prs).find((x) => x.job && mine(t, x.job))
    return p ? `pr:${p.id}` : undefined
  },
  ticketBusy,
  pr: prInfo,
  repoOf: (_ticket, targets) =>
    targets.repo ?? (Object.keys(config.repos).length === 1 ? Object.keys(config.repos)[0] : undefined),
  startExec: (ids, repo, tag, said) => {
    const r = enqueueExec(ids, repo, false, { said, ...tag })
    return r && `exec:${r.id}`
  },
  startPr: (id, kind, tag) => {
    const p = state.prs[id]
    if (!p) return undefined
    enqueue(p, kind)
    if (p.job?.state !== 'queued' && p.job?.state !== 'running') return undefined
    Object.assign(p.job, tag)
    save()
    return `pr:${id}`
  },
  place: (ref, machine) => {
    const r = exec(ref)
    if (r?.state === 'queued') {
      r.machine = machine
      save()
    }
  },
  tell: (ref, text) => {
    const r = exec(ref)
    if (r) return tell(`exec:${r.id}`, text, continueExec(r))
    const p = prOfRef(ref)
    if (!p) return 'idle'
    return sendReply(p, text) === 'idle' ? 'idle' : 'now'
  },
  driveStack: async (id, tag) => {
    const p = state.prs[id]
    if (!p) return undefined
    const there = stackRunOf(p)
    if (there) return `exec:${there.id}` // its agent is at work already (not ours): waited for, never told anything
    const r = await driveStack(p, '', `Started by the conductor: ${tag.step}`)
    if (r.status !== 200) return undefined
    const run = driveOf(driveKey(p))
    if (!run) return undefined
    Object.assign(run, tag)
    save()
    return `exec:${run.id}`
  },
  restack: (ids, repo) =>
    restackChain(
      config.repos[repo],
      ids.map((i) => state.prs[i]).filter((p): p is Pr => !!p),
      () => {},
      { trunk: false, push: false }, // local only: a push is a publish, and only a press may do that
    ),
  land: async (ids) => {
    const op = await landStack(ids.map((i) => state.prs[i]).filter((p): p is Pr => !!p))
    return { ok: op.state === 'done', why: op.error }
  },
  grant: (what, fn, repo) => withGrant(what, fn, { repo, by: 'click' }),
  stop: (ref) => {
    const r = exec(ref)
    if (r) {
      if (
        r.state === 'running' &&
        r.machine &&
        r.machine !== (fleet.machine ?? 'local') &&
        !children.has(`exec:${r.id}`)
      )
        return 'remote'
      cancelExec(r.id)
      return 'stopped'
    }
    const p = prOfRef(ref)
    if (!p?.job) return 'gone'
    cancel(p)
    return 'stopped'
  },
  note: say,
}

export const engine = new Engine(realDeps)

/** What server/index.ts calls at a start: the ticks, the steps, and a change waking them. */
export function startConductor() {
  engine.start()
  let soon: NodeJS.Timeout | undefined
  const wake = () => {
    soon ??= setTimeout(() => {
      soon = undefined
      engine.kick()
    }, 1000)
  }
  bus.on('change', wake)
  bus.on('exec', wake)
  every('conductor', () => engine.processDue(), 3_000, 0)
}
