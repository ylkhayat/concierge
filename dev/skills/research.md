# Skills: simpler, fewer, checked (research, 2026-12-21)

Research only. No skill, no code and no repository was changed. Inputs: the two videos, Anthropic's sources, the
skills repo `ylkhayat/skills` (GitHub `main` at `f5586ce`, cloned fresh), and Concierge on `plan-flow` (`2f2372a`).

**Bottom line:**
- The videos point the right way, and Anthropic's own 2026 guidance points the same way, more strongly. Write
  skills as short guides. Keep exact text only where code parses it or a mistake is costly. Remove standing
  orders to delegate and to "verify".
- Concierge already runs one general agent (Claude Code) with one skill per job, which is what the second video
  asks for. The surplus is inside the skills: about 68k tokens across 26 skills. Of that, about 25k tokens load on
  every review run.
- Much of the text is a contract that Concierge's code reads. It is in the wrong place: it belongs in Concierge's
  prompts and schemas, where a skill edit cannot break it.

---

## 1. Transcripts

I got both transcripts with `youtube-transcript-api` (auto captions). yt-dlp was blocked by YouTube's SABR
streaming. Raw files are at `/private/tmp/claude-501/s/037967234050/scratchpad/skills-research/yt/`.

### 1a. "Use AI Like Andrej Karpathy (Habits of the Top 0.2%)" by Eric Tech (3BFMS3Wirq8, 10:40)

**Who is speaking, and how much weight it carries:** a YouTube creator who retells Karpathy's posts and talks.
Karpathy joined Anthropic's pre-training team in May 2026 (TechCrunch). The video says it is "his experiments, not
a rule book" [1:03]. It is a secondary source, and some quotes could not be traced to a primary post (see §2).

**The claims:**
- **Short prompts.** "his prompts are getting shorter and dumber" [2:12]. "Give it too much and you box it in"
  [2:18]. Example: a five-word deploy brief, "update, deploy, secure, harden, optimize" [2:31].
- **Only with strong models and with context.** "he only works like this with Opus 5.5 or better" [2:52]. "From
  a cold start, it does [guess]" [3:04]. Short works because "the model already knows his project" [3:08].
- **Brief it like a coworker.** Say what the task is, what to avoid and what done looks like [3:18]. End with
  "ask me every question you need and show me your plan" [3:22].
- **Show, do not describe.** "One example carries hundreds of small decisions" [3:33].
- **The understanding ladder.** Simplified Technical English, then a diagram, then HTML, then a video [3:41-4:05].
  The skills repo already took this over in commit `f5586ce`.
- **Memory.** "turn every correction into a rule" [4:11]. One folder per area of work [4:27]. Short chats,
  because of context rot (Chroma, 18 models) [4:39].
- **Skills.** "only two of the nine did measurably better" than a placebo [5:11]. "write the smallest fix" from
  your own failures [5:15-5:25].
- **Verification.** Boris Cherny: verification gives "two to three x the quality" [6:09]. "double check your work
  doesn't count. It needs a test it can pass or fail" [6:16].
- **Fan-out.** Parallel subagents. Over 90% of the HackerTube tokens were cheap Sonnet calls [6:28-7:05].
- **Value.** The value is in "The data, the prompt, and your taste" [8:23]. Build your own small evals [8:49].

### 1b. "Anthropic's Engineers Quit Building AI Agents. Do This Instead" by Thomas Smith (Short Zrpo131UXjo, 1:29)

**Who is speaking, and how much weight it carries:** a creator selling prompt packs ("comment playbook"). Low on
its own. It paraphrases the AI Engineer talk "Don't Build Agents, Build Skills Instead" (Barry Zhang and Mahesh
Murag, Anthropic, Dec 2025). The headline "quit building agents" overstates that talk.

**The claims:**
- Do not make "a new agent for each task, then connect them" [0:22]. Instead run "just one agent with a playbook
  for each and every job" [0:32].
- **Playbook.** Have the AI interview you until it can do your job [0:41].
- **Toolbox.** Store every approved script and template, and link it to the playbook "so it never makes the same
  thing from scratch" [0:49-0:59].
