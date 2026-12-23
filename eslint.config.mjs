// pnpm lint: the rules of the design, on the line that breaks one, with the repair as the message (CLAUDE.md, "Layout
// is verified by a command"). Parsing only: tsc already checks the types. What broke a rule before the rule existed is
// accepted in eslint-suppressions.json, per file and per rule; anything over that count fails, and a fixed one must
// be taken off the list (pnpm lint --prune). An eslint-disable comment does nothing here (noInlineConfig) and is
// itself an error.
//
// Each rule has an id of its own, so each has its own accepted count. The rules of syntax are ESLint's own
// no-restricted-syntax under a name per rule (a selector and a message, nothing written here). The rules of classes
// read every class of every string of a file, wherever the string stands (an attribute, a const, a function's
// return), and name the class. (eslint-plugin-better-tailwindcss has no-restricted-classes, but only where it knows a
// string holds classes, which missed 12 of those here, and at 2.5 s a rule id; it does no-unknown-classes below.)
import { globSync, readFileSync } from 'node:fs'
import babel from '@babel/eslint-parser'
import tailwind from 'eslint-plugin-better-tailwindcss'
import { builtinRules } from 'eslint/use-at-your-own-risk'

const syntax = builtinRules.get('no-restricted-syntax')
const parsed = (jsx) => ({
  parser: babel,
  parserOptions: {
    requireConfigFile: false,
    babelOptions: {
      babelrc: false,
      configFile: false,
      parserOpts: { plugins: jsx ? ['typescript', 'jsx'] : ['typescript'] },
    },
  },
})

// a string that is one condition as a whole (prefer-layout-parts); no `/` inside: a selector's regex ends at the first
const inString = (rx, message) => [
  { selector: `Literal:not([regex])[value=/${rx}/]`, message },
  { selector: `TemplateElement[value.raw=/${rx}/]`, message },
]
// a class, by the regex of the counter this replaces
const cls = (pattern, message, more = {}) => [{ pattern, message, ...more }]
const off = (rx, use) => cls(rx, `off the scale of src/design/tokens.css. Use ${use}.`)
/** Each class of each string and of each fixed part of a template, against one pattern: reported where it stands. */
const restrictedClass = {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { pattern: { type: 'string' }, message: { type: 'string' }, wordsToo: { type: 'boolean' } },
        required: ['pattern', 'message'],
        additionalProperties: false,
      },
    ],
    messages: { no: '{{cls}}: {{message}}' },
  },
  create(context) {
    const [{ pattern, message, wordsToo = true }] = context.options
    const rx = new RegExp(pattern)
    const src = context.sourceCode
    // (a node's text starts after its quote, backtick or brace)
    const each = (node, text) => {
      // (a class that is also a word of English, `fixed`: a sentence is not a list of classes)
      if (!wordsToo && /(?:^|\s)[A-Z]|[.,;!?…](?:\s|$)/.test(text)) return
      for (const m of text.matchAll(/\S+/g))
        if (rx.test(m[0])) {
          const at = node.range[0] + 1 + m.index
          context.report({
            loc: { start: src.getLocFromIndex(at), end: src.getLocFromIndex(at + m[0].length) },
            messageId: 'no',
            data: { cls: m[0], message },
          })
        }
    }
    return {
      Literal: (node) => typeof node.value === 'string' && each(node, src.getText(node).slice(1, -1)),
      TemplateElement: (node) => each(node, node.value.raw),
    }
  },
}

// the files whose box is the window itself, so they keep the window's classes: each with why
const OF_THE_WINDOW = [
  'src/components/Tour.tsx', // the phone app's guided tour (mobile/parts.tsx), full screen
  'src/thread/Vitals.tsx', // the phone app's PR and ticket pages (mobile/PrPage.tsx, mobile/TicketPage.tsx)
  'src/components/Onboarding.tsx', // a layer over the whole window (fixed inset-0)
  'src/components/Settings.tsx', // only in its layer over the whole window (not embedded); the page in the shell has none
]
// a drawing area whose size feeds a layout algorithm has to be measured; so do the primitives of src/design
const MEASURES = [
  'src/design/**',
  'src/next/work/Board.tsx',
  'src/designmode/Board.tsx',
  'src/plans/PlanBoard.tsx',
  'src/plans/PlansMap.tsx',
  'src/components/Codebase.tsx',
  'src/components/PlanStream.tsx',
]

// the kit: where a layer, a position and a cap are written, so the rest of the app has none of its own
const KIT = ['src/design/**', 'src/next/kit/**']

