import { heldOf, inboxAway, inboxLate, inboxLists, inboxMode, inboxPrs, inboxSetup, inboxWrite } from './mock/inbox.mjs'
import { published, statePrs } from './mock/states.mjs'
import { existsSync, readFileSync } from 'node:fs'
// A made-up API for looking at the UI without a server: node dev/preview/mock.mjs (port 4799). Plans, roles and the few
// reads the app needs to start; anything else answers 404, which the app takes as "not there".
// The fixtures are in dev/preview/mock/ by area (plans, design, lists, cards, explain); this file keeps what changes
// while it runs (what was said, what was pressed) and the routes.
import http from 'node:http'
import * as METHOD from '../../server/features.ts'
import { signalsOf } from '../../server/signals.ts'
import { countFindings } from '../../shared/findings.ts'
import { day, now, t } from './mock/base.mjs'
import { listsOf, mockOf, nothing, runningOf } from './mock/empty.mjs'
import { plan, epics, big, setupMock, skillSourcesMock } from './mock/plans.mjs'
import { changeMock, changeDetailOf } from './mock/skillChange.mjs'
import { setupSkills } from './mock/skills.mjs'
import { skillDetail } from './mock/skillDetail.ts'
import { analyseReviewPr, REVIEW_KEY, TESTED } from './mock/reviewPr.mjs'
import { addRunTask, analyseRunTask, RUN_TASK } from './mock/runTask.mjs'
import { fixRef } from '../../server/skillChangeCheck.ts'
import { addressOf, choicesOf, effectOf } from '../../server/frontDesk.ts'
// a change across skills (MOCK_CHANGE=none: none yet; =drafting: drafting since the mock started)
const changes =
  process.env.MOCK_CHANGE === 'none' ? [] : [changeMock(process.env.MOCK_CHANGE === 'drafting' ? 'drafting' : 'ready')]
const healthMock = JSON.parse(readFileSync(new URL('./mock/skillHealth.json', import.meta.url), 'utf8'))
const SET_REVIEW = {
  hash: 's1',
  skills: 26,
  verdict: 'The set fits, but for one passage three review skills repeat and two skills an agent cannot tell apart.',
  facts: [
    'review-pr and revise share about 310 tokens of the same passages',
    "revise and review-exchange loaded together in 12 runs (100% of the rarer one's)",
    'explain-change and explain-codebase have descriptions sharing 75% of their words',
  ],
  found: {
    overlap: [{ a: 'review-pr', b: 'revise', tokens: 310 }],
    together: [{ a: 'revise', b: 'review-exchange', runs: 12, share: 1 }],
    alike: [{ a: 'explain-change', b: 'explain-codebase', share: 0.75 }],
    unused: ['draw-blueprint', 'plan-stacks'],
  },
  proposals: [
    {
      id: 'share:review-exchange+review-pr+revise',
      kind: 'share',
      title: 'Keep the reply shape once, in review-exchange',
      skills: ['review-pr', 'revise', 'review-exchange'],
      why: 'review-pr and revise both carry the reply shape that review-exchange already holds. Every review and every revise run loads it twice.',
      evidence: [
        'review-pr and revise share about 310 tokens of the same passages',
        'revise and review-exchange loaded together in 12 runs',
      ],
      risk: 'A review run that never loads review-exchange would lose the shape.',
      instruction:
        'Move the reply shape out of review-pr and revise into review-exchange, and have both name it where they used it. Change nothing else.',
    },
    {
      id: 'rename:explain-change+explain-codebase',
      kind: 'rename',
      title: 'Tell explain-change from explain-codebase by their descriptions',
      skills: ['explain-change', 'explain-codebase'],
      why: 'Both descriptions say "explain how the code works". An agent picking by description takes either.',
      evidence: ['explain-change and explain-codebase have descriptions sharing 75% of their words'],
      risk: 'A run that asked for one by its old wording may pick neither.',
      instruction:
        'Rewrite the two descriptions so each says what it explains and when to use it: one pull request, or the codebase as it stands. Keep the names.',
    },
  ],
  costUsd: 0.86,
}
SET_REVIEW.proposals.push(
  {
    id: 'rule-merge:review-exchange+revise',
    kind: 'merge',
    by: 'rule',
    title: 'Merge revise and review-exchange, or say why they are two',
    skills: ['revise', 'review-exchange'],
    why: "They loaded together in 12 runs, 100% of the rarer one's. Two skills that never load apart cost two picks and two loads for one job.",
    evidence: ["revise and review-exchange loaded together in 12 runs (100% of the rarer one's)"],
    risk: 'A kind of run that needs only one of them would load the other half too.',
    instruction: 'Read both. If they do one job, merge the rarer into the other.',
  },
  {
    id: 'rule-retire:draw-blueprint+plan-stacks',
    kind: 'retire',
    by: 'rule',
    title: 'Retire 2 skills nothing uses',
    skills: ['draw-blueprint', 'plan-stacks'],
    why: "No run loaded them in 30 days and no other skill names them. Each still costs a line of every run's skill list.",
    evidence: ['No run loaded and no skill names: draw-blueprint, plan-stacks'],
    risk: 'A skill you run by hand, or rarely, would be gone. Reject its removal in the change to keep it.',
    instruction: 'Remove these skills, each in its own edit so one can be kept: draw-blueprint, plan-stacks.',
  },
)
// the change waiting on ship-tickets was tried on three of its past runs, and one came out worse (server/skillEval.ts)
{
  const d = healthMock.details['ylkhayat-skills/ship-tickets']
  if (d?.proposal?.status === 'pending') {
    d.proposal.tested = TESTED
    d.testedNow = true
  }
}
// a landed skill, a command that ships tickets: Analyse on it makes a plan with the server's own functions
addRunTask(healthMock)
// MOCK_PLAN=ready: Analyse already ran on its own, its plan waits (the Inbox's line for it); =long: a plan of many steps
if (['ready', 'long'].includes(process.env.MOCK_PLAN)) analyseRunTask(healthMock)
// and review-pr's: the projection, the plateau, the split read from its runs (mock/reviewPr.mjs)
if (process.env.MOCK_PLAN === 'ready') analyseReviewPr(healthMock)
// a source carries its link (the server's view does): its group's name is yours to give
for (const p of healthMock.view.places)
  if (p.kind === 'source') p.url ??= `https://github.com/${p.label.includes('/') ? p.label : p.key.replace('-', '/')}`
// a skill of a source we don't own, held at install
healthMock.view.places.push({
  key: 'acme-agent-skills',
  kind: 'source',
  label: 'acme/agent-skills',
  owned: false,
  commit: '9c1e2f0',
})
healthMock.view.skills.push({
  key: 'acme-agent-skills/ship-it',
  name: 'ship-it',
  place: 'acme-agent-skills',
  tokens: 2140,
  counts: { high: 2, medium: 1, low: 0 },
  top: { rule: 'concierge-conflict', severity: 'high' },
  held: true,
  removed: false,
})
healthMock.view.held.push({
  name: 'ship-it',
  place: 'acme-agent-skills',
  at: '2026-12-21T09:00:00.000Z',
  hash: 'x',
  why: ['It merges a pull request; Concierge never merges for an agent'],
})
const setsMock = healthMock.view.places
  .filter((p) => p.kind === 'source')
  .map((p, i) => ({
    place: p.key,
    label: p.label,
    owned: !!p.owned,
    skills: healthMock.view.skills.filter((k) => k.place === p.key).length,
    reviewing: false,
    ...(i === 0 && { review: { ...SET_REVIEW, place: p.key, at: new Date(Date.now() - 2 * 3600_000).toISOString() } }),
  }))
healthMock.view.removed.push('stack-tour')
for (const r of healthMock.view.skills) if (r.name === 'stack-tour') r.removed = true
// someone else's skill is used as it is (skillHealthStore.ts yours): no score, no change, no finding but what it breaks here
{
  const mine = new Map(healthMock.view.places.map((p) => [p.key, p.owned || p.kind === 'mine']))
  for (const r of healthMock.view.skills) {
    r.yours = !!mine.get(r.place)
    if (r.yours) continue
    delete r.score
    delete r.proposal
    r.counts = { high: r.held ? 1 : 0, medium: 0, low: 0 }
    if (!r.held) delete r.top
  }
  for (const d of Object.values(healthMock.details)) {
    d.yours = !!mine.get(d.place)
    if (d.yours) continue
    Object.assign(d, { score: undefined, proposal: undefined, findings: [], analyse: { ok: false } })
    d.versions = d.versions.map((v) => ({ ...v, overall: undefined, axes: {} }))
  }
}
const mockIdea = {
  id: 'i1',
  title: 'Let teams pause a plan',
  brief:
    'Teams on a paid plan want to pause billing for a month instead of cancelling.\n\nSmallest version: a pause button in billing, one month, access kept read-only. Unknown: what happens to seats added while paused.',
  method: 'agile',
  org: 'acme',
  nodes: [],
  links: [],
  costUsd: 0.04,
  at: new Date().toISOString(),
  idea: {
    size: 'project',
    why: 'One button, one state, one email: about three weeks.',
    about: 'p1',
    effect: 'reshape',
  },
  messages: [
    { who: 'you', text: 'what if teams could pause their plan instead of cancelling', at: new Date().toISOString() },
    {
      who: 'agent',
      text: 'Pausing keeps the customer, which cancelling does not. Who asks for it most: small teams between projects, or seasonal ones?',
      at: new Date().toISOString(),
    },
  ],
  asks: [{ q: 'Who asks for it most?', options: ['Small teams between projects', 'Seasonal teams', 'Both'], pick: 0 }],
  suggest: ['Name the smallest version', 'Check what churn looks like today'],
}
import { SCREENS, HUE, draw, PARTS, baseline, prSet, vTask, prView } from './mock/design.mjs'
import {
  repoOf,
  LIST,
  FEED,
  RUN,
  FEED_MS,
  words,
  say,
  feedOf,
  STATUSES,
  listPrs,
  mockDomain,
  listTickets,
  mockRun,
} from './mock/lists.mjs'
import { ago, cardOf, agentCards, quick, richCards, smallCards, pauseCards } from './mock/cards.mjs'
import {
  findingsMock,
  overlayMock,
  explainNodes,
  explainSkeleton,
  mkFiles,
  AI,
  API,
  LIB,
  sys3,
  six,
  SIX,
  stepsOf,
  variantOf,
} from './mock/explain.mjs'
import { conductorMock } from './mock/conductor.mjs'
import { history, PICTURE, recordOf } from './mock/runs.mjs'
const STARTED = Date.now()
const DROPPED = { at: 0 } // MOCK_EVENTS_DROP: when the streams were cut (-1: armed)
const EVENT_SEQ = { n: 1 } // the stream's ids, as the server numbers its patches
const nextId = () => `mock:${++EVENT_SEQ.n}`
let startedAtMock
let joined = false // the machine asking to join was answered
const RENAMED = {} // accounts renamed in this run: id → name
let SYNC_CHOSEN = false // the Sync page's one conflict, once a value is picked
const LIVE = process.env.MOCK_LIVE
// without MOCK_LIVE: #104 is reviewed with findings (2 blocking), #110 is being reviewed, #106 has a very long title
{
  const r = listPrs.find((x) => x.number === 104),
    b = listPrs.find((x) => x.number === 110),
    l = listPrs.find((x) => x.number === 106)
  if (r) r.flow = { ...r.flow, state: 'to-review', next: 'post', why: 'Reviewed: your call' }
  if (r)
    r.crit = {
      live: true,
      finishes: 1,
      known: true,
      open: 14,
      blocking: 2,
      aiComments: 14,
      myComments: 0,
      unresolved: 14,
    }
  if (b && !LIVE)
    b.job = {
      kind: 'review',
      state: 'running',
      headSha: b.headSha,
      sessionId: 'mock-session-1',
      startedAt: new Date(now - 240e3).toISOString(),
    }
  if (l)
    l.title =
      'feat(billing): make the proration path read the paused seat date before it changes the invoice and the reminder emails sent to every member of every team on a leave'
}
// MOCK_LONGTITLE=1: #107 and the first ticket carry a title far longer than any header (the one-line, ellipsis rule)
if (process.env.MOCK_LONGTITLE) {
  const long =
    'fix(billing): keep a paused seat out of the proration path until the member resumes, then charge only the days left in the cycle and tell every admin of the team in one email'
  for (const p of listPrs) if (p.number === 107) p.title = long
  if (listTickets[0]) listTickets[0] = { ...listTickets[0], title: long.replace(/^fix\(billing\): /, '') }
}
if (LIVE)
  for (const p of listPrs)
    if (p.status === 'preparing')
      p.job = {
        kind: 'review',
        state: 'running',
        headSha: p.headSha,
        sessionId: 'mock-session-1',
        startedAt: new Date(LIVE === 'starting' ? Date.now() : now - 600e3).toISOString(),
      }
// your words to an agent, and its canned answer a moment later (naming two paths, so the Board puts it on their area):
// kept per feed, added to what the feed reads, and said to every open page as the server does (an 'activity' line)

const NEWS = new Set() // the open pages, for /mock/notice

// MOCK_LONG=1: #107 has a long history, as a real PR of a few days does (~40 exchanges: runs, your words, its answers,
// pushes, the checks), its /next says the server takes words said on the Board (board: 1), and a message sent from the
// Board is answered with what the agent drew: a focus, a kept box inside a folder, a box for now with a note, a link;
// the next one takes the box for now away (shared/board.ts)
const LONG_PR = 'acme/app#107'
let longGo // #107's Go, once pressed: its steps as they run
const longFeed = () => {
  const out = [],
    start = now - 8 * day
  let m = 0
  const at = () => new Date(start + (m += 37) * 60e3).toISOString()
  const run = (label, result, cost) => {
    out.push({ at: at(), kind: 'section', text: label })
    out.push({ at: at(), kind: 'tool', tool: 'Bash', text: 'git status' })
    out.push({ at: at(), kind: 'result', text: result, costUsd: cost })
  }
  const talk = (you, reply, cost, pin) => {
    out.push({ at: at(), kind: 'section', text: 'Your reply' })
    out.push({ at: at(), kind: 'you', text: you })
    out.push({ at: at(), kind: 'tool', tool: 'Read', text: 'server/billing/invoice.ts' })
    out.push({
      at: at(),
      kind: 'result',
      text: reply,
      costUsd: cost,
      ...(pin && { board: [{ op: 'focus', at: pin }] }),
    })
  }
  const ev = (text) => out.push({ at: at(), kind: 'event', text })
  let c = 0.1
  const k = () => (c = Math.round((c + 0.19) * 100) / 100)
  run(
    'Revise',
    'I read the 18 review threads: 12 ask for changes in `server/billing/invoice.ts`, 6 are questions.',
    k(),
  )
  ev('dev2 left 18 comments on the review')
  talk(
    'Which of them matter most?',
    'The proration ones: `server/billing/invoice.ts` charges a paused seat for the rest of the cycle.',
    k(),
  )
  talk(
    'Fix those first.',
    'The proration rule is fixed in `server/billing/invoice.ts` and tested in `server/billing/invoice.test.ts`.',
    k(),
    'solution/process/1',
  )
  talk('Is the invoice step right?', 'Yes.', k(), 'solution/process/3')
  for (let d = 0; d < 36; d++) talk('Check the invoice step again', 'Same as before.', k(), 'solution/process/3')
  run('Smart publish', 'Smart publish: pushed 5 fixes and posted 5 replies.', k())
  ev('CI failed: 1 test failing (test (unit))')
  talk(
    'Why is CI red?',
    'CI is still red on the current PR head: `test (unit)` expects the old rounding in `server/billing/invoice.test.ts`.',
    k(),
  )
  talk(
    'You chose: Fix the test, publish, then refresh the PR body',
    'The test now expects the new rounding; `test (unit)` passes here.',
    k(),
  )
  run('Smart publish', 'Smart publish: pushed 1 fix.', k())
  ev('CI passed on the head commit')
  for (let d = 0; d < 6; d++)
    talk(d % 2 ? 'Anything new?' : 'Still waiting on dev2?', 'Nothing has changed since my last answer.', k())
  ev('main moved: 4 commits')
  run('Smart rebase', 'Smart rebase: rebased and pushed 6001', k())
  talk('Did the rebase touch seats?', "No: `server/seats.ts` is as it was; only `package.json` took main's bump.", k())
  ev('dev2 left 3 new comments')
  talk(
    'What do the new comments want?',
    'Two want the `meeting_done` guard in `server/seats.ts`; one asks about `web/members/MemberRow.tsx`.',
    k(),
  )
  talk('Add the guard.', 'The meeting_done guard you chose is built, tested and committed.', k())
  talk('How many evals should the suite run?', 'Should the eval suite run 40 or 80 cases?', k())
  talk('40 is enough.', 'The eval is drafted with 40 cases in `server/billing/invoice.test.ts`.', k())
  run('Smart publish', 'Smart publish: pushed 2 fixes and posted 3 replies.', k())
  ev('CI failed: 1 check failing (lint)')
  talk('Lint again?', 'Lint fails on an unused import in `web/members/MemberRow.tsx`.', k())
  talk('Fix it.', 'Fixed and committed; lint passes here.', k())
  for (let d = 0; d < 3; d++) talk('Anything new?', 'Nothing has changed since my last answer.', k())
  talk(
    'Summarise where it stands.',
    'Two threads wait on dev2; CI is red on lint until the fix is pushed. Everything else is answered.',
    k(),
  )
  return out
}
const LONG_ON = !!process.env.MOCK_LONG
// MOCK_LONG: ticket AC-201 talks as a real one does: "Go ahead with:" lists, ids in the words, its PR (#301) named
const LONG_TICKET = 'AC-201'
const ticketLongFeed = () => {
  const out = [],
    start = now - day
  let m = 0
  const at = () => new Date(start + (m += 41) * 60e3).toISOString()
  const talk = (you, reply, cost, pin) => {
    out.push({ at: at(), kind: 'section', text: 'Your reply' })
    out.push({ at: at(), kind: 'you', text: you })
    out.push({ at: at(), kind: 'tool', tool: 'Bash', text: 'gh pr view 301' })
    out.push({ at: at(), kind: 'result', text: reply, costUsd: cost })
  }
  talk(
    "Go ahead with:\n- Post the rewritten ship reply in Martin's SEC-415 thread\n- Mark 301 ready for review so CI runs\n- Leave AC-201 in progress",
    "Posted the reply in Martin's SEC-415 thread and marked #301 ready for review.",
    0.31,
  )
  talk('Is AC-201 still in progress?', 'AC-201 stays In Progress until #301 merges.', 0.08)
  talk(
    'You chose: keep the endpoint change in this PR',
    'Kept: #301 holds only the endpoint changes for server/api/meetings.ts.',
    0.12,
  )
  talk(
    'Go ahead with: - Rebase #301 on main - Rerun the lint job',
    'Rebased #301 on main and the lint job is green again.',
    0.22,
  )
  talk(
    "Why didn't you move it to Done?",
    "I didn't move AC-201: it waits for review on #301, and DA-869 owns the release note.",
    0.05,
  )
  talk(
    "Go ahead with:\n- Post the rewritten ship reply in Martin's SEC-415 thread\n- Mark 301 ready for review so CI runs",
    "Did two of three:\n\n- Posted the rewritten ship reply in Martin's SEC-415 thread, linking the new endpoint and the migration note\n- Marked #301 ready for review; CI started on the head commit (nx run lint, nx run test)\n- Left AC-201 In Progress: it moves when #301 merges\n\nWaiting for nx run test to finish before I answer the two open threads on `server/api/meetings.ts`. The second thread asks whether the old endpoint stays for one release; I would keep it and say so in the reply, then remove it with DA-869.\n\nNothing else is waiting on you.",
    0.1,
  )
  return out
}
let drew = 0
// the owner's answer shape (r28): a lead naming a thread by file and line, three bold-led paragraphs, a lead-in and a list,
// and no drawing: the page derives its tour (src/next/work/tour.ts)
const PLAIN_TOUR =
  "The core problem is that the proration reads `asked = left0` once and reuses it for the whole cycle. It's in the first review thread (`invoice.ts:48`).\n\n**What the PR is for.** Admins can pause a seat instead of removing the member, so the team keeps its data and stops paying for it.\n\n**How it's meant to work.** `server/seats.ts` marks the seat paused; the proration in `server/billing/invoice.ts` then skips it from the next cycle on.\n\n**What's broken.** `asked = left0` is set once at the top of the loop, so a pause that ends mid-cycle is counted twice.\n\nAs a result:\n- the invoice total drifts by a cent on long invoices\n- `test (unit)` in `invoice.test.ts` still expects the old rounding"
