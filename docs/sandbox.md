# Agent sandbox (stage 1)

Always on. Each agent run (Claude, Codex, Copilot, Gemini, Llama) starts inside a sandbox made with Anthropic's
[sandbox-runtime](https://github.com/anthropic-experimental/sandbox-runtime) (bubblewrap on Linux). There are two modes,
set with `sandbox` in the config (or `POST /config {"sandbox": "enforce"}`):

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
    Concierge's `secrets.json` and the Docker socket cannot be read, and the socket is never allowed.

Neither mode hides secrets from the agent. Masking them (so a prompt-injected agent cannot send a key out) is stage 2.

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

There is no off. To drop the looser seccomp profile you would have to remove it from `docker-compose.yml`, and then every
run goes on unsandboxed with the note above.
