import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import {
  NETWORK_AGENT_KEY, getState, initialState, resetNetworkAgent, subscribe, updateState, useNetworkAgent,
} from './networkAgentStore'
import { ACCOUNTS, MASKED_JOIN_TOKEN, installCommand } from './sampleData'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

test('starts empty', () => {
  expect(getState()).toEqual(initialState())
})

test('initialState is empty, on the install step, with every check pending', () => {
  expect(initialState()).toEqual({
    status: 'empty',
    currentStep: 'install',
    machines: [],
    install: {
      waitTicks: 0,
      preflight: {
        docker: 'pending', permissions: 'pending', outbound: 'pending',
        ports: 'pending', resources: 'pending', clock: 'pending',
      },
      clockRechecked: false,
    },
  })
})

test('updateState persists and notifies once; returning the same state is a no-op', () => {
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)
  const setItem = vi.spyOn(Storage.prototype, 'setItem')

  updateState((s) => ({ ...s, status: 'setup' }))
  expect(listener).toHaveBeenCalledTimes(1)
  expect(setItem).toHaveBeenCalledTimes(1)
  expect(getState().status).toBe('setup')
  expect(JSON.parse(localStorage.getItem(NETWORK_AGENT_KEY) ?? '{}').status).toBe('setup')

  updateState((s) => s)
  expect(listener).toHaveBeenCalledTimes(1)
  expect(setItem).toHaveBeenCalledTimes(1)

  unsubscribe()
  updateState((s) => ({ ...s, currentStep: 'monitor' }))
  expect(listener).toHaveBeenCalledTimes(1)
})

test('loads defaults for corrupt or partial saved state', () => {
  localStorage.setItem(NETWORK_AGENT_KEY, '{not json')
  expect(getState()).toEqual(initialState())

  for (const notAnObject of ['null', '[]', '42', '"setup"']) {
    localStorage.setItem(NETWORK_AGENT_KEY, notAnObject)
    expect(getState()).toEqual(initialState())
  }

  localStorage.setItem(NETWORK_AGENT_KEY, '{"status":"setup"}')
  expect(getState().status).toBe('setup')
  expect(getState().install.waitTicks).toBe(0)
})

test('getState returns the same object until the saved state changes', () => {
  const first = getState()
  expect(getState()).toBe(first)

  updateState((s) => ({ ...s, status: 'setup' }))
  const second = getState()
  expect(second).not.toBe(first)
  expect(getState()).toBe(second)

  localStorage.setItem(NETWORK_AGENT_KEY, '{"status":"live"}')
  const third = getState()
  expect(third).not.toBe(second)
  expect(third.status).toBe('live')
  expect(getState()).toBe(third)
})

test('resetNetworkAgent clears the key and notifies', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)

  resetNetworkAgent()

  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
  expect(listener).toHaveBeenCalledTimes(1)
  expect(getState()).toEqual(initialState())
  unsubscribe()
})

test('useNetworkAgent re-renders on updates', () => {
  const { result } = renderHook(() => useNetworkAgent())
  expect(result.current.status).toBe('empty')

  act(() => updateState((s) => ({ ...s, status: 'setup' })))
  expect(result.current.status).toBe('setup')

  const before = result.current
  act(() => updateState((s) => s))
  expect(result.current).toBe(before)

  act(() => resetNetworkAgent())
  expect(result.current.status).toBe('empty')
})

test('installCommand builds the three-line docker run command', () => {
  expect(installCommand('nrjt-acme-7f3a91c2e8d4')).toBe([
    'docker run -d --name nr-network-agent --restart unless-stopped \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock \\',
    '  -e NR_JOIN_TOKEN=nrjt-acme-7f3a91c2e8d4 newrelic/network-agent:latest',
  ].join('\n'))
})

test('sample data uses an en dash in account names and eight bullets in the masked token', () => {
  const enDash = String.fromCodePoint(0x2013)
  const bullet = String.fromCodePoint(0x2022)
  expect(ACCOUNTS).toEqual([`Acme Retail ${enDash} Production`, `Acme Retail ${enDash} Staging`])
  expect(MASKED_JOIN_TOKEN).toBe(`nrjt-${bullet.repeat(8)}`)
})
