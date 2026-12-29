// A change across skills, against temp git repositories (a bare origin, a clone standing in for Concierge's): the agent is
// a scripted edit of the scratch clone; landing pushes to the bare origin only, through the publish gate.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { STATE_DIR } from './paths.ts'
import { resetHealth, type Store } from './skillHealthStore.ts'
import { usePrOpener } from './skillCommit.ts'
import { editDir } from './skillHealthRun.ts'
import {
  applySwitches,
  carryChanges,
  changeFor,
  decideEdits,
  decideSkill,
  fixReference,
  land,
  markDropped,
  pickSources,
  redraft,
  discard,
  settleChanges,
  startChange,
  staleChanges,
  useDraftAgent,
  changeDetail,
  keptApart,
  STANCE,
} from './skillChange.ts'
import {
  checksOf,
  contractRows,
  fixRef,
  groupBySkill,
  passagesOf,
  refRows,
  splitsOf,
  type ChangeSkill,
  type CheckCtx,
} from './skillChangeCheck.ts'

Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
  CONCIERGE_SKILL_CHANGE_BUDGET: '2',
})
// gh stands in for the pull request a landing opens
usePrOpener(async () => ({ ok: true, stdout: 'https://github.com/o/skills/pull/57\n', stderr: '' }))
const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const CRIT =
  'Start crit with the PR worktree and author each finding as a crit comment; a focus_key of null is invisible on the page.'
const NORM = '- `Norm: <the convention>` and `Source: <link>` on lines of their own, after `![norm]`.'
const REVIEW_PR = `---\nname: review-pr\ndescription: Review a pull request.\n---\n# Review\n\nRead the diff and the ticket before you judge anything in the change.\n\n${CRIT}\n\n${NORM}\n\nRender with \`scripts/crit.py\` once the findings are in.\n`
const REVISE = `---\nname: revise\ndescription: Revise your own PR.\n---\n# Revise\n\nNever rewrite published history on a branch somebody else already reviewed.\n\n${CRIT}\n\nAsk the reviewer once when a thread has two readings that lead to different fixes.\n`
const EXCHANGE = `---\nname: review-exchange\ndescription: Shared vocabulary.\n---\n# Exchange\n\nThe renderer lives at \`review-pr/scripts/crit.py\` and owns the badge markdown for every finding.\n`

function origin() {
  const root = mkdtempSync(join(tmpdir(), 'skill-change-'))
  const bare = join(root, 'skills.git'),
    seed = join(root, 'seed')
  sh(root, 'init', '-q', '--bare', '-b', 'main', bare)
  sh(root, 'clone', '-q', bare, seed)
  const w = (p: string, t: string) => {
    mkdirSync(join(seed, 'skills', p, '..'), { recursive: true })
    writeFileSync(join(seed, 'skills', p), t)
  }
  w('review-pr/SKILL.md', REVIEW_PR)
  w('review-pr/scripts/crit.py', 'print("crit")\n')
  w('revise/SKILL.md', REVISE)
  w('review-exchange/SKILL.md', EXCHANGE)
  sh(seed, 'add', '.')
  sh(seed, 'commit', '-q', '-m', 'seed')
  sh(seed, 'push', '-q', 'origin', 'HEAD:main')
  // Concierge's clone of the source: what the checks read
  const clone = join(root, 'concierge-clone')
  sh(root, 'clone', '-q', bare, clone)
  return { root, bare, clone }
}
function storeFor(bare: string, clone: string): Store {
  const sk = (name: string, hash: string) => ({
    key: `src/${name}`,
    name,
    place: 'src',
    hash,
    tokens: 100,
    files: ['SKILL.md'],
    findings: [],
    contracts: [],
  })
  return {
    places: [
      {
        key: 'src',
        kind: 'source',
        label: 'Personal',
        url: bare,
        dir: join(clone, 'skills'),
        commit: 'x',
        owned: true,
      },
    ],
    skills: {
      'src/review-pr': sk('review-pr', 'h1'),
      'src/revise': sk('revise', 'h2'),
      'src/review-exchange': sk('review-exchange', 'h3'),
    },
    cache: {},
    proposals: {},
    superseded: {},
    overrides: {},
    held: {},
    allowed: {},
    copies: [],
    owned: {},
    versions: {},
    gone: {},
    changes: {},
    copySettle: {},
  }
}
/** The scripted agent: crit split out of review-pr and revise, the script moved, one passage dropped without a word. */
const splitCrit =
  (o: { point?: boolean } = {}) =>
  async (p: { cwd: string; prompt: string; system: string }) => {
    const sk = join(p.cwd, 'src', 'skills')
    assert.match(p.system, /provider-neutral/)
    assert.match(p.prompt, /review-pr/)
    mkdirSync(join(sk, 'crit', 'scripts'), { recursive: true })
    writeFileSync(
      join(sk, 'crit', 'SKILL.md'),
      `---\nname: crit\ndescription: Run crit for a review.\n---\n# crit\n\n${CRIT}\n\n${NORM}\n\nRender with \`scripts/crit.py\` once the findings are in.\n`,
    )
    sh(join(p.cwd, 'src'), 'mv', 'skills/review-pr/scripts/crit.py', 'skills/crit/scripts/crit.py')
    writeFileSync(
      join(sk, 'review-pr', 'SKILL.md'),
      `---\nname: review-pr\ndescription: Review a pull request.\n---\n# Review\n\nRead the diff and the ticket before you judge anything in the change.\n\n${o.point === false ? '' : 'For crit, use the `crit` skill.\n'}`,
    )
    // revise: crit goes (it is in crit now), and one passage goes without a word (unmatched)
    writeFileSync(
      join(sk, 'revise', 'SKILL.md'),
      `---\nname: revise\ndescription: Revise your own PR.\n---\n# Revise\n\nNever rewrite published history on a branch somebody else already reviewed.\n\nSee the \`crit\` skill.\n`,
    )
    return {
      costUsd: 0.42,
      text: 'Done.\n{"title": "Split out crit", "summary": "crit is its own skill.", "dropped": []}',
    }
  }
