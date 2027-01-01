// The worktrees agents work in. A repository's clone is only read (codeRead.ts keeps it on the default branch); every
// change is made in a worktree and carried by it until Publish. This folder is all there is to that:
//   pool.ts      take one, give it back, how many there are; slots.ts: which there are now, and who has each
//   fixes.ts     what a worktree made, collected into the ledger
//   land.ts      a stack's fixes put on their branches, in memory
//   conflicts.ts would two branches merge; restack.ts: a stack rebased; resolve.ts: an agent settles a conflict
//   cleanup.ts   which worktrees may go
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmod, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { WT_DIR } from '../config.ts'
import { HOOKS_DIR } from '../paths.ts'

// concierge-wt: a worktree for an agent from a pool kept per repository, instead of a new one each time. Branches of one
// stack differ in a few files, so a checkout in a used one writes only those, and its node_modules stays (installed
// again only when the lockfile changes). A worktree is leased to the run that took it (CONCIERGE_RUN, set per agent
// run by gateEnv) and free again once no process of that run is left on this machine, or when given back. What a run
// left in it (uncommitted changes, commits on no remote and in no fix mark) is kept under refs/concierge/kept/
/** The tool agents and Concierge take one with. */
export const WT_TOOL = join(HOOKS_DIR, 'bin', 'concierge-wt')
// worktrees per repository at most; past that a run waits for one to free up (20 minutes, then makes one anyway)
// As many as the disk has room for (ROOM_GB stay free), up to 40: one costs disk, and memory only while something heavy
// runs in it, which has its own limit (heavy below). DECK_WORKTREES sets another most
const POOL_MAX = Number(process.env.DECK_WORKTREES) || 40
const ROOM_GB = 10
// how many heavy commands (an install, a typecheck, a suite) run at once here: one per 12 GB of memory (a monorepo tsc
// takes several), 1 to 4. DECK_TYPECHECKS overrides
export const heavy = () =>
  Number(process.env.DECK_TYPECHECKS) || Math.max(1, Math.min(4, Math.floor(totalmem() / (12 * 1024 ** 3))))
