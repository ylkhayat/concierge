# Critique: shorter pass (Review, PR thread, Ship, ticket, Settings, palette, phone)

Screenshots: /Users/youssef/personal/concierge-wt/critic-shots/ (light everywhere; dark for Review/PR and tiles). Mock data (MOCK_LIST=12, MOCK_MS=250) produces garbled titles and a fake "Done (/prs/...)" line; those are mock artefacts and are not counted as findings. Not covered in this pass: Explain, stack, Running, Standup, Skills, Plans, Design, Codebase, Onboarding, shortcut sheet. Layout shift was NOT measured (shift.mjs not run). Keyboard findings come only from the earlier walk's kb-*.png shots.

## Verdict
The structure is right: a ranked list on the left, a thread in the middle, state and the one next action on the right, and the three tiles give a guided reading order. What lets it down is repetition and quiet noise. The same facts are said two or three times on one screen, some states are written for the machine ("Couldn't read what comes next (mock)"), the right rail is mostly empty while the middle is crowded, and the phone app is a plainer product than the desktop. Fix the top ten and it feels like a focused tool instead of a dense dashboard.

## Grades
- Review list (desktop): B. Good grouping and urgency colour; two-line titles with duplicate status signals, and the landing page repeats the list.
- PR thread: B-. Right idea (tiles, composer, next action); crowded centre, truncated tiles, empty right rail.
- Tiles: A- for Intent and Understanding (numbered, plain, sourced); Shipping is the weakest.
- Ship list: B. Clear sections, but empty sections shown, "Todo" on every row, summary cards that duplicate the list.
- Ticket thread: B-. Same layout as PR; the Ticket tab and the card duplicate each other.
- Settings: B. Calm and navigable; "How it works" is a wall of identical four-box rows with "..." placeholders.
- Palette: B. Fast and useful; first row truncated and unexplained, PRs flood the results.
- Phone: C+. Readable and tappable but lists only; no sign of agent state.

