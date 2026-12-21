// Committing an approved skill change, against a bare repository on disk (never a real remote).
import { withGrant } from './publish.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canPush, commitFiles, defaultBranch, editClone, revertCommit } from './skillCommit.ts'

Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t',
})
const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

function origin() {
  const root = mkdtempSync(join(tmpdir(), 'skill-commit-'))
  const bare = join(root, 'skills.git'),
    seed = join(root, 'seed')
  sh(root, 'init', '-q', '--bare', '-b', 'main', bare)
  sh(root, 'clone', '-q', bare, seed)
  mkdirSync(join(seed, 'skills', 'x'), { recursive: true })
  writeFileSync(join(seed, 'skills', 'x', 'SKILL.md'), '---\nname: x\n---\nOld line.\nKeep.\n')
  sh(seed, 'add', '.')
  sh(seed, 'commit', '-q', '-m', 'seed')
  sh(seed, 'push', '-q', 'origin', 'HEAD:main')
  return { root, bare }
}

test('a change is committed on a branch of its own and pushed; the default branch is untouched; Revert undoes it', async () => {
  const { root, bare } = origin()
  const dir = await editClone(bare, join(root, 'edits', 'x'))
  assert.equal(await defaultBranch(dir), 'main')
  assert.equal(await canPush(dir), true)
  const c = await withGrant('test', () =>
    commitFiles({
      dir,
      files: [{ path: 'skills/x/SKILL.md', edit: (now) => now.replace('Old line.\n', '') }],
      message: 'x: cut a line',
      branch: 'concierge/skill-x',
      how: 'push',
    }),
  )
  assert.equal(sh(root, '--git-dir', bare, 'rev-parse', 'concierge/skill-x'), c.sha)
  assert.equal(sh(root, '--git-dir', bare, 'log', '-1', '--format=%s', 'main'), 'seed')
  assert.equal(sh(root, '--git-dir', bare, 'show', `${c.sha}:skills/x/SKILL.md`), '---\nname: x\n---\nKeep.')
  const back = await withGrant('test', () => revertCommit(dir, c))
  assert.equal(sh(root, '--git-dir', bare, 'rev-parse', 'concierge/skill-x'), back)
  assert.match(readFileSync(join(dir, 'skills/x/SKILL.md'), 'utf8'), /Old line\./)
})

test('a file that changed since the proposal is refused before anything is committed', async () => {
  const { root, bare } = origin()
  const dir = await editClone(bare, join(root, 'edits', 'x'))
  await assert.rejects(
    commitFiles({
      dir,
      files: [
        {
          path: 'skills/x/SKILL.md',
          edit: (now) => {
            if (!now.includes('Something else')) throw new Error('changed since')
            return 'new'
          },
        },
      ],
      message: 'm',
      branch: 'b',
      how: 'push',
    }),
    /changed since/,
  )
  assert.throws(() => sh(root, '--git-dir', bare, 'rev-parse', '--verify', '-q', 'b'))
})

test('no right to push: canPush says so', async () => {
  const { root, bare } = origin()
  const dir = await editClone(bare, join(root, 'edits', 'x'))
  sh(dir, 'remote', 'set-url', '--push', 'origin', join(root, 'nowhere.git'))
  assert.equal(await canPush(dir), false)
})
