// The rules of a change across skills (skillChange.ts, skillChangeCheck.ts): what holds after anything the owner or the
// world does to one. This file is the feature's spec. Each rule is one exported function with its sentence in plain
// words; it returns why it is broken, or nothing. The proof (skillChange.model.test.ts) plays generated sequences of what
// can happen against the real code on temp git repositories and asks every rule after every step; `pnpm prove
// skill-change` runs it for long. A rule reads git only through `Look`, so it says what must be true, not how to find out.
import { takenText, takesAny, type Change, type ChangeSkill, type Draft } from './skillChangeCheck.ts'

export type Verdict = string | undefined
const rule = <A extends unknown[]>(says: string, check: (...a: A) => Verdict | Promise<Verdict>) =>
  Object.assign(check, { says })

// --- the states ------------------------------------------------------------------------------------------------------

/** What a change is, to its owner. Exactly one at a time (oneKnownState). */
export type State =
  | 'drafting' // the agent is at it: it ends by itself
  | 'failed' // no draft came of it
  | 'ready' // a draft with something taken, current: Open PR
  | 'nothing-taken' // a draft the owner took nothing of (or that changes nothing any more)
  | 'moved' // its skills moved on upstream; the next check carries the draft onto them
  | 'clash' // …and the draft could not be carried: Redraft settles it
  | 'pr-open' // its pull request waits on GitHub
  | 'landed' // on main
  | 'closed' // every pull request closed unmerged: Redraft opens it again
  | 'discarded'
const settledAll = (c: Change) => {
  const srcs = Object.keys(c.commits ?? {})
  return srcs.length > 0 && srcs.every((k) => c.settled?.[k])
}
const droppedAll = (c: Change) => settledAll(c) && Object.keys(c.commits!).every((k) => c.settled?.[k] === 'dropped')
const drafted = (c: Change) => c.status === 'ready' && c.drafts.length > 0
const takes = (c: Change) => !!c.drafts.at(-1)?.skills.some(takesAny)
const IS: Record<State, (c: Change) => boolean> = {
  drafting: (c) => c.status === 'drafting',
  failed: (c) => c.status === 'failed' && !c.drafts.length,
  ready: (c) => drafted(c) && !c.stale && takes(c),
  'nothing-taken': (c) => drafted(c) && !c.stale && !takes(c),
  moved: (c) => drafted(c) && !!c.stale && !c.stale.conflict,
  clash: (c) => drafted(c) && !!c.stale?.conflict,
  'pr-open': (c) => c.status === 'committed' && Object.keys(c.commits ?? {}).length > 0 && !settledAll(c),
  landed: (c) => c.status === 'committed' && settledAll(c) && !droppedAll(c),
  closed: (c) => c.status === 'committed' && droppedAll(c),
  discarded: (c) => c.status === 'discarded',
}
export const statesOf = (c: Change) => (Object.keys(IS) as State[]).filter((k) => IS[k](c))
export const stateOf = (c: Change): State => {
  const all = statesOf(c)
  if (all.length !== 1) throw new Error(`change ${c.id} is in ${all.length ? all.join(' and ') : 'no known state'}`)
  return all[0]
}

/** What the owner can do. `check` is Check for updates (it also runs by itself, after every fetch). */
export type Action = 'open-pr' | 'take' | 'redraft' | 'check' | 'discard'
/** What a state offers, the way on first; `waits`: it moves by itself or on GitHub; `done`: nothing is left to do. */
export function waysOn(c: Change): Action[] | 'waits' | 'done' {
  const st = stateOf(c)
  const edits = !!c.drafts.at(-1)?.skills.some((s) => s.hunks.length)
  switch (st) {
    case 'drafting':
    case 'pr-open':
      return 'waits'
    case 'landed':
    case 'discarded':
      return 'done'
    case 'ready':
      return ['open-pr', 'take', 'redraft', 'discard']
    case 'nothing-taken':
      return edits ? ['take', 'redraft', 'discard'] : ['redraft', 'discard']
    case 'moved':
      return ['check', 'redraft', 'discard']
    case 'failed':
    case 'clash':
    case 'closed':
      return ['redraft', 'discard']
  }
}

export const oneKnownState = rule('A change is always in exactly one known state.', (c: Change) => {
  const all = statesOf(c)
  return all.length === 1 ? undefined : `it is in ${all.length ? all.join(' and ') : 'no known state'} (${c.status})`
})

export const everyStateHasAWayOn = rule(
  'Every state that is neither done nor waiting offers the owner an action other than Discard.',
  (c: Change) => {
    const ways = waysOn(c)
    return typeof ways === 'string' || (ways.length && ways[0] !== 'discard')
      ? undefined
      : `${stateOf(c)} offers nothing`
  },
)

