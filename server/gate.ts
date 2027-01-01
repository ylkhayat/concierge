// The push gate: an agent's push is refused unless the code typechecks. Concierge hands every agent run a hooks folder of
// its own (git's core.hooksPath, through GIT_CONFIG_* in the run's environment only: nothing in the repository changes).
// Its pre-push runs the repository's typecheck first; every hook then goes on to the repository's own (husky's, or
// .git/hooks), so their checks still run. Written at start on every machine, since each one runs its own agents.
//
//   which check   nx.json: `nx affected -t typecheck` against the default branch; a package.json "typecheck" script: that;
//                 otherwise none (a repository with nothing to typecheck pushes as before)
import { execFile } from 'node:child_process'
import { chmod, mkdir, readdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { HOOKS_DIR, STATE_DIR } from './paths.ts'
import { writePool } from './worktree/pool.ts'

const HOOKS = [
  'applypatch-msg',
  'pre-applypatch',
  'post-applypatch',
  'pre-commit',
  'pre-merge-commit',
  'prepare-commit-msg',
  'commit-msg',
  'post-commit',
  'pre-rebase',
  'post-checkout',
  'post-merge',
  'pre-push',
  'post-rewrite',
  'pre-auto-gc',
]

// the repository's own hook, if it has one: its core.hooksPath as the repository sets it (husky), else .git/hooks
const CHAIN = `top=$(git rev-parse --show-toplevel)
own=$(git config --local --get core.hooksPath)
[ -z "$own" ] && own="$(git rev-parse --git-common-dir)/hooks"
case "$own" in /*) ;; *) own="$top/$own" ;; esac
if [ -x "$own/$name" ]; then exec "$own/$name" "$@"; fi
exit 0`

const CHECK = `cd "$top" || exit 1
cmd=""
if [ -f nx.json ]; then
  base=$(git rev-parse --abbrev-ref origin/HEAD 2>/dev/null) || base=origin/develop
  from=$(git merge-base HEAD "$base" 2>/dev/null || echo "$base")
  # what the push adds to the branch as GitHub has it: only that is checked. Against the default branch, a PR high in a
  # stack typechecked every PR below it too (the whole monorepo, minutes, one push at a time per machine): 20 agents of
  # a stack queued behind each other for hours. A new branch, or a head not here, checks against the default branch
  case "\${push_base:-}" in ''|*[!0]*) [ -n "\${push_base:-}" ] && git merge-base --is-ancestor "$push_base" HEAD 2>/dev/null && from=$push_base ;; esac
  # one Nx cache for the clone and all its worktrees: a fresh worktree had its own empty one, so every project's typecheck
  # ran from scratch there. Shared, only the projects the push changes (and the ones that use them) run; the rest replay
  common=$(cd "$(git rev-parse --git-common-dir)" && pwd)
  cmd="NX_CACHE_DIRECTORY='$common/concierge-nx-cache' npx nx affected -t typecheck --base=$from --head=HEAD"
elif [ -f package.json ] && grep -q '"typecheck"[[:space:]]*:' package.json; then
  if [ -f pnpm-lock.yaml ]; then cmd="pnpm run typecheck"; elif [ -f yarn.lock ]; then cmd="yarn typecheck"; else cmd="npm run typecheck"; fi
fi
if [ -n "$cmd" ]; then
  # a fresh worktree (a review's, a revise's) has none: install them from the lockfile here, rather than refusing a push
  # the agent then hands to you (agents won't install on their own, and shouldn't have to)
  # --ignore-scripts: a typecheck needs the packages, not their native builds (a desktop app's postinstall rebuilds electron's
  # native modules, and failed on a machine without g++)
  if [ -f package.json ] && [ ! -d node_modules ]; then
    if [ -f pnpm-lock.yaml ]; then inst="pnpm install --frozen-lockfile --prefer-offline --ignore-scripts"; elif [ -f yarn.lock ]; then inst="yarn install --frozen-lockfile --ignore-scripts"; elif [ -f package-lock.json ]; then inst="npm ci --ignore-scripts"; else inst="npm install --ignore-scripts"; fi
    echo "Concierge: this checkout has no node_modules; installing them to typecheck: $inst" >&2
    if ! sh -c "$inst" >&2; then
      echo "Concierge refused the push: \\\`$inst\\\` failed (above), so the code can't be typechecked. Fix the install, then push again." >&2; exit 1
    fi
  fi
  # the store this checkout links into gets its @types (store-types below), so the check sees the types CI sees
  for p in node_modules/* node_modules/@*/*; do
    [ -L "$p" ] || continue
    t=$(readlink -f "$p"); case $t in */links/*) CONCIERGE_PREFER="$top" "$(dirname "$0")/store-types" "\${t%%/links/*}/links" ;; esac; break
  done
  # a few typechecks at a time on this machine (typechecks(), by its memory): agents pushing together each started a tsc of
  # several GB, and all at once ran it out of memory (the server froze, and Tailscale with it). The others wait for a
  # free slot, 30 minutes at most. The check runs without the lock's descriptor, so a daemon it leaves (nx's) never holds it
  got=""
  if command -v flock >/dev/null 2>&1; then
    waited=0
    while :; do
      i=1
      while [ $i -le __TYPECHECKS__ ]; do exec 9>"$(dirname "$0")/.typecheck.lock.$i"; if flock -n 9; then got=$i; break; fi; i=$((i+1)); done
      [ -n "$got" ] && break
      [ $waited = 0 ] && echo "Concierge: __TYPECHECKS__ typecheck(s) already run on this machine; waiting for a free one (30 minutes at most)" >&2
      waited=$((waited+5))
      if [ $waited -gt 1800 ]; then echo "Concierge refused the push: no typecheck slot freed up on this machine in 30 minutes. Push again." >&2; exit 1; fi
      sleep 5
    done
  fi
  echo "Concierge: checking the code compiles before the push: $cmd" >&2
  if ! sh -c "$cmd" >&2 9>&-; then
    echo "Concierge refused the push: \\\`$cmd\\\` failed (the errors are above). Fix them, commit, and push again. Never push with --no-verify." >&2; exit 1
  fi
  exec 9>&-
fi`

// pnpm's global virtual store (docker-compose.yml) keeps each package in a folder of its own, beside its dependencies
// only: typings that import react without depending on @types/react (@lexical/react, @splinetool/react-spline) find
// the plain JavaScript there, their callbacks turn any, and tsc fails where CI (a store in the project) passes.
// TypeScript also looks in every folder above for node_modules/@types, so each store gets links/node_modules/@types
// with the newest version of each @types package it holds: before every typecheck in the gate, and every few minutes
// for the agents' own (linkStoreTypes). A link changes only when its version does, so a running tsc never misses it.
const STORE_TYPES = `#!/bin/sh
# written by Concierge (server/gate.ts): each pnpm store's newest @types, where the typings in it find them
for links in "$@"; do
  [ -d "$links/@types" ] || continue
  mkdir -p "$links/node_modules/@types" || continue
  real=$(cd "$links" && pwd -P) # the store's own path, as a checkout's links resolve into it
  for pkg in "$links"/@types/*/; do
    name=$(basename "$pkg")
    # the version a checkout of ours uses (its own node_modules: what CI resolves too), else the newest. The newest alone
    # gave react-virtuoso (no @types/react of its own) 19.3 beside MUI's pinned 19.2: their types clashed, CI passed.
    # ponytail: one version per store; two repos pinning different ones in one store, the first checkout named wins
    v=""
    for top in \${CONCIERGE_PREFER:-}; do
      t=$(readlink -f "$top/node_modules/@types/$name" 2>/dev/null)
      case $t in "$real/@types/$name/"*) v=\${t#"$real/@types/$name/"}; v=\${v%%/*}; break ;; esac
    done
    [ -n "$v" ] || v=$(ls "$pkg" | grep -v -- - | sort -V | tail -n 1); [ -n "$v" ] || v=$(ls "$pkg" | sort -V | tail -n 1)
    h=$(ls "$pkg$v" 2>/dev/null | head -n 1); [ -n "$h" ] || continue
    want="../../@types/$name/$v/$h/node_modules/@types/$name"
    [ "$(readlink "$links/node_modules/@types/$name")" = "$want" ] || ln -sfn "$want" "$links/node_modules/@types/$name"
  done
  # a link whose package the store no longer has (find -xtype is GNU only: on a Mac nothing was removed)
  for l in "$links/node_modules/@types"/*; do [ -L "$l" ] && [ ! -e "$l" ] && rm -f "$l"; done
done
exit 0
`

// how many typechecks may run at once here: one per 12 GB (a monorepo tsc takes several), 1 to 4. DECK_TYPECHECKS overrides
export const typechecks = () =>
  Number(process.env.DECK_TYPECHECKS) || Math.max(1, Math.min(4, Math.floor(totalmem() / (12 * 1024 ** 3))))

const script = (name: string) => `#!/bin/sh
# written by Concierge (server/gate.ts): ${name === 'pre-push' ? 'typecheck before a push, then ' : ''}the repository's own hook
name=${name}
${name === 'pre-push' ? NO_PUBLISH : ''}top=$(git rev-parse --show-toplevel)
${name === 'pre-push' ? SIDE_ONLY + 'if [ "$side_only" = 0 ]; then\n' + CHECK.replaceAll('__TYPECHECKS__', String(typechecks())) + '\nfi\n' + CHAIN.replace('exec "$own/$name" "$@"', 'printf \'%s\\n\' "$refs" | "$own/$name" "$@"; exit $?') : CHAIN}
`

// publishing is off for this run (CONCIERGE_PUBLISH=0, gateEnv): the git wrapper refuses the push first; this is the second
// line, for a git reached around it
const NO_PUBLISH = `if [ "\${CONCIERGE_PUBLISH:-}" = 0 ]; then
  echo "Concierge: refused. Publishing is off: nothing leaves this machine in this run. Commit locally and mark your fixes for Publish (git update-ref refs/concierge/fix/<branch> HEAD); the person publishes them." >&2
  exit 1
fi
`

// a push only to side branches (concierge/fix/*, server/side.ts) skips the typecheck: they hold a stack agent's fixes
// until Land, nothing reviews or deploys them, and a typecheck of each (one at a time per machine) kept a stack's agents
// waiting on each other for many minutes. The refs come on stdin, so they're kept for the repository's own hook
const SIDE_ONLY = `refs=$(cat)
side_only=0
[ -n "$refs" ] && side_only=1
push_base=""
while read -r _l _ls rref _rs; do case "$rref" in refs/heads/concierge/fix/*) ;; *) side_only=0; [ -z "$push_base" ] && push_base=$_rs ;; esac; done <<REFS
$refs
REFS
# an agent on a stacked PR or a stack's run (CONCIERGE_SIDE_ONLY): never a PR branch. A stack is pushed together, by
# Publish's land, bottom first in one push; an agent marks its fixes in the clone for it (side.ts fixRef)
if [ "\${CONCIERGE_SIDE_ONLY:-}" = 1 ] && [ "$side_only" = 0 ] && [ -n "$refs" ]; then
  echo "Concierge: refused. This PR is in a stack, and a stack is pushed together by Publish, never by one agent. Commit, then mark the fixes for Publish: git update-ref refs/concierge/fix/<this PR's branch> HEAD" >&2
  exit 1
fi
[ "$side_only" = 1 ] && echo "Concierge: a push to side branches only (concierge/fix/*): no typecheck, Land checks nothing either, CI does once it lands" >&2
`

/** Write the hooks folder (at start, on every machine). */
// --- the code graph (codeGraph.ts builds and owns it): where the graphs are kept, the tool, and the agents' way in ---
export const GRAPHS = join(STATE_DIR, 'graphs')
/** The tool: graphify on the PATH (the image installs it); CONCIERGE_GRAPHIFY names another. */
export const graphTool = () => process.env.CONCIERGE_GRAPHIFY || 'graphify'
/** concierge-code, for agents (first on their PATH with the gate's other tools): the read commands on the graph of the
 *  repository they stand in, and nothing else of graphify (its install and hooks write into an agent's own setup). Each
 *  ask leaves a line in the graph's asks.log (when, the run, the command): what the saving is estimated from. */
export const CODE_SCRIPT = (graphs: string, tool: string) => `#!/bin/sh
# concierge-code [--of BRANCH] <def|callers|affected|explain|path|query> <name>…: ask the code graph of this repository
of="$CONCIERGE_GRAPH_OF"
[ "$1" = "--of" ] && { of="$2"; shift 2; }
case "$1" in
  def|callers|affected|explain|path|query) ;;
  *) echo "usage: concierge-code [--of BRANCH] def|callers|affected|explain NAME, concierge-code path A B, concierge-code query \\"words\\"" >&2; exit 2 ;;
esac
repo="$CONCIERGE_REPO"
[ -n "$repo" ] || repo=$(git remote get-url origin 2>/dev/null | sed -E 's#\\.git$##; s#^.*[:/]([^/]+/[^/]+)$#\\1#')
dir="${graphs}/$(printf %s "$repo" | sed 's#/#__#')"
[ -n "$repo" ] && [ -f "$dir/src/graphify-out/graph.json" ] || { echo "concierge-code: no code graph for \${repo:-this folder} on this machine: read the code" >&2; exit 4; }
if [ -n "$of" ]; then
  own="$dir@$(printf %s "$of" | sed 's#[^A-Za-z0-9._-]#_#g')"
  if [ -f "$own/src/graphify-out/graph.json" ]; then dir="$own"
  elif ! grep -qs "\\"branch\\":\\"$of\\"" "$dir/meta.json"; then
    # asked for: Concierge builds it within minutes (codeGraph.ts reads this file)
    case "$of" in *[!A-Za-z0-9._/-]*) ;; *) echo "$repo $of" >> "${graphs}/wants.log" 2>/dev/null ;; esac
    echo "concierge-code: the graph of $of is not built yet: this answer is from the default branch" >&2
  fi
fi
echo "$(date +%s) \${CONCIERGE_RUN:-} $1" >> "$dir/asks.log" 2>/dev/null
cd "$dir/src" && exec env -u ANTHROPIC_API_KEY -u OPENAI_API_KEY -u GEMINI_API_KEY -u GOOGLE_API_KEY "${tool}" "$@"
`

// gh for an agent (first on its PATH, gateEnv): everything but a comment or thread reply on a pull request. Those are
// Concierge's to post, once, from the reply ledger (replies.ts): an agent that posted its own and listed them too put
// each reply on the PR twice. A review (gh pr review, /reviews) is not a reply: the review flow submits its own.
// ponytail: argument patterns, not a parse of gh's flags; a write through curl or a script isn't seen. The reply
// ledger's own check (postReplies `seen`) is what holds then
export const GH_GATE = `#!/bin/sh
# written by Concierge (server/gate.ts): gh, without posting pull request comments or replies
self=$(cd "$(dirname "$0")" && pwd)
real=""
old_ifs=$IFS; IFS=:
for d in $PATH; do [ "$d" != "$self" ] && [ -x "$d/gh" ] && { real="$d/gh"; break; }; done
IFS=$old_ifs
[ -n "$real" ] || { echo "gh is not installed" >&2; exit 127; }
all=" $* "
refuse() { echo "Concierge: refused. Comments and replies on a pull request are posted by Concierge, once, never by an agent: list each in your final message's deck-replies block ([{\"pr\": <number>, \"comment\": <the review comment's id>, \"body\": \"...\"}]) and it posts them with Publish." >&2; exit 1; }
case "$1 $2" in
  "pr comment") refuse ;;
  "api "*)
    write=0
    case "$all" in *" -X POST "*|*" -XPOST "*|*" --method POST "*|*" --method=POST "*|*" -f "*|*" -F "*|*" --field "*|*" --raw-field "*|*" --input "*) write=1 ;; esac
    case "$all" in *" -X GET "*|*" --method GET "*|*" --method=GET "*) write=0 ;; esac
    if [ "$write" = 1 ]; then
      case "$all" in
        *pulls/*/comments*|*pulls/comments/*|*issues/*/comments*) refuse ;;
        *addPullRequestReviewThreadReply*|*addPullRequestReviewComment*|*addComment*) refuse ;;
      esac
    fi ;;
esac
exec "$real" "$@"
`

// While publishing is off (publish.ts), a run's PATH starts with bin-ro: gh and git that read and work locally, and
// refuse what would leave the machine. They don't read the environment to decide (a variable an agent sets can't unlock
// them): a run that may publish simply has no bin-ro on its PATH. What a run is told when refused says what to do
// instead. ponytail: argument patterns, the same as GH_GATE's; a determined agent can still call a git or gh found
// elsewhere, or the network by other means (the report of the publishing switch lists those)
const REFUSE_RO = `refuse() {
  echo "Concierge: refused ($1). Publishing is off: nothing leaves this machine in this run. Commit locally, mark your fixes for Publish (git update-ref refs/concierge/fix/<branch> HEAD) and draft replies in your final message's deck-replies block; tell the person what is ready to publish." >&2
  exit 1
}`
const FIND_REAL = (tool: string) => `self=$(cd "$(dirname "$0")" && pwd)
real=""
old_ifs=$IFS; IFS=:
for d in $PATH; do [ "$d" != "$self" ] && [ -x "$d/${tool}" ] && { real="$d/${tool}"; break; }; done
IFS=$old_ifs
[ -n "$real" ] || { echo "${tool} is not installed" >&2; exit 127; }`

export const GH_RO = `#!/bin/sh
# written by Concierge (server/gate.ts): gh while publishing is off: it reads, it never writes
${FIND_REAL('gh')}
${REFUSE_RO}
all=" $* "
case "$1" in
  api)
    w=0
    case "$all" in
      *" graphql "*) case "$all" in *mutation*|*" --input "*|*" --input="*) w=1 ;; esac ;;
      *)
        m=""
        case "$all" in
          *" -X GET "*|*" -XGET "*|*" -X get "*|*" --method GET "*|*" --method=GET "*|*" --method get "*|*" --method=get "*) m=GET ;;
          *" -X"*|*" --method "*|*" --method="*) m=OTHER ;;
        esac
        if [ "$m" = OTHER ]; then w=1
        elif [ -z "$m" ]; then case "$all" in *" -f"*|*" -F"*|*" --field "*|*" --field="*|*" --raw-field "*|*" --raw-field="*|*" --input "*|*" --input="*) w=1 ;; esac
        fi ;;
    esac
    [ $w = 1 ] && refuse "gh api, a write" ;;
  auth) case "$2" in token) refuse "gh auth token" ;; esac; case "$all" in *" --show-token "*) refuse "gh auth token" ;; esac ;;
  pr) case "$2" in view|list|diff|checks|status|checkout|""|-*) ;; *) refuse "gh pr $2" ;; esac ;;
  issue) case "$2" in view|list|status|""|-*) ;; *) refuse "gh issue $2" ;; esac ;;
  run) case "$2" in view|list|watch|download|""|-*) ;; *) refuse "gh run $2" ;; esac ;;
  repo) case "$2" in view|list|clone|""|-*) ;; *) refuse "gh repo $2" ;; esac ;;
  release) case "$2" in view|list|download|""|-*) ;; *) refuse "gh release $2" ;; esac ;;
  workflow) case "$2" in view|list|""|-*) ;; *) refuse "gh workflow $2" ;; esac ;;
  label|cache|org) case "$2" in list|""|-*) ;; *) refuse "gh $1 $2" ;; esac ;;
  stack) case "$2" in view|list|status|""|-*) ;; *) refuse "gh stack $2" ;; esac ;;
  gist|secret) case "$2" in view|list|""|-*) ;; *) refuse "gh $1 $2" ;; esac ;;
  variable) case "$2" in list|get|""|-*) ;; *) refuse "gh variable $2" ;; esac ;;
  project) case "$2" in view|list|field-list|item-list|""|-*) ;; *) refuse "gh project $2" ;; esac ;;
  ruleset) case "$2" in view|list|check|""|-*) ;; *) refuse "gh ruleset $2" ;; esac ;;
  search|browse|status|help|version|--version|--help|-h|completion|"") ;;
  *) refuse "gh $1" ;;
esac
exec "$real" "$@"
`

// git while publishing is off: everything but sending to a remote. The subcommand is read past git's own options
// (-C, -c, --git-dir…), so \`git -C x push\`, \`git -c a=b push\` and \`git push --no-verify\` are all refused; an alias
// that stands for a push is too (one set with -c alias.… at all)
const GIT_COMMON =
  'add|am|apply|archive|bisect|blame|branch|bundle|cat-file|check-attr|check-ignore|checkout|cherry|cherry-pick|clean|clone|commit|commit-tree|config|count-objects|describe|diff|diff-files|diff-index|diff-tree|fetch|for-each-ref|format-patch|fsck|gc|grep|hash-object|help|init|log|ls-files|ls-remote|ls-tree|maintenance|merge|merge-base|merge-file|merge-tree|mktree|mv|name-rev|notes|pull|range-diff|read-tree|rebase|reflog|remote|repack|replace|replay|rerere|reset|restore|rev-list|rev-parse|revert|rm|shortlog|show|show-ref|sparse-checkout|stash|status|submodule|switch|symbolic-ref|tag|unpack-objects|update-index|update-ref|var|verify-commit|verify-pack|version|worktree|write-tree|--version|--help|-h'
export const GIT_RO = `#!/bin/sh
# written by Concierge (server/gate.ts): git while publishing is off: everything but sending to a remote
${FIND_REAL('git')}
${REFUSE_RO}
sub=""; dir=""; want=""
for a in "$@"; do
  if [ -n "$want" ]; then
    case "$want" in
      -C) dir=$a ;;
      -c|--config-env) case "$a" in alias.*|Alias.*|ALIAS.*) refuse "git -c alias" ;; esac ;;
    esac
    want=""; continue
  fi
  case "$a" in
    -C|-c|--git-dir|--work-tree|--namespace|--exec-path|--config-env|--super-prefix|--attr-source) want=$a ;;
    --config-env=alias.*|--config-env=Alias.*) refuse "git -c alias" ;;
    -*) ;;
    *) sub=$a; break ;;
  esac
done
case "$sub" in
  push|send-pack|http-push) refuse "git $sub" ;;
  lfs) case " $* " in *" push "*) refuse "git lfs push" ;; esac ;;
  ""|${GIT_COMMON}) ;;
  *)
    if [ -n "$dir" ]; then al=$("$real" -C "$dir" config --get "alias.$sub" 2>/dev/null); else al=$("$real" config --get "alias.$sub" 2>/dev/null); fi
    case "$al" in *push*|*send-pack*) refuse "git $sub, an alias for a push" ;; esac ;;
esac
exec "$real" "$@"
`

export async function writeGate() {
  await mkdir(HOOKS_DIR, { recursive: true })
  for (const h of HOOKS) {
    const f = join(HOOKS_DIR, h)
    await writeFile(f, script(h))
    await chmod(f, 0o755)
  }
  const f = join(HOOKS_DIR, 'store-types')
  await writeFile(f, STORE_TYPES)
  await chmod(f, 0o755)
  await mkdir(join(HOOKS_DIR, 'bin'), { recursive: true })
  await writePool()
  const g = join(HOOKS_DIR, 'bin', 'gh')
  await writeFile(g, GH_GATE)
  await chmod(g, 0o755)
  // the code graph's way in for agents (codeGraph.ts): the read commands only
  const cg = join(HOOKS_DIR, 'bin', 'concierge-code')
  await writeFile(cg, CODE_SCRIPT(GRAPHS, graphTool()))
  await chmod(cg, 0o755)
  // the read-only pair, first on the PATH of a run that may not publish (gateEnv)
  await mkdir(join(HOOKS_DIR, 'bin-ro'), { recursive: true })
  for (const [n, text] of [
    ['gh', GH_RO],
    ['git', GIT_RO],
  ] as const) {
    const f = join(HOOKS_DIR, 'bin-ro', n)
    await writeFile(f, text)
    await chmod(f, 0o755)
  }
}

/** Link the newest @types into every pnpm store under these folders (the clones' and the worktrees'): see STORE_TYPES. */
export async function linkStoreTypes(bases: string[], prefer: string[] = []) {
  const links: string[] = []
  for (const b of new Set(bases)) {
    const versions = await readdir(join(b, '.pnpm-store')).catch(() => [] as string[])
    links.push(...versions.filter((v) => /^v\d+$/.test(v)).map((v) => join(b, '.pnpm-store', v, 'links')))
  }
  if (links.length)
    await promisify(execFile)(join(HOOKS_DIR, 'store-types'), links, {
      timeout: 60_000,
      env: { ...process.env, CONCIERGE_PREFER: prefer.join(' ') },
    })
}

/** The environment that puts the gate in front of an agent run's git (added to what it already sets). */
/** The env of an agent on a stacked PR: the gate lets its pushes reach side branches only. */
export const sideOnlyEnv = (base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({
  ...base,
  CONCIERGE_SIDE_ONLY: '1',
})

/** A run's key as it goes in a worktree lease (CONCIERGE_RUN): the run it is, read back by Running. */
export const runTag = (key: string) => key.replace(/[^A-Za-z0-9_-]/g, '_')
/** `publish`: whether this run may publish (publish.ts). Without it, bin-ro's gh and git come first on its PATH and its
 *  pre-push hook refuses; with it, the run is as before. Required: a caller that forgets says so in the types. */
export function gateEnv(base: NodeJS.ProcessEnv, publish: boolean): NodeJS.ProcessEnv {
  const n = Number(base.GIT_CONFIG_COUNT ?? 0) || 0
  // a PATH this run was given with bin-ro already in it (a job started from a run) loses it first: the right is this one
  const path = (base.PATH ?? process.env.PATH ?? '')
    .split(':')
    .filter((d) => d !== join(HOOKS_DIR, 'bin-ro') && d !== join(HOOKS_DIR, 'bin'))
    .join(':')
  // concierge-wt on its PATH, and the run's id it leases a worktree under (POOL_SCRIPT)
  return {
    ...base,
    GIT_CONFIG_COUNT: String(n + 1),
    [`GIT_CONFIG_KEY_${n}`]: 'core.hooksPath',
    [`GIT_CONFIG_VALUE_${n}`]: HOOKS_DIR,
    PATH: `${publish ? '' : `${join(HOOKS_DIR, 'bin-ro')}:`}${join(HOOKS_DIR, 'bin')}:${path}`,
    CONCIERGE_PUBLISH: publish ? '1' : '0',
    // the run it is for, in front (Running maps a worktree to it), then unique to this launch (its lease ends with it)
    CONCIERGE_RUN: base.CONCIERGE_RUN_FOR
      ? `${runTag(base.CONCIERGE_RUN_FOR)}.${randomUUID().slice(0, 8)}`
      : randomUUID(),
  }
}
