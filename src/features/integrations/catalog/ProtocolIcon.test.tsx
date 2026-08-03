import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ProtocolIcon } from './ProtocolIcon'

test('renders an svg for each known protocol type', () => {
  for (const type of ['snmp-metrics', 'netflow-logs', 'syslogs']) {
    const { container } = render(<ProtocolIcon type={type} />)
    expect(container.querySelector('svg')).toBeInTheDocument()
  }
})

test('renders nothing for an unknown type', () => {
  const { container } = render(<ProtocolIcon type="unknown" />)
  expect(container.querySelector('svg')).not.toBeInTheDocument()
})
