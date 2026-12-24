// A test of a change, run: each case is replayed without the change and with it in a clone made for it, the real clone
// is left as it was, and a worse verdict holds the change back from publishing.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.HOME = mkdtempSync(join(tmpdir(), 'rd-eval-home-'))
const { config } = await import('./config.ts')
const { sourceSkills } = await import('./setup.ts')
const { checkAll, approve } = await import('./skillHealthRun.ts')
const { healthStore } = await import('./skillHealthStore.ts')
const { evaluate, useEvalAgents, evalState } = await import('./skillEvalRun.ts')

const git = (dir: string, ...a: string[]) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a]).toString()
function repoWith(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'rd-eval-'))
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(join(dir, p, '..'), { recursive: true })
    writeFileSync(join(dir, p), text)
  }
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'x')
  return dir
}

test('a change is replayed on a past run in a throwaway clone, and a worse verdict holds it back', async () => {
  const LIVE = 'Fix the bug. Then run the tests.'
  const skills = repoWith({
    'skills/fixer/SKILL.md': `---\nname: fixer\ndescription: Fixes. Use when asked.\n---\n${LIVE}\n`,
  })
  const work = repoWith({ 'app.txt': 'bug\n' })
  config.skillSources = [skills]
  await sourceSkills()
  await checkAll(true)
  const s = healthStore()
  const sk = Object.values(s.skills).find((x) => x.name === 'fixer')!
  s.proposals[sk.key] = {
    key: sk.key,
    name: 'fixer',
    place: sk.place,
    owned: true,
    base: {},
    hunks: [
      {
        id: 'h1',
        file: 'SKILL.md',
        start: 5,
        old: [LIVE],
        new: ['Fix the bug.'],
        tag: 'edit',
        rule: 'model',
        why: 'shorter',
      },
    ],
    origin: 'model',
    status: 'pending',
    tokensBefore: 10,
    tokensAfter: 8,
    skillHash: sk.hash,
    at: new Date().toISOString(),
  }
  const c = {
    id: 'acme/app#7@2026-12-01',
    item: 'acme/app#7',
    at: '2026-12-01T10:20:00.000Z',
    task: { at: '2026-12-01T10:00:00.000Z', cwd: work, prompt: 'Fix app.txt.', args: [] },
    was: { costUsd: 0.4 },
  }
  // the stand-in agent does what the copy of the skill it was pointed at says: it fixes, and tests only when told to.
  // It also marks a fix, as a real run would
  const seen: { cwd: string; tested: boolean; dirty: boolean }[] = []
  useEvalAgents(
    async (p) => {
      const dir = /read (\S+)\/SKILL\.md/.exec(p.prompt)![1]
      const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8')
      const tested = skill.includes('run the tests')
      seen.push({ cwd: p.cwd, tested, dirty: readFileSync(join(p.cwd, 'app.txt'), 'utf8') !== 'bug\n' })
      assert.equal(p.budgetUsd, 0.6)
      writeFileSync(join(p.cwd, 'app.txt'), 'fixed\n')
      git(p.cwd, 'commit', '-qam', 'fix')
      git(p.cwd, 'update-ref', 'refs/concierge/fix/abc', 'HEAD')
      return { ok: true, result: tested ? 'Fixed, tests pass.' : 'Fixed.', costUsd: tested ? 0.5 : 0.3, turns: 4 }
    },
    async (prompt) => {
      assert.match(prompt, /Marked refs\/concierge\/fix\/abc/)
      // the attempt that ran the tests is the better one: which letter that is depends on the case's coin
      const a = prompt.indexOf('tests pass') < prompt.indexOf('--- Attempt B ---')
      return {
        out: { a: { done: true }, b: { done: true }, better: a ? 'a' : 'b', why: 'It no longer runs the tests' },
        costUsd: 0.05,
      }
    },
  )
  const t = (await evaluate(sk.key, s, [c]))!
  assert.equal(t.verdict, 'worse')
  assert.match(t.why, /Worse on 1 of 1 past runs: It no longer runs the tests/)
  assert.equal(t.costUsd, 0.85)
  assert.deepEqual(t.perRun, { before: 0.5, after: 0.3 })
  assert.equal(s.proposals[sk.key].tested, t)
  assert.equal(evalState(sk.key), undefined)
  // both arms ran in the same clone, not the real one; the second found it clean (the first's fix and mark gone)
  assert.deepEqual(
    seen.map((x) => [x.tested, x.dirty, x.cwd === work]),
    [
      [true, false, false],
      [false, false, false],
    ],
  )
  assert.equal(seen[0].cwd, seen[1].cwd)
  assert.equal(existsSync(seen[0].cwd), false) // thrown away
  // the real clone: as it was, with no mark for the ledger to collect
  assert.equal(readFileSync(join(work, 'app.txt'), 'utf8'), 'bug\n')
  assert.equal(git(work, 'for-each-ref', 'refs/concierge').trim(), '')
  assert.equal(git(work, 'status', '--short').trim(), '')
  // publishing it is refused with the reason, before anything is written or sent
  await assert.rejects(() => approve(sk.key, 'pr', s), /Worse on 1 of 1 past runs.*publish anyway/)
  assert.equal(s.proposals[sk.key].status, 'pending')

  // a case whose checkout is gone is skipped and said; nothing was measured, so nothing is held
  const gone = await evaluate(sk.key, s, [{ ...c, task: { ...c.task, cwd: join(work, 'nowhere') } }])
  assert.equal(gone!.verdict, 'none')
  assert.match(gone!.skipped![0], /acme\/app#7: /)
  useEvalAgents()
})
