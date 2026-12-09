import { expect, test } from 'vitest'
import { initialState } from './initialState'
import { normalizeNetworkAgent } from './normalize'

// The repair of the install step's own fields. For now that is the data region, which no setup has
// picked until the customer chooses one.

test('no region is picked in a new setup', () => {
  expect(initialState().install.region).toBeNull()
})

test.each(['US', 'US FedRAMP', 'EU', 'JP'])('a saved region %s is kept', (region) => {
  expect(normalizeNetworkAgent({ install: { region } }, initialState()).install.region).toBe(region)
})

test('any other saved region loads as none picked', () => {
  expect(normalizeNetworkAgent({ install: { region: 'Mars' } }, initialState()).install.region).toBeNull()
})
