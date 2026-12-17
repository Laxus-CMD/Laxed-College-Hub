import type Katex from 'katex'

let loading: Promise<typeof Katex> | null = null
let ready: typeof Katex | null = null

/** The equation renderer is about as big as the editor, so it only loads when a note has an equation. */
export function loadMath(): Promise<typeof Katex> {
  loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(
    ([m]) => (ready = m.default),
    (err: unknown) => {
      loading = null
      throw err
    },
  )
  return loading
}

/** Draws an equation. Until the renderer is here, or if it cannot load, the equation's own text shows. */
export function drawMath(el: HTMLElement, tex: string, display: boolean, done?: () => void): void {
  const draw = (k: typeof Katex) => {
    try {
      // `trust` off: an equation can never make a link, load a picture or add HTML.
      k.render(tex, el, { displayMode: display, throwOnError: true, trust: false, strict: false, maxSize: 20, maxExpand: 500, output: 'htmlAndMathml' })
    } catch (err) {
      el.textContent = tex
      el.classList.add('nt-math-bad')
      el.title = err instanceof Error ? err.message.replace(/^KaTeX parse error: /, '') : 'This equation cannot be read.'
    }
  }
  if (ready) return draw(ready)
  el.textContent = tex
  loadMath().then(
    (k) => {
      draw(k)
      done?.()
    },
    () => {},
  )
}
