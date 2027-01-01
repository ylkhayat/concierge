import type { Env } from './envOf.ts'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { appendFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { config } from './config.ts'
import {
  atBoot,
  lastWords,
  onTransition,
  runEventKey,
  transition,
  useEventsTable,
  type LastWord,
  type RunState,
} from './lifecycle.ts'
import { fleet } from './fleet.ts'
import { mine } from './perMachine.ts'
import { forked } from './lineage.ts'
import { drop, emptyMeta, entriesOf, merge, put, type Meta } from './merge.ts'
import { Saver } from './saves.ts'
import { damaged, StateDb, UNFINISHED } from './db.ts'
import { apart, patchKey, PATCHES } from './patches.ts'
import { Jobs } from './jobs.ts'
import { Conductors } from './conductors.ts'
export { config }

export { STATE_DIR } from './paths.ts'
import { STATE_DIR } from './paths.ts'
export const LOG_DIR = join(STATE_DIR, 'logs')
mkdirSync(LOG_DIR, { recursive: true })
const LEGACY_FILE = join(STATE_DIR, 'state.json')
// one machine: state.json, as always. Several (fleet.ts names this one): each writes only its own state.<name>.json
// and reads them all (merge.ts), so the sync never has two writers on one file
const SNAPSHOT = /^state\.([\w-]+)\.json$/ // not a conflict copy (state.sync-conflict-….json has dots in its name)
export const STATE_FILE = fleet.machine ? join(STATE_DIR, `state.${fleet.machine}.json`) : LEGACY_FILE

// review (someone else's PR) and revise (yours) start a fresh agent session; the rest resume it with one instruction
export type JobKind = 'review' | 'revise' | 'post' | 'approve' | 'publish' | 'reply'
export const isFollowUp = (k: JobKind) => k === 'post' || k === 'approve' || k === 'publish' || k === 'reply'
export type JobState = RunState // what may follow what: lifecycle.ts

export type Job = {
  kind: JobKind
  as?: import('./roles.ts').Role // the role it was started in: its command is that role's (roles.ts)
  prompt?: string // follow-up instruction for post/approve, sent with --resume
  sessionId: string
  provider?: import('./providers.ts').ProviderId // who runs its session (none: Claude); a resume stays with it
  pick?: import('./modelChoice.ts').Pick // a model picked by hand for this run only (modelChoice.ts): gone with the run
  tokens?: { input: number; output: number } // what its last run read and wrote
  conductor?: string // the conductor that started this run, and its step and attempt (conductor.ts): how a restart finds it again
  step?: string
  attempt?: number
  reviewDone?: boolean // the review/revise run finished for headSha; survives follow-up jobs
  roundAt?: string // when this review/revise round started; follow-ups (fix, push, reply) keep it
  leftNothing?: boolean // it ended with an empty deck-next block: by its own word, nothing left to do or answer
  sessionCostUsd?: number // the agent session's running total after this run
  summary?: string // the run's final message
  next?: import('./next.ts').NextSteps // what that message waits on, read once
  sessionCostBefore?: number // for resumed runs: the session's total before it
  said?: string // what you asked for, in your words, shown in Activity
  shown?: boolean // its heading and your words are in the feed already: written the moment you sent them, not when it started
  heldWords?: string[] // your words sent while it waited in the queue: told to it the moment it starts
  followUp?: boolean // your words on a merged or closed PR: new work on a new branch and a new PR, so it isn't dropped with the PR's own runs
  resumed?: boolean // a review/revise run that continues the PR's existing session
  critPort?: number // read from the agent's output ("crit is at http://localhost:<port>")
  critKey?: string
  critCwd?: string // the folder the crit daemon ran in, so it can be restarted after it stops
  machine?: string // where it last ran (several machines: the repository's route, machines.ts): a follow-up goes back there
  continuing?: boolean // a restart stopped it mid-run: the next start continues its session instead of sending the command again
  continued?: number // restarts in a row it was picked up after
  deployStop?: boolean // the server stopped it on purpose (a deploy): its pick-up doesn't count toward MAX_CONTINUES
  notBefore?: string // waits until then before it starts again (a network blip)
  lastWords?: string // a follow-up: what the session it continues last said (handed to a new one if it must move)
  lastSteps?: string[] // a reply: the steps the last run left, handed to a fresh conversation (replyRoute.ts)
  lastEndedAt?: string // a reply: when the run it follows ended (its conversation's cache is warm for a few minutes)
  route?: import('./replyRoute.ts').Route // a reply: how it was sent (answered, mid-size model, large model)
  auto?: boolean // Concierge started it by itself (Auto-review, the drive of a stack): it is not one you started
  capped?: boolean // it stopped at its spending cap
  escalated?: boolean // an edit that continued on the large model
  unread?: string // why its answer's closing block couldn't be read (next.ts faultsOf); gone once one is
  blockAsked?: boolean // it was asked for that block again: once per run
  gathering?: boolean // a new reply waiting a moment for more of your messages
  pausedAt?: string // stopped near the end of the plan's window: it continues its session once the window resets
  after?: string // a planned review: it starts once this PR's (the one below it in its stack) has finished
  publishLeft?: boolean // view only: its next steps asked for a push or post (index.ts hides those steps; the flow still offers Publish)
  unfollowed?: boolean // marked done while the server was stopping: what follows a finish is still owed (runner.ts followUnfollowed)
  state: JobState
  headSha: string
  queuedAt: string
  startedAt?: string
  endedAt?: string
  error?: string
  costUsd?: number
  denials?: string[]
  refused?: string[] // what was refused, "Bash: git diff …": the denials with what they tried
}

/** A capture of a PR's screens, before and after (visuals.ts): one at a time per PR, beside its review and explanation. */
export type VisualsTask = {
  state: JobState
  headSha: string // the commit it captures
  queuedAt: string
  startedAt?: string
  endedAt?: string
  said?: string // what you asked for, when you asked (the conversation): the agent's session goes on with it
  auto?: boolean // started by itself (a new commit on a PR that changes what people see)
  sessionId?: string // the agent's own session, continued by what you say next
  provider?: string
  machine?: string // where it ran: its worktrees and session are there
  costUsd?: number
  error?: string
  summary?: string // its final words: what changed visually
}

export type ExplainTask = {
  state: JobState
  headSha: string
  fresh?: boolean
  queuedAt: string
  startedAt?: string
  endedAt?: string
  step?: string // live progress line
  costUsd?: number
  error?: string
  iteration?: number
  landed?: number // parts of the explanation written so far (explainParts.ts): the page asks for it again as it grows
  ahead?: boolean // queued by itself (explainAhead.ts), not asked for: it waits behind everything else
}

export type BaseTask = {
  state: JobState
  branch?: string
  under?: string // a "map deeper" run for this folder
  queuedAt: string
  startedAt?: string
  endedAt?: string
  step?: string
  done?: number // folders mapped in this run
  total?: number // folders this run has to map
  costUsd?: number
  error?: string
}

/** One PR in a stack, which may or may not be one we track. */
export type StackRef = {
  repo: string
  number: number
  title: string
  url: string
  head: string
  base: string
  author: string
  draft: boolean
}

/** One exec run: one or more tickets, worked (and stacked) in order by the exec command. */
export type ExecRun = {
  id: string
  conductor?: string // the conductor that started this run, and its step and attempt (conductor.ts): how a restart finds it again
  step?: string
  attempt?: number
  byYou?: boolean // you started it by talking (your words, a Go, Resolve): with publishing on, what it marks is published when it ends (publish.ts)
  publish?: boolean // a publishing click started it (a Go's push order): it may publish whatever the switch says (publish.ts)
  handedSaid?: string[] // the hand-over lines already in its feed (index.ts settleHandover): each said once
  as?: import('./roles.ts').Role // the role it was started in (roles.ts)
  ids: string[]
  plan?: import('./router.ts').Plan // the skills, environment and steps picked for it before it started (router.ts)
  planning?: boolean // being planned: it starts once the plan is in
  opened?: boolean // its chapter heading is already in its activity (written while it waited)
  label?: string // an action run ("Create the ADR"); absent for a plain exec run
  prompt?: string // the action's filled prompt; absent means the configured exec command
  allowedTools?: string[] // the action's own tools, when it has them
  said?: string // what you asked for, in your words, shown in Activity
  shown?: boolean // its heading and your words are in the feed already: written the moment you sent them, not when it started
  heldWords?: string[] // your words sent while it waited in the queue: told to it the moment it starts
  batch?: string // the batch it works for (state.batches): picked together, built in parallel, submitted per stack
  parent?: string
  group?: string // a side quest: whom it wakes when it ends (a PR id or exec:<run>), and the go it is part of
  role?: 'prep' | 'submit' | 'stack' | 'side' // a batch's shared prep, the run that stacks and submits a ready stack, or one that drives a whole stack of PRs (drive-stack); absent: a ticket's own work
  brief?: string // added to the exec command: the batch's prep brief and, in a stack, how to end at the submit gate
  repo: string
  machine?: string // where it last ran (machines.ts): a follow-up goes back there, to its worktree and session
  sessionId: string
  provider?: import('./providers.ts').ProviderId // who runs its session (none: Claude); a resume stays with it
  pick?: import('./modelChoice.ts').Pick // a model picked by hand for this run only (modelChoice.ts): gone with the run
  tokens?: { input: number; output: number } // what its last run read and wrote
  state: JobState
  auto?: boolean
  queuedAt: string
  startedAt?: string
  endedAt?: string
  costUsd?: number
  error?: string
  denials?: string[]
  refused?: string[] // what was refused, "Bash: git diff …": the denials with what they tried
  phase?: string // furthest phase reached by the run
  phases: Record<string, string> // per ticket, when a tool call names it
  outcomes: Record<string, import('./exec.ts').Outcome>
  handovers?: import('./exec.ts').Handover[] // work it handed to other tickets (HANDOVER lines), each started as that ticket's own run
  helpers?: { pr: number; brief: string }[] // a stack's run: PRs it gave to helpers, each a run of its own on any machine
  helps?: number // a helper of a stack's run: the PR it works on (fenced as the stack's own run)
  prs: { repo: string; number: number; url: string }[]
  stack: string[]
  summary?: string // the run's final message
  resume?: string // a reply: resume this session instead of starting one
  replyTo?: string // set when that resume is your reply to a run: losing its session fails the run, never starts it over
  costBefore?: number // the resumed session's total before this run
  continuing?: boolean // a restart stopped it mid-run: the next start continues its session instead of sending the command again
  continued?: number // restarts in a row it was picked up after
  deployStop?: boolean // the server stopped it on purpose (a deploy): its pick-up doesn't count toward MAX_CONTINUES
  notBefore?: string // waits until then before it starts again (a network blip)
  lastWords?: string // a follow-up: what the session it continues last said (handed to a new one if it must move)
  pausedAt?: string // stopped near the end of the plan's window: it continues its session once the window resets
  after?: string // a planned review: it starts once this PR's (the one below it in its stack) has finished
  unfollowed?: boolean // marked done while the server was stopping: what follows a finish is still owed (runner.ts followUnfollowed)
  next?: import('./next.ts').NextSteps
  unread?: string // why its answer's closing block couldn't be read (next.ts faultsOf); gone once one is
  blockAsked?: boolean // it was asked for that block again: once per run
}

export type Pr = {
  id: string // "owner/repo#123"
  repo: string
  number: number
  title: string
  body: string
  bodyHtml: string
  url: string
  author: { login: string; avatar: string }
  draft: boolean
  base: string
  head: string
  headSha: string
  additions: number
  deletions: number
  changedFiles: number
  createdAt: string
  updatedAt: string
  firstSeenAt: string
  requested: boolean // currently in review-requested:@me
  mine?: boolean // authored by you: the revise side
  visuals?: VisualsTask // its latest capture (Design)
  ui?: import('./visuals.ts').UiCheck // whether it changes what people see, for its head (visuals.ts uiChange)
  visualsOverride?: import('./visuals.ts').VisualsOverride // your choice for this PR, over its repository's
  unresolved?: number // unresolved review threads (mine only)
  awaiting?: number // of those, the ones whose last comment is not yours: waiting on you
  feedbackAt?: string // when threads last started (or grew) waiting on you: a round older than this hasn't seen them
  readAt?: string // you said nothing of what waited needs an answer (Nothing to answer): only what comes after counts
  seenReviews?: string[] // review ids already reported, so each new review shows once in Activity
  heardAt?: string // the newest comment by someone else already reported in Activity (newer ones show, once each)
  waitingIds?: string[] // the comments waiting on you now, by id (judge.ts)
  ciFixAt?: string // when that Fix CI was asked for: the red stays taken while it runs, and a while after (flow.ts ciRed)
  ciFixedFor?: string // the red a Fix CI took (its signature, ci.ts): the same red isn't offered again; a re-run that fails again, or a new head's red, is
  mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN' // GitHub's word at the last sync: CONFLICTING means no PR checks run (conds.ts)
  ci?: import('./ci.ts').Ci // the head commit's checks at the last full sync, read check by check (ci.ts)
  waitingRefs?: { id: string; db?: number; thread?: number; path?: string; line?: number; said?: string }[] // the waiting comments by GitHub's numbers: db its own, thread its thread's first (none: on the PR); path, line: the thread's place, said: its first words (older servers: none)
  // every review thread, resolved ones too (github.ts threadsOf; older servers: none): the board's feedback, one box each.
  // thread: its first comment's number (what a drafted reply names), start–line: the lines it is about, hunk: their last
  // lines, talk: who spoke when (the last 8), said: its first words, plus: who agreed with a 👍 (or ♥) on it
  threads?: {
    thread?: number
    url?: string
    path?: string
    line?: number
    start?: number
    resolved: boolean
    outdated?: boolean
    by?: string
    at?: string
    said?: string
    full?: string // the first comment whole (up to 2000 characters), for the thread read in its pane
    gist?: string // …and in one sentence when it is long and a peer's (gists.ts)
    hunk?: string
    plus?: string[]
    talk: { by: string; at: string; mine?: true; said?: string; gist?: string }[]
  }[]
  avatars?: Record<string, string> // the reviewers' pictures, by login
  settledIds?: string[] // the waiting comments a run saw and found nothing to do about: Fix isn't offered again for them alone
  reviewers?: string[] // who opened the open threads (or asked for changes): who to ask for a re-review
  verdicts?: { who: string; state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'REQUESTED' }[] // yours: each reviewer's latest word, or a request still open
  approvedAt?: string // yours: when someone was last seen to approve it
  reviewDecision?: string | null // APPROVED | CHANGES_REQUESTED | REVIEW_REQUIRED (mine only)
  closed: boolean
  madeTickets?: { id: string; at: string; title: string }[] // tickets a handover from this PR made (index.ts /handover/new): one is not made twice
  handoffs?: { to: number; text: string; at: string }[] // steps of this PR's agent you sent to another PR (its agent, or its author): never suggested here again
  closedAt?: string // when it was merged or closed (it leaves the list then)
  merged?: boolean
  dismissed: boolean
  myReview?: { state: string; commitId: string; submittedAt: string }
  explain?: ExplainTask
  explainFollow?: boolean // true: the explanation follows new commits (default: it runs only when you ask)
  explainAfterBase?: boolean // explain once the repo's codebase map finishes
  rebased?: { from: string; to: string } // rebased here and not pushed yet (a plan's rebase before its Publish): from GitHub's head to the rebased commit
  behindBase?: boolean // stacked on another PR whose branch moved past this one (it was pushed or rebased): needs a smart rebase
  predictedConflict?: string[] // the files Publish would conflict on at this PR: its stack put together in memory, waiting fixes included (worktree/conflicts.ts)
  stack?: StackRef[] // GitHub's stack it is in (its `stack` object, the Stacks API), bottom (on the default branch) to top, the open PRs only; absent when alone
  lastSaid?: { summary: string; at: string; kind: string } // the last thing an agent said when a run on it ended: outlives the job slot, which the next run takes
  below?: number // the PR below it in its stack
  ghStack?: { number: number; position: number; size: number } | null // the stack GitHub lists it in: null when none, absent until read
  builtOn?: number[] // yours, on another PR's branch, in no stack on GitHub: the open PRs it is built on and itself, bottom first (what Link into stack puts in one)
  unlinked?: boolean // built on another PR, but GitHub doesn't list it in that stack, and linking it is not clear-cut
  job?: Job
  // what the stack's agent did on this PR (its "PR #N: …" lines, runner.ts): the PR's own state while it is newer than
  // the PR's own last run. The stack's view is these, combined
  byStack?: {
    run: string
    at: string
    state: 'working' | 'marked' | 'checked' | 'check-failed' | 'clean' | 'yours'
    sha?: string
    note?: string
    head?: string
  } // head: the PR's head then (a push or a land since makes it history)
}

/** A written standup: the model's wording of the facts, and a fingerprint of the facts it was written from. */
export type Written = {
  day: string
  teams: string[]
  since: string
  key: string
  text: string
  at: string
  costUsd: number
  tickets: number
}
export type Verdict = 'comment' | 'approve' | 'approve-quiet' // post as comments; approve with the findings; approve without them
export type Settings = {
  replanCapUsd?: number // what Concierge may spend a day, per PR, on running the agent again when things change (none: 3; 0: never by itself)
  maxJobs: number
  dailyBudgetUsd: number | null
  timezone?: string // timezone: your browser's, for the standup's 07:00
  workMachine?: string // the machine you work on (several machines): it takes at most workSlots agents, so it stays quick
  workSlots?: number // 0: it takes none
  jobMachine?: string // where jobs run (watch.ts): the machine on your VPN; none: the one that runs Concierge
  publish?: boolean // agents may publish (publish.ts): only true is on; missing is off. Set only by your click on the switch
  publishGate?: boolean // internal: whether the switch is enforced at all (publish.ts gateOn); never set from the page
}
type State = {
  prs: Record<string, Pr>
  seeded: boolean
  autoStart: boolean
  settings: Settings
  spend: Record<string, number> // YYYY-MM-DD → USD spent by agent runs that day
  base: Record<string, BaseTask> // "owner/repo" → the codebase-map job
  tokenDrafts?: Record<string, import('./tokenDraft.ts').TokenDraft> // owner/repo: the Tokens view's changes, previewed before they become a PR (tokenDraft.ts)
  designChats?: Record<string, VisualsTask & { prUrl?: string }> // "components:owner/repo", "tokens:owner/repo": Design's Components and Tokens views, each its own conversation (runner.ts enqueueChat)
  visualsSetup?: Record<string, VisualsTask & { prUrl?: string; board?: boolean }> // board: this run adds only the blueprint to a baseline that has its stories // "owner/repo" → its Storybook set up and first shot (Design)
  execs: Record<string, ExecRun>
  linearSessions?: Record<string, { ticket: string; at: string; told?: string }> // Linear agent sessions (linearAgent.ts): the ticket each is about, and the run end already said there
  linearMoved?: Record<string, string> // ticket → the furthest stage its Linear status was brought to from here (linearSync.ts): each step once
  batches: Record<string, import('./exec.ts').Batch>
  stackDirections?: Record<string, import('./stackDirection.ts').Direction> // the direction each stack follows (stackDirection.ts)
  envs: Record<string, Env & { at: string }> // ticket id → the environment it is about, once read from Sentry
  works?: Record<string, import('./work.ts').WorkMemory> // each Work's shared memory (work.ts)
  worksSeeded?: boolean // the Works were filled once from what each part held before they existed
  workOf?: Record<string, string> // member (pr:… / ticket:…) → its Work's id
  sessions: Record<string, { id: string; total: number; provider?: import('./providers.ts').ProviderId }> // PR id or ticket id → its one agent session, and that session's cost so far
  autoClean: boolean // remove a PR's worktrees when it merges or closes, and sweep every night
  lastClean?: { at: string; removed: number; mb: number; why: string } // what the last automatic cleanup did
  lastSweepAt?: string // when the hourly worktree sweep last ran
  rerequest?: Record<string, boolean> // stacks (driveKey) whose Publish asks who hasn't approved to review again
  autoPublish?: Record<string, boolean> // removed ("publish by itself"): cleared from saved state at the next drive tick
  driven?: Record<string, { at: string; runs: number }> // PRs Concierge drives to ready-to-publish on its own (index.ts driveTick)
  ops?: Record<string, import('./actions.ts').Op> // the latest tool run per PR (Smart rebase, re-run checks…)
  merges?: Record<string, string> // PR id → the uuid of its merge in flight on GitHub (ghstack.ts landMerge): a restart polls the same one
  effects?: Record<string, string> // acts that left the machine, by key, and when: one is not done twice (index.ts once)
  goes?: Record<string, import('./moves.ts').Go> // the direction you chose last, per PR or run, step by step (moves.ts)
  replans?: Record<
    string,
    import('./replan.ts').ReplanState & { facts?: import('./contract.ts').Facts; runAt?: string }
  > // per PR: the facts its offer was last read against, and the day's re-planning (replan.ts)
  watches?: Record<string, import('./watch.ts').Watch> // what agents left to check later, and what to do then (watch.ts)
  replies?: Record<string, import('./replies.ts').Reply> // drafted replies Concierge posts after Publish (replies.ts)
  notes?: Record<string, import('./notes.ts').Note> // a note on a box of the Board, yours or the agent's (notes.ts)
  typed?: Record<string, import('./corrections.ts').Typed> // what you typed in the box this month, to check a correction's quote against (corrections.ts)
  corrections?: Record<string, import('./corrections.ts').Correction> // yours, on their way to your playbook (corrections.ts)
  threads?: Record<string, import('./threads.ts').ThreadRec> // a review thread's record: your held turns, the agent's conclusion (threads.ts)
  drafts?: Record<string, import('./drafts.ts').Draft> // tasks held in Concierge until they are published (drafts.ts)
  fixes?: Record<string, import('./worktree/fixes.ts').Fix> // the fix ledger: what Publish lands, as patches Concierge owns (fixes.ts)
  background?: Record<string, import('./background.ts').BgTask[]> // what agents started in the background, per run key
  runs?: import('./runRecord.ts').Runs // every agent run of the last month, one record each (runRecord.ts)
  claudeLogin?: boolean // agents run on your full claude.ai login (its connectors come with it), not the model-only token
  claudeLoginLapsed?: string // when that login last stopped working (agents fell back to the token)
  onboardingStep?: string // the onboarding step you were on last (its id): a reload, another browser or a rebuild opens it there
  usageBy?: Record<string, import('./usage.ts').Usage> // the plan windows of Claude accounts beyond the first (that one's: usage)
  skillModes?: Record<string, import('./orgSkills.ts').Mode> // per org skill: offered by fit, loaded on every run, or never
  skillUse?: Record<string, { count: number; lastAt: string; lastFor: string }>
  me?: { login: string; name: string | null; avatar: string } // you on GitHub, as last read: when GitHub refuses, still known
  roles?: import('./roles.ts').Roles // the roles you joined and each one's setup (roles.ts)
  plans?: Record<string, import('./plans.ts').Plan> // project plans drawn with an agent (plans.ts)
  discussions?: Record<string, import('./discussions.ts').Discussion> // "<target>|<topic>": the Intent and Understanding talks beside a PR or ticket
  // what each provider cost and used, per day: dollars where known, and tokens
  spendBy?: Record<string, Record<string, { usd: number; input: number; output: number; runs: number }>> // how often runs loaded each org skill
  assistant?: import('./assistant.ts').Use // what the assistant spent a day (its own cap) and when the last hour's questions were asked (assistant.ts)
  conditions?: Record<string, import('../shared/setup.ts').Holds> // what is not as it should be in Concierge itself now (conditions.ts)
  skillNotes?: import('./skillNews.ts').SkillNote[] // what changed in your skills by itself, until you read it (skillNews.ts)
  here?: import('./whileAway.ts').Here // when you were last in front of a page, on any device (whileAway.ts)
  connected?: string[] // connector fixes applied (e.g. Linear by API key), re-applied when the container is rebuilt
  usage?: import('./usage.ts').Usage // the Claude plan's windows, as the agents last reported them
  skillAdvice?: {
    improve: Record<string, import('./skills.ts').Improvement>
    suggest?: { suggestions: unknown[]; costUsd: number; from: number; at: string; days: number }
  } // the last proposals, kept until asked again
  briefs?: Record<string, { key: string; text: string; at: string }> // the Desk's written brief per topic, with the facts it was written from
  gists?: Record<string, string> // a long review comment in one sentence, by its words' signature (gists.ts)
  judged?: Record<string, boolean> // per comment id: does it ask anything of the PR's author (judge.ts), judged once
  notWaiting?: string[] // comment ids you marked as needing no answer
  standupNotes?: Record<string, import('./standup.ts').Notes> // your own lines for a day's standup, by day
  standups?: Record<string, Written> // written standups, by "<day>|<teams>": what the model made of the facts, and from which
  // tickets that left your Linear list (handed over, closed) but are still named here (a run, a standup, a PR title):
  // kept so their name and page still work, re-read now and then, dropped once nothing names them
  afterWords?: Record<string, string[]> // your words for a run that was finishing, by its key: given to it when it ends, or at the next start if the server stopped first
  ticketRefs?: Record<string, import('./linear.ts').Ticket & { readAt?: string }> // readAt: only on ones stored before it moved to memory
  turns?: Record<string, import('./turns.ts').Turns> // how each PR changed direction, push by push
  customConnectors?: Record<string, string> // connectors you added by address (name → URL), re-added when the container is rebuilt
  skillAsks?: import('./skillSets.ts').SkillAsk[] // runs that tried a skill dropped from their listing, the last 30 days (skillSets.ts)
  connectorAsks?: import('./connectorSets.ts').Ask[] // runs that wanted a connector outside their set, the last 30 days (connectorSets.ts)
  mutedConnectors?: string[] // connectors you don't use: folded away in Settings → Connections
  dimmed?: Record<string, string> // tickets dimmed for now → their bucket then: they light up again once it changes
  handed?: Record<string, import('./handover.ts').TicketHandover> // tickets handed over to their PRs: the PRs' agents own their next steps (handover.ts)
  // GitHub webhooks (hooks.ts, hookSetup.ts): the public address the funnel opened, the hooks Concierge made (removed by
  // Turn off), and why a repository has none (no admin, the token's scope)
  hooks?: {
    url?: string
    repos: Record<string, { id: number; at: string }>
    problems?: Record<string, { problem: 'no-admin' | 'scope' | 'error'; text: string; at: string }>
  }
  desk?: import('./frontDesk.ts').Kept[] // the front desk's messages not yet sent (frontDesk.ts): held ones wait across a restart
  aside?: string[] // set aside, out of the way until you bring them back: "pr:<id>", "stack:<repo>#<bottom>", "ticket:<id>"
  snoozed?: Record<string, import('./snooze.ts').Snooze> // out of the Inbox until they change or a time comes, by the same keys (snooze.ts)
  pinned?: Record<string, string> // bookmarked PRs and tickets ("pr:<id>", "ticket:<id>") → their state when last seen (pins.ts)
}

// The state lives in a SQLite database, one row per entry (db.ts): a save writes the entries that changed, and another
// machine follows this one by its change log (replica.ts). Each machine has its own file (state.<machine>.db), which
// never travels as a file. The JSON snapshots from before are read once, to fill a new database.
const meta: Meta = emptyMeta()
export const DB_FILE = mine(join(STATE_DIR, 'state.db'))
// Kept copies of the state (snapshots.ts makes one a day): what a start falls back to when the file is damaged
export const SNAPSHOTS = join(STATE_DIR, 'snapshots')
const snapshots = (): string[] => {
  try {
    return readdirSync(SNAPSHOTS)
      .filter((f) => f.startsWith(`${basename(DB_FILE)}.`) && f.endsWith('.db'))
      .sort()
      .reverse()
  } catch {
    return []
  }
}
let keptCopy = false // a copy was kept at this start: what follows it at once needs no second one
function keepCopy(d: StateDb, what: string): string {
  keptCopy = true
  const dest = copyPath(what)
  d.snapshot(dest)
  keepThree(what)
  return dest
}
const copyPath = (what: string) => {
  mkdirSync(SNAPSHOTS, { recursive: true })
  return join(SNAPSHOTS, `${what}.${basename(DB_FILE)}.${Date.now()}.db`)
}
/** `but`: whether one stays all the same, by its name and how many are newer. */
const keepThree = (what: string, but: (file: string, back: number) => boolean = () => false) => {
  readdirSync(SNAPSHOTS)
    .filter((x) => x.startsWith(`${what}.${basename(DB_FILE)}.`) && !UNFINISHED.test(x))
    .sort()
    .reverse()
    .forEach((f, back) => {
      if (back >= 3 && !but(f, back)) rmSync(join(SNAPSHOTS, f), { force: true })
    })
}
// before the database's shape changes (migrations/index.ts): a copy of it as it was, to go back to by hand
// and the file is checked first (db.ts check): one SQLite finds damaged is not opened
const open = () =>
  new StateDb(DB_FILE, undefined, {
    check: true,
    before: (d, from, to) =>
      console.log(
        `state: kept a copy before the database's shape goes from step ${from} to ${to} (${keepCopy(d, 'before-migration')})`,
      ),
  })
/** The state file and what SQLite keeps beside it, under another name. */
const move = (from: string, to: string) => {
  for (const ext of ['', '-wal', '-shm'])
    try {
      renameSync(from + ext, to + ext)
    } catch {
      /* not there */
    }
}
// how long a start goes on trying a state file it can't open though nothing says it is damaged (the variable is for tests)
const OPEN_WAIT_MS = Number(process.env.CONCIERGE_OPEN_WAIT_MS) || 30_000
/**
 * Open the state. A file SQLite itself finds damaged, or no database (db.ts damaged), is set aside (kept, for looking at
 * and for what changed since the copy) and the newest daily copy that is sound takes its place: a day of changes lost
 * at most, not the server. With several machines, one that follows another then takes what it missed from it
 * (replica.ts). Anything else that stops it opening (another process holds it, the disk is full, it may not be
 * written) says nothing about the file: it is left as it is and tried again for a while, then the start stops and says
 * why. No start goes on with an empty state in the place of a file that is there.
 */
function openDb(): StateDb {
  const until = Date.now() + OPEN_WAIT_MS
  for (let tries = 1; ; tries++) {
    try {
      return open()
    } catch (e) {
      const why = (e as Error).message
      if (damaged(e)) return fromCopy(why)
      if (Date.now() >= until)
        throw new Error(
          `state: ${DB_FILE} can't be opened (${why}). Nothing says it is damaged, so it is left as it is, and Concierge stops here rather than start without it.`,
        )
      if (tries === 1)
        console.error(
          `state: ${DB_FILE} can't be opened yet (${why}): it is left as it is, and tried again for ${Math.ceil(OPEN_WAIT_MS / 1000)}s`,
        )
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000) // a second, on this thread: nothing else runs before the state is open
    }
  }
}
let copyName: string | undefined // the copy this start put in the place of a damaged file
/** The newest copy that is sound, in the place of a state file SQLite found damaged (`why`), which is set aside. */
function fromCopy(why: string): StateDb {
  const aside = `${DB_FILE}.unreadable-${Date.now()}`
  move(DB_FILE, aside)
  for (const snap of snapshots()) {
    try {
      copyFileSync(join(SNAPSHOTS, snap), DB_FILE)
      const d = open()
      copyName = snap
      console.error(
        `state: ${DB_FILE} can't be used (${why}). It is set aside as ${aside}, and the state starts from the copy ${snap}: what changed after that copy was made is not in it.`,
      )
      return d
    } catch (e) {
      for (const ext of ['', '-wal', '-shm']) rmSync(DB_FILE + ext, { force: true }) // the copy of the copy, never the copy itself
      if (!damaged(e)) {
        move(aside, DB_FILE)
        throw new Error(
          `state: ${DB_FILE} can't be used (${why}), and the copy ${snap} couldn't take its place (${(e as Error).message}). The file is back where it was, and Concierge stops here rather than start with an empty state.`,
        )
      }
      console.error(`state: the copy ${snap} can't be used either (${(e as Error).message}): trying the one before it`)
    }
  }
  // nothing to start from: the file goes back, so the next start finds it too and not an empty folder to begin in
  move(aside, DB_FILE)
  throw new Error(
    `state: ${DB_FILE} can't be used (${why}), and there is no copy of it to start from. It is left where it is, and Concierge stops here rather than start with an empty state in its place. To start empty all the same, move that file away.`,
  )
}
export const db = openDb()
/**
 * This machine, one of several, runs on an older state of its own: a copy (put there by fromCopy, or by hand), or one
 * whose last changes were lost with the power (`lost`: found when a machine that took them asks for more). So another
 * machine may have what came after it. Kept in the database until this machine holds a newer state again: a restart in between
 * changes nothing. Two times in its life:
 *   held  the other machines are asked for the newest state first (replica.ts leaveCopy). No run starts meanwhile: one
 *         that did would work on what may be done already, and lose its result when the newer state comes
 *   went  nobody had a newer one, or nobody who could say in time: this machine works on from the copy, so its state
 *         and one with what the copy lacks are two from here on, and neither replaces the other by itself
 */
