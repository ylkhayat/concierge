/** Up to two initials of a name: "Ada Lovelace" is AL, "octocat" is O, "ada-l" is AL. */
export const initialsOf = (name: string) =>
  name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
