# Presence: one grammar for every agent on every page

How an agent shows that it exists, where it is, how it stands, and what your look at it does. This is the spec. The
rules are code in `src/next/presence/presence.ts` (pure, with its test); the lab that plays them is
`/?gallery=presence` on the dev server (`src/dev/PresenceLab.tsx`). Nothing here is decided page by page: a page gets
these interactions by reading the module, never by drawing its own.

Status: the model and the lab exist. No page of the app reads the model yet (see "Rollout").

## Why

The parts are there: a cursor and a colour per agent (`src/next/cursor/hue.ts`), seats in a strip
(`src/next/dock/AgentStrip.tsx`), a front desk that routes words and waits three seconds before it sends
(`dev/overhaul/front-desk.md`), keys between agents (`src/design/shortcuts.ts`). What is missing is the grammar that
makes them one thing: the same event gives the same response on every page, so it is learnt once.

## What we take from Linear, and what is ours

Linear's own writing gives two rules and a process, and leaves a gap.

- "Don't compete for attention you haven't earned" and "Structure should be felt not seen"
  ([Behind the latest design refresh](https://linear.app/now/behind-the-latest-design-refresh)). Navigation recedes,
  content stays in focus, fewer separators and icons.
- The process: explore widely first, stress-test the main views, write the behaviour down, ship behind a flag with an
  old/new toggle ([How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui)).
- Their [Agent Interaction Guidelines](https://linear.app/developers/aig) name four states (thinking, waiting for
  input, executing, finished) and say silence leads to uncertainty. They do not define a failed state, or how an agent
  tells a person it needs them, or what many agents at once look like.

That gap is where Concierge has its own identity: **an agent is a cursor with a home**. It is born where you spoke, it
lives in a seat, it goes out to the thing it works on only while you are with it, and it comes home.

## Five rules

1. **One thing moves the page.** Only the agent you are on leaves its seat. Every other agent says how it stands in its
   seat. (Already the app's rule: `mayMove` in `src/next/dock/desk.ts`.)
2. **Colour is earned.** An agent's colour shows on its cursor, its seat, the spot it is on, and one edge of the chat
   box while you are on it. Nowhere else. The page keeps its one accent (DESIGN.md, The One Hue Rule).
3. **Only work loops.** A cursor breathes while its agent works. Waiting for you, finished and failed stand still: a
   still amber mark is louder than a moving one in a calm room.
4. **Focus is free; consequences wait.** Going to an agent is at once and changes nothing. What a look does waits until
   you stay.
5. **One grace.** Every wait you can still change your mind in is the same three seconds and the same draining wash:
   Confirm, routed words, the dwell of a look (`GRACE_MS`).

## Words

- **seat**: an agent's place in the strip. Home. It keeps its width and its position for as long as the agent lives.
- **spot**: the place on the page an agent works on or asks about (a box of the Board, a file, a check).
- **front desk**: the chat box with no agent chosen. Its seat is first. Words sent there are routed.
- **phase**: how an agent stands. One of eight.
- **look**: what you are on, and since when. It is **settled** when it has lasted the dwell.

## Phases

| phase | reads as | tone | cursor | when you are on it | ends when |
| --- | --- | --- | --- | --- | --- |
| arriving | starting | run | travels from the chat box to its seat | the same | it reaches its seat |
| queued | waiting for a machine | idle | an outline in its seat, still | in its seat | a machine is free |
| thinking | thinking | run | in its seat, breathing | in its seat | it acts, asks or ends |
| working | working | run | in its seat, breathing | **on its spot**, with its name | it thinks, asks or ends |
| asks | waiting for you | wait | in its seat, still, amber mark | **on the spot it asks about** | you answer |
| done | finished | ok | in its seat, still, green mark | in its seat | you have seen it |
| failed | failed | fail | in its seat, still, red mark | in its seat | you retry it or set it aside |
| gone | | | fades where it is; the seat stays, empty | | |

The table is `LOOK` and `placeOf`. Every phase but gone can be stopped and says what ends it (a test).

## Events, and what the screen does

One move at most and one mark at most for a change (`cueOf`).

| what happens | move | mark | where you see it |
| --- | --- | --- | --- |
| you send words that start an agent | **born**: a cursor leaves the chat box for the first free seat | | strip |
| it starts while the machines are busy | born, then an outline | | strip |
| you go to an agent at work | **out**: its cursor leaves its seat for its spot; the one you left goes **home** | | page, strip, chat box edge |
| it works on the next thing while you are on it | **on**: it goes from spot to spot | | page |
| it asks while you are elsewhere | none | **call**: amber on its seat | strip |
| it asks while you are on it | on, to what it asks about | call | page |
| it finishes | home | **ok** | strip |
| it fails | home | **fail** | strip |
| you stop it, or it was seen | **leave**: it fades where it is | | strip |

An agent that already stood somewhere when the page opened does not move: nothing plays on load.

## Your look

- **Going to an agent is instant**: a press on its seat, Alt+↓ / ↑, or opening its item. The seat fills, the chat box
  takes its name and its colour on one edge, its cursor comes out. Nothing else happens.
- **A wash drains from the seat while the look lasts.** When it is gone, the look is settled (`settle`). Go elsewhere
  before that and nothing happened: walking past three agents to reach the fourth reads none of them.
- **What a settled look does** (`settledOf`):
  - asks: its question opens in the chat box.
  - done: it has been seen. It leaves its seat.
  - failed: the reason opens, with its remedy (Retry, Set aside). A failure never leaves because you looked at it.
  - anything at work: nothing.
- **The dwell starts again when what there is to read changes**: an agent that finishes while you are on it is not
  gone in the same instant.
- The dwell is the grace, three seconds, until the lab shows another length is right. The lab offers 0.6, 1.5 and 3.

## Your words

- **To the agent you are on**: they go at once. You chose it (`waitOf('focused')`).
- **At the front desk**: the receipt says where they go and why (`→ #102 · steering its agent · #102 is named`), the
  wash drains for the grace, Undo puts the words back in the box, Send now skips the wait. Then they travel from the
  box to that seat. Words that start an agent become its cursor.
- **Held words** (the router is unsure) stay at the front desk with an amber mark on its seat, as today.

## A second agent on the same work

One piece of work has one driver (CLAUDE.md). A second agent on it (a side job, a handover) is not a seat: it is a
count under the driver's seat (`+1`), and a row under the driver in the panel. The strip counts pieces of work, so it
stays readable with many agents.

## Motion

- Travel uses `--ease-inout`. A longer way takes longer, between `--dur-slow` and about 700 ms. In the app the move is
  `src/next/cursor/follow.ts` (one follower, a new target bends the move, it never restarts); the lab uses a
  transition, which is enough to judge the choreography and not the feel of an interrupted move.
- Appearing uses `--ease-out`, leaving `--ease-in`, as everywhere.
- Reduced motion: cursors are placed, not moved; nothing breathes; the wash stands still while its time still passes.

## What changes in the app

| today | with presence |
| --- | --- |
| the strip draws a small cursor per seat; the page's cursor is a separate drawing | one cursor per agent, which is in its seat or on the page |
| focusing an agent opens its item at once, and what is there is read at once | focus at once; reading waits for the dwell |
| a routed message's receipt counts seconds in words | the same receipt with the drain, then the words travel to the seat |
| a new agent appears in a seat | it is born from the chat box |
| done and failed runs leave the strip when the run ends | they stay, marked, until seen or set aside |
| side jobs are rows of Running | also a count under their driver's seat |

## To judge in the lab

Open `/?gallery=presence` at your own window size. For each, say keep, change or drop.

1. The dwell: 0.6, 1.5 or 3 seconds. Is one length right for asks, done and failed alike?
2. Should a finished agent leave when seen, or stay until its seat is needed?
3. The name tag beside a cursor on the page: always, or only for a moment after it arrives?
4. The chat box's coloured edge: enough to say who you are on, or does the box need the agent's name larger?
5. Where the strip sits: left of the chat box (as now), or above it as one line with the "to" line.
6. Born from the chat box: does it read as "my words became this agent"?

## Rollout

Behind `localStorage presence = on`, one surface at a time, each with its screens in `dev/preview/screens.mjs` and its
states in `dev/preview/matrix.mjs`:

1. The strip reads `LOOK` and keeps done and failed seats (no motion yet).
2. The dwell: `attend` / `settle` in `useDesk`, the wash on the seat, what a settled look opens.
3. One cursor per agent: the seat's glyph and the page's cursor become one element that travels.
4. Routed words: the drain on the receipt, the travel to the seat, born from the box.
5. The count under a driver's seat.
