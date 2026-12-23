// Reading a shortcut string into keys (pure, tested in Kbd.test.ts); Kbd.tsx draws them.
export type Cap = { label: string; name: string }

export const onMac = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

const MODS = '⌘⇧⌥⌃'
// the common names, as the glyph a keyboard has; `mac` picks the glyph or the word for the modifiers
const named = (k: string, mac: boolean): Cap => {
  const low = k.toLowerCase()
  const mod = (glyph: string, word: string): Cap => ({ label: mac ? glyph : word, name: word })
  switch (low) {
    case 'mod':
      return mac ? { label: '⌘', name: 'Command' } : { label: 'Ctrl', name: 'Control' }
    case 'cmd':
    case 'command':
    case 'meta':
    case '⌘':
      return { label: '⌘', name: 'Command' }
    case 'ctrl':
    case 'control':
    case '⌃':
      return mod('⌃', 'Control')
    case 'shift':
    case '⇧':
      return mod('⇧', 'Shift')
    case 'alt':
    case 'option':
    case 'opt':
    case '⌥':
      return mod('⌥', 'Alt')
    case 'enter':
    case 'return':
    case '↵':
      return { label: '↵', name: 'Enter' }
    case 'esc':
    case 'escape':
    case '⎋':
      return { label: 'Esc', name: 'Escape' }
    case 'tab':
      return { label: '⇥', name: 'Tab' }
    case 'backspace':
    case 'delete':
      return { label: '⌫', name: 'Backspace' }
    case 'space':
      return { label: 'Space', name: 'Space' }
    case 'left':
    case '←':
      return { label: '←', name: 'Left' }
    case 'right':
    case '→':
      return { label: '→', name: 'Right' }
    case 'up':
    case '↑':
      return { label: '↑', name: 'Up' }
    case 'down':
    case '↓':
      return { label: '↓', name: 'Down' }
    case 'home':
      return { label: 'Home', name: 'Home' }
    case 'end':
      return { label: 'End', name: 'End' }
  }
  const one = k.length === 1 ? k.toUpperCase() : k
  return { label: one, name: one }
}

/** One step's keys: "mod+k" → [⌘, K]; "⌘K" → [⌘, K]; "+" alone is the plus key. */
const chord = (step: string, mac: boolean): Cap[] => {
  if (step === '+') return [named('+', mac)]
  const parts = step.split('+').filter(Boolean)
  const out: Cap[] = []
  for (const p of parts) {
    if (p.length > 1 && MODS.includes(p[0])) {
      let i = 0
      while (i < p.length && MODS.includes(p[i])) out.push(named(p[i++], mac))
      if (i < p.length) out.push(named(p.slice(i), mac))
    } else out.push(named(p, mac))
  }
  return out
}

/** "g 1" → [[g], [1]] (one after the other); "mod+k" → [[⌘, K]] (together); "shift+?" → [[⇧, ?]]. Pure. */
export function parseKeys(spec: string, mac = onMac()): Cap[][] {
  return spec
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((s) => chord(s, mac))
    .filter((c) => c.length > 0)
}

/** "j / k" → two alternatives. The slash with spaces round it separates; a lone "/" is the slash key. */
export const parseAlternatives = (spec: string): string[] =>
  spec
    .split(/\s+\/\s+/)
    .map((s) => s.trim())
    .filter(Boolean)

/** What a screen reader hears: "Command K", "G then 1". */
export const sayKeys = (spec: string, mac = onMac()) =>
  parseAlternatives(spec)
    .map((a) =>
      parseKeys(a, mac)
        .map((c) => c.map((k) => k.name).join(' '))
        .join(' then '),
    )
    .join(' or ')
