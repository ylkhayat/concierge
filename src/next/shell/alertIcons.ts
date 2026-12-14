// The icons the alerts name (shared/alerts.ts says them by name, so the server needs no React), and one for each kind of source.
import { ArrowRightLeft, Ban, Bell, Bookmark, Bot, CircleAlert, CircleArrowUp, CircleCheck, CircleSlash, CircleX, Eye, GitCommitHorizontal, GitMerge, GitPullRequest, Hand, Hourglass, Info, KeyRound, Layers, ListTodo, Lock, LogIn, MessageSquare, MessageSquareText, Play, Radar, Server, Sparkles, Terminal, TerminalSquare, TriangleAlert, Upload, User, Workflow, type LucideIcon } from 'lucide-react'
import type { SourceKind } from '../../../shared/alerts.ts'

const NAMED: Record<string, LucideIcon> = {
  ArrowRightLeft, Ban, Bell, Bookmark, CircleAlert, CircleCheck, CircleSlash, CircleX, Eye, GitCommitHorizontal, GitMerge, Hand, Hourglass, Info, KeyRound, Layers, Lock, LogIn,
  MessageSquare, MessageSquareText, Play, Radar, Server, Terminal, TerminalSquare, TriangleAlert, Upload, ArrowUpCircle: CircleArrowUp,
}
export const iconByName = (name: string): LucideIcon => NAMED[name] ?? Info
export const SOURCE_ICON: Record<SourceKind, LucideIcon> = { person: User, agent: Bot, job: Terminal, ci: Workflow, github: GitPullRequest, linear: ListTodo, machine: Server, concierge: Sparkles }
