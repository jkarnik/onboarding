import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import {
  NETWORK_AGENT_KEY, getState, initialState, resetNetworkAgent, subscribe, updateState, useNetworkAgent,
} from './networkAgentStore'
import { ACCOUNTS, FIRST_MACHINE, MASKED_JOIN_TOKEN, installCommand } from './sampleData'
import type { NetworkAgentState } from '../types'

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

// Saves `json` straight to storage, the way an older version or a hand edit would, and loads it.
// updateState can't stand in for this: it keeps what it saves as it is, so nothing is repaired.
function loadSaved(json: string): NetworkAgentState {
  localStorage.setItem(NETWORK_AGENT_KEY, json)
  return getState()
}

test('repairs wrong-shaped slices', () => {
  const defaults = initialState()

  expect(loadSaved('{"status":"setup","machines":null}')).toEqual({
    ...defaults, status: 'setup', machines: [],
  })
  expect(loadSaved('{"status":"bogus"}').status).toBe('empty')
  expect(loadSaved('{"status":"setup","currentStep":"nope"}')).toMatchObject({
    status: 'setup', currentStep: 'install',
  })
  expect(loadSaved('{"install":null}').install).toEqual(defaults.install)
  expect(loadSaved('{"install":{"preflight":{"clock":"weird"}}}').install.preflight).toEqual({
    docker: 'pending', permissions: 'pending', outbound: 'pending',
    ports: 'pending', resources: 'pending', clock: 'pending',
  })
})

// typeof says an array is an object, and null is too, so a check on typeof alone lets them in. A
// normalizer that threw on one would cost the whole save, so the status beside them must survive.
test.each(['[]', '{}', '"x"', '5', 'true', 'null'])(
  'loads defaults for machines and install saved as %s',
  (value) => {
    const state = loadSaved(`{"status":"setup","machines":${value},"install":${value}}`)

    expect(state.status).toBe('setup')
    expect(state.machines).toEqual([])
    expect(state.install).toEqual(initialState().install)
  },
)

// A bad field must not cost the customer the good ones saved beside it: a normalizer that throws
// would drop the whole save, so each field is repaired on its own.
test('repairs a bad field without touching the good ones around it', () => {
  const state = loadSaved(JSON.stringify({
    status: 'bogus',
    currentStep: 'review',
    machines: [FIRST_MACHINE],
    install: {
      waitTicks: -1,
      preflight: { docker: 'pass', clock: 'weird' },
      clockRechecked: 'yes',
    },
  }))

  expect(state).toEqual({
    status: 'empty',
    currentStep: 'review',
    machines: [FIRST_MACHINE],
    install: {
      waitTicks: 0,
      preflight: { ...initialState().install.preflight, docker: 'pass' },
      clockRechecked: false,
    },
  })
})

test.each<[string, string]>([
  ['a negative number', '-1'],
  ['text', '"7"'],
  ['null', 'null'],
  ['infinity', '1e999'], // JSON.parse turns this into Infinity
])('loads waitTicks saved as %s as 0', (_name, value) => {
  expect(loadSaved(`{"install":{"waitTicks":${value}}}`).install.waitTicks).toBe(0)
})

const SECOND_MACHINE = { ...FIRST_MACHINE, name: 'nyc-netagent-02', status: 'offline' as const }

// JSON.stringify leaves out a key whose value is undefined, so those cases are machines missing a
// field.
test.each<[string, unknown]>([
  ['no name', { ...FIRST_MACHINE, name: undefined }],
  ['a number for its name', { ...FIRST_MACHINE, name: 7 }],
  ['no dockerVersion', { ...FIRST_MACHINE, dockerVersion: undefined }],
  ['a number for its dockerVersion', { ...FIRST_MACHINE, dockerVersion: 26.1 }],
  ['vcpu as text', { ...FIRST_MACHINE, vcpu: '4' }],
  ['memoryGb as null', { ...FIRST_MACHINE, memoryGb: null }],
  ['a status that is not connected or offline', { ...FIRST_MACHINE, status: 'broken' }],
  ['no status', { ...FIRST_MACHINE, status: undefined }],
  ['null in its place', null],
  ['text in its place', 'nyc-netagent-03'],
])('drops a machine with %s and keeps the rest', (_name, broken) => {
  const state = loadSaved(JSON.stringify({ machines: [FIRST_MACHINE, broken, SECOND_MACHINE] }))

  expect(state.machines).toEqual([FIRST_MACHINE, SECOND_MACHINE])
})

// Infinity and NaN turn into null the next time the state is saved, so a size that is not a
// finite number is not a size.
test('drops a machine whose size is not a finite number', () => {
  const infiniteMemory =
    '{"name":"a","vcpu":4,"memoryGb":1e999,"dockerVersion":"26.1","status":"connected"}'

  expect(loadSaved(`{"machines":[${infiniteMemory}]}`).machines).toEqual([])
})

// A save that is already valid has to come back as it went in. Between them these states hold
// every preflight status, a machine of each status and both values of clockRechecked.
test('keeps valid saved state as it is', () => {
  const midPreflight: NetworkAgentState = {
    status: 'setup',
    currentStep: 'install',
    machines: [FIRST_MACHINE],
    install: {
      waitTicks: 12,
      preflight: {
        docker: 'pass', permissions: 'pass', outbound: 'running',
        ports: 'pending', resources: 'pending', clock: 'pending',
      },
      clockRechecked: false,
    },
  }
  const clockWarning: NetworkAgentState = {
    status: 'setup',
    currentStep: 'monitor',
    machines: [FIRST_MACHINE, SECOND_MACHINE],
    install: {
      waitTicks: 12,
      preflight: {
        docker: 'pass', permissions: 'pass', outbound: 'pass',
        ports: 'pass', resources: 'pass', clock: 'warn',
      },
      clockRechecked: false,
    },
  }
  const rechecking: NetworkAgentState = {
    ...clockWarning,
    install: {
      ...clockWarning.install,
      preflight: { ...clockWarning.install.preflight, clock: 'running' },
      clockRechecked: true,
    },
  }

  for (const saved of [midPreflight, clockWarning, rechecking]) {
    expect(loadSaved(JSON.stringify(saved))).toEqual(saved)
  }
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