export type OnCopy = { at: string; copy?: string; lost?: true; went?: string }
let onCopy = JSON.parse(db.getKv('copy') || 'null') as OnCopy | null
const setOnCopy = (c: OnCopy | null) => {
  onCopy = c
  db.setKv('copy', c ? JSON.stringify(c) : '')
}
if (db.isCopy) {
  // the change log goes on where the copy's stopped: marked, so a machine that took what came after is known (lineage.ts)
  const epoch = db.getKv('epoch')
  if (epoch) db.setKv('epoch', forked(epoch, db.head()))
  if (fleet.machine) setOnCopy({ at: new Date().toISOString(), ...(copyName && { copy: copyName }) })
}
export const startedFromCopy = () => onCopy
export const heldOnCopy = () => !!onCopy && !onCopy.went
/** Work on from the copy: see OnCopy. */
export function goOnFromCopy() {
  if (onCopy) setOnCopy({ ...onCopy, went: new Date().toISOString() })
}
/**
 * Another machine took changes this one's log lost after change `at`, though no copy was started from: from here on as
 * if one was. Marked at once: a few saves later the log's number would pass what that machine has, and say nothing.
 */
export function lostChanges(at: number) {
  db.setKv('epoch', forked(db.getKv('epoch')!, at))
  setOnCopy({ at: new Date().toISOString(), lost: true })
}
/**
 * The same, found once this machine had worked on past that change: too late to hold anything back. The log keeps its
 * identity: where it went another way isn't known, and a machine that took only what is in it still follows.
 */
