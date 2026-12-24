# Presence: one grammar for every agent on every page

How an agent shows that it exists, how it stands, and what your look at it does. This is the spec. The rules are code
in `src/next/presence/presence.ts` (pure, with its test); the lab that plays them is `/?gallery=presence` on the dev
server (`src/dev/PresenceLab.tsx`). Nothing here is decided page by page: a page gets these interactions by reading the
module, never by drawing its own.

Status: the model and the lab exist. No page of the app reads the model yet (see "Rollout").

## Why

The parts are there: seats in a strip (`src/next/dock/AgentStrip.tsx`), a front desk that routes words and waits three
seconds before it sends (`dev/overhaul/front-desk.md`), keys between agents (`src/design/shortcuts.ts`). What is
missing is the grammar that makes them one thing: the same event gives the same response on every page, so it is
learnt once.

## What a strip of seats gets wrong

A strip of seats at the foot of the page, a small cursor and a number in each, with a cursor that flies from its seat
to the page, fails in three ways. The design is built on their opposites.

- **A number and a cursor say nothing.** With four agents running, `#102` does not tell you which one to check. An
  agent is named by its **domain and its task**, and nothing else.
- **Fixed seats waste room and go stale.** An agent ends, and its seat is a hole or the others must be moved. A list
  closes up by itself.
- **Travel across the screen is naive.** A change happens **in place**, with a short fade. Nothing flies.

## What we take from Linear, and what is ours

