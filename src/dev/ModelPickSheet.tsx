// The model dropdown on its own, in a made-up chat box (dev server: /?gallery=modelpick, with the new design on and
// Advanced: the preview mock answers GET /models). The composer that will hold it is built on another branch; this is
// where the dropdown can be looked at and its width measured: the row below is the box's control row, and the dropdown's
// button must not move anything when its choice changes. Nothing is sent. Add &basic to see Basic (nothing shows).
import { useState } from 'react'
import { Paperclip, Send } from 'lucide-react'
import { Button } from '../design/Button.tsx'
import { ModelPick } from '../next/work/ModelPick.tsx'
import { useModelChoice } from '../next/work/useModelChoice.ts'

export function ModelPickSheet() {
  const model = useModelChoice('acme/app#42')
  const [text, setText] = useState('')
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-8">
      <h1 className="text-title font-semibold text-fg-1">Model dropdown</h1>
      <div className="card space-y-2 p-3" id="box">
        <textarea
          aria-label="Message"
          className="min-h-16 w-full resize-none bg-transparent text-body text-fg-1 outline-none"
          placeholder="Say something to the agent"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex items-center gap-2" id="controls">
          <Button variant="ghost" size="sm" icon={Paperclip} label="Attach" />
          <ModelPick model={model} work="revise" repo="acme/app" keys="m" />
          <span className="flex-1" />
          <Button variant="primary" size="sm" icon={Send}>
            Send
          </Button>
        </div>
      </div>
      <p className="text-small text-fg-3">
        The request field for this choice:{' '}
        <code id="body">{model.body ? JSON.stringify(model.body) : 'none (Auto)'}</code>
      </p>
    </div>
  )
}
