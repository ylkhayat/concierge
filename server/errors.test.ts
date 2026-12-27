import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classify, Classed, retryOrStop, timedOut, unreadAnswer, type Kind } from './errors.ts'

// two real wordings per kind (git, gh and the agents' tools, as they print them)
const SAID: Record<Exclude<Kind, 'unknown' | 'timeout'>, string[]> = {
  conflict: [
    'Auto-merging src/a.ts\nCONFLICT (content): Merge conflict in src/a.ts\nerror: could not apply 3f2a9c1... Add the flag\nhint: Resolve all conflicts manually',
    "error: Merging is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nfatal: Exiting because of an unresolved conflict.\nAutomatic merge failed; fix conflicts and then commit the result. Merge conflict in b.ts",
  ],
  permission: [
    'error: insufficient permission for adding an object to repository database .git/objects\nfatal: failed to write object\nerror: could not apply 3f2a9c1... Add the flag',
    "fatal: Unable to create '/clones/r/.git/worktrees/pool-3/index.lock': Permission denied",
  ],
  hook: [
    "husky - pre-push hook exited with code 1 (error)\nsrc/other.ts(12,3): error TS2322: Type 'string' is not assignable to type 'number'.\nerror: failed to push some refs to 'github.com:o/r.git'",
    "remote: error: commit message does not match the convention\n ! [remote rejected] feat/x -> feat/x (pre-receive hook declined)\nerror: failed to push some refs to 'github.com:o/r.git'",
  ],
  refused: [
    " ! [rejected]        feat/x -> feat/x (non-fast-forward)\nerror: failed to push some refs to 'github.com:o/r.git'\nhint: Updates were rejected because the tip of your current branch is behind",
    'remote: error: GH006: Protected branch update failed for refs/heads/main.\n ! [remote rejected] main -> main (protected branch hook declined)',
  ],
  'no-session': [
    'The run you replied to has no agent session any more (Claude cleaned it up). Run it again to start a new one.',
    '{"type":"result","subtype":"error_during_execution","is_error":true}',
  ],
  quota: ["You've hit your 5-hour window: it resets at 3pm", 'Claude AI usage limit reached|1765300000'],
  network: [
    "fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host: github.com",
    'Error: read ECONNRESET\n    at TLSWrap.onStreamRead',
  ],
  unread: [
    unreadAnswer('there is no deck-next block in it'),
    unreadAnswer(`its JSON does not parse: Unexpected token 'r', "rate limit"... is not valid JSON`), // not a quota
  ],
}

for (const [kind, texts] of Object.entries(SAID))
  test(`${kind}: read from the tools' own words`, () => {
    for (const t of texts) assert.equal(classify(t).kind, kind, t)
    assert.ok(classify(texts[0]).why.length > 10)
  })

test('a permission error is never a conflict, even when git says "could not apply" after it', () => {
  const t =
    'error: insufficient permission for adding an object to repository database .git/objects\nerror: could not apply 3f2a9c1... x\nCONFLICT (content): Merge conflict in a.ts'
  const c = classify(t)
  assert.equal(c.kind, 'permission')
  assert.equal(c.remedy?.act, 'side')
  assert.equal(c.remedy?.text, "Make the repository's .git writable again")
  assert.match(c.remedy!.brief!, /insufficient permission for adding an object/) // what failed
  assert.match(c.remedy!.brief!, /Where: \.git\/objects/) // and where
  assert.equal(classify('error: unable to create file src/a.ts: Permission denied').kind, 'permission')
  assert.equal(classify("EACCES: permission denied, open '/clones/r/.git/HEAD.lock'").kind, 'permission')
})

