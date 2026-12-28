// --- a task handed to another agent from a PR's discussion or chat: onto the ticket it names, or a new ticket made in
import { createHash } from 'node:crypto'
import { settled as needsNoReply } from '../judge.ts'
import { ghSend, getMe, gh } from '../github.ts'
import { issueOf, keyFor } from '../issues.ts'
import { gql, ticketEnded } from '../linear.ts'
import { execCommand } from '../exec.ts'
import { stepHash } from '../next.ts'
import { perPass } from '../onePass.ts'
import { routeSteps } from '../reply.ts'
import { fleet } from '../fleet.ts'
import { tell, bus, note, enqueueExec, ticketBusy, enqueue } from '../runner.ts'
import { kindOf } from '../providers.ts'
import { uncovered } from '../replies.ts'
import { slot } from '../roles.ts'
import { linearTeams } from '../plans.ts'
import { config, save, state, type ExecRun, type Job, type Pr } from '../store.ts'
import { orgs } from '../orgs.ts'
import { bodyOf } from '../routes/validate.ts'
import { boardHint } from '../../shared/board.ts'
import { BoxAsk, BoxNote, ThreadTurn, Words } from '../../shared/api.ts'
import { addTurn, dropTurn, heldOf, sendHeld } from '../threads.ts'
import { addNote, askFor, dropNote, heldOf as heldNotes, sendHeld as sendNotes } from '../notes.ts'
import { once } from './alertsFeed.ts'
import { REPLY_NOTE, continueExec } from './answers.ts'
import { driverFor, driverKey, driverTag, sentOn } from './drivers.ts'
import { pr } from './scopeView.ts'
import { treeChain } from './selfCheck.ts'
import { driveStack, followUpNote, replyRun, sendReply } from './stackMoves.ts'
import { TICKET_ID, pollTickets } from './ticketBoard.ts'
import { logged } from './webhookIntake.ts'
import { app, linkMentions, rememberSaid } from './works.ts'
import { issueKeys } from '../issues.ts'
import { scoped, type Pick } from '../modelChoice.ts'
import { modelNote, pickOf } from '../routes/models.ts'

// the workspace's tracker (Linear for an organization that manages its work there, else the repo's GitHub issues),
// assigned to you; then its own Ship run starts with the brief, and the PR's feed says where it went
export const making = new Set<string>() // PRs a handover ticket is being made for now
/** Your words to a PR's agent, as its own box sends them: what names another of your PRs goes to that one's agent. */
export function replyPr(p: Pr, msg: string, linked: string) {
  if (state.driven?.[p.id]) state.driven[p.id].runs = 0
  // steps that name another open PR of the same repo go to that PR's agent, as a handover with this one's last word
  // only my own PRs have an agent of mine to take work; a review PR's agent reviews, and someone else's branch isn't ours
  const peers = new Map(
    Object.values(state.prs)
      .filter((x) => x.repo === p.repo && !x.closed && x.id !== p.id && x.mine)
      .map((x) => [x.number, x]),
  )
  // a step for a PR that isn't mine (someone else's, or not tracked): no agent can take it, so this agent drafts a
  // comment to that PR's author instead of being told to do it (which it would refuse, and suggest again)
  const route = routeSteps(msg, p.number, new Set(peers.keys()))
  const { there } = route,
    foreign = { here: route.here, there: route.foreign }
  const askAuthor = [...foreign.there].map(
    ([n, lines]) =>
      `For #${n}, which isn't my PR (no agent of mine works on it, and its branch isn't ours): draft a short comment to its author asking for the following, show it to me, and don't post it or change their branch.\n${lines.join('\n')}`,
  )
  const here = [foreign.here, ...askAuthor].filter(Boolean).join('\n\n')
  const record = (to: number, lines: string[]) => {
    p.handoffs = [
      ...(p.handoffs ?? []),
      ...lines.map((l) => ({ to, text: l.replace(/^- /, ''), at: new Date().toISOString() })),
    ].slice(-20)
  }
  for (const [n, lines] of [...there, ...foreign.there]) record(n, lines)
  for (const [n, lines] of there) {
    const t = peers.get(n)!
    const ctx = p.job?.summary
      ? `\n\nWhat the agent on #${p.number} said last, for context:\n${p.job.summary.slice(0, 3000)}`
      : ''
    sendReply(
      t,
      `Handed over from the agent on #${p.number} ("${p.title}"): do these here, on this PR.\n${lines.join('\n')}${ctx}`,
      `Handed over from #${p.number}:\n${lines.join('\n')}`, // (what the feed shows: not its context)
    )
    logged(p.id, `Handed over to #${n}'s agent: ${lines.map((l) => l.replace(/^- /, '')).join('; ')}`)
  }
  // what went over is done here: those steps leave this PR's Next panel (a reply here brings a new list anyway)
  const moved = new Set(
    [...there.values(), ...foreign.there.values()].flat().map((l) => stepHash(l.replace(/^- /, ''))),
  )
  if (moved.size && p.job?.next) {
    const n = p.job.next,
      was = (t?: string) => !!t && moved.has(stepHash(t))
    p.job.next = {
      ...n,
      steps: (n.steps ?? []).filter((x) => !was(x.text)),
      actions: n.actions.filter((x) => !was(x.label) && !was(x.reply)),
    }
    save()
    bus.emit('change')
  }
  if (there.size || foreign.there.size) save()
  const handedOver = [...there.keys()]
  return {
    ok: true,
    handedOver,
    askAuthor: [...foreign.there.keys()],
    sent: here ? sendReply(p, here + linked + handedNote(p), here) : undefined,
  }
}
/**
 * Your words for work still in the queue: kept on it (they survive a restart) and shown in its feed now, then told to
 * it between its first steps once it starts; one that is already done by then gets them as a reply, like any run.
 */