- **Proof.** A list of "what done really looks like", which the agent checks itself against [1:02-1:12].
- **When it fails,** "fix the playbook the task actually runs on", not the chat [1:15-1:21].

## 2. Checked against primary sources

**The key source:** Thariq Shihipar (Anthropic), "The new rules of context engineering for Claude 5 generation
models", Jul 2026 (claude.dev/blog). It says:
- "Give Claude rules → Let Claude use judgement"
- "Put it all upfront → Use progressive disclosure"
- "We removed over 80% of Claude Code's system prompt", "with no measurable loss on our coding evaluations"
- Skills are "lightweight guides": "Avoid making them overconstrained, except in highly important areas."

| Claim | Verdict | What Anthropic says |
|---|---|---|
| Short prompts; long numbered steps box the model in | **Partly agree** | The direction is right (the post above; "avoid brittle if-else hardcoded prompts", context engineering, Sep 2025). It is not "always short": the skill guide says "Match the level of specificity to the task's fragility", and low freedom ("run exactly this script") stays right for fragile steps. I found no primary Karpathy post for "box it in" or the Opus 5.5 threshold. |
| Brief like a coworker; show examples | **Agree, with a caveat** | "a brilliant but new employee who lacks context"; explain *why* (prompting best practices). Examples work for format and tone. For tools and exploration, examples "constrain them to a certain exploration space" (Jul 2026). |
| Each correction becomes a rule | **Partly agree** | CLAUDE.md holds "Anything you've had to correct twice". But the Fable 5.2 guide says "delete cautions whose reason no longer holds" and "an instruction that contains 'never' [is treated] as absolute." Rules need pruning. |
| Context rot; keep chats short | **Agree it is real** | Chroma, Jul 2025: "increasingly unreliable as input length grows". Anthropic: "Every new token ... depletes this budget." The 2026 Claude Code guide relaxes "keep chats short" (1M context, compaction), but still advises `/clear` between unrelated tasks. |
| 2 of 9 skills beat a placebo | **Verified** | github.com/simonether/skill-placebo (Sep 30, 2026; Opus 5.5, 450 trials). Only ponytail (−12% cost) and agent-skills (−5%) won, and only on cost. Anthropic's own method matches it: "Run Claude on representative tasks without a Skill. Document specific failures", then "Write minimal instructions", with evals "BEFORE writing extensive documentation". |
| A pass/fail check; "double check" does not count | **Agree** | "Give Claude something it can run that comes back pass or fail" (Claude Code guide). The Opus 5 guide says: "Avoid instructing re-checks it already performs ('double-check your answer')". The "2-3x" figure is widely attributed to Cherny; I did not find the original. |
| Parallel subagents | **Partly; Anthropic urges restraint** | Multi-agent research: +90% on breadth tasks, but ~15x tokens, and a poor fit when agents must share context (most coding). Opus 5: "Delegate to a subagent only for large tasks that are genuinely independent"; "do not use subagents to verify or double-check your own work". Fable 5.2: remove "Standing instructions to delegate" from skills. |
| One general agent plus playbooks, a toolbox and a done list | **Mostly agree; headline overstated** | Agent Skills post (Oct 2025): "Instead of building fragmented, custom-designed agents for each use case". Bundled scripts "are more reliable than generated code". "Building effective agents" still says to start simple, and nobody "quit agents". |

**Rules to apply to the repo**, each with its source:
1. "Default assumption: Claude is already very smart". Of every paragraph, ask whether it justifies its token
   cost (skill authoring best practices).
2. "only write down what Claude can't find on its own" (Claude Code best practices).
3. No CRITICAL or MUST emphasis. It makes Claude over-apply the rule. A rule that can never bend belongs in a hook
   or a deny rule, not in prose.
4. Give a runnable check, not "verify". Remove standing orders to delegate or verify (Opus 5, Fable 5.2).
5. Progressive disclosure: SKILL.md under 500 lines, references one level deep. Bundle scripts for deterministic
   steps.
