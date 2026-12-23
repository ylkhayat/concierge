// The awkward content the kit's stress sections are filled with (src/dev/KitStress.tsx), made by fast-check from one
// seed: the same seed gives the same words on every run, so a failure comes back when the page is opened again;
// `?seed=<n>` in the address tries another. Pure (no DOM), so stressContent.test.ts can hold it to its promises.
import fc from 'fast-check'

/** The seed of every run that names none. */
export const SEED = 20261223

const chars = (s: string) => fc.constantFrom(...s)
// no space, no hyphen, no slash: nothing a browser may break a line at
const UNBROKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_'
const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const RTL_WORDS = [
  'مراجعة',
  'الطلب',
  'ينتظر',
  'الموافقة',
  'تم',
  'الدمج',
  'فشل',
  'الفحص',
  'בדיקה',
  'ממתין',
  'לאישור',
  'הושלם',
  'נכשל',
]
const CJK = '審査待機中合併済失敗確認変更請求課金座席一時停止再開始計画作業報告設定検索結果空白読込中承認済'

const word = fc.string({ unit: chars(UNBROKEN), minLength: 90, maxLength: 140 })
const short = fc.string({ unit: chars(LOWER), minLength: 2, maxLength: 9 })
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const sentence = fc.array(short, { minLength: 24, maxLength: 40 }).map((ws) => cap(ws.join(' ')))
const label = fc.array(short, { minLength: 1, maxLength: 3 }).map((ws) => cap(ws.join(' ')))
const rtl = fc.array(fc.constantFrom(...RTL_WORDS), { minLength: 8, maxLength: 16 }).map((ws) => ws.join(' '))
const cjk = fc.string({ unit: chars(CJK), minLength: 30, maxLength: 60 })
const one = chars('iW1م字')
const digits = fc.constantFrom('9', '10', '1,000')
/** Any one of the awkward kinds: what a slot is filled with in a `mix` case. */
const awkward = fc.oneof(fc.constant(''), one, word, sentence, rtl, cjk, digits, label)
/** A name of a list of many: mostly a word or three, now and then one of the long kinds. */
const name = fc.oneof(
  { weight: 12, arbitrary: label },
  { weight: 1, arbitrary: word },
  { weight: 1, arbitrary: sentence },
  { weight: 1, arbitrary: rtl },
  { weight: 1, arbitrary: cjk },
)

export type Content = {
  seed: number
  /** one character: a narrow one, a wide one, a digit, or one of another script */
  one: string
  /** a very long word with nothing to break it at (90 to 140 characters) */
  word: string
  /** a long sentence of short words (24 to 40) */
  sentence: string
  /** right-to-left words (Arabic and Hebrew) */
  rtl: string
  /** CJK text, no spaces */
  cjk: string
  /** 200 names for a list of many */
  names: string[]
}

/** The digits that change a number's width as it grows. */
export const DIGITS = ['9', '10', '1,000'] as const

export function contentOf(seed = SEED): Content {
  const [c] = fc.sample(
    fc.record({ one, word, sentence, rtl, cjk, names: fc.array(name, { minLength: 200, maxLength: 200 }) }),
    { seed, numRuns: 1 },
  )
  return { seed, ...c }
}

/** The text cases every part that takes words is shown with: a name and the words. */
export const textsOf = (c: Content): [string, string][] => [
  ['empty', ''],
  ['one character', c.one],
  ['long word', c.word],
  ['long sentence', c.sentence],
  ['right-to-left', c.rtl],
  ['CJK', c.cjk],
  ...DIGITS.map((d): [string, string] => [`digits ${d}`, d]),
]

const hash = (s: string) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7)

/** `n` random fillings of a part's slots (each slot one of the awkward kinds), the same for a seed and a part. */
export function mixesOf<K extends string>(seed: number, part: string, slots: readonly K[], n = 3): Record<K, string>[] {
  const rec = fc.record(Object.fromEntries(slots.map((s) => [s, awkward])))
  return fc.sample(rec, { seed: seed ^ hash(part), numRuns: n }) as Record<K, string>[]
}
