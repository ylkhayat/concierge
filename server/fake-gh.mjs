#!/usr/bin/env node
// A `gh` for tests (installed as `gh` on PATH by ghstack.test.ts): `gh api` answers from $FAKE_GH_DIR/responses.json, keyed
// "METHOD path", each key a list of {status, body} handed out in turn (the last one repeats); `gh stack init|rebase` do
// what gh stack does to real git repositories (a cascade, exit 3 with the conflicted files and the worktree on a conflict,
// --continue, --abort). Every call is appended to $FAKE_GH_DIR/calls.log, one JSON array per line.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2),
  dir = process.env.FAKE_GH_DIR
appendFileSync(join(dir, 'calls.log'), `${JSON.stringify(args)}\n`)

const git = (a, o = {}) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    encoding: 'utf8',
    env: { ...process.env, GIT_EDITOR: 'true' },
    ...o,
  })
  return { code: r.status, out: (r.stdout ?? '').trim(), err: r.stderr ?? '' }
}
const must = (a) => {
  const r = git(a)
  if (r.code) {
    process.stderr.write(r.err)
    process.exit(1)
  }
  return r.out
}

if (args[0] === 'api') {
  const method = args[args.indexOf('-X') + 1],
    path = args.find(
      (a, i) => i > 0 && !a.startsWith('-') && args[i - 1] !== '-X' && args[i - 1] !== '-H' && !/=/.test(a),
    )
  const all = JSON.parse(readFileSync(join(dir, 'responses.json'), 'utf8'))
  const key = `${method} ${path}`,
    list = all[key]
  if (!list) {
    process.stdout.write(`HTTP/2.0 404 Not Found\r\n\r\n${JSON.stringify({ message: `no fake for ${key}` })}`)
    process.exit(1)
  }
  // calls run side by side: each appends a line of its own (an append is whole, a rewritten file is not), and its place
  // among the lines of its key is its turn
  const seen = join(dir, 'seen.log'),
    id = randomUUID()
  appendFileSync(seen, `${id} ${key}\n`)
  const turn = readFileSync(seen, 'utf8')
    .split('\n')
    .filter((l) => l.slice(id.length + 1) === key)
    .findIndex((l) => l.startsWith(id))
  const r = list[Math.min(turn, list.length - 1)]
  process.stdout.write(
    `HTTP/2.0 ${r.status} X\r\ncontent-type: application/json\r\n\r\n${JSON.stringify(r.body ?? {})}`,
  )
  process.exit(r.status < 300 ? 0 : 1)
}

if (args[0] === 'stack') {
  const common = must(['rev-parse', '--path-format=absolute', '--git-common-dir'])
  const recFile = join(common, 'gh-stack') // the real record's name: scratchClone clears it
  const save = (r) => writeFileSync(recFile, JSON.stringify(r))
  const sub = args[1]
  if (sub === 'init') {
    // the real gh stack: it finds the stack from the branch it is on, and a branch of a recorded stack can't start another
    const here = git(['symbolic-ref', '-q', '--short', 'HEAD'])
    if (here.code) {
      process.stderr.write('✗ finding current branch: git: not on any branch\n')
      process.exit(2)
    }
    if (existsSync(recFile)) {
      process.stderr.write(`✗ current branch "${here.out}" is already part of a stack\n`)
      process.exit(3)
    }
    const base = args[args.indexOf('--base') + 1],
      names = args.slice(2).filter((a, i, l) => !a.startsWith('--') && l[i - 1] !== '--base')
    const branches = names.map((name, i) => ({
      name,
      base: i ? must(['rev-parse', names[i - 1]]) : must(['merge-base', `origin/${base}`, name]),
    }))
    save({ base, branches })
    process.exit(0)
  }
  if (sub === 'rebase') {
    const rec = JSON.parse(readFileSync(recFile, 'utf8'))
    if (args.includes('--abort')) {
      git(['rebase', '--abort'])
      for (const [n, sha] of Object.entries(rec.saved ?? {})) git(['branch', '-f', n, sha])
      process.exit(0)
    }
    const from = (i, trunk) => {
      for (let k = i; k < rec.branches.length; k++) {
        const b = rec.branches[k]
        const onto = k === 0 ? (trunk ? `origin/${rec.base}` : b.base) : rec.branches[k - 1].name
        const r = git(['rebase', '--onto', onto, b.base, b.name])
        if (r.code) return stop(k)
        b.base = must(['rev-parse', onto])
      }
      rec.at = undefined
      save(rec)
      process.exit(0)
    }
    const stop = (k) => {
      rec.at = k
      save(rec)
      const files = git(['diff', '--name-only', '--diff-filter=U']).out.split('\n').filter(Boolean)
      // what the real one prints, on stderr (stdout stays empty): the worktree first, then "  C path (lines a–b)" per file
      process.stderr.write(
        `⚠ Rebasing ${rec.branches[k].name} onto ${k ? rec.branches[k - 1].name : rec.base} — conflict\nConflict worktree: ${process.cwd()}\nResolve and stage files in that worktree; continuation may be run from any worktree.\n\nConflicted files:\n${files.map((f) => `  C ${f} (lines 1–5)`).join('\n')}\n\nTo resolve:\n  1. Open each conflicted file and look for conflict markers:\n  4. Continue:  \`gh stack rebase --continue\`\n\nResolve conflicts on ${rec.branches[k].name}, then run \`gh stack rebase --continue\`\nOr abort this operation with \`gh stack rebase --abort\`\n`,
      )
      process.exit(3)
    }
    if (args.includes('--continue')) {
      const k = rec.at
      const r = git(['rebase', '--continue'])
      if (r.code) stop(k)
      const b = rec.branches[k]
      b.base = must(['rev-parse', k === 0 ? (rec.trunk ? `origin/${rec.base}` : b.base) : rec.branches[k - 1].name])
      from(k + 1, rec.trunk)
    }
    git(['fetch', '-q', 'origin'])
    rec.trunk = !args.includes('--no-trunk')
    rec.saved = Object.fromEntries(rec.branches.map((b) => [b.name, must(['rev-parse', b.name])]))
    from(0, rec.trunk)
  }
}
process.stderr.write(`fake gh: not handled: ${args.join(' ')}\n`)
process.exit(1)
