import { CloudOff, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PageSkeleton } from '@/app/PageSkeletons'
import { LOADING_LABEL } from '@/app/loadingLabels'
import { Button } from '@/components/ui/Button'
import { LoadingRegion } from '@/components/ui/Skeleton'
import type { Route } from '@/lib/route'
import { useStorageHealth } from '@/lib/storage'
import { useOnline } from '@/lib/useOnline'
import { useSlow } from '@/lib/useSlow'
import { useAuthStore } from '@/store/useAuthStore'
import { readStores } from '@/sync/doc'
import { downloadBackup } from '@/sync/deviceData'
import { sync } from '@/sync/engine'
import { listPending } from '@/sync/pending'
import { LoadRecovery, Notice, OfflineNotice } from '@/sync/Recovery'
import { useSyncStore } from '@/sync/useSyncStore'

/**
 * The page while the account's data has not arrived. The menu stays up around it. Waiting shows the
 * page's skeleton; a failed or overlong wait shows one recovery card in its place, with one action.
 * Each try is numbered, so a late answer to an earlier try can never replace a newer one (the sync
 * engine drops it) and a slow try never makes the next one look slow.
 */
export function AccountLoading({ route }: { route: Route }) {
  const phase = useSyncStore((s) => s.phase)
  const message = useSyncStore((s) => s.message)
  const account = useAuthStore((s) => s.account)
  const online = useOnline()
  const [tries, setTries] = useState(0)
  const loading = phase === 'loading'
  const slow = useSlow(loading, tries)

  const retry = () => {
    // One click is one try: the button stays off until the answer is in.
    if (!account || (loading && tries > 0 && !slow)) return
    setTries((n) => n + 1)
    void sync.open(account, { again: true })
  }
  // Read when the card shows, which is when it matters: right after a reload.
  const kept = account ? listPending(account.id).length > 0 : false

  if (phase === 'load-error') {
    return <LoadRecovery attempt={tries} focus={tries > 0} problem={online ? 'failed' : 'offline'} retrying={false} detail={online ? message : null} keptChanges={kept} onRetry={retry} />
  }
  if (slow) {
    // Reloading is only offered after a try has already been repeated, and never while it could lose an edit.
    const refresh = tries > 0 && !sync.hasUnsaved() ? () => window.location.reload() : undefined
    return <LoadRecovery attempt={tries} problem="slow" retrying={false} keptChanges={kept} onRetry={retry} onRefresh={refresh} />
  }
  if (loading && tries > 0) return <LoadRecovery attempt={tries} focus problem="failed" retrying keptChanges={kept} onRetry={retry} />
  return (
    <LoadingRegion loading label={LOADING_LABEL[route]} skeleton={<PageSkeleton route={route} />}>
      {null}
    </LoadingRegion>
  )
}

/**
 * Shown on every page while changes are not reaching the account, or not being kept at all.
 * Three different things, named differently: "haven't been saved on this device" is about the device,
 * "couldn't sync" is about the account while the device has the changes, and "offline" is neither.
 * Only the second and third say the device has them, and only when it really does.
 */
export function SyncAlert() {
  const status = useSyncStore((s) => s.status)
  const local = useSyncStore((s) => s.local)
  const message = useSyncStore((s) => s.message)
  const hasAccount = useAuthStore((s) => s.account !== null)
  const storageOk = useStorageHealth((s) => s.ok)
  const online = useOnline()
  const [retried, setRetried] = useState<'sync' | 'save' | null>(null)
  // The spoken update belongs to one retry. Once it has said "synced", it goes quiet, so later ordinary saves do not repeat it.
  useEffect(() => {
    if (retried !== 'sync' || status !== 'saved') return
    const id = window.setTimeout(() => setRetried(null), 4000)
    return () => window.clearTimeout(id)
  }, [retried, status])

  // Said aloud after a retry: that it is trying, then how it ended. Only exists once someone has retried.
  const announcement =
    retried === 'save'
      ? (hasAccount ? local !== 'memory' : storageOk)
        ? 'Your changes are saved on this device.'
        : "Your changes still haven't been saved on this device."
      : status === 'saved'
        ? 'Everything is synced.'
        : status === 'retrying' || status === 'blocked'
          ? "Sync still couldn't finish."
          : 'Retrying sync…'
  const live = retried ? (
    <p role="status" className="sr-only">
      {announcement}
    </p>
  ) : null

  const saveFailed = (
    <Notice
      tone="bad"
      title="Your latest changes haven't been saved on this device"
      text={
        hasAccount
          ? "This browser won't keep a copy, so they are only in this tab. Keep it open, and download your data to be safe."
          : 'This browser is not letting College Hub save. Your edits are still here, but they will be gone if you close this page.'
      }
      icon={<CloudOff className="size-4" />}
    >
      <Button
        variant="primary"
        size="sm"
        onClick={() => {
          setRetried('save')
          // Only writes what is already on screen again; nothing is discarded.
          sync.retryLocalSave()
        }}
      >
        Retry save
      </Button>
      <Button size="sm" onClick={() => downloadBackup(readStores())}>
        Download my data
      </Button>
    </Notice>
  )

  if (!hasAccount) return storageOk ? live : <>{live}{saveFailed}</>
  // The browser will not keep a copy: the changes exist only in this tab. Retrying the sync would not make them safe.
  if (local === 'memory') return <>{live}{saveFailed}</>

  if (status !== 'retrying' && status !== 'blocked') {
    // Offline but nothing waiting: working is fine, and the notice says so.
    return online ? live : <>{live}<OfflineNotice /></>
  }
  const onDevice = local === 'device'
  const retrySync = (
    <Button
      variant="primary"
      size="sm"
      onClick={() => {
        setRetried('sync')
        void sync.retryNow()
      }}
    >
      Retry sync
    </Button>
  )
  if (!online) {
    return (
      <>
        {live}
        <Notice title="You're offline" text={onDevice ? "Your changes are saved on this device. They'll sync to your account when you're back online." : "You can still use what's saved on this device."} icon={<WifiOff className="size-4" />}>
          {retrySync}
        </Notice>
      </>
    )
  }
  if (status === 'blocked') {
    return (
      <>
        {live}
        <Notice tone="bad" title="Your account couldn't take your changes" text={`${message ?? ''} ${onDevice ? 'They are still saved on this device.' : ''}`.trim()} icon={<CloudOff className="size-4" />}>
          {retrySync}
        </Notice>
      </>
    )
  }
  return (
    <>
      {live}
      <Notice
        title="We're having trouble connecting"
        text={onDevice ? "Your changes are saved on this device. We couldn't sync them to your account." : "We couldn't sync your changes to your account."}
        icon={<CloudOff className="size-4" />}
      >
        {retrySync}
      </Notice>
    </>
  )
}
