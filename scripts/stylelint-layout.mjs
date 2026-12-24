// Stylelint rules of the layout, each under a name of its own so each has its own accepted count
// (stylelint.config.mjs turns them on; the kit, src/design and src/next/kit, is where the exceptions live):
//   design/no-position   position: absolute / fixed. A box that takes itself out of the flow can lie on another, and
//                        nothing in the layout knows: the kit's layer parts and the grid areas place what overlaps
//   design/no-fixed-max-width   max-width: 640px. A cap written as a number, on a box in a track that grows, leaves a
//                        band of nothing beside it on a wide window: the kit's columns and tokens cap what is read
//   design/no-restyle   a page's stylesheet changing how a part of the kit looks: `.my-card button { padding: 0 }`,
//                        `.my-bar .chip { background: … }`. The part is right in the kit and wrong on that page, and
//                        nobody finds out until someone sees it. A page places a part (margin, flex, grid, width,
//                        overflow, visibility); how it looks is its variant's, in src/design
import stylelint from 'stylelint'

// --- design/no-restyle ------------------------------------------------------------------------------------------------
/** Elements that are controls wherever they stand: a rule whose subject is one of these alone styles every one in reach. */
const CONTROLS = ['button', 'a', 'input', 'select', 'textarea']
/** The kit's recipes that are a part's whole look (src/design/recipes.css, frame.css). */
const PARTS = [
  'btn-primary',
  'btn-quiet',
  'btn-outline',
  'btn-ghost',
  'btn-sm',
  'btn-lg',
  'btn-icon',
  'btn-danger',
  'chip',
  'tab',
  'seg',
  'seg-opt',
  'field',
  'avatar',
  'dot',
  'card',
  'menu-item',
  'row-hit',
  'tip',
  'pop',
]
/** What a page may say about a part: where it is and how much room it takes, never how it looks. */
const PLACES =
  /^(?:margin|flex|align-self|justify-self|place-self|grid-(?:area|row|column)|order|(?:min-|max-)?(?:width|height|inline-size|block-size)|white-space|overflow|text-overflow|opacity|visibility|pointer-events|display|position|inset|top|right|bottom|left|z-index|scroll-margin|container|transition|animation|transform|cursor|-?-[\w-]+)(?:-[a-z-]+)?$/
/** Split at the top level (outside brackets) on what `cut` matches. */
const split = (s, cut) => {
  const out = []
  let depth = 0,
    from = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (!depth && cut(c)) {
      out.push(s.slice(from, i))
      from = i + 1
    }
  }
  out.push(s.slice(from))
  return out.map((x) => x.trim()).filter(Boolean)
}
/** The compounds a compound stands for: `:is(a, button).x` is `a.x` and `button.x`; what `:not()` and `:has()` say is no subject. */
const spread = (compound) => {
  const m = /:(?:is|where)\(/.exec(compound)
  if (!m) return [compound]
  let depth = 0,
    end = -1
  for (let i = m.index + m[0].length - 1; i < compound.length; i++) {
    if (compound[i] === '(') depth++
    else if (compound[i] === ')' && !--depth) {
      end = i
      break
    }
  }
  if (end < 0) return [compound]
  const before = compound.slice(0, m.index),
    after = compound.slice(end + 1)
  return split(compound.slice(m.index + m[0].length, end), (c) => c === ',').flatMap((alt) => {
    const last = split(alt, (c) => /[\s>+~]/.test(c)).pop() ?? ''
    return spread(/^[a-z]/i.test(last) ? last + before + after : before + last + after)
  })
}
/** What of the kit a selector's subject is, in words; undefined when it is the page's own. */
export function restyled(selector) {
  for (const one of split(selector, (c) => c === ',')) {
    const subject = split(one, (c) => /[\s>+~]/.test(c)).pop() ?? ''
    if (/::/.test(subject)) continue // a pseudo-element is the page's own drawing on it
    for (const raw of spread(subject)) {
      const c = raw.replace(/:(?:not|has)\((?:[^()]|\([^()]*\))*\)/g, '')
      const classes = [...c.matchAll(/\.([\w-]+)/g)].map((x) => x[1])
      const part = classes.find((k) => PARTS.includes(k))
      if (part) return `.${part}`
      const tag = /^[a-z][\w-]*/i.exec(c)?.[0]?.toLowerCase()
      // an element with a class or a data- mark of the page's own (button.my-row) is the page's: it made it
      if (tag && CONTROLS.includes(tag) && !classes.length && !/\[data-/.test(c)) return `every ${tag}`
    }
  }
  return undefined
}
const restyleName = 'design/no-restyle'
const restyleMessages = stylelint.utils.ruleMessages(restyleName, {
  no: (what, prop) =>
    `A page's stylesheet changes how ${what} looks (${prop}). A page places a part of the kit and never restyles it: use the variant or size that looks like this (src/design/Button.tsx, Chip.tsx, …), add one to the kit if none does, or give your own element a class of its own and style that.`,
})
const restyleFn = (on) => (root, result) => {
  if (!stylelint.utils.validateOptions(result, restyleName, { actual: on })) return
  const file = root.source?.input.file ?? ''
  // the kit is where a part's look is written; index.css is the app's base sheet (what a link in prose and a focus ring are)
  if (/src\/(?:design|next\/kit)\//.test(file) || /src\/index\.css$/.test(file)) return
  root.walkRules((r) => {
    if (r.parent?.type === 'atrule' && /keyframes/.test(r.parent.name)) return
    const what = restyled(r.selector)
    if (!what) return
    r.each((d) => {
      if (d.type === 'decl' && !PLACES.test(d.prop))
        stylelint.utils.report({ ruleName: restyleName, result, node: d, message: restyleMessages.no(what, d.prop) })
    })
  })
}
restyleFn.ruleName = restyleName
restyleFn.messages = restyleMessages
const noRestyle = stylelint.createPlugin(restyleName, restyleFn)

const rule = (name, message, bad) => {
  const ruleName = `design/${name}`
  const messages = stylelint.utils.ruleMessages(ruleName, { no: (prop, value) => message(prop, value) })
  const fn = (on) => (root, result) => {
    if (!stylelint.utils.validateOptions(result, ruleName, { actual: on })) return
    root.walkDecls((decl) => {
      if (bad(decl))
        stylelint.utils.report({ ruleName, result, node: decl, message: messages.no(decl.prop, decl.value) })
    })
  }
  fn.ruleName = ruleName
  fn.messages = messages
  return stylelint.createPlugin(ruleName, fn)
}

export default [
  noRestyle,
  rule(
    'no-position',
    (prop, value) =>
      `A box taken out of the flow (${prop}: ${value}). Give it a grid area of its pattern (src/design/frame.css .pattern, kit/Pattern.tsx), or use a layer part of the kit (Pop, Menu, Tip, Dialog: the browser's top layer; .dock-row for what lies over a page's foot). What must overlap inside one component is that component's own part in src/design or src/next/kit.`,
    (d) => d.prop === 'position' && /^(?:absolute|fixed)\b/.test(d.value),
  ),
  rule(
    'no-fixed-max-width',
    (prop, value) =>
      `A cap written as a number (${prop}: ${value}). Use a width the kit names (var(--col), var(--measure), var(--dock-w), a pane's width: src/design/tokens.css) or the .col / .dock-col recipes, and let the last pane take the room that is left: a number here is what leaves a band of nothing on a wide window.`,
    (d) =>
      /^max-(?:width|inline-size)$/.test(d.prop) && /(?<![\w.-])\d*\.?\d+px/.test(d.value.replace(/var\([^)]*\)/g, '')),
  ),
]
