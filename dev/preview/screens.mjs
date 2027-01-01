// Every screen the preview can show, by group: the sweep captures them (sweep.mjs), the invariants assert on them
// (invariants.mjs). A new page or state of a page gets a line here, and both cover it: screens.test.ts reads the
// app's places, panes, Settings pages and the kit's sections from where the app defines them and fails on one with no line.
// A sixth word, 'phone', is a screen of the phone's app: shown at PHONE and at no other size.
// A state only a press opens (a list, a card's notes, a button that failed) has its presses after the role: steps.mjs.
const pr = (n) => `/review#acme/app%23${n}`
// words written in the chat box
const say = (words) => ({ press: '[data-composer]', type: words, inPlace: true })
// words held for an agent that is still working, on whatever page is open (the mock's ?waits=)
const HELD = 'waits=Skip%20the%20slow%20browser%20run%20for%20now.'
// an answer to the nth question of the Domain page, sent, then found on its card with what the card says of it
const answered = (n, words, says = words) => {
  const card = `.dp-ask:nth-child(${n + 1})`
  return [
    { press: `${card} button`, says: 'Answer', inPlace: true },
    say(words),
    { press: '.work-send', inPlace: true },
    { there: `${card} .dp-say`, says: words },
    { there: `${card} .dp-say`, says },
  ]
}
// the phone's app has no address for an open item: its list, the item's row, then the bar that opens the message sheet
export const PHONE = [390, 844]
const sheet = (number, ...steps) => [
  { press: '.ios-tab', says: 'PRs', inPlace: true },
  { press: 'button', says: number, inPlace: true },
  { press: '.ios-chatpill', inPlace: true },
  ...steps,
]
const typed = (words) => ({ press: '.ios-sheet [data-composer]', type: words, inPlace: true })
const phoneFold = (says) => ({ press: '.ios-inbox .ios-group-h', says, inPlace: true })
const phoneArrives = (wait) => [{ wait, still: ['.ios-large', '.ios-head-sub', '.ios-tabbar'] }]
const phoneMenu = { press: '.ios-navbtn', says: 'More', inPlace: true }
export const SCREENS = [
  // group, name, path, role, steps, and the widths it is for where that is not all of them
  ['shell', 'inbox', '/', 'developer'],
  ['shell', 'inbox-item', '/inbox#AC-200', 'developer'],
  ['shell', 'work', '/work', 'developer'],
  // the Inbox on thirty pieces of work (mock/inbox.mjs): the first row focused with what its button will do beside it,
  // a press on its way, gone through and refused, a row set aside with its Undo, the snooze menu, the closed headings
  // unfolded, what is put away, and nothing that needs you
  ['inbox', 'inbox-thirty', '/inbox?mock=inbox', 'developer'],
  [
    'inbox',
    'inbox-preview-threads',
    '/inbox?mock=inbox',
    'developer',
    [{ press: '.wrow-link', says: '#118', inPlace: true }],
  ],
  [
    'inbox',
    'inbox-publish-sure',
    '/inbox?mock=inbox',
    'developer',
    [{ press: '.wrow-act .btn-publish', says: '#121' }],
  ],
  ['inbox', 'inbox-pending', '/inbox?mock=inbox-slow', 'developer', [{ press: '.wact', says: '#119' }]],
  ['inbox', 'inbox-done', '/inbox?mock=inbox', 'developer', [{ press: '.wact', says: '#119' }]],
  ['inbox', 'inbox-failed', '/inbox?mock=inbox-fail', 'developer', [{ press: '.wact', says: '#119', inPlace: true }]],
  [
    'inbox',
    'inbox-set-aside',
    '/inbox?mock=inbox',
    'developer',
    [{ press: '[data-current] button', says: 'Set aside', inPlace: true }],
  ],
  ['inbox', 'inbox-snooze', '/inbox?mock=inbox', 'developer', [{ press: '[data-current] [data-snooze]' }]],
  [
    'inbox',
    'inbox-unfolded',
    '/inbox?mock=inbox',
    'developer',
    [
      { press: '.wgroup-hit', says: 'Working', inPlace: true },
      { press: '.wgroup-hit', says: 'All clear', inPlace: true },
    ],
  ],
  ['inbox', 'inbox-away', '/inbox?mock=inbox-away', 'developer', [{ press: '.inbox-away-hit', inPlace: true }]],
  // nothing needs you while work goes on, one of its headings unfolded, and no work at all (a new install)
  ['inbox', 'inbox-calm', '/inbox?mock=inbox-calm', 'developer'],
  [
    'inbox',
    'inbox-calm-unfolded',
    '/inbox?mock=inbox-calm',
    'developer',
    [{ press: '.wgroup-hit', says: 'Working', inPlace: true }],
  ],
  // what is wrong with Concierge itself is first: a machine that asks to join (approved with a second press), a broken
  // sign-in beside it, and a sign-in alone where nothing of the work needs you
  ['inbox', 'inbox-setup-join', '/inbox?mock=inbox-join', 'developer'],
  [
    'inbox',
    'inbox-setup-join-sure',
    '/inbox?mock=inbox-join',
    'developer',
    [
      { press: '.wrow-act button', says: 'Approve', inPlace: true },
      { there: '.wrow-act button', says: 'Codes match' },
    ],
  ],
  [
    'inbox',
    'inbox-setup-join-in',
    '/inbox?mock=inbox-join',
    'developer',
    [
      { press: '.wrow-act button', says: 'Approve' },
      { press: '.wrow-act button', says: 'Codes match', inPlace: true },
      { there: '.inbox', says: 'No longer waits' },
    ],
  ],
  ['inbox', 'inbox-setup-signin', '/inbox?mock=inbox-signin', 'developer'],
  // the title of its pane opens the place it is put right, though Basic does not list it
  [
    'inbox',
    'inbox-setup-join-open',
    '/inbox?mock=inbox-join',
    'developer',
    [
      { press: '.pv-title', says: 'harbor-mini', inPlace: true },
      { there: 'main', says: 'Who can open it' },
    ],
    [1440],
  ],
  // the two reasons a notification goes out, with whether this browser lets it
  ['settings', 'settings-notifications', '/inbox?settings=appearance', 'developer'],
  ['settings', 'settings-machines-to-know', '/inbox?settings=machines&mock=toknow', 'developer'],
  // a skill held before any run uses it, and one you picked that is gone: said in the Inbox's Skills section
  ['inbox', 'inbox-skill-news', '/inbox?mock=skillnews', 'developer', [{ there: 'li', says: 'is held' }]],
  // a machine that does not answer, a newer version out: a dot on you, why beside it where the rail has names, and the
  // way to put it right in the menu (in a narrow window, which has no rail, in More)
  ['shell', 'rail-account', '/inbox', 'developer', [{ there: '.account-meter', says: 'Personal' }], [2560]],
  ['shell', 'rail-me-dot', '/inbox?mock=down', 'developer', [{ there: '.nav-why', says: 'Machine down' }], [2560]],
  ['shell', 'rail-me-dot-update', '/inbox?mock=behind', 'developer', [{ there: '.nav-why', says: 'Update' }], [2560]],
  [
    'shell',
    'rail-me-menu',
    '/inbox?mock=down',
    'developer',
    [{ press: '.rail button[aria-label*="the theme"]' }, { there: '.menu-item', says: 'mini-server is down' }],
  ],
  [
    'shell',
    'rail-more-dot',
    '/inbox?desktop=1&mock=down',
    'developer',
    [
      { press: '.bottom-bar button', says: 'More' },
      { there: '.menu-item', says: 'mini-server is down' },
    ],
    [390],
  ],
  // Settings says it on the line of Machines
  [
    'settings',
    'settings-machines-word',
    '/inbox?settings=machines&mock=down',
    'developer',
    [{ there: '.row-slot', says: '1 down' }],
  ],
  // back after three hours: one line of what happened, each part the way to its list, closed with one press; and no
  // line when nothing did
  ['inbox', 'inbox-back', '/inbox?mock=inbox-back', 'developer'],
  [
    'inbox',
    'inbox-back-approved',
    '/inbox?mock=inbox-back',
    'developer',
    [
      { press: '.inbox-meanwhile button', says: 'approved', inPlace: true },
      { there: '.inbox-closed [aria-expanded="true"]', says: 'All clear' },
    ],
  ],
  [
    'inbox',
    'inbox-back-closed',
    '/inbox?mock=inbox-back',
    'developer',
    [
      { press: '.inbox-meanwhile button[aria-label="Close"]', inPlace: true },
      { there: '.inbox:not(:has(.inbox-meanwhile)) .wrow' },
    ],
  ],
  [
    'inbox',
    'inbox-back-nothing',
    '/inbox?mock=inbox-backnone',
    'developer',
    [{ there: '.inbox:not(:has(.inbox-meanwhile)) .wrow' }],
  ],
  // an agent that stopped responding needs you: asked what it is doing from its row, and its preview says what that does
  ['inbox', 'inbox-silent', '/inbox?mock=inbox-silent', 'developer'],
  // what broke is told on its own row: a Publish that failed (Ready to publish, with the reason), a stack's pass (Failing)
  ['inbox', 'inbox-broke', '/inbox?mock=inbox-broke', 'developer'],
  [
    'inbox',
    'inbox-silent-ask',
    '/inbox?mock=inbox-silent',
    'developer',
    [
      { press: '.wrow-act button', says: 'Ask it' },
      { there: '.wrow-act button', says: 'Asked' },
    ],
  ],
  // no row of it is chosen for you: Enter presses nothing until an arrow (or a click) puts you on one
  [
    'inbox',
    'inbox-calm-enter',
    '/inbox?mock=inbox-calm',
    'developer',
    [
      { press: '.wgroup-hit', says: 'Working', inPlace: true },
      { key: 'Enter' },
      { there: '.inbox:not(:has([data-current], [data-press="sure"]))' },
      { key: 'ArrowDown' },
      { there: '.inbox [data-current]' },
    ],
  ],
  ['inbox', 'inbox-none', '/inbox?mock=inbox-none', 'developer'],
  // a first visit, the lists on their way: the chat box, the list's name and its foot stand where they will, whether
  // rows come, nothing needs you or there is no work
  ...[
    ['inbox-first', 'inbox-late', '.wrow'],
    ['inbox-first-calm', 'inbox-calmlate', '.inbox-calm-said'],
    ['inbox-first-none', 'inbox-nonelate', '.inbox .state'],
  ].map(([name, mock, wait]) => [
    'inbox',
    name,
    `/inbox?mock=${mock}`,
    'developer',
    [{ wait, still: ['.work-box', '.inbox-head > h1', '.pv'], starts: ['.agent-pulse'] }],
  ]),
  // the shell in a phone's width (a phone itself opens the phone's app), at that width only
  ['inbox', 'inbox-phone', '/inbox?desktop=1&mock=inbox', 'developer', undefined, [390]],
  [
    'inbox',
    'inbox-more-phone',
    '/inbox?desktop=1&mock=inbox',
    'developer',
    [{ press: '.wrow-menu button', says: '#118' }],
    [390],
  ],
  ['inbox', 'inbox-calm-phone', '/inbox?desktop=1&mock=inbox-calm', 'developer', undefined, [390]],
  ['inbox', 'inbox-none-phone', '/inbox?desktop=1&mock=inbox-none', 'developer', undefined, [390]],
  // the phone's own Inbox, its first tab (mobile/InboxTab.tsx): rows, one armed to publish, one refused, its folded
  // headings opened, what is put away, nothing that needs you and no work; the lists arriving late, with its name and
  // the tab bar where they stay; and the menu, with Standup in it and then open
  ...[
    ['', 'inbox'],
    ['-publish-sure', 'inbox', [{ press: '.ios-inbox .btn-publish', says: '#107' }]],
    ['-failed', 'inbox-fail', [{ press: '.ios-inbox .wact', says: '#119', inPlace: true }]],
    ['-unfolded', 'inbox', [phoneFold('Working'), phoneFold('With reviewers'), phoneFold('All clear')]],
    ['-setup', 'inbox-join'],
    ['-setup-signin', 'inbox-signin'],
    ['-silent', 'inbox-silent', [{ there: '.ios-inbox .wact', says: 'Ask it' }]],
    ['-away', 'inbox-away', [phoneFold('Set aside and snoozed')]],
    ['-calm', 'inbox-calm'],
    ['-none', 'inbox-none'],
    ['-first', 'inbox-late', phoneArrives('.ios-inbox .wact')],
    ['-first-calm', 'inbox-calmlate', phoneArrives('.inbox-calm-said')],
    ['-first-none', 'inbox-nonelate', phoneArrives('.ios-inbox > .state')],
    ['-menu', 'inbox', [phoneMenu]],
    ['-standup', 'inbox', [phoneMenu, { press: '.ios-sheet button', says: 'Standup', inPlace: true }]],
  ].map(([name, mock, steps]) => ['inbox', `phone-inbox${name}`, `/inbox?mock=${mock}`, 'developer', steps, 'phone']),
  ['work', 'ticket-200', '/ship#AC-200', 'developer'],
  ['work', 'ticket-202', '/ship#AC-202', 'developer'],
  ['work', 'ticket-207', '/ship#AC-207', 'developer'],
  // a ticket nothing has run on: what starts it stands in the middle of the page
  ['work', 'ticket-203-no-run', '/ship?mock=norun#AC-203', 'developer'],
  // a task held in Concierge while publishing is off (server/drafts.ts): a ticket with no tracker page, and its Publish
  ['work', 'ticket-draft', '/ship?mock=norun#DRAFT-1', 'developer'],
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
  // the Board in focus (your choice: the list put away, the lane a strip)
  ['work-more', 'pr-107-thread', '/review?pane=board&thread=8700#acme/app%23107', 'developer'],
  ['work-more', 'pr-107-board-focus', '/review?pane=board&panefocus=on#acme/app%23107', 'developer'],
  ['work-more', 'ticket-200-board-focus', '/ship?tpane=board&panefocus=on#AC-200', 'developer'],
  ['work-more', 'pr-107-activity-focus', '/review?pane=activity&panefocus=on#acme/app%23107', 'developer'],
  // the Board's pages: a picture's, and turning them with the arrows (the head, the tabs and the chat box stand still)
  ['work-more', 'pr-107-board-picture', '/review?pane=board&page=pause-way&mock=pictures#acme/app%23107', 'developer'],
  [
    'work-more',
    'pr-107-board-turned',
    '/review?pane=board&mock=pictures#acme/app%23107',
    'developer',
    ['ArrowRight', 'ArrowRight', 'ArrowLeft'].map((key) => ({
      key,
      still: '.bp-select, .bp-beside, .work-tabs, .dock .work-box',
    })),
  ],
  ['work-more', 'pr-110-board', '/review?pane=board#acme/app%23110', 'developer'], // a run at work: the pointer's working state
  ['work-more', 'pr-107-explain', '/review?pane=explain#acme/app%23107', 'developer'],
  ['work-more', 'pr-111-board', '/review?pane=board#acme/app%23111', 'developer'],
  ['work-more', 'pr-111-explain', '/review?pane=explain#acme/app%23111', 'developer'],
  ['work-more', 'pr-107-ticket', '/review?pane=ticket#acme/app%23107', 'developer'],
  ['work-more', 'pr-107-turns', '/review?pane=turns#acme/app%23107', 'developer'],
  // the findings of a review, a list under the Board's map (an old link, ?pane=check, opens it): four of them and one
  // dropped; twenty, where the list takes the height and scrolls; with another one chosen; before the map is written;
  // and on the PR whose agent offers ways forward, the lane folded, then open: it has the list's place
  ['work-more', 'pr-104-findings', '/review?pane=check&mock=findings#acme/app%23104', 'developer'],
  ['work-more', 'pr-104-findings-many', '/review?pane=check&mock=findings20#acme/app%23104', 'developer'],
  [
    'work-more',
    'pr-104-findings-chosen',
    '/review?pane=board&mock=findings20#acme/app%23104',
    'developer',
    [{ press: '.fd-row > button', says: 'Nothing tests a seat', inPlace: true }],
  ],
  // k, then x twice: the finding the keys are on is dropped where it stands, and kept again; ↓ goes on to the next
  [
    'work-more',
    'pr-104-findings-keys',
    '/review?pane=board&mock=findingskeys#acme/app%23104',
    'developer',
    [
      { key: 'k', still: '.dock .work-box' },
      { key: 'x', stay: true },
      { there: '.fd-list > li:first-child[data-dropped] .fd-row[data-on]' },
      { key: 'x', stay: true },
      { there: '.fd-list > li:first-child:not([data-dropped]) .fd-row[data-on]' },
      { key: 'ArrowDown', stay: true },
      { there: '.fd-list > li:nth-child(2) .fd-row[data-on]' },
    ],
  ],
  // posting it: the dialog says what goes out as its button does (#104 has one of five dropped)
  [
    'work-more',
    'pr-104-findings-post',
    '/review?pane=board&mock=findings#acme/app%23104',
    'developer',
    [
      { press: 'button', says: 'Post review' },
      { there: 'dialog[open]', says: '4 findings from the review, 1 dropped' },
    ],
  ],
  ['work-more', 'pr-104-findings-no-map', '/review?pane=check#acme/app%23104', 'developer'],
  ['work-more', 'pr-102-findings-ways', '/review?pane=check&mock=check#acme/app%23102', 'developer'],
  ['work-more', 'pr-102-findings-lane', '/review?pane=check&lane=open&mock=check#acme/app%23102', 'developer'],
  // many ways forward with many steps each (seven, up to nine): one row of cards, the steps by kind, the rest in a menu
  ['work-more', 'pr-108-many-ways', '/review?pane=board&lane=open#acme/app%23108', 'developer'],
  ['work-more', 'pr-107-stack-on-board', '/review?pane=stack&under=board&lane=open#acme/app%23107', 'developer'],
  // the thread of an agent's own review: a comment longer than its pane, with headings, a list and code
  ['work-more', 'pr-107-thread-long', '/review?pane=board&thread=8708#acme/app%23107', 'developer'],
  // a box of the map with its notes open as a sheet under it; a card with its notes open in it (where the board
  // has the room, a box that is looked at shows its parts as cards, and the layout makes their notes room), and the note row whose button failed
  [
    'work-more',
    'pr-107-board-pin',
    '/review?pane=board#acme/app%23107',
    'developer',
    [{ press: '.xb-pin button', says: 'Pause on the member' }],
  ],
  [
    'work-more',
    'pr-107-board-notes',
    '/review?pane=board#acme/app%23107',
    'developer',
    [
      { press: '.xb-hit', says: 'Process', inPlace: true },
      { press: '.xb-pin button', says: 'A paused seat keeps', inPlace: true },
    ],
  ],
  [
    'work-more',
    'pr-107-board-notes-failed',
    '/review?pane=board&mock=notefail#acme/app%23107',
    'developer',
    [
      { press: '.xb-hit', says: 'Process', inPlace: true },
      { press: '.xb-pin button', says: 'A paused seat keeps', inPlace: true },
      { press: '.xb-note-foot button', says: 'Ask the agent' },
    ],
  ],
  // the answers an agent listed for its question, open over the page
  [
    'work-more',
    'pr-102-answers',
    '/review#acme/app%23102',
    'developer',
    [{ press: 'button[aria-haspopup=menu]', says: 'Answer' }],
  ],
  // fixes held for Publish on a pull request that conflicts: Publish is its next step and no direction
  // offers it, so the page's own button does; the first press arms it
  [
    'work-more',
    'pr-103-publish-held',
    '/review#acme/app%23103',
    'developer',
    [{ press: '.work-primary button', says: 'Publish' }],
  ],
  // each place with nothing in it (?mock=empty) and, where work is listed, with work that asks nothing of you
  // (?mock=quiet): what it says then is a sentence and never a count that says otherwise (mock/empty.mjs)
  ...[
    ['inbox', '/inbox'],
    ['work', '/work'],
    ['prs', '/review'],
    ['tickets', '/ship'],
    ['agents', '/running'],
    ['standup', '/standup'],
    ['skills', '/skills'],
    ['plans', '/plans', 'product'],
    ['design', '/design', 'design'],
    ['codebase', '/codebase'],
  ].map(([name, path, role = 'developer']) => ['empty', `empty-${name}`, `${path}?mock=empty`, role]),
  ...[
    ['inbox', '/inbox'],
    ['prs', '/review'],
    ['tickets', '/ship'],
    ['agents', '/running'],
  ].map(([name, path]) => ['empty', `quiet-${name}`, `${path}?mock=quiet`, 'developer']),
  // every state of a piece of work, in its list (mock/states.mjs): yours, to review and the tickets, each with an item
  // open; then the list alone
  ['states', 'states-mine', '/review?mock=states#acme/app%23901', 'developer'],
  ['states', 'states-review', '/review?mock=states#acme/app%23931', 'developer'],
  ['states', 'states-tickets', '/ship?mock=states#ST-1', 'developer'],
  ['states', 'states-review-list', '/review?mock=states', 'developer'],
  ['states', 'states-tickets-list', '/ship?mock=states', 'developer'],
  ['states', 'states-inbox', '/inbox?mock=states', 'developer'],
  ['states', 'states-stack', '/review?mock=states#stack:acme/app%23921', 'developer'],
  // Publish, from its press to its answer (PublishButton.tsx): on a pull request, on a stack and on a row
  ...[
    ['pr', '/review?mock=states', '#acme/app%23901', '.work-primary button'],
    ['stack', '/review?mock=states', '#stack:acme/app%23941', '.work-primary button'],
    ['row', '/review?list=mine&mock=states', '', '.wrow-act .btn-publish'],
    ['line', '/review?list=mine&mock=states', '', '.lstack-line .btn-publish'],
  ].flatMap(([on, page, item, press]) => {
    const go = { press, says: on === 'line' ? 'Publish 3 PRs' : 'Publish' }
    return [
      ['publish', `publish-${on}`, `${page}${item}`, 'developer'],
      ['publish', `publish-${on}-armed`, `${page}${item}`, 'developer', [go]],
      // (the state's own word under the header changes with the second press: what it moves there is its news)
      ...['publishing', 'published', 'failed'].map((s) => [
        'publish',
        `publish-${on}-${s}`,
        `${page}-${s}${item}`,
        'developer',
        [go, { ...go, inPlace: true }],
      ]),
    ]
  }),
  // and on the phone: a row of its list, a stack's line there, its page
  ...[
    ['row', '#901'],
    ['line', 'Publish 3 PRs'],
    ['pr', 'Publish', { press: '.ios-face', says: 'Hold the seat', inPlace: true }],
  ].map(([on, says, opens]) => [
    'publish',
    `publish-phone-${on}-armed`,
    '/review?mock=states',
    'developer',
    [
      { press: 'button', says: 'Mine', inPlace: true },
      ...(opens ? [opens] : []),
      { press: opens ? '.pub-row .btn-publish' : '.btn-publish', says },
    ],
    'phone',
  ]),
  // and in the header of its page
  ...[902, 903, 904, 905, 906, 907, 908, 909, 910, 911, 912, 913, 914, 915, 932, 933].map((n) => [
    'states',
    `states-pr-${n}`,
    `/review?mock=states#acme/app%23${n}`,
    'developer',
  ]),
  // what a pane or a settings page says when its read failed (?mock=unread): never empty, never loading for ever
  ['states', 'unread-ticket-activity', '/ship?mock=unread#AC-203', 'developer'],
  ['states', 'unread-pr-activity', '/review?mock=unread#acme/app%23104', 'developer'],
  ['states', 'unread-pr-domain', '/review?pane=board&page=domain&mock=unread#acme/app%23107', 'product'],
  ['states', 'unread-pr-turns', '/review?pane=turns&mock=unread#acme/app%23107', 'developer'],
  ['states', 'unread-settings-skills', '/?settings=skills&mock=unread', 'developer'],
  ['states', 'unread-settings-connections', '/?settings=connections&mock=unread', 'developer'],
  // the chat frame in every mode (one box, same place and size; only its tint, label and controls change): the panes of the same page
  ['frame', 'pr-104-activity', '/review#acme/app%23104', 'developer'],
  ['frame', 'pr-107-activity', '/review#acme/app%23107', 'developer'],
  ['frame', 'pr-107-stack', '/review?pane=stack#acme/app%23107', 'developer'],
  // an old link to the domain's pane opens its page of the Board
  ['frame', 'pr-107-domain', '/review?pane=domain#acme/app%23107', 'product'],
  // the Domain page: nothing to decide; being written; written for an earlier commit; a tour's step on one of its cards;
  // a question about to be answered
  ['frame', 'pr-107-domain-plain', '/review?pane=board&page=domain&mock=domain-plain#acme/app%23107', 'product'],
  ['frame', 'pr-107-domain-writing', '/review?pane=board&page=domain&mock=domain-writing#acme/app%23107', 'product'],
  ['frame', 'pr-107-domain-old', '/review?pane=board&page=domain&mock=domain-old#acme/app%23107', 'design'],
  // reached with →: not written by passing through, and a button writes it; a write that failed, and one over an older one
  [
    'frame',
    'pr-107-domain-passed',
    '/review?pane=board&mock=domain-none#acme/app%23107',
    'developer',
    [
      { key: 'ArrowRight', still: '.dock .work-box' },
      { there: '.dp-lead', says: 'Not written for this commit' },
      { there: '.dp-lead button', says: 'Write it' },
    ],
  ],
  // the page Product lands on, with no page in the address: written by itself, as one asked for by name is
  [
    'frame',
    'pr-107-domain-landed',
    '/review?pane=board&mock=domain-none#acme/app%23107',
    'product',
    [{ there: '.dp-lead', says: 'Writing it in the words of the business' }],
  ],
  [
    'frame',
    'pr-107-domain-failed',
    '/review?pane=board&page=domain&mock=domain-failed#acme/app%23107',
    'product',
    [
      { there: '.dp-lead', says: 'budget is reached' },
      { there: '.dp-lead button', says: 'Try again' },
    ],
  ],
  [
    'frame',
    'pr-107-domain-old-failed',
    '/review?pane=board&page=domain&mock=domain-oldfailed#acme/app%23107',
    'product',
    [{ there: '.dp-lead', says: 'budget is reached' }],
  ],
  ['frame', 'pr-107-domain-tour', '/review?pane=board&replay=job%3Aacme%2Fapp%23107%3A1~0#acme/app%23107', 'product'],
  [
    'frame',
    'pr-107-domain-answer',
    '/review?pane=board&page=domain#acme/app%23107',
    'product',
    [{ press: '.dp-ask button', says: 'Answer' }],
  ],
  // answers given on a card, whatever they sound like and with the agent at work: each stays on its card, which says
  // where it went; on someone else's pull request it is a note, and only that
  [
    'frame',
    'pr-107-domain-answered',
    '/review?pane=board&page=domain&mock=domain-busy#acme/app%23107',
    'product',
    [...answered(0, 'Is it for trial accounts too?'), ...answered(1, 'Fix AC-200 first.')],
  ],
  [
    'frame',
    'pr-104-domain-note',
    '/review?pane=board&page=domain#acme/app%23104',
    'product',
    answered(0, 'Is it for trial accounts too?', 'Kept as a note'),
  ],
  ['frame', 'pr-107-description', '/review?pane=description#acme/app%23107', 'developer'],
  ['frame', 'pr-104-explain', '/review?pane=explain#acme/app%23104', 'developer'],
  ['frame', 'ticket-200-ticket-pane', '/ship?tpane=ticket#AC-200', 'developer'],
  ['frame', 'ticket-200-domain', '/ship?tpane=board&page=domain#AC-200', 'product'],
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
  // the agents (presence/AgentSwitch.tsx): the one line at the foot of the list, with a hundred agents, and the look over
  // them open (?switch=open), on a work page and on a page with no list column
  ['frame', 'presence-pulse', '/review?desk=100#acme/app%23102', 'developer'],
  ['frame', 'presence-switch', '/review?desk=100&switch=open#acme/app%23102', 'developer'],
  ['frame', 'agents-switch', '/review?switch=open#acme/app%23102', 'developer'],
  ['frame', 'agents-switch-skills', '/skills?switch=open', 'developer'],
  // the presence lab (src/dev/PresenceLab.tsx, dev/overhaul/presence.md): at the front desk, and on an agent that asks
  ['frame', 'presence-lab', '/?gallery=presence', 'developer'],
  ['frame', 'presence-lab-on', '/?gallery=presence&on=Billing', 'developer'],
  // a guide walking the page beside an agent that waits for an answer (?desk=2: two agents, the open one asks;
  // ?guide=<words>: ChatDock.tsx starts it and holds it at its first step), and the look over the agents open on it
  [
    'frame',
    'guide-beside-agent',
    '/review?desk=2&guide=guide%20me%20through%20this%20pull%20request#acme/app%23102',
    'developer',
  ],
  [
    'frame',
    'guide-beside-agent-switch',
    '/review?desk=2&switch=open&guide=guide%20me%20through%20this%20pull%20request#acme/app%23102',
    'developer',
  ],
  // new work said in the chat, about to become a ticket with an agent on it (the receipt: where, Undo, Change), and
  // new work with no repository named: asked which (?routed=<words>: the mock keeps them decided and not yet sent)
  [
    'frame',
    'new-task-receipt',
    '/inbox?desk=3&routed=new%20task%20in%20app%3A%20fix%20the%20flaky%20login%20test',
    'developer',
  ],
  // words for work whose agent is idle: it is continued, and the receipt says so
  ['frame', 'continue-receipt', '/inbox?desk=3&routed=look%20at%20PR%20101%20again', 'developer'],
  ['frame', 'new-task-which', '/inbox?desk=3&routed=new%20task%3A%20fix%20the%20flaky%20login%20test', 'developer'],
  // words for other work typed with an item open: the front desk's receipt in the note line, the page where it was
  // (?routed=<words>: the mock keeps them decided and not yet sent)
  [
    'frame',
    'routed-item-open',
    '/review?routed=rebase%20PR%20104%20and%20fix%20the%20test#acme/app%23102',
    'developer',
  ],
  // the chat box's To line (src/next/dock/ToLine.tsx): who gets the words and what that does. Its three effects, on the
  // pull requests of the made-up agents (#102 asks, #110 works) and with nothing open; the list of whom else it can be
  ['frame', 'to-continues', '/review#acme/app%23102', 'developer', [say('Keep it, but only under 700 px wide.')]],
  ['frame', 'to-starts', '/inbox', 'developer', [say('Add a print view for the gate pass in the app')]],
  ['frame', 'to-held', '/review#acme/app%23110', 'developer', [say('Skip the slow browser run for now.')]],
  ['frame', 'to-ticket', '/ship#AC-201', 'developer', [say('Use the new date field instead.')]],
  ['frame', 'to-agents-page', '/running', 'developer', [say('Rebase PR 104 and run its tests again')]],
  ['frame', 'to-list', '/review#acme/app%23102', 'developer', [{ press: '.to-chip' }]],
  // Send's own answers: on its way, refused with the words kept, held until the agent stops (the line over the box)
  [
    'frame',
    'send-sending',
    '/review?send=hangs#acme/app%23102',
    'developer',
    [say('Keep it, but only under 700 px wide.'), { press: '.work-send', inPlace: true }],
  ],
  [
    'frame',
    'send-failed',
    '/review?send=fails#acme/app%23102',
    'developer',
    [say('Keep it, but only under 700 px wide.'), { press: '.work-send', inPlace: true }],
  ],
  ['frame', 'send-held', '/review?waits=Skip%20the%20slow%20browser%20run%20for%20now.#acme/app%23110', 'developer'],
  // the same line in the phone's message sheet (NextSteps.tsx): at rest, held with the words that wait, refused
  ['frame', 'phone-to', '/', 'developer', sheet('app#102'), 'phone'],
  [
    'frame',
    'phone-to-held',
    '/?waits=Skip%20the%20slow%20browser%20run%20for%20now.',
    'developer',
    sheet('app#110'),
    'phone',
  ],
  [
    'frame',
    'phone-to-failed',
    '/?send=fails',
    'developer',
    sheet('app#102', typed('Keep it, but only under 700 px wide.'), {
      press: '.ios-sheet button',
      says: 'Send',
      inPlace: true,
    }),
    'phone',
  ],
  ['views', 'agents', '/running', 'developer'],
  ['views', 'agents-open', '/running#acme%2Fweb%236001', 'developer'],
  // a run that ended, opened from Earlier: what it was asked, said, showed and offered; one that failed; one from before
  // records were kept
  ['views', 'agents-earlier', '/running?earlier=job%3Aacme%2Fapp%23104%3A1', 'developer'],
  // ...and its tour walked again, on its pull request's Board
  ['views', 'agents-replay', '/work?pane=board&replay=job%3Aacme%2Fapp%23104%3A1~0#acme/app%23104', 'developer'],
  // the way on when its conversation is too full, or gone (agents-earlier-failed): a new agent told what it left
  ['views', 'agents-earlier-full', '/running?earlier=job%3Aacme%2Fapp%23104%3A2', 'developer'],
  // one that says nothing in the middle of its turn: under Needs you, with Stop and the question
  ['views', 'agents-silent', '/running?mock=silent#exec%3Arun-AI-1114', 'developer'],
  // as silent, but busy in one long command: at work, and it says which and for how long
  ['views', 'agents-busy', '/running?mock=busy#exec%3Arun-AI-1114', 'developer'],
  ['views', 'agents-earlier-failed', '/running?earlier=exec%3AAC-207%3Ar7', 'developer'],
  ['views', 'agents-earlier-old', '/running?earlier=exec%3AAC-203%3Aold2', 'developer'],
  // at rest: no agent at all, and two that ended a while ago
  ['views', 'agents-none', '/running?mock=none', 'developer'],
  ['views', 'agents-idle', '/running?mock=idle', 'developer'],
  ['views', 'agents-many', '/running?mock=many', 'developer'], // the mock answers ~25 runs on ~20 worktrees to a page opened with ?mock=many
  // the same page as a graph (a choice kept in the browser, so it is pressed): at work, at rest, and one agent picked
  ...[
    ['', '/running'],
    ['-none', '/running?mock=none'],
  ].map(([n, path]) => [
    'views',
    `agents-graph${n}`,
    path,
    'developer',
    [{ press: '[role=radio], [role=tab]', says: 'Graph', inPlace: true }],
  ]),
  [
    'views',
    'agents-graph-open',
    '/running',
    'developer',
    [
      { press: '[role=radio], [role=tab]', says: 'Graph', inPlace: true },
      { press: '[data-node][data-kind=agent]', inPlace: true },
    ],
  ],
  // words that wait for an agent grow the chat box upward: the graph, an agent picked in it and its panes end above them
  // (frame.css .dock-fill), where the words lay on the last of the graph in a low window
  [
    'views',
    'agents-graph-held',
    `/running?${HELD}`,
    'developer',
    [
      { press: '[role=radio], [role=tab]', says: 'Graph', inPlace: true },
      { press: '[data-node][data-kind=agent]', inPlace: true },
    ],
  ],
  ['views', 'standup', '/standup', 'developer'],
  ['views', 'skills', '/skills', 'developer'],
  // Skills, page by page (the mock's skills by name, its change by id): one skill, one under review (a change waits
  // on it), an organization's (no health: usage and the model's suggestions), a change across skills
  ['views', 'skills-skill', '/skills?skill=review-pr', 'developer'],
  ['views', 'skills-review', '/skills?skill=ship-tickets', 'developer'],
  // one with nothing proposed, as most are
  [
    'views',
    'skills-plain',
    '/skills?skill=ai-ethics',
    'developer',
    [{ there: '.shell-main', says: 'No change proposed' }],
  ],
  ['views', 'skills-org', '/skills?skill=release-notes', 'developer'],
  // someone else's: used as it is, so no score, no finding, no Analyse; its source has no review as a set
  ['views', 'skills-others', '/skills?skill=ship-it', 'developer'],
  ['views', 'skills-set-others', '/skills?source=acme-agent-skills', 'developer'],
  ['views', 'skills-change', '/skills?change=crit1', 'developer'],
  // a source's skills read as one set: the structure proposed (its row in the list opens it)
  ['views', 'skills-set', '/skills?source=ylkhayat-skills', 'developer'],
  ['views', 'codebase', '/codebase', 'developer'],
  ['views', 'codebase-graph', '/codebase?lens=graph', 'developer'], // the code graph's own picture
  ['views', 'codebase-graph-held', `/codebase?lens=graph&${HELD}`, 'developer'], // and under words that wait
  ['views', 'plans', '/plans', 'product'],
  ['views', 'design', '/design', 'design'],
  ['views', 'design-components', '/design/components', 'design'],
  ['views', 'design-tokens', '/design/tokens', 'design'],
  // Plans, screen by screen (the mock's plans by id)
  ...['p1', 'p2', 'p3', 'i1', 'new', 'idea', 'map'].map((p) => ['plans', `plans-${p}`, `/plans?plan=${p}`, 'product']),
  // a plan's agreement, on what the code says: the directions (one bar of shares, a row each) and the findings as a board
  ['plans', 'plans-p1-code', '/plans?plan=p1&pview=prd&apart=code', 'developer'],
  // the one challenge of a new project: under way (said in the strip), its conclusion, and a "rethink" that waits for you
  ['plans', 'plans-p1-challenging', '/plans?plan=p1&mock=challenging', 'developer'],
  ['plans', 'plans-p1-challenged', '/plans?plan=p1&pview=prd&apart=challenge&mock=challenged', 'developer'],
  ['plans', 'plans-p1-challenged-pitch', '/plans?plan=p1&pview=prd&apart=product&mock=challenged', 'developer'],
  ['plans', 'plans-p1-challenged-notin', '/plans?plan=p1&pview=prd&apart=challenge&mock=notin', 'developer'],
  // the head's one button at each step: the challenge's changes, the draft into the plan, the plan to its tracker
  ['plans', 'plans-p1-findings', '/plans?plan=p1&pview=prd&apart=challenge&mock=findings', 'developer'],
  ['plans', 'plans-p1-todraft', '/plans?plan=p1&mock=todraft', 'developer'],
  ['plans', 'plans-p1-tosend', '/plans?plan=p1&mock=tosend', 'developer'],
  ['plans', 'plans-p1-rethink', '/plans?plan=p1&pview=prd&apart=challenge&mock=rethink', 'developer'],
  // a planner at work on the plan: its page's chat box says it, the rail counts it, and Agents lists it
  ['plans', 'plans-p1-planning', '/plans?plan=p1&mock=planning', 'developer'],
  ['views', 'agents-planning', '/running?mock=planning', 'developer'],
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
  ['settings', 'set-skills-sources', '/?settings=skills&mock=sources', 'developer'],
  // Settings → Machines → Sync: a fleet with a mailbox (the settings across machines that are off), one setting with two values
  ['settings', 'set-machines-sync', '/?settings=machines&sub=sync', 'developer'],
  // a skill is picked from a list over the page (the mock's setup has some fifty): of a feature, and of a workflow,
  // whose card opens in place first
  [
    'settings',
    'set-overview-skills',
    '/?settings=overview',
    'developer',
    [{ press: 'button[aria-haspopup=listbox]', says: 'runs' }],
  ],
  [
    'settings',
    'set-workflows-edit',
    '/?settings=workflows',
    'developer',
    [{ press: '.card button', says: 'Change', inPlace: true }],
  ],
  [
    'settings',
    'set-workflows-skills',
    '/?settings=workflows',
    'developer',
    [
      { press: '.card button', says: 'Change', inPlace: true },
      { press: '.card button[aria-haspopup=listbox]', says: 'skill' },
    ],
  ],
  // the kit's gallery, a section per capture (src/dev/NextKit.tsx). The layout parts (stack … pattern) stand in boxes
  // of fixed widths there, and the page logs an error when one overflows its box or a Slot moves: `error kit-…` here
  ...[
    'tokens',
    'button',
    'choice',
    'small',
    // every state of a piece of work, its mark, its chip and its move
    'work-states',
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
    // the shortcuts' registry, the badges while ⌘ / Ctrl is held (forced on)
    'keys',
    'hints',
    // each shared part under awkward content (src/dev/KitStress.tsx: nothing, one character, a word with nowhere to
    // break, right-to-left, CJK, 200 items …, from one seed): the page says which part, case and width fails
    'stress-button',
    'stress-chip',
    'stress-badge',
    'stress-statebadge',
    'stress-row',
    'stress-pagehead',
    'stress-tabbar',
    'stress-segmented',
    'stress-menu',
    'stress-empty',
    'stress-slot',
    'stress-oneline',
    'stress-tip',
    'stress-search',
    'stress-meter',
    'stress-stack',
    'stress-cluster',
    'stress-split',
    'stress-grid',
  ].map((s) => ['kit', `kit-${s}`, `/?gallery=kit&only=${s}`, 'developer']),
]
