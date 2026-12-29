// What a stream sends, read as text. A stream hands over bytes in chunks cut wherever the pipe or the network cut them,
// and a character of several bytes (an ellipsis, an em dash, an emoji, Arabic) may lie across two. Joined as strings one
// chunk at a time (`s += chunk`, `chunk.toString()`), each half became U+FFFD: in what an agent wrote, and in the state one
// machine took from another, which then never was the state that machine holds. So a chunk is never made a string by
// itself: one decoder per stream keeps the bytes of a cut character until the rest of it comes.
import { StringDecoder } from 'node:string_decoder'

/** A reader for ONE stream: each chunk in, the text that is whole so far out (a cut character comes with the next). */
export function asText(): (chunk: Buffer | string) => string {
  const d = new StringDecoder('utf8')
  return (chunk) => (typeof chunk === 'string' ? chunk : d.write(chunk))
}

/** A stream's chunks as text, to `f`: in place of `.on('data', …)` wherever what is read is words. */
export function onText(
  stream: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown },
  f: (text: string) => void,
): void {
  const read = asText()
  stream.on('data', (chunk) => f(read(chunk)))
}
