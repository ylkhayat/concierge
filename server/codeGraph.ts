// The code graph: a repository's symbols and how they connect (who calls what, what a change reaches), so an agent asks
// instead of reading file after file. Built by graphify (tree-sitter, on this machine, no model, nothing sent anywhere)
// and owned here: Concierge builds it for the default branch's head, keeps it current, and is the one way in.
//   where     STATE_DIR/graphs/<owner>__<repo>/src   the files at that head (not a worktree: its own index, so nothing
//             of it can be committed) with graphify's output beside them; meta.json says the head it was built from
//   when      a head that moved (tick, after Concierge's fetches) or Rebuild; one build at a time per graph
//   branches  the default branch's always; another branch's (a pull request's base, a stack's lower branch) once a run
//             needs it: beside the first (<owner>__<repo>@<branch>), started from its files so only the difference is
//             read, kept at that branch's head, and removed when the branch is gone or too many are kept
//   who asks  agents through `concierge-code` (gate.ts: the read commands only), the app through `ask`
//   no graph  is never an error: the fact says there is none and the code is read as before
// Each machine builds its own from the same head; nothing is copied between machines.
import { git } from './atlas.ts'
import { config } from './config.ts'
import { sigOf, source } from './deps.ts'
import { defaultBranch } from './github.ts'
import { GRAPHS, graphTool as bin } from './gate.ts'
import { capture } from './proc.ts'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { join } from 'node:path'

export const slugOf = (repo: string) => repo.replace('/', '__')
/** A branch's name as it goes in a folder's (the agents' command spells it the same way, gate.ts). */
export const branchSlug = (branch: string) => branch.replace(/[^A-Za-z0-9._-]/g, '_')
// `branch` undefined: the default branch's graph, the one every repository has
const dirOf = (repo: string, branch?: string) => join(GRAPHS, slugOf(repo) + (branch ? `@${branchSlug(branch)}` : ''))
export const srcOf = (repo: string, branch?: string) => join(dirOf(repo, branch), 'src')
const metaOf = (repo: string, branch?: string) => join(dirOf(repo, branch), 'meta.json')
/** How many graphs of other branches a repository keeps (the oldest goes first). */
export const BRANCH_GRAPHS = 6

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
  /** the other branches that have a graph of their own here */
  branches?: GraphMeta[]
}

/** On for every repository; `config.codeGraph.off` lists the ones switched off. */
export const graphOn = (repo: string) => !config.codeGraph?.off?.includes(repo)