// this server's life: a worktree it takes itself (a Publish, a rebase) is leased to it, and free once it restarts. A pid
// can't say that: a restarted container's server often has the same pid, and a lease cut by the restart held forever
export const BOOT = (process.env.CONCIERGE_BOOT = randomUUID().slice(0, 8))
export const POOL_SCRIPT = (pool: string, max = POOL_MAX) => `#!/bin/sh
# written by Concierge (server/worktree/pool.ts)
#   concierge-wt <ref>        a worktree of this repository at <ref> (detached), with its packages; prints its path
#   concierge-wt sync [path]  put it on its branch as GitHub has it now, its commits and its open changes carried along.
#                             A conflict stops it (exit 3): settle the files it names and run it again; --undo: as it was
#   concierge-wt submit [path] its commits for Publish: synced, then marked. --done: give it back too
#   concierge-wt run <command> something heavy (an install, a typecheck, a suite), when this machine has the memory for it
#   concierge-wt done <path>  give it back now (otherwise it is free again when the run ends)
#   CONCIERGE_WT_FOR=<branches,...> the PRs it is taken for, when more than <ref> (a Publish: its whole stack)
#   CONCIERGE_WT_NOINSTALL=1 no packages (git-only work)
set -e
alive() {
  case "$1" in
    free) return 1 ;;
    pid-*) kill -0 "\${1#pid-}" 2>/dev/null ;;
    srv-*) [ -z "$CONCIERGE_BOOT" ] || [ "\${1#srv-}" = "$CONCIERGE_BOOT" ] ;;
    *) if [ -d /proc/self ]; then grep -aqs "CONCIERGE_RUN=$1" /proc/[0-9]*/environ; else [ -z "$(find "$2" -mmin +720 2>/dev/null)" ]; fi ;;
  esac
}
# taken by another run since: a command that comes late is not for the worktree as it is now
theirs() {
  top=$(git -C "$1" rev-parse --show-toplevel 2>/dev/null) || return 1
  f="$(dirname "$top")/.leases/$(basename "$top")"
  [ -n "$CONCIERGE_RUN" ] && [ -f "$f" ] || return 1
  holder=$(cut -d" " -f1 "$f")
  # (a run's next turn is the same run: its name without the part each launch makes new, gate.ts gateEnv)
  case "$holder" in pid-*) return 1 ;; esac
  [ "\${holder%.*}" != "\${CONCIERGE_RUN%.*}" ] || return 1
  alive "$holder" "$f"
}
case "$1" in sync|submit|done)
  at=.; for a in "$@"; do case "$a" in sync|submit|done|-*) ;; *) at="$a" ;; esac; done
  if theirs "$at"; then echo "concierge-wt: $at is another run's now, and was left alone. If you took it in an earlier turn: take one with concierge-wt <ref> and cherry-pick your commits from it" >&2; [ "$1" = done ]; exit; fi ;;
esac
if [ "$1" = sync ] || [ "$1" = submit ]; then exec '${process.execPath}' --disable-warning=ExperimentalWarning '${join(import.meta.dirname, 'sync.ts')}' "$@"; fi
common=$(cd "$(git rev-parse --git-common-dir)" && pwd)
main=$(dirname "$common")
dir="${pool}/$(basename "$main")"
run="$CONCIERGE_RUN"; [ -n "$run" ] || run="pid-$PPID"
mkdir -p "$dir/.leases"
g() { git -c core.hooksPath=/dev/null "$@"; }
room() { [ "$(df -Pk "$dir" | awk 'NR==2 {print $4}')" -gt ${ROOM_GB * 1024 * 1024} ]; }
# its turn for something heavy (the gate's typecheck takes the same ones): ${heavy()} at once here. Past <seconds> it goes
# anyway; one that has a turn already (a push inside a run) never waits for a second
turn() {
  if [ -n "$CONCIERGE_HEAVY" ] || ! command -v flock >/dev/null 2>&1; then return; fi
  w=0
  while :; do
    i=1
    while [ $i -le ${heavy()} ]; do exec 9>"$(dirname "$0")/../.typecheck.lock.$i"; if flock -n 9; then export CONCIERGE_HEAVY=$i; return; fi; i=$((i+1)); done
    if [ $w -ge "$1" ]; then return; fi
    [ $w = 0 ] && echo "concierge-wt: this machine is busy with as much as its memory takes; waiting for a turn" >&2
    w=$((w+3)); sleep 3
  done
}
if [ "$1" = run ]; then shift; turn 1800; code=0; "$@" 9>&- || code=$?; exit $code; fi
lock() { i=0; until mkdir "$dir/.lock" 2>/dev/null; do i=$((i+1)); [ $i -gt 300 ] && rm -rf "$dir/.lock"; sleep 0.2; done; }
# what a run left in the worktree it's in (uncommitted changes, commits on no remote and in no fix mark): kept, never lost
keep_left() {
  # stopped halfway (a sync on a conflict, a crash): closed first, so all of its work is there to keep
  for op in rebase am merge cherry-pick; do g $op --abort >/dev/null 2>&1 || true; done
  rm -f "$(g rev-parse --git-path concierge-sync.json)" "$(g rev-parse --git-path concierge-mark)"
  if [ -n "$(g status --porcelain)" ]; then g add -A && g -c user.name=Concierge -c user.email=concierge@localhost commit -qm "concierge-wt: left uncommitted in $(pwd)" --no-verify || true; fi
  if [ -n "$(g rev-list -n 1 HEAD --not --remotes=origin --glob='refs/concierge/*')" ]; then g update-ref "refs/concierge/kept/pool-$(basename "$main")-$(basename "$(pwd)")-$(date +%s)" HEAD; fi
}
# concierge-wt shrink <keep> <minutes>: past <keep> worktrees, the free ones idle that long go, highest first
if [ "$1" = shrink ]; then
  lock
  count=$(ls -d "$dir"/[0-9]* 2>/dev/null | wc -l)
  for l in $(ls -d "$dir"/[0-9]* 2>/dev/null | sort -t/ -k1 -V -r); do
    [ "$count" -le "$2" ] && break
    f="$dir/.leases/$(basename "$l")"
    if [ -f "$f" ] && alive "$(cut -d" " -f1 "$f")" "$f"; then continue; fi
    # ponytail: idle since the lease was written (its give-back, or its take for a run that ended without one)
    [ "$3" != 0 ] && [ -f "$f" ] && [ -z "$(find "$f" -mmin +"$3")" ] && continue
    (cd "$l" && keep_left) || true
    g -C "$main" worktree remove --force "$l" 2>/dev/null || rm -rf "$l"
    rm -f "$f"; count=$((count-1))
  done
  g -C "$main" worktree prune; rmdir "$dir/.lock"; exit 0
fi
if [ "$1" = done ]; then echo free > "$dir/.leases/$(basename "$2")"; exit 0; fi
ref="$1"
[ -n "$ref" ] || { echo "usage: concierge-wt <ref> | sync [path] | submit [--done] [path] | run <command> | done <path>" >&2; exit 2; }
# a branch is taken as GitHub has it now, not as of the last fetch (GitHub out of reach: as it was)
case "$ref" in origin/*) g -C "$main" -c http.lowSpeedLimit=1 -c http.lowSpeedTime=20 fetch -q --no-tags origin "+refs/heads/\${ref#origin/}:refs/remotes/$ref" 2>/dev/null || true ;; esac
sha=$(g -C "$main" rev-parse --verify -q "$ref^{commit}") || { g -C "$main" fetch -q origin; sha=$(g -C "$main" rev-parse --verify "$ref^{commit}"); }
# one taker at a time (a lock left by a killed one goes after a minute)
lock
# which free one: the closest to <ref>, so a checkout writes the fewest files (a branch of the same stack is a few
# files away; another stack or develop, thousands), and one with the same lockfile first (no install). Full: wait for
# one to free up (the run before ends, or gives it back), and make a new one only past 20 minutes
lockblob() { for f in pnpm-lock.yaml yarn.lock package-lock.json; do g -C "$main" rev-parse -q --verify "$1:$f" 2>/dev/null && return; done; echo none; }
want_lock=$(lockblob "$sha"); waited=0
while :; do
  slot=""; best=""; count=0
  for l in "$dir"/[0-9]*; do
    [ -d "$l" ] || continue
    count=$((count+1))
    f="$dir/.leases/$(basename "$l")"
    if [ -f "$f" ] && alive "$(cut -d" " -f1 "$f")" "$f"; then continue; fi
    h=$(g -C "$l" rev-parse -q --verify HEAD 2>/dev/null) || h=""
    if [ -n "$h" ]; then c=$(g -C "$main" diff --name-only "$h" "$sha" 2>/dev/null | wc -l); else c=1000000; fi
    [ -n "$h" ] && [ "$(lockblob "$h")" != "$want_lock" ] && c=$((c+100000))
    if [ -z "$best" ] || [ "$c" -lt "$best" ]; then best=$c; slot="$l"; fi
  done
  [ -n "$slot" ] && break
  if { [ "$count" -lt ${max} ] && { [ "$count" = 0 ] || room; }; } || [ $waited -ge 1200 ]; then n=1; while [ -e "$dir/$n" ]; do n=$((n+1)); done; slot="$dir/$n"; mkdir -p "$slot"; break; fi
  [ $waited = 0 ] && echo "concierge-wt: all $count worktrees are in use, and there is no room for another; waiting for one to free up" >&2
  rmdir "$dir/.lock"; sleep 3; waited=$((waited+3)); lock
done
echo "$run $ref $sha $CONCIERGE_WT_FOR" > "$dir/.leases/$(basename "$slot")"
rmdir "$dir/.lock"
if [ -e "$slot/.git" ]; then
  cd "$slot"
  keep_left
  g checkout -q -f --detach "$sha"; g clean -fdq
else
  rmdir "$slot" 2>/dev/null || true
  g -C "$main" worktree prune
  # (two made at one moment, and git may fail one of them: made again)
  n=0; until g -C "$main" worktree add -q -f --detach "$slot" "$sha"; do n=$((n+1)); [ $n -lt 4 ] || exit 1; sleep 1; done
  cd "$slot"
fi
# its packages: installed once, again only when the lockfile changed (pnpm links them from the shared store)
lockf=""; for f in pnpm-lock.yaml yarn.lock package-lock.json; do if [ -f "$f" ]; then lockf=$f; break; fi; done
if [ -n "$lockf" ] && [ -z "$CONCIERGE_WT_NOINSTALL" ]; then
  want=$(git hash-object "$lockf")
  if [ "$(cat node_modules/.concierge-lock 2>/dev/null)" != "$want" ]; then
    case $lockf in pnpm-lock.yaml) inst="pnpm install --frozen-lockfile --prefer-offline --ignore-scripts" ;; yarn.lock) inst="yarn install --frozen-lockfile --ignore-scripts" ;; *) inst="npm ci --ignore-scripts" ;; esac
    echo "concierge-wt: installing this lockfile's packages ($inst)" >&2
    turn 300
    if CI=1 sh -c "$inst" >&2 9>&-; then echo "$want" > node_modules/.concierge-lock; else echo "concierge-wt: the install failed; the push gate tries again" >&2; fi
  fi
fi
pwd
`

