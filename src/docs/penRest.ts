/**
 * Puts work off until the pen rests, so the next letter never begins while the app is busy with the last one. Each call
 * starts the wait again, but never past `most`: after that it runs as soon as it can. Out of sight there is no waiting at
 * all: a tablet may stop the app at any moment.
 */
export class PenRest {
  private timer = 0
  private since = 0
  private readonly wait: number
  private readonly most: number

  constructor(wait: number, most = 4000) {
    this.wait = wait
    this.most = most
  }

  get waiting(): boolean {
    return this.timer !== 0
  }

  later(run: () => void, busy: () => boolean): void {
    if (document.visibilityState === 'hidden') {
      this.cancel()
      return run()
    }
    const now = performance.now()
    if (!this.timer) this.since = now
    window.clearTimeout(this.timer)
    const go = () => {
      if (busy() && performance.now() - this.since < this.most) {
        this.timer = window.setTimeout(go, 60)
        return
      }
      this.timer = 0
      run()
    }
    this.timer = window.setTimeout(go, Math.max(0, Math.min(this.wait, this.since + this.most - now)))
  }

  cancel(): void {
    window.clearTimeout(this.timer)
    this.timer = 0
  }
}
