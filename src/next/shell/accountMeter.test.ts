import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accountMeter } from './accountMeter.ts'

const NOW = Date.parse('2027-01-01T12:00:00Z')
const sec = (h: number) => NOW / 1000 + h * 3600
const facts = (now: object = {}, spentToday = 6.1, dailyBudgetUsd: number | null = null) =>
  ({
    now: {
      id: 'a',
      label: 'Personal',
      kind: 'claude',
      windows: { five: { used: 0.41, resetsAt: sec(2) }, seven: { used: 0.33, resetsAt: sec(90) }, at: '' },
      ...now,
    },
    spentToday,
    settings: { dailyBudgetUsd },
  }) as never
const windows = (five: number, seven: number) => ({
  windows: { five: { used: five, resetsAt: sec(2) }, seven: { used: seven, resetsAt: sec(90) }, at: '' },
})

test('it says the account in use, its session and what today cost', () => {
  const m = accountMeter(facts(), NOW)
  assert.deepEqual([m.account, m.share, m.spent, m.tone], ['Personal', '41%', '$6.10', 'accent'])
  assert.deepEqual(
    m.lines.map((l) => l.id),
    ['session', 'week', 'today'],
  )
})
test('the week takes the session’s place only when it is the one about to stop the work', () => {
  assert.equal(accountMeter(facts(windows(0.5, 0.7)), NOW).share, '50%')
  const m = accountMeter(facts(windows(0.5, 0.9)), NOW)
  assert.deepEqual([m.share, m.tone], ['wk 90%', 'wait'])
  assert.equal(accountMeter(facts(windows(0.97, 0.9)), NOW).tone, 'fail')
})
test('a window that started over has no number until the next run reports one', () => {
  const m = accountMeter(facts({ windows: { five: { used: 0.9, resetsAt: sec(-1) }, at: '' } }), NOW)
  assert.deepEqual([m.used, m.share, m.tone], [undefined, '–', 'accent'])
})
test('an account with no plan window says what it cost alone', () => {
  const m = accountMeter(facts({ windows: undefined }), NOW)
  assert.deepEqual(
    m.lines.map((l) => l.id),
    ['today'],
  )
})
test('the day’s budget colours the dollars, never the bar, and an account standing in says for which', () => {
  const near = accountMeter(facts({}, 17, 20), NOW)
  assert.deepEqual([near.spent, near.spentTone, near.tone], ['$17', 'wait', 'accent'])
  assert.equal(accountMeter(facts({}, 20, 20), NOW).spentTone, 'fail')
  assert.equal(accountMeter(facts({}, 20), NOW).spentTone, 'accent')
  const m = accountMeter(facts({ standingInFor: 'Work', why: 'at its limit' }), NOW)
  assert.deepEqual(m.lines[0], { id: 'stand-in', label: 'In for Work', hint: 'at its limit' })
})

test('each window says what is used and when it restarts, and your other accounts what is left of them', () => {
  const m = accountMeter(
    {
      ...(facts() as object),
      accounts: [
        { id: 'a', label: 'Personal', kind: 'claude', usable: true },
        { id: 'b', label: 'Work', kind: 'claude', usable: true, windows: { five: { used: 0.12, resetsAt: sec(3) } } },
        { id: 'c', label: 'Codex', kind: 'openai', usable: false, why: 'not signed in' },
        { id: 'd', label: 'Copilot', kind: 'copilot', usable: true },
      ],
    } as never,
    NOW,
  )
  assert.match(m.lines[0].hint!, /^41% used, restarts .*\(in 2 h\)$/)
  assert.match(m.lines[1].hint!, /\(in 4 days\)$/)
  assert.deepEqual(
    m.others.map((o) => o.label),
    ['Work', 'Codex', 'Copilot'], // (the one in use is above, never twice)
  )
  assert.match(m.others[0].hint, /^12% used, restarts /)
  assert.deepEqual([m.others[1].hint, m.others[2].hint], ['not signed in', 'ready, has no session limit'])
})
