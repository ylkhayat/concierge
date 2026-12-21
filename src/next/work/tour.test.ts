import assert from 'node:assert/strict'
import test from 'node:test'
import { depthOf, MAX_TOUR, partsOf, placeOf, tourFrom, type Place } from './tour.ts'

// the owner's answer, in its shape: a lead naming a thread by file and line, three bold-led paragraphs, a lead-in and a list
const owner = [
  "The core problem is that `asked` is guessed once and reused. It's in the first review thread (`brain_runner.py:559`).",
  '**What the PR is for.** It lets a meeting end early without losing its history: the runner keeps the turns it had.',
  "**How it's meant to work.** The **Brain runner** reads the history, then asks once per turn.",
  "**What's broken.** `asked = left0` is set once at the top of the loop, so a meeting that ends mid-cycle is counted twice.",
  'As a result:\n- the summary repeats the last turn\n- `test_runner.py` expects the old count',
].join('\n\n')
const places: Place[] = [
  { key: 'work', name: 'Meetings that end early' },
  { key: 'solution/process/1', name: 'Brain runner', files: ['app/brain_runner.py'] },
  { key: 'solution/gives/0', name: 'Runner tests', files: ['tests/test_runner.py'] },
  {
    key: 'thread:1',
    name: 'Separate from the missing-history bug',
    thread: true,
    files: ['app/brain_runner.py'],
    line: 559,
  },
  { key: 'thread:2', name: 'Name this rate', thread: true, files: ['app/brain_runner.py'], line: 600 },
]

test('parts: paragraphs, bold leads (titled), a lead-in kept with its list', () => {
  const p = partsOf(owner)
  assert.equal(p.length, 5)
  assert.deepEqual(
    p.map((x) => x.title),
    [undefined, 'What the PR is for', "How it's meant to work", "What's broken", undefined],
  )
  assert.ok(p[4].text.startsWith('As a result:\n- the summary'))
  assert.equal(partsOf('One. **The cause.** two **The fix.** three').length, 3) // bold leads inside one paragraph
})

test('place: a file and line finds the thread on it; a file alone its box; "the first thread"; a term by name; none', () => {
  assert.equal(placeOf('see `brain_runner.py:559`', places), 'thread:1')
  assert.equal(placeOf('in brain_runner.py at L600', places), 'solution/process/1')
  assert.equal(placeOf('`brain_runner.py:600`', places), 'thread:2')
  assert.equal(placeOf('the second review thread asks', places), 'thread:2')
  assert.equal(placeOf('The Brain runner reads it', places), 'solution/process/1')
  assert.equal(placeOf('Nothing named here.', places), undefined)
})

test("the owner's answer: at most four steps, every word of it in them, each placed", () => {
  const t = tourFrom(owner, places, 'work')
  assert.ok(t.length <= MAX_TOUR && t.length >= 3, `${t.length}`)
  const all = t.map((s) => `${s.title ?? ''} ${s.say}`).join('\n\n')
  for (const w of [
    'core problem',
    'What the PR is for',
    'meant to work',
    "What's broken",
    'As a result:',
    'expects the old count',
  ])
    assert.ok(all.includes(w), w)
  assert.equal(t[0].at, 'thread:1') // it names the thread by its line
  assert.ok(t.some((s) => s.at === 'solution/process/1'))
  assert.equal(t.at(-1)!.at, 'solution/gives/0') // the list names the test file
})

test('no place: the root, then where the step before was; neighbours on one place merge first', () => {
  const t = tourFrom(
    'First thing.\n\nSecond thing.\n\nThird, in brain_runner.py.\n\nFourth.\n\nFifth.\n\nSixth.',
    places,
    'work',
  )
  assert.equal(t.length, MAX_TOUR)
  assert.equal(t[0].at, 'work')
  assert.ok(
    t
      .map((s) => s.say)
      .join(' ')
      .includes('Sixth'),
  )
  assert.deepEqual(tourFrom('', places, 'work'), [])
})

