// Stands in for node:fs: the mock only reads fixture files it has no need of here (the real Storybook captures).
export const existsSync = () => false
export const readFileSync = () => {
  throw new Error('no files in the demo')
}
export default { existsSync, readFileSync }
