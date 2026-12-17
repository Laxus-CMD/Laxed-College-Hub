/** Small things a hand notices. */

export const calm = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** A tick under the finger, on devices that can. */
export function tick(): void {
  if (!calm()) navigator.vibrate?.(9)
}

/** How much wider a stroke is for a moment after it snapped into shape: 1 when that is over. */
export function settling(since: number): number {
  const left = 1 - (performance.now() - since) / 200
  return left > 0 && !calm() ? 1 + 0.7 * left * left : 1
}

/** How long a pen is held still before its stroke is straightened, and how far it may shake meanwhile, on screen. */
export const HOLD_MS = 500
export const shake = (type: string): number => (type === 'mouse' ? 4 : 7)

/** For this long after a pen was on the glass, a touch is taken for the hand that holds it. */
export const PALM_MS = 350

/** Every place a round tip passes between two points, close enough together to miss nothing. */
export function along(from: [number, number], to: [number, number], radius: number, at: (x: number, y: number) => void): void {
  const n = Math.max(1, Math.min(200, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / Math.max(0.5, radius))))
  for (let i = 1; i <= n; i++) at(from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n)
}

export type Trail = { t: number; x: number; y: number }[]

/** Let go of while moving, a page glides on and comes to rest. `frame` holds what to cancel to stop it. */
export function glide(scroll: HTMLElement, trail: Trail, at: number, frame: { current: number }): void {
  const end = trail.at(-1)
  const start = end && trail.find((p) => end.t - p.t < 90)
  if (!end || !start || end.t - start.t < 8 || at - end.t > 60 || calm()) return
  let [vx, vy] = [(end.x - start.x) / (end.t - start.t), (end.y - start.y) / (end.t - start.t)]
  let [x, y, last] = [scroll.scrollLeft, scroll.scrollTop, performance.now()]
  const step = (now: number) => {
    const dt = Math.min(40, Math.max(0, now - last))
    last = now
    scroll.scrollLeft = x -= vx * dt
    scroll.scrollTop = y -= vy * dt
    const slow = Math.exp(-dt / 325)
    vx *= slow
    vy *= slow
    if (Math.hypot(vx, vy) > 0.02) frame.current = requestAnimationFrame(step)
  }
  frame.current = requestAnimationFrame(step)
}
