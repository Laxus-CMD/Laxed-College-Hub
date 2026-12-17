/**
 * Words still in an editor that have not reached the store: at most a second of typing. Whoever is about
 * to replace or put away the store's notes asks for them first, so they end up in the note they were typed in.
 */
const editors = new Set<() => void>()

/** Registers an open editor's "save now". Returns how to leave. */
export function onFlush(save: () => void): () => void {
  editors.add(save)
  return () => void editors.delete(save)
}

export function flushEditors(): void {
  for (const save of [...editors]) save()
}
