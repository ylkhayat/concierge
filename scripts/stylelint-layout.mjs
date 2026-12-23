// Stylelint rules of the layout, each under a name of its own so each has its own accepted count
// (stylelint.config.mjs turns them on; the kit, src/design and src/next/kit, is where the exceptions live):
//   design/no-position   position: absolute / fixed. A box that takes itself out of the flow can lie on another, and
//                        nothing in the layout knows: the kit's layer parts and the grid areas place what overlaps
//   design/no-fixed-max-width   max-width: 640px. A cap written as a number, on a box in a track that grows, leaves a
//                        band of nothing beside it on a wide window: the kit's columns and tokens cap what is read
import stylelint from 'stylelint'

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
