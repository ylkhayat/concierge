# Lane A: Planning

## Landed
- d998f2c  Server: every body in server/routes/plans.ts goes through `bodyOf` + valibot (shapes in shared/api.ts: NewPlanBody, PlanFields, PlanProject, PlanOps, PlanRulesBody, WorkspaceBody, TrackerBody; test in server/routes/plans.test.ts). `POST /plans/:id` now keeps only a plan's own fields (it used to `Object.assign` the whole body onto the plan). `POST /plans/:id/remove` removed (no callers in src, bin, fleet, dev, tests). Old client bodies all pass.
- c111b49  Client: PlansWorkspace.tsx split into src/plans/ (shared, acts, view, bar, chat, history, inspector, readiness, scenario, prd, list); PlansWorkspace is still exported from components/PlansWorkspace.tsx.
  - All 19 hand writes now go through useAct (Btn/ActBtn/Confirm, reason beside the control with Why). `src/plans/acts.ts` `useQueued`: moves, edits and plan-field changes that can come faster than the server answers are kept in a line and sent together (single-flight useAct alone would have dropped optimistic moves).
  - Tracker switch (ProjectList) no longer fails silently: the reason shows under the switch.
  - Create chain: if linking or the planner's first words fail, the plan made is still opened and a toast says what failed. If the project link fails the planner is not started (it would plan without the project).
  - Both polls (400 ms busy, 60 s list) removed; the plan and the list follow the live stream (server save() -> stale('/plans')). Catch: staleNow spaces a refresh to once per 2 s, so a draft's progress text and ops arrive in steps of up to 2 s instead of 400 ms (the board replays ops paced anyway).
  - useArm -> kit Confirm for Create, Apply (when it writes Linear) and the vision update. The "Linear" stage chip presses the header Create button (focuses it, which arms it).
  - kit Skeleton/SkeletonBox for the PRD panel and the project list (own layout shapes); title= -> Tip/tip; role=button groups in PlanStream -> real buttons (chevron, name column); sub-micro text -> text-micro; many -[...] -> tokens.

## Counts (my files, before -> after)
hand writes 19 -> 0; refetchInterval 2 -> 0; raw `<button` 10 -> 0 (hand-styled 5 -> 0); title= 31 -> 2 (both on truncated names); -[...] 51 -> 24 (what is left are clamp/calc/animation/oklch values with no token); role="button" 3 -> 0.

## Skipped / for others
- Errors from steppers, chips, inspector edits and keyboard undo go to a toast (useAct `elsewhere`), not a Why: no button of their own to put it beside.
- Remaining -[...] are measures and animations (animate-[detail-in...] etc.) with no token; a utility per keyframe in the kit would remove about 8.
- `removePlan` in server/plans.ts is now unused: lane D or the lead can delete it.
- Lead: lower design.test.ts caps by the above counts (hand writes -19, polls -2, title= -29, -[...] -27).
- Preview: shot.mjs needs CDP_PORT set (9333 is taken when other lanes run).