test("a commit subject or a file name in git's words is not what went wrong", () => {
  for (const t of [
    'Rebasing (2/5)\nerror: could not apply 3f2a9c1... Handle the rate limit of the API\nhint: Resolve all conflicts manually',
    'Auto-merging .husky/pre-push\nCONFLICT (content): Merge conflict in .husky/pre-push\nerror: could not apply 3f2a9c1... Add a husky pre-push hook',
    'CONFLICT (modify/delete): docs/permission denied on .git.md deleted in HEAD\nerror: could not apply abc1234... Explain "insufficient permission" errors',
    'Applying: Retry on ETIMEDOUT\nCONFLICT (content): Merge conflict in src/net.ts',
  ])
    assert.equal(classify(t).kind, 'conflict', t)
  // as git 2.54 prints a rebase that could not write: its progress and the error on one line, the commit named in a hint
  const real =
    'Rebasing (1/1)\rerror: insufficient permission for adding an object to repository database .git/objects\nhint: Could not execute the todo command\nhint:\nhint:     pick 06e7f38e8221b195aa8238fadcca6c3b43a0bc38 # Handle the usage limit\nhint:     git rebase --continue'
  assert.equal(classify(real).kind, 'permission')
  assert.equal(
    classify(
      real.replace(
        'insufficient permission for adding an object to repository database .git/objects',
        'something else',
      ),
    ).kind,
    'unknown',
  ) // the subject in the hint is not a quota
})

test('an ssh refusal is not a .git permission problem, and unknown words stay unknown', () => {
  assert.notEqual(
    classify('git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.').kind,
    'permission',
  )
  const u = classify("fatal: bad revision 'origin/nope'")
  assert.equal(u.kind, 'unknown')
  assert.equal(u.remedy, undefined)
  assert.match(u.why, /bad revision/)
  assert.equal(classify('').kind, 'unknown')
})

test('each kind names its way past it: a stale push is a Smart rebase, a protected branch is your call, a hook names what it printed', () => {
  assert.deepEqual(
    [classify(SAID.refused[0]).remedy?.act, classify(SAID.refused[0]).remedy?.action],
    ['action', 'smart-rebase'],
  )
  assert.equal(classify(SAID.refused[1]).remedy?.act, 'decide')
  assert.equal(
    classify('error: failed to push some refs\n ! [rejected] a -> a (stale info)').remedy?.action,
    'smart-rebase',
  )
  assert.equal(classify('! [rejected] a -> a (fetch first)').kind, 'refused')
  const h = classify(SAID.hook[0])
  assert.equal(h.remedy?.act, 'agent')
  assert.match(h.remedy!.text, /pre-push hook/)
  assert.match(h.remedy!.brief!, /TS2322/)
  assert.match(classify(SAID['no-session'][0]).remedy!.text, /new session with the result/)
  assert.equal(classify(SAID.quota[0]).remedy?.act, 'decide')
  assert.equal(classify('rate limit exceeded for this account').kind, 'quota')
  assert.equal(classify('connect ETIMEDOUT 140.82.121.3:443').kind, 'network')
})

test('the conflict loop goes again only for a conflict; anything else stops at once with its kind', () => {
  assert.equal(retryOrStop(SAID.conflict[0]).retry, true)
  // the agent ended its turn early and said nothing: the rebase is open, which is what an unresolved conflict looks like
  assert.deepEqual([retryOrStop('').retry, retryOrStop('').kind], [true, 'conflict'])
  for (const k of ['permission', 'hook', 'refused', 'no-session', 'quota', 'network'] as const)
    for (const t of SAID[k]) {
      const d = retryOrStop(t)
      assert.equal(d.retry, false, t)
      assert.equal(d.kind, k)
    }
  // the incident: the conflict agent's own git call failed on permissions, with a real conflict open beside it
  const d = retryOrStop(
    'error: could not apply 3f2a9c1... x\nerror: insufficient permission for adding an object to repository database .git/objects',
  )
  assert.deepEqual([d.retry, d.kind, d.remedy?.act], [false, 'permission', 'side'])
  const e = new Classed(d)
  assert.equal(e.kind, 'permission')
  assert.equal(e.remedy?.act, 'side')
  assert.match(e.message, /can't write/)
})

test('a working file git could not unlink is a permission problem, not a conflict', async () => {
  const { classify } = await import('./errors.ts')
  assert.equal(
    classify("error: unable to unlink old 'apps/web/src/a.ts': Permission denied\nerror: could not detach HEAD").kind,
    'permission',
  )
})

test('a call Concierge ended for taking too long carries its kind, and its words are read back into it', () => {
  const e = timedOut(120_000)
  assert.equal(e.kind, 'timeout')
  assert.equal(classify(e.message).kind, 'timeout')
  assert.match(e.message, /within 2 min/)
})
