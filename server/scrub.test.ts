import assert from 'node:assert/strict'
import { test } from 'node:test'

test('known secrets never survive into what is stored or shown', async () => {
  process.env.LINEAR_API_KEY = 'lin_api_SECRETSECRETSECRET123'
  const { scrub, forgetSecretCache } = await import('./scrub.ts')
  forgetSecretCache()
  assert.equal(scrub('Bearer lin_api_SECRETSECRETSECRET123 used'), 'Bearer *** used')
  assert.equal(scrub('nothing secret here'), 'nothing secret here')
  assert.equal(scrub('twice lin_api_SECRETSECRETSECRET123 and lin_api_SECRETSECRETSECRET123'), 'twice *** and ***')
})

test('the keys file is replaced whole, never written in place: readable only by you, and a reader of the old one still has it all', async () => {
  const { closeSync, existsSync, openSync, readFileSync, statSync } = await import('node:fs')
  const { saveSecrets, SECRETS_FILE } = await import('./scrub.ts')
  saveSecrets({ sentryToken: 'first-token-0001' }) // the folder is made if it isn't there
  assert.equal(statSync(SECRETS_FILE).mode & 0o777, 0o600)
  const before = readFileSync(SECRETS_FILE, 'utf8')
  const fd = openSync(SECRETS_FILE, 'r')
  try {
    saveSecrets({ sentryHost: 'https://sentry.example' })
    assert.equal(readFileSync(fd, 'utf8'), before)
  } finally {
    closeSync(fd)
  }
  assert.deepEqual(JSON.parse(readFileSync(SECRETS_FILE, 'utf8')), {
    sentryToken: 'first-token-0001',
    sentryHost: 'https://sentry.example',
  })
  assert.equal(statSync(SECRETS_FILE).mode & 0o777, 0o600)
  assert.ok(!existsSync(SECRETS_FILE + '.tmp'))
})

test('keys another machine wrote to the file since it was read here survive a save', async () => {
  const { readFileSync, writeFileSync } = await import('node:fs')
  const { readSecrets, saveSecrets, SECRETS_FILE } = await import('./scrub.ts')
  saveSecrets({ sentryToken: 'first-token-0001' })
  // the file as it arrives from the other machine, with a key this one has not read
  writeFileSync(SECRETS_FILE, JSON.stringify({ ...readSecrets(), webhookSecret: 'made-elsewhere-0002' }))
  saveSecrets({ sentryHost: 'https://sentry.example' })
  const kept = JSON.parse(readFileSync(SECRETS_FILE, 'utf8'))
  assert.equal(kept.webhookSecret, 'made-elsewhere-0002')
  assert.equal(kept.sentryHost, 'https://sentry.example')
  assert.equal(readSecrets().webhookSecret, 'made-elsewhere-0002')
})

test('a keys file that cannot be read is kept as it is: a save over it is refused, and says which file', async () => {
  const { readFileSync, writeFileSync } = await import('node:fs')
  const { readSecrets, rereadSecrets, saveSecrets, SECRETS_FILE } = await import('./scrub.ts')
  const error = console.error
  console.error = () => {}
  try {
    for (const cut of ['{\n  "sentryToken": "first-token-0001",\n  "webhookSec', '']) {
      writeFileSync(SECRETS_FILE, cut)
      rereadSecrets()
      assert.deepEqual(readSecrets(), {}) // nothing can be read from it, and the server goes on
      assert.throws(
        () => saveSecrets({ sentryHost: 'https://sentry.example' }),
        (e: Error) => !(e instanceof SyntaxError) && e.message.includes(SECRETS_FILE),
      )
      assert.equal(readFileSync(SECRETS_FILE, 'utf8'), cut)
    }
    // put right by hand, it is read and saved again
    writeFileSync(SECRETS_FILE, '{"sentryToken":"first-token-0001"}')
    saveSecrets({ sentryHost: 'https://sentry.example' })
    assert.equal(JSON.parse(readFileSync(SECRETS_FILE, 'utf8')).sentryToken, 'first-token-0001')
  } finally {
    console.error = error
  }
})
