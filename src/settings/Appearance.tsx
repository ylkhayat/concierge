import {
  Check,
  Palette,
  ExternalLink,
  FlaskConical,
  Monitor,
  Moon,
  Maximize,
  Sparkles,
  SquareTerminal,
  Sun,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import type { SetupView } from '../../server/index.ts'
import {
  designNow,
  PALETTES,
  paletteNow,
  setDesign,
  setPalette,
  setTexture,
  TEXTURES,
  textureNow,
  type Theme,
} from '../lib.ts'
import { Group, Row, Segmented, Toggle } from '../ui/settings.tsx'
import { Button } from '../design/Button.tsx'
import { type SaveConfig } from './shared.ts'

export const SCALES = [
  { id: 'auto', label: 'Auto' },
  { id: '1', label: '100%' },
  { id: '1.15', label: '115%' },
  { id: '1.3', label: '130%' },
  { id: '1.5', label: '150%' },
]

/** The palettes as cards: each shows its page, a card on it and its text, in the theme you are in now. */
export function Palettes({ dark }: { dark: boolean }) {
  const [now, setNow] = useState(paletteNow)
  return (
    <div role="radiogroup" aria-label="Palette" className="grid grid-cols-3 gap-2 px-3 pb-3">
      {PALETTES.map((p) => {
        const { h, c, d, l } = p.swatch,
          on = now === p.id
        const page = dark ? `oklch(${d} ${c} ${h})` : `oklch(${l} ${c * 0.8} ${h})`,
          card = dark ? `oklch(${d + 0.05} ${c} ${h})` : `oklch(0.995 ${c * 0.4} ${h})`
        const ink = dark ? `oklch(0.88 ${c} ${h})` : `oklch(0.3 ${c * 2} ${h})`
        return (
          <Button
            variant="bare"
            key={p.id || 'default'}
            role="radio"
            aria-checked={on}
            onClick={() => {
              setPalette(p.id)
              setNow(p.id)
            }}
            tip={p.hint}
            className={`overflow-hidden rounded-card text-left ring-1 transition-shadow ${on ? 'ring-2 ring-accent' : 'ring-line hover:ring-line-strong'}`}
          >
            <span className="block p-2" style={{ background: page }}>
              <span className="block rounded-chip p-1.5" style={{ background: card }}>
                <span className="block h-1.5 w-3/4 rounded-full" style={{ background: ink, opacity: 0.8 }} />
                <span className="mt-1 block h-1.5 w-1/2 rounded-full" style={{ background: ink, opacity: 0.35 }} />
              </span>
            </span>
            <span className={`block px-2 py-1.5 ${on ? 'bg-accent-soft' : 'bg-surface-1'}`}>
              <span className="flex items-center gap-1 text-small font-medium text-fg-1">
                {on && <Check className="size-3 text-accent-text" />}
                {p.label}
              </span>
              <span className="line-clamp-2 text-micro text-fg-3">{p.hint}</span>
            </span>
          </Button>
        )
      })}
    </div>
  )
}

export function Textures() {
  const [now, setNow] = useState(textureNow)
  return (
    <div role="radiogroup" aria-label="Texture" className="grid grid-cols-3 gap-2 px-3 pb-3">
      {TEXTURES.map((t) => {
        const on = now === t.id
        return (
          <Button
            variant="bare"
            key={t.id || 'none'}
            role="radio"
            aria-checked={on}
            onClick={() => {
              setTexture(t.id)
              setNow(t.id)
            }}
            tip={t.hint}
            className={`overflow-hidden rounded-card text-left ring-1 transition-shadow ${on ? 'ring-2 ring-accent' : 'ring-line hover:ring-line-strong'}`}
          >
            <span data-t={t.id} className="tex-tile block h-12 bg-bg-app" />
            <span className={`block px-2 py-1.5 ${on ? 'bg-accent-soft' : 'bg-surface-1'}`}>
              <span className="flex items-center gap-1 text-small font-medium text-fg-1">
                {on && <Check className="size-3 text-accent-text" />}
                {t.label}
              </span>
              <span className="line-clamp-1 text-micro text-fg-3">{t.hint}</span>
            </span>
          </Button>
        )
      })}
    </div>
  )
}

// the switch to the new shell (src/next): its words, said once
const NEW_DESIGN = {
  icon: FlaskConical,
  title: 'New design (preview)',
  hint: 'One inbox for everything that waits on you, and a quieter frame. The page reloads; switch back here at any time.',
}

export function Appearance({
  setup,
  theme,
  onTheme,
  saveConfig,
}: {
  setup?: SetupView
  theme: Theme
  onTheme: (t: Theme) => void
  saveConfig: SaveConfig
}) {
  const [scale, setScale] = useState(() => {
    try {
      return localStorage.getItem('ui-scale') ?? 'auto'
    } catch {
      return 'auto'
    }
  })
  return (
    <>
      <Group title="Look" hint="Saved in this browser only.">
        <Row icon={Sun} title="Theme">
          <Segmented value={theme} options={THEMES} onChange={onTheme} />
        </Row>
        <Row
          icon={Palette}
          title="Palette"
          hint={
            designNow() === 'next'
              ? 'The tint and depth of every surface, in light and in dark.'
              : 'The tint and depth of every surface, in light and in dark. Each view keeps its accent.'
          }
        />
        <Palettes
          dark={theme === 'dark' || (theme === 'system' && document.documentElement.classList.contains('dark'))}
        />
        <Row icon={Sparkles} title="Texture" hint="A faint grain over everything, fine or coarser. With any palette." />
        <Textures />
        <Row icon={Maximize} title="Interface size" hint="Auto grows it on very wide screens; or pick a size.">
          <Segmented
            value={scale}
            options={SCALES}
            onChange={(v) => {
              setScale(v)
              try {
                localStorage.setItem('ui-scale', v)
              } catch {
                /* private window */
              }
              dispatchEvent(new Event('resize')) // main.tsx applies it
            }}
          />
        </Row>
        <Row {...NEW_DESIGN}>
          <Toggle
            label="New design (preview)"
            on={designNow() === 'next'}
            onChange={(on) => {
              setDesign(on ? 'next' : '')
              // the page is drawn again in the other design; the new one's own addresses (/inbox, /work) mean nothing to today's
              if (!on && /^\/(inbox|work|codebase)\b/.test(location.pathname)) location.assign('/' + location.search)
              else location.reload()
            }}
          />
        </Row>
      </Group>
      <Group title="Opening things" hint="Saved for you: the same on every machine and browser.">
        <Row
          icon={ExternalLink}
          title="Open Linear links in the app"
          hint="Every Linear link here opens in the Linear desktop app instead of the browser."
        >
          {setup && (
            <Toggle
              label="Open Linear links in the app"
              on={setup.config.linearDesktop}
              onChange={(on) =>
                saveConfig(
                  { linearDesktop: on },
                  on ? 'Linear links open in the app' : 'Linear links open in the browser',
                )
              }
            />
          )}
        </Row>
        <Row
          icon={SquareTerminal}
          title="Terminal for Resume"
          hint="Where an agent session opens when you take over."
          more="Resume opens the agent's own Claude Code session in this terminal, so you continue exactly where it stopped, with its context."
        >
          {setup && (
            <Segmented
              value={setup.config.terminal}
              options={[
                { id: 'Terminal', label: 'Terminal' },
                { id: 'iTerm', label: 'iTerm' },
              ]}
              onChange={(t) => saveConfig({ terminal: t }, `Resume opens ${t}`)}
            />
          )}
        </Row>
      </Group>
    </>
  )
}

// --- Repositories// --- Repositories: what to watch, and each repo's codebase map -----------------------------------

export const THEMES: { id: Theme; label: string; icon: LucideIcon }[] = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
]
