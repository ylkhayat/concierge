// The proof of wheel.rules.ts: every rule, over generated messages on generated pages (`pnpm prove desk` runs it long).
// A message is put together from the rules' own word lists (the verbs, the question words, the guide phrases, the
// openers, in both languages) and the names of generated PRs and tickets in the forms people write them, so what it IS
// is known from how it was made. What fast-check found is kept below as named regressions.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { INTENTS, VERBS } from '../../../shared/deskWords.ts'
import { prove } from '../../../shared/prove.ts'
import { ASK_WORDS } from './desk.ts'
import { decide, type RouteCtx } from './route.ts'
import { stepOf, wheelOf, type Open } from './wheel.ts'
import { RULES, STEP_RULES, legal, type Is, type Page, type Said } from './wheel.rules.ts'

// ── the page ────────────────────────────────────────────────────────────────────────────────────────────────────────
type Scene = { page: Page; prs: string[]; tickets: string[] }
const scene: fc.Arbitrary<Scene> = fc
  .record({
    prs: fc.uniqueArray(
      fc
        .record({ repo: fc.constantFrom('acme/app', 'acme/api'), n: fc.constantFrom(7, 31, 104, 105, 2224) })
        .map((p) => `${p.repo}#${p.n}`),
      { minLength: 2, maxLength: 6 },
    ),
    tickets: fc.subarray(['AC-200', 'AC-201', 'ENG-7', 'BIL-31'], { minLength: 1 }),
    kind: fc.constantFrom('none', 'pr', 'ticket', 'stack', 'plan', 'design'),
    at: fc.nat(20),
    with: fc.nat(2),
    work: fc.option(fc.constantFrom(...INTENTS), { nil: undefined }),
    desk: fc.oneof({ weight: 4, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
    answering: fc.boolean(),
  })
  .map((s) => {
    const pr = (i: number) => s.prs[i % s.prs.length]
    const open: Open | undefined =
      s.kind === 'none'
        ? undefined
        : s.kind === 'pr'
          ? { kind: 'pr', ids: [pr(s.at)], work: s.work }
          : s.kind === 'ticket'
            ? {
                kind: 'ticket',
                ids: [s.tickets[s.at % s.tickets.length], ...s.prs.slice(0, s.with)],
                work: s.work,
              }
            : s.kind === 'stack'
              ? { kind: 'stack', ids: [`stack:${pr(s.at)}`, pr(s.at), pr(s.at + 1)], work: s.work }
              : { kind: 'other', ids: s.kind === 'plan' ? ['plan:1'] : [] }
    // (only an item's agent asks a question the box answers)
    const answering = s.answering && !!open && open.kind !== 'other'
    return { page: { desk: s.desk, open, answering }, prs: s.prs, tickets: s.tickets }
  })

// ── the words ───────────────────────────────────────────────────────────────────────────────────────────────────────
const LEADS = 'hey hi ok okay so and also then now just concierge und dann jetzt'.split(' ')
const lead = fc
  .array(fc.tuple(fc.constantFrom(...LEADS), fc.constantFrom(' ', ', ', ': ')), { maxLength: 2 })
  .map((xs) => xs.map(([w, sep]) => w + sep).join(''))
const ASKING = ['', '', 'please ', 'pls ', 'can you ', 'could you ', 'would you ', 'can you please ', 'bitte ']
const TELLING = [...ASKING, 'let’s ', "let's ", 'go ahead and ', 'i want you to ', "i'd like you to "]
// every verb an order opens with, the rules' own (words that are an answer by themselves are the answers' below)
const ORDERS = [
  ...[...VERBS].filter((v) => !['yes', 'no', 'lgtm'].includes(v)),
  ...'re-review|look at|look over|break down|work on|pick up|start on|begin|baue|bau'.split('|'),
]
const GUIDES =
  'guide me through|walk me through|take me through|show me around|show me how|show me where|show me what|show me why|give me a tour of|give me the tour of|give me a walkthrough of|give me the walk through of|tour me through|führ mich durch|führe mich durch|zeig mir wie|zeige mir wo|zeig mir was|zeige mir warum|erklär mir|erkläre mir'.split(
    '|',
  )
const THINGS = ['the failing test', 'it', 'the title', 'den Titel', 'the retry cap', 'that again', 'die Warnung']
const ASKED = ['did the check fail', 'is it red', 'needs me', 'do i merge this', 'ist das rot', 'geht das weiter']
const ANSWERS = [
  'yes',
  'no',
  'ja',
  'nein',
  'ok',
  'yes, do it',
  'no, keep it as it is',
  'the second one',
  'okay, the second one',
  'option 2',
  'both',
  'go ahead',
  'ja, mach das',
  'lgtm',
  'keep the old name',
  'rebase it',
  'use the first approach',
  'sounds good',
  'do it',
  'nein, lass es so',
  'the simple way',
  'whatever is simpler',
]
const REMARKS = ['thanks, that is what I meant', 'the column name looks odd', 'das sieht gut aus', 'nice']
const MOVES = ['open', 'show', 'show me', 'go to', 'switch to', 'öffne', 'zeig mir']

/** A PR or ticket as people write it. `byNumber`: a form that names every PR with that number. */
type Naming = { text: string; id: string; byNumber: boolean }
const numOf = (id: string) => id.split('#').pop()!
const formsOf = (id: string, form: number, also?: string): Naming => {
  if (!id.includes('#')) {
    const [key, n] = id.split('-')
    return { text: [id, id.toLowerCase(), `${key} ${n}`, `${key}${n}`][form % 4], id, byNumber: false }
  }
  const [repo, n] = id.split('#')
  const exact = [id, `https://github.com/${repo}/pull/${n}`, `github.com/${repo}/pull/${n}/files`]
  const num = [
    `PR ${n}`,
    `pr ${n}`,
    `PR #${n}`,
    `PR${n}`,
    `#${n}`,
    `pull request ${n}`,
    `pull request #${n}`,
    `PR-${n}`,
    `pull ${n}`,
    ...(also ? [`PRs ${numOf(also)} and ${n}`, `PRs #${numOf(also)}, #${n}`] : []),
  ]
  const all = [...exact, ...num]
  const i = form % all.length
  return { text: all[i], id, byNumber: i >= exact.length }
}
/** The naming in a message: which PR or ticket (one that is not the open item's, the open item's own, or none) and its form. */
const naming = fc.record({
  of: fc.constantFrom('other', 'other', 'mine', 'none'),
  which: fc.nat(40),
  form: fc.nat(40),
})
function nameIn(s: Scene, n: { of: string; which: number; form: number }): { name?: Naming; others: string[] } {
  const mine = new Set(s.page.open?.ids ?? [])
  const all = [...s.prs, ...s.tickets]
  const pool = n.of === 'none' ? [] : all.filter((id) => (n.of === 'mine') === mine.has(id))
  if (!pool.length) return { others: [] }
  const id = pool[n.which % pool.length]
  const also = s.prs.find((p) => p !== id && !mine.has(p) && numOf(p) !== numOf(id))
  const name = formsOf(id, n.form, n.of === 'other' ? also : undefined)
  // a number names other work when no PR of the open item has that number (there it is the open item's, as it was)
  const other = !mine.has(id) && (!name.byNumber || ![...mine].some((m) => m.includes('#') && numOf(m) === numOf(id)))
  return { name, others: other ? [id] : [] }
}

const dress = fc.record({
  case: fc.constantFrom('as', 'as', 'as', 'first', 'upper'),
  front: fc.constantFrom('', '', '', '', '- ', '> ', '  '),
  quote: fc.constantFrom('', '', '', '', '"', '“'),
})
function dressed(text: string, d: { case: string; front: string; quote: string }): string {
  const t = d.case === 'upper' ? text.toUpperCase() : d.case === 'first' ? text[0].toUpperCase() + text.slice(1) : text
  return d.front + (d.quote ? `${d.quote}${t}${d.quote === '“' ? '”' : '"'}` : t)
}

type Made = { is: Is; text: (s: Scene) => { text: string; others: string[] } }
const pick = <T>(xs: readonly T[]) => fc.constantFrom(...xs)
const order: fc.Arbitrary<Made> = fc
  .record({
    lead,
    polite: pick(TELLING),
    verb: pick(ORDERS),
    thing: pick(THINGS),
    shape: fc.nat(5),
    naming,
    end: pick(['', '.', '!', ' please', ' now']),
  })
  .map((o) => ({
    is: 'order' as const,
    text: (s: Scene) => {
      const { name, others } = nameIn(s, o.naming)
      const n = name?.text
      const body = !n
        ? o.thing
        : [
            n,
            `${n} and ${o.thing}`,
            `${o.thing} in ${n}`,
            `${o.thing} (${n})`,
            `${n}: ${o.thing}`,
            `${o.thing}, see ${n}`,
          ][o.shape]
      return { text: `${o.lead}${o.polite}${o.verb} ${body}${o.end}`, others }
    },
  }))
const guide: fc.Arbitrary<Made> = fc
  .record({
    lead,
    polite: pick([...ASKING, 'i want you to ']),
    phrase: pick(GUIDES),
    thing: pick([...THINGS, 'this PR', 'the diff', 'the most important work for the agent that’s open to review']),
    naming,
    end: pick(['', '.', '?', '!', ' please']),
  })
  .map((o) => ({
    is: 'guide' as const,
    text: (s: Scene) => {
      const { name } = nameIn(s, o.naming)
      return { text: `${o.lead}${o.polite}${o.phrase} ${name?.text ?? o.thing}${o.end}`, others: [] }
    },
  }))
const question: fc.Arbitrary<Made> = fc
  .record({ lead, word: pick(ASK_WORDS), asked: pick(ASKED), naming, mark: pick(['?', '?', '', ' ?']) })
  .map((o) => ({
    is: 'question' as const,
    text: (s: Scene) => {
      const { name } = nameIn(s, o.naming)
      return { text: `${o.lead}${o.word} ${name ? `${name.text} ` : ''}${o.asked}${o.mark}`, others: [] }
    },
  }))
// anything at all with a question mark behind it is asked
const asked = (of: fc.Arbitrary<Made>): fc.Arbitrary<Made> =>
  of.map((m) => ({
    is: 'question' as const,
    text: (s: Scene) => ({ text: `${m.text(s).text.replace(/[.!?\s]+$/, '')}?`, others: [] }),
  }))
const answer: fc.Arbitrary<Made> = fc
  .record({ words: pick(ANSWERS), end: pick(['', '.', '!']) })
  .map((o) => ({ is: 'answer' as const, text: () => ({ text: o.words + o.end, others: [] }) }))
const remark: fc.Arbitrary<Made> = fc.record({ words: pick(REMARKS), naming, shape: fc.nat(2) }).map((o) => ({
  is: 'remark' as const,
  text: (s: Scene) => {
    const n = nameIn(s, o.naming).name?.text
    return {
      text: !n ? o.words : [`${n} is the one that broke it`, `the same as in ${n}`, `${o.words} (${n})`][o.shape],
      others: [],
    }
  },
}))
// a move in front ("open PR 104 and …"): what comes after is what it was
const moved = (of: fc.Arbitrary<Made>): fc.Arbitrary<Made> =>
  fc
    .record({
      of,
      move: pick(MOVES),
      naming,
      pane: pick(['files', 'checks']),
      join: pick([' and ', ', then ', ' und ']),
    })
    .map((o) => ({
      is: o.of.is,
      text: (s: Scene) => {
        const to = nameIn(s, o.naming)
        const rest = o.of.text(s)
        return {
          text: `${o.move} ${to.name?.text ?? o.pane}${o.join}${rest.text}`,
          others: o.of.is === 'order' ? [...new Set([...to.others, ...rest.others])] : [],
        }
      },
    }))
const behind = moved(fc.oneof(order, guide, question))
const WORDS = [
  ...LEADS,
  ...ORDERS,
  ...ASK_WORDS,
  ...GUIDES,
  ...THINGS,
  ...MOVES,
  'PR 104',
  '#7',
  'AC-200',
  '?',
  ',',
  '.',
]
const noise: fc.Arbitrary<Made> = fc
  .oneof(
    fc.string({ unit: 'grapheme', maxLength: 60 }),
    fc.string({ maxLength: 20 }),
    fc.array(pick(WORDS), { maxLength: 9 }).map((w) => w.join(' ')),
    fc.constantFrom('', ' ', '\n\t', '?', '#', 'PR', '//', '😀'.repeat(40), 'a'.repeat(7000)),
  )
  .map((text) => ({ is: 'noise' as const, text: () => ({ text, others: [] }) }))

const sentence = fc.oneof(order, guide, question, asked(order), asked(remark), answer, remark)
const said = (of: fc.Arbitrary<Made>): fc.Arbitrary<{ scene: Scene; said: Said }> =>
  fc.record({ scene, made: of, dress }).map(({ scene: s, made, dress: d }) => {
    const m = made.text(s)
    return {
      scene: s,
      said: { text: made.is === 'noise' ? m.text : dressed(m.text, d), is: made.is, others: m.others },
    }
  })

const at = (s: Scene, text: string) =>
  wheelOf({
    text,
    desk: s.page.desk,
    open: s.page.open,
    answering: s.page.answering,
    names: { prs: s.prs.map((id) => ({ id })), tickets: s.tickets.map((id) => ({ id })) },
  })
const where = (s: Scene, x: Said) =>
  `${JSON.stringify(x.text)} (${x.is}${x.others.length ? `, names ${x.others.join(', ')}` : ''}) on ${JSON.stringify(s.page)}`

// ── the proofs ──────────────────────────────────────────────────────────────────────────────────────────────────────
test('the decision is total and deterministic: any words on any page get one legal door, the same one each time', () => {
  prove(
    'desk',
    fc.property(said(fc.oneof(noise, sentence, behind)), ({ scene: s, said: x }) => {
      const w = at(s, x.text)
      assert.deepEqual(at(s, x.text), w, `not the same twice: ${where(s, x)}`)
      for (const name of ['total', 'changeOffersTheLegalDoors'] as const)
        assert.equal(RULES[name](x, s.page, w), undefined, `${name}: ${where(s, x)} → ${JSON.stringify(w)}`)
    }),
    600,
  )
})

test('every rule of who gets a message holds for generated messages on generated pages', () => {
  prove(
    'desk',
    fc.property(said(fc.oneof(sentence, sentence, behind)), ({ scene: s, said: x }) => {
      const w = at(s, x.text)
      for (const [name, rule] of Object.entries(RULES))
        assert.equal(rule(x, s.page, w), undefined, `${name}: ${where(s, x)} → ${JSON.stringify(w)}`)
    }),
    3000,
  )
})

test('the step: the page never moves for a routed instruction, and a move in front changes no door', () => {
  prove(
    'desk',
    fc.property(said(fc.oneof(sentence, behind, behind, noise)), ({ scene: s, said: x }) => {
      fc.pre(!s.page.answering) // (while the box is the answer nothing is read as a place)
      const o = s.page.open
      const ctx: RouteCtx = {
        page: !o ? 'work' : o.kind === 'other' ? 'plan' : o.kind,
        mode: 'overview',
        panes: ['overview', 'files', 'checks', 'activity'],
        prs: s.prs,
        tickets: s.tickets,
        settings: ['index'],
        filters: ['list'],
        here: { pr: o?.kind === 'pr' ? o.ids[0] : undefined, ticket: o?.kind === 'ticket' ? o.ids[0] : undefined },
      }
      const w = at(s, x.text)
      const d = decide(x.text, ctx)
      const step = stepOf({ wheel: w, action: d.action, target: d.target, desk: s.page.desk, open: o })
      for (const [name, rule] of Object.entries(STEP_RULES))
        assert.equal(
          rule(x, s.page, w, step, d.action),
          undefined,
          `${name}: ${where(s, x)} → ${JSON.stringify({ w, action: d.action, target: d.target, step })}`,
        )
    }),
    2000,
  )
})

// ── what the proofs found, kept by name ─────────────────────────────────────────────────────────────────────────────
const names = {
  prs: [{ id: 'acme/app#2224' }, { id: 'acme/app#104' }, { id: 'acme/app#105' }],
  tickets: [{ id: 'AC-200' }],
}
const open: Open = { kind: 'pr', ids: ['acme/app#2224'], work: 'revise' }
const door = (text: string, answering = false) => wheelOf({ text, desk: true, open, answering, names }).to

test('found: a guide asked for behind an opener ("hey, can you guide me…") was sent to the agent as its answer', () => {
  for (const t of [
    'hey, can you guide me through the diff',
    'ok so guide me through it',
    'and then walk me through it',
    'Hi, I want you to show me how this works',
    '- "walk me through it"',
  ])
    assert.deepEqual([door(t), door(t, true)], ['guide', 'guide'], t)
})
test('found: a question behind an opener ("so why did the check fail") went to the agent', () => {
  for (const t of ['so why did the check fail', 'ok, why is it red', 'and how do I merge this', '“why is it red?”'])
    assert.deepEqual([door(t), door(t, true)], ['guide', 'guide'], t)
})
test('found: an order for other work behind an opener ("let’s rebase PR 104") went to the open item’s agent', () => {
  for (const t of [
    'let’s rebase PR 104',
    'Hey, rebase PR 104',
    'please, rebase PR 104',
    'i want you to rebase PR 104',
    'ok: rebase #104',
    '- rebase #104',
  ])
    assert.deepEqual([door(t), door(t, true)], ['desk', 'desk'], t)
})
test('found: other work named as PR-104, as "PRs 104 and 105" or by its address was not seen as named', () => {
  for (const t of [
    'rebase PR-104',
    'rebase PRs 104 and 105',
    'rebase https://github.com/acme/app/pull/104',
    'fix the test, see github.com/acme/app/pull/105/files',
  ])
    assert.deepEqual([door(t), door(t, true)], ['desk', 'desk'], t)
  // (the open item's own address is not other work, and a number after a single "PR" is not a second PR)
  assert.equal(door('rebase https://github.com/acme/app/pull/2224'), 'agent')
  assert.equal(door('fix PR 2224 and 105 other things'), 'agent')
})
test('found: "open PR 104 and fix the test" moved the page and told the OPEN item’s agent', () => {
  const ctx: RouteCtx = {
    page: 'pr',
    panes: ['overview', 'files'],
    prs: names.prs.map((p) => p.id),
    tickets: ['AC-200'],
    settings: ['index'],
    filters: ['list'],
    here: { pr: 'acme/app#2224' },
  }
  const step = (text: string) => {
    const d = decide(text, ctx)
    return stepOf({ wheel: wheelOf({ text, desk: true, open, answering: false, names }), ...d, desk: true, open })
  }
  assert.deepEqual(step('open PR 104 and fix the test'), { page: 'stays', words: 'desk' })
  assert.deepEqual(step('go to AC-200 and start on it'), { page: 'stays', words: 'desk' })
  assert.deepEqual(step('open acme/app#104 and merge it'), { page: 'stays', words: 'desk' }) // (a move the router does not read)
  assert.deepEqual(step('open PR 104 and walk me through it'), { page: 'stays', words: 'guide' })
  assert.deepEqual(step('open PR 104'), { page: 'moves', words: 'none' })
  assert.equal(legal({ desk: false, open, answering: false }).includes('desk'), false)
})
test('found: a ticket written without its dash (AC200) was not seen as named', () => {
  assert.equal(door('start on AC200'), 'desk')
  assert.equal(door('start on ac 200'), 'desk')
  assert.equal(door('start on AC2000'), 'agent') // (another number is another ticket)
})
test('found: a pasted page of text took a third of a second to read for the names in it', () => {
  for (const t of ['a'.repeat(6000), 'a.b-'.repeat(1500), `fix ${'x/'.repeat(3000)}`]) {
    const t0 = performance.now()
    door(t)
    assert.ok(performance.now() - t0 < 100, `${t.slice(0, 12)}… took ${Math.round(performance.now() - t0)} ms`)
  }
})