function metaAt(repo: string, branch?: string): GraphMeta | undefined {
  try {
    const m = JSON.parse(readFileSync(metaOf(repo, branch), 'utf8')) as GraphMeta
    return m.head && existsSync(join(srcOf(repo, branch), 'graphify-out', 'graph.json')) ? m : undefined
  } catch {
    return undefined
  }
}
/** The graph of a branch of a repository; no branch, or the default one's name: the default branch's. */
export function metaFor(repo: string, branch?: string): GraphMeta | undefined {
  const main = metaAt(repo)
  return !branch || main?.branch === branch ? main : metaAt(repo, branch)
}
/** The graphs of a repository's other branches, the newest first. */
export function branchGraphs(repo: string): GraphMeta[] {
  const pre = `${slugOf(repo)}@`
  let names: string[] = []
  try {
    names = readdirSync(GRAPHS).filter((n) => n.startsWith(pre))
  } catch {}
  return names
    .map((n) => {
      try {
        const m = JSON.parse(readFileSync(join(GRAPHS, n, 'meta.json'), 'utf8')) as GraphMeta
        return branchSlug(m.branch) === n.slice(pre.length) ? metaAt(repo, m.branch) : undefined
      } catch {
        return undefined
      }
    })
    .filter((m) => !!m)
    .sort((a, b) => b.at.localeCompare(a.at))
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

const building = new Map<string, Promise<GraphMeta>>() // by repository, or repository@branch
const failed = new Map<string, string>()
const seen = new Map<string, string>() // each graph's branch head as last read
const keyOf = (repo: string, branch?: string) => (branch ? `${repo}@${branch}` : repo)

let branchOf = defaultBranch
/** (tests name the branch themselves: nothing asks GitHub) */
export const readBranchWith = (f: typeof defaultBranch) => void (branchOf = f)

/** Where a graph of `branch` goes and the head it would be of. A branch that is the default one is the default graph. */
async function headOf(repo: string, fetch: boolean, of?: string) {
  const path = config.repos[repo]
  if (!path || !existsSync(path)) throw new Error('Not on this machine')
  const main = await branchOf(repo)
  const branch = of && of !== main ? of : undefined
  if (fetch) await git(path, 'fetch', '--quiet', 'origin', branch ?? main)
  const head = (await git(path, 'rev-parse', '--verify', '--quiet', `origin/${branch ?? main}^{commit}`)).trim()
  if (!head) throw new Error(`No branch ${branch ?? main} here`)
  seen.set(keyOf(repo, branch), head)
  return { path, branch, name: branch ?? main, head }
}

async function make(repo: string, fetch: boolean, of?: string): Promise<GraphMeta> {
  const { path, branch, name, head } = await headOf(repo, fetch, of)
  const dir = dirOf(repo, branch)
  const src = srcOf(repo, branch)
  // another branch's graph starts from the default one's files and cache: only what differs is read again
  if (branch && !existsSync(dir) && metaAt(repo)) await cp(dirOf(repo), dir, { recursive: true }).catch(() => {})
  mkdirSync(src, { recursive: true })
  // the files at that head, into a folder of ours: the clone's objects, an index of our own, only what changed rewritten
  const gitDir = (await git(path, 'rev-parse', '--absolute-git-dir')).trim()
  await capture('git', ['read-tree', '--reset', '-u', head], {
    cwd: src,
    timeout: 300_000,
    env: { ...process.env, GIT_DIR: gitDir, GIT_WORK_TREE: src, GIT_INDEX_FILE: join(dir, 'index') },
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
    branch: name,
    head,
    at: new Date().toISOString(),
    ms: Date.now() - t0,
    nodes: Number(said?.[1] ?? 0),
    edges: Number(said?.[2] ?? 0),
  }
  writeFileSync(metaOf(repo, branch), JSON.stringify(meta))
  if (!branch) warm(repo) // (read into memory now: the first question about it does not wait for that)
  return meta
}

/** Build (or bring up to date) a graph: the default branch's, or `of` another branch. A build already running is the
 *  one returned. `fetch`: ask the remote for the branch first (Rebuild), else what Concierge's own fetches left is read. */
export function build(repo: string, fetch = false, onDone?: () => void, of?: string): Promise<GraphMeta> {
  const key = keyOf(repo, of)
  const running = building.get(key)
  if (running) return running
  failed.delete(key)
  const p = make(repo, fetch, of)
    .catch((e: Error) => {
      failed.set(key, String(e.message).split('\n')[0].slice(0, 300))
      throw e
    })
    .finally(() => {
      building.delete(key)
      onDone?.()
    })
  building.set(key, p)
  return p
}

/** A run needs the graph of this branch (a pull request's base): built in the background if there is none or it is of
 *  an older head. Nothing waits on it: until it is there, the default branch's graph answers. */
export function want(repo: string, branch: string | undefined, onDone?: () => void) {
  if (!branch || !graphOn(repo) || !config.repos[repo] || metaAt(repo)?.branch === branch) return
  void hasTool()
    .then(async (ok) => {
      if (!ok) return
      const { branch: other, head } = await headOf(repo, false, branch)
      if (other && metaAt(repo, other)?.head !== head) await build(repo, false, onDone, other)
    })
    .catch(() => {})
}

export async function viewOf(repo: string): Promise<GraphView> {
  if (!graphOn(repo)) return { repo, state: 'off' }
  const meta = metaFor(repo)
  if (building.has(repo)) return { repo, state: 'building', meta }
  if (!(await hasTool())) return { repo, state: 'tool', meta }
  const head = seen.get(repo)
  const behind = meta && head && head !== meta.head ? head : undefined
  if (failed.has(repo)) return { repo, state: 'failed', meta, behind, error: failed.get(repo) }
  const branches = branchGraphs(repo)
  return meta ? { repo, state: 'ready', meta, behind, ...(branches.length && { branches }) } : { repo, state: 'none' }
}

/** Every repository on this machine whose default branch moved since its graph was built (or that has none) is built,
 *  and so is each other branch that has a graph or that an agent asked for (wants.log, written by concierge-code).
 *  A branch that is gone loses its graph, and so do the oldest past BRANCH_GRAPHS. Nothing is fetched here: Concierge's
 *  own fetches move the heads, this reads them. A failed build waits for a new head or Rebuild. */
export async function tick(onChange?: () => void): Promise<string[]> {
  if (!(await hasTool())) return []
  const started: string[] = []
  const asked = wants()
  for (const repo of Object.keys(config.repos)) {
    if (!graphOn(repo)) continue
    const kept = branchGraphs(repo)
    kept.slice(BRANCH_GRAPHS).forEach((m) => rmSync(dirOf(repo, m.branch), { recursive: true, force: true }))
    const others = [...new Set([...kept.slice(0, BRANCH_GRAPHS).map((m) => m.branch), ...(asked.get(repo) ?? [])])]
    for (const of of [undefined, ...others]) {
      const key = keyOf(repo, of)
      if (building.has(key)) continue
      const was = seen.get(key)
      const now = await headOf(repo, false, of).then(
        (h) => (h.branch === of ? h.head : undefined), // (asked for by the default branch's name: that graph is the first)
        () => null,
      )
      if (now === null && of && metaAt(repo, of)) rmSync(dirOf(repo, of), { recursive: true, force: true }) // gone
      if (!now || metaAt(repo, of)?.head === now || (failed.has(key) && was === now)) continue
      started.push(key)
      void build(repo, false, onChange, of).catch(() => {})
    }
  }
  return started
}

/** The branches agents asked a graph of and got the default one's instead (gate.ts writes the line): read, then emptied. */
function wants(): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const file = join(GRAPHS, 'wants.log')
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const [repo, branch] = line.split(' ')
      if (repo && branch && config.repos[repo]) out.set(repo, [...new Set([...(out.get(repo) ?? []), branch])])
    }
    rmSync(file, { force: true })
  } catch {}
  return out
}

