// The code graph: a repository's symbols and how they connect (who calls what, what a change reaches), so an agent asks
// instead of reading file after file. Built by graphify (tree-sitter, on this machine, no model, nothing sent anywhere)
// and owned here: Concierge builds it for the default branch's head, keeps it current, and is the one way in.
//   where     STATE_DIR/graphs/<owner>__<repo>/src   the files at that head (not a worktree: its own index, so nothing
//             of it can be committed) with graphify's output beside them; meta.json says the head it was built from
//   when      a head that moved (tick, after Concierge's fetches) or Rebuild; one build at a time per repository
//   who asks  agents through `concierge-code` (gate.ts: the read commands only), the app through `ask`
//   no graph  is never an error: the fact says there is none and the code is read as before
// Each machine builds its own from the same head; nothing is copied between machines.
import { git } from './atlas.ts'
import { config } from './config.ts'
import { sigOf, source } from './deps.ts'
import { defaultBranch } from './github.ts'
import { GRAPHS, graphTool as bin } from './gate.ts'
import { capture } from './proc.ts'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const slugOf = (repo: string) => repo.replace('/', '__')
const dirOf = (repo: string) => join(GRAPHS, slugOf(repo))
export const srcOf = (repo: string) => join(dirOf(repo), 'src')
const metaOf = (repo: string) => join(dirOf(repo), 'meta.json')

export type GraphMeta = {
  repo: string
  branch: string
  head: string
  at: string
  ms: number
  nodes: number
  edges: number
}
export type GraphView = {
  repo: string
  /** off: switched off for this repository. none: not built yet. tool: graphify is not on this machine */
  state: 'off' | 'tool' | 'none' | 'building' | 'ready' | 'failed'
  meta?: GraphMeta
  /** the default branch's head as last seen, when the graph is of an older one */
  behind?: string
  error?: string
}

/** On for every repository; `config.codeGraph.off` lists the ones switched off. */
export const graphOn = (repo: string) => !config.codeGraph?.off?.includes(repo)

export function metaFor(repo: string): GraphMeta | undefined {
  try {
    const m = JSON.parse(readFileSync(metaOf(repo), 'utf8')) as GraphMeta
    return m.head && existsSync(join(srcOf(repo), 'graphify-out', 'graph.json')) ? m : undefined
  } catch {
    return undefined
  }
}

let tool: { ok: boolean; at: number } | undefined
/** Is graphify here? Asked once, and again after five minutes when it was not (an image being updated). */
export async function hasTool(): Promise<boolean> {
  if (tool && (tool.ok || Date.now() - tool.at < 300_000)) return tool.ok
  const ok = await capture(bin(), ['--help'], { timeout: 30_000, env: quietEnv() }).then(
    () => true,
    () => false,
  )
  tool = { ok, at: Date.now() }
  return ok
}

// what the tool is started with: no key of any model or service, so its optional model pass can never start
export const quietEnv = (base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(base).filter(([k]) => !/(_API_KEY|_TOKEN|_SECRET)$/.test(k)))

const building = new Map<string, Promise<GraphMeta>>()
const failed = new Map<string, string>()
const seen = new Map<string, string>() // the default branch's head as last read

let branchOf = defaultBranch
/** (tests name the branch themselves: nothing asks GitHub) */
export const readBranchWith = (f: typeof defaultBranch) => void (branchOf = f)
async function headOf(repo: string, fetch: boolean) {
  const path = config.repos[repo]
  if (!path || !existsSync(path)) throw new Error('Not on this machine')
  const branch = await branchOf(repo)
  if (fetch) await git(path, 'fetch', '--quiet', 'origin', branch)
  const head = (await git(path, 'rev-parse', `origin/${branch}`)).trim()
  seen.set(repo, head)
  return { path, branch, head }
}

async function make(repo: string, fetch: boolean): Promise<GraphMeta> {
  const { path, branch, head } = await headOf(repo, fetch)
  const src = srcOf(repo)
  mkdirSync(src, { recursive: true })
  // the files at that head, into a folder of ours: the clone's objects, an index of our own, only what changed rewritten
  const gitDir = (await git(path, 'rev-parse', '--absolute-git-dir')).trim()
  await capture('git', ['read-tree', '--reset', '-u', head], {
    cwd: src,
    timeout: 300_000,
    env: { ...process.env, GIT_DIR: gitDir, GIT_WORK_TREE: src, GIT_INDEX_FILE: join(dirOf(repo), 'index') },
  })
  const t0 = Date.now()
  const out = await capture(bin(), ['update', '.'], {
    cwd: src,
    timeout: 20 * 60_000,
    maxBuffer: 64 * 1024 * 1024,
    env: quietEnv(),
  })
  const said = /Rebuilt: (\d+) nodes, (\d+) edges/.exec(`${out.stdout}\n${out.stderr}`)
  if (!existsSync(join(src, 'graphify-out', 'graph.json'))) throw new Error('graphify wrote no graph')
  const meta: GraphMeta = {
    repo,
    branch,
    head,
    at: new Date().toISOString(),
    ms: Date.now() - t0,
    nodes: Number(said?.[1] ?? 0),
    edges: Number(said?.[2] ?? 0),
  }
  writeFileSync(metaOf(repo), JSON.stringify(meta))
  return meta
}