6. Measure against no skill (and ideally a placebo) before and after each edit.
7. `/doctor prompt-audit` flags instructions written for older models and proposes a diff. Run it on the repo
   first.

## 3. The skills

### 3a. Which copy Concierge uses (fix this before editing anything)

There are three copies of the repo on this machine, and they disagree.

| Copy | What it is | State |
|---|---|---|
| GitHub `ylkhayat/skills` main | the source of truth | `f5586ce`, 26 skills |
| `~/.local/state/concierge/skill-sources/ylkhayat-skills` | Concierge's shallow clone (`sourceClone`, fetched every 10 min) | `ff2ba7a`, **12 commits behind**. It lacks capture-visuals, draw-blueprint, set-up-storybook and the last edits to review-pr, plan-project and drive-stack. Possibly the running server uses another STATE_DIR (Docker); check that. |
| `~/personal/projects/skills` | a separate one-commit history (`26e50f2`, not an ancestor of main) with uncommitted folders | `~/.claude/skills/{review-pr,revise,review-exchange,ai-ethics,linear-*}` are symlinks into it |

`skillFile()` (server/setup.ts:637) prefers `~/.claude/skills` over the source clone. On a native install, review,
revise and the marker therefore run from the stale copy. Its diff against main is review-pr 263 lines, revise
756 lines and review-exchange 132 lines.

The missing storybook skills sit in that stale copy, uncommitted: storybook-architecture, storybook-stories and
design-docs. main references them but does not contain them.

### 3b. Every skill

Sizes are from the main checkout; tokens are about bytes / 4.

**Keep** means it is already lean. **Slim** means cut text. **Merge** means fold into another skill.

