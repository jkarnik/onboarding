import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'

const STYLES = {
  primary: { background: 'var(--blue)', color: '#fff', border: '1px solid var(--blue)' },
  ghost: { background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)' },
  danger: { background: 'var(--red)', color: '#fff', border: '1px solid var(--red)' },
  // The answer that is picked in a row of choices: outlined and bold rather than filled, so it
  // reads as chosen without competing with the one solid primary button on the screen.
  selected: { background: 'transparent', color: 'var(--text)', border: '2px solid var(--blue)', fontWeight: 700 },
} as const

// What every look has alike: the room around the words and the rounded corners.
const BOX = { padding: '8px 14px', borderRadius: 'var(--radius)' } as const

// The sizes a button can be besides its usual one: less room around smaller words, for a button
// in the row of a table, where the usual room would make that row taller than the rows without one.
// Only the room and the words change. The colours, border and corners stay the look's own.
const SIZES = { small: { padding: '2px 8px', fontSize: 12 } } as const

export type ButtonVariant = keyof typeof STYLES
export type ButtonSize = keyof typeof SIZES

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  children: ReactNode
}

// The look of a button for a link that stands in for one, such as the link that takes the place of a
// button once it has been used. It has the colours and border of the variant and the button's room
// around the words and corners, taken from the same values as Button, so the two cannot drift apart.
// It adds only what a link needs to be a box in the line with no underline.
export function buttonLinkStyle(variant: ButtonVariant = 'primary'): CSSProperties {
  return { ...STYLES[variant], ...BOX, display: 'inline-block', textDecoration: 'none' }
}

// A button in one of the looks above, primary unless it says otherwise, and in the usual size
// unless it says it is small. It dims when it is off. A button that has to keep the focus while it
// is off is marked aria-disabled and not disabled, because the disabled attribute takes the focus
// away, and it dims all the same.
export function Button({ variant = 'primary', size, children, disabled, ...rest }: Props) {
  const ariaDisabled = rest['aria-disabled']
  const off = disabled || ariaDisabled === true || ariaDisabled === 'true'
  return (
    <button
      {...rest}
      disabled={disabled}
      style={{
        ...STYLES[variant],
        ...BOX,
        ...(size === undefined ? null : SIZES[size]),
        opacity: off ? 0.5 : 1,
      }}
    >
      {children}
    </button>
  )
}
