// The segmented switch under its older name: it moved to the kit (src/design/Segmented.tsx), and every screen that
// imports `Tabs` from here gets the same component. New code imports `Segmented` from the kit; a page's panes are a
// `TabBar` (src/design/TabBar.tsx).
export { Segmented as Tabs, type SegmentedOption as TabOption } from '../design/Segmented.tsx'
