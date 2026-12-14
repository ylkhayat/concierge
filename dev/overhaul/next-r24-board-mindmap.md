# The Board becomes a mind map of the understanding

## What the owner said (verbatim)
"so how i am thinking about it is different a little the board will be like a mindmap exactly like the mapping of the codebase but it's tracking different terms, to formulate the understanding experience. maybe two toggles, business and technical also. and the pr has the solution over card and connections together, maybe in terms of user stories, like input/process/output, or domain driven design thinking and then we have the formulatioon of the problem and the review can fit in one of these buckets reccursively and it's like a red card point to them with the logo of the people endorsing."

This changes the Board's ORGANISING idea, not its look. Keep: the dotted ground, soft boxes, right-angle connectors, the agent's pointer and its drawing ops, pins, the answer box, the Activity strip and vitals either side, FLIP motion, no scroll, hover moves nothing, no coloured outlines, no nested bordered boxes, few words, kit components, new design only, NO new paid model call. Replace: the fixed components (change / checks / review / questions) as the board's skeleton.

## The model
The board is a MAP OF TERMS, laid out like the codebase map (read src/components/Codebase.tsx and its layout/zoom/expand code first: same interaction grammar: a root, branches, nodes that expand in place to their children, focus by click, the same connector style, the same zoom-to-fit; reuse its layout function if it is importable, else lift it into a shared module both use).
Three regions, read left to right, joined by connectors:
1. **Problem**: how the problem is formulated: the problem statement, who has it, constraints/what to watch, what was set aside (Intent card: `problem`, `watch`, `setAside`, `open`, `within`; the ticket when there is one).
2. **Solution**: the PR as cards AND their connections. Its shape depends on the lens:
   - **Business** lens (domain-driven): bounded contexts as groups, entities inside them, rules attached to entities, the user's journey as an ordered chain actor → step → step, events as small marks (server/domain.ts `Domain {headline, outcome, contexts, entities, rules, journey, events}` from the existing `/prs/:id/domain` and `/exec/tickets/:id/domain` GET). Each node carries its change mark (new / changed / removed / same).
   - **Technical** lens (input → process → output): Input = what it was before / what comes in (Understanding `before`, entry points), Process = the numbered steps with their files (Understanding `points` with `file`, `lines`, `label`; `edges` as connections), Output = what is true after + how it is checked (`changed`, `check`, CI checks as leaves of the check node).
   The chosen approach (Intent `chosen {label, why}`) is the Solution's root card in both lenses.
3. **Outcome**: what gets better and how you'd notice (`outcome`, `check`), and what is next (the agent's offered ways forward as small cards hanging here: reuse what you built or planned for "Next"; the stack, when there is one, is a chain under the Solution root: PR boxes bottom to top, the current one being this map).
Two toggles (kit Tabs, in the board's head, keys `b` / `t` via shortcuts.ts): **Business · Technical**. Switching re-lays the Solution region with FLIP; Problem and Outcome stay put. The choice is remembered per browser. If the Domain has not been generated (it is a paid call the person starts), the Business lens shows the Problem and Outcome regions plus ONE quiet card in the Solution region with the existing "Write it" action (the same POST the Domain sheet uses, same cost wording); never start it yourself. If Understanding is missing, same idea for Technical with its existing start action.

## Review feedback fits INTO the map
Each concern/thread (what you built in 497c4f9: keep its state derivation, updates timeline, progress bar and tests) is no longer a box in a separate Review component: it is a **red card pinned to the node it criticises**, with a short pointer to that node:
- placement is recursive: attach to the most specific node that owns the concern (Technical: the step whose `file`/`lines` contain the thread's path/line; else the file's nearest step; else Process; else the Solution root. Business: the entity/rule whose name or files match (use the same file→node mapping when the Domain names files, else fall back up to the context, then the Solution root); concerns on the PR as a whole → the Solution root; concerns about the approach or the problem statement (no file, mentions the ticket/problem) → the Problem node only when a simple, tested rule says so, otherwise the Solution root). A pure, tested function `attach(concern, map, lens)`; when unsure go UP, never sideways.
- a collapsed node shows the COUNT of unsettled concerns in its subtree as a small red badge (recursive roll-up), so the eye finds where the criticism is before expanding.
- the card: red is the card's small mark/fill tint, NOT an outline; the concern's gist; its state icon; and "the logo of the people endorsing": the avatars of the reviewer who raised it and of everyone who agreed (replied in agreement, reacted 👍/+1, or approved-with-comment on that thread: use what the thread data from 63653b2 already has; if reactions are not in the payload add them as an OPTIONAL field), stacked, max 3 + "+N". Settled concerns lose the red (neutral, dimmed) and fold into the node's "N settled".
- focusing a concern still opens it in the answer lane exactly as built (words, excerpt of the critiqued lines, draft reply, actions).
- approvals: reviewers who approved show as avatars on the Solution root with a green tick mark; "changes requested" as their avatar with the red mark there.

## The agent's drawing still works
Ops (focus/expand/collapse/box/note/link/remove) now address map nodes: keep the op protocol and keys stable where a node still exists (`change`, `checks`, `review`, `questions` keys must keep resolving: map them to the nearest new node so old runs' ops and stored pins do not break; add the new keys to `boardKeys`). Agent notes/boxes attach to a node the same way concerns do.

## Fit and density
1440 and 1920: the whole map visible at rest with depth 2 open (regions → their main nodes), deeper levels on focus; 1100: regions stack two rows; 820: one region at a time with the region tabs. 24 concerns, a 9-PR stack, a Domain with 5 contexts/14 entities and an Understanding with 9 steps must stay legible (roll-ups, not shrinking text below the micro token).

## Prove it
- Tests: `attach` (every fallback level, both lenses), roll-up counts, map building from Intent/Understanding/Domain with fields missing, old op keys resolving, lens switch keeps Problem/Outcome positions.
- Mock: a PR with Domain + Understanding + Intent + 12 threads (some endorsed by 2-3 people) + approvals; one with no Domain; a ticket with no PR.
- Captures you OPEN at 1920/1440/1100/820 dark and 1440/820 light: Business, Technical, a node expanded with its red cards, a concern focused, no-Domain state; into /Users/youssef/.claude/jobs/dbf10c43/tmp/b24/. Put one beside a capture of the codebase map: do they read as the same kind of map?
- shift.mjs: hover every node/card, switch lens, expand/collapse: nothing outside the board moves; no shift on hover (b24/shift.txt).
- typecheck, your tests, design.test.ts. No full suite.
Commit and push in proven steps: (1) the map model + Technical lens replacing the old skeleton, (2) concerns as red cards with roll-up and endorsers, (3) Business lens, (4) next/stack hung on the map. Report under 400 words with proof files, what from r22 was kept/dropped, and what is not done.