const rules = {
  'no-raw-palette': cls(
    '\\b(?:bg|text|ring|border|divide|from|to|via|fill|stroke|outline|decoration)-(?:zinc|gray|slate|neutral|stone|violet|indigo|purple|amber|orange|yellow|emerald|green|teal|sky|blue|cyan|red|rose|pink|fuchsia|lime)-\\d+',
    "a class of Tailwind's raw palette. Use a token of src/design/tokens.css, e.g. text-fg-3, bg-fill, text-ok-text, bg-accent/10.",
  ),
  'no-text-size-off-scale': off(
    '(?<![\\w-])text-(?:\\[\\d[\\d.]*px\\]|xs|sm|base|lg|xl|[2-9]xl)(?![\\w-])',
    'text-micro, -meta, -small, -body, -reading, -title or -display',
  ),
  'no-corner-off-scale': off(
    '(?<![\\w-])rounded(?:-(?:[trbl]|tl|tr|bl|br))?-(?:sm|md|lg|xl|2xl|3xl|\\[[^\\]]+\\])(?![\\w-])',
    'rounded-chip, -ctl, -card or -panel',
  ),
  'no-shadow-off-scale': off('(?<![\\w-])shadow-(?:sm|md|lg|xl|2xl|\\[[^\\]]+\\])(?![\\w-])', 'shadow-e1, -e2 or -e3'),
  // w-[380px], animate-[rise-in_360ms…], ring-[color-mix(…)]: a size, a curve or a colour the scale doesn't know
  // (the second half: a value a template puts in, `w-[${n}px]`)
  'no-value-in-class': cls(
    '-\\[[^\\]\\s]+\\]|-\\[[^\\]\\s]*$',
    'a value written into a class (-[…]). Use a token: a size of the scale, dur-fast / dur / dur-slow, ease-out, a colour of src/design/tokens.css. A new shape goes in src/design/recipes.css.',
  ),
  'no-window-class': cls(
    '(?<![\\w@-])(?:max-)?(?:sm|md|lg|xl|2xl):[a-z-]',
    'a class that asks how wide the window is (sm: md: lg: xl:). Use @mid: @wide: @ultra: (the box the component is in, at 700 / 1100 / 1700), never the window.',
  ),
  // (min-h-0 holds nothing: it lets a flex child shrink, and stays)
  'no-min-h-number': cls(
    '(?<![\\w-])min-h-(?!0(?![\\d.]))\\d[\\d.]*(?![\\w-])',
    'a height held by hand (min-h-N). Use <Skeleton> (src/design/Skeleton.tsx) or the row heights of src/design/tokens.css, so a part keeps its place while it loads without a number of its own.',
  ),
  // --- the layout's own (the kit, src/design and src/next/kit, is where these are written: KIT below)
  // z-10, z-[60]: a layer by its number, so what covers what is decided in the file that wrote it
  'no-layer-class': cls(
    '^(?:[\\w@-]+:)*-?z-(?:\\d+|\\[[^\\]]+\\])$',
    'a layer written as a number. Use a name of the one ordered list of src/design/tokens.css, z-(--z-over) … z-(--z-sheet), or a layer part of the kit (Pop, Menu, Tip, Dialog: the top layer has no number).',
  ),
  // absolute, fixed: a box taken out of the flow can lie on another, and nothing in the layout knows
  'no-position-class': cls(
    '^(?:[\\w@-]+:)*(?:absolute|fixed)$',
    "a box taken out of the flow. Give it a grid area of its pattern (kit/Pattern.tsx) or use a layer part of the kit (Pop, Menu, Tip, Dialog; .dock-row over a page's foot). What must overlap inside one component is a part of src/design or src/next/kit.",
    { wordsToo: false },
  ),
  // max-w-md, max-w-96, max-w-[640px]: a cap by a number, on a box in a track that grows
  'no-fixed-max-w-class': cls(
    '^(?:[\\w@-]+:)*max-w-(?:\\[\\d[\\d.]*(?:px|rem)\\]|\\d[\\d.]*|xs|sm|md|lg|xl|[2-7]xl|prose)$',
    'a cap written as a number. Use a width the kit names (max-w-(--col), max-w-(--measure), max-w-(--dock-w), .col, .dock-col) and let the last pane take the room that is left: a number here is what leaves a band of nothing on a wide window.',
  ),
  'no-script-measure': [
    {
      selector:
        "NewExpression[callee.name='ResizeObserver'], CallExpression[arguments.length=0][callee.property.name='getBoundingClientRect']",
      message:
        'A place measured by script. Let the layout do it: a grid area, a container query (@mid: @wide: @ultra:), position: sticky (CLAUDE.md, "Layout is verified by a command"). A script that measures runs a frame late, and is what moved the chat box from page to page.',
    },
  ],
  'no-confirm': [
    {
      selector:
        "CallExpression[callee.name='confirm'], CallExpression[callee.object.name='window'][callee.property.name='confirm']",
      message: 'A confirm() dialog. Use <Confirm> (src/design/Confirm.tsx): it asks on the control itself.',
    },
  ],
  // a kit button that brings its own look
  'no-bare-button': [
    {
      selector: "JSXAttribute[name.name='variant'][value.value='bare']",
      message:
        'A kit button with a look of its own (variant="bare"). Use variant primary, outline, quiet or ghost (src/design/Button.tsx).',
    },
  ],
  // a title= is a tooltip only a mouse at rest ever sees: not a keyboard, not a finger, not a screen reader (reliably)
  'no-title': [
    {
      selector: "JSXOpeningElement[name.name=/^(?!iframe$)[a-z]/] > JSXAttribute[name.name='title']",
      message:
        'title= on an element. Use <Tip> or <Button label> (src/design/Tip.tsx, Button.tsx): shown on focus too.',
    },
  ],
  // one live channel: the page hears about changes over /api/events, it doesn't ask on a timer
  'no-refetch-interval': [
    {
      selector: "Property[key.name='refetchInterval']",
      message:
        'refetchInterval: a read on a timer. The live stream marks reads stale: use staleNow or useLive (src/query.ts).',
    },
  ],
  'no-set-interval': [
    {
      selector:
        "CallExpression[callee.name='setInterval'], CallExpression[callee.object.name=/^(?:window|globalThis)$/][callee.property.name='setInterval']",
      message:
        'setInterval(: a timer that asks. Use an event, or useLive (src/query.ts) for a read that must follow changes.',
    },
  ],
  // warnings: they tell, they don't fail (pnpm lint counts them; pnpm lint <file> lists them)
  'prefer-layout-parts': [
    ...inString(
      '^(?=[\\s\\S]*(?<![\\w-])flex-col(?![\\w-]))(?=[\\s\\S]*(?<![\\w-])gap-)',
      'flex-col with gap-* arranges by hand. Use <Stack gap> (src/design/layout/Stack.tsx); a row that wraps is <Cluster>, a main part beside a side part is <Split>.',
    ),
    ...inString(
      '(?<![\\w-])space-[xy]-',
      'space-y-* / space-x-* arranges by hand. Use <Stack gap> or <Cluster gap> (src/design/layout/).',
    ),
    ...inString(
      '(?<![\\w-])grid-cols-',
      'grid-cols-* arranges by hand. Use <Grid> (src/design/layout/Grid.tsx), or <Split> for a main part beside a side part.',
    ),
  ],
}