export const ASKS = ['def', 'callers', 'affected', 'explain', 'path', 'query'] as const
export type Ask = (typeof ASKS)[number]
/** The app's way in: one of the read commands on a repository's graph. Undefined when there is no graph. */
export async function ask(repo: string, what: Ask, ...args: string[]): Promise<string | undefined> {
  if (!graphOn(repo) || !metaAt(repo) || !ASKS.includes(what)) return undefined
  const r = await capture(bin(), [what, ...args], { cwd: srcOf(repo), timeout: 60_000, env: quietEnv() }).catch(
    (e: { stdout?: string }) => ({ stdout: e.stdout ?? '' }),
  )
  return r.stdout
}

export type GraphShape = {
  branch: string
  head: string
  /** the folders with the most symbols, each with the names most linked to */
  areas: { path: string; files: number; symbols: number; hubs: string[] }[]
  /** how much one folder uses another: calls, imports and references that cross from one to the other */
  links: { from: string; to: string; count: number }[]
  /** folders left out of `areas` (the smaller ones) */
  more: number
}
const AREAS = 24
const AREA_LINKS = 40
const USES = new Set(['calls', 'imports', 'imports_from', 'references', 'method', 'indirect_call', 'dynamic_import'])
/** The folder a file counts under: its first two folders (`server/app`), or the one it has. */
export const areaOf = (file: string) => file.split('/').slice(0, -1).slice(0, 2).join('/') || '.'
type RawGraph = {
  nodes: { id: string; label?: string; file_type?: string; source_file?: string; source_location?: string }[]
  links: { source: string; target: string; relation?: string }[]
}
/** A graph as a picture can show it: its biggest folders and what crosses between them. Pure, for the test. */
export function shapeFrom(g: RawGraph): Pick<GraphShape, 'areas' | 'links' | 'more'> {
  const area = new Map<string, string>()
  const stat = new Map<string, { files: Set<string>; symbols: number }>()
  for (const n of g.nodes) {
    if (n.file_type !== 'code' || !n.source_file) continue
    const a = areaOf(n.source_file)
    area.set(n.id, a)
    const st = stat.get(a) ?? { files: new Set<string>(), symbols: 0 }
    st.files.add(n.source_file)
    st.symbols++
    stat.set(a, st)
  }
  const degree = new Map<string, number>()
  const cross = new Map<string, number>()
  for (const e of g.links) {
    if (!USES.has(e.relation ?? '')) continue
    const [a, b] = [area.get(e.source), area.get(e.target)]
    if (!a || !b) continue
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1)
    if (a !== b) cross.set(`${a}\n${b}`, (cross.get(`${a}\n${b}`) ?? 0) + 1)
  }
  const all = [...stat].sort((x, y) => y[1].symbols - x[1].symbols)
  const kept = new Set(all.slice(0, AREAS).map(([a]) => a))
  const hubs = new Map<string, { label: string; n: number }[]>()
  for (const n of g.nodes) {
    const a = area.get(n.id)
    const d = degree.get(n.id)
    // (a file's own node is named like the file: the hubs are the names inside)
    if (!a || !d || !kept.has(a) || !n.label || n.label === n.source_file || n.source_file?.endsWith(`/${n.label}`))
      continue
    hubs.set(a, [...(hubs.get(a) ?? []), { label: n.label, n: d }])
  }
  return {
    areas: all.slice(0, AREAS).map(([path, st]) => ({
      path,
      files: st.files.size,
      symbols: st.symbols,
      hubs: (hubs.get(path) ?? [])
        .sort((x, y) => y.n - x.n)
        .slice(0, 3)
        .map((h) => h.label),
    })),
    links: [...cross]
      .map(([k, count]) => ({ from: k.split('\n')[0], to: k.split('\n')[1], count }))
      .filter((l) => kept.has(l.from) && kept.has(l.to))
      .sort((x, y) => y.count - x.count)
      .slice(0, AREA_LINKS),
    more: Math.max(0, all.length - AREAS),
  }
}
export type Site = { file: string; line: number; code?: string }
/** A name as it is asked for: `save()` and `.info()` are `save` and `info`. */
const bare = (label: string) => label.replace(/^\./, '').replace(/\(\)$/, '')
/** Where each name of a graph is defined: by its name, the files and lines. Pure, for the test. */
export function defsFrom(g: RawGraph): Map<string, Site[]> {
  const out = new Map<string, Site[]>()
  for (const n of g.nodes) {
    const line = Number(/^L(\d+)/.exec(n.source_location ?? '')?.[1])
    // (a file's own node has no line of its own that is a definition: it is named like the file)
    if (n.file_type !== 'code' || !n.source_file || !n.label || !line || n.label === n.source_file) continue
    if (n.source_file.endsWith(`/${n.label}`)) continue
    const name = bare(n.label)
    const at = out.get(name) ?? []
    if (!at.some((d) => d.file === n.source_file && d.line === line)) at.push({ file: n.source_file, line })
    out.set(name, at)
  }
  return out
}
// a graph read once per head and kept: its picture and where every name is defined. The tool itself reads the whole file
// again on every ask (seconds on a big repository); what the app answers from is this
type Loaded = { head: string; shape: GraphShape; defs: Map<string, Site[]> }
const loadedGraphs = new Map<string, Loaded>()
function loaded(repo: string, branch?: string): Loaded | undefined {
  const m = graphOn(repo) ? metaFor(repo, branch) : undefined
  if (!m) return undefined
  const key = keyOf(repo, m.branch)
  const had = loadedGraphs.get(key)
  if (had?.head === m.head) return had
  try {
    const of = metaAt(repo)?.branch === m.branch ? undefined : m.branch
    const raw = JSON.parse(readFileSync(join(srcOf(repo, of), 'graphify-out', 'graph.json'), 'utf8')) as RawGraph
    const got = { head: m.head, shape: { branch: m.branch, head: m.head, ...shapeFrom(raw) }, defs: defsFrom(raw) }
    loadedGraphs.set(key, got)
    return got
  } catch {
    return undefined
  }
}
/** The picture of a repository's graph (the Codebase page draws it): read from the graph's own file, once per head. */
export const shapeOf = (repo: string, branch?: string): GraphShape | undefined => loaded(repo, branch)?.shape
/** Read a repository's graph into memory now, off the request that will need it (after a build, when its page opens). */
export const warm = (repo: string) => void setImmediate(() => loaded(repo))

