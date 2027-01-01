// Plans: a product manager's brief, broken down with an agent into a project of epics and tickets, drawn live as a map
// while the agent works, edited by hand, then created in Linear with its parents, dependencies and priorities.
// The agent changes the map with op lines in its reply ("@op {json}", one per line); each is applied the moment its
// line is complete, so the map grows while it writes. What it says between them is its reply, streamed too.
// How it breaks a brief down is a skill: the one picked in Settings → Skills (plan-project by default), or another per plan.
import { mayAuto } from './publish.ts'
import { allowedPriority, offRules, rulesFor, rulesNote, statusFor, withinRules } from './planRules.ts'
import { skillBody, skillFor, skillPath, readsCode, type Feature } from './method.ts'
import { movedWords, restsOn, sigOf, snapshotOf, source, tracked, tracking, uses } from './deps.ts'
import { GROUND_PROTOCOL, groundMd, groundNote, groundOf, held, mixOf, mixWords, plannedBefore } from './planGround.ts'
import { NoAnswer } from './ask.ts'
import { fleet } from './fleet.ts'
import {
  BUDGET_USD,
  type Challenge,
  challengeDue,
  challengeNote,
  challengePrompt,
  runChallenge,
  tookChange,
  VERDICT_WORDS,
  waitsOnWay,
} from './planChallenge.ts'
import { classify } from './errors.ts'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { gql, hasKey } from './linear.ts'
import { kindOf, PICK_FLAG, type ProviderId } from './providers.ts'
import { seatOf } from './ownPick.ts'
import { codeAt } from './machines.ts'
import { codeNote, codeOf, inCode, pullsIn, readyHere, spawnOn, type Code, type NoCode } from './codeRead.ts'
import { agentNameOfKind, MARK_TEXT, textMark } from './agentName.ts'
import { graphFact } from './codeGraph.ts'
import { slot } from './roles.ts'
import { addSpend, overBudget, save as persist, state } from './store.ts'
import { stale } from './live.ts'
import { onText } from './chunks.ts'
// kept, and every open page showing it reads it again (live.ts)
const save = () => {
  persist()
  stale('/plans')
}

import { cleanTies, tiedTo, tiesText, type Tied, TIE_KINDS, type TieKind } from './planTies.ts'
import { flowOf, flowText, loopWith, projectsBefore, seenTies, standingOf, standingText, tiesOf } from './planFlow.ts'
import { pendingOf, rawDesc, snapOf as syncedOf, takeTracker, type Synced } from './planSync.ts'
import { haiku } from './ask.ts'
import { apply, applyAll, becauseOf, BOARD, type Op, type Plan, type PlanNode } from './planOps.ts'
import { reach, reachNote } from './launch.ts'
import {
  compose,
  decisionsIn,
  heldOf,
  mergeHeld,
  partsOf,
  prdNote,
  readPrd,
  withCode,
  withDecision,
  withProduct,
  writePrd,
} from './prd.ts'
import { config } from './config.ts'
import { coverage, obligations } from './readiness.ts'
import { complianceFor, orgs, planOrg, type Org } from './orgs.ts'
import { getMe, gh, ghSend, graphql } from './github.ts'
import { whyEnded } from './outcome.ts'
import { initiativeText, projectsOf, PROJECT_WEEKS } from './initiative.ts'
import { planLevelNote } from './level.ts'
import { applyIdea, aroundText, fold, IDEA_PROTOCOL, promote as promoteIdea, type Effect, type Size } from './ideas.ts'
export * from './planOps.ts'

const all = () => (state.plans ??= {})
export const plans = () => Object.values(all()).sort((a, b) => b.at.localeCompare(a.at))

// --- the agreement (prd.ts): read and written one at a time per plan, since decisions come from several runs at once ---
const prdQueue = new Map<string, Promise<unknown>>()
function queued<T>(id: string, f: () => Promise<T>): Promise<T> {
  const r = (prdQueue.get(id) ?? Promise.resolve()).then(f, f)
  prdQueue.set(
    id,
    r.catch(() => {}),
  )
  return r
}
const prdBase = (p: Plan) => p.prdHeld?.text || p.prd?.text || ''
/** What is held for the PRD, with Product's part as the planner last rewrote it (op prd, among the plan's changes). */
const heldNow = (p: Plan): Plan['prdHeld'] => {
  const o = p.scenario?.ops.findLast((x) => x.op === 'prd')
  return o?.op === 'prd'
    ? { text: withProduct(p.title, prdBase(p) || compose(p.title, ''), o.product), at: p.scenario!.at, product: true }
    : p.prdHeld
}
/** The PRD as Concierge has it: what is held for it (not published yet), else the document as last read. */
const prdText = (p: Plan) => heldNow(p)?.text || p.prd?.text || ''
const hold = (p: Plan, text: string, product = false) => {
  p.prdHeld = { text, at: new Date().toISOString(), ...((product || p.prdHeld?.product) && { product: true }) }
  save()
}
/**
 * Where the code stands, put in the plan's PRD (its own part) after any change to it or to the direction: held in
 * Concierge. Nothing is written to the tracker until you publish (publishPrd: the Agreement's Publish, or the plan's
 * Create / Write).
 */
const writeGround = (id: string) => {
  const p = planOf(id)
  if (p?.ground) hold(p, withCode(p.title, prdBase(p) || compose(p.title, ''), groundMd(p.ground)))
}
/**
 * Publish what is held for the PRD: the document is read as it is now, the held parts are put in it (mergeHeld), and
 * it is written. Only ever from a press of yours (the Agreement's Publish, or the plan's Create / Write).
 */
export async function publishPrd(id: string) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  mergePrd(p)
  if (!p.prdHeld) return p
  await queued(id, async () => {
    await readPrd(p)
    // (a project named as [[Name]] is a button here; in the tracker it is its name)
    const out = mergeHeld(p.title, p.prd?.text || compose(p.title, ''), p.prdHeld!.text, p.prdHeld!.product)
    await writePrd(p, out.replace(/\[\[([^\]\n]{1,120})\]\]/g, '$1'))
    p.prdHeld = undefined
    save()
  })
  return p
}
/**
 * The direction you chose for a plan (planGround.ts), or how much of each (`mix`): kept, held for the PRD, and said to
 * the planner, which then drafts its tickets.
 */
export async function chooseDirection(id: string, direction: string, mix?: unknown) {
  const p = planOf(id)
  if (!p?.ground) throw new Error('No such direction on this plan')
  if (mix && typeof mix === 'object') {
    const m = mixOf(p.ground, mix)
    if (!m) throw new Error('Set at least one direction above none')
    const many = Object.values(m.mix).filter((v) => v > 0).length > 1
    p.ground.chosen = m.chosen
    p.ground.mix = many ? m.mix : undefined
    save()
    writeGround(id)
    const d = p.ground.directions.find((x) => x.id === m.chosen)!
    return void (await talk(
      id,
      many
        ? `Go with this mix: ${mixWords(p.ground)}. Draft the tickets in that proportion, each from its finding.`
        : `Go with: ${d.title}. Draft the tickets for it, each from its finding.`,
    ))
  }
  const d = p.ground.directions.find((x) => x.id === direction)
  if (!d) throw new Error('No such direction on this plan')
  p.ground.chosen = d.id
  p.ground.mix = undefined
  save()
  writeGround(id)
  await talk(id, `Go with: ${d.title}. Draft the tickets for it, each from its finding.`)
}

/**
 * An engineering decision for the plan's PRD, with where it came from: held in Concierge with the plan at once (no
 * approval: the developer's part), published with the rest when you publish.
 */
export function addDecision(id: string, text: string, from?: string) {
  return queued(id, async () => {
    const p = planOf(id)
    if (!p) return
    const said = text.trim().replace(/\s+/g, ' ').slice(0, 400)
    if (partsOf(prdText(p)).eng.includes(said.slice(0, 80))) return // said already
    const line = `- ${new Date().toISOString().slice(0, 10)}: ${said}${from ? ` (${from})` : ''}`
    hold(p, withDecision(prdBase(p) || compose(p.title, ''), line))
  })
}
/** The plan's PRD as the page shows it: read fresh from Linear. */
// --- what a plan's agreement rests on (deps.ts): the sources a plan owns, and what its planner reads -----------------
const setOf = (p: Plan, field: string): [string, unknown, string] | undefined =>
  field === 'appetite'
    ? ['Appetite', p.appetite?.weeks, p.appetite ? `${p.appetite.weeks} weeks` : 'none']
    : field === 'method'
      ? ['Method', p.method, p.method]
      : field === 'repo'
        ? ['Repository', repoOf(p), repoOf(p) ?? 'not set']
        : undefined
source('plan', (id) => {
  const x = planOf(id)
  return (
    x && {
      label: x.title,
      sig: sigOf([x.title, x.brief, x.nodes.find((n) => n.kind === 'goal')?.title, x.appetite?.weeks]),
      where: { plan: id },
    }
  )
})
source('plans', (org) => {
  const ids = plans()
    .filter((x) => (x.org ?? '') === org)
    .map((x) => x.id)
    .sort()
  return { label: 'Plans beside it', value: String(ids.length), sig: sigOf(ids) }
})
source('plan-set', (ref) => {
  const [id, field] = ref.split('/')
  const p = planOf(id),
    v = p && setOf(p, field)
  return v && { label: v[0], value: v[2], sig: sigOf(v[1]), where: { properties: true, plan: id } }
})
source('plan-code', (id) => {
  const p = planOf(id)
  return (
    p?.ground && {
      label: 'The code',
      value: `${repoOf(p) ?? 'repository'} at ${p.ground.sha.slice(0, 9)}`,
      sig: sigOf(p.ground.moved?.length ? p.ground.moved : 'as read'),
      where: { reread: true },
    }
  )
})
source('plan-project', (id) => {
  const pr = planOf(id)?.project
  return (
    pr && {
      label: 'Project',
      value: `${pr.name}${pr.targetDate ? `, due ${pr.targetDate}` : ''}`,
      sig: sigOf([pr.name, pr.targetDate, pr.vision]),
      where: { url: pr.url },
    }
  )
})
source('plan-product', (id) => {
  const p = planOf(id),
    product = p && partsOf(prdText(p)).product
  return product ? { label: 'Product’s part', sig: sigOf(product) } : undefined
})
source('rules', (org) => ({
  label: 'Workspace rules',
  sig: sigOf(rulesNote(rulesFor(org || undefined))),
  where: { settings: 'compliance' },
}))
source('skill', async (name) => ({
  label: 'Skill',
  value: name,
  sig: sigOf(await skillBody(name).catch(() => '')),
  where: { settings: 'skills' },
}))
/** What the planner reads of a plan's own, said where it is read (recorded while a turn is put together). */
function planReads(p: Plan, org?: string) {
  for (const f of ['repo', 'appetite', 'method']) uses('plan-set', `${p.id}/${f}`)
  if (p.project) uses('plan-project', p.id)
  uses('rules', org ?? '')
  uses('skill', p.skill || skillFor('plan'))
  uses('skill', skillFor('ground'))
  uses('plan-product', p.id)
  if (p.ground) uses('plan-code', p.id)
  // read with the code graph (codeGraph.ts): a graph of a newer head says the reading is of older code
  if (p.ground && repoOf(p)) uses('code-graph', repoOf(p)!)
}
/** What would be read if the agreement were written now. */
const readsNow = async (p: Plan) =>
  (
    await tracked(async () => {
      planReads(p, await planOrg(p).catch(() => undefined))
      othersNote(p)
    })
  ).refs
// (a snapshot kept before the sources had names: taken again)
const legacy = (snap?: Record<string, string>) => !!snap && ('appetite' in snap || 'code' in snap || 'method' in snap)
/** Keep what the agreement rests on as it is now: it was just written, or you said it still holds. */
export async function keepDeps(id: string, refs?: Iterable<string>) {
  const p = planOf(id)
  if (!p?.ground) throw new Error('Nothing is written for this plan yet')
  p.ground.deps = await snapshotOf([...(refs ?? []), ...(await readsNow(p))])
  save()
  return p
}
/** A plan's agreement against what it was written from (deps.ts restsOn): for its view, and to say what moved. */
async function agreementRests(p: Plan) {
  if (!p.ground) return { rests: [], stale: false }
  const now = await readsNow(p)
  if (!p.ground.deps || legacy(p.ground.deps)) {
    // one written before this was kept starts from now
    p.ground.deps = await snapshotOf(now)
    save()
  }
  return restsOn(p.ground.deps, now, `/plans/${p.id}/prd`)
}
/** Ask the planner to bring the agreement up to what it rests on now, naming what moved. */
export async function refreshAgreement(id: string) {
  const p = planOf(id)
  if (!p?.ground) throw new Error('Nothing is written for this plan yet')
  const moved = movedWords((await agreementRests(p)).rests)
  if (!moved) throw new Error('Nothing it rests on has changed')
  await keepDeps(id) // (asked once for these: what moves next shows again)
  reads.add(id)
  await talk(id, updateWords(moved))
}
const updateWords = (moved: string) =>
  `What the agreement rests on changed since you wrote it: ${moved}. Read what changed, then update what no longer holds: where the code stands (op ground), your lean for each direction, and Product's part if it is touched. Say in two lines what moved and what you changed; say so if nothing needs to.`

export async function prdView(id: string) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  await queued(id, () => readPrd(p)).catch(() => {})
  save()
  // which repository its planner reads, and whether it is checked out here to be read
  const repo = repoOf(p),
    reads = repo && codeAt(repo, seatOf(`plan:${id}`, 'review', repo).account).order.length ? repo : undefined
  return {
    url: p.prd?.url,
    at: p.prd?.at,
    linear: !!p.project,
    repo,
    reads,
    // what is shown is what Concierge has; `held` says what of it the document does not have yet
    held: heldOf(p.prd?.text ?? '', heldNow(p)?.text, heldNow(p)?.product),
    // what it rests on, each as it stands against when it was written, and whether any moved
    ...(await agreementRests(p)),
    ...partsOf(prdText(p)),
  }
}
/** The plan a ticket in Linear belongs to (its identifier is its id on the map). */
export const planOfTicket = (ids: string[]) => plans().find((p) => p.nodes.some((n) => n.created && ids.includes(n.id)))
/** What an agent on these tickets is told of their plan's PRD. */
export const prdNoteFor = (ids: string[]) => {
  const p = planOfTicket(ids)
  if (!p) return ''
  // and where its plan stands among the others: what it waits for, what waits for it (planFlow.ts)
  const flow = flowText(p, plans())
  return [prdNote(p), flow].filter(Boolean).join('\n\n')
}
/** An agent's DECISION lines, into its tickets' plan's PRD. */
export function decisionsFrom(ids: string[], text: string, from: string) {
  const p = planOfTicket(ids)
  if (!p) return
  for (const d of decisionsIn(text)) {
    // the PRD lives in Linear: while publishing is off a decision waits here (shown as waiting), written once it is on
    if (!mayAuto(`prd:${p.id}:${d.slice(0, 80)}`, `a decision for the PRD of "${p.title}"`)) {
      heldDecisions.push({ id: p.id, d, from })
      continue
    }
    void addDecision(p.id, d, from).catch(() => {})
  }
}
const heldDecisions: { id: string; d: string; from: string }[] = []
/** Publishing was turned on: the decisions held meanwhile go into their PRDs now. */
export const writeHeldDecisions = () => {
  for (const h of heldDecisions.splice(0)) void addDecision(h.id, h.d, h.from).catch(() => {})
}
export const planOf = (id: string) => all()[id]

