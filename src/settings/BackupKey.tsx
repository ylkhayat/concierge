import { Cluster } from '../design/layout/Cluster.tsx'
import { ArchiveRestore, Copy, Download, Lock, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, roleHeader } from '../lib.ts'
import { useApi } from '../query.ts'
import { useArm } from '../arm.tsx'
import { stamp } from '../time.ts'
import { toast } from '../toast.ts'
import { Group, input, Row } from '../ui/settings.tsx'
import { ActBtn, Button } from '../design/Button.tsx'
import { Dialog } from '../design/Dialog.tsx'
import { createBackupKey, openForRestore } from './backupKey.ts'

/** A backup's encrypted bytes from the server (it never sees a key). */
async function fetchBackup(name: string): Promise<Uint8Array> {
  const r = await fetch(`/api/secrets/backups/${encodeURIComponent(name)}`, { headers: roleHeader() })
  if (!r.ok) throw new Error('That backup could not be read')
  return new Uint8Array(await r.arrayBuffer())
}

/** After the person confirmed: the server merges what was opened into its keys file. */
const restoreSecrets = (secrets: Record<string, unknown>): Promise<{ names: string[] }> =>
  api('/secrets/restore', { secrets })

type Files = { files: { name: string; at: number; size: number }[]; last?: number }
type Made = { identity: string; recipient: string; file: string }

/**
 * Backups of the keys file are locked to a public key. Press one button: the browser makes the key pair, Concierge keeps
 * the public half and the page shows the private half once. Restoring opens a backup in the browser with that key. The
 * private key is held in this component's state only, until its dialog closes (docs: Encrypting your backups).
 */
export function BackupKey() {
  const q = useApi<{ config: { secretsRecipient?: string } }>('/setup?light=1')
  const f = useApi<Files>('/secrets/backups')
  const [made, setMade] = useState<Made>()
  const [restoring, setRestoring] = useState(false)
  const { armed, arm } = useArm()
  if (!q.data || !f.data) return null
  const set = !!q.data.config.secretsRecipient
  const make = () =>
    createBackupKey((secretsRecipient) => api('/config', { secretsRecipient })).then((k) => {
      setMade(k)
      void q.refetch()
      void f.refetch()
    })
  return (
    <Group title="Backup key" hint="Backups of your keys are locked to a key only you hold.">
      <Row
        icon={Lock}
        title={set ? 'Backups of keys are encrypted' : 'Secrets are not encrypted in backups'}
        hint={set ? `Last backup: ${f.data.last ? stamp(f.data.last) : 'none yet'}` : 'One press makes your key'}
      >
        <ActBtn
          variant="outline"
          run={make}
          confirm={
            set
              ? { armed: armed === 'key', arm: (go) => arm('key', go), label: 'Old backups stay on the old key' }
              : undefined
          }
          className="shrink-0"
        >
          {set ? 'New key' : 'Create backup key'}
        </ActBtn>
        <Button variant="outline" icon={ArchiveRestore} onClick={() => setRestoring(true)} className="shrink-0">
          Restore…
        </Button>
      </Row>
      <KeyDialog made={made} onClose={() => setMade(undefined)} />
      <RestoreDialog open={restoring} files={f.data.files} onClose={() => setRestoring(false)} />
    </Group>
  )
}

/** The private key, shown once. Closing it drops it from memory. */
function KeyDialog({ made, onClose }: { made?: Made; onClose: () => void }) {
  const save = () => {
    if (!made) return
    const a = document.createElement('a')
    const url = URL.createObjectURL(new Blob([made.file], { type: 'text/plain' }))
    a.href = url
    a.download = 'concierge-backup-key.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <Dialog
      open={!!made}
      onClose={onClose}
      dismissable={false}
      size="sm"
      title="Your backup key"
      description="Keep this somewhere safe, like your password manager. Concierge does not keep it, and without it a backup cannot be opened."
      footer={
        <>
          <Button
            variant="quiet"
            icon={Copy}
            onClick={() =>
              made &&
              navigator.clipboard.writeText(made.identity).then(
                () => toast('Copied'),
                () => toast('Could not copy', 'error'),
              )
            }
          >
            Copy
          </Button>
          <Button variant="quiet" icon={Download} onClick={save}>
            Download
          </Button>
          <Button variant="primary" onClick={onClose}>
            I saved it
          </Button>
        </>
      }
    >
      <code className="block break-all rounded-ctl bg-fill p-3 font-mono text-meta select-all">{made?.identity}</code>
    </Dialog>
  )
}

