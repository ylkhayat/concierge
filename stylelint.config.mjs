// pnpm lint, the stylesheets: a size, a layer and a duration come from src/design/tokens.css, said on the line that
// writes a number instead. What did before the rule existed is accepted in stylelint-suppressions.json, per file and
// per rule; anything over that count fails, and a fixed one is taken off the list (pnpm lint --prune). A
// stylelint-disable comment does nothing here (ignoreDisables) and is itself an error.
//
// Only these rules: no shared config, nothing about style (Prettier formats). tokens.css is where the numbers are
// defined, so it is not read.
import layout from './scripts/stylelint-layout.mjs'

const SPACING = '/^(?:padding|margin|gap|row-gap|column-gap|inset)(?:-[a-z-]+)?$/'

export default {
  plugins: ['stylelint-declaration-strict-value', ...layout],
  ignoreDisables: true,
  ignoreFiles: ['src/design/tokens.css', 'src/dev/**'],
  rules: {
    // padding: 6px 10px, margin-top: 2px, inset: auto 12px 12px auto
    'declaration-property-value-disallowed-list': [
      { [SPACING]: ['/\\b\\d*\\.?\\d+(?:px|rem)/'] },
      {
        message: (property, value) =>
          `Spacing written as a number (${property}: ${value}). Use var(--s-05) … var(--s-8) or --page-pad (src/design/tokens.css; node scripts/tokenize.mjs --write <file> places the exact matches). A size the scale lacks is a new token, named for its role.`,
      },
    ],
    // z-index: 20. A token, or a sum made of one (calc(var(--z-pop) + 1)), passes
    'scale-unlimited/declaration-strict-value': [
      'z-index',
      {
        ignoreValues: ['auto', 'inherit', 'initial', 'unset', 'revert'],
        message:
          'A layer written as a number (${property}: ${value}). Use var(--z-under) … var(--z-film), the one ordered list of src/design/tokens.css, so what covers what is decided in one place.',
      },
    ],
    // transition: opacity 120ms, animation: rise 360ms, --wait: 200ms
    'declaration-property-unit-disallowed-list': [
      { '/.*/': ['ms'] },
      {
        message: (property, unit) =>
          `A duration written as a number (${property}, in ${unit}). Use var(--dur-fast), var(--dur) or var(--dur-slow) (src/design/tokens.css).`,
      },
    ],
    // a component measures the box it is in, so it fits in a pane as it does on a page
    'media-feature-name-disallowed-list': [
      ['/^(?:min-|max-)?width$/'],
      {
        message:
          "A rule that asks how wide the window is (@media width). Use @container with --container-mid / -wide / -ultra (700, 1100, 1700); the phone's own layout is the exception.",
      },
    ],
    // position: absolute, max-width: 640px (scripts/stylelint-layout.mjs says each in its message)
    'design/no-position': true,
    'design/no-fixed-max-width': true,
    // .my-pane button { padding: 0 }: a page places a part of the kit, it never restyles one
    'design/no-restyle': true,
    'comment-word-disallowed-list': [
      ['/^\\s*stylelint-(?:disable|enable)/'],
      {
        message:
          'A stylelint-disable comment. It does nothing here; fix what the lint message names (CLAUDE.md), and remove the comment.',
      },
    ],
  },
  // the kit is where a box may be taken out of the flow: its parts are the layers and the columns the rest uses
  overrides: [
    {
      files: ['src/design/**/*.css', 'src/next/kit/**/*.css'],
      rules: { 'design/no-position': null, 'design/no-fixed-max-width': null },
    },
  ],
}
