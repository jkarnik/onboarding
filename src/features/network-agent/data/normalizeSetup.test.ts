import { expect, test } from 'vitest'
import { initialState } from './initialState'
import { normalizeNetworkAgent, SETUP_MODES } from './normalize'

// The repair of the setup's own fields, the ones that sit beside its slices and not inside one. For
// now that is the mode, simple or advanced, which says how much of the setup the customer is shown.

test('a new setup is simple', () => {
  expect(initialState().mode).toBe('simple')
})

test('a save without a mode loads as advanced, so nothing set up before is hidden', () => {
  expect(normalizeNetworkAgent({}, initialState()).mode).toBe('advanced')
  expect(normalizeNetworkAgent({ mode: 'expert' }, initialState()).mode).toBe('advanced')
})

test('a saved mode is kept', () => {
  expect(normalizeNetworkAgent({ mode: 'simple' }, initialState()).mode).toBe('simple')
  expect(normalizeNetworkAgent({ mode: 'advanced' }, initialState()).mode).toBe('advanced')
})

test('the modes are simple and advanced, in that order', () => {
  expect(SETUP_MODES).toEqual(['simple', 'advanced'])
})
