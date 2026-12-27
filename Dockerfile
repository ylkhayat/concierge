# syntax=docker/dockerfile:1.7
# Concierge in a container: fill .env, then `docker compose up -d`. See "Run with Docker" in the README.
ARG UV_VERSION=0.13.4
FROM ghcr.io/astral-sh/uv:${UV_VERSION} AS uv
# every version pinned: two machines building on their own must build the same thing (a floating tag stays frozen
# in each machine's build cache, at whatever it was when that machine first built). Bump them here, on purpose.
# git 2.56, built here: Debian 12 ships 2.39, and the rebases gh stack runs (server/ghstack.ts) go through a clone's worktrees,
# which a newer git handles better. Only git's own files are copied over; the Debian git stays for its libraries
FROM node:26.12.1-bookworm-slim AS git
ARG GIT_VERSION=2.56.1
ARG GIT_SHA256=f0b0bf89264b9bd2e1c640363e7529643989da76281600473c50745cd34a607f
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils gcc make libc6-dev \
      libcurl4-gnutls-dev libexpat1-dev zlib1g-dev libpcre2-dev \
  && cd /tmp && curl -fsSLO "https://mirrors.edge.kernel.org/pub/software/scm/git/git-${GIT_VERSION}.tar.xz" \
  && echo "${GIT_SHA256}  git-${GIT_VERSION}.tar.xz" | sha256sum -c - \
  && tar xJf "git-${GIT_VERSION}.tar.xz" && cd "git-${GIT_VERSION}" \
  && make -j"$(nproc)" prefix=/opt/git NO_TCLTK=1 NO_GETTEXT=1 NO_PERL=1 NO_PYTHON=1 NO_RUST=1 NO_OPENSSL=1 USE_LIBPCRE2=1 all \
  && make prefix=/opt/git NO_TCLTK=1 NO_GETTEXT=1 NO_PERL=1 NO_PYTHON=1 NO_RUST=1 NO_OPENSSL=1 USE_LIBPCRE2=1 install

FROM node:26.12.1-bookworm-slim

ARG PNPM_VERSION=12.5.1
# its aliases decide the models (server/providers.ts): opus and sonnet are 5.6 from 2.1.354 on
ARG CLAUDE_CODE_VERSION=2.1.354
# OpenAI agents (Settings → Agents)
ARG CODEX_VERSION=0.165.0
ARG COPILOT_VERSION=1.0.112
ARG GEMINI_CLI_VERSION=0.72.0
ARG OPENCODE_VERSION=2.6.7
ARG CRIT_VERSION=v0.23.0