export function lostAndWentOn() {
  const now = new Date().toISOString()
  if (!onCopy) setOnCopy({ at: now, lost: true, went: now })
}
if (!fleet.machine) goOnFromCopy() // one machine: nobody to ask
/** This machine holds another one's newer state whole: it is on its copy no more. */
export const leftCopy = () => setOnCopy(null)
// What can be read again for free is kept in the database's cache table, not in the entries (db.ts cache*): it is saved
// and loaded with the state as before, but stays out of the change log, so it is not sent to the other machines, and
// each row lapses when it hasn't been written for as long as its kind allows. Only what costs nothing to read again
// belongs here: a machine that takes over starts without it. (Judged comments, written standups, briefs, turns and the
// like cost a model call each: they stay in the state.) Per kind (the state's top-level name): how long a row counts.
const DAY = 86_400_000
const CACHED: Record<string, number> = db.cacheReady
  ? {
      ticketRefs: 30 * DAY, // tickets off your Linear list that something still names: read again from Linear every ten minutes (index.ts offList)
    }
  : {}
const kindOf = (key: string) => {
  const i = key.indexOf('/')
  return i < 0 ? key : key.slice(0, i)
}
const isPatch = (key: string) => kindOf(key) === PATCHES
const isCached = (key: string) => Object.hasOwn(CACHED, kindOf(key))
const ttlOf = (key: string): number | undefined => CACHED[kindOf(key)]
// a database the version before left: its entries of those kinds move to the cache (copied, then taken out, in one
// transaction; a copy of the database is kept first). If it can't be done they stay where they are and are read from there
try {
  db.cachePurge()
  const moved = db.moveToCache(Object.keys(CACHED), ttlOf, () => {
    if (!keptCopy) keepCopy(db, 'before-cache-move')
  })
  if (moved)
    console.log(
      `state: moved ${moved} entries that can be read again (${Object.keys(CACHED).join(', ')}) out of the state into the cache`,
    )
} catch (e) {
  console.error(
    `state: couldn't move what can be read again into the cache (${(e as Error).message}): left in the state as it was`,
  )
}
// and a database the version before left has each fix's patch text inside the fix: apart from here on (patches.ts), each
// fix and its text in one transaction. One that can't be (the disk is full) stays as it is, and is read from there
try {
  const whole = db.entriesOfKinds(['fixes']).flatMap((e) => {
    const c = apart([e])
    return c.length > 1 ? [c] : []
  })
  if (whole.length && !keptCopy) keepCopy(db, 'before-patch-move')
  for (const c of whole) db.write(c)
  if (whole.length) console.log(`state: the patch text of ${whole.length} fixes is kept apart from them`)
} catch (e) {
  console.error(`state: couldn't keep the fixes' patch text apart from them (${(e as Error).message}): left as it was`)
}
/** The patch text of a fix (undefined: there is none kept). In the fix itself only until its first save (write). */
export const patchOf = (f: Pick<import('./worktree/fixes.ts').Fix, 'id' | 'patch'>): string | undefined => {
  if (f.patch !== undefined) return f.patch
  const j = db.get(patchKey(f.id))
  return j === undefined ? undefined : (JSON.parse(j) as string)
}
// the event log is read from this database from here on (lifecycle.ts): the files stay what is written and what travels
useEventsTable(db)
/**
 * Durable work (jobs.ts): the wakes owed to agents, and a lease for each run that is going. A run holds a 'run' job from
 * `running` until it leaves it, kept alive by a beat, so what holds work here (the updater's busy, a takeover's check)
 * reads one table. Only the lease holder works: a follower's rows are the holder's, applied by replica.ts.
 */
