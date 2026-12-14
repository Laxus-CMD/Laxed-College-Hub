import { readDevice, writeDevice } from '@/lib/storage'
import { readSaved } from '@/features/pomodoro/pomodoroState'

/**
 * A short chime when an interval ends while the app is open. Synthesized, so there is no audio
 * file to load. The waiting lives here and not in the timer card, so it still rings after
 * moving to another page. With the app closed, notifications cover it (see timerAlerts).
 */
const MUTE_KEY = 'college-hub.pomodoro.muted'
/** A sleeping device can wake long after the end: too late to be worth a sound. */
const LATE_MS = 90_000

export const isMuted = () => readDevice(MUTE_KEY) === '1'
export const setMuted = (muted: boolean) => writeDevice(MUTE_KEY, muted ? '1' : '0')

let context: AudioContext | null = null
let waiting: ReturnType<typeof setTimeout> | undefined

/** Browsers only allow sound after the person has interacted, so call this from a click or key press. */
export function unlockSound(): void {
  try {
    if (typeof AudioContext === 'undefined') return
    context ??= new AudioContext()
    if (context.state !== 'running') void context.resume().catch(() => {})
  } catch {
    /* no audio on this device: the timer works the same */
  }
}

/** Three rising notes, a little under a second. */
export function playChime(): void {
  if (!context || context.state !== 'running') return
  const start = context.currentTime
  for (const [i, hz] of [659.25, 830.61, 987.77].entries()) {
    const at = start + i * 0.18
    const tone = context.createOscillator()
    const volume = context.createGain()
    tone.frequency.value = hz
    volume.gain.setValueAtTime(0.0001, at)
    volume.gain.exponentialRampToValueAtTime(0.25, at + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.6)
    tone.connect(volume).connect(context.destination)
    tone.start(at)
    tone.stop(at + 0.6)
  }
}

/** Rings at `endsAt`, replacing whatever was waiting. null, or a time already past, only cancels. */
export function scheduleChime(endsAt: number | null): void {
  clearTimeout(waiting)
  if (endsAt === null || endsAt <= Date.now()) return
  // After a reload with a timer running, the first click or key press anywhere allows the sound.
  window.addEventListener('pointerup', unlockSound, { once: true })
  window.addEventListener('keydown', unlockSound, { once: true })
  waiting = setTimeout(() => {
    // Another tab may have paused or reset it since.
    if (readSaved().timer.endsAt !== endsAt) return
    if (!isMuted() && Date.now() - endsAt < LATE_MS) playChime()
  }, endsAt - Date.now())
}
