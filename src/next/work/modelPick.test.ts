import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import {
  AUTO,
  bodyOf,
  choiceOf,
  forgetAll,
  headingOf,
  keep,
  keptFor,
  modelsOf,
  providersOf,
  seatNow,
  stillThere,
  subscribe,
  valueOf,
  workKeyOf,
  type ModelsView,
} from './modelPick.ts'

const VIEW: ModelsView = {
  advanced: true,
  auto: { account: 'claude', kind: 'claude', model: 'sonnet', label: 'Claude Code · Sonnet' },
  accounts: [
    {
      id: 'claude',
      label: 'Claude',
      kind: 'claude',
      tool: 'Claude Code',
      usable: true,
      takesModel: true,
      default: 'sonnet',
      models: [
        { id: 'opus', label: 'Opus', tier: 'deepest', name: 'Claude Code · Opus' },
        { id: 'sonnet', label: 'Sonnet', tier: 'balanced', name: 'Claude Code · Sonnet' },
      ],
    },
    {
      id: 'openai',
      label: 'OpenAI',
      kind: 'openai',
      tool: 'Codex',
      usable: false,
      why: 'not signed in',
      takesModel: true,
      models: [{ id: 'gpt-5', label: 'GPT-5', name: 'Codex · GPT-5' }],
    },
    {
      id: 'copilot',
      label: 'Copilot',
      kind: 'copilot',
      tool: 'Copilot',
      usable: true,
      takesModel: false,
      default: 'auto',
      models: [],
    },
  ],
}
afterEach(() => forgetAll())

test('Auto sends nothing; a pick sends the account and the model, to spread into the request', () => {
  assert.equal(bodyOf(undefined, false), undefined)
  assert.deepEqual(bodyOf({ account: 'claude', model: 'opus' }, false), { model: { account: 'claude', model: 'opus' } })
  assert.deepEqual(bodyOf({ account: 'copilot' }, false), { model: { account: 'copilot' } })
  assert.deepEqual(
    { text: 'go', ...bodyOf({ account: 'claude', model: 'opus' }, false) },
    {
      text: 'go',
      model: { account: 'claude', model: 'opus' },
    },
  )
})

test('in Basic the body is always Auto, whatever was chosen', () => {
  assert.equal(bodyOf({ account: 'claude', model: 'opus' }, true), undefined)
})

test('a choice goes to the dropdown value and back', () => {
  assert.equal(valueOf(undefined), AUTO)
  assert.equal(choiceOf(AUTO), undefined)
  for (const c of [
    { account: 'claude', model: 'opus' },
    { account: 'copilot' },
    { account: 'llama', model: 'llama3.1:8b' },
  ])
    assert.deepEqual(choiceOf(valueOf(c)), c)
})

test('who answers: Auto with what it picks now, then each account, one that cannot run off with why', () => {
  assert.deepEqual(
    providersOf(VIEW).map((r) => [r.value, r.label, r.hint, !!r.disabled]),
    [
      [AUTO, 'Auto', 'Claude Code · Sonnet', false],
      ['claude', 'Claude Code', undefined, false],
      ['openai', 'Codex', 'not signed in', true],
      ['copilot', 'Copilot', undefined, false],
    ],
  )
  assert.deepEqual(
    providersOf(undefined).map((r) => r.value),
    [AUTO],
  ) // before it loads: Auto alone, same button
  const two: ModelsView = { ...VIEW, accounts: [VIEW.accounts[0], { ...VIEW.accounts[0], id: 'work', label: 'Work' }] }
  assert.deepEqual(
    providersOf(two).map((r) => r.label), // (two of one tool: which is which)
    ['Auto', 'Claude', 'Work'],
  )
})

