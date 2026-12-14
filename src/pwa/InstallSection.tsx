import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { describeCapabilities, readEnv, type PwaEnv } from '@/pwa/capabilities'
import { promptInstall, useInstallStore } from '@/pwa/install'

/** Add to Home Screen, in plain words. Quiet: it only appears here, never as a pop-up, and not once installed. */
export function InstallSection({ env }: { env?: PwaEnv }) {
  const caps = useMemo(() => describeCapabilities(env ?? readEnv()), [env])
  const canPrompt = useInstallStore((s) => s.event !== null)
  const installedNow = useInstallStore((s) => s.installed)
  const [answer, setAnswer] = useState<'accepted' | 'dismissed' | null>(null)

  if (caps.installed || installedNow || answer === 'accepted') return null
  // Nothing useful to say where the browser cannot install and it is not an iPhone or iPad.
  if (!canPrompt && caps.family !== 'ios') return null
  if (!caps.isSecureContext) return null

  return (
    <section aria-label="Install College Hub" className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-muted">Install</span>
      {canPrompt ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <p className="flex-1 text-[13px] text-muted">Open College Hub from your home screen or desktop, in its own window.</p>
          <Button
            size="sm"
            onClick={() => {
              void promptInstall().then((r) => r !== 'unavailable' && setAnswer(r))
            }}
          >
            Install app
          </Button>
        </div>
      ) : (
        <ol className="list-decimal pl-5 text-[13px] text-muted">
          <li>
            Tap the Share button in your browser, then <strong>Add to Home Screen</strong>.
          </li>
          <li>Open College Hub from your Home Screen. Notifications, when they arrive, work from the installed app, not a Safari tab.</li>
        </ol>
      )}
    </section>
  )
}
