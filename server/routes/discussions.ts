// The discussions routes, out of server/index.ts: mounted on the API there.
import { stale } from '../live.ts'
import { component } from '../work.ts'
import { type Ticket } from '../linear.ts'
import { randomUUID } from 'node:crypto'
import { bus, loadActivity, ticketActivity } from '../runner.ts'
import type { Cards } from '../next.ts'
import { git } from '../atlas.ts'
import {
  ask as askCard,
  discussionsOf,
  docsOnly,
  markSent,
  remark,
  remarkSay,
  remarksSent,
  reset,
  say,
  sayLocal,
  settled,
  takeCards,
  takeOldRemarks,
  viewOf,
  type Topic,
} from '../discussions.ts'
import { config, save, state, type Pr } from '../store.ts'
import { loadOverlay } from '../explain.ts'
import { answerFromTour } from '../tourReply.ts'
import type { Hono as App } from 'hono'
import type { TicketView, workOfMember as WorkOfMemberFn } from '../index.ts'
type WorkOfMember = typeof WorkOfMemberFn

// what these routes use that lives in index.ts
type Deps = {
  execBoard: { tickets: Ticket[] }
  explainedOf: (id: string, max?: number) => Promise<string>
  ticketViews: () => TicketView[]
  ticketsOf: (p: Pr) => Ticket[]
  workEdges: (k: string) => string[]
  workOfMember: WorkOfMember
  findingsOf?: (p: Pr) => Promise<string[]> // the review's findings on a PR, each in its own words (index.ts ownReview)
}
export function discussionsRoutes(
  app: App,
  { execBoard, explainedOf, ticketViews, ticketsOf, workEdges, workOfMember, findingsOf }: Deps,
) {
  async function lastWord(key: string) {
    const said = (await loadActivity(key)).filter((a) => a.kind === 'result' || a.kind === 'text').map((a) => a.text)
    return said.slice(-2).join('\n\n').slice(-1200) || '(nothing yet)'
  }
  // a stack's discussion: target "stack:<repo>#<the bottom PR's number>", the same from any PR of it
  const stackOfTarget = (target: string) => {
    const m = /^stack:(.+)#(\d+)$/.exec(target)
    return m
      ? Object.values(state.prs).find((p) => p.repo === m[1] && p.stack?.[0].number === Number(m[2]))?.stack
      : undefined
  }
  /** The PRs a discussion covers when it covers several: a stack's, or the ones a ticket ships as. */
  const workMembers = (target: string) => {
    const w = state.works?.[target.slice(5)]
    return w
      ? Object.entries(state.workOf ?? {})
          .filter(([, id]) => id === w.id)
          .map(([k]) => k)
      : []
  }
  function discussionPrs(target: string): { repo: string; number: number }[] | undefined {
    if (target.startsWith('work:')) {
      const prs = workMembers(target)
        .filter((k) => k.startsWith('pr:'))
        .map((k) => state.prs[k.slice(3)])
        .filter((p): p is Pr => !!p)
      return prs.length > 1 ? prs.map((p) => ({ repo: p.repo, number: p.number })) : undefined
    }
    if (target.startsWith('stack:')) return stackOfTarget(target)?.map((x) => ({ repo: x.repo, number: x.number }))
    if (target.startsWith('ticket:')) {
      const t = ticketViews().find((x) => x.id === target.slice(7))
      return t && t.prs.length > 1 ? t.prs.map((x) => ({ repo: x.repo, number: x.number })) : undefined
    }
    return undefined
  }
  /** The version of the work a card was written for: a PR's head and its feedback (every PR's, for a stack), a ticket's last run. */
  function versionOf(target: string): string | undefined {
    if (target.startsWith('work:'))
      return workMembers(target)
        .sort()
        .map((k) => versionOf(k))
        .join()
    if (target.startsWith('stack:'))
      return stackOfTarget(target)
        ?.map((x) => {
          const p = state.prs[`${x.repo}#${x.number}`]
          return `${p?.headSha ?? ''}:${p?.feedbackAt ?? ''}`
        })
        .join()
    if (target.startsWith('pr:')) {
      const p = state.prs[target.slice(3)]
      return p && `${p.headSha}:${p.feedbackAt ?? ''}`
    }
    const run = ticketViews().find((x) => x.id === target.slice(7))?.run
    return `${run?.id ?? ''}:${run?.endedAt ?? ''}`
  }
  async function discussionContext(
    target: string,
    topic: Topic,
  ): Promise<{ context: string; cwd?: string; version: string }> {
    // a Work: each of its parts as it would be on its own, cut so the whole stays small
    if (target.startsWith('work:')) {
      const keys = workMembers(target).sort()
      if (!keys.length) throw new Error('That piece of work is gone')
      const parts = await Promise.all(keys.map((k) => discussionContext(k, topic).catch(() => undefined)))
      const each = Math.floor(24_000 / keys.length)
      return {
        version: versionOf(target) ?? '',
        cwd: parts.find((x) => x?.cwd)?.cwd,
        context:
          `One piece of work in ${keys.length} parts (tickets and pull requests linked together, sharing one memory):\n\n` +
          parts.map((x, i) => `### ${keys[i]}\n${x ? x.context.slice(0, each) : '(could not be read)'}`).join('\n\n'),
      }
    }
    if (target.startsWith('stack:')) {
      const stack = stackOfTarget(target)
      if (!stack) throw new Error('That stack is no longer open')
      const each = stack
        .map((x, i) => {
          const p = state.prs[`${x.repo}#${x.number}`]
          return (
            `${i + 1}. #${x.number} "${x.title}" by ${x.author}: ${x.head} into ${x.base}${p ? `, ${p.changedFiles} files, +${p.additions} −${p.deletions}` : ''}. Its diff: git diff origin/${x.base}...origin/${x.head}` +
            `\n   Its description: ${(p?.body ?? '').slice(0, 1500).replace(/\n+/g, ' ') || '(none)'}`
          )
        })
        .join('\n')
      const tickets =
        [
          ...new Map(
            stack
              .flatMap((x) => {
                const p = state.prs[`${x.repo}#${x.number}`]
                return p ? ticketsOf(p) : []
              })
              .map((t) => [t.id, t]),
          ).values(),
        ]
          .map((t) => `- ${t.id} ${t.title}\n${t.description.slice(0, 1200)}`)
          .join('\n') || '(none)'
      return {
        version: stack
          .map((x) => {
            const p = state.prs[`${x.repo}#${x.number}`]
            return `${p?.headSha ?? ''}:${p?.feedbackAt ?? ''}`
          })
          .join(),
        cwd: config.repos[stack[0].repo],
        context:
          `The work: a stack of ${stack.length} pull requests in ${stack[0].repo}, bottom first (each builds on the one before):\n${each}` +
          '\n(git fetch origin first if a branch is missing.)' +
          `\n\nThe tickets they name:\n${tickets}`,
      }
    }
    if (target.startsWith('pr:')) {
      const p = state.prs[target.slice(3)]
      if (!p) throw new Error('No such PR')
      const tickets =
        ticketsOf(p)
          .slice(0, 3)
          .map((t) => `- ${t.id} ${t.title}\n${t.description.slice(0, 800)}`)
          .join('\n') || '(none)'
      // the change itself, cut: the card is written without tools, so what it says about the code comes from here
      const dir = config.repos[p.repo]
      // (it was cut at 4000 characters: of a change of any size the card saw its first file, and wrote headlines)
      const range = `origin/${p.base}...origin/${p.head}`
      const files = dir
        ? await git(dir, 'diff', '--name-only', range).then(
            (t) => t.split('\n').filter(Boolean),
            () => [],
          )
        : []
      // documents only (an ADR, docs): the documents themselves, whole, for both cards (what they decide and set aside is in them)
      const docs =
        dir && docsOnly(files)
          ? (
              await Promise.all(
                files.slice(0, 6).map((f) =>
                  git(dir, 'show', `origin/${p.head}:${f}`).then(
                    (t) => `--- ${f}\n${t}`,
                    () => '',
                  ),
                ),
              )
            )
              .filter(Boolean)
              .join('\n\n')
              .slice(0, 24_000)
          : ''
      const diff =
        !docs && topic === 'understanding' && dir
          ? await git(dir, 'diff', '-U1', '--no-color', range, '--', '.', ':!*lock*', ':!*.snap').then(
              (t) => t.slice(0, 16_000),
              () => '',
            )
          : ''
      // what Concierge already knows beside the change: the review's findings, in their own words, and the threads still open
      const found = ((await findingsOf?.(p).catch(() => [])) ?? [])
        .slice(0, 12)
        .map((f) => `- ${f.replace(/\s+/g, ' ').slice(0, 500)}`)
        .join('\n')
      const threads = p.unresolved
        ? `${p.unresolved} review thread${p.unresolved === 1 ? '' : 's'} open${p.awaiting ? `, ${p.awaiting} waiting on the developer` : ''}.`
        : ''
      return {
        version: `${p.headSha}:${p.feedbackAt ?? ''}`,
        cwd: config.repos[p.repo],
        context:
          `The work: pull request ${p.repo}#${p.number} "${p.title}" by ${p.author.login}${p.mine ? " (the developer's own, revised by an agent)" : ' (the developer reviews it, helped by an agent)'}: ${p.head} into ${p.base}, ${p.changedFiles} files, +${p.additions} −${p.deletions}.` +
          `\nIts diff: git diff origin/${p.base}...origin/${p.head} (git fetch origin first if a branch is missing).` +
          `\n\nThe PR's description:\n${(p.body ?? '').slice(0, 2000) || '(none)'}\n\nThe tickets it names:\n${tickets}\n\nWhat the main agent said last:\n${await lastWord(p.id)}` +
          (topic === 'understanding'
            ? `\n\nIts explanation (what the Explain view shows: the tour, the business and technical views):\n${await explainedOf(p.id, 3000)}`
            : '') +
          (found ? `\n\nThe review's findings (never reword one):\n${found}` : '') +
          (threads ? `\n\nStill open on the PR: ${threads}` : '') +
          (docs
            ? `\n\nA documents-only change. The changed document${files.length === 1 ? '' : 's'}${docs.length >= 24_000 ? ' (cut at 24000 characters)' : ''}:\n${docs}`
            : '') +
          (diff ? `\n\nThe diff${diff.length >= 16_000 ? ' (cut at 16000 characters)' : ''}:\n${diff}` : ''),
      }
    }
    const id = target.slice(7)
    const t = ticketViews().find((x) => x.id === id)
    if (!t) throw new Error('No such ticket')
    const run = t.run
    return {
      version: `${run?.id ?? ''}:${run?.endedAt ?? ''}`,
      cwd: t.repo ? config.repos[t.repo] : undefined,
      context:
        `The work: the Linear ticket ${t.id} "${t.title}"${t.labels.length ? ` (${t.labels.join(', ')})` : ''}, shipped by a coding agent.` +
        `\n\nThe ticket:\n${t.description.slice(0, 2500) || '(no description)'}` +
        (run?.plan
          ? `\n\nThe agent's plan: skills ${run.plan.skills.map((x) => x.name).join(', ') || 'none'}; steps: ${run.plan.steps.join('; ')}`
          : '') +
        (t.prs.length ? `\n\nIts PRs: ${t.prs.map((x) => `#${x.number} ${x.url}`).join(', ')}` : '') +
        `\n\nWhat the main agent said last:\n${run ? await lastWord(`exec:${run.id}`) : '(no run yet)'}`,
    }
  }
  // each card says whether the work moved on since it was written (it is written again when next asked)
  // a Work's parts as they are linked now, from the page's own PR or ticket (it keeps the Work's id): a link undone since
  // the last read can't leave another group's PRs on the cards (work.ts splits what came apart)
  const live = (target: string, member?: string) => {
    if (target.startsWith('work:') && member && /^(pr|ticket):/.test(member)) workOfMember(member)
  }
  // One answer for every route here, a read or a write: each card as a page shows it (discussions.ts viewOf). A write
  // used to answer with the stored cards, without whether the work had moved on, so a card lost its "out of date" on
  // any click until the next read.
  const view = (target: string) => {
    const v = versionOf(target),
      d = discussionsOf(target)
    return { intent: viewOf(d.intent, v), understanding: viewOf(d.understanding, v) }
  }
  const topicOk = (t: unknown): t is Topic => t === 'intent' || t === 'understanding'
  app.get('/discussions', (c) => {
    const target = String(c.req.query('target'))
    live(target, c.req.query('member'))
    return c.json(view(target))
  })
  // --- remarks: what the reader says on a card's lines, kept with the card (they were in one browser's localStorage,
  // by the line's own words, so a card written again orphaned them and another device never saw them)
  // one remark, on one line (its id); no text takes it off
  app.post('/discussions/remark', async (c) => {
    const { target, topic, line, text, on } = await c.req.json<{
      target: string
      topic: Topic
      line: string
      text?: string
      on?: string
    }>()
    if (!target || !topicOk(topic) || typeof line !== 'string' || !line || line.length > 80)
      return c.json({ error: 'A remark is on a line of a card' }, 400)
    remark(target, topic, line, String(text ?? ''), String(on ?? ''))
    return c.json(view(target))
  })
  // said and sent in one: your words on the line, answered there in a line or two (the small model, from the card)
  app.post('/discussions/remark/say', async (c) => {
    const { target, topic, line, text, on } = await c.req.json<{
      target: string
      topic: Topic
      line: string
      text?: string
      on?: string
    }>()
    if (
      !target ||
      !topicOk(topic) ||
      typeof line !== 'string' ||
      !line ||
      line.length > 80 ||
      !String(text ?? '').trim()
    )
      return c.json({ error: 'A remark is words on a line of a card' }, 400)
    void remarkSay(target, topic, line, String(text), String(on ?? '')).then(() => bus.emit('change'))
    return c.json(view(target))
  })
  // a browser's remarks from before this, sent once: placed on the lines that say the same words
  app.post('/discussions/remarks/take', async (c) => {
    const { target, topic, notes } = await c.req.json<{ target: string; topic: Topic; notes: Record<string, string> }>()
    if (!target || !topicOk(topic)) return c.json({ error: 'No such card' }, 400)
    takeOldRemarks(target, topic, Object.fromEntries(Object.entries(notes ?? {}).slice(0, 200)))
    return c.json(view(target))
  })
  // the unsent ones went to the agent (the page sent them as its words)
  app.post('/discussions/remarks/sent', async (c) => {
    const { target, topic } = await c.req.json<{ target: string; topic: Topic }>()
    if (!target || !topicOk(topic)) return c.json({ error: 'No such card' }, 400)
    remarksSent(target, topic)
    return c.json(view(target))
  })
  // an agent is on it (running or queued): the card it writes comes with its answer, so the blind call waits for it
  const agentRun = (target: string): boolean => {
    if (target.startsWith('work:')) return workMembers(target).some(agentRun)
    if (target.startsWith('pr:')) {
      const j = state.prs[target.slice(3)]?.job
      return j?.state === 'running' || j?.state === 'queued'
    }
    if (target.startsWith('ticket:')) {
      const t = ticketViews().find((x) => x.id === target.slice(7))
      return !!t && (t.busy || !!t.queued)
    }
    return false
  }
  // a run ended with its block (runner.ts): the cards in it are its target's, at the version the work is at now. A
  // ticket's are its Work's too once it has other parts, since that is the card its page reads
  bus.on('cards', (target: string, cards: Cards) => {
    const targets = [target]
    if (target.startsWith('ticket:')) {
      const { w, members } = workOfMember(target)
      if (members.length > 1) targets.push(`work:${w.id}`)
    }
    for (const t of targets) {
      const v = versionOf(t)
      if (v !== undefined) takeCards(t, cards, v)
    }
  })
  app.post('/discussions/say', async (c) => {
    const { target, topic, text } = await c.req.json<{ target: string; topic: Topic; text: string }>()
    if (!text?.trim() || !['intent', 'understanding'].includes(topic)) return c.json({ error: 'Nothing to say' }, 400)
    try {
      // "walk me through it" with the explanation already stored: answered from it, no run (tourReply.ts)
      const pr = state.prs[target]
      if (
        topic === 'understanding' &&
        answerFromTour(text, pr, pr && loadOverlay(pr), (reply, actions) =>
          sayLocal(target, topic, text.trim(), reply, actions),
        )
      )
        return c.json(view(target))
      const { context, cwd } = await discussionContext(target, topic)
      // asked about the review: the open threads go along (the discussion reads code and git, not GitHub), so it can
      // answer at once instead of the question going to the PR's own agent, whose whole session would have to resume
      const other = settled(discussionsOf(target)[topic === 'intent' ? 'understanding' : 'intent'])
      say(target, topic, text.trim(), context, cwd, other + threadsFor(target, text), discussionPrs(target))
      return c.json(view(target))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  // the other parts' conversations, for one shared chat: each entry says which part it is from
  app.get('/works/feed', async (c) => {
    const here = String(c.req.query('member') ?? '')
    const { members } = workOfMember(here)
    // only this page's own parts: a ticket's PRs, a PR's ticket. Another ticket linked into the Work (and its PRs) keeps
    // its own chat, seen together only on the stack's page; the memory stays shared either way
    const t = here.startsWith('ticket:') ? ticketViews().find((x) => x.id === here.slice(7)) : undefined
    const p = here.startsWith('pr:') ? state.prs[here.slice(3)] : undefined
    const own = (m: { key: string; kind: string }) =>
      m.kind === 'pr'
        ? !!t?.prs.some((x) => m.key === `pr:${x.repo}#${x.number}`)
        : !!p && ticketsOf(p).some((x) => m.key === `ticket:${x.id}`)
    const feeds = await Promise.all(
      members
        .filter((m) => m.key !== here && own(m))
        .map(async (m) =>
          (m.kind === 'pr' ? await loadActivity(m.key.slice(3)) : await ticketActivity(m.key.slice(7)))
            .slice(-600)
            .map((a) => ({ ...a, part: m.label })),
        ),
    )
    // one run noted on several parts (a stack's rebase writes each step to every PR in it): shown once, as this part's
    // own when it has it, else the first part's
    const load = (k: string) =>
      k.startsWith('pr:')
        ? loadActivity(k.slice(3))
        : k.startsWith('ticket:')
          ? ticketActivity(k.slice(7))
          : Promise.resolve([])
    const id = (a: { at: string; kind: string; text?: string }) => `${a.at}|${a.kind}|${a.text ?? ''}`
    const seen = new Set((await load(here)).map(id))
    return c.json(
      feeds
        .flat()
        .sort((a, b) => a.at.localeCompare(b.at))
        .filter((a) => !seen.has(id(a)) && !!seen.add(id(a)))
        .slice(-1500),
    )
  })
  // what @ in the box can name: the tickets on your board and the PRs being tracked
  app.get('/works/candidates', (c) =>
    c.json([
      ...execBoard.tickets.map((t) => ({ key: `ticket:${t.id}`, kind: 'ticket', label: t.id, title: t.title })),
      ...Object.values(state.prs)
        .filter((p) => !p.closed)
        .map((p) => ({ key: `pr:${p.id}`, kind: 'pr', label: `#${p.number}`, repo: p.repo, title: p.title })),
    ]),
  )
  // a link you made, undone: the part that comes apart takes a copy of the memory with it
  app.post('/works/unlink', async (c) => {
    const { a, b } = await c.req.json<{ a: string; b: string }>()
    const { w } = workOfMember(a)
    const had = w.links.length
    w.links = w.links.filter(([x, y]) => !((x === a && y === b) || (x === b && y === a)))
    if (w.links.length === had)
      return c.json(
        {
          error:
            'Linked by name or by its stack, not by you: rename the PR, or move it out of the stack, to separate them',
        },
        400,
      )
    const keep = new Set(component(a, workEdges)),
      apart = component(b, workEdges)
    if (!keep.has(b)) {
      const id = randomUUID().slice(0, 8)
      state.works![id] = {
        id,
        at: new Date().toISOString(),
        said: [...w.said],
        ...(w.account && { account: w.account }),
        links: [],
      }
      for (const k of apart) state.workOf![k] = id
    }
    save()
    stale('/works')
    return c.json({ ok: true })
  })
  // a member's Work: its id, the target its cards live under, and its parts
  app.get('/works', (c) => {
    const key = String(c.req.query('member') ?? '')
    if (!/^(pr|ticket):/.test(key)) return c.json({ error: 'member is pr:… or ticket:…' }, 400)
    const { w, members } = workOfMember(key) // (a work made here is kept with the next thing saved: a read doesn't write)
    return c.json({
      id: w.id,
      target: `work:${w.id}`,
      members,
      links: w.links,
      said: w.said.filter((x) => members.some((m) => m.key === x.on)).slice(-20),
    })
  })
  // a card asked (or, with no words, written): answered from the card, which is written again first when the work moved on
  app.post('/discussions/ask', async (c) => {
    const { target, topic, text, member } = await c.req.json<{
      target: string
      topic: Topic
      text?: string
      member?: string
    }>()
    if (!['intent', 'understanding'].includes(topic)) return c.json({ error: 'No such card' }, 400)
    live(target, member)
    try {
      const pr = state.prs[target]
      const words = (text ?? '').trim()
      if (
        topic === 'understanding' &&
        answerFromTour(words, pr, pr && loadOverlay(pr), (reply, actions) =>
          sayLocal(target, topic, words, reply, actions),
        )
      )
        return c.json(view(target))
      const { context, cwd, version } = await discussionContext(target, topic)
      askCard(target, topic, (text ?? '').trim().slice(0, 4000), {
        context,
        cwd,
        version,
        agentRun: agentRun(target),
        shared: settled(discussionsOf(target)[topic === 'intent' ? 'understanding' : 'intent']),
        prs: discussionPrs(target),
      })
      return c.json(view(target))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  app.post('/discussions/sent', async (c) => {
    const { target, topic, number } = await c.req.json<{ target: string; topic: Topic; number?: number }>()
    markSent(target, topic, number)
    return c.json(view(target))
  })
  // both cards at once (who wants one wants the other): written again where the work moved on, or from scratch (fresh:
  // Start over, which forgets what was asked). They are written side by side, each showing its own progress
  app.post('/discussions/refresh', async (c) => {
    const { target, fresh, member } = await c.req.json<{ target: string; fresh?: boolean; member?: string }>()
    live(target, member)
    try {
      if (fresh) {
        const v = versionOf(target)
        reset(target, 'intent', v)
        reset(target, 'understanding', v)
      }
      for (const topic of ['understanding', 'intent'] as const) {
        const { context, cwd, version } = await discussionContext(target, topic)
        askCard(target, topic, '', {
          context,
          cwd,
          version,
          agentRun: agentRun(target),
          shared: settled(discussionsOf(target)[topic === 'intent' ? 'understanding' : 'intent']),
          prs: discussionPrs(target),
        })
      }
      return c.json(view(target))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
}

/** The open review threads of a PR, by reviewer, for a question about the review (at most 30, each cut short). */
export function threadsFor(target: string, words: string, prs: Record<string, Pr> = state.prs): string {
  if (
    !target.startsWith('pr:') ||
    !/\b(?:review\w*|threads?|comments?|feedback|pain points?|concerns?|asked for changes)\b/i.test(words)
  )
    return ''
  const open = (prs[target.slice(3)]?.threads ?? []).filter((t) => !t.resolved && t.said)
  if (!open.length) return ''
  const by = new Map<string, string[]>()
  for (const t of open.slice(0, 30))
    by.set(t.by ?? 'a reviewer', [
      ...(by.get(t.by ?? 'a reviewer') ?? []),
      `- ${t.path ? `${t.path}${t.line ? `:${t.line}` : ''}: ` : ''}${t.said!.replace(/\s+/g, ' ').slice(0, 240)}${t.outdated ? ' (outdated)' : ''}`,
    ])
  return `\n\nOpen review threads on this PR (${open.length}), by reviewer:\n${[...by].map(([who, lines]) => `${who}:\n${lines.join('\n')}`).join('\n')}`
}