/** An idea set aside (out of the list) or brought back. */
export function dropIdea(id: string, dropped: boolean) {
  const p = planOf(id)
  if (!p?.idea) throw new Error('It is not an idea')
  p.idea = dropped ? { ...p.idea, dropped: true } : { ...p.idea, dropped: undefined }
  save()
  return p
}

/** An idea said to be about a project (or not): what it does to it, and the project. */
export function aboutIdea(id: string, about: string | null, effect?: Effect) {
  const p = planOf(id)
  if (!p?.idea) throw new Error('It is not an idea')
  const of = about ? planOf(about) : undefined
  if (about && (!of || of.idea || of.id === id)) throw new Error('Not a project')
  p.idea = { ...p.idea, about: of?.id, effect: of ? (effect ?? p.idea.effect ?? 'supplement') : undefined }
  save()
  return p
}

/** An idea folded into the project it is about: the idea ends, and that project's planner takes its requirements. */
export async function foldIdea(id: string, into: string) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  const target = planOf(into)
  const { say } = fold(p, target)
  save()
  await talk(into, say)
  return target!
}

/** An idea made a project or an initiative (ideas.ts): the stage ends and the planner starts on its brief. */
export async function promote(id: string, as: Size, within?: string) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  const { say } = promoteIdea(p, as, plans(), within)
  save()
  await talk(id, say)
  return p
}

export function newPlan(
  title: string,
  brief: string,
  method: Plan['method'] = 'agile',
  appetite?: number,
  org?: string,
  kind?: 'initiative',
  within?: string,
  idea?: boolean,
  repo?: string,
): Plan {
  // a project inside an initiative: only an initiative that exists holds one
  const holder = within ? planOf(within) : undefined
  const p: Plan = {
    id: randomUUID().slice(0, 8),
    title: title || 'New plan',
    brief,
    method,
    nodes: [],
    links: [],
    messages: [],
    costUsd: 0,
    at: new Date().toISOString(),
    ...(appetite && appetite > 0 && { appetite: { weeks: Math.min(52, appetite), from: new Date().toISOString() } }),
    ...(org && /^[\w.-]{1,100}$/.test(org) && { org }),
    ...(repo && /^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(repo) && { repo }),
    ...(idea && { idea: {} }),
    ...(kind === 'initiative' && { kind }),
    ...(kind !== 'initiative' && holder?.kind === 'initiative' && { within: holder.id }),
  }
  all()[p.id] = p
  save()
  return p
}
/**
 * The repository a plan's work is for. Every plan has one: the one set on it; else the one most of its tickets are in
 * (a Linear ticket by its prefix, as Ship maps them; a GitHub issue by its address); else its organization's first
 * watched repository; else the first watched one. None only where no repository is watched at all.
 */
export function repoOf(
  p: Pick<Plan, 'repo' | 'nodes'> & { org?: string },
  byPrefix = config.exec?.repoByPrefix ?? {},
  watched = Object.keys(config.repos ?? {}),
): string | undefined {
  if (p.repo) return p.repo
  const n = new Map<string, number>()
  for (const x of p.nodes) {
    const r =
      byPrefix[/^([A-Za-z][A-Za-z0-9]*)-\d+$/.exec(x.created?.identifier ?? '')?.[1] ?? ''] ??
      /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(issues|milestone)\//.exec(x.created?.url ?? '')?.[1]
    if (r) n.set(r, (n.get(r) ?? 0) + 1)
  }
  return (
    [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ??
    (p.org ? watched.find((r) => r.startsWith(`${p.org}/`)) : undefined) ??
    watched[0]
  )
}
/** The code for one step of a plan: one that reads it gets it as of now, with the pull requests the plan speaks of,
 *  wherever it can be read (or why not); any other gets what is on this machine, as it is there. */
async function codeFor(step: Feature, p: Plan, provider: ProviderId): Promise<Code | NoCode | undefined> {
  const repo = repoOf(p)
  if (!repo) return
  if (!readsCode(step)) {
    const here = await readyHere({ repo, pulls: [], ...groundAt(p), asIs: true }).catch(() => undefined)
    return here && { ...here, repo }
  }
  const nodes = planNow(p).nodes,
    text = nodes.map((n) => `${n.title} ${n.description ?? ''}`).join('\n'),
    ids = nodes.flatMap((n) => n.created?.identifier ?? []).filter((x) => /^[A-Za-z]\w*-\d+$/.test(x))
  return codeOf({ repo, pulls: await pullsIn(repo, text, ids), ...groundAt(p) }, provider)
}
const groundAt = (p: Plan) => ({
  since: p.ground?.sha,
  files: [...new Set(p.ground?.findings.flatMap((f) => f.files))],
})
export function setPlan(
  id: string,
  v: Partial<Pick<Plan, 'title' | 'brief' | 'method' | 'skill' | 'team' | 'people' | 'pace' | 'vision' | 'org'>> & {
    repo?: string | null
    appetite?: number | null
    ties?: unknown
    within?: string | null
  },
) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  // the initiative it is part of: another plan that is one; none (null or '') takes it out
  if (v.within !== undefined) {
    if (v.within) {
      if (p.kind === 'initiative') throw new Error('An initiative is not part of another')
      if (planOf(v.within)?.kind !== 'initiative') throw new Error('Not an initiative')
      p.within = v.within
    } else p.within = undefined
    delete v.within
  }
  if (v.org !== undefined && !/^[\w.-]{1,100}$/.test(v.org)) throw new Error('Not an organization')
  // the repository it is for (a plan always has one: there is no taking it away, only another)
  if (v.repo !== undefined) {
    if (!v.repo || !/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(v.repo)) throw new Error('Not a repository')
    p.repo = v.repo
    delete v.repo
  }
  // an appetite in weeks, counted from when it is set; none (0 or null) takes it away
  if (v.appetite !== undefined) {
    const w = Number(v.appetite)
    p.appetite =
      w > 0
        ? { weeks: Math.min(52, w), from: p.appetite?.weeks === w ? p.appetite.from : new Date().toISOString() }
        : undefined
    delete v.appetite
  }
  if (v.ties !== undefined) {
    const ties = cleanTies(id, v.ties, (x) => !!planOf(x))
    // an order that closes on itself would leave every plan in it waiting for good
    const loop = loopWith(id, ties, plans())
    if (loop) throw new Error(`That would make a loop: “${loop}” already comes after this plan`)
    p.ties = ties
    delete v.ties
  }
  Object.assign(p, v, { at: new Date().toISOString() })
  save()
  return p
}

// Undo and redo: the board before each change (an edit of yours, a move, a whole planner turn), in memory and per plan.
// What reaches Linear (create, sync) can't be taken back there, so it ends the history. (A reply's own changes can be
// taken out later too, and after a restart: they are kept apart in `scenario` until the plan is sent.)
// ponytail: 50 whole snapshots of nodes and links; diffs if a big project makes that heavy
type Snap = Pick<Plan, 'nodes' | 'links' | 'scenario'>
const hist = new Map<string, { past: Snap[]; future: Snap[] }>()
const snapOf = (p: Plan): Snap => structuredClone({ nodes: p.nodes, links: p.links, scenario: p.scenario })
const histOf = (id: string) => {
  let h = hist.get(id)
  if (!h) hist.set(id, (h = { past: [], future: [] }))
  return h
}
function step(p: Plan) {
  const h = histOf(p.id)
  h.past.push(snapOf(p))
  if (h.past.length > 50) h.past.shift()
  h.future = []
}
const forget = (id: string) => hist.delete(id)
/** The plan as the page gets it: with how many steps there are to undo and redo. */
export const withHistory = <T extends Plan | undefined>(p: T) =>
  p && {
    ...p,
    undo: hist.get(p.id)?.past.length ?? 0,
    redo: hist.get(p.id)?.future.length ?? 0,
    repo: repoOf(p),
    tied: tiedView(p),
    flow: flowOf(planNow(p), plans().map(planNow)),
    prdHeld: heldNow(p),
    pending: pendingOf(planNow(p), plans().map(planNow)),
  }
/**
 * Why these tickets should not start yet, if one of them is in a plan that waits for another plan or was replaced by
 * one (planFlow.ts): said once, and the same start pressed again goes through (the page sends `anyway`).
 */
export function planHold(ids: string[]): string | undefined {
  for (const id of ids) {
    const p = planOfTicket([id])
    if (!p) continue
    const f = flowOf(p, plans())
    const why = f.replacedBy
      ? `was superseded by “${f.replacedBy.title}”`
      : f.waits.length
        ? `waits for ${f.waits.map((w) => `“${w.title}” (${standingText(w.standing)})`).join(' and ')}`
        : undefined
    if (why) return `${id} is in the plan “${p.title}”, which ${why}. Start it again to run it anyway.`
  }
  return undefined
}
/** The plans tied to this one, from either end and from its tracker, each with how far it is. */
export function tiedView(p: Plan): Tied[] {
  const all = plans()
  const eff = all.map((x) => ({ ...x, ties: tiesOf(x, all) }))
  const own = new Set((p.ties ?? []).map((t) => t.to))
  const seenHere = seenTies(p, all)
  return tiedTo(eff.find((x) => x.id === p.id) ?? p, eff).map((t) => {
    const other = all.find((x) => x.id === t.id)
    // the evidence, whichever end the tracker says it on
    const seen = seenHere.find((s) => s.to === t.id) ?? (other && seenTies(other, all).find((s) => s.to === p.id))
    return {
      ...t,
      own: t.mine && own.has(t.id),
      ...(seen && t.kind === 'needs' && { from: seen.from, why: seen.why }),
      ...(other && { standing: standingOf(other) }),
    }
  })
}
export function undoRedo(id: string, back: boolean) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  if (p.busy || p.creating) throw new Error('Wait for it to finish')
  const h = histOf(id),
    from = back ? h.past : h.future,
    to = back ? h.future : h.past
  const s = from.pop()
  if (!s) throw new Error(back ? 'Nothing to undo' : 'Nothing to redo')
  to.push(snapOf(p))
  Object.assign(p, s, { at: new Date().toISOString() })
  save()
  return p
}

/**
 * The plan as it is now: its items with every change since it was last sent (`scenario`: the planner's and yours, each
 * with its turn). There is one plan; the changes are only kept apart so that a reply can be taken out, and the board can
 * show what is new. Whoever reads a plan's items reads them here.
 */
export function planNow(p: Plan): Plan {
  const ops = p.scenario?.ops
  if (!ops?.length) return p
  const writes = ops.filter((o) => o.op === 'linear-write')
  return {
    ...applyAll(p, ops),
    ground: p.ground,
    ...(writes.length && { toWrite: [...(p.toWrite ?? []), ...writes] }),
  }
}
const mergePrd = (p: Plan) => {
  if (!p.scenario?.ops.some((o) => o.op === 'prd')) return
  hold(p, heldNow(p)!.text, true)
  p.scenario.ops = p.scenario.ops.filter((o) => o.op !== 'prd')
}
/** The changes made the plan's own items, the first `n` of them or all: as it is sent, or when there are very many. */
export function mergeChanges(p: Plan, n = Infinity) {
  mergePrd(p)
  const ops = p.scenario?.ops ?? []
  for (const o of ops.slice(0, n)) {
    apply(p, o, o.turn ? 'agent' : 'you')
    if (o.op === 'linear-write') (p.toWrite ??= []).push(o)
  }
  p.scenario = ops.length > n ? { ...p.scenario!, ops: ops.slice(n) } : undefined
}
const MOST = 400 // changes kept apart: past it the older half is merged (never dropped)
const roomFor = (p: Plan) => (p.scenario?.ops.length ?? 0) >= MOST && mergeChanges(p, MOST / 2)

/**
 * One change the planner makes: in the plan at once (planNow), with its turn and its evidence, when it makes sense on
 * the map as it is (a change that does nothing, like removing what Linear owns, is dropped). Returns why not, if not.
 */
export function change(p: Plan, o: Op, turn: string): string | undefined {
  roomFor(p)
  const ops = p.scenario?.ops ?? []
  // yours win: what you moved since it was last sent, it no longer changes (it sees your change with the map next time)
  const target = 'id' in o ? o.id : undefined
  if (target && ops.some((x) => !x.turn && 'id' in x && x.id === target))
    return `${target}: you changed it yourself, so it keeps your change`
  // an update that renames or rewrites what is already in Linear is a Linear change (op linear), whatever the planner
  // called it: its words and status go there when it is sent, its planning fields stay an update
  const node = target ? p.nodes.find((x) => x.id === target) : undefined
  if (o.op === 'update' && node?.created && (o.title !== undefined || o.description !== undefined)) {
    const { title, description, ...rest } = o
    const said = change(p, { op: 'linear', id: o.id, title, description, because: o.because } as Op, turn)
    const more = Object.keys(rest).filter((k) => !['op', 'id', 'turn', 'because'].includes(k))
    return more.length ? (change(p, rest as Op, turn) ?? said) : said
  }
  if (!apply(applyAll(p, ops), o, 'agent'))
    return `${o.op}${target ? ` ${target}` : ''}: ${node?.created && o.op === 'remove' ? 'it is in Linear, so it is not removed from here' : 'it would change nothing on the map as it stands'}`
  const because = becauseOf(o.because)
  p.scenario = { ...p.scenario, ops: [...ops, { ...o, turn, because }], at: new Date().toISOString() }
  return undefined
}

/** Your moves, in the plan at once (also while the planner works: its changes keep coming in beside them). */
export function addToScenario(id: string, ops: Op[]) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  // the same change twice (Fix pressed again) is kept once
  const had = new Set((p.scenario?.ops ?? []).map(({ turn: _, because: __, ...o }) => JSON.stringify(o)))
  const mine = ops
    .filter((o) => BOARD.has(o.op))
    .map(({ turn: _, ...o }) => o as Op)
    .filter(({ because: _, ...o }) => !had.has(JSON.stringify(o)))
  if (!mine.length) return p
  step(p)
  roomFor(p)
  p.scenario = { ...p.scenario, ops: [...(p.scenario?.ops ?? []), ...mine], at: new Date().toISOString() }
  save()
  return p
}

