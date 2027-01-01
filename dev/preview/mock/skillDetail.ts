// A skill's own page for a skill the fixture (skillHealth.json) only lists: the same fields the server always sends
// (server/skillHealthRun.ts healthDetail), worked out from its row, so its findings and scores are the ones the list shows.
// Typed as the server's answer: a field the page reads and this leaves out is a type error, not a page that stops.
import type { AxisId } from '../../../server/skillScore.ts'
import type { Severity } from '../../../server/skillHealth.ts'
import type { HealthDetail, HealthView } from '../../../server/skillHealthRun.ts'

type Row = HealthView['skills'][number]
const AXES: [AxisId, string, (r: Row) => string][] = [
  ['lean', 'Lean', (r) => `About ${r.tokens} tokens loaded`],
  ['room', 'Room', () => 'How much it leaves to the model'],
  ['calm', 'Calm', () => 'How often it says never and always'],
  ['focus', 'Focus', () => 'One job, in proportion'],
  ['sound', 'Sound', () => 'Its files and references hold together'],
  ['fit', 'Fit', () => 'How well it goes with Concierge'],
]
const SAID: Record<string, [why: string, edit: string]> = {
  'model-default': ['It says what the model does unasked.', 'Leave the sentence out.'],
  size: ['It loads more text than most runs use.', 'Move what few runs need into a reference.'],
  'dup-across': ['Another skill says the same.', 'Keep it in one of the two, and point to it.'],
  'missing-ref': ['It points to a file that is not there.', 'Add the file, or take the line out.'],
  'diverged-copy': ['A copy of it on this machine reads differently.', 'Keep one of the two.'],
}

/** The page of the skill in this row; `whyOf` says why a rule is one. */
export function skillDetail(
  row: Row,
  place: { owned?: boolean; kind?: string } | undefined,
  whyOf: (rule: string) => string,
): HealthDetail {
  const rules = [...new Set([row.top?.rule ?? '', ...Object.keys(SAID)])].filter((r) => SAID[r])
  const findings = (['high', 'medium', 'low'] as const)
    .flatMap((severity) => Array<Severity>(row.counts[severity]).fill(severity))
    .map((severity, i) => {
      const rule = rules[i % rules.length]
      const line = 8 + i * 13
      const [why, edit] = SAID[rule]
      return {
        rule,
        severity,
        file: 'SKILL.md',
        lines: [line, line] as [number, number],
        why,
        edit,
        fixable: false,
        ruleWhy: whyOf(rule),
      }
    })
  const at = '2026-12-01T09:30:00.000Z',
    hash = `only-${row.name}`,
    { score } = row,
    yours = !!place && (!!place.owned || place.kind === 'mine')
  return {
    key: row.key,
    name: row.name,
    place: row.place,
    owned: !!place?.owned,
    yours,
    tokens: row.tokens,
    hash,
    score: score && {
      overall: score.overall,
      axes: AXES.map(([id, label, why], i) => ({ id, label, score: score.axes[i], why: why(row), rules: [] })),
    },
    // (a skill no check has scored yet has no version kept)
    versions:
      score || !yours
        ? [
            {
              n: 1,
              hash,
              commit: '4c1d7e0',
              at,
              seen: at,
              from: 'first',
              tokens: row.tokens,
              overall: score?.overall, // (someone else's is never scored)
              axes: score
                ? (Object.fromEntries(AXES.map(([id], i) => [id, score.axes[i]])) as Record<AxisId, number>)
                : {},
              proposals: [],
            },
          ]
        : [],
    files: [],
    findings,
    // nothing under way or waiting for it
    proposal: undefined,
    analysing: undefined,
    analyseError: undefined,
    testing: undefined,
    testedNow: false,
    analyse: { ok: yours },
    change: undefined,
    held: undefined,
    patched: undefined,
    shadowed: undefined,
    copies: undefined,
    settle: undefined,
    measured: [],
  }
}
