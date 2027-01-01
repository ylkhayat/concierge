// GitHub's own stacks, as Concierge uses them. Three jobs, each through the tool GitHub made for it (the third is in worktree/restack.ts):
//   link   the REST Stacks API (create a stack, add PRs to it), through `gh api`: no local state;
//   land   merge-async on the PR you land: GitHub merges every open PR below it with it, in order, and retargets the
//          PR above (so there is no merge order and no base to change here). A merge in flight is kept by its uuid;
//   rebase `gh stack rebase` in a clone of Concierge's own: it cascades, skips what merged, and stops on a conflict with
//          the files named, for the agent. What it produced is pushed here, one branch at a time under its own lease.
// Never `gh stack push` or `gh stack sync`: they force-push every branch of the stack from wherever they run, over
// someone else's push to a middle branch and over a sibling worktree's unpushed commits (a test reads the source for it).
import { execFile } from 'node:child_process'
import { assertCommand } from './publish.ts'

/** The REST version the Stacks API and merge-async are served under. */
export const API_VERSION = '2026-03-10'

export type Result = { code: number; out: string; err: string }
/** A command, never rejecting: its exit code and both streams. gh stack is told not to look for updates (it would print). */
export function exec(cmd: string, args: string[], cwd?: string, env: NodeJS.ProcessEnv = {}): Promise<Result> {
  try {
    assertCommand(cmd, args)
  } catch (e) {
    return Promise.resolve({ code: 1, out: '', err: (e as Error).message })
  }
  return new Promise((done) => {
    execFile(
      cmd,
      args,
      {
        cwd,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, GH_STACK_NO_UPDATE_NOTIFIER: '1', GIT_TERMINAL_PROMPT: '0', ...env },
      },
      (e, out, err) => {
        const code = e ? (typeof e.code === 'number' ? e.code : 1) : 0
        done({ code, out: String(out), err: String(err) })
      },
    )
  })
}
// --- REST ----------------------------------------------------------------------------------------------------------

type Field = string | number | (string | number)[]
/** One REST call through `gh api` (its own sign-in, no state here): GitHub's status and body, whatever the status. */
export async function api<T = Record<string, unknown>>(
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  fields: Record<string, Field> = {},
): Promise<{ status: number; body: T & { message?: string } }> {
  const args = ['api', '--include', '-X', method, '-H', `X-GitHub-Api-Version: ${API_VERSION}`, path]
  for (const [k, v] of Object.entries(fields))
    for (const x of Array.isArray(v) ? v : [v])
      args.push(typeof x === 'number' ? '-F' : '-f', `${k}${Array.isArray(v) ? '[]' : ''}=${x}`)
  const r = await exec('gh', args)
  const status = /^HTTP\/[\d.]+ (\d{3})/.exec(r.out)?.[1]
  if (!status)
    throw new Error(`gh api ${method} ${path} failed: ${(r.err || r.out).trim().split('\n').slice(-2).join(' ')}`)
  const text = r.out.slice(r.out.search(/\r?\n\r?\n/)).trim()
  let body = {} as T & { message?: string }
  try {
    if (text) body = JSON.parse(text)
  } catch {
    /* not JSON */
  }
  return { status: Number(status), body }
}
const ok = <T>(r: { status: number; body: T & { message?: string } }, what: string) => {
  if (r.status >= 300) throw new Error(`GitHub: ${what}: ${r.body.message ?? r.status}`)
  return r.body
}

export type StackOf = { number: number; position: number; size: number }
/** The stack GitHub lists a PR in (its own `stack` object), or null. */
export async function stackOf(repo: string, number: number): Promise<StackOf | null> {
  const p = ok(await api<{ stack?: StackOf }>('GET', `repos/${repo}/pulls/${number}`), `#${number}`)
  return p.stack ? { number: p.stack.number, position: p.stack.position, size: p.stack.size } : null
}

/** The PR numbers of one stack, bottom to top. Undefined when GitHub's answer has no list we can read. */
export async function membersOf(repo: string, stack: number): Promise<number[] | undefined> {
  const r = await api<{ pull_requests?: (number | { number: number })[] }>('GET', `repos/${repo}/stacks/${stack}`)
  if (r.status >= 300 || !Array.isArray(r.body.pull_requests)) return undefined
  return r.body.pull_requests.map((x) => (typeof x === 'number' ? x : x.number))
}

/**
 * Put these PRs (bottom to top, the way they are built on each other) into one stack on GitHub: a new stack when none of
 * them is in one, the missing PRs added on top of the stack that holds the lower ones when that stack ends where they begin.
 * Anything else (two stacks, a stack with a hole) is left for a person to sort out: it throws with what it found.
 */