export const jobs = new Jobs(db, () => fleet.machine ?? 'local')
/** The conductors (conductors.ts): plans run by the server, one row each; followers get the rows in the replica answer like jobs. */
export const conductors = new Conductors(db)
const runKey = (entity: string, id: string, run: string) => runEventKey(entity as never, id, run)
/** Hold a run's lease: from its start until it leaves `running`. */
const leaseRun = (entity: string, id: string, run: string) => {
  const key = runKey(entity, id, run)
  jobs.enqueue('run', key, { entity, id, run }, { maxAttempts: 100_000 })
  jobs.claim({ kinds: ['run'], key })
}
onTransition.push((entity, id, run, from, to) => {
  if (!fleet.mayWrite()) return
  try {
    const key = runKey(entity, id, run)
    if (to === 'running') leaseRun(entity, id, run)
    else if (from === 'running') {
      const j = jobs.byKey('run', key)
      if (j?.state === 'running') jobs.complete(j.id)
    }
  } catch (e) {
    console.warn(`jobs: couldn't record ${entity} ${id}: ${(e as Error).message}`) // the run goes on: its state is the truth
  }
})
setInterval(() => {
  try {
    jobs.beat()
    if (fleet.mayWrite()) jobs.sweep()
  } catch (e) {
    console.warn(`jobs: ${(e as Error).message}`)
  }
}, 15_000).unref()
/**
 * Write changes where each belongs: the entries (and the change log the other machines follow), or the cache. They
 * are two writes, and one may fail after the other landed: `landed` is told what is written, as it is. A fix's patch
 * text goes to its own entry, in the same transaction, and then out of the fix as it is held here (patchOf reads it).
 */
