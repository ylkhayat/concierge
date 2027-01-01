// A skill source gives the agents its skills (skills/<name>/SKILL.md) and its commands (commands/<name>.md), each
// command as a skill of its name; a skill and a command of one name: the skill.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-sources-'))
process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'rd-sources-config-')) // never the real config.json
const { config } = await import('./store.ts')
const { fetchSourcesNow, sourceSkills, sourceSyncs, withRepo } = await import('./setup.ts')
const { carryHistory } = await import('./skillHealthRun.ts')
const { CONCIERGE_SKILLS } = await import('./agentHome.ts')

test('a source gives its skills and its commands, each command as a skill of its name', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'rd-source-repo-'))
  const put = (f: string, t: string) => {
    mkdirSync(join(repo, f, '..'), { recursive: true })
    writeFileSync(join(repo, f), t)
  }
  put('skills/review-stack/SKILL.md', '---\ndescription: a skill\n---\n')
  put('commands/globex-exec.md', '---\ndescription: a command\n---\nbody')
  put('commands/review-stack.md', 'a command named like the skill')
  for (const a of [
    ['init', '-q'],
    ['add', '.'],
    ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x'],
  ])
    execFileSync('git', ['-C', repo, ...a])
  config.skillSources = [repo]
  const got = await sourceSkills()
  assert.deepEqual(
    got.map((s) => s.name),
    ['globex-exec', 'review-stack'],
  )
  assert.ok(got.every((s) => s.source && got[0].source === s.source)) // both from that one source
  assert.match(readFileSync(join(CONCIERGE_SKILLS, 'globex-exec', 'SKILL.md'), 'utf8'), /a command/)
  assert.match(readFileSync(join(CONCIERGE_SKILLS, 'review-stack', 'SKILL.md'), 'utf8'), /a skill/) // the skill, not the command
})

// sync converges with no step of yours: the repositories online are the truth, the clones and the links follow
const repoOf = (files: Record<string, string>) => {
  const repo = mkdtempSync(join(tmpdir(), 'rd-sync-repo-'))
  execFileSync('git', ['-C', repo, 'init', '-q'])
  commit(repo, files)
  return repo
}
const commit = (repo: string, files: Record<string, string | null>) => {
  for (const [f, t] of Object.entries(files)) {
    if (t === null) execFileSync('git', ['-C', repo, 'rm', '-rq', f])
    else {
      mkdirSync(join(repo, f, '..'), { recursive: true })
      writeFileSync(join(repo, f), t)
    }
  }
  execFileSync('git', ['-C', repo, 'add', '-A'])
  execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x', '--allow-empty'])
}
const linked = () => readdirSync(CONCIERGE_SKILLS).sort()

test('a skill added upstream is linked on the next fetch, one deleted is unlinked; the sync says what changed', async () => {
  const repo = repoOf({ 'skills/a/SKILL.md': 'a', 'skills/b/SKILL.md': 'b' })
  config.skillSources = [repo]
  await fetchSourcesNow()
  assert.deepEqual(linked(), ['a', 'b'])
  assert.deepEqual(sourceSyncs()[repo].changes, ['cloned: 2 skills'])
  commit(repo, { 'skills/c/SKILL.md': 'c', 'skills/b': null })
  await fetchSourcesNow()
  assert.deepEqual(linked(), ['a', 'c']) // no dangling link to b
  assert.deepEqual(sourceSyncs()[repo].changes, ['+ c', '− b'])
  await fetchSourcesNow()
  assert.deepEqual(sourceSyncs()[repo].changes, []) // nothing new: nothing said
})

test('a skill moved to another source stays linked once, from its new source', async () => {
  const work = repoOf({ 'skills/stack/SKILL.md': 'work copy', 'skills/w/SKILL.md': 'w' })
  const mine = repoOf({ 'skills/m/SKILL.md': 'm' })
  config.skillSources = [mine, work]
  await fetchSourcesNow()
  assert.deepEqual(linked(), ['m', 'stack', 'w'])
  commit(mine, { 'skills/stack/SKILL.md': 'moved here' })
  commit(work, { 'skills/stack': null })
  await fetchSourcesNow()
  assert.deepEqual(linked(), ['m', 'stack', 'w'])
  assert.match(readFileSync(join(CONCIERGE_SKILLS, 'stack', 'SKILL.md'), 'utf8'), /moved here/)
})

