# API lane notes

## Landed
| | |
|---|---|
| server/index.ts | 5238 lines -> 4831 (after the validation commit); 170 inline routes -> 135 inline |
| server/routes/ | 8 areas -> 12: debug, settings, accounts, machines added (each moved whole, same paths, same order of registration, same behaviour; names Hono sees are unchanged) |
| Write routes with a checked body | 0 -> 13 routes (/exec, /exec/action, /exec/:run/steer, /exec/:run/reply, /prs/:id/reply, /exec/tickets/:id/steer, /pins, /aside, /lane, /auto-start, /settings, /config, /access) |
| Bare setInterval in server/index.ts | 5 -> 1 (the SSE ping of one open stream stays: it is per connection and dies with it); 4 now run through every() |
| every() | no jitter -> each turn waits a random part of 10% of the period (at most 30s) before it runs; `every(name, fn, ms, jitter = 0.1)`, 0 for none |
| Test command | server/routes/*.test.ts joined; shared/ is in tsconfig |

## How the moves were done
A script cut the line ranges out of index.ts, wrote them into server/routes/<area>.ts as `<area>Routes(app, deps)`, kept only the imports the body uses, and left a one-line call where the first range was. What the routes use that is still defined in index.ts is passed in, typed from index.ts itself (`Pick<typeof import('../index.ts'), ...>`; the names are exported there). A `const` defined later in index.ts than the call is passed as a thunk (a bare reference would be read before it exists). tsc caught the one case (alignLater) before it ran.

## Not moved, and why
stacks, ship and prs. `/stacks/*` is one block with stackAdvance, stackView, stackOffers and driveStack, and needs 18 things from index.ts (pr, driveOf, driveKey, treeChain, runOffer, ASK, driverFor, driverOffer, prOffer, liveGo, goBody, GONE, isLive, posting, driveStack, goWith, driverKey ...). Passing 18 names is a worse seam than index.ts is today. The PR routes share these same helpers. The right order is: first move the helpers they share (the driver / offer / go machinery: driveOf, driverFor, liveGo, goWith, runOffer, ... about 900 lines of index.ts) into their own module, which index.ts and the routes both import; then the routes move with two or three dependencies each. That is a change in behaviour-bearing code and wants its own day.

## Validation
Library: valibot 1.5.0 (exact). Chosen over zod 4.6 (6.1 MB unpacked against valibot's 1.9 MB, and it is not split by function) and typebox 0.34 (JSON Schema first: its errors and its `Check` are strict about extra keys unless each object says otherwise). valibot is a Standard Schema, so the choice can be swapped (zod and typebox read that too) without touching the routes: they call `bodyOf(c, Schema)` only.
- The shapes are in shared/api.ts (request bodies only); the page can `import type` them for its own types.
- `bodyOf` (server/routes/validate.ts) does not use @hono/standard-validator on purpose: Hono's validator reads a JSON body only when the request says `content-type: application/json` and otherwise passes `{}`; the routes today read the body whatever it says. The page and any script that posts without that header keep working.
- Loose by design: `looseObject` (an unnamed field passes), fields optional, and where a route already checks a field and words its own error (ids, stacks, note of POST /exec) the schema says `unknown`. What the page sends today is the first test (server/routes/validate.test.ts, bodies copied from src/).
- A wrong shape: 400 `{ error, code: 'invalid' }`, error naming the field. A body that is not JSON, or not an object (an array, null, a string): the same.
- Old and new machines: a request is only ever refused when it was already refused, or would have crashed (a 500) in the route. The page needs nothing: an older server's answers are untouched, and the new codes appear only on a 400 the page already shows as a message.
Left for later: the other ~75 write routes (the rest of /prs/:id/*, /exec/tickets/:id/*, /setup/*, /accounts/*, /providers). The pattern is one schema in shared/api.ts and two lines in the route.

## Storybook frame (item 5): not done
`allow-same-origin` on the live frame (DesignWorkspace.tsx ~961) is what lets the page read the frame's DOM: it reaches in at lines 563 (`contentDocument` for a thumbnail), 743-746 (the Storybook channel on the frame's window, to set args/globals), 846, 855/939 (`snap(contentDocument, marks)` finds the element under each mark), 932 (sets `documentElement.style.zoom`) and 1523. That is seven read sites, not a small change: without the same origin every one of them must become a message. The design, for whoever takes it:
1. The server already serves the frame's `iframe.html` (/api/visuals/sb/...); inject one script there that, on load, resize and `storybook` render events, posts `{ source: 'concierge-frame', rects: [{ sel/mark, x, y, w, h }], size, title }` to `parent` (target origin = the page's), and listens for `{ zoom }`, `{ args }` and `{ globals }` messages (checking `event.source === frame.contentWindow` on the page side and the page's origin on the frame side).
2. The page keeps a `useFrameReport(ref)` hook returning the last report; `snap` takes rects, not a document; the zoom and the channel calls become posts.
3. Then `sandbox="allow-scripts"` alone: the story's code (it is the PR's code) loses the page's cookies, storage and the ability to call /api as the user, which is the point. Until then the frame holds the PR's own code at the page's origin. It is only reached through the tailnet and behind the origin guard, and the other two frames (869, 1534) already have no scripts.
Do it together with the DesignWorkspace owner: it is the same file.

## Proposals (not built)
- Route renames: one pass, with both names answered for a release: `/exec/*` is tickets' runs, `/prs/:id/*` pull requests, `/stacks/*`, plus two odd ones: `/go/retry`, `/handover/new`, `/review/run` (a verb in the path). Proposed: `/runs` stays the history, `/exec` -> `/tickets`, and every write is a noun with a verb in the method. First answer both, then move the page, then, a release later, drop the old.
- DELETE verbs: `app.delete('/accounts/:id')` is the only DELETE route; `POST /worktrees/clean`, `/prs/:id/dismiss`, `/prs/:id/cancel`, `/machines/:name/forget` and `/pins {on:false}` are deletes or cancels with a POST. Moving them means a client that sends DELETE (a worker's proxy to the holder must forward the method: not checked here) and an older server that answers 404 to DELETE: the client would have to retry as POST. Not worth it until the old servers are gone.
- Typing `api()`: `api<K extends keyof Routes>(path: K, body?: Routes[K]['body']): Promise<Routes[K]['answer']>`, with `Routes` built from shared/api.ts (bodies) and the answers' existing exported types (Health, SetupView, HooksView ...). A path with params (`/prs/${id}/reply`) needs a template type: `` `/prs/${string}/reply` ``. Do it route by route, as bodies move to shared/api.ts; `any` stays the default for a path not in `Routes`, so nothing breaks at once.

## Also
- Bare setIntervals outside index.ts are listed in dev/overhaul/handoff/api-to-fleet.md and api-to-sweep.md (not touched, other lanes' files).
- Routes in server/routes/ were not in the test glob; now `server/routes/*.test.ts` is.
