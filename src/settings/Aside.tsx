// The context pane of a Settings page at ultra width (1700px and up): a page wraps the part that is reference or a
// summary (a chart, the keys, the meters) in <Aside>. Where the pane exists the part is drawn in it, beside the form;
// where it does not (narrower windows) it stays in the page, in its place in the flow. Settings.tsx owns the pane.
import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export const AsideNode = createContext<HTMLElement | null>(null)

export function Aside({ children }: { children: ReactNode }) {
  const node = useContext(AsideNode)
  return node ? createPortal(<div className="mb-6 space-y-3">{children}</div>, node) : <>{children}</>
}

/** True inside the context pane: a part that is a row of tiles in the page stacks into one column there. */
export const useInAside = () => useContext(AsideNode) !== null