test('a source selected is synced alone: the other is not fetched, both stay linked', async () => {
  const { sourceSlug } = await import('./setup.ts')
  const one = repoOf({ 'skills/one/SKILL.md': 'one' })
  const two = repoOf({ 'skills/two/SKILL.md': 'two' })
  config.skillSources = [one, two]
  await fetchSourcesNow()
  const twoAt = sourceSyncs()[two].at
  commit(one, { 'skills/one-more/SKILL.md': 'more' })
  commit(two, { 'skills/two-more/SKILL.md': 'more' })
  await new Promise((r) => setTimeout(r, 5)) // (a later sync time than the first)
  await fetchSourcesNow(sourceSlug(one))
  assert.deepEqual(sourceSyncs()[one].changes, ['+ one-more'])
  assert.equal(sourceSyncs()[two].at, twoAt, 'the other source was not fetched')
  assert.deepEqual(linked(), ['one', 'one-more', 'two']) // two's new skill waits for its own sync
  await assert.rejects(fetchSourcesNow('not-a-source'), /not in your list/)
  await fetchSourcesNow(sourceSlug(two))
  assert.deepEqual(linked(), ['one', 'one-more', 'two', 'two-more'])
})

test('a source renamed on GitHub keeps its link form', () => {
  assert.equal(
    withRepo('https://github.com/ylkhayat/skills', 'ylkhayat/agent-skills'),
    'https://github.com/ylkhayat/agent-skills',
  )
  assert.equal(
    withRepo('git@github.com:ylkhayat/claude-private.git', 'ylkhayat/globex-skills'),
    'git@github.com:ylkhayat/globex-skills.git',
  )
})

test('a moved skill keeps its history and pending change, once; one in two sources keeps two', () => {
  const v = (n: number) => [{ n }] as never
  const s = { versions: { 'old/x': v(3), 'a/y': v(1) }, proposals: {} as never, gone: {} }
  ;(s.proposals as Record<string, unknown>)['old/x'] = { key: 'old/x', place: 'old', status: 'pending' }
  carryHistory(
    { 'old/x': { name: 'x' }, 'a/y': { name: 'y' } },
    { 'new/x': { name: 'x' }, 'a/y': { name: 'y' }, 'b/y': { name: 'y' } },
    s,
  )
  assert.deepEqual(Object.keys(s.versions).sort(), ['a/y', 'new/x'])
  assert.equal((s.versions as Record<string, { n: number }[]>)['new/x'][0].n, 3)
  assert.equal((s.proposals as Record<string, { place: string }>)['new/x'].place, 'new')
  // run again with the same sets: nothing moves (no flapping)
  carryHistory(
    { 'new/x': { name: 'x' }, 'a/y': { name: 'y' }, 'b/y': { name: 'y' } },
    { 'new/x': { name: 'x' }, 'a/y': { name: 'y' }, 'b/y': { name: 'y' } },
    s,
  )
  assert.deepEqual(Object.keys(s.versions).sort(), ['a/y', 'new/x'])
})

test("a source's commands and org-skills are checked like its skills, under that source", async () => {
  const repo = repoOf({
    'skills/s/SKILL.md': '---\ndescription: s\n---\nA skill.',
    'commands/globex-exec.md': '---\ndescription: run it\n---\nALWAYS do it. NEVER skip it. You MUST do it.',
    'org-skills/flag/SKILL.md': '---\ndescription: a flag\n---\nOrg.',
  })
  config.skillSources = [repo]
  const { healthStore } = await import('./skillHealthStore.ts')
  healthStore().owned[repo] = { owned: true, at: Date.now() }
  await fetchSourcesNow()
  const byName = new Map(Object.values(healthStore().skills).map((k) => [k.name, k]))
  const cmd = byName.get('globex-exec')
  assert.ok(cmd?.score, 'the command has scores')
  assert.equal(cmd.file, 'globex-exec.md')
  assert.equal(cmd.place, byName.get('s')?.place) // the same source as its skills
  assert.ok(byName.get('flag')?.score)
})

test('a fork lands a command in commands/<name>.md, a skill in skills/<name>/', async () => {
  const { forkPrefix } = await import('./skillHealthRun.ts')
  const dir = repoOf({ 'skills/a/SKILL.md': 'a' })
  assert.equal(
    join(await forkPrefix(dir, { name: 'run-it', file: 'run-it.md' }), 'run-it.md'),
    join('commands', 'run-it.md'),
  )
  assert.equal(join(await forkPrefix(dir, { name: 'b' }), 'SKILL.md'), join('skills', 'b', 'SKILL.md'))
})

