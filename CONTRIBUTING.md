# Contributing to Concierge

Thanks for looking. This is what you need to change something and get it merged.

## Run it

```bash
pnpm install
pnpm dev          # the server and the page, against your own GitHub and Linear (see docs/reference.md)
```

To work on the page without any account or agent, use the preview: a mock server with made-up pull requests and tickets.

```bash
MOCK_PORT=4841 MOCK_LIST=16 node dev/preview/mock.mjs &
MOCK_PORT=4841 PREVIEW_PORT=5241 npx vite --config dev/preview/vite.config.mjs
# http://localhost:5241/review
```

`dev/preview/shot.mjs` takes a screenshot of a page, and `dev/preview/shift.mjs` measures layout shift.

The same mock also runs inside the browser as a static demo, with no server: `pnpm demo:build` writes it to `docs/demo/app/` (not committed; `docs/demo/index.html` is its frame). `node dev/docs/shots.mjs <out dir>` takes screenshots of the mock for the share image (`dev/og/card.html`), so they never show real repositories.

## Where to start

Issues labelled [good first issue](https://github.com/ylkhayat/concierge/labels/good%20first%20issue) are small and say where to look. If none fits, the preview above is a safe place to try a change to a page: it needs no account and no agent. For anything larger, open an issue first so we can agree on the shape.

## Before you open a pull request

```bash
pnpm check        # format check, typecheck, lint, generated icons up to date (pnpm brand --check), tests
pnpm format       # fixes formatting
pnpm verify       # pnpm check, then every screen and generated state of the page in Chrome (verify:ui, verify:sweep)
```

CI runs all of `pnpm verify`, in parallel jobs (`.github/workflows/check.yml`). `pnpm install` also turns on a git hook that runs `pnpm format:check` before each push (`.githooks/pre-push`).

## Where things are

| Folder | What it holds |
|---|---|
| `server/` | The Hono server: `index.ts` puts it together from its parts in `app/` (one module per concern, each with a `start…()` for what it does at start-up), `routes/` holds routes by feature, `runner.ts` starts and follows agent runs (its parts are in `run/`), `store.ts` is the state |
| `shared/` | Types and request shapes used by both sides (`api.ts`) |
| `src/next/` | The desktop app (`NextApp.tsx`): `shell/` the frame and lists, `work/` a pull request's or ticket's page, `inbox/`, `kit/` |
| `src/design/` | The component kit (buttons, dialogs, menus) and the rules its tests enforce |
| `src/components/`, `src/thread/`, `src/settings/` | The views and parts the desktop app is built from (Settings, Skills, Plans, Codebase, …) |
| `src/mobile/` | The phone app (`MobileApp.tsx`), on the same API |
| `dev/preview/` | The mock server and the tools above |
| `docs/` | The public page and the reference |
| `dev/demo/` | The static demo build (`pnpm demo:build`) |

`CLAUDE.md` describes how work moves through the server (runs, fixes, publishing); read it before changing that.

## Rules the tests enforce

- **A write goes through `useAct`** (`src/act.ts`) and shows on its button (`Btn`, `ActBtn`), so every click answers at once.
- **Use the kit** (`src/design/`) for buttons, dialogs and menus. `src/design/design.test.ts` counts hand-made ones, and the counts only go down.
- **A route checks its body** with `bodyOf` and a shape from `shared/api.ts`.
- **Nothing leaves the machine by itself.** Every write to GitHub or Linear passes the publish switch (`server/publish.ts`).
- **No paid model calls in tests or the preview.**

## Proving a flow

A test checks the cases somebody thought of. A flow that failed on sequences nobody wrote down is proved instead: generated cases are played against the real code, and each rule of the flow is asked after every step.

- **The rules** are one `*.rules.ts` beside the code: a named function and one plain sentence per rule. That file is the flow's spec (`server/skillChange.rules.ts`).
- **The proof** is a test that generates with [fast-check](https://fast-check.dev) (`shared/prove.ts`; for sequences of actions, `fc.commands`, as `server/skillChange.model.test.ts` does on real temp git repositories, with only the model and `gh` stood in for).
- **`proofs.json`** lists the proved flows; `server/proofs.test.ts` fails when a listed file has no rules beside it.

```bash
pnpm prove skill-change --runs 300     # a long run, a new seed each time
```

The suite runs each proof with a fixed seed and a small count. A failure is shrunk to its shortest case and prints the line that replays it. Fix the code, then keep the case as a named regression in the proof.

## A layout fault found by chance

`pnpm verify:sweep` shows every state of the app at window sizes it draws at random, so the next run may not look where this one found a fault. A failure prints the command that shows it again. Add what follows `pnpm verify:sweep` in that command to `dev/preview/sweep-cases.mjs`: every run replays it first.

## Style

- Formatting is Prettier's; don't hand-format.
- Comments say why, in plain words.
- One change per pull request, with a test where behaviour changes.
- A page and the server may be on different versions for a moment (several machines deploy one after another): a route accepts the old request before a page sends a new one.
