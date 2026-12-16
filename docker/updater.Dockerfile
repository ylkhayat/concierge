# The updater: keeps a Docker install of Concierge up to date from inside Docker, so nothing runs on your computer
# but Docker itself. It runs the checkout's own bin/update (mounted at its own path, so a pull updates it too): every
# minute for Settings → Update now, and twice a day on its own. Docker's CLI and Compose, git, bash, Python.
FROM docker:29.9.2-cli
RUN apk add --no-cache bash git github-cli python3 curl coreutils setpriv
COPY updater.sh /usr/local/bin/concierge-updater
RUN chmod 0755 /usr/local/bin/concierge-updater
ENTRYPOINT ["concierge-updater"]
