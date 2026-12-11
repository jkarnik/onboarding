import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import { devicesPolledBy, deviceStatusCounts } from '../logic/deviceStatus'
import { failMachine } from '../logic/failover'
import { monitoredLoads } from '../logic/load'
import { setOfflineAfter } from '../logic/polling'
import { live } from '../logic/testStates'
import { formatCount } from '../logic/targets'
import type { NetworkAgentState } from '../types'
import { DevicesLine } from './DevicesLine'

beforeEach(() => localStorage.clear())

// The sample's 10,412 devices, built on first use and shared: building it takes seconds and no test
// changes a state in place.
let built: NetworkAgentState | undefined
function lived(): NetworkAgentState {
  if (built === undefined) built = live()
  return built
}

// The state with the 32 first devices the setup polls with SNMP down: they answer nothing.
function with32Offline(): NetworkAgentState {
  const s = lived()
  const down = monitoredLoads(s).filter(({ mode }) => mode === 'snmp').slice(0, 32)
  return { ...s, devices: { ...s.devices, offline: down.map(({ device }) => device.id) } }
}

const REST = 'online or offline comes from ping, offline after 3 missed pings in a row'

test('the line counts the devices, the online and the offline, and says where the status comes from', () => {
  updateState(with32Offline)
  render(<DevicesLine />)

  expect(screen.getByText(`10,412 devices · 10,380 online · 32 offline · ${REST}`)).toBeInTheDocument()
})

test('with no device offline the line says 0 offline', () => {
  updateState(lived)
  render(<DevicesLine />)

  expect(screen.getByText(`10,412 devices · 10,412 online · 0 offline · ${REST}`)).toBeInTheDocument()
})

test("the line names the setup's count of missed pings, and follows a change to it", () => {
  updateState(() => setOfflineAfter(with32Offline(), 5))
  render(<DevicesLine />)

  expect(screen.getByText(
    '10,412 devices · 10,380 online · 32 offline · online or offline comes from ping, ' +
    'offline after 5 missed pings in a row',
  )).toBeInTheDocument()

  act(() => updateState((s) => setOfflineAfter(s, 1)))

  expect(screen.getByText(/offline after 1 missed ping in a row$/)).toBeInTheDocument()
})

// A failed machine's devices are unknown until another machine takes its work over, and the unknown
// count stands before the words about ping, and is there only while some are.
test('the unknown devices have a count of their own, before the words about ping', () => {
  const s = live({ failover: false })
  const name = s.fleet.roles.snmp[0]
  const failed = failMachine(s, name)
  const unknown = devicesPolledBy(s, name).length
  expect(unknown).toBeGreaterThan(0)
  const counts = deviceStatusCounts(failed)
  expect(counts.unknown).toBe(unknown)
  updateState(() => failed)
  render(<DevicesLine />)

  expect(screen.getByText(
    `10,412 devices · ${formatCount(counts.online)} online · ${counts.offline} offline · ` +
    `${formatCount(unknown)} unknown · ${REST}`,
  )).toBeInTheDocument()
})

test('without unknown devices the line has no unknown', () => {
  updateState(lived)
  render(<DevicesLine />)

  expect(screen.queryByText(/unknown/)).not.toBeInTheDocument()
})