/** The names of code a question asks about: what is between backticks first, then words shaped like a name
 *  (`planStack`, `PageHead`, `fix_ref`, `save()`), at most three. Pure. */
export function namesIn(text: string): string[] {
  const ticked = [...text.matchAll(/`([^`\s]{2,80})`/g)].map((m) => m[1])
  const shaped = text.match(/\b(?:[a-z]+[A-Z]\w*|[A-Z][a-z0-9]+[A-Z]\w*|[A-Za-z]+_\w+|\w+(?=\(\)))\b/g) ?? []
  const clean = [...ticked, ...shaped].map((n) => n.replace(/\(\)$/, '')).filter((n) => /^[\w.$/:-]+$/.test(n))
  return [...new Set(clean)].slice(0, 3)
}
const SITE = /^\s*([^\s:]+\.[\w.]+|[^\s:]+\/[^\s:]+):(\d+)\s{2,}(.*)$/
/** The `file:line  code` lines of one of the graph's answers, each site once. Pure. */
export function sitesIn(out: string): { file: string; line: number; code: string }[] {
  const seen = new Set<string>()
  return out
    .split('\n')
    .map((l) => SITE.exec(l))
    .filter((m) => !!m && !seen.has(`${m[1]}:${m[2]}`) && !!seen.add(`${m[1]}:${m[2]}`))
    .map((m) => ({ file: m![1], line: Number(m![2]), code: m![3].trim() }))
}
const folderOf = (file: string) => (file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '')
const baseOf = (file: string) => file.slice(file.lastIndexOf('/') + 1)
const isTest = (file: string) => /\.(test|spec)\.|(^|\/)(__tests__|tests?|e2e)\//.test(file)
const DECLARES = /\b(function|class|const|let|var|def|interface|type|enum|fn|func|struct|trait)\b/
export type Quick = { answer: string; steps: { at: string; say: string }[] }
/** The answer the graph alone gives, at once and with no model: where the name a question asks about is defined, how
 *  many places call it and where most of them are, as a sentence and the folders to walk. Pure. */
export function quickOf(name: string, found: Site[], sites: Site[]): Quick | undefined {
  const defs = found.slice(0, 3)
  if (!defs.length) return undefined
  const at = new Set(defs.map((d) => `${d.file}:${d.line}`))
  const calls = sites.filter((s) => !at.has(`${s.file}:${s.line}`))
  const files = new Set(calls.map((c) => c.file))
  const by = new Map<string, string[]>()
  for (const c of calls) by.set(folderOf(c.file), [...new Set([...(by.get(folderOf(c.file)) ?? []), baseOf(c.file)])])
  const count = (f: string) => calls.filter((c) => folderOf(c.file) === f).length
  const top = [...by.keys()].sort((a, b) => count(b) - count(a)).slice(0, 3)
  const tests = calls.filter((c) => isTest(c.file)).length
  const where = defs.map((d) => `${d.file}:${d.line}`).join(' and ')
  const answer = [
    `\`${name}\` is defined in ${where}${found.length > defs.length ? ` and ${found.length - defs.length} more` : ''}.`,
    calls.length
      ? `${calls.length}${calls.length >= MAX_SITES ? '+' : ''} call site${calls.length === 1 ? '' : 's'} in ${files.size} file${files.size === 1 ? '' : 's'} reach it` +
        `, most in ${top.map((f) => `${f || 'the top level'} (${count(f)})`).join(', ')}.` +
        (tests ? ` ${tests} of them ${tests === 1 ? 'is a test' : 'are tests'}.` : ' None of them is a test.') +
        ' A change to it reaches those files.'
      : 'No call site was found for it: search for its name as text before you call it unused.',
  ].join(' ')
  return {
    answer,
    steps: [
      ...defs.map((d) => ({
        at: folderOf(d.file),
        say: `\`${name}\` is defined here: ${baseOf(d.file)}, line ${d.line}.`,
      })),
      ...top.map((f) => ({
        at: f,
        say: `${count(f)} call site${count(f) === 1 ? '' : 's'} here: ${(by.get(f) ?? []).slice(0, 3).join(', ')}${(by.get(f)?.length ?? 0) > 3 ? '…' : ''}.`,
      })),
    ].filter((s) => s.at),
  }
}
/** The same answer from the tool's own two answers (its `def` and `callers`), where no text search is at hand. Pure. */
export function quickFrom(name: string, defOut: string, callerOuts: string[]): Quick | undefined {
  const all = sitesIn(defOut)
  const defs = all.some((s) => DECLARES.test(s.code)) ? all.filter((s) => DECLARES.test(s.code)) : all
  return quickOf(name, defs, sitesIn(callerOuts.join('\n')))
}
const MAX_SITES = 400
/** The lines of a search's `file:line:text` answer where the name is called or used as a tag, not where it is declared.
 *  Pure. */
