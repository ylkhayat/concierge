// `code` in one plain line of words (a title, a question somebody typed): the line cut where its backticks are, and
// nothing else read as Markdown. Coded.tsx draws it.

/** A pair of backticks around words: not inside a word, no space just inside them, on one line. */
const PAIR = /(?<![\w`])`([^\s`](?:[^`\n]*[^\s`])?)`(?![\w`])/

/** The line in order, as words and code. */
export function codeWords(text: string): { text: string; code?: true }[] {
  return text
    .split(new RegExp(PAIR, 'g')) // (one group: every second piece is what stood in backticks)
    .map((t, i) => (i % 2 ? { text: t, code: true as const } : { text: t }))
    .filter((p) => p.text)
}
/** Whether a line holds code in backticks. */
export const hasCodeWords = (text: string) => PAIR.test(text)
/** The line with its backticks taken off: what is read aloud, or stands where no code can be drawn. */
export const plainWords = (text: string) => text.replace(new RegExp(PAIR, 'g'), '$1')