type Opened = { secrets: Record<string, unknown>; names: string[] }

function RestoreDialog({ open, files, onClose }: { open: boolean; files: Files['files']; onClose: () => void }) {
  const [pick, setPick] = useState<string>() // a backup on the server
  const [up, setUp] = useState<File>() // or one you upload
  const [key, setKey] = useState('')
  const [opened, setOpened] = useState<Opened>()
  const [done, setDone] = useState<string[]>()
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const pickFile = useRef<HTMLInputElement>(null)
  const close = () => {
    setPick(undefined)
    setUp(undefined)
    setKey('') // the private key leaves memory with the dialog
    setOpened(undefined)
    setDone(undefined)
    setErr(undefined)
    onClose()
  }
  const go = async () => {
    setBusy(true)
    setErr(undefined)
    try {
      const bytes = up ? new Uint8Array(await up.arrayBuffer()) : await fetchBackup(pick!)
      setOpened(await openForRestore(key, bytes))
      setKey('')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const restore = async () => {
    setBusy(true)
    setErr(undefined)
    try {
      setDone((await restoreSecrets(opened!.secrets)).names)
      setOpened(undefined)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const ready = (!!pick || !!up) && key.trim().length > 0
  return (
    <Dialog
      open={open}
      onClose={close}
      size="sm"
      title="Restore from backup"
      description={done ? 'Done.' : opened ? 'These keys will be overwritten.' : 'Pick a backup and paste your key.'}
      footer={
        done ? (
          <Button variant="primary" onClick={close}>
            Close
          </Button>
        ) : opened ? (
          <>
            <Button variant="ghost" onClick={() => setOpened(undefined)}>
              Back
            </Button>
            <Button variant="primary" onClick={restore} busy={busy}>
              Overwrite {opened.names.length} {opened.names.length === 1 ? 'key' : 'keys'}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button variant="primary" onClick={go} busy={busy} disabled={!ready}>
              Open
            </Button>
          </>
        )
      }
    >
      <div className="h-64 space-y-3 overflow-y-auto">
        {done ? (
          <KeyNames names={done} />
        ) : opened ? (
          <KeyNames names={opened.names} />
        ) : (
          <>
            <ul className="max-h-32 divide-y divide-line overflow-y-auto card">
              {files.map((x) => (
                <li key={x.name}>
                  <Button
                    variant="bare"
                    onClick={() => (setPick(x.name), setUp(undefined))}
                    aria-pressed={!up && pick === x.name}
                    className={`flex w-full items-center justify-between px-3 py-1.5 text-small ${!up && pick === x.name ? 'bg-fill font-medium' : ''}`}
                  >
                    {stamp(x.at)}
                  </Button>
                </li>
              ))}
              {!files.length && <li className="px-3 py-1.5 text-small text-fg-3">No backups yet</li>}
            </ul>
            <input
              ref={pickFile}
              type="file"
              accept=".age"
              hidden
              onChange={(e) => (setUp(e.target.files?.[0]), setPick(undefined))}
            />
            <Button variant="quiet" icon={Upload} onClick={() => pickFile.current?.click()}>
              {up ? up.name : 'Upload a .age file'}
            </Button>
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Your backup key (AGE-SECRET-KEY-…)"
              aria-label="Your backup key"
              autoComplete="off"
              spellCheck={false}
              className={`${input} w-full font-mono`}
            />
          </>
        )}
        <p role="alert" className="min-h-4 text-meta text-fail-text">
          {err}
        </p>
      </div>
    </Dialog>
  )
}

const KeyNames = ({ names }: { names: string[] }) => (
  <Cluster as="ul" gap={1.5} align="stretch">
    {names.map((n) => (
      <li key={n} className="rounded-ctl bg-fill px-2 py-0.5 font-mono text-meta">
        {n}
      </li>
    ))}
  </Cluster>
)