export function callsIn(name: string, out: string): Site[] {
  const declared = new RegExp(
    `\\b(function|class|def|interface|type|enum|fn|func|struct|trait)\\s+${escapeRe(name)}\\b`,
  )
  return out
    .split('\n')
    .map((l) => /^([^:]+):(\d+):(.*)$/.exec(l))
    .filter((m) => !!m && !declared.test(m[3]))
    .slice(0, MAX_SITES)
    .map((m) => ({ file: m![1].replace(/^\.\//, ''), line: Number(m![2]) }))
}
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Every place a name is called, by one text search over the graph's own copy of the files (ripgrep: a fraction of a
 *  second on a big repository). Undefined when there is no ripgrep here: the tool's `callers` is asked instead. */
async function callSites(repo: string, name: string): Promise<Site[] | undefined> {
  const n = escapeRe(name)
  try {
    const r = await capture(
      'rg',
      [
        '-n',
        '--no-heading',
        '--color',
        'never',
        '--max-count',
        '40',
        '-g',
        '!graphify-out',
        '-e',
        `\\b${n}\\s*\\(|<${n}[\\s/>]`,
        '.',
      ],
      { cwd: srcOf(repo), timeout: 8000, maxBuffer: 16 * 1024 * 1024 },
    )
    return callsIn(name, r.stdout)
  } catch (e) {
    const x = e as { code?: number | string; stdout?: string }
    if (x.code === 1) return [] // (ripgrep's "nothing matched")
    return x.code === 'ENOENT' ? undefined : callsIn(name, x.stdout ?? '')
  }
}
/** The graph's own answer to a question that names a symbol: where it is defined from the graph held in memory, who
 *  calls it from one text search. No model and no tool started: tens of milliseconds. Nothing when the repository has no
 *  graph, the question names nothing, or the graph does not know the name. */
export async function quickAnswer(repo: string, text: string): Promise<Quick | undefined> {
  const g = loaded(repo)
  if (!g) return undefined
  for (const name of namesIn(text)) {
    const defs = g.defs.get(name)
    if (!defs?.length) continue
    const calls = await callSites(repo, name)
    if (calls) return quickOf(name, defs, calls)
    // (no ripgrep on this machine: the tool's own answer, slower)
    const outs = await Promise.all(
      (defs.length > 1 ? defs.slice(0, 3).map((d) => `${d.file}:${name}`) : [name]).map((a) =>
        ask(repo, 'callers', a).then((o) => o ?? ''),
      ),
    )
    return quickOf(name, defs, sitesIn(outs.join('\n')))
  }
  return undefined
}

const STOP = new Set(
  'about after again also another antipattern antipatterns anti pattern patterns before being code codebase could does doing each every exist exists file files from have here into just language languages like live lives made make many more most much only other over place places repo repository should show some such tell than that their them then there these they thing things this those through used uses using what when where which while with within would your'.split(
    ' ',
  ),
)
/** The words of a question that say what it is about ("skills" → skill): at most three, small words and the words every
 *  question has left out. Pure. */
export function topicsIn(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g) ?? []
  const stems = words.filter((w) => !STOP.has(w)).map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w))
  return [...new Set(stems)].slice(0, 3)
}
const extOf = (file: string) => (/\.[A-Za-z0-9]+$/.exec(baseOf(file))?.[0] ?? 'no extension').toLowerCase()
/** Where a subject lives, from the files' paths and the names defined in them: the folders with the most matches, what
 *  kinds of file they are, and the names that match. Text for a prompt; nothing when nothing matches. Pure. */