/** One click of the way on: the state it was made in, what was clicked, what Concierge said when it refused. */
export type Step = { state: State; did?: Action; said?: string }
export const theWayOnWorks = rule(
  'With nothing moving upstream, the offered actions reach an open pull request in at most five clicks, and Redraft is never needed twice.',
  (trail: Step[]) => {
    const said = trail.map((t) => `${t.state}${t.did ? ` → ${t.did}` : ''}${t.said ? ` (${t.said})` : ''}`).join(', ')
    const end = trail.at(-1)?.state
    if (end === 'discarded' && trail.length === 1) return // (the owner dropped it: nothing is left to reach)
    if (end !== 'pr-open' && end !== 'landed') return `it ends ${end ?? 'nowhere'}: ${said}`
    if (trail.filter((t) => t.did).length > 5) return `it takes more than five clicks: ${said}`
    if (trail.filter((t) => t.did === 'redraft').length > 1) return `Redraft leads back to Redraft: ${said}`
  },
)

// --- the draft ---------------------------------------------------------------------------------------------------------

const filesOf = (d: Draft, source: string) =>
  d.skills.filter((s) => s.source === source).flatMap((s) => s.files.map((f) => `${s.name}/${f.path}`))

export const draftIsTheAgentsWork = rule(
  "A draft holds every file the agent's work created, changed, moved or deleted inside a skill, and no other file.",
  (d: Draft, source: string, touched: string[]) => {
    const has = new Set(filesOf(d, source))
    const want = new Set(touched)
    const missing = touched.filter((p) => !has.has(p))
    const extra = [...has].filter((p) => !want.has(p))
    if (missing.length) return `the draft leaves out ${missing.join(', ')}`
    if (extra.length) return `the draft holds ${extra.join(', ')}, which the agent did not touch`
  },
)

export const draftNeverUndoesUpstream = rule(
  'A line a draft puts into a file that exists upstream is one the agent wrote: a draft never puts back text main has since replaced.',
  (d: Draft, wroteIt: (line: string) => boolean) => {
    for (const sk of d.skills)
      for (const f of sk.files) {
        if (f.before === undefined || f.after === undefined) continue
        const was = new Set(f.before.split('\n'))
        const back = f.after.split('\n').find((l) => l.trim() && !was.has(l) && !wroteIt(l))
        if (back !== undefined) return `${sk.name}/${f.path} gets "${back}" back, which nobody drafted`
      }
  },
)

// --- Open PR ---------------------------------------------------------------------------------------------------------

/** How a rule reads the repositories: git's output (undefined when git refuses), and whether a path is there. */
export type Look = {
  git: (dir: string, ...args: string[]) => Promise<string | undefined>
  exists: (path: string) => Promise<boolean>
  origin: string // the source repository (its git dir)
  edit: string // Concierge's writable clone of it
  read: string // Concierge's read clone of it
  scratch: string // where a draft's scratch clones are, while it drafts
  rel: string // the skills folder inside the repository ('skills', or '' when they are at its top)
}
const at = (look: Look, ...p: string[]) => [look.rel, ...p].filter(Boolean).join('/')

export const prIsTheDraft = rule(
  "What Open PR pushes is exactly the draft as taken: every file it creates, changes, renames or deletes, and nothing else but its skills' lines in the .gitignore list.",
  async (look: Look, c: Change, source: string, mainWas: string) => {
    const d = c.drafts.at(-1)
    const commit = c.commits?.[source]
    if (!d || !commit) return 'no commit was recorded for the pull request'
    const g = (...a: string[]) => look.git(look.origin, ...a)
    if ((await g('rev-parse', `refs/heads/${commit.branch}`))?.trim() !== commit.sha)
      return `the branch ${commit.branch} is not at the recorded commit`
    if ((await g('rev-parse', `${commit.sha}^`))?.trim() !== mainWas) return 'the commit does not start from main'
    const want = new Map<string, string | undefined>()
    for (const sk of d.skills.filter((s) => s.source === source && takesAny(s)))
      for (const f of sk.files) {
        const path = at(look, sk.name, f.path)
        const mine = takenText(sk, f)
        if (mine !== (await g('show', `${mainWas}:${path}`))) want.set(path, mine)
      }
    const got = ((await g('diff', '--name-status', '--no-renames', mainWas, commit.sha)) ?? '')
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t') as [string, string])
    for (const [st, path] of got) {
      if (path === '.gitignore') {
        const lines = ((await g('diff', '-U0', mainWas, commit.sha, '--', path)) ?? '')
          .split('\n')
          .filter((l) => /^[+-](?![+-])/.test(l))
        const fresh = new Set(d.skills.map((s) => `+!/${at(look, s.name)}/`))
        const odd = lines.find((l) => !fresh.has(l))
        if (odd) return `the pull request changes .gitignore by "${odd}"`
        continue
      }
      if (!want.has(path))
        return `the pull request ${st === 'D' ? 'deletes' : 'changes'} ${path}, which the draft does not`
      const mine = want.get(path)
      if ((st === 'D') !== (mine === undefined))
        return `${path}: the draft and the pull request disagree on whether it stays`
      if (mine !== undefined && (await g('show', `${commit.sha}:${path}`)) !== mine)
        return `${path} is pushed with other text than the draft's`
      want.delete(path)
    }
    if (want.size) return `the pull request leaves out ${[...want.keys()].join(', ')}`
  },
)

