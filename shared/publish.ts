// What Publish will do, in words, before it does it: which pull requests it lands, how many fixes it pushes and how
// many replies it posts, and what it leaves as it is. Every place with a Publish button (a pull request's page, a
// stack's, a row, the phone) reads it from here, so the sentence under your press is the same everywhere. It decides
// nothing: what may land is the server's plan (server/pipeline.ts), sent with each pull request.

/** What Concierge holds for a pull request until you press Publish. */
export type Held = { fixes: number; replies: number }
/** What is read of a pull request (PrView has all of it). */
export type PublishFacts = {
  id: string
  number: number
  status?: string
  held?: Held
  behindBase?: unknown
  rerequestOn?: boolean
  lane?: string
  job?: { kind?: string }
  stack?: unknown[]
  plan?: { land?: { ids: string[]; post: string[] }; landing?: string[]; stop?: { id: string; lane: string } }
  op?: { action: string; state: string; endedAt?: string; result?: string; error?: string; last?: string }
}
export type Publishing = {
  /** the button's words: "Publish", or "Publish 3 PRs" when it lands several */
  label: string
  /** what is held, short, beside the button at rest: "2 fixes · 3 replies" */
  held: string
  /** what the second press does, in full: "Push 2 fixes and post 3 replies on #107." */
  does: string
  /** what it leaves as it is: "#110 is restacked on top, unchanged." */
  also?: string
  /** the pull requests whose fixes it pushes, and those whose replies it posts (ids) */
  lands: string[]
  posts: string[]
  /** what it did, once it has: "2 fixes pushed · 3 replies posted" */
  did: string
  /** it can't go now, and why ("#922 is still being worked on") */
  off?: string
  /** a land is under way: the button says Publishing until it ends */
  running?: boolean
  /** what the land is doing right now */
  step?: string
  /** the last land failed, and why */
  failed?: string
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const fixes = (n: number) => count(n, 'fix', 'fixes'),
  replies = (n: number) => count(n, 'reply', 'replies')

/** "2 fixes · 3 replies"; nothing counted says nothing. */
export const sayHeld = (h: Held | undefined): string =>
  [h?.fixes && fixes(h.fixes), h?.replies && replies(h.replies)].filter(Boolean).join(' · ')

const MOST = 4 // names after which a list says how many more there are
/** "#107, #108 and #111", and "#107, #108, #109 and 6 more" past a few. */
export function sayPrs(ns: number[]): string {
  const names = ns.map((n) => `#${n}`)
  if (names.length > MOST) return `${names.slice(0, MOST - 1).join(', ')} and ${names.length - MOST + 1} more`
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
}

const sum = (hs: Held[]): Held => ({
  fixes: hs.reduce((n, h) => n + h.fixes, 0),
  replies: hs.reduce((n, h) => n + h.replies, 0),
})
const some = (h: Held | undefined) => !!h && h.fixes + h.replies > 0
const isPublish = (o: PublishFacts['op']) => o?.action === 'publish'
const firstLine = (t: string | undefined) => t?.split('\n')[0].trim() || undefined

/** The sentence for what lands. Fixes and replies on the same pull requests are one clause; on others, each names its own. */
function sentence(on: { number: number; held: Held }[]): string {
  const all = sum(on.map((x) => x.held)),
    pushed = on.filter((x) => x.held.fixes).map((x) => x.number),
    posted = on.filter((x) => x.held.replies).map((x) => x.number)
  if (all.fixes && all.replies)
    return `${pushed.join() === posted.join() || on.length > 2 ? `Push ${fixes(all.fixes)} and post ${replies(all.replies)} on ${sayPrs(on.map((x) => x.number))}` : `Push ${fixes(all.fixes)} to ${sayPrs(pushed)} and post ${replies(all.replies)} on ${sayPrs(posted)}`}.`
  if (all.fixes) return `Push ${fixes(all.fixes)} to ${sayPrs(pushed)}.`
  if (all.replies) return `Post ${replies(all.replies)} on ${sayPrs(posted)}.`
  // (what is held was not counted: an older run's, which says only that there is something)
  return `Push the fixes and post the replies on ${sayPrs(on.map((x) => x.number))}.`
}
const past = (h: Held) =>
  [h.fixes && `${fixes(h.fixes)} pushed`, h.replies && `${replies(h.replies)} posted`].filter(Boolean).join(' · ') ||
  'Published'

/** Publish for one pull request, or for the stack it is in (`all`: every pull request known, itself included). It is
 *  the stack's whenever there is one: a stack lands together. Nothing to publish, nothing under way: undefined. */
export function publishOf(p: PublishFacts, all: PublishFacts[], ready = false): Publishing | undefined {
  const stacked = (p.stack?.length ?? 0) > 1
  const byId = new Map(all.map((x) => [x.id, x]))
  byId.set(p.id, p)
  const { land, landing = [], stop } = p.plan ?? {}
  const get = (id: string) => byId.get(id)
  const members = stacked ? all.filter((x) => x.plan && x.id !== p.id && sameStack(x, p)).concat(p) : [p]

  const ops = members.filter((x) => isPublish(x.op))
  const at = ops.find((x) => x.op!.state === 'running')
  // (a rebase holds the same lock as a land: it is not Publish that runs then, and Publish waits for it)
  const other = members.some((x) => x.op?.state === 'running' && !isPublish(x.op))
  const running =
    !!at ||
    (!other && (landing.length > 0 || members.some((x) => x.lane === 'landing'))) ||
    (!stacked && p.status === 'posting' && p.job?.kind === 'publish')
  const broke = running ? undefined : ops.find((x) => x.op!.state === 'failed')
  const failed = broke && (firstLine(broke.op!.error ?? broke.op!.result) ?? 'It did not go through')

  // what this press carries: a fix wherever the land goes, a reply only where nothing is left to decide
  const on = (stacked ? (land?.ids ?? []) : [p.id]).flatMap((id) => {
    const x = get(id)
    if (!x) return []
    const posts = !stacked || !!land?.post.includes(id)
    const held: Held = { fixes: x.held?.fixes ?? 0, replies: posts ? (x.held?.replies ?? 0) : 0 }
    return some(held) || posts ? [{ id, number: x.number, held }] : []
  })
  const heldBy = members.filter((x) => some(x.held))
  const base = { running: running || undefined, step: firstLine(at?.op!.last), failed }

  if (!on.length) {
    const behind = (land?.ids ?? []).map(get).filter((x) => x?.behindBase) as PublishFacts[]
    if (behind.length)
      return {
        ...base,
        label: 'Publish',
        held: count(behind.length, 'branch behind', 'branches behind'),
        does: `Restack ${sayPrs(behind.map((x) => x.number))} on the pull request below it. There is nothing to post.`,
        lands: [],
        posts: [],
        did: `${sayPrs(behind.map((x) => x.number))} restacked`,
      }
    const held = sum(heldBy.map((x) => x.held!))
    if (!running && !failed && !some(held) && !ready) return undefined
    const by = stop && get(stop.id)
    return {
      ...base,
      label: 'Publish',
      held: sayHeld(held),
      does: sentence([{ number: p.number, held }]),
      lands: heldBy.map((x) => x.id),
      posts: heldBy.map((x) => x.id),
      did: past(held),
      ...(!running &&
        some(held) &&
        stacked && {
          off: other
            ? 'Waits for the rebase that is running'
            : by
              ? waits(by.number, stop.lane)
              : 'Nothing in this stack can land yet',
        }),
    }
  }
  if (!stacked && !some(on[0].held) && !ready && !running && !failed) return undefined

  const total = sum(on.map((x) => x.held))
  const lands = new Set(on.map((x) => x.id))
  const kept = heldBy.filter((x) => !lands.has(x.id)).map((x) => x.number)
  const from = (land?.ids ?? []).indexOf(on[0].id)
  const moved = (land?.ids ?? [])
    .slice(from + 1)
    .filter((id) => !lands.has(id))
    .flatMap((id) => get(id)?.number ?? [])
  const also = [
    moved.length && `${sayPrs(moved)} ${moved.length > 1 ? 'are' : 'is'} restacked on top, unchanged.`,
    kept.length && `${sayPrs(kept)} ${kept.length > 1 ? 'stay' : 'stays'} held.`,
    p.rerequestOn && 'Reviewers who have not approved are asked again.',
  ].filter(Boolean)
  return {
    ...base,
    label: on.length > 1 ? `Publish ${on.length} PRs` : 'Publish',
    held: sayHeld(total),
    does: sentence(on),
    lands: on.filter((x) => x.held.fixes).map((x) => x.id),
    posts: on.filter((x) => x.held.replies).map((x) => x.id),
    did: past(total),
    ...(also.length && { also: also.join(' ') }),
  }
}

const sameStack = (a: PublishFacts, b: PublishFacts) => {
  const ids = (x: PublishFacts) => ((x.stack ?? []) as { number: number }[]).map((m) => m.number)
  const repo = (id: string) => id.split('#')[0]
  return repo(a.id) === repo(b.id) && ids(b).includes(a.number)
}
const waits = (n: number, lane: string) =>
  lane === 'busy'
    ? `Waits for #${n}: an agent is working on it`
    : lane === 'todo'
      ? `Waits for #${n}: an agent takes it next`
      : `Waits for #${n}`

/** Concierge's own direction that is Publish and nothing else: where a page has its Publish button, that is it. */
export const publishOnly = (d: { by?: string; steps: { act: string }[] }) =>
  d.by === 'concierge' && d.steps.length > 0 && d.steps.every((m) => m.act === 'publish')
