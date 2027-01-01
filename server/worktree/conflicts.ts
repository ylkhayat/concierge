// Would this stack fit together? The whole of it, bottom to top, with every fix that waits in its place, put together in
// git's object store (merge-tree: no checkout, index or ref is touched), so it is safe beside any agent, at any moment.
// It goes on past a conflict (that PR's own version of the files is taken), so one look names all of them, each at the
// lowest PR where it starts. The real thing is `gh stack rebase` (restack.ts); this only says what it will meet.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyInMemory, must, run } from './land.ts'
import { keysOf, recall, stagesOf, type Stages } from './settled.ts'

/** A commit (or a waiting fix) that doesn't go onto what is below it. `sha` on `onto` is how to meet it again. */
export type Clash = { number: number; subject: string; files: string[]; sha?: string; onto: string }

/** What `git merge-tree --write-tree -z` prints: the tree, then (only on conflict) a line per version of each file in
 *  conflict, an empty one, and its messages. Exit 0 is clean, 1 is conflicts, more is an error. */
export function parseMergeTree(stdout: string): { tree: string; files: Map<string, Stages> } {
  const [tree, ...rest] = stdout.split('\0')
  const end = rest.indexOf('')
  return { tree, files: stagesOf(end < 0 ? rest : rest.slice(0, end)) }
}

/** `tree` with each of these files settled: the way it was before, else as `commit` has it (then it is named as open). */
async function settle(dir: string, memory: string, tree: string, commit: string, files: Map<string, Stages>) {
  const tmp = mkdtempSync(join(tmpdir(), 'rehearse-')),
    env = { ...process.env, GIT_INDEX_FILE: join(tmp, 'index') }
  const open: string[] = [],
    lines: string[] = [],
    keys = keysOf(files)
  try {
    for (const [path, stages] of files) {
      lines.push(`0 ${'0'.repeat(tree.length)}\t${path}\0`) // out first (mode 0): one the commit deleted stays out
      const known = recall(memory, keys.get(path))
      if (known) {
        writeFileSync(join(tmp, 'known'), known)
        const blob = await must(dir, ['hash-object', '-w', '--no-filters', join(tmp, 'known')])
        lines.push(`${stages.mode} ${blob}\t${path}\0`)
      } else {
        open.push(path)
        if (stages[3]) lines.push(`${stages.mode} ${stages[3]}\t${path}\0`)
      }
    }
    await must(dir, ['read-tree', tree], { env })
    await must(dir, ['update-index', '-z', '--index-info'], { env, input: lines.join('') }) // the index only, never the folder
    return { tree: await must(dir, ['write-tree'], { env }), open }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** Put `chain` (bottom to top, as origin has it here) together. `fixes`: the patches waiting on each PR, in order.
 *  `memory`: the git folder that holds what was settled before (settled.ts), when it isn't this one's.
 *  `trunk`: onto the newest base too (a Smart rebase); without it only each PR onto the one below (Publish). */
export async function rehearse(
  dir: string,
  chain: { number: number; head: string; base: string }[],
  o: { fixes?: { patch?: string; subjects: string[] }[][]; trunk?: boolean; memory?: string } = {},
): Promise<Clash[]> {
  const at = (b: string) => must(dir, ['rev-parse', `refs/remotes/origin/${b}`])
  const old = await Promise.all(chain.map((p) => at(p.head)))
  const trunk = await at(chain[0].base)
  const memory = o.memory ?? (await must(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']))
  const clashes: Clash[] = []
  const holds = async (a: string, b: string) => (await run(dir, ['merge-base', '--is-ancestor', a, b])).code === 0
  let below = o.trunk ? trunk : await must(dir, ['merge-base', trunk, old[0]])
  for (const [i, p] of chain.entries()) {
    let cur = old[i]
    if (!(await holds(below, cur))) {
      // its own commits: none of the PR below's, nor an old copy of one (the same change under another sha), as git rebase has it
      const mine = await must(dir, [
        'rev-list',
        '--reverse',
        '--topo-order',
        '--no-merges',
        '--right-only',
        '--cherry-pick',
        `${i ? old[i - 1] : trunk}...${cur}`,
      ])
      cur = below
      for (const sha of mine.split('\n').filter(Boolean)) {
        const r = await run(dir, ['merge-tree', '--write-tree', '-z', `--merge-base=${sha}^`, cur, sha])
        let { tree, files } = parseMergeTree(r.out)
        if (r.code > 1 || !/^[0-9a-f]{40,64}$/.test(tree)) throw new Error(`git merge-tree failed: ${r.err.trim()}`)
        if (r.code === 1) {
          const r = await settle(dir, memory, tree, sha, files)
          tree = r.tree
          if (r.open.length)
            clashes.push({
              number: p.number,
              subject: await must(dir, ['log', '-1', '--format=%s', sha]),
              files: r.open,
              sha,
              onto: cur,
            })
        }
        if (tree !== (await must(dir, ['rev-parse', `${cur}^{tree}`])))
          cur = await must(dir, ['commit-tree', tree, '-p', cur, '-m', 'rehearsal'], { env: NOBODY })
      }
    }
    for (const f of o.fixes?.[i] ?? []) {
      const r = f.patch === undefined ? undefined : await applyInMemory(dir, cur, { patch: f.patch })
      if (r?.state === 'failed')
        clashes.push({ number: p.number, subject: f.subjects[0] ?? 'a fix', files: filesOf(f.patch), onto: cur })
      if (r?.state === 'landed') cur = r.sha
    }
    below = cur
  }
  return clashes
}
const filesOf = (patch = '') => [...new Set([...patch.matchAll(/^diff --git a\/.* b\/(.*)$/gm)].map((m) => m[1]))]
const NOBODY = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Concierge',
  GIT_AUTHOR_EMAIL: 'concierge@localhost',
  GIT_COMMITTER_NAME: 'Concierge',
  GIT_COMMITTER_EMAIL: 'concierge@localhost',
  // the same stack put together again is the same commits: a conflict met twice is known as one
  GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z',
}

/** Conflicts that can be worked on at once: no two rows share a file; within a row, lowest PR first. */
export function sideBySide(clashes: Clash[]): Clash[][] {
  const rows: Clash[][] = []
  for (const c of clashes) {
    const mine = rows.filter((r) => r.some((x) => x.files.some((f) => c.files.includes(f))))
    const row = [...mine.flat(), c]
    for (const r of mine) rows.splice(rows.indexOf(r), 1)
    rows.push(row)
  }
  const order = new Map(clashes.map((c, i) => [c, i]))
  return rows
    .map((r) => r.sort((a, b) => order.get(a)! - order.get(b)!))
    .sort((a, b) => order.get(a[0])! - order.get(b[0])!)
}
