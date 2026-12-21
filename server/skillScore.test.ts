// The six axes of a skill's score: a lean guide scores high, a long rule book low, and each axis moves for its reason.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyHunks, checkSkill, proposalOf, type SkillDoc } from './skillHealth.ts'
import { AXES, overallOf, scoreAfter, scoreSkill } from './skillScore.ts'

const FM = '---\nname: x\ndescription: Does x. Use it when x.\n---\n'
const doc = (body: string, more: { path: string; text: string }[] = []): SkillDoc => ({
  name: 'x',
  source: 's',
  files: [{ path: 'SKILL.md', text: FM + body }, ...more],
})
const score = (d: SkillDoc) => scoreSkill(d, checkSkill(d, { all: [d], installed: new Set(['x']) }))
const axis = (d: SkillDoc, id: string) => score(d).axes.find((a) => a.id === id)!

const LEAN =
  'You brief a developer on one topic of their work. From the facts given, write two or three short sentences: what it is about, where it stands, and the one next step.\n\nName PRs as #number. Plain words, no lists.\n'

test('a lean guide scores high on every axis, each with a reason', () => {
  const s = score(doc(LEAN))
  assert.equal(s.axes.length, AXES.length)
  for (const a of s.axes) {
    assert.ok(a.score >= 90, `${a.id} ${a.score}`)
    assert.ok(a.why.length > 5, a.id)
  }
  assert.ok(s.overall >= 90)
})

test('a long rule book scores low: size, steps, shouting, sections', () => {
  const steps = Array.from({ length: 30 }, (_, i) => `${i + 1}. Step ${i} of the procedure: if it fails, retry it.`)
  const sections = Array.from(
    { length: 25 },
    (_, i) =>
      `## Part ${i}\n\nYou MUST do part ${i}. NEVER skip it. IMPORTANT: always check. ${'Words here. '.repeat(40)}`,
  )
  const s = score(doc([...steps, ...sections].join('\n') + '\n'))
  const by = Object.fromEntries(s.axes.map((a) => [a.id, a.score]))
  assert.ok(by.lean < 50, `lean ${by.lean}`)
  assert.ok(by.room < 80, `room ${by.room}`)
  assert.ok(by.calm < 40, `calm ${by.calm}`)
  assert.ok(by.focus < 50, `focus ${by.focus}`)
  assert.ok(s.overall < 50, `overall ${s.overall}`)
})

test('calm: shouting and overstating cost points, and the reason counts them', () => {
  const a = axis(doc('You MUST do it. NEVER skip. This is CRITICAL. No exceptions.\n'), 'calm')
  assert.ok(a.score < 60, String(a.score))
  assert.match(a.why, /3 shouted/)
  assert.match(a.why, /1 overstated/)
  assert.deepEqual(a.rules, [])
  // shouting in a code block is data
  assert.equal(axis(doc('Run it:\n```\nMUST NEVER ALWAYS CRITICAL\n```\n'), 'calm').score, 100)
})

test('room: standing orders and recipes, named as the findings behind it', () => {
  const a = axis(doc('Double-check your work before you answer.\nSpawn 3 subagents to read the files.\n'), 'room')
  assert.ok(a.score <= 80, String(a.score))
  assert.deepEqual(a.rules.sort(), ['standing-fanout', 'standing-verify'])
})

test('sound and fit: a cut-off section, a missing skill, a worktree of its own', () => {
  const d = doc('Run /no-such-skill first.\n\n```bash\ngit worktree add ../wt origin/main\n```\n\n## Then\n')
  const s = score(d)
  const by = Object.fromEntries(s.axes.map((a) => [a.id, a]))
  assert.ok(by.sound.score <= 76, String(by.sound.score))
  assert.ok(by.sound.rules.includes('missing-ref') && by.sound.rules.includes('cut-off'))
  assert.ok(by.fit.score <= 70, String(by.fit.score))
  assert.deepEqual(by.fit.rules, ['concierge-conflict'])
  assert.match(by.fit.why, /conflict with Concierge/)
})

test('lean: text said twice costs, beyond its size', () => {
  const para = 'Every item lands in exactly one place, and the steer outranks what the agents said.'
  const once = axis(doc(`${para}\n\nOther words.\n`), 'lean').score
  const twice = axis(doc(`${para}\n${para}\n${para}\n${para}\n\nOther words.\n`), 'lean').score
  assert.ok(twice < once, `${twice} < ${once}`)
})

test('overall: the mean pulled toward the weakest axis', () => {
  assert.equal(overallOf([{ score: 100 }, { score: 100 }]), 100)
  assert.equal(overallOf([{ score: 100 }, { score: 0 }]), 35)
  assert.equal(overallOf([]), 0)
})

test('scoreAfter: taking the proposal lifts the axes its findings were on; skipping all leaves it as it was', () => {
  const body =
    'Do the work.\n\n- Double-check your work before you answer, reading each changed file again from the top to the bottom and comparing it with the ticket you were given.\n\n```bash\ngit worktree add -b fix ../wt origin/main\n```\n'
  const d = doc(body)
  const f = checkSkill(d, { all: [d], installed: new Set(['x']) })
  const before = scoreSkill(d, f)
  const p = proposalOf(d, f)
  assert.ok(p.hunks.length >= 2)
  const apply = (t: string, hs: typeof p.hunks) => applyHunks(t, hs).text
  const after = scoreAfter(d, f, p.hunks, apply)
  const ax = (s: typeof before, id: string) => s.axes.find((a) => a.id === id)!.score
  assert.ok(ax(after, 'fit') > ax(before, 'fit'))
  assert.ok(ax(after, 'room') > ax(before, 'room'))
  assert.ok(after.overall > before.overall)
  const none = scoreAfter(
    d,
    f,
    p.hunks.map((h) => ({ ...h, decision: 'reject' as const })),
    apply,
  )
  assert.deepEqual(none, before)
})
