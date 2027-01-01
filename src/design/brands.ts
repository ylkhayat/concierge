// Which company a connector's name means, and the paint its mark takes. Pure (brands.test.ts); Brand.tsx draws them.

/** The mark's own colour; none for one that is black or nearly: it takes the text colour, or dark mode hides it. */
export const paintOf = (hex: string) =>
  Math.max(...[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))) < 0x70 ? undefined : `#${hex}`

/** "Google Drive", "google-drive-2" and "linear-server" are googledrive and linear: the company whose whole name starts it. */
export function brandSlug(name: string, slugs: string[]): string | undefined {
  const words = name.toLowerCase().split(/[^a-z0-9]+/)
  return words.map((_, i) => words.slice(0, i + 1).join('')).findLast((s) => slugs.includes(s))
}
