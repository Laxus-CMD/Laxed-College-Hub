/**
 * Downloads what this device has. The normal backup is preferred, because the app can import it again.
 * If the app's own code cannot read the data, everything College Hub saved in this browser is written out as it is.
 */
export async function downloadLocalBackup(): Promise<'backup' | 'raw'> {
  try {
    const [{ readStores }, { downloadBackup }] = await Promise.all([import('@/sync/doc'), import('@/sync/deviceData')])
    downloadBackup(readStores())
    return 'backup'
  } catch {
    const saved: Record<string, string> = {}
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key?.startsWith('college-hub.') && key !== 'college-hub.auth') saved[key] = localStorage.getItem(key) ?? ''
      }
    } catch {
      /* storage unreadable: an empty file says so */
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'college-hub-raw', savedAt: new Date().toISOString(), saved }, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `college-hub-raw-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return 'raw'
  }
}
