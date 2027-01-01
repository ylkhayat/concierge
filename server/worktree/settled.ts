// Conflicts settled before. One is the same again only when it is in the same file, between the same three versions of it
// (what both came from, what came in, what was being put on): then the file is settled the way it was. git's own memory
// (rerere) goes by the lines alone, and put one file's answer into another. Kept in the repository's git folder, so
// every worktree of it, and the clone a stack is rebased in, knows the same ones.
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
    if (m[3] === '3') s.mode = m[1]
    out.set(m[4], s)
  }
  return out
}
/** What a conflict is known by. None for one where a side deleted the file: what to do then is asked each time. */
export const keyOf = (path: string, s: Stages | undefined) =>
  s?.[2] && s[3]
    ? createHash('sha256')
        .update([path, s[1] ?? '', s[2], s[3]].join('\0'))
        .digest('hex')
    : undefined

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

/** A conflict's markers still in the text: either end of one is enough. */
export const marked = (content: Buffer | undefined) =>
  !!content && /^(?:<<<<<<<|>>>>>>>)(?: |\r?$)/m.test(content.toString('latin1'))
