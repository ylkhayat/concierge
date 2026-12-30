// A skill's files that are written somewhere else, so an edit made here is lost the next time they are written:
//
//   copied     a skill with `upstream/sources.json` keeps guides copied from other repositories under `upstream/` (and what
//              is generated from them, as an index), and a job there writes them again. The list itself (and
//              `accepted.json`) is the skill's own: what is copied is changed there
//   generated  a skill whose SKILL.md opens by saying it is generated and not to be edited: a tool publishes it whole
//
// Neither is proposed an edit, weighed as text the skill loads, or compared with other skills; the rest of a skill with
// copied guides is analysed as any other. What is read is never cut down here: a test run, a fork and the agents' folders
// need every file. Pure, but for `refuseCopied`, which is given how to read the source's main.
type File = { path: string; text: string }

const FOLDER = 'upstream/'
export const LIST = 'upstream/sources.json'
const OWN = new Set([LIST, 'upstream/accepted.json'])

/** The text says it is generated: its first line of words, after the frontmatter and a title. */
export function saysGenerated(text = ''): boolean {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
  const first = body.split(/\r?\n/).find((l) => l.trim() && !/^#{1,6}\s/.test(l)) ?? ''
  return /^\s*(?:<!--\s*)?(?:this (?:file|skill) is )?(?:auto-?)?generated\b.*\bdo not edit\b/i.test(first)
}
/** Whether a tool publishes the whole skill. */
export const isGenerated = (files: File[]) => saysGenerated(files.find((f) => f.path === 'SKILL.md')?.text)

/** Which paths of a skill are copied from another repository, from the paths it has. */
export function copiedIn(paths: Iterable<string>): (path: string) => boolean {
  const list = [...paths].includes(LIST)
  return (p) => list && p.startsWith(FOLDER) && !OWN.has(p)
}
/** A skill's files without its copied guides. */
export function withoutCopies<F extends { path: string }>(files: F[]): F[] {
  const copied = copiedIn(files.map((f) => f.path))
  return files.filter((f) => !copied(f.path))
}
/** Whether a skill, by the paths it has, keeps copied guides. */
export const hasCopies = (files: { path: string }[]) => files.some((f) => f.path === LIST)

/** What a writer of edits is told about a skill's copied guides. */
export const GUIDES_NOTE = `Its upstream/ folder is copied from other repositories, or generated from them, by a job that writes it again: an edit there is lost. Nothing in it is shown, edited, merged, split or moved. A run opens a few of its guides on demand, so their size is no cost of this skill. When the runs show a guide is wrong, missing or unhelpful, change what SKILL.md says about it, or what is copied, in ${LIST}.`

/** Why a generated skill is left as it is. */
export const GENERATED_WHY = 'A tool generates this skill and publishes it whole: change it at its source, not here'

/**
 * The last check before a change is written to a source: throws when it edits or deletes a file that is written elsewhere.
 * `main` reads a path of the source's main. A skill deleted whole takes its copied guides with it; one that is only being
 * added is not on main yet, so nothing of it is refused.
 */
export async function refuseCopied(
  changes: { files: string[]; remove: string[] },
  main: (path: string) => Promise<string>,
): Promise<void> {
  const seen = new Map<string, Promise<string>>()
  const read = (p: string) => {
    if (!seen.has(p)) seen.set(p, main(p))
    return seen.get(p)!
  }
  const gone = new Set(changes.remove)
  for (const path of [...changes.files, ...changes.remove]) {
    const parts = path.split('/')
    for (let i = parts.length - 1; i > 0; i--) {
      const root = parts.slice(0, i).join('/')
      const skill = await read(`${root}/SKILL.md`)
      if (!skill) continue
      if (saysGenerated(skill)) throw new Error(`${root}: ${GENERATED_WHY}`)
      const inside = parts.slice(i).join('/')
      if (!inside.startsWith(FOLDER) || OWN.has(inside) || gone.has(`${root}/SKILL.md`)) continue
      if (await read(`${root}/${LIST}`))
        throw new Error(`${path} is copied from another repository: change ${root}/SKILL.md or ${LIST} instead`)
    }
  }
}