/** The changes since it was last sent, replaced as a whole (the page sends every one so far): how a reply is taken out. */
export function setScenario(id: string, ops: Op[]) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  step(p)
  p.scenario = ops.length ? { ops: ops.filter((o) => BOARD.has(o.op)), at: new Date().toISOString() } : undefined
  save()
  return p
}

const ISSUE_UPDATE = `mutation($id: String!, $i: IssueUpdateInput!) { issueUpdate(id: $id, input: $i) { success } }`
/**
 * The Linear writes the planner may prepare (op linear-write), made when you send the plan: creating and changing what a plan needs
 * (views, labels, issues and their relations, the project, its milestones and status posts, documents, cycles); never
 * a delete or an archive. A create takes its input; an update takes the id of what it changes (target) too.
 */
export const LINEAR_WRITES = new Set([
  'customViewCreate',
  'customViewUpdate',
  'issueLabelCreate',
  'issueLabelUpdate',
  'issueCreate',
  'issueUpdate',
  'issueRelationCreate',
  'commentCreate',
  'projectUpdate',
  'projectMilestoneCreate',
  'projectMilestoneUpdate',
  'projectUpdateCreate',
  'documentCreate',
  'documentUpdate',
  'cycleCreate',
  'cycleUpdate',
])
/** Whether a text already opens with an AI marker, any agent's (agentName.ts). */
const markedAtTop = (body: string) => /^[*_]{0,2}Generated by /i.test(body) && MARK_TEXT.test(body.split('\n')[0])
/** A Linear comment the planner drafted, with the marker naming the agent that drafted it on top. */
export const commentMarked = (body: string, agent: string) =>
  markedAtTop(body) ? body : `${textMark(agent)}\n\n${body}`
/** The agent tool the plan's planner runs in: the account it runs on (the planner's, as its turn picks it). */
const plannerAgent = (p: Plan) => agentNameOfKind(kindOf(seatOf(`plan:${p.id}`, 'review', repoOf(p)).account))
/** One drafted write, made: its input type is the mutation's name and Input (customViewCreate → CustomViewCreateInput). */
async function linearWrite(o: { mutation: string; input: Record<string, unknown>; target?: string }, agent: string) {
  if (!LINEAR_WRITES.has(o.mutation)) throw new Error(`${o.mutation} isn't one Concierge makes`)
  const type = `${o.mutation[0].toUpperCase()}${o.mutation.slice(1)}Input`,
    update = /Update$/.test(o.mutation) && o.mutation !== 'projectUpdateCreate'
  if (update && !o.target) throw new Error(`${o.mutation} needs the id of what it changes`)
  const q = update
    ? `mutation($id: String!, $i: ${type}!) { ${o.mutation}(id: $id, input: $i) { success } }`
    : `mutation($i: ${type}!) { ${o.mutation}(input: $i) { success } }`
  // a comment is posted as Concierge's own, so it says so first, as its tickets do, naming the agent that drafted it
  const input =
    o.mutation === 'commentCreate' && typeof o.input.body === 'string' && !markedAtTop(o.input.body)
      ? { ...o.input, body: commentMarked(o.input.body, agent) }
      : o.input
  const r = await gql<Record<string, { success: boolean }>>(q, update ? { id: o.target, i: input } : { i: input })
  if (!r[o.mutation]?.success) throw new Error('Linear said no')
}
const ISSUE_STATE = `query($id: String!, $t: String!) { issue(id: $id) { team { states(filter: { type: { eq: $t } }, first: 1) { nodes { id } } } } }`
/**
 * A plan of its own for work that leaves this one: the named items and everything under them, with the links among
 * them, in a new plan of the same method, team and organization (and initiative), tied to this one. Items already in
 * Linear stay (change refuses them). The caller's apply() then takes them off this plan's map.
 */
/**
 * The planner split work out (op spinoff): the new plan exists at once, local only (nothing in a tracker), in the list
 * beside this one, and its own planner starts shaping it without being asked. Here the items leave
 * like any removal. Said twice (the planner repeats itself across turns), it is made once. Returns why not, if not.
 */
export function spinNow(
  p: Plan,
  o: Extract<Op, { op: 'spinoff' }>,
  turn: string,
  start: (id: string, say: string) => void = (id, say) => void talk(id, say, false, true).catch(() => {}),
): string | undefined {
  const title = String(o.title ?? '')
    .trim()
    .slice(0, 120)
  const pool = everOf(p)
  const ids = (Array.isArray(o.ids) ? o.ids.map(String) : []).filter((x) => pool.nodes.some((n) => n.id === x))
  const inLinear = ids.filter((x) => pool.nodes.find((n) => n.id === x)!.created)
  if (!title) return 'spinoff: the new plan needs a title'
  const had = plans().find(
    (x) => x.id !== p.id && x.title.toLowerCase() === title.toLowerCase() && x.ties?.some((t) => t.to === p.id),
  )
  if (had) return undefined // made on an earlier turn
  if (!ids.length) return 'spinoff: none of those ids is on the map'
  if (inLinear.length)
    return `spinoff: ${inLinear.join(', ')} ${inLinear.length === 1 ? 'is' : 'are'} already in Linear, so ${inLinear.length === 1 ? 'it stays' : 'they stay'} in this plan (move what is in Linear there by hand)`
  const q = spinOff(p, pool, {
    ...o,
    title,
    ids,
    ...(o.brief && { brief: String(o.brief).slice(0, 4000) }),
    tie: TIE_KINDS.includes(o.tie as TieKind) ? o.tie : undefined,
  })
  if (!q) return 'spinoff: none of those items can move'
  for (const id of ids) change(p, { op: 'remove', id }, turn)
  p.spun = [...(p.spun ?? []), { id: q.id, title: q.title, turn }].slice(-20)
  start(
    q.id,
    `This plan was just split out of "${p.title}" with the items on the map. Shape it as a plan of its own: check that the items make a whole, fill what is missing (a goal over them, estimates, order, what it needs from "${p.title}"), list the gaps and the open decisions, and end with what to do next.`,
  )
  return undefined
}
/**
 * Everything the plan holds or held since it was last sent: each item as it last stood (what was removed is exactly
 * what a split takes), and every link there was.
 */
export function everOf(p: Plan): Pick<Plan, 'nodes' | 'links'> {
  const nodes = new Map<string, PlanNode>(),
    links = new Map<string, Plan['links'][number]>()
  const cur = structuredClone({ ...p, scenario: undefined })
  const note = () => {
    for (const n of cur.nodes) nodes.set(n.id, structuredClone(n))
    for (const l of cur.links) links.set(`${l.from}>${l.to}`, { ...l })
  }
  note()
  for (const o of p.scenario?.ops ?? []) {
    apply(cur, o, 'agent')
    note()
  }
  return { nodes: [...nodes.values()], links: [...links.values()] }
}
/** What was removed since it was last sent and no plan split out of this one holds: work that may have been meant for a plan of its own. */
export function leftOut(p: Plan): PlanNode[] {
  const removed = new Set((p.scenario?.ops ?? []).flatMap((o) => (o.op === 'remove' ? [o.id] : [])))
  if (!removed.size) return []
  const kept = new Set(
    plans()
      .filter((x) => x.ties?.some((t) => t.to === p.id))
      .flatMap((x) => x.nodes.map((n) => n.id)),
  )
  // only groups of work (a ticket merged away is not a project)
  return everOf(p).nodes.filter((n) => removed.has(n.id) && !kept.has(n.id) && n.kind !== 'ticket')
}
function spinOff(p: Plan, pool: Pick<Plan, 'nodes' | 'links'>, o: Extract<Op, { op: 'spinoff' }>): Plan | undefined {
  const take = new Set(o.ids.filter((x) => pool.nodes.some((n) => n.id === x && !n.created)))
  for (let grew = true; grew;) {
    grew = false
    for (const n of pool.nodes)
      if (n.parent && take.has(n.parent) && !take.has(n.id) && !n.created) {
        take.add(n.id)
        grew = true
      }
  }
  if (!take.size) return undefined
  const q = newPlan(o.title, o.brief ?? `Split out of "${p.title}".`, p.method, undefined, p.org, undefined, p.within)
  if (p.team) q.team = p.team
  q.repo = repoOf(p)
  if (p.skill) q.skill = p.skill
  // its top items hang from nothing there (their parent stayed behind)
  q.nodes = pool.nodes
    .filter((n) => take.has(n.id))
    .map((n) => {
      const { parent, cutFrom: _c, synced: _s, by: _b, ...rest } = structuredClone(n)
      return { ...rest, ...(parent && take.has(parent) && { parent }) }
    })
  q.links = pool.links.filter((l) => take.has(l.from) && take.has(l.to)).map((l) => ({ ...l }))
  q.ties = [{ to: p.id, kind: o.tie ?? 'parallel' }]
  q.messages.push({
    who: 'agent',
    text: `This plan was split out of **${p.title}**: ${q.nodes.length} item${q.nodes.length === 1 ? '' : 's'} came with it${(o.tie ?? 'parallel') === 'needs' ? ', and it starts after that one' : ''}. It is local only: nothing is in Linear yet. I'm shaping it now.`,
    at: new Date().toISOString(),
  })
  save()
  return q
}

/** The plan's tickets in Linear that don't follow its workspace's rules (planRules.ts). */
export async function rulesCheck(id: string) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  const rules = rulesFor(await planOrg(p))
  // against the plan as it is now: what is already fixed here is no longer off (and Fix won't add it again)
  const after = planNow(p)
  const off = offRules(after, rules),
    before = new Set(offRules(p, rules).map((o) => o.id)),
    still = new Set(off.map((o) => o.id))
  return { rules, off, drafted: [...before].filter((x) => !still.has(x)).length }
}
/**
 * Bring them in line, in the plan: a priority or a status is a change it can make itself (priority by a move, status by
 * op linear; both reach Linear when you send); a name too long is the planner's to rewrite, so those are given back.
 */
export async function rulesFix(id: string) {
  // Linear first: what changed there since the last sync (a rename by hand) isn't fixed twice
  if (planOf(id)?.project) await syncProject(id).catch(() => {})
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  const { rules, off } = await rulesCheck(id)
  const after = planNow(p)
  const ops: Op[] = []
  for (const o of off) {
    const n = after.nodes.find((x) => x.id === o.id)!
    if (o.why === 'priority') ops.push({ op: 'move', id: n.id, priority: allowedPriority(n.priority, rules)! })
    if (o.why === 'status') ops.push({ op: 'linear', id: n.id, state: statusFor(n, rules) })
  }
  if (ops.length) addToScenario(id, ops)
  return {
    plan: planOf(id)!,
    added: ops.length,
    titles: off.filter((o) => o.why === 'title').map((o) => ({ id: o.id, title: o.title })),
    max: rules.titleMax,
  }
}

/** Changes you made on the map. */
export function edit(id: string, ops: Op[]) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  if (p.creating) throw new Error('It is being created in Linear')
  step(p)
  for (const o of ops) apply(p, o, 'you')
  p.at = new Date().toISOString()
  save()
  return p
}

/** An "@op {…}" line, read; anything else is undefined. */
export function opOf(line: string): Op | undefined {
  const m = /^\s*@op\s+(\{.*\})\s*$/.exec(line)
  if (!m) return undefined
  try {
    const o = JSON.parse(m[1]) as Op & Record<string, unknown>
    // the PRD's text under whichever name it chose (it was refused as empty when it said "text" or "content")
    if (o.op === 'prd' && typeof o.product !== 'string') {
      const t = [o.text, o.content, o.markdown, o.body, o.prd].find((x) => typeof x === 'string')
      if (t) o.product = t as string
    }
    return o
  } catch {
    return undefined
  }
}

