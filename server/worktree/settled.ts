// Conflicts settled before. One is the same again only when the same files conflict, each between the same three versions
// (what both came from, what came in, what was being put on): then each is settled the way it was. git's own memory
// (rerere) goes by the lines alone, and put one file's answer into another. Kept in the repository's git folder, so
// every worktree of it, and the clone a stack is rebased in, knows the same ones.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** A file's versions in a conflict, by git's stage: 1 what both came from, 2 what came in, 3 what is put on it. */
export type Stages = { mode: string; 1?: string; 2?: string; 3?: string }

/** `<mode> <sha> <stage>\t<path>\0` lines, as `ls-files -u -z` and `merge-tree -z` print them. */
export function stagesOf(lines: string[]): Map<string, Stages> {
  const out = new Map<string, Stages>()
  for (const l of lines) {
    const m = /^(\d+) ([0-9a-f]+) ([123])\t([\s\S]+)$/.exec(l)
    if (!m) continue
    const s = out.get(m[4]) ?? { mode: m[1] }
    s[m[3] as '1' | '2' | '3'] = m[2]
    if (m[3] === '3' || !m[1].startsWith('100')) s.mode = m[1]
    out.set(m[4], s)
  }
  return out
}
// made again from its package.json (resolve.ts), never remembered
export const isLock = (path: string) => /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json)$/.test(path)
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
/** What each file of a conflict is known by: itself and the files in conflict beside it, as one's answer may lean on the
 *  other's. None for one a side deleted, or a link: what to do then is asked each time. */
export function keysOf(files: Map<string, Stages>): Map<string, string> {
  const all = [...files].filter(([path]) => !isLock(path)).sort(([a], [b]) => (a < b ? -1 : 1))
  const set = JSON.stringify(all.map(([path, s]) => [path, s[1], s[2], s[3]]))
  return new Map(
    all
      .filter(([, s]) => s[2] && s[3] && /^100/.test(s.mode))
      .map(([path]) => [path, hash(JSON.stringify([path, set]))]),
  )
}

const file = (common: string, key: string) => join(common, 'concierge-settled', key)
export function recall(common: string, key: string | undefined): Buffer | undefined {
  if (!key) return undefined
  try {
    return readFileSync(file(common, key))
  } catch {
    return undefined
  }
}
export function remember(common: string, key: string, content: Buffer) {
  mkdirSync(join(common, 'concierge-settled'), { recursive: true })
  const at = file(common, key)
  writeFileSync(`${at}.${process.pid}`, content)
  renameSync(`${at}.${process.pid}`, at)
}
export const forget = (common: string, key: string) => rmSync(file(common, key), { force: true })

const MARK = /^(?:<{7}|>{7}|\|{7})(?: .*)?$|^={7}$/
const marks = (text: string) => text.split(/\r?\n/).filter((l) => MARK.test(l))
/** A conflict's markers still in the text: lines of one that neither side had (a document about git has them by right). */
export const leftover = (text: string | undefined, sides: string[]) => {
  const now = marks(text ?? '')
  if (!now.length) return false
  const known = new Set(sides.flatMap(marks))
  return now.some((l) => !known.has(l))
}
/** Everything in a worktree but `paths`, as one value: a conflict that took a change elsewhere to settle is not remembered,
 *  as the file alone would be half the answer. */
export function around(dir: string, paths: string[]): string {
  const git = (...args: string[]) =>
    (spawnSync('git', args, { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 30 }).stdout ?? '').split('\0')
  const not = (path: string) => path && !paths.includes(path)
  return hash(
    JSON.stringify([
      git('ls-files', '-s', '-z').filter((l) => not(l.slice(l.indexOf('\t') + 1))),
      git('diff', '--name-only', '-z').filter(not),
      git('ls-files', '-o', '--exclude-standard', '-z').filter(not),
    ]),
  )
}
