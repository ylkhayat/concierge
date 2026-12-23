// pnpm lint [files] [--prune]: ESLint over src/**/*.{ts,tsx} (eslint.config.mjs) and Stylelint over src/**/*.css
// (stylelint.config.mjs), side by side. An error is printed on its line with the repair as its message; fix what it
// names, never suppress it. Warnings are counted per rule; name a file to read them.
//
// What broke a rule before the rule existed is accepted in eslint-suppressions.json and stylelint-suppressions.json,
// per file and per rule. A file over its count fails: its errors on the lines changed since the last commit are the
// ones shown, when there are any. A file under its count fails too, until `pnpm lint --prune` lowers the count: so
// the lists only get shorter.
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

const args = process.argv.slice(2)
const prune = args.includes('--prune')
const named = args.filter((a) => !a.startsWith('--'))
const scripts = named.length ? named.filter((f) => /\.tsx?$/.test(f)) : ['src']
const sheets = named.length ? named.filter((f) => /\.css$/.test(f)) : ['src/**/*.css']
const began = Date.now()

// (the report goes to a file: what a linter prints beside it is not JSON)
const dir = mkdtempSync(join(tmpdir(), 'lint-'))
const run = (bin, argv, name) =>
  new Promise((done) =>
    execFile(
      `node_modules/.bin/${bin}`,
      [...argv, '--output-file', join(dir, name)],
      { maxBuffer: 1 << 26, env: { ...process.env, NODE_NO_WARNINGS: '1' } },
      (err, stdout, stderr) =>
        done({
          code: err ? (err.code ?? 1) : 0,
          said: (stderr + stdout).trim(),
          out: accepted(join(dir, name), null),
        }),
    ),
  )
/** A list of accepted errors, or a linter's report: { file: { rule: { count } } }, or what the linter wrote. */
function accepted(file, none = {}) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return none
  }
}

/** The findings of ESLint: { file, line, col, rule, text, error }, and whether a count of the list is too high. */
const eslint = async () => {
  if (!scripts.length) return { found: [], stale: false, broke: '' }
  const r = await run(
    'eslint',
    [
      ...scripts,
      '--format=json',
      '--no-warn-ignored',
      ...(named.length ? [] : ['--concurrency=auto']),
      ...(prune ? ['--prune-suppressions'] : []),
    ],
    'eslint.json',
  )
  if (!r.out) return { found: [], stale: false, broke: r.said || 'eslint did not run' }
  const found = r.out.flatMap((f) =>
    f.messages
      // (a disable comment has no effect here, and ESLint says so beside design/no-eslint-disable: once is enough)
      .filter((m) => m.ruleId || m.fatal)
      .map((m) => ({
        file: relative('.', f.filePath),
        line: m.line,
        col: m.column,
        rule: m.ruleId ?? 'parse',
        text: m.message,
        error: m.severity === 2,
      })),
  )
  return { found, stale: /suppressions left that do not occur/.test(r.said), broke: '' }
}

/** The same of Stylelint. It has no word for a count that is too high, so the counts of a run are compared here. */
const stylelint = async () => {
  if (!sheets.length) return { found: [], stale: false, broke: '' }
  const list = 'stylelint-suppressions.json'
  const [r, n] = await Promise.all([
    run('stylelint', [...sheets, '--formatter=json'], 'stylelint.json'),
    run('stylelint', [...sheets, '--suppress', `--suppress-location=${join(dir, list)}`], 'counts.txt'),
  ])
  const now = accepted(join(dir, list))
  if (!r.out || n.code) return { found: [], stale: false, broke: r.said || n.said || 'stylelint did not run' }
  const was = accepted(list)
  let stale = false
  for (const file of named.length ? sheets : Object.keys(was))
    for (const [rule, { count }] of Object.entries(was[file] ?? {})) {
      const left = now[file]?.[rule]?.count ?? 0
      if (left >= count) continue
      stale = true
      if (left) was[file][rule].count = left
      else delete was[file][rule]
      if (!Object.keys(was[file]).length) delete was[file]
    }
  if (stale && prune) writeFileSync(list, JSON.stringify(was, null, 2) + '\n')
  const found = r.out.flatMap((f) =>
    f.warnings.map((w) => ({
      file: relative('.', f.source),
      line: w.line,
      col: w.column,
      rule: w.rule,
      text: w.text.replace(/ \([\w/-]+\)$/, ''),
      error: w.severity === 'error',
    })),
  )
  return { found, stale: stale && !prune, broke: '' }
}

