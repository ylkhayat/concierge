# Encrypting your backups

Concierge keeps its keys (API keys, tokens) in `secrets.json`, readable only by you, in its private config folder. If a backup or export of that folder lands in a synced cloud folder (iCloud Drive, Dropbox), the keys would sit there in plain text. So back them up encrypted, to a key you hold.

How it works: Concierge is given only a public key. With it, it can lock a backup but never open one. Opening needs the private key, which Concierge never sees, stores or asks for.

## Set it up (once, on your own machine)

1. Install [age](https://github.com/FiloSottile/age) (`brew install age`, or your package manager).
2. Make a key pair: `age-keygen -o ~/age-identity.txt`. It prints the public key (`age1...`) and writes both halves to the file.
3. Keep that file off iCloud, Dropbox and any synced folder, and keep a second copy somewhere safe (a password manager, a USB stick). Lose it and the backups cannot be opened.
4. Open Settings, Machines, Backup key (under Advanced when it is folded), paste the public key (`age1...`, never the `AGE-SECRET-KEY` line) and Save. The note "Secrets are not encrypted in backups" goes away.

## Back up

Point your backup job at `node server/backup-secrets.ts <folder>` instead of copying `secrets.json`. It writes `secrets-<date>-<time>.json.age` there (mode 0600) and refuses to write anything while no public key is set.

## Test a restore

Do this once, before you need it:

    node server/restore-secrets.ts <folder>/secrets-<date>-<time>.json.age ~/age-identity.txt /tmp/restored.json

Check that `/tmp/restored.json` is your keys file, then delete it. The identity file's path is read from the command line each time; Concierge never keeps it. The restored file is written readable by you alone, and never printed.

To use it, put it in place as `secrets.json` in the config folder (mode 0600).

## What is not covered

- Other machines in your fleet receive `secrets.json` over your tailnet, which is encrypted in transit (WireGuard) and limited to your machines. Each keeps it on its own disk, readable only by you. That is not a backup, so it is not encrypted again.
- Backups made by tools that copy the config folder wholesale (Time Machine to a synced disk, your own rsync) still contain the plain file: exclude `secrets.json` from them, or use the command above.