export function holdWords(holder: { heldWords?: string[] }, key: string, text: string) {
  ;(holder.heldWords ??= []).push(text)
  note(key, { at: new Date().toISOString(), kind: 'you', text })
  note(key, {
    at: new Date().toISOString(),
    kind: 'event',
    text: 'It waits in the queue: it reads this the moment it starts.',
  })
  save()
  bus.emit('change')
  bus.emit('exec')
}
export function sayHeld(holder: { heldWords?: string[] }, key: string, then: (t: string) => void) {
  const words = holder.heldWords
  if (!words?.length) return
  delete holder.heldWords
  save()
  // the started signal comes just before its agent does: give it a moment to be there to tell
  // its agent already gone by then (it failed at once, or was requeued): the words go the way a reply does, not nowhere
  setTimeout(() => {
    for (const w of words) if (tell(key, w, then, true) === 'idle') then(w)
  }, 1500)
}
/** What this PR's agent already sent elsewhere, so it doesn't suggest it again. */
export const handedNote = (p: Pr) =>
  p.handoffs?.length
    ? `\n\n(Already handed over, so don't suggest these again: ${p.handoffs
        .slice(-8)
        .map((h) => `#${h.to}: ${h.text}`)
        .join('; ')})`
    : ''
export function followUp(p: Pr, msg: string) {
  enqueue(p, 'reply', msg + followUpNote(p), msg)
  if (p.job) {
    p.job.followUp = true
    save()
  }
}
/** Your words to a PR's agent: they start a run, reach the running one between steps, or replace a queued start. */
// one message to a whole stack: each PR's agent gets it in its own conversation, told that it is one of several
export const STACK_MARK = '\n\n(To the whole stack'
// one agent for the whole stack (the drive-stack skill): it works bottom-up through every PR, settles what crosses them,
// restacks and checks again after each, and ends done or with one question. One run instead of a resume per PR's agent
// a PR's agent's questions are answered once the stack was resolved after it finished: the stack's run took them up
// (a new run of the PR's own ends later, and asks anew)
export const answeredAt = (p: Pr) => {
  if (!p.job?.endedAt || !p.stack || p.stack.length < 2) return undefined
  const r = driveOf(driveKey(p))
  return r?.queuedAt && r.queuedAt > p.job.endedAt ? r.queuedAt : undefined
}
export const answered = (p: Pr) => !!answeredAt(p)
// A stack pass isn't finished while a comment waiting on you has neither a drafted reply nor a skip: the pass is asked
// again for exactly those (twice at most), never you. Before, it said "nothing to change", the comments kept waiting,
// and the PR sat orange ("Nothing new since the last run") until you cleared it by hand
export const coverAsked = new Map<string, number>()
export const driveKey = (p: Pr) => {
  const c = treeChain(p)
  return `STACK-${p.repo.split('/')[1]}-${c[0]?.number ?? p.number}`
}
// each stack's latest drive, from one pass over the runs, kept half a second: every PR of the list asks (profiled: a
// scan of every run per PR was the PR list's heaviest part)
export let drives: { at: number; n: number; by: Map<string, ExecRun> } | undefined
export const driveOf = (key: string) => perPass('latestDrives', '', latestDrives).get(key)
const latestDrives = () => {
  const n = Object.keys(state.execs).length
  if (!drives || drives.n !== n || Date.now() - drives.at > 500) {
    const by = new Map<string, ExecRun>()
    for (const r of Object.values(state.execs)) {
      const k = r.ids[0]
      if (k?.startsWith('STACK-') && (!by.has(k) || (r.queuedAt ?? '') > (by.get(k)!.queuedAt ?? ''))) by.set(k, r)
    }
    drives = { at: Date.now(), n, by }
  }
  return drives.by
}

/**
 * Your words on a PR, as POST /prs/:id/reply sends them (the front desk sends through here too, app/frontDesk.ts): they
 * go to its Work's driver (itself, mostly; else another PR's agent, or the ticket's or the stack's run).
 */
export async function sayPr(
  p: Pr,
  msg: string,
  o: { pick?: Pick; board?: unknown } = {},
): Promise<{ body: Record<string, unknown>; status: 200 | 400 }> {
  rememberSaid(`pr:${p.id}`, msg) // on the member you typed them on, whoever drives
  if (state.driven?.[p.id]) state.driven[p.id].runs = 0 // your words: a driven PR may go on again as far as before
  // said on the Board: the agent may draw its answer there (shared/board.ts); the feed shows your words without the note
  const linked = linkMentions(`pr:${p.id}`, msg, p.repo) + boardHint(o.board, msg)
  // one place for words: its Work's driver (itself, mostly). Another PR's agent, or the ticket's or the stack's run
  const { out, used } = await scoped(o.pick, () => {
    const d = driverFor(p.id) ?? { kind: 'pr' as const, p }
    if (driverKey(d) === p.id)
      return { body: { ...replyPr(p, msg, linked), driver: driverTag(d, p.id) }, status: 200 as const }
    sentOn(`pr:${p.id}`, msg, d)
    const from = `\n\n(Said on #${p.number} "${p.title}", branch ${p.head}: part of the same piece of work, which you drive.)`
    if (d.kind === 'pr')
      return { body: { ...replyPr(d.p, msg, linked + from), driver: driverTag(d, p.id) }, status: 200 as const }
    const r = replyRun(d.run, msg + linked + from, msg)
    return { body: { ...r.body, driver: driverTag(d, p.id) }, status: r.status }
  })
  return { body: { ...out.body, ...modelNote(o.pick, used) }, status: out.status }
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startHandoff() {
  app.post('/handover/new', async (c) => {
    const { prId, label, brief, ticket } = await c.req.json<{
      prId: string
      label: string
      brief: string
      ticket?: string
    }>()
    const p = pr(prId)
    if (!p || !brief?.trim()) return c.json({ error: 'Say which PR, and what to hand over' }, 400)
    const repo = p.repo,
      title = (label || brief.split('\n')[0]).slice(0, 120)
    const body = `${brief.trim()}\n\nHanded over from ${p.url ?? `${repo}#${p.number}`}.`
    let id = ticket?.trim().toUpperCase()
    // a ticket this PR's handover made in the last day is the one: never a second for it. An agent offered "hand over to a
    // new ticket" again in each answer, reworded, and four Go's made four tickets for one piece of work. What differs goes
    // to that ticket as words; a really separate ticket is yours to make
    let made = !id ? (p.madeTickets ?? []).filter((t) => Date.now() - Date.parse(t.at) < 86_400_000).at(-1) : undefined
    // the one it made is over since (you deleted or cancelled it, or it is done): not that one again, a new ticket
    if (made && (await ticketEnded(made.id))) made = undefined
    if (id && !issueOf(id)) {
      const why = await ticketEnded(id)
      if (why)
        return c.json({ error: `${id} is ${why} in Linear: hand it to a new ticket, as a follow-up of ${id}` }, 400)
    }
    if (made) {
      const busy = ticketBusy(made.id)
      logged(
        p.id,
        `Not a new ticket: this PR's handover already made ${made.id} ("${made.title.slice(0, 80)}"). ${busy ? 'Its run is going, so nothing new was started' : 'The brief went to it'}`,
      )
      if (!busy)
        enqueueExec([made.id], repo, false, {
          label: `Handed over from #${p.number}`,
          prompt: `Handed over again from ${repo}#${p.number}:\n${brief.trim()}`,
        })
      return c.json({ id: made.id, started: false, again: true })
    }
    if (!id && making.has(p.id)) return c.json({ error: 'A ticket is being made for this PR already' }, 409) // two clicks, one ticket
    if (!id) making.add(p.id)
    try {
      if (!id) {
        const org = (await orgs()).find((o) => o.owner === repo.split('/')[0])
        if (org?.tracker === 'linear') {
          const prefix = Object.entries(config.exec.repoByPrefix).find(([, r]) => r === repo)?.[0]
          if (!prefix)
            return c.json({ error: `No Linear team works in ${repo}: give it one under Settings › Workspaces` }, 400)
          // the ticket this PR is for (named in its title or branch): the new one is its follow-up, and takes after it
          // (its team, project, milestone, cycle, parent, priority and labels), with the two linked as related. It was made bare, in the
          // first team mapped to the repo, with nothing saying where it came from but a line of text
          type Main = {
            id: string
            identifier: string
            priority: number
            team: { id: string; key: string }
            project?: { id: string }
            projectMilestone?: { id: string }
            cycle?: { id: string; endsAt: string }
            parent?: { id: string }
            labels: { nodes: { id: string; name: string }[] }
          }
          let main: Main | undefined
          for (const tid of [...new Set(`${p.title} ${p.head}`.toUpperCase().match(TICKET_ID) ?? [])]
            .filter((x) => !issueOf(x))
            .slice(0, 3)) {
            main = await gql<{ issue: Main }>(
              'query($id: String!) { issue(id: $id) { id identifier priority team { id key } project { id } projectMilestone { id } cycle { id endsAt } parent { id } labels { nodes { id name } } } }',
              { id: tid },
            ).then(
              (x) => x.issue,
              () => undefined,
            )
            if (main) break
          }
          const team = main?.team ?? (await linearTeams()).find((t) => t.key === prefix)
          if (!team) return c.json({ error: `Linear has no team ${prefix} your key can see` }, 400)
          // and by what Linear itself has: a ticket handed over from this PR in the last day (made before this rule, or
          // on a state that was lost) is the one. Unreadable: go on and make it
          const since = new Date(Date.now() - 86_400_000).toISOString()
          const seen = p.url
            ? await gql<{ issues: { nodes: { identifier: string; title: string }[] } }>(
                'query($f: IssueFilter) { issues(filter: $f, first: 1, orderBy: createdAt) { nodes { identifier title } } }',
                {
                  f: {
                    team: { id: { eq: team.id } },
                    createdAt: { gt: since },
                    description: { contains: `Handed over from ${p.url}` },
                  },
                },
              ).then(
                (x) => x.issues.nodes[0],
                () => undefined,
              )
            : undefined
          if (seen) {
            ;(p.madeTickets ??= []).push({ id: seen.identifier, at: new Date().toISOString(), title: seen.title })
            save()
            logged(
              p.id,
              `Not a new ticket: Linear already has ${seen.identifier} ("${seen.title.slice(0, 80)}"), handed over from this PR in the last day`,
            )
            return c.json({ id: seen.identifier, started: false, again: true })
          }
          const me = await gql<{ viewer: { id: string } }>('{ viewer { id } }')
          const make = (i: Record<string, unknown>) =>
            gql<{ issueCreate: { issue: { id: string; identifier: string } } }>(
              'mutation($i: IssueCreateInput!) { issueCreate(input: $i) { issue { id identifier } } }',
              { i },
            ).then((x) => x.issueCreate.issue)
          const plain = {
            teamId: team.id,
            title,
            description: main ? `Follow-up of ${main.identifier}.\n\n${body}` : body,
            assigneeId: me.viewer.id,
          }
          // (labels that say where a ticket stands in its own life, like Refinement, are not the follow-up's)
          const labelIds = (main?.labels.nodes ?? [])
            .filter((l) => !/refine|triage|blocked|needs/i.test(l.name))
            .map((l) => l.id)
          const like = main && {
            ...plain,
            priority: main.priority,
            ...(main.project && { projectId: main.project.id }),
            ...(main.projectMilestone && { projectMilestoneId: main.projectMilestone.id }),
            // its cycle while that still runs, and its parent (a follow-up of a sub-issue is its sibling)
            ...(main.cycle && Date.parse(main.cycle.endsAt) > Date.now() && { cycleId: main.cycle.id }),
            ...(main.parent && { parentId: main.parent.id }),
            ...(labelIds.length && { labelIds }),
          }
          // Linear refusing what it inherits (a milestone of another project, a retired label) must not lose the ticket: then bare
          const made = like
            ? await make(like).catch((e: Error) => {
                logged(
                  p.id,
                  `The new ticket couldn't take after ${main!.identifier} (${e.message.split('\n')[0].slice(0, 160)}): made without its project and labels`,
                )
                return make(plain)
              })
            : await make(plain)
          id = made.identifier
          if (main)
            await gql('mutation($i: IssueRelationCreateInput!) { issueRelationCreate(input: $i) { success } }', {
              i: { issueId: made.id, relatedIssueId: main.id, type: 'related' },
            }).catch((e: Error) =>
              logged(
                p.id,
                `${id} was made, but couldn't be linked to ${main!.identifier} as related (${e.message.split('\n')[0].slice(0, 160)})`,
              ),
            )
        } else {
          const key =
            [...issueKeys].find(([, r]) => r === repo)?.[0] ?? keyFor(repo, (k) => k in config.exec.repoByPrefix)
          const r = await ghSend<{ number: number }>('POST', `/repos/${repo}/issues`, {
            title,
            body,
            assignees: [await getMe()],
          })
          id = `${key}-${r.number}`
        }
      }
    } catch (e) {
      return c.json({ error: `Couldn't make its ticket: ${(e as Error).message.split('\n')[0]}` }, 502)
    } finally {
      making.delete(p.id)
    }
    if (!ticket) {
      ;(p.madeTickets ??= []).push({ id: id!, at: new Date().toISOString(), title })
      save()
    } // before anything else can fail: it exists now
    if (ticketBusy(id)) {
      logged(p.id, `Handed over to ${id}, which already has a run going: the brief waits for you there`)
      return c.json({ id, started: false })
    }
    const cmd = slot('exec') ? execCommand(slot('exec'), [id]) : ''
    const run = enqueueExec([id], repo, false, {
      label: `Handed over from #${p.number}`,
      prompt: `${cmd}\n\nHanded over from ${repo}#${p.number}, whose discussion decided this:\n${brief.trim()}`.trim(),
    })
    logged(
      p.id,
      run
        ? `Handed over to ${id}: its own run started, and its progress shows on ${id}.\n${brief.trim()}`
        : `Made ${id}, but its run couldn't start: start it from Ship`,
    )
    void pollTickets()
    return c.json({ id, started: !!run })
  })

  app.post('/prs/:id/reply', async (c) => {
    const p = pr(c.req.param('id'))
    const b = await bodyOf(c, Words)
    if (!b.ok) return b.res
    const { text } = b.body
    const msg = typeof text === 'string' ? text.trim().slice(0, 6000) : ''
    if (!p) return c.json({ error: 'Unknown PR' }, 404)
    if (!msg) return c.json({ error: 'Pick something or write your answer' }, 400)
    // a model picked by hand for this message (Advanced): checked before anything is touched; a choice that can't be used starts nothing
    const chosen = await pickOf(c, b.body.model, p.mine ? 'revise' : 'review', p.repo)
    if (!chosen.ok) return chosen.res
    const { body, status } = await sayPr(p, msg, { pick: chosen.pick, board: b.body.board })
    return c.json(body, status)
  })
  // --- your turns on a review thread (threads.ts): held as you write them, sent to the PR's agent together
  app.post('/prs/:id/threads/:thread/turns', async (c) => {
    const p = pr(c.req.param('id')),
      thread = Number(c.req.param('thread'))
    if (!p?.mine || !Number.isInteger(thread)) return c.json({ error: 'Unknown thread' }, 404)
    const b = await bodyOf(c, ThreadTurn)
    if (!b.ok) return b.res
    const key = addTurn((state.threads ??= {}), p.id, thread, String(b.body.text ?? ''))
    if (!key) return c.json({ error: 'Write your turn' }, 400)
    save(`threads/${key}`)
    bus.emit('change')
    return c.json({ ok: true, held: heldOf(state.threads, p.id).length })
  })
  app.post('/prs/:id/threads/:thread/turns/:turn/drop', (c) => {
    const p = pr(c.req.param('id'))
    const key = p && dropTurn((state.threads ??= {}), p.id, Number(c.req.param('thread')), c.req.param('turn'))
    if (!key) return c.json({ error: 'That turn was already sent' }, 409)
    save(`threads/${key}`)
    bus.emit('change')
    return c.json({ ok: true })
  })
  app.post('/prs/:id/threads/send', (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.mine) return c.json({ error: 'Unknown PR' }, 404)
    const about = (t: number) => {
      const x = p.threads?.find((y) => y.thread === t)
      return x
        ? [x.path && `${x.path}${x.line ? `:${x.line}` : ''}`, x.said && `"${x.said}"`].filter(Boolean).join(', ')
        : undefined
    }
    const sent = sendHeld((state.threads ??= {}), p.id, about)
    if (!sent) return c.json({ error: 'No turn is waiting' }, 400)
    for (const k of sent.keys) save(`threads/${k}`)
    // (straight to this PR's agent, or the stack's or ticket's run that drives it: thread ids are not PR numbers to route)
    const how = sendReply(
      p,
      sent.text + REPLY_NOTE,
      `${sent.count} turn${sent.count === 1 ? '' : 's'} on the review threads`,
    )
    bus.emit('change')
    return c.json({ ok: true, sent: sent.count, how })
  })
  // --- notes on the Board's boxes (notes.ts): yours held as you write them and sent to the PR's agent together; the
  // agent's own asked for per box. Nothing here is posted anywhere.
  app.post('/prs/:id/notes', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'Unknown PR' }, 404)
    const b = await bodyOf(c, BoxNote)
    if (!b.ok) return b.res
    const id = addNote((state.notes ??= {}), p.id, b.body.box, b.body.title, String(b.body.text ?? ''))
    if (!id) return c.json({ error: 'Write your note' }, 400)
    save(`notes/${id}`)
    bus.emit('change')
    return c.json({ ok: true, id, held: heldNotes(state.notes, p.id).length })
  })
  // your answer to a question of the Board's Domain page: kept as the note of its card and sent to the agent at once with
  // its question, once for the same answer to the same question (a retry, a second tab)
  app.post('/prs/:id/notes/answer', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.mine) return c.json({ error: 'Only your own pull request has an agent to answer' }, 400)
    const b = await bodyOf(c, BoxNote)
    if (!b.ok) return b.res
    const said = String(b.body.text ?? '').trim(),
      ledger = (state.notes ??= {}),
      id = addNote(ledger, p.id, b.body.box, b.body.title, said)
    if (!id) return c.json({ error: 'Write your answer' }, 400)
    const { box, title, text } = ledger[id]
    const key = `answer:${p.id}:${createHash('sha1')
      .update(JSON.stringify([box, title, text]))
      .digest('hex')}`
    if (!once(key, 7 * 86_400_000)) {
      // the agent has it: the note that says so stays the one there is (taken off meanwhile: it is on the card again)
      const was = Object.values(ledger).find(
        (n) => n.id !== id && n.pr === p.id && n.sentAt && n.box === box && n.title === title && n.text === text,
      )
      if (was) dropNote(ledger, p.id, id)
      else ledger[id].sentAt = state.effects![key]
      const kept = was?.id ?? id
      save(`notes/${kept}`)
      bus.emit('change')
      return c.json({ ok: true, id: kept, already: true })
    }
    try {
      const how = sendReply(p, sendNotes(ledger, p.id, new Date(), id)!.text + REPLY_NOTE, said)
      save(`notes/${id}`)
      bus.emit('change')
      return c.json({ ok: true, id, sent: how })
    } catch (e) {
      // (it did not go: nothing says it did, and the next press sends it)
      dropNote(ledger, p.id, id)
      delete state.effects![key]
      save('effects')
      throw e
    }
  })
  app.post('/prs/:id/notes/:note/drop', (c) => {
    const p = pr(c.req.param('id'))
    const id = p && dropNote((state.notes ??= {}), p.id, c.req.param('note'))
    if (!id) return c.json({ error: 'That note is gone' }, 404)
    save(`notes/${id}`)
    bus.emit('change')
    return c.json({ ok: true })
  })
  app.post('/prs/:id/notes/send', (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.mine) return c.json({ error: 'Only your own pull request has an agent to send notes to' }, 400)
    const sent = sendNotes((state.notes ??= {}), p.id)
    if (!sent) return c.json({ error: 'No note is waiting' }, 400)
    for (const k of sent.ids) save(`notes/${k}`)
    const how = sendReply(p, sent.text + REPLY_NOTE, `${sent.count} note${sent.count === 1 ? '' : 's'} on the Board`)
    bus.emit('change')
    return c.json({ ok: true, sent: sent.count, how })
  })
  app.post('/prs/:id/notes/ask', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.mine) return c.json({ error: 'Only your own pull request has an agent to ask' }, 400)
    const b = await bodyOf(c, BoxAsk)
    if (!b.ok) return b.res
    const how = sendReply(
      p,
      askFor(p.id, b.body.box, b.body.title) + REPLY_NOTE,
      `Notes on ${b.body.title ?? b.body.box}`,
    )
    return c.json({ ok: true, how })
  })
  bus.on('started', (id: string, job: Job) => {
    const p = state.prs[id]
    if (p) sayHeld(job, id, (t) => enqueue(p, 'reply', t + REPLY_NOTE, t))
  })
  bus.on('exec-started', (run: ExecRun) => sayHeld(run, `exec:${run.id}`, continueExec(run)))
  bus.on('exec-finished', (run: ExecRun) => {
    if (run.role !== 'stack' || run.state !== 'done' || fleet.elsewhere()) return
    const key = run.ids[0],
      anchor = Object.values(state.prs).find((p) => p.mine && !p.closed && driveKey(p) === key)
    if (!anchor) return
    const replies = Object.values(state.replies ?? {})
    const open = treeChain(anchor)
      .map((s) => state.prs[`${s.repo}#${s.number}`])
      .filter((p): p is Pr => !!p?.mine && !p.closed && !(p.byStack?.run === run.id && p.byStack.state === 'yours'))
      .flatMap((p) =>
        uncovered(
          p.waitingRefs ?? [],
          replies.filter((r) => r.pr === p.id),
          needsNoReply,
        ).map(
          (r) => `- #${p.number}: comment ${r.thread ?? r.db ?? r.id}${r.thread ? ' (its thread)' : ' (on the PR)'}`,
        ),
      )
    if (!open.length) {
      coverAsked.delete(key)
      return
    }
    const n = coverAsked.get(key) ?? 0
    if (n >= 2)
      return note(`pr:${anchor.id}`, {
        at: new Date().toISOString(),
        kind: 'error',
        text: `The stack's agent left ${open.length} waiting comment(s) without a reply or a skip, twice: ${open.join(' ').slice(0, 300)}`,
      })
    coverAsked.set(key, n + 1)
    void driveStack(
      anchor,
      `Not finished: these comments wait on the author with neither a drafted reply nor a skip. Read each, fix first where it asks for a change, then give each an entry in deck-replies (a reply, or a skip with why):\n${open.join('\n')}`,
      'Concierge: comments still without a reply',
    )
  })
  // the stack's page on GitHub (gh stack links a stack there: /<owner>/<repo>/stack/<number>), found by any of its PRs.
  // gh() keeps an ETag, so asking again costs no quota when nothing changed
  app.get('/stacks/github', async (c) => {
    const repo = c.req.query('repo') ?? '',
      nums = (c.req.query('prs') ?? '').split(',').map(Number).filter(Boolean)
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !nums.length) return c.json({ error: 'repo and prs are needed' }, 400)
    const all = await gh<{ number: number; open: boolean; pull_requests: { number: number }[] }[]>(
      `/repos/${repo}/stacks`,
    ).catch(() => [])
    const s = all.find((x) => x.open && x.pull_requests.some((p) => nums.includes(p.number)))
    return c.json({ url: s ? `https://github.com/${repo}/stack/${s.number}` : null })
  })
  app.get('/stacks/drive', (c) => {
    const p = pr(c.req.query('pr') ?? '')
    const r = p && driveOf(driveKey(p))
    return c.json({
      run: r
        ? {
            id: r.id,
            state: r.state,
            summary: r.summary?.slice(-1500),
            costUsd: r.costUsd,
            at: r.endedAt ?? r.startedAt ?? r.queuedAt,
            helpers: kindOf(r.provider ?? 'claude') === 'claude',
          }
        : null,
    })
  })
}