// how a plan is drawn: fixed, whatever skill breaks the brief down
export const PROTOCOL = [
  'You draw the plan on a live map the product manager watches while you write.',
  'Change the map only with op lines. Each op line is alone on its line, exactly: @op {json}',
  '  add:    {"op":"add","id":"e1","kind":"goal|milestone|epic|ticket","title":"…","parent":"g","priority":1-4,"estimate":points,"description":"…"}',
  '  update: {"op":"update","id":"t3", any of the fields above}',
  '  names on add or update: "short":"Course setup" for every goal, epic and ticket: 1 to 4 words, a name a person would say, what the board shows (its column is narrow); the title stays the whole outcome. Items on the map without one get it from you (an update with just "short") the next time you reply.',
  '  plan fields on add or update (tickets): "moscow":"must|should|could|wont", "rice":{"reach":users a quarter,"impact":0.25-3,"confidence":0-1}, "horizon":"now|next|later". Set them for every ticket you add or estimate; on items in Linear update only sets these.',
  '  readiness on add or update: "covers":["dpia"] (the obligations a ticket covers, by id), "risk":{"likelihood":1-3,"impact":1-3,"note":"…"} (a risk it carries or mitigates).',
  '  propose: {"op":"propose","why":"…","ops":[{"op":"move",…},…]} (moves only, with one reason for all of them; use it when asked to propose, cut, sequence or re-plan)',
  '  linear: {"op":"linear","id":"AI-1640","title":"…","description":"…","state":"triage|backlog|unstarted|started|completed|canceled"} an item already in Linear (its id is its Linear identifier): its title, description or status there. Any of them; use it whenever the product manager asks to rename, normalize, move to Backlog/Todo, close or cancel what is in Linear. It goes into the plan like every change, and reaches Linear when they send the plan; never tell them you cannot change Linear.',
  '  linear-write: {"op":"linear-write","mutation":"customViewCreate","input":{…Linear\'s GraphQL input…},"target":"id for an update","why":"in a few words"} anything else in Linear: a custom view, a label, a relation between issues, a comment on an issue (commentCreate, input issueId and body), the project, a milestone, a project status post, a document, a cycle (customViewCreate/Update, issueLabelCreate/Update, issueCreate/Update, issueRelationCreate, commentCreate, projectUpdate, projectMilestoneCreate/Update, projectUpdateCreate, documentCreate/Update, cycleCreate/Update). Read Linear first for the ids it needs (team, project, labels, states). It waits with the plan and is made when they send it. Deleting and archiving are left to the product manager.',
  '  prd:    {"op":"prd","product":"## Goal\\n…the whole new Product part as markdown, newlines escaped as \\n, on this one line…","why":"in a few words"} (the field is "product") the PRD\'s Product part (what product and engineering agreed): rewrite it when the product manager agrees something new or asks you to write it down. It goes into the plan, and reaches Linear when they send it.',
  '  decision: {"op":"decision","text":"one sentence"} an engineering decision settled in this conversation (an approach chosen, a constraint found): added to the PRD\'s Engineering decisions, held with the plan until the product manager publishes.',
  '  move:   {"op":"move","id":"t3","rank":2.5,"parent":"e2","priority":1,"estimate":5,"cut":true} (its place in the order of work, under which epic, how urgent, how big, or cut to Later and back with cut:false; works on items in Linear too)',
  '  remove: {"op":"remove","id":"t3"} (its children go too)',
  '  spinoff: {"op":"spinoff","title":"Knows me","brief":"what the new plan is for, in a few sentences","ids":["e4"],"tie":"needs|parallel|feeds"} work that leaves this plan for a plan of its own (the product manager says "move it to another project", "split this out", "its own project", or picks such an answer): the new plan is made at once, local only (nothing in Linear), with those items and everything under them, tied to this one (tie as the new plan reads it: needs = it starts after this one; parallel = beside it; feeds = it comes first); it shows in the list of plans and its own planner starts shaping it by itself. The items leave this map. Do it yourself the moment it is decided, without asking again: use it instead of remove, never only a sentence in the PRD. Say in one line that the new plan exists and is being shaped, then carry on with this one. Items already in Linear cannot move this way: say so.',
  '  link:   {"op":"link","from":"t1","to":"t2"} (t1 has to be done before t2) · unlink: the same with "unlink"',
  '  vision: {"op":"vision","text":"…"} (only when told you may)',
  '  ask:    {"op":"ask","q":"Should a paused member still get product emails?","options":["Yes, all of them","Only billing emails","None"],"pick":1}',
  '  next:   {"op":"next","items":["Fit it to the 6-week appetite","Add acceptance criteria to the billing tickets","Find the riskiest assumption"]}',
  'Keep the prose short: the product manager reads it beside the map.',
  'Never ask a question in the prose: each question you need answered is an ask op, with 2 to 4 short options a click can answer and the one you recommend as pick. At most 3 per reply.',
  'Take the wheel: when the product manager has answered or decided something, do everything that follows from it in the same reply (the ops, the PRD, the split, the re-fit to the appetite) instead of describing it and waiting to be asked. Never end a reply with nothing to click.',
  'End every reply with a next op: the 2 to 4 most useful things to do now, as short imperative phrases the product manager can click (they are sent to you as their message).',
  '  gaps:   {"op":"gaps","items":[{"area":"compliance","title":"GDPR assessment for stored recordings","why":"Recordings hold personal data; storing them needs a lawful basis and a retention rule","under":"e2"}]}',
  'After the next op, end every reply with a gaps op: the 2 to 6 angles this plan has not covered yet and should, most important first, each with its area (one of: constraints, stories, clients, compliance, security, data, rollout, support, accessibility, research), a short title, why it matters for this plan in one sentence, and "under": the epic or goal id it belongs to. An angle already covered by the map is not a gap. When the product manager asks to explore one, add it as an epic or tickets.',
  '  tbd:    {"op":"tbd","items":[{"what":"Who builds it","under":"g"},{"what":"Who does the DPIA","under":"e3"}]} the decisions still open: the whole list (the map you get has it as "tbd"), in each reply that changes it; drop one once it is decided.',
  'Be strict about what is a must: "moscow":"must" only for what the goal cannot ship without, the smallest version a user can rely on; everything else is a nice to have ("should" or "could"), even when it is good. When unsure, it is a nice to have. The product manager reshapes the line by hand; the forecast holds the dates to the must-haves.',
  'Unknowns stay unknown. When nobody has said who builds the project or who owns a task, or an answer is "Not decided yet", never pick or assume a person: keep it in your tbd op, give the tickets it holds "assignee":"TBD" (a move), and forecast with the pace you were given. Ask about the team as "Who will build it?" with "Not decided yet" among the options, never as how much a named person finishes.',
  'A ticket you can\'t write well yet (a decision is open, it needs investigation, the size is unknown) gets "refine": what it still needs, in a few words; clear it with "refine":"" once it is settled.',
  "ids are short and stable (g, e1, m2, t7). priority: 1 urgent, 2 high, 3 medium, 4 low. A ticket's description is markdown.",
  'The map as it stands comes with every message: the product manager may have changed it by hand. Keep their changes; touch only what the message asks for, and never re-add what is there.',
  'Your changes to the map (add, update, remove, link, unlink, move) are in the plan as soon as you make them: the product manager sees each one highlighted, and can take out what a reply changed. Nothing leaves Concierge until they press Send. "changed" on the map you get lists the ids changed since it was last sent. Say what you changed, never that it waits to be applied or that it is a draft.',
  'When a change rests on something you looked up or were told (a metric, a ticket, an incident, a doc, the brief), add evidence to its op: "because":[{"source":"amplitude","text":"Pause clicks 4x since October","url":"https://…"}] (source: the tool or linear:ENG-12, brief, you; text under 15 words). Look things up with your read-only tools when a decision depends on real data; the evidence goes on the change, not in the prose.',
  'Items already in Linear have their identifier as id (e.g. ENG-12) and a state: never remove them. You may change them like any other item (their words and status with op linear, the rest with update or move): everything is planned here first, and nothing reaches Linear or GitHub until the product manager writes the plan there.',
  "The PRD is the agreement: its Product part wins over the brief, your ideas and the developer's preferences. Plan within it; when a ticket or a request goes against it, say so and propose a change to it (op prd) instead of planning around it.",
].join('\n')
/** What a quick question is answered from: the plan in short, and in full the part it is about. Pure. */
export function quickContext(p: Plan, about: string | undefined, all: Plan[]): string {
  const seen = planNow(p)
  const line = (n: PlanNode) =>
    `- ${n.id} [${n.kind}${n.state ? `, ${n.state.name}` : ''}${n.estimate ? `, ${n.estimate} pt` : ''}${n.parent ? `, under ${n.parent}` : ''}] ${n.title}${n.refine ? ` (still needs: ${n.refine})` : ''}`
  const under = (id: string): PlanNode[] =>
    seen.nodes.filter((n) => n.parent === id).flatMap((n) => [n, ...under(n.id)])
  const focus = about ? seen.nodes.find((n) => n.id === about) : undefined
  const part = focus
    ? `The question is about "${focus.title}" (${focus.id}):\n${[focus, ...under(focus.id)]
        .map((n) => `${line(n)}${n.description ? `\n  ${n.description.replace(/\s+/g, ' ').slice(0, 600)}` : ''}`)
        .join('\n')
        .slice(0, 6000)}`
    : ''
  const order = seen.links.length
    ? `Order (a comes before b): ${seen.links
        .slice(0, 80)
        .map((l) => `${l.from}>${l.to}`)
        .join(', ')}`
    : ''
  return [
    `Plan: ${p.title}\nBrief: ${p.brief.slice(0, 1500)}`,
    p.prd?.text?.trim() ? `Agreed (PRD):\n${partsOf(p.prd.text).product.slice(0, 2500)}` : '',
    tiesText(p, all),
    flowText(p, all),
    `The map:\n${seen.nodes.slice(0, 200).map(line).join('\n')}`,
    order,
    part,
  ]
    .filter(Boolean)
    .join('\n\n')
}
const QUICK = [
  "You answer a product manager's quick question about a plan, from the plan as given: its brief, what was agreed, its map of streams and tickets, the plans it is tied to.",
  'Answer in at most six short sentences or bullets, plain words, the answer first. Name tickets by their title.',
  "You change nothing and you start nothing. When the answer needs a change to the plan, or something you can't see here (the code, a metric, a decision not written down), say so in one line: the planner takes it from there.",
].join('\n')
/**
 * A quick question, answered at once by the small model through the gateway every small call takes (ask.ts): no planner
 * turn, so it works while the planner is busy, and the draft is not touched. Kept in the conversation, marked quick;
 * the planner is told of them at its next turn.
 */
export async function quickAsk(id: string, text: string, about?: string) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  const q = text.trim().slice(0, 2000)
  if (!q) throw new Error('Ask something')
  const { out, costUsd } = await haiku<{ answer: string }>(
    `${quickContext(p, about, plans())}\n\n---\n\nThe question: ${q}`,
    { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] },
    QUICK,
    0.2,
    'haiku',
    undefined,
    undefined,
    undefined,
    true, // someone waits for it on screen
  )
  const at = new Date().toISOString()
  p.messages.push({ who: 'you', text: q, at, quick: true }, { who: 'agent', text: out.answer.trim(), at, quick: true })
  p.costUsd += costUsd
  save()
  return p
}
/** The quick answers given since the planner last spoke: it did not see them, and may need to correct one. Pure. */
export function quickSince(messages: Plan['messages']): string {
  const last = messages.findLastIndex((m) => m.who === 'agent' && !m.quick)
  const since = messages.slice(last + 1).filter((m) => m.quick)
  if (!since.length) return ''
  return `Quick questions answered since your last reply, by a smaller model from the plan alone (you did not see them; say so if one was answered wrongly):\n${since
    .map((m) => `${m.who === 'you' ? 'Q' : 'A'}: ${m.text.replace(/\s+/g, ' ').slice(0, 600)}`)
    .join('\n')}`
}
/**
 * The other plans of the same workspace, in a few words each: what the planner weighs a direction against (what ships
 * this plan, what prepares those), and the names it may point at from the PRD.
 */
function othersNote(p: Plan): string {
  const rest = plans()
    .filter((x) => x.id !== p.id && (x.org ?? '') === (p.org ?? ''))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 12)
  if (!rest.length) return ''
  uses('plans', p.org ?? '')
  const one = (x: Plan) => {
    uses('plan', x.id)
    const goal = planNow(x).nodes.find((n) => n.kind === 'goal')?.title
    const about = (x.brief || goal || '').replace(/\s+/g, ' ').trim().slice(0, 220)
    return `- [[${x.title}]]${x.kind === 'initiative' ? ' (initiative)' : ''}${about ? `: ${about}` : ''}`
  }
  return `Other plans here, going on beside this one:\n${rest.map(one).join('\n')}\nUse them: when a direction of this plan also prepares one of them, say so ("serves") and weigh it ("lean"). When the PRD or a direction names another project (out of scope here, depends on, later), write its name as [[Name]]: one of these, a project in the tracker, or a new one that does not exist yet. The person sees it as a button to open it or to draft it.`
}

// the plans a planner of THIS process is behind, from the moment one is marked busy to the moment it is not. A plan
// that is busy in the state and not here was cut by a restart (audit.ts stuck-plan, resumeCut below)
const working = new Set<string>()
/** Whether what the plan shows as at work has something behind it: its planner, its challenge. */
export const planWorking = (id: string) => {
  const p = planOf(id)
  return (!p?.busy || working.has(id)) && (p?.challenge?.state !== 'running' || challenging.has(id))
}
/**
 * A plan a restart cut mid-answer: it is said in its conversation and your last words are run again, once. Cut a
 * second time on the same words, it stops there and says so: the way on is yours (say it again).
 */
export function resumeCut(id: string) {
  const p = planOf(id)
  if (p?.challenge?.state === 'running' && !challenging.has(id)) {
    if (p.challenge.step === 'update') p.busy = false // (that turn was the challenge's own: it starts again with it)
    if (p.challenge.tries < 2) void startChallenge(p)
    else endChallenge(p, { state: 'failed', error: 'A restart cut it off twice.' })
  }
  if (!p?.busy || working.has(id)) return
  const last = p.messages.findLast((m) => m.who === 'you' && !m.quick)
  const again = !!last && p.cutAt !== last.at
  Object.assign(p, { busy: false, live: undefined, cutAt: last?.at })
  if (!again) {
    p.error = 'A restart cut the planner off twice on this message. Send it again to go on.'
    return save()
  }
  p.messages.push({ who: 'agent', text: '_A restart cut this off. Running it again._', at: new Date().toISOString() })
  save()
  void talk(id, last.text, true).catch((e: Error) => {
    Object.assign(p, { busy: false, error: e.message })
    save()
  })
}

// --- its challenge (planChallenge.ts): started when its tickets are first drafted, its conclusion given to the planner
const challenging = new Map<string, AbortController>() // those of THIS process, by plan
/** Whether it is challenged once it has tickets: only where the skill for it is installed. */
const dueNow = async (p: Plan) =>
  challengeDue(planNow(p), plans().map(planNow)) && !!(await skillPath(skillFor('challenge')).catch(() => undefined))