- "Don't compete for attention you haven't earned" and "Structure should be felt not seen"
  ([Behind the latest design refresh](https://linear.app/now/behind-the-latest-design-refresh)). Navigation recedes,
  content stays in focus, fewer separators and icons.
- The process: explore widely first, stress-test the main views, write the behaviour down, ship behind a flag with an
  old/new toggle ([How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui)).
- Their [Agent Interaction Guidelines](https://linear.app/developers/aig) name four states (thinking, waiting for
  input, executing, finished) and say silence leads to uncertainty. They do not define a failed state, how an agent
  tells a person it needs them, or what many agents at once look like. That part is ours to define.

## Five rules

1. **An agent is its domain and its task.** Two short lines: where in the product it is (`Billing`), and what it does
   there (`Publish the invoice fixes`). A dot says how it stands. No number, no icon, no clock, no second sentence.
2. **Who needs you is first.** The list puts a question first, then a failure, then an ending to read; the rest stay
   in the order they came. You never search for the one to check.
3. **Changes happen in place.** A row fades in where it will stay and closes when it ends. The page marks the spot of
   the agent you are on with its edge and a small tag; going to another agent fades one mark out and the other in.
4. **Only work moves.** A dot breathes while its agent works. Waiting for you, finished and failed stand still.
5. **Focus is free; consequences wait.** Going to an agent is at once and changes nothing. What a look does waits
   until you stay, for the one grace of the app: three seconds, the same draining wash as Confirm and routed words
   (`GRACE_MS`).

## The cursor is a pointing device

The cursor stays, with one job: **to point**. It appears when the person is being shown something, a tour of the
Board, a guide through a page, an answer that names a place, and it leaves when that is over (`src/next/cursor/`,
unchanged by this spec). It is never an agent's badge: a cursor that only says "an agent exists" is decoration, and a
row already says it in words. So an agent at work has no cursor; a guide walking you through something does.

## Words

- **row**: an agent's line in the list of agents. Home.
- **domain**: the part of the product an agent is in. **task**: what it does there, a verb and its object.
- **spot**: the place on the page an agent works on or asks about (a box of the Board, a file, a check).
- **front desk**: the chat box with no agent chosen. Words sent there are routed.
- **phase**: how an agent stands. One of eight.
- **look**: what you are on, and since when. It is **settled** when it has lasted the dwell.

## Phases

| phase | reads as | dot | on the page, when you are on it | ends when |
| --- | --- | --- | --- | --- |
| arriving | starting | run, breathing | nothing | a machine has it |
| queued | waiting for a machine | idle, hollow; the row is dimmed | nothing | a machine is free |
| thinking | thinking | run, breathing | nothing | it acts, asks or ends |
| working | working | run, breathing | **its spot is marked** | it thinks, asks or ends |
| asks | waiting for you | wait, still | **the spot it asks about is marked**, in amber | you answer |
| done | finished | ok, still | nothing | you have seen it |
| failed | failed | fail, still | nothing | you retry it or set it aside |
| gone | | | | |

The table is `LOOK` and `placeOf`. Every phase but gone can be stopped and says what ends it (a test).

## Events, and what the screen does

One change in place at most, and one mark at most (`cueOf`).

| what happens | the list | the page |
| --- | --- | --- |
| you send words that start an agent | its row fades in (**appear**) | |
| it starts while the machines are busy | its row, dimmed, a hollow dot | |
| you go to an agent at work | its row is selected | its spot is marked (**show**); the one you left is unmarked (**hide**) |
| it works on the next thing while you are on it | | the mark fades to the next spot (**shift**) |
| it asks | its dot turns amber and its row goes first | marked in amber, if you are on it |
| it finishes or fails | its dot turns green or red; its row joins the ones that need you | unmarked |
| your words reach it | its row answers once, with a wash | |
| you stop it, or it was seen | its row fades and closes; the rows under it move up in one soft step (**leave**) | |

An agent that already stood somewhere when the page opened does not animate: nothing plays on load.

## Your look

- **Going to an agent is instant**: a press on its row, Alt+↓ / ↑, or opening its item. The row is selected, the chat
  box says its domain and task, its spot is marked. Nothing else happens.
- **A wash drains from the row while the look lasts**, and only when staying will do something. When it is gone, the
  look is settled (`settle`). Go elsewhere before that and nothing happened: walking past three agents to reach the
  fourth reads none of them.
- **What a settled look does** (`settledOf`):
  - asks: its question opens in the chat box.
  - done: it has been seen. Its row goes.
  - failed: the reason opens, with its remedy (Retry, Set aside). A failure never leaves because you looked at it.
  - anything at work: nothing, and no wash.
- **The dwell starts again when what there is to read changes**: an agent that finishes while you are on it is not
  gone in the same instant.
- The dwell is three seconds until the lab shows another length is right. The lab offers 0.6, 1.5 and 3.

## Your words

- **To the agent you are on**: they go at once. You chose it (`waitOf('focused')`).
- **At the front desk**: the receipt says where they go and why (`→ Billing · Publish the invoice fixes · Billing is
  named`), the wash drains for the grace, Undo puts the words back in the box, Send now skips the wait. Then the row
  they reach answers once. Words that start an agent become a new row.

## Many agents: no place that is always on screen lists them

A place that is always on screen (the sidebar, the foot of the list) is never an inventory: it would be wrong at
fifteen agents and useless at a hundred. Three things take its place (`src/next/presence/agentRows.ts`,
`AgentSwitch.tsx`):

- **The pulse**: one quiet line where the strip was, `2 need you · 91 working · 4 queued`. It says agents are at work
  and is the way in. The Agents place of the sidebar wears the count of those that wait for you, as the Inbox wears its
  own. The sidebar lists no agent.
- **The switcher** (Alt+A, or a press on the pulse): a dialog over the page you are on. The agents are rows (the task,
  its domain, what it is doing now), the ones that need you first. The arrows walk them, and the pane beside says what
  that agent is doing as facts and counts, never its prose: whether it waits for your input, the skill it follows or
  its own way, the round it is in, its steps this round, how far its plan is, the skills it used and how many times
  (`gaugeOf`, read from its feed). Typing filters. **Esc: you are where you were, nothing
  went anywhere. Enter: you go to that agent.**
- **The Agents page** holds every agent, for browsing.

**Ending an agent** is in the switcher: "End this agent" stops the run of the row you are on, on a second press.

**Working together.** A piece of work can have two agents or more at work on its parts. Its page says so beside the
status ("2 agents together", with who and on which part), and they know it: the one that starts reads it in its prompt,
and each one already at work is told between its steps (`server/work.ts` `teamNote`, `server/app/drivers.ts` `joined`).

Still to come: **watching** an agent, so the ones you follow are first in the switcher.

## A second agent on the same work

One piece of work has one driver (CLAUDE.md). A second agent on it (a side job, a handover) is not a row: it is a
count on the driver's row (`+1`). The list counts pieces of work, so it stays readable with many agents.

## Motion

- Everything arrives the same way: it fades up three pixels over `--dur`, where it will stay. Leaving is a fade over
  `--dur-fast`; a row that leaves also closes its height over `--dur-slow`.
- The page's mark is an edge and a tint that change over `--dur-slow`. An agent at work has no pointer on the page; a
  tour or a guide does (above).
- Reduced motion: nothing fades or breathes; the wash stands still while its time still passes.

## What changes in the app

| today | with presence |
| --- | --- |
| a strip of three seats and "+N", each a cursor and a number | one line of counts, and a switcher that looks over every agent from the page you are on |
| an agent ends and its seat stays empty | its row closes |
| the agent's cursor travels on the page | the spot it works on is marked in place |
| focusing an agent opens its item, and what is there is read at once | focus at once; reading waits for the dwell |
| done and failed runs leave when the run ends | they stay, marked, until seen or set aside |

Where the domain and the task come from is not decided here: the task is the run's own words today (`doing`,
`title`); the domain has no source yet (a label of the ticket, the area of the code, or a word the agent gives).

## To judge in the lab

Open `/?gallery=presence` at your own window size. For each, say keep, change or drop.

1. Domain over task, two lines: is that all a row needs?
2. The order: the ones that need you first. Does a row changing place disturb, or help?
3. The mark on the page: an edge and a tag. Enough, too much, or not needed at all?
4. The dwell: 0.6, 1.5 or 3 seconds, and whether a wash on the row is the right way to show it.
5. Where the list lives in the app: the list column, a panel of the chat box, or a page of its own.

## Rollout

On for everyone, with no flag: the strip of seats is gone. One surface at a time, each with its screens in
`dev/preview/screens.mjs`:

1. Done: the pulse and the switcher with its live pane; the count on the Agents place; held words, the token rate,
   the way back to the front desk and ending an agent, all in the switcher.
2. A source for the domain of a run (today: the server's word if it gives one, else the repository or the team).
3. Watching an agent.
4. The dwell: `attend` / `settle` in `useDesk`, what a settled look opens.
5. The page's mark in place of the travelling cursor (the guide's own tour keeps its pointer).
6. Routed words: the drain on the receipt, the row that answers.
7. The sweep: presence as an axis of `dev/preview/matrix.mjs`, before the flag goes.
