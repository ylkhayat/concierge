/** A raw result (git's output, a note) as the things it says: cut at each "error:", line and sentence end, the same thing said once with its files together. */
export function detailLines(text: string): { say: string; files: string[] }[] {
  const out: { say: string; files: string[] }[] = []
  for (const raw of text
    .split(/\n+|\s+(?=(?:error|fatal|warning|hint):\s)|;\s+/i)
    .map((x) => x.trim())
    .filter(Boolean)) {
    const files: string[] = []
    // a quoted path is the "where": taken out of the sentence, so two failures on two files read as one line with both
    const say = raw
      .replace(/^(?:error|fatal):\s*/i, '')
      .replace(/\s*'([^'\s]+[/.][^'\s]*)'/g, (_, f: string) => {
        files.push(f)
        return ''
      })
      .replace(/\s+:/g, ':')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .replace(/^./, (c) => c.toUpperCase())
    const same = out.find((x) => x.say === say)
    if (same) same.files.push(...files.filter((f) => !same.files.includes(f)))
    else out.push({ say, files })
  }
  return out.slice(0, 8)
}
