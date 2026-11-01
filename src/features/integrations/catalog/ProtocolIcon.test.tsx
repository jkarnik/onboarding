import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ProtocolIcon } from './ProtocolIcon'

test('renders an svg for the Network Agent', () => {
  const { container } = render(<ProtocolIcon type="network-agent" />)
  expect(container.querySelector('svg')).toBeInTheDocument()
})

test('renders nothing for an unknown type', () => {
  const { container } = render(<ProtocolIcon type="unknown" />)
  expect(container.querySelector('svg')).not.toBeInTheDocument()
})
