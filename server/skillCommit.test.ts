// Committing an approved skill change, against a bare repository on disk (never a real remote).
import { withGrant } from './publish.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canPush, commitFiles, defaultBranch, editClone, revertCommit, usePrOpener } from './skillCommit.ts'

// gh stands in: each PR asked for is kept, and answers with its link (or, set, refuses)
const opened: string[][] = []
let refuse = false
usePrOpener(async (args) =>
  refuse
    ? { ok: false, stdout: '', stderr: 'pull request create failed' }
    : (opened.push(args), { ok: true, stdout: 'https://github.com/o/r/pull/7\n', stderr: '' }),
)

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

test('a change is a commit on a branch of its own, opened as a pull request; the default branch is untouched; Revert is a PR of its own', async () => {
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
    }),
  )
  assert.equal(sh(root, '--git-dir', bare, 'rev-parse', 'concierge/skill-x'), c.sha)
  assert.equal(sh(root, '--git-dir', bare, 'log', '-1', '--format=%s', 'main'), 'seed')
  // the clone is back on main: the page reads the source's text, not the PR's
  assert.equal(sh(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main')
  assert.match(readFileSync(join(dir, 'skills/x/SKILL.md'), 'utf8'), /Old line\./)
  assert.equal(c.pr, 'https://github.com/o/r/pull/7') // always a PR: a branch alone never reached main
  const asked = opened.at(-1)!
  assert.deepEqual(asked.slice(0, 2), ['pr', 'create'])
  assert.equal(asked[asked.indexOf('--head') + 1], 'concierge/skill-x')
  assert.equal(asked[asked.indexOf('--base') + 1], 'main')
  assert.equal(sh(root, '--git-dir', bare, 'show', `${c.sha}:skills/x/SKILL.md`), '---\nname: x\n---\nKeep.')
  // the PR merged (main fast-forwards to it) and its branch deleted, as GitHub does
  sh(root, '--git-dir', bare, 'update-ref', 'refs/heads/main', c.sha)
  sh(root, '--git-dir', bare, 'update-ref', '-d', 'refs/heads/concierge/skill-x')
  const back = await withGrant('test', () => revertCommit(dir, c))
  // the revert is a PR of its own, off main
  assert.equal(back, 'https://github.com/o/r/pull/7')
  assert.equal(opened.at(-1)![opened.at(-1)!.indexOf('--head') + 1], 'concierge/skill-x-revert')
  assert.equal(sh(root, '--git-dir', bare, 'log', '-1', '--format=%s', 'main'), 'x: cut a line') // main untouched by it
  assert.match(sh(root, '--git-dir', bare, 'log', '-1', '--format=%s', 'concierge/skill-x-revert'), /^Revert/)
  // back on main again, which has the change until the revert's PR merges
  assert.equal(sh(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main')
  assert.doesNotMatch(readFileSync(join(dir, 'skills/x/SKILL.md'), 'utf8'), /Old line\./)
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
    }),
    /changed since/,
  )
  assert.throws(() => sh(root, '--git-dir', bare, 'rev-parse', '--verify', '-q', 'b'))
})

test('no pull request came of it: the pushed branch is taken down again, so nothing is left on a branch alone', async () => {
  const { root, bare } = origin()
  const dir = await editClone(bare, join(root, 'edits', 'x'))
  refuse = true
  try {
    await assert.rejects(
      withGrant('test', () =>
        commitFiles({
          dir,
          files: [{ path: 'skills/x/SKILL.md', edit: (now) => now.replace('Old line.\n', '') }],
          message: 'x: cut a line',
          branch: 'concierge/skill-y',
        }),
      ),
      /gh pr create: pull request create failed; the pushed branch was removed again/,
    )
  } finally {
    refuse = false
  }
  assert.throws(() => sh(root, '--git-dir', bare, 'rev-parse', '--verify', '-q', 'concierge/skill-y'))
})

test('no right to push: canPush says so', async () => {
  const { root, bare } = origin()
  const dir = await editClone(bare, join(root, 'edits', 'x'))
  sh(dir, 'remote', 'set-url', '--push', 'origin', join(root, 'nowhere.git'))
  assert.equal(await canPush(dir), false)
})
