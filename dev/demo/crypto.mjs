// Stands in for node:crypto: the skill checks hash a text only to tell it from another, so a plain 64-bit FNV-1a does.
export const createHash = () => {
  let h = 0xcbf29ce484222325n
  const hash = {
    update(text) {
      for (const b of new TextEncoder().encode(text)) h = BigInt.asUintN(64, (h ^ BigInt(b)) * 0x100000001b3n)
      return hash
    },
    digest: () => h.toString(16).padStart(16, '0'),
  }
  return hash
}
export const randomUUID = () => crypto.randomUUID()
