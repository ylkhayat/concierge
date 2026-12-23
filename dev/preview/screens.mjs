// Every screen the preview can show, by group: the sweep captures them (sweep.mjs), the invariants assert on them
// (invariants.mjs). A new page or state of a page gets a line here, and both cover it.
const pr = (n) => `/review#acme/app%23${n}`
export const SCREENS = [
  // group, name, path, role
  ['shell', 'inbox', '/', 'developer'],
  ['shell', 'inbox-item', '/inbox#AC-200', 'developer'],
  ['shell', 'work', '/work', 'developer'],
  ['work', 'ticket-200', '/ship#AC-200', 'developer'],
  ['work', 'ticket-202', '/ship#AC-202', 'developer'],
  ['work', 'ticket-207', '/ship#AC-207', 'developer'],
  ['work', 'pr-100', pr(100), 'developer'],
  ['work', 'pr-102', pr(102), 'developer'],
  ['work', 'pr-107', pr(107), 'developer'],
  ['work', 'pr-110', pr(110), 'developer'],
  ['work', 'pr-111', pr(111), 'developer'],
  // the work pages' second slide and their Explain sheet, by URL (?pane= on a PR, ?tpane= on a ticket)
  ['work-more', 'ticket-200-board', '/ship?tpane=board#AC-200', 'developer'],
  ['work-more', 'ticket-200-explain', '/ship?tpane=ticket#AC-200', 'developer'],
  ['work-more', 'pr-102-board', '/review?pane=board#acme/app%23102', 'developer'],
  ['work-more', 'pr-102-explain', '/review?pane=explain#acme/app%23102', 'developer'],
  ['work-more', 'pr-107-board', '/review?pane=board#acme/app%23107', 'developer'],
  ['work-more', 'pr-110-board', '/review?pane=board#acme/app%23110', 'developer'], // a run at work: the pointer's working state
  ['work-more', 'pr-107-explain', '/review?pane=explain#acme/app%23107', 'developer'],
  ['work-more', 'pr-111-board', '/review?pane=board#acme/app%23111', 'developer'],
  ['work-more', 'pr-111-explain', '/review?pane=explain#acme/app%23111', 'developer'],
  // the chat frame in every mode (one box, same place and size; only its tint, label and controls change): the panes of the same page
  ['frame', 'pr-104-activity', '/review#acme/app%23104', 'developer'],
  ['frame', 'pr-104-check', '/review?pane=check#acme/app%23104', 'developer'],
  ['frame', 'pr-107-activity', '/review#acme/app%23107', 'developer'],
  ['frame', 'pr-107-stack', '/review?pane=stack#acme/app%23107', 'developer'],
  ['frame', 'pr-107-domain', '/review?pane=domain#acme/app%23107', 'product'],
  ['frame', 'pr-107-description', '/review?pane=description#acme/app%23107', 'developer'],
  ['frame', 'pr-104-explain', '/review?pane=explain#acme/app%23104', 'developer'],
  ['frame', 'ticket-200-ticket-pane', '/ship?tpane=ticket#AC-200', 'developer'],
  ['frame', 'ticket-200-domain', '/ship?tpane=domain#AC-200', 'product'],
  // the picture of Intent and Understanding beside the Board, in each state (Pair.tsx; the mock's cards by PR number)
  ...[
    [105, 'agent'],
    [112, 'rich'],
    [113, 'small'],
    [114, 'intent-only'],
    [115, 'understanding-only'],
    [102, 'writing'],
    [103, 'stale'],
    [104, 'failed'],
    [107, 'failed-kept'],
    [101, 'none'],
  ].map(([n, what]) => ['pair', `pair-${what}`, `/review?pane=board#acme/app%23${n}`, 'developer']),
  ['views', 'agents', '/running', 'developer'],
  ['views', 'agents-open', '/running#acme%2Fweb%236001', 'developer'],
  ['views', 'agents-many', '/running?mock=many', 'developer'], // the mock answers ~25 runs on ~20 worktrees to a page opened with ?mock=many
  ['views', 'standup', '/standup', 'developer'],
  ['views', 'skills', '/skills', 'developer'],
  // Skills, page by page (the mock's skills by name, its change by id): one skill, one under review (a change waits
  // on it), an organization's (no health: usage and the model's suggestions), a change across skills
  ['views', 'skills-skill', '/skills?skill=review-pr', 'developer'],
  ['views', 'skills-review', '/skills?skill=ship-tickets', 'developer'],
  ['views', 'skills-org', '/skills?skill=release-notes', 'developer'],
  ['views', 'skills-change', '/skills?change=crit1', 'developer'],
  ['views', 'codebase', '/codebase', 'developer'],
  ['views', 'plans', '/plans', 'product'],
  ['views', 'design', '/design', 'design'],
  // Plans, screen by screen (the mock's plans by id)
  ...['p1', 'p2', 'p3', 'i1', 'new', 'idea', 'map'].map((p) => ['plans', `plans-${p}`, `/plans?plan=${p}`, 'product']),
  // Settings, page by page (src/settings; the keys of ?settings=)
  ...[
    'overview',
    'roles',
    'workflows',
    'skills',
    'limits',
    'accounts',
    'spend',
    'compliance',
    'repos',
    'connections',
    'machines',
    'appearance',
    'about',
  ].map((s) => ['settings', `set-${s}`, `/?settings=${s}`, 'developer']),
  // the kit's gallery, a section per capture (src/dev/NextKit.tsx). The layout parts (stack … pattern) stand in boxes
  // of fixed widths there, and the page logs an error when one overflows its box or a Slot moves: `error kit-…` here
  ...[
    'tokens',
    'button',
    'choice',
    'small',
    'rows',
    'states',
    'head',
    'frame',
    'stack',
    'cluster',
    'split',
    'grid',
    'slot',
    'pattern',
  ].map((s) => ['kit', `kit-${s}`, `/?gallery=kit&only=${s}`, 'developer']),
]
