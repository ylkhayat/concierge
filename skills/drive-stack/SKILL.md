---
name: drive-stack
description: Work a whole stack of pull requests as one group in one pass. Gather every PR's open feedback, filter and group it so no change contradicts another, then fix each PR once, side by side, with no branch moved until the one land. Use when driving, resolving or fixing a stack of PRs together.
---

# Drive a stack

A stack is one piece of work split across pull requests. Work it as a **group**: one reading of everything open, one
plan, one round of fixes, one land. Think about the stack, not about one PR at a time.

Branches move **once**, at the land, bottom first. A rebase on the way costs every PR above it a rebuild and a re-check,
and buys nothing the land doesn't do anyway.

## 1. Gather: the PRs first

The PRs are the primary source. For each PR, bottom first, read:

- its open review threads and the comments that wait on its author (`gh`);
- its checks: what is red, and why;
- what its own agent last found and left open (in your prompt).

On top of that: the agreement check across the PRs, the direction the stack follows, what was decided on the Work, and
the person's words. When they disagree, the person's words win, then the PRs' own threads.

**Done when** every open thread and red check of every PR is on one list, each item tagged with the PR it came from.

## 2. Filter: passes over that one list

Each pass makes the list shorter or sharper. Run them in order:

1. **Settled.** Drop what the branch already does, what a later commit answered, and what was resolved. Check the
   branch, not the thread.
2. **Same concern.** Merge items that ask for the same change wherever they were raised: a rename asked on #2 and on #4
   is one item.
3. **Owner.** Give each item to the lowest PR that introduces the code it touches. The PRs above get a reply that points
   to it, not a second copy of the change. An API changes once, where it is defined; its callers adapt in their own PR.
4. **Contradictions.** Read the planned changes together. When two pull opposite ways, or a change below breaks what a
   PR above builds on, settle it now: by the direction, by the person's words, or else by asking the person once (one
   question, its options, your pick). Never ship both sides.
5. **Scope.** What is out of scope gets a reply that says so, not a change.

**Done when** every item has exactly one owner PR and one action (a change, a reply only, or a question), and no two
planned changes conflict.

## 3. Fix: once, side by side

- One helper per PR that owns changes, all at once. A PR with nothing to change gets none.
- Each helper gets its PR's whole group in one brief, plus what the PRs below it change that it depends on.
- Side by side by default. When a change truly needs one below it, give both to the same helper or start it once the
  one below is committed. Never rebase a branch to pick a change up: the land restacks once.
- Check narrowly: typecheck only what a change touches (in an Nx repository, `nx affected -t typecheck` from the PR's
  GitHub head), never the whole repository. A fresh, read-only checker per PR confirms every item of its group is
  answered by its commits.
- A failed check goes back to that PR's fixer, and is checked again.

**Done when** every owner PR's group is committed and checked, and every reply is drafted.

## 4. Report

Each PR's state, the replies drafted, the one question if there is one, and what is left for the land.
