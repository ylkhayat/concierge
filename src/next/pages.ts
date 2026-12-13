// The two work pages the new shell opens, said once: the contract between the shell (src/next/shell) and the pages
// (src/next/work). Today they are the pages the old shell opens; when the new ones have landed, this file is the only
// thing that changes:
//   export { NextPrThread as PrPage, NextTicketThread as TicketPage } from './work/index.ts'
//   export const OWN_BACK = 'always'
export { PrThread as PrPage } from '../thread/PrThread.tsx'
export { TicketThread as TicketPage } from '../thread/TicketThread.tsx'

/**
 * When a page shows its own way back to the list. The shell hands every page `onBack`; today's pages show their back
 * button only in a window under 1024px ('lg'), so the shell adds its own back bar when the list is not beside the page
 * in a wider window. Pages that show their back whenever they are given one say 'always', and the shell adds nothing.
 */
export const OWN_BACK: 'lg' | 'always' = 'lg'