test('a long paragraph is split at a sentence end while there is room, never cut', () => {
  const long = Array.from(
    { length: 9 },
    (_, i) => `Sentence ${i} says something about the runner in a few words.`,
  ).join(' ')
  const t = tourFrom(long, places, 'work')
  assert.ok(t.length >= 2 && t.length <= MAX_TOUR)
  assert.ok(t.every((s) => /[.!?]$/.test(s.say)))
  assert.equal(t.map((s) => s.say).join(' '), long)
})

test('depth: the question says how many steps at most; the answer is merged down to it, never padded', () => {
  assert.equal(depthOf('Is CI green?'), 1)
  assert.equal(depthOf('Rebased?'), 1)
  assert.equal(depthOf('Where is the proration rule?'), 2)
  assert.equal(depthOf('What is a paused seat?'), 2)
  assert.equal(depthOf('Why is CI red?'), 4)
  assert.equal(depthOf("Don't where's problem"), 4)
  assert.equal(depthOf('Walk me through the change'), 4)
  assert.equal(depthOf('Tell me about the seats and the invoices'), 3)
  assert.equal(tourFrom(owner, places, 'work', 1).length, 1)
  assert.ok(tourFrom(owner, places, 'work', 1)[0].say.includes('As a result:'))
  assert.equal(tourFrom(owner, places, 'work', 2).length, 2)
  assert.equal(tourFrom('Yes: it is green.', places, 'work', 4).length, 1)
})

test('the bubble hangs from the pointer: its corner ~12px from the tip, off the target, inside the board', async () => {
  const { bubbleAt } = await import('./tour.ts')
  const board = { x: 0, y: 0, w: 800, h: 500 },
    size = { w: 300, h: 120 }
  const corner = (b: { x: number; y: number; side: string }) =>
    Math.hypot(b.side.includes('r') ? b.x : b.x + size.w, b.side.startsWith('b') ? b.y : b.y + size.h)
  const off = (b: { x: number; y: number; side: string }) => corner(b) >= 15 && corner(b) <= 18 // (12px each way off the tip: slightly spaced)
  // room below and right: there
  const a = bubbleAt({ x: 100, y: 100 }, size, { x: 40, y: 70, w: 200, h: 34 }, board)
  assert.equal(a.side, 'br')
  assert.ok(off(a))
  // at the board's foot: above; at its right edge: to the left
  assert.equal(bubbleAt({ x: 100, y: 450 }, size, undefined, board).side, 'tr')
  const edge = bubbleAt({ x: 700, y: 100 }, size, undefined, board) // (at the right edge: slid back onto the board, under the tip)
  assert.ok(
    edge.side.startsWith('b') && 700 + edge.x >= 0 && 700 + edge.x + size.w <= 800 && edge.y >= 12,
    JSON.stringify(edge),
  )
  // the target under the tip, below it: never over it, even if that leaves the board's room
  const t = bubbleAt({ x: 100, y: 100 }, size, { x: 0, y: 105, w: 800, h: 300 }, board)
  assert.ok(t.side.startsWith('t'))
  for (const b of [a, t]) assert.ok(off(b), String(corner(b)))
  // free ground before a sibling, a sibling before the target's own parts, never the next step's box
  const sib = { x: 400, y: 110, w: 320, h: 140, weight: 1 },
    part = { x: -250, y: 110, w: 330, h: 140, weight: 10 }
  assert.equal(bubbleAt({ x: 400, y: 100 }, size, undefined, board, [sib]).side, 'bl')
  assert.equal(
    bubbleAt({ x: 100, y: 100 }, { w: 80, h: 40 }, undefined, { x: 0, y: 95, w: 800, h: 405 }, [
      { ...part, x: 0, w: 90 },
      { ...sib, x: 100, w: 120 },
    ]).side,
    'br',
  ) // (no room above: over the sibling, not the part)
  assert.notEqual(bubbleAt({ x: 100, y: 100 }, size, undefined, board, [{ x: 100, y: 100, w: 400, h: 200 }]).side, 'br')
})

