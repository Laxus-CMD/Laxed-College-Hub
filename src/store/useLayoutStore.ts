import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { persistStorage } from '@/lib/storage'

/** Where this browser keeps how the desktop layout is arranged. Separate from the theme and from the student's data. */
export const LAYOUT_STORAGE_KEY = 'college-hub.layout'

interface LayoutState {
  /** Desktop only: the sidebar as a narrow rail of icons. Phones and tablets use the bottom bar and ignore this. */
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
}

export const useLayoutStore = create<LayoutState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
    }),
    {
      name: LAYOUT_STORAGE_KEY,
      version: 1,
      storage: persistStorage,
      partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed }),
      merge: (saved, current) => ({ ...current, sidebarCollapsed: (saved as { sidebarCollapsed?: unknown } | null)?.sidebarCollapsed === true }),
    },
  ),
)