const settle = async (s: Store, id: string) => {
  for (let i = 0; i < 400 && s.changes[id].status === 'drafting'; i++) await sleep(25)
}

test('a drafted change: grouped by skill (the new one first), the checks before the owner sees it', async () => {
  const { bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'Move everything about crit into a new skill crit', sources: ['src'] }, s)
  await settle(s, c.id)
  assert.equal(s.changes[c.id].status, 'ready', s.changes[c.id].error ?? '')
  const d = s.changes[c.id].drafts[0]
  assert.equal(s.changes[c.id].title, 'Split out crit')
  assert.equal(d.costUsd, 0.42)
  assert.deepEqual(
    d.skills.map((x) => [x.name, x.kind]),
    [
      ['crit', 'new'],
      ['review-pr', 'changed'],
      ['revise', 'changed'],
    ],
  )
  assert.deepEqual(d.skills[0].splitFrom, ['review-pr', 'revise'])
  assert.deepEqual(d.skills[1].splitTo, ['crit'])
  // contracts: the NORM lines moved into crit, which review-pr points to
  assert.deepEqual(
    d.checks.contracts.filter((x) => x.id === 'norm-finding').map((x) => [x.skill, x.state, x.to]),
    [['review-pr', 'moved', 'crit']],
  )
  // nothing lost: the crit passages are found in crit, the moved script too; revise's dropped line is listed
  const lost = d.checks.passages.filter((p) => !p.to && !p.dropped)
  assert.deepEqual(
    lost.map((p) => [p.skill, p.text.slice(0, 20)]),
    [['revise', 'Ask the reviewer onc']],
  )
  assert.equal(d.checks.passages.find((p) => p.file === 'scripts/crit.py')?.to, 'crit')
  // references: review-pr → crit resolves; review-exchange (untouched) still names the old script path
  assert.ok(d.checks.refs.some((r) => r.skill === 'review-pr' && r.ref === 'crit' && r.ok))
  const moved = d.checks.refs.find((r) => r.kind === 'moved' && r.skill === 'review-exchange')
  assert.equal(moved?.fix, 'crit/scripts/crit.py')
  assert.equal(moved?.ok, false)
  // the owner marks the dropped line: no longer lost
  markDropped(c.id, lost[0].id, true, s)
  assert.equal(s.changes[c.id].drafts[0].checks.passages.filter((p) => !p.to && !p.dropped).length, 0)
  // the detail the page reads: files before and after per skill
  const view = changeDetail(c.id, s)
  assert.equal(view.draft?.skills[0].files.find((f) => f.path === 'SKILL.md')?.before, '')
  assert.ok(view.draft?.rows.find((r) => r.name === 'review-pr')?.contracts === 'moved')
  // the old path's fix, applied in place: review-exchange joins the change with the new path, and nothing is broken
  const shown = view.draft?.checks.refs.find((r) => r.kind === 'moved' && r.skill === 'review-exchange')
  assert.equal(shown && 'canFix' in shown && shown.canFix, true)
  fixReference(c.id, moved!, s)
  const d2 = s.changes[c.id].drafts[0]
  const ex = d2.skills.find((x) => x.name === 'review-exchange')
  assert.equal(ex?.kind, 'changed')
  assert.equal(ex?.skillHash, 'h3') // (it goes stale like the others when it moves on upstream)
  assert.match(ex!.files[0].after!, /`crit\/scripts\/crit\.py`/)
  assert.ok(ex!.files[0].after!.includes('The renderer lives at'))
  assert.equal(d2.checks.refs.filter((r) => !r.ok && r.kind === 'moved').length, 0)
  assert.equal(d2.checks.passages.filter((p) => p.skill === 'review-exchange').length, 0) // an edit, not a loss
  assert.throws(() => fixReference(c.id, moved!, s), /no longer applies/)
})

test('a shallow source clone fetched the way the sync does: the draft starts from what it read, not a dropped origin/main', async () => {
  const { root, bare } = origin()
  // as setup.ts keeps a source: a depth-1 clone, later `fetch --depth 1 origin HEAD` + reset, the first commit pruned
  const shallow = join(root, 'shallow')
  sh(root, 'clone', '-q', '--depth', '1', `file://${bare}`, shallow)
  const other = join(root, 'other')
  sh(root, 'clone', '-q', bare, other)
  const f = join(other, 'skills', 'revise', 'SKILL.md')
  writeFileSync(
    f,
    readFileSync(f, 'utf8').replace('description: Revise your own PR.', 'description: Revise your own pull request.'),
  )
  sh(other, 'commit', '-qam', 'upstream')
  sh(other, 'push', '-q', 'origin', 'HEAD:main')
  sh(shallow, 'fetch', '-q', '--depth', '1', 'origin', 'HEAD')
  sh(shallow, 'reset', '-q', '--hard', 'FETCH_HEAD')
  sh(shallow, 'reflog', 'expire', '--expire=now', '--all')
  sh(shallow, 'gc', '-q', '--prune=now')
  const s = storeFor(bare, shallow)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  assert.equal(s.changes[c.id].status, 'ready', s.changes[c.id].error ?? '')
  const revise = s.changes[c.id].drafts[0].skills.find((x) => x.name === 'revise')!
  assert.match(revise.files.find((x) => x.path === 'SKILL.md')!.before ?? '', /Revise your own pull request/)
})

