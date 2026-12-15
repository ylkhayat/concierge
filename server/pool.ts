// The agents' worktree pool as it is now (gate.ts POOL_SCRIPT keeps it): which worktree each one is, what it holds and
// whether a run has it, on this machine and every other one, so the Circuit can show where each PR is being worked.
import { execFile } from 'node:child_process'
import { readdir, readFile, readlink, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { WT_DIR } from './config.ts'
import { fleet } from './fleet.ts'
import { BOOT } from './gate.ts'
import { ask } from './machines.ts'
import { config } from './store.ts'

export type Slot = {
  machine: string
  repo: string
  slot: number
  path: string
  busy: boolean
  who?: string
  ref?: string
  sha?: string
  head?: string
  since?: string
  for?: string[]
  adhoc?: boolean
} // adhoc: a worktree the agent made itself (a review skill's), outside the pool; for: the branches it's taken for (a Publish: the stack's)
const run = promisify(execFile)

// the runs with a process on this machine: every CONCIERGE_RUN in /proc (Linux, where agents run). Elsewhere none is
// known, so a lease counts as held (what the script does too, for 12 hours)
async function liveRuns(): Promise<Set<string> | undefined> {
  const pids = await readdir('/proc').catch(() => undefined)
  if (!pids) return undefined
  const out = new Set<string>()
  await Promise.all(
    pids
      .filter((p) => /^\d+$/.test(p))
      .map((p) =>
        readFile(`/proc/${p}/environ`, 'latin1').then(
          (e) => {
            const m = /(?:^|\0)CONCIERGE_RUN=([^\0]+)/.exec(e)
            if (m) out.add(m[1])
          },
          () => {},
        ),
      ),
  )
  return out
}

/** This machine's pool, per repository. */
export async function poolHere(): Promise<Slot[]> {
  const live = await liveRuns(),
    out: Slot[] = []
  for (const [repo, clone] of Object.entries(config.repos)) {
    const dir = join(WT_DIR, 'pool', basename(clone))
    for (const n of (await readdir(dir).catch(() => [] as string[])).filter((x) => /^\d+$/.test(x))) {
      const lease = join(dir, '.leases', n),
        path = join(dir, n)
      const [line, st] = await Promise.all([
        readFile(lease, 'utf8').catch(() => ''),
        stat(lease).catch(() => undefined),
      ])
      const [who, ref, sha, forList] = line.trim().split(' ')
      const busy =
        !!who &&
        who !== 'free' &&
        (!live ||
          live.has(who) ||
          who === `srv-${BOOT}` ||
          (who.startsWith('pid-') &&
            (() => {
              try {
                process.kill(Number(who.slice(4)), 0)
                return true
              } catch {
                return false
              }
            })()))
      const head = await run('git', ['-C', path, 'rev-parse', 'HEAD'], { timeout: 5000 }).then(
        (r) => r.stdout.trim(),
        () => undefined,
      )
      out.push({
        machine: fleet.machine ?? 'this machine',
        repo,
        slot: Number(n),
        path,
        busy,
        ...(busy && who && { who }),
        ...(ref && { ref }),
        ...(sha && { sha }),
        ...(forList && { for: forList.split(',') }),
        ...(head && { head }),
        ...(st && { since: st.mtime.toISOString() }),
      })
    }
  }
  // and the worktrees agents made themselves (a review skill's own, a /tmp one): where a review runs. In use while a
  // process works inside it (its cwd, from /proc; elsewhere none is known)
  const cwds = await readdir('/proc').then(
    (ps) => Promise.all(ps.filter((x) => /^\d+$/.test(x)).map((x) => readlink(`/proc/${x}/cwd`).catch(() => ''))),
    () => [] as string[],
  )
  for (const [repo, clone] of Object.entries(config.repos)) {
    const list = await run('git', ['-C', clone, 'worktree', 'list', '--porcelain'], { timeout: 5000 }).then(
      (r) => r.stdout,
      () => '',
    )
    for (const block of list.split('\n\n').slice(1)) {
      // the first is the clone itself
      const path = /^worktree (.+)$/m.exec(block)?.[1],
        head = /^HEAD (\w+)$/m.exec(block)?.[1]
      // the pool's are above; Concierge's own copies (the codebase map, an open PR's Explain copy) are no agent's worktree
      if (!path || path.startsWith(WT_DIR + '/')) continue
      out.push({
        machine: fleet.machine ?? 'this machine',
        repo,
        slot: 0,
        path,
        busy: cwds.some((c) => c === path || c.startsWith(`${path}/`)),
        adhoc: true,
        ...(head && { head }),
      })
    }
  }
  return out.sort((a, b) => a.repo.localeCompare(b.repo) || a.slot - b.slot)
}

// every machine's, kept 10s: the Circuit asks every few seconds, from every open page
let cached: { at: number; slots: Promise<Slot[]> } | undefined
export function poolAll(): Promise<Slot[]> {
  if (cached && Date.now() - cached.at < 10_000) return cached.slots
  const slots = Promise.all([poolHere(), ask<Slot[]>('pool', {}).catch(() => [])]).then(([here, there]) => [
    ...here,
    ...there.flatMap(([, s]) => s ?? []),
  ])
  cached = { at: Date.now(), slots }
  return slots
}