function write(
  changes: { key: string; value: string | null }[],
  landed: (written: { key: string; value: string | null }[]) => void = () => {},
  own = true, // (db.ts ownWork)
) {
  const cached = changes.filter((c) => isCached(c.key)),
    entries = apart(cached.length ? changes.filter((c) => !isCached(c.key)) : changes)
  db.write(entries, undefined, own)
  for (const c of entries) if (c.key.startsWith('fixes/')) delete state.fixes?.[c.key.slice(6)]?.patch
  landed(entries.filter((c) => !isPatch(c.key)))
  if (!cached.length) return
  db.cacheWrite(cached, ttlOf)
  landed(cached)
}
/**
 * Today's copy of the state, if there isn't one yet, made beside the server (db.ts snapshotAside); the last seven are
 * kept. Returns the file it made.
 */
export async function snapshotNow(keep = 7): Promise<string | undefined> {
  mkdirSync(SNAPSHOTS, { recursive: true })
  const name = `${basename(DB_FILE)}.${new Date().toISOString().slice(0, 10)}.db`,
    dest = join(SNAPSHOTS, name)
  if (existsSync(dest)) return undefined
  // what a copy cut short by a stop left behind (one another process is still making is younger than this)
  for (const f of readdirSync(SNAPSHOTS).filter((x) => UNFINISHED.test(x)))
    if (Date.now() - (statSync(join(SNAPSHOTS, f), { throwIfNoEntry: false })?.mtimeMs ?? 0) > DAY)
      rmSync(join(SNAPSHOTS, f), { force: true })
  await db.snapshotAside(dest)
  const mine = readdirSync(SNAPSHOTS)
    .filter((f) => f.startsWith(`${basename(DB_FILE)}.`) && f.endsWith('.db'))
    .sort()
  for (const f of mine.slice(0, -keep)) rmSync(join(SNAPSHOTS, f), { force: true })
  return dest
}
const readSnapshot = (file: string): { s: Record<string, unknown>; meta: Meta; mtime: string } => {
  const s = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown> & { _meta?: Meta }
  const m = s._meta ?? emptyMeta()
  delete s._meta
  return { s, meta: m, mtime: statSync(file).mtime.toISOString() }
}
function loadState(): State | null {
  if (!db.empty) {
    const into: Record<string, unknown> = {}
    let bad = 0
    // one entry that can't be read is left out and said, not the reason the server doesn't start
    for (const [k, j] of db.all(PATCHES))
      try {
        put(into, k, JSON.parse(j))
      } catch {
        if (++bad <= 3) console.error(`state: the entry ${k} can't be read: left out`)
      }
    if (bad > 3) console.error(`state: ${bad} entries couldn't be read`)
    // and what the cache holds of the state (a kind found in both places: the cache's is the one written since)
    for (const [k, j] of db.cacheAll())
      if (isCached(k))
        try {
          put(into, k, JSON.parse(j))
        } catch {
          /* read again when it is needed */
        }
    return into as unknown as State
  }
  if (!fleet.machine) return existsSync(LEGACY_FILE) ? JSON.parse(readFileSync(LEGACY_FILE, 'utf8')) : null
  const files = readdirSync(STATE_DIR)
    .filter((f) => SNAPSHOT.test(f))
    .map((f) => join(STATE_DIR, f))
  if (!files.length && existsSync(LEGACY_FILE)) files.push(LEGACY_FILE) // the first start since snapshots per machine
  if (!files.length) return null
  const into: Record<string, unknown> = {}
  for (const f of files) {
    try {
      const x = readSnapshot(f)
      merge(into, meta, x.s, x.meta, x.mtime)
    } catch (e) {
      console.error(`state: can't read ${f}: ${(e as Error).message}`)
    }
  }
  return into as unknown as State
}
const loaded = loadState()
export const state: State = {
  prs: {},
  seeded: false,
  autoStart: config.autoStart,
  spend: {},
  base: {},
  execs: {},
  batches: {},
  envs: {},
  sessions: {},
  autoClean: true,
  ...loaded,
  settings: { maxJobs: config.maxJobs, dailyBudgetUsd: 20, ...loaded?.settings }, // a fresh install starts capped at $20 a day
}
for (const pr of Object.values(state.prs)) {
  if (!pr.job) continue
  pr.job.kind ??= 'review'
  if (!isFollowUp(pr.job.kind) && pr.job.state === 'done') pr.job.reviewDone ??= true
}