export async function linkStack(repo: string, chain: number[]): Promise<string> {
  if (chain.length < 2) throw new Error('a stack needs at least two PRs')
  const infos = await Promise.all(chain.map((n) => stackOf(repo, n)))
  const numbers = new Set(infos.flatMap((s) => (s ? [s.number] : [])))
  if (!numbers.size) {
    ok(await api('POST', `repos/${repo}/stacks`, { pull_requests: chain }), 'creating the stack')
    return `linked ${chain.map((n) => `#${n}`).join(', ')} into one stack`
  }
  if (numbers.size > 1)
    throw new Error(`these PRs are in ${numbers.size} different stacks on GitHub: unstack all but one first`)
  const have = infos.filter(Boolean).length
  const prefix = infos.slice(0, have).every((s, i) => s && s.position === i + 1 && s.size === have)
  if (have === chain.length && prefix) return 'already one stack on GitHub'
  if (!prefix) throw new Error(`the stack on GitHub doesn't end where #${chain[have]} begins: sort it out on GitHub`)
  const [n] = numbers
  ok(await api('POST', `repos/${repo}/stacks/${n}/add`, { pull_requests: chain.slice(have) }), 'adding to the stack')
  return `added ${chain
    .slice(have)
    .map((x) => `#${x}`)
    .join(', ')} to stack ${n}`
}

// --- land ----------------------------------------------------------------------------------------------------------

export type MergeMethod = 'merge' | 'squash' | 'rebase'
export type MergeKeep = { get: () => string | undefined; set: (uuid: string) => void; clear: () => void }
/**
 * Land a PR with GitHub's merge-async: every open PR below it lands with it, atomically, and the PR above is retargeted
 * to the trunk. The uuid of a merge in flight is kept (`keep`, in Concierge's state), so a restart picks the same merge
 * up again instead of asking GitHub for another. Resolves with what happened; throws with GitHub's words when it failed.
 */
export async function landMerge(
  repo: string,
  number: number,
  method: MergeMethod,
  keep: MergeKeep,
  o: { say?: (s: string) => void; every?: number; until?: number } = {},
): Promise<string> {
  const say = o.say ?? (() => {}),
    every = o.every ?? 3000,
    until = Date.now() + (o.until ?? 30 * 60_000)
  let uuid = keep.get()
  if (uuid) say(`#${number}: a merge is already in flight on GitHub, waiting for it`)
  else {
    const r = await api<{ details?: { uuid?: string; message?: string } }>(
      'PUT',
      `repos/${repo}/pulls/${number}/merge-async`,
      {
        merge_method: method,
      },
    )
    if (r.status === 200) return `#${number} is already merged or in the merge queue`
    if (r.status === 400)
      throw new Error(`#${number} can't be merged: ${r.body.details?.message ?? r.body.message ?? 'closed or a draft'}`)
    if (r.status === 409) throw new Error(`#${number}: a merge is already pending on GitHub; wait for it`)
    if (r.status !== 202 || !r.body.details?.uuid)
      throw new Error(`GitHub: merging #${number}: ${r.body.details?.message ?? r.body.message ?? r.status}`)
    uuid = r.body.details.uuid
    keep.set(uuid)
    say(`#${number}: merge started on GitHub (everything open below it lands with it)`)
  }
  let errors = 0
  while (Date.now() < until) {
    let r: Awaited<
      ReturnType<
        typeof api<{ status?: string; sha?: string; message?: string; details?: { sha?: string; message?: string } }>
      >
    >
    try {
      r = await api('GET', `repos/${repo}/pulls/${number}/merge-async/${uuid}`)
      errors = 0
    } catch (e) {
      if (++errors >= 5) throw e
      await new Promise((d) => setTimeout(d, every))
      continue
    }
    if (r.status === 404) {
      keep.clear()
      throw new Error(`GitHub no longer knows this merge of #${number} (kept 24 hours): look at the PR`)
    }
    const s = r.body.status
    if (s === 'merged') {
      keep.clear()
      return `#${number} merged${(r.body.sha ?? r.body.details?.sha) ? ` (${String(r.body.sha ?? r.body.details?.sha).slice(0, 9)})` : ''}, with everything below it`
    }
    if (s === 'enqueued') {
      keep.clear()
      return `#${number} is in the merge queue`
    }
    if (s === 'failed') {
      keep.clear()
      throw new Error(
        `GitHub could not merge #${number}: ${r.body.message ?? r.body.details?.message ?? 'no reason given'}`,
      )
    }
    await new Promise((d) => setTimeout(d, every))
  }
  throw new Error(
    `#${number}: the merge is still pending on GitHub after ${Math.round((o.until ?? 30 * 60_000) / 60_000)} minutes; it keeps going there`,
  )
}
