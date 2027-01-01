// The plans routes, out of server/index.ts: mounted on the API there.
import { saveConfig, userConfig } from '../config.ts'
import {
  putInitiative,
  splitIntoProjects,
  quickAsk,
  prdView,
  keepDeps,
  refreshAgreement,
  refreshTracker,
  rulesCheck,
  rulesFix,
  tiedView,
} from '../plans.ts'
import { flowOf, tiesOf } from '../planFlow.ts'
import { rulesFor, type Rules } from '../planRules.ts'
import { type Context } from 'hono'
import {
  addToProject as addPlanToProject,
  applyScenario as applyPlanScenario,
  spinNow,
  applyVision,
  create as createPlan,
  setScenario as setPlanScenario,
  addToScenario,
  edit as editPlan,
  linearProjects,
  linearTeams,
  linkProject,
  syncProject,
  aboutIdea,
  dropIdea,
  foldIdea,
  newPlan,
  promote as promoteIdea,
  planOf,
  plans as allPlans,
  setPlan,
  repoOf,
  talk as talkPlan,
  chooseDirection,
  challengeNow,
  skipChallenge,
  publishPrd,
  undoRedo as undoRedoPlan,
  withHistory,
  type Op as PlanOp,
} from '../plans.ts'
import {
  complianceFor,
  githubProjects,
  orgs,
  ownerRepos,
  planOrg,
  setTracker,
  setWorkspace,
  workspaceOffers,
} from '../orgs.ts'
import type { Hono as App } from 'hono'
import {
  NewPlanBody,
  PlanAsk,
  PlanFields,
  PlanOps,
  PlanProject,
  AboutBody,
  DropBody,
  FoldBody,
  PlanRulesBody,
  PromoteBody,
  TrackerBody,
  Words,
  WorkspaceBody,
} from '../../shared/api.ts'
import { bodyOf } from './validate.ts'

