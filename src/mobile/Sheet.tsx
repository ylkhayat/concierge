import { useState, type ReactNode } from 'react'
import { Sheet as Kit } from '../design/Dialog.tsx'

/**
 * A bottom sheet on a phone: the kit's Sheet (design/Dialog.tsx: the browser's modal dialog, the page behind inert,
 * Back closes the innermost, a pull down closes it), mounted by the caller while it is wanted. It leaves with its exit
 * before `onClose` unmounts it. `tall`: always nearly the full height (a reader), else as tall as its content.
 */
// clear of the home bar: the kit's sheet ends at the screen's edge
const home = { paddingBottom: 'env(safe-area-inset-bottom)' }

export function Sheet({
  onClose,
  title,
  children,
  tall,
  footer,
}: {
  onClose: () => void
  title?: ReactNode
  children: ReactNode
  tall?: boolean
  footer?: ReactNode
}) {
  const [open, setOpen] = useState(true)
  return (
    <Kit
      open={open}
      back
      tall={tall}
      title={title ?? ''}
      onClose={() => {
        setOpen(false)
        setTimeout(onClose, 220)
      }}
      footer={
        footer ? (
          <div className="w-full" style={home}>
            {footer}
          </div>
        ) : undefined
      }
    >
      {children}
      {!footer && <div style={home} />}
    </Kit>
  )
}
