// Stands in for node:path: the few posix functions the skill checks use on the paths inside a skill.
const normalize = (p) => {
  const abs = p.startsWith('/'),
    out = []
  for (const s of p.split('/')) {
    if (!s || s === '.') continue
    if (s === '..' && out.length && out.at(-1) !== '..') out.pop()
    else if (s !== '..' || !abs) out.push(s)
  }
  return (abs ? '/' : '') + out.join('/') + (out.length && p.endsWith('/') ? '/' : '') || '.'
}
const join = (...ps) => normalize(ps.filter(Boolean).join('/'))
const dirname = (p) => p.replace(/\/+$/, '').replace(/\/?[^/]*$/, '') || (p.startsWith('/') ? '/' : '.')
const relative = (from, to) => {
  const parts = (p) =>
    normalize(p)
      .split('/')
      .filter((s) => s && s !== '.')
  const a = parts(from),
    b = parts(to)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/')
}
export const posix = { normalize, join, dirname, relative }