const UPSTREAM = /changed since|changed on main|changed upstream/
export const onlyARealClashStops = rule(
  'Open PR is refused for an upstream change only when main changed the very lines the draft changes, deleted a file it edits, or created a path it creates.',
  (said: string | undefined, clashes: boolean) =>
    said && UPSTREAM.test(said) && !clashes
      ? `refused (${said}) though nothing upstream touches the draft's lines`
      : undefined,
)

// --- upstream moves ----------------------------------------------------------------------------------------------------

const named = (d: Draft, words: string) =>
  d.skills.filter((s) => new RegExp(`(^|[^\\w-])${s.name}($|[^\\w-])`).test(words))
/** Whether main has other text than the draft started from in a file the draft holds (a new skill: has that path at all). */
async function movedOnMain(look: Look, sk: ChangeSkill): Promise<boolean> {
  for (const f of sk.files) {
    const now = await look.git(look.origin, 'show', `refs/heads/main:${at(look, sk.name, f.path)}`)
    if (now !== f.before) return true
  }
  return false
}
export const clashIsReal = rule(
  'A skill is said to have changed upstream only when main has other text in a file the draft holds; a skill the draft creates, only when main really has that path.',
  async (look: Look, c: Change, said?: string) => {
    const d = c.drafts.at(-1)
    if (!d || c.status !== 'ready') return
    const blamed = new Set([
      ...(c.stale?.skills ?? []),
      ...(said && UPSTREAM.test(said) ? named(d, said).map((s) => s.name) : []),
    ])
    for (const name of blamed) {
      const sk = d.skills.find((s) => s.name === name)
      if (!sk) return `${name} is said to have changed upstream, and the draft does not hold it`
      if (!(await movedOnMain(look, sk)))
        return `${name} is said to have changed upstream${sk.kind === 'new' ? ' (the draft creates it)' : ''}, and main has nothing new there`
    }
  },
)

// --- redrafts ----------------------------------------------------------------------------------------------------------

const editKey = (h: ChangeSkill['hunks'][number]) => `${h.file}\n${h.old.join('\n')}\n\u0000${h.new.join('\n')}`
export const redraftKeepsWhatWasTaken = rule(
  'A redraft on the draft keeps every file as the owner took it, unless the agent changed that file again or main moved under it; a skipped edit stays out.',
  (was: Draft, now: Draft, again: string[], moved: string[]) => {
    const free = new Set([...again, ...moved])
    for (const sk of was.skills)
      for (const f of sk.files) {
        const path = `${sk.name}/${f.path}`
        if (free.has(path)) continue
        const took = takenText(sk, f)
        const g = now.skills
          .find((s) => s.source === sk.source && s.name === sk.name)
          ?.files.find((x) => x.path === f.path)
        if (took === f.before ? g !== undefined : !g || g.after !== took)
          return `${path}: the redraft ${g ? 'has other text than' : 'lost'} what the owner ${took === f.before ? 'skipped' : 'took'}`
      }
  },
)

export const clashRedraftKeepsDecisions = rule(
  'A redraft that only carries the draft onto main keeps every Take and Skip whose edit is still there, and every skipped skill skipped.',
  (was: Draft, now: Draft) => {
    for (const sk of was.skills) {
      const to = now.skills.find((s) => s.source === sk.source && s.name === sk.name)
      if (!to) continue
      if (!!sk.skip !== !!to.skip) return `${sk.name}: ${sk.skip ? 'skipped' : 'taken'} before, not after`
      const still = new Map(to.hunks.map((h) => [editKey(h), h.decision]))
      const lost = sk.hunks.find((h) => h.decision && still.has(editKey(h)) && still.get(editKey(h)) !== h.decision)
      if (lost) return `${sk.name}: the ${lost.decision} on ${lost.file} line ${lost.start} is gone`
    }
  },
)

/** One ask of a model while drafting: the full draft (the deep tier), or only a clash's lines to settle (a quick one). */
export type Ask = 'draft' | 'settle'
export const aClashRedraftAsksOnlyToSettle = rule(
  'A redraft with no note after upstream moved never asks for a new draft: no model at all when the draft merges onto main, and only the clashing lines when it does not.',
  (asks: Ask[], clashes: boolean) => {
    if (asks.includes('draft')) return 'the whole change was drafted again'
    if (asks.length && !clashes) return 'a model was asked though the draft merges onto main by itself'
  },
)

