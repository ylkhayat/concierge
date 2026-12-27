// One plain line (a title, a question somebody typed) with its `code` drawn as code: no other Markdown is read, so it
// stays one line and nothing in it becomes a link. Prose is the app's Markdown part (components/Md.tsx).
import { Fragment } from 'react'
import { codeWords } from './codeWords.ts'

export const Coded = ({ text }: { text: string }) => (
  <>
    {codeWords(text).map((p, i) =>
      p.code ? (
        <code key={i} className="code-word">
          {p.text}
        </code>
      ) : (
        <Fragment key={i}>{p.text}</Fragment>
      ),
    )}
  </>
)
