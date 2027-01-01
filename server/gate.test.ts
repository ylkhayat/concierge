import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { linkStoreTypes, writeGate } from './gate.ts'

const hasFlock = () => {
  try {
    execSync('command -v flock', { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

// a store as pnpm's global virtual store lays it out: links/<name>/<version>/<hash>/node_modules/<name>
async function pkg(links: string, name: string, version: string, hash = 'h1') {
  const d = join(links, name, version, hash, 'node_modules', name)
  await mkdir(d, { recursive: true })
  await writeFile(join(d, 'index.d.ts'), '')
}

test('each store gets its newest @types where the typings in it find them', async () => {
  await writeGate()
  const base = await mkdtemp(join(tmpdir(), 'store-types-'))
  const links = join(base, '.pnpm-store', 'v11', 'links')
  await pkg(links, '@types/react', '19.3.0')
  await pkg(links, '@types/react', '19.3.10')
  await pkg(links, '@types/react', '20.0.0-rc.1')
  await pkg(links, '@types/node', '22.1.0')
  await pkg(links, 'react', '19.3.1')
  await mkdir(join(links, 'node_modules', '@types'), { recursive: true })
  await symlink('../../@types/gone/1.0.0/h1/node_modules/@types/gone', join(links, 'node_modules', '@types', 'gone'))
  await linkStoreTypes([base, base, join(base, 'none')])
  const at = (n: string) => readlink(join(links, 'node_modules', '@types', n))
  assert.equal(await at('react'), '../../@types/react/19.3.10/h1/node_modules/@types/react') // newest release, not the rc
  assert.equal(await at('node'), '../../@types/node/22.1.0/h1/node_modules/@types/node')
  await assert.rejects(at('gone')) // a package the store no longer has loses its link
  await rm(base, { recursive: true, force: true })
})

test('a store links the @types version a checkout of ours uses, not the newest', async () => {
  await writeGate()
  const base = await mkdtemp(join(tmpdir(), 'store-types-'))
  const links = join(base, '.pnpm-store', 'v11', 'links')
  await pkg(links, '@types/react', '19.2.17')
  await pkg(links, '@types/react', '19.3.3')
  const top = join(base, 'repo')
  await mkdir(join(top, 'node_modules', '@types'), { recursive: true })
  await symlink(
    join(links, '@types/react/19.2.17/h1/node_modules/@types/react'),
    join(top, 'node_modules', '@types', 'react'),
  )
  await linkStoreTypes([base], [top])
  assert.equal(
    await readlink(join(links, 'node_modules', '@types', 'react')),
    '../../@types/react/19.2.17/h1/node_modules/@types/react',
  )
  await rm(base, { recursive: true, force: true })
})

test('a push only to side branches skips the typecheck; one to a PR branch runs it', async () => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { existsSync } = await import('node:fs')
  const { HOOKS_DIR } = await import('./paths.ts')
  await writeGate()
  const repo = await mkdtemp(join(tmpdir(), 'gate-'))
  const log = join(repo, 'log')
  await writeFile(join(repo, 'package.json'), JSON.stringify({ scripts: { typecheck: `echo ran >> ${log}` } }))
  await mkdir(join(repo, 'node_modules'))
  await promisify(execFile)('git', ['init', '-q', repo])
  const push = (refs: string) => {
    const r = promisify(execFile)(join(HOOKS_DIR, 'pre-push'), [], { cwd: repo })
    r.child.stdin?.end(refs)
    return r
  }
  await push('refs/heads/a 1 refs/heads/concierge/fix/a 0\n')
  assert.equal(existsSync(log), false)
  await push('refs/heads/a 1 refs/heads/concierge/fix/a 0\nrefs/heads/b 1 refs/heads/b 0\n')
  assert.equal(existsSync(log), true)
  await rm(repo, { recursive: true, force: true })
})

test('an agent on a stacked PR may push to side branches only: a PR branch is refused, nothing runs', async () => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { existsSync } = await import('node:fs')
  const { HOOKS_DIR } = await import('./paths.ts')
  const { sideOnlyEnv } = await import('./gate.ts')
  await writeGate()
  const repo = await mkdtemp(join(tmpdir(), 'gate-'))
  const log = join(repo, 'log')
  await writeFile(join(repo, 'package.json'), JSON.stringify({ scripts: { typecheck: `echo ran >> ${log}` } }))
  await mkdir(join(repo, 'node_modules'))
  await promisify(execFile)('git', ['init', '-q', repo])
  const push = (refs: string) => {
    const r = promisify(execFile)(join(HOOKS_DIR, 'pre-push'), [], { cwd: repo, env: sideOnlyEnv() })
    r.child.stdin?.end(refs)
    return r
  }
  await push('refs/heads/a 1 refs/heads/concierge/fix/a 0\n') // its side branch: fine
  await assert.rejects(push('refs/heads/a 1 refs/heads/a 0\n'), /pushed together by Publish/) // the PR branch itself
  await assert.rejects(
    push('refs/heads/a 1 refs/heads/concierge/fix/a 0\nrefs/heads/b 1 refs/heads/b 0\n'),
    /pushed together by Publish/,
  )
  assert.equal(existsSync(log), false)
  await rm(repo, { recursive: true, force: true })
})

// ponytail: needs flock (Linux, where agents run); macOS has none, so there the gate can't hold a push back
test(
  'two pushes typecheck one after the other, not side by side',
  { skip: !hasFlock() && 'no flock here' },
  async () => {
    process.env.DECK_TYPECHECKS = '1'
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const { readFile } = await import('node:fs/promises')
    const { HOOKS_DIR } = await import('./paths.ts')
    await writeGate()
    const repo = await mkdtemp(join(tmpdir(), 'gate-'))
    const log = join(repo, 'log')
    // the typecheck notes when it starts and ends, and takes a moment
    await writeFile(
      join(repo, 'package.json'),
      JSON.stringify({ scripts: { typecheck: `echo start >> ${log}; sleep 1; echo end >> ${log}` } }),
    )
    await mkdir(join(repo, 'node_modules'))
    await promisify(execFile)('git', ['init', '-q', repo])
    // git hands pre-push the refs on stdin and closes it
    const push = () => {
      const r = promisify(execFile)(join(HOOKS_DIR, 'pre-push'), [], { cwd: repo })
      r.child.stdin?.end('refs/heads/a 1 refs/heads/a 0\n')
      return r
    }
    await Promise.all([push(), push()])
    assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n'), ['start', 'end', 'start', 'end'])
    await rm(repo, { recursive: true, force: true })
  },
)

test('in an nx repo the push checks only what it adds to the branch as GitHub has it; a new branch, against the default', async () => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { readFile, chmod } = await import('node:fs/promises')
  const { HOOKS_DIR } = await import('./paths.ts')
  await writeGate()
  const run = promisify(execFile)
  const repo = await mkdtemp(join(tmpdir(), 'gate-nx-')),
    bin = join(repo, '.bin'),
    log = join(repo, 'npx.log')
  await mkdir(bin)
  await mkdir(join(repo, 'node_modules'))
  await writeFile(join(bin, 'npx'), `#!/bin/sh\necho "$@" "$NX_CACHE_DIRECTORY " >> ${log}\n`)
  await chmod(join(bin, 'npx'), 0o755)
  await writeFile(join(repo, 'nx.json'), '{}')
  await writeFile(join(repo, '.gitignore'), '.bin\nnode_modules\nnpx.log\n')
  const git = (...a: string[]) => run('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: repo })
  await git('init', '-q')
  await git('add', '.')
  await git('commit', '-qm', 'one')
  const first = (await git('rev-parse', 'HEAD')).stdout.trim()
  await writeFile(join(repo, 'x'), '1')
  await git('add', 'x')
  await git('commit', '-qm', 'fix')
  const push = (refs: string) => {
    const r = run(join(HOOKS_DIR, 'pre-push'), [], {
      cwd: repo,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    })
    r.child.stdin?.end(refs)
    return r
  }
  await push(`refs/heads/b 1 refs/heads/b ${first}\n`)
  await push(`refs/heads/b 1 refs/heads/b ${'0'.repeat(40)}\n`)
  const lines = (await readFile(log, 'utf8')).trim().split('\n')
  assert.match(lines[0], new RegExp(`--base=${first} `))
  assert.match(lines[0], /concierge-nx-cache /) // one Nx cache for every worktree of the clone
  assert.match(lines[1], /--base=origin\/develop /)
  await rm(repo, { recursive: true, force: true })
})

test("a run's worktree lease names the run (Running maps the worktree to it), unique per launch", async () => {
  const { gateEnv, runTag } = await import('./gate.ts')
  const a = gateEnv({ CONCIERGE_RUN_FOR: 'o/r#12' }, true).CONCIERGE_RUN!,
    b = gateEnv({ CONCIERGE_RUN_FOR: 'o/r#12' }, true).CONCIERGE_RUN!
  assert.match(a, /^o_r_12\.[0-9a-f]{8}$/)
  assert.notEqual(a, b)
  assert.equal(a.replace(/\.[^.]*$/, ''), runTag('o/r#12'))
  assert.equal(runTag('exec:ab-1'), 'exec_ab-1')
  assert.match(gateEnv({}, true).CONCIERGE_RUN!, /^[0-9a-f-]{36}$/) // no run named: as before
})

test("an agent's gh posts no pull request comment or reply; everything else goes through", async () => {
  const { GH_GATE } = await import('./gate.ts')
  const { execFileSync } = await import('node:child_process')
  const { chmod } = await import('node:fs/promises')
  const dir = await mkdtemp(join(tmpdir(), 'ghgate-')),
    bin = join(dir, 'bin'),
    real = join(dir, 'real')
  await mkdir(bin)
  await mkdir(real)
  await writeFile(join(bin, 'gh'), GH_GATE)
  await chmod(join(bin, 'gh'), 0o755)
  await writeFile(join(real, 'gh'), '#!/bin/sh\necho ran "$@"\n')
  await chmod(join(real, 'gh'), 0o755)
  const run = (...a: string[]) => {
    try {
      return execFileSync(join(bin, 'gh'), a, {
        env: { PATH: `${bin}:${real}:/usr/bin:/bin` },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
        .toString()
        .trim()
    } catch {
      return 'refused'
    }
  }
  assert.equal(run('pr', 'view', '5'), 'ran pr view 5')
  assert.equal(run('api', 'repos/o/r/pulls/5/comments'), 'ran api repos/o/r/pulls/5/comments') // a read
  assert.equal(run('pr', 'create', '--title', 'x'), 'ran pr create --title x')
  assert.equal(
    run('api', 'repos/o/r/pulls/5/reviews', '-X', 'POST', '-f', 'event=COMMENT'),
    'ran api repos/o/r/pulls/5/reviews -X POST -f event=COMMENT',
  )
  assert.equal(run('pr', 'comment', '5', '-b', 'hi'), 'refused')
  assert.equal(run('api', '-X', 'POST', 'repos/o/r/pulls/5/comments/9/replies', '-f', 'body=hi'), 'refused')
  assert.equal(run('api', 'repos/o/r/issues/5/comments', '-f', 'body=hi'), 'refused')
  assert.equal(
    run('api', 'graphql', '-f', 'query=mutation { addPullRequestReviewThreadReply(input: {}) { clientMutationId } }'),
    'refused',
  )
  await rm(dir, { recursive: true })
})