export function plansRoutes(app: App) {
  const planErr = (c: Context, e: unknown) => c.json({ error: (e as Error).message }, 400)
  app.get('/plans', (c) =>
    c.json({
      plans: allPlans().map((p) => {
        const { id, title, method, nodes, busy, creating, at } = p
        const flow = flowOf(p, allPlans())
        return {
          // every tie that counts: the ones said on it, and the ones its tracker holds (planFlow.ts)
          ties: tiesOf(p, allPlans()),
          standing: flow.standing,
          now: flow.now,
          waits: flow.waits.map((w) => w.title),
          id,
          title,
          method,
          count: nodes.length,
          made: nodes.filter((n) => n.created).length,
          // an initiative and its projects (server/initiative.ts); a project's weeks
          ...(p.idea && { idea: p.idea, brief: p.brief.slice(0, 200) }),
          ...(p.org && { org: p.org }),
          // where its work is for, and what of it is only a draft here (the list groups by the one and says the other)
          ...(repoOf(p) && { repo: repoOf(p) }),
          ...(p.scenario?.ops.length && { draft: p.scenario.ops.length }),
          ...(p.kind && { kind: p.kind }),
          ...(p.within && { within: p.within }),
          ...(p.appetite && { weeks: p.appetite.weeks }),
          busy,
          creating,
          at,
        }
      }),
    }),
  )
  app.post('/plans', async (c) => {
    const a = await bodyOf(c, NewPlanBody)
    if (!a.ok) return a.res
    const b = a.body
    return c.json(
      newPlan(
        b.title ?? '',
        b.brief ?? '',
        b.method ?? undefined,
        b.appetite ?? undefined,
        b.org ?? undefined,
        b.kind ?? undefined,
        b.within ?? undefined,
        !!b.idea,
        b.repo ?? undefined,
      ),
    )
  })
  app.post('/plans/:id/about', async (c) => {
    const a = await bodyOf(c, AboutBody)
    if (!a.ok) return a.res
    try {
      return c.json(aboutIdea(c.req.param('id'), a.body.about, a.body.effect ?? undefined))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/fold', async (c) => {
    const a = await bodyOf(c, FoldBody)
    if (!a.ok) return a.res
    try {
      await foldIdea(c.req.param('id'), a.body.into)
      return c.json(withHistory(planOf(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/drop', async (c) => {
    const a = await bodyOf(c, DropBody)
    if (!a.ok) return a.res
    try {
      return c.json(dropIdea(c.req.param('id'), a.body.dropped))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // an idea made a project or an initiative: the planner starts on its brief
  app.post('/plans/:id/promote', async (c) => {
    const a = await bodyOf(c, PromoteBody)
    if (!a.ok) return a.res
    try {
      await promoteIdea(c.req.param('id'), a.body.as, a.body.within ?? undefined)
      return c.json(withHistory(planOf(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // which organization a plan is for, and the compliance profile it is checked against (its own, the shared one, or off)
  app.get('/plans/:id/checks', async (c) => {
    const p = planOf(c.req.param('id'))
    if (!p) return c.json({ error: 'No such plan' }, 404)
    const org = await planOrg(p),
      o = (await orgs().catch(() => [])).find((x) => x.owner === org)
    // where its tickets go: the organization's tracker (Linear, or GitHub issues in its first watched repository)
    return c.json({
      org,
      tracker: o?.tracker ?? 'linear',
      repo: o?.tracker === 'github' ? o.repos[0] : undefined,
      profile: (await complianceFor(org)) ?? {},
    })
  })
  app.get('/plans/teams', async (c) => {
    try {
      return c.json({ teams: await linearTeams() })
    } catch (e) {
      return planErr(c, e)
    }
  })
  // an organization's projects, from where it manages its work: Linear's, or its GitHub Projects (orgs.ts). No organization
  // given: Linear's, as before
  app.get('/plans/projects', async (c) => {
    try {
      const owner = c.req.query('org'),
        o = owner ? (await orgs()).find((x) => x.owner === owner) : undefined
      if (o?.tracker === 'github')
        return c.json({
          source: 'github',
          projects: (await githubProjects(o.owner, o.personal)).map((p) => ({ ...p, mine: false })),
        })
      return c.json({ source: 'linear', projects: await linearProjects() })
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.get('/orgs', async (c) => c.json(await orgs()))
  // workspaces (Settings → Workspaces): what to offer when adding one, adding or taking one away, and a workspace's
  // repositories on GitHub to pick from
  app.get('/workspaces/offers', async (c) => c.json(await workspaceOffers()))
  app.post('/workspaces', async (c) => {
    const a = await bodyOf(c, WorkspaceBody)
    if (!a.ok) return a.res
    const { owner, on } = a.body
    if (!owner || !/^[\w.-]{1,100}$/.test(owner)) return c.json({ error: 'Which organization' }, 400)
    setWorkspace(owner, on !== false)
    return c.json(await orgs())
  })
  app.get('/workspaces/:owner/repos', async (c) => {
    const owner = c.req.param('owner')
    if (!/^[\w.-]{1,100}$/.test(owner)) return c.json({ error: 'Which organization' }, 400)
    try {
      return c.json(await ownerRepos(owner))
    } catch (e) {
      return c.json({ error: `GitHub didn't list ${owner}'s repositories: ${(e as Error).message}` }, 502)
    }
  })
  app.post('/orgs', async (c) => {
    const a = await bodyOf(c, TrackerBody)
    if (!a.ok) return a.res
    const { owner, tracker } = a.body
    if (!owner || !/^[\w.-]+$/.test(owner) || (tracker !== 'linear' && tracker !== 'github'))
      return c.json({ error: 'An organization and linear or github' }, 400)
    setTracker(owner, tracker)
    return c.json(await orgs())
  })
  app.post('/plans/:id/project', async (c) => {
    try {
      const a = await bodyOf(c, PlanProject)
      if (!a.ok) return a.res
      const { project } = a.body
      if (!project) return c.json({ error: 'Which project?' }, 400)
      return c.json(withHistory(await linkProject(c.req.param('id'), project)))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // its tickets' states and blocks, read from the tracker now (it is read by itself every ten minutes): the plan, and
  // the plans tied to it, since its standing among them is theirs too
  app.post('/plans/:id/tracker', async (c) => {
    const p = planOf(c.req.param('id'))
    if (!p) return c.json({ error: 'No such plan' }, 404)
    try {
      await refreshTracker(p.id)
      for (const t of tiedView(p).slice(0, 8)) await refreshTracker(t.id).catch(() => {})
      return c.json(withHistory(planOf(p.id)))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/sync', async (c) => {
    try {
      return c.json(withHistory(await syncProject(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/vision', async (c) => {
    try {
      return c.json(withHistory(await applyVision(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.get('/plans/:id', (c) => {
    const p = planOf(c.req.param('id'))
    return p ? c.json(withHistory(p)) : c.json({ error: 'No such plan' }, 404)
  })
  app.post('/plans/:id', async (c) => {
    const a = await bodyOf(c, PlanFields)
    if (!a.ok) return a.res
    // only a plan's own fields: the body is no way to write the rest of it (its nodes, its messages)
    const { title, brief, method, skill, team, vision, org, repo, people, pace, appetite, ties, within } = a.body
    const fields = Object.fromEntries(
      Object.entries({
        title,
        brief,
        method,
        skill,
        team,
        vision,
        org,
        repo,
        people,
        pace,
        appetite,
        ties,
        within,
      }).filter(([, x]) => x !== undefined),
    )
    try {
      return c.json(withHistory(setPlan(c.req.param('id'), fields)))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // an initiative's epics made projects inside it (plans.ts splitIntoProjects)
  app.post('/plans/:id/split', (c) => {
    try {
      return c.json({ made: splitIntoProjects(c.req.param('id')).map((p) => ({ id: p.id, title: p.title })) })
    } catch (e) {
      return planErr(c, e)
    }
  })
  // an initiative in its tracker: a Linear initiative with its projects linked, or a GitHub Project with their issues
  app.post('/plans/:id/initiative', async (c) => {
    try {
      return c.json(await putInitiative(c.req.param('id')))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // a quick question (plans.ts quickAsk): answered here and now by the small model, the planner not started
  app.post('/plans/:id/ask', async (c) => {
    const a = await bodyOf(c, PlanAsk)
    if (!a.ok) return a.res
    try {
      return c.json(withHistory(await quickAsk(c.req.param('id'), a.body.text ?? '', a.body.about)))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // the direction you chose after the code was read (planGround.ts): the planner then drafts its tickets
  app.post('/plans/:id/direction', async (c) => {
    const { direction, mix } = await c.req
      .json<{ direction?: string; mix?: Record<string, number> }>()
      .catch(() => ({ direction: undefined, mix: undefined }))
    try {
      await chooseDirection(c.req.param('id'), String(direction ?? ''), mix)
      return c.json(withHistory(planOf(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // a challenge you ask for, and one under way ended by you (planChallenge.ts)
  app.post('/plans/:id/challenge', async (c) => {
    try {
      return c.json(withHistory(await challengeNow(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/challenge/skip', (c) => {
    try {
      return c.json(withHistory(skipChallenge(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/say', async (c) => {
    const a = await bodyOf(c, Words)
    if (!a.ok) return a.res
    if (!a.body.text?.trim()) return c.json({ error: 'Say something' }, 400)
    try {
      await talkPlan(c.req.param('id'), a.body.text)
      return c.json(withHistory(planOf(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // a plan against its workspace's rules (planRules.ts): what doesn't follow them, and the fix (into the draft)
  app.get('/plans/:id/rules', async (c) => {
    try {
      return c.json(await rulesCheck(c.req.param('id')))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  app.post('/plans/:id/rules/fix', async (c) => {
    try {
      const r = await rulesFix(c.req.param('id'))
      return c.json({ ...r, plan: withHistory(r.plan) })
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  // the plan's agreement (prd.ts), read fresh from its Linear project
  app.get('/plans/:id/prd', async (c) => {
    try {
      return c.json(await prdView(c.req.param('id')))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  // what the agreement rests on moved: write it again from what is there now, or say it still holds
  app.post('/plans/:id/deps/refresh', async (c) => {
    try {
      await refreshAgreement(c.req.param('id'))
      return c.json(withHistory(planOf(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/deps/keep', async (c) => {
    try {
      return c.json(withHistory(await keepDeps(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // publish what Concierge holds for the PRD (where the code stands, decisions): only ever from this press
  app.post('/plans/:id/prd/publish', async (c) => {
    try {
      return c.json(withHistory(await publishPrd(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // a workspace's planning rules (Settings → Workspaces)
  app.post('/plan-rules', async (c) => {
    const a = await bodyOf(c, PlanRulesBody)
    if (!a.ok) return a.res
    const { owner } = a.body,
      rules = (a.body.rules ?? {}) as Partial<Rules>
    if (!owner) return c.json({ error: 'Which workspace?' }, 400)
    saveConfig({ planRules: { ...userConfig().planRules, [owner]: { ...userConfig().planRules?.[owner], ...rules } } })
    return c.json(rulesFor(owner))
  })
  app.get('/plan-rules', (c) => c.json(rulesFor(c.req.query('owner'))))
  app.post('/plans/:id/scenario', async (c) => {
    const a = await bodyOf(c, PlanOps)
    if (!a.ok) return a.res
    try {
      return c.json(withHistory(setPlanScenario(c.req.param('id'), (a.body.ops ?? []) as PlanOp[])))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/scenario/add', async (c) => {
    const a = await bodyOf(c, PlanOps)
    if (!a.ok) return a.res
    try {
      return c.json(withHistory(addToScenario(c.req.param('id'), (a.body.ops ?? []) as PlanOp[])))
    } catch (e) {
      return planErr(c, e)
    }
  })
  // work split out into a plan of its own, by hand (the planner does it with op spinoff)
  app.post('/plans/:id/spinoff', async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { title?: string; ids?: string[]; tie?: string }
    const p = planOf(c.req.param('id'))
    if (!p) return c.json({ error: 'No such plan' }, 404)
    const no = spinNow(p, { op: 'spinoff', title: b.title ?? '', ids: b.ids ?? [], tie: b.tie as never }, 'you')
    return no ? c.json({ error: no }, 400) : c.json(p)
  })
  app.post('/plans/:id/scenario/apply', async (c) => {
    try {
      return c.json(await applyPlanScenario(c.req.param('id')))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/edit', async (c) => {
    const a = await bodyOf(c, PlanOps)
    if (!a.ok) return a.res
    try {
      return c.json(withHistory(editPlan(c.req.param('id'), (a.body.ops ?? []) as PlanOp[])))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/create', async (c) => {
    try {
      return c.json(withHistory(await createPlan(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/github-project', async (c) => {
    try {
      return c.json(withHistory(await addPlanToProject(c.req.param('id'))))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/undo', (c) => {
    try {
      return c.json(withHistory(undoRedoPlan(c.req.param('id'), true)))
    } catch (e) {
      return planErr(c, e)
    }
  })
  app.post('/plans/:id/redo', (c) => {
    try {
      return c.json(withHistory(undoRedoPlan(c.req.param('id'), false)))
    } catch (e) {
      return planErr(c, e)
    }
  })
}