| Skill | Feature (track) | Lines / tokens | Over-specific | Real value (keep) | Recommendation |
|---|---|---|---|---|---|
| work-from-concierge | everyRun (base) | 22 / 460 | Long command list (`tsc`, `pnpm lint`, `nx affected`...) | The why: agents starve the machine. Rebase, never merge. Read CI once. | **Keep.** This is the single home for these rules: delete the copies in review-pr, ship-tickets and exec.ts. Consider moving it into Concierge code (like `stackContract`), because swapping the skill would drop machine protection. |
| ai-ethics | all GitHub/Linear posts | 32 / 500 | Bold rules, "No exceptions" | The exact marker strings; one per unit; drafts carry it | **Keep, slim** the bold and emphasis. Concierge's replies.ts adds the marker itself, so the agents need it only for their own posts. |
| brief-ticket | brief (plans) | 11 / 160 | Style list (no em dashes, no bold) repeated in 5 skills | 2-3 sentences, one next step | **Keep.** Move the style line into one shared voice skill (§4). |
| pr-turns | turns (review) | 12 / 160 | Field names repeat the schema | changed / held / dropped | **Keep.** |
| explain-domain | explainDomain | 21 / 330 | Counts ("2 to 5", "3 to 8") | No code words; DDD framing; "an empty list beats a guess" | **Keep**, or merge into `explain`. |
| explain-codebase | explainCodebase | 24 / 360 | Little | How to group libraries into systems; no "apps" mega-system | **Keep.** |
| explain-change | explainChange | 76 / 1385 | Word limits for every field (45, 15, 12, 7, 20 words); the STE block (copied 3x); the "ladder" section stops mid-thought at line 76 | Slides must fit a laptop screen (a real UI limit); `focus`; out-of-scope list | **Slim to about 30 lines.** Move word limits into the JSON schema `description`s in explain.ts (the schema has none today), so any skill keeps the layout. Keep the voice and the why. |
| stack-tour | stackTour | 16 / 260 | Field shapes and word limits | "bottom merges first"; the watch items | **Slim, then merge** into `stacks`. |
| plan-stacks | stacks | 19 / 330 | Little | When tickets share a stack; "prefer more, smaller stacks"; prep | **Keep; merge** into `stacks`. |
| check-stack | stackCheck | 30 / 490 | Little | Only cross-PR issues; "Nothing to report is a good answer"; direction lines | **Keep; merge** into `stacks`. drive-stack already repeats its four questions. |
| simplify-stack-steps | stackPlan | 44 / 870 | **Lines 29-32 repeat lines 25-28 word for word** (a bug). Field names. | Every item lands in exactly one place; steer outranks agents; never invent | **Slim** (delete the copy, cut about 30%), then merge into `stacks`. |
| drive-stack | driveStack | 59 / 1215 | "Claude Code runs up to 20" (also in stackContract); standing fan-out order ("One helper per PR ... all at once"); a checker per PR (a standing verify order) | Think as a group; filter passes (settled / same concern / owner / contradictions / scope); no churn; branches move once | **Slim.** Keep the filter and the no-churn rules. Turn "fan out" and "a checker per PR" into "split across helpers when PRs are independent; a fresh read-only check helps". Opus 5 warns against subagents that double-check. |
| settle-intent | intent (discussion) | 33 / 510 | The STE block (copy 2 of 3) | ADR shape; one sharp question with a recommendation | **Merge** with check-understanding into one `discuss` skill, with the STE block once. |
| check-understanding | understanding | 40 / 600 | The STE block (copy 3 of 3); the proof block (copied in explain-change) | Cite files and lines; check understanding with one question | **Merge** into `discuss`. |
| write-standup | standup (plans) | 32 / 530 | 10 rules restating the template | The template itself (it is an example: show, do not describe); "Only the tickets given" | **Slim**: keep the template, cut the rules to 3. |
| plan-project | plan (plans) | 75 / 1180 | MoSCoW and RICE and horizon on *every* ticket; Agile and Waterfall recipes; "Talking" restates the UI | Ship fast (2-3 weeks, 4 at most); initiatives; debt kept with features; "Angles a plan often misses" | **Slim to about 35 lines.** Keep ship-fast and the angles. Let the model pick the prioritising method unless the PM asks. The `@op` line format is Concierge's (plans.ts:671). Keep it there only. |
| improve-skills | skills (base) | 23 / 300 | Nothing | It is the analyser | **Rewrite** to apply §2's rules: bias to cuts, list contracts that must stay, return a diff (§5). |
| capture-visuals | visuals (design) | 22 / 975 | A Playwright recipe (16px padding, `boundingBox`, ports, URLs); references storybook-stories and storybook-architecture, **which are not on main** | Worktree pool (`concierge-wt`); never push; same state before and after; at most 30 shots; never fake data | **Slim.** Concierge's visuals.ts already states the shot JSON and file names (`SCREEN`, line 301). Keep the outcome, the limits and the pool. Commit the storybook skills it names, or drop those names. |
| draw-blueprint | blueprint | 13 / 700 | Every pixel rule (scale 2, 480px thumbs, 60 marks) in one paragraph per step | The domain / screen / state layout; `after-board-` and `thumb-board-` names (parsed by visuals.ts) | **Slim.** Move the file-name contract to Concierge's prompt and keep the storyline idea. Same missing-skill references. |
| set-up-storybook | storybook | 13 / 620 | Fixed PR title; fixed addon list | Branch `storybook/setup` (draw-blueprint depends on it); build and test as the proof | **Slim**; fix the missing references. |
| ship-tickets | exec (Concierge's default command) | 97 / 1350 | Bash recipe; **conflicts with Concierge**: `git worktree add` (Concierge's rule is the `concierge-wt` pool); "merge it in" (work-from-concierge says never merge the base); outcome lines and "Where a build goes in a Work" are repeated in exec.ts; the `Generated by Claude Code` line goes *last* (ai-ethics says top) | Root cause before change; smallest fix; one failing test; ask on the ticket with a recommended answer, then `Refinement`; two failed tries, stop | **Slim to about 30 lines.** Keep the method. Move worktree, stack and outcome-line rules to exec.ts, which already owns them. |
| review-pr | review (`/review-pr`) | 358 / 5950, plus 7 refs about 12k, plus scripts | Phase tables; a re-statement of the GitHub gate in 3 places; a review checklist the model knows; "CI is not part of this review" repeated from work-from-concierge; fixed fan-out widths (fan-out.md 2.3k tokens) | The network-boundary gate (and its why); `findings.json` + `render.py` as the only renderer (a contract: crit.ts parses `![norm]`, `Norm:`, `Source:`); crit gotchas (`focus_key` null is invisible; out-of-diff line 422s the whole review); the ticket gate; the "No crit (Concierge)" path | **Slim SKILL.md to about 150 lines.** Keep gotchas in references, read on demand. Replace the stream thresholds with "split the reading across helpers when the PR is large". Cut the Phase 2 checklist prose. |
| revise | revise (`/revise`) | 377 / 6260, plus FLEET 1470 | Writes findings as **hand-made badge markdown** (review-pr renders them with `render.py`); generic checklist ("off-by-one, inverted conditions..."); a haiku classifier per 3 threads at six threads or more; `git worktree add` in fix agents; refers to a `commit-with-stack` skill that does not exist | Never rewrite published history; the say → do table (fix ≠ publish); the work-list classes; re-run the repro red then green | **Slim to about 170 lines.** Render with `render.py`. Delete the checklist and the haiku fan-out. Use the pool for worktrees. |
| review-exchange | shared by review-pr and revise | 293 / 5275, plus refs about 9k | Full badge-URL tables (`render.py` already renders them); long essays per badge | Severity ≠ ask; SCOPE / DEAD / NORM are always non-blocking (`render.py` enforces it); logins, never display names; who resolves | **Slim to about 120 lines.** The model writes fields; `render.py` owns the markdown. Concierge parses the verdict badges (github.ts:931), so keep those words. |
| linear-ticket | none (interactive) | 89 / 1440 | Humanizer list (also in 4 other skills); refers to a `/humanizer` skill that is not here | Linear API gotchas: a milestone cannot be cleared; `duplicateOf` before the state; label groups; IDs change on a team move; states by name; Triage vs ready | **Slim**: keep the template and the gotchas, and point to the voice skill. |
| linear-comment | none | 45 / 550 | Repeats the voice rules | Real permalinks at a pushed sha | **Merge** into linear-ticket as one `linear` skill, or keep it short. |

