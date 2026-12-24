import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { homeHere } from './providers.ts'
import { DRIVERS } from './signin.ts'
import { homeRel, SIGN_IN, signInFile } from './signinRules.ts'

test('a sign-in file travels or stays as its kind says, and nothing else is taken for one', () => {
  assert.equal(signInFile('accounts/work/claude/.credentials.json'), 'machine')
  assert.equal(signInFile('accounts/work/codex/auth.json'), 'machine')
  assert.equal(signInFile('accounts/g/gemini/.gemini/oauth_creds.json'), 'shared')
  assert.equal(signInFile('accounts/work/claude/projects/x.jsonl'), undefined)
  assert.equal(
    signInFile('accounts/work/gemini/.credentials.json'),
    undefined,
    "another kind's file name is not this kind's sign-in",
  )
  assert.equal(signInFile('config.json'), undefined)
})

test('every kind answers every question: a rule, a driver, and files only where it has a folder', () => {
  for (const [kind, r] of Object.entries(SIGN_IN)) {
    assert.ok(DRIVERS[kind as keyof typeof DRIVERS].signedIn, `${kind} says whether it is signed in`)
    assert.equal(r.travels === 'none', r.files.length === 0, `${kind}: a sign-in file exactly when there is a sign-in`)
    if (r.files.length) assert.ok(r.folder, `${kind}: its sign-in is in a folder of its own`)
    // a sign-in you start from the page has somewhere to keep it
    if (DRIVERS[kind as keyof typeof DRIVERS].start) assert.ok(r.folder, `${kind} can be signed in, so it has a folder`)
  }
})

test("an account's folder is read as this machine's own, whoever added it", () => {
  const added = {
    id: 'work',
    label: 'Work',
    kind: 'claude' as const,
    home: '/home/a/.config/review-deck/accounts/work/claude',
  }
  assert.equal(homeRel('work', 'claude'), 'accounts/work/claude')
  assert.equal(
    homeHere(added, '/Users/b/.config/review-deck').home,
    '/Users/b/.config/review-deck/accounts/work/claude',
  )
  assert.equal(
    homeHere(added, '/home/a/.config/review-deck').home,
    added.home,
    'unchanged on the machine that added it',
  )
  const byHand = { ...added, home: '/srv/claude-work' }
  assert.equal(homeHere(byHand, '/Users/b/.config/review-deck').home, '/srv/claude-work', 'a path set by hand stays')
  assert.equal(
    homeHere({ id: 'claude', label: 'Claude', kind: 'claude' }, '/x').home,
    undefined,
    'the first account has none',
  )
})

test('what the machines send each other is decided by the table, not by a list of file names', () => {
  const src = readFileSync(new URL('./replica.ts', import.meta.url), 'utf8')
  assert.match(src, /signInFile\(rel\) === 'machine'/)
  assert.doesNotMatch(src, /credentials\\?\.json|auth\\?\.json|oauth_creds/, 'no sign-in file is named in replica.ts')
})
