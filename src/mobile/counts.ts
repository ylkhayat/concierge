// What waits on you, for the PRs tab's badge, the title's line and the two sides' badges: read from the same table as
// the headings under them (shared/workState.ts), so a number and the rows it counts never disagree.
import { groupOfState, stateOfPr, type GroupName, type PrFacts } from '../../shared/workState.ts'

const YOURS: GroupName[] = ['Ready to publish', 'Needs you', 'Failing']
export const waitsOnYou = (p: PrFacts & { aside?: unknown }) => {
  const group = groupOfState(stateOfPr(p).state)
  return !p.aside && !!group && YOURS.includes(group)
}