test('a skill of yours: local when no repository has it, else named by the repository it is in', async () => {
  const { homeOf } = await import('./skillHealthRun.ts')
  const repo = repoOf({ 'skills/t/SKILL.md': 't' })
  execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/o/agent-skills'])
  assert.deepEqual(await homeOf(join(repo, 'skills', 't')), { home: 'https://github.com/o/agent-skills' })
  const loose = mkdtempSync(join(tmpdir(), 'rd-loose-'))
  mkdirSync(join(loose, 'mine'))
  writeFileSync(join(loose, 'mine', 'SKILL.md'), 'x')
  assert.deepEqual(await homeOf(join(loose, 'mine')), { local: true })
  writeFileSync(join(repo, 'skills', 'untracked.md'), 'x') // in a checkout but not tracked: still local
  assert.deepEqual(await homeOf(join(repo, 'skills', 'untracked.md')), { local: true })
})

test('sources take the names you give them; a local skill is offered the source its prefix went to first, never picked', async () => {
  const { nameSource, sourceName, homesFor, prefixOf } = await import('./skillHealthRun.ts')
  const { healthStore } = await import('./skillHealthStore.ts')
  config.skillSources = ['https://github.com/o/agent-skills', 'https://github.com/o/globex-skills']
  assert.equal(sourceName('https://github.com/o/globex-skills'), 'o/globex-skills')
  nameSource('https://github.com/o/globex-skills', 'Work')
  assert.equal(sourceName('https://github.com/o/globex-skills'), 'Work')
  assert.throws(() => nameSource('https://github.com/x/y', 'Nope'))
  assert.equal(prefixOf('globex-exec'), 'globex-')
  const s = healthStore()
  s.places = config.skillSources.map((url, i) => ({
    key: `k${i}`,
    kind: 'source',
    label: sourceName(url),
    url,
    dir: '',
    commit: '',
    owned: true,
  }))
  assert.deepEqual(
    homesFor('globex-new').map((h) => h.last),
    [false, false],
  ) // nothing remembered: no pick
  config.skillHomes = { skills: {}, prefixes: { 'globex-': 'https://github.com/o/globex-skills' } }
  assert.deepEqual(homesFor('globex-new')[0], { url: 'https://github.com/o/globex-skills', label: 'Work', last: true })
})

test("a command's references: linked beside its SKILL.md, so the path its text names is there", async () => {
  const repo = repoOf({
    'commands/work.md': 'Read `references/mono.md` first.\n',
    'commands/plain.md': 'No detail.\n',
    'commands/references/mono.md': 'the profile\n',
  })
  config.skillSources = [repo]
  await sourceSkills()
  assert.match(readFileSync(join(CONCIERGE_SKILLS, 'work', 'references', 'mono.md'), 'utf8'), /the profile/)
  assert.deepEqual(readdirSync(join(CONCIERGE_SKILLS, 'plain')), ['SKILL.md']) // names none: gets none
})

test('asked for by several at once, the sources are fetched one after the other: every link is there', async () => {
  const repos = ['p', 'q', 'r'].map((n) => repoOf({ [`skills/${n}/SKILL.md`]: n }))
  config.skillSources = repos
  const { installSourceSkills } = await import('./setup.ts')
  await Promise.all([fetchSourcesNow(), installSourceSkills().catch(() => {}), sourceSkills()])
  assert.deepEqual(linked(), ['p', 'q', 'r'])
  assert.deepEqual(
    repos.map((r) => sourceSyncs()[r].error),
    [undefined, undefined, undefined],
  )
})

test('Settings: a source just added is said to be fetched, not empty; the page is told when it is there, or why not', async () => {
  const { setupView } = await import('./routes/setup.ts')
  const { live } = await import('./live.ts')
  const one = repoOf({ 'skills/one/SKILL.md': 'one' })
  const two = repoOf({ 'skills/two/SKILL.md': 'two' })
  const gone = join(tmpdir(), 'rd-no-such-source')
  config.skillSources = [one]
  const before = await setupView(false, true)
  assert.deepEqual(before.skillsFetched, { [one]: '' })
  config.skillSources = [one, two, gone]
  const told = new Promise<void>((r) => live.on('stale', (p: string[]) => p.includes('/setup') && r()))
  const now = await setupView() // at once: what was known
  assert.deepEqual(now.skillSources, [one, two, gone])
  assert.equal(now.skillsFetched[two], undefined)
  await told
  const then = await setupView()
  assert.deepEqual(then.skills.map((s) => s.name).sort(), ['one', 'two'])
  assert.equal(then.skillsFetched[two], '')
  assert.ok(then.skillsFetched[gone])
})