export function topicNotes(topic: string, files: string[], defs: Map<string, Site[]>): string {
  const hit = files.filter((f) => f.toLowerCase().includes(topic))
  const names = [...defs].filter(([n]) => n.toLowerCase().includes(topic)).slice(0, 400)
  if (!hit.length && !names.length) return ''
  const folders = new Map<string, number>()
  const kinds = new Map<string, number>()
  for (const f of hit) {
    // (the folder that carries the word, not every folder under it)
    const parts = f.split('/')
    const k = parts.findIndex((p) => p.toLowerCase().includes(topic))
    const at = parts.slice(0, Math.min(k + 1, parts.length - 1)).join('/') || '.'
    folders.set(at, (folders.get(at) ?? 0) + 1)
    kinds.set(extOf(f), (kinds.get(extOf(f)) ?? 0) + 1)
  }
  const top = <K>(m: Map<K, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n)
  return [
    `"${topic}": ${hit.length} file${hit.length === 1 ? '' : 's'} have it in their path` +
      (hit.length
        ? ` (by kind: ${top(kinds, 6)
            .map(([k, n]) => `${k} ${n}`)
            .join(', ')})`
        : ''),
    ...top(folders, 12).map(([f, n]) => `  ${f}/  ${n} file${n === 1 ? '' : 's'}`),
    ...(names.length
      ? [
          `  names: ${names
            .slice(0, 14)
            .map(([n, at]) => `${n} (${at[0].file}:${at[0].line})`)
            .join(', ')}${names.length > 14 ? `, and ${names.length - 14} more` : ''}`,
        ]
      : []),
  ].join('\n')
}
const fileLists = new Map<string, { head: string; files: string[] }>()
/** Every file of the graph's copy of the repository, listed once per head (ripgrep; none without it). */
async function filesOf(repo: string, head: string): Promise<string[]> {
  const had = fileLists.get(repo)
  if (had?.head === head) return had.files
  const out = await capture('rg', ['--files', '-g', '!graphify-out'], {
    cwd: srcOf(repo),
    timeout: 15_000,
    maxBuffer: 64 * 1024 * 1024,
  }).then(
    (r) => r.stdout,
    () => '',
  )
  const files = out.split('\n').filter(Boolean)
  if (files.length) fileLists.set(repo, { head, files })
  return files
}
/** What is known before anything is read, for an answer a model writes: where the names a question asks about are
 *  defined, and where its subjects live (folders, kinds of file, names). From the graph in memory and the file list: no
 *  tool is started. Nothing when the repository has no graph or nothing matches. */
