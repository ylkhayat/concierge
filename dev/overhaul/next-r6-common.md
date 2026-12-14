# Round 6: small fix job (shared rules)

You fix a short list in the new design (`src/next/`, behind `localStorage design=next`) of the app in your worktree. Be quick: this is a narrow job, not a redesign.

- Work only in your worktree. `node_modules` there is a symlink: never delete or reinstall it.
- With the flag off nothing may change. Shared files (outside `src/next/`) only through an option whose default is the old behaviour.
- Kit only: `Button`/`Menu`/`Dialog`/`Tip`, scale classes; no `-[…]` bracket values, no `title=`, no raw `<button>` (ratchets in `src/design/design.test.ts`).
- Zero layout shift: reserve the final size.
- Preview on YOUR ports only (given below); stop only what you started, by port. Start: `MOCK_PORT=<m> MOCK_LIST=16 MOCK_MS=250 MOCK_PLANS=1 MOCK_STANDUP=1 MOCK_SKILLS=1 MOCK_RUNNING=1 MOCK_CODEBASE=1 nohup node dev/preview/mock.mjs &` and `MOCK_PORT=<m> PREVIEW_PORT=<p> nohup npx vite --config dev/preview/vite.config.mjs &`.
- Look with ONE command, not one capture at a time: `SWEEP_WIDTHS=1440,820 PREVIEW_PORT=<p> CDP_PORT=<c> node dev/preview/sweep.mjs <out dir> <screen names>` (read the file's header for names) and open the `sheet-*.png` files. Use `dev/preview/shot.mjs` only for an interaction (keys, clicks; read its header).
- Tests: `pnpm typecheck` and `node --test` on the test files beside what you changed plus `src/design/design.test.ts` (see package.json for the exact test command form). Do NOT run the full `pnpm test`; the lead runs it once.
- Publish: commit only your files, then `git fetch -q origin && git rebase origin/main && git push -q origin HEAD:main`. Commit messages end with:
  Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_011yRNdAU6XsbmfVkUkZa3DH
- Report under 200 words: per item "fixed (seen in <sheet> / measured: <line>)" or "not fixed: why". Say "fixed" only for what you saw or measured.