const design = {
  rules: {
    ...Object.fromEntries(Object.entries(rules).map(([k, [o]]) => [k, o.pattern ? restrictedClass : syntax])),
    'no-eslint-disable': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          no: 'An eslint-disable comment. It does nothing here; fix what the lint message names (CLAUDE.md), and remove the comment.',
        },
      },
      create: (context) => ({
        Program() {
          for (const c of context.sourceCode.getAllComments())
            if (/^\s*eslint-(?:disable|enable)\b/.test(c.value)) context.report({ loc: c.loc, messageId: 'no' })
        },
      }),
    },
  },
}

// a class nothing defines is a typo or a leftover. Tailwind knows index.css and what it imports; the classes of the
// other stylesheets (imported by their components) are read here. Ignored besides: nodrag, nopan (React Flow reads
// them, no stylesheet does)
const own = [
  ...new Set(
    globSync('src/**/*.css').flatMap((f) =>
      [
        ...readFileSync(f, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .matchAll(/\.(-?[a-zA-Z_][\w-]*)/g),
      ].map((m) => m[1]),
    ),
  ),
]

const on = (level, ...ids) => Object.fromEntries(ids.map((k) => [`design/${k}`, [level, ...rules[k]]]))

export default [
  { ignores: ['**/*', '!src/**', 'src/dev/**', 'src/**/*.test.{ts,tsx}'] },
  { files: ['src/**/*.ts'], languageOptions: parsed(false) },
  { files: ['src/**/*.tsx'], languageOptions: parsed(true) },
  {
    files: ['src/**/*.{ts,tsx}'],
    linterOptions: { noInlineConfig: true },
    plugins: { design, tailwind },
    settings: { 'better-tailwindcss': { entryPoint: 'src/index.css', detectComponentClasses: true } },
    rules: {
      ...on(
        'error',
        'no-raw-palette',
        'no-text-size-off-scale',
        'no-corner-off-scale',
        'no-shadow-off-scale',
        'no-value-in-class',
        'no-window-class',
        'no-min-h-number',
        'no-layer-class',
        'no-position-class',
        'no-fixed-max-w-class',
        'no-script-measure',
        'no-confirm',
        'no-bare-button',
        'no-title',
        'no-refetch-interval',
        'no-set-interval',
      ),
      'design/no-eslint-disable': 'error',
      'tailwind/no-unknown-classes': ['error', { ignore: [`^(?:${own.join('|')}|nodrag|nopan)$`] }],
    },
  },
  { files: OF_THE_WINDOW, rules: { 'design/no-window-class': 'off' } },
  { files: MEASURES, rules: { 'design/no-script-measure': 'off' } },
  {
    files: KIT,
    rules: { 'design/no-layer-class': 'off', 'design/no-position-class': 'off', 'design/no-fixed-max-w-class': 'off' },
  },
  // a page arranges with the layout parts; the kit and src/design are what the parts are made of
  { files: ['src/next/**/*.{ts,tsx}'], ignores: ['src/next/kit/**'], rules: on('warn', 'prefer-layout-parts') },
]