# bubblewrap, socat and ripgrep (about 7 MB) are for the agent sandbox (docs/sandbox.md), always on
# git for worktrees, procps for the Running gauge (ps), util-linux for setpriv, curl for the healthcheck, bc for agents' shell math
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git gnupg openssh-client procps util-linux jq python3 make bc bubblewrap socat ripgrep \
  && install -d -m 0755 /etc/apt/keyrings \
  && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli-archive-keyring.gpg \
  && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
  && apt-get update && apt-get install -y --no-install-recommends gh \
  && rm -rf /var/lib/apt/lists/*

# the newer git (above) ahead of Debian's on PATH; its libraries (libcurl-gnutls, expat, pcre2, zlib) came with Debian's git
COPY --from=git /opt/git /opt/git
ENV PATH=/opt/git/bin:$PATH
# git run as root in here (a `docker exec`, which is root unless told otherwise) left files in the clones that the app,
# running as you, could not replace: every rebase after it failed with "Permission denied". Root's git runs as the app's
# user instead, once the app has dropped to it (pid 1 is no longer root's). No fork on the app's own calls.
COPY <<'EOF' /opt/asuser/git
#!/bin/sh
if [ -w / ] && [ ! -O /proc/1 ]; then exec setpriv --reuid="$(stat -c %u /proc/1)" --regid="$(stat -c %g /proc/1)" --clear-groups /opt/git/bin/git "$@"; fi
exec /opt/git/bin/git "$@"
EOF
RUN chmod 0755 /opt/asuser/git
ENV PATH=/opt/asuser:$PATH

# pnpm (corepack is gone from Node 25+) and the Claude Code CLI
# claude's native binary is an optional dependency: when its download fails npm says nothing and goes on, and the image
# is built without it (one was: every run in it ended with "claude native binary not installed"). So it must start here
RUN npm install -g "pnpm@${PNPM_VERSION}" "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" "@openai/codex@${CODEX_VERSION}" "@github/copilot@${COPILOT_VERSION}" "@google/gemini-cli@${GEMINI_CLI_VERSION}" "@opencode/cli@${OPENCODE_VERSION}" && npm cache clean --force \
  && claude --version

# Design's visuals (server/visuals.ts): a headless Chromium and its system libraries, for the agents' Playwright
# screenshots of a PR's screens. Shared by every repository (PLAYWRIGHT_BROWSERS_PATH), and writable: a repository on
# another Playwright version installs its own browser build beside this one
ARG PLAYWRIGHT_VERSION=1.62.1
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright
RUN npx -y "playwright@${PLAYWRIGHT_VERSION}" install --with-deps chromium \
  && chmod -R a+rwX /opt/ms-playwright && rm -rf /var/lib/apt/lists/* /root/.npm

# uv for Python repos (`uv sync` in a worktree); the Python it fetches lives where compose's UV_PYTHON_INSTALL_DIR says
COPY --from=uv /uv /uvx /usr/local/bin/

# graphify: the code graph agents ask instead of reading file after file (server/codeGraph.ts builds and owns it; agents
# reach it through concierge-code, the read commands only). Its own Python, kept in the image and readable by any user
ARG GRAPHIFY_VERSION=0.9.133
RUN UV_PYTHON_INSTALL_DIR=/opt/graphify/python UV_TOOL_DIR=/opt/graphify/tools UV_TOOL_BIN_DIR=/usr/local/bin \
      uv tool install --python 3.12 "graphifyy==${GRAPHIFY_VERSION}" \
  && chmod -R a+rX /opt/graphify && rm -rf /root/.cache/uv

# crit: the release binary for this architecture, checked against the release's checksums
RUN arch=$(dpkg --print-architecture) \
  && cd /tmp \
  && curl -fsSLO "https://github.com/tomasz-tomczyk/crit/releases/download/${CRIT_VERSION}/crit-linux-${arch}" \
  && curl -fsSLO "https://github.com/tomasz-tomczyk/crit/releases/download/${CRIT_VERSION}/checksums.txt" \
  && grep " crit-linux-${arch}\$" checksums.txt | sha256sum -c - \
  && install -m 0755 "crit-linux-${arch}" /usr/local/bin/crit \
  && rm -f "crit-linux-${arch}" checksums.txt

# the Azure CLI: investigations read logs with your own Azure login, signed in once from Settings
RUN install -d -m 0755 /etc/apt/keyrings \
  && curl -fsSL https://packages.microsoft.com/keys/microsoft.asc | gpg --dearmor -o /etc/apt/keyrings/microsoft.gpg \
  && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/microsoft.gpg] https://packages.microsoft.com/repos/azure-cli/ bookworm main" > /etc/apt/sources.list.d/azure-cli.list \
  && apt-get update && apt-get install -y --no-install-recommends azure-cli \
  && rm -rf /var/lib/apt/lists/*
# extensions a command needs (containerapp, log-analytics) install on first use, without asking
ENV AZURE_EXTENSION_USE_DYNAMIC_INSTALL=yes_without_prompt AZURE_CORE_COLLECT_TELEMETRY=false

# the Atlas CLI: the database is reached with your own Atlas login, signed in once from Settings
ARG ATLAS_VERSION=1.59.0
RUN arch=$(dpkg --print-architecture | sed 's/amd64/x86_64/') \
  && cd /tmp \
  && curl -fsSLO "https://github.com/mongodb/mongodb-atlas-cli/releases/download/atlascli%2Fv${ATLAS_VERSION}/mongodb-atlas-cli_${ATLAS_VERSION}_linux_${arch}.tar.gz" \
  && curl -fsSLO "https://github.com/mongodb/mongodb-atlas-cli/releases/download/atlascli%2Fv${ATLAS_VERSION}/checksums.txt" \
  && grep " mongodb-atlas-cli_${ATLAS_VERSION}_linux_${arch}.tar.gz\$" checksums.txt | sha256sum -c - \
  && tar xzf "mongodb-atlas-cli_${ATLAS_VERSION}_linux_${arch}.tar.gz" \
  && install -m 0755 "mongodb-atlas-cli_${ATLAS_VERSION}_linux_${arch}/bin/atlas" /usr/local/bin/atlas \
  && rm -rf mongodb-atlas-cli_* checksums.txt

WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# the build number (commits) and commit, from bin/update: .git stays out of the image
ARG DECK_VERSION=
ENV DECK_VERSION=$DECK_VERSION
# the extension's commit, and the repos both come from (owner/app owner/fleet): Settings → Machines checks them
ARG DECK_FLEET=
ARG DECK_REPOS=
ENV DECK_FLEET=$DECK_FLEET DECK_REPOS=$DECK_REPOS
RUN pnpm build

# Runs as root only long enough to give $HOME and a passwd entry to your own uid, then drops to it:
# agents refuse --dangerously-skip-permissions as root, and files they write in your repos stay yours.
COPY <<'EOF' /usr/local/bin/review-deck-entrypoint
#!/bin/sh
set -eu
# who to run as: HOST_UID/HOST_GID when .env sets them, else whoever owns the checkout (mounted read-only), so a
# fresh clone needs no .env. Never root: agents refuse to run as root, so 1000 when nothing better is known
uid="${HOST_UID:-}" gid="${HOST_GID:-}"
if [ -z "$uid" ] && [ -d /.checkout ]; then uid=$(stat -c %u /.checkout); gid=$(stat -c %g /.checkout); fi
[ -n "$uid" ] && [ "$uid" != 0 ] || { uid=1000; gid=1000; }
[ -n "$gid" ] && [ "$gid" != 0 ] || gid=$uid
mkdir -p "$HOME" && chown "$uid:$gid" "$HOME"
getent group "$gid" >/dev/null || groupadd -o -g "$gid" deck
getent passwd "$uid" >/dev/null || useradd -o -u "$uid" -g "$gid" -M -d "$HOME" -s /bin/sh deck
as() { setpriv --reuid="$uid" --regid="$gid" --clear-groups env HOME="$HOME" "$@"; }
# Login shells reset the agent's PATH; install the pool command while the entrypoint still has root privileges.
state="${XDG_STATE_HOME:-$HOME/.local/state}"
if [ -d "$state/review-deck" ]; then state="$state/review-deck"; else state="$state/concierge"; fi
ln -sfn "$state/githooks/bin/concierge-wt" /usr/local/bin/concierge-wt
# DNS_SERVERS go ahead of the host's (host networking rules out compose's dns:). Written in place: Docker
# bind-mounts /etc/resolv.conf, so it can't be replaced.
if [ -n "${DNS_SERVERS:-}" ]; then
  { printf 'nameserver %s\n' $DNS_SERVERS; cat /etc/resolv.conf; } > /tmp/resolv.conf && cat /tmp/resolv.conf > /etc/resolv.conf
fi
# the ones that answer first, yours (DNS_SERVERS) ahead while they do, checked again every minute (bin/dns-order.mjs):
# a list led by one that never answered (a VPN's, the VPN down) cost 5s every lookup
if [ "${DNS_ORDER:-1}" != 0 ]; then
  node /app/bin/dns-order.mjs || true
  node /app/bin/dns-order.mjs --watch >/dev/null 2>&1 &
fi
# GitHub: the token you signed in with in the app (onboarding, Settings → Machines), kept with its other keys in
# secrets.json; never in .env. Used here for the steps below only: the app hands its own copy to gh and git (sharedEnv.ts)
for f in "$HOME/.config/${CONCIERGE_DIRNAME:-concierge}/secrets.json" "$HOME/.config/review-deck/secrets.json"; do
  if [ -z "${GH_TOKEN:-}" ] && [ -r "$f" ]; then GH_TOKEN=$(jq -r '.shared.GITHUB_TOKEN.value // empty' "$f" 2>/dev/null || true); fi
done
# an install from before sign-ins moved into the app still has it in .env: that one, until it signs in from the app
[ -n "${GH_TOKEN:-}" ] || GH_TOKEN="${GITHUB_TOKEN:-}"
if [ -n "${GH_TOKEN:-}" ]; then export GH_TOKEN; else unset GH_TOKEN; fi
# (empty in .env: unset, or git refuses to commit with an empty name)
[ -n "${GIT_AUTHOR_NAME:-}" ] || unset GIT_AUTHOR_NAME
[ -n "${GIT_AUTHOR_EMAIL:-}" ] || unset GIT_AUTHOR_EMAIL
# git: who commits, and push over https with the GitHub token (ssh remotes are rewritten)
[ -n "${GIT_AUTHOR_NAME:-}" ] && as git config --global user.name "$GIT_AUTHOR_NAME"
[ -n "${GIT_AUTHOR_EMAIL:-}" ] && as git config --global user.email "$GIT_AUTHOR_EMAIL"
# none set: commit as the GitHub account the token belongs to, with its private noreply address (before the first
# sign-in there is none: the app sets it once you sign in, gitIdentity.ts)
if [ -n "${GH_TOKEN:-}" ] && { [ -z "${GIT_AUTHOR_NAME:-}" ] || [ -z "${GIT_AUTHOR_EMAIL:-}" ]; }; then
  who=$(as gh api user --jq '"\(.name // .login)\t\(.id)+\(.login)@users.noreply.github.com"' 2>/dev/null) || who=
  if [ -n "$who" ]; then
    [ -n "${GIT_AUTHOR_NAME:-}" ] || as git config --global user.name "$(printf '%s' "$who" | cut -f1)"
    [ -n "${GIT_AUTHOR_EMAIL:-}" ] || as git config --global user.email "$(printf '%s' "$who" | cut -f2)"
  fi
fi
as git config --global url."https://github.com/".insteadOf "git@github.com:"
as git config --global --add safe.directory '*'
# git asks gh for the token at each push, which reads the app's GH_TOKEN: set up before any sign-in (--force)
as gh auth setup-git --hostname github.com --force >/dev/null 2>&1 || echo "gh auth setup-git failed" >&2
# gh stack, which exec runs open their PRs with and Concierge rebases stacks with (kept in a volume; installed once, and again
# when the pinned version changes: the volume outlives images)
GH_STACK_VERSION="${GH_STACK_VERSION:-v0.3.0}"
# mount points Docker made as root: the parents of the bind mounts, and the crit volume
dir="${CONCIERGE_DIRNAME:-concierge}"
for d in "$HOME/.config/$dir" "$HOME/.local/state/$dir" "$HOME/.local/state/$dir/codebases" "$HOME/.claude" "$HOME/.codex" "$HOME/.local" "$HOME/.local/state" "$HOME/.local/state/review-pr" "$HOME/.local/state/revise" "$HOME/.config" "$HOME/.crit" "$HOME/.npm" "$HOME/.cache" "$HOME/.config/atlascli" "$HOME/.azure" "$HOME/.local/share" "$HOME/.local/share/gh" "$HOME/.local/share/clones"; do mkdir -p "$d" && chown "$uid:$gid" "$d"; done
# the keys' backups (BACKUP_DIR): a volume Docker made as root, or a folder of yours, which may refuse a new owner. The
# server says so if it can't write there; it still starts
mkdir -p /backups && chown "$uid:$gid" /backups || echo "/backups: could not be given to $uid" >&2
# the Atlas sign-in is yours even if something ran atlas as root
chown -R "$uid:$gid" "$HOME/.config/atlascli" "$HOME/.azure"
if [ -n "${GH_TOKEN:-}" ]; then
  as sh -c "gh extension list 2>/dev/null | grep gh-stack | grep -q \"$GH_STACK_VERSION\" || gh extension install github/gh-stack --force --pin $GH_STACK_VERSION >/dev/null" || echo "gh stack could not be installed" >&2
else echo "gh stack: installed at the next start, once you sign in to GitHub" >&2; fi
# Ownership, kept right by the one process here that can: anything in the clones that isn't yours (left by a command
# run as root, or by an install from before) is given back at every start, and again whenever the app meets a
# "Permission denied" (it leaves $state/heal-permissions and waits for it to go). Never a macOS bind mount: ownership
# there is the host's to say, and it would be every file of your code folder
heal() {
  for d in "${DECK_CLONES:-}" "${DECK_CODE:-${CODE_DIR:-}}"; do
    [ -n "$d" ] && [ -d "$d" ] || continue
    grep -q " $d fakeowner " /proc/mounts && continue
    find "$d" -xdev ! -user "$uid" -exec chown -h "$uid:$gid" {} + 2>/dev/null || true
  done
}
( heal; while :; do if [ -e "$state/heal-permissions" ]; then heal; rm -f "$state/heal-permissions"; fi; sleep 3; done ) >/dev/null 2>&1 &
unset GH_TOKEN # the app's own copy (secrets.json, re-read every 30s) is the one that counts from here
exec setpriv --reuid="$uid" --regid="$gid" --clear-groups env HOME="$HOME" "$@"
EOF
RUN chmod 0755 /usr/local/bin/review-deck-entrypoint

ENV NODE_ENV=production
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD curl -sf "http://127.0.0.1:${CONCIERGE_PORT:-${REVIEW_DECK_PORT:-4747}}/api/alive" >/dev/null || exit 1
ENTRYPOINT ["review-deck-entrypoint"]
CMD ["node", "server/index.ts"]
