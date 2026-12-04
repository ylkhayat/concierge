// The push gate: an agent's push is refused unless the code typechecks. Concierge hands every agent run a hooks folder of
// its own (git's core.hooksPath, through GIT_CONFIG_* in the run's environment only: nothing in the repository changes).
// Its pre-push runs the repository's typecheck first; every hook then goes on to the repository's own (husky's, or
// .git/hooks), so their checks still run. Written at start on every machine, since each one runs its own agents.
//
//   which check   nx.json: `nx affected -t typecheck` against the default branch; a package.json "typecheck" script: that;
//                 otherwise none (a repository with nothing to typecheck pushes as before)
import { execFile } from 'node:child_process'
import { chmod, mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { STATE_DIR } from './paths.ts'

export const HOOKS_DIR = join(STATE_DIR, 'githooks')
const HOOKS = ['applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit',
  'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'post-rewrite', 'pre-auto-gc']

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
  # --ignore-scripts: a typecheck needs the packages, not their native builds (desktop-app's postinstall rebuilds electron's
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
    t=$(readlink -f "$p"); case $t in */links/*) "$(dirname "$0")/store-types" "\${t%%/links/*}/links" ;; esac; break
  done
  # one typecheck at a time on this machine: agents pushing together each started a tsc of several GB, and together they
  # ran it out of memory (the server froze, and Tailscale with it). The others wait their turn, 30 minutes at most. The
  # check itself runs without the lock's descriptor, so a daemon it leaves behind (nx's) never holds the lock
  exec 9>"$(dirname "$0")/.typecheck.lock"
  if command -v flock >/dev/null 2>&1 && ! flock -n 9; then
    echo "Concierge: another agent's push is typechecking on this machine; waiting for it (30 minutes at most)" >&2
    if ! flock -w 1800 9; then
      echo "Concierge refused the push: another typecheck still held this machine after 30 minutes. Push again." >&2; exit 1
    fi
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
  for pkg in "$links"/@types/*/; do
    name=$(basename "$pkg")
    v=$(ls "$pkg" | grep -v -- - | sort -V | tail -n 1); [ -n "$v" ] || v=$(ls "$pkg" | sort -V | tail -n 1)
    h=$(ls "$pkg$v" 2>/dev/null | head -n 1); [ -n "$h" ] || continue
    want="../../@types/$name/$v/$h/node_modules/@types/$name"
    [ "$(readlink "$links/node_modules/@types/$name")" = "$want" ] || ln -sfn "$want" "$links/node_modules/@types/$name"
  done
  find "$links/node_modules/@types" -xtype l -delete 2>/dev/null
done
exit 0
`

const script = (name: string) => `#!/bin/sh
# written by Concierge (server/gate.ts): ${name === 'pre-push' ? 'typecheck before a push, then ' : ''}the repository's own hook
name=${name}
top=$(git rev-parse --show-toplevel)
${name === 'pre-push' ? SIDE_ONLY + 'if [ "$side_only" = 0 ]; then\n' + CHECK + '\nfi\n' + CHAIN.replace('exec "$own/$name" "$@"', 'printf \'%s\\n\' "$refs" | "$own/$name" "$@"; exit $?') : CHAIN}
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
export async function writeGate() {
  await mkdir(HOOKS_DIR, { recursive: true })
  for (const h of HOOKS) { const f = join(HOOKS_DIR, h); await writeFile(f, script(h)); await chmod(f, 0o755) }
  const f = join(HOOKS_DIR, 'store-types'); await writeFile(f, STORE_TYPES); await chmod(f, 0o755)
}

/** Link the newest @types into every pnpm store under these folders (the clones' and the worktrees'): see STORE_TYPES. */
export async function linkStoreTypes(bases: string[]) {
  const links: string[] = []
  for (const b of new Set(bases)) {
    const versions = await readdir(join(b, '.pnpm-store')).catch(() => [] as string[])
    links.push(...versions.filter((v) => /^v\d+$/.test(v)).map((v) => join(b, '.pnpm-store', v, 'links')))
  }
  if (links.length) await promisify(execFile)(join(HOOKS_DIR, 'store-types'), links, { timeout: 60_000 })
}

/** The environment that puts the gate in front of an agent run's git (added to what it already sets). */
/** The env of an agent on a stacked PR: the gate lets its pushes reach side branches only. */
export const sideOnlyEnv = (base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => ({ ...base, CONCIERGE_SIDE_ONLY: '1' })

export function gateEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const n = Number(base.GIT_CONFIG_COUNT ?? 0) || 0
  return { ...base, GIT_CONFIG_COUNT: String(n + 1), [`GIT_CONFIG_KEY_${n}`]: 'core.hooksPath', [`GIT_CONFIG_VALUE_${n}`]: HOOKS_DIR }
}
