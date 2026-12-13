# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A desktop dashboard served locally or over the tailnet, with a mobile web view in `src/mobile` for quick decisions away from the desk.)

## Users

Primary: the author, a developer whose working day is reviews requested of them, their own stacked PRs taking feedback, and Linear tickets to ship. Concierge is built around that day first; others are welcome to install and fork it, but the author's workflow decides.

Secondary: other developers in the same situation, and the people behind the two other Roles (Product: plans, epics, roadmaps; Design: the Map of an app), who use the same app through their role.

## Product Purpose

A dashboard on your own machine for AI coding agents. Agents review the PRs you're asked to look at, work through feedback on your PRs, ship your Linear tickets, and help product managers plan. You read and decide; nothing reaches GitHub or Linear until you click.

Success means:
- **Less time per PR.** Reviews and feedback rounds take minutes of attention, not hours.
- **Nothing ships unseen.** Every outward act (a push, a reply, a ticket change) is one the person clicked, and the record shows it.
- **Work moves overnight.** Each item drives itself to ready while the person is away; they come back only to decide and Publish.
- **PMs plan with real data.** Plans are tied to the code, Linear and the compliance profile, not guesses.

## Positioning

It brings the tools already in use together and replaces none of them: reviews still written in crit, Claude Code / Codex / Copilot / Llama still do the work, GitHub and Linear stay the source of truth. What it owns is the drive: every item moves itself to ready on the server, fixes and drafted replies are records Concierge holds (a fix ledger, a reply ledger), and one Publish lands them. Agents never push, post, rebase or merge; Concierge does, once, when the person says so. It runs on the person's own machines (any number, over their tailnet), not a hosted service.

## Operating Context

- Used both ways: a tab open all day beside the editor, glanced at between tasks to see what needs a decision; and dedicated sessions to clear reviews and publish stacks. Plus the phone, for quick decisions when away.
- Sits alongside GitHub, Linear, crit, Claude Code and other agent CLIs, Docker, Tailscale.
- Views on the rail: Review, Ship, Plans, Map, Standup, Running, Settings. Roles: Developer, Product, Design.
- Long-running, asynchronous work: runs, jobs, watches, background work across several machines.

## Capabilities and Constraints

- Stack: React 19 + Vite + Tailwind 4 front end, Hono server on Node, TanStack Query. Design tokens in `src/design/tokens.css`, shapes in `src/design/recipes.css`; components use only token names (a test fails on raw palette colours). `/?gallery=design` shows the system live.
- Terminology is fixed in `src/copy.ts`: Role, View, Workspace, Repository, Ship, Run, Map, Draft, Stop (never "cancel"), Refresh, Set aside. A thing has one name everywhere. Labels are a verb and its object.
- Interaction rules from CLAUDE.md: one clear next action per page, an honest count; every click answers at once on its own control (pending, done, failed with reason); toasts only for errors and what happened elsewhere; loaded slots keep their height and place; a PR's colour comes from records only (orange = decision with options, purple = pending fixes or drafts, green = nothing left).
- Guard rails: a parallel-agent limit, a daily budget ($20 default), allowed tools only, agents never merge.
- Light and dark themes.

## Brand Commitments

- Name: Concierge (formerly "review-deck").
- Voice: plain, short, concrete sentences; says what happened and what to do next; no jargon in what people read ("Ship", not "exec"). Honest about failure: a failed read says so with a way to try again.
- Public landing page: `docs/index.html` (ylkhayat.github.io/concierge).

## Evidence on Hand

- README.md and docs/reference.md describe features truthfully; the landing page in `docs/index.html`.
- No testimonials, usage metrics or customer logos exist; do not invent any.

## Product Principles

1. **The person decides; Concierge acts.** Agents prepare, Concierge publishes once, on a click. Nothing outward without it.
2. **It stops only for a person.** Everything that isn't a decision moves on its own; the page shows the one thing left to do.
3. **Records, not impressions.** State shown comes from facts and ledgers, read fresh each time; never a stored or guessed answer.
4. **Replace nothing.** Fit around the tools already in use; GitHub and Linear stay the source of truth.
5. **Your machines, your data.** Local first, any number of machines, same result on each.