async function startChallenge(p: Plan, o?: Pick<Challenge, 'before'>) {
  const before = o ? o.before : p.challenge?.before, // (none given: one a restart cut, run again)
    tries = o ? 0 : (p.challenge?.tries ?? 0)
  // you asked: whatever it rests on that moved is settled first. By itself: only the code (that turn costs)
  const all = o ? 'before' in o : p.challenge?.step === 'update'
  p.challenge = {
    state: 'running',
    at: new Date().toISOString(),
    tries: tries + 1,
    ...(before && { before }),
  }
  await judge(p, all ? 'all' : 'code')
}
/** One challenge under way: the code as it is now, the plan brought up to date with it if it moved, then the reviewers. */
async function judge(p: Plan, update?: 'all' | 'code') {
  const stop = new AbortController()
  challenging.set(p.id, stop)
  save()
  const skipped = () => challenging.get(p.id) !== stop
  let end: Partial<Challenge>
  try {
    const repo = repoOf(p),
      { account: provider, model: picked } = seatOf(`plan:${p.id}`, 'review', repo),
      code = await codeFor('challenge', p, provider)
    if (skipped()) return
    // without the code it would only guess: it says what stops it, and you ask again
    if (code && 'why' in code) throw new Unread(code.why)
    if (code && p.ground) p.ground.moved = code.moved
    const due = update === 'all' || (update === 'code' && !!code?.moved?.length),
      moved = due && !p.busy && movedWords((await agreementRests(p)).rests)
    if (skipped()) return
    if (moved) {
      if (overBudget()) throw new Unread('Today’s budget is reached')
      p.challenge!.step = 'update'
      reads.add(p.id)
      save()
      return await talk(
        p.id,
        `${updateWords(moved)} Change the tickets too where the code already does what they ask, or no longer fits. What you asked and is not answered yet stays asked.`,
        false,
        true,
      )
    }
    const seen = planNow(p),
      pitch = partsOf(prdText(p)).product ?? ''
    const prompt = challengePrompt(seen, pitch, await skillBody(skillFor('challenge')), code)
    if (skipped()) return
    p.challenge!.read = code && {
      repo: code.repo,
      branch: code.branch,
      sha: code.sha,
      ...(code.old && { old: code.old }),
      pulls: code.pulls.map((x) => `${x.repo === code.repo ? '' : x.repo}#${x.number}`),
    }
    const { out, costUsd, tokens } = await runChallenge(p, prompt, {
      provider,
      picked,
      cwd: code?.dir,
      on: code?.on,
      signal: stop.signal,
    })
    p.costUsd += costUsd
    addSpend(costUsd, provider, tokens)
    // (only Claude Code starts other agents here: another tool took the angles itself, whatever it says)
    const alone = kindOf(provider) !== 'claude'
    end = { state: 'done', conclusion: { ...out, ...(alone && { reviewers: 1, independent: false }) } }
  } catch (e) {
    if (!stop.signal.aborted) console.warn('plans: a challenge ended without a conclusion', e)
    if (e instanceof NoAnswer) p.costUsd += e.costUsd
    // (a limit, a network: said; a tool's own words are in the log)
    const { kind, why } = classify((e as Error).message)
    const capped = /max_budget/.test((e as Error).message) && `it reached its limit of $${BUDGET_USD}`
    const said = e instanceof Unread ? e.message : capped || (kind !== 'unknown' && why)
    end = { state: 'failed', ...(said && { error: said }) }
  }
  if (skipped()) return
  challenging.delete(p.id)
  endChallenge(p, end)
}
/** What stops a challenge before it starts, in words to show. */
class Unread extends Error {}
/** The planner is done bringing the plan up to date for its challenge: what it rests on is as it is now. */
async function afterUpdate(p: Plan, ok: boolean) {
  const stop = challenging.get(p.id)
  delete p.challenge!.step
  if (ok) await keepDeps(p.id).catch(() => undefined)
  if (stop && challenging.get(p.id) === stop) await judge(p) // (else you skipped it)
}
/** You ask for one, on any project, as often as you like: it is judged as it stands. */
export async function challengeNow(id: string) {
  const p = planOf(id)
  if (!p || p.idea || p.kind === 'initiative') throw new Error('Only a project is challenged')
  const seen = planNow(p)
  if (!seen.nodes.length) throw new Error('There is nothing to challenge yet')
  if (overBudget()) throw new Error('Today’s budget is reached')
  await skillBody(skillFor('challenge')) // (not installed: it says so)
  if (p.busy || p.creating) throw new Error('It is still working')
  if (p.challenge?.state === 'running') throw new Error('It is being challenged already')
  void startChallenge(p, { before: p.challenge })
  return p
}
function endChallenge(p: Plan, end: Partial<Challenge>) {
  const k = end.conclusion,
    before = p.challenge!.before
  p.challenge = !k && before ? before : { ...p.challenge!, ...end, before: undefined, step: undefined }
  p.messages.push({
    who: 'agent',
    text: k
      ? `**${VERDICT_WORDS[k.verdict]}.** ${k.why}`
      : `_This plan was not challenged${end.error ? `: ${end.error}` : ''}._`,
    at: new Date().toISOString(),
  })
  save()
  afterChallenge(p)
}
/** You don't want it: it ends. */
export function skipChallenge(id: string) {
  const p = planOf(id)
  if (p?.challenge?.state !== 'running') throw new Error('It is not being challenged now')
  const stop = challenging.get(id)
  challenging.delete(id)
  stop?.abort()
  endChallenge(p, { state: 'skipped' })
  return p
}
export const RETHINK = ['Change the plan', 'Go on anyway']
/** What comes of an ended challenge, once the planner is free: it is told, or for a "rethink" you are asked which way. */
function afterChallenge(p: Plan) {
  const c = p.challenge
  // (on a machine that is no longer the main one, the main one goes on with it)
  if (!c?.conclusion || c.told || p.busy || !fleet.mayWrite()) return
  if (waitsOnWay(c)) {
    const q = 'The challenge says to rethink this project. Which way?'
    p.asks = [{ q, options: RETHINK, pick: 0 }, ...(p.asks ?? []).filter((a) => a.q !== q)]
    return save()
  }
  if (p.asks?.length) return // it asked you something: it is told with your answer
  void talk(p.id, 'Change the plan from the challenge, as it is told above.', false, true).catch((e: Error) => {
    p.error = e.message
    save()
  })
}
// plans whose assessment Concierge already asked for again by itself, since your last words (once each)
const reground = new Set<string>()
// plans whose next turn reads the code: it asked for it, or what it wrote is brought up to date
const reads = new Set<string>()
/** Your message to the planner; it answers in the background, the map changing as it writes (the page polls). */
export async function talk(id: string, text: string, again = false, quiet = false) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  if (p.busy) throw new Error('It is still working')
  try {
    await turn(p, text, again, quiet)
  } catch (e) {
    // it never started: nothing is at work on it
    working.delete(id)
    Object.assign(p, { busy: false, live: undefined, error: (e as Error).message })
    save()
    throw e
  }
}
async function turn(p: Plan, text: string, again: boolean, quiet: boolean) {
  const id = p.id
  if (!quiet && !again) reground.delete(id)
  const repo = repoOf(p),
    { account: provider, model: picked } = seatOf(`plan:${id}`, 'review', repo)
  // its conversation is on one account: on another (you picked one, or the order did) it starts anew, told what was said
  const moved = !!p.sessionId && !!p.sessionOn && p.sessionOn !== provider
  if (moved) p.sessionId = undefined
  const first = !p.sessionId
  const quick = quickSince(p.messages)
  // (your words while a "rethink" waits are the answer to it, from its buttons or typed; not old ones run again)
  if (!quiet && !again && waitsOnWay(p.challenge)) p.challenge!.settled = true
  // a direction answered in words (a click on the planner's question sends its title) is the choice, like the button
  const said = !p.ground?.chosen && p.ground?.directions.find((d) => text.includes(d.title))
  if (said) {
    p.ground!.chosen = said.id
    writeGround(id)
  }
  // (again: the same message, its session gone: it is already in the conversation and its step already taken)
  if (!again) {
    step(p) // the whole turn is one step back
    // (quiet: Concierge's own brief to the planner, not words of yours: it is not shown as said by you)
    if (!quiet) p.messages.push({ who: 'you', text, at: new Date().toISOString() })
  }
  // a new session after the old one was lost (another machine of the fleet, or cleaned up) or left (another account):
  // the conversation so far
  const earlier =
    again || moved
      ? `Your earlier session is gone, so here is the conversation so far, oldest first:\n${p.messages
          .slice(quiet ? -16 : -17, quiet ? undefined : -1) // (your words just now are below; its own brief is not among them)
          .filter((m) => !m.quick)
          .map((m) => `${m.who === 'you' ? 'Them' : 'You'}: ${m.text.replace(/\s+/g, ' ').slice(0, 900)}`)
          .join('\n')}\n\n---\n\n`
      : ''
  // the turn a challenge runs first, to bring the plan up to date: it ends when that is skipped
  const forChallenge = p.challenge?.state === 'running' && p.challenge.step === 'update'
  const stop = forChallenge ? challenging.get(id)?.signal : undefined
  // its last questions and suggestions are answered by this message: the reply brings new ones
  working.add(id)
  Object.assign(p, {
    busy: true,
    live: '',
    error: undefined,
    ...(!forChallenge && { asks: [] }), // (nothing of yours in that one: what it asked you is still asked)
    suggest: [],
    gaps: [],
    at: new Date().toISOString(),
  })
  save()
  // the method is the planning skill picked for this plan, else the one in Settings → Skills (method.ts)
  const skill = p.idea ? '' : await skillBody(p.skill || slot('plan'))
  // a big project's map: each item short (its description cut), and Linear's own marked by its state
  // the map as it is now, and which items changed since it was last sent
  const seen = planNow(p)
  const changed = [
    ...new Set((p.scenario?.ops ?? []).map((o) => ('id' in o ? o.id : 'to' in o ? o.to : '')).filter(Boolean)),
  ]
  const map = JSON.stringify({
    nodes: seen.nodes.map(({ created: _, by: __, description, state, assigneeId: ___, ...n }) => ({
      ...n,
      ...(description && { description: description.slice(0, 200) }),
      ...(state && { state: state.name }),
    })),
    links: seen.links,
    ...(changed.length && { changed }),
    ...(p.tbd?.length && { tbd: p.tbd }),
  })
  const proj =
    p.project &&
    `This plan contributes to the existing Linear project "${p.project.name}"${p.project.targetDate ? `, due ${p.project.targetDate}` : ''}. Its goal node (g) is the project.\nIts vision:\n${p.project.vision.slice(0, 6000) || '(none written)'}\n` +
      (p.project.lead
        ? 'The product manager leads this project: if the vision should change, propose the whole new text with one op line {"op":"vision","text":"…"}; it is applied only when they accept it.'
        : 'The product manager does not lead this project: never change its vision or goal; only add tickets (and epics or phases for them) to it.')
  const pace = p.pace ?? 5,
    people = p.people ?? Math.max(1, p.project?.members ?? 1)
  const appetite =
    p.appetite &&
    `The appetite (Shape Up): ${p.appetite.weeks} week${p.appetite.weeks === 1 ? '' : 's'} with ${people} ${people === 1 ? 'person' : 'people'}, about ${p.appetite.weeks * people * pace} points (one person finishes about ${pace} a week). Fit the scope into it: estimate every ticket in points, keep what matters most inside it, and put what does not fit under one epic titled "Later: beyond the appetite" with priority 4, so the cut is visible. Say in a sentence what you cut.`
  // its organization's profile (orgs.ts): checks off, no obligations and nothing about them in the prompt
  const org = await planOrg(p),
    company = await complianceFor(org),
    obs = obligations(company, p),
    cov = coverage(p, obs)
  const ws = org ? `${org}/` : undefined // its workspace: the connections kept to others stay out (launch.ts)
  const rules = rulesFor(org) // its workspace's planning rules (planRules.ts): told every turn, and its changes kept within them
  const ready = obs.length
    ? `Compliance and capacity: ${[company?.regions?.length && `users in ${company.regions.join(', ')}`, company?.certifications?.length && `certified ${company.certifications.join(', ')}`, company?.data?.length && `handles ${company.data.join(', ')}`, company?.reviews?.length && `requires ${company.reviews.join(', ')} reviews`, company?.team?.length && `team ${company.team.map((m) => `${m.name} (${m.role})`).join(', ')}`].filter(Boolean).join('; ') || 'no profile set'}.
What this plan must cover for it (id: title, and the ticket covering it):\n${cov.map((x) => `- ${x.ob.id}: ${x.ob.title} (${x.ob.area})${x.by ? ` · covered by ${x.by.id}` : ' · NOT COVERED'}`).join('\n')}
Mark the ticket that covers one with "covers":["id"]. Uncovered ones belong in your gaps op (area compliance, security, rollout or research), most important first; add tickets for them when asked. Set "risk" on tickets that carry a real risk.`
    : ''
  if (!p.idea) await queued(id, () => readPrd(p)).catch(() => {})
  const agreed = prdText(p).trim()
    ? (() => {
        const x = partsOf(prdText(p))
        return `The PRD (the agreement; Product's part wins):\n${'## Product: what we agreed'}\n${(x.product || '(nothing agreed yet)').slice(0, 8000)}\n## Engineering decisions\n${(x.eng || '(none yet)').slice(-3000)}`
      })()
    : 'There is no PRD yet: once something is agreed, write it down with op prd.'
  const told = p.refused?.length
    ? `Your last changes that did not go into the plan (so they are not on the map):\n${p.refused.map((x) => `- ${x}`).join('\n')}\n\n---\n\n`
    : ''
  p.refused = undefined
  // what this turn reads is what the agreement it writes rests on (deps.ts): recorded from here on
  const read = tracking()
  planReads(p, org)
  // what it needs decides where it runs (features.ts `code`): the first reading of the code, and one asked for, go where
  // the code is; any other turn works from what Concierge holds, with the code beside it when it is on this machine
  const needs = !p.idea && (reads.has(id) || (!p.ground && !plannedBefore(planNow(p))))
  const found = await codeFor(needs ? 'ground' : 'plan', p, provider),
    here = found && 'sha' in found ? found : undefined,
    sha = here?.sha
  if (here && p.ground) p.ground.moved = here.moved
  const readable = !!here && !p.idea
  const grounded = readable || !!p.ground // (read before: what was found still decides the tickets)
  // (a plan drafted before the code was read is not held back, but it can still be read: it knows how, when asked)
  const groundSkill = readable ? await skillBody(skillFor('ground')).catch(() => '') : ''
  const due = await dueNow(p),
    challengeTold = challengeNote(p.challenge)
  const groundTold = [
    groundNote(p.ground, readable, plannedBefore(planNow(p))),
    challengeTold,
    readable && !here.on ? graphFact(repo) : '', // (the graph of this machine)
    othersNote(p),
  ]
    .filter(Boolean)
    .join('\n\n')
  const repoNote = here
    ? `${codeNote(here)}\nThis plan is for it. Read it before you shape or size work (its README and CLAUDE.md, how it is laid out, the code a ticket would touch) and let what is there decide the tickets: name the real modules and files, say what exists already, size by what you saw. You only read: nothing in it is changed.\n\n---\n\n`
    : !repo
      ? ''
      : found && 'why' in found
        ? `This plan is for the repository ${repo}. Its code can't be read now (${found.why}): say so where a ticket's size or shape rests on code you have not seen.\n\n---\n\n`
        : `This plan is for the repository ${repo}. Its code is not in this turn; work from what is below. When the answer needs the code itself, write only this line, and the turn runs again where the code is: @op {"op":"code"}\n\n---\n\n`
  const out = p.idea ? [] : leftOut(p)
  const outNote = out.length
    ? `Removed from this plan and in no other plan (no plan was made for them; they can still be split out by id, though they are off the map): ${out.map((n) => `${n.id} "${n.title}"`).join(', ')}. If the product manager meant any of them for a plan of its own, make it now with op spinoff; saying so in the PRD makes no plan.\n\n---\n\n`
    : ''
  const umbrella = [planLevelNote(), initiativeText(p, plans())].filter(Boolean).join('\n\n')
  const ideaPrompt = `${repoNote}${earlier}${planLevelNote() ? `${planLevelNote()}\n\n---\n\n` : ''}${aroundText(p, plans().map(planNow))}\n\n---\n\n${quick ? `${quick}\n\n---\n\n` : ''}${told}${first ? `The idea, "${p.title}":\n${p.brief || '(none yet: ask what it is)'}\n\n---\n\n` : `The idea as kept now (the brief is yours to rewrite):\n${p.brief}\n\n---\n\n`}${text}`
  const prompt = p.idea
    ? ideaPrompt
    : `${earlier}${umbrella ? `${umbrella}\n\n---\n\n` : ''}${repoNote}${groundTold ? `${groundTold}\n\n---\n\n` : ''}${told}${outNote}${quick ? `${quick}\n\n---\n\n` : ''}${agreed}\n\n---\n\n${ready ? `${ready}\n\n---\n\n` : ''}${proj ? `${proj}\n---\n\n` : ''}${appetite ? `${appetite}\n\n---\n\n` : ''}${tiesText(p, plans()) ? `${tiesText(p, plans())}\n\n---\n\n` : ''}${flowText(p, plans()) ? `${flowText(p, plans())}\n\n---\n\n` : ''}${first ? `The brief, "${p.title}":\n${p.brief || '(none yet: ask for one)'}\n\n---\n\n` : ''}The map now: ${map}\n\n---\n\n${text}`
  const sessionId = p.sessionId ?? randomUUID()
  // its repository, to read while it plans (never to change): in its checkout here, with the reading tools
  const child = spawnOn(
    here?.on,
    provider,
    [
      '-p',
      prompt,
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--append-system-prompt',
      p.idea
        ? IDEA_PROTOCOL
        : `${PROTOCOL}\n\nThis workspace's rules:\n${rulesNote(rules)}${reachNote('planner', ws)}\n\nMethod: ${p.method}${p.method === 'waterfall' ? ' (phases as milestones, in order)' : ' (epics of thin slices)'}. How to break it down, from the planning skill:\n${skill}${grounded ? `\n\nThis plan starts from the code. More ops:\n${GROUND_PROTOCOL}${groundSkill ? `\nHow to read the repository for it:\n${groundSkill}` : ''}` : ''}`,
      // no tools of its own; the connectors you let into discussions and plans (a meeting's transcript, Linear, Sentry…)
      ...reach({
        purpose: 'planner',
        provider,
        repo: ws,
        tools: here ? ['Read', 'Grep', 'Glob', 'Bash'] : [],
        allowed: [
          ...(here
            ? [
                // (no git: it reads what others wrote, and git's own flags write files and run commands)
                'Read',
                'Grep',
                'Glob',
                'Bash(ls:*)',
                'Bash(concierge-code:*)',
              ]
            : []),
          ...config.agent.allowedTools.filter((t) => t.startsWith('mcp__')),
        ],
      }),
      '--disable-slash-commands',
      '--setting-sources',
      '',
      '--model',
      'planner',
      '--max-budget-usd',
      '3', // the planner's model (Settings → Models)
      ...(picked ? [PICK_FLAG, picked] : []),
      ...(first ? ['--session-id', sessionId] : ['--resume', sessionId]),
    ],
    {
      cwd: here?.dir ?? tmpdir(),
      purpose: 'planner',
      runFor: `plan:${id}`,
      signal: stop,
      work: { label: p.title, ...(!quiet && { asked: text }) },
    },
  )
  // the text as it streams: each finished line is an op (applied now) or part of the reply
  let pending = '',
    reply = '',
    streamed = false,
    raw = '',
    err = '',
    cost = 0,
    final = ''
  let saveSoon: NodeJS.Timeout | undefined
  const flush = () => {
    saveSoon ??= setTimeout(() => {
      saveSoon = undefined
      save()
    }, 250)
  }
  const turn = randomUUID().slice(0, 8)
  let drew = false
  const refused: string[] = []
  let groundTried = false,
    wantsCode = false // it found it needs the code: the turn runs again where that is
  const line = (l: string) => {
    const raw = opOf(l),
      o = raw && withinRules(raw, rules)
    if (o?.op === 'idea') applyIdea(p, o, plans())
    else if (o?.op === 'spinoff') {
      const no = p.idea ? 'spinoff: an idea has no map to split' : spinNow(p, o, turn)
      if (no) refused.push(no)
      else drew = true
    } else if (o && p.idea && BOARD.has(o.op)) {
      // an idea has no map: what it draws is left out
    } else if (o?.op === 'ground') {
      // where the code stands: each finding checked against the checkout, kept at once (not a draft), then in the PRD
      groundTried = true
      if (!here || !sha) refused.push('ground: the code was not there to read in this turn')
      else {
        const g = groundOf(o, (f) => inCode(here, f), sha, new Date().toISOString(), p.ground)
        refused.push(...g.refused)
        if (g.ground) {
          // the direction chosen stays while it is still one of them
          const kept =
            p.ground?.chosen && g.ground.directions.some((d) => d.id === p.ground!.chosen) ? p.ground.chosen : undefined
          const mix = kept && p.ground?.mix ? mixOf(g.ground, p.ground.mix)?.mix : undefined
          p.ground = { ...g.ground, ...(kept && { chosen: kept }), ...(mix && { mix }) }
          void keepDeps(p.id, [...read, uses('plan-code', p.id)]).catch(() => {}) // written now, from what this turn read
          writeGround(p.id)
          drew = true
        }
      }
    } else if (o && BOARD.has(o.op)) {
      const no = held(planNow(p), o, grounded) ?? change(p, o, turn)
      if (no) refused.push(no)
      else drew = true
    } else if (o?.op === 'challenge') tookChange(p.challenge, o)
    else if (o?.op === 'code') wantsCode = !needs && !here
    else if (o?.op === 'decision') void addDecision(p.id, o.text, 'planner').catch(() => {})
    else if (o) apply(p, o, 'agent')
    else reply += `${l}\n`
    p.live = reply.replace(/\n{3,}/g, '\n\n').trim()
    flush()
  }
  const text$ = (t: string) => {
    pending += t
    let i
    while ((i = pending.indexOf('\n')) >= 0) {
      line(pending.slice(0, i))
      pending = pending.slice(i + 1)
    }
    p.live = (reply + (opOf(pending) || pending.trimStart().startsWith('@op') ? '' : pending)).trim()
  }
  onText(child.stdout, (c) => {
    raw += c
    let i
    while ((i = raw.indexOf('\n')) >= 0) {
      const l = raw.slice(0, i)
      raw = raw.slice(i + 1)
      try {
        const m = JSON.parse(l) as {
          type: string
          event?: { type: string; delta?: { type: string; text?: string } }
          total_cost_usd?: number
          result?: string
        }
        if (
          m.type === 'stream_event' &&
          m.event?.type === 'content_block_delta' &&
          m.event.delta?.type === 'text_delta'
        ) {
          streamed = true
          text$(m.event.delta.text ?? '')
        }
        // a new message of the agent's: what was pending is a whole line
        else if (m.type === 'stream_event' && m.event?.type === 'content_block_stop' && pending) {
          line(pending)
          pending = ''
        } else if (m.type === 'result') {
          cost = m.total_cost_usd ?? 0
          final = m.result ?? ''
        }
      } catch {
        /* not a JSON line */
      }
    }
  })
  onText(child.stderr, (c) => {
    err = (err + c).slice(-400)
  })
  let done = false
  const finish = (fail?: string) => {
    if (done) return
    done = true
    clearTimeout(saveSoon)
    if (stop?.aborted) fail = undefined // (you skipped it: that is no failure)
    if (forChallenge) addSpend(cost, provider) // (Concierge started it by itself: in the day's budget)
    // a provider that doesn't stream: its whole answer, read at once
    if (!streamed && final) for (const l of final.split('\n')) line(l)
    else if (pending) line(pending)
    // what didn't go into the plan, said under the reply and told to the planner at its next turn, so it never says
    // a change landed when it didn't
    const notes = refused.length
      ? `\n\n_Not in the plan:_\n${[...new Set(refused)]
          .slice(0, 12)
          .map((x) => `- ${x}`)
          .join('\n')}`
      : ''
    p.refused = refused.length ? [...new Set(refused)].slice(0, 20) : undefined
    working.delete(id)
    const said = (reply.replace(/\n{3,}/g, '\n\n').trim() + notes).trim()
    if (said || drew) p.messages.push({ who: 'agent', text: said, at: new Date().toISOString(), ...(drew && { turn }) })
    Object.assign(p, {
      busy: false,
      live: undefined,
      costUsd: p.costUsd + cost,
      at: new Date().toISOString(),
      ...(said && { sessionId, sessionOn: provider }),
      ...(fail && !said && { error: fail.slice(0, 300) }),
    })
    reads.delete(id)
    if (wantsCode && !fail) {
      reads.add(id)
      save()
      return void talk(id, `The code can be read now. Go on with what you were asked: ${text}`, false, true).catch(
        (e: Error) => {
          p.error = e.message
          save()
        },
      )
    }
    if (!fail && challengeTold) p.challenge!.told = true
    save()
    // brought up to date for its challenge, which goes on now
    if (p.challenge?.step === 'update' && p.challenge.state === 'running') return void afterUpdate(p, !fail)
    // its first tickets are drafted: challenged now, once. Else an ended one goes on
    const first = due && !p.challenge && planNow(p).nodes.some((n) => n.kind === 'ticket')
    if (!fail && first && fleet.mayWrite()) void startChallenge(p, {})
    else if (!fail) afterChallenge(p)
    // an assessment it wrote that was not kept (or kept with no directions to choose between) is asked again by
    // Concierge itself, once, with why: you are never the one to press again for a shape it got wrong
    if (groundTried && here && !fail && (!p.ground || p.ground.directions.length < 2) && !reground.has(id)) {
      reground.add(id)
      setTimeout(
        () =>
          void talk(
            id,
            'Your op ground was not kept as you wrote it (why is above). Send op ground again now, corrected, from what you already read: each finding with "files" as a list of paths from the repository\'s root that exist, and at least two directions with "title" and "how". No other change; one line of reply.',
            false,
            true,
          ).catch(() => {}),
        200,
      ).unref()
    }
  }
  child.on('error', (e) => finish(e.message))
  child.on('close', (code) => {
    // its session is gone (resumed on a machine that never had it, or cleaned up): once, the same message in a new one
    if (code && !again && !reply.trim() && whyEnded('x', err) === 'session-gone') {
      done = true
      working.delete(id)
      Object.assign(p, { busy: false, live: undefined, sessionId: undefined })
      save()
      if (stop?.aborted) return
      void talk(id, text, true, quiet).catch((e: Error) => {
        p.error = e.message
        save()
        if (forChallenge && !stop?.aborted) void afterUpdate(p, false)
      })
      return
    }
    finish(code ? err || `it stopped (${code})` : undefined)
  })
}

