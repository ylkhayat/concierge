// What each pull request of a stack does for the work as a whole: it prepares the ground, solves the problem, checks it,
// or is a side quest. Read from its title's type and from the files it changes against the files the Solution names, so
// a stack of twenty reads as four groups on the board, each PR pinned to the steps it changes. Pure (stackRoles.test.ts).

export type Role = 'prep' | 'core' | 'check' | 'side'
export const ROLES: Role[] = ['prep', 'core', 'check', 'side']
export const ROLE_WORD: Record<Role, string> = { prep: 'Prepares', core: 'Solves', check: 'Checks', side: 'Side quest' }

/** The conventional-commit type of a title ("fix(billing): …" → fix), else undefined. */
export const typeOf = (title: string) => /^\s*(\w+)(?:\([^)]*\))?!?:/.exec(title)?.[1]?.toLowerCase()

/** A changed path names the same file as a step's proof ("server/seats.ts" and "seats.ts"). */
export const sameFile = (path: string, proof: string) =>
  path === proof || path.endsWith(`/${proof}`) || proof.endsWith(`/${path}`)

/** The role of one PR. `claimed`: the files the Solution's steps are proved in (none known: the title decides). */
export function roleOf(title: string, files: string[] | undefined, claimed: string[]): Role {
  const t = typeOf(title)
  if (t === 'test' || t === 'ci') return 'check'
  if (t === 'docs') return 'side'
  const touches = !!files && files.some((f) => claimed.some((c) => sameFile(f, c)))
  if (t === 'refactor' || t === 'chore' || t === 'build' || t === 'style' || t === 'perf')
    return touches || !files || !claimed.length ? 'prep' : 'side'
  // a feature or a fix: it solves the problem unless it changes nothing the Solution names
  return !files || !claimed.length || touches ? 'core' : 'side'
}

export type StackPr = { number: number; title: string; files?: string[] }
export type Pinned = { n: number; role: Role; title: string }

/** Every PR's role, and the PRs that change each claimed file (its steps carry them). */
export function rolesOf(prs: StackPr[], claimed: string[]) {
  const all: Pinned[] = prs.map((p) => ({ n: p.number, role: roleOf(p.title, p.files, claimed), title: p.title }))
  const on = (proof: string) => all.filter((x, i) => prs[i].files?.some((f) => sameFile(f, proof)) && x.role !== 'side')
  return { all, on }
}
