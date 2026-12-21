// How a plan stands against its appetite and its due date, said short for the page head: a chip's few words and the rest
// of the sentence after it. Pure (verdict.test.ts); bar.tsx's verdictOf reads the plan and hands the numbers here.
export type Standing = {
  /** days past the end of the appetite (negative: days to spare); undefined: no appetite */
  over?: number
  /** days past the due date; undefined: none set */
  late?: number
  appetiteWeeks?: number
  /** only the must-haves are held to it (some of the plan is nice to have) */
  nice: boolean
  /** weeks of work left, all of it and the must-haves alone */
  weeks: number
  mustWeeks: number
}
export type Short = { label: string; rest?: string; tone: 'ok' | 'fail' | 'idle' }

export const span = (d: number) =>
  d >= 10 ? ((w) => `${w} week${w === 1 ? '' : 's'}`)(Math.round(d / 7)) : `${d} day${d === 1 ? '' : 's'}`
const wk = (w: number) => `${Math.ceil(w)} week${Math.ceil(w) === 1 ? '' : 's'}`

export function shortVerdict(s: Standing): Short {
  const must = s.nice ? 'must-haves only' : undefined
  if (s.over !== undefined)
    return s.over > 0
      ? {
          label: `${span(s.over)} over`,
          rest: [`the ${s.appetiteWeeks}-week appetite`, must].filter(Boolean).join(', '),
          tone: 'fail',
        }
      : { label: 'Fits', rest: [`the ${s.appetiteWeeks}-week appetite`, must].filter(Boolean).join(', '), tone: 'ok' }
  if (s.late !== undefined)
    return s.late > 0
      ? { label: `${span(s.late)} late`, rest: [`against its due date`, must].filter(Boolean).join(', '), tone: 'fail' }
      : { label: 'On track', rest: must, tone: 'ok' }
  return {
    label: `${wk(s.nice ? s.mustWeeks : s.weeks)} left`,
    rest: s.nice ? `${wk(s.weeks)} with the rest` : undefined,
    tone: 'idle',
  }
}
