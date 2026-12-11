# Lane C: Settings, Connections, Onboarding, Load

Landed as 9976535 (one commit on main; the full suite was green on the rebased tree: 844 pass, 1 skipped, 0 fail).

## What changed

- Writes through `useAct` on `Btn` / `ActBtn`, the reason beside the control (`Why`):
  forget machine, mute (Connections), adopt login, review-in choice, AccountSecurity Fix (all were silent);
  GitHub sign in (Machines and Onboarding), install skills, map start/stop, remove workspace, stop watching, add workspace,
  remove connection, bank add/remove/mode, sign-in and finish (Login, Claude, Azure), join approve/deny, rotate key,
  restart, work machine, shared-key save, who may open it, accounts add/remove/send code, update, Load stop / run again /
  clean up / force / auto-clean, Onboarding finish, Continue, clone, key connect.
- Switches and ticks flip first and roll back if the write fails: `Toggle` and `Checks` (src/ui/settings.tsx) do it for every
  caller whose handler returns the promise (clone-on, workspaces, compliance, auto-start...); mute, connection scope/use,
  review-in and auto-clean do it themselves. On a failed flip the reason is a toast (the rows have no room beside them).
- Settings and Onboarding are modal for the keyboard: `src/settings/Shell.tsx` (portal into body, page behind inert, focus in
  and back, aria-modal). Not the kit `Dialog`: that is a card in the middle (46rem at most); these are window-sized layers.
- `Select` in ui/settings.tsx is the kit `Select` (same signature). `Connections.Skeleton` is a thin wrapper over the kit
  `Skeleton` (same `rows` prop, so the other lanes' imports keep working; they can import the kit one and it can go).
- `title=` on a `Button`/`Btn`/`ActBtn` became `tip=` (25 controls); hover-only reveals got a focus variant (machine name pencil,
  the Load ribbon's card); popovers: the Load popover is `w-[min(340px,calc(100vw-1.5rem))]`, the (i) popover `max-w-full`.
- `Settings.tsx` (2430 lines) is split: it keeps `SettingsDialog`, the nav and the re-exports others import
  (`SettingsTab`, `SaveConfig`, `Agents`, `blocked`, `Exec`, `SkillSources`, `skillsFor`, `forgetSkills`, `WorkflowCard`,
  `guessSkill`, the account types). One file per page under `src/settings/`: Accounts (the Agents component, 640 lines with
  its parts), Repos, Skills, Workflows (+ roles), Compliance, Limits (+ spend), Machines (+ access, updates), Appearance, About
  (+ How it works), shared.ts (types and helpers), Shell.tsx. Onboarding imports from them directly.
- `src/settingsIndex.test.ts` now also reads `src/settings/*.tsx` (the page words moved there).

## Numbers (my files; before = a909dcb, after = with src/settings/)

| | before | after |
|---|---|---|
| writes outside useAct (the test's scanner) | 59 | 37 |
| `title=` (includes `<Group title=` props) | 167 | 133 |
| hand-styled `<button>` | 4 | 1 |
| `-[...]` values | 36 | 36 |
| hand `popover=` | 2 | 2 |

The caps in design.test.ts can come down by at least those differences.

## Skipped, and why

- Settings' `Chip` is a one-line wrapper over `PickPill` (src/ui/Pick.tsx, a shared pill that already uses the kit Button and
  Tip); left as it is.
- `popover=` in Load.tsx and ui/settings.tsx (More) is not the kit `Menu`: both are anchored cards of laid-out content, not
  lists; widths are capped to the viewport instead.
- Writes that go through `save` / `saveConfig` (the dialog's helpers: toast on failure) were not all moved onto `useAct`:
  budgets, allowed tools, team pace, role slots, workflow commands, appearance settings. They give their failure as a toast and
  their switches flip optimistically, but a text field or stepper has no pending look. `saveConfig` swallows the error, so
  `ActBtn` around it shows pending and tick but the reason is the toast.
- Onboarding's 364-line function was not split (its steps share a dozen pieces of state).
- `Agents` (286 lines) was moved whole into src/settings/Accounts.tsx, not broken up.
- Test (Agents "Test" button) and sign-in (`signIn`) keep their own busy state: they show a result line, not a tick.

## For the lead

- Lower the design.test.ts caps (numbers above).
- Other lanes can switch `Skeleton` imports from Connections.tsx to the kit one (`lines` instead of `rows`), then the wrapper goes.
- Preview mock gaps found: no answers for /machines/stats, /bank, /connections*, /providers, /load, /worktrees... (the pages sit on
  their placeholders); I used MOCK_FIXTURES for these (not committed). One preview run caught a hooks-order crash in SharedKeys that
  the tests did not (fixed before landing).
