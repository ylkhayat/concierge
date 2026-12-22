// A command is one file (commands/<name>.md), but it may keep detail beside it, read on demand (commands/references/x.md,
// named in its text as `references/x.md`). Those files are part of it: checked and counted with it, and linked beside the
// SKILL.md the agents get, so the path its text names is there. Found from the command's real place (a link followed).
import { readFile, realpath } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import { FILE_REF, type SkillFile } from './skillHealth.ts'

const named = (text: string) =>
  [...text.matchAll(FILE_REF)]
    .map((m) => posix.normalize((m[1] ?? m[2]).replace(/[.,:;]+$/, '')))
    .filter((p) => p.includes('/') && !p.startsWith('..'))

/** The command's file, then every file its text names beside it (and theirs), paths from its folder. */
export async function commandFiles(dir: string, file: string): Promise<SkillFile[]> {
  const text = await readFile(join(dir, file), 'utf8').catch(() => undefined)
  if (text === undefined) return []
  const root = dirname(await realpath(join(dir, file)).catch(() => join(dir, file)))
  const refs = new Map<string, string>()
  const todo = named(text)
  while (todo.length && refs.size < 50) {
    const p = todo.shift()!
    if (refs.has(p)) continue
    const t = await readFile(join(root, p), 'utf8').catch(() => undefined)
    if (t === undefined) continue
    refs.set(p, t)
    // from its own folder, or from the command's
    todo.push(...named(t).flatMap((x) => [x, posix.join(posix.dirname(p), x)]))
  }
  return [
    { path: file, text },
    ...[...refs].map(([path, t]) => ({ path, text: t })).sort((a, b) => a.path.localeCompare(b.path)),
  ]
}

/** The folders beside a command that its text names (references → where it is), to link beside its SKILL.md. */
export async function commandFolders(path: string): Promise<Map<string, string>> {
  const root = dirname(await realpath(path).catch(() => path))
  const files = await commandFiles(dirname(path), posix.basename(path))
  return new Map(files.slice(1).map((f) => [f.path.split('/')[0], join(root, f.path.split('/')[0])]))
}
