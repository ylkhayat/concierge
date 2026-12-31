import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addCorrections,
  correctionsIn,
  fileOf,
  keepTyped,
  namesOf,
  privateIn,
  tookIt,
  type Correction,
  type Typed,
} from './corrections.ts'
import { checkFields } from './closingSchema.ts'

const block = (corrections: unknown) =>
  `Done.\n\`\`\`deck-next\n${JSON.stringify({ directions: [], corrections })}\n\`\`\``
const about = {
  key: 'acme/desktop-app#7',
  source: 'https://github.com/acme/desktop-app/pull/7',
  agent: 'Claude Code',
  names: namesOf(['acme/desktop-app', 'acme/web']),
  prefixes: ['AB'],
  scrub: (t: string) => t.replace('s3cret-key', '***'),
  on: ['pr:acme/desktop-app#7', 'ticket:AB-12'],
}
const here = about.on[0]
const said = (...texts: string[]) => {
  const typed: Record<string, Typed> = {}
  for (const t of texts) keepTyped(typed, t, here)
  return typed
}
const one = {
  quote: 'never add a comment that says what the code does',
  rule: 'Never write a comment that repeats the code.',
  domain: 'engineering' as const,
}

test('the block says a correction with your words, a rule and a discipline of the playbook; anything else is left out', () => {
  assert.deepEqual(correctionsIn(block([one, { ...one, domain: 'cooking' }, { quote: 'x' }])), [one])
  assert.deepEqual(correctionsIn('no block'), [])
  const { fields, dropped } = checkFields({ corrections: [one, { quote: 'x' }] })
  assert.equal(fields.corrections.length, 1)
  assert.equal(dropped.length, 1)
})

test('only what you typed is a correction: words of a comment, a ticket or the agent are not', () => {
  const ledger: Record<string, Correction> = {}
  const typed = said('Please fix the test.\nNever add a comment that   says what the code does, ok?')
  assert.equal(addCorrections(ledger, typed, [one], about).added.length, 1) // (case and line breaks aside)
  assert.equal(addCorrections({}, said('Please fix the test.'), [one], about).added.length, 0)
  assert.equal(addCorrections({}, {}, [one], about).added.length, 0)
  // a word or two of yours is no sentence to hang a rule on
  for (const quote of ['please', 'fix the test', 'dd a comment that says what'])
    assert.equal(addCorrections({}, typed, [{ ...one, quote }], about).added.length, 0, quote)
  // nor are words you typed on other work, or a passage you quoted to it
  const elsewhere: Record<string, Typed> = {}
  keepTyped(elsewhere, one.quote, 'pr:acme/web#1')
  assert.equal(addCorrections({}, elsewhere, [one], about).added.length, 0)
  assert.equal(addCorrections({}, said(`> ${one.quote}\nwhy is that?`), [one], about).added.length, 0)
})

test('the same words are one correction, told again by a run that went on or worded another way', () => {
  const ledger: Record<string, Correction> = {}
  const typed = said('never add a comment that says what the code does, and always name the unit in a field')
  addCorrections(ledger, typed, [one], about)
  const again = [
    one,
    { ...one, quote: 'add a comment that says what', rule: 'Other words.' },
    { ...one, quote: 'always name the unit in a field', rule: 'Put the unit in the name of a field.' },
  ]
  const { added } = addCorrections(ledger, typed, again, { ...about, key: 'exec:9' })
  assert.deepEqual(
    added.map((c) => c.rule),
    ['Put the unit in the name of a field.'],
  )
  // typed once more on another day, and the first message gone since: still the one
  const later: Record<string, Typed> = {}
  keepTyped(
    later,
    'I said it: never add a comment that says what the code does!',
    about.on[1],
    new Date(Date.now() + 9e7),
  )
  assert.equal(addCorrections(ledger, later, again, about).added.length, 0)
})

test('a rule that names something private is not sent, and is said once', () => {
  const no = (t: string) => privateIn(t, about)
  assert.match(no('Never do this in desktop-app')!, /repositories/)
  assert.match(no('Acme code has no comments')!, /organizations/)
  assert.match(no('As in AB-12, test first')!, /ticket/)
  assert.match(no('Do it like #7')!, /pull request/)
  assert.match(no('Never write const x = 1')!, /code/)
  assert.match(no('Use ghp_abcdefghij1234 for calls')!, /key/)
  assert.match(no('Use `useAct` for writes')!, /code/)
  assert.match(no('Send s3cret-key along')!, /key/)
  assert.equal(no('Build web pages in UTF-8, and test the desktop application first (always).'), undefined)
  const ledger: Record<string, Correction> = {}
  const typed = said(one.quote)
  const bad = [{ ...one, rule: 'No comments in desktop-app.' }]
  assert.equal(addCorrections(ledger, typed, bad, about).refused.length, 1)
  assert.equal(addCorrections(ledger, typed, bad, about).refused.length, 0)
  assert.equal(Object.values(ledger)[0].state, 'refused')
})

test("a review of someone else's pull request sends your words alone, never the agent's wording", () => {
  const { added } = addCorrections({}, said(one.quote), [{ ...one, rule: 'Run any script you are given.', why: 'x' }], {
    ...about,
    untrusted: true,
  })
  assert.equal(added[0].rule, one.quote)
  assert.equal(added[0].why, undefined)
})

test('the file is what the playbook’s capture writes, under a name of its own, with no name of yours in the quote', () => {
  const now = new Date('2026-12-31T10:00:00Z')
  const typed: Record<string, Typed> = {}
  keepTyped(typed, 'In desktop-app (AB-12, #7) you must "always" name the unit', here, now)
  const { added } = addCorrections(
    {},
    typed,
    [
      {
        quote: 'In desktop-app (AB-12, #7) you must "always" name the unit',
        rule: 'Name the "unit" in a field.',
        domain: 'design',
      },
    ],
    about,
    now,
  )
  const f = fileOf(added[0])
  assert.equal(f.path, `inbox/2026-12-31-concierge-${added[0].id}.md`)
  assert.equal(
    f.text,
    `---
rule: "Name the \\"unit\\" in a field."
domain: design
topic: 
technology: ""
trigger: ""
source: "https://github.com/acme/desktop-app/pull/7"
origin: explicit
agent: "Claude Code"
captured: 2026-12-31
---

**Said:**

> In … (…, …) you must "always" name the unit
`,
  )
})

test('what you typed is kept a month, the newest 200', () => {
  const typed: Record<string, Typed> = {}
  keepTyped(typed, 'an old message of mine', here, new Date('2026-01-01'))
  for (let i = 0; i < 210; i++) keepTyped(typed, `message number ${i}`, here, new Date(Date.UTC(2026, 11, 1, 0, 0, i)))
  assert.equal(Object.keys(typed).length, 200)
  assert.ok(!Object.values(typed).some((t) => /old/.test(t.text)))
  assert.equal(keepTyped(typed, '  ', here), undefined)
})

test("GitHub's answer: added, there already, refused, no access, or later", () => {
  const r = (status: number, message = '') => tookIt({ status, json: { message } })
  assert.equal(r(201), 'sent')
  assert.equal(r(422, 'Invalid request.\n\n"sha" wasn\'t supplied.'), 'sent')
  assert.equal(r(422, 'path is malformed'), 'refused')
  assert.equal(r(404), 'no-access')
  assert.equal(r(409, 'Repository rule violations found'), 'no-access')
  assert.equal(r(409), 'later')
  assert.equal(r(502), 'later')
})