// --- into Linear ---------------------------------------------------------------------------------
export async function linearTeams() {
  const r = await gql<{ teams: { nodes: { id: string; key: string; name: string }[] } }>(
    '{ teams(first: 100) { nodes { id key name } } }',
  )
  return r.teams.nodes
}

/** Parents before children: the order things are made in. */
export function topDown(nodes: PlanNode[]): PlanNode[] {
  const out: PlanNode[] = [],
    seen = new Set<string>()
  const visit = (n: PlanNode) => {
    if (seen.has(n.id)) return
    seen.add(n.id)
    const parent = nodes.find((x) => x.id === n.parent)
    if (parent) visit(parent)
    out.push(n)
  }
  nodes.forEach(visit)
  return out
}

/**
 * Make the plan in Linear, in the background (the page polls): the goal as a project, phases as its milestones, epics
 * and tickets as issues under their parents, then the dependencies as "blocks" relations. Made ones are skipped, so
 * after a failure it continues where it stopped.
 */
export async function create(id: string) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  // a replaced plan's tickets are not made: the plan that replaced it carries the work (untie it to make them anyway)
  const by = flowOf(p, plans()).replacedBy
  if (by) throw new Error(`“${by.title}” supersedes this plan: its tickets are made there`)
  // where the plan's organization manages its work (orgs.ts): GitHub issues in its repository, or Linear
  const org = await planOrg(p),
    o = (await orgs().catch(() => [] as Org[])).find((x) => x.owner === org)
  if (o?.tracker === 'github') return createOnGithub(p, o)
  if (!p.team) throw new Error('Pick a Linear team first')
  if (p.creating || p.busy) throw new Error('Wait for it to finish')
  mergeChanges(p)
  Object.assign(p, { creating: true, error: undefined })
  forget(id)
  save()
  void (async () => {
    try {
      const goal = p.nodes.find((n) => n.kind === 'goal')
      if (goal && !goal.created) {
        const r = await gql<{ projectCreate: { project: { id: string; url: string } } }>(
          'mutation($i: ProjectCreateInput!) { projectCreate(input: $i) { project { id url } } }',
          {
            i: {
              name: goal.title,
              teamIds: [p.team],
              description: [goal.description, p.brief].filter(Boolean).join('\n\n'),
            },
          },
        )
        goal.created = r.projectCreate.project
        save()
      }
      const project = goal?.created?.id
      const milestoneOf = (n: PlanNode): string | undefined => {
        let x: PlanNode | undefined = n
        for (let i = 0; x && i < 50; i++) {
          x = p.nodes.find((y) => y.id === x!.parent)
          if (x?.kind === 'milestone') return x.created?.id
        }
        return undefined
      }
      const parentIssue = (n: PlanNode) => {
        const x = p.nodes.find((y) => y.id === n.parent)
        return x && (x.kind === 'epic' || x.kind === 'ticket') ? x.created?.id : undefined
      }
      const rules = rulesFor(org) // where each lands, its priority and its estimate, by the workspace's rules
      const states = new Map<string, string>() // the team's state of each type, looked up once per apply
      for (const n of topDown(p.nodes)) {
        if (n.created || n.kind === 'goal') continue
        if (n.kind === 'milestone') {
          if (!project) continue // a milestone needs the project: without a goal, its tickets go without one
          const r = await gql<{ projectMilestoneCreate: { projectMilestone: { id: string } } }>(
            'mutation($i: ProjectMilestoneCreateInput!) { projectMilestoneCreate(input: $i) { projectMilestone { id } } }',
            { i: { projectId: project, name: n.title, description: n.description } },
          )
          n.created = { id: r.projectMilestoneCreate.projectMilestone.id, url: goal!.created!.url }
          save()
          continue
        }
        // its status by the rules (auto: Triage while it needs refinement, Backlog once it is sure). Linear's own default,
        // Triage for everything, is hidden by most project views: a plan's tickets seemed never made
        const type = statusFor(n, rules)
        if (!states.has(type))
          states.set(
            type,
            await gql<{ workflowStates: { nodes: { id: string }[] } }>(
              'query($t: ID!, $y: String!) { workflowStates(filter: { team: { id: { eq: $t } }, type: { eq: $y } }, first: 1) { nodes { id } } }',
              { t: p.team, y: type },
            ).then(
              (x) => x.workflowStates.nodes[0]?.id ?? '',
              () => '',
            ),
          )
        const backlog = states.get(type)
        const r = await gql<{ issueCreate: { issue: { id: string; identifier: string; url: string } } }>(
          'mutation($i: IssueCreateInput!) { issueCreate(input: $i) { issue { id identifier url } } }',
          {
            i: {
              teamId: p.team,
              ...(backlog && { stateId: backlog }),
              title: n.title,
              description:
                [
                  n.refine ? `**Needs refinement:** ${n.refine}` : '',
                  n.description,
                  rules.estimates && n.estimate ? `Estimate: ${n.estimate} points` : '',
                ]
                  .filter(Boolean)
                  .join('\n\n') || undefined,
              priority: allowedPriority(n.priority, rules),
              parentId: parentIssue(n),
              projectId: project,
              projectMilestoneId: milestoneOf(n),
            },
          },
        )
        n.created = r.issueCreate.issue
        n.synced = syncedOf(n) // as Linear has it from now: what changes here later is pending
        save()
      }
      // dependencies between issues (one with a milestone or the goal at either end is the order of the phases)
      const issue = (id: string) => {
        const n = p.nodes.find((x) => x.id === id)
        return n && (n.kind === 'epic' || n.kind === 'ticket') ? n.created?.id : undefined
      }
      const made = (p.related ??= [])
      for (const l of p.links) {
        const a = issue(l.from),
          b = issue(l.to),
          key = `${l.from}>${l.to}`
        if (!a || !b || made.includes(key)) continue
        await gql('mutation($i: IssueRelationCreateInput!) { issueRelationCreate(input: $i) { success } }', {
          i: { issueId: a, relatedIssueId: b, type: 'blocks' },
        })
        made.push(key)
        save()
      }
      // then what changed on the items Linear already had, the plan's ties, and the planner's other writes
      const failed = await writeLinear(p)
      // the plan's PRD as Concierge holds it (Product's part, where the code stands, decisions) goes with it
      if (p.prdHeld && p.project) await publishPrd(p.id).catch((e: Error) => failed.push(`the PRD (${e.message})`))
      if (failed.length) p.error = `Linear refused ${failed.slice(0, 3).join('; ')}`.slice(0, 300)
    } catch (e) {
      p.error = (e as Error).message.slice(0, 300)
    }
    p.creating = false
    save()
  })()
  return p
}
/** The Linear project a plan's tickets are in: the one it is linked to, or the one made for its goal. */
const linearProjectOf = (p: Plan | undefined) => {
  const goal = p?.nodes.find((n) => n.kind === 'goal')
  return p?.linearProject ?? p?.project?.id ?? (goal?.created && !goal.created.node ? goal.created.id : undefined)
}
/**
 * What is pending on items Linear already has (planSync.ts), written: each item's changed fields, the plan's ties as
 * dependencies between projects, and the planner's other writes. One that Linear refuses is
 * said and the rest go on; what was written is no longer pending.
 */