**Duplicates across skills:**
- The STE block appears 3 times (about 1.1k tokens) and the proof block 2 times.
- "No em dashes / no hype / no bold" appears 6 times.
- "Never run typecheck, lint, test suites" appears in 4 places, plus Concierge's exec.ts.
- "Nothing reaches GitHub until told" appears in review-pr, revise, Concierge's config.ts agent instructions and
  stackContract.

### 3c. What Concierge parses (must survive any simplification)

| Contract | Read by | Where it lives today | Should live |
|---|---|---|---|
| `<ID> <branch> <sha> shipped / ready`, `<ID> refined`, `<ID> failed: <why>`, `stack: #a → #b` | exec.ts:152-162, ticketBoard, handover | exec.ts prompt **and** ship-tickets | exec.ts only |
| `STACK done` / `STACK needs you: ...`, `PR #<n>: working / marked / checked / check failed / nothing to change / needs you`, `HANDOVER <ID>:`, `deck-replies` and `deck-next` blocks, `refs/concierge/fix/<branch>`, `concierge-wt` | next.ts, stackSkill.ts, gate.ts, fixes.ts | stackSkill.ts `stackContract` (good) | as is |
| `crit is at http://localhost:<port>` | store.ts `critPort` | config.ts agent instructions | as is |
| `findings.json` fields; render.py output (`![norm]`, `Norm:`, `Source:`, `Align:`, `Deliberate:`; `![blocking]` counts) | crit.ts:72, crit.ts:22, PrDetail | review-pr / review-exchange / render.py | render.py (code), short field list in finding-shape.md |
| Verdict words `fixed`, `already fixed`, `won't fix` in thread replies | github.ts:931 (whose turn) | review-exchange | keep the words; drop the badge URLs from prose |
| `@op {json}` lines | plans.ts:651 | plans.ts prompt | as is |
| JSON schemas (explain, domain, turns, stack tour/plan/check, plan-stacks, improve) | `haiku()` structured output | Concierge; **but the word limits that keep slides on screen live only in the skills** | put limits in the schema `description`s |
| `after-board-<id>.png`, `thumb-board-<id>.png`, screen JSON | visuals.ts:301 | visuals.ts **and** draw-blueprint | visuals.ts |
| Branch `storybook/setup` | draw-blueprint ↔ set-up-storybook | both skills | one of them, or Concierge |