## Ranked findings (most damaging first; * = top ten for how the product feels)
1. * PR thread, right rail. "Have the agent review it" shows an amber "Couldn't read what comes next (mock). Read again" and then repeats the heading "Have the agent review it". A person sees an error on first open. Fix: show nothing for a failed forecast (keep Run review as the single action), or one muted "Next step unknown" with Retry on hover; say the heading once. Small. Shot: 02-pr-thread-light.png
2. * PR thread, centre. The thread opens mid-conversation (tail of an answer, a question, three "Worked 20s" rows, a code block) with no sign of what matters. Fix: pin a one-sentence takeaway of the last agent turn above the tiles; fold older turns under "Earlier (4)". Medium. Shot: 02-pr-thread-light.png
3. * Tiles are truncated at the important spot: "UNDERSTANDING Pause keeps ...". The tile is the entry to the reading order yet shows a clipped fragment. Fix: label on one line, the sentence wrapped to two. Small. Shot: 03-pr-shipping-light.png
4. * The right rail is mostly empty on every PR and ticket while the centre is crowded; "Where it stands", "In one minute" and the action card float apart with a blank band. Fix: put the action card directly under "Where it stands" and give the freed height to the composer. Medium. Shot: 02-pr-thread-light.png
5. * Review landing repeats the left list: "Tickets waiting on you 5" and "Agents at work 1" restate the rail, and the greeting reads "Good morning, Me". Fix: keep the purple "Do this first" banner plus one line; drop the two list cards or make them show what the list cannot (blocked reason); fix the name fallback. Medium. Shot: 01-review-light.png
6. * Ship summary cards ("Waiting on you 6 / In progress 2 / Ready 4") duplicate the list's section headers and counts; the area below "Your open PRs" is dead. Fix: replace the cards with the one next action ("AC-200: the agent asked you something"); show checks state on open PRs. Medium. Shot: 12-ship-light.png
7. * Every ticket row says "Todo", even under "In progress" and "Waiting on you", and a priority glyph, a coloured dot and "Asked you on Linear" compete. Fix: one signal per row; show status only when it differs from the group. Small. Shot: 12-ship-light.png
8. * Empty sections "RUNNING 0" and "IN REVIEW 0" take rows between the sections that matter. Fix: hide zero-count sections (skeleton while loading to avoid shift). Small. Shot: 12-ship-light.png
9. * Ticket thread: "The ticket" card shows four lines of ticket text plus "Read the whole ticket" while a "Ticket" tab holds the same text. Fix: two-line summary and drop the link, or drop the tab. Small. Shot: 13-ticket-light.png
10. * Three progress counters for one thing: "Step 1 of 4 · Review" (tile), "Ready for you 1/5" (chip), and the "Have the agent review it" card. Fix: one vocabulary (stage names) in all three, and say what blocks the merge in the badge. Medium. Shot: 03-pr-shipping-light.png
11. A PR row has two status marks (dot on the avatar and a ring at the right) plus the age. Fix: drop the avatar dot. Small. Shot: 01-review-light.png
12. Row titles wrap to two lines and cut mid-phrase, and the diff stat (+34 -8) is shown at list level where nobody acts on it. Fix: one-line titles with the conventional-commit prefix muted; size on hover. Small. Shot: 01-review-light.png
13. The running row has an indeterminate line, a spinner and only the age ("10h"). Fix: "working 4m" counting active time, and an error state when it stalls. Small. Shot: 01-review-light.png
14. Top-bar actions "crit", "Resume", "GitHub" and an unlabeled hidden-eye icon; "crit" and "Resume" are greyed without a reason. Fix: label or remove; put Resume beside Run review when it applies. Small. Shot: 02-pr-thread-light.png
15. Composer placeholder is a two-line sentence with a stray parenthesis. Fix: "Ask an agent about this PR" and "/" and "@" as small hint chips. Small. Shot: 02-pr-thread-light.png
16. "Send to Auto / Ship / Intent / Understanding" is a four-way choice before every message. Fix: a small "Auto" menu; show the lane after sending. Small. Shot: 02-pr-thread-light.png
17. Palette: first result "Go t..." is truncated, so it reads like an action named "Go t"; eight PR rows flood a search for "bill". Fix: "Go to Running" with the hint muted; views first; cap PRs at five plus "n more". Small. Shot: 41-palette-typed-light.png
18. Palette rows show no chord shortcut (g then r). Fix: show the chord at the row's right and highlight the key as it is pressed. Small.
19. Settings "How it works": four near-identical boxes per row (WHEN / RUNS / ON / THEN) with "ON ..." placeholders. Reads as a template. Fix: one sentence per workflow, the pieces behind "Details"; never show "...". Medium. Shot: 300-settings-overview-light.png
20. Settings lands on a read-only explainer; someone who came to change something has to click on. Fix: land on Roles or Limits and make "How it works" the last link of the group. Small. Shot: 300-settings-overview-light.png
21. Phone tickets: each card says "Todo 14 minutes ago", nothing about the agent. Fix: "asked you", "running 3m" in place of "Todo". Small. Shot: m-05-ticket-light.png
22. Phone: the three-dots circle is the only way to Settings and has no label; the tab bar covers the last card (AC-202 half hidden). Fix: pad the list by the bar's height; label the button. Small. Shot: m-05-ticket-light.png
23. Dark: the selected PR row is a faint outline close to hover, and the lilac "Run review" button has weaker text contrast than light. Fix: stronger selected fill; check contrast of the button text. Small. Shot: 03-pr-shipping-dark.png
24. Light: the pink-tinted selected PR row and red-tinted selected ticket row read as an error state. Fix: brand tint for selection, red for failure only. Small. Shots: 02-pr-thread-light.png, 13-ticket-light.png
25. Intent tile: "$0.02" and "Start over" in the header; cost is noise to a reviewer, and "Start over" discards the lane without a visible confirmation. Fix: cost in a footer or tooltip; "Start over" in a menu with an undo toast. Small. Shot: 04-pr-intent-light.png
26. Understanding tile: the approve checklist, the most useful content in the app, is at the bottom behind two screens of text. Fix: surface it first on the right rail with "0 of 3 checked". Medium. Shot: 05-pr-understanding-light.png
27. Keyboard (from kb-04-focusring.png): tabbing the list reaches hover-only row buttons (bookmark, archive, hide) with a focus ring but no key or name shown. Fix: visible labels or key hints on focus; document j/k. Small.
28. Provenance: agent-written text ("In one minute", the answer) carries no mark of authorship or freshness. Fix: "Written by the agent · 4 min ago · at abc123" and an out-of-date state when the head moved. Medium.
29. Footer "synced" / "synced 58 seconds ago" changes wording between views; the update icon at the far right is unlabeled. Fix: show only when stale and as a warning, fixed width. Small. Shots: 01, 12.
30. Left rail: nine icons, only the first three labelled; roles (Dev, PM, Design) share the rail with views, so a new person cannot tell them apart. Fix: roles in a menu at the top; hover labels with the chord. Medium. Shot: 01-review-light.png

## Top ten for the owner
Findings 1 to 10.

## Patterns to adopt (tied to places here)
- One-sentence takeaway at the top of a PR thread (finding 2).
- A status badge that says what blocks the merge, in place of "Ready for you 1/5" (finding 10).
- Honest progress ("worked for X", active time only) on the running row (finding 13).
- Shortcut hints that light up the key pressed, in palette and rows (findings 18, 27).
- Provenance mark on agent text (finding 28).
- Attention-ranked inbox: the Review landing banner already does this; make it the whole landing page (finding 5).
- Queued follow-up message while an agent works: not checked in this pass.
- Linear's changelog was not re-read in this pass; patterns come from the brief's list.

## Leave alone
- Intent and Understanding structure: numbered sections, plain language, source links, checklist.
- The purple "Do this first" banner: one clear next action.
- "Worked 20s · 2 steps · git, Read" step summaries, collapsed by default.
- The grouped list with urgency first (Needs you, Running, Not started).
- Settings' left navigation and its "Find a setting" search.
- The phone's tab bar with counts and the "Needs you / Needs fixing" grouping.
