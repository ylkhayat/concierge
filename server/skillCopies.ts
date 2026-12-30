// Copies that settle on their own. A skill (or command) of a source you own can also sit in your ~/.claude as a folder
// of its own, or as a link into an old clone: then what runs is not what the source's main says. Each check looks at
// those entries (~/.claude/skills/<name>, ~/.claude/commands/<name>.md) for every skill of an owned source and settles
// them, no click:
//   behind  every file it has is one the source's history had (whitespace aside): it holds nothing new, so the folder is
//           put aside into Concierge's state (nothing deleted) and the entry becomes the link to Concierge's clone of the
//           source; a link into an old clone is pointed there instead
//   ahead   it has text the history never had: those files go to the source as a pull request first (commitFiles, the
//           publish switch applies); once that PR is merged or closed, the entry is settled as above
// Your ~/.claude may be shared with a container whose home has another path: a link is written relative to the home, so it
// holds on both sides, and one that leads outside the home and can't be seen from here is left alone (it may well be
// there on the other side).
// Never touched: an entry (or the clone a link points into) with uncommitted changes in a git working tree that is not
// Concierge's, said instead; anything outside those two folders; skills of sources you don't own.
import {
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  unlink,
} from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { STATE_DIR } from './paths.ts'
import { mayAuto } from './publish.ts'
import { noteSync, sourceSlug } from './setup.ts'
import { commitFiles, editClone, tryRun } from './skillCommit.ts'
import { saysGenerated } from './skillGenerated.ts'
import { hashOf, type SkillFile } from './skillHealth.ts'
import { HEALTH_DIR, type CopySettle, type Place, type Store } from './skillHealthStore.ts'
import type { PrState } from './skillLanding.ts'

const SOURCES_DIR = join(STATE_DIR, 'skill-sources')
const EDITS_DIR = join(STATE_DIR, 'skill-edits')
const HISTORY_DIR = join(HEALTH_DIR, 'history')
const tilde = (p: string) => (p.startsWith(homedir()) ? `~${p.slice(homedir().length)}` : p)
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  )
const ghRepo = (url: string) =>
  url
    .match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/)
    ?.slice(1)
    .join('/')
/** A pull request's number from its link (…/pull/12 → 12). */
export const prNumber = (url?: string) => url?.match(/\/pull\/(\d+)/)?.[1]

/** A file's text as compared: whitespace aside. */
export const normText = (t: string) => t.replace(/\s+/g, ' ').trim()

/** The files of a copy the source's history never had (each path against every text that path ever had there). */
export function newFiles(files: SkillFile[], history: Map<string, Set<string>>): SkillFile[] {
  return files.filter((f) => !history.get(f.path)?.has(normText(f.text)))
}

// --- the source's history ----------------------------------------------------------------------------------------

const read = new Map<string, Map<string, Set<string>>>() // `<clone>@<head>:<rel>` → path → its texts
/**
 * Every text each file under `rel` (a skill's folder, or a command's file, in the repo) ever had on the source's main,
 * normalised: from a bare clone of its own in Concierge's state (fetched on each ask), so the shallow clone the agents
 * read stays as it is. Undefined when it can't be read (offline).
 */
