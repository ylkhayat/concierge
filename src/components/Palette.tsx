import type { LucideIcon } from 'lucide-react'
import { CommandPalette } from './CommandPalette.tsx'

/** A row of ⌘K: its words, and the `icon`, `keys` and `group` (Go to or Commands) CommandPalette draws beside them. */
export type Command = {
  id: string
  label: string
  hint?: string
  icon?: LucideIcon
  keys?: string
  group?: 'Go to' | 'Commands'
  run: () => void
}

/** ⌘K, and ? for the shortcuts (CommandPalette.tsx). */
export const Palette = CommandPalette
