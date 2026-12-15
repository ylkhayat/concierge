// The three lanes a PR or a ticket is talked about in, each one colour wherever it shows: its tile (thread/Vitals), the
// chip over the composer and the box's edge (components/NextSteps), its turns in the conversation (ActivityFeed).
// The colour is the lane's token (tokens.css: --vital-ship, -intent, -understanding, with a -text form that reads on
// every surface in both themes); a `lane-*` class sets it as --lane on an element, and everything under it reads
// bg-lane/12, text-lane-text, border-lane, ring-lane/40. So a tile and a chip of the same lane can't drift apart.
export type Lane = 'ship' | 'intent' | 'understanding'

export type LaneLook = {
  label: string
  /** what words in this lane do */
  hint: string
  /** the class that sets --lane and --lane-text: put it on a container and use the lane colours under it */
  set: string
  /** a soft chip: the lane's name over the box, "Sent to Intent" */
  cls: string
  /** an edge in the lane's colour (with border-l-2, border-t…) */
  bar: string
  /** a field's ring, stronger on focus */
  ring: string
  /** the lane's solid colour with words on it (a send button) */
  fill: string
  /** the lane's name, as text */
  text: string
  /** a dot */
  dot: string
}

// whole class names: Tailwind only ships the classes it can read in the source
export const LANE: Record<Lane, LaneLook> = {
  ship: {
    label: 'Ship',
    hint: 'An instruction: the coding agent acts on it',
    set: 'lane-ship',
    cls: 'lane-ship bg-lane/12 text-lane-text',
    bar: 'lane-ship border-lane',
    ring: 'lane-ship ring-lane/40 focus:ring-lane/60',
    fill: 'lane-ship bg-lane text-on-lane',
    text: 'lane-ship text-lane-text',
    dot: 'lane-ship bg-lane',
  },
  intent: {
    label: 'Intent',
    hint: 'What it is meant to do: a read-only discussion toward a decision record',
    set: 'lane-intent',
    cls: 'lane-intent bg-lane/12 text-lane-text',
    bar: 'lane-intent border-lane',
    ring: 'lane-intent ring-lane/40 focus:ring-lane/60',
    fill: 'lane-intent bg-lane text-on-lane',
    text: 'lane-intent text-lane-text',
    dot: 'lane-intent bg-lane',
  },
  understanding: {
    label: 'Understanding',
    hint: 'What it does: a read-only discussion, nothing changes',
    set: 'lane-understanding',
    cls: 'lane-understanding bg-lane/12 text-lane-text',
    bar: 'lane-understanding border-lane',
    ring: 'lane-understanding ring-lane/40 focus:ring-lane/60',
    fill: 'lane-understanding bg-lane text-on-lane',
    text: 'lane-understanding text-lane-text',
    dot: 'lane-understanding bg-lane',
  },
}
export const LANES = Object.keys(LANE) as Lane[]
