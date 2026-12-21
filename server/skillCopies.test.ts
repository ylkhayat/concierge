// Copies that settle on their own (skillCopies.ts), against a bare repository on disk and a scratch home: a copy that
// holds nothing new is put aside and linked, a link into an old clone is pointed at the source, a copy with edits of its
// own goes to the source as a PR first and is linked once that PR is merged, and a working tree with uncommitted
// changes is left as it is and said. Never the real ~/.claude.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'skill-copies-'))
process.env.HOME = home
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'skill-copies-state-'))
process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'skill-copies-config-'))
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
})
const { state } = await import('./store.ts')
;(state.settings as { publish?: boolean }).publish = true // the PR goes to a local bare repository
const { saveConfig } = await import('./config.ts')
const { fetchSourcesNow, sourceSlug, sourceSyncs } = await import('./setup.ts')
const { healthDetail, healthView, useLandingProbe } = await import('./skillHealthRun.ts')
const { healthStore } = await import('./skillHealthStore.ts')
const { forgetPrAsks, newFiles, normText } = await import('./skillCopies.ts')
const { usePrOpener } = await import('./skillCommit.ts')
const { STATE_DIR } = await import('./paths.ts')

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const put = (f: string, t: string) => {
  mkdirSync(join(f, '..'), { recursive: true })
  writeFileSync(f, t)
}
const skill = (name: string, body: string) => `---\nname: ${name}\ndescription: Does ${name}.\n---\n${body}\n`

// the source: two versions of revise and of the ship command, one of the others
const root = mkdtempSync(join(tmpdir(), 'skill-copies-origin-'))
const bare = join(root, 'agent-skills.git'),
  seed = join(root, 'seed')
sh(root, 'init', '-q', '--bare', '-b', 'main', bare)
sh(root, 'clone', '-q', bare, seed)
put(join(seed, 'skills', 'revise', 'SKILL.md'), skill('revise', 'Revise the draft.'))
put(join(seed, 'commands', 'ship.md'), 'Ship it.\n')
for (const n of ['rel', 'ahead', 'dirty']) put(join(seed, 'skills', n, 'SKILL.md'), skill(n, `Do ${n}.`))
sh(seed, 'add', '.')
sh(seed, 'commit', '-q', '-m', 'v1')
put(join(seed, 'skills', 'revise', 'SKILL.md'), skill('revise', 'Revise the draft, then read it once more.'))
put(join(seed, 'commands', 'ship.md'), 'Ship it, then watch the checks.\n')
put(join(seed, 'skills', 'rel', 'SKILL.md'), skill('rel', 'Do rel, carefully.'))
sh(seed, 'commit', '-q', '-am', 'v2')
sh(seed, 'push', '-q', 'origin', 'HEAD:main')

const opened: string[][] = []
usePrOpener(async (args) => (opened.push(args), { ok: true, stdout: 'https://github.com/o/r/pull/12\n', stderr: '' }))
let prState: 'OPEN' | 'MERGED' | 'CLOSED' = 'OPEN'
useLandingProbe({ pr: async () => prState, branch: async () => true, ancestor: async () => false })

const S = join(home, '.claude', 'skills'),
  C = join(home, '.claude', 'commands')
const clone = join(STATE_DIR, 'skill-sources', sourceSlug(bare))

// your ~/.claude: revise as its first version (spacing changed), ship.md as its first version, rel a link into an old
// clone of its first version, ahead with edits of its own, dirty a link into a checkout with uncommitted changes
put(join(S, 'revise', 'SKILL.md'), skill('revise', 'Revise   the\n  draft.'))
put(join(C, 'ship.md'), 'Ship it.\n')
const old = mkdtempSync(join(tmpdir(), 'skill-copies-oldclone-'))
put(join(old, 'skills', 'rel', 'SKILL.md'), skill('rel', 'Do rel.'))
mkdirSync(S, { recursive: true })
symlinkSync(join(old, 'skills', 'rel'), join(S, 'rel'))
put(join(S, 'ahead', 'SKILL.md'), skill('ahead', 'Do ahead, the way only this machine knows.'))
const work = mkdtempSync(join(tmpdir(), 'skill-copies-checkout-'))
sh(work, 'init', '-q')
put(join(work, 'skills', 'dirty', 'SKILL.md'), skill('dirty', 'Do dirty.'))
sh(work, 'add', '.')
sh(work, 'commit', '-q', '-m', 'mine')
put(join(work, 'skills', 'dirty', 'SKILL.md'), skill('dirty', 'Do dirty, half edited.'))
symlinkSync(join(work, 'skills', 'dirty'), join(S, 'dirty'))

saveConfig({ skillSources: [bare], sourceNames: { [bare]: 'agent-skills' } })
healthStore().owned[bare] = { owned: true, at: Date.now() } // ours (no GitHub to ask)

const linksTo = (p: string) => (lstatSync(p).isSymbolicLink() ? readlinkSync(p) : undefined)