test('take and skip a whole skill: its edits leave the change and the checks follow', async () => {
  const { bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  decideSkill(c.id, 'revise', false, s)
  const d = s.changes[c.id].drafts[0]
  const rv = d.skills.find((x) => x.name === 'revise')!
  assert.equal(rv.tokens.after, rv.tokens.before)
  assert.equal(d.checks.passages.filter((p) => p.skill === 'revise').length, 0)
  assert.deepEqual(d.skills.find((x) => x.name === 'crit')?.splitFrom, ['review-pr'])
  decideSkill(c.id, 'revise', true, s)
  assert.ok(s.changes[c.id].drafts[0].checks.passages.some((p) => p.skill === 'revise'))
  // one edit skipped: the moved script stays where it was, so its old path is no longer a broken reference
  const rp = s.changes[c.id].drafts[0].skills.find((x) => x.name === 'review-pr')!
  const gone = rp.hunks.find((h) => h.file === 'scripts/crit.py')!
  decideEdits(c.id, 'review-pr', [gone.id], 'reject', s)
  const d2 = s.changes[c.id].drafts[0]
  assert.ok(!d2.checks.refs.some((r) => r.kind === 'moved' && r.skill === 'review-exchange'))
  assert.equal(
    d2.checks.passages.find((p) => p.file === 'scripts/crit.py'),
    undefined,
  )
})

test('stale when a skill of the change moves on upstream; Redraft keeps the history of drafts', async () => {
  const { bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  s.skills['src/revise'].hash = 'moved-on'
  staleChanges(s)
  assert.deepEqual(s.changes[c.id].stale?.skills, ['revise'])
  await assert.rejects(land(c.id, s), /changed since: redraft/)
  redraft(c.id, 'keep the reviewer line', s)
  await settle(s, c.id)
  assert.equal(s.changes[c.id].drafts.length, 2)
  assert.equal(s.changes[c.id].drafts[1].note, 'keep the reviewer line')
  assert.equal(s.changes[c.id].stale, undefined)
})

/** Upstream moves on: one commit to revise in Concierge's clone, pushed to the origin (what the checks and a land read). */
const upstream = (clone: string, edit: (t: string) => string) => {
  const f = join(clone, 'skills', 'revise', 'SKILL.md')
  writeFileSync(f, edit(readFileSync(f, 'utf8')))
  sh(clone, 'commit', '-qam', 'upstream')
  sh(clone, 'push', '-q', 'origin', 'HEAD:main')
}
const OTHER_DESC = (t: string) =>
  t.replace('description: Revise your own PR.', 'description: Revise your own pull request.')

test('stale, no model: a draft that merges cleanly onto the newer skill is carried forward, its decisions kept', async () => {
  const { bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  const ids = s.changes[c.id].drafts[0].skills.find((x) => x.name === 'revise')!.hunks.map((h) => h.id)
  decideEdits(c.id, 'revise', ids, 'reject', s)
  upstream(clone, OTHER_DESC)
  s.skills['src/revise'].hash = 'moved-on'
  staleChanges(s)
  assert.deepEqual(s.changes[c.id].stale?.skills, ['revise'])
  assert.equal(await carryChanges(s), true)
  const ch = s.changes[c.id]
  assert.equal(ch.stale, undefined)
  assert.deepEqual(ch.carried?.skills, ['revise'])
  assert.equal(ch.drafts.length, 1, 'carried in place: no new draft')
  const rv = ch.drafts[0].skills.find((x) => x.name === 'revise')!
  assert.equal(rv.skillHash, 'moved-on')
  const f = rv.files.find((x) => x.path === 'SKILL.md')!
  assert.match(f.before!, /Revise your own pull request/)
  assert.match(f.after!, /Revise your own pull request/)
  assert.match(f.after!, /See the `crit` skill/)
  assert.ok(rv.hunks.length > 0 && rv.hunks.every((h) => h.decision === 'reject'), 'the skip of its edits is kept')
  assert.equal(staleChanges(s), false, 'not stale again')
})

test('stale with a conflict: it stays stale, marked so, Open PR refuses, and Redraft with no note redrafts', async () => {
  const { bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  // the lines the draft cut, changed upstream too
  upstream(clone, (t) => t.replace('Ask the reviewer once', 'Ask the reviewer at most once'))
  s.skills['src/revise'].hash = 'moved-on'
  staleChanges(s)
  await carryChanges(s)
  assert.equal(s.changes[c.id].stale?.conflict, true)
  assert.equal(changeDetail(c.id, s).stale?.conflict, true)
  assert.equal(s.changes[c.id].carried, undefined)
  await assert.rejects(land(c.id, s), /changed since: redraft/)
  // the quick settle: each clash resolved to main's side
  useDraftAgent(async (p) => {
    for (const x of p.prompt.matchAll(/^- (\S+)$/gm)) {
      const f = join(p.cwd, x[1])
      writeFileSync(
        f,
        readFileSync(f, 'utf8').replace(/<<<<<<< draft\n[\s\S]*?=======\n([\s\S]*?)>>>>>>> main\n/g, '$1'),
      )
    }
    return { costUsd: 0.02, text: '{}' }
  })
  redraft(c.id, '', s)
  await settle(s, c.id)
  assert.equal(s.changes[c.id].status, 'ready', s.changes[c.id].error ?? '')
  assert.equal(s.changes[c.id].drafts.length, 2, s.changes[c.id].error ?? 'the earlier draft is kept')
  assert.equal(s.changes[c.id].drafts[1].note, undefined)
  assert.equal(s.changes[c.id].stale, undefined)
})

test("a change carried onto the newer skill lands: its branch has the upstream line and the draft's", async () => {
  const { root, bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  upstream(clone, OTHER_DESC)
  s.skills['src/revise'].hash = 'moved-on'
  staleChanges(s)
  await carryChanges(s)
  const done = await land(c.id, s)
  assert.equal(done.status, 'committed')
  const text = sh(root, '--git-dir', bare, 'show', `${done.commits!.src.branch}:skills/revise/SKILL.md`)
  assert.match(text, /Revise your own pull request/)
  assert.match(text, /See the `crit` skill/)
})

test('lands as one pull request per repository, through the gate, its commit on a branch of its own; main untouched', async () => {
  const { root, bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const owner = join(homedir(), '.local', 'state', 'review-deck', 'skill-health', 'store.json')
  const before = existsSync(owner) ? statSync(owner).mtimeMs : undefined
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  const done = await land(c.id, s)
  assert.equal(done.status, 'committed')
  assert.equal(done.commits!.src.pr, 'https://github.com/o/skills/pull/57')
  const branch = done.commits!.src.branch
  const g = (...a: string[]) => sh(root, '--git-dir', bare, ...a)
  assert.equal(g('log', '-1', '--format=%s', 'main'), 'seed')
  assert.match(g('show', `${branch}:skills/crit/SKILL.md`), /name: crit/)
  assert.match(g('show', `${branch}:skills/crit/scripts/crit.py`), /crit/)
  assert.throws(() => g('show', `${branch}:skills/review-pr/scripts/crit.py`))
  const msg = g('log', '-1', '--format=%B', branch)
  assert.match(msg, /crit: new, split from review-pr, revise/)
  assert.match(msg, /review-pr: split out to `crit`/)
  // the owner's state never written: everything lives in the test's state folder
  assert.ok(!STATE_DIR.startsWith(join(homedir(), '.local', 'state')), STATE_DIR)
  assert.equal(existsSync(owner) ? statSync(owner).mtimeMs : undefined, before)
  assert.ok(!existsSync(join(STATE_DIR, 'skill-changes', c.id)), 'the scratch clones are gone')
})

test('a file changed upstream since the draft is refused at land, nothing pushed', async () => {
  const { root, bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  const other = join(root, 'other')
  sh(root, 'clone', '-q', bare, other)
  writeFileSync(join(other, 'skills', 'revise', 'SKILL.md'), 'changed upstream\n')
  sh(other, 'commit', '-qam', 'upstream')
  sh(other, 'push', '-q', 'origin', 'HEAD:main')
  await assert.rejects(land(c.id, s), /revise changed on main in a way the draft can't follow: redraft/)
  assert.equal(sh(root, '--git-dir', bare, 'branch', '--list', 'concierge/change-*'), '')
  // the refused land left nothing behind in the writable clone (a new skill's files would read as the source's)
  const edits = join(STATE_DIR, 'skill-edits')
  for (const d of existsSync(edits) ? readdirSync(edits) : [])
    assert.equal(sh(join(edits, d), 'status', '--porcelain'), '', `${d} is clean`)
  assert.equal(s.changes[c.id].stale?.conflict, true)
})

test('main moved on since the draft without touching its lines: Open PR carries it there itself and lands', async () => {
  const { root, bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  // pushed from elsewhere: Concierge's own clone hasn't seen it, only the land's fresh fetch does
  const other = join(root, 'other')
  sh(root, 'clone', '-q', bare, other)
  const f = join(other, 'skills', 'revise', 'SKILL.md')
  writeFileSync(f, OTHER_DESC(readFileSync(f, 'utf8')))
  sh(other, 'commit', '-qam', 'upstream')
  sh(other, 'push', '-q', 'origin', 'HEAD:main')
  const done = await land(c.id, s)
  assert.equal(done.status, 'committed')
  const text = sh(root, '--git-dir', bare, 'show', `${done.commits!.src.branch}:skills/revise/SKILL.md`)
  assert.match(text, /Revise your own pull request/)
  assert.match(text, /See the `crit` skill/)
})

test('the synced copy is behind main, and main changed the lines the draft edits: the draft starts from main, Open PR lands', async () => {
  const { root, bare, clone } = origin()
  // pushed from elsewhere before the draft: Concierge's read clone (synced every 10 minutes) hasn't seen it yet
  const other = join(root, 'other')
  sh(root, 'clone', '-q', bare, other)
  const f = join(other, 'skills', 'revise', 'SKILL.md')
  writeFileSync(f, 'upstream rewrite of revise\n')
  sh(other, 'commit', '-qam', 'upstream')
  sh(other, 'push', '-q', 'origin', 'HEAD:main')
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  assert.equal(s.changes[c.id].status, 'ready', s.changes[c.id].error ?? '')
  const revise = s.changes[c.id].drafts[0].skills.find((x) => x.name === 'revise')!
  assert.equal(revise.files.find((x) => x.path === 'SKILL.md')!.before, 'upstream rewrite of revise\n')
  const done = await land(c.id, s)
  assert.equal(done.status, 'committed')
})

test('a clash names only the skills that clash, not the others of the change', async () => {
  const { root, bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  const other = join(root, 'other')
  sh(root, 'clone', '-q', bare, other)
  writeFileSync(join(other, 'skills', 'revise', 'SKILL.md'), 'changed upstream\n')
  sh(other, 'commit', '-qam', 'upstream')
  sh(other, 'push', '-q', 'origin', 'HEAD:main')
  await assert.rejects(land(c.id, s), /^Error: revise changed on main/)
  assert.deepEqual(s.changes[c.id].stale?.skills, ['revise'])
})

const key = (h: { file: string; old: string[]; new: string[] }) => `${h.file}\n${h.old.join('\n')}\n${h.new.join('\n')}`
test('Redraft after a clash with main: the same draft onto main, only the clashing lines settled by a quick model, decisions kept', async () => {
  const { root, bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  const d1 = s.changes[c.id].drafts[0]
  const pr = d1.skills.find((x) => x.name === 'review-pr')!
  decideEdits(c.id, 'review-pr', [pr.hunks[0].id], 'reject', s)
  // main rewrites revise's lines the draft rewrites too
  const other = join(root, 'other')
  sh(root, 'clone', '-q', bare, other)
  writeFileSync(join(other, 'skills', 'revise', 'SKILL.md'), 'changed upstream\n')
  sh(other, 'commit', '-qam', 'upstream')
  sh(other, 'push', '-q', 'origin', 'HEAD:main')
  await assert.rejects(land(c.id, s), /revise changed on main/)
  let asked: { prompt: string; model?: string; budgetUsd: number } | undefined
  useDraftAgent(async (p) => {
    asked = p
    const f = join(p.cwd, 'src', 'skills', 'revise', 'SKILL.md')
    const text = readFileSync(f, 'utf8')
    assert.match(text, /<<<<<<< draft[\s\S]*>>>>>>> main/)
    writeFileSync(f, 'changed upstream\n\nSee the `crit` skill.\n')
    return { costUsd: 0.05, text: '{"summary": "kept main\'s line, added the pointer"}' }
  })
  redraft(c.id, '', s)
  await settle(s, c.id)
  assert.equal(s.changes[c.id].status, 'ready', s.changes[c.id].error ?? '')
  assert.equal(asked?.model, 'sonnet')
  assert.ok(asked!.budgetUsd <= 1.5)
  assert.match(asked!.prompt, /src\/skills\/revise\/SKILL.md/)
  assert.doesNotMatch(asked!.prompt, /review-pr\/SKILL.md/, 'only the clashing file')
  const d2 = s.changes[c.id].drafts[1]
  assert.equal(d2.title, d1.title)
  assert.ok(
    d2.skills.some((x) => x.name === 'crit' && x.kind === 'new'),
    'the new skill carried as it was',
  )
  const pr2 = d2.skills.find((x) => x.name === 'review-pr')!
  assert.equal(pr2.hunks.find((h) => key(h) === key(pr.hunks[0]))?.decision, 'reject', 'Skip kept')
  const done = await land(c.id, s)
  assert.equal(done.status, 'committed')
  assert.equal(
    sh(root, '--git-dir', bare, 'show', `${done.commits!.src.branch}:skills/revise/SKILL.md`),
    'changed upstream\n\nSee the `crit` skill.',
  )
})

test('a source whose .gitignore lists the skills it ships: a new skill is drafted whole, lands, and is named in the list', async () => {
  const { root, bare, clone } = origin()
  const other = join(root, 'other')
  sh(root, 'clone', '-q', bare, other)
  writeFileSync(
    join(other, '.gitignore'),
    '/*\n!/.gitignore\n!/skills/\n/skills/*\n!/skills/review-pr/\n!/skills/revise/\n!/skills/review-exchange/\n\n__pycache__/\n',
  )
  sh(other, 'add', '.gitignore')
  sh(other, 'commit', '-qm', 'allowlist')
  sh(other, 'push', '-q', 'origin', 'HEAD:main')
  sh(clone, 'pull', '-q')
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(async (p) => {
    const r = await splitCrit()(p)
    mkdirSync(join(p.cwd, 'src', 'skills', 'crit', '__pycache__'), { recursive: true })
    writeFileSync(join(p.cwd, 'src', 'skills', 'crit', '__pycache__', 'x.pyc'), 'junk')
    return r
  })
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  assert.equal(s.changes[c.id].status, 'ready', s.changes[c.id].error ?? '')
  const crit = s.changes[c.id].drafts[0].skills.find((x) => x.name === 'crit')!
  assert.equal(crit.kind, 'new')
  assert.deepEqual(crit.files.map((f) => f.path).sort(), ['SKILL.md', 'scripts/crit.py'])
  const done = await land(c.id, s)
  const g = (...a: string[]) => sh(root, '--git-dir', bare, ...a)
  const branch = done.commits!.src.branch
  assert.match(g('show', `${branch}:skills/crit/SKILL.md`), /name: crit/)
  assert.match(g('show', `${branch}:skills/crit/scripts/crit.py`), /crit/)
  assert.match(g('show', `${branch}:.gitignore`), /!\/skills\/review-exchange\/\n!\/skills\/crit\/\n/)
  assert.throws(() => g('show', `${branch}:skills/crit/__pycache__/x.pyc`))
})

test('its pull request closed unmerged: Redraft opens the change again, drafted afresh on main; Discard drops it', async () => {
  const { bare, clone } = origin()
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  await land(c.id, s)
  assert.throws(() => redraft(c.id, '', s), /landed already/)
  s.changes[c.id].settled = { src: 'dropped' }
  let prompt = ''
  useDraftAgent(async (p) => {
    prompt = p.prompt
    return splitCrit()(p)
  })
  redraft(c.id, '', s)
  await settle(s, c.id)
  const d = s.changes[c.id]
  assert.equal(d.status, 'ready', d.error ?? '')
  assert.equal(d.commits, undefined)
  assert.equal(d.settled, undefined)
  assert.equal(d.drafts.length, 2)
  assert.doesNotMatch(prompt, /The folders hold the last draft/, 'drafted afresh, not on the closed draft')
  const again = await land(c.id, s)
  assert.equal(again.status, 'committed')
  again.settled = { src: 'dropped' }
  discard(c.id, s)
  assert.equal(s.changes[c.id].status, 'discarded')
})

test('a new skill hidden by the .gitignore list, left in the writable clone by an earlier attempt: Open PR still lands', async () => {
  const { root, bare, clone } = origin()
  const other = join(root, 'other')
  sh(root, 'clone', '-q', bare, other)
  writeFileSync(
    join(other, '.gitignore'),
    '/*\n!/.gitignore\n!/skills/\n/skills/*\n!/skills/review-pr/\n!/skills/revise/\n!/skills/review-exchange/\n',
  )
  sh(other, 'add', '.gitignore')
  sh(other, 'commit', '-qm', 'allowlist')
  sh(other, 'push', '-q', 'origin', 'HEAD:main')
  sh(clone, 'pull', '-q')
  const s = storeFor(bare, clone)
  resetHealth(s)
  useDraftAgent(splitCrit())
  const c = startChange({ instruction: 'split crit', sources: ['src'] }, s)
  await settle(s, c.id)
  assert.equal(s.changes[c.id].status, 'ready', s.changes[c.id].error ?? '')
  // what an earlier attempt left: the new skill's files, ignored there, with other text
  const dir = editDir(bare)
  mkdirSync(join(dir, 'skills', 'crit'), { recursive: true })
  writeFileSync(join(dir, 'skills', 'crit', 'SKILL.md'), 'an older attempt\n')
  const done = await land(c.id, s)
  assert.equal(done.status, 'committed')
  assert.match(sh(root, '--git-dir', bare, 'show', `${done.commits!.src.branch}:skills/crit/SKILL.md`), /name: crit/)
  assert.ok(!existsSync(join(dir, 'skills', 'crit')), 'the leftovers are gone')
})

// --- the checks alone ----------------------------------------------------------------------------------------------

const sk = (name: string, files: { path: string; before?: string; after?: string }[]) =>
  groupBySkill(
    'src',
    files.map((f) => ({ ...f, path: `${name}/${f.path}` })),
  )[0]
const ctx = (o: Partial<CheckCtx> = {}): CheckCtx => ({
  trees: { src: ['review-pr/SKILL.md', 'review-pr/scripts/crit.py', 'revise/SKILL.md'] },
  outside: { passages: {}, refs: [] },
  known: [],
  picks: [],
  paths: [],
  ...o,
})

test('contracts: kept, moved into a skill it points to, lost when nothing points there, stated when Concierge says it', () => {
  const crit = sk('crit', [
    { path: 'SKILL.md', after: `---\nname: crit\n---\n${NORM}\nPrint crit is at http://localhost:<port>\n` },
  ])
  const pointed = sk('review-pr', [
    { path: 'SKILL.md', before: `${NORM}\ncrit is at http://x\n`, after: 'Use the `crit` skill.\n' },
  ])
  const alone = sk('review-pr', [{ path: 'SKILL.md', before: `${NORM}\ncrit is at http://x\n`, after: 'Reviews.\n' }])
  const rows = (x: ChangeSkill) => contractRows([crit, x]).map((r) => [r.id, r.state])
  assert.deepEqual(rows(pointed), [
    ['crit-url', 'moved'],
    ['norm-finding', 'moved'],
  ])
  assert.deepEqual(rows(alone), [
    ['crit-url', 'stated'],
    ['norm-finding', 'lost'],
  ])
  // loaded by the same runs (the cost profile): moved, without a pointer
  assert.deepEqual(
    contractRows([crit, alone], { 'review-pr': ['crit'] }).map((r) => r.state),
    ['moved', 'moved'],
  )
})

test('nothing lost: a passage found again (reflowed, in another skill) is matched; one gone is listed', () => {
  const a = 'Never rewrite published history on a branch somebody else already reviewed, even for a typo.'
  const b = 'Ask the reviewer once when a thread has two readings that lead to different fixes.'
  const from = sk('revise', [{ path: 'SKILL.md', before: `# R\n\n${a}\n\n${b}\n`, after: '# R\n' }])
  const to = sk('crit', [{ path: 'SKILL.md', after: `# C\n\n- ${a.replace('branch ', 'branch\n  ')}\n` }])
  const ps = passagesOf([from, to])
  assert.deepEqual(
    ps.map((p) => [p.text.slice(0, 5), p.to]),
    [
      ['Never', 'crit'],
      ['Ask t', undefined],
    ],
  )
  // the agent's word: dropped on purpose
  assert.equal(passagesOf([from, to], {}, [ps[1].id])[1].dropped, 'owner')
  splitsOf([from, to], ps)
  assert.deepEqual(to.splitFrom, ['revise'])
})

test('references: a moved script named by its old path, a pointer to a skill not there, a removed skill a feature picks', () => {
  const crit = sk('crit', [
    { path: 'SKILL.md', after: '---\nname: crit\n---\nRun `scripts/crit.py`.\n' },
    { path: 'scripts/crit.py', after: 'x\n' },
  ])
  const rp = sk('review-pr', [
    {
      path: 'SKILL.md',
      before: 'Run `scripts/crit.py`.\n',
      after: 'Run `scripts/crit.py`.\nUse the `critter` skill.\n',
    },
    { path: 'scripts/crit.py', before: 'x\n' },
  ])
  const refs = refRows([crit, rp], ctx({ paths: ['review-pr/scripts/crit.py'] }))
  const broken = refs.filter((r) => !r.ok).map((r) => [r.skill, r.kind, r.ref, r.fix])
  assert.deepEqual(broken, [
    ['review-pr', 'moved', 'scripts/crit.py', 'crit/scripts/crit.py'],
    ['review-pr', 'skill', 'critter', undefined],
    ['review-pr', 'concierge', 'Concierge names review-pr/scripts/crit.py', 'crit/scripts/crit.py'],
  ])
  assert.ok(refs.some((r) => r.skill === 'crit' && r.kind === 'path' && r.ok))
  // a removed skill a feature picks: warned, with its replacement
  const gone = sk('revise', [{ path: 'SKILL.md', before: `# R\n\n${CRIT}\n` }])
  const into = sk('crit', [{ path: 'SKILL.md', after: `# C\n\n${CRIT}\n` }])
  const all = [into, gone]
  const checks = checksOf(all, ctx({ picks: [{ where: 'Revise command', skill: 'revise' }] }))
  assert.deepEqual(
    checks.refs.filter((r) => r.kind === 'pick').map((r) => [r.ref, r.fix]),
    [['Revise command: revise', 'crit']],
  )
})

test('a fix in place: a moved script, written whole when it went to another skill; a removed skill by its name', () => {
  const crit = sk('crit', [
    { path: 'SKILL.md', after: '---\nname: crit\n---\nRun `scripts/crit.py`.\n' },
    { path: 'scripts/crit.py', after: 'x\n' },
  ])
  const rp = sk('review-pr', [
    {
      path: 'SKILL.md',
      before: 'Run `scripts/crit.py`.\nKeep it short.\n',
      after: 'Run `scripts/crit.py`.\nKeep it brief.\n',
    },
    { path: 'scripts/crit.py', before: 'x\n' },
  ])
  const all = [crit, rp]
  const c = ctx()
  const row = refRows(all, c).find((r) => r.kind === 'moved')!
  rp.hunks.find((h) => h.file === 'SKILL.md')!.decision = 'reject' // (its own edit skipped: the fix keeps it skipped)
  fixRef(all, c, row)
  assert.equal(rp.files[0].after, 'Run `crit/scripts/crit.py`.\nKeep it short.\n')
  assert.ok(rp.hunks.every((h) => h.decision === undefined || h.file !== 'SKILL.md'))
  assert.equal(refRows(all, c).filter((r) => !r.ok).length, 0)
  // a pointer to a skill the change removes, folded into one: renamed by word, not inside another name
  const gone = sk('revise', [{ path: 'SKILL.md', before: '# R\n' }])
  gone.splitTo = ['crit']
  const ptr = sk('review-exchange', [
    { path: 'SKILL.md', before: '# X\n', after: '# X\nSee the `revise` skill, not revise-old.\n' },
  ])
  const two = [gone, ptr]
  const r2 = refRows(two, c).find((r) => r.kind === 'skill' && r.ref === 'revise')!
  assert.equal(r2.fix, 'crit')
  fixRef(two, c, r2)
  assert.equal(ptr.files[0].after, '# X\nSee the `crit` skill, not revise-old.\n')
})

test('a removed skill a feature uses: its pick switches to the replacement once the change lands and the replacement is there', () => {
  const s = storeFor('/nowhere.git', '/nowhere')
  const gone = sk('pr-turns', [{ path: 'SKILL.md', before: `# T\n\n${CRIT}\n` }])
  const into = sk('crit', [{ path: 'SKILL.md', after: `# C\n\n${CRIT}\n` }])
  gone.splitTo = ['crit']
  const c0 = ctx({
    picks: [
      { where: 'Turns', skill: 'pr-turns', feature: 'turns' },
      { where: 'Revise command', skill: 'pr-turns' },
    ],
  })
  const skills = [into, gone]
  s.changes.x = {
    id: 'x',
    title: 'Fold turns into crit',
    instruction: 'fold pr-turns into crit',
    sources: ['src'],
    drafts: [
      { n: 1, at: '', costUsd: 0, budgetUsd: 2, base: {}, skills, ctx: c0, checks: checksOf(skills, c0), dropped: [] },
    ],
    status: 'ready',
    at: '',
  }
  resetHealth(s)
  const view = changeDetail('x', s).draft!.checks.refs.filter((r) => r.kind === 'pick')
  // the feature's pick offers its switch; a slash command's is only said
  assert.deepEqual(
    view.map((r) => [r.ref, r.fix, 'canFix' in r && r.canFix]),
    [
      ['Turns: pr-turns', 'crit', true],
      ['Revise command: pr-turns', 'crit', false],
    ],
  )
  fixReference('x', view[0], s)
  assert.deepEqual(s.changes.x.switches, { turns: 'crit' })
  const shown = changeDetail('x', s).draft!.checks.refs.find((r) => r.ref === 'Turns: pr-turns')
  assert.equal(shown && 'switching' in shown && shown.switching, true)
  fixReference('x', view[0], s) // a click again: not switched
  assert.deepEqual(s.changes.x.switches, {})
  fixReference('x', view[0], s)
  // landed (its PR open): crit is on no source yet, so the feature keeps its skill
  s.changes.x.status = 'committed'
  const saved: object[] = []
  applySwitches(s, (p) => void saved.push(p))
  assert.equal(saved.length, 0)
  // merged and fetched: crit is there, the feature switches, once
  s.skills['src/crit'] = { ...s.skills['src/revise'], key: 'src/crit', name: 'crit' }
  applySwitches(s, (p) => void saved.push(p))
  applySwitches(s, (p) => void saved.push(p))
  assert.deepEqual(saved, [{ skills: { turns: 'crit' } }])
  assert.deepEqual(s.changes.x.switches, {})
})

test('a landed change across skills settles by what happened: carried by the text (squashed, resolved), or its PR closed', async () => {
  const s = storeFor('/nowhere.git', '/nowhere')
  const rp = sk('review-pr', [{ path: 'SKILL.md', before: 'Ask Claude.\nKeep.\n', after: 'Ask the agent.\nKeep.\n' }])
  const mk = (id: string) => {
    s.changes[id] = {
      id,
      title: 't',
      instruction: 'i',
      sources: ['src'],
      drafts: [
        {
          n: 1,
          at: '',
          costUsd: 0,
          budgetUsd: 2,
          base: {},
          skills: [rp],
          ctx: ctx(),
          checks: checksOf([rp], ctx()),
          dropped: [],
        },
      ],
      status: 'committed',
      commits: {
        src: { sha: 'abc', branch: 'concierge/change-x', base: 'main', pr: 'https://github.com/o/r/pull/3', files: [] },
      },
      at: id,
    }
  }
  mk('a')
  s.versions['src/review-pr'] = [
    {
      n: 4,
      hash: 'squashed',
      commit: 'c',
      at: '',
      seen: '',
      from: 'upstream',
      tokens: 1,
      overall: 1,
      axes: {},
      proposals: [],
    },
  ]
  const none: Parameters<typeof settleChanges>[2] = () => ({
    pr: async () => undefined,
    branch: async () => undefined,
    ancestor: async () => undefined,
  })
  // merged after main moved: other lines around it, its own in
  const text = { hash: 'squashed', files: [{ path: 'SKILL.md', text: '# New head\nAsk the agent.\nKeep.\n' }] }
  await settleChanges(
    () => text,
    () => '/x.git',
    none,
    s,
  )
  assert.deepEqual(s.changes.a.settled, { src: 'landed' })
  assert.equal(s.changes.a.made?.['src/review-pr'], 'squashed')
  assert.equal(s.versions['src/review-pr'][0].from, 'approved')
  s.skills['src/review-pr'].hash = 'squashed'
  assert.equal(changeFor('src/review-pr', s), undefined) // nothing coming
  // closed unmerged, the text as it was: dropped
  delete s.changes.a
  mk('b')
  const closed: Parameters<typeof settleChanges>[2] = () => ({
    pr: async () => 'CLOSED',
    branch: async () => true,
    ancestor: async () => false,
  })
  await settleChanges(
    () => ({ hash: 'h', files: [{ path: 'SKILL.md', text: 'Ask Claude.\nKeep.\n' }] }),
    () => '/x.git',
    closed,
    s,
  )
  assert.deepEqual(s.changes.b.settled, { src: 'dropped' })
  assert.equal(changeFor('src/review-pr', s), undefined)
})

test("a change asked in words: its sources are the ones the words name, the focus skill's, else agent-skills (owned only)", () => {
  const s = storeFor('/nowhere.git', '/nowhere')
  const place = (key: string, label: string, owned = true) => ({
    key,
    kind: 'source' as const,
    label,
    dir: '/x',
    commit: 'x',
    owned,
  })
  s.places.push(place('agent-skills', 'Agent skills'), place('work', 'Work skills'), place('theirs', 'Theirs', false))
  const sk = (place: string, name: string) => ({
    key: `${place}/${name}`,
    name,
    place,
    hash: 'h',
    tokens: 1,
    files: ['SKILL.md'],
    findings: [],
    contracts: [],
  })
  s.skills['work/globex-standup'] = sk('work', 'globex-standup')
  s.skills['theirs/crit'] = sk('theirs', 'crit')
  assert.deepEqual(pickSources('shorten everything', undefined, s), ['agent-skills'])
  assert.deepEqual(pickSources('move crit out of review-pr', undefined, s), ['src'])
  assert.deepEqual(pickSources('merge globex-standup into review-pr', undefined, s).sort(), ['src', 'work'])
  assert.deepEqual(pickSources('shorten it', 'globex-standup', s), ['work'])
  assert.deepEqual(pickSources('tidy the work skills', undefined, s), ['work'])
  assert.deepEqual(pickSources('crit only', undefined, s), ['agent-skills']) // (crit is in a source you do not own)
  useDraftAgent(async () => Promise.reject(new Error('no agent in this test')))
  const c = startChange({ instruction: 'shorten globex-standup' }, { ...s, changes: {} })
  assert.deepEqual(c.sources, ['work']) // (the stub stays: the draft runs on in the background)
})

test("a company's skills stay in its own source: told to the agent for each source whose name says so", () => {
  const place = (key: string, url: string) => ({ key, kind: 'source' as const, label: key, url, folder: '' })
  const s = {
    places: [
      place('Work', 'https://github.com/o/globex-skills.git'),
      place('Mine', 'https://github.com/o/agent-skills'),
    ],
    skills: { a: { name: 'globex-standup' }, b: { name: 'review-pr' } },
  } as unknown as Parameters<typeof keptApart>[0]
  assert.deepEqual(keptApart(s), [{ prefix: 'globex-', label: 'Work' }]) // (no skill is called agent-…: nothing to say)
  assert.match(STANCE(keptApart(s)), /globex-\* skills belong only in Work\./)
  assert.doesNotMatch(STANCE(), /belong only/)
})
