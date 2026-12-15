# r33: the right section shows the problem and the fix as a picture, at rest
Read common.md first (same folder). Worktree name n33-case; ports mock 4894, vite 5294, CDP 9394. Captures in /Users/youssef/.claude/jobs/dbf10c43/tmp/s33/.
Files: src/next/work/Pair.tsx, pair.ts, pair.css, pair.test.ts, Picture.tsx if needed, dev/preview/mock.mjs. Do not touch Board.tsx.

The owner on the right column (Intent / Understanding, "the pair"): "the understanding and intent are almost there but I feel like more text is useless, we need something else that is helping us understand the problem and understand how it's solved. I absolutely love the design direction for the right section." After the last round (a Play button that walks a token through the steps) they said: "the understanding and the intent still didn't change even though we talked about this". On their screen the column is still a vertical line of text pills: problem sentence, decision, numbered steps each with a file name, outcome, checks. The Play control is a tiny triangle in the header that nobody finds, and while playing it opens a text card.

So: the change must be visible AT REST, without pressing anything, and it must be a picture, not more sentences. Keep the direction they love (the vertical spine, round marks, soft pills, the decision with its set-aside alternatives, quiet colours).

## What to build
Make the middle of the column (between the decision and the outcome) a small diagram of ONE concrete case going through the change, drawn from data the card already has (points[].example, before, changed, check; see pair.ts and what r30 used; no prompt change):
1. Two tracks side by side on the spine, sharing the same steps: "Before" (dimmed, left or as a ghost line) and "Now". The case enters at the top as a chip with its actual value (e.g. "Mira · seat removed"). On the Before track the line runs until the step where it went wrong and stops in a red ✕ with 2–4 words of what happened ("billed twice"). On the Now track the line continues through every step to a green ✓ with the result value ("€0 this cycle").
2. Each step is a node on the Now track: number, 2–4 word name, and the case's VALUE after that step as a small mono chip (the example, shortened: "count = 5,001", "paused = true"). The file name moves to the hover card that exists today. One line per step.
3. The step where Before and Now diverge is marked: the tracks split there visibly (a fork), so the eye lands on "this is the fix".
4. Checks ("covered by a test" / "not covered") become small marks ON the step they cover (✓ shield / hollow ring with a tip), not separate rows at the bottom. A legend is not needed if the tips say it.
5. When the card has no example values: still draw the two tracks from before/after with the step names only; when it has no "before": one track.
6. Play stays, but as the diagram's own affordance: a clear "Play" pill at the top of the diagram (icon + word), and while it plays the token rides the Now track and each value chip fills in as it passes; NO hover card opens during play. Reduced motion: everything is simply shown.
7. Remove the ambiguous side-by-side ○ ✕ marks from r30.
Must fit the column without scrolling at 1440x900 (column ~340px) in comfortable, dense and compact forms; in compact, values hide before names do. Zero layout shift while playing and on hover (shift.mjs).
Extend the mock so PRs 107, 112, 113 have before + examples + checks, one PR has no examples, one has no before.
## Proof
Captures at rest for each of those PRs at 1440x900 and 2560x1300 dark, 1440 light; 4 frames of Play; shift.mjs output. pair.test.ts covers: divergence step found, values shortened, checks attached to steps, the no-example and no-before forms.
