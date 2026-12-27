# Agent sandbox (stage 1)

On by default. Each agent run (Claude, Codex, Copilot, Gemini, Llama) starts inside a sandbox made with Anthropic's
[sandbox-runtime](https://github.com/anthropic-experimental/sandbox-runtime) (bubblewrap on Linux). There are three modes,
set with `sandbox` in the config, in Settings (Limits, Sandbox) or with `POST /config {"sandbox": "enforce"}`:

- **`off`.** Runs are not sandboxed: nothing is initialised or wrapped, the agent has the full access of the machine
  (and, in Docker, of the container). The first line of each run's stderr says `[sandbox] the sandbox is OFF ... This
  run is NOT sandboxed.` Settings shows a short warning. Use it when the sandbox itself gets in the way of a run.

- **`log` (the default).** Every host is allowed through the sandbox's proxy and written down; files are not confined.
  It protects nothing yet: it teaches you which hosts each CLI really needs. Each run's stderr ends with the hosts it
  contacted, and `~/.local/state/concierge/sandbox-hosts.log` keeps the first time each was seen. Writes are not logged
  (sandbox-runtime reports denied writes only, so a mode that denies nothing sees none).
- **`enforce`.** Two things change for the run:
  - **It can reach only the hosts on a list.** The list holds the agent's own service (Anthropic, OpenAI, GitHub Copilot,
    Google), github.com, api.github.com and the package registries a coding agent needs (npm, PyPI, crates.io, Go,
    RubyGems). The table is `HOSTS` in `server/sandbox.ts`. Add more with `sandboxHosts` in the config. Anything else is
    refused, written to the same log as `denied`, and named in the run's stderr.
  - **It can write only in its own places:** the run's worktree (its folder and each `--add-dir`), the git folder the
    worktree commits into, the agent's own home folder (its login and sessions), npm and cache folders, and `/tmp`.
    Concierge's keys (`secrets.json`, `mcp.env`, the machines' `worker-token`, the container's `.env`), the sign-ins of
    the accounts the run is not on, and the Docker socket cannot be read, and the socket is never allowed.

A job or a check an agent asks Concierge to run is there for what the agent cannot reach itself: this machine's network, a
local service. In `log` (and `off`) it starts outside the sandbox, with that network and the machine's files. In `enforce`
it is confined as a run is: the common hosts of the list and `sandboxHosts` (not an agent service's own), writes in its
own places (its worktree, the git folder, the caches, `/tmp`), no loopback. In every mode it gets no key the run itself was not given. A job ends with the server: after a
restart its agent is told that it stopped before it finished.

Neither mode hides the secrets in a run's own environment from the agent. Masking them (so a prompt-injected agent cannot send a key out) is stage 2.

## What it costs

- **Docker's default seccomp profile blocks what bubblewrap needs.** The default `docker-compose.yml` therefore starts the
  container with a looser profile, `docker/seccomp-bwrap.json` (Docker's default plus `unshare`, `setns`, `clone`,
  `clone3`, `mount`, `umount2`, `pivot_root`). It applies to every process in the container, not just sandboxed agents:
  unprivileged user namespaces become creatable inside it. No capability is added (it also worked with `--cap-drop ALL`,
  `no-new-privileges`, a read-only root and a non-root user). This is the price of the sandbox, and it is paid in `log`
  mode too, because the container is the same.
- **Linux hosts only, so far.** Docker Desktop on a Mac runs a Linux VM, and the profile is applied there as well, but only
  a Linux host has been the target. If the sandbox cannot start (bubblewrap or the package missing, a seccomp profile that
  forbids namespaces) the run is NOT stopped: it goes on unsandboxed, and the first lines of its stderr say
  `[sandbox] not running: <why>. This run is NOT sandboxed.` Check for that line.
- **Loopback is not reachable from inside.** The proxy refuses loopback and private addresses, and a sandboxed child has
  a network namespace of its own, so an agent cannot call a local service: that includes the OpenTelemetry listener
  (cost then comes from the CLI's own result only), an Ollama on this machine, and any hook that calls the Concierge
  server. Use a non-loopback address for Ollama and add it to `sandboxHosts` if you must.
- **A little startup time** per run (bubblewrap, the proxy hop).
- **The image carries `bubblewrap socat ripgrep`** (about 7 MB) and the npm package `@anthropic-ai/sandbox-runtime`
  (12 MB), installed as an optional dependency.

## Moving from log to enforce

1. Run as you do for a while in `log`. Read the hosts in the runs' stderr and in `sandbox-hosts.log`.
2. Add any host a CLI needs that is not in the table to `sandboxHosts` (`{"sandboxHosts": ["example.org"]}`).
3. Set `"sandbox": "enforce"`. A run that needed a host you missed shows it as refused in its stderr and in the log:
   add it, or go back to `log`.

`off` does not undo the looser seccomp profile: the container keeps it. To drop it, remove it from
`docker-compose.yml`; every run then goes on unsandboxed with the note above, as it does in `off`.

## Cleanup, and tools that hang

- **A run's whole process group is ended with it.** The wrapper leads a process group; when the run ends (exit, error,
  abort, kill, timeout) the group gets SIGTERM and, after 3 seconds, SIGKILL; on server exit every live group gets
  SIGKILL. A reaper (at the sandbox's start and every minute) also kills what a crash or an earlier version left: a
  `socat` that is exactly sandbox-runtime's relay (`socat TCP6-LISTEN:3128|1080,ipv6only=0,fork,reuseaddr,backlog=4096
  UNIX-CONNECT:.../claude-http-<hex>.sock`, or its TCP4 twin), owned by the server's user, older than a minute, with no
  live run among its ancestors. Each reaping is logged (`sandbox: reaped ...`). It never matches anything looser.
- **Runs start with `GH_PROMPT_DISABLED`, `GH_NO_UPDATE_NOTIFIER`, `GH_NO_EXTENSION_UPDATE_NOTIFIER`,
  `GH_SPINNER_DISABLED`, `NO_COLOR` and `GIT_TERMINAL_PROMPT=0`** (unless the run's env sets them), so gh and git never
  wait on a prompt or an update check nobody can answer. Neither tool has a request timeout setting; a hung network
  call is ended by the run's own stop.
