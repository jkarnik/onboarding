import { initialState } from '../data/networkAgentStore'
import { FIRST_MACHINE, SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import type { MonitorState, NetworkAgentState } from '../types'
import { skipDiscovery, startDiscovery } from './discovery'
import { addMachine } from './machines'
import { fillSampleMonitor, setNeverScanText, setTargetsText } from './monitor'
import { triggerScheduledDiscovery } from './scheduled'
import { startSetup } from './setup'
import { advance } from './simulation'

// States and small helpers that several tests of the logic build the same way, kept here once. Only
// tests import this module, and nothing in the app does. It is not a test itself, so the test runner
// does not pick it up.

// The ids of a list of devices, in the order of the list.
export const idsOf = (devices: ReadonlyArray<{ id: string }>): string[] => devices.map(({ id }) => id)

// Ticks the whole demo until a tick changes nothing. The cap is for a demo that never settles, which
// fails the test and does not hang it.
export function settle(s: NetworkAgentState): NetworkAgentState {
  let now = s
  for (let i = 0; i < 500; i++) {
    const next = advance(now)
    if (next === now) return now
    now = next
  }
  throw new Error('the demo never settled')
}

// The ids of the 14 devices the scheduled discovery finds, by the group they come in: 9 switches in
// data center 2, 3 access points at the HQ and 2 Linkwave routers in a range of their own.
export const DC_IDS = SCHEDULED_DEVICE_IDS.slice(0, 9)
export const HQ_IDS = SCHEDULED_DEVICE_IDS.slice(9, 12)
export const LINKWAVE_IDS = SCHEDULED_DEVICE_IDS.slice(12)

// The state with the customer's decisions about some of the 14 laid in, by device id.
export function decided(
  s: NetworkAgentState,
  decisions: Record<string, 'added' | 'ignored'>,
): NetworkAgentState {
  return { ...s, scheduled: { ...s.scheduled, decisions } }
}

// What a demo whose monitoring has started has over one that has not: the status is live, and the
// go-live part says Start monitoring was pressed. No machine has joined, so no collector is placed.
// A scan of other ranges may leave no collector to start, and pressing Start needs one, so the tests
// that scan other ranges set the start by hand, with this. A start made by hand keeps no baseline, as
// in a save made before there was one.
export const MONITORING_STARTED = {
  status: 'live' as const,
  golive: { started: true, collectors: {}, baseline: null },
}

// A demo whose monitoring has started and whose first discovery has run to its end over the given
// ranges, less the never-scan list: the sample's three /16 ranges unless others are given. Its
// baseline is the snapshot of that discovery, as the real start keeps it.
export function liveOver(targetsText = SAMPLE_TARGETS_TEXT, neverScanText = ''): NetworkAgentState {
  const ready = fillSampleMonitor(startSetup(initialState()))
  const configured = setNeverScanText(setTargetsText(ready, targetsText), neverScanText)
  const discovered = skipDiscovery(startDiscovery(configured))
  const golive = { ...MONITORING_STARTED.golive, baseline: discovered.discovery.snapshot }
  return { ...discovered, ...MONITORING_STARTED, golive }
}

// The state after the trigger: the scheduled discovery has found its 14 devices, and nobody has
// decided about any of them yet.
export const eventFound = (): NetworkAgentState => triggerScheduledDiscovery(liveOver())

// The same demo with `more` machines joined beside the ones it has.
export function withMachines(state: NetworkAgentState, more: number): NetworkAgentState {
  let grown = state
  for (let i = 0; i < more; i++) grown = addMachine(grown)
  return grown
}

// A live demo (monitoring started, discovery done) with exactly `machines` machines joined, the
// first being the agent's own. No tick has run yet, so no collector has come up.
export function joined(live: NetworkAgentState, machines: number): NetworkAgentState {
  return withMachines({ ...live, machines: [{ ...FIRST_MACHINE }] }, machines - 1)
}

// The presenter's sample, live, on `machines` machines and ticked until every collector that has a
// machine is running. Three machines share its 12 collectors 3 / 5 / 4, because the first one also
// runs the listeners and so holds fewer. `monitor` changes what step 2 said.
export function running(machines = 3, monitor: Partial<MonitorState> = {}): NetworkAgentState {
  const live = liveOver()
  return settle(joined({ ...live, monitor: { ...live.monitor, ...monitor } }, machines))
}

// The same demo with the new version on offer and `name` upgrading, from no ticks: the one machine
// that can't run collectors for a while. The rest of the upgrade part stays as it was. It is set by
// hand, and not by the Demo's offer and "Upgrade" (upgrade.ts), which need monitoring to have
// started, so this works on a demo that has not started too, and for a name that no machine has.
export function upgrading(s: NetworkAgentState, name: string): NetworkAgentState {
  return { ...s, upgrade: { ...s.upgrade, offered: true, current: name, ticks: 0 } }
}