// the server's Board version: 2 takes `tour: true` and answers with a tour; MOCK_BOARD=1 plays an older server (the page
// then sends only its keys, and tours the plain answer itself)
const BOARD_V = Number(process.env.MOCK_BOARD ?? 2)
// the agent's own tour (board 2), crossing depth: the whole work, a rule two levels down, a review thread, the outcome
const AGENT_TOUR = (keys) => [
  {
    at: 'work',
    title: 'The whole change',
    look: 'out',
    say: 'Pausing a seat keeps the member and their data, and stops the charge from the next cycle.',
  },
  {
    at: keys.find((k) => /^solution\/process\/\d+$/.test(k)) ?? 'solution',
    title: 'Where it counts twice',
    look: 'in',
    say: 'Here the proration reads `asked = left0` once per loop, so a pause that ends mid-cycle is billed twice.',
  },
  {
    at: keys.find((k) => k.startsWith('thread:')) ?? 'work',
    title: 'The review says so too',
    say: 'The first review thread asks for the same fix: read the seat state per line, not once.',
  },
  {
    at: keys.find((k) => /^outcome$/.test(k)) ?? keys.find((k) => k.startsWith('outcome')) ?? 'work',
    title: 'What it gives',
    look: 'out',
    say: 'Fixed, an admin can pause and resume a seat without a cent of drift.',
  },
]
// a tour that crosses pages (ask with "domain"): a step on the map (Process), one on a card of the Domain page, then boxes that
// are open already or have nothing to open (the Problem, the Outcome), so the page must turn and turn back
const DOMAIN_TOUR = [
  {
    at: 'problem',
    title: 'The problem',
    look: 'out',
    say: 'Admins removed members to stop paying, and the member lost drafts and history.',
  },
  {
    at: 'solution/process/1',
    title: 'How it works',
    look: 'in',
    say: 'Technically, the seat is marked paused with a `pausedAt` time and the member is signed out.',
  },
  {
    at: 'domain/journey/pauses-a-member',
    title: 'What an admin does',
    look: 'in',
    say: 'In business terms: the admin pauses a member, the member is signed out, billing skips the seat.',
  },
  {
    at: 'outcome',
    title: 'What it gives',
    look: 'out',
    say: 'An admin can pause and resume a seat without losing anything.',
  },
]
// a tour the way the server serves it now: each step names a node by address (shared/boardAddress.ts), the key beside it; the
// order is odd on purpose: the end first, deep in Process, back to the top, across to the Domain page, back into Process, then Input
const ODD_TOUR = [
  ['outcome', 'outcome', 'Where it ends: an admin can pause a seat and lose nothing.'],
  ['solution/process/4', 'solution.process.step-5', 'The last step pins the version and the update script.'],
  ['problem', 'problem', 'The problem: removing a member to stop paying loses their drafts.'],
  [
    'domain/rules/a-paused-owner-is-refused',
    'domain.rules.a-paused-owner-is-refused',
    'In business terms: an owner cannot pause their own seat.',
  ],
  ['solution/process/1', 'solution.process.step-2', 'Technically the seat is marked paused with a `pausedAt` time.'],
  ['solution/given', 'solution.given', 'It starts from the member and the seat.'],
].map(([at, node, say]) => ({ at, node, say, title: node.split('.').pop() }))
const boardReply = (keys, text = '', tour = false) => {
  const has = (k) => keys.includes(k)
  if (tour && /odd/i.test(text)) return { text: 'Out of order on purpose.', tour: ODD_TOUR }
  if (tour && /domain/i.test(text))
    return {
      text: 'It reads one way as a design and another as a flow: the pause is a state on the seat, and for the admin it is one click.',
      tour: DOMAIN_TOUR,
    }
  if (tour && /how|why|explain|walk/i.test(text))
    return {
      text: 'Pausing a seat keeps the member and stops the charge; the proration reads `asked = left0` once per loop, so a pause ending mid-cycle is billed twice. The first review thread asks for the same fix.',
      tour: AGENT_TOUR(keys),
    }
  if (/problem|wrong|broken/i.test(text)) return { text: PLAIN_TOUR }
  // "picture": a page of the board (a visual with no ref: its brief stands in, as on a server too old to make it)
  if (/picture/i.test(text))
    return {
      text: 'Here it is as a picture.',
      board: [
        {
          op: 'visual',
          id: 'pause-flow',
          in: 'change',
          title: 'How a pause reaches the invoice',
          brief: 'The admin clicks Pause; the seat is marked paused; the next invoice skips it.',
          keep: true,
        },
      ],
    }
  drew++
  if (drew % 2 === 1)
    return {
      text: 'The paused seat is skipped in `server/billing/invoice.ts`: the proration rule reads the pause date first, and `test (unit)` checks it.',
      board: [
        { op: 'focus', at: has('server/billing/invoice.ts') ? 'server/billing/invoice.ts' : 'change' },
        {
          op: 'box',
          id: 'rule',
          in: has('server/billing') ? 'server/billing' : 'change',
          title: 'Proration rule',
          text: 'Reads the pause date before it charges',
          keep: true,
        },
        {
          op: 'box',
          id: 'why-red',
          in: has('server/billing') ? 'server/billing' : 'change',
          title: 'Why it was red',
          text: 'The test expected the old rounding',
        },
        { op: 'note', at: 'why-red', text: 'Fixed in invoice.test.ts' },
        { op: 'link', from: 'rule', to: 'why-red', label: 'tested by' },
      ],
    }
  return {
    text: 'That settles it: the rule stays as drawn, and the red check is behind us.',
    board: [
      { op: 'remove', id: 'why-red' },
      { op: 'focus', at: 'rule' },
    ],
  }
}
const saidTo = new Map()
const feedKeyOf = (path) => {
  const d = decodeURIComponent(path)
  const t = /^\/exec\/tickets\/([^/]+)\//.exec(d)
  return t ? `ticket:${t[1]}` : (/^\/prs\/(.+)\/[a-z]+$/.exec(d)?.[1] ?? d)
}
const sayTo_ = (key, a) => {
  saidTo.set(key, [...(saidTo.get(key) ?? []), a])
  for (const r of pages) r.write(`event: activity\ndata: ${JSON.stringify({ id: key, a })}\n\n`)
}
// A crowd's agents (the front desk's, past the lists' own items: PR #111 and up) follow skills and keep a plan: after
// each round's heading the skill it loaded, and in the last round its plan as it stands (presence/AgentSwitch.tsx)
const SKILLS = ['review-pr', 'drive-stack', 'revise-pr']
const skilled = (seed, feed) => {
  const n = +(/#(\d+)\//.exec(decodeURIComponent(seed))?.[1] ?? 0)
  if (n < 111 || n % 4 === 0) return feed
  const last = feed.findLastIndex((a) => a.kind === 'section')
  return feed.flatMap((a, i) =>
    a.kind !== 'section'
      ? [a]
      : [
          a,
          { at: a.at, kind: 'tool', tool: 'Skill', text: SKILLS[(n + (i === last ? 0 : 1)) % SKILLS.length] },
          ...(i === last
            ? [
                {
                  at: a.at,
                  kind: 'tool',
                  tool: 'TodoWrite',
                  text: 'Plan',
                  todos: [
                    'Read the comments',
                    'Fix the rounding',
                    'Run the tests',
                    'Draft the replies',
                    'Mark the fix',
                  ].map((text, k) => ({
                    text,
                    state: k < n % 4 ? 'completed' : k === n % 4 ? 'in_progress' : 'pending',
                  })),
                },
              ]
            : []),
        ],
  )
}
// (a page opened with ?mock=pictures: its agent drew two pictures, so its Board has a page for each)
let domainAsked = 0 // when the Domain page of ?mock=domain-ask had its record asked for
const asksPictures = (req) => /[?&]mock=pictures\b/.test(req.headers.referer ?? '')
const drewPictures = () => [
  { at: new Date(now - 200e3).toISOString(), kind: 'you', text: 'Show me how a pause reaches the invoice' },
  {
    at: new Date(now - 180e3).toISOString(),
    kind: 'result',
    text: 'Two pictures: the way a pause takes to the invoice, and the invoice before and after.',
    board: [
      ['pause-way', 'How a pause reaches the invoice'],
      ['before-after', 'The invoice before and after a pause in the middle of a cycle'],
    ].map(([id, title]) => ({ op: 'visual', id, in: 'solution', title, keep: true })),
    visuals: ['pause-way', 'before-after'].map((id) => ({ id, ref: 'mock-visual' })),
  },
]
const feedJson = (res, seed) =>
  setTimeout(
    () =>
      json(
        res,
        skilled(seed, [
          ...(LONG_ON && decodeURIComponent(seed).includes(LONG_PR)
            ? longFeed()
            : LONG_ON && decodeURIComponent(seed).includes(`/${LONG_TICKET}/`)
              ? ticketLongFeed()
              : feedOf(seed)),
          ...(saidTo.get(feedKeyOf(seed)) ?? []),
          ...(res.req && asksPictures(res.req) ? drewPictures() : []),
          ...(seed.includes('AC-207')
            ? [
                {
                  at: new Date(now - 300e3).toISOString(),
                  kind: 'error',
                  text: 'pnpm test failed: 2 tests in server/billing.test.ts',
                },
              ]
            : []),
          ...(LIVE === 'talking'
            ? [
                {
                  at: new Date(Date.now() - 4000).toISOString(),
                  kind: 'text',
                  text: 'Reading how the proration path handles a paused seat next.',
                },
              ]
            : []),
        ]),
      ),
    FEED_MS,
  )
const explained = new Set()
const explainPosts = [],
  explainAt = new Map() // the starts of Explain (GET /__explain-posts lists them) and when each began
const cardFrom = (target, topic, c) => ({
  ...blankCard(target, topic),
  stage: 'concluded',
  status: c.status,
  summary: '',
  costUsd: 0.03,
  brief: { version: 'v1', status: c.status, short: '', long: '', at: ago(6), by: 'agent', card: c },
})
let updateAsked = false,
  updateNow = false
const TOPICS = ['intent', 'understanding']
const blankCard = (target, topic) => ({
  target,
  topic,
  messages: [],
  stage: 'new',
  status: 'not discussed',
  summary: '',
  costUsd: 0,
})
const readyCard = (target, topic, more = {}) => ({
  ...blankCard(target, topic),
  stage: 'open',
  status: quick[topic].status,
  summary: quick[topic].short,
  costUsd: 0.02,
  brief: structuredClone(quick[topic]),
  ...more,
})
const agentCard = (target, topic) => ({
  ...blankCard(target, topic),
  stage: 'concluded',
  status: agentCards[topic].status,
  summary: '',
  costUsd: 0,
  brief: {
    version: 'v1',
    status: agentCards[topic].status,
    short: '',
    long: '',
    at: ago(12),
    by: 'agent',
    card: agentCards[topic],
  },
})
const DRAFT = {
  intent: ['Decided; 2 questions open', 'Pause, not a cheaper seat tier.\nBilling only has to skip a paused seat.'],
  understanding: [
    'Pause keeps data, stops billing',
    "An admin can pause a seat: the member keeps their data, can't sign in, and isn't billed from the next cycle.",
  ],
}
const cardStore = new Map() // target → { intent, understanding }, each with `writing` (when it began) while it is written
function cardsOf(target) {
  if (cardStore.has(target)) return cardStore.get(target)
  const n = Number(/#(\d+)$/.exec(target)?.[1] ?? 100),
    of = (f) => Object.fromEntries(TOPICS.map((tp) => [tp, f(tp)]))
  const made =
    n === 101
      ? of((tp) => blankCard(target, tp))
      : n === 102
        ? of((tp) => ({ ...blankCard(target, tp), stage: 'open', writing: Date.now(), hold: true }))
        : n === 103
          ? of((tp) => readyCard(target, tp, { stale: true, staleWhy: 'push' }))
          : n === 104
            ? of((tp) => ({
                ...blankCard(target, tp),
                stage: 'open',
                error:
                  "The card couldn't be written: Today's budget is reached: this waits until tomorrow or a higher budget",
              }))
            : n === 105
              ? of((tp) => agentCard(target, tp))
              : n === 106
                ? of((tp) =>
                    readyCard(target, tp, { writing: Date.now(), hold: true, stale: true, staleWhy: 'comments' }),
                  )
                : n === 107
                  ? of((tp) => ({
                      ...cardFrom(target, tp, pauseCards[tp]),
                      stale: true,
                      staleWhy: 'push',
                      error: "The card couldn't be written: it stopped (1)",
                    }))
                  : n === 108
                    ? {
                        intent: readyCard(target, 'intent', {
                          steer: "Refuse a pause that would take the team under its plan's minimum seats.",
                          actions: [
                            {
                              kind: 'ask-author',
                              label: 'Ask whether 90 days was agreed',
                              text: 'Was the 90-day limit on a pause agreed with support?',
                            },
                          ],
                          remarks: {
                            chosen: {
                              text: 'Agreed. Billing said the same in AC-198.',
                              on: 'A paused state on the seat. Keeps everything the member made, and billing only has to skip it.',
                              at: ago(30),
                              sentAt: ago(20),
                            },
                            'open:0': {
                              text: 'It should not count: a paused seat is not a seat we bill.',
                              on: "Does a paused seat count toward the plan's minimum seats?",
                              at: ago(3),
                            },
                            'old:0': {
                              text: 'Is this still true after the rebase?',
                              on: 'Trials are billed from the day they convert.',
                              at: ago(900),
                            },
                          },
                        }),
                        understanding: readyCard(target, 'understanding'),
                      }
                    : n === 112
                      ? of((tp) => cardFrom(target, tp, richCards[tp]))
                      : n === 113
                        ? of((tp) => cardFrom(target, tp, smallCards[tp]))
                        : n === 114
                          ? {
                              intent: cardFrom(target, 'intent', richCards.intent),
                              understanding: blankCard(target, 'understanding'),
                            }
                          : n === 115
                            ? {
                                intent: blankCard(target, 'intent'),
                                understanding: cardFrom(target, 'understanding', richCards.understanding),
                              }
                            : n === 109
                              ? {
                                  intent: readyCard(target, 'intent'),
                                  understanding: readyCard(target, 'understanding', {
                                    busy: true,
                                    phase: 'answering',
                                    messages: [
                                      {
                                        who: 'you',
                                        text: 'Does a paused seat still get product emails?',
                                        at: ago(0.1),
                                      },
                                    ],
                                  }),
                                }
                              : {
                                  intent: readyCard(target, 'intent'),
                                  understanding: readyCard(target, 'understanding', {
                                    messages: [
                                      { who: 'you', text: 'Does a paused seat still get product emails?', at: ago(2) },
                                      {
                                        who: 'agent',
                                        text: 'No: `notify.ts` skips members whose seat is paused, the same check as sign-in.',
                                        at: ago(1),
                                      },
                                    ],
                                  }),
                                }
  cardStore.set(target, made)
  return made
}
/** A target's cards as the server answers: one being written shows its first words as they come, and is ready 5s after it began. */
function cardsView(target) {
  const all = cardsOf(target),
    out = {}
  for (const tp of TOPICS) {
    let d = all[tp]
    if (d.writing) {
      const ms = Date.now() - d.writing
      if (ms > 5000 && !d.hold) {
        d = all[tp] = readyCard(target, tp, { messages: d.messages, remarks: d.remarks })
      } else {
        const { writing, hold, ...rest } = d
        d = {
          ...rest,
          busy: true,
          phase: 'refreshing',
          error: undefined,
          ...(ms > 1200 && {
            draft: {
              status: DRAFT[tp][0],
              ...(ms > 2400 && { short: DRAFT[tp][1].slice(0, Math.round((ms - 2400) / 20)) }),
            },
          }),
        }
      }
    }
    const { writing: _w, hold: _h, ...shown } = d
    out[tp] = { stale: false, ...shown, ...(d.brief && { brief: { ...d.brief, view: cardOf(tp, d.brief) } }) }
  }
  return out
}
const standupNotes = {}
let standupWritten
const mockBackups = []
// MOCK_DOCS=1: the screenshots of the public page (dev/docs/shots.mjs) say acme only: the fixtures drawn from the
// owner's own skills are renamed on the way out, and the names the page sends back are mapped home on the way in
const DOCS = [
  ['ylkhayat-skills', 'acme-skills'],
  ['ylkhayat', 'acme'],
]
const HOME = [
  ['acme-skills', 'ylkhayat-skills'],
  ['acme/skills', 'ylkhayat/skills'],
  ['acme%2Fskills', 'ylkhayat%2Fskills'],
]
const swap = (s, pairs) => (process.env.MOCK_DOCS ? pairs.reduce((t, [a, b]) => t.replaceAll(a, b), s) : s)
// a page opened with ?mock=planning: a planner is at work on the plan p1, an agent as any other (its run is in the
// list of what runs, and it has a line in the ledger)
const PLANNING = {
  key: 'plan:p1',
  kind: 'plan',
  id: 'p1',
  label: 'Seat pausing',
  state: 'running',
  doing: 'Planning',
  tasks: 0,
  ended: 0,
  watches: [],
  kids: [],
}
const challenged = {
  state: 'done',
  at: '2026-12-20T10:00:00Z',
  tries: 1,
  told: true,
  took: [
    { did: 'asked', how: 'It is question 1.' },
    { did: 'taken', how: 'The status is in “Admin pauses a member”.' },
    { did: 'taken' },
    { did: 'taken' },
    { did: 'left', how: 'The spike is already in progress.' },
  ],
  read: { repo: 'acme/web', branch: 'main', sha: '4be19c07d2aa', pulls: ['#412', '#418'] },
  conclusion: {
    verdict: 'change',
    why: 'The idea holds, but pausing is built twice and the first two tickets deliver nothing a customer can use.',
    changes: [
      {
        about: 'idea',
        title: 'Let admins pause only, for now',
        detail: 'Members pausing themselves needs approval rules that the goal does not ask for.',
      },
      {
        about: 'design',
        title: 'Make a pause a state of the seat',
        detail:
          'A second `paused_at` flag lets a seat be active and paused at once; one status cannot disagree with itself.',
      },
      {
        about: 'design',
        title: 'Let billing react to an event',
        detail: 'Calling the billing provider inside the request leaves the two out of step when it fails.',
      },
      {
        about: 'tickets',
        title: 'Join the table and the button',
        detail: '“Add the status column” ships nothing alone; put it in “Admin pauses a member”.',
      },
      {
        about: 'tickets',
        title: 'Move the zero-seat spike to the front',
        detail: 'Three billing tickets depend on its answer and could be thrown away.',
      },
    ],
    open: [
      { title: 'Whether the provider allows a zero-seat month', detail: 'Its test account could not be reached.' },
    ],
    reviewers: 3,
    independent: true,
  },
}
let challengeAsked // one started from the plan's menu
const CHALLENGES = {
  challenging: { state: 'running', at: '2026-12-20T10:00:00Z', tries: 1 },
  challenged,
  // its changes wait for your answers to the planner
  notin: { ...challenged, told: false, took: undefined },
  rethink: {
    ...challenged,
    told: false,
    took: undefined,
    conclusion: {
      ...challenged.conclusion,
      verdict: 'rethink',
      why: 'Removing and inviting a member again already does most of this, and nobody asked for more.',
      // (as written before the points had titles)
      changes: [
        'Ask five customers what they do today before building anything, and write down what each of them would stop doing if they could pause a seat.',
      ],
    },
  },
}
const json = (res, v, code = 200) => {
  res.writeHead(code, { 'content-type': 'application/json' })
  res.end(swap(JSON.stringify(v), DOCS))
}
// what changed is said to every open page, as the server does (live.ts stale): the pages showing it read it again
const pages = new Set()
let STATUS = process.env.MOCK_STATUS
// the account the agents run on (the meter over You): MOCK_STATUS=degraded: one standing in, its session nearly used up
const accountNow = () => ({
  id: 'claude',
  label: 'Personal',
  kind: 'claude',
  windows: {
    five: { used: STATUS === 'degraded' ? 0.96 : 0.41, resetsAt: Math.round(Date.now() / 1000) + 7200 },
    seven: { used: 0.33, resetsAt: Math.round(Date.now() / 1000) + 4 * 86400 },
    at: new Date().toISOString(),
  },
  ...(STATUS === 'degraded' && { standingInFor: 'Work', why: 'at its limit' }),
})
// the other accounts (server/run/orchestrator.ts seats): one with room, one at its limit, one signed out, one with no session limit
const win = (five, h5, seven, h7) => ({
  five: { used: five, resetsAt: Math.round(Date.now() / 1000) + h5 * 3600 },
  seven: { used: seven, resetsAt: Math.round(Date.now() / 1000) + h7 * 3600 },
})
const seatsNow = () => [
  { id: 'claude', label: 'Personal', kind: 'claude', usable: STATUS !== 'degraded', windows: accountNow().windows },
  { id: 'claude-work', label: 'Work', kind: 'claude', usable: true, windows: win(0.12, 4, 0.55, 60) },
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'openai',
    usable: false,
    why: 'at its limit',
    until: Date.now() + 3 * 3600_000,
    windows: win(1, 3, 0.7, 40),
  },
  { id: 'gemini', label: 'Gemini', kind: 'gemini', usable: false, why: 'not signed in with Google' },
  { id: 'copilot', label: 'Copilot', kind: 'copilot', usable: true },
]
const picks = new Map() // the account picked for a piece of work (server/ownPick.ts), by its key
const healthOf = () => ({
  now: accountNow(),
  accounts: seatsNow(),
  spentToday: STATUS === 'degraded' ? 18.4 : 6.1,
  settings: { maxJobs: 4, dailyBudgetUsd: 20 },
  lastPollAt: new Date(Date.now() - 95e3).toISOString(),
  polling: false,
  spendDays: [6, 5, 4, 3, 2, 1, 0].map((n) => ({
    day: new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA'),
    usd: Math.round((((n * 1.3) % 5) + 0.8) * 100) / 100,
  })),
  ...(process.env.MOCK_PUBLISH && { publish: process.env.MOCK_PUBLISH }),
})
let publishOn = process.env.MOCK_PUBLISH === 'on'
const PUBLISH = () => ({
  publish: publishOn,
  publishGate: true,
  publishWaiting:
    process.env.MOCK_PUBLISH === 'on' ? [] : [{ what: 'aligning the stack', at: new Date().toISOString() }],
})
// a planner run on the seat-pausing plan (POST /plans/p1/say): see the handler
const PLAN_RUN_MS = Number(process.env.MOCK_RUN_MS ?? 3000)
let planRun
const planSaid = []
const RUN_OPS = [
  { op: 'add', id: 'n1', kind: 'ticket', title: 'Spike: provider zero-seat cycle', parent: 'e2', estimate: 2 },
  { op: 'add', id: 'n2', kind: 'ticket', title: 'Notify admins when a seat is paused', parent: 'e3', estimate: 2 },
  { op: 'move', id: 't4', rank: -1 },
  { op: 'add', id: 'n3', kind: 'ticket', title: 'Audit log entry for pause and resume', parent: 'e3', estimate: 1 },
]
function withRun(base) {
  const messages = [...base.messages, ...planSaid]
  if (!planRun) return { ...base, messages }
  const left = Date.now() - planRun.at
  const busy = left < PLAN_RUN_MS
  const n = busy ? Math.min(RUN_OPS.length, Math.floor(left / 700)) : RUN_OPS.length
  const turn = 'tRun'
  const ops = RUN_OPS.slice(0, n).map((o) => ({ ...o, turn }))
  return {
    ...base,
    busy,
    live: busy ? 'Looking at the billing tickets: the zero-seat cycle is the part nobody has checked…' : undefined,
    messages: busy
      ? messages
      : [
          ...messages,
          {
            who: 'agent',
            text: 'Added four changes to the draft: a spike first, then the notices.',
            at: new Date().toISOString(),
            turn,
          },
        ],
    scenario: { at: new Date().toISOString(), ops: [...(base.scenario?.ops ?? []), ...ops] },
  }
}
const stale = (...paths) => {
  for (const r of pages) {
    r.write(`event: stale\ndata: ${JSON.stringify(paths)}\n\n`)
    r.signals?.()
  }
}
const roleSetups = {}
const bodyOf = (req) =>
  new Promise((done) => {
    let b = ''
    req.on('data', (c) => {
      b += c
    })
    req.on('end', () => {
      try {
        done(JSON.parse(swap(b, HOME) || '{}'))
      } catch {
        done({})
      }
    })
  })
const FOUND = [
  {
    id: 'f1',
    path: 'server/billing/invoice.ts',
    line: 42,
    body: '**LOW — The proration helper rounds twice**\n\nIt rounds per seat and again on the total, so a team of 7 is a cent off.',
    dropped: false,
  },
  {
    id: 'f2',
    path: 'server/seats.ts',
    line: 18,
    end: 30,
    body: '**HIGH — A paused seat is still counted when the plan is downgraded**\n\n`countSeats` reads `seats.length`, not the live ones, so a downgrade is refused for a team that fits.',
    dropped: false,
  },
  {
    id: 'f3',
    body: '**MEDIUM — Nothing tests a seat paused and resumed in one cycle**\n\nThe unit test pauses and never resumes.',
    dropped: false,
  },
  {
    id: 'f4',
    path: 'src/Members.tsx',
    line: 77,
    body: '**MEDIUM — The Pause button has no pending state**\n\nA slow answer lets it be pressed twice.',
    dropped: false,
  },
  { id: 'f5', path: 'server/seats.ts', line: 61, body: 'Rename `p` to `pausedAt` here.', dropped: true },
]
// twenty of them, as a long review leaves (?mock=findings20): three block, four are dropped, two are about the whole change
const FOUND20 = [
  ['server/seats.ts', 18, 'HIGH', 'A paused seat is still counted when the plan is downgraded', 0],
  ['server/billing/invoice.ts', 96, 'BLOCKER', 'An invoice sent twice when the job is retried', 0],
  ['server/seats.ts', 74, 'BLOCKER', 'A member who left can resume the seat', 0],
  ['src/Members.tsx', 77, 'MEDIUM', 'The Pause button has no pending state', 0],
  [undefined, 0, 'MEDIUM', 'Nothing tests a seat paused and resumed in one cycle', 0],
  ['server/billing/invoice.ts', 42, 'LOW', 'The proration helper rounds twice', 0],
  ['server/billing/reminders.ts', 12, 'MEDIUM', 'The reminder goes to a paused member', 0],
  ['server/seats.ts', 61, 'NOTE', 'Rename `p` to `pausedAt`', 1],
  [
    'src/Members.tsx',
    120,
    'MEDIUM',
    'The list reads every member again after each pause, so a team of two hundred waits for it',
    0,
  ],
  ['server/audit/log.ts', 8, 'LOW', 'The audit line does not say who paused the seat', 0],
  ['db/migrations/0042_paused_at.sql', 3, 'MEDIUM', 'The new column has no index', 0],
  ['server/billing/proration.ts', 31, 'MEDIUM', 'Days are counted in the server’s time zone', 0],
  ['src/Members.tsx', 14, 'NOTE', 'Two imports are not used', 1],
  ['server/seats.ts', 140, 'LOW', 'The error does not name the seat', 0],
  [undefined, 0, 'LOW', 'The description does not say how to turn it off', 0],
  ['server/billing/reminders.ts', 55, 'LOW', 'A comment says the old rule', 1],
  ['server/billing/proration.ts', 9, 'NOTE', 'The helper could be private', 1],
  ['src/ui/PausedBadge.tsx', 22, 'LOW', 'The badge says Paused in English only', 0],
  ['server/seats.ts', 201, 'MEDIUM', 'Two pauses at once both succeed', 0],
  ['server/audit/log.ts', 40, 'NOTE', 'The log is written before the change', 0],
].map(([path, line, grade, title, dropped], i) => ({
  id: `g${i + 1}`,
  ...(path && { path, line }),
  body: `**${grade} — ${title}**\n\nThe change does this on its main path, so a person meets it the first time they pause a seat. ${
    i % 3
      ? 'A short guard before the write is enough.'
      : 'Check the state inside the same transaction, then add a test that pauses and resumes the seat in one billing cycle.'
  }`,
  dropped: !!dropped,
}))
/** The findings of a pull request's review on the page that asks: #104's five (?mock=findings20: twenty of them), and
 *  #102's on a page opened with ?mock=check. */
const FOUND_KEYS = structuredClone(FOUND)
const foundOf = (req, id) =>
  id.endsWith('#104')
    ? /[?&]mock=findingskeys\b/.test(req.headers.referer ?? '')
      ? FOUND_KEYS // (a page that drops and keeps by its keys: what it does is not seen on the pages open beside it)
      : /[?&]mock=findings20\b/.test(req.headers.referer ?? '')
        ? FOUND20
        : FOUND
    : id.endsWith('#102') && /[?&]mock=check\b/.test(req.headers.referer ?? '')
      ? FOUND
      : undefined
/** The lists, each review read here with what posting it would send, as the server counts it (server/crit.ts). */
const counted = (req, lists) => ({
  ...lists,
  prs: lists.prs.map((p) => {
    const found = foundOf(req, p.id)
    return found ? { ...p, crit: { ...p.crit, findings: countFindings(found) } } : p
  }),
})
const conductors = conductorMock({ json, bodyOf, level: () => setupMock.config.level })
// A mock left in the background outlives the preview it served (which stops by itself, vite.config.mjs): it stops too,
// once nothing has asked it for anything for IDLE_MS and no page holds a stream open on it.
const IDLE_MS = 30 * 60_000
let asked = Date.now()
const mock = http
  .createServer(async (req, res) => {
    asked = Date.now()
    req.url = swap(req.url, HOME)
    const p = new URL(req.url, 'http://x').pathname.replace(/^\/api/, '')
    // MOCK_UPDATE=behind|building|draining: the update chip with a newer version to take, or an update under way (a click on it then is "now")
    if (process.env.MOCK_UPDATE && p === '/update') {
      if (req.method === 'POST') {
        let b = ''
        for await (const c of req) b += c
        updateNow = /"now":true/.test(b) || updateNow
        updateAsked = true
        return json(res, { ok: true })
      }
      const phase = updateNow
        ? 'restarting'
        : updateAsked && process.env.MOCK_UPDATE === 'behind'
          ? 'building'
          : process.env.MOCK_UPDATE
      return json(res, {
        deployed: 'aaaaaaa',
        latest: { sha: 'bbbbbbbcccc', n: 812 },
        status:
          phase === 'behind'
            ? { phase: 'idle', text: '', busy: false }
            : {
                phase,
                text: phase === 'draining' ? 'Built; waiting for 2 agents to finish' : 'Building v812',
                busy: true,
              },
      })
    }
    // a change across skills: drafted after MOCK_DRAFT_MS (default 6s) as the "Split out crit" fixture; decisions recheck
    if (req.method === 'POST' && p.startsWith('/skills/change/')) {
      const b = await bodyOf(req)
      const c = changes.find((x) => x.id === b.id)
      const d = c?.drafts.at(-1)
      const later = (c, ms = Number(process.env.MOCK_DRAFT_MS ?? 6000)) =>
        setTimeout(() => {
          const fresh = changeMock('ready')
          const n = (c.drafts.at(-1)?.n ?? 0) + 1
          c.drafts.push({ ...fresh.drafts[0], n, note: c.note, at: new Date().toISOString() })
          c.status = 'ready'
          delete c.since
          delete c.stale
          stale('/skills/change', '/skills/changes')
        }, ms)
      if (p === '/skills/change/draft') {
        const c = {
          ...changeMock('drafting'),
          id: `c${changes.length + 1}`,
          instruction: b.instruction,
          title: String(b.instruction).split(/[.;]/)[0].slice(0, 60),
        }
        changes.unshift(c)
        later(c)
        return json(res, { ok: true, result: c })
      }
      if (!c) return json(res, { error: 'No such change' }, 400)
      if (p === '/skills/change/redraft') {
        c.status = 'drafting'
        c.since = new Date().toISOString()
        c.note = b.note
        later(c)
      }
      const sk = d?.skills.find((x) => `${x.source}/${x.name}` === b.skill || x.name === b.skill)
      if (p === '/skills/change/hunk' && sk) for (const h of sk.hunks) if (b.ids.includes(h.id)) h.decision = b.decision
      if (p === '/skills/change/skill' && sk) sk.skip = b.take === false
      if (p === '/skills/change/dropped' && d)
        d.dropped = b.dropped === false ? d.dropped.filter((x) => x !== b.passage) : [...d.dropped, b.passage]
      if (p === '/skills/change/fix' && d)
        try {
          fixRef(d.skills, d.ctx, b)
        } catch (e) {
          return json(res, { error: e.message }, 400)
        }
      if (p === '/skills/change/discard') changes.splice(changes.indexOf(c), 1)
      if (p === '/skills/change/land') {
        c.status = 'committed'
        c.commits = {
          [c.sources[0]]: {
            sha: 'c0ffee1',
            branch: `concierge/change-${c.id}-202612211200`,
            base: 'main',
            pr: 'https://github.com/ylkhayat/skills/pull/57',
          },
        }
      }
      stale('/skills/change', '/skills/changes')
      return json(res, { ok: true, result: null })
    }
    // the batch writes of the lists (Work's "Run together"): accepted, nothing runs
    // an account renamed (Settings → Accounts): kept for this run of the mock
    const renames = /^\/accounts\/([^/]+)\/label$/.exec(p)
    if (req.method === 'POST' && renames) {
      const { label } = (await bodyOf(req)) ?? {}
      if (!String(label ?? '').trim()) return json(res, { error: 'Give it a name, like Claude (personal)' }, 400)
      RENAMED[decodeURIComponent(renames[1])] = String(label).trim().slice(0, 40)
      return json(res, { ok: true })
    }
    if (req.method === 'POST' && p.startsWith('/fleet/sync/')) {
      if (p.startsWith('/fleet/sync/conflicts/')) SYNC_CHOSEN = true
      return json(res, p.endsWith('/invite') ? { code: 'a1b2c3d4e5f6a7b8c9d0e1f2.' + 'ab'.repeat(32) } : { ok: true })
    }
    if (req.method === 'POST' && p === '/skills/set/review') {
      const b = await bodyOf(req)
      const set = setsMock.find((x) => x.place === b.key)
      if (set) {
        set.reviewing = true
        stale('/skills/sets')
        setTimeout(
          () => {
            set.reviewing = false
            set.review = { ...SET_REVIEW, place: set.place, at: new Date().toISOString() }
            stale('/skills/sets')
          },
          Number(process.env.MOCK_SET_MS ?? 4000),
        )
      }
      return json(res, { ok: true, result: null })
    }
    if (req.method === 'POST' && p === '/skills/set/draft-all') {
      const b = await bodyOf(req)
      for (const x of setsMock.find((s) => s.place === b.key)?.review?.proposals ?? [])
        if (!x.change) Object.assign(x, { change: 'crit1', changeStatus: 'drafting' })
      stale('/skills/sets')
      return json(res, { ok: true, result: null })
    }
    if (req.method === 'POST' && p === '/skills/set/draft') {
      const b = await bodyOf(req)
      const x = setsMock.find((s) => s.place === b.key)?.review?.proposals.find((q) => q.id === b.id)
      if (x) {
        x.change = 'crit1'
        x.changeStatus = 'drafting'
      }
      stale('/skills/sets')
      return json(res, { ok: true, result: x?.change ? { id: x.change } : null })
    }
    if (req.method === 'POST' && p.startsWith('/skills/health/')) {
      const b = await bodyOf(req)
      const d = healthMock.details[b.key]
      // Analyse runs in the background, as the server's: the view and the skill say it runs (since when), then it ends
      // after MOCK_ANALYSE_MS (default 8s); MOCK_ANALYSE=fail ends it with an error
      // Check for updates: running for MOCK_UPDATE_MS (default 4s), then one skill moved on (or MOCK_UPDATE=none: nothing)
      // Open PR: committed on a branch and opened (the version it makes is coming), landed after MOCK_LAND_MS (default 6s)
      // Test: replays for MOCK_TEST_MS (default 5s), then the same verdict again
      if (p === '/skills/health/test' && d?.proposal) {
        d.testing = { done: 0, total: 6 }
        stale('/skills/health')
        const step = Number(process.env.MOCK_TEST_MS ?? 5000) / 6
        const tick = () => {
          if (!d.testing) return
          if (++d.testing.done >= 6) delete d.testing
          stale('/skills/health')
          if (d.testing) setTimeout(tick, step)
        }
        setTimeout(tick, step)
        return json(res, { ok: true, result: null })
      }
      if (p === '/skills/health/approve' && d?.proposal) {
        const pr = 'https://github.com/ylkhayat/skills/pull/42' // (a write to a skill repository is always a PR)
        const vs = d.versions ?? []
        const last = vs.at(-1)
        d.proposal.status = 'committed'
        d.proposal.commit = { sha: 'abc1234def', branch: `concierge/skill-${d.name}-202612211200`, base: 'main', pr }
        const fixed = (d.findings ?? [])
          .filter((f) => f.fixable)
          .map(({ rule, file, lines, why }) => ({ rule, file, lines, why }))
        const after = d.proposal.after
        d.coming = {
          n: (last?.n ?? 0) + 1,
          commit: d.proposal.commit,
          at: new Date().toISOString(),
          tokens: d.proposal.tokensAfter,
          ...(after && { overall: after.overall, axes: after.axes.map((x) => x.score) }),
          fixed,
        }
        const row = healthMock.view.skills.find((r) => r.key === b.key)
        if (row?.proposal) row.proposal.status = 'committed'
        setTimeout(
          () => {
            const c = d.coming
            if (!c) return
            d.versions = [
              ...vs,
              {
                ...(last ?? {}),
                n: c.n,
                hash: 'landed' + c.n,
                at: new Date().toISOString(),
                seen: new Date().toISOString(),
                from: 'approved',
                by: c.commit,
                overall: c.overall ?? last?.overall ?? 0,
                axes: last?.axes ?? {},
                tokens: c.tokens,
                proposals: [],
              },
            ]
            if (after) d.score = after
            d.findings = (d.findings ?? []).filter((f) => !f.fixable)
            d.landed = { n: c.n, commit: c.commit, fixed: c.fixed }
            delete d.coming
            stale('/skills/health')
          },
          Number(process.env.MOCK_LAND_MS ?? 6000),
        )
        return json(res, { ok: true, result: null, view: healthMock.view })
      }
      if (p === '/skills/health/name') {
        const pl = healthMock.view.places.find((x) => x.url === b.url)
        if (pl) {
          pl.label = b.name?.trim() || pl.url.replace('https://github.com/', '')
          pl.named = !!b.name?.trim()
        }
        return json(res, { ok: true, result: null, view: healthMock.view })
      }
      if (p === '/skills/health/update') {
        healthMock.view.update = { at: new Date().toISOString(), running: true, changes: [] }
        setTimeout(
          () => {
            healthMock.view.update = {
              at: new Date().toISOString(),
              changes: process.env.MOCK_UPDATE === 'none' ? [] : ['review-pr: v3 → v4'],
            }
            stale('/skills/health')
          },
          Number(process.env.MOCK_UPDATE_MS ?? 4000),
        )
        return json(res, { ok: true, result: null, view: healthMock.view })
      }
      if (p === '/skills/health/analyse') {
        const since = new Date().toISOString()
        healthMock.view.analysing = [...new Set([...(healthMock.view.analysing ?? []), b.key])]
        healthMock.view.analysingSince = { ...healthMock.view.analysingSince, [b.key]: since }
        delete healthMock.view.failed?.[b.key]
        if (d) {
          d.analysing = { since }
          delete d.analyseError
        }
        setTimeout(
          () => {
            healthMock.view.analysing = healthMock.view.analysing.filter((k) => k !== b.key)
            delete healthMock.view.analysingSince[b.key]
            if (d) delete d.analysing
            if (b.key === RUN_TASK && process.env.MOCK_ANALYSE !== 'fail') analyseRunTask(healthMock)
            if (b.key === REVIEW_KEY && process.env.MOCK_ANALYSE !== 'fail') analyseReviewPr(healthMock)
            if (process.env.MOCK_ANALYSE === 'fail') {
              healthMock.view.failed = { ...healthMock.view.failed, [b.key]: 'The model gave no edits: try again' }
              if (d) d.analyseError = 'The model gave no edits: try again'
            }
            stale('/skills/health')
          },
          Number(process.env.MOCK_ANALYSE_MS ?? 8000),
        )
        return json(res, { ok: true, result: null, view: healthMock.view })
      }
      // Revert: a revert commit on its branch, as the server's; the measured effect no longer offers it
      if (p === '/skills/health/revert' && d?.proposal?.status === 'committed') {
        d.proposal.status = 'reverted'
        d.proposal.commit.reverted = 'b0d1e5c'
        for (const e of d.measured ?? []) delete e.revert
        const row = healthMock.view.skills.find((r) => r.key === b.key)
        if (row?.proposal) row.proposal.status = 'reverted'
      }
      if (p === '/skills/health/undo' && d?.proposal?.plan) {
        const st = d.proposal.plan.steps.find((x) => x.id === b.id)
        if (st?.applied) st.applied.undone = new Date().toISOString()
      }
      if (p === '/skills/health/hunk' && d?.proposal) {
        const ids = new Set(b.ids ?? [b.id])
        for (const h of d.proposal.hunks) if (ids.has(h.id)) h.decision = b.decision
        // the whole-file view and the count follow the decisions, as the server's would
        const { applyHunks } = await import('../../server/skillHealth.ts')
        for (const f of d.files ?? [])
          f.after = applyHunks(
            f.before,
            d.proposal.hunks.filter((h) => h.file === f.path),
          ).text
        const row = healthMock.view.skills.find((r) => r.key === b.key)
        if (row?.proposal)
          row.proposal.rejected = d.proposal.hunks.filter((h) => h.tag !== 'keep' && h.decision === 'reject').length
      }
      return json(res, { ok: true, result: null, view: healthMock.view })
    }
    if (/^\/prs\/[^/]+\/held$/.test(p)) {
      const mode = inboxMode(req)
      return json(res, heldOf(decodeURIComponent(p.split('/')[2]), mode ? inboxPrs(mode) : [...listPrs, ...statePrs]))
    }
    if (req.method === 'POST' && p !== '/config' && inboxMode(req)) {
      const r = await inboxWrite(inboxMode(req), p, await bodyOf(req))
      return json(res, r.body, r.status)
    }
    if (req.method === 'POST' && ['/snooze', '/aside'].includes(p)) return json(res, { ok: true })
    if (req.method === 'POST' && p === '/review/run') return json(res, { ok: true })
    // a page opened with ?send=hangs or ?send=fails: what the box sends is never answered, or refused with a reason
    if (req.method === 'POST' && /^\/(prs\/[^/]+\/reply|exec\/tickets\/[^/]+\/steer|frontdesk)$/.test(p)) {
      const how = /[?&]send=(hangs|fails)\b/.exec(req.headers.referer ?? '')?.[1]
      if (how === 'hangs') return
      if (how === 'fails') return json(res, { error: 'no machine is online for app' }, 503)
    }
    if (req.method === 'POST' && /^\/(prs\/[^/]+\/(reply|steer)|exec\/tickets\/[^/]+\/steer)$/.test(p)) {
      const body = await bodyOf(req),
        key = feedKeyOf(p),
        text = String(body.text ?? '').trim()
      if (text && Array.isArray(body.board?.keys)) {
        // said on the Board: answered as the server serves it, the drawing beside the words (never in them)
        sayTo_(key, { at: new Date().toISOString(), kind: 'you', text })
        const r = boardReply(body.board.keys, text, BOARD_V >= 2 && body.board.tour === true)
        setTimeout(
          () =>
            sayTo_(key, {
              at: new Date().toISOString(),
              kind: 'text',
              text: r.text,
              board: r.board,
              ...(r.tour && { tour: r.tour }),
            }),
          Number(process.env.MOCK_REPLY_MS ?? 2200),
        )
      } else if (text) {
        sayTo_(key, { at: new Date().toISOString(), kind: 'you', text })
        setTimeout(
          () =>
            sayTo_(key, {
              at: new Date().toISOString(),
              kind: 'text',
              text: /\?\s*$/.test(text)
                ? 'The pause lives in `server/seats.ts`: it marks the seat paused and keeps its data. `server/billing/invoice.ts` then skips a paused seat from the next cycle, so nobody pays for it.'
                : 'Done as you said: `server/seats.ts` now checks the plan’s minimum first, and `server/billing/invoice.ts` reads the same rule.',
            }),
          Number(process.env.MOCK_REPLY_MS ?? 2200),
        )
      }
      return json(res, { ok: true })
    }
    // Publish on a page of ?mock=states: it runs, then it is done. states-publishing never ends, states-published was over
    // at once, states-failed is refused by GitHub (a button's states, each held still for its screen)
    const pressed = /^\/prs\/(.+)\/publish$/.exec(decodeURIComponent(p))
    if (
      req.method === 'POST' &&
      (pressed || p === '/stacks/publish') &&
      /mock=states\b/.test(req.headers.referer ?? '')
    ) {
      const id = pressed?.[1] ?? (await bodyOf(req)).pr,
        how = /mock=states-(\w+)/.exec(req.headers.referer)?.[1]
      const tell = (phase) => {
        for (const r of pages)
          if (r.from === req.headers.referer) {
            r.lists = { ...r.lists, prs: published(statePrs, id, phase) }
            r.write(`event: prs\ndata: ${JSON.stringify(r.lists.prs)}\n\n`)
            r.signals()
          }
      }
      if (how !== 'published') tell('running')
      if (how === 'published') tell('done')
      else if (how === 'failed') setTimeout(() => tell('failed'), 150)
      else if (how !== 'publishing') setTimeout(() => tell('done'), 3000)
      return json(res, { ok: true, landing: [], posting: [] })
    }
    // the publishing switch (src/components/PublishSwitch.tsx): MOCK_PUBLISH=on starts it on; a click turns it either way
    if (req.method === 'POST' && p === '/settings') {
      const b = await bodyOf(req)
      if (typeof b.publish === 'boolean') publishOn = b.publish
      for (const r of pages)
        r.write(
          `event: health\ndata: ${JSON.stringify({ ...PUBLISH(), spentToday: 0.8, settings: { dailyBudgetUsd: null } })}\n\n`,
        )
      return json(res, { ...PUBLISH(), spentToday: 0.8, settings: { dailyBudgetUsd: null } })
    }
    if (req.method === 'POST' && p === '/exec/plan') {
      const b = await bodyOf(req)
      return json(res, { stacks: (b.ids ?? []).map((i) => [i]), why: 'Nothing builds on another' })
    }
    if (req.method === 'POST' && p === '/exec') {
      const b = await bodyOf(req)
      return json(res, { stacks: b.stacks ?? (b.ids ?? []).map((i) => [i]) })
    }
    if (p === '/mock/notice') {
      for (const say of NEWS) say(Object.fromEntries(new URL(req.url, 'http://x').searchParams))
      return json(res, { ok: true })
    }
    // an agent edits a PR's Board on its own (nobody asked in words): /mock/agent-edit?pr=acme/app%23104&n=5 (n operations, 1 to 9;
    // your message goes before it, `ago` seconds old (default now: you just sent it); ask=0 sends none)
    if (p === '/mock/agent-edit') {
      const q = new URL(req.url, 'http://x').searchParams,
        key = q.get('pr') ?? 'acme/app#104',
        n = Math.max(1, Math.min(9, Number(q.get('n') ?? 5)))
      const all = [
        { op: 'focus', at: 'server/billing' },
        { op: 'expand', at: 'server/billing' },
        {
          op: 'box',
          id: 'rule',
          in: 'server/billing',
          title: 'Proration rule',
          text: 'Reads the pause date first',
          keep: true,
        },
        {
          op: 'box',
          id: 'why-red',
          in: 'server/billing',
          title: 'Why it was red',
          text: 'The test expected the old rounding',
        },
        { op: 'note', at: 'why-red', text: 'Fixed in invoice.test.ts' },
        { op: 'link', from: 'rule', to: 'why-red', label: 'tested by' },
        { op: 'focus', at: 'server/billing/invoice.ts' },
        { op: 'remove', id: 'why-red' },
        { op: 'collapse', at: 'server/billing' },
      ]
      if (q.get('ask') !== '0')
        sayTo_(key, {
          at: new Date(Date.now() - Number(q.get('ago') ?? 0) * 1000).toISOString(),
          kind: 'you',
          text: 'tidy the billing area on the board',
        })
      sayTo_(key, {
        at: new Date().toISOString(),
        kind: 'text',
        text: 'Tidied the billing area: the rule is pinned and the red check is explained.',
        board: all.slice(0, n),
      })
      return json(res, { ok: true, n })
    }
    if (p === '/mock/status') {
      STATUS = new URL(req.url, 'http://x').searchParams.get('state') ?? 'good'
      for (const r of pages) r.write(`event: health\ndata: ${JSON.stringify(healthOf())}\n\n`)
      return json(res, { ok: true })
    }
    if (req.method === 'POST' && p.startsWith('/machines/joins/')) {
      joined = true
      return json(res, { ok: true })
    }
    // MOCK_HELD=1: no machine can work on acme/app now (the work pages are read only)
    if (process.env.MOCK_HELD && p === '/repos/held') return json(res, { 'acme/app': 'the studio is offline' })
    // MOCK_EVENTS_502=ms: the stream answers 502 for that long after the mock starts (a proxy mid-restart): the browser gives
    // up on such a stream for good, so the page shows Offline unless it opens a new one (liveWorker.ts)
    if (process.env.MOCK_EVENTS_502 && p === '/events' && Date.now() - STARTED < Number(process.env.MOCK_EVENTS_502)) {
      res.writeHead(Number(process.env.MOCK_EVENTS_STATUS ?? 502))
      return res.end()
    }
    // MOCK_EVENTS_DROP=ms: that long after the mock starts, every open stream is cut once (a proxy closing it, a network
    // blip). The browser reconnects by itself, saying the last id (as it does against the real server); MOCK_EVENTS_DROP_GAP=ms
    // keeps answering 502 for that long after the cut, so the shared worker has to open a new stream saying ?last=
    if (process.env.MOCK_EVENTS_DROP && !DROPPED.at) {
      setTimeout(
        () => {
          DROPPED.at = Date.now()
          for (const r of [...pages]) r.end()
        },
        Math.max(0, Number(process.env.MOCK_EVENTS_DROP) - (Date.now() - STARTED)),
      )
      DROPPED.at = -1 // armed
    }
    if (
      process.env.MOCK_EVENTS_DROP_GAP &&
      p === '/events' &&
      DROPPED.at > 0 &&
      Date.now() - DROPPED.at < Number(process.env.MOCK_EVENTS_DROP_GAP)
    ) {
      res.writeHead(502)
      return res.end()
    }
    if ((LIST || process.env.MOCK_EMPTY) && p === '/events') {
      // MOCK_EVENTS_MS=n: the lists arrive that late (what a page draws while it waits for them)
      if (process.env.MOCK_EVENTS_MS) await new Promise((r) => setTimeout(r, Number(process.env.MOCK_EVENTS_MS)))
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      pages.add(res)
      req.on('close', () => pages.delete(res))
      // ids as the server numbers them (boot:n): a reconnect that says the last one it got and finds nothing missed is sent
      // no lists (the page keeps what it has); another id gets 'resync' and the lists whole
      const ev = (name, v, id) => res.write(`${id ? `id: ${id}\n` : ''}event: ${name}\ndata: ${JSON.stringify(v)}\n\n`)
      res.write('retry: 1000\n\n') // as the server asks, so a drop is tried again in 1 s
      const last = new URL(req.url, 'http://x').searchParams.get('last') ?? req.headers['last-event-id']
      const resumed = last === `mock:${EVENT_SEQ.n}`
      if (process.env.MOCK_EVENTS_DROP)
        console.log(`events: last=${last ?? '-'} ${resumed ? 'resumed' : last ? 'resync' : 'fresh'}`)
      if (last && !resumed) ev('resync', 'mock restarted')
      res.from = req.headers.referer
      const board = (tickets) => ({
        actions: [],
        missing: [],
        tickets,
        at: new Date().toISOString(),
        polling: false,
        configured: true,
        hasKey: true,
      })
      const inbox = inboxMode(req) // the Inbox's own thirty (mock/inbox.mjs)
      await inboxLate(inbox)
      // the signals, by the server's own rules (server/signals.ts): after the lists, and again when the desk or a list changes
      res.signals = () =>
        ev(
          'signals',
          signalsOf({
            ...counted(req, res.lists),
            runs: runningNow(req).runs,
            routed: deskState.routed,
            setup: inbox ? inboxSetup(inbox) : [],
            away: inboxAway(inbox).meanwhile,
            now: Date.now(),
          }),
        )
      const own =
        inbox &&
        inboxLists(inbox, (l) => {
          ev('prs', l.prs)
          ev('exec', board(l.tickets))
          ev('stale', ['/conditions', '/away'])
          res.signals()
        })
      // ?mock=states: every state of a piece of work, once (mock/states.mjs); empty, quiet: mock/empty.mjs
      res.lists = own || listsOf(mockOf(req))
      if (!resumed || own) ev('prs', counted(req, res.lists).prs, `mock:${EVENT_SEQ.n}`)
      if (!resumed || own) ev('exec', board(res.lists.tickets))
      res.signals()
      // news (server/notices.ts): none, until /mock/notice pushes some
      ev('notices', [])
      const news = (n) => ev('notices', [{ key: 'pr:acme/app#107', at: new Date().toISOString(), why: 'failed', title: '#107: Revise failed', body: 'Pause a seat without losing its history', ...n }]) // prettier-ignore
      NEWS.add(news)
      req.on('close', () => NEWS.delete(news))
      if (/^(running|failed|nofail)$/.test(process.env.MOCK_CODEBASE ?? ''))
        ev('health', {
          spentToday: 0,
          settings: { dailyBudgetUsd: 20 },
          base: {
            'acme/app':
              process.env.MOCK_CODEBASE === 'running'
                ? {
                    state: 'running',
                    queuedAt: new Date().toISOString(),
                    startedAt: new Date().toISOString(),
                    step: 'Reading apps/web',
                    done: 41,
                  }
                : {
                    state: 'failed',
                    queuedAt: new Date().toISOString(),
                    endedAt: new Date().toISOString(),
                    error: 'The checkout is missing: clone acme/app first',
                  },
          },
        })
      // the sidebar meter's week: the same dollars the accounts' use panel counts (Claude: (n * 1.3) % 5 a day, Claude (work): 0.8)
      // MOCK_STATUS=good|degraded (/mock/status?state= changes it live): the Status panel's data (a budget near its cap, a machine down); /load below says the machines
      if (STATUS) ev('health', { ...PUBLISH(), ...healthOf() })
      else if (
        !/^(running|failed|nofail)$/.test(process.env.MOCK_CODEBASE ?? '') &&
        process.env.MOCK_SETTINGS !== 'empty'
      )
        ev('health', {
          ...PUBLISH(),
          now: accountNow(),
          accounts: seatsNow(),
          spentToday: 0.8,
          settings: { dailyBudgetUsd: null },
          spendDays: [6, 5, 4, 3, 2, 1, 0].map((n) => ({
            day: new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA'),
            usd: Math.round((((n * 1.3) % 5) + 0.8) * 100) / 100,
          })),
        })
      // MOCK_PATCH_MS=n: every n ms one PR changes (the second of the list: its size grows), sent as the server sends a
      // change (prs-patch); MOCK_TALK_MS=n: every n ms the first PR's run says a line (activity). For counting what the
      // page draws again for each (dev/overhaul/client-bench.mjs)
      const timers = []
      if (process.env.MOCK_PATCH_MS) {
        let k = 0
        timers.push(
          setInterval(() => {
            const p = listPrs[1]
            if (!p) return
            listPrs[1] = { ...p, additions: p.additions + 1 }
            k++
            ev('prs-patch', { set: [listPrs[1]], del: [], order: listPrs.map((x) => x.id) }, nextId())
          }, Number(process.env.MOCK_PATCH_MS)),
        )
      }
      // MOCK_INBOX_MS=n: every n ms the fifth PR starts or stops waiting on you and the first ticket's question is answered
      // or asked again: rows that arrive in and leave the inbox while it is read (its "2 new" pill)
      if (process.env.MOCK_INBOX_MS) {
        timers.push(
          setInterval(() => {
            const p = listPrs[4]
            if (!p) return
            listPrs[4] = {
              ...p,
              status: p.status === 'ready' ? 'reviewed' : 'ready',
              updatedAt: new Date().toISOString(),
            }
            ev('prs-patch', { set: [listPrs[4]], del: [], order: listPrs.map((x) => x.id) }, nextId())
            const t = listTickets[0]
            listTickets[0] = { ...t, bucket: t.bucket === 'needs-you' ? 'in-progress' : 'needs-you' }
            ev('exec-patch', { set: [listTickets[0]], del: [], order: listTickets.map((x) => x.id) }, nextId())
            res.signals()
          }, Number(process.env.MOCK_INBOX_MS)),
        )
      }
      if (process.env.MOCK_TALK_MS) {
        let k = 0
        timers.push(
          setInterval(() => {
            if (listPrs[0])
              ev('activity', {
                id: listPrs[0].id,
                a: { at: new Date().toISOString(), kind: 'tool', tool: 'Read', text: `server/billing/step-${k++}.ts` },
              })
          }, Number(process.env.MOCK_TALK_MS)),
        )
      }
      timers.push(setInterval(() => ev('ping', ''), 20000)) // as the server says it, so a quiet stream is not taken for gone
      req.on('close', () => {
        for (const t of timers) clearInterval(t)
      })
      return
    }
    // a page opened with ?mock=empty reads nothing anywhere; with ?mock=quiet its runs are the desk's
    if (req.method === 'GET' && mockOf(req) === 'empty') {
      if (p === '/codebase') return json(res, { error: 'acme/app is not mapped yet' }, 404)
      const none = nothing(p, healthMock.view)
      if (none) return json(res, none)
    }
    // MOCK_MS: every answer waits that long, as a real server's does: what a page draws before its reads land is seen
    // (and measured: layout shifts only show when the answers are not instant)
    if (process.env.MOCK_MS) await new Promise((r) => setTimeout(r, Number(process.env.MOCK_MS)))
    // the conductor (dev/preview/mock/conductor.mjs): a goal, its plan, approve / press / stop, one beat per POST /conductors/_tick
    if (p.startsWith('/conductors') && (await conductors(p, req, res))) return
    // the Intent and Understanding cards of every PR (MOCK_CARDS=bare: written, no explanation behind them yet)
    // (a page opened with ?mock=unread: the reads a pane or a settings page rests on fail, so what each says then is seen)
    if (
      req.method === 'GET' &&
      /[?&]mock=unread\b/.test(req.headers.referer ?? '') &&
      /\/(activity|domain|turns|org-skills|connections|bank|projects)$/.test(p)
    )
      return json(res, { error: 'The database is locked' }, 500)
    if (/^\/prs\/[^/]+\/findings$/.test(p)) {
      const found = foundOf(req, decodeURIComponent(p.split('/')[2]))
      return json(res, found ? { own: true, findings: found } : { own: false, findings: [] })
    }
    if (/^\/prs\/[^/]+\/findings\/[^/]+$/.test(p) && req.method === 'POST') {
      const b = await bodyOf(req),
        f = foundOf(req, decodeURIComponent(p.split('/')[2]))?.find((x) => x.id === p.split('/').pop())
      if (f) f.dropped = !!b.dropped
      for (const r of pages) r.signals?.()
      return json(res, { ok: true })
    }
    // (?mock=findings, findings20: #104's map is written; opened plainly it is not, so its findings stand alone)
    if (
      p === '/discussions' &&
      /[?&]mock=findings/.test(req.headers.referer ?? '') &&
      decodeURIComponent(req.url).endsWith('#104')
    )
      return json(res, Object.fromEntries(TOPICS.map((tp) => [tp, cardFrom('acme/app#104', tp, pauseCards[tp])])))
    if (p === '/discussions' && /[?&]mock=norun\b/.test(req.headers.referer ?? '')) return json(res, [])
    // a held task is published: it is that ticket from then on (AC-200 stands in for the one made)
    if (req.method === 'POST' && /^\/drafts\/[^/]+\/publish$/.test(p)) return json(res, { id: 'AC-200' })
    if (LIST && p === '/discussions')
      return json(res, cardsView(new URL(req.url, 'http://x').searchParams.get('target') ?? ''))
    if (LIST && p.startsWith('/discussions/') && req.method === 'POST') {
      const b = await bodyOf(req),
        target = String(b.target ?? ''),
        all = cardsOf(target),
        said = () => stale(`/discussions?target=${encodeURIComponent(target)}`)
      const d = all[b.topic]
      if (p === '/discussions/refresh') {
        // both, written (again): their first words come in, each read again as they do
        for (const tp of TOPICS)
          all[tp] = {
            ...(b.fresh ? { ...blankCard(target, tp), remarks: all[tp].remarks } : all[tp]),
            error: undefined,
            stage: 'open',
            writing: Date.now(),
            hold: false,
          }
        for (const ms of [1300, 2500, 3200, 4000, 5100]) setTimeout(said, ms)
      } else if (!d) return json(res, { error: 'No such card' }, 400)
      else if (p === '/discussions/remark') {
        d.remarks ??= {}
        const text = String(b.text ?? '').trim()
        if (!text) delete d.remarks[b.line]
        else if (d.remarks[b.line]?.text !== text)
          d.remarks[b.line] = { text, on: b.on || d.remarks[b.line]?.on || '', at: new Date().toISOString() }
      } else if (p === '/discussions/remark/say') {
        // your words on a line, answered there a moment later (with a steer when they ask for a change)
        const now = new Date().toISOString(),
          had = (d.remarks ??= {})[b.line]
        const r = (d.remarks[b.line] = {
          ...had,
          text: b.text,
          on: b.on ?? had?.on ?? '',
          at: now,
          sentAt: now,
          busy: true,
          said: [...(had?.said ?? []), { by: 'you', text: b.text, at: now }],
        })
        setTimeout(() => {
          delete r.busy
          r.said.push({
            by: 'agent',
            text: /\?\s*$/.test(b.text)
              ? 'Yes: the pause keeps the data, and billing skips the seat from the next cycle.'
              : 'Right, the card missed that. It should be checked in the invoice filter.',
            at: new Date().toISOString(),
          })
          if (!/\?\s*$/.test(b.text))
            r.steer = {
              text: 'Check that invoice.ts skips a paused seat in the current cycle too',
              at: new Date().toISOString(),
            }
          said()
        }, 1200)
      } else if (p === '/discussions/remarks/sent') {
        for (const r of Object.values(d.remarks ?? {})) r.sentAt ??= new Date().toISOString()
      } else if (p === '/discussions/remarks/take') {
        d.remarks ??= {}
        let n = 0
        for (const [on, text] of Object.entries(b.notes ?? {}))
          if (!Object.values(d.remarks).some((r) => r.on === on))
            d.remarks[`old:${n++}`] = { text, on, at: new Date().toISOString() }
      } else if (p === '/discussions/ask' && b.text) {
        // answered from the card, two seconds later
        d.messages = [...d.messages, { who: 'you', text: b.text, at: new Date().toISOString() }]
        Object.assign(d, { busy: true, phase: 'answering' })
        setTimeout(() => {
          d.messages = [
            ...d.messages,
            {
              who: 'agent',
              text: 'From the card: it is paused, not removed, so nothing of theirs is deleted. `server/seats.ts` writes pausedAt, and `server/billing/invoice.ts` skips the seat from the next cycle.',
              at: new Date().toISOString(),
            },
          ]
          Object.assign(d, { busy: false, phase: undefined })
          said()
        }, 2000)
      } else if (p === '/discussions/sent') d.sentAt = new Date().toISOString()
      return json(res, cardsView(target))
    }
    // MOCK_CARDS=bare: no explanation behind any card yet; an agent's card (#105) has none either, and has findings
    if (LIST && /^\/prs\/.+#105\/findings$/.test(decodeURIComponent(p))) return json(res, { findings: findingsMock })
    // #104: reviewed, with a long list of findings (and one with a very long body)
    if (LIST && /^\/prs\/.+#104\/findings$/.test(decodeURIComponent(p)))
      return json(res, {
        findings: Array.from({ length: 14 }, (_, i) => ({
          ...findingsMock[i % 2],
          id: `m${i}`,
          line: 10 + i * 7,
          body: i === 3 ? findingsMock[0].body.repeat(4) : findingsMock[i % 2].body,
        })),
      })
    // a start of Explain (the button on a PR with none): from then on its answer is the written one, so the Tour can be started
    // the explanation is for the push asked about (the `v` of the read ends in its sha), except #109's: that one is out of date
    const headOf = () => {
      const v = (new URL(req.url, 'http://x').searchParams.get('v') ?? '').split(':').pop()
      return decodeURIComponent(p).includes('#109/') || !v ? overlayMock.headSha : v
    }
    if (LIST && req.method === 'POST' && /^\/prs\/.+\/explain$/.test(decodeURIComponent(p))) {
      explained.add(decodeURIComponent(p))
      explainPosts.push(decodeURIComponent(p))
      explainAt.set(decodeURIComponent(p), Date.now())
      if (process.env.MOCK_EXPLAIN_MS)
        for (const f of [0.22, 0.47, 1.01])
          setTimeout(
            () => stale(`/prs/${encodeURIComponent(/^\/prs\/(.+)\/explain$/.exec(decodeURIComponent(p))[1])}`),
            f * Number(process.env.MOCK_EXPLAIN_MS),
          )
      return json(res, { ok: true })
    }
    // MOCK_EXPLAIN_MS=<ms>: an explanation that is written in stages after its start: nothing, then the business reading, then the files touched, then the tour (a slow run, as the real one is)
    if (
      LIST &&
      process.env.MOCK_EXPLAIN_MS &&
      /^\/prs\/.+\/explain$/.test(decodeURIComponent(p)) &&
      explainAt.has(decodeURIComponent(p))
    ) {
      const f = (Date.now() - explainAt.get(decodeURIComponent(p))) / Number(process.env.MOCK_EXPLAIN_MS)
      if (f < 0.99) {
        const v = variantOf(decodeURIComponent(p))
        return json(
          res,
          f < 0.2
            ? {}
            : {
                overlay: {
                  ...overlayMock,
                  ...v?.overlay,
                  ...(v
                    ? {
                        facts: {
                          ...overlayMock.facts,
                          changes: v.overlay.touched.map((t) => ({ path: t.path, status: t.change })),
                        },
                      }
                    : {}),
                  headSha: headOf(),
                  ...(f < 0.45 ? { touched: [], impact: [], flows: [] } : {}),
                  tour: undefined,
                  iteration: 0,
                },
                nodes: explainNodes,
                skeleton: v?.skeleton ?? explainSkeleton,
                stale: false,
              },
        )
      }
    }
    if (LIST && p === '/__explain-posts') return json(res, explainPosts)
    // MOCK_BUILD=1 (or a PR number, 112 or 113): #112 (that one) has no explanation until the slide starts one (with MOCK_EXPLAIN_MS: written in stages)
    if (
      LIST &&
      process.env.MOCK_BUILD &&
      decodeURIComponent(p).endsWith(`#${process.env.MOCK_BUILD === '1' ? 112 : process.env.MOCK_BUILD}/explain`) &&
      !explained.has(decodeURIComponent(p))
    )
      return json(res, {})
    if (LIST && /^\/prs\/.+\/explain$/.test(decodeURIComponent(p)) && variantOf(decodeURIComponent(p))) {
      const v = variantOf(decodeURIComponent(p))
      return json(res, {
        overlay: {
          ...overlayMock,
          headSha: headOf(),
          ...v.overlay,
          facts: { ...overlayMock.facts, changes: v.overlay.touched.map((t) => ({ path: t.path, status: t.change })) },
        },
        nodes: explainNodes,
        // MOCK_EXPLAINING=1: its explanation is being written again right now (the Board's head says so)
        ...(process.env.MOCK_EXPLAINING && { task: { state: 'running', step: 'Reading the diff: 5 of 8 files' } }),
        skeleton: v.skeleton,
        stale: false,
      })
    }
    if (LIST && /^\/prs\/.+\/explain$/.test(decodeURIComponent(p)))
      return json(
        res,
        process.env.MOCK_CARDS === 'bare' ||
          (/#10[1-5]\//.test(decodeURIComponent(p)) && !explained.has(decodeURIComponent(p)))
          ? {
              ...(process.env.MOCK_EXPLAINING && {
                task: { state: 'running', step: 'Reading the diff: 5 of 8 files' },
              }),
            }
          : {
              overlay: { ...overlayMock, headSha: headOf() },
              ...(process.env.MOCK_EXPLAINING && {
                task: { state: 'running', step: 'Reading the diff: 5 of 8 files' },
              }),
              // MOCK_MAP=stale: the map was written from things that have since moved (server: deps.ts restsOn)
              ...(process.env.MOCK_MAP === 'stale' && {
                stale: true,
                rests: [
                  {
                    id: 'pr-head:x',
                    kind: 'pr-head',
                    label: 'The pull request’s code',
                    value: '4402f541c',
                    state: 'changed',
                  },
                  { id: 'pr-text:x', kind: 'pr-text', label: 'Its title and description', state: 'same' },
                  {
                    id: 'skill:explain-change',
                    kind: 'skill',
                    label: 'Skill',
                    value: 'explain-change',
                    state: 'changed',
                  },
                ],
              }),
              nodes: explainNodes,
              skeleton: explainSkeleton,
              stale: process.env.MOCK_MAP === 'stale',
            },
      )
    // MOCK_MACHINE=<name>: the page is served by a named machine, read from another device (the Status popover's machine block)
    if (LIST && p === '/me')
      return json(res, {
        login: 'me',
        name: 'Me',
        avatar: '',
        ...(process.env.MOCK_MACHINE
          ? {
              machine: process.env.MOCK_MACHINE,
              viewer: {
                here: false,
                device: 'alex-laptop',
                os: 'macOS',
                ip: '100.101.102.103',
              },
              serving: { role: 'primary', version: 'aaaaaaa', control: true },
            }
          : {}),
      })
    // MOCK_WORKS=1: every other PR, and every other ticket, is part of a Work of three (the strip over the cards)
    if (LIST && process.env.MOCK_WORKS && p === '/works') {
      const m = new URL(req.url, 'http://x').searchParams.get('member') ?? '',
        n = Number(/(\d+)$/.exec(m)?.[1] ?? 0)
      const me = {
        key: m,
        kind: m.startsWith('pr:') ? 'pr' : 'ticket',
        label: m.startsWith('pr:') ? `#${n}` : m.slice(7),
        title: 'this one',
      }
      return json(res, {
        id: `w${n}`,
        target: n % 2 ? `work:w${n}` : m,
        members:
          n % 2
            ? [
                me,
                ...[
                  { key: 'ticket:AC-205', kind: 'ticket', label: 'AC-205', title: 'a ticket' },
                  { key: 'pr:acme/app#101', kind: 'pr', label: '#101', title: 'a PR' },
                ].filter((x) => x.key !== m),
              ]
            : [me],
        links: [],
        said: [],
      })
    }
    // (a page opened with ?mock=norun: a ticket nothing has run on yet, so its Activity is the empty start)
    if (/^\/exec\/tickets\/[^/]+\/activity$/.test(p) && /[?&]mock=norun\b/.test(req.headers.referer ?? ''))
      return json(res, [])
    if (LIST && /^\/(prs\/[^/]+|exec\/tickets\/[^/]+)\/activity$/.test(p)) return feedJson(res, p)
    // the next design's work page: a PR whose agent asks (#102: two ways, one with a decision), and one whose review is at work (#110)
    // #107: the agent asks, two ways forward (one recommended that publishes and watches, one with a decision); its Go runs
    if (LIST && LONG_ON && decodeURIComponent(p) === `/prs/${LONG_PR}/go` && req.method === 'POST') {
      longGo = {
        id: 'g1',
        dir: 'Fix the threads, then publish',
        at: new Date().toISOString(),
        results: [],
        steps: [
          { i: 0, act: 'agent', text: 'Fix the four open threads', state: 'done' },
          { i: 1, act: 'publish', text: 'Publish the fixes and replies', state: 'running' },
          { i: 2, act: 'watch', text: 'Watch CI until green', state: 'held' },
        ],
      }
      return json(res, { go: longGo })
    }
    if (LIST && LONG_ON && decodeURIComponent(p) === `/prs/${LONG_PR}/next`)
      return json(res, {
        board: BOARD_V,
        turn: 't7',
        now: {
          who: 'you',
          state: 'asks',
          line: 'The agent asks you',
          detail: 'round per line or after summing?',
          tone: 'wait',
        },
        ...(longGo && { go: longGo }),
        steps: {
          source: 'agent',
          directions: [
            {
              title: 'Fix the threads, then publish',
              by: 'agent',
              recommended: true,
              why: 'Four threads ask for small changes; CI is red on the same lines',
              steps: [
                { id: 'a', act: 'agent', text: 'Fix the four open threads', need: 'must' },
                { id: 'b', act: 'publish', text: 'Publish the fixes and replies', need: 'must' },
                { id: 'c', act: 'watch', text: 'Watch CI until green', need: 'should' },
              ],
            },
            {
              title: 'Settle rounding first',
              by: 'concierge',
              steps: [
                {
                  id: 'd',
                  act: 'decide',
                  text: 'Round per line, or after summing?',
                  need: 'must',
                  blocking: true,
                  options: [{ label: 'After summing', recommended: true }, { label: 'Per line' }],
                },
                { id: 'e', act: 'agent', text: 'Apply it in invoice.ts and its test', need: 'must' },
              ],
            },
          ],
        },
      })
    // a pull request with many ways forward and many steps in each (the Next panel must stay one calm row of cards)
    if (LIST && decodeURIComponent(p) === '/prs/acme/app#108/next') {
      const step = (id, act, text, more) => ({ id, act, text, need: 'must', ...more })
      return json(res, {
        turn: 't3',
        now: { who: 'you', state: 'ready', line: 'Ready to publish', tone: 'ok' },
        steps: {
          source: 'agent',
          directions: [
            {
              title: 'Each PR’s next move, bottom first',
              by: 'concierge',
              recommended: true,
              steps: [
                step('a', 'agent', 'Fix the two open threads on #108'),
                step('b', 'agent', 'Answer the question on #109'),
                step('c', 'agent', 'Rebase #110 on its base'),
                step('d', 'job', 'Run the billing suite', { run: 'pnpm test billing' }),
                step('e', 'job', 'Run the e2e suite', { run: 'pnpm e2e' }),
                step('f', 'watch', 'Watch CI on #108'),
                step('g', 'watch', 'Watch CI on #109'),
                step('h', 'publish', 'Publish the fixes and replies'),
                step('i', 'handover', 'Hand the follow-up to a new ticket'),
              ],
            },
            {
              title: 'Fix the threads, then publish',
              by: 'agent',
              steps: [step('j', 'agent', 'Fix the threads'), step('k', 'publish', 'Publish')],
            },
            {
              title: 'Settle rounding first',
              by: 'agent',
              steps: [
                step('l', 'decide', 'Round per line, or after summing?', {
                  blocking: true,
                  options: [{ label: 'After summing' }, { label: 'Per line' }],
                }),
                step('m', 'agent', 'Apply it'),
              ],
            },
            {
              title: 'Split the rounding change into its own pull request',
              by: 'agent',
              steps: [
                step('n', 'agent', 'Split it'),
                step('o', 'agent', 'Re-run the tests'),
                step('p', 'publish', 'Publish both'),
              ],
            },
            { title: 'Only rebase the stack', by: 'concierge', steps: [step('q', 'action', 'Rebase')] },
            { title: 'Ask the reviewers again', by: 'concierge', steps: [step('r', 'action', 'Re-request review')] },
            {
              title: 'Run the full evaluation before anything else',
              by: 'agent',
              steps: [
                step('s', 'job', 'Run the evaluation', { run: 'pnpm eval' }),
                step('t', 'agent', 'Read the results'),
              ],
            },
          ],
        },
      })
    }
    if (LIST && decodeURIComponent(p) === '/prs/acme/app#102/next')
      return json(res, {
        turn: 't1',
        now: { who: 'you', state: 'asks', line: 'The agent asks you', detail: 'keep the seats flag?', tone: 'wait' },
        steps: {
          source: 'agent',
          directions: [
            {
              title: 'Keep the flag',
              by: 'agent',
              recommended: true,
              steps: [
                {
                  id: 'a',
                  act: 'decide',
                  text: process.env.MOCK_LONGASK
                    ? 'Keep the seats flag for one more release, or remove it with this PR? Keeping it means billing still reads the flag on every proration line until the next release, and the paused-seat tests have to cover both paths; removing it ships the new path alone, and a rollback then needs a revert of this whole PR rather than a flag flip. The two reviewers disagree, and the invoice export reads the flag too, so say which you want and why.'
                    : 'Keep the seats flag for one more release, or remove it with this PR?',
                  need: 'must',
                  blocking: true,
                  options: [{ label: 'Keep it one more release', recommended: true }, { label: 'Remove it now' }],
                },
                { id: 'b', act: 'agent', text: 'Update the billing tests for a paused seat', need: 'should' },
              ],
            },
            {
              title: 'Ship without the flag',
              by: 'agent',
              steps: [{ id: 'c', act: 'agent', text: 'Remove the flag and the checks that read it', need: 'must' }],
            },
          ],
        },
      })
    // #103: its fixes wait for Publish and it conflicts, so what Concierge offers is the rebase, not Publish
    if (LIST && decodeURIComponent(p) === '/prs/acme/app#103/next')
      return json(res, {
        turn: 't1',
        now: { who: 'you', state: 'ready', line: 'Ready to publish', tone: 'wait' },
        steps: {
          source: 'concierge',
          directions: [
            {
              title: 'Rebase #103 on main',
              by: 'concierge',
              recommended: true,
              why: '#103 conflicts with main',
              steps: [{ id: 'a', act: 'action', action: 'smart-rebase', text: 'Rebase #103 on main', need: 'must' }],
            },
          ],
        },
      })
    if (LIST && decodeURIComponent(p) === '/prs/acme/app#110/next')
      return json(res, {
        now: {
          who: 'agent',
          state: 'working',
          line: 'The agent is working',
          detail: 'Reading the diff',
          since: new Date(now - 240e3).toISOString(),
          stop: true,
          tone: 'run',
        },
      })
    if (p === '/exec/run-AC-207/next')
      return json(res, {
        now: {
          who: 'nobody',
          state: 'failed',
          line: "The agent's run failed: pnpm test failed: 2 tests in server/billing.test.ts",
          tone: 'fail',
        },
      })
    // MOCK_START=<seconds per stage>: AC-202's start is slow and scripted, as server/now.ts says it: queued behind two runs,
    // then Preparing the workspace, Starting the agent, reading the task, and at last working (its first word is in)
    if (p === '/exec/run-AC-202/next' && process.env.MOCK_START) {
      startedAtMock ??= Date.now()
      const k = Math.floor((Date.now() - startedAtMock) / (Number(process.env.MOCK_START) * 1000))
      const STEPS = [
        ['queued', 'Queued: an agent starts when one is free', 'All 3 slots busy · 2 runs ahead'],
        ['working', 'Preparing the workspace'],
        ['working', 'Starting the agent'],
        ['working', 'The agent is reading the task'],
      ]
      const [state, line, detail] = STEPS[k] ?? ['working', 'The agent is working', 'Implementing']
      return json(res, {
        now: {
          who: 'agent',
          state,
          line,
          ...(detail && { detail }),
          since: new Date(startedAtMock).toISOString(),
          stop: true,
          tone: 'run',
        },
      })
    }
    if (p === '/exec/run-AC-202/next')
      return json(res, {
        now: {
          who: 'agent',
          state: 'working',
          line: 'The agent is working',
          detail: 'Implementing',
          since: new Date(now - 840e3).toISOString(),
          stop: true,
          tone: 'run',
        },
      })
    // The assistant (server/routes/assistant.ts), faked: no model, no account. The words decide the case: "offline" is the
    // unavailable answer (no account signed in), "slow" streams for seconds (to Stop it), "red" points at a PR with a Fix CI
    // offer, "settings" names a Settings page, "long" an answer longer than three lines; any other is the short one with chips.
    // ?stream=1 sends { partial } lines, then { done }.
    // what was asked on a repository's Codebase map before (server/assistant.ts Kept): two, one walked and one only said
    // a picture an agent made, served as the real one is: it says it is ready, and how tall it is
    if (p === '/visuals/mock-visual') {
      res.writeHead(200, { 'content-type': 'text/html' })
      return res.end(PICTURE)
    }
    // the runs that ended (mock/runs.mjs), and one of them whole
    if (p === '/agents/history') return json(res, history())
    const goOn = /^\/runs\/([^/]+)\/continue$/.exec(p)
    if (goOn && req.method === 'POST')
      return setTimeout(() => json(res, { how: recordOf(decodeURIComponent(goOn[1]))?.on?.how ?? 'continue' }), 600)
    if (p === '/running/ask' && req.method === 'POST') return setTimeout(() => json(res, { ok: true }), 600)
    const past = /^\/runs\/([^/]+)$/.exec(p)
    if (past) {
      const r = recordOf(decodeURIComponent(past[1]))
      return r ? json(res, r) : json(res, { error: 'That run is no longer kept' }, 404)
    }
    if (p === '/assistant/kept')
      return json(res, [
        {
          id: 'k1',
          at: Date.now() - 40 * 60_000,
          repo: 'acme/app',
          q: 'Where is `createSeat` defined, and who calls it?',
          answer: '`createSeat` is defined in apps/api/seats.ts:12. 4 call sites in 3 files reach it.',
          tour: [{ at: 'apps/api', say: '`createSeat` is defined here: seats.ts, line 12.' }],
          looked: 'the code graph',
          usd: 0,
        },
        {
          id: 'k2',
          at: Date.now() - 26 * 3600_000,
          repo: 'acme/app',
          q: 'where do all the skills live and in which language are they?',
          answer: 'Skills live in apps/api/skills as Markdown with TypeScript wrappers.',
          looked: 'the repository',
          usd: 0.021,
          model: 'haiku',
        },
      ])
    if (p === '/assistant/ask' && req.method === 'POST') {
      const b = await bodyOf(req),
        t = String(b.text ?? '').toLowerCase()
      const usd = 0.0042
      const cost = { usd, provider: 'claude', model: 'haiku', tokens: { input: 600, output: 212 } }
      const mk = (answer, intents = [], more = {}) => ({
        ok: true,
        answer,
        intents,
        cost,
        dropped: 0,
        truncated: false,
        ...more,
      })
      // the cursor (src/next/cursor): "why/what holds" on a page walks its scores, a finding and a closed group; "compare" opens
      // what is behind a door first and is asked again (`more`)
      const places = b.page?.places ?? [],
        by = (re) => places.find((x) => re.test(`${x.at} ${x.what}`))
      const walk = (...xs) =>
        xs.filter(([p]) => p).map(([p, say, open]) => ({ at: p.at, say, ...(open && p.open && { open: true }) }))
      if (process.env.MOCK_PLACES) console.log(JSON.stringify(places, null, 1))
      const door =
        (/behind/.test(t) && places.find((x) => x.open && /menu: Skills/.test(x.what))) ||
        (/inside/.test(t) &&
          b.page?.view === 'inbox' &&
          !b.page.target &&
          places.find((x) => x.open && /app#104|app#100/.test(x.what)))
      const steps =
        b.page?.view === 'codebase'
          ? [
              { at: 'apps/web', say: 'It starts here: `main.tsx` mounts the app.', open: true },
              { at: 'apps/api', say: 'The server answers it.' },
            ]
          : door
            ? walk([
                door,
                /inside/.test(t) ? 'It is this one: opening it.' : 'Your skills are here: opening them.',
                true,
              ])
            : /board/.test(t) && by(/row: Problem/)
              ? // a guide over the Board's own boxes, far apart on purpose (dev/preview/guide.mjs records its motion)
                walk(
                  [by(/row: Problem/), 'Start here: admins removed members to stop paying.'],
                  [by(/row: Pause on the member/), 'Then this: the pause is one click on the member.'],
                  [by(/row: Outcome/), 'It ends here: a seat paused, nothing lost.'],
                  [by(/row: Invoice skips/), 'Back in the middle: the invoice skips a paused seat.'],
                  [by(/row: To watch/), 'Last, what to watch after it ships.'],
                )
              : /guide me|walk me/.test(t)
                ? // a guide of three steps over the open page: its first words, and the two places after them
                  walk(
                    ...places
                      .slice(
                        Math.max(
                          0,
                          places.findIndex((x) => /^(?:section|property|text)/.test(x.what)),
                        ),
                      )
                      .slice(0, 3)
                      .map((x, i) => [
                        x,
                        [
                          'Start here: this is what waits on you.',
                          'Then this: it is what the agent changed last.',
                          'Last, the checks: all of them must pass before it can merge.',
                        ][i],
                      ]),
                  )
                : /holds|weak|why is/.test(t)
                  ? walk(
                      [
                        by(/^radar/),
                        'The shape is pulled in on two sides: `Lean` and `Room` are far below the rest, and the weakest score pulls the overall down.',
                      ],
                      [
                        by(/^score:lean/),
                        'This is the main brake: about 5,200 tokens are loaded on every run, most of them recipes a capable model follows anyway.',
                      ],
                      [by(/row: Lean/), 'These edits raise it: they cut the recipes and the repeated warnings.', true],
                      [by(/section: Findings/), 'What the checks found is listed here, worst first.'],
                    )
                  : places.length && !/red|setting|long|slow|take me|offline/.test(t)
                    ? walk([
                        places.find((x) => /^row/.test(x.what)),
                        'Start with this one: it waits on you and blocks what is under it.',
                      ])
                    : []
      const out0 = /offline|sign/.test(t)
        ? {
            ok: false,
            unavailable: true,
            why: 'signin',
            message: 'No account is signed in for the assistant. Commands still work.',
          }
        : /take me|most important|go to/.test(t)
          ? // asked to be taken: one go, one short line (the dock moves there at once); "important" alone is answered with no model
            mk('PR 104 is red and blocks its stack.', [], {
              go: { kind: 'open-pr', id: 'acme/app#104' },
              goWhy: 'Red, and it blocks the rest',
              looked: 'pull requests and tickets',
              ...(/important/.test(t) && { cost: { usd: 0, provider: 'concierge', local: true } }),
            })
          : /offline|sign/.test(t)
            ? {
                ok: false,
                unavailable: true,
                why: 'signin',
                message: 'No account is signed in for the assistant. Commands still work.',
              }
            : /slow/.test(t)
              ? mk(
                  'Looking through everything that is running right now, one agent at a time, to see which of them is waiting on you and which only looks quiet. Nothing is stuck, but two are close to their limits and one has been idle since the morning.',
                )
              : /red|ci\b/.test(t)
                ? mk(
                    'PR 104 is red: the checkout test failed twice on the same assertion, so a re-run will not help. A fix round can read the failing check and commit a fix for you to publish.',
                    [
                      { kind: 'open-pr', id: 'acme/app#104' },
                      { kind: 'offer', action: 'fix-ci', id: 'acme/app#104' },
                      { kind: 'offer', action: 'rerun-ci', id: 'acme/app#104' },
                    ],
                  )
                : /setting|budget|limit/.test(t)
                  ? mk(
                      'The daily budget lives in Limits. You have spent $6.10 of $20 today.',
                      [{ kind: 'open-settings', page: 'limits' }],
                      { capped: 'day' },
                    )
                  : /long/.test(t)
                    ? mk(
                        'Three pull requests wait on you, and two tickets. PR 104 has a failing check; PR 105 has two review comments the agent could not settle; PR 106 is ready to publish but held by the switch. AC-200 asks which plan the proration should follow, AC-201 is done and only needs your look. Start with 104: it blocks the rest of its stack. Then answer AC-200 so its agent can carry on while you review. The rest can wait until tomorrow without costing anything, as nothing else is waiting on a decision.',
                        [
                          { kind: 'open-pr', id: 'acme/app#104' },
                          { kind: 'open-ticket', id: 'AC-200' },
                          { kind: 'open-pane', pane: 'board' },
                        ],
                      )
                    : mk('Two things wait on you: PR 104 (a failing check) and AC-200 (a question about the plan).', [
                        { kind: 'open-pr', id: 'acme/app#104' },
                        { kind: 'open-ticket', id: 'AC-200' },
                      ])
      const out = steps.length && out0.ok && !out0.go ? { ...out0, tour: steps, ...(door && { more: true }) } : out0
      if (!/stream=1/.test(req.url ?? '')) return json(res, out)
      res.writeHead(200, { 'content-type': 'application/x-ndjson' })
      const words = out.ok ? out.answer.split(' ') : []
      const gap = /slow/.test(t) ? 350 : 40
      if (/slow/.test(t)) await new Promise((r) => setTimeout(r, 1500)) // (thinking, before the first word)
      let sofar = ''
      for (const w of words) {
        if (res.destroyed || res.writableEnded) return
        sofar += (sofar ? ' ' : '') + w
        res.write(JSON.stringify({ partial: sofar }) + '\n')
        await new Promise((r) => setTimeout(r, gap))
      }
      return res.end(JSON.stringify({ done: out }) + '\n')
    }
    if (p === '/events') {
      res.writeHead(204)
      return res.end()
    }
    if (p === '/typed') return json(res, { ok: true })
    // Basic or Advanced and the settings kept from Advanced (server/level.ts); one back to automatic
    if (p === '/level') return json(res, { level: setupMock.config.level, customs: setupMock.config.customs })
    if (p === '/level/reset' && req.method === 'POST') {
      const id = (await bodyOf(req))?.id
      setupMock.config.customs = setupMock.config.customs.filter((c) => c.id !== id)
      return json(res, { level: setupMock.config.level, customs: setupMock.config.customs })
    }
    // the chat box's model picker (server/routes/models.ts): the accounts' models and what Auto picks now; in Basic nothing is listed.
    // A message's `model` field (server/modelChoice.ts) is checked against the same list: 422 for a signed-out account or an unknown model
    const MODELS = [
      {
        id: 'claude',
        label: 'Personal',
        kind: 'claude',
        tool: 'Claude Code',
        usable: true,
        takesModel: true,
        default: 'sonnet',
        models: [
          ['claude-fable-5-2', 'Fable'],
          ['opus', 'Opus', 'deepest'],
          ['sonnet', 'Sonnet', 'balanced'],
          ['haiku', 'Haiku', 'fastest'],
        ],
      },
      {
        id: 'claude-work',
        label: 'Work',
        kind: 'claude',
        tool: 'Claude Code',
        usable: true,
        takesModel: true,
        default: 'sonnet',
        models: [
          ['opus', 'Opus', 'deepest'],
          ['sonnet', 'Sonnet', 'balanced'],
        ],
      },
      {
        id: 'openai',
        label: 'OpenAI',
        kind: 'openai',
        tool: 'Codex',
        usable: true,
        takesModel: true,
        default: 'gpt-5',
        models: [
          ['gpt-5', 'GPT-5'],
          ['gpt-5-codex', 'GPT-5 Codex'],
        ],
      },
      {
        id: 'gemini',
        label: 'Gemini',
        kind: 'gemini',
        tool: 'Gemini',
        usable: false,
        why: 'not signed in with Google',
        takesModel: true,
        models: [['gemini-2.5-pro', 'gemini-2.5-pro']],
      },
      {
        id: 'copilot',
        label: 'Copilot',
        kind: 'copilot',
        tool: 'Copilot',
        usable: true,
        takesModel: false,
        default: 'auto',
        models: [],
      },
    ].map((a) => ({
      ...a,
      ...(({ usable, why, until, windows }) => ({ usable, why, until, windows }))(
        seatsNow().find((s) => s.id === a.id),
      ),
      models: a.models.map(([id, label, tier]) => ({ id, label, ...(tier && { tier }), name: `${a.tool} · ${label}` })),
    }))
    if (p === '/pick') {
      const view = (on) => ({
        ...(picks.get(on) && { model: picks.get(on) }),
        covers: on.startsWith('pr:')
          ? [`#${on.split('#')[1]}`, 'AI-214']
          : on.startsWith('ticket:')
            ? [on.slice(7)]
            : ['this plan'],
      })
      if (req.method !== 'POST') return json(res, view(new URL(req.url, 'http://x').searchParams.get('on') ?? ''))
      const b = await bodyOf(req)
      if (b.model) picks.set(b.on, b.model)
      else picks.delete(b.on)
      return json(res, view(b.on))
    }
    if (p === '/models') {
      const advanced = setupMock.config.level === 'advanced'
      return json(res, {
        advanced,
        auto: { account: 'claude', kind: 'claude', model: 'sonnet', label: 'Claude Code · Sonnet' },
        accounts: advanced ? MODELS : [],
      })
    }
    // your turns on a review thread (server/threads.ts): held on the PR's view, sent together; the mock's agent then
    // concludes each thread it was sent, two seconds later
    const turnAt = /^\/prs\/([^/]+)\/threads\/(?:(\d+)\/turns(?:\/([^/]+)\/drop)?|(send))$/.exec(p)
    if (turnAt && req.method === 'POST') {
      const i = listPrs.findIndex((x) => x.id === decodeURIComponent(turnAt[1]))
      if (i < 0) return json(res, { error: 'Unknown PR' }, 404)
      const b = await bodyOf(req)
      const turns = structuredClone(listPrs[i].turns ?? {})
      const tell = () => {
        listPrs[i] = { ...listPrs[i], turns: { ...turns } }
        for (const r of pages)
          r.write(
            `id: ${nextId()}\nevent: prs-patch\ndata: ${JSON.stringify({ set: [listPrs[i]], del: [], order: listPrs.map((x) => x.id) })}\n\n`,
          )
      }
      if (turnAt[4]) {
        const sent = Object.entries(turns).filter(([, t]) => t.turns.some((x) => x.held))
        if (!sent.length) return json(res, { error: 'No turn is waiting' }, 400)
        for (const [, t] of sent) for (const x of t.turns) delete x.held
        tell()
        setTimeout(() => {
          for (const [k] of sent)
            turns[k].concluded = {
              state: 'fixed',
              summary: 'Done as your turn says; the fix waits for Publish',
              at: new Date().toISOString(),
            }
          tell()
        }, 2000)
        return json(res, { ok: true, sent: sent.length, how: 'started' })
      }
      const t = (turns[turnAt[2]] ??= { turns: [] })
      if (turnAt[3]) t.turns = t.turns.filter((x) => x.id !== turnAt[3] || !x.held)
      else {
        const text = String(b?.text ?? '').trim()
        if (!text) return json(res, { error: 'Write your turn' }, 400)
        t.turns.push({ id: Math.random().toString(36).slice(2, 10), text, at: new Date().toISOString(), held: true })
        if (t.concluded) t.concluded.stale = true
      }
      tell()
      return json(res, { ok: true })
    }
    // notes on the Board's boxes (server/notes.ts): held on the PR's view, sent together; the mock's agent answers each
    // two seconds later, and writes two of its own when asked
    const noteAt = /^\/prs\/([^/]+)\/notes(?:\/(send|answer|ask)|\/([^/]+)\/drop)?$/.exec(p)
    if (noteAt && req.method === 'POST') {
      const i = listPrs.findIndex((x) => x.id === decodeURIComponent(noteAt[1]))
      if (i < 0) return json(res, { error: 'Unknown PR' }, 404)
      const b = await bodyOf(req)
      let notes = structuredClone(listPrs[i].notes ?? [])
      const id = () => Math.random().toString(36).slice(2, 10),
        now = () => new Date().toISOString()
      const tell = () => {
        listPrs[i] = { ...listPrs[i], notes: [...notes] }
        for (const r of pages)
          r.write(
            `id: ${nextId()}\nevent: prs-patch\ndata: ${JSON.stringify({ set: [listPrs[i]], del: [], order: listPrs.map((x) => x.id) })}\n\n`,
          )
      }
      if (noteAt[2] === 'send' || noteAt[2] === 'answer') {
        const answer = noteAt[2] === 'answer'
        // (an answer to a question of the Domain page: one note, written and sent at once)
        if (answer) notes.push({ id: id(), box: b.box, title: b.title, text: b.text, by: 'you', at: now(), held: true })
        const sent = answer ? notes.slice(-1) : notes.filter((n) => n.held)
        if (!sent.length) return json(res, { error: 'No note is waiting' }, 400)
        for (const n of sent) delete n.held
        tell()
        setTimeout(() => {
          for (const n of sent)
            n.answer = { state: 'done', text: 'Done as the note says; the fix waits for Publish.', at: now() }
          tell()
        }, 2000)
        return json(res, { ok: true, sent: sent.length, how: 'started' })
      }
      if (noteAt[2] === 'ask') {
        // (a page opened with ?mock=notefail: the agent can't be asked, with a reason as long as the server's own)
        if (/[?&]mock=notefail\b/.test(req.headers.referer ?? ''))
          return json(
            res,
            {
              error:
                'The agent of this pull request is on another machine that does not answer (studio). Start it here, or try again when that machine is back.',
            },
            409,
          )
        setTimeout(() => {
          notes.push(
            {
              id: id(),
              box: b.box,
              by: 'agent',
              text: 'Assumes the seat still exists: a seat deleted mid-cycle throws here.',
              at: now(),
            },
            {
              id: id(),
              box: b.box,
              by: 'agent',
              text: 'Not covered by a test yet: two pauses inside one cycle.',
              at: now(),
            },
          )
          tell()
        }, 2000)
        return json(res, { ok: true, how: 'started' })
      }
      if (noteAt[3]) notes = notes.filter((n) => n.id !== noteAt[3])
      else {
        const text = String(b?.text ?? '').trim()
        if (!text || !b?.box) return json(res, { error: 'Write your note' }, 400)
        notes.push({ id: id(), box: b.box, ...(b.title && { title: b.title }), by: 'you', text, at: now(), held: true })
      }
      tell()
      return json(res, { ok: true })
    }
    if (/^\/(prs\/[^/]+|exec\/[^/]+)\/reply$/.test(p) && req.method === 'POST') {
      const b = await bodyOf(req)
      const c = b?.model
      if (c && setupMock.config.level === 'advanced') {
        const a = MODELS.find((x) => x.id === c.account)
        if (!a) return json(res, { error: `There is no account called "${c.account}".`, code: 'unknown-account' }, 422)
        if (!a.usable)
          return json(
            res,
            { error: `${a.label} can't take a run now: ${a.why}. Pick another, or Auto.`, code: 'signed-out' },
            422,
          )
        if (c.model && !a.models.some((m) => m.id === c.model))
          return json(res, { error: `${a.label} has no model "${c.model}".`, code: 'unknown-model' }, 422)
        return json(res, {
          ok: true,
          sent: 'started',
          model: { used: true, account: c.account, ...(c.model && { model: c.model }) },
        })
      }
      return json(res, { ok: true, sent: 'started' })
    }
    // the encrypted keys backups: listed, and a restore says what it took (nothing is written here)
    if (p === '/secrets/backups') return json(res, { files: mockBackups, last: mockBackups[0]?.at, folder: '/backups' })
    if (p.startsWith('/secrets/backups/')) return json(res, { error: 'No such backup' }, 404)
    // settings saved: kept in memory (the company profile and the rest of config)
    if (p === '/config' && req.method === 'POST') {
      let b = ''
      req.on('data', (c) => {
        b += c
      })
      req.on('end', () => {
        const v = JSON.parse(b || '{}')
        Object.assign(setupMock.config, v)
        if (v.secretsRecipient)
          mockBackups.unshift({ name: 'secrets-20260101-000000.json.age', at: Date.now(), size: 400 }) // the first backup, at once
        json(res, setupMock)
      })
      return
    }
    // a plan's scenario: kept in memory, so moves can be tried in the preview
    const sc = /^\/plans\/(p\d)\/scenario(\/add)?$/.exec(p)
    if (sc && req.method === 'POST') {
      let b = ''
      req.on('data', (c) => {
        b += c
      })
      req.on('end', () => {
        const pl = sc[1] === 'p1' ? plan : big
        const ops = [...(sc[2] ? (pl.scenario?.ops ?? []) : []), ...(JSON.parse(b || '{}').ops ?? [])]
        pl.scenario = ops.length ? { ops, at: new Date().toISOString() } : undefined
        json(res, pl)
      })
      return
    }
    // the gallery's agent asking (src/dev/Gallery.tsx): one decision with long options, and a step
    if (p === '/gallery/next')
      return json(res, {
        steps: {
          source: 'agent',
          steps: [
            {
              kind: 'decide',
              text: 'What to do with AC-1492 now that the export is confirmed saved',
              blocking: true,
              options: [
                {
                  label:
                    'Keep it open until the reporter has been told where the export is, then cancel it as not a desktop bug',
                  recommended: true,
                },
                { label: 'Cancel now as not a desktop bug' },
                { label: 'Hand it to the backend team as a separate upload bug' },
              ],
            },
            { kind: 'go', text: 'Post the investigation summary on the Linear ticket', checked: true },
          ],
        },
      })
    // MOCK_BG=1: what the gallery's running chat (/?gallery=chat&live) left in the background: a shell with output, a
    // subagent, and a long-named process under the agent
    if (p === '/gallery/run/background' && process.env.MOCK_BG)
      return json(res, {
        tasks: [
          {
            id: 'b1',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [101],
            cpu: 88,
            mb: 412,
            at: new Date(now - 38 * 60e3).toISOString(),
            cmd: 'npm run test:exports -- --bucket staging-exports-eu-west-1 --retries 3 --reporter verbose > /tmp/exports-suite-with-a-very-long-name.log 2>&1',
            tail: Array.from(
              { length: 12 },
              (_, i) =>
                `  ✓ export ${i + 1} of 240 (retry ${i % 3}) uploaded to s3://staging-exports-eu-west-1/reporters/long/path/segment-${i}.zip in ${(i * 1.7).toFixed(1)}s`,
            ).join('\n'),
          },
          {
            id: 'b2',
            kind: 'agent',
            alive: true,
            outlived: false,
            pids: [],
            cpu: 0,
            mb: 0,
            at: new Date(now - 37 * 60e3).toISOString(),
            cmd: 'Read the upload service logs for the last 30 days and list every export that was retried until it timed out',
          },
        ],
        procs: [
          {
            pid: 202,
            cmd: 'node /code/app/node_modules/.bin/vitest run --project exports --reporter=verbose --pool=forks --poolOptions.forks.singleFork',
            cpu: 41,
            mb: 230,
          },
        ],
      })
    // MOCK_FIXTURES: a folder of real answers (providers.json, setup.json, plans_teams.json…) to preview a page with them
    if (process.env.MOCK_FIXTURES) {
      const fx = `${process.env.MOCK_FIXTURES}/${p.slice(1).replace(/\//g, '_') || 'index'}.json`
      if (existsSync(fx)) return json(res, JSON.parse(readFileSync(fx, 'utf8')))
    }
    // MOCK_REAL: a real baseline's folder (…/visuals/repo-<owner>-<name>/<sha>): its map, its built Storybooks and kept screens
    if (process.env.MOCK_REAL) {
      const R = process.env.MOCK_REAL,
        sha = R.replace(/\/$/, '').split('/').pop(),
        sb = /^\/visuals\/sb\/[^/]+\/[0-9a-f]+\/(.+)$/.exec(p)
      if (p === '/visuals/repos/acme/web') {
        const m = JSON.parse(readFileSync(`${R}/manifest.json`, 'utf8'))
        return json(res, { repo: 'acme/web', mode: 'auto', sets: [{ ...m, sha }], task: { state: 'done' } })
      }
      // the Tokens draft, in memory: a message "drafts" the first colour, warmer
      if (p === '/visuals/tokens/acme/web/draft') {
        globalThis.draft ??= { changes: [], turns: [] }
        const d = globalThis.draft
        if (req.method !== 'POST') return json(res, d)
        let b = ''
        req.on('data', (c) => {
          b += c
        })
        req.on('end', async () => {
          const j = JSON.parse(b || '{}')
          if (j.set) {
            d.changes = d.changes.filter(
              (x) => !(x.book === j.set.book && x.name === j.set.name && x.theme === j.set.theme),
            )
            if (j.set.value !== j.set.was) d.changes.push(j.set)
          }
          if (j.discard) d.changes = []
          if (j.confirm) {
            d.sent = { at: new Date().toISOString(), changes: d.changes }
            d.changes = []
            d.turns.push({ who: 'agent', text: 'Making the PR with the changes.', at: d.sent.at })
          }
          if (j.say) {
            d.turns.push({ who: 'you', text: j.say, at: new Date().toISOString() })
            const { booksIn } = await import('../../server/tokens.ts'),
              books = await booksIn(`${R}/storybook`)
            const b0 = books[0],
              t =
                b0.tokens.find((x) => x.kind === 'color' && /accent|primary/.test(x.name)) ??
                b0.tokens.find((x) => x.kind === 'color')
            await new Promise((r) => setTimeout(r, 900))
            for (const th of Object.keys(t.values))
              d.changes.push({
                book: b0.book,
                name: t.name,
                theme: th,
                value: t.rgb ? '214 92 48' : '#d65c30',
                was: t.values[th],
              })
            d.turns.push({
              who: 'agent',
              text: `Warmer: ${t.name} is now an orange-red in ${b0.book}.`,
              at: new Date().toISOString(),
            })
          }
          json(res, d)
        })
        return
      }
      if (p === '/visuals/tokens/acme/web') {
        const { booksIn } = await import('../../server/tokens.ts')
        return json(res, { repo: 'acme/web', sha, books: await booksIn(`${R}/storybook`) })
      }
      if (p === '/mockServiceWorker.js') {
        const b = /\/visuals\/sb\/[^/]+\/[0-9a-f]+\/([^/]+)\//.exec(req.headers.referer ?? '')?.[1] ?? 'learn'
        res.writeHead(200, { 'content-type': 'text/javascript' })
        return res.end(readFileSync(`${R}/storybook/${b}/mockServiceWorker.js`))
      }
      if (/^\/visuals\/snaps\//.test(p) && req.method === 'POST') {
        let b = ''
        req.on('data', (c) => {
          b += c
        })
        req.on('end', async () => {
          const j = JSON.parse(b),
            fs = await import('node:fs')
          fs.mkdirSync(`${R}/storybook/${j.book}/__snap__`, { recursive: true })
          fs.writeFileSync(
            `${R}/storybook/${j.book}/__snap__/${j.story}.html`,
            j.html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, ''),
          )
          json(res, { ok: true })
        })
        return
      }
      if (/^\/visuals\/snaps\//.test(p)) {
        const fs = await import('node:fs'),
          out = []
        for (const b of fs.readdirSync(`${R}/storybook`))
          for (const f of fs.existsSync(`${R}/storybook/${b}/__snap__`)
            ? fs.readdirSync(`${R}/storybook/${b}/__snap__`)
            : [])
            out.push(`${b}/${f.slice(0, -5)}`)
        return json(res, out)
      }
      if (sb) {
        const f = `${R}/storybook/${decodeURIComponent(sb[1])}`,
          ext = f.split('.').pop(),
          T = {
            html: 'text/html',
            js: 'text/javascript',
            css: 'text/css',
            json: 'application/json',
            svg: 'image/svg+xml',
            woff2: 'font/woff2',
            png: 'image/png',
          }
        if (!existsSync(f)) {
          res.writeHead(404)
          return res.end()
        }
        if (f.includes('/__snap__/')) {
          res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "script-src 'none'" })
          return res.end(readFileSync(f))
        }
        const SW = `(function(){var w=console.warn;console.warn=function(){if(!/Runtime config is deprecated/.test(String(arguments[0])))w.apply(console,arguments)}})();(function(){var c=navigator.serviceWorker;if(!c)return;var r=c.register.bind(c),base=location.pathname.replace(/[^/]*$/,'');c.register=function(u,o){try{if(/mockServiceWorker\\.js$/.test(new URL(u,location.href).pathname))o=Object.assign({},o,{scope:base})}catch(e){}return r(u,o)};var g=c.getRegistrations.bind(c),at=location.origin+base;c.getRegistrations=function(){return g().then(function(l){return l.filter(function(x){return x.scope===at})})}})()`
        res.writeHead(200, { 'content-type': T[ext] ?? 'application/octet-stream' })
        return res.end(
          ext === 'html'
            ? readFileSync(f, 'utf8').replace(/<head[^>]*>/i, (h) => `${h}<script>${SW}</script>`)
            : readFileSync(f),
        )
      }
    }
    // Design: the list, a repository's baseline, a PR's capture, and the made-up screens themselves
    // Standup: three projects, one that skips "blocked" (its line crosses the empty stage), one with something in each
    if (p === '/standup' && process.env.MOCK_STANDUP === 'fail')
      return json(res, { error: 'The server did not answer' }, 500)
    if (p === '/standup' && process.env.MOCK_STANDUP === 'empty')
      return json(res, {
        since:
          new URL(req.url, 'http://x').searchParams.get('since') ?? new Date(Date.now() - 86_400_000).toISOString(),
        text: '',
        notes: {},
        did: [],
        blockers: [],
        next: [],
      })
    // your own lines, kept per day as the server keeps them; a past day (?until) has no blockers or plan, as the server says
    if (req.method === 'POST' && p === '/standup/notes') {
      const b = await bodyOf(req)
      standupNotes[b.day] = { ...standupNotes[b.day], [b.part]: b.lines }
      return json(res, { ok: true, notes: standupNotes[b.day] })
    }
    if (req.method === 'POST' && p === '/standup/write') {
      await new Promise((r) => setTimeout(r, 1500))
      standupWritten = {
        day: 'x',
        teams: [],
        since: '',
        key: '',
        at: new Date().toISOString(),
        costUsd: 0.004,
        tickets: 5,
        text: 'What I did\n- Opened the PR for AC-200 and merged AC-201 on seat pausing.\n- Reviewed AC-310 for the desktop app.\nBlockers\n- AC-205 waits on an answer from product.\nWhat I will do\n- Keep going on AC-206.\n- Pick up AC-311 and review AC-312.',
      }
      return json(res, standupWritten)
    }
    if (p === '/standup')
      return json(res, {
        since:
          new URL(req.url, 'http://x').searchParams.get('since') ?? new Date(Date.now() - 86_400_000).toISOString(),
        text: '',
        notes:
          standupNotes[new URL(req.url, 'http://x').searchParams.get('day') ?? ''] ??
          (process.env.MOCK_STANDUP === 'bare' ? {} : { did: ['Call with billing about proration'] }),
        written: standupWritten && { ...standupWritten, stale: false },
        did: [
          {
            id: 'AC-200',
            title: 'Read the diff and checked how billing handles a paused seat',
            lead: 'Opened the PR for',
            project: 'Seat pausing',
          },
          { id: 'AC-201', title: 'Proration path before it changes', lead: 'Merged', project: 'Seat pausing' },
          {
            id: 'AC-310',
            title: 'Desktop: admin view of members',
            lead: 'Reviewed',
            project: 'Acme for Desktop',
            review: true,
          },
          { id: 'AC-405', title: 'Flaky checkout test', lead: 'Fixed' },
        ],
        blockers: new URL(req.url, 'http://x').searchParams.get('until')
          ? []
          : [
              {
                id: 'AC-205',
                title: 'Paused member still gets product emails?',
                why: 'An answer is owed on Linear',
                kind: 'answer',
                project: 'Seat pausing',
              },
            ],
        next: new URL(req.url, 'http://x').searchParams.get('until')
          ? []
          : [
              { kind: 'continue', id: 'AC-206', title: 'Owner pauses their own seat', project: 'Seat pausing' },
              { kind: 'pickup', id: 'AC-311', title: 'Desktop: invite flow', project: 'Acme for Desktop' },
              { kind: 'review', id: 'AC-312', title: 'Desktop: settings page', project: 'Acme for Desktop' },
            ],
      })
    if (p === '/standup/days') return json(res, { at: [] })
    // the Board's Domain page: #104 and #107 have their record, every other PR's is being written. A page opened with
    // ?mock=domain-plain: with nothing to decide, no screens and no words; domain-writing: being written; domain-old:
    // written for an earlier commit; domain-ask: none until it is asked for, then written in two seconds; domain-busy: its agent
    // is at work; domain-none:
    // none, and asked for it is being written for good; domain-failed, domain-oldfailed: the write failed, with none and
    // with an older one
    if (/^\/prs\/[^/]+\/domain$/.test(p)) {
      const how = /[?&]mock=domain-(\w+)/.exec(req.headers.referer ?? '')?.[1],
        plain = { ...mockDomain, questions: [], screens: [], glossary: [] }
      if (req.method === 'POST' && /failed$/.test(how ?? '')) return json(res, { ok: true, writing: false })
      if (req.method === 'POST') {
        domainAsked = how === 'none' ? Infinity : Date.now()
        setTimeout(() => {
          for (const r of pages) r.write(`event: stale\ndata: ${JSON.stringify([p])}\n\n`)
        }, 2100)
        return json(res, { ok: true })
      }
      const age = Date.now() - domainAsked,
        none = how === 'failed' || how === 'none',
        writing =
          how === 'writing' ||
          (how === 'none' && domainAsked === Infinity) ||
          !/#(104|107)\//.test(decodeURIComponent(p)) ||
          (how === 'ask' && age < 2000)
      return json(res, {
        domain: writing || none || (how === 'ask' && !domainAsked) ? null : how === 'plain' ? plain : mockDomain,
        stale: how === 'old' || how === 'oldfailed',
        writing,
        most: 0.6,
        ...(/failed$/.test(how ?? '') && {
          failed: 'Today’s budget is reached: this waits until tomorrow or a higher budget',
        }),
        explained: true,
      })
    }
    // a whole stack's PRs and the files each changes (the board reads what each does for the work from them)
    if (p === '/stacks/files')
      return json(res, [
        { number: 103, files: ['src/MemberRow.tsx', 'server/seats.ts'] },
        { number: 107, files: ['server/billing/invoice.ts'] },
        { number: 111, files: ['server/seats.ts', 'server/log.ts'] },
      ])
    // a whole stack's product lens: written (MOCK_NODOMAIN=1: none yet)
    if (p === '/stacks/domain' || /^\/exec\/tickets\/[^/]+\/domain$/.test(p))
      return json(
        res,
        req.method === 'POST'
          ? { ok: true }
          : { domain: process.env.MOCK_NODOMAIN ? null : mockDomain, stale: false, writing: false },
      )
    if (p === '/visuals')
      return json(res, {
        joined: true,
        repos: [
          {
            repo: 'acme/web',
            mode: 'auto',
            baseline:
              process.env.MOCK_MAP === 'none'
                ? undefined
                : {
                    sha: baseline.sha,
                    at: baseline.at,
                    count: PARTS.length,
                    thumb: 'board-s1.png',
                    ...(process.env.MOCK_MAP ? {} : { screens: SCREENS.length, domains: 3 }),
                  },
            fromApp: false,
          },
        ],
        prs: [
          {
            ...prView,
            latest: {
              sha: prSet.sha,
              at: prSet.at,
              summary: prSet.summary,
              count: prSet.shots.length,
              thumb: 'board-s1.png',
            },
          },
        ],
        tickets: [
          {
            id: 'ELBU-3',
            title: 'Learner creates a course with a language and level',
            labels: ['design'],
            url: '#',
            prs: [prView.id],
          },
        ],
      })
    // MOCK_MAP: the blueprint's page before its map: none (nothing set up), stories (its components, no screens), running (the map being made), bare (the answer is only {sets: []})
    if (p === '/visuals/repos/acme/web' && process.env.MOCK_MAP === 'bare') return json(res, { sets: [] }) // an answer with nothing in it but the empty list: the page must still say what is missing
    if (p === '/visuals/repos/acme/web') {
      const m = process.env.MOCK_MAP,
        stories = { ...baseline, shots: baseline.shots.filter((x) => !x.domain) }
      return json(res, {
        repo: 'acme/web',
        mode: 'auto',
        sets: m === 'none' ? [] : m ? [stories] : [baseline],
        task:
          m === 'none'
            ? undefined
            : m === 'running'
              ? {
                  state: 'running',
                  board: true,
                  machine: 'macbookpro',
                  prUrl: 'https://github.com/acme/web/pull/22',
                }
              : { state: 'done', prUrl: 'https://github.com/acme/web/pull/22' },
      })
    }
    if (p === '/visuals/setup/acme/web/activity' && process.env.MOCK_MAP === 'running')
      return json(res, [
        {
          at: new Date().toISOString(),
          kind: 'text',
          text: 'Step 1 is done: the stories are committed and pushed at c6343c9. Now writing the screens as a storyline, domain by domain.',
        },
      ])
    if (decodeURIComponent(p) === `/prs/${prView.id}/visuals`) return json(res, { ...prView, sets: [prSet] })
    if (p.startsWith('/visuals/') && p.endsWith('/activity')) return json(res, [])
    // a baseline's Storybook, made up: each story's page drawn live from the same boxes (a dot blinks: it is a page)
    if (/^\/visuals\/sb\/.+\/iframe\.html$/.test(p)) {
      const sc = SCREENS.find((x) => x.id === new URL(req.url, 'http://x').searchParams.get('id'))
      res.writeHead(sc ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' })
      return res.end(
        sc
          ? `<!doctype html><body style="margin:0;background:#fbfbfc;font:13px system-ui;position:relative;width:1280px;height:800px;overflow:hidden">${sc.boxes
              .filter(([n]) => n !== 'AppShell')
              .map(
                ([n, x, y, w, h]) =>
                  `<div style="position:absolute;left:${x}%;top:${y}%;width:${w}%;height:${h}%;box-sizing:border-box;border-radius:10px;border:1px solid hsl(${HUE[n] ?? 0} 35% 78%);background:hsl(${HUE[n] ?? 0} 60% ${n === 'Button' ? 62 : 94}%);padding:10px;color:hsl(${HUE[n] ?? 0} 30% 35%);overflow:hidden">${w > 12 ? n : ''}</div>`,
              )
              .join(
                '',
              )}<b style="position:absolute;left:16%;bottom:14px;font:600 26px system-ui;color:#e0338a">LIVE PAGE · ${sc.domain} · ${sc.variant}</b><p style="position:absolute;left:33%;top:46%;margin:0;font:12px system-ui;color:#555">Small print, to see how sharp it stays when enlarged.</p><style>@keyframes b{to{opacity:.2}}</style></body>`
          : '',
      )
    }
    if (p === '/visuals/image') {
      const f = new URL(req.url, 'http://x').searchParams.get('f') ?? '',
        sc = SCREENS.find((x) => f === `board-${x.id}.png`),
        part = /^part-(\w+)\.png$/.exec(f)?.[1]
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=3600' })
      return res.end(sc ? draw(sc.boxes) : draw([[part ?? 'Button', 8, 14, 84, 72]], 640, 360))
    }
    // MOCK_CODEBASE=1|running|failed: the codebase map of acme/app (none: not mapped yet); running/failed also say the task over health
    // the Codebase view's left column: one row per repository of the setup (several with MOCK_ORGS=1), the first one mapped
    // the code graph of each repository (server/codeGraph.ts). MOCK_GRAPH: ready (default), building, off, tool, failed, none
    if (p === '/codegraph/shape')
      return json(res, {
        branch: 'main',
        head: '4402f541c9a1',
        areas: [
          ['server', 407, 5393, ['save()', 'config', 'git()']],
          ['src/next', 195, 2323, ['SectionLabel()', 'ListRow()', 'PageHead()']],
          ['src/components', 79, 1187, ['Md', 'Skeleton()', 'NextSteps()']],
          ['src', 81, 575, ['api()', 'useAct()', 'useApi()']],
          ['server/app', 19, 428, ['PrView', 'TicketView', 'driveKey()']],
          ['server/routes', 44, 391, ['codebaseRoutes()']],
          ['src/design', 52, 388, ['Btn()', 'Tip()', 'Menu()']],
          ['server/run', 12, 240, ['runAgent()', 'startExec()']],
        ].map(([path, files, symbols, hubs]) => ({ path, files, symbols, hubs })),
        links: [
          ['server/app', 'server', 1887],
          ['server/routes', 'server', 1146],
          ['src/components', 'src', 906],
          ['src/components', 'src/design', 766],
          ['server/run', 'server', 719],
          ['src/next', 'src/design', 640],
          ['src/next', 'src', 512],
          ['server/routes', 'server/app', 203],
        ].map(([from, to, count]) => ({ from, to, count })),
        more: 11,
      })
    if (p === '/codegraph') {
      const st = process.env.MOCK_GRAPH ?? 'ready'
      const meta = {
        branch: 'main',
        head: '4402f541c9a1',
        at: new Date(Date.now() - 40 * 60_000).toISOString(),
        ms: 11_600,
        nodes: 14097,
        edges: 43920,
      }
      const one = (repo) => ({
        repo,
        state: st,
        ...(['ready', 'building', 'failed'].includes(st) && { meta: { repo, ...meta } }),
        ...(st === 'failed' && { error: 'graphify wrote no graph' }),
      })
      if (req.method === 'POST') return json(res, one('acme/app'))
      const r = new URL(req.url, 'http://x').searchParams.get('repo')
      return json(res, r ? [one(r)] : ['acme/app', 'acme/web'].map(one))
    }
    if (p === '/base')
      return json(
        res,
        Object.keys(setupMock.config.repos).map((repo, i) => ({
          repo,
          ...(i === 0
            ? {
                meta: {
                  branch: 'main',
                  sha: 'c0ffee1deadbeef',
                  mappedAt: new Date(Date.now() - 36e5).toISOString(),
                  folders: 24,
                },
              }
            : {}),
        })),
      )
    const cb = process.env.MOCK_CODEBASE && process.env.MOCK_CODEBASE !== 'none' // none: the 404 the real server sends before a first map
    if (p === '/base/plan')
      return json(res, {
        folders: 24,
        known: cb ? 24 : 0,
        toMap: cb ? 0 : 24,
        systems: true,
        estimateUsd: 0.8,
        complete: !!cb,
        mapped: !!cb,
      })
    if (p === '/codebase' && process.env.MOCK_CODEBASE === 'none')
      return json(res, { error: 'acme/app is not mapped yet' }, 404)
    if (p === '/codebase' && process.env.MOCK_CODEBASE === 'err') return json(res, { error: 'git failed' }, 500)
    if (p === '/codebase' && cb && process.env.MOCK_CODEBASE !== 'nofail') {
      const f = (files, children = [], summary) => ({ children, files, summary, deeper: 0 })
      return json(res, {
        meta: {
          branch: 'main',
          sha: 'c0ffee1',
          mappedAt: new Date().toISOString(),
          folders: 24,
          costUsd: 0.8,
          complete: process.env.MOCK_CODEBASE === '1',
        },
        skeleton: {
          signature: 'apps/web,apps/api,libs/ui',
          actors: [{ id: 'learner', name: 'Learner', description: 'Takes courses and sees their progress' }],
          systems: [
            {
              id: 'web',
              name: 'Web app',
              kind: 'app',
              paths: ['apps/web'],
              summary: 'The learner-facing site: courses, lessons and progress',
              businessRole: 'Where learners study',
            },
            {
              id: 'api',
              name: 'API',
              kind: 'service',
              paths: ['apps/api'],
              summary: 'Courses, accounts and billing over HTTP',
            },
            { id: 'ui', name: 'UI kit', kind: 'lib', paths: ['libs/ui'], summary: 'Shared components and tokens' },
          ],
          edges: [
            { from: 'web', to: 'api', kind: 'http', label: 'calls' },
            { from: 'web', to: 'ui', kind: 'import', label: 'uses' },
          ],
        },
        folders: {
          '': f(0, ['apps', 'libs', 'docs']),
          apps: f(0, ['apps/web', 'apps/api']),
          'apps/web': f(120, ['apps/web/pages'], 'Pages and routes'),
          'apps/web/pages': f(30, [], 'One file per route'),
          'apps/api': f(80, [], 'Endpoints'),
          libs: f(0, ['libs/ui']),
          'libs/ui': f(40, [], 'Components'),
          docs: f(12, [], undefined),
        },
        edges: {},
        systemEdges: [
          { from: 'apps/web', to: 'apps/api', count: 14 },
          { from: 'apps/web', to: 'libs/ui', count: 33 },
        ],
      })
    }
    // MOCK_TOKENS=1|fail: the tokens page's read (a small book), or a read that fails
    if (process.env.MOCK_TOKENS && p === '/visuals/tokens/acme/web')
      return process.env.MOCK_TOKENS === 'fail'
        ? json(res, { error: 'Could not read the Storybook' }, 500)
        : json(res, {
            repo: 'acme/web',
            sha: 'c0ffee1',
            books: [
              {
                book: 'learn',
                themes: ['default', 'dark'],
                tokens: [
                  { name: '--accent', kind: 'color', values: { default: '#d6338a', dark: '#f06ab0' }, uses: 41 },
                  { name: '--surface', kind: 'color', values: { default: '#ffffff', dark: '#1b1b22' }, uses: 80 },
                  { name: '--text', kind: 'color', values: { default: '#1c1c24', dark: '#ececf1' }, uses: 120 },
                  { name: '--radius-card', kind: 'radius', values: { default: '14px' }, uses: 22 },
                  { name: '--space-3', kind: 'spacing', values: { default: '12px' }, uses: 60 },
                  { name: '--font-body', kind: 'font', values: { default: 'Inter, sans-serif' }, uses: 4 },
                ],
              },
            ],
          })
    if (process.env.MOCK_TOKENS && p === '/visuals/tokens/acme/web/draft') return json(res, { changes: [], turns: [] })
    if (p === '/setup')
      return json(res, {
        checks: { github: { ok: true, detail: 'Signed in as me' }, crit: { ok: true, detail: '' } },
        ...setupMock,
        ...(/[?&]mock=sources\b/.test(req.headers.referer ?? '') && skillSourcesMock),
      })
    // MOCK_PLANS=none: no plans at all; =more: a third one being drafted (nothing on its board yet)
    const drafting = {
      id: 'p3',
      title: 'Referral programme',
      method: 'agile',
      at: new Date().toISOString(),
      costUsd: 0,
      brief: 'Let customers invite friends and both get a month free. Fraud must be handled.',
      links: [],
      nodes: [],
      busy: true,
      live: 'Reading the brief and how invites work in the code...',
      messages: [{ who: 'you', text: 'Break this down.', at: new Date().toISOString() }],
    }
    if (p === '/plans/p3') return json(res, drafting)
    // an initiative (server/initiative.ts): its epics stand for projects; the first is Seat pausing (p1), two to split
    const initiative = {
      ...plan,
      id: 'p4',
      title: 'Teams manage their own seats',
      kind: 'initiative',
      brief: 'Admins run seats, billing and upgrades themselves, without writing to support.',
      appetite: undefined,
      scenario: undefined,
      asks: [],
      split: { e1: 'p1' },
      nodes: [
        { id: 'g', kind: 'goal', title: 'Teams manage their own seats' },
        { id: 'e1', kind: 'epic', title: 'Seat pausing', parent: 'g' },
        { id: 'e2', kind: 'epic', title: 'Usage reports for admins', parent: 'g' },
        { id: 't21', kind: 'ticket', title: 'Admin sees seats used this month', parent: 'e2', estimate: 3 },
        { id: 'e3', kind: 'epic', title: 'Self-serve upgrades', parent: 'g' },
        { id: 't31', kind: 'ticket', title: 'Admin upgrades the plan from settings', parent: 'e3', estimate: 5 },
      ],
      links: [],
      messages: [],
    }
    if (p === '/plans/p4') return json(res, initiative)
    if (p === '/orgs' && process.env.MOCK_IDEA)
      return json(res, [
        { owner: 'acme', personal: false, tracker: 'linear', guessed: false, repos: ['acme/web'] },
        { owner: 'me', personal: true, tracker: 'github', guessed: true, repos: [] },
      ])
    // an idea (server/ideas.ts): kept in a context, shaped in conversation; POST /plans/i1/say answers at once, /promote ends the stage
    if (req.method === 'POST' && p === '/plans' && process.env.MOCK_IDEA) return json(res, { ...mockIdea, id: 'i2' })
    if (req.method === 'POST' && p === '/plans/i1/promote') {
      mockIdea.idea = undefined
      return json(res, mockIdea)
    }
    if (req.method === 'POST' && p === '/plans/i1/say') return json(res, mockIdea)
    if (p === '/plans/i1') return json(res, mockIdea)
    if (p === '/plans/p4/split') return json(res, { made: [{ id: 'p5', title: 'Usage reports for admins' }] })
    if (p === '/plans/p4/initiative') return json(res, { url: '#', waiting: [] })
    // where the code stands for the plan (planGround.ts): read before any ticket, a direction chosen, tickets tied to findings
    if (!plan.ground) {
      const tickets = plan.nodes.filter((n) => n.kind === 'ticket')
      if (tickets[0])
        Object.assign(tickets[0], { from: 'f2', touches: ['server/seats/pause.ts', 'src/team/Members.tsx'] })
      if (tickets[1]) Object.assign(tickets[1], { from: 'f3', touches: ['src/team/Members.tsx'] })
      plan.ground = {
        sha: '4402f541c0ffee',
        at: plan.at,
        chosen: process.env.MOCK_GROUND === 'open' ? undefined : 'd1',
        moved: ['server/seats/billing.ts'],
        findings: [
          {
            id: 'f1',
            kind: 'exists',
            text: 'Seats are counted in one place, `countSeats`, when an invoice is drawn. Paused members are not known to billing_run.py.',
            files: ['server/seats/billing.ts'],
          },
          {
            id: 'f4',
            kind: 'changes',
            text: 'A removed member is deleted with their data in `removeMember`',
            plan: 'A paused member keeps their data; only removal deletes',
            files: ['server/seats/member.ts'],
          },
          {
            id: 'f2',
            plan: 'Add `paused` between active and removed',
            kind: 'missing',
            text: 'A member has no state between active and removed',
            files: [
              'server/seats/member.ts',
              'server/seats/routes.ts',
              'apps/web-app/src/components/Settings/Team/MembersTable.tsx',
            ],
          },
          {
            id: 'f3',
            kind: 'blocks',
            text: 'The team page is one 1,400 line component with no test',
            files: ['src/team/Members.tsx'],
          },
        ],
        directions: [
          {
            id: 'd1',
            title: 'Shortest: a paused flag on the member',
            how: 'One field, read where seats are counted and on the team page',
            cost: 'about 3 days',
            leaves: 'No history of who paused whom',
            lean: 100,
          },
          {
            id: 'd2',
            title: 'With seams: member states with their moves',
            how: 'A small state machine first, then pause as one of its moves',
            cost: 'about 6 days',
            leaves: 'Nothing; resume and removal use the same moves',
            lean: 25,
            serves: '[[Seat pausing]] and [[Member lifecycle]] need the same states',
          },
        ],
      }
    }
    if (/^\/plans\/[^/]+\/prd$/.test(p) && req.method === 'GET')
      return json(res, {
        linear: true,
        product:
          '## Goal\nAn admin pauses a member, and the seat is not billed while paused.\n\n## First release\n- Pause and resume from the team page\n- Billing skips paused seats from the next invoice\n\n## Out of scope\n- Pausing a whole team: that is [[Team suspension]]\n- Refunds for the current period\n\n## Later\n- A history of who paused whom\n- Pausing on a schedule\n\n## Still open\n- Does a paused member keep read access?\n\n## Constraints\n- No change to `invoice_run` this quarter\n\n## Depends on\n- Seat counts move to the billing service',
        eng: '- 2026-12-20: paused members keep their data (planner)',
        code: '',
        held: { code: true, decisions: 1 },
        stale: true,
        rests: [
          {
            id: 'code',
            kind: 'code',
            label: 'The code',
            value: 'acme/app at 4402f541c',
            state: 'same',
            where: { reread: true },
          },
          {
            id: 'appetite',
            kind: 'plan-set',
            label: 'Appetite',
            value: '2 weeks',
            state: 'changed',
            where: { properties: true },
          },
          {
            id: 'method',
            kind: 'plan-set',
            label: 'Method',
            value: 'agile',
            state: 'same',
            where: { properties: true },
          },
          { id: 'rules', kind: 'rules', label: 'Workspace rules', state: 'same', where: { settings: 'compliance' } },
          {
            id: 'skill:ground',
            kind: 'skill',
            label: 'Skill',
            value: 'assess-codebase',
            state: 'same',
            where: { settings: 'skills' },
          },
          { id: 'product', kind: 'text', label: 'Product’s part', state: 'same' },
          { id: 'plan:p2', kind: 'plan', label: 'Seat pausing', state: 'same', where: { plan: 'p2' } },
          { id: 'plan:p9', kind: 'plan', label: 'Member lifecycle', state: 'new', where: { plan: 'p9' } },
        ],
      })
    if (p === '/plans' && process.env.MOCK_PLANS === 'none') return json(res, { plans: [] })
    if (p === '/plans')
      return json(res, {
        plans: [
          {
            id: 'p4',
            title: 'Teams manage their own seats',
            method: 'agile',
            kind: 'initiative',
            nodes: [],
            at: plan.at,
          },
          plan,
          big,
          ...(process.env.MOCK_PLANS === 'more' ? [drafting] : []),
          ...(process.env.MOCK_IDEA ? [mockIdea] : []),
        ].map((x) => ({
          id: x.id,
          ...(x.idea && { idea: x.idea, brief: x.brief, org: x.org }),
          title: x.title,
          ...(x.kind && { kind: x.kind }),
          ...(x.id === 'p1' && { within: 'p4', weeks: 3 }),
          method: x.method,
          count: x.nodes.length,
          made: x.id === 'p3' ? 0 : 8,
          at: x.at,
          busy: x.busy,
          standing:
            x.id === 'p1'
              ? { total: 8, done: 3, started: 2, state: 'doing', from: 'linear' }
              : x.id === 'p2'
                ? { total: 14, done: 0, started: 0, state: 'todo', from: 'linear' }
                : { total: 0, done: 0, started: 0, state: 'draft' },
          now: x.id === 'p1' ? 'waiting' : x.id === 'p2' ? 'waiting' : 'draft',
          waits: x.id === 'p1' ? ['Identity and sign-in'] : x.id === 'p2' ? [plan.title] : [],
          ties:
            x.id === 'p1'
              ? [
                  { to: 'p2', kind: 'feeds' },
                  { to: 'p3', kind: 'needs' },
                ]
              : x.id === 'p3'
                ? [{ to: 'p2', kind: 'parallel' }]
                : undefined,
        })),
      })
    if (/^\/plans\/p\d\/tracker$/.test(p)) return json(res, { ...plan })
    if (/^\/plans\/p\d\/ask$/.test(p)) {
      const at = new Date().toISOString()
      return json(res, {
        ...plan,
        messages: [
          ...plan.messages,
          { who: 'you', text: (await bodyOf(req))?.text ?? 'What does it deliver?', at, quick: true },
          {
            who: 'agent',
            text: 'It delivers pause and resume for a member seat. Order: pause first, then resume, then the filter. Still open: what a paused member sees when they try to sign in.',
            at,
            quick: true,
          },
        ],
      })
    }
    if (p === '/plans/p2') return json(res, big)
    // POST /plans/p1/say starts a planner run (MOCK_RUN_MS, 3000): the plan is busy with a live line, its draft grows by a change
    // every 700ms, and its reply lands at the end; a second say while it works is refused as the server does ('It is still working')
    if (req.method === 'POST' && p === '/plans/p1/say') {
      const b = await bodyOf(req)
      if (planRun && Date.now() - planRun.at < PLAN_RUN_MS) return json(res, { error: 'It is still working' }, 400)
      planRun = { at: Date.now(), text: b.text }
      planSaid.push({ who: 'you', text: b.text, at: new Date().toISOString() })
      for (let t = 600; t <= PLAN_RUN_MS + 200; t += 600) setTimeout(() => stale('/plans/p1', '/plans'), t)
      return json(res, withRun(planP1()))
    }
    // ?mock=challenging, challenged, notin, rethink: its challenge (server/planChallenge.ts), under way and done
    if (req.method === 'POST' && p.startsWith('/plans/p1/challenge')) {
      challengeAsked = p.endsWith('/skip') ? undefined : { ...CHALLENGES.challenging, asked: true }
      return json(res, { ...withRun(planP1()), challenge: challengeAsked })
    }
    const challenge = CHALLENGES[/[?&]mock=(\w+)/.exec(req.headers.referer ?? '')?.[1]] ?? challengeAsked
    // ?mock=findings, tosend: the head's one button at each of its steps (src/plans/step.ts; with none, it asks for your answers)
    const at = /[?&]mock=(findings|tosend)/.exec(req.headers.referer ?? '')?.[1]
    if (p === '/plans/p1')
      return json(res, {
        ...withRun(planP1()),
        ...(challenge && { challenge }),
        ...(at && { asks: [], challenge: at === 'findings' ? CHALLENGES.notin : challenged }),
        // (already in Linear, changed since: the strip over the board says what changed, the button how much is left to send)
        ...(at === 'tosend' && {
          nodes: planP1().nodes.map((n) => ({ ...n, created: n.created ?? { id: n.id, identifier: n.id, url: '#' } })),
          pending: [
            { kind: 'create', id: 'n1', title: 'Spike: provider zero-seat cycle', what: ['new'] },
            {
              kind: 'update',
              id: 't4',
              title: 'Resuming mid-cycle charges a prorated amount',
              what: ['estimate 3 → 5'],
            },
          ],
        }),
      })
    function planP1() {
      return {
        ...plan,
        within: 'p4',
        // what Linear does not have yet (server/planSync.ts): the header's Write says how many
        pending: [
          { kind: 'create', id: 't9', title: 'Pause and resume show in the activity log', what: ['new'] },
          { kind: 'update', id: 't1', title: 'Admin pauses a member', what: ['priority medium → high'], patch: {} },
          { kind: 'link', id: 't1>t2', title: 'Pause before resume', what: ['dependency'], from: 't1', to: 't2' },
        ],
        ties: [{ to: 'p2', kind: 'feeds' }],
        tied: [
          {
            id: 'p2',
            title: 'Acme for Desktop: Administration',
            says: 'feeds into',
            kind: 'feeds',
            mine: true,
            standing: { total: 14, done: 0, started: 0, state: 'todo', from: 'linear' },
          },
          {
            id: 'p3',
            title: 'Identity and sign-in',
            says: 'depends on',
            kind: 'needs',
            mine: true,
            own: false,
            from: 'linear',
            why: 'ID-12 blocks WA-431',
            standing: { total: 6, done: 4, started: 1, state: 'doing', from: 'linear' },
          },
        ],
        flow: {
          standing: { total: 8, done: 3, started: 2, state: 'doing', from: 'linear' },
          waits: [
            {
              id: 'p3',
              title: 'Identity and sign-in',
              standing: { total: 6, done: 4, started: 1, state: 'doing', from: 'linear' },
            },
          ],
          opens: [],
          step: 1,
          now: 'waiting',
        },
      }
    }
    if (p === '/plans/projects')
      return json(res, {
        projects: [
          { id: 'a', name: 'Desktop: Administration', mine: true, targetDate: '2026-12-20' },
          { id: 'b', name: 'A good MCP', lead: 'Jonas', mine: false },
        ],
      })
    if (p === '/plans/teams') return json(res, { teams: [{ id: 't1', key: 'WA', name: 'Web App' }] })
    if (/^\/plans\/p\d\/checks$/.test(p)) return json(res, { org: 'acme', tracker: 'linear', profile: { off: true } })
    if (p === '/plan-rules') return json(res, { status: 'auto', priorities: [2, 3, 4], titleMax: 70, estimates: true })
    if (p === '/roles') {
      // (a role's own commands are kept in memory, so setting one and putting it back can be tried)
      const put = req.method === 'POST' ? await bodyOf(req) : undefined
      if (put?.setup) roleSetups[put.role] = put.setup
      return json(res, {
        // (a page opened with ?roles=developer or ?roles=product,design has joined only those: a screen of the checks
        // says whose eyes it is drawn for, screens.mjs)
        joined: /[?&]roles=([a-z,]+)/.exec(req.headers.referer ?? '')?.[1].split(',') ?? [
          'developer',
          'product',
          'design',
        ],
        setups: roleSetups,
        base: { review: '/concierge-review {number}', revise: '', exec: '', plan: 'concierge-plan' },
        owners: {},
      })
    }
    if (p === '/skills') return json(res, setupSkills)
    // Running and Skills fixtures (MOCK_RUNNING=none, or a page opened with ?mock=none: nothing running; MOCK_AGENTS=0: nothing at work, recent runs, machines down; MOCK_RUNNING=many, or a page opened with ?mock=many: ~25 runs on
    // ~20 worktrees, for the Agents graph's density; MOCK_SKILLS=fail: the read fails)
    if (req.method === 'POST' && /^\/(prs|exec)\/.+\/(background\/stop|cancel|dismiss|resume-terminal)$/.test(p)) {
      const what = p.split('/').pop()
      // a stopped run's agent leaves the front desk's list (the switcher's "End this agent")
      if (what === 'cancel') {
        const m = /^\/(prs|exec)\/(.+)\/cancel$/.exec(decodeURIComponent(p))
        if (m)
          deskState.ended.add(
            m[1] === 'prs' ? `pr:${m[2]}` : m[2] === 'run-200' ? 'ticket:AC-200' : `ticket:AC-${m[2].slice(4)}`,
          )
      }
      return json(
        res,
        what === 'stop'
          ? { stopped: 1 }
          : what === 'resume-terminal'
            ? { ok: true, opened: true, command: 'claude --resume mock-session-1' }
            : { ok: true },
      )
    }
    if (p === '/running') return json(res, runningNow(req))
    // what a run left running (its background commands), and a job's output, for the Agents view's terminals
    if (/^\/(prs|exec)\/.+\/background$/.test(p))
      return json(res, {
        procs: [],
        tasks: [
          {
            id: 'b1',
            kind: 'detached',
            alive: true,
            outlived: false,
            pids: [101],
            cpu: 14,
            mb: 230,
            at: new Date(now - 38 * 60e3).toISOString(),
            cmd: 'nohup pnpm vitest run --project billing --reporter verbose > /tmp/billing.log 2>&1 &',
            output: '/tmp/billing.log',
            tail: Array.from(
              { length: 14 },
              (_, i) => `  ✓ billing/proration step ${i + 1} of 40 (${(i * 0.7).toFixed(1)}s)`,
            ).join('\n'),
          },
          {
            id: 'h1',
            kind: 'agent',
            alive: true,
            outlived: false,
            pids: [],
            cpu: 0,
            mb: 0,
            at: new Date(now - 37 * 60e3).toISOString(),
            cmd: 'Read the billing logs for the last 30 days',
            task: 'task-h1',
          },
          {
            id: 'h2',
            kind: 'agent',
            alive: true,
            outlived: false,
            pids: [],
            cpu: 0,
            mb: 0,
            at: new Date(now - 30 * 60e3).toISOString(),
            cmd: 'Check the proration edge cases',
            task: 'task-h2',
          },
          {
            id: 'h2c1',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [202],
            cpu: 63,
            mb: 410,
            parent: 'task-h2',
            at: new Date(now - 22 * 60e3).toISOString(),
            cmd: 'pnpm vitest run server/billing/prorate.test.ts',
            tail: Array.from({ length: 9 }, (_, i) => ` ✓ prorate › case ${i + 1}`).join('\n'),
          },
          {
            id: 'h2c2',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [203],
            cpu: 88,
            mb: 620,
            parent: 'task-h2',
            at: new Date(now - 21 * 60e3).toISOString(),
            cmd: 'pnpm typecheck',
            tail: 'tsc --noEmit -p .',
          },
          {
            id: 'd1',
            kind: 'detached',
            alive: true,
            outlived: false,
            pids: [301],
            cpu: 3,
            mb: 180,
            at: new Date(now - 25 * 60e3).toISOString(),
            cmd: 'nohup pnpm dev --port 4400 > /tmp/dev.log &',
            tail: 'VITE ready in 812 ms\n  ➜  Local: http://localhost:4400/',
          },
          {
            id: 's1',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [401],
            cpu: 41,
            mb: 520,
            at: new Date(now - 6 * 60e3).toISOString(),
            cmd: 'pnpm playwright test checkout --repeat-each 20',
            tail: Array.from({ length: 8 }, (_, i) => `  ✓ checkout.spec.ts:12 › pays (run ${i + 1})`).join('\n'),
          },
          {
            id: 'a1',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [501],
            cpu: 2,
            mb: 140,
            at: new Date(now - 50 * 60e3).toISOString(),
            cmd: 'pnpm storybook --ci',
            tail: 'Storybook 8 started on :6006',
          },
          {
            id: 'b3',
            kind: 'shell',
            alive: false,
            outlived: false,
            pids: [],
            cpu: 0,
            mb: 0,
            at: new Date(now - 90 * 60e3).toISOString(),
            endedAt: new Date(now - 60 * 60e3).toISOString(),
            cmd: 'pnpm typecheck',
            tail: 'tsc --noEmit\nFound 0 errors.',
          },
        ],
      })
    if (p === '/jobs/tail')
      return json(res, { tail: Array.from({ length: 12 }, (_, i) => `running case ${i + 1} of 60 … ok`).join('\n') })
    if (/^\/exec\/run-[^/]+\/activity$/.test(p)) return feedJson(res, p)
    if (p === '/method' && process.env.MOCK_SETTINGS === 'empty')
      return json(res, { features: [{ label: 'Plans', skill: 'concierge-plan' }] })
    if (p === '/skills/advice') return json(res, { busy: false })
    // skill health (Settings → Skills): a real check of the owner's skills, as fixtures (mock/skillHealth.json)
    if (p === '/skills/changes')
      return json(res, {
        changes: changes.map((c) => {
          const { draft, ...rest } = changeDetailOf(c)
          return rest
        }),
        sources: healthMock.view.places
          .filter((x) => x.kind === 'source')
          .map((x) => ({ key: x.key, label: x.label, owned: x.owned })),
      })
    if (p === '/skills/change') {
      const c = changes.find((x) => x.id === new URL(req.url, 'http://x').searchParams.get('id'))
      return c ? json(res, changeDetailOf(c)) : json(res, { error: 'No such change' }, 404)
    }
    if (p === '/skills/health') return json(res, healthMock.view)
    // the Inbox's line per ready plan (server/skillAuto.ts readyPlans), and what Analyse spent on its own
    if (p === '/skills/ready')
      return json(res, {
        plans: Object.values(healthMock.details)
          .filter((d) => d.owned && d.proposal?.status === 'pending' && d.proposal.plan && !d.proposal.stale)
          .map((d) => ({
            key: d.key,
            name: d.name,
            monthlyUsd: d.proposal.plan.monthlyUsd,
            points: Math.max(0, Math.round((d.proposal.after?.overall ?? 0) - (d.score?.overall ?? 0))),
            edits: d.proposal.hunks.filter((h) => h.tag !== 'keep' && h.decision !== 'reject').length,
            at: d.proposal.at,
          })),
        // (?mock=skillnews: one held until you allow it, and one you picked that is gone)
        news: /[?&]mock=skillnews\b/.test(req.headers.referer ?? '')
          ? [
              {
                id: 'held:deploy-notes',
                at: ago(20),
                title: 'deploy-notes is held until you allow it',
                text: 'It tells the agent to push without asking',
                skill: 'deploy-notes',
              },
              {
                id: 'n1',
                at: ago(90),
                title: 'A skill you picked is gone',
                text: 'Its feature is back on the default skill. Review: “house-review” is gone, now “review”.',
              },
            ]
          : [],
        budget: { usd: 10, spentUsd: 0.41 },
      })
    if (p === '/skills/health/version') {
      const q = new URL(req.url, 'http://x').searchParams
      const v = healthMock.details[q.get('key')]?.versions?.find((x) => x.hash === q.get('hash'))
      const files = healthMock.versions?.[q.get('hash')]
      return v && files ? json(res, { ...v, files }) : json(res, { error: 'No such version of this skill' }, 404)
    }
    // a source's skills read as one set (server/skillSet.ts): Personal is reviewed, with two proposals; Review again
    // runs for MOCK_SET_MS (default 4s)
    if (p === '/skills/sets') return json(res, { sets: setsMock })
    if (p === '/skills/health/skill') {
      const k = new URL(req.url, 'http://x').searchParams.get('key')
      // (the server always says what it measured: an empty list when nothing yet)
      const d = healthMock.details[k] && { measured: [], ...healthMock.details[k] }
      const inChange = changes.find(
        (c) => c.status !== 'drafting' && c.drafts.at(-1)?.skills.some((s) => `${s.source}/${s.name}` === k),
      )
      if (d && inChange) {
        const s = inChange.drafts.at(-1).skills.find((x) => `${x.source}/${x.name}` === k)
        return json(res, {
          ...d,
          change: {
            id: inChange.id,
            title: inChange.title,
            status: inChange.status,
            stale: !!inChange.stale,
            note: s.splitTo ? `split out to \`${s.splitTo.join(', ')}\`` : 'changed',
          },
        })
      }
      if (d) return json(res, d)
      const r = healthMock.view.skills.find((x) => x.key === k)
      if (!r) return json(res, { error: `No skill ${k}` }, 404)
      const said = Object.values(healthMock.details).flatMap((x) => x.findings)
      const place = healthMock.view.places.find((x) => x.key === r.place)
      return json(
        res,
        skillDetail(r, place, (rule) => said.find((f) => f.rule === rule)?.ruleWhy ?? ''),
      )
    }
    if (p === '/skills/view' && process.env.MOCK_SKILLS !== 'fail') {
      const day = (i) => new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10),
        per = (k) =>
          Object.fromEntries(
            Array.from({ length: 30 }, (_, i) => [
              day(i),
              Math.max(0, Math.round(k * (1 + Math.sin(i * 1.3)) * (i < 15 ? 1.4 : 0.7))),
            ]).filter(([, n]) => n),
          )
      const row = (name, runs, score, verdict, k, extra = {}) => ({
        name,
        runs,
        done: Math.round(runs * 0.9),
        failed: 1,
        cancelled: 0,
        costUsd: runs * 0.31,
        turns: 14,
        steers: runs,
        refusedRuns: 1,
        followed: 2,
        lastAt: new Date().toISOString(),
        kinds: {},
        score,
        verdict,
        reasons: verdict === 'fix' ? ['Often run again', 'Tools refused'] : [],
        recent: [],
        perDay: per(k),
        before: 0,
        source: 'mine',
        tokens: 1800 + runs * 20,
        ...extra,
      })
      // the health fixture's skills (mock/skillHealth.json), each with runs, so the list and the health join up; a plugin's
      // skill goes by <plugin>:<name>, as the runs know it. One organization skill has no health (no source of ours).
      const placeOf = (k) => healthMock.view.places.find((x) => x.key === k)
      const nameOf = (h) =>
        placeOf(h.place)?.kind === 'plugin' ? `${h.place.replace(/^plugin:/, '').split('@')[0]}:${h.name}` : h.name
      const RUNS = [64, 41, 0, 22, 18, 12, 0, 9, 7, 5, 4, 0, 3, 2, 1]
      const health = healthMock.view.skills.filter((h) => !h.removed)
      const installedRows = [
        ...health.map((h) => ({
          name: nameOf(h),
          source:
            placeOf(h.place)?.kind === 'plugin' ? 'plugin' : placeOf(h.place)?.kind === 'mine' ? 'mine' : 'source',
          tokens: h.tokens,
        })),
        { name: 'release-notes', source: 'company', tokens: 1320 },
      ]
      const skills = installedRows
        .map((h, i) => ({ h, runs: RUNS[(i * 7) % RUNS.length] }))
        .filter((x) => x.runs)
        .map(({ h, runs }, i) =>
          row(h.name, runs, [91, 78, 62, 88][i % 4], ['good', 'watch', 'fix', 'good'][i % 4], runs / 30, {
            source: h.source,
            tokens: h.tokens,
          }),
        )
      return json(res, {
        days: 30,
        runs: 160,
        withSkill: 138,
        skills,
        installed: installedRows,
        perDay: per(5),
        advice: [
          {
            kind: 'modify',
            skill: 'plan-project',
            title: 'Tighten plan-project',
            why: 'Runs are redone within two hours more than most; its steps ask for the same thing twice.',
          },
        ],
      })
    }
    // Settings pages with real content: accounts, machines, skills, connections (MOCK_SETTINGS=empty leaves them failing as before)
    if (process.env.MOCK_SETTINGS !== 'empty' && req.method === 'GET') {
      const now = Math.floor(Date.now() / 1000),
        day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10)
      const accounts = [
        {
          id: 'claude',
          label: 'Claude',
          kind: 'claude',
          builtIn: true,
          models: { large: 'Opus', small: 'Haiku' },
          available: true,
          signedIn: true,
          plan: { which: 'five', w: { resetsAt: now + 7200 } },
          who: { email: 'me@acme.com', org: 'Acme', tier: 'Max', byToken: false },
          today: { usd: 4.2, input: 820000, output: 96000, runs: 7 },
        },
        {
          id: 'claude-2',
          label: 'Claude (work)',
          kind: 'claude',
          builtIn: false,
          models: { large: 'Opus', small: 'Haiku' },
          available: false,
          why: 'At its limit until 18:40',
          limitedUntil: now + 3600,
          signedIn: true,
          who: {
            email: 'me@work.io',
            tier: 'Pro',
            byToken: true,
            tokenSet: new Date(Date.now() - 9 * 864e5).toISOString(),
          },
          fallbackToken: { set: 'sk-ant-…x9', inUse: false, everywhere: true },
          today: { usd: 1.1, input: 200000, output: 30000, runs: 3 },
        },
        {
          id: 'openai',
          label: 'OpenAI',
          kind: 'openai',
          builtIn: true,
          models: { large: 'gpt-5', small: 'gpt-5-mini' },
          available: true,
          openai: 'chatgpt',
          signedIn: true,
          today: { usd: 0, input: 0, output: 0, runs: 0 },
        },
        {
          id: 'llama',
          label: 'Llama',
          kind: 'llama',
          builtIn: true,
          models: { small: 'llama3.1' },
          available: true,
          llama: { up: false, models: [] },
          signedIn: true,
          today: { usd: 0, input: 0, output: 0, runs: 0 },
        },
      ]
      for (const a of accounts) if (RENAMED[a.id]) a.label = RENAMED[a.id]
      if (p === '/providers')
        return json(res, {
          use: { review: 'claude', revise: 'claude', exec: 'claude-2', small: 'claude' },
          fallback: ['claude', 'claude-2', 'openai'],
          budgets: { 'claude-2': 5 },
          stopAt: 90,
          login: { claude: { done: true, ok: true } },
          routing: [
            ['review', 'Claude'],
            ['revise', 'Claude'],
            ['exec', 'Claude (work)'],
            ['small', 'Claude'],
          ].map(([work, label]) => ({
            work,
            chosen: work === 'exec' ? 'claude-2' : 'claude',
            using: work === 'exec' ? 'claude' : 'claude',
            label: work === 'exec' ? 'Claude' : label,
            chosenLabel: label,
            stuck: false,
            ...(work === 'exec' ? { why: 'At its limit until 18:40', until: now + 3600 } : {}),
          })),
          // MOCK_ACCOUNTS=many: a fleet's worth, to see the list grouped, searched and filtered
          accounts:
            process.env.MOCK_ACCOUNTS === 'many'
              ? [
                  ...accounts,
                  ...['personal', 'client A', 'client B', 'team', 'nights'].map((n, i) => ({
                    ...accounts[i % 2],
                    id: `claude-m${i}`,
                    label: `Claude (${n})`,
                    builtIn: false,
                  })),
                  ...['work', 'API key'].map((n, i) => ({
                    ...accounts.find((a) => a.kind === 'openai'),
                    id: `openai-m${i}`,
                    label: `OpenAI (${n})`,
                    builtIn: false,
                  })),
                  ...['desktop', 'server'].map((n, i) => ({
                    ...accounts.find((a) => a.kind === 'llama'),
                    id: `llama-m${i}`,
                    label: `Llama on the ${n}`,
                    builtIn: false,
                  })),
                ]
              : accounts,
        })
      if (p === '/usage/accounts')
        return json(
          res,
          accounts.map((a, i) => ({
            id: a.id,
            label: a.label,
            kind: a.kind,
            using: i === 0,
            windows:
              a.kind === 'claude'
                ? {
                    five: { used: i ? 0.96 : 0.41, resetsAt: now + 7200 },
                    seven: { used: i ? 0.62 : 0.33, resetsAt: now + 4 * 86400 },
                  }
                : undefined,
            days: [6, 5, 4, 3, 2, 1, 0].map((n) => ({
              day: day(n),
              usd: i === 0 ? (n * 1.3) % 5 : i === 1 ? 0.8 : 0,
              input: 1e5,
              output: 2e4,
              runs: i < 2 ? 3 : 0,
            })),
          })),
        )
      // (?mock=down: a machine does not answer)
      const down = /[?&]mock=down\b/.test(req.headers.referer ?? '')
      if (p === '/load' && (STATUS || down)) {
        const bad = down || STATUS === 'degraded'
        return json(res, {
          tools: 0,
          runs: [
            { key: 'a', label: 'Review #102', machine: 'studio' },
            { key: 'b', label: 'Ship AC-200', machine: 'studio' },
            { key: 'c', label: 'Revise #103', machine: 'macbook-air' },
          ],
          strays: 0,
          queued: bad ? 3 : 0,
          crit: [],
          machine: { cores: 12, freeMb: bad ? 900 : 9000, diskFreeGb: 380, diskGb: 994 },
          total: { cpu: bad ? 1000 : 310, usedMb: 19000, cores: 12, mb: 32768, freeMb: 9000 },
          machines: [
            { name: 'studio', up: true, slots: 3, running: 2, freeMb: 9000 },
            { name: 'macbook-air', up: true, slots: 2, running: 1, freeMb: 4000 },
            { name: 'mini-server', up: !bad, slots: 2, running: 0, freeMb: 2000 },
            ...(process.env.MOCK_MACHINES
              ? ['ci-1', 'ci-2', 'ci-3', 'gpu-box', 'old-imac'].map((name) => ({
                  name,
                  up: true,
                  slots: 2,
                  running: 1,
                  freeMb: 3000,
                }))
              : []),
          ],
        })
      }
      if (p === '/claude-auth')
        return json(res, { loggedIn: true, method: 'claude.ai', email: 'me@acme.com', usingLogin: true })
      if (p === '/machines/stats')
        return json(res, {
          workSlots: 2,
          several: true,
          latest: { app: { sha: 'bbbbbbb1111', at: new Date(Date.now() - 36e5).toISOString() } },
          machines: [
            {
              name: 'studio',
              role: 'primary',
              control: true,
              work: true,
              cores: 12,
              cpu: 31,
              agentsCpu: 18,
              mb: 32768,
              usedMb: 19000,
              agentsMb: 6000,
              diskGb: 994,
              diskUsedGb: 610,
              running: 2,
              slots: 3,
              room: 1,
              version: '811-aaaaaaa',
              behind: ['app'],
            },
            {
              name: 'macbook-air',
              role: 'standby',
              control: false,
              work: false,
              cores: 8,
              cpu: 12,
              agentsCpu: 0,
              mb: 16384,
              usedMb: 9000,
              agentsMb: 0,
              diskGb: 494,
              diskUsedGb: 300,
              running: 0,
              slots: 2,
              room: 2,
              version: '812-bbbbbbb',
            },
            {
              name: 'mini-server',
              role: 'standby',
              control: false,
              work: false,
              cores: 4,
              cpu: 0,
              agentsCpu: 0,
              mb: 8192,
              usedMb: 0,
              agentsMb: 0,
              running: 0,
              slots: 0,
              room: 0,
            },
          ],
        })
      if (p === '/infra')
        return json(res, {
          version: 'aaaaaaa',
          startedAt: new Date(Date.now() - 5 * 36e5).toISOString(),
          machine: 'studio',
          role: 'primary',
          peer: 'macbook-air',
          conflicts: [],
          beats: [
            { name: 'studio', role: 'primary', active: true, agoS: 4, seq: 100 },
            { name: 'macbook-air', role: 'standby', agoS: 12, seq: 99 },
            { name: 'mini-server', role: 'standby', agoS: 7200 },
          ],
          replica: undefined,
        })
      if (p === '/update')
        return json(res, {
          deployed: 'aaaaaaa',
          version: 'preview', // the preview's own build (vite.config.mjs), current: MOCK_UPDATE shows an update
          asked: false,
          log: [],
          // (?mock=behind: a newer version is out)
          latest: {
            sha: /[?&]mock=behind\b/.test(req.headers.referer ?? '') ? 'bbbbbbbcccc' : 'preview',
            at: new Date(Date.now() - 36e5).toISOString(),
            n: 812,
          },
          status: { phase: 'idle', text: '', busy: false }, // (MOCK_UPDATE=building shows one under way)
        })
      if (p === '/access')
        return json(res, { logins: ['me@acme.com', 'sam@acme.com'], you: 'me@acme.com', proxied: true, fromEnv: [] })
      // (MOCK_JOIN=1: a machine is asking; else none)
      // what is wrong with Concierge itself: under Setup on the Inbox's own pages, and the rest on Settings → Machines
      if (p === '/here') return json(res, { ok: true })
      if (p === '/away') return json(res, { away: inboxAway(inboxMode(req)).away })
      if (p === '/conditions')
        return json(res, {
          setup: inboxMode(req) ? inboxSetup(inboxMode(req)) : [],
          machines: /[?&]mock=toknow\b/.test(req.headers.referer ?? '')
            ? [
                {
                  key: 'memory',
                  title: 'Memory is short',
                  text: 'Runs are waiting: under 1.5 GB of memory free on this machine',
                  at: ago(12),
                },
                {
                  key: 'versions',
                  title: 'A machine runs an older version',
                  text: 'Not on the latest commit: studio (runs 4be1f02). Its update log (Settings → Machines) says why.',
                  at: ago(190),
                },
              ]
            : [],
        })
      if (p === '/machines/joins')
        return json(res, {
          joins:
            process.env.MOCK_JOIN === '1' && !joined
              ? [
                  {
                    id: 'x1',
                    name: 'mini-server',
                    ip: '100.101.102.104',
                    login: 'sam@acme.com',
                    code: '4821',
                    at: ago(6),
                  },
                ]
              : [],
        })
      // Settings → Machines → Sync: a fleet with a mailbox, in step, and one setting with two values
      if (p === '/fleet/sync')
        return json(res, {
          available: true,
          connected: process.env.MOCK_SYNC !== 'off',
          url: 'https://concierge-mailbox.example.workers.dev',
          canInvite: true,
          machine: 'mac',
          inStep: true,
          writes: true,
          entry: 42,
          waiting: 0,
          at: Date.now() - 8000,
          conflicts: SYNC_CHOSEN
            ? []
            : [
                {
                  id: 'c1',
                  key: 'accounts/gem',
                  shape: 'item',
                  ours: { label: 'Google' },
                  theirs: { label: 'Gemini (work)' },
                  fields: ['label'],
                  from: 'windows',
                  at: Date.now() - 3 * 3600e3,
                },
              ],
        })
      if (p === '/tailnet')
        return json(res, {
          available: true,
          tailnet: 'acme.ts.net',
          devices: [
            { name: 'studio', online: true, tagged: false, self: true, os: 'macOS', ip: '100.64.0.1' },
            { name: 'macbook-air', online: true, tagged: false, self: false, os: 'macOS', ip: '100.64.0.2' },
            {
              name: 'mini-server',
              online: false,
              tagged: true,
              self: false,
              os: 'linux',
              ip: '100.64.0.3',
              lastSeen: new Date(Date.now() - 2 * 864e5).toISOString(),
            },
          ],
        })
      if (p === '/linear/app')
        return json(res, {
          keys: false,
          installed: false,
          callback: 'https://concierge.example.ts.net/api/linear/app/callback',
          webhook: 'https://concierge.example.ts.net:8443/hooks',
          door: true,
        })
      if (p === '/shared-keys')
        return json(res, [
          {
            name: 'GITHUB_TOKEN',
            label: 'GitHub',
            shared: new Date(Date.now() - 2 * 864e5).toISOString(),
            from: 'you',
            here: true,
          },
          { name: 'LINEAR_API_KEY', label: 'Linear', here: false },
          { name: 'LINEAR_APP_CLIENT_ID', label: 'Linear app: client id', here: false },
          { name: 'LINEAR_APP_CLIENT_SECRET', label: 'Linear app: client secret', here: false },
          { name: 'LINEAR_APP_WEBHOOK_SECRET', label: 'Linear app: webhook secret', here: false },
        ])
      // the real features and tracks (server/method.ts, read as it is): one changed, one not installed
      if (p === '/method')
        return json(res, {
          features: Object.entries(METHOD.FEATURES)
            .sort(
              ([, a], [, b]) =>
                Object.keys(METHOD.TRACKS).indexOf(a.track) - Object.keys(METHOD.TRACKS).indexOf(b.track),
            )
            .map(([key, f]) => ({
              key,
              label: f.label,
              hint: f.hint,
              track: f.track,
              trackLabel: METHOD.TRACKS[f.track].label,
              trackHint: METHOD.TRACKS[f.track].hint,
              why: f.why,
              default: f.skill,
              skill: key === 'brief' ? 'my-brief' : f.skill,
              found: key !== 'storybook',
            })),
        })
      if (p === '/org-skills')
        return json(res, [
          {
            name: 'acme-style',
            description:
              'How Acme writes code: naming, error handling, tests. Used when reviewing or revising any Acme repository.',
            company: true,
            mode: 'on',
            updatedAt: new Date(Date.now() - 3 * 864e5).toISOString(),
            machines: { studio: 'current', 'macbook-air': 'mirror' },
            used: { count: 12, lastFor: 'PR #110', lastAt: new Date(Date.now() - 36e5).toISOString() },
          },
          {
            name: 'release-notes',
            description: 'Drafts release notes from merged PRs.',
            company: true,
            mode: 'off',
            updatedAt: new Date(Date.now() - 20 * 864e5).toISOString(),
            machines: { studio: 'current' },
          },
          {
            name: 'pdf',
            description: 'Read and make PDFs.',
            company: false,
            mode: 'on',
            updatedAt: new Date(Date.now() - 40 * 864e5).toISOString(),
            machines: { studio: 'current' },
          },
        ])
      if (p === '/hooks')
        return json(res, {
          control: true,
          machine: 'studio',
          listening: true,
          port: 4747,
          funnelPort: 8443,
          funnel: { on: true, url: 'https://studio.acme.ts.net/hook', fleet: true },
          token: { source: 'shared', scopes: ['repo', 'admin:repo_hook'], canHook: true },
          repos: [
            { repo: 'acme/app', watched: true, id: 1, live: true, lastAt: Date.now() - 6e4 },
            { repo: 'acme/web', watched: true },
          ],
          lastAt: Date.now() - 6e4,
          today: 14,
          bad: 0,
        })
      if (p === '/connections')
        return json(res, [
          { name: 'claude.ai Linear', status: 'connected' },
          { name: 'claude.ai Notion', status: 'needs-auth' },
          { name: 'sentry', status: 'connected' },
          { name: 'postgres-staging', status: 'failed' },
        ])
      if (p === '/connections/custom') return json(res, ['postgres-staging'])
      if (p === '/connections/where')
        return json(res, {
          machines: ['studio', 'macbook-air'],
          signedIn: { studio: true, 'macbook-air': true },
          has: { 'claude.ai Linear': { studio: 'connected', 'macbook-air': 'connected' } },
        })
      if (p === '/bank')
        return json(res, {
          only: false,
          servers: [
            { name: 'linear-key', service: 'Linear', how: 'key', mine: true, target: 'https://mcp.linear.app/mcp' },
            { name: 'sentry', service: 'Sentry', how: 'login', mine: true, target: 'https://mcp.sentry.dev/mcp' },
            {
              name: 'internal-db',
              service: 'Postgres',
              how: 'key',
              mine: true,
              target: 'npx pg-mcp',
              missing: ['DATABASE_URL'],
            },
          ],
        })
      if (p === '/azure') return json(res, { signedIn: false })
      // each kind of run's connectors (server/connectorSets.ts setsView)
      if (p === '/connections/sets')
        return json(res, {
          runs: 5228,
          days: 45,
          level: 'advanced',
          rows: [
            {
              kind: 'exec',
              label: 'Ticket runs',
              repo: 'acme/app',
              runs: 779,
              by: 'inferred',
              saves: 15700,
              asks: [],
              skills: {
                by: 'inferred',
                kept: [
                  'ai-ethics',
                  'run-task',
                  'commit-with-stack',
                  'linear-comment',
                  'review-exchange',
                  'ship-tickets',
                ],
                loaded: ['run-task', 'commit-with-stack'],
                dropped: 122,
                saves: 3960,
                asks: [{ skill: 'dataviz', count: 2 }],
              },
              servers: [
                { name: 'claude.ai Linear', label: 'Linear', runs: 183 },
                { name: 'claude.ai Sentry', label: 'Sentry', runs: 4 },
              ],
            },
            {
              kind: 'stack',
              label: 'Stack passes',
              repo: 'acme/app',
              runs: 453,
              by: 'inferred',
              saves: 18100,
              asks: [],
              servers: [{ name: 'claude.ai Linear', label: 'Linear', runs: 7 }],
            },
            {
              kind: 'review',
              label: 'Reviews',
              repo: 'acme/app',
              runs: 512,
              by: 'inferred',
              saves: 18100,
              asks: [{ service: 'sentry', label: 'Sentry', name: 'claude.ai Sentry', count: 3 }],
              servers: [{ name: 'claude.ai Linear', label: 'Linear', runs: 73 }],
            },
            {
              kind: 'revise',
              label: 'Revisions',
              repo: 'acme/app',
              runs: 397,
              by: 'you',
              saves: 21000,
              asks: [],
              servers: [],
            },
            {
              kind: 'reply',
              label: 'Replies',
              repo: 'acme/app',
              runs: 1776,
              by: 'inferred',
              saves: 18100,
              asks: [],
              servers: [{ name: 'claude.ai Linear', label: 'Linear', runs: 39 }],
            },
            {
              kind: 'publish',
              label: 'Publishing',
              repo: 'acme/app',
              runs: 217,
              by: 'inferred',
              saves: 21000,
              asks: [],
              servers: [],
            },
          ],
        })
      if (p === '/context')
        return json(res, { agent: { typical: 42000, launches: 30 }, explain: { typical: 18000, launches: 12 } })
      if (p === '/accounts/claude/connections')
        return json(res, [
          { name: 'claude.ai Linear', status: 'connected' },
          { name: 'sentry', status: 'connected' },
        ])
    }
    // who is at work on a piece of work (WorkLayout.tsx Team): #102 has two agents together, the rest one or none
    if (p === '/works/team')
      return json(res, {
        team: (new URL(req.url, 'http://x').searchParams.get('on') ?? '').endsWith('#102')
          ? [
              {
                key: 'acme/app#102',
                member: 'pr:acme/app#102',
                label: '#102',
                title: 'Proration path',
                state: 'running',
                here: true,
              },
              {
                key: 'exec:run-200',
                member: 'ticket:AC-200',
                label: 'AC-200',
                title: 'Pause a seat',
                state: 'running',
                here: false,
              },
            ]
          : [],
      })
    // the front desk, the chat box's half (deskMock, at the foot of this file)
    if (p.startsWith('/frontdesk') && (await deskMock(req, res, p))) return
    json(res, { error: 'mock' }, 404)
  })
  .listen(+(process.env.MOCK_PORT ?? 4799), () => console.log(`mock API on ${process.env.MOCK_PORT ?? 4799}`))
setInterval(
  () =>
    mock.getConnections((_e, open) => {
      if (open) asked = Date.now()
      else if (Date.now() - asked > IDLE_MS) process.exit(0)
    }),
  IDLE_MS / 30,
).unref?.()

// ── The front desk, as the chat box sees it (dev/overhaul/front-desk.md): GET /frontdesk, POST /frontdesk, POST /frontdesk/:id ──
// MOCK_DESK: how many agents are at work (default 4; 0: none; off: the routes answer 404, as an older server does). A page
// opened with ?desk=12 gets that many, whatever the variable says. The first four are items of the lists (their pages open);
// the second asks a question. A message is decided at once and sent 3 s later; one that says "unsure" is held with its
// choices; one that names a PR or a ticket goes there. POST /frontdesk/_reset forgets every message, /frontdesk/_end?n=2
// ends the agent in that seat and /frontdesk/_start starts one more (for the checks that nothing moves).
const DESK_GRACE = 3000
const deskState = { routed: [], n: 0, ended: new Set(), extra: 0, born: Date.now() }
function deskLedger(count) {
  const iso = (m) => new Date(deskState.born - m * 60_000).toISOString()
  const doing = ['Reviewing', 'Running tests', 'Implementing', 'Revising', 'Pushing']
  const base = [
    { key: 'pr:acme/app#110', kind: 'pr', id: 'acme/app#110', label: 'PR #110', run: 'acme/app#110', intent: 'review' },
    { key: 'pr:acme/app#102', kind: 'pr', id: 'acme/app#102', label: 'PR #102', run: 'acme/app#102', intent: 'revise' },
    { key: 'ticket:AC-200', kind: 'ticket', id: 'AC-200', label: 'AC-200', run: 'exec:run-200', intent: 'implement' },
    { key: 'pr:acme/app#104', kind: 'pr', id: 'acme/app#104', label: 'PR #104', run: 'acme/app#104', intent: 'revise' },
  ]
  const more = Array.from({ length: Math.max(0, count + deskState.extra - base.length) }, (_, i) =>
    i % 3 === 2
      ? {
          key: `ticket:AC-${201 + i}`,
          kind: 'ticket',
          id: `AC-${201 + i}`,
          label: `AC-${201 + i}`,
          run: `exec:run-${201 + i}`,
        }
      : {
          key: `pr:acme/app#${105 + i}`,
          kind: 'pr',
          id: `acme/app#${105 + i}`,
          label: `PR #${105 + i}`,
          run: `acme/app#${105 + i}`,
        },
  )
  // (a rate that moves a little with every read, never by its number of digits: the speedometer's slot is tested by it)
  const beat = Math.floor(Date.now() / 1000)
  const live = [...base, ...more]
    .slice(0, count + deskState.extra)
    .map((j, i) => {
      // (past the first few, now and then one more asks or waits for a machine: a crowd of agents is not all at work)
      const state =
        i === 1 || (i > 8 && i % 23 === 0) ? 'asks' : i === 3 || (i > 8 && i % 31 === 0) ? 'queued' : 'running'
      return {
        ...j,
        title: `${['Pause a seat', 'Proration path', 'Billing emails', 'Seat table'][i % 4]} (${j.label})`,
        domain: ['Seats', 'Billing', 'Emails', 'Seats'][i % 4],
        state,
        doing: state === 'running' ? doing[i % doing.length] : undefined,
        since: iso(Math.max(2, 74 - i * 9) + (i > 7 ? 8 - i : 0) / 10),
        machine: i % 2 ? 'studio' : 'macbookpro',
        worktree: `/wt/app/pool-${i + 1}`,
        costUsd: +(1.24 + i * 0.37).toFixed(2),
        tokensPerMin: state === 'running' ? 2400 + ((i * 1900 + beat * 37) % 2600) : 0,
      }
    })
    .filter((j) => !deskState.ended.has(j.key))
  // a target with nothing running on it: a place a message can start an agent
  const idle = {
    key: 'pr:acme/app#101',
    kind: 'pr',
    id: 'acme/app#101',
    label: 'PR #101',
    title: 'Path the agent read',
    state: 'idle',
  }
  return [...live, idle]
}
const deskTarget = (j, part) => ({ key: j.key, kind: j.kind, id: j.id, label: j.label, ...(part && { part }) })
const DESK_REPOS = ['acme/app', 'acme/api']
const newTarget = (repo) => ({
  key: `new:${repo}`,
  kind: 'new',
  id: repo,
  label: `New task in ${repo.split('/').pop()}`,
})
/** The verdict for some words: a named PR or ticket, else the first agent at work; "unsure" is held. Words that open
 *  with "new task" are new work (server/frontDesk.ts newWork): one repository named starts there, none asks which. */
function deskDecide(text, ledger) {
  if (/^new task\b/i.test(text)) {
    const repo = DESK_REPOS.find((r) => text.includes(r.split('/')[1]))
    return repo
      ? {
          verdict: 'start',
          target: newTarget(repo),
          by: 'rule',
          why: 'it is new work: nothing here matches it',
          intent: 'implement',
        }
      : {
          verdict: 'held',
          by: 'rule',
          why: 'new work: which repository?',
          intent: 'implement',
          options: DESK_REPOS.map(newTarget),
        }
  }
  const live = ledger.filter((j) => j.run && j.state !== 'idle')
  if (/unsure/i.test(text) || !live.length)
    return {
      verdict: 'held',
      by: 'model',
      why: 'two agents could take it',
      options: ledger.slice(0, 4).map((j) => deskTarget(j)),
    }
  const pr = /#?(\d{3,})\b/.exec(text)?.[1],
    ticket = /\b([A-Z][A-Z0-9]*-\d+)\b/.exec(text)?.[1]
  const named = ledger.find((j) => (ticket ? j.id === ticket : pr ? j.id.endsWith(`#${pr}`) : false))
  if (ticket && !named) {
    const t = { key: `ticket:${ticket}`, kind: 'ticket', id: ticket, label: ticket }
    return { verdict: 'start', target: t, by: 'rule', why: `${ticket} is named`, intent: 'implement' }
  }
  // (a PR that is named and has no agent: one starts on it)
  if (pr && !named) {
    const t = { key: `pr:acme/app#${pr}`, kind: 'pr', id: `acme/app#${pr}`, label: `PR #${pr}` }
    return { verdict: 'start', target: t, by: 'rule', why: `PR #${pr} is named, no agent on it`, intent: 'revise' }
  }
  const j = named ?? live[0]
  return j.run && j.state !== 'idle'
    ? {
        verdict: 'steer',
        target: deskTarget(j),
        run: j.run,
        by: named ? 'rule' : 'model',
        why: named ? `${j.label} is named, its agent is running` : 'the agent on it is running',
        intent: j.intent ?? 'revise',
      }
    : // (an agent worked on it before: the same one goes on)
      {
        verdict: 'start',
        target: deskTarget(j),
        by: 'rule',
        why: `${j.label} is named`,
        intent: 'review',
        continues: true,
      }
}
/** The lists as the front desk knows them (server/app/frontDesk.ts knownNow): the ones whose run ended can go on. */
function deskKnown() {
  const ended = (i) => new Date(deskState.born - (i + 1) * 7 * 3600_000).toISOString()
  return {
    prs: listPrs.map((p, i) => ({
      id: p.id,
      title: p.title,
      ...(p.mine && { mine: true }),
      ...(i % 3 === 0 && p.run?.state !== 'running' && { session: true, ended: ended(i) }),
    })),
    tickets: listTickets.map((t, i) => ({
      id: t.id,
      title: t.title,
      ...(t.run?.sessionId && t.run.state !== 'running' && { session: true, ended: ended(i) }),
    })),
    stacks: [],
    repos: DESK_REPOS,
  }
}
/** What runs, as the page that asks sees it: GET /running, and what its signals count. */
function runningNow(req) {
  // (a page of ?desk=n agents, or a quiet one: the runs are those of its ledger)
  if (mockOf(req) === 'quiet' || /[?&]desk=\d/.test(req.headers.referer ?? '')) return runningOf(deskOf(req))
  if (mockOf(req) === 'empty' || /^inbox-none/.test(inboxMode(req) ?? '')) return nothing('/running')
  const planning = /[?&]mock=planning\b/.test(req.headers.referer ?? '')
  const shown = (v) =>
    planning
      ? {
          ...v,
          runs: [
            { ...PLANNING, since: new Date(Date.now() - 180_000).toISOString() },
            // (and a model run no engine of its own lists: the codebase being mapped)
            {
              ...PLANNING,
              key: 'run:l3',
              kind: 'other',
              id: 'l3',
              label: 'Mapping apps/web, libs/ui',
              doing: 'Reading the code',
              since: new Date(Date.now() - 60_000).toISOString(),
            },
            ...v.runs,
          ],
        }
      : v
  const ago = (m) => new Date(Date.now() - m * 60_000).toISOString(),
    none = process.env.MOCK_RUNNING === 'none' || /[?&]mock=none\b/.test(req.headers.referer ?? '')
  const many = process.env.MOCK_RUNNING === 'many' || /[?&]mock=many\b/.test(req.headers.referer ?? '')
  const LONG = 'studio-with-a-very-long-machine-name-that-keeps-going.tailnet-example.ts.net'
  const slot = (machine, repo, n, o = {}) => ({
    machine,
    repo,
    slot: n,
    path: `/wt/${machine}/${repo.split('/').pop()}/pool-${n}`,
    busy: false,
    since: ago(40 * n),
    ...o,
  })
  // every state of the Agents view: the keys are the server's (a PR run is its id; a ticket run is exec:<run id>). The run that asked a
  // question (a PR of the list: its flow says "asks") and the failed ticket (AC-207) are the Inbox's own items; `parent` is a side quest
  const asks = listPrs[2]?.id ?? 'acme/app#102'
  const TASK_OF = { Reviewing: 'Review', Implementing: 'Ship', 'Running tests': 'Fix CI' }
  const run = (key, kind, id, label, state, since, o = {}) => ({
    key,
    kind,
    id,
    label,
    state,
    since: ago(since),
    tasks: 0,
    ended: 0,
    task: kind === 'exec' ? 'Ship' : (TASK_OF[o.doing] ?? 'Revise'),
    repo: kind === 'pr' ? id.split('#')[0] : 'acme/app',
    ...o,
  })
  // what a run started: helpers (agents) with a task id, and what a helper ran itself (parent: that task id)
  const kid = (id, kind, cmd, at, o = {}) => ({ id, kind, cmd, at: ago(at), ...o })
  const jobs = {
    on: 'macbookpro',
    hosts: [
      { name: 'macbookpro', up: true, here: true },
      { name: 'studio', up: true, here: false },
      { name: LONG, up: false, here: false },
      { name: 'mac', up: false, here: false },
    ],
  }
  // MOCK_AGENTS=0: nothing at work, as the owner's own fleet looks at rest: two machines down, the jobs machine up
  // with four free worktrees, and two runs that finished a while ago (also a page opened with ?mock=idle)
  if (process.env.MOCK_AGENTS === '0' || /[?&]mock=idle\b/.test(req.headers.referer ?? ''))
    return shown({
      runs: [
        run('acme/web#5990', 'pr', 'acme/web#5990', '#5990 Flaky checkout test', 'done', 50, {
          ended: 1,
          machine: 'windows',
        }),
        run('acme/web#5985', 'pr', 'acme/web#5985', '#5985 Rename the seat column', 'done', 140, {
          ended: 2,
          machine: 'windows',
        }),
      ],
      slots: [1, 2, 3, 4].map((n) => slot('windows', 'acme/app', n)),
      jobs: {
        on: 'windows',
        hosts: [
          { name: 'mac', up: false, here: false },
          { name: 'macbookpro', up: false, here: false },
          { name: 'windows', up: true, here: true },
        ],
      },
    })
  if (none)
    return shown({
      runs: [],
      slots: [slot('macbookpro', 'acme/web', 1), slot('macbookpro', 'acme/web', 2), slot('studio', 'acme/web', 1)],
      jobs,
    })
  // the agent watch (dock/AgentWatch.tsx): runs on the lists' own PRs and a ticket, their words changing every few seconds
  // (?mock=watch1: one PR besides the open one; ?mock=watch3: two PRs and a ticket)
  const watchMode = /[?&]mock=(watch[13]|stop)\b/.exec(req.headers.referer ?? '')?.[1] ?? process.env.MOCK_WATCH
  if (watchMode) {
    const say = (i) => ['Reviewing', 'Running tests', 'Implementing', 'Revising'][Math.floor(Date.now() / 7000 + i) % 4]
    const mine = run('acme/app#104', 'pr', 'acme/app#104', '#104 Pause a seat', 'running', 2, {
      doing: say(0),
      machine: 'macbookpro',
    })
    const more = [
      run('acme/app#105', 'pr', 'acme/app#105', '#105 Invite flow', 'running', 12, {
        doing: say(1),
        machine: 'studio',
        model: 'sonnet',
      }),
      ...(watchMode === 'watch3'
        ? [
            run('acme/app#107', 'pr', 'acme/app#107', '#107 Seat export', 'running', 7, {
              doing: say(2),
              machine: 'macbookpro',
              model: 'opus',
            }),
            run('exec:run-AC-200', 'exec', 'AC-200', 'AC-200: Export the invoices as CSV', 'running', 4, {
              doing: say(3),
              machine: 'studio',
              model: 'sonnet',
            }),
          ]
        : []),
    ]
    // (#110 is the list's own "preparing" PR: its agent is at work, so its box shows Stop)
    const busy = run('acme/app#110', 'pr', 'acme/app#110', '#110 Chore billing', 'running', 1, {
      doing: say(1),
      machine: 'macbookpro',
    })
    return shown({ jobs, runs: [mine, ...(watchMode === 'stop' ? [busy] : []), ...more], slots: [] })
  }
  if (many) {
    const titles = [
      'Pause a seat',
      'Invite flow',
      'Seat export',
      'Proration column',
      'Billing eval',
      'Flaky checkout',
      'Email digest',
      'Audit log',
      'Policy sync',
      'Usage meter',
      'Refund path',
      'Team roles',
    ]
    const states = ['running', 'running', 'running', 'done', 'queued', 'running', 'done', 'running', 'done', 'done']
    const machinesM = ['macbookpro', 'studio', LONG]
    const runs = [],
      slots = []
    for (let i = 0; i < 26; i++) {
      const n = 7000 + i,
        key = `acme/web#${n}`,
        st = states[i % states.length],
        m = machinesM[i % 3]
      const o = {
        machine: m,
        doing: st === 'running' ? ['Reviewing', 'Implementing', 'Revising'][i % 3] : undefined,
        costUsd: st === 'running' ? 0.2 + i / 10 : undefined,
      }
      if (st === 'running' && i % 4 === 0)
        o.kids = [
          kid(`h${i}a`, 'agent', 'Check the proration edge cases', 20, { task: `t${i}a` }),
          kid(`c${i}a`, 'shell', 'pnpm vitest run billing', 12),
          kid(`c${i}b`, 'shell', 'pnpm typecheck', 5, { parent: `t${i}a` }),
        ]
      if (st === 'done' && i % 3 === 0)
        o.watches = [{ id: `w${i}`, check: `CI on #${n}`, then: 'revise', until: ago(-40), at: ago(5) }]
      runs.push(run(key, 'pr', key, `#${n} ${titles[i % titles.length]}`, st, 5 + i * 7, o))
      if (st === 'running')
        slots.push(
          slot(m, 'acme/web', slots.filter((x) => x.machine === m).length + 1, {
            busy: true,
            run: key,
            pr: key,
            ref: `origin/b-${n}`,
            since: ago(5 + i * 7),
          }),
        )
    }
    for (const m of machinesM) for (let k = 0; k < 3; k++) slots.push(slot(m, 'acme/api', k + 1))
    return shown({ jobs, runs, slots })
  }
  return shown({
    jobs,
    runs: [
      run(
        'acme/web#6001',
        'pr',
        'acme/web#6001',
        '#6001 Pause a seat without losing the proration history across a very long title that keeps going',
        'running',
        74,
        {
          machine: 'macbookpro',
          tasks: 4,
          ended: 1,
          helpers: 3,
          doing: 'Reviewing',
          costUsd: 1.24,
          session: 'mock-session-1',
          kids: [
            kid(
              'b1',
              'detached',
              'nohup pnpm vitest run --project billing --reporter verbose > /tmp/billing.log 2>&1 &',
              38,
            ),
            kid('h1', 'agent', 'Read the billing logs for the last 30 days', 37, { task: 'task-h1' }),
            kid('h2', 'agent', 'Check the proration edge cases', 30, { task: 'task-h2' }),
            kid('h2c1', 'shell', 'pnpm vitest run server/billing/prorate.test.ts', 22, { parent: 'task-h2' }),
            kid('h2c2', 'shell', 'pnpm typecheck', 21, { parent: 'task-h2' }),
            kid('h3', 'agent', 'Draft the reply to the reviewer', 12, { task: 'task-h3' }),
            kid('b3', 'shell', 'pnpm typecheck', 90, { endedAt: new Date(Date.now() - 30e3).toISOString() }),
          ],
        },
      ),
      run('acme/web#6002', 'pr', 'acme/web#6002', '#6002 Desktop: invite flow', 'queued', 3),
      run('exec:run-AI-1114', 'exec', 'AI-1114', 'AI-1114: Paused member still gets product emails', 'running', 30, {
        machine: 'studio',
        doing: 'Implementing',
        ...(/mock=silent/.test(req.headers.referer ?? '') && {
          quiet: { since: ago(12), did: 'ran `pnpm test server/mail`' },
        }),
        ...(/mock=busy/.test(req.headers.referer ?? '') && {
          runs: { since: ago(12), cmd: 'pnpm test server/mail' },
        }),
        costUsd: 0.62,
        session: 'mock-session-2',
        tasks: 1,
        kids: [kid('d1', 'detached', 'nohup pnpm dev --port 4400 > /tmp/dev.log &', 25)],
      }),
      run('exec:run-side-1', 'exec', 'run-side-1', 'Stack pass: Check the flaky checkout test', 'running', 9, {
        machine: LONG,
        role: 'side',
        parent: 'acme/web#6001',
        doing: 'Looking into a flaky test',
        tasks: 1,
        kids: [kid('s1', 'shell', 'pnpm playwright test checkout --repeat-each 20', 6)],
      }),
      run(asks, 'pr', asks, `#${asks.split('#')[1]} Pause a seat: the agent asked about the flag`, 'done', 55, {
        tasks: 1,
        machine: 'studio',
        kids: [kid('a1', 'shell', 'pnpm storybook --ci', 50)],
      }),
      run('exec:run-AC-207', 'exec', 'AC-207', 'AC-207: Export the invoices as CSV', 'done', 200, { ended: 1 }),
      run('acme/web#5980', 'pr', 'acme/web#5980', '#5980 Billing eval suite', 'done', 45, {
        machine: 'macbookpro',
        watches: [
          {
            id: 'w2',
            check: 'the eval on #5980',
            then: 'revise',
            until: ago(-30),
            at: ago(40),
            run: 'pnpm eval --suite billing',
            log: '/tmp/eval-billing.log',
            on: 'studio',
            error: 'studio refused it: no space left on the disk',
          },
        ],
      }),
      run('acme/web#5970', 'pr', 'acme/web#5970', '#5970 Seat export, end to end', 'done', 25, {
        machine: 'macbookpro',
        watches: [
          {
            id: 'w3',
            check: 'the e2e run',
            then: 'revise',
            until: ago(-90),
            at: ago(8),
            run: 'pnpm test:e2e --project seats',
            log: '/tmp/e2e-seats.log',
            on: 'macbookpro',
          },
        ],
      }),
      run('acme/web#5960', 'pr', 'acme/web#5960', '#5960 Rename the proration column', 'done', 15, {
        watches: [{ id: 'w1', check: 'CI on #5960', then: 'revise', until: ago(-60), at: ago(5) }],
      }),
      run('acme/web#5990', 'pr', 'acme/web#5990', '#5990 Flaky checkout test', 'done', 180, { ended: 1 }),
    ],
    slots: [
      slot('macbookpro', 'acme/web', 1, {
        busy: true,
        run: 'acme/web#6001',
        pr: 'acme/web#6001',
        label: '#6001 Pause a seat',
        ref: 'origin/pause-seat',
      }),
      slot('macbookpro', 'acme/web', 2, {
        busy: true,
        run: 'acme/web#5970',
        pr: 'acme/web#5970',
        ref: 'origin/seat-export',
      }),
      slot('macbookpro', 'acme/web', 3),
      slot('macbookpro', 'acme/web', 0, { adhoc: true, path: '/wt/macbookpro/review-pr-5960', since: ago(300) }),
      slot('studio', 'acme/web', 1, { busy: true, run: 'exec:run-AI-1114', ref: 'origin/AI-1114-emails' }),
      slot('studio', 'acme/api', 1),
      slot('studio', 'acme/web', 2, { busy: true, run: 'acme/web#5980', pr: 'acme/web#5980' }),
      slot(LONG, 'acme/web', 1, { busy: true, run: 'exec:run-side-1', since: ago(9) }),
      slot(LONG, 'acme/web', 2, { since: ago(600) }),
      ...Array.from({ length: Number(process.env.MOCK_SLOTS ?? 0) }, (_, i) => slot('studio', 'acme/web', i + 3)),
    ],
  })
}
/** The ledger of the page that asks: ?desk=n agents, none when it was opened empty, none that asks when quiet. */
function deskOf(req) {
  const mode = mockOf(req),
    inbox = inboxMode(req) // (the Inbox's own pages with nothing that needs you: no agent asks there either)
  if (mode === 'empty' || /^inbox-none/.test(inbox ?? '')) return []
  const asked = /[?&]desk=(\d+)/.exec(req.headers.referer ?? '')?.[1]
  if (process.env.MOCK_DESK === 'off' && !asked) return []
  const all = deskLedger(Number(asked ?? process.env.MOCK_DESK ?? 4))
  // (?mock=domain-busy: the agent at work is #107's, your own pull request, whose Domain page has questions)
  const own = /[?&]mock=domain-busy\b/.test(req.headers.referer ?? '')
  if (own)
    return JSON.parse(JSON.stringify(all).replaceAll('acme/app#110', 'acme/app#107').replaceAll('PR #110', 'PR #107'))
  return mode === 'quiet' || /^inbox-calm/.test(inbox ?? '') ? all.filter((j) => j.state !== 'asks') : all
}
async function deskMock(req, res, p) {
  if (process.env.MOCK_DESK === 'off' && !/[?&]desk=\d/.test(req.headers.referer ?? '')) return false
  const ledger = deskOf(req)
  // what was decided is sent when its moment comes; what was settled is kept a minute, so the receipt can say "sent"
  const nowMs = Date.now()
  for (const r of deskState.routed)
    if ((r.verdict === 'steer' || r.verdict === 'start') && r.sendAt && Date.parse(r.sendAt) <= nowMs) {
      // (its agent is in the middle of a run: it waits until that stops)
      if (r.effect === 'held') {
        r.verdict = 'waits'
        delete r.sendAt
        continue
      }
      r.verdict = /\bfail\b/i.test(r.text) ? 'failed' : 'sent'
      if (r.verdict === 'failed') r.error = 'no machine is free'
      // (new work: its ticket was made, and the receipt names it)
      else if (r.target?.kind === 'new') {
        r.target = { key: 'ticket:AC-412', kind: 'ticket', id: 'AC-412', label: 'AC-412' }
        r.made = true
      }
      r.settled = nowMs
    } else if (r.verdict === 'waits' && !ledger.some((j) => j.key === r.target.key && j.state === 'running'))
      Object.assign(r, { verdict: 'sent', settled: nowMs })
  deskState.routed = deskState.routed.filter((r) => !r.settled || nowMs - r.settled < 60_000)
  const out = ({ settled: _, ...r }) => r
  // who gets the words, and whom to pick: the server's own rules, on the lists made up here
  if (req.method === 'GET' && p === '/frontdesk/to') {
    const q = new URL(req.url, 'http://x').searchParams
    const o = { text: q.get('text') ?? '', here: q.get('here') ?? undefined, open: q.get('open') === '1' }
    json(res, addressOf({ ...o, to: q.get('to') ?? undefined }, ledger, deskKnown()))
    return true
  }
  if (req.method === 'GET' && p === '/frontdesk/choices') {
    json(res, choicesOf(ledger, deskKnown(), nowMs))
    return true
  }
  if (req.method === 'GET' && p === '/frontdesk') {
    // a page opened with ?routed=<words>: those words are at the front desk, decided and about to be sent, for as long as the
    // page is looked at (the receipt with an item open: wheel.ts)
    const words = /[?&]routed=([^&#]+)/.exec(req.headers.referer ?? '')?.[1]
    const still = words && {
      id: 'preview',
      text: decodeURIComponent(words),
      at: new Date(deskState.born).toISOString(),
      ...deskDecide(decodeURIComponent(words), ledger),
      sendAt: new Date(Date.now() + DESK_GRACE).toISOString(),
    }
    // (?waits=<words>: they wait for the first agent of the ledger to stop, for as long as the page is looked at)
    const held = /[?&]waits=([^&#]+)/.exec(req.headers.referer ?? '')?.[1]
    if (held && ledger[0])
      deskState.waits = {
        id: 'waits',
        text: decodeURIComponent(held),
        at: new Date(deskState.born).toISOString(),
        verdict: 'waits',
        effect: 'held',
        by: 'you',
        why: 'you picked it',
        target: deskTarget(ledger[0]),
      }
    const tokensPerMin = ledger.reduce((n, j) => n + (j.tokensPerMin ?? 0), 0)
    const planning = /[?&]mock=planning\b/.test(req.headers.referer ?? '') && {
      key: 'plan:p1',
      kind: 'plan',
      id: 'p1',
      label: 'Plan',
      title: 'Seat pausing',
      run: 'plan:p1',
      state: 'running',
      intent: 'plan',
      doing: 'Planning',
      since: new Date(Date.now() - 180_000).toISOString(),
    }
    json(res, {
      ledger: planning ? [planning, ...ledger] : ledger,
      routed: [...(still ? [still] : []), ...(held ? [deskState.waits] : []), ...deskState.routed.map(out)],
      repos: DESK_REPOS,
      rate: { tokensPerMin, usdPerHour: +((tokensPerMin * 60 * 9) / 1e6).toFixed(2) },
    })
    return true
  }
  if (req.method !== 'POST') return false
  if (p === '/frontdesk/_reset') {
    Object.assign(deskState, { routed: [], ended: new Set(), extra: 0 })
    stale('/frontdesk')
    json(res, { ok: true })
    return true
  }
  if (p === '/frontdesk/_end' || p === '/frontdesk/_start') {
    const n = Number(/[?&]n=(\d+)/.exec(req.url)?.[1] ?? 1)
    if (p === '/frontdesk/_start') deskState.extra++
    else if (ledger[n - 1]?.run) deskState.ended.add(ledger[n - 1].key)
    stale('/frontdesk', '/running')
    json(res, { ok: true })
    return true
  }
  const body = await bodyOf(req)
  if (p === '/frontdesk') {
    const text = String(body.text ?? '').trim()
    if (!text) {
      json(res, { error: 'Say what to do' }, 400)
      return true
    }
    // (`to`: the person chose the journey, Change on the page's own guess)
    const known = body.to && addressOf({ text, to: body.to }, ledger, deskKnown()).to
    const picked = body.to && (ledger.find((j) => j.key === body.to) ?? known)
    const d = picked
      ? {
          verdict: picked.kind === 'new' ? 'start' : 'steer',
          target: deskTarget(picked),
          run: picked.run,
          by: 'you',
          why: 'you picked it',
        }
      : deskDecide(text, ledger)
    const r = {
      id: `m${++deskState.n}`,
      text,
      at: new Date().toISOString(),
      ...d,
      ...(d.target && { effect: effectOf(d.target, ledger, deskKnown()) }),
      ...(d.verdict !== 'held' && { sendAt: new Date(Date.now() + DESK_GRACE).toISOString() }),
    }
    deskState.routed.unshift(r)
    stale('/frontdesk')
    json(res, out(r))
    return true
  }
  const r = deskState.routed.find((x) => p === `/frontdesk/${encodeURIComponent(x.id)}`)
  if (!r) return false
  if (r.settled) {
    json(res, { error: 'It is already sent', code: 'settled' }, 409)
    return true
  }
  if (body.cancel) Object.assign(r, { verdict: 'cancelled', settled: Date.now(), sendAt: undefined })
  else if (body.to) {
    // (new work: its ticket is made, and the receipt names it)
    const fresh = DESK_REPOS.find((r) => body.to === `new:${r}`)
    const j = fresh
      ? { key: 'ticket:AC-412', kind: 'ticket', id: 'AC-412', label: 'AC-412' }
      : ledger.find((x) => x.key === body.to)
    if (fresh) r.made = true
    if (!j) {
      json(res, { error: 'That is not a place it can go' }, 400)
      return true
    }
    Object.assign(r, {
      verdict: 'sent',
      by: 'you',
      why: 'you chose it',
      target: deskTarget(j, body.part),
      settled: Date.now(),
    })
    delete r.options
  } else if (body.now) Object.assign(r, { verdict: 'sent', settled: Date.now() })
  stale('/frontdesk')
  json(res, out(r))
  return true
}