test('a step change is the agent clicking: closing deepest first, opening outermost first, ending exactly as the step needs', async () => {
  const { beatsOf } = await import('./tour.ts')
  const parent: Record<string, string> = { s: 'w', 's/p': 's', 's/p/2': 's/p', o: 'w' }
  const up = (k: string) => parent[k]
  // forward into depth: s, then s/p
  assert.deepEqual(
    beatsOf([], ['s', 's/p'], up).map((b) => b.click),
    ['s', 's/p'],
  )
  // back out: one click on the outermost section that must close takes what is inside with it
  const back = beatsOf(['s', 's/p', 's/p/2'], [], up)
  assert.deepEqual(
    back.map((b) => b.click),
    ['s'],
  )
  assert.deepEqual(back.at(-1)!.open, [])
  // across: close s/p (deepest first), open o
  const across = beatsOf(['s', 's/p'], ['s', 'o'], up)
  assert.deepEqual(
    across.map((b) => b.click),
    ['s/p', 'o'],
  )
  assert.deepEqual([...across.at(-1)!.open].sort(), ['o', 's'])
  // already there: no clicks
  assert.deepEqual(beatsOf(['s'], ['s'], up), [])
})

test('the agent writes a step word by word: its first words lead, code kept, fast', async () => {
  const { wordsOf, wordMs } = await import('./tour.ts')
  const w = wordsOf('Here the proration reads `asked = left0` once per loop, so it counts twice.')
  assert.deepEqual(
    w.filter((x) => x.lead).map((x) => x.text),
    ['Here', 'the', 'proration', 'reads'],
  )
  assert.ok(w.some((x) => x.code && x.text === 'asked = left0'))
  assert.deepEqual(
    wordsOf('Fixed, an admin can pause.')
      .filter((x) => x.lead)
      .map((x) => x.text),
    ['Fixed,'],
  )
  assert.ok(wordMs(12) >= 30 && wordMs(12) <= 70 && wordMs(12) * 12 <= 1100)
  assert.ok(wordMs(40) * 40 <= 1300)
  const { travelMs } = await import('./tour.ts')
  assert.ok(travelMs(10) === 280 && travelMs(5000) === 700 && travelMs(1000) > travelMs(400))
})

test('no click beat without a visible effect: open already, a leaf, or nothing drawn differently', async () => {
  const { beatsOf, seenBeats } = await import('./tour.ts')
  const parent: Record<string, string> = { 'a/b': 'a', 'a/b/c': 'a/b', 'a/leaf': 'a' }
  const up = (k: string) => parent[k]
  // the map as the layout draws it: a box open at rest looks the same whether or not "open" lists it; a leaf has nothing to open
  const atRest = new Set(['a'])
  const look = (open: readonly string[], focus?: string) =>
    `${focus ?? '-'}|${open.filter((k) => !atRest.has(k) && k !== 'a/leaf').join(',')}`
  // already open (a, drawn open at rest): the pointer arrives, no click
  assert.deepEqual(seenBeats(beatsOf([], ['a'], up), { open: [] }, look), [])
  // a leaf: nothing to open
  assert.deepEqual(seenBeats(beatsOf(['a'], ['a', 'a/leaf'], up), { open: ['a'] }, look), [])
  // a box that does open is clicked; the one before it (open at rest) is not
  assert.deepEqual(
    seenBeats(beatsOf([], ['a', 'a/b'], up), { open: [] }, look).map((b) => b.click),
    ['a/b'],
  )
  // closing a section that was open: clicked; stepping out of a zoom: clicked (the focus changes)
  assert.deepEqual(
    seenBeats(beatsOf(['a', 'a/b'], ['a'], up), { open: ['a', 'a/b'] }, look).map((b) => b.click),
    ['a/b'],
  )
  const zoomed = [{ click: 'a', open: ['a/b'], out: true }, ...beatsOf(['a/b'], ['a/b/c'], up)]
  assert.equal(seenBeats(zoomed, { open: ['a/b'], focus: 'a' }, look)[0].click, 'a')
  // every kept beat changes the map
  for (const [from, to] of [
    [[], ['a', 'a/b', 'a/b/c']],
    [['a', 'a/b'], []],
    [['a', 'a/leaf'], ['a/b']],
  ] as [string[], string[]][]) {
    let cur = look(from)
    for (const b of seenBeats(beatsOf(from, to, up), { open: from }, look)) {
      const next = look(b.open)
      assert.notEqual(next, cur)
      cur = next
    }
  }
})