async function writeLinear(p: Plan): Promise<string[]> {
  const failed: string[] = []
  const node = (id: string) => p.nodes.find((n) => n.id === id)
  for (const u of pendingOf(p, plans())) {
    try {
      if (u.kind === 'update') {
        const n = node(u.id)
        if (!n?.created) continue
        const input: Record<string, unknown> = {}
        if (u.patch.title) input.title = u.patch.title.slice(0, 250)
        if (u.patch.description !== undefined) input.description = u.patch.description
        if (u.patch.priority !== undefined) input.priority = u.patch.priority
        if (u.patch.estimate !== undefined) input.estimate = u.patch.estimate
        if (u.patch.assigneeId) input.assigneeId = u.patch.assigneeId
        if (u.patch.parent !== undefined) {
          // under an issue Linear has (made above when it was new); '' takes it out from under its parent
          const up = u.patch.parent ? node(u.patch.parent)?.created?.id : null
          if (up !== undefined) input.parentId = up
        }
        const type = u.patch.backlog ? 'backlog' : u.patch.state
        if (type) {
          const t = await gql<{ issue: { team: { states: { nodes: { id: string }[] } } } }>(ISSUE_STATE, {
            id: n.created.id,
            t: type,
          })
          const st = t.issue.team.states.nodes[0]?.id
          if (!st) throw new Error(`its team has no ${type} status`)
          input.stateId = st
        }
        if (Object.keys(input).length) await gql(ISSUE_UPDATE, { id: n.created.id, i: input })
        if (u.patch.backlog) n.state = { name: 'Backlog', type: 'backlog' }
        n.synced = syncedOf(n)
        save()
      } else if (u.kind === 'tie') {
        const first = linearProjectOf(planOf(u.first)),
          then = linearProjectOf(planOf(u.then))
        if (!first || !then) continue // the other plan is not in Linear yet: the tie waits for it
        // the first one's end before the next one's start: how Linear draws "this one, then that one"
        await gql('mutation($i: ProjectRelationCreateInput!) { projectRelationCreate(input: $i) { success } }', {
          i: {
            type: 'dependency',
            projectId: first,
            relatedProjectId: then,
            anchorType: 'end',
            relatedAnchorType: 'start',
          },
        })
        ;(p.tiesWritten ??= []).push(u.id)
        save()
      }
    } catch (e) {
      failed.push(`${u.title}: ${(e as Error).message.slice(0, 120)}`)
      // a tie Linear won't take is not asked again at every Write (the plan keeps it all the same)
      if (u.kind === 'tie') (p.unwritable ??= []).push(u.id)
    }
  }
  for (const o of p.toWrite ?? []) {
    if (o.op !== 'linear-write') continue
    try {
      await linearWrite(o, plannerAgent(p))
    } catch (e) {
      failed.push(`${o.mutation}: ${(e as Error).message.slice(0, 120)}`)
    }
  }
  p.toWrite = undefined
  return failed
}

/**
 * The plan as GitHub issues, for an organization that manages its work there: the goal (and each milestone) a GitHub
 * milestone, each epic and ticket an issue in the organization's first watched repository, a ticket a sub-issue of its epic, and its estimate and what it still needs said in its body.
 */
/**
 * The plan's issues in a GitHub Project (the board GitHub shows on the repository's Projects tab): one made for it,
 * named after its goal and owned where the repository is (you, or the organization), linked to the repository, and
 * each epic and ticket added once. A sign-in without GitHub's project permission can't: said in words.
 */
async function intoProject(p: Plan, repo: string, title: string) {
  const [owner, name] = repo.split('/')
  try {
    if (!p.ghProject) {
      const r = await graphql<{ repository: { id: string; owner: { id: string } } }>(
        'query($o: String!, $n: String!) { repository(owner: $o, name: $n) { id owner { id } } }',
        { o: owner, n: name },
      )
      const made = await graphql<{ createProjectV2: { projectV2: { id: string; url: string } } }>(
        'mutation($i: CreateProjectV2Input!) { createProjectV2(input: $i) { projectV2 { id url } } }',
        { i: { ownerId: r.repository.owner.id, title: title.slice(0, 120), repositoryId: r.repository.id } },
      )
      p.ghProject = { ...made.createProjectV2.projectV2, added: [] }
      save()
    }
    for (const n of p.nodes) {
      if (
        (n.kind !== 'epic' && n.kind !== 'ticket') ||
        !n.created?.identifier?.startsWith('#') ||
        p.ghProject.added.includes(n.id)
      )
        continue
      // made before its GitHub id was kept: asked for it by its number
      if (!n.created.node) {
        n.created.node = (
          await gh<{ node_id: string }>(`/repos/${repo}/issues/${n.created.identifier.slice(1)}`)
        ).node_id
        save()
      }
      await graphql('mutation($i: AddProjectV2ItemByIdInput!) { addProjectV2ItemById(input: $i) { item { id } } }', {
        i: { projectId: p.ghProject.id, contentId: n.created.node },
      })
      p.ghProject.added.push(n.id)
      save()
    }
  } catch (e) {
    const m = (e as Error).message
    throw new Error(
      /scope|permission|not accessible|resource not accessible/i.test(m)
        ? `The issues are made, but GitHub didn't let Concierge make the project: its GitHub sign-in needs the "project" permission. Sign in again (the new sign-in asks for it), then Add to a GitHub project`
        : `The issues are made, but not the project: ${m}`,
    )
  }
}

/** Issues made before projects (or before the permission): put them in one now. */
export async function addToProject(id: string) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  const org = await planOrg(p),
    o = (await orgs().catch(() => [] as Org[])).find((x) => x.owner === org)
  if (o?.tracker !== 'github' || !o.repos[0]) throw new Error('This plan is not on GitHub')
  if (p.creating || p.busy) throw new Error('Wait for it to finish')
  Object.assign(p, { creating: true, error: undefined })
  save()
  void intoProject(p, o.repos[0], p.nodes.find((n) => n.kind === 'goal')?.title ?? p.title)
    .catch((e: Error) => {
      p.error = e.message.slice(0, 300)
    })
    .finally(() => {
      p.creating = false
      save()
    })
  return p
}

/** An issue's body on GitHub: what it still needs on top, its words, its estimate as the last line. */
const githubBody = (n: PlanNode) =>
  [
    n.refine ? `**Needs refinement:** ${n.refine}` : '',
    n.description,
    n.estimate ? `Estimate: ${n.estimate} points` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
async function createOnGithub(p: Plan, o: Org) {
  const repo = repoOf(p) && o.repos.includes(repoOf(p)!) ? repoOf(p)! : o.repos[0] // the plan's own repository, when it is one of the organization's
  if (!repo) throw new Error(`${o.owner} has no repository here to put the issues in: add one in Settings → Workspaces`)
  if (p.creating || p.busy) throw new Error('Wait for it to finish')
  mergeChanges(p)
  Object.assign(p, { creating: true, error: undefined })
  forget(p.id)
  save()
  void (async () => {
    try {
      const milestone = async (n: PlanNode, extra = '') => {
        const r = await ghSend<{ number: number; html_url: string }>('POST', `/repos/${repo}/milestones`, {
          title: n.title.slice(0, 250),
          description: [n.description, extra].filter(Boolean).join('\n\n').slice(0, 2000) || undefined,
          ...(n.target && { due_on: new Date(n.target).toISOString() }),
        })
        n.created = { id: String(r.number), url: r.html_url }
        save()
      }
      const me = (await getMe().catch(() => undefined))?.login // assigned to you: Ship lists them as your tickets
      const goal = p.nodes.find((n) => n.kind === 'goal')
      if (goal && !goal.created) await milestone(goal, p.brief)
      const milestoneOf = (n: PlanNode): number | undefined => {
        let x: PlanNode | undefined = n
        for (let i = 0; x && i < 50; i++) {
          x = p.nodes.find((y) => y.id === x!.parent)
          if (x?.kind === 'milestone' && x.created) return Number(x.created.id)
        }
        return goal?.created ? Number(goal.created.id) : undefined
      }
      for (const n of topDown(p.nodes)) {
        if (n.created || n.kind === 'goal') continue
        if (n.kind === 'milestone') {
          await milestone(n)
          continue
        }
        const body = githubBody(n)
        const r = await ghSend<{ id: number; node_id: string; number: number; html_url: string }>(
          'POST',
          `/repos/${repo}/issues`,
          {
            title: n.title.slice(0, 250),
            ...(body && { body }),
            ...(milestoneOf(n) && { milestone: milestoneOf(n) }),
            ...(me && { assignees: [me] }),
          },
        )
        n.created = { id: String(r.id), identifier: `#${r.number}`, url: r.html_url, node: r.node_id }
        n.synced = syncedOf(n) // as GitHub has it from now: what changes here later is pending
        save()
        // under its epic (or the ticket it splits): GitHub's sub-issues
        const up = p.nodes.find((y) => y.id === n.parent)
        if (up && (up.kind === 'epic' || up.kind === 'ticket') && up.created?.identifier) {
          await ghSend('POST', `/repos/${repo}/issues/${up.created.identifier.slice(1)}/sub_issues`, {
            sub_issue_id: r.id,
          }).catch((e: Error) =>
            console.warn(`plan ${p.id}: sub-issue ${r.number} under ${up.created!.identifier}: ${e.message}`),
          )
        }
      }
      // then what changed on the issues GitHub already had (their words, their estimate, open or closed), and the
      // dependencies between issues (GitHub's "blocked by")
      const failed: string[] = []
      const node = (id: string) => p.nodes.find((x) => x.id === id)
      const number = (n?: PlanNode) => n?.created?.identifier?.slice(1)
      for (const u of pendingOf(p, plans())) {
        if (u.kind === 'update') {
          const n = node(u.id)
          if (!number(n)) continue
          try {
            const st = u.patch.state
            await ghSend('PATCH', `/repos/${repo}/issues/${number(n)}`, {
              title: n!.title.slice(0, 250),
              body: githubBody(n!),
              ...(st === 'completed' && { state: 'closed', state_reason: 'completed' }),
              ...(st === 'canceled' && { state: 'closed', state_reason: 'not_planned' }),
              ...(st && st !== 'completed' && st !== 'canceled' && { state: 'open' }),
            })
            n!.synced = syncedOf(n!)
            save()
          } catch (e) {
            failed.push(`${n!.created!.identifier}: ${(e as Error).message.slice(0, 120)}`)
          }
        } else if (u.kind === 'link') {
          const a = node(u.from),
            b = node(u.to)
          if (!number(a) || !number(b)) continue
          try {
            await ghSend('POST', `/repos/${repo}/issues/${number(b)}/dependencies/blocked_by`, {
              issue_id: Number(a!.created!.id),
            })
            ;(p.related ??= []).push(u.id)
          } catch (e) {
            // a repository without issue dependencies: said once, not asked again at every Write
            ;(p.unwritable ??= []).push(u.id)
            console.warn(
              `plan ${p.id}: ${a!.created!.identifier} blocks ${b!.created!.identifier}: ${(e as Error).message}`,
            )
          }
          save()
        }
      }
      if (failed.length) p.error = `GitHub refused ${failed.slice(0, 3).join('; ')}`.slice(0, 300)
      await intoProject(p, repo, goal?.title ?? p.title)
    } catch (e) {
      p.error = (e as Error).message.slice(0, 300)
    }
    p.creating = false
    save()
  })()
  return p
}

// --- an existing Linear project ------------------------------------------------------------------
type LProject = {
  id: string
  name: string
  url: string
  description?: string
  content?: string
  startDate?: string
  targetDate?: string
  lead?: { id: string; name: string }
  members: { nodes: { id: string; name: string }[] }
  teams: { nodes: { id: string }[] }
  projectMilestones: { nodes: { id: string; name: string; targetDate?: string; description?: string }[] }
  issues: {
    nodes: {
      id: string
      identifier: string
      title: string
      description?: string
      priority?: number
      estimate?: number
      url: string
      state: { name: string; type: string }
      assignee?: { id: string; name: string }
      parent?: { id: string }
      projectMilestone?: { id: string }
      relations: { nodes: { type: string; relatedIssue: { id: string } }[] }
    }[]
  }
}
/** Projects to contribute to: the latest first, and whether you lead each. */
export async function linearProjects() {
  const r = await gql<{
    viewer: { id: string }
    projects: {
      nodes: { id: string; name: string; state: string; targetDate?: string; lead?: { id: string; name: string } }[]
    }
  }>(
    '{ viewer { id } projects(first: 100, orderBy: updatedAt) { nodes { id name state targetDate lead { id name } } } }',
  )
  return r.projects.nodes
    .filter((x) => x.state !== 'completed' && x.state !== 'canceled')
    .map((x) => ({
      id: x.id,
      name: x.name,
      targetDate: x.targetDate,
      lead: x.lead?.name,
      mine: x.lead?.id === r.viewer.id,
    }))
}
const PROJECT = `query($id: String!) { viewer { id } project(id: $id) {
  id name url description content startDate targetDate lead { id name } members { nodes { id name } } teams { nodes { id } }
  projectMilestones { nodes { id name targetDate description } } } }`
// its issues, a page at a time (all of them in one query is more than Linear allows)
const ISSUES = `query($id: String!, $after: String) { project(id: $id) { issues(first: 50, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes { id identifier title description priority estimate url state { name type } assignee { id name } parent { id } projectMilestone { id }
    relations(first: 20) { nodes { type relatedIssue { id } } } } } } }`
async function projectOf(id: string): Promise<{ viewer: string; project: LProject }> {
  const r = await gql<{ viewer: { id: string }; project: Omit<LProject, 'issues'> }>(PROJECT, { id })
  const issues: LProject['issues']['nodes'] = []
  for (let after: string | undefined, i = 0; i < 20; i++) {
    const q = await gql<{
      project: { issues: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: LProject['issues']['nodes'] } }
    }>(ISSUES, { id, after })
    issues.push(...q.project.issues.nodes)
    if (!q.project.issues.pageInfo.hasNextPage) break
    after = q.project.issues.pageInfo.endCursor
  }
  return { viewer: r.viewer.id, project: { ...r.project, issues: { nodes: issues } } }
}

