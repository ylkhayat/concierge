# Spike: can ACP replace Concierge's per-CLI adapters?

Date 2026-12-16. Branch `spike/acp` (from `plan-flow` 13717d1). No model call, no login, no prompt was sent; nothing was
installed globally or outside this folder. Legend: **works** / **partly** / **unknown** / **no**.

Sources (all read on 2026-12-16): spec `agentclientprotocol/agent-client-protocol` (`schema/v1/schema.json`,
`schema/v1/schema.unstable.json`, `schema/v1/meta.json`, `docs/protocol/v1/*`), SDK `agentclientprotocol/typescript-sdk`,
adapters `agentclientprotocol/claude-agent-acp` 0.118.1, `agentclientprotocol/codex-acp` 2.16.1, Gemini CLI source
`google-gemini/gemini-cli/packages/cli/src/acp/`, Copilot docs `docs.github.com/en/copilot/reference/acp-server`, and one real
`initialize` handshake with the Copilot CLI installed here (`handshake.mjs`, output below).

## What Concierge does today (read from the code)

- Each provider is a `spawn` of the CLI in headless mode (`spawnAgent`, server/providers.ts ~1270-1310) and a **translator**
  that turns its own event stream into Claude Code `stream-json` lines (`translator`, `copilotTranslator`, `geminiTranslator`);
  the UI and `run/oneRun.ts` only ever see Claude-shaped lines (system/init, assistant text and tool_use, tool_result, one
  `result` with `usage` and `total_cost_usd`).
- Permissions: no one is there to approve, so every run is told up front. Claude: `--allowedTools`, `--tools`,
  `--disallowedTools` built in `reach()` (server/launch.ts) and `withoutPublishing()` (names of connector writes and
  `git push`-style Bash patterns), plus `--strict-mcp-config`. Codex: `approval_policy="never"` + `sandbox_mode`
  (`read-only` / `workspace-write` / `danger-full-access` in Docker) + `writable_roots`. Copilot: `--allow-all`, or
  `--allow-tool=read --allow-all-paths` read-only; `--no-ask-user`. Gemini: `--approval-mode yolo|plan`.
  So the only fine-grained allow/deny list is Claude's; the others are coarse (all or read-only).
- Resume: Claude `--resume`, Codex `exec resume <id>`, Copilot `--resume`/`--session-id`, Gemini `--resume`/`--session-id`. The
  id is captured from the init event and stored per run.
- Cost: Claude reports `total_cost_usd` itself; Codex and Gemini report tokens and Concierge prices them (`costOf`, table in
  providers.ts; ChatGPT/Google plans cost 0); Copilot reports premium requests (`session.usage_checkpoint`).

## Q1. Unattended permissions

