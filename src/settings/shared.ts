import { ago, clock } from '../time.ts'

export type Org = import('../../server/orgs.ts').Org

export type SettingsTab =
  | 'overview'
  | 'roles'
  | 'workflows'
  | 'skills'
  | 'limits'
  | 'accounts'
  | 'spend'
  | 'compliance'
  | 'repos'
  | 'connections'
  | 'machines'
  | 'appearance'
  | 'about'
  // older names, still used by links around the app
  | 'general'
  | 'exec'
  | 'agents'
  | 'usage'
  | 'company'

export type Toast = (m: string, tone?: 'ok' | 'error') => void

export type Plan = {
  branch: string
  folders: number
  known: number
  toMap: number
  estimateUsd: number
  complete: boolean
  mapped: boolean
}

export type BaseInfo = {
  repo: string
  meta?: { branch: string; sha: string; mappedAt: string; folders: number; costUsd: number; complete?: boolean }
}

// --- primitives ------------------------------------------------------------------------------

export const hours = (iso: string) => ago(iso)

export const home = (p?: string) => (p ?? '').replace(/^\/Users\/(?!Shared\/)[^/]+/, '~')

// --- the dialog --------------------------------------------------------------------------------

export type Save = (path: string, body: object, msg: string) => Promise<unknown>

export type SaveConfig = (body: object, msg: string) => Promise<void>

// --- General -------------------------------------------------------------------------------------

// a time today, or with its day when it isn't today ("Fri 02:00")
export const when = (ms: number) =>
  new Date(ms).toDateString() === new Date().toDateString()
    ? clock(new Date(ms).toISOString())
    : new Date(ms).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
