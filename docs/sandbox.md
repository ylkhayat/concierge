# Agent sandbox (stage 1)

Off by default. When on, each agent run (Claude, Codex, Copilot, Gemini, Llama) starts inside a sandbox made with
Anthropic's [sandbox-runtime](https://github.com/anthropic-experimental/sandbox-runtime) (bubblewrap). Two things change
for that run:

- **It can reach only the hosts on a list.** The list holds the agent's own service (Anthropic, OpenAI, GitHub Copilot,
  Google), github.com, api.github.com and the package registries a coding agent needs (npm, PyPI, crates.io, Go, RubyGems).
  The table is `HOSTS` in `server/sandbox.ts`. Add more with `sandboxHosts` in the config. Anything else is refused.
- **It can write only in its own places:** the run's worktree (its folder and each `--add-dir`), the git folder the
  worktree commits into, the agent's own home folder (its login and sessions), npm and cache folders, and `/tmp`.
  Concierge's `secrets.json` and the Docker socket cannot be read, and the socket is never allowed.

It does not hide secrets from the agent. Masking them (so a prompt-injected agent cannot send a key out) is stage 2.

## What it costs

- **Docker's default seccomp profile blocks what bubblewrap needs.** To use the sandbox in the container you start it with a
  looser profile, `docker/seccomp-bwrap.json`. It applies to every process in the container, not just sandboxed agents:
  unprivileged user namespaces become creatable inside it. No capability is added (it also worked with `--cap-drop ALL`,
  `no-new-privileges`, a read-only root and a non-root user). If you do not trust that trade, leave the sandbox off.
- **Linux hosts only.** Docker Desktop on a Mac runs a Linux VM; it should work there, but only a Linux host has been the
  target. Without the looser profile the sandbox cannot start and runs go on unsandboxed (see below).
- **Loopback is not reachable from inside.** The proxy refuses loopback and private addresses, so an agent cannot call a
  local service: that includes the OpenTelemetry listener (`telemetry: on`: cost shown from the CLI's own result only), an
  Ollama on this machine, and any hook that calls the Concierge server. Use a non-loopback address for Ollama and add it to
  `sandboxHosts` if you must.
- **A little startup time** per run (bubblewrap, the proxy hop).
- **The image gains `bubblewrap socat ripgrep`** (about 7 MB) and the npm package `@anthropic-ai/sandbox-runtime` (12 MB)
  is installed as an optional dependency. Nothing uses them while the sandbox is off.

## Turn it on

1. Learn the hosts first (optional but wise): set `"sandbox": "log"`. Every host is allowed through the proxy and
   logged; files are not confined (sandbox-runtime reports denied writes only, so a log mode cannot log writes). Each run's stderr ends with
   the hosts contacted, and `~/.local/state/concierge/sandbox-hosts.log` keeps the first time each was seen.
2. Start the container with the looser profile:
   `docker compose -f docker-compose.yml -f docker-compose.sandbox.yml up -d`
3. Set the mode, in the config file or `POST /config {"sandbox": "on"}`. Add hosts: `{"sandboxHosts": ["example.org"]}`.
   `CONCIERGE_SANDBOX=on|log|off` overrides the config.
4. In `on` mode a refused host is written to the same log as `denied`, and named in the run's stderr. Add it to `sandboxHosts`.

A run that cannot be sandboxed (the package or bubblewrap missing, the looser profile not applied) is NOT stopped: it runs
unsandboxed, and the first lines of its stderr say `[sandbox] not running: <why>. This run is NOT sandboxed.` Check for
that line.

## Turn it off

Set `"sandbox": "off"` (or remove it), and start with `docker compose up -d` alone to drop the looser profile. Off, the agent
is started exactly as before: same arguments, same environment.