test('newFiles: a copy holds nothing new when each file is a text its path once had, whitespace aside', () => {
  const h = new Map([['SKILL.md', new Set([normText('a b\nc'), normText('d')])]])
  assert.deepEqual(newFiles([{ path: 'SKILL.md', text: 'a  b c\n' }], h), [])
  assert.equal(newFiles([{ path: 'SKILL.md', text: 'a b c d' }], h).length, 1)
  assert.equal(newFiles([{ path: 'notes.md', text: 'd' }], h).length, 1) // a file the source never had
})

test('your copies settle on their own: behind is put aside and linked, ahead is a PR first, dirty is left and said', async () => {
  await fetchSourcesNow()
  const s = healthStore()
  const k = (n: string) => s.copySettle[`${sourceSlug(bare)}/${n}`]

  // behind, a folder: put aside into Concierge's state (nothing deleted), and linked to the source's clone
  assert.equal(linksTo(join(S, 'revise')), join(clone, 'skills', 'revise'))
  assert.equal(k('revise').fate, 'aside')
  const aside = k('revise').aside!.replace(/^~/, home)
  assert.match(readFileSync(join(aside, 'SKILL.md'), 'utf8'), /Revise {3}the/)
  assert.ok(aside.startsWith(join(STATE_DIR, 'skill-health', 'stale-copies')))
  // behind, a command file
  assert.equal(linksTo(join(C, 'ship.md')), join(clone, 'commands', 'ship.md'))
  assert.equal(k('ship').fate, 'aside')
  // a link into an old clone: pointed at the source; the old clone untouched
  assert.equal(linksTo(join(S, 'rel')), join(clone, 'skills', 'rel'))
  assert.equal(k('rel').fate, 'repointed')
  assert.ok(existsSync(join(old, 'skills', 'rel', 'SKILL.md')))
  // dirty: untouched, said
  assert.equal(linksTo(join(S, 'dirty')), join(work, 'skills', 'dirty'))
  assert.equal(k('dirty').fate, 'blocked')
  assert.match(k('dirty').why!, /uncommitted changes in/)
  // ahead: a PR with its edits, opened on the source; the copy stays while it is open
  assert.equal(k('ahead').fate, 'pr')
  assert.equal(k('ahead').pr, 'https://github.com/o/r/pull/12')
  assert.equal(opened.length, 1)
  const branch = opened[0][opened[0].indexOf('--head') + 1]
  assert.match(sh(root, '--git-dir', bare, 'show', `${branch}:skills/ahead/SKILL.md`), /only this machine knows/)
  assert.equal(sh(root, '--git-dir', bare, 'log', '-1', '--format=%s', 'main'), 'v2') // main untouched
  assert.ok(!lstatSync(join(S, 'ahead')).isSymbolicLink())
  // said once, in the source's last sync
  const said = sourceSyncs()[bare].changes
  assert.ok(said.includes('revise: your old copy was put aside and linked to agent-skills'), said.join('; '))
  assert.ok(said.some((l) => l.startsWith('ahead: ') && l.includes('PR #12')))
  // the page: a status, and nothing of them waits on you
  const d = await healthDetail(`${sourceSlug(bare)}/revise`)
  assert.equal(d.settle?.fate, 'aside')
  // (dirty can't settle: its copy is still proposed as the newest, as before)
  const proposed = Object.values(s.proposals).filter((p) => p.origin === 'copies' && p.status === 'pending')
  assert.deepEqual(
    proposed.map((p) => p.name),
    ['dirty'],
  )
  assert.deepEqual(
    healthView()
      .skills.filter((r) => r.proposal?.origin === 'copies')
      .map((r) => r.name),
    ['dirty'],
  )

  // a second check: the same (nothing moved again, no second PR), the open PR kept
  forgetPrAsks()
  await fetchSourcesNow()
  assert.equal(opened.length, 1)
  assert.equal(k('revise').fate, 'aside')
  assert.equal(k('ahead').fate, 'pr')
  assert.ok(!lstatSync(join(S, 'ahead')).isSymbolicLink())
  assert.equal(k('dirty').fate, 'blocked')

  // the PR merged: linked, the copy kept aside
  prState = 'MERGED'
  forgetPrAsks()
  await fetchSourcesNow()
  assert.equal(linksTo(join(S, 'ahead')), join(clone, 'skills', 'ahead'))
  assert.equal(k('ahead').fate, 'aside')
  assert.match(readFileSync(join(k('ahead').aside!.replace(/^~/, home), 'SKILL.md'), 'utf8'), /only this machine/)
  assert.equal(opened.length, 1)

  // the checkout clean again: settles on the next check (its text is a version the source had: behind)
  sh(work, 'checkout', '-q', '--', '.')
  await fetchSourcesNow()
  assert.equal(linksTo(join(S, 'dirty')), join(clone, 'skills', 'dirty'))
  assert.equal(k('dirty').fate, 'repointed')
})