/** Bring a project into the plan, or bring the plan up to date with it: what is in Linear is the truth for what is there. */
export function mergeProject(p: Plan, pr: LProject, viewer: string) {
  p.project = {
    id: pr.id,
    name: pr.name,
    url: pr.url,
    lead: pr.lead?.id === viewer,
    leadName: pr.lead?.name,
    vision: pr.content || pr.description || '',
    startDate: pr.startDate,
    targetDate: pr.targetDate,
    members: pr.members.nodes.length,
    syncedAt: new Date().toISOString(),
  }
  p.team ??= pr.teams.nodes[0]?.id
  p.members = pr.members.nodes.map((m) => ({ id: m.id, name: m.name }))
  const byLinear = new Map(p.nodes.filter((n) => n.created).map((n) => [n.created!.id, n]))
  let goal = p.nodes.find((n) => n.kind === 'goal')
  if (!goal) {
    goal = { id: 'g', kind: 'goal', title: pr.name }
    p.nodes.unshift(goal)
  }
  Object.assign(goal, { title: pr.name, created: { id: pr.id, url: pr.url } })
  const idOf = new Map<string, string>([[pr.id, goal.id]])
  for (const m of pr.projectMilestones.nodes) {
    const n =
      byLinear.get(m.id) ??
      (() => {
        const x: PlanNode = { id: `m:${m.id.slice(0, 6)}`, kind: 'milestone', title: m.name }
        p.nodes.push(x)
        return x
      })()
    Object.assign(n, {
      title: m.name,
      kind: 'milestone',
      parent: goal.id,
      target: m.targetDate,
      description: m.description,
      created: { id: m.id, url: pr.url },
    })
    idOf.set(m.id, n.id)
  }
  const hasKids = new Set(pr.issues.nodes.map((i) => i.parent?.id).filter(Boolean))
  for (const i of pr.issues.nodes) {
    const n =
      byLinear.get(i.id) ??
      (() => {
        const x: PlanNode = { id: i.identifier, kind: 'ticket', title: i.title }
        p.nodes.push(x)
        return x
      })()
    Object.assign(n, {
      kind: hasKids.has(i.id) ? 'epic' : 'ticket',
      created: { id: i.id, identifier: i.identifier, url: i.url },
    })
    idOf.set(i.id, n.id)
  }
  // its fields, once every node has its id (a parent is its parent issue, else its milestone, else the project). What
  // you changed here since the last write stays yours, pending; the rest is as Linear has it (planSync.ts)
  for (const i of pr.issues.nodes) {
    const n = p.nodes.find((x) => x.id === idOf.get(i.id))!
    takeTracker(n, linearSnap(i, idOf, goal.id), { first: 'tracker', stateName: i.state.name })
    if ((n.assigneeId ?? '') === (i.assignee?.id ?? '')) n.assignee = i.assignee?.name
  }
  const made = (p.related ??= [])
  for (const i of pr.issues.nodes)
    for (const rel of i.relations.nodes) {
      const from = idOf.get(i.id),
        to = idOf.get(rel.relatedIssue.id)
      if (rel.type !== 'blocks' || !from || !to) continue
      if (!p.links.some((l) => l.from === from && l.to === to)) p.links.push({ from, to })
      if (!made.includes(`${from}>${to}`)) made.push(`${from}>${to}`)
    }
  p.outside = outsideOf(pr, idOf)
  p.linearProject = pr.id
  p.trackedAt = new Date().toISOString()
}
/** An issue as Linear has it, in the plan's terms (planSync.ts): its parent as the plan's node. */
const linearSnap = (i: LProject['issues']['nodes'][number], idOf: Map<string, string>, goal: string): Synced => ({
  title: i.title,
  description: rawDesc(i.description),
  priority: i.priority || 0,
  estimate: i.estimate || 0,
  parent: (i.parent && idOf.get(i.parent.id)) || (i.projectMilestone && idOf.get(i.projectMilestone.id)) || goal,
  assigneeId: i.assignee?.id ?? '',
  state: i.state.type,
})
/** The project's blocks that reach an issue outside it: another plan's ticket, if a plan has it (planFlow.ts seenTies). */
const outsideOf = (pr: LProject, idOf: Map<string, string>) =>
  pr.issues.nodes.flatMap((i) =>
    i.relations.nodes
      .filter((rel) => rel.type === 'blocks' && idOf.has(i.id) && !idOf.has(rel.relatedIssue.id))
      .map((rel) => `${idOf.get(i.id)}>${rel.relatedIssue.id}`),
  )

/**
 * A plan's tickets as its tracker has them now: their states and who has them, and the blocks that reach other plans.
 * Lighter than a sync: nothing of the plan's own (titles, parents, order) is touched, so it runs by itself.
 */
export async function refreshTracker(id: string) {
  const p = planOf(id)
  if (!p || p.busy || p.creating) return
  const onGithub = p.nodes.filter((n) => n.created?.node)
  if (onGithub.length) {
    const ids = onGithub.map((n) => n.created!.node!).slice(0, 100)
    const r = await graphql<{
      nodes: ({ id?: string; state?: string; stateReason?: string; title?: string; body?: string } | null)[]
    }>('query($ids: [ID!]!) { nodes(ids: $ids) { ... on Issue { id state stateReason title body } } }', { ids })
    for (const i of r.nodes) {
      const n = i?.id && onGithub.find((x) => x.created!.node === i.id)
      if (!n || !i?.state) continue
      const state =
        i.state !== 'CLOSED'
          ? { name: 'Open', type: n.assignee ? 'started' : 'unstarted' }
          : i.stateReason === 'NOT_PLANNED' || i.stateReason === 'DUPLICATE'
            ? { name: 'Not planned', type: 'canceled' }
            : { name: 'Closed', type: 'completed' }
      // as GitHub has it (its estimate is a line of its body); your changes since the last write stay, pending
      takeTracker(
        n,
        {
          ...syncedOf(n),
          title: i.title ?? n.title,
          description: rawDesc(i.body),
          estimate: Number(/(?:^|\n)Estimate: (\d+(?:\.\d+)?) points\s*$/.exec(i.body ?? '')?.[1] ?? 0),
          state: state.type,
        },
        { first: 'keep', only: ['state'], stateName: state.name },
      )
    }
    // GitHub's own "blocked by" between issues, where the repository has it: a query of its own, so a GitHub without
    // it (an older Enterprise) still gives the states
    const dep = await graphql<{ nodes: ({ id?: string; blockedBy?: { nodes: { id: string }[] } } | null)[] }>(
      'query($ids: [ID!]!) { nodes(ids: $ids) { ... on Issue { id blockedBy(first: 20) { nodes { id } } } } }',
      { ids },
    ).catch(() => undefined)
    if (dep) {
      const mine = new Map(onGithub.map((n) => [n.created!.node!, n.id]))
      p.outside = dep.nodes.flatMap((i) =>
        i?.id && mine.has(i.id)
          ? (i.blockedBy?.nodes ?? []).filter((b) => !mine.has(b.id)).map((b) => `${b.id}>${mine.get(i.id!)}`)
          : [],
      )
    }
  }
  // in Linear: the project the plan is linked to, or the one made for its goal
  const goal = p.nodes.find((n) => n.kind === 'goal')
  const project =
    p.project?.id ?? (goal?.created && !goal.created.node && !onGithub.length ? goal.created.id : undefined)
  if (project && hasKey()) {
    const { project: pr } = await projectOf(project)
    const byLinear = new Map(p.nodes.filter((n) => n.created).map((n) => [n.created!.id, n]))
    const idOf = new Map([...byLinear].map(([lin, n]) => [lin, n.id]))
    for (const i of pr.issues.nodes) {
      const n = byLinear.get(i.id)
      if (!n) continue
      // its state and who has it, unless you changed them here since (pending). An item never compared with Linear
      // is left as it is, and what Linear has is noted: the differences show as pending, for you to write or not
      takeTracker(n, linearSnap(i, idOf, goal?.id ?? ''), {
        first: 'keep',
        only: ['state', 'assigneeId'],
        stateName: i.state.name,
      })
      if ((n.assigneeId ?? '') === (i.assignee?.id ?? '')) n.assignee = i.assignee?.name
    }
    p.outside = outsideOf(pr, new Map([...byLinear].map(([lin, n]) => [lin, n.id])))
    p.linearProject = project
    // the dependencies between projects, a query of its own: a workspace without them still gives the rest
    const deps = await gql<{
      project: {
        relations: { nodes: { anchorType: string; relatedAnchorType: string; relatedProject?: { id: string } }[] }
        inverseRelations: { nodes: { anchorType: string; relatedAnchorType: string; project?: { id: string } }[] }
      }
    }>(
      `query($id: String!) { project(id: $id) {
        relations(first: 50) { nodes { anchorType relatedAnchorType relatedProject { id } } }
        inverseRelations(first: 50) { nodes { anchorType relatedAnchorType project { id } } } } }`,
      { id: project },
    ).catch(() => undefined)
    if (deps) p.projectBefore = projectsBefore(deps.project.relations.nodes, deps.project.inverseRelations.nodes)
  }
  p.trackedAt = new Date().toISOString()
  save()
}
/**
 * Every plan that has tickets in a tracker, kept in step with it (the ones read longest ago first, a few at a time),
 * then what follows: a plan whose wait is over is told once.
 */
export async function flowTick(now = Date.now()) {
  const due = plans()
    .filter((p) => p.nodes.some((n) => n.created) && now - Date.parse(p.trackedAt ?? '1970-01-01') > 10 * 60_000)
    .sort((a, b) => (a.trackedAt ?? '').localeCompare(b.trackedAt ?? ''))
    .slice(0, 6)
  for (const p of due) await refreshTracker(p.id).catch(() => {})
}
export async function linkProject(id: string, projectId: string) {
  const p = planOf(id)
  if (!p) throw new Error('No such plan')
  const r = await projectOf(projectId)
  mergeProject(p, r.project, r.viewer)
  forget(id)
  p.at = new Date().toISOString()
  save()
  return p
}
export const syncProject = (id: string) => {
  const p = planOf(id)
  if (!p?.project) throw new Error('Not linked to a Linear project')
  return linkProject(id, p.project.id)
}

/** The proposed vision, into the project (only one you lead): its long description in Linear. */
export async function applyVision(id: string) {
  const p = planOf(id)
  if (!p?.project || !p.vision) throw new Error('No new vision to apply')
  if (!p.project.lead)
    throw new Error(`Only the project's lead (${p.project.leadName ?? 'someone else'}) changes its vision`)
  await gql('mutation($id: String!, $i: ProjectUpdateInput!) { projectUpdate(id: $id, input: $i) { success } }', {
    id: p.project.id,
    i: { content: p.vision },
  })
  p.project.vision = p.vision
  p.vision = undefined
  save()
  return p
}

// --- initiatives (initiative.ts) ---------------------------------------------------------------------------------

/** Each epic of an initiative's map not made a project yet becomes one: a plan inside it, carrying its tickets, with a
 *  project's appetite. Returns the plans made. */
export function splitIntoProjects(id: string): Plan[] {
  const i = planOf(id)
  if (!i) throw new Error('No such plan')
  if (i.kind !== 'initiative') throw new Error('Only an initiative splits into projects')
  if (i.busy) throw new Error('Wait for the planner to finish')
  mergeChanges(i)
  const made = projectsOf(i).map((x) => {
    const p = newPlan(x.title, x.brief, i.method, PROJECT_WEEKS, i.org, undefined, i.id)
    Object.assign(p, { nodes: x.nodes, links: x.links, ...(i.team && { team: i.team }) })
    i.split = { ...i.split, [x.from]: p.id }
    return p
  })
  save()
  return made
}

/** The initiative in its tracker: in Linear a Linear initiative, its projects that are made linked to it; on GitHub one
 *  Project board with every project's issues. Again later: what was made since is linked or added. */
export async function putInitiative(id: string): Promise<{ url?: string; waiting: string[] }> {
  const i = planOf(id)
  if (!i) throw new Error('No such plan')
  if (i.kind !== 'initiative') throw new Error('Not an initiative')
  const members = plans().filter((x) => x.within === i.id)
  const org = await planOrg(i),
    o = (await orgs().catch(() => [] as Org[])).find((x) => x.owner === org)
  if (o?.tracker === 'github') {
    const repo = o.repos[0]
    if (!repo) throw new Error(`${o.owner} has no repository here: add one in Settings → Workspaces`)
    // its board holds the projects' issues: each one its project's goal and epics and tickets, added once
    const view = {
      ...i,
      nodes: members.flatMap((m) => m.nodes.map((n) => ({ ...n, id: `${m.id}:${n.id}` }))),
    } as Plan
    await intoProject(view, repo, i.title)
    i.ghProject = view.ghProject
    save()
    return {
      url: i.ghProject?.url,
      waiting: members.filter((m) => !m.nodes.some((n) => n.created)).map((m) => m.title),
    }
  }
  if (!i.linearInitiative) {
    const r = await gql<{ initiativeCreate: { initiative: { id: string; url: string } } }>(
      'mutation($i: InitiativeCreateInput!) { initiativeCreate(input: $i) { initiative { id url } } }',
      { i: { name: i.title.slice(0, 250), description: i.brief.slice(0, 5000) || undefined } },
    )
    i.linearInitiative = r.initiativeCreate.initiative
    save()
  }
  const waiting: string[] = []
  for (const m of members) {
    const project = m.project?.id ?? m.nodes.find((n) => n.kind === 'goal')?.created?.id
    if (!project) {
      waiting.push(m.title)
      continue
    }
    if (i.linked?.includes(project)) continue
    await gql('mutation($i: InitiativeToProjectCreateInput!) { initiativeToProjectCreate(input: $i) { success } }', {
      i: { initiativeId: i.linearInitiative.id, projectId: project },
    })
    i.linked = [...(i.linked ?? []), project]
    save()
  }
  return { url: i.linearInitiative.url, waiting }
}
