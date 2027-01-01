// A company's own mark, wherever one is named: who an account is with, and a service agents reach. The drawings are two
// public sets, used as they are: @lobehub/icons-static-svg for the makers of models, simple-icons for the rest. One that
// is black in its own colours takes the text colour around it, so it reads in light and dark. A mark says whose
// something is, never how it stands, and its name is always beside it.
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg?raw'
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg?raw'
import copilot from '@lobehub/icons-static-svg/icons/githubcopilot.svg?raw'
import ollama from '@lobehub/icons-static-svg/icons/ollama.svg?raw'
import openai from '@lobehub/icons-static-svg/icons/openai.svg?raw'
import opencode from '@lobehub/icons-static-svg/icons/opencode.svg?raw'
import { Plug, type LucideIcon } from 'lucide-react'
import {
  siAtlassian,
  siCloudflare,
  siDatadog,
  siFigma,
  siGithub,
  siGmail,
  siGooglecalendar,
  siGoogledrive,
  siHubspot,
  siIntercom,
  siJira,
  siLinear,
  siNotion,
  siPosthog,
  siSentry,
  siStripe,
  siSupabase,
  siTailscale,
  siVercel,
  siZapier,
  type SimpleIcon,
} from 'simple-icons'
import { brandSlug, paintOf } from './brands.ts'

type Props = { className?: string }
/** The set's drawing as a component the kit's `icon` takes, like any other icon. */
function mark(raw: string, fill?: string) {
  const inner = raw.replace(/^<svg[^>]*>|<\/svg>$|<title>.*?<\/title>/g, '')
  // one painted with a gradient is a picture of its own: its gradient's id, drawn twice on a page, would be one and the same
  const drawn = raw.includes('url(#')
    ? { children: <image href={`data:image/svg+xml,${encodeURIComponent(raw)}`} width="24" height="24" /> }
    : { dangerouslySetInnerHTML: { __html: inner } }
  const Mark = ({ className }: Props) => (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill={fill ?? 'currentColor'}
      fillRule="evenodd"
      aria-hidden
      className={className}
      {...drawn}
    />
  )
  return Mark as unknown as LucideIcon
}
const simple = (i: SimpleIcon) => mark(i.svg, paintOf(i.hex))

/** Who an account is with, by its kind (server/providers.ts). */
export const PROVIDER = {
  claude: mark(claude),
  openai: mark(openai),
  gemini: mark(gemini),
  copilot: mark(copilot),
  llama: mark(ollama),
  opencode: mark(opencode),
}
export const GithubMark = simple(siGithub)
export const LinearMark = simple(siLinear)
export const TailscaleMark = simple(siTailscale)

const SERVICE = new Map(
  [
    siAtlassian,
    siCloudflare,
    siDatadog,
    siFigma,
    siGithub,
    siGmail,
    siGooglecalendar,
    siGoogledrive,
    siHubspot,
    siIntercom,
    siJira,
    siLinear,
    siNotion,
    siPosthog,
    siSentry,
    siStripe,
    siSupabase,
    siVercel,
    siZapier,
  ].map((i) => [i.slug, simple(i)]),
)
/** A service by the name a connector has; a plug for one whose mark is in neither set, so every name starts at one place. */
export const serviceMark = (name: string) => SERVICE.get(brandSlug(name, [...SERVICE.keys()]) ?? '') ?? Plug
