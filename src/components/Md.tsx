import { memo, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { here, hereIn } from '../lib.ts'
import { linearMd } from '../linearMd.ts'

/**
 * Markdown from Linear (tickets, comments), GitHub-flavoured: tables, task lists, autolinks; a single newline breaks the line, as in Linear.
 * react-markdown never renders raw HTML and drops unsafe link protocols, so ticket text can't inject anything.
 */
export const Md = memo(MdImpl) // the same text renders once: a feed re-rendering for a new line doesn't parse it again
function MdImpl({
  text,
  className = '',
  link,
}: {
  text: string
  className?: string
  /** a link the page draws itself (a reference to something of the app): what it returns stands in the link's place */
  link?: (href: string, children: ReactNode) => ReactNode | undefined
}) {
  return (
    <div className={`prose ${className}`}>
      <Markdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          a: ({ node: _, href, ...p }) =>
            (href && link?.(href, p.children)) || (
              <a {...p} href={href && here(href)} target="_blank" rel="noreferrer" />
            ),
        }}
      >
        {linearMd(hereIn(text))}
      </Markdown>
    </div>
  )
}
