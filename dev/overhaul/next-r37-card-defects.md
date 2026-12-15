# r37: broken cards on the map, and the sketch diagram's labels
Read common.md first (same folder). Worktree n37-cards; ports mock 4898, vite 5298, CDP 9398. Captures in /Users/youssef/.claude/jobs/dbf10c43/tmp/b37/.
Files: src/next/work/Board.tsx, board.css, mapLayout.ts, mindmap.ts, whiteboard.ts, Flow.tsx, flow.ts, pair.css, their tests, dev/preview/mock.mjs. Do not touch ExplainMap*, ExplainSlide, explainmap.css, NextSteps.tsx, work.css (others are on them).

The owner on a 2560x1300 screen, Board > Technical, Solution > Process open (a real PR): "some of these cards are broken: look how the number is covering, and how the hovering is not over the full card, and the things are not properly placed."
What the screenshot shows, in the Process column (six step cards, each a title line + a mono file name under it):
1. A round count bubble "37" sits ON TOP of a card's title ("brainrunner reads meetingdone [37] s"), hiding its last letters; red thread counts and a grey "1" sit at the right of the title rows at slightly different heights from card to card.
2. Each step card's title row starts ABOVE the card's filled rectangle (the head row straddles the card's top edge), so the fill/hover area covers only the lower part: title half outside, file name inside. Hovering lights only that lower rectangle.
3. The first card ("callintent gives prep") overlaps the "Process" head row above it; small connector ticks between the cards poke into the cards.
4. The Problem column: "Chosen over 3" and "To watch" group heads with child pills indented under a bracket: the bracket lines touch the pills; "Output" column's cards are narrower than their column and "Added the mee…" truncates while there is free room to the right.
5. Cards in one column have different widths for no reason (Process cards 330px, Output 160px, Outcome 235px) while a third of the board on the right is empty.
Find the cause in the layout (the sizes mapLayout gives vs what the DOM renders: the card's rect must be the single source for its fill, its hover area, its head, its pins and its connectors) and fix all of it:
- A card = ONE rectangle. Head row (icon, title, marks, counts) and body (file / sentence / steps / chips) are INSIDE it with the same padding; fill, hover, focus ring and click target are that whole rectangle. Add a test: for every laid-out card, head rect and body rect lie within the card rect; no two sibling cards' rects intersect; a parent's head row and its first child do not intersect.
- Counts and pins: one right-aligned group in the head row, in a fixed order (threads red, then the talk-count bubble, then the child count), vertically centred, reserved width so the title truncates BEFORE them (ellipsis), never under them. The talk-count bubble ("37") is not absolutely placed over text.
- Connectors between stacked steps: in the gap between cards only (gap ≥ 12px), never inside a card.
- Widths: columns share the board's width in proportion to content with sensible minimums (≥ 220px for a card with a file name), so titles get the room that exists before truncating; nothing truncates while there is free board to its right.
- Group brackets: 8px clear of the pills.
Reproduce first: extend the mock so PR 107's Technical > Process has six steps with long titles, file names (one very long: day_prep_cannot_prepare_next_meeting.json), thread counts on three, and a talk count of 37 on one; Problem with "Chosen over 3" (4 children with new/removed marks) and "To watch" (2). Capture before, then after.

## The sketch diagram (right column, Flow.tsx / flow.ts)
On the same screen the derived "sketch" diagram has labels that are whole step titles ("Prepmeetings lists today's meetings", "Brainrunner reads meetingdone calls") centred over arrows and running across the lifelines and each other's arrows; three self-loops stacked at the right edge; actors "Change / MP / Brain runner" (one an unexplained initialism).
- Labels: at most 3 words / ~22 chars in a sketch (drop leading file/function-like word when it repeats the actor, keep the verb + object), each on its own row above its arrow, left-aligned to the arrow's start, never crossing another arrow or label (row height grows instead); full title on click (the step's card).
- Actors in a sketch: the area/folder or file stem in words ("Prompts", "Meeting progress", "Brain runner"), no initials unless the column is under 260px, and then with a tip; never a generic "Change".
- A self-step is drawn on ITS actor's lifeline (not all at the right edge).
- Test: no label rect intersects another label or a non-own arrow at 250, 300, 340px widths with 5–8 messages.
## Proof
Before/after captures at 1440x900, 1920x1080, 2560x1300 dark of Technical > Process and of the sketch (crops at 2x). A hover capture showing the whole card lit. shift.mjs: hover moves nothing. Tests as above. Open every capture at full size.