The rule to follow: **Concierge owns the shape, the skill owns the judgement.** stackSkill.ts already works this way.
Extend it to exec (ship-tickets), visuals and explain. Then a short or user-picked skill cannot break a page.

## 4. Agent consolidation

**Concierge's split today:**
- **Agentic runs** (Claude Code sessions with tools): review, revise, exec, drive-stack, visuals, blueprint,
  storybook, plan chat, intent and understanding discussions, explain.
- **One-shot structured calls:** brief, standup, turns, stack tour, stack plan, stack check, business lens,
  stacking, skill reviews.

The one-shot calls are not separate agents: each is one model call with a schema. They need very little skill
text, and most are already lean.

**Where "many agents" really happens** is inside the skills:
- review-pr streams A-D, with fixed widths
- revise's haiku classifiers and FLEET fan-out
- drive-stack's helper and checker per PR
- ship-tickets fan-out in exec.ts

**What follows from the sources:**
1. **Keep fan-out only where the work is independent and large.** That means drive-stack across PRs and FLEET
   across PRs. Write it as permission ("split across helpers when PRs are independent"), not a standing order.
   Drop the haiku thread classifier, the review streams at small widths and the checker-per-PR order.
   Anthropic: ~15x tokens; "Delegate ... only for large tasks that are genuinely independent"; no subagents to
   double-check.
2. **Merge the skills by track. Concierge still picks one skill per feature,** so each feature can point at the
   same name:
   - `stacks` = plan-stacks + check-stack + simplify-stack-steps + stack-tour (drive-stack stays separate: it is an
     agentic run).
   - `discuss` = settle-intent + check-understanding.
   - `explain` = explain-change + explain-domain + explain-codebase + pr-turns.
   - `linear` = linear-ticket + linear-comment.
   - A shared voice (STE, plain words, the ladder, proof) goes once into a new base feature (like everyRun) that
     Concierge appends to people-facing outputs.

   **Trade-off:** method() injects the whole body. A merged skill costs each call the other sections' tokens unless
   method() takes only the heading for that feature. The code change is small: `## <featureKey>` sections plus a
   shared top. Without that change, merge only the voice and the stacks.

   Result: 26 skills → about 13, and roughly 68k → 30k tokens in the repo.
3. **Keep review-pr and revise separate.** The split encodes a permission (never touch someone else's code /
   only touch yours), not a task type. Shrink both, and keep review-exchange as their shared contract.
4. **Concierge's agent defaults may differ by feature (roles.ts slots).** Running everything as one general Claude
   Code agent with a skill is already the case, so there is nothing to consolidate there.

## 5. The Skills page: analyse, review the diff, commit, iterate

**What exists:**
- **Settings > Skills** (src/settings/Skills.tsx): the skill each feature uses (found or missing), the skill
  sources (add or remove; sourceClone is a shallow `--depth 1` clone, `reset --hard` every 10 minutes), the skills
  this setup runs, and the organisation skills with modes.
- **The Skills workspace** (src/components/SkillsWorkspace.tsx, server/skills.ts, routes/skillsAdvice.ts):
  - Scores per skill: finish 40, first try 25, steering 20, refused 15, with a trend.
  - `improveSkill`: one Sonnet call that returns a verdict, up to 5 edits, a token estimate and the **whole
    rewrite**, plus any newSkills.
  - `suggestSkills` for the whole set, and `removeSkill`.
  - Output is **copied to the clipboard only**.
  - skillGuard drops sources and picks that are gone.