test("on which model: the account's default then its models; nothing to choose with Auto or a tool that lists none", () => {
  assert.deepEqual(modelsOf(VIEW, undefined), { rows: [{ value: '', label: 'Sonnet' }], fixed: true })
  const m = modelsOf(VIEW, { account: 'claude' })
  assert.equal(m.fixed, false)
  assert.deepEqual(
    m.rows.map((r) => [r.value, r.label, r.hint]),
    [
      ['', 'Default (Sonnet)', undefined],
      ['opus', 'Opus', 'deepest'],
      ['sonnet', 'Sonnet', 'balanced'],
    ],
  )
  assert.deepEqual(modelsOf(VIEW, { account: 'copilot' }), {
    rows: [{ value: '', label: 'Default (auto)' }],
    fixed: true,
  })
})

test('a kept choice that is no longer offered is gone', () => {
  assert.equal(stillThere(undefined, VIEW), true)
  assert.equal(stillThere({ account: 'claude', model: 'opus' }, VIEW), true)
  assert.equal(stillThere({ account: 'openai', model: 'gpt-5' }, VIEW), false) // signed out meanwhile
  assert.equal(stillThere({ account: 'claude', model: 'haiku' }, VIEW), false)
  assert.equal(stillThere({ account: 'nobody' }, VIEW), false)
  assert.equal(stillThere({ account: 'nobody' }, undefined), true) // not loaded yet: nothing to say
})

test('choices are kept per work item for the session, tell who listens, and Basic puts all back to Auto', () => {
  let told = 0
  const off = subscribe(() => told++)
  keep('acme/app#1', { account: 'claude', model: 'opus' })
  keep('acme/app#2', { account: 'copilot' })
  assert.deepEqual(keptFor('acme/app#1'), { account: 'claude', model: 'opus' })
  assert.equal(keptFor('acme/app#3'), undefined)
  keep('acme/app#1', { account: 'claude', model: 'opus' }) // the same again: nobody is told
  assert.equal(told, 2)
  forgetAll() // Basic
  assert.equal(keptFor('acme/app#1'), undefined)
  assert.equal(keptFor('acme/app#2'), undefined)
  assert.equal(told, 3)
  off()
  keep('acme/app#1', undefined)
  assert.equal(told, 3)
})

test('each account says what is used of it and when it restarts; the chip has the one that would answer', () => {
  const resetsAt = Math.round(Date.now() / 1000) + 3600
  const v: ModelsView = {
    ...VIEW,
    accounts: VIEW.accounts.map((a) =>
      a.id === 'copilot' ? a : { ...a, windows: { five: { used: a.id === 'claude' ? 0.41 : 0.1, resetsAt } } },
    ),
  }
  const [auto, claude, openai] = providersOf(v)
  assert.equal(auto.hint, 'Claude Code · Sonnet')
  assert.match(claude.hint!, /^41% used, restarts \d\d:\d\d$/)
  assert.equal(openai.hint, 'not signed in') // (why it can't, before what is left of it)
  assert.equal(seatNow(v, undefined).share, '41%')
  assert.match(seatNow(v, undefined).says!, /^Claude Code: 41% used, restarts /)
  assert.deepEqual(seatNow(v, { account: 'copilot' }), { share: undefined, says: 'Copilot' })
})

test('a pick is kept for the work that is open; where there is none yet it goes with the message', () => {
  assert.deepEqual(['acme/app#42', 'AI-3', 'plan:p1', 'plan:new', 'app:inbox', 'design:acme/app'].map(workKeyOf), [
    'pr:acme/app#42',
    'ticket:AI-3',
    'plan:p1',
    undefined,
    undefined,
    undefined,
  ])
})

test('the menu names all the pick is for', () => {
  assert.equal(headingOf([]), 'Who answers')
  assert.equal(headingOf(['AI-3']), 'Who answers on AI-3')
  assert.equal(headingOf(['AI-3', '#12', '#14']), 'Who answers on AI-3, #12 and #14')
  assert.equal(headingOf(['#1', '#2', '#3', '#4', '#5']), 'Who answers on #1, #2, #3 and 2 more')
})