export async function graphNotes(repo: string, text: string): Promise<string> {
  const g = loaded(repo)
  if (!g) return ''
  const named = namesIn(text)
    .map((n) => [n, g.defs.get(n)] as const)
    .filter(([, at]) => at?.length)
    .map(
      ([n, at]) =>
        `\`${n}\` is defined in ${at!
          .slice(0, 4)
          .map((d) => `${d.file}:${d.line}`)
          .join(', ')}`,
    )
  const topics = topicsIn(text)
  const files = topics.length ? await filesOf(repo, g.head) : []
  const about = topics.map((t) => topicNotes(t, files, g.defs)).filter(Boolean)
  const parts = [...named, ...about]
  return parts.length
    ? `From the code graph and the file list (of ${g.shape.branch} at ${g.head.slice(0, 9)}):\n${parts.join('\n')}`
    : ''
}

/** The one fact a run is told (the method is the skill's, read-code): the graphs there are, the head each is of, how to
 *  ask. One repository (a pull request's, a plan's) or several (a ticket run may touch any); none built: nothing.
 *  `base`: the branch this run's work sits on (a pull request's base): its graph is the one to ask, once it is there. */
export function graphFact(repos: string | string[] | undefined, base?: string): string {
  const ms = [repos ?? []]
    .flat()
    .map((r) => (graphOn(r) ? metaAt(r) : undefined))
    .filter((m) => !!m)
  if (!ms.length) return ''
  const main = ms[0]
  const other = base && ms.length === 1 && base !== main.branch ? base : undefined
  const own = other ? metaAt(main.repo, other) : undefined
  const of = ms.map((m) => `${m.repo} (${m.branch} at ${m.head.slice(0, 9)}, ${m.nodes} symbols)`).join(', ')
  return [
    `\n\nCode graph: there is one for ${of}. Ask it FIRST, before any search or file read, from inside that repository's folder, and open only the files its answers name; when you say what you read, say what you asked it:`,
    '`concierge-code def NAME` (where it is defined), `concierge-code callers NAME` (every call site), `concierge-code affected NAME` (what a change to it reaches), `concierge-code explain NAME` (it and its neighbours), `concierge-code path A B` (how two things connect).',
    other
      ? own
        ? `Your work sits on ${other}, which has a graph of its own (at ${own.head.slice(0, 9)}): ask that one, \`concierge-code --of ${other} callers NAME\`.`
        : `Your work sits on ${other}; its graph is being built. \`concierge-code --of ${other} …\` answers from it once it is there, and from ${main.branch} until then (it says which).`
      : "Work that sits on another branch than the default one: `concierge-code --of BRANCH …` asks that branch's graph (built on the first ask; the default one answers until then, and says so).",
    'A graph is of the branch your work sits on, not of your work: for what you changed, read your diff. A name it does not know is not proof that nothing uses it.',
  ].join('\n')
}

// what was written with the graph rests on the head it was of (deps.ts)
source('code-graph', (repo) => {
  const m = graphOn(repo) ? metaAt(repo) : undefined
  return m && { label: 'Code graph', value: `${repo} at ${m.head.slice(0, 9)}`, sig: sigOf(m.head) }
})
