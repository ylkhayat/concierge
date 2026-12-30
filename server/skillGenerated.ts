// A skill a tool generates and publishes whole: its SKILL.md opens by saying so and that it is not to be edited. An edit
// made here is lost the next time the tool writes it, so Concierge proposes none, analyses it never, and refuses to write
// one. Pure, but for `refuseGenerated`, which is given how to read the source's main.

/** The text says it is generated: its first line of words, after the frontmatter and a title. */
export function saysGenerated(text = ''): boolean {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
  const first = body.split(/\r?\n/).find((l) => l.trim() && !/^#{1,6}\s/.test(l)) ?? ''
  return /^\s*(?:<!--\s*)?(?:this (?:file|skill) is )?(?:auto-?)?generated\b.*\bdo not edit\b/i.test(first)
}
/** Whether a tool publishes the whole skill. */
export const isGenerated = (files: { path: string; text: string }[]) =>
  saysGenerated(files.find((f) => f.path === 'SKILL.md')?.text)

/** Why a generated skill is left as it is. */
export const GENERATED_WHY = 'A tool generates this skill and publishes it whole: change it at its source, not here'

/** The last check before a change is written to a source: throws when a path is in a skill main says is generated. */
export async function refuseGenerated(paths: string[], main: (path: string) => Promise<string>): Promise<void> {
  const roots = new Set<string>()
  for (const path of paths) {
    const parts = path.split('/')
    for (let i = parts.length - 1; i > 0; i--) roots.add(parts.slice(0, i).join('/'))
  }
  for (const root of roots)
    if (saysGenerated(await main(`${root}/SKILL.md`))) throw new Error(`${root}: ${GENERATED_WHY}`)
}
