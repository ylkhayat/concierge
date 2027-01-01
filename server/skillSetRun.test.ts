// A set review, run: kept for the source's skills as they are, and a proposal becomes a change across skills, once.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.HOME = mkdtempSync(join(tmpdir(), 'rd-set-home-'))
const { config } = await import('./config.ts')
const { sourceSkills } = await import('./setup.ts')
const { checkAll } = await import('./skillHealthRun.ts')
const { healthStore } = await import('./skillHealthStore.ts')
const { draftProposal, reviewSet, setsView, useSetAsk } = await import('./skillSetRun.ts')
const { useDraftAgent } = await import('./skillChange.ts')

test('a source is reviewed as a set, and a proposal is started as one change', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'rd-set-'))
  const SHARED = [
    'Every reply starts with the badge of its kind, then the claim in one sentence, then the evidence with a permalink to the line it is about, and never a thank-you or a summary of the whole diff at all.',
    'A finding names the file and the line, the failure a user would see, the smallest fix that holds, and the command that shows it red before the fix and green after it, with its output.',
    'When the author answers, read the code at the head again before you reply, and say what you checked.',
  ].join(' ')
  for (const [n, d] of [
    ['alpha', 'Reviews a pull request. Use when asked to review one.'],
    ['beta', 'Answers review threads. Use when your own pull request has comments.'],
  ]) {
    mkdirSync(join(repo, 'skills', n), { recursive: true })
    writeFileSync(join(repo, 'skills', n, 'SKILL.md'), `---\nname: ${n}\ndescription: ${d}\n---\n# ${n}\n\n${SHARED}\n`)
  }
  const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a])
  git('init', '-q')
  git('add', '-A')
  git('commit', '-qm', 'x')
  config.skillSources = [repo]
  healthStore().owned[repo] = { owned: true, at: Date.now() }
  await sourceSkills()
  await checkAll(true)
  const s = healthStore()
  const place = s.places.find((p) => p.kind === 'source')!.key
  let asked = ''
  useSetAsk(async (prompt) => {
    asked = prompt
    return {
      out: {
        verdict: 'Two skills repeat one passage.',
        proposals: [
          {
            kind: 'share',
            title: 'Keep the reply shape once',
            skills: ['alpha', 'beta'],
            why: 'Both carry it',
            evidence: ['alpha and beta share the same passage'],
            risk: 'A run that loads only alpha must still find it',
            instruction: 'Move the reply shape into a reference of beta and have alpha name it. Change nothing else.',
          },
        ],
      },
      costUsd: 0.41,
    }
  })
  const loads = {
    loads: [['alpha'], ['beta']],
    runs: new Map([
      ['alpha', 1],
      ['beta', 1],
    ]),
    usd: new Map([['alpha', 2]]),
  }
  const r = await reviewSet(place, s, undefined, loads)
  assert.match(asked, /The set: 2 skills of /)
  assert.match(asked, /- alpha and beta share about \d+ tokens of the same passages/)
  // the model's proposal took the one fact (the repeat): no move by rule beside it
  assert.deepEqual(
    r.proposals.map((x) => [x.id, x.by]),
    [['share:alpha+beta', undefined]],
  )
  assert.equal(r.costUsd, 0.41)
  const v = setsView(s).find((x) => x.place === place)!
  assert.equal(v.reviewing, false)
  assert.equal(v.review!.stale, false)
  assert.equal(v.review!.verdict, 'Two skills repeat one passage.')

  // started as a change across skills, with the proposal's words; a second press opens the same one
  const drafted = new Promise<void>((done) =>
    useDraftAgent(async () => {
      done()
      return { costUsd: 0, text: '{"title":"x","summary":"y"}' }
    }),
  )
  const c = await draftProposal(place, r.proposals[0].id, s)
  assert.equal(s.changes[c.id].instruction, r.proposals[0].instruction)
  assert.equal(s.changes[c.id].title, 'Keep the reply shape once')
  assert.deepEqual(s.changes[c.id].sources, [place])
  assert.deepEqual(await draftProposal(place, r.proposals[0].id, s), c)
  assert.equal(setsView(s).find((x) => x.place === place)!.review!.proposals[0].change, c.id)
  // the source moves on: the review is for another set
  Object.values(s.skills)[0].hash = 'moved'
  assert.equal(setsView(s).find((x) => x.place === place)!.review!.stale, true)
  await assert.rejects(() => reviewSet('nowhere', s), /not a skill source/)
  await drafted // (the draft goes on after the press: its stand-in stays until it has asked it)
  useSetAsk()
  useDraftAgent()
})
