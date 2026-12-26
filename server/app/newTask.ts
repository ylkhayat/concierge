// New work from the chat: words that match no pull request, ticket or agent become a ticket, and an agent starts on
// it (the front desk's `new` target, frontDesk.ts). Where the ticket lives follows the publish switch (publish.ts):
// with publishing on it is made at once in the repository's tracker, assigned to you, and that tracker holds it.
// With publishing off nothing may leave the machine: the task is held in Concierge as a draft (drafts.ts), worked like
// a ticket, and made a real one when you publish it (publishDraft), which keeps its runs, its place and its branch.
import { ghSend, getMe } from '../github.ts'
import { issueKeys, keyFor } from '../issues.ts'
import { gql } from '../linear.ts'
import { orgs } from '../orgs.ts'
import { linearTeams } from '../plans.ts'
import { asTicket, branchOf, draftRepos, isDraft, nextId, rekey, titleOf, type Draft } from '../drafts.ts'
import { publishOn } from '../publish.ts'
import { enqueueExec, ticketBusy } from '../run/execRuns.ts'
import { config, save, state } from '../store.ts'
import { execBoard, forgetBoard } from './ticketBoard.ts'

export type Made = { ok: true; id: string; run?: string; draft?: true } | { ok: false; error: string }
// the same words twice while the first ticket is being made (two tabs, a retry): one ticket
const making = new Map<string, Promise<Made>>()

/** Make the ticket for these words in `repo` (a draft while publishing is off) and start an agent on it. */
export function newTask(repo: string, text: string): Promise<Made> {
  const key = `${repo}\n${text}`
  const was = making.get(key)
  if (was) return was
  const p = make(repo, text).finally(() => making.delete(key))
  making.set(key, p)
  return p
}
async function make(repo: string, text: string): Promise<Made> {
  if (!config.repos[repo]) return { ok: false, error: `No local checkout for ${repo}` }
  const title = titleOf(text)
  if (!publishOn()) {
    const d = addDraft(repo, title, text.trim())
    const run = enqueueExec([d.id], repo, false, { said: d.text, byYou: true })
    return { ok: true, id: d.id, draft: true, ...(run && { run: `exec:${run.id}` }) }
  }
  const made = await makeTicket(repo, title, `${text.trim()}\n\nStarted from Concierge's chat.`)
  if (!made.ok) return made
  // the ticket is not in the board yet (its next read brings it): the run is given the words, as its page shows them
  const run = enqueueExec([made.id], repo, false, { said: text.trim(), byYou: true })
  return { ok: true, id: made.id, ...(run && { run: `exec:${run.id}` }) }
}

/** A ticket in `repo`'s tracker (Linear, or a GitHub issue), assigned to you. Refused by the switch while publishing is off, unless a click grants it. */
async function makeTicket(
  repo: string,
  title: string,
  body: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const org = (await orgs()).find((o) => o.owner === repo.split('/')[0])
    if (org?.tracker === 'linear') {
      const prefix = Object.entries(config.exec.repoByPrefix).find(([, r]) => r === repo)?.[0]
      if (!prefix)
        return { ok: false, error: `No Linear team works in ${repo}: give it one under Settings › Workspaces` }
      const team = (await linearTeams()).find((t) => t.key === prefix)
      if (!team) return { ok: false, error: `Linear has no team ${prefix} your key can see` }
      const me = await gql<{ viewer: { id: string } }>('{ viewer { id } }')
      const made = await gql<{ issueCreate: { issue: { identifier: string } } }>(
        'mutation($i: IssueCreateInput!) { issueCreate(input: $i) { issue { identifier } } }',
        { i: { teamId: team.id, title, description: body, assigneeId: me.viewer.id } },
      )
      return { ok: true, id: made.issueCreate.issue.identifier }
    }
    const k = [...issueKeys].find(([, r]) => r === repo)?.[0] ?? keyFor(repo, (x) => x in config.exec.repoByPrefix)
    const r = await ghSend<{ number: number }>('POST', `/repos/${repo}/issues`, {
      title,
      body,
      assignees: [await getMe()],
    })
    return { ok: true, id: `${k}-${r.number}` }
  } catch (e) {
    return { ok: false, error: `Couldn't make its ticket: ${(e as Error).message.split('\n')[0].slice(0, 200)}` }
  }
}

// ── drafts: the state ───────────────────────────────────────────────────────────────────────────────────────────────
/** The drafts not yet published, oldest first. Also keeps the id → repository map every ticket lookup reads. */
export function openDrafts(): Draft[] {
  const all = Object.values(state.drafts ?? {})
  draftRepos.clear()
  for (const d of all) if (!d.ticket) draftRepos.set(d.id, d.repo)
  return all.filter((d) => !d.ticket).sort((a, b) => a.at.localeCompare(b.at))
}
export const draftOf = (id: string) => (isDraft(id) ? state.drafts?.[id] : undefined)
function addDraft(repo: string, title: string, text: string): Draft {
  const all = (state.drafts ??= {})
  const d: Draft = {
    id: nextId(Object.keys(all)),
    repo,
    title,
    text,
    branch: branchOf(title),
    at: new Date().toISOString(),
  }
  all[d.id] = d
  draftRepos.set(d.id, repo)
  // on the board at once: its next read lists it again from the record
  execBoard.tickets = [...execBoard.tickets.filter((t) => t.id !== d.id), asTicket(d)]
  forgetBoard()
  save('drafts')
  return d
}

const publishing = new Set<string>()
/** Your click: the draft becomes a real ticket, and what named the draft (its runs, its place) names that ticket. */
export async function publishDraft(
  id: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string; status: 400 | 404 | 409 | 502 }> {
  const d = draftOf(id)
  if (!d) return { ok: false, error: 'No such draft', status: 404 }
  if (d.ticket) return { ok: true, id: d.ticket } // pressed twice: the one ticket
  if (ticketBusy(id)) return { ok: false, error: 'Its agent is at work: publish it when the run ends', status: 409 }
  if (publishing.has(id)) return { ok: false, error: 'It is being published', status: 409 }
  publishing.add(id)
  try {
    const made = await makeTicket(d.repo, d.title, `${d.text}\n\nStarted from Concierge's chat.`)
    if (!made.ok) return { ...made, status: 502 }
    d.ticket = made.id
    d.publishedAt = new Date().toISOString()
    draftRepos.delete(id)
    const changed = rekey(state, id, made.id)
    // the board shows it under its real id at once (its next read brings the tracker's own record)
    execBoard.tickets = execBoard.tickets.map((t) =>
      t.id === id ? { ...asTicket(d), id: made.id, state: 'Todo', source: undefined } : t,
    )
    save('drafts', ...changed)
    forgetBoard()
    return { ok: true, id: made.id }
  } finally {
    publishing.delete(id)
  }
}
