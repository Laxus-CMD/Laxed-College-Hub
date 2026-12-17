/**
 * The way back: built with VITE_NOTEBOOK_CLASSIC=true, the app shows the separate Notes and Library pages
 * from before the Notebook. Both read the same data, so switching either way loses nothing.
 */
export const CLASSIC_NOTES: boolean = import.meta.env.VITE_NOTEBOOK_CLASSIC === 'true'