export async function historyOf(url: string, rel: string): Promise<Map<string, Set<string>> | undefined> {
  const dir = join(HISTORY_DIR, `${sourceSlug(url)}.git`)
  const had = await tryRun('git', ['-C', dir, 'remote', 'get-url', 'origin'], { timeout: 5000 })
  if (!had.ok || had.stdout.trim() !== url) {
    await rm(dir, { recursive: true, force: true })
    await mkdir(HISTORY_DIR, { recursive: true })
    if (!(await tryRun('git', ['clone', '-q', '--bare', url, dir], { timeout: 180_000 })).ok) return
  } else if (
    !(
      await tryRun('git', ['-C', dir, 'fetch', '-q', '--prune', 'origin', '+refs/heads/*:refs/heads/*'], {
        timeout: 120_000,
      })
    ).ok
  )
    return
  const head = await tryRun('git', ['-C', dir, 'rev-parse', 'HEAD'], { timeout: 5000 })
  if (!head.ok) return
  const key = `${dir}@${head.stdout.trim()}:${rel}`
  const hit = read.get(key)
  if (hit) return hit
  const log = await tryRun('git', ['-C', dir, 'log', '--format=%H', 'HEAD', '--', rel], { timeout: 30_000 })
  if (!log.ok) return
  const blobs = new Map<string, Set<string>>() // path → blob ids
  for (const sha of log.stdout.split('\n').filter(Boolean)) {
    const ls = await tryRun('git', ['-C', dir, 'ls-tree', '-r', sha, '--', rel], { timeout: 10_000 })
    for (const line of ls.stdout.split('\n').filter(Boolean)) {
      const [meta, path] = line.split('\t')
      const [, type, id] = meta.split(' ')
      if (type !== 'blob' || !path) continue
      const p = path === rel ? basename(path) : relative(rel, path)
      blobs.set(p, (blobs.get(p) ?? new Set()).add(id))
    }
  }
  const out = new Map<string, Set<string>>()
  const texts = new Map<string, string>()
  for (const [p, ids] of blobs)
    for (const id of ids) {
      if (!texts.has(id)) {
        const r = await tryRun('git', ['-C', dir, 'cat-file', 'blob', id], { timeout: 10_000 })
        texts.set(id, r.ok ? normText(r.stdout) : '')
      }
      out.set(p, (out.get(p) ?? new Set()).add(texts.get(id)!))
    }
  read.set(key, out)
  return out
}

// --- the PRs opened for a copy's edits ---------------------------------------------------------------------------

const asked = new Map<string, number>() // a PR's link → when its state was last asked
/** Tests: every PR asked again on the next check. */
export const forgetPrAsks = () => asked.clear()

/** The folders settled: your skills and your commands (read when asked, so a test's home is the one used). */
export const copyHomes = () => ({
  skills: join(homedir(), '.claude', 'skills'),
  commands: join(homedir(), '.claude', 'commands'),
})
const concierge = (p: string) => [SOURCES_DIR, EDITS_DIR, HEALTH_DIR].some((d) => p === d || p.startsWith(`${d}/`))

