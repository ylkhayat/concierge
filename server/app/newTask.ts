// New work from the chat: words that match no pull request, ticket or agent become a ticket, and an agent starts on
// it (the front desk's `new` target, frontDesk.ts). Where the ticket lives follows the publish switch (publish.ts):
// with publishing on it is made at once in the repository's tracker, assigned to you, and that tracker holds it.
// With publishing off nothing may leave the machine, so nothing is made: the message says so and keeps the words.
// (A task held in Concierge until Publish is the next part: until then read-only cannot start new work from here.)
import { ghSend, getMe } from '../github.ts'
import { issueKeys, keyFor } from '../issues.ts'
import { gql } from '../linear.ts'
import { orgs } from '../orgs.ts'
import { linearTeams } from '../plans.ts'
import { publishOn } from '../publish.ts'
import { enqueueExec } from '../run/execRuns.ts'
import { config } from '../store.ts'

export const TITLE_MAX = 80
/** A ticket's title from the words: their first sentence or line, with a capital, cut at a word. */
export function titleOf(text: string): string {
  const first = (text.trim().split(/\n/)[0] ?? '').replace(/\s+/g, ' ').trim()
  const sentence = /^(.{12,}?[.!?])(?:\s|$)/.exec(first)?.[1] ?? first
  const cut =
    sentence.length > TITLE_MAX
      ? `${sentence.slice(0, TITLE_MAX).replace(/\s+\S*$/, '')}…`
      : sentence.replace(/[.!]$/, '')
  return cut.charAt(0).toUpperCase() + cut.slice(1)
}

export type Made = { ok: true; id: string; run?: string } | { ok: false; error: string }
// the same words twice while the first ticket is being made (two tabs, a retry): one ticket
const making = new Map<string, Promise<Made>>()

/** Make the ticket for these words in `repo`'s tracker and start an agent on it. */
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
  if (!publishOn())
    return {
      ok: false,
      error: 'Publishing is off, so no ticket can be made for new work. Turn it on, or say this on a ticket',
    }
  const title = titleOf(text)
  const body = `${text.trim()}\n\nStarted from Concierge's chat.`
  let id: string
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
      id = made.issueCreate.issue.identifier
    } else {
      const k = [...issueKeys].find(([, r]) => r === repo)?.[0] ?? keyFor(repo, (x) => x in config.exec.repoByPrefix)
      const r = await ghSend<{ number: number }>('POST', `/repos/${repo}/issues`, {
        title,
        body,
        assignees: [await getMe()],
      })
      id = `${k}-${r.number}`
    }
  } catch (e) {
    return { ok: false, error: `Couldn't make its ticket: ${(e as Error).message.split('\n')[0].slice(0, 200)}` }
  }
  // the ticket is not in the board yet (its next read brings it): the run is given the words, as its page shows them
  const run = enqueueExec([id], repo, false, { said: text.trim(), byYou: true })
  return { ok: true, id, ...(run && { run: `exec:${run.id}` }) }
}
