import { lazy, StrictMode, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from './query.ts'
import '@fontsource-variable/inter/opsz.css' // Inter 4, variable weight and optical size (its Display cut for big text)
import './index.css'
import './slowUi.ts' // the page's slow moments, into the server's log
import { Caught } from './ui/Caught.tsx'
import { designNow } from './lib.ts'

// super-wide screens: everything scales up gently, as if the window were ~2400px wide (at most 1.4×).
// Viewport units grow with zoom, so full-height and full-width sizes divide by --z (see index.css and the h-/w- calcs).
// Settings → Interface size can fix it instead ('ui-scale' in this browser: 'auto' or a factor like '1.15').
const fit = () => {
  let pick = 'auto'
  try {
    pick = localStorage.getItem('ui-scale') ?? 'auto'
  } catch {
    /* private window */
  }
  // the new design answers width with its own arrangement (a labelled sidebar and a wider list from 1700px): it is
  // never zoomed for width, only by the explicit choice
  const z =
    pick !== 'auto' && Number(pick) > 0
      ? Number(pick)
      : designNow() === 'next'
        ? 1
        : Math.min(1.4, Math.max(1, Math.round((innerWidth / 2400) * 20) / 20))
  document.documentElement.style.zoom = String(z)
  document.documentElement.style.setProperty('--z', String(z))
}
fit()
addEventListener('resize', fit)

// a phone gets its own app (MobileApp): tabs, lists that scroll as a page, bottom sheets. ?desktop=1 asks for the
// full desktop one anyway (kept for the tab)
// (also a phone on its side: wide enough for the desktop app, but 390px tall, where its rail and list left no room)
// (the new design answers from 700px with its own mid arrangement: its phone app starts under 700px)
const PHONE =
  designNow() === 'next'
    ? '(max-width: 699px), (max-height: 500px) and (pointer: coarse)'
    : '(max-width: 767px), (max-height: 500px) and (pointer: coarse)'
try {
  if (new URLSearchParams(location.search).has('desktop')) sessionStorage.setItem('desktop', '1')
} catch {
  /* private window */
}
const wantsDesktop = () => {
  try {
    return sessionStorage.getItem('desktop') === '1'
  } catch {
    return false
  }
}
// a phone loads the phone's app and a desktop the desktop's: neither carries the other
const App = lazy(() => import('./App.tsx').then((m) => ({ default: m.App })))
// the new design (src/next), behind its switch (lib.ts designNow): the desktop's only, the phone's app is the same in both
const NextApp = lazy(() => import('./next/NextApp.tsx').then((m) => ({ default: m.NextApp })))
const MobileApp = lazy(() => import('./mobile/MobileApp.tsx').then((m) => ({ default: m.MobileApp })))
function Root() {
  const [phone, setPhone] = useState(() => matchMedia(PHONE).matches && !wantsDesktop())
  useEffect(() => {
    const m = matchMedia(PHONE)
    const f = () => setPhone(m.matches && !wantsDesktop())
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return (
    <Caught what="Concierge">
      <Suspense fallback={null}>{phone ? <MobileApp /> : designNow() === 'next' ? <NextApp /> : <App />}</Suspense>
    </Caught>
  )
}

// the dev server's gallery of parts (src/dev/Gallery.tsx): never in a build
const gallery = import.meta.env.DEV && new URLSearchParams(location.search).has('gallery')
const Gallery = !gallery
  ? undefined
  : new URLSearchParams(location.search).get('gallery') === 'design'
    ? (await import('./dev/DesignSheet.tsx')).DesignSheet
    : new URLSearchParams(location.search).get('gallery') === 'kit'
      ? (await import('./dev/NextKit.tsx')).NextKit
      : new URLSearchParams(location.search).get('gallery') === 'feedback'
        ? (await import('./dev/Feedback.tsx')).Feedback
        : new URLSearchParams(location.search).get('gallery') === 'modelpick'
          ? (await import('./dev/ModelPickSheet.tsx')).ModelPickSheet
          : new URLSearchParams(location.search).get('gallery') === 'stacks'
            ? (await import('./dev/StackSheet.tsx')).StackSheet
            : (await import('./dev/Gallery.tsx')).Gallery
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>{Gallery ? <Gallery /> : <Root />}</QueryClientProvider>
  </StrictMode>,
)