/** Uncommitted changes of the git working tree around `path` (tracked files only), as "~/tree", else undefined. */
async function dirtyTree(path: string, isDir: boolean): Promise<string | undefined> {
  const dir = isDir ? path : dirname(path)
  const st = await tryRun('git', ['-C', dir, 'status', '--porcelain', '--untracked-files=no', '--', path], {
    timeout: 15_000,
  })
  if (!st.ok || !st.stdout.trim()) return
  const top = await tryRun('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { timeout: 5000 })
  return tilde(top.ok ? top.stdout.trim() : dir)
}

/** Moved, falling back to a copy and a removal across disks (a mounted ~/.claude). */
async function move(from: string, to: string) {
  await mkdir(dirname(to), { recursive: true })
  await rename(from, to).catch(async (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EXDEV') throw e
    await cp(from, to, { recursive: true, verbatimSymlinks: true })
    await rm(from, { recursive: true, force: true })
  })
}
/** A free place for the old copy: HEALTH_DIR/stale-copies/<date>/<skills|commands>/<name>, a time added when taken. */
async function asideFor(kind: 'skills' | 'commands', name: string) {
  const day = new Date().toISOString().slice(0, 10)
  const at = join(HEALTH_DIR, 'stale-copies', day, kind, name)
  return (await lstat(at).catch(() => undefined))
    ? join(HEALTH_DIR, 'stale-copies', day, kind, `${Date.now()}-${name}`)
    : at
}

/** What a link at `entry` says to lead to `target`: relative when both are in the home, wherever that home is mounted. */
export function linkText(target: string, entry: string, home = homedir()) {
  const inHome = (p: string) => p.startsWith(`${home}/`)
  return inHome(target) && inHome(entry) ? relative(dirname(entry), target) : target
}

export type SettleCtx = {
  read: (dir: string) => Promise<SkillFile[]> // a skill's text files (skillHealthRun.ts readSkill)
  prState: (url: string) => Promise<PrState | undefined> // what GitHub says of a PR (undefined: could not tell)
}

/**
 * Every skill and command of the owned sources whose entry in your ~/.claude is not the link to Concierge's clone of
 * the source: settled as the head of this file says, its state kept in `s.copySettle`. True when an entry changed (the
 * places read again).
 */
export async function settleOwnCopies(ps: Place[], s: Store, ctx: SettleCtx): Promise<boolean> {
  const homes = copyHomes()
  const seen = new Set<string>() // names an earlier source has (the first source wins a name, as the agents' links do)
  const kept = new Set<string>()
  let changed = false
  for (const p of ps.filter((x) => x.kind === 'source' && x.owned && x.url)) {
    const url = p.url!
    const root = join(SOURCES_DIR, sourceSlug(url))
    if (!(await exists(root))) continue
    const skillsDir = (await exists(join(root, 'skills'))) ? join(root, 'skills') : root
    const items: { name: string; kind: 'skills' | 'commands'; target: string; entry: string }[] = []
    for (const n of (await readdir(skillsDir).catch(() => [] as string[])).filter((n) => !n.startsWith('.')).sort())
      if (await exists(join(skillsDir, n, 'SKILL.md')))
        items.push({ name: n, kind: 'skills', target: join(skillsDir, n), entry: join(homes.skills, n) })
    const have = new Set(items.map((i) => i.name))
    for (const f of (await readdir(join(root, 'commands')).catch(() => [] as string[]))
      .filter((f) => f.endsWith('.md') && !f.startsWith('.'))
      .sort())
      if (!have.has(f.slice(0, -3)))
        items.push({
          name: f.slice(0, -3),
          kind: 'commands',
          target: join(root, 'commands', f),
          entry: join(homes.commands, f),
        })
    for (const it of items) {
      if (seen.has(it.name)) continue
      seen.add(it.name)
      const key = `${p.key}/${it.name}`
      const was = s.copySettle[key]
      const base = { name: it.name, source: p.key, label: p.label, at: tilde(it.entry) }
      const put = (x: Partial<CopySettle> & Pick<CopySettle, 'fate'>) => {
        s.copySettle[key] = { ...base, ...x, when: new Date().toISOString() }
        kept.add(key)
      }
      const st = await lstat(it.entry).catch(() => undefined)
      if (!st) continue // not in your ~/.claude: nothing to settle (and nothing is added there)
      // a generated skill: the tool that publishes it links it where its own text is; neither moved nor sent back here
      if (it.kind === 'skills' && saysGenerated(await readFile(join(it.target, 'SKILL.md'), 'utf8').catch(() => '')))
        continue
      const link = st.isSymbolicLink()
      const real = await realpath(it.entry).catch(() => undefined)
      const says = link ? await readlink(it.entry).catch(() => '') : ''
      if (link && real && real === (await realpath(it.target).catch(() => it.target))) {
        // written with this home's own path, by an earlier version: it led nowhere on the other side
        if (says === it.target && says !== linkText(it.target, it.entry)) {
          await unlink(it.entry)
          await symlink(linkText(it.target, it.entry), it.entry)
        }
        // linked: kept as it was said (put aside, moved), or linked
        if (was && ['aside', 'repointed', 'linked'].includes(was.fate)) kept.add(key)
        else put({ fate: 'linked' })
        continue
      }
      const to = link ? resolve(dirname(it.entry), says) : it.entry
      // the link: pointed at the source's clone; a folder or file of yours: put aside first, then linked
      const settle = async () => {
        if (link) {
          await unlink(it.entry)
          await symlink(linkText(it.target, it.entry), it.entry)
          put({ fate: 'repointed', was: tilde(to) })
          noteSync(url, `${it.name}: your link now points at ${p.label}`)
        } else {
          const away = await asideFor(it.kind, it.name)
          await move(it.entry, away)
          await symlink(linkText(it.target, it.entry), it.entry)
          put({ fate: 'aside', aside: tilde(away) })
          noteSync(url, `${it.name}: your old copy was put aside and linked to ${p.label}`)
        }
        changed = true
      }
      if (link && !real && !to.startsWith(`${homedir()}/`)) continue // not seen from here: yours, left as it is
      if (link && !real) {
        await settle() // a link to nothing: nothing to keep
        continue
      }
      const at = real ?? it.entry
      const isDir = it.kind === 'skills'
      if (!concierge(at)) {
        const dirty = await dirtyTree(at, isDir)
        if (dirty) {
          put({ fate: 'blocked', why: `uncommitted changes in ${dirty}` })
          continue
        }
      }
      const files = isDir
        ? await ctx.read(it.entry)
        : [{ path: basename(it.target), text: await readFile(it.entry, 'utf8').catch(() => '') }]
      const rel = relative(root, it.target)
      const history = await historyOf(url, rel)
      if (!history) {
        put({
          ...(was?.fate === 'pr' && { pr: was.pr, hash: was.hash }),
          fate: 'blocked',
          why: `${p.label} could not be read`,
        })
        continue
      }
      const fresh = newFiles(files, history)
      if (!fresh.length) {
        await settle()
        continue
      }
      // ahead: its edits go to the source as a PR first; settled once that PR is merged or closed
      const hash = hashOf(files.map((f) => `${f.path}\n${normText(f.text)}`).join('\n'))
      const open = was?.pr ? was : undefined
      if (open?.pr) {
        const fresh15 = Date.now() - (asked.get(open.pr) ?? 0) < 9 * 60_000
        const state = fresh15 ? undefined : await ctx.prState(open.pr)
        if (!fresh15) asked.set(open.pr, Date.now())
        if (state === 'MERGED' || state === 'CLOSED') {
          if (open.hash === hash) {
            await settle()
            continue
          }
          // edited again since: those edits are a PR of their own (below)
        } else {
          put({ fate: 'pr', pr: open.pr, hash: open.hash })
          continue
        }
      }
      // a PR that failed is tried again within the hour at most (not on every check)
      if (was?.fate === 'blocked' && was.hash === hash && Date.now() - Date.parse(was.when) < 3600_000) {
        kept.add(key)
        continue
      }
      if (!mayAuto(`copies:${key}`, `a pull request with your copy of ${it.name}'s edits`)) {
        put({ fate: 'blocked', why: 'publishing is off' })
        continue
      }
      try {
        const dir = await editClone(url, join(EDITS_DIR, sourceSlug(url)))
        const c = await commitFiles({
          dir,
          files: fresh.map((f) => ({ path: join(rel, isDir ? f.path : ''), edit: () => f.text })),
          message: `${it.name}: your local copy's edits`,
          body: `The edits ${tilde(it.entry)} has on one machine and ${p.label} never had. Concierge links ${tilde(it.entry)} to ${p.label} once this is merged or closed; the copy itself is kept in Concierge's state.`,
          branch: `concierge/copy-${it.name}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${hash.slice(0, 6)}`,
          ghRepo: ghRepo(url),
        })
        put({ fate: 'pr', pr: c.pr, hash })
        noteSync(
          url,
          `${it.name}: your copy's edits opened as PR ${prNumber(c.pr) ? `#${prNumber(c.pr)}` : (c.pr ?? '')}`,
        )
      } catch (e) {
        put({ fate: 'blocked', why: (e as Error).message.split('\n')[0], hash })
      }
    }
  }
  // an entry gone, or its skill gone from the sources: its state goes too
  for (const k of Object.keys(s.copySettle)) if (!kept.has(k)) delete s.copySettle[k]
  return changed
}
