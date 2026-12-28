# Front desk: the contract between server and chat box

The chat box with no agent focused is the front desk. A message sent there is routed by the server: to the running agent
that matches (a steer), to a new agent, or it waits at the front desk for the person to redirect it.

## Words
- journey: one agent's work on one target. Its key: `pr:<owner/repo#n>`, `ticket:<ID>`, `stack:<key>`.
  Rule: one journey per PR + ticket + worktree. A PR whose ticket's agent is running belongs to that journey; a stack's
  journey covers its PRs and can pass words to one of them (the existing `to: 'pr' | 'stack'` of POST /exec/tickets/:id/steer).
- ledger: the live list of journeys, built from the runs `/running` already lists (side quests rolled into their parent).
- routed message: what the front desk decided for one message, kept on the server until it is sent.

## GET /api/frontdesk
```ts
type Journey = {
  key: string                      // pr:… | ticket:… | stack:…
  kind: 'pr' | 'ticket' | 'stack'
  id: string                       // the PR id, ticket id or stack key
  label: string                    // "PR #102", "AC-200", "Stack app#103"
  title?: string
  run?: string                     // the live run's key (none: nothing runs, the journey is only a known target)
  state: 'running' | 'queued' | 'asks' | 'idle'
  intent?: string                  // review | revise | implement | explain | ship | plan | other
  doing?: string                   // the run's own words
  since?: string                   // ISO
  members?: string[]               // a stack's PR ids; a ticket's PR ids
  worktree?: string
  machine?: string
  costUsd?: number
  tokensPerMin?: number            // over the last minute; 0 when idle; absent when not known
}
type Routed = {
  id: string
  text: string
  at: string                       // ISO
  verdict: 'steer' | 'start' | 'held' | 'waits' | 'sent' | 'cancelled' | 'failed'
  effect?: 'continues' | 'starts' | 'held' // what sending it does
  target?: { key: string; kind: Journey['kind'] | 'new'; id: string; label: string; part?: string } // part: one PR of a stack; new: work nobody has, id its repository
  run?: string                     // steer: the run it goes to
  intent?: string
  by: 'rule' | 'model' | 'you'
  why: string                      // a few plain words: "PR #102 is named", "its agent is running"
  sendAt?: string                  // steer/start: when the server sends it unless changed (now + GRACE_MS, 3000)
  options?: Routed['target'][]     // held: where it could go, best first (at most 4)
  error?: string                   // failed
  continues?: true                 // start: the work had an agent before, and that one goes on (its session)
  made?: true                      // sent: the target is what was made for these words (new work's ticket)
}
type FrontDesk = {
  ledger: Journey[]
  routed: Routed[]
  rate: { tokensPerMin: number; usdPerHour?: number }
  repos?: string[]                 // where new work can start
}
```
**New work.** An order said from no page that names, matches and points at nothing is new work (`newWork`): its target
is `new:<owner/repo>` (the repository the words name, else the only one; several and none named: held, the
repositories first among its options, and the small model is not asked). Sent, a ticket is made for it in the
repository's tracker and an agent starts (`server/app/newTask.ts`); the message then reads `sent` with the ticket as its
target and `made: true`. With publishing off nothing may leave the machine, so the task is held in Concierge instead
(`server/drafts.ts`: "DRAFT-3", on the board as a ticket, worked like one); publishing it (`POST /api/drafts/:id/publish`,
your click) makes the real ticket, and its runs, its place and its branch go on under that id.
`routed` holds every message still pending or held, and the ones settled in the last 60 s (so the receipt can say "sent").

## POST /api/frontdesk  `{ text, here?: string /* the journey key of the page or selection */, model?: ModelChoice }` → `Routed`
Rules first (pure, tested): a named PR/ticket, an exact match with a running journey, `here` with an imperative. When
the rules are unsure, one small model call through `ask` (server/ask.ts: purpose 'conductor' or 'small', `now: true`,
budget ≤ $0.02) with the ledger and the open PRs/tickets as titles only. When that is unsure too: verdict 'held' with options.
A steer needs intent AND target to match a running journey; otherwise it is a start. The server sends a 'steer'/'start'
at `sendAt` through the code the existing endpoints use (never an HTTP call to itself).

**Words for an agent in the middle of a run wait.** After the grace such a message reads `waits`: it has its target, it
is kept across a restart, and it goes when the run stops (looked at once a second, only on the machine that may write).
`now: true` tells the agent at once: it reads the words between its steps, and its run is not ended. `held` stays what it
was: nobody is sure where the words go. A queued run has not started: it begins with the words, so it `continues`.

## GET /api/frontdesk/to  `?text=&here=&open=1&to=` → `{ to?: Choice, why: string }`
Who gets these words if they are sent now, what sending does and why, for the box to show while the person types: the
rules only, no model, nothing kept. `open=1`: the words are for the item of the page (`here`). `to`: the person chose.
`why` is one whole sentence, shown as it is; with no `to` it says what is missing.
```ts
type Choice = Target & {
  task: string                     // "Revise", "Review", "Ship", "Stack", "New agent"
  name: string                     // "#118", "AC-200", "app#103", "in app"
  title?: string
  state: Journey['state']
  effect: 'continues' | 'starts' | 'held'
  ended?: string                   // ISO: when its last run ended
}
```

## GET /api/frontdesk/choices → `{ now, earlier, fresh, more }` (each `Choice[]`)
Whom the person can pick: agents there now, the ones of the last week that can go on (at most 8), new work, one per
repository, and the other open work for the list's search.

## POST /api/frontdesk/:id  `{ to?: string /* a journey key, optional `part` */, part?: string, cancel?: true, now?: true }` → `Routed`
The person's say: redirect (by: 'you', sends at once, or waits when that agent is in the middle of a run; with `now` it does not wait), cancel within the grace, or send now.

## Client
- `GET /api/frontdesk` is polled with the page's existing cadence for /running (or pushed, if /running is).
- Older server (404): the chat box behaves as today, with no front desk.