/**
 * What a state.json that only ever grew no longer needs: a closed PR's body after 3 days (the rest of it stays for its
 * history), the closed PR itself after 60, an exec run 90 days after it ended, spend older than a year. Their activity
 * logs and the event log keep the story. Runs still queued or going are never touched. Returns how many went.
 */
export function prune(now = Date.now()) {
  const DAY = 86400_000,
    busy = (s?: string) => s === 'queued' || s === 'running'
  let gone = 0
  for (const [id, p] of Object.entries(state.prs)) {
    if (!p.closed || busy(p.job?.state) || busy(p.explain?.state)) continue
    const age = now - Date.parse(p.updatedAt || p.firstSeenAt || '')
    if (!(age >= 0)) continue
    if (age > 60 * DAY) {
      delete state.prs[id]
      delete state.sessions[id]
      gone++
    } else if (age > 3 * DAY && (p.body || p.bodyHtml)) {
      p.body = ''
      p.bodyHtml = ''
    }
  }
  for (const [id, r] of Object.entries(state.execs)) {
    // one cancelled in the queue, or stopped by restarts, has no end: its last known time stands in
    const last = r.endedAt ?? r.startedAt ?? (r.state === 'cancelled' ? r.queuedAt : undefined) // (one that never started and wasn't cancelled goes back in the queue below)
    if (!busy(r.state) && last && now - Date.parse(last) > 90 * DAY) {
      delete state.execs[id]
      gone++
    }
  }
  const year = new Date(now - 366 * DAY).toLocaleDateString('en-CA')
  for (const day of Object.keys(state.spend)) if (day < year) delete state.spend[day]
  for (const day of Object.keys(state.spendBy ?? {})) if (day < year) delete state.spendBy![day]
  return gone
}
prune()
// what the loaded state is: only what changes from here on is stamped as this machine's change
const last = new Map<string, string>()
for (const [k, v] of entriesOf(state as unknown as Record<string, unknown>)) last.set(k, JSON.stringify(v))
// a new database: filled from what the JSON snapshots held (once)
if (db.empty && last.size) {
  write(
    [...last].map(([key, value]) => ({ key, value })),
    (written) => written.forEach((c) => last.set(c.key, c.value!)),
    false, // (what a new machine begins with is nobody's work)
  )
  console.log(`state: moved ${last.size} entries into ${mine('state.db')}`)
}

// What a save writes (saves.ts): the entries writers named, those that may still be changing when one didn't say, and
// the quiet ones a slice at a time.
const saver = new Saver(state as unknown as Record<string, unknown>, last)
let changed = Date.now()
/** When the state last changed here (a save that wrote something, or changes taken from another machine). */
export const changedAt = () => changed
/**
 * What another machine changed, pulled from its change log (replica.ts): into the database and into the state as it
 * runs here, never counted as a change of ours. `full`: every entry it has (this one was too far behind).
 */
/**
 * A copy of the state as it is, kept before it is replaced whole by another machine's: its file. The last three are
 * kept, and of the seven before them each one a condition names (here, or not told yet: replica.ts notices): you may
 * still need it.
 */
export function keepBeforeReplace(): string {
  const file = copyPath('before-replace')
  timed('copy of the state before it is replaced', () => db.snapshot(file))
  keepNamed()
  return file
}
const keepNamed = () => {
  const said = JSON.stringify(Object.values(state.conditions ?? {}).map((c) => c.text)) + (db.getKv('notices') ?? '')
  keepThree('before-replace', (f, back) => back < 10 && said.includes(f))
}
/** The same copy, made beside the server (db.ts snapshotAside): for a machine that saves nothing of its own meanwhile. */
export async function keepBeforeReplaceAside(): Promise<string> {
  const file = copyPath('before-replace')
  await db.snapshotAside(file)
  keepNamed()
  return file
}
/** Returns the keys of the entries it changed here. */
export function applyRemote(got: { key: string; value: string | null }[], full?: Map<string, string>) {
  return full ? timed("another machine's whole state, taken", () => applyChanges(got, full)) : applyChanges(got)
}
function applyChanges(got: { key: string; value: string | null }[], full?: Map<string, string>) {
  // What this machine keeps in its cache (CACHED) still comes in the state of a machine on the version before: taken
  // into the cache here, never into the entries. That such an entry went there is not followed (a newer machine moved
  // it to its own cache, or dropped what it no longer needed: this one reads it again when it needs it).
  let cached: { key: string; value: string | null }[] = []
  // wakes are jobs now (jobs.ts): a machine on the version before still sends them as entries, which are not taken
  const owed = (k: string) => k.startsWith('outbox/')
  // (and its fixes with their patch text in them)
  if (full)
    full = new Map(
      apart([...full].map(([key, value]) => ({ key, value })))
        .filter((c) => !owed(c.key))
        .map((c) => [c.key, c.value!]),
    )
  else got = apart(got.filter((c) => !owed(c.key)))
  if (full) {
    const rest = new Map<string, string>()
    for (const [k, v] of full)
      if (isCached(k)) cached.push({ key: k, value: v })
      else rest.set(k, v)
    full = rest
  } else if (got.some((c) => isCached(c.key))) {
    cached = got.filter((c) => isCached(c.key) && c.value !== null)
    got = got.filter((c) => !isCached(c.key))
  }
  cached = cached.filter((c) => last.get(c.key) !== c.value)
  const applied = full ? db.replace(full) : (db.write(got), got)
  if (cached.length) {
    db.cacheWrite(cached, ttlOf)
    applied.push(...cached)
  }
  for (const c of applied) {
    if (isPatch(c.key)) continue // (read when it is needed)
    if (c.value === null) {
      drop(state as unknown as Record<string, unknown>, c.key)
      last.delete(c.key)
    } else {
      put(state as unknown as Record<string, unknown>, c.key, JSON.parse(c.value))
      last.set(c.key, c.value)
    }
  }
  if (applied.length) {
    changed = Date.now()
    onMerged(applied.map((c) => c.key))
  }
  return applied.map((c) => c.key)
}