/** The lines of a file changed since the last commit (none when git cannot say). */
const changed = async (file) => {
  const r = await new Promise((done) =>
    execFile('git', ['diff', '-U0', 'HEAD', '--', file], (err, stdout) => done(err ? '' : stdout)),
  )
  const lines = new Set()
  for (const m of r.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm))
    for (let i = 0; i < Number(m[2] ?? 1); i++) lines.add(Number(m[1]) + i)
  return lines
}

const [js, css] = await Promise.all([eslint(), stylelint()])
rmSync(dir, { recursive: true, force: true })
const lists = { ...accepted('eslint-suppressions.json') }
for (const [f, rules] of Object.entries(accepted('stylelint-suppressions.json'))) lists[f] = { ...lists[f], ...rules }
const found = [...js.found, ...css.found]
const errors = found.filter((m) => m.error)
const warnings = found.filter((m) => !m.error)
// (a rule of a package says what is wrong; what to do about it is added here)
const REPAIR = {
  'tailwind/no-unknown-classes':
    'No stylesheet defines it: a typo, or a class whose rule is gone. Use a class of Tailwind, of src/design/recipes.css or of the stylesheet beside the component.',
}
const say = (m) =>
  console.log(`  ${m.file}:${m.line}:${m.col}  ${m.text}${REPAIR[m.rule] ? `. ${REPAIR[m.rule]}` : ''}  (${m.rule})`)

for (const broke of [js.broke, css.broke]) if (broke) console.log(broke)
let fresh = 0
for (const [key, all] of Map.groupBy(errors, (m) => `${m.file}\n${m.rule}`)) {
  const [file, rule] = key.split('\n')
  const before = lists[file]?.[rule]?.count ?? 0
  fresh += all.length - before
  if (!before) {
    all.forEach(say)
    continue
  }
  // over its accepted count: the linter cannot tell the new ones from the old, the lines changed can
  const lines = await changed(file)
  const mine = all.filter((m) => lines.has(m.line))
  console.log(
    `${file}: ${all.length} × ${rule}, ${before} accepted before: ${all.length - before} new${mine.length ? ', on the lines you changed' : ' (all are listed)'}.`,
  )
  ;(mine.length ? mine : all).forEach(say)
}
if (named.length) warnings.forEach(say)
else if (warnings.length) {
  const per = Map.groupBy(warnings, (m) => m.rule)
  console.log(
    `${warnings.length} warnings (${[...per].map(([rule, all]) => `${all.length} × ${rule}`).join(', ')}): pnpm lint <file> lists a file's.`,
  )
}
const stale = [js.stale && 'eslint-suppressions.json', css.stale && 'stylelint-suppressions.json'].filter(Boolean)
if (stale.length)
  console.log(
    `${stale.join(' and ')}: some accepted errors are fixed. Lower the counts with pnpm lint --prune, and commit the file.`,
  )
const failed = errors.length || stale.length || js.broke || css.broke
const took = ((Date.now() - began) / 1000).toFixed(1)
const verdict = !failed
  ? `clean${prune ? ', counts lowered where errors were fixed' : ''}`
  : fresh
    ? `${fresh} new ${fresh === 1 ? 'error' : 'errors'}. Fix what each message names; never suppress one`
    : 'no new error, but it did not pass: see above'
console.log(`lint: ${verdict} (${took}s)`)
process.exit(failed ? 1 : 0)
