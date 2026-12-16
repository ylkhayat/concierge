# OTLP receiver spike

Code: `server/otel.ts`, tests `server/otel.test.ts`. Since wired in (server/telemetry.ts, always on). Docs were read on 2026-12-16; nothing was run against a real CLI (no logins, no model calls). Installed here: Claude Code 2.1.347, Copilot CLI 1.0.65 (`copilot --help` lists a "Monitoring with OpenTelemetry" topic); `codex` and `gemini` are not installed.

## Per CLI

### Claude Code ([monitoring docs](https://code.claude.com/docs/en/monitoring-usage))

| | |
|---|---|
| Enable | `CLAUDE_CODE_ENABLE_TELEMETRY=1`, `OTEL_METRICS_EXPORTER=otlp`, `OTEL_LOGS_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_ENDPOINT`, intervals `OTEL_METRIC_EXPORT_INTERVAL` (default 60000), `OTEL_LOGS_EXPORT_INTERVAL` (5000) |
| Protocols | `OTEL_EXPORTER_OTLP_PROTOCOL` = `grpc`, `http/json` or `http/protobuf`. Default `http/protobuf`. So **http/json is supported**; per signal: `OTEL_EXPORTER_OTLP_METRICS_PROTOCOL`, `..._LOGS_PROTOCOL` |
| Emits | Metrics `claude_code.cost.usage` (USD, attrs model, query_source...), `claude_code.token.usage` (`type` input/output/cacheRead/cacheCreation). Events `claude_code.api_request` (`cost_usd`, `cost_usd_micros`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_creation_tokens`), `claude_code.tool_result` (tool_name, success, duration_ms, sizes) |
| Content, default off | `OTEL_LOG_USER_PROMPTS`, `OTEL_LOG_TOOL_DETAILS` (Bash commands, tool input, error text), `OTEL_LOG_TOOL_CONTENT`, `OTEL_LOG_ASSISTANT_RESPONSES`, `OTEL_LOG_RAW_API_BODIES`, `OTEL_LOG_MANAGED_SETTINGS`. All disabled unless set; we set `0` anyway. Tool names and MCP server names are still in events |
| Tag a run | `OTEL_RESOURCE_ATTRIBUTES=concierge.run_id=<id>` (goes on the resource and on every datapoint and event; `OTEL_METRICS_INCLUDE_RESOURCE_ATTRIBUTES=false` removes it from metric labels) |

### Codex ([config-advanced](https://learn.chatgpt.com/docs/config-file/config-advanced), moved from developers.openai.com/codex)

| | |
|---|---|
| Enable | `config.toml` `[otel]`: `exporter = { otlp-http = { endpoint = "...", protocol = "binary", headers = {...} } }` or `otlp-grpc`; `metrics_exporter`. Not env vars; ignored in project-local `.codex/config.toml` (so `-c` flags or the user config) |
| Protocols | `otlp-http` shows only `protocol = "binary"` (protobuf), or gRPC. **JSON is not documented** |
| Emits | Events `codex.api_request`, `codex.sse_event` (token counts on `response.completed`), `codex.tool_decision`, `codex.tool_result`; metrics incl. `turn.token_usage` (total/input/cached_input/output/reasoning_output). **No cost** (Concierge would price tokens itself) |
| Content | `log_user_prompt` default `false` (redacted); `log_agent_responses`, `log_guardian_assessments` default off |
| Tag a run | `environment` tag only; no documented custom attribute, so the endpoint path (`/r/<id>`) is the only tag, if the exporter keeps the path |

### Gemini CLI ([telemetry docs](https://geminicli.com/docs/cli/telemetry/))

| | |
|---|---|
| Enable | settings `telemetry.enabled`, `target` (`local`/`gcp`), `otlpEndpoint`, `otlpProtocol` (`grpc`/`http`), `outfile`; env `GEMINI_TELEMETRY_ENABLED`, `_TARGET`, `_OTLP_ENDPOINT` (default `http://localhost:4317`), `_OTLP_PROTOCOL` (default grpc), `_OUTFILE` |
| Protocols | `grpc` or `http` (the encoding of `http` is not stated; JS OTLP http exporters default to JSON, unverified) |
| Emits | Metrics `gemini_cli.token.usage` (type input/output/thought/cache/tool), `gen_ai.client.token.usage`, `gemini_cli.tool.call.count`; events `gemini_cli.api_request`, `gemini_cli.tool_call`, `gemini_cli.user_prompt`. **No cost metric** |
| Content | `logPrompts` / `GEMINI_TELEMETRY_LOG_PROMPTS` default **`true`**: must be set `false`. Also `user.email` is a common attribute when signed in |
| Tag a run | Resource attributes not documented. `GEMINI_CLI_SURFACE` lands in the User-Agent only. Path tag only |

### Copilot CLI ([GitHub OpenTelemetry reference](https://docs.github.com/en/copilot/reference/enterprise-administrators/opentelemetry-reference), official; the shared runtime lists the CLI)

| | |
|---|---|
| Enable | `COPILOT_OTEL_ENABLED=true` (or just set `OTEL_EXPORTER_OTLP_ENDPOINT`), `COPILOT_OTEL_EXPORTER_TYPE` = `otlp-http`/`file`, `COPILOT_OTEL_FILE_EXPORTER_PATH` (JSON lines) |
| Protocols | `OTEL_EXPORTER_OTLP_PROTOCOL` = `http/json` (default) or `http/protobuf` |
| Emits | Spans `invoke_agent`, `chat {model}`, `execute_tool` with `gen_ai.usage.input_tokens`/`output_tokens`/`cache_read.input_tokens`/`cache_write.input_tokens`; `github.copilot.nano_aiu` (AI units, 1 AIU = 1e9 nano; read from `invoke_agent` only) and `github.copilot.cost` (a request multiplier, not money). Metrics `gen_ai.client.*`, `github.copilot.tool.call.count`. Tokens are on spans, so `/v1/traces` is needed; no USD |
| Content | `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` default `NO_CONTENT` (other: `SPAN_ONLY`, `SPAN_AND_EVENT`, `EVENT_ONLY`); legacy `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT` default `false`. Enterprise-managed settings can override env |
| Tag a run | `OTEL_RESOURCE_ATTRIBUTES` |

## Protobuf: needed?

Not for three of four. Claude, Copilot and (probably) Gemini can send JSON. Codex documents only `binary` protobuf or gRPC, so it needs a protobuf decoder (`protobufjs` plus the OTLP .proto files, or `@opentelemetry/otlp-transformer`'s generated code); nothing was added. The receiver answers 415 to `application/x-protobuf`. Codex also reports no cost, so the gain is token counts only; Concierge already reads Codex's own output for those.

## Design notes

- Run id: in the endpoint path (`/r/<id>/v1/metrics`, works for every CLI whose exporter appends `/v1/<signal>` to the base URL) and as resource attribute `concierge.run_id`. Path wins. Ids must match `[\w.-]{1,64}`.
- Only numbers, the model name and the run id are stored; a field is stored only if listed in the reader, so unknown content fields are dropped by construction. Tested.
- Claude's cost arrives twice (metric and each `api_request`). Totals use the metric rows if any, else the events. Cumulative counters (temporality 2) are turned into deltas.
- Binding: peer address must be loopback or private (10/8, 172.16/12, 192.168/16, fc00::/7, fe80::); any `X-Forwarded-For`/`Forwarded` is refused (403). Body max 1,000,000 bytes, also after gzip. It still needs its own listener or an unreachable-from-outside port; do not mount it on the public app port behind Tailscale/the access proxy (access.ts), where the peer would look local.
- Delay: metrics export every 5 s here, so `overBudget` is a soft cap; `--max-budget-usd` stays the hard one.

## Where it plugs in (not changed)

- Mount: `otelApp({ store })` on a listener of its own like `hooks.ts` (127.0.0.1 only), started next to it. Create one `createStore(write)`; `write` can add to `addSpend` (server/store.ts:699) or a ledger.
- Env: `spawnAgent(p, args, { env })` (server/providers.ts:1203) already takes `opts.env`; pass `envForRun(runId, port)[kindOf(p)]`. Env must survive `envOf`/`gateEnv`.
- Budget: today `providers.available()` stops an account at its daily `config.providers.budgets[p]` from `spentBy` (providers.ts:195), and Claude gets `--max-budget-usd` per call (actions.ts, ask.ts, turns.ts). Soft cap: in `write`, `if (overBudget(store, runId, cap)) abortController.abort()` using the `signal` spawnAgent already takes.

## Unknown (needed a login or a model call)

- Whether Claude Code 2.1.347 really posts to `<endpoint>/v1/metrics` and `/v1/logs` with these payload shapes, and which temporality it uses (the shapes in tests are copied from the docs, not captured).
- Whether `OTEL_LOG_*=0` is parsed as off for every flag (docs say `1` enables).
- Gemini: HTTP encoding, whether it honours a path prefix, `OTEL_RESOURCE_ATTRIBUTES`, and whether `target=local` with an endpoint exports without `useCollector`.
- Codex: JSON support, whether the endpoint path survives; the `-c otel...` override syntax.
- Copilot: which signals the CLI really sends and whether tokens appear on metrics without spans.
- Subagents and MCP servers started by a CLI inherit the env, so they may export under the same run id (probably wanted, but unchecked).