/** Build (or bring up to date) a repository's graph; a build already running is the one returned. `fetch`: ask the
 *  remote for the default branch first (Rebuild), else what Concierge's own fetches left is read. */
export function build(repo: string, fetch = false, onDone?: () => void): Promise<GraphMeta> {
  const running = building.get(repo)
  if (running) return running
  failed.delete(repo)
  const p = make(repo, fetch)
    .catch((e: Error) => {
      failed.set(repo, String(e.message).split('\n')[0].slice(0, 300))
      throw e
    })
    .finally(() => {
      building.delete(repo)
      onDone?.()
    })
  building.set(repo, p)
  return p
}

export async function viewOf(repo: string): Promise<GraphView> {
  if (!graphOn(repo)) return { repo, state: 'off' }
  const meta = metaFor(repo)
  if (building.has(repo)) return { repo, state: 'building', meta }
  if (!(await hasTool())) return { repo, state: 'tool', meta }
  const head = seen.get(repo)
  const behind = meta && head && head !== meta.head ? head : undefined
  if (failed.has(repo)) return { repo, state: 'failed', meta, behind, error: failed.get(repo) }
  return meta ? { repo, state: 'ready', meta, behind } : { repo, state: 'none' }
}

/** Every repository on this machine whose default branch moved since its graph was built (or that has none) is built.
 *  Nothing is fetched here: Concierge's own fetches move the head, this reads it. A failed build waits for a new head
 *  or Rebuild. */
export async function tick(onChange?: () => void): Promise<string[]> {
  if (!(await hasTool())) return []
  const started: string[] = []
  for (const repo of Object.keys(config.repos)) {
    if (!graphOn(repo) || building.has(repo)) continue
    const was = seen.get(repo)
    const now = await headOf(repo, false).then(
      (h) => h.head,
      () => undefined,
    )
    if (!now || metaFor(repo)?.head === now || (failed.has(repo) && was === now)) continue
    started.push(repo)
    void build(repo, false, onChange).catch(() => {})
  }
  return started
}

export const ASKS = ['def', 'callers', 'affected', 'explain', 'path', 'query'] as const
export type Ask = (typeof ASKS)[number]
/** The app's way in: one of the read commands on a repository's graph. Undefined when there is no graph. */
export async function ask(repo: string, what: Ask, ...args: string[]): Promise<string | undefined> {
  if (!graphOn(repo) || !metaFor(repo) || !ASKS.includes(what)) return undefined
  const r = await capture(bin(), [what, ...args], { cwd: srcOf(repo), timeout: 60_000, env: quietEnv() }).catch(
    (e: { stdout?: string }) => ({ stdout: e.stdout ?? '' }),
  )
  return r.stdout
}

/** The one fact a run is told (the method is the skill's, read-code): the graphs there are, the head each is of, how to
 *  ask. One repository (a pull request's, a plan's) or several (a ticket run may touch any); none built: nothing. */
export function graphFact(repos: string | string[] | undefined): string {
  const ms = [repos ?? []]
    .flat()
    .map((r) => (graphOn(r) ? metaFor(r) : undefined))
    .filter((m) => !!m)
  if (!ms.length) return ''
  const of = ms.map((m) => `${m.repo} (${m.branch} at ${m.head.slice(0, 9)}, ${m.nodes} symbols)`).join(', ')
  return [
    `\n\nCode graph: there is one for ${of}. Ask it before reading file after file, from inside that repository's folder:`,
    '`concierge-code def NAME` (where it is defined), `concierge-code callers NAME` (every call site), `concierge-code affected NAME` (what a change to it reaches), `concierge-code explain NAME` (it and its neighbours), `concierge-code path A B` (how two things connect).',
    'It is of the default branch, not of a branch you work on: for what a branch changed, read its diff. A name it does not know is not proof that nothing uses it.',
  ].join('\n')
}

// what was written with the graph rests on the head it was of (deps.ts)
source('code-graph', (repo) => {
  const m = graphOn(repo) ? metaFor(repo) : undefined
  return m && { label: 'Code graph', value: `${repo} at ${m.head.slice(0, 9)}`, sig: sigOf(m.head) }
})