**What is missing, and one bug:**
- No diff view. The rewrite is a wall of text.
- No apply, and no commit. The source clone cannot take edits: the reset wipes them.
- No check of contracts.
- No check against a baseline.
- **Bug:** `removeSkill` on a source skill moves the *symlink* from Concierge's folder into
  `~/.claude/skills/.removed`. That writes into the user's ~/.claude, which setup.ts says never happens. The next
  sourceClone then re-links the skill, so the removal does not stick.

**Proposal**, in order of work:
1. **Lint (free, deterministic).** Per skill, report:
   - tokens
   - paragraphs duplicated across skills (shingle hash)
   - references to skills or files that do not exist (`skillRefs()` already parses names)
   - MUST / NEVER / CRITICAL / bold counts
   - known contradictions (`git worktree add` vs `concierge-wt`; merge vs rebase)
   - description over 1024 characters, and missing "when to use"

   Show this as a column in the workspace.
2. **Analyse (one Sonnet call per skill, or one for the set).** Rewrite improve-skills around §2's rules.
   - Give it this run's evidence (it already gets the score, the steers and the errors).
   - Give it **the contract list** (§3c), generated from Concierge's own constants: `stackContract`, exec's
     outcome regexes, `@op`, render.py fields. It may move a contract out but never delete one.
   - Ask for hunks, each tagged: `restates default`, `duplicate of X`, `stale`, `standing delegate/verify`,
     `move to Concierge`, `keep: contract`.
   - Or run `/doctor prompt-audit`, which already proposes diffs, and show its output.
3. **Diff review.** A unified diff per skill, mostly red. Accept or reject each hunk. Show tokens before and after,
   and show the contract check passing.
4. **Commit.** Use a writable full clone at `STATE_DIR/skill-edits/<slug>`, separate from the read-only shallow
   clone. Commit on a branch `skills/simplify-<date>`, push, and open a PR with `gh pr create` (or commit to main
   when the owner asks). Then refetch at once (`installSourceSkills` already resets `fetched`). Gate it with
   `mustChange` like the other routes.
5. **Iterate.** Tag runs with the skill's commit sha, and compare scores before and after per sha. The workspace
   already has the `before` counts. Offer **Revert** (`git revert` on that commit).

   For a stronger test, an "A/B" action re-runs one past review or explain with the old and the new skill, and
   with a same-length placebo, then shows cost, turns and steers. This is the placebo study's method, on our own
   tasks.

## 6. Plan, by priority

1. **Sync first (no content change).**
   - Point `~/.claude/skills/*` at a clone of GitHub main, or remove the symlinks so the source wins.
   - Commit storybook-architecture, storybook-stories and design-docs from `~/personal/projects/skills`, or drop
     the references to them.
   - Find why Concierge's clone sits 12 commits behind.
2. **Fix plain bugs:**
   - simplify-stack-steps duplicate bullets
   - explain-change's cut-off ladder section
   - ship-tickets: `git worktree add`, "merge it in", marker at the bottom
   - revise: `git worktree add`, the missing `commit-with-stack`
   - linear-ticket: the missing `/humanizer`
   - the `removeSkill` symlink bug
3. **Move contracts into Concierge:**
   - exec outcome lines and the Work stack layout into exec.ts
   - visuals file names into visuals.ts
   - explain word limits into the schema descriptions

   After this, the skills can shrink safely.
4. **Slim the three heavy review skills** (review-pr, revise, review-exchange: about 21k → about 9k tokens in
   SKILL.md files), then ship-tickets and plan-project. Keep every gotcha in references; cut checklists, phase
   restatements, emphasis and standing fan-out.
5. **Merge by track:** first the shared voice feature and `stacks`, then `discuss`, `explain` and `linear`.
6. **Build the page:** lint column → analyse with contract list → diff with accept or reject → commit to a branch
   or PR → score per sha and revert. Then the A/B and placebo re-run.
7. **Re-run the workspace scores** after 2 weeks. Keep a cut only if the score and steering did not get worse.
