import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { CatalogVendorLogo } from './CatalogVendorLogo'

test('renders an image with the vendor name as alt text', () => {
  render(<CatalogVendorLogo src="/logos/juniper-mist.svg" name="Juniper Mist" />)
  const img = screen.getByRole('img', { name: 'Juniper Mist' })
  expect(img).toHaveAttribute('src', '/logos/juniper-mist.svg')
})
