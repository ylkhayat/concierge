# Encrypting your backups

Concierge keeps its keys (API keys, tokens) in `secrets.json`, readable only by you. It backs them up by itself, always locked, so a copy that lands in a synced cloud folder never shows them.

## Set it up

1. Open Settings, Machines, Backup key and press **Create backup key**.
2. Save the key it shows: copy it into your password manager, or download the small file. Concierge does not keep it, and without it a backup cannot be opened.

That is all. Backups start at once and repeat every 6 hours and whenever your keys change. The newest 20 are kept, and the row says when the last one was made.

## Put them in a synced folder (optional)

Backups go to a Docker volume by default. To have them appear in iCloud Drive or Dropbox, add one line to `.env` and let Concierge update: `BACKUP_DIR=/full/path/to/the/folder`.

## Restore

Settings, Machines, Backup key, **Restore**. Pick a backup (or upload a `.age` file), paste your key and press Open. You see the names of the keys it holds, never the values, and nothing changes until you confirm. Your key is used in the browser only and is never sent to Concierge.

## What is not covered

- Other machines in your fleet receive `secrets.json` over your tailnet, which is encrypted in transit and limited to your machines. That is not a backup, so it is not locked again.
- Backups made by tools that copy the config folder wholesale (Time Machine, your own rsync) still contain the plain file: exclude `secrets.json` from them.