export const today = () => new Date().toLocaleDateString('en-CA') // local YYYY-MM-DD
export const spentToday = () => state.spend[today()] ?? 0
/** Count what a run cost: today's total, and per provider its dollars and tokens (Usage and the spend meter). */
export function addSpend(
  usd: number,
  provider: import('./providers.ts').ProviderId = 'claude',
  tokens?: { input?: number; output?: number },
) {
  const d = today()
  state.spend[d] = spentToday() + usd
  const s = (((state.spendBy ??= {})[d] ??= {})[provider] ??= { usd: 0, input: 0, output: 0, runs: 0 })
  s.usd += usd
  s.input += tokens?.input ?? 0
  s.output += tokens?.output ?? 0
  s.runs++
  save('spend', 'spendBy')
}
/** Tokens only, for a run whose own result line had none (Copilot, filled from its telemetry): no dollars, not another run. */
export function addTokens(provider: import('./providers.ts').ProviderId, tokens: { input?: number; output?: number }) {
  const s = (((state.spendBy ??= {})[today()] ??= {})[provider] ??= { usd: 0, input: 0, output: 0, runs: 0 })
  s.input += tokens.input ?? 0
  s.output += tokens.output ?? 0
  save('spendBy')
}
export const overBudget = () => state.settings.dailyBudgetUsd != null && spentToday() >= state.settings.dailyBudgetUsd
/** What is left of today's budget, in dollars (undefined: no budget is set). */
export const budgetLeft = (): number | undefined =>
  state.settings.dailyBudgetUsd == null ? undefined : Math.max(0, state.settings.dailyBudgetUsd - spentToday())
/**
 * The most one run started now may spend: what is left of the day, and never less than $2 (a run that starts must be
 * able to do something; the day goes over by that at most, where a started run was never stopped at all before).
 * For a run on a conversation of its own (the tools count a conversation's whole cost). No budget: no cap.
 */
export const runCap = (): string[] => {
  const left = budgetLeft()
  return left === undefined ? [] : ['--max-budget-usd', String(Math.round(Math.max(left, 2) * 100) / 100)]
}

// A run that was going when the server stopped (a deploy, a crash) picks up where it left off: its agent session is on
// disk (~/.claude), so it goes back in the queue to continue that session, ahead of newer work (it keeps its queuedAt).
// Explanations and the codebase map keep their caches, so they simply run again. One still queued never started, so
// it just waits on (the queue is pumped at startup); older state marked those interrupted too, and those go back.
export const MAX_CONTINUES = 3 // restarts in a row before a run waits for you instead: a run that keeps dying stops costing
/** A run that had been going this long when the server stopped is not brought back by itself: it is more likely stuck than
 *  working, and a deploy (or any restart) would otherwise revive it again and again. It waits for you instead (Run it again).
 *  RESUME_HOURS changes it; 0 turns the limit off. */
export const resumeLimitMs = () => Number(process.env.RESUME_HOURS ?? 3) * 3600_000
export const tooOldToResume = (run: Pick<Job & ExecRun, 'startedAt' | 'queuedAt'>, now = Date.now()) => {
  const limit = resumeLimitMs()
  const from = Date.parse(run.startedAt ?? run.queuedAt)
  return limit > 0 && Number.isFinite(from) && now - from > limit
}
/**
 * A run that was cut goes on: back in the queue to continue its conversation, or it waits for you (too old, or cut too
 * many times in a row). `cause` and `when`: what cut it, for the event log and its words (a restart, unless said).
 */
export function pickUp(
  entity: 'job' | 'exec',
  id: string,
  runId: string,
  run: Job | ExecRun,
  cause = 'restart',
  when = 'the server restarted',
) {
  const deploy = run.deployStop
  delete run.deployStop
  if (tooOldToResume(run)) {
    run.error = `It had been running for over ${resumeLimitMs() / 3600_000} hours when ${when}, so it was not started again by itself. Run it again to continue.`
    return transition(entity, id, runId, run, 'interrupted', 'too old to resume', { continuing: false } as Partial<
      Job & ExecRun
    >)
  }
  if (deploy)
    return transition(entity, id, runId, run, 'queued', 'restart (deploy)', {
      continuing: true,
      error: undefined,
    } as Partial<Job & ExecRun>)
  if ((run.continued ?? 0) >= MAX_CONTINUES) {
    run.error = `Stopped by ${MAX_CONTINUES} restarts in a row. Run it again to continue.`
    return transition(entity, id, runId, run, 'interrupted', 'restart limit', { continuing: false } as Partial<
      Job & ExecRun
    >)
  }
  return transition(entity, id, runId, run, 'queued', cause, {
    continuing: true,
    continued: (run.continued ?? 0) + 1,
    error: undefined,
  } as Partial<Job & ExecRun>)
}
// what this machine held before it stopped is nobody's now: the leases are let go at once (each restore below, or the
// run's next start, takes a new one) instead of after they run out
jobs.recover(['run'], 'done')
function restore(entity: 'job' | 'exec', id: string, runId: string, run: Job | ExecRun, said: Map<string, LastWord>) {
  // another machine holds this run's lease and beats it: it is working on it, and this one leaves it as loaded
  const held = jobs.byKey('run', runEventKey(entity, id, runId))
  if (held?.state === 'running' && held.owner !== jobs.machine() && (held.leaseUntil ?? 0) > Date.now()) return
  const b = atBoot(run, said.get(runEventKey(entity, id, runId)))
  if (b.how === 'pick-up') return pickUp(entity, id, runId, run)
  if (b.how === 'elsewhere') return // left as loaded: the entry another machine wrote since replaces it (replica.ts), and a change here would win over that
  // ended, and the log has it (said from this machine): the state is set to it, no second event
  if (b.logged) Object.assign(run, { state: b.to, endedAt: run.endedAt ?? b.at, continuing: false })
  else
    transition(entity, id, runId, run, b.to, 'ended before the restart', {
      continuing: false,
      ...(b.to === 'failed' &&
        !run.error && { error: 'It ended just before a restart and its result was not saved. Run it again.' }),
    } as Partial<Job & ExecRun>)
}
const runningNow = () => [
  ...Object.values(state.prs).flatMap((p) =>
    p.job?.state === 'running'
      ? [{ key: `prs/${p.id}`, entity: 'job' as const, id: p.id, runId: p.job.queuedAt, startedAt: p.job.startedAt }]
      : [],
  ),
  ...Object.values(state.execs)
    .filter((r) => r.state === 'running')
    .map((r) => ({
      key: `execs/${r.id}`,
      entity: 'exec' as const,
      id: r.ids.join(' → '),
      runId: r.id,
      startedAt: r.startedAt,
    })),
]
// the runs this copy of the state calls running, as they were loaded: each is looked at once, by the machine that may write
const wereRunning = runningNow()
/**
 * Pick up the runs a restart cut, on the machine that may write the state, and only there. One that starts while
 * another holds the lease has that one's runs in its copy, with their processes behind them: picked up here, each
 * wrote "queued, restart" to the event log (which every machine writes), the holder's next start read that later word
 * from another machine as news on its way (atBoot), and left the run running for ever. A machine that does not know
 * yet (the lease is read after the start) is asked again. True: nothing is left to look at.
 */
