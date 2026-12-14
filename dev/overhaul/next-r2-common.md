# Next design, round 2: fix what the independent reviewers found
The spec still holds: /Users/youssef/.claude/jobs/dbf10c43/tmp/next/spec.md (rules for new code, zero layout shift, ratchets, how to preview, how to commit and publish). Independent reviewers scored the new design 26 to 35 of 40; the target is 36+. Fix every finding in your file, P1 first; reproduce each in the preview, fix, LOOK at a new screenshot. With the flag off nothing may change.
- Your worktree is in your prompt; `node_modules` there is a symlink to the shared install: never delete, move or reinstall it. If packages fail to resolve, wait a minute and retry.
- Roles in this app are `developer`, `product`, `design`.
- shot.mjs cannot go under 500px wide and loses about 87px of height (ask for height + 87). Widths under 768 show the separate phone app.
- Tests: `pnpm typecheck`, then `pnpm test` (about 4 minutes; server/actions.test.ts can flake when others run tests: rerun it alone). Publish: `git fetch -q origin && git rebase origin/main && git push -q origin HEAD:main`.
- Report under 400 words: each finding as fixed (seen in which screenshot) / not fixed (why) / not seen; then anything for the lead.
