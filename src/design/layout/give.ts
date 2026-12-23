// What gives way on a line that does not wrap (Cluster `wrap={false}`, and anything standing in one). The title
// (the child that grows and is cut) goes first: its basis is nothing. A chip, a badge or a button keeps its width
// while its words are short; with long words it shrinks too, down to its icon and about three characters, never
// to nothing. A part cannot ask CSS for "the smaller of my own width and a floor", so it says which it is from its
// words: under LONG characters it is rigid, from LONG on it may be cut down to FLOOR. The words then break at any
// character and are clamped to one line, so the part's least width is its own padding, icon and floor, and the row
// can ask it for that (`min-width: min-content`) without a number written anywhere else.
import { Children, type ReactNode } from 'react'

/** From this many characters on, plain words may be cut on a crowded line (eight narrow letters are as wide as the floor). */
const LONG = 8

const plain = (p: unknown): p is string | number => typeof p === 'string' || typeof p === 'number'

/** The words of a part when they are plain text (strings and numbers), else undefined: a node is its caller's to cut. */
export const wordsOf = (children: ReactNode): string | undefined => {
  const parts = Children.toArray(children)
  return parts.length > 0 && parts.every(plain) ? parts.join('') : undefined
}
export const isLong = (words: string | undefined) => words !== undefined && words.length >= LONG

// whole names: Tailwind only ships the classes it can read in the source
/** the part's own box, in a line that does not wrap: long words give way, down to the part's least width */
export const GIVES = 'in-data-wrap:shrink in-data-wrap:min-w-min'
/** its words there: one line, cut at any character with an ellipsis, never under the floor (from the start edge, as
 *  words cut by `truncate` are: a button centres its lines otherwise, and the cut words would move) */
export const GIVES_WORDS =
  'in-data-wrap:line-clamp-1 in-data-wrap:min-w-6 in-data-wrap:break-all in-data-wrap:whitespace-normal in-data-wrap:text-start'
/** the same two, for a part that always stands on one line of its own making (a Segmented's option) */
export const GIVES_ALWAYS = 'min-w-min'
export const GIVES_WORDS_ALWAYS = 'line-clamp-1 min-w-6 break-all whitespace-normal text-start'
