// design/no-restyle (scripts/stylelint-layout.mjs): which selectors are a page restyling a part of the kit.
import assert from 'node:assert/strict'
import { test } from 'node:test'
// @ts-expect-error a lint plugin, plain JavaScript
import { restyled } from '../../scripts/stylelint-layout.mjs'

test('a selector whose subject is a kit part, or every control in reach, is a restyle', () => {
  assert.equal(restyled('.my-card button'), 'every button')
  assert.equal(restyled('[data-page] .card > :is(header, div, a, button)'), 'every a')
  assert.equal(restyled('.my-bar .chip'), '.chip')
  assert.equal(restyled('.my-slot button.btn-ghost'), '.btn-ghost')
  assert.equal(restyled(':is(button, a).card:not(.card .card)'), '.card')
  assert.equal(
    restyled(".send button[aria-label^='Stop']"),
    'every button',
    "picked by its label is still the kit's button",
  )
  assert.equal(restyled('.a, .b textarea'), 'every textarea', 'any selector of the list')
})

test("the page's own things are the page's", () => {
  assert.equal(restyled('.my-row'), undefined)
  assert.equal(restyled('button.my-row'), undefined, 'an element with a class of its own')
  assert.equal(restyled('.my-field > .my-input'), undefined)
  assert.equal(restyled('button[data-mine]'), undefined)
  assert.equal(restyled('.my-card button::after'), undefined, "a pseudo-element is the page's drawing")
  assert.equal(restyled('.my-card button > svg'), undefined, 'what is inside it is not it')
  assert.equal(restyled('.x :is(a, button:not(.mine)).own'), undefined)
})