Protocol: the agent sends the client the request `session/request_permission` with `{sessionId, toolCall: ToolCallUpdate,
options: PermissionOption[]}`; each option has `kind` of `allow_once | allow_always | reject_once | reject_always`. The client
answers with `outcome: {outcome: "selected", optionId}` or `{outcome: "cancelled"}` (mandatory when it cancels the turn).
(`schema/v1/schema.json` `RequestPermissionRequest`, `PermissionOptionKind`, `RequestPermissionOutcome`;
docs/protocol/v1/tool-calls.mdx "Requesting Permission".) The reply is a plain function in the client, so a headless client can
apply any policy it likes (match `toolCall.kind`, `title`, `rawInput`, `locations[].path`) and answer immediately. This is
strictly more flexible than Codex/Copilot/Gemini flags, and equal to Claude's lists only if Concierge re-implements the
pattern matching (`Bash(git push:*)`) itself. Better: keep static lists agent-side where the adapter forwards them.
Also available: session modes / `session/set_config_option` and `session/set_mode` (stable but marked "will be removed in a
future version" in favour of config options).

| CLI | Headless permission answer | Policy where | Evidence |
|---|---|---|---|
| Claude (`claude-agent-acp`) | **works**: adapter's SDK `canUseTool` becomes `session/request_permission`. Static lists also pass through: `_meta.claudeCode.options` is spread into the SDK options and `disallowedTools` is merged (src/v1/acp-agent.ts lines ~11060, 11195-11270; also `tools`, `env`, `settings`, `mcpServers`). Modes incl. `bypassPermissions` exist (src/permissions/modes.ts) but are clamped to `default` when the process is root unless `IS_SANDBOX` is set. The adapter loads `settingSources: ["user","project","local"]`, so the user's own Claude settings also apply (unlike today's flags-only control). | client callback + `_meta` lists | https://github.com/agentclientprotocol/claude-agent-acp/blob/main/src/v1/acp-agent.ts |
| Codex (`codex-acp`) | **works**: approval, sandbox and permission profiles are session options (`session/options`, `session/set_config_option`; docs/session-options.md, docs/permission-profiles.md); requests arrive via `requestPermission` (src/permissions/CodexApprovalHandler.ts). Whether `approval_policy="never"` via `CODEX_CONFIG` env is honoured end to end was not run. | client callback + session options | https://github.com/agentclientprotocol/codex-acp/tree/main/docs |
| Copilot (`copilot --acp --stdio`) | **partly**: `session/request_permission` is the ACP route, but docs say `session/new` carries no tool-filter settings; the launcher fixes them per server with `--available-tools`, `--excluded-tools` and (CLI flags) `--allow-all`/`--allow-tool`/`--deny-tool`, which apply to every session. Not tested live (needs login). | server flags + client callback | https://docs.github.com/en/copilot/reference/acp-server |
| Gemini (`gemini --acp`) | **partly**: calls `connection.requestPermission` with `allow_once`/`reject_once` options (acpSession.ts ~1172); `session/set_mode` changes ApprovalMode (`yolo`, `plan`...). Fine-grained lists come from Gemini's own settings. | client callback + mode | https://github.com/google-gemini/gemini-cli/blob/main/packages/cli/src/acp/acpSession.ts |

Gap: Concierge's "may not publish" list (`offDeny`) is by tool name; over ACP it must be either passed via
`_meta.claudeCode.options.disallowedTools` (Claude only) or re-implemented in the client callback by matching `toolCall`
(`kind: "execute"`, `rawInput.command`). Reject with `reject_once` so the agent continues and can explain.

## Q2. Session resume

Stable v1 (`schema/v1/meta.json` agentMethods): `session/new`, `session/load`, `session/resume`, `session/list`,
`session/delete`, `session/close`, `session/set_mode`, `session/set_config_option`, `session/options`, `session/set_title`,
`session/prompt`, `session/cancel`. Capabilities: `loadSession` (top-level bool, replays history through `session/update`),
`sessionCapabilities.resume` (reconnect with **no replay**, docs/protocol/v1/session-setup.mdx), `.list`, `.close`, `.delete`.
`session/fork` is **unstable** only (`schema.unstable.json`: `sessionCapabilities.fork`, `ForkSessionRequest`; docs/protocol/v1/draft/session-fork.mdx).
The session id is agent-owned (returned by `session/new`) and persists in the agent's own storage, so "continue a stopped run
on next start" = store the id, spawn a fresh agent process, `initialize`, then `session/resume` (or `session/load`), then
`session/prompt`. Yes, doable through ACP.

| CLI | loadSession | resume | list | fork | Evidence |
|---|---|---|---|---|---|
| Claude adapter | **works** `loadSession: true` | **works** `resume: {}` | works | works but unstable (`fork: {}`, `unstable_forkSession`) | acp-agent.ts ~1955-2006 |
| Codex adapter | **works** `loadSession: true` | **works** `resume: {}` | works | works but unstable (`fork: {}`) | CodexAcpServer.ts 990-1017 |
| Copilot | **works** `loadSession: true` (real handshake, below) | **no** (not advertised) | works `list: {}` | **no** | handshake.mjs output |
| Gemini | **works** `loadSession: true` | **no** (advertises only `close: {}`; dispatcher has `unstable_closeSession`) | **no** | **no** | acpRpcDispatcher.ts 91-97 |

Consequence: a client must support **both** `session/resume` (Claude, Codex) and `session/load` (all four, replays history as
`user_message_chunk`/`agent_message_chunk` updates the client must drop or ignore). Whether a stopped run's session survives a
process restart on each CLI (disk persistence, same HOME/account folder) is unknown without a model call.

## Q3. Usage and cost

Stable v1 has one signal: `session/update` with `sessionUpdate: "usage_update"` = `{used, size, cost?: {amount, currency}}`
(`UsageUpdate`, `Cost` in `schema/v1/schema.json`). `used` is context-window fill, **not** cumulative tokens; `cost` is optional
and cumulative. Per-turn token counts are **unstable only**: `token_usage` update with `TokenUsage` / `CumulativeUsage`
(`totalTokens, inputTokens, outputTokens, thoughtTokens, cachedReadTokens, cachedWriteTokens`) and the client capability
`session.tokenUsage` (`schema.unstable.json`; RFD docs/rfds/token-usage.mdx). Older SDKs had `PromptResponse.usage` (Gemini's
adapter still sends it) and several adapters add `_meta.quota`. `stopReason` values: `end_turn, max_tokens, max_turn_requests,
refusal, cancelled`.

| CLI | Reports | Gives dollars | Evidence |
|---|---|---|---|
| Claude adapter | **works**: `usage_update` with `used`, `size` and `cost: {amount: total_cost_usd, currency: "USD"}` (cumulative, same figure Concierge reads today), plus `_meta.quota.token_count` with input/cached read/cached write/output by model | yes | acp-agent.ts ~6596-6620, session-usage.ts |
| Codex adapter | **partly**: `usage_update` with `used`/`size` only, no `cost`; token breakdown only via `_meta.quota` / unstable updates; Concierge would keep pricing tokens itself and must read the totals from `_meta` | no | CodexEventHandler.ts 1397-1415, docs/account-quota.md |
| Copilot | **unknown**: nothing in the docs page or handshake about usage; today Concierge reads premium requests from `session.usage_checkpoint`, which has no ACP equivalent in the standard | unknown | docs.github.com ACP page |
| Gemini | **partly**: `usage_update` `{used: input+output, size: tokenLimit}` and `PromptResponse.usage` (input/output/cachedRead/thought tokens) plus `_meta.quota`; no cost (plan is free anyway) | no (tokens only) | acpSession.ts 396-435, 534-550 |

So "Concierge tracks cost per run itself" stays true for three of four: Claude gives dollars, the others give tokens at best
and the pricing table (`costOf`) stays. Every adapter reports differently; a normaliser per CLI is still needed.

## Event mapping (for the UI)

Stable `SessionUpdate` kinds: `user_message_chunk`, `agent_message_chunk`, `agent_thought_chunk`, `tool_call`,
`tool_call_update`, `plan`, `available_commands_update`, `current_mode_update`, `config_option_update`, `session_info_update`,
`usage_update` (plus newer in this schema: `plan_update`, `plan_removed`, `notice`, `compaction_update`, `subagent_update`,
`session_message`). A `ToolCall` has `toolCallId, title, name, kind (read|edit|delete|move|search|execute|think|fetch|switch_mode|other), status
(pending|in_progress|completed|failed), content[], locations[], rawInput, rawOutput`; `content` items are `content`, `diff {path, oldText,
newText}` or `terminal`. Plan = `{entries: [{content, priority, status}]}`.

| Concierge UI needs (Claude-shaped stream line) | ACP source | Fit |
|---|---|---|
| assistant text | `agent_message_chunk` (ContentBlock text) | works, but chunked: aggregate to a message |
| tool_use name + input (`Bash`, `Read`, `Edit`...) | `tool_call` `kind` + `rawInput` + `title` | partly: ACP kinds are generic; the UI's Bash/Read/Edit names (see `GEMINI_TOOL`, `COPILOT_TOOL` today) must be derived from `kind`/`name`/`rawInput`; per-adapter quirks |
| tool_result | `tool_call_update` status `completed/failed` + `content` / `rawOutput` | works |
| diffs | `content: [{type:"diff", path, oldText, newText}]` (nicer than today's Codex/Gemini feeds) | works; Claude/Codex adapters also offer a compact "AIR diff patch" extension (non-standard) |
| todo list / plan | `plan` | works |
| thinking | `agent_thought_chunk` | works |
| init (session id, model) | response of `session/new` (+ `modes`, `models`/config options) | works |
| final `result` (cost, usage, is_error, stop) | `session/prompt` response `stopReason` + latest `usage_update` | partly, see Q3 |
| error classes (limits, auth, retry) | JSON-RPC errors, `_meta`, adapter-specific `notice` / failure extension | partly; per adapter |

## Stability

- Protocol `version: 1` stable; schema published as `schema/v1` (release tag `schema-v1.39.0` at time of reading), and a
  **v2 beta** (`schema-v2.0.0-beta.8`; claude-agent-acp negotiates v2 for clients that ask for it) is under way. v1 is frozen enough: the adapters we would use all answer v1.
- SDK `@agentclientprotocol/sdk` 2.15.0, Apache-2.0. Entrypoints: `.` (stable v1), `./unstable` (stable plus unstable), `./experimental/v2`. Fast-moving: version numbers
  in weeks (adapters at 0.118.x and 2.16.x). Unstable now: `session/fork`, `token_usage`, per-model usage, cursors/rewind, `archive`, `status`, prompt suggestions.
  Stable but flagged for removal: `session/set_mode` (replaced by config options). Copilot calls its ACP support "public preview and subject to change".
- Real handshake with Copilot 1.0.65 returned `protocolVersion 1`, so it speaks v1.

## Claude adapter and the Agent SDK licence

`@agentclientprotocol/claude-agent-acp` is Apache-2.0 but depends on `@anthropic-ai/claude-agent-sdk` (pinned 0.3.347), whose
LICENSE reads: "(c) Anthropic PBC. All rights reserved. Use is subject to Anthropic's Commercial Terms of Service"
(https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/LICENSE.md). It is not OSS; using it ties Concierge to
those terms and, for a product that is to be published as a free open-source alternative, to Anthropic's rules on what auth
a third-party app may use (API key vs. a user's Claude subscription login). That needs a read of the current terms by the
owner before shipping; this spike did not decide it. Today Concierge spawns the `claude` CLI directly (no SDK). The adapter's
README also says it can run the standalone `claude` binary via `CLAUDE_CODE_EXECUTABLE` (>= 2.1.327; local is 2.1.347), but the
SDK sits in between regardless. `codex-acp` (Apache-2.0) bundles `@openai/codex` (Apache-2.0). Gemini CLI and Copilot
speak ACP in-process: no extra dependency, Gemini is Apache-2.0, Copilot CLI is GitHub's proprietary CLI.

## Handshake result (real, this machine, empty HOME so no login could be read)

Only Copilot is installed (`command -v` found `claude` and `copilot`; `codex`, `gemini`, `opencode` and the adapters are not).
Claude has no native ACP, and its adapter was not installed (that would pull the SDK and a bundled CLI), so it was skipped.

```
copilot 1.0.65: protocolVersion 1, loadSession true, promptCapabilities {image, embeddedContext}, mcpCapabilities {http, sse},
sessionCapabilities {list}, authMethods ["copilot-login"]
```

Run `node handshake.mjs`; it prints the same for any of copilot, gemini, opencode, and `claude-agent-acp`/`codex-acp` if
you later `pnpm add` them in this folder.

## Recommendation

**Adopt for some, behind a switch, not for all.** Start with Gemini and Copilot, whose adapters exist only because their
CLIs have no stable machine output of their own and whose hand-written translators are the most fragile; keep Claude on
`stream-json` (it is the only one with lists, `total_cost_usd` and the stable `--resume` Concierge relies on, and ACP for it
adds the non-OSS SDK) and keep Codex on `exec --json` until `codex-acp`'s cost and resume are proven (Codex reports no dollars over ACP).
Caveat that argues for caution: Copilot and Gemini lack `session/resume`, Copilot's ACP is a public preview, and
neither shows cost, so ACP shrinks the parsing code but not the per-CLI differences.

Smallest first step (about a day): add `server/acp/` later; for the spike, write a client in this folder with the SDK
(`ClientSideConnection`), pointed at `copilot --acp --stdio`, that does `initialize` -> `session/new` -> `session/prompt` with an
auto `requestPermission` callback, and feed its `session/update`s through a small `acpToClaudeLines()` into the existing
`translated()` pipeline, using a throwaway account. That test needs one paid model call and a login, so it was **not run here**.

## Sketch: adapter interface so ACP sits beside the existing adapters

Today `spawnAgent` branches on `kindOf(provider)` and returns a child process whose stdout is already Claude stream lines
(`translated(child, translator)`). The seam is "something that yields Claude stream lines and can be aborted". Keep that;
add a second implementation of it:

```ts
// server/agents/types.ts (sketch, not built)
export interface AgentTransport {
  /** start or continue a run; yields Claude-shaped stream-json lines, ends with exactly one `result` line */
  run(req: RunRequest, signal: AbortSignal): AsyncIterable<StreamLine>
  /** the id to store so the next start can continue (captured from init) */
  readonly session: string | undefined
}
export type RunRequest = {
  provider: ProviderId; cwd: string; prompt: string; model?: string
  resume?: string                      // stored session id
  readOnly: boolean; addDirs: string[]
  policy: PermissionPolicy             // the same data launch.ts reach() builds today
  mcp?: McpServers; env: Record<string, string>
}
export type PermissionPolicy = { allow: string[]; deny: string[]; mode: 'all' | 'readOnly' | 'ask-none' }

// two implementations, chosen per provider in config (config.acp?: Partial<Record<ProviderId, boolean>>):
//   CliTransport  = today's spawnAgent + translator (unchanged)
//   AcpTransport  = spawn the agent with --acp, ClientSideConnection from @agentclientprotocol/sdk, then:
//     initialize({protocolVersion:1, clientCapabilities:{}})        -> keep agentCapabilities
//     resume ? (caps.sessionCapabilities?.resume ? unstable resume : caps.loadSession ? load : new) : new  (mcpServers, cwd)
//     prompt({sessionId, prompt:[{type:'text', text}]})
//     client.requestPermission = (p) => decide(policy, p.toolCall, p.options)   // pick allow_once / reject_once by kind
//     client.sessionUpdate     = (n) => acpToClaudeLines(n.update)               // chunks, tool_call(_update), plan, usage_update
//     on prompt response: emit {type:'result', session_id, total_cost_usd: costFrom(provider, lastUsage), usage, is_error: stopReason...}
//     on abort: send session/cancel, answer pending permission with outcome 'cancelled', then kill the child
export function transportFor(p: ProviderId): AgentTransport
```

Pieces to write: `decide(policy, toolCall, options)` (map Concierge's allow/deny lists to `kind`/`rawInput` patterns);
`acpToClaudeLines` (one function, tested with recorded fixtures); a capability check that picks `resume`/`load`/`new`;
a per-provider `usageOf(updates)` (Claude `cost.amount`, others tokens -> `costOf`). Everything above `AgentTransport`
(run/oneRun.ts, the UI) stays unchanged because it keeps reading Claude-shaped lines.

## Unknown (needs a login or a model call)

- Whether each adapter actually emits `usage_update`/`_meta.quota` fields on a real turn (read from source only), and what Copilot sends for usage.
- Whether session ids survive a process restart on each CLI for `session/resume`/`session/load` (disk persistence, account folder / HOME).
- Whether a headless client's `reject_once` makes each agent continue gracefully, and whether `approval_policy="never"` is honoured by `codex-acp`.
- `initialize` for Claude, Codex, Gemini and OpenCode adapters: not installed here (installing them pulls CLIs and the SDK); capabilities for those come from source.
- Anthropic terms for using a Claude subscription login through the Agent SDK in an open-source tool (a legal read, not a test).
