import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { commandFiles } from './commandFiles.ts'
import { dropEmptyIdentity } from './gitIdentity.ts'
import { checkSkill } from './skillHealth.ts'

const dir = mkdtempSync(join(tmpdir(), 'rd-cmd-'))
mkdirSync(join(dir, 'references'))
writeFileSync(join(dir, 'work.md'), '# Work\nRead `references/a.md`, or `references/gone.md`.\n')
writeFileSync(join(dir, 'references', 'a.md'), 'Then `references/b.md`.\n')
writeFileSync(join(dir, 'references', 'b.md'), 'b\n')
writeFileSync(join(dir, 'references', 'other.md'), "another command's\n")

test('a command is its file and the ones it names, theirs too; never another command’s', async () => {
  const files = await commandFiles(dir, 'work.md')
  assert.deepEqual(
    files.map((f) => f.path),
    ['work.md', 'references/a.md', 'references/b.md'],
  )
  const missing = checkSkill(
    { name: 'work', source: 's', files },
    { all: [], installed: new Set(), contracts: [] },
  ).filter((f) => f.rule === 'missing-ref')
  assert.deepEqual(
    missing.map((f) => f.other),
    ['references/gone.md'],
  )
})

test('through a link in ~/.claude/commands: read from where the command really is', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rd-cmd-home-'))
  symlinkSync(join(dir, 'work.md'), join(home, 'work.md'))
  assert.equal((await commandFiles(home, 'work.md')).length, 3)
})

test('an empty GIT_AUTHOR_NAME (as .env ships it) no longer stops a commit; a filled one stays', () => {
  const repo = mkdtempSync(join(tmpdir(), 'rd-ident-'))
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: '',
    GIT_AUTHOR_EMAIL: '',
    GIT_COMMITTER_NAME: 'kept',
  }
  execFileSync('git', ['-C', repo, 'init', '-q'])
  for (const [k, v] of [
    ['user.name', 'A'],
    ['user.email', 'a@b'],
  ])
    execFileSync('git', ['-C', repo, 'config', k, v])
  const commit = () =>
    execFileSync('git', ['-C', repo, 'commit', '-q', '--allow-empty', '-m', 'x'], { env, stdio: 'pipe' })
  assert.throws(commit, /empty ident name/)
  dropEmptyIdentity(env)
  commit()
  const by = execFileSync('git', ['-C', repo, 'log', '-1', '--format=%an %ae %cn'], { encoding: 'utf8' })
  assert.equal(by.trim(), 'A a@b kept')
})
