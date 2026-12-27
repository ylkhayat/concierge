// When a part of the page throws while it draws, that part says so and offers the way on; the rest of the app stays.
// Without it React takes the whole tree down and the screen is empty, with nothing to press. The server's log is told.
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '../design/Button.tsx'
import { Tip } from '../design/Tip.tsx'
import { reportStopped } from '../stopped.ts'

type Props = {
  what: string
  children: ReactNode
  /** what it shows (the open item): when that changes, it is tried again by itself */
  at?: string
  /** a part of the shell: one line instead of a page (shell.css says where it stands) */
  line?: boolean
  /** the whole app: nothing else is left to be fine */
  whole?: boolean
}

export class Caught extends Component<Props, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`${this.props.what} stopped:`, error, info.componentStack)
    reportStopped(this.props.what, error, info.componentStack)
  }
  componentDidUpdate(was: Props) {
    if (this.state.error && was.at !== this.props.at) this.again()
  }
  again = () => this.setState({ error: undefined })
  render() {
    const e = this.state.error
    if (!e) return this.props.children
    if (this.props.line)
      return (
        <div role="alert" className="state-line" data-tone="fail" data-caught>
          <Tip text={e.message}>
            <span>
              {this.props.what} stopped working: {e.message}
            </span>
          </Tip>
          <Button variant="quiet" size="sm" onClick={this.again}>
            Try again
          </Button>
        </div>
      )
    return (
      <div role="alert" className="flex h-full min-h-40 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-body font-semibold text-fg-1">{this.props.what} stopped working</p>
        <p className="max-w-md text-small text-fg-3">
          {!this.props.whole && 'The rest of Concierge is fine. '}Try it again, or reload the page; if it keeps
          happening, this is what it said:
        </p>
        <p className="max-w-md break-words rounded-ctl bg-fill px-3 py-2 font-mono text-meta text-fg-2">{e.message}</p>
        <div className="flex gap-2">
          <button onClick={this.again} className="btn-outline">
            Try again
          </button>
          <button onClick={() => location.reload()} className="btn-primary">
            Reload
          </button>
        </div>
      </div>
    )
  }
}
