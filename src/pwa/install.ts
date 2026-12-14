import { create } from 'zustand'

/** The browser's own "install" prompt, kept until the person taps our button. Not tied to an account. */
type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

type InstallState = { event: BeforeInstallPromptEvent | null; installed: boolean }
export const useInstallStore = create<InstallState>(() => ({ event: null, installed: false }))

/** Asks the browser to show its install prompt. Only call this from a tap. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = useInstallStore.getState().event
  if (!event) return 'unavailable'
  useInstallStore.setState({ event: null }) // a prompt can only be used once
  await event.prompt()
  return (await event.userChoice).outcome
}

/** Listens for the browser's install events. They fire early, long before any settings screen is open. */
export function listenForInstall(target: Pick<Window, 'addEventListener'> = window) {
  target.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // keep it for our button instead of the browser's mini-bar
    useInstallStore.setState({ event: e as BeforeInstallPromptEvent })
  })
  target.addEventListener('appinstalled', () => useInstallStore.setState({ event: null, installed: true }))
}
