// Stack: its children one under the other, a step of the scale between them. The gap is the Stack's; what is put
// in it carries no margin of its own, so the same part stands in any Stack.
import { attrs, type LayoutProps } from './gap.ts'
import './layout.css'

export function Stack({ as: As = 'div', gap = 0, align, justify, className = '', children, ...rest }: LayoutProps) {
  return (
    <As {...rest} {...attrs({ gap, align, justify })} className={`l-stack ${className}`}>
      {children}
    </As>
  )
}
