import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { homeHere } from './providers.ts'
import { DRIVERS } from './signin.ts'
import { homeRel, SIGN_IN, signInFile } from './signinRules.ts'

test('a sign-in file travels or stays as its kind says, and nothing else is taken for one', () => {
  assert.equal(signInFile('accounts/work/claude/.credentials.json'), 'machine')
  assert.equal(signInFile('accounts/work/codex/auth.json'), 'machine')
  assert.equal(signInFile('accounts/g/gemini/.gemini/oauth_creds.json'), 'machine')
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

test("a removed account's sign-in is deleted, its other files stay, and an account again is left alone", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, existsSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { forgetRemoved } = await import('./signin.ts')
  const { toForget } = await import('./signinRules.ts')
  const dir = mkdtempSync(join(tmpdir(), 'forget-'))
  for (const [id, folder, file] of [
    ['old', 'claude', '.credentials.json'],
    ['back', 'codex', 'auth.json'],
    ['g', 'gemini', '.gemini/oauth_creds.json'],
  ]) {
    mkdirSync(join(dir, 'accounts', id, folder, '.gemini'), { recursive: true })
    writeFileSync(join(dir, 'accounts', id, folder, file), 'secret')
    writeFileSync(join(dir, 'accounts', id, folder, 'notes.md'), 'kept')
  }
  const removed = [
    { id: 'old', kind: 'claude' as const, at: '2026-01-01' },
    { id: 'back', kind: 'openai' as const, at: '2026-01-01' },
    { id: 'g', kind: 'gemini' as const, at: '2026-01-01' },
    { id: 'ollama', kind: 'llama' as const, at: '2026-01-01' },
  ]
  assert.deepEqual(toForget(removed, ['back']), [
    'accounts/old/claude/.credentials.json',
    'accounts/g/gemini/.gemini/oauth_creds.json',
  ])
  const gone = await forgetRemoved(removed, ['back'], dir)
  assert.equal(gone.length, 2)
  assert.ok(!existsSync(join(dir, 'accounts/old/claude/.credentials.json')))
  assert.ok(!existsSync(join(dir, 'accounts/g/gemini/.gemini/oauth_creds.json')))
  assert.ok(existsSync(join(dir, 'accounts/old/claude/notes.md')), 'what is not a sign-in stays')
  assert.ok(existsSync(join(dir, 'accounts/back/codex/auth.json')), 'an account that is one again keeps its sign-in')
  assert.deepEqual(await forgetRemoved(removed, ['back'], dir), [], 'a second pass finds nothing')
})

test('a sign-in that was working and fails two checks is lapsed here; one never signed in is not', async () => {
  const { DRIVERS, checkSignIns, lapsedSignIns, resetSignInsForTest } = await import('./signin.ts')
  resetSignInsForTest()
  const was = DRIVERS.openai
  let ok = true
  DRIVERS.openai = { ...was, signedIn: () => ok, who: () => undefined }
  try {
    const list = [
      { id: 'work', label: 'Work', kind: 'openai' as const },
      { id: 'new', label: 'New', kind: 'gemini' as const },
    ]
    const heard: [string, boolean][] = []
    const say = (id: string, l: boolean) => void heard.push([id, l])
    await checkSignIns(say, list) // work is signed in; new never was
    ok = false
    await checkSignIns(say, list)
    assert.deepEqual(lapsedSignIns(), [], 'one failed check can be a refresh caught halfway')
    await checkSignIns(say, list)
    assert.deepEqual(lapsedSignIns(), ['work'])
    ok = true
    await checkSignIns(say, list)
    assert.deepEqual(lapsedSignIns(), [])
    assert.deepEqual(heard, [
      ['work', true],
      ['work', false],
    ])
  } finally {
    DRIVERS.openai = was
    resetSignInsForTest()
  }
})

test("the Gemini CLI's own sign-in screen is read: Enter at its choice, then the address once it asks for the code", async () => {
  const { geminiAtChoice, geminiSignInUrl } = await import('./providers.ts')
  const choice = '\x1b[2K│ How would you like to authenticate for this project? │\n│ ● 1. Sign in with Google │'
  assert.ok(geminiAtChoice(choice))
  assert.equal(geminiSignInUrl(choice), undefined)
  const url =
    'https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=https%3A%2F%2Fcodeassist.google.com%2Fauthcode&state=abc'
  assert.equal(
    geminiSignInUrl(`Logging in with Google...\n${url}`),
    undefined,
    'not before it asks for the code: it may be half printed',
  )
  assert.equal(geminiSignInUrl(`${choice}\n\x1b[1m${url}\x1b[0m\n Enter the authorization code: `), url)
})

test("Concierge never does Google's sign-in itself: no token endpoint, no app id read out of the CLI", () => {
  const src = readFileSync(new URL('./providers.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /oauth2\.googleapis\.com|OAUTH_CLIENT_(ID|SECRET)|code_verifier/)
})
