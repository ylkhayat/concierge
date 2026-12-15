// The Intent and Understanding cards, in every state a tile has. (dev/preview/mock.mjs serves them.)
import { now } from './base.mjs'

export const ago = (m) => new Date(now - m * 60e3).toISOString()
// --- the Intent and Understanding cards, in every state a tile has (by the PR's number, so each can be opened and
// looked at): #100 ready (a quick card, with a question answered) · #101 not written · #102 being written (its first
// words come in over a few seconds) · #103 out of date (a push since) · #104 failed, nothing written · #105 ready, an
// agent's card with the review's findings · #106 being written again (the card it had stays) · #107 failed, the card
// it had stays · #108 ready, with remarks left on its lines and suggestions for the agent · #109 answering a question.
// Writes are kept in memory: Write both / Refresh goes writing → ready in 5s, a remark is saved, a question is answered.
// The answers are what the server gives (discussions.ts viewOf): each brief with its one structured card (server/card.ts).
export const { cardOf } = await import('../../../server/card.ts')
export const agentCards = {
  understanding: {
    status: '3 behaviours change, tests cover 2',
    points: [
      {
        text: 'An admin can pause a member: the seat keeps its data, the member is signed out, and billing skips it from the next cycle.',
        example: 'Mira goes on leave on the 3rd: she is billed this cycle and not the next.',
        file: 'server/seats.ts',
        lines: '17-41',
      },
      {
        text: 'Pausing writes pausedAt on the seat and ends every session of that member.',
        file: 'server/seats.ts',
        lines: '44-60',
      },
      {
        text: 'The invoice counts seats whose pausedAt is empty or after the cycle began.',
        example: 'Paused on day 3 of 30: counted. Paused the cycle before: skipped.',
        file: 'server/billing/invoice.ts',
        lines: '88-104',
      },
      {
        text: 'Resuming clears pausedAt and charges the days left in the cycle, rounded to the cent.',
        file: 'server/billing/prorate.ts',
        lines: '9-27',
      },
    ],
    changed: 'Resume now prorates by days; it charged the whole cycle before.',
    edges: [
      'A team on a trial is not billed, so pausing there changes nothing.',
      'Seats paused before this ships have no pausedAt and stay billed.',
    ],
    flow: {
      actors: ['Admin', 'Seats', 'Billing'],
      now: [
        { from: 0, to: 1, say: 'pauses the seat', mark: 'new', step: 1 },
        { from: 1, to: 1, say: 'ends sessions', mark: 'new', step: 1 },
        { from: 2, to: 1, say: 'reads pausedAt', mark: 'changed', step: 2 },
        { from: 2, to: 2, say: 'skips paused seat', mark: 'new', step: 2 },
        { from: 0, to: 2, say: 'resumes mid-cycle', step: 3 },
        { from: 2, to: 0, say: 'charges days left', mark: 'changed', end: 'prorated to the cent', step: 3 },
      ],
    },
  },
  intent: {
    status: 'Decided; 1 point to watch',
    problem:
      "Admins removed members on leave to stop paying for them, and the member's drafts and history went with the seat (AC-198).",
    chosen: {
      label: 'A paused state on the seat',
      why: 'It keeps everything the member made, and billing only has to skip it.',
    },
    setAside: [
      { label: 'A cheaper read-only seat', why: 'A new price needs finance and a change to the pricing page.' },
      { label: 'Export, then remove', why: 'It loses history and comments, and admins asked for less work.' },
    ],
    watch: ['Whether invoices differ by a cent from the old rounding once resumes are prorated.'],
    sources: ['AC-198', 'the PR description', 'review thread on invoice.ts'],
  },
}
export const quick = {
  // a card the quick call wrote: stored as a picture and labelled markdown, read as one card
  understanding: {
    version: 'v1',
    status: 'Pause keeps data, stops billing',
    short:
      "An admin can pause a seat: the member keeps their data, can't sign in, and isn't billed from the next cycle.",
    at: ago(5),
    long: '**Before → after** Removing was the only way to stop paying for a seat; now a seat can be paused.\n**The path** …\n**Check this** Proration when a seat resumes mid-cycle.\n**Edges** A paused owner is refused; trials are left alone.',
    diagram: {
      kind: 'path',
      before: 'Removing a member was the only way to stop paying for their seat',
      after: 'An admin pauses the seat: data kept, no sign-in, not billed from the next cycle',
      steps: [
        {
          label: 'Admin clicks Pause on a member',
          detail: 'The members table gets a Pause action next to Remove.',
          file: 'web/members/MemberRow.tsx',
        },
        {
          label: 'The seat is marked paused',
          detail: 'A pausedAt time on the seat; the member is signed out everywhere.',
          file: 'server/seats.ts',
        },
        {
          label: 'Billing skips paused seats',
          detail: 'The next invoice counts active seats only; resuming prorates the rest of the cycle.',
          file: 'server/billing/invoice.ts',
        },
      ],
    },
  },
  intent: {
    version: 'v1',
    status: 'Decided; 2 questions open',
    short: 'Pause, not a cheaper seat tier.',
    at: ago(5),
    long: '**Problem** …\n**Decision** …\n**Constraints** Billing changes ship behind the seats flag, as agreed in AC-198.',
    diagram: {
      kind: 'fork',
      problem: 'Teams removed members to save money and lost their data and history',
      chosen: {
        label: 'A paused state on the seat',
        why: 'Keeps everything the member made, and billing only has to skip it.',
      },
      setAside: [
        { label: 'A cheaper read-only seat', why: 'A new price needs finance and a pricing page change.' },
        { label: 'Export, then remove', why: 'Loses history and comments; admins asked for less work, not more.' },
      ],
      open: [
        "Does a paused seat count toward the plan's minimum seats?",
        'Should a pause end by itself after 90 days?',
      ],
    },
  },
}
// the picture beside the Board (src/next/work/Pair.tsx) at its extremes: #112 a rich pair (5 ways set aside, 2 questions
// open, 12 steps, 3 edges, a check, limits), #113 a small one (1 way, 2 steps), #114 Intent only, #115 Understanding only
export const richCards = {
  intent: {
    status: 'Decided; 2 questions open',
    problem:
      "Admins removed members on leave to stop paying for them, and the member's drafts and history went with the seat (AC-198).",
    chosen: {
      label: 'A paused state on the seat',
      why: 'It keeps everything the member made, and billing only has to skip it.',
    },
    setAside: [
      { label: 'A cheaper read-only seat', why: 'A new price needs finance and a change to the pricing page.' },
      { label: 'Export, then remove', why: 'It loses history and comments, and admins asked for less work.' },
      { label: 'A grace period before removal', why: 'It only delays the loss by 30 days.' },
      { label: 'Archive the whole workspace', why: 'Too coarse: one member on leave freezes the team.' },
      { label: 'Manual refunds by support', why: 'Support cannot keep up, and refunds are slow.' },
    ],
    open: ["Does a paused seat count toward the plan's minimum seats?", 'Should a pause end by itself after 90 days?'],
    within: 'Behind the seats flag, as agreed in AC-198.',
    watch: ['Whether invoices differ by a cent from the old rounding once resumes are prorated.'],
    sources: ['AC-198', 'the PR description', 'review thread on invoice.ts'],
  },
  understanding: {
    status: '12 steps, 2 not covered',
    before: 'The invoice counted every seat, paused or not, so a paused member was still billed.',
    check: 'Proration when a seat resumes mid-cycle, rounded to the cent. invoice.test.ts covers a pause and a resume.',
    changed: 'Resume now prorates by days; it charged the whole cycle before.',
    points: [
      {
        text: 'An admin pauses a seat: data kept, no sign-in, not billed from the next cycle.',
        example: "Mira's next invoice: €0 for her seat",
      },
      {
        label: 'Pause on the member row',
        text: 'The members table gets a Pause action next to Remove.',
        example: 'Mira goes on leave: Pause clicked on her row',
        file: 'web/members/MemberRow.tsx',
        lines: '40-58',
      },
      {
        label: 'Confirm the pause',
        text: 'A dialog says what pausing keeps and when billing stops.',
        file: 'web/members/PauseDialog.tsx',
      },
      {
        label: 'The seat is marked paused',
        text: 'pausedAt is written on the seat.',
        example: "Mira's seat: pausedAt = day 3",
        file: 'server/seats.ts',
        lines: '17-41',
      },
      {
        label: 'Sessions end',
        text: 'Every session of that member is ended, on every device.',
        example: 'Her phone and laptop: signed out',
        file: 'server/auth/sessions.ts',
        lines: '12-30',
      },
      {
        label: 'Sign-in refuses a paused seat',
        text: 'The sign-in check reads pausedAt and says the seat is paused.',
        example: 'Mira signs in: seat is paused',
        file: 'server/auth/signin.ts',
      },
      {
        label: 'Emails skip paused members',
        text: 'notify.ts skips members whose seat is paused, except billing emails.',
        file: 'server/notify.ts',
      },
      {
        label: 'Invoice skips paused seats',
        text: 'The invoice counts seats whose pausedAt is empty or after the cycle began.',
        example: 'Paused on day 3 of 30: counted. Paused the cycle before: skipped.',
        file: 'server/billing/invoice.ts',
        lines: '88-104',
      },
      {
        label: 'Resume clears the pause',
        text: 'Resuming clears pausedAt and lets the member sign in again.',
        file: 'server/seats.ts',
        lines: '62-80',
      },
      {
        label: 'Resume is prorated',
        text: 'Resuming charges the days left in the cycle, rounded to the cent.',
        example: 'Resumed on day 10: charged 20 days',
        file: 'server/billing/prorate.ts',
        lines: '9-27',
      },
      {
        label: 'Audit log entry',
        text: 'Pause and resume are written to the audit log with who did it.',
        file: 'server/audit.ts',
      },
      {
        label: 'Usage counts paused seats apart',
        text: 'The usage page shows paused seats in their own column.',
        file: 'web/billing/Usage.tsx',
      },
      {
        label: 'Tests for pause and resume',
        text: 'invoice.test.ts covers a pause, a resume mid-cycle and a paused owner.',
        file: 'server/billing/invoice.test.ts',
      },
    ],
    edges: [
      'A team on a trial is not billed, so pausing changes nothing.',
      'Seats paused before this ships have no pausedAt and stay billed.',
      'A paused owner is refused, not paused.',
      'Usage.tsx is not covered by a test.',
    ],
    flow: {
      actors: ['Admin', 'Members UI', 'Seats', 'Billing'],
      before: [
        { from: 0, to: 1, say: 'removes member' },
        { from: 1, to: 2, say: 'deletes the seat' },
        { from: 2, to: 3, say: 'still counts seat', mark: 'bad' },
        { from: 3, to: 0, say: 'invoice unchanged' },
        { from: 0, to: 1, say: 'removes member', end: 'paid for nothing, work lost' },
      ],
      now: [
        { from: 0, to: 1, say: 'clicks Pause', step: 1 },
        { from: 1, to: 2, say: 'pauses the seat', mark: 'new', step: 3 },
        { from: 2, to: 2, say: 'ends sessions', mark: 'new', step: 4 },
        { from: 2, to: 3, say: 'tells billing', mark: 'new' },
        { from: 3, to: 3, say: 'skips paused seat', mark: 'changed', step: 7 },
        { from: 0, to: 1, say: 'clicks Resume', mark: 'new', step: 8 },
        { from: 2, to: 3, say: 'sends days left', mark: 'new', step: 9 },
        { from: 3, to: 0, say: 'charges 20 days', mark: 'changed', end: 'data kept, billed by days', step: 9 },
      ],
    },
  },
}
export const smallCards = {
  intent: {
    status: 'Decided',
    problem: 'The members list was slow to open on big teams.',
    chosen: { label: 'Cache the member count', why: 'Counting every row on each open took two seconds.' },
    setAside: [],
    watch: [],
    sources: ['AC-204'],
  },
  understanding: {
    status: '2 steps',
    before: 'The list kept counting rows on every open, so 5,000 members meant seconds of waiting.',
    check: 'members.ts has a test that the count follows an add and a remove.',
    points: [
      { text: 'The members list opens at once on a team of 5,000.', example: 'Opening the list: 40 ms' },
      {
        label: 'Count on write',
        text: 'Adding or removing a member updates a stored count.',
        example: 'Adding Mira on a team of 5,000 makes the count 5,001',
        file: 'server/members.ts',
        lines: '20-34',
      },
      {
        label: 'Read the stored count',
        text: 'The list reads the count instead of counting rows.',
        example: '5,000 members open at once',
        file: 'web/members/List.tsx',
      },
    ],
    edges: ['List.tsx is not covered by a test.'],
    flow: {
      actors: ['List', 'Members', 'Count'],
      before: [
        { from: 0, to: 1, say: 'opens the list' },
        { from: 1, to: 1, say: 'counts every row', mark: 'bad' },
        { from: 1, to: 1, say: 'counts every row', end: 'waited seconds' },
      ],
      now: [
        { from: 0, to: 1, say: 'opens the list', step: 2 },
        { from: 1, to: 2, say: 'reads stored count', mark: 'changed', step: 2 },
        { from: 2, to: 0, say: 'answers at once', mark: 'changed', end: 'opens in 40 ms', step: 2 },
      ],
    },
  },
}
// #107 (the card it had stays, an update failed): a case with its before, its examples and a check that names two files
export const pauseCards = {
  intent: {
    ...richCards.intent,
    setAside: richCards.intent.setAside.slice(0, 3),
    watch: ['Whether invoices differ by a cent from the old rounding once resumes are prorated.'],
    open: ["Does a paused seat count toward the plan's minimum seats?"],
  },
  understanding: {
    status: '6 steps, tests cover 2',
    before: 'The invoice counted every seat, paused or not, so a paused member was still billed.',
    check: 'seats.ts and invoice.ts have tests for a pause and the next invoice. MemberRow.tsx has none.',
    points: [
      {
        text: 'A paused seat keeps its data and is not billed from the next cycle.',
        example: "Mira's next invoice: €0 for her seat",
      },
      {
        label: 'Pause on the member row',
        text: 'The members table gets a Pause action next to Remove.',
        example: 'Mira goes on leave: Pause clicked',
        file: 'web/members/MemberRow.tsx',
        lines: '40-58',
      },
      {
        label: 'The seat is marked paused',
        text: 'pausedAt is written on the seat.',
        example: "Mira's seat: pausedAt = day 3",
        file: 'server/seats.ts',
        lines: '17-41',
      },
      {
        label: 'Invoice skips paused seats',
        text: 'The invoice counts seats whose pausedAt is empty or after the cycle began.',
        example: "Mira's seat this cycle: counted. Next cycle: skipped.",
        file: 'server/billing/invoice.ts',
        lines: '88-104',
      },
      {
        label: 'Resume brings it back',
        text: 'Resuming clears pausedAt and lets the member sign in again.',
        example: 'Resumed on day 10: charged 20 days',
        file: 'server/seats.ts',
        lines: '62-80',
      },
      {
        label: 'Day prep cannot prepare the next meeting',
        text: 'The prep job reads the meeting list and stops when the seat is paused.',
        file: 'server/day_prep_cannot_prepare_next_meeting.json',
      },
    ],
    edges: ['MemberRow.tsx is not covered by a test.'],
    flow: {
      actors: ['Admin', 'Members UI', 'Seats', 'Billing'],
      before: [
        { from: 0, to: 1, say: 'removes member' },
        { from: 1, to: 2, say: 'deletes the seat' },
        { from: 2, to: 3, say: 'still counts seat', mark: 'bad' },
        { from: 0, to: 1, say: 'removes member', end: 'work lost for good' },
      ],
      now: [
        { from: 0, to: 1, say: 'clicks Pause', step: 1 },
        { from: 1, to: 2, say: 'pauses the seat', mark: 'new', step: 2 },
        { from: 2, to: 2, say: 'writes pausedAt', mark: 'new', step: 2 },
        { from: 2, to: 3, say: 'lists live seats', mark: 'changed', step: 3 },
        { from: 3, to: 0, say: 'next invoice 0', mark: 'changed', end: 'seat kept, not billed', step: 3 },
      ],
    },
  },
}
if (process.env.MOCK_SKETCH) delete pauseCards.understanding.flow // (no diagram written: the page draws its sketch from the steps)
