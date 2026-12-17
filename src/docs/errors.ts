/** A message a student can act on, for whatever went wrong while saving on this device. */
export function describeError(err: unknown): string {
  const name = (err as { name?: string } | null)?.name
  if (name === 'QuotaExceededError') return 'This device is out of storage space. Free some space or download a backup, then try again.'
  if (name === 'InvalidStateError' || name === 'TransactionInactiveError') return 'This notebook was closed by the browser. Reload the page to keep writing.'
  if (name === 'VersionError') return 'This notebook was saved by a newer version of College Hub. Reload to update.'
  if (name === 'AbortError') return 'The browser stopped the save. Nothing was lost; try again.'
  if (err instanceof Error && err.message) return err.message
  return 'The change could not be saved.'
}