export function recoverRuns(): boolean {
  // (a machine that may not write keeps the list and is asked again: the fleet names "another machine" both when one
  // holds the lease and when it does not know yet, so that word can't tell them apart. Asked later, a run the holder's
  // entries have replaced since no longer matches below and is left alone)
  if (!fleet.mayWrite()) return !wereRunning.length
  if (heldOnCopy()) return false // (the newer state may say what became of them)
  // only a run that is really still open is picked up: the event log is asked first (lifecycle.ts atBoot), since this
  // machine's copy of the state may be behind what another machine, or this one just before it stopped, already said
  const said = wereRunning.length ? lastWords() : new Map<string, LastWord>()
  for (const l of wereRunning.splice(0)) {
    const run = l.entity === 'job' ? state.prs[l.id]?.job : state.execs[l.runId]
    // still the run that was loaded (asked late, its entry may have come from the machine that had it)
    if (run?.state === 'running' && run.startedAt === l.startedAt && (l.entity === 'exec' || run.queuedAt === l.runId))
      restore(l.entity, l.id, l.runId, run, said)
  }
  return true
}
recoverRuns()
/** What else was going when the state was last saved, and has nothing behind it here. `among`: only these entries (all). */
function recoverOthers(among?: Set<string>) {
  const ours = <T>(map: string, all: Record<string, T> | undefined) =>
    Object.entries(all ?? {}).filter(([id]) => !among || among.has(`${map}/${id}`))
  for (const [, pr] of ours('prs', state.prs)) {
    if (pr.explain?.state === 'running')
      transition('explain', pr.id, pr.explain.queuedAt, pr.explain, 'queued', 'restart')
  }
  for (const [repo, t] of ours('base', state.base)) {
    if (t.state === 'running') transition('base', repo, t.queuedAt, t, 'queued', 'restart')
  }
  // Design's runs (a PR's capture, a repository's Storybook and map) don't outlive this process: one caught mid-run by
  // a restart says so, so its page offers it again instead of showing it running forever. A queued one starts as usual
  for (const t of [
    ...ours('prs', state.prs).map(([, p]) => p.visuals),
    ...ours('visualsSetup', state.visualsSetup).map(([, t]) => t),
    ...ours('designChats', state.designChats).map(([, t]) => t),
  ]) {
    if (t?.state === 'running')
      Object.assign(t, {
        state: 'failed',
        error: 'A restart interrupted it: start it again (it goes on where it was)',
        endedAt: new Date().toISOString(),
      })
  }
}
recoverOthers()
for (const r of Object.values(state.execs)) {
  delete r.planning // its plan was being made by the server that stopped: nothing would ever say it is in, so it starts without one
  if (r.state === 'interrupted' && !r.startedAt)
    transition('exec', r.ids.join(' → '), r.id, r, 'queued', 'never started')
}
for (const d of Object.values(state.tokenDrafts ?? {})) delete d.busy // a quick answer a restart cut off

// saving never holds the thread: calls within 300ms become one write, off the thread (the file is ~1MB, on the Mac's
// slow file sharing). saveNow() is for shutdown, where waiting is fine.
let pending = false
let writing: Promise<void> = Promise.resolve()
// fenced: another machine holds the lease (it runs Concierge, and this one stops in a moment: fleet.ts), or this
// one just woke from a sleep. Writing now would sync an old state over the newer one: a sync conflict at best.
let fenced = false
const fence = () => {
  const ok = fleet.mayWrite()
  if (!ok && !fenced)
    console.warn(`state: not saved here while ${fleet.elsewhere() ?? 'another machine'} may be running it`)
  fenced = !ok
  return !ok
}
// saves that failed one after the other, and why the last one did
let failing: { n: number; why: string } | undefined
/** How many saves failed one after the other, and why the last one did; undefined once one got through. */
export const failedSaves = () => failing
/**
 * One save: what changed is written, and each entry counts as written only once its write landed (saves.ts commit).
 * One that fails throws, and what it held goes out with the next, whoever asks for it. Returns how many it wrote.
 */
function flush(whole = false): number {
  try {
    const c = saver.changes(Date.now(), whole)
    if (c.length) write(c, (written) => saver.commit(written))
    failing = undefined
    return c.length
  } catch (e) {
    failing = { n: (failing?.n ?? 0) + 1, why: (e as Error).message }
    throw e
  }
}
/**
 * Say an entry changed, by its key ("prs/owner/repo#12", "execs/ab12cd34", "fixes/<id>", or a whole map or value by
 * its name: "settings", "autoStart"), without asking for a save: the next one writes it.
 */
export function touch(...keys: string[]) {
  for (const k of keys) saver.touch(k)
}
/**
 * Save what changed, within a second. With the keys of what the caller changed, only those entries are read (and a
 * late change to an entry that has gone quiet is written at once, not within thirty seconds); with none, every entry
 * that may still be changing is.
 */
export function save(...keys: string[]) {
  if (keys.length) touch(...keys)
  else saver.unnamed()
  schedule()
}
// a busy run saves many times a second: once a second is plenty
function schedule(again = false, after = 1000) {
  if (pending) return
  pending = true
  const timer = setTimeout(() => {
    writing = writing
      .then(async () => {
        pending = false
        if (fence()) return
        const t = performance.now()
        if (flush()) changed = Date.now()
        slow('save state', t)
        if (saver.owes()) schedule(true) // the quiet entries, a slice a second until the round is done
      })
      .catch((e) => {
        console.error('save state:', (e as Error).message)
        // what it held is still to write: tried again though nobody saves, less often while it goes on failing
        schedule(true, Math.min(1000 * 2 ** ((failing?.n ?? 1) - 1), 30_000))
      })
  }, after)
  if (again) timer.unref() // nobody asked for this one: it never keeps the process from ending (saveNow reads everything)
}
export function saveNow() {
  if (fence()) return
  flush(true)
}
let longest: { what: string; ms: number } | undefined // of the jobs timed since the last look at the thread, below
/** Logs work that held the (single) server thread long enough to be felt. */
export const slow = (what: string, t: number) => {
  const ms = performance.now() - t
  if (ms > (longest?.ms ?? 0)) longest = { what, ms }
  if (ms > 150) logSlow(`${what} took ${Math.round(ms)}ms`)
}
/** Do `run`, and log it when it was slow. An async one is timed to its end, what it waited for included. */
export function timed<T>(what: string, run: () => T): T {
  const t = performance.now()
  let later = false
  try {
    const r = run()
    if (!(r instanceof Promise)) return r
    later = true
    return r.finally(() => slow(what, t)) as T
  } finally {
    if (!later) slow(what, t)
  }
}
// also kept in a file that outlives the container (docker logs go with it), written off the thread
const SLOW_LOG = mine(join(STATE_DIR, 'slow.log')) // this machine's own (perMachine.ts)
const logSlow = (line: string) => {
  console.warn(`slow: ${line}`)
  void appendFile(SLOW_LOG, `${new Date().toISOString()} ${line}\n`).catch(() => {})
}
// the thread frozen for over half a second: everything waits behind it, the page included. The longest job timed
// meanwhile is named: when its time is far below the block's, something not timed held the thread
let tick = performance.now()
setInterval(() => {
  const lag = performance.now() - tick - 1000
  if (lag > 500)
    logSlow(
      `server thread blocked ~${Math.round(lag)}ms${longest ? ` (longest timed job: ${longest.what}, ${Math.round(longest.ms)}ms)` : ''}`,
    )
  longest = undefined
  tick = performance.now()
}, 1000).unref()
save()

/**
 * Write these entries now, on the disk itself, not within a second: for a record that must be kept before what it stands for is deleted
 * (a fix, before its mark goes: orchestrator.ts collectFixes). A save like any other (saves.ts), only not put off.
 * False: this machine may not write now, so nothing was kept here.
 */
export function saveFirst(...keys: string[]): boolean {
  touch(...keys)
  if (fence()) return false
  // the save every other one is (flush): what it wrote is marked written, and one that fails counts and is tried again
  try {
    if (flush()) changed = Date.now()
    db.sync() // (also what a save a moment ago wrote: it waited for no disk)
  } catch (e) {
    schedule()
    throw e
  }
  return true
}

// what another machine changed, as replica.ts applies it: the server refreshes what it shows
let onMerged: (keys: string[]) => void = () => {}
export const afterMerge = (f: (keys: string[]) => void) => {
  onMerged = f
}

/** Told which entries were replaced when this machine took the newest state back: what still works for one is stopped. */
export const onTookBack: ((keys: string[]) => void)[] = []
/**
 * The newest state was taken back whole, in the place of the older one this machine ran on; `keys`: the entries that
 * replaced. What they say was going has nothing behind it here: it is picked up as after a restart (recoverRuns, which
 * is asked until it did).
 */
export function tookBack(keys: string[]) {
  for (const f of onTookBack) f(keys)
  const among = new Set(keys),
    running = runningNow()
  // (the leases this machine held when it stopped came back with that state, and a stopped run's is still here: let go
  // as at a start, but for the runs that go on)
  jobs.recover(['run'], 'done')
  for (const r of running) if (!among.has(r.key)) leaseRun(r.entity, r.id, r.runId)
  wereRunning.push(...running.filter((r) => among.has(r.key)))
  recoverOthers(among)
  leftCopy()
  save()
}

/** A rebase of this PR made here and held for Publish: only while GitHub's head is still the one it was made from. */
export const heldRebase = (p: Pick<Pr, 'rebased' | 'headSha'>) =>
  p.rebased && p.rebased.from === p.headSha ? p.rebased : undefined