/** The pool breathes: it grows when every worktree is busy (POOL_SCRIPT), and here, every sweep, the free ones past
 *  POOL_KEEP that sat idle ten minutes go. Never throws. */
export const POOL_KEEP = Number(process.env.DECK_WORKTREES_KEEP) || 5
/** POOL_KEEP for the whole machine, not per repository: the one used last gets its worktrees first, the rest share
 *  what's left (a repository idle since yesterday kept its 2 beside globex's 4: 6 on a machine meant to keep 5). Pure. */
export function allot(repos: { clone: string; n: number; last: number }[], keep = POOL_KEEP): Map<string, number> {
  const out = new Map<string, number>()
  let left = keep
  for (const r of [...repos].sort((a, b) => b.last - a.last)) {
    const k = Math.min(r.n, left)
    out.set(r.clone, k)
    left -= k
  }
  return out
}
export async function shrinkPool(repos: string[], idleMin = 10) {
  const pool = join(WT_DIR, 'pool')
  // each repository's pool: how many it has, and when one was last taken or given back (its newest lease)
  const seen = await Promise.all(
    repos.map(async (clone) => {
      const dir = join(pool, clone.split('/').filter(Boolean).pop() ?? ''),
        slots = (await readdir(dir).catch(() => [] as string[])).filter((x) => /^\d+$/.test(x))
      const last = Math.max(
        0,
        ...(await Promise.all(
          slots.map((n) =>
            stat(join(dir, '.leases', n)).then(
              (x) => x.mtimeMs,
              () => 0,
            ),
          ),
        )),
      )
      return { clone, n: slots.length, last }
    }),
  )
  const keep = allot(seen)
  for (const { clone, n } of seen)
    if (n > (keep.get(clone) ?? 0))
      await promisify(execFile)(WT_TOOL, ['shrink', String(keep.get(clone) ?? 0), String(idleMin)], {
        cwd: clone,
        timeout: 600_000,
      }).catch(() => {})
}
/** Every agent run is told: worktrees come from the pool. Ones made by hand (git worktree add) piled up by the dozen. */
export const WT_NOTE =
  '\n\nA worktree, when you need one (another branch, a clean checkout, a before and after): `wt=$(concierge-wt origin/<branch or ref>)` gives you one from the pool, packages installed, and `concierge-wt done "$wt"` gives it back when you finish. Two commands keep it in step, from inside it or with its path: `concierge-wt sync` puts it on its branch as GitHub has it now, with your commits and open changes carried along; `concierge-wt submit` does that and hands your commits to Publish (`--done` gives the worktree back too). Each says what to do if your change conflicts with what came in: settle it in the files and run the same command again, never a rebase or a merge of your own. Anything heavy in it (an install, a typecheck, a suite, a build) goes through `concierge-wt run <command>`: it waits for its turn, so the agents here never run the machine out of memory. Never `git worktree add`, and never a copy of the repository: worktrees made by hand pile up on the machine. The clone you start in is only for reading: Concierge moves it to the newest default branch at any moment, also while you work. Make every change in a worktree; one left in the clone is taken out of it and kept under `refs/concierge/kept/`.'

/** Write the tool (at start, on every machine, with the gate's own: gate.ts writeGate). */
export async function writePool() {
  await writeFile(WT_TOOL, POOL_SCRIPT(join(WT_DIR, 'pool')))
  await chmod(WT_TOOL, 0o755)
  // a lease under this process's pid was taken by an earlier server that had the same pid (a container restart): it's
  // free. ponytail: only for leases written before srv-<boot> leases; drop once no machine has one
  for (const repo of await readdir(join(WT_DIR, 'pool')).catch(() => [] as string[])) {
    const leases = join(WT_DIR, 'pool', repo, '.leases')
    for (const l of await readdir(leases).catch(() => [] as string[])) {
      const file = join(leases, l)
      if ((await readFile(file, 'utf8').catch(() => '')).split(' ')[0] === `pid-${process.pid}`)
        await writeFile(file, 'free\n')
    }
  }
}