// --- nothing left broken -------------------------------------------------------------------------------------------------

export const nothingUnreadable = rule(
  'No step leaves the state, the scratch clones or a clone of the source unreadable: the state reads back, the clones are whole, the writable one is on a clean main, the scratch is gone.',
  async (look: Look, state: unknown, c?: Change) => {
    try {
      JSON.parse(JSON.stringify(state))
    } catch (e) {
      return `the state does not read back: ${(e as Error).message}`
    }
    if (c && c.status !== 'drafting' && (await look.exists(look.scratch))) return 'the scratch clones were left behind'
    for (const [name, dir] of [
      ['writable', look.edit],
      ['read', look.read],
    ] as const) {
      if (!(await look.exists(dir))) continue
      if ((await look.git(dir, 'rev-parse', 'HEAD^{tree}')) === undefined)
        return `the ${name} clone has no readable HEAD`
      if ((await look.git(dir, 'fsck', '--connectivity-only', '--no-dangling')) === undefined)
        return `the ${name} clone is missing objects`
    }
    if (!(await look.exists(look.edit))) return
    const base = c?.drafts.at(-1)?.base
    for (const sha of Object.values(base ?? {}))
      if ((await look.git(look.edit, 'cat-file', '-e', `${sha}^{tree}`)) === undefined)
        return `the commit the draft started from (${sha.slice(0, 7)}) can't be read`
    const dirty = await look.git(look.edit, 'status', '--porcelain', '--ignored')
    if (dirty?.trim()) return `the writable clone is left with ${dirty.trim().split('\n')[0].trim()}`
    const on = (await look.git(look.edit, 'rev-parse', '--abbrev-ref', 'HEAD'))?.trim()
    if (on !== 'main') return `the writable clone is left on ${on}`
  },
)

/** Every refusal Concierge makes in this flow, as the owner reads it. Anything else is git or a bug talking. */
export const REFUSALS = [
  /^Say what to change$/,
  /^Pick a source to change$/,
  /^It is drafting already$/,
  /^It is drafting: wait for the draft$/,
  /^It landed already/,
  /^This change is (drafting|failed|committed|discarded)$/,
  /^Nothing is (taken|drafted yet)$/,
  /^No change /,
  / is not in this change$/,
  /^Take .+ first$/,
  /^That fix no longer applies: redraft with a note$/,
  /^The agent changed nothing/,
  / not text: a change can't move, change or delete (it|them) yet\. Redraft with a note to leave (it|them)\.$/,
  / changed since: redraft first$/,
  / changed on main in a way the draft can't follow: redraft$/,
  / still has a clash with main: redraft with a note$/,
  / is no longer a skill source$/,
  /^Concierge can't push to /,
  /^gh pr create: .*; the pushed branch was removed again$/,
]
export const saidInOwnerWords = rule(
  'Whatever Concierge refuses, it says in one of its own sentences: never a raw git error, never a missing tree or sha.',
  (said?: string) => (said && !REFUSALS.some((r) => r.test(said)) ? `it said "${said}"` : undefined),
)

// --- what leaves the machine -------------------------------------------------------------------------------------------

export const mainMovesOnlyByMerge = rule(
  'Concierge never pushes to the default branch: main is where the world left it.',
  async (look: Look, mainWas: string) => {
    const now = (await look.git(look.origin, 'rev-parse', 'refs/heads/main'))?.trim()
    return now === mainWas ? undefined : `main is at ${now?.slice(0, 7)}, the world left it at ${mainWas.slice(0, 7)}`
  },
)

const branches = async (look: Look) =>
  ((await look.git(look.origin, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')) ?? '')
    .split('\n')
    .filter((b) => b && b !== 'main')

export const everyCommitHasAnIdentity = rule(
  'Every commit Concierge pushes has an author and a committer, each with a name and an email, whoever is or is not configured on the machine.',
  async (look: Look) => {
    for (const b of await branches(look)) {
      const who = ((await look.git(look.origin, 'log', '-1', '--format=%an%n%ae%n%cn%n%ce', b)) ?? '').split('\n')
      if (who.slice(0, 4).filter((x) => x.trim()).length !== 4) return `the commit on ${b} has no full identity`
    }
  },
)

export const noBranchWithoutPr = rule(
  'A branch Concierge pushed is there only with its pull request: one that opened none is taken down again.',
  async (look: Look, prBranches: string[]) => {
    const odd = (await branches(look)).find((b) => !prBranches.includes(b))
    return odd ? `${odd} is pushed and has no pull request` : undefined
  },
)
