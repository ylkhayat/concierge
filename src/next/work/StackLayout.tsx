// A whole stack's page in the new design: the frame of a PR's page (WorkLayout: its two header rows, its message box
// under the page) around what a stack has: its pull requests in order, what the stack agent said, and beside them the
// circuit, the agreement and the tickets. The stack's own logic stays where it is (thread/StackPage.tsx); this is only
// where its parts sit.
import { ArrowLeft, MoreHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { Tabs } from '../../components/Tabs.tsx'
import { Button } from '../../design/Button.tsx'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { StateBadge, type StatusTone } from '../../design/StateBadge.tsx'
import { Tip } from '../../design/Tip.tsx'
import './work.css'

export function StackLayout<Id extends string>({
  subject,
  back,
  crumb,
  name,
  chip,
  say,
  meta,
  more,
  rows,
  children,
  tabs,
  tab,
  onTab,
  pane,
  next,
  box,
}: {
  subject: string
  back?: { label: string; go: () => void }
  crumb: string // what it is and where: "Stack of 3 · app"
  name: string
  chip: { tone: StatusTone; label: string }
  say: { lead: string; rest?: string } // who has the move, then the counts
  meta?: ReactNode
  more: MenuItem[]
  rows: ReactNode // its pull requests, bottom first (or its tickets, when it has no pull request yet)
  children?: ReactNode // what the stack agent did and said
  tabs: { id: Id; label: string }[]
  tab: Id
  onTab: (t: Id) => void
  pane: ReactNode // the open tab
  next?: ReactNode // now and next, under the tab
  box?: ReactNode // the message to the whole stack
}) {
  return (
    <div className="work work-whole flat" data-work={subject}>
      <header className="work-head">
        <div className="work-row1">
          {back && (
            <Button
              variant="ghost"
              size="sm"
              icon={ArrowLeft}
              label={back.label}
              tipSide="bottom"
              className="work-back"
              onClick={back.go}
            />
          )}
          <span className="work-crumb">{crumb}</span>
          <Tip focusable text={name} side="bottom" align="start" className="work-name">
            <h1>{name}</h1>
          </Tip>
          {more.length > 0 && (
            <Menu
              variant="ghost"
              size="sm"
              icon={MoreHorizontal}
              label="More actions"
              tipSide="bottom"
              align="end"
              items={more}
            />
          )}
        </div>
        <div className="work-row2">
          <StateBadge tone={chip.tone} label={chip.label} className="work-chip" />
          <p role="status" className="work-say">
            <b>{say.lead}</b>
            {say.rest && ` · ${say.rest}`}
          </p>
          <div className="work-meta">{meta}</div>
        </div>
      </header>
      <div className="work-whole-stage">
        <div className="work-whole-main">
          <div className="work-whole-rows">{rows}</div>
          {children}
        </div>
        <aside className="work-whole-side">
          <div className="work-whole-tabs">
            <Tabs as="tab" size="sm" full label="About the stack" value={tab} onChange={onTab} options={tabs} />
          </div>
          <div className="work-whole-pane">{pane}</div>
          {next && <div className="work-whole-next">{next}</div>}
        </aside>
      </div>
      {box && (
        <footer className="work-foot">
          <div className="work-foot-in">{box}</div>
        </footer>
      )}
    </div>
  )
}
