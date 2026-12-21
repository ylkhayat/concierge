# Skills: simpler skills and a Skills page that can analyse, diff and commit

Based on the research in `dev/skills/research.md` (both video transcripts, checked against Anthropic's own guidance). Starts after the overhaul is merged.

## Decided 2026-12-21: Concierge does it, not a hand-made branch
The owner: Concierge should detect what to simplify and moderate committing it, for every skill. So steps 1, 2 and 4 are not done by hand on a branch: they are what the skill health feature (step 6) finds and proposes, per skill, and the owner approves each change in the app, which then commits it. The hand-made `simplify` branch was dropped (its partial sync is kept as a git stash in ~/personal/skills-work/skills).

## 1. One source of truth (first, small)
- Today three copies of the skills disagree: GitHub main, Concierge's clone (12 commits behind) and `~/personal/projects/skills` (which review and revise actually run from).
- Make GitHub `ylkhayat/skills` the only source; point `~/.claude/skills` links and Concierge at it; delete the stale copy after a diff check.
- Commit or drop the uncommitted Storybook/design-docs skills that main refers to but does not have.

## 2. Fix the plain bugs
- simplify-stack-steps: 4 duplicated bullets. explain-change: section cut off mid-thought.
- ship-tickets and revise: no own `git worktree add`, no "merge it in" (Concierge owns worktrees and never merges); attribution marker first, per ai-ethics.
- Removing a skill on the page must stick (today the next fetch restores it).

## 3. Concierge owns the formats, skills own the method
- Move every line Concierge parses out of the skills into Concierge's prompt (as stackSkill.ts already does): ship-tickets outcome lines, STACK done / needs you, PR state lines, HANDOVER, deck-replies/deck-next blocks, crit and @op lines, render.py verdicts, Blueprint shot names, slide word limits.
- A test fails if a skill change removes a contract Concierge still needs.

## 4. Slim the skills (what the videos and Anthropic agree on)
- Cut rules the model follows anyway, step-by-step recipes, emphasis (MUST/NEVER), standing "double-check" and "spawn N agents" orders, repeated phases.
- Keep gotchas, the why behind choices, non-obvious conventions, and exact text for fragile steps.
- One shared voice file instead of the style block copied 3 to 6 times.
- Targets: review-pr + revise + review-exchange from about 21k to about 9k tokens; then ship-tickets, plan-project, explain-change and the design skills. Small one-shot skills stay as they are.

**Status after review (2026-12-21): the 9k target is NOT met.** The mechanical rules cannot slim the big three:
review-pr has no proposal (18k), revise goes 7728 to 7727, review-exchange has none that matters. Real slimming needs
the Analyse pass on each (on demand, model, budget cap $1.5), which was run only on four small skills; the attempt on
the big three hit the 5-hour usage limit. Run `node dev/skills/dogfood.ts --analyse revise,review-exchange,review-pr`
after it resets, then judge each proposal for contracts and gotchas lost before calling this step covered. The page
now says "rules alone barely slim it: Analyse for the real cuts" on such a skill.

## 5. Fewer, broader skills
- Merge by track into stacks, discuss, explain, linear (+ voice): about 26 skills and 68k tokens down to about 13 and 30k.
- method() loads only the section a feature needs.
- review-pr and revise stay separate (different permissions). Fan-out only for large independent work (drive-stack, several PRs); drop the per-PR checker and the thread classifiers.

## 6. Skill health, built into the app for every skill
- Proposals queue: for each skill with findings, Concierge prepares the change (as hunks) and keeps it pending; nothing is committed until the owner approves it on the page. Approved changes are committed one skill per commit (owned) or applied as a local override (acquired).
- Diverged copies: the same skill name reachable from several places (sources, ~/.claude/skills links, stale clones) is a finding, with a proposal to bring the newest content into the owned source and point the rest at it.
- Runs on every skill source added to Concierge, not only ours: on add, on each fetch, and on demand.
- Checks are generic rules, kept in Concierge (not tuned to our repo): over-specific recipes, rules a model follows anyway, emphasis and standing "always" orders, duplicates within and across skills, missing references, contradictions with other skills, conflicts with Concierge (own worktrees, merging, pushing without the gate), cut-off sections, stale facts, size.
- Each finding: the rule, the lines, why it costs, the suggested edit. Cheap checks run without a model; "Analyse" adds a model pass that proposes edits as hunks.
- Skills we own (a source we can push to): accept or reject per hunk, commit to a branch or open a PR, Revert from the page.
- Skills we acquired (third-party sources): read-only report and a health badge. Fix without forking via a local override that Concierge applies when it loads the skill, or fork the skill into our repo with one click. Optionally open an issue on the author's repo with the findings (asks you first).
- Before any skill is used: a warning on high-risk findings (e.g. it tells the agent to merge or push), so a bad skill is caught at install, not after a run.
- After a change: score runs per skill version, and an A/B against a same-length placebo so a cut can be proven harmless.

## 7. Verify
- Run a set of real reviews, revisions and ticket runs on old vs new skills; compare outcome, cost and tokens.
- Re-score after two weeks of use.

## Order and size
Steps 1 to 3 first (about a day, low risk), then 4, then 5 and 6 in parallel, then 7. Each step is its own commit to the skills repo or Concierge, nothing pushed to the skills repo without your look at the diff.
