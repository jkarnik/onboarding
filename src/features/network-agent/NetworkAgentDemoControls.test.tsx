import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TestRouter } from '../../test/router'
import type { DemoSection } from '../../app/types'
import { DemoControls } from '../../components/DemoControls/DemoControls'
import { ACME_SITES } from '../../sample/acmeRetail'
import { initialAccount } from './data/initialState'
import {
  NETWORK_AGENT_KEY, getAccount, getState, initialState, resetNetworkAgent, updateAccount,
  updateState,
} from './data/networkAgentStore'
import type { DraftModelId } from './data/profiles'
import { LAB_TARGETS_TEXT } from './data/sampleData'
import { newClusterDraft, saveCluster } from './logic/clusterEdits'
import { startRoles } from './logic/containers'
import { credentialAlerts } from './logic/credentialAlerts'
import { deviceStatusCounts, stopSnmpOnDevices, takeDevicesOffline } from './logic/deviceStatus'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from './logic/discovery'
import { mergeDraftPr, nextMergeable } from './logic/drafts'
import { addSampleExclusionRules } from './logic/exclusions'
import { failMachine, failureBanners } from './logic/failover'
import { problems, refuseFailoverSample } from './logic/fleetAlerts'
import { REGION_FIRST, connectAgentNow, setInstallRegion } from './logic/install'
import { buildInventory } from './logic/inventory'
import { addEveryMachine, joinMachine } from './logic/joining'
import { monitoredLoads } from './logic/load'
import { fillSampleMonitor, setTargetsText, setTraps } from './logic/monitor'
import { placesOf } from './logic/places'
import { startReplacement } from './logic/recovery'
import {
  clusterCapacityAlerts, growSmallClusters, raiseFlowVolume, roleCapacityAlerts,
} from './logic/roleCapacity'
import { roleOf } from './logic/roles'
import { addressOfMachine, clusterAddresses } from './logic/routing'
import { rerunMachines, secretAlerts } from './logic/secretAccess'
import { ipToNumber } from './logic/targets'
import { addScheduled, runDiscoveryNow, triggerScheduledDiscovery } from './logic/scheduled'
import { startSetup } from './logic/setup'
import { pickSetup, startNewSetup } from './logic/setups'
import { advance } from './logic/simulation'
import {
  DC_IDS, MONITORING_STARTED, accountOf, connectInRegion, customizedOf, dcFlow, dcJoined, dcLive,
  discovered, filledSample, lastMachine, live, liveCompany, liveOver, nameOf, running, sampleReady,
  savedAs, secretLive, settle, smallClusters, startedFleet, withClustersLive, withDataCenter, withMachines, withStatus,
} from './logic/testStates'
import { sendTraps, trapsInForce } from './logic/traps'
import {
  IMAGE_ARRIVES_TICKS, failImagePull, offerUpgrade, releaseMissingVersion, upgradeAll,
} from './logic/upgrade'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import { ImagePullAlert } from './overview/ImagePullAlert'
import { ScheduledAlert } from './overview/ScheduledAlert'
import { UpgradeBanner } from './overview/UpgradeBanner'
import type { NetworkAgentState } from './types'

beforeEach(() => localStorage.clear())

const connectButton = () => screen.getByRole('button', { name: 'Connect the agent now' })
const fillButton = () =>
  screen.getByRole('button', { name: "Fill in Acme Retail's ranges and credentials" })
const skipButton = () => screen.getByRole('button', { name: 'Skip discovery to the end' })
const addRulesButton = () =>
  screen.getByRole('button', { name: "Add Acme Retail's exclusion rules" })
const mergeButton = () => screen.getByRole('button', { name: "Merge a draft profile's PR" })
const addMachineButton = () => screen.getByRole('button', { name: 'Add a machine' })
const triggerButton = () => screen.getByRole('button', { name: 'Trigger a scheduled discovery' })
const credentialButton = () =>
  screen.getByRole('button', { name: 'Change a credential on the devices' })
const cutButton = () => screen.getByRole('button', { name: "A machine can't read a secret" })
const rerunButton = () =>
  screen.getByRole('button', { name: 'Run the command again on the listed machines' })
const offerButton = () => screen.getByRole('button', { name: 'Offer an upgrade' })
const releaseButton = () =>
  screen.getByRole('button', { name: "Release a version that isn't in the company's registry yet" })
const pullButton = () => screen.getByRole('button', { name: 'Make a machine fail to get an image' })
const failButton = () => screen.getByRole('button', { name: 'Fail' })
const machineList = () => screen.getByRole('combobox', { name: 'Machine to fail' }) as HTMLSelectElement
const listedMachines = () =>
  within(machineList()).queryAllByRole('option').map((option) => option.textContent)

test('connect the agent now is disabled before setup and connects during setup', async () => {
  const user = userEvent.setup()
  render(<NetworkAgentDemoControls />)
  expect(connectButton()).toBeDisabled()

  // Starting setup elsewhere in the app does not turn it on: no machine joins before a region is picked,
  // so the button says so, and picking one turns it on.
  act(() => updateState(startSetup))
  expect(connectButton()).toBeDisabled()
  act(() => updateState((s) => setInstallRegion(s, 'US')))
  expect(connectButton()).toBeEnabled()

  await user.click(connectButton())

  expect(getState().machines[0].name).toBe('nyc-netagent-01')
  // Nothing left to skip once the agent is connected.
  expect(connectButton()).toBeDisabled()
})

test('connect the agent now stays disabled once the demo is live', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  render(<NetworkAgentDemoControls />)

  expect(connectButton()).toBeDisabled()
})

// A machine must not join before a region is picked (ruled 2026-12-09), so the button stays off with the
// reason under it, and the words go as soon as a region is picked.
test('connect the agent now waits for a data region, and says so', async () => {
  const user = userEvent.setup()
  act(() => updateState(startSetup))
  render(<NetworkAgentDemoControls />)

  expect(connectButton()).toBeDisabled()
  expect(screen.getByText(REGION_FIRST)).toBeInTheDocument()
  expect(connectButton()).toHaveAccessibleDescription(REGION_FIRST)

  act(() => updateState((s) => setInstallRegion(s, 'EU')))
  expect(screen.queryByText(REGION_FIRST)).not.toBeInTheDocument()
  await user.click(connectButton())
  expect(getState().machines).toHaveLength(1)
})

test('the region reason shows only while a setup is waiting for one', () => {
  // Before setup the button is off for another reason, and a live demo has its machines.
  const { unmount } = render(<NetworkAgentDemoControls />)
  expect(screen.queryByText(REGION_FIRST)).not.toBeInTheDocument()
  unmount()

  act(() => updateState((s) => ({ ...s, status: 'live' })))
  render(<NetworkAgentDemoControls />)
  expect(screen.queryByText(REGION_FIRST)).not.toBeInTheDocument()
})

// The button follows its reducer: it is off exactly when connecting would change nothing, so a
// change to the reducer's guard can't leave the button behind. Reducers hand back the same state
// when they have nothing to do, which is how a no-op shows.
const setupState: NetworkAgentState = { ...initialState(), status: 'setup' }
const setupInRegion = setInstallRegion(setupState, 'US')

test.each<[string, NetworkAgentState]>([
  ['an empty demo', initialState()],
  ['setup, no region picked', setupState],
  ['setup, still waiting for the agent', setupInRegion],
  ['setup, part-way through the wait', { ...setupInRegion, install: { ...setupInRegion.install, waitTicks: 5 } }],
  ['setup, agent connected', connectAgentNow(setupInRegion)],
  ['a live demo', { ...initialState(), status: 'live' }],
])('connect the agent now is disabled exactly when connecting changes nothing: %s', (_name, state) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(connectButton()).toHaveProperty('disabled', connectAgentNow(state) === state)
})

// A save from an older version or a hand edit can hold a slice of the wrong shape. The store
// repairs it on load, so the panel renders instead of throwing. Only a demo in setup looks at its
// machines, so that is the save that used to throw. Repaired, it is a demo still waiting for the
// agent, and connecting the agent is a real change, so the button is on.
test.each<[string, string, boolean]>([
  ['an empty demo', '{"machines":null}', true],
  ['a demo in setup', '{"status":"setup","machines":null,"install":{"region":"US"}}', false],
])('renders with a machines:null save: %s', (_name, saved, disabled) => {
  localStorage.setItem(NETWORK_AGENT_KEY, saved)
  render(<NetworkAgentDemoControls />)

  expect(connectButton()).toHaveProperty('disabled', disabled)
})

test('fills step 2 with the sample during setup', async () => {
  const user = userEvent.setup()
  render(<NetworkAgentDemoControls />)
  // An empty demo has no step 2 to fill.
  expect(fillButton()).toBeDisabled()

  // Starting setup elsewhere in the app turns the button on.
  act(() => updateState(startSetup))
  expect(fillButton()).toBeEnabled()

  await user.click(fillButton())

  const { monitor } = getState()
  expect(monitor.targetsText.split('\n')).toEqual(['10.10.0.0/16', '10.64.0.0/16', '10.200.0.0/16'])
  expect(monitor.credentials.map((c) => c.version)).toEqual(['v2c', 'v3'])
  expect(monitor).toMatchObject({ flow: true, syslog: true })
  // The fill sets step 2's IP exclusion, and none of step 4's rules (the next button adds those).
  expect(getState().review.rules).toEqual([{ id: 'rule-1', kind: 'range', value: '10.10.30.0/24' }])
  // Nothing left to fill once the sample is in.
  expect(fillButton()).toBeDisabled()
})

// The fill button follows its reducer the same way: off exactly when filling would change nothing.
// A step 2 that is only part-way typed still gets filled, and a live demo has no step 2 to fill.
test.each<[string, NetworkAgentState]>([
  ['an empty demo', initialState()],
  ['setup, step 2 empty', setupState],
  ['setup, step 2 part-way typed', setTargetsText(setupState, '10.10.0.0/16')],
  ['setup, step 2 filled in', fillSampleMonitor(setupState)],
  ['a live demo', { ...initialState(), status: 'live' }],
])('fill in is disabled exactly when filling changes nothing: %s', (_name, state) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(fillButton()).toHaveProperty('disabled', fillSampleMonitor(state) === state)
})

// Only a demo in setup looks at its monitor slice, so that is the save that could throw. Repaired
// on load, it is an empty step 2, and filling an empty step 2 is a real change, so the button is on.
test.each<[string, string, boolean]>([
  ['an empty demo', '{"monitor":null}', true],
  ['a demo in setup', '{"status":"setup","monitor":null}', false],
])('renders with a monitor:null save: %s', (_name, saved, disabled) => {
  localStorage.setItem(NETWORK_AGENT_KEY, saved)
  render(<NetworkAgentDemoControls />)

  expect(fillButton()).toHaveProperty('disabled', disabled)
})

test('skip discovery is disabled until discovery runs, and ends it', async () => {
  const user = userEvent.setup()
  render(<NetworkAgentDemoControls />)
  // An empty demo has no discovery to skip.
  expect(skipButton()).toBeDisabled()

  // A filled-in step 2 is not enough: the button waits for Start discovery.
  act(() => {
    updateState(startSetup)
    updateState(connectInRegion)
    updateState(filledSample)
  })
  expect(skipButton()).toBeDisabled()

  // Starting discovery elsewhere in the app turns the button on.
  act(() => updateState(startDiscovery))
  expect(skipButton()).toBeEnabled()

  await user.click(skipButton())

  expect(getState().discovery.status).toBe('done')
  // Nothing left to skip once discovery is done.
  expect(skipButton()).toBeDisabled()
})

// The skip button follows its reducer the same way: off exactly when skipping would change nothing.
// Only a discovery that is running has an end to jump to.
const filledState = filledSample(connectInRegion(startSetup(initialState())))
const runningState = startDiscovery(filledState)

test.each<[string, NetworkAgentState]>([
  ['an empty demo', initialState()],
  ['setup, step 2 filled in, discovery not started', filledState],
  ['discovery running', runningState],
  ['discovery done', skipDiscovery(runningState)],
])('skip discovery is disabled exactly when skipping changes nothing: %s', (_name, state) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(skipButton()).toHaveProperty('disabled', skipDiscovery(state) === state)
})

// "Add Acme Retail's exclusion rules" is step 4's control. The fill of step 2 sets only the IP
// exclusion, so until this button runs, the sample has one rule, rule-1, and monitors 10,150 devices.
// It is off until setup has reached step 4, and it adds the two rules of that step once.
test("Add Acme Retail's exclusion rules is off until step 4 is reached in setup, then adds the two rules once", async () => {
  const user = userEvent.setup()
  render(<NetworkAgentDemoControls />)
  // An empty demo has no step 4.
  expect(addRulesButton()).toBeDisabled()

  // The new button comes right after "Skip discovery to the end".
  const names = screen.getAllByRole('button').map((button) => button.textContent)
  expect(names.indexOf("Add Acme Retail's exclusion rules")).toBe(
    names.indexOf('Skip discovery to the end') + 1,
  )

  // Step 2 after Fill in: the IP exclusion is the one rule, and step 4 is still out of reach.
  act(() => {
    updateState(startSetup)
    updateState(connectInRegion)
  })
  await user.click(fillButton())
  act(() => updateState((s) => ({ ...s, currentStep: 'monitor' })))
  expect(getState().review.rules).toHaveLength(1)
  expect(addRulesButton()).toBeDisabled()

  // At step 4 the button is on, and a click adds the hostname and the MAC vendor rules after rule-1.
  act(() => updateState((s) => ({ ...s, currentStep: 'exclude' })))
  expect(addRulesButton()).toBeEnabled()
  await user.click(addRulesButton())

  expect(getState().review.rules).toEqual([
    { id: 'rule-1', kind: 'range', value: '10.10.30.0/24' },
    { id: 'rule-2', kind: 'hostname', value: 'printer' },
    { id: 'rule-3', kind: 'mac-vendor', value: 'Axis Communications' },
  ])
  expect(getState().review.nextRuleSeq).toBe(4)
  // Nothing left to add once the two rules are in.
  expect(addRulesButton()).toBeDisabled()
})

// The button follows its reducer the same way: off exactly when adding the rules would change
// nothing. Only a setup that has reached step 4 offers them, and a setup that has them already, or
// one that has gone live, has nothing to add. The base is the fill alone, with rule-1 only.
const filledOnly = fillSampleMonitor(connectInRegion(startSetup(initialState())))
const atStep = (step: NetworkAgentState['currentStep']): NetworkAgentState => ({
  ...filledOnly, currentStep: step,
})

test.each<[string, NetworkAgentState]>([
  ['an empty demo', initialState()],
  ['setup, step 2 filled in', atStep('monitor')],
  ['setup, at Discover', atStep('discover')],
  ['setup, at step 4', atStep('exclude')],
  ['setup, past step 4', atStep('review')],
  ['setup, at step 4 with the rules in already', addSampleExclusionRules(atStep('exclude'))],
  ['a live demo', { ...atStep('exclude'), status: 'live' }],
])('Add the exclusion rules is disabled exactly when adding them changes nothing: %s', (_name, state) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(addRulesButton()).toHaveProperty('disabled', addSampleExclusionRules(state) === state)
})

// The merge button simulates a draft profile's pull request merging. It merges the first model the
// current scan has found a device of, in the order of the catalog, that is monitoring and not merged
// yet, so it is the Demo menu's one way to see a draft become a standard profile. The step-5 list is
// rendered beside it to show the merge.
const RUCKUS: DraftModelId = 'ruckus-icx-8200-48pf'
const LTE: DraftModelId = 'northlink-lte-200'
const PDU: DraftModelId = 'voltrix-pdu-24'

// The first tick of the ticker starts the walks, and a walk and a draft take four ticks each: after
// this many, every model discovery found is monitoring with its draft.
const ALL_MONITORING = 9

// A demo with discovery run to the end and `ticks` ticks of the ticker after that.
function afterTicks(ticks: number): NetworkAgentState {
  let state = skipDiscovery(runningState)
  for (let i = 0; i < ticks; i++) state = advance(state)
  return state
}

// Which of the three drafts have merged, in the order of the catalog, as the saved demo has it. (The
// screen that showed each model's pull request went with the Unrecognized devices step, which an older
// version had between Review and customize and Go live; what a merge does to a draft's row in the
// table of profiles is the table's tests' to show.)
const merged = () => [RUCKUS, LTE, PDU].map((id) => getState().drafts[id].merged)

test('the merge control is disabled until a draft is monitoring, then merges them in turn', async () => {
  const user = userEvent.setup()
  render(
    <TestRouter>
      <NetworkAgentDemoControls />
    </TestRouter>,
  )
  // An empty demo has no draft to merge.
  expect(mergeButton()).toBeDisabled()

  // Discovery has found the models and one tick is still to go before any draft is monitoring.
  act(() => updateState(() => afterTicks(ALL_MONITORING - 1)))
  expect(mergeButton()).toBeDisabled()

  // The last tick opens all three pull requests, and then there is something to merge.
  act(() => updateState(advance))
  expect(mergeButton()).toBeEnabled()
  expect(merged()).toEqual([false, false, false])

  // The first click merges the Ruckus draft, the first in the catalog, and no other.
  await user.click(mergeButton())
  expect(merged()).toEqual([true, false, false])

  // Each click after it merges the next, and with all three merged there is nothing left to merge.
  await user.click(mergeButton())
  expect(merged()).toEqual([true, true, false])
  expect(mergeButton()).toBeEnabled()
  await user.click(mergeButton())
  expect(merged()).toEqual([true, true, true])
  expect(mergeButton()).toBeDisabled()
})

// The merge button follows its reducer the way the others do: off exactly when merging would change
// nothing, which is when no model is monitoring with its pull request still open. A model's merge
// has no effect before it is monitoring, so the button waits for one, and a model that has merged is
// not merged again.
const monitoringAll = afterTicks(ALL_MONITORING)
const mergedOf = (state: NetworkAgentState, ...ids: DraftModelId[]) => ids.reduce(mergeDraftPr, state)

// Only the LTE routers' draft is monitoring: the Ruckus switches' walk is still under way, and the
// PDUs' draft is being written.
const underway = afterTicks(3)
const lteOnly: NetworkAgentState = {
  ...underway,
  drafts: {
    ...underway.drafts,
    [LTE]: { stage: 'monitoring', ticksInStage: 0, merged: false },
    [PDU]: { stage: 'draft', ticksInStage: 0, merged: false },
  },
}

// The release of a version that the company's registry doesn't hold yet: the banner waits, and the
// image arrives while the demo ticks. It is off with New Relic's registry, which always
// has them, and once a version is on offer.
test('release is on with the company registry and off with the plain offer, and the image arrives', async () => {
  const user = userEvent.setup()
  updateState(() => liveCompany())
  render(<><NetworkAgentDemoControls /><UpgradeBanner /></>)
  expect(releaseButton()).toBeEnabled()

  await user.click(releaseButton())

  expect(screen.getByText('Waiting for the image in your registry')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Upgrade all' })).toBeDisabled()
  expect(releaseButton()).toBeDisabled()
  expect(offerButton()).toBeDisabled()

  for (let i = 0; i < IMAGE_ARRIVES_TICKS; i++) act(() => updateState(advance))
  expect(screen.queryByText('Waiting for the image in your registry')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Upgrade all' })).toBeEnabled()
})

test.each<[string, NetworkAgentState, boolean]>([
  ['New Relic\'s registry', running(), true],
  ['monitoring not started', { ...liveCompany(), golive: { started: false, baseline: null } }, true],
  ['the company registry, monitoring started', liveCompany(), false],
  ['a version already on offer', offerUpgrade(liveCompany()), true],
])('release is disabled exactly when releasing changes nothing: %s', (_name, state, disabled) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(releaseButton()).toHaveProperty('disabled', disabled)
  expect(disabled).toBe(releaseMissingVersion(state) === state) // the same answer the control reads
})

// The machine that can't get an image: the alert shows once the roll is under way with the company's
// registry, and "Try again" in it lets the roll go on.
test('make a machine fail to get an image shows the alert, and Try again clears it', async () => {
  const user = userEvent.setup()
  updateState(() => upgradeAll(offerUpgrade(liveCompany())))
  render(<><NetworkAgentDemoControls /><ImagePullAlert /></>)
  expect(pullButton()).toBeEnabled()

  await user.click(pullButton())

  expect(screen.getByText((_, el) => el?.tagName === 'P' && Boolean(el.textContent?.startsWith(
    "nyc-netagent-02 can't get Network Agent 2.4.1 from your registry.",
  )))).toBeInTheDocument()
  expect(pullButton()).toBeDisabled()

  await user.click(screen.getByRole('button', { name: 'Try again' }))

  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  // The roll went on to that machine, so the one behind it is the next that could fail.
  expect(pullButton()).toBeEnabled()
})

test.each<[string, NetworkAgentState, boolean]>([
  ['New Relic\'s registry, a roll under way', upgradeAll(offerUpgrade(running())), true],
  ['no version on offer', liveCompany(), true],
  ['the images still awaited', releaseMissingVersion(liveCompany()), true],
  ['the roll under way', upgradeAll(offerUpgrade(liveCompany())), false],
  ['a pull that failed already', failImagePull(upgradeAll(offerUpgrade(liveCompany()))), true],
])('fail a pull is disabled exactly when failing one changes nothing: %s', (_name, state, disabled) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(pullButton()).toHaveProperty('disabled', disabled)
  expect(disabled).toBe(failImagePull(state) === state) // the same answer the control reads
})

test.each<[string, NetworkAgentState, boolean]>([
  ['an empty demo', initialState(), true],
  ['discovery running, no model found yet', runningState, true],
  ['discovery done, no walk started', afterTicks(0), true],
  ['the walks under way', underway, true],
  ['the drafts being written', afterTicks(7), true],
  ['one model monitoring, the others not', lteOnly, false],
  ['every model monitoring', monitoringAll, false],
  ['the first model merged, two left', mergedOf(monitoringAll, RUCKUS), false],
  ['every model merged', mergedOf(monitoringAll, RUCKUS, LTE, PDU), true],
])('merge is disabled exactly when no draft is monitoring and unmerged: %s', (_name, state, disabled) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(mergeButton()).toHaveProperty('disabled', disabled)
  expect(disabled).toBe(nextMergeable(state) === null) // the same answer the control reads
})

test('merges the first draft that is monitoring, even when an earlier model is not', async () => {
  const user = userEvent.setup()
  updateState(() => lteOnly)
  render(<NetworkAgentDemoControls />)

  await user.click(mergeButton())

  const { drafts } = getState()
  expect([drafts[RUCKUS].merged, drafts[LTE].merged, drafts[PDU].merged]).toEqual([false, true, false])
  // Nothing else is monitoring, so there is nothing more to merge.
  expect(mergeButton()).toBeDisabled()
})

// The merge button reads the drafts of any demo, empty or in setup, so a save with no drafts could
// make it throw. The store repairs it on load to models that are all waiting, so no model is
// monitoring and the button is off either way.
test.each<[string, string]>([
  ['an empty demo', '{"drafts":null}'],
  ['a demo in setup', '{"status":"setup","drafts":null}'],
])('renders with a drafts:null save: %s', (_name, saved) => {
  localStorage.setItem(NETWORK_AGENT_KEY, saved)
  render(<NetworkAgentDemoControls />)

  expect(mergeButton()).toBeDisabled()
})

// "Add a machine" simulates one more machine joining, as if the customer ran the install command on
// another server: the next machine joins and the control plane gives it the next role (joinMachine).
// "Add every machine the plan needs" queues the rest of the plan and the ticker joins one a tick
// (addEveryMachine). Both follow their reducers the way the others do: off exactly when they would
// change nothing.
const connectedState = connectAgentNow(setupInRegion)
// The sample with discovery done: the plan needs 23 machines, and the first is in with its role.
const planState = discovered()
// Every machine the plan needs has joined.
const fullState = Array.from({ length: 22 }).reduce<NetworkAgentState>((s) => joinMachine(s), planState)

const addEveryButton = () => screen.getByRole('button', { name: 'Add every machine the plan needs' })

const machineNames = () => getState().machines.map((machine) => machine.name)

// `count` ticks of the ticker, with the controls on the page.
function tick(count: number) {
  act(() => {
    for (let i = 0; i < count; i++) updateState(advance)
  })
}

test('add a machine adds the next machine with its role', async () => {
  const user = userEvent.setup()
  updateState(() => planState)
  render(<NetworkAgentDemoControls />)
  expect(machineNames()).toEqual(['nyc-netagent-01'])

  await user.click(addMachineButton())

  // The machine is named after the first, is the 1 vCPU / 1 GB host the plan asks for, and has its
  // role as it joins: SNMP polling comes first.
  expect(machineNames()).toEqual(['nyc-netagent-01', 'nyc-netagent-02'])
  expect(getState().machines[1]).toMatchObject({ vcpu: 1, memoryGb: 1, status: 'connected' })
  expect(getState().fleet.roles.snmp).toEqual(['nyc-netagent-01', 'nyc-netagent-02'])

  // With 12 machines polling SNMP the plan has enough of them, so the 13th takes flow.
  act(() => {
    for (let i = 0; i < 10; i++) updateState(joinMachine)
  })
  expect(getState().fleet.roles.snmp).toHaveLength(12)
  await user.click(addMachineButton())
  expect(getState().fleet.roles.flow).toEqual(['nyc-netagent-13'])
  expect(addMachineButton()).toBeEnabled()
})

test('add a machine waits for the first machine', async () => {
  const user = userEvent.setup()
  render(<NetworkAgentDemoControls />)
  // An empty demo has no machine to add another beside.
  expect(addMachineButton()).toBeDisabled()

  // Setup has started, but the agent has not connected, so there is still no first machine.
  act(() => updateState(startSetup))
  expect(addMachineButton()).toBeDisabled()
  act(() => updateState((s) => setInstallRegion(s, 'US')))
  expect(addMachineButton()).toBeDisabled()

  // The first machine connecting turns the button on.
  await user.click(connectButton())
  expect(addMachineButton()).toBeEnabled()
})

test('add every machine the plan needs fills the plan over the ticks', async () => {
  const user = userEvent.setup()
  updateState(() => planState)
  render(<NetworkAgentDemoControls />)
  expect(addEveryButton()).toBeEnabled()

  await user.click(addEveryButton())

  // The 22 machines the sample still needs are queued and none has joined yet. The button is off while
  // the queue runs, because pressing it again would queue the same machines.
  expect(getState().fleet.joining).toBe(22)
  expect(machineNames()).toEqual(['nyc-netagent-01'])
  expect(addEveryButton()).toBeDisabled()

  // The ticker joins one a tick, each given its role as it joins.
  tick(1)
  expect(machineNames()).toEqual(['nyc-netagent-01', 'nyc-netagent-02'])
  expect(addEveryButton()).toBeDisabled()
  tick(21)
  const { roles, joining } = getState().fleet
  expect(machineNames()).toHaveLength(23)
  expect([roles.snmp, roles.flow, roles.syslog, roles.failover].map((r) => r.length)).toEqual([12, 8, 2, 1])
  expect(joining).toBe(0)
  // The plan has every machine it needs, so there is nothing left to add.
  expect(addEveryButton()).toBeDisabled()
})

test.each<[string, NetworkAgentState, boolean, boolean]>([
  ['an empty demo', initialState(), true, true],
  ['setup, still waiting for the agent', setupState, true, true],
  // The machine joins and waits for its role, but what the plan needs is not known yet.
  ['the agent connected, discovery not done', connectedState, false, true],
  ['discovery done, the first machine in', planState, false, false],
  ['a queue joining', addEveryMachine(planState), false, true],
  // There is no cap on machines, so one more can always join.
  ['every machine the plan needs in', fullState, false, true],
])('both machine buttons are off when they would change nothing: %s', (_name, state, addOff, everyOff) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(addMachineButton()).toHaveProperty('disabled', addOff)
  expect(addEveryButton()).toHaveProperty('disabled', everyOff)
  // The same answers the controls read.
  expect(addOff).toBe(joinMachine(state) === state)
  expect(everyOff).toBe(addEveryMachine(state) === state)
})

// The add buttons read the machines of any demo, empty or in setup, so a save with no machine list
// could make them throw. The store repairs it on load to no machines, so there is no first machine to
// add another beside and both buttons are off either way.
test.each<[string, string]>([
  ['an empty demo', '{"machines":null}'],
  ['a demo in setup', '{"status":"setup","machines":null}'],
])('the add buttons render with a machines:null save: %s', (_name, saved) => {
  localStorage.setItem(NETWORK_AGENT_KEY, saved)
  render(<NetworkAgentDemoControls />)

  expect(addMachineButton()).toBeDisabled()
  expect(addEveryButton()).toBeDisabled()
})

// The next two buttons simulate the events of step 7 that the Overview reacts to: the scheduled
// discovery finding new devices, and a new version of the agent being offered. Both come once
// monitoring has started, which is when the customer presses Start monitoring in step 6, so these
// are the states either side of it: the Acme sample with its first discovery done, and the same demo
// once monitoring has started, on its one machine. The ticks give that machine its role, which the
// start needs, so the first state is settled.
const discoveredState = settle(skipDiscovery(runningState))
const monitoringState = startRoles(discoveredState)

// Monitoring that has started on a demo with no snapshot of a discovery. The setup is over, but the
// trigger has no ranges to look at again, so it stays off while the offer is on.
const noSnapshotState: NetworkAgentState = { ...initialState(), ...MONITORING_STARTED }

// The trigger button follows its reducer the way the others do: off exactly when triggering would
// change nothing, which is before monitoring has started, while a run the customer started is in
// progress, and when the last discovery was a scheduled one that found as many devices as now wait for a
// decision, because another would find the same. The event happens once, but a scheduled discovery
// after it finds the devices still waiting, as a run does, so the button is on again once the customer
// has decided about some of them. The Overview's alert is rendered beside it to show the event.
const ALERT = 'Scheduled discovery found 14 new devices in 3 ranges'

test('trigger a scheduled discovery waits for monitoring, then brings the alert to the Overview', async () => {
  const user = userEvent.setup()
  updateState(() => discoveredState)
  render(
    <TestRouter>
      <NetworkAgentDemoControls />
      <ScheduledAlert />
    </TestRouter>,
  )
  // Discovery is done, but monitoring has not started, so there is no schedule to run.
  expect(triggerButton()).toBeDisabled()

  // Pressing Start monitoring elsewhere turns the button on. The alert waits for the trigger.
  act(() => updateState(startRoles))
  expect(triggerButton()).toBeEnabled()
  expect(screen.queryByText(ALERT)).not.toBeInTheDocument()

  await user.click(triggerButton())

  expect(screen.getByText(ALERT)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Review new devices' })).toBeInTheDocument()
  // The event happens once. A scheduled discovery after it would find the 14 that still wait for a
  // decision, which are the 14 it found, so there is nothing left to trigger.
  expect(triggerButton()).toBeDisabled()

  // Deciding about some of them changes what a discovery finds, so the button works once more: the
  // scheduled discovery finds the 5 that are left, and then there is nothing to trigger again.
  act(() => updateState((s) => addScheduled(s, DC_IDS)))
  expect(triggerButton()).toBeEnabled()
  await user.click(triggerButton())
  expect(getState().scheduled.lastRun).toEqual({ kind: 'scheduled', time: '02:14', found: 5 })
  expect(screen.getByText('Scheduled discovery found 5 new devices in 2 ranges')).toBeInTheDocument()
  expect(triggerButton()).toBeDisabled()
})

test.each<[string, NetworkAgentState, boolean]>([
  ['an empty demo', initialState(), true],
  ['setup, still waiting for the agent', setupState, true],
  ['discovery done, monitoring not started', discoveredState, true],
  ['monitoring started, no discovery to look at again', noSnapshotState, true],
  ['monitoring started', monitoringState, false],
  ['monitoring started, an upgrade offered', offerUpgrade(monitoringState), false],
  [
    'the scheduled discovery triggered, which a second one would only repeat',
    triggerScheduledDiscovery(monitoringState),
    true,
  ],
  [
    'the scheduled discovery triggered and some devices added, which a second one finds the rest of',
    addScheduled(triggerScheduledDiscovery(monitoringState), DC_IDS),
    false,
  ],
  [
    'a second scheduled discovery triggered after some devices were added',
    triggerScheduledDiscovery(addScheduled(triggerScheduledDiscovery(monitoringState), DC_IDS)),
    true,
  ],
  ['a run of discovery in progress', runDiscoveryNow(monitoringState), true],
])('trigger is disabled exactly when triggering changes nothing: %s', (_name, state, disabled) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(triggerButton()).toHaveProperty('disabled', disabled)
  expect(disabled).toBe(triggerScheduledDiscovery(state) === state) // the same answer the control reads
})

// The offer button is the same kind of control: off exactly when offering would change nothing, which
// is before monitoring has started and once the version has been offered. It needs no discovery, only
// the start, so it is on for a demo the trigger is off for. The Overview's banner is rendered beside
// it to show the offer. The banner is there while a machine can be upgraded, and the demo has one.
const BANNER = 'Network Agent 2.4.1 is available'

test('offer an upgrade waits for monitoring, then brings the banner to the Overview', async () => {
  const user = userEvent.setup()
  updateState(() => discoveredState)
  render(
    <>
      <NetworkAgentDemoControls />
      <UpgradeBanner />
    </>,
  )
  // Discovery is done, but monitoring has not started, so there is no agent to upgrade.
  expect(offerButton()).toBeDisabled()

  // Pressing Start monitoring elsewhere turns the button on. The banner waits for the offer.
  act(() => updateState(startRoles))
  expect(offerButton()).toBeEnabled()
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()

  await user.click(offerButton())

  expect(screen.getByText(BANNER)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Upgrade all' })).toBeInTheDocument()
  // The version is offered once, so there is nothing left to offer.
  expect(offerButton()).toBeDisabled()
})

test.each<[string, NetworkAgentState, boolean]>([
  ['an empty demo', initialState(), true],
  ['setup, still waiting for the agent', setupState, true],
  ['discovery done, monitoring not started', discoveredState, true],
  ['monitoring started, no discovery to look at again', noSnapshotState, false],
  ['monitoring started', monitoringState, false],
  ['monitoring started, the scheduled discovery triggered', triggerScheduledDiscovery(monitoringState), false],
  ['the upgrade offered', offerUpgrade(monitoringState), true],
  ['the upgrade rolling', upgradeAll(offerUpgrade(monitoringState)), true],
])('offer is disabled exactly when offering changes nothing: %s', (_name, state, disabled) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(offerButton()).toHaveProperty('disabled', disabled)
  expect(disabled).toBe(offerUpgrade(state) === state) // the same answer the control reads
})

// Both buttons read the go-live part of any demo, and the scheduled, discovery and upgrade parts of
// one whose monitoring has started, so a save without one of those could make the panel throw. The
// store repairs each on load. Repaired, the start the save holds is kept and the rest is as in a new
// demo: nothing is offered, so the offer is on, and there is no snapshot of a discovery, so the
// trigger is off. A save with no go-live part is a demo that has not started, and both are off.
const STARTED = '"golive":{"started":true,"collectors":{}}'

test.each<[string, string, boolean]>([
  ['no go-live part', '{"golive":null}', true],
  ['monitoring started, no scheduled part', `{${STARTED},"scheduled":null}`, false],
  ['monitoring started, no discovery part', `{${STARTED},"discovery":null}`, false],
  ['monitoring started, no upgrade part', `{${STARTED},"upgrade":null}`, false],
])('trigger and offer render with a null part in the save: %s', (_name, saved, offerDisabled) => {
  localStorage.setItem(NETWORK_AGENT_KEY, saved)
  render(<NetworkAgentDemoControls />)

  expect(triggerButton()).toBeDisabled()
  expect(offerButton()).toHaveProperty('disabled', offerDisabled)
})

// The last control fails a machine (step 8): one of the machines stops responding. It needs a choice
// the buttons above don't, so it is a list of the machines that are connected and have not failed,
// and a button that fails the one picked. The list starts on the second machine, which is the one the
// story fails, or on the first when that is the only one. The pick is
// the panel's own and is not saved. Fail clears it: the list then reads "Pick a machine" and Fail stays
// off until one is picked, so a double-click fails one machine and not the next as well. A reset
// clears a pick too, and the list is off, with Fail, while no machine can fail.
const ONE = 'nyc-netagent-01'
const TWO = 'nyc-netagent-02'
const THREE = 'nyc-netagent-03'
const FOUR = 'nyc-netagent-04'
const PICK = 'Pick a machine' // what the list reads while no machine is picked

test('fail lists the connected machines and starts on the second', () => {
  updateState(() => running(3))
  render(<NetworkAgentDemoControls />)

  expect(listedMachines()).toEqual([ONE, TWO, THREE])
  expect(machineList()).toHaveValue(TWO)
})

test('fail starts on the first machine when it is the only one', () => {
  updateState(() => running(1))
  render(<NetworkAgentDemoControls />)

  expect(listedMachines()).toEqual([ONE])
  expect(machineList()).toHaveValue(ONE)
})

test('fail fails the machine in the list, which then leaves the list and is replaced by no pick', async () => {
  const user = userEvent.setup()
  updateState(() => running(4))
  render(<NetworkAgentDemoControls />)

  await user.click(failButton())

  expect(getState().recovery.failed).toEqual([TWO])
  // A machine that has failed is not one to fail again, and none is picked in its place: the list
  // reads "Pick a machine" and Fail is off until the presenter picks one.
  expect(listedMachines()).toEqual([PICK, ONE, THREE, FOUR])
  expect(machineList()).toHaveValue('')
  expect(machineList()).toHaveDisplayValue(PICK)
  expect(failButton()).toBeDisabled()
})

test('fail fails the machine that was picked, and then nothing is picked', async () => {
  const user = userEvent.setup()
  updateState(() => running(4))
  render(<NetworkAgentDemoControls />)

  await user.selectOptions(machineList(), FOUR)
  expect(machineList()).toHaveValue(FOUR)
  await user.click(failButton())

  expect(getState().recovery.failed).toEqual([FOUR])
  expect(listedMachines()).toEqual([PICK, ONE, TWO, THREE])
  expect(machineList()).toHaveValue('')
  expect(failButton()).toBeDisabled()
})

test('a double-click on Fail fails one machine, not the next as well', async () => {
  const user = userEvent.setup()
  updateState(() => running(4))
  render(<NetworkAgentDemoControls />)

  await user.dblClick(failButton())

  expect(getState().recovery.failed).toEqual([TWO])
  expect(failButton()).toBeDisabled()
})

test('Fail is off with no pick, and picking a machine turns it on for that one machine', async () => {
  const user = userEvent.setup()
  updateState(() => running(4))
  render(<NetworkAgentDemoControls />)
  await user.click(failButton())
  expect(failButton()).toBeDisabled()
  await user.click(failButton()) // pressing it again does nothing
  expect(getState().recovery.failed).toEqual([TWO])

  await user.selectOptions(machineList(), THREE)
  expect(failButton()).toBeEnabled()
  await user.click(failButton())

  expect(getState().recovery.failed).toEqual([TWO, THREE])
  expect(machineList()).toHaveValue('') // and none is picked again
  expect(failButton()).toBeDisabled()
})

test('the pick stays while its machine is in the list, even as more machines join', async () => {
  const user = userEvent.setup()
  updateState(() => running(3))
  render(<NetworkAgentDemoControls />)

  await user.selectOptions(machineList(), THREE)
  act(() => updateState(joinMachine))

  expect(listedMachines()).toEqual([ONE, TWO, THREE, FOUR])
  expect(machineList()).toHaveValue(THREE)
})

test('a machine that failed and came back is not picked again', async () => {
  const user = userEvent.setup()
  updateState(() => running(4))
  render(<NetworkAgentDemoControls />)
  await user.selectOptions(machineList(), THREE)
  await user.click(failButton())

  // The customer asks for a replacement, which joins under the same name and is in the list again.
  act(() => updateState((s) => startReplacement(advance(s), THREE)))
  await user.click(connectButton())

  // The machine is a machine to fail again, but it is not the pick: nothing is picked still.
  expect(listedMachines()).toEqual([PICK, ONE, TWO, THREE, FOUR])
  expect(machineList()).toHaveValue('')
  expect(failButton()).toBeDisabled()
})

test('a pick whose machine leaves the list is dropped for good, not hidden until it returns', async () => {
  const user = userEvent.setup()
  updateState(() => running(4))
  render(<NetworkAgentDemoControls />)
  await user.selectOptions(machineList(), THREE)

  // The machine fails from outside the control, so it is no longer one the list can offer.
  act(() => updateState((s) => failMachine(s, THREE)))
  expect(listedMachines()).toEqual([PICK, ONE, TWO, FOUR])
  expect(machineList()).toHaveValue('')

  // It comes back under the same name (here the whole demo is put back as it was). Nobody picked it.
  act(() => updateState(() => running(4)))
  expect(listedMachines()).toEqual([PICK, ONE, TWO, THREE, FOUR])
  expect(machineList()).toHaveValue('')
  expect(failButton()).toBeDisabled()
})

// The Demo's fleet events (step 8 and the Overview): "Fail a machine" offers the machines that are
// connected, and "Raise flow volume" grows measured flow to 15,000 records a second, more than the
// eight flow machines of the plan take. Both run on the started fleet: the whole Acme plan joined, 23
// machines, -13 to -20 taking flow and -23 the failover machine.
const raiseButton = () => screen.getByRole('button', { name: 'Raise flow volume' })

test('Fail a machine lists connected machines only', () => {
  // -03 has dropped off (offline) and -05 has failed, so neither is one to pick. The 21 others are.
  updateState(() => failMachine(withStatus(startedFleet(), 3, 'offline'), nameOf(5)))
  render(<NetworkAgentDemoControls />)

  const listed = listedMachines()
  expect(listed).toHaveLength(21)
  expect(listed).not.toContain(nameOf(3))
  expect(listed).not.toContain(nameOf(5))
  expect(listed).toContain(nameOf(23)) // the failover machine is connected, so it can fail
})

test('Raise flow volume raises it once', async () => {
  const user = userEvent.setup()
  updateState(() => startedFleet())
  render(<NetworkAgentDemoControls />)
  expect(raiseButton()).toBeEnabled()
  expect(getState().fleet.flowRaised).toBe(false)

  await user.click(raiseButton())

  // The same state the reducer gives, and the button is off for as long as flow stays raised.
  expect(getState().fleet.flowRaised).toBe(true)
  expect(getState()).toEqual(raiseFlowVolume(startedFleet()))
  expect(raiseButton()).toBeDisabled()
  // The flow capacity alert is up, naming the eight machines.
  expect(roleCapacityAlerts(getState()).map(({ text }) => text)).toEqual([
    'Flow is at 94% of what its 8 machines take',
  ])
})

test('Raise flow volume is off until monitoring has started, and on after it', () => {
  // Measured flow exists only once monitoring runs. Before the start the plan is all there is, with
  // flow on in force, and the button waits.
  updateState(() => discovered())
  const { unmount } = render(<NetworkAgentDemoControls />)
  expect(raiseButton()).toBeDisabled()
  unmount()

  updateState(() => startedFleet())
  render(<NetworkAgentDemoControls />)
  expect(raiseButton()).toBeEnabled()
})

test('Raise flow volume is off while flow is off', () => {
  // The customer collects no flow, so more of it needs no machine and the Demo has nothing to raise.
  const quiet = savedAs(startedFleet(), { flow: false })
  updateState(() => quiet)
  render(<NetworkAgentDemoControls />)

  expect(raiseButton()).toBeDisabled()
  expect(getState().fleet.flowRaised).toBe(false)
})

test('Raise flow volume, then Add a machine: the ninth flow machine gets the next address', async () => {
  const user = userEvent.setup()
  updateState(() => startedFleet())
  render(<NetworkAgentDemoControls />)

  await user.click(raiseButton())
  await user.click(addMachineButton())

  // -24 joins as flow slot 8, after the eight flow machines (-13 to -20 at 10.20.0.31 to .38), and
  // -23 stays the failover machine. Nine machines take the 15,000, so no alert is left.
  expect(roleOf(getState(), nameOf(24))).toEqual({ role: 'flow', slot: 8 })
  expect(roleOf(getState(), nameOf(23))?.role).toBe('failover')
  expect(addressOfMachine(getState(), nameOf(24))?.ip).toBe('10.20.0.39')
  expect(roleCapacityAlerts(getState())).toEqual([])
})

// "Reset demo to empty" is in the shared panel, and the panel does not mount the controls again: they
// stay as they are while the demo under them is emptied. These tests use the real panel, with this
// feature's section, so the reset is the app's own.
const section: DemoSection = {
  label: 'Network Agent', Controls: NetworkAgentDemoControls, reset: resetNetworkAgent,
}

async function openPanel(user: ReturnType<typeof userEvent.setup>) {
  render(<DemoControls sections={[section]} />)
  await user.click(screen.getByRole('button', { name: /demo controls/i }))
}

async function resetFromPanel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Reset demo to empty' }))
  await user.click(screen.getByRole('button', { name: 'Reset' }))
}

test('after Reset demo to empty the pick is none, also when the machines come back', async () => {
  const user = userEvent.setup()
  updateState(() => running(4))
  await openPanel(user)
  await user.selectOptions(machineList(), FOUR)
  expect(machineList()).toHaveValue(FOUR)

  await resetFromPanel(user)

  // The demo is empty, so there is nothing to offer.
  expect(getState().machines).toEqual([])
  expect(listedMachines()).toEqual([])
  expect(machineList()).toBeDisabled()
  // The story is played again to the same point, with the same four machines.
  act(() => updateState(() => running(4)))

  expect(listedMachines()).toEqual([PICK, ONE, TWO, THREE, FOUR])
  expect(machineList()).toHaveValue('') // not the -04 picked before the reset
  expect(machineList()).toHaveDisplayValue(PICK)
  expect(failButton()).toBeDisabled()
  await user.selectOptions(machineList(), TWO)
  expect(failButton()).toBeEnabled()
})

test('after Reset demo to empty, a Fail made before it still leaves nothing picked', async () => {
  const user = userEvent.setup()
  updateState(() => running(4))
  await openPanel(user)
  await user.click(failButton())

  await resetFromPanel(user)
  act(() => updateState(() => running(4)))

  expect(machineList()).toHaveValue('')
  expect(failButton()).toBeDisabled()
})

test('a list nobody has used starts on the second machine again after a reset', async () => {
  const user = userEvent.setup()
  updateState(() => running(4))
  await openPanel(user)
  expect(machineList()).toHaveValue(TWO)

  await resetFromPanel(user)
  act(() => updateState(() => running(4)))

  expect(machineList()).toHaveValue(TWO) // there was no pick to take away
  expect(failButton()).toBeEnabled()
})

// Before monitoring has started there is nothing to fail: the machines are there, but none can fail
// yet. The list is off with the button, and still shows what it would offer.
test('the list is off before monitoring has started, with Fail, and cannot be changed', async () => {
  const user = userEvent.setup()
  updateState(() => withMachines(connectedState, 2))
  render(<NetworkAgentDemoControls />)

  expect(machineList()).toBeDisabled()
  expect(failButton()).toBeDisabled()
  expect(listedMachines()).toEqual([ONE, TWO, THREE])
  expect(machineList()).toHaveValue(TWO)
  await user.selectOptions(machineList(), THREE)
  expect(machineList()).toHaveValue(TWO)
})

test('the list comes on when monitoring starts', () => {
  updateState(() => withMachines(connectedState, 2))
  render(<NetworkAgentDemoControls />)
  expect(machineList()).toBeDisabled()

  act(() => updateState(() => running(3)))

  expect(machineList()).toBeEnabled()
  expect(failButton()).toBeEnabled()
})

// The button follows its reducer the way the others do: off exactly when failing the machine in the
// list would change nothing, which is before monitoring has started (the machines are there, but the
// list's one can't fail yet) and once no machine is left that can. The list goes off with it, because
// it too has nothing to offer then.
test.each<[string, NetworkAgentState, boolean]>([
  ['an empty demo', initialState(), true],
  ['setup, the agent connected', connectedState, true],
  ['setup, three machines joined', withMachines(connectedState, 2), true],
  ['discovery done, monitoring not started', discoveredState, true],
  ['monitoring started on one machine', monitoringState, false],
  ['monitoring started on three machines', running(3), false],
  ['one of three failed', failMachine(running(3), TWO), false],
  ['one machine, failed', failMachine(running(1), ONE), true],
  ['two machines, both failed', failMachine(failMachine(running(2), ONE), TWO), true],
])('fail and its list are disabled exactly when failing changes nothing: %s', (_name, state, disabled) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(failButton()).toHaveProperty('disabled', disabled)
  expect(machineList()).toHaveProperty('disabled', disabled)
  expect(disabled).toBe(failMachine(state, machineList().value) === state) // the same answer the control reads
})

// The control reads the machines, the ones that failed and the go-live part of any demo, so a save
// without one of them could make the panel throw. The store repairs each on load: no machines leaves
// nothing to list, no recovery part means none has failed, and no go-live part is a demo that has not
// started, whose machines are listed but can't fail yet.
test.each<[string, string, string[], boolean]>([
  ['no machines', 'machines', [], true],
  ['no recovery part', 'recovery', [ONE, TWO], false],
  ['no go-live part', 'golive', [ONE, TWO], true],
])('fail renders with a save that has lost a part: %s', (_name, part, listed, disabled) => {
  localStorage.setItem(NETWORK_AGENT_KEY, JSON.stringify({ ...running(2), [part]: null }))
  render(<NetworkAgentDemoControls />)

  expect(listedMachines()).toEqual(listed)
  expect(failButton()).toHaveProperty('disabled', disabled)
})

// "Connect the agent now" also skips the wait for a replacement machine (step 8): it follows its
// reducer, so it turns itself on while a replacement is on its way and the machine joins at once.
test('connect the agent now brings in the replacement that is on its way', async () => {
  const user = userEvent.setup()
  // The second of three has failed, a tick has gone by (as the app's does, every half second) and
  // the customer has asked for a replacement.
  updateState(() => startReplacement(advance(failMachine(running(3), TWO)), TWO))
  render(<NetworkAgentDemoControls />)
  expect(connectButton()).toBeEnabled()

  await user.click(connectButton())

  expect(getState().recovery).toMatchObject({ failed: [], replacing: null })
  // The machine is back, so it is a machine to fail again, and nothing is left to skip.
  expect(listedMachines()).toEqual([ONE, TWO, THREE])
  expect(connectButton()).toBeDisabled()
})

// Several setups: the Demo acts on the picked setup, and Reset clears every one. Production is live
// with its whole fleet and the Lab has just been added beside it, at step 1 and picked, as it is
// after Add a setup.
const twoSetups = () => updateAccount(() => startNewSetup(accountOf(startedFleet())))
const pick = (id: string) => act(() => updateAccount((a) => pickSetup(a, id)))

test('the Demo acts on the picked setup: the Lab first, then Production', async () => {
  const user = userEvent.setup()
  twoSetups()
  render(<NetworkAgentDemoControls />)
  const production = getAccount().setups[0]

  // The Lab is picked, so Connect and Fill in are the Lab's: its machine, and its sample. A new setup
  // has no region, and no machine joins before one is picked (its step 1 asks for it).
  expect(connectButton()).toBeDisabled()
  act(() => updateState((s) => setInstallRegion(s, 'US')))
  await user.click(connectButton())
  await user.click(fillButton())
  expect(getState().id).toBe('setup-2')
  expect(getState().machines.map(({ name }) => name)).toEqual(['lab-netagent-01'])
  expect(getState().monitor).toMatchObject({ targetsText: LAB_TARGETS_TEXT, flow: false, syslog: false })
  expect(getAccount().setups[0]).toBe(production)

  // Production is live, so the buttons turn to it and have nothing to connect or fill there, and
  // Raise flow volume is on for its flow. Raising it changes Production and nothing of the Lab's.
  const lab = getAccount().setups[1]
  pick('setup-1')
  expect(connectButton()).toBeDisabled()
  expect(fillButton()).toBeDisabled()
  await user.click(raiseButton())
  expect(getAccount().setups[0].fleet.flowRaised).toBe(true)
  expect(getAccount().setups[1]).toBe(lab)

  // Back on the Lab, which collects no flow and has not started: nothing to raise.
  pick('setup-2')
  expect(raiseButton()).toBeDisabled()
  expect(fillButton()).toBeDisabled() // filled already
})

test('Add a machine joins the picked setup its own machine', async () => {
  const user = userEvent.setup()
  twoSetups()
  act(() => updateState((s) => setInstallRegion(s, 'US'))) // the Lab's machine joins only in a region
  render(<NetworkAgentDemoControls />)
  await user.click(connectButton())
  expect(addMachineButton()).toBeEnabled()

  await user.click(addMachineButton())

  // The second machine of the Lab, named for it; Production keeps its 23.
  expect(getState().machines.map(({ name }) => name)).toEqual(['lab-netagent-01', 'lab-netagent-02'])
  expect(getAccount().setups[0].machines).toHaveLength(23)
})

test('Reset demo to empty clears every setup, and the profiles they share', async () => {
  const user = userEvent.setup()
  twoSetups()
  updateAccount((a) => ({ ...a, localProfiles: { 'ruckus-icx': customizedOf(113, 3) } }))
  await openPanel(user)
  expect(getAccount().setups).toHaveLength(2)
  expect(getAccount().setups[0].status).toBe('live')

  await resetFromPanel(user)

  // One empty setup, the first, picked, and nothing saved: the account as a new visitor has it.
  expect(getAccount()).toEqual(initialAccount())
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
  // The Demo now acts on that empty setup, which has nothing to connect, fill or skip.
  expect(connectButton()).toBeDisabled()
  expect(fillButton()).toBeDisabled()
})

// "Connect a cluster's machine" (step 6): a machine joins named for the cluster picked in the "Cluster"
// list, which offers each cluster still short of a machine and, when two or more small ones are short,
// those together. Off when no cluster is short.
const clusterButton = () => screen.getByRole('button', { name: "Connect a cluster's machine" })
// The panel has two lists named "Cluster", one in each control that needs a choice, so each test finds
// its list within the control's group.
const clusterList = () =>
  within(screen.getByRole('group', { name: "Connect a cluster's machine" }))
    .getByRole('combobox', { name: 'Cluster' }) as HTMLSelectElement
const clusterChoices = () =>
  within(clusterList()).queryAllByRole('option').map((option) => option.textContent)

// The sample with a cluster saved as step 2's Save cluster saves it: its name, its ranges and the
// setup's credentials. A save that is refused fails the test, as a fixture with no cluster would pass
// for the wrong reason.
function savedCluster(s: NetworkAgentState, name: string, targetsText: string): NetworkAgentState {
  const saved = saveCluster(s, { ...newClusterDraft(), name, targetsText })
  if (saved === s) throw new Error(`the demo could not save the cluster ${name}`)
  return saved
}

test('Connect a cluster\'s machine offers West and North, and joins a machine named for the one picked', async () => {
  const user = userEvent.setup()
  updateState(() => withClustersLive())
  render(<NetworkAgentDemoControls />)

  // Each takes most of a machine, so neither is small and there is no list of both.
  expect(clusterChoices()).toEqual(['West', 'North'])
  expect(clusterButton()).toBeEnabled()

  await user.click(clusterButton())

  // The first choice, West: the machine joins named for it, as its command names it, and polls for it.
  expect(lastMachine(getState()).clusters).toEqual(['west'])
  expect(lastMachine(getState()).name).toBe(nameOf(2))
  expect(roleOf(getState(), nameOf(2))).toEqual({ role: 'snmp', slot: placesOf(getState(), 'snmp', 'west')[0] })
  // West has its machine, so only North is short, and picking it joins the next machine for North.
  expect(clusterChoices()).toEqual(['North'])
  await user.click(clusterButton())
  expect(lastMachine(getState()).clusters).toEqual(['north'])
  expect(getState().machines).toHaveLength(3)
})

test('Connect a cluster\'s machine joins for the cluster the list is on', async () => {
  const user = userEvent.setup()
  updateState(() => withClustersLive())
  render(<NetworkAgentDemoControls />)

  await user.selectOptions(clusterList(), 'North')
  await user.click(clusterButton())

  expect(lastMachine(getState()).clusters).toEqual(['north'])
  expect(clusterChoices()).toEqual(['West'])
})

test('Connect a cluster\'s machine offers small clusters together, and joins one machine named for both', async () => {
  const user = userEvent.setup()
  updateState(() => smallClusters())
  render(<NetworkAgentDemoControls />)

  expect(clusterChoices()).toEqual(['Stores north', 'Stores south', 'Stores north + Stores south'])

  await user.selectOptions(clusterList(), 'Stores north + Stores south')
  await user.click(clusterButton())

  // One machine, named for both, takes a place of each one's SNMP polling, and neither is short now.
  expect(lastMachine(getState()).clusters).toEqual(['stores-north', 'stores-south'])
  expect(getState().machines).toHaveLength(2)
  expect(placesOf(getState(), 'snmp', 'stores-north')).toEqual(placesOf(getState(), 'snmp', 'stores-south'))
  expect(clusterChoices()).toEqual([])
  expect(clusterButton()).toBeDisabled()
  expect(clusterList()).toBeDisabled()
})

test("Connect a cluster's machine joins Data center's first SNMP polling machine, then its other kinds", async () => {
  const user = userEvent.setup()
  updateState(() => withDataCenter())
  render(<NetworkAgentDemoControls />)
  expect(clusterChoices()).toEqual(['Data center'])

  await user.click(clusterButton())

  // The machine takes the first of the cluster's SNMP polling places.
  const first = placesOf(getState(), 'snmp', 'data-center')[0]
  expect(lastMachine(getState()).clusters).toEqual(['data-center'])
  expect(roleOf(getState(), lastMachine(getState()).name)).toEqual({ role: 'snmp', slot: first })
  // It is short of more, its other SNMP polling machines, flow and syslog, so it is still offered.
  expect(clusterChoices()).toEqual(['Data center'])
})

test("Connect a cluster's machine is off once every machine a cluster needs has joined", () => {
  updateState(() => dcJoined())
  render(<NetworkAgentDemoControls />)

  expect(clusterChoices()).toEqual([])
  expect(clusterButton()).toBeDisabled()
  expect(clusterList()).toBeDisabled()
})

test("Connect a cluster's machine is off with no cluster, and while discovery is not done", () => {
  updateState(() => discovered())
  const { unmount } = render(<NetworkAgentDemoControls />)
  expect(clusterChoices()).toEqual([])
  expect(clusterButton()).toBeDisabled()
  unmount()

  // A cluster is saved and discovery has started: the plan is not known, so no machine is named for it.
  updateState(() => startDiscovery(savedCluster(sampleReady(), 'West', '10.64.0.0/22')))
  render(<NetworkAgentDemoControls />)
  expect(clusterChoices()).toEqual([])
  expect(clusterButton()).toBeDisabled()
})

// "Grow the small store clusters" (step 7): the clusters small enough to share a machine send four times
// as much, so the machine two of them share is full. The Demo's two small clusters, Stores north and
// Stores south, on one machine named for both, monitoring started, are at 23% of it.
const growButton = () => screen.getByRole('button', { name: 'Grow the small store clusters' })
const STORES = ['stores-north', 'stores-south']
const sharingStores = (): NetworkAgentState =>
  joinMachine(settle(startRoles(smallClusters())), { clusters: STORES })

test('Grow the small store clusters grows the small ones once, and the shared machine alerts', async () => {
  const user = userEvent.setup()
  updateState(() => sharingStores())
  render(<NetworkAgentDemoControls />)
  expect(growButton()).toBeEnabled()
  expect(clusterCapacityAlerts(getState())).toEqual([])

  await user.click(growButton())

  // The same state the reducer gives, the button is off for as long as nothing is left to grow, and
  // the machine the two share is at 90%.
  expect(getState()).toEqual(growSmallClusters(sharingStores()))
  expect(getState().fleet.grownClusters).toEqual(STORES)
  expect(growButton()).toBeDisabled()
  expect(clusterCapacityAlerts(getState()).map(({ text }) => text)).toEqual([
    'Stores north and Stores south need more than this machine takes. Set up another machine for one of them.',
  ])
})

test('Grow the small store clusters is off with no small cluster, and until monitoring has started', () => {
  // West and North take most of a machine each, so neither is small, and the Acme sample has no cluster.
  updateState(() => withClustersLive())
  const { unmount } = render(<NetworkAgentDemoControls />)
  expect(growButton()).toBeDisabled()
  unmount()

  // The small clusters are grown by a live fleet's growth: before the start there is nothing to grow.
  updateState(() => smallClusters())
  const before = render(<NetworkAgentDemoControls />)
  expect(getState().golive.started).toBe(false)
  expect(growButton()).toBeDisabled()
  before.unmount()

  updateState(() => startedFleet())
  render(<NetworkAgentDemoControls />)
  expect(growButton()).toBeDisabled()
})

// "Make some devices refuse the failover machine" (step 7): the first 12 devices of the first cluster
// stop accepting the failover machine's address, so the Overview says they go unpolled while it stands
// in. West and North live with the setup's machines joined up to its failover machine, -21, which polls
// from 10.21.0.21.
const refuseButton = () =>
  screen.getByRole('button', { name: 'Make some devices refuse the failover machine' })
function withFailoverMachine(): NetworkAgentState {
  let s = withClustersLive()
  while (s.fleet.roles.failover.length === 0) s = joinMachine(s)
  return settle(s)
}

test('Make some devices refuse the failover machine names the first cluster\'s 12 once, and is then off', async () => {
  const user = userEvent.setup()
  updateState(() => withFailoverMachine())
  render(<NetworkAgentDemoControls />)
  expect(refuseButton()).toBeEnabled()
  expect(problems(getState()).map(({ text }) => text)).not.toContainEqual(
    expect.stringContaining('failover machine ('),
  )

  await user.click(refuseButton())

  // The same state the reducer gives, the one problem the Overview has for them, and nothing left to do.
  expect(getState()).toEqual(refuseFailoverSample(withFailoverMachine()))
  expect(getState().devices.refuseFailover).toHaveLength(12)
  expect(problems(getState()).map(({ text }) => text)).toContain(
    "12 devices in West don't accept SNMP from the failover machine (10.21.0.21). " +
      'Add it to their access lists, or they go unpolled while it stands in.',
  )
  expect(refuseButton()).toBeDisabled()
})

test('Make some devices refuse the failover machine is off until monitoring has started', () => {
  updateState(() => smallClusters())
  render(<NetworkAgentDemoControls />)
  expect(getState().golive.started).toBe(false)
  expect(refuseButton()).toBeDisabled()
})

// "Change a credential on the devices" (step 7): on two head office devices the credential they answer to
// is changed, so the Overview has an alert for each. It waits for monitoring to start, and once both are
// changed there is nothing left for it to do.
test('Change a credential on the devices is off until monitoring has started, and off again once pressed', async () => {
  const user = userEvent.setup()
  updateState(() => discovered())
  const { unmount } = render(<NetworkAgentDemoControls />)
  expect(credentialButton()).toBeDisabled()
  unmount()

  updateState(() => startedFleet())
  render(<NetworkAgentDemoControls />)
  expect(credentialButton()).toBeEnabled()
  expect(credentialAlerts(getState())).toEqual([])

  await user.click(credentialButton())

  expect(credentialAlerts(getState()).map(({ text, switched }) => ({ text, switched }))).toEqual([
    {
      text: 'NY-NYC-HQ01-SW1 stopped answering to SNMPv3 user nr-poller. ' +
        'It answers to SNMPv2c community 1, which polling now uses.',
      switched: true,
    },
    {
      text: "NY-NYC-HQ01-UPS1 no longer answers to any of the setup's credentials.",
      switched: false,
    },
  ])
  expect(credentialButton()).toBeDisabled()
})

// "A machine can't read a secret" (16): the first SNMP polling machine whose devices answer to a credential
// kept in the secret manager can't read it any more, so the Overview has one alert for it. It waits for
// monitoring to start and for a credential kept in a secret manager, and once a machine is cut off there
// is nothing left for it to do.
test("A machine can't read a secret is on in a live setup that keeps one, and off once pressed", async () => {
  const user = userEvent.setup()
  updateState(() => secretLive())
  render(<NetworkAgentDemoControls />)
  expect(cutButton()).toBeEnabled()
  expect(secretAlerts(getState())).toEqual([])

  await user.click(cutButton())

  expect(getState().fleet.secretUnreadable).toEqual(['nyc-netagent-01'])
  expect(secretAlerts(getState())).toHaveLength(1)
  expect(cutButton()).toBeDisabled()
})

test("A machine can't read a secret is off with nothing kept in a secret manager, and until monitoring has started", () => {
  updateState(() => live())
  const kept = render(<NetworkAgentDemoControls />)
  expect(getState().golive.started).toBe(true)
  expect(cutButton()).toBeDisabled()
  kept.unmount()

  // The sample's credentials are filled in and one is kept in the secret manager, but the setup is not live.
  updateState(() => fillSampleMonitor(connectInRegion(startSetup({ ...initialState(), mode: 'advanced' }))))
  render(<NetworkAgentDemoControls />)
  expect(getState().golive.started).toBe(false)
  expect(cutButton()).toBeDisabled()
})

// "Run the command again on the listed machines" (16): each machine that ran its install command before it
// had the secret manager's access settings runs it again, so the list of them empties. The list shows on
// step 1 as well, so the control needs no start: it is off only while its reducer changes nothing.
const listedFirst = (s: NetworkAgentState): NetworkAgentState =>
  ({ ...s, fleet: { ...s.fleet, commandRerun: { 'nyc-netagent-01': '' } } })

test('Run the command again on the listed machines is on with a machine listed, and off once it is empty', async () => {
  const user = userEvent.setup()
  updateState(() => listedFirst(secretLive()))
  render(<NetworkAgentDemoControls />)
  expect(rerunMachines(getState())).toEqual(['nyc-netagent-01'])
  expect(rerunButton()).toBeEnabled()

  await user.click(rerunButton())

  expect(rerunMachines(getState())).toEqual([])
  expect(rerunButton()).toBeDisabled()
})

// Step 1 lists the machines before monitoring starts, so the control must work there too: it reads
// the reducer alone, with no start check.
test('Run the command again on the listed machines is on before monitoring starts', async () => {
  const user = userEvent.setup()
  const planned = fillSampleMonitor(connectInRegion(startSetup({ ...initialState(), mode: 'advanced' })))
  updateState(() => listedFirst(planned))
  render(<NetworkAgentDemoControls />)
  expect(getState().golive.started).toBe(false)
  expect(rerunMachines(getState())).toEqual(['nyc-netagent-01'])
  expect(rerunButton()).toBeEnabled()

  await user.click(rerunButton())

  expect(rerunMachines(getState())).toEqual([])
  expect(rerunButton()).toBeDisabled()
})

test('Run the command again on the listed machines is off with no machine listed', () => {
  updateState(() => secretLive())
  render(<NetworkAgentDemoControls />)
  expect(rerunMachines(getState())).toEqual([])
  expect(rerunButton()).toBeDisabled()
})

// "Send traps" (step 7): the setup takes 1,204 more traps today, and three senders no setup monitors join
// the ones New devices lists. It waits for monitoring to start, and is on only while traps are in force.
const sendTrapsButton = () => screen.getByRole('button', { name: 'Send traps' })

// Traps turned on after discovery is done are in force once saved (trapsAnswerInForce), as Save changes does.
const trapsOn = (s: NetworkAgentState): NetworkAgentState => applyLiveMonitor(setTraps(s, true))

test('Send traps adds 1,204 to the traps of today each time, while traps are in force', async () => {
  const user = userEvent.setup()
  updateState(() => trapsOn(liveOver()))
  render(<NetworkAgentDemoControls />)
  expect(trapsInForce(getState())).toBe(true)
  expect(sendTrapsButton()).toBeEnabled()
  expect(getState().devices.traps.today).toBe(0)

  await user.click(sendTrapsButton())

  expect(getState().devices.traps.today).toBe(1204)
  expect(getState()).toEqual(sendTraps(trapsOn(liveOver())))
  expect(sendTrapsButton()).toBeEnabled()

  await user.click(sendTrapsButton())

  expect(getState().devices.traps.today).toBe(2408)
})

test('Send traps is off with traps off, and until monitoring has started', () => {
  updateState(() => liveOver())
  const off = render(<NetworkAgentDemoControls />)
  expect(trapsInForce(getState())).toBe(false)
  expect(sendTrapsButton()).toBeDisabled()
  off.unmount()

  // Traps answered Yes in step 2, but monitoring has not started: no traps come in yet.
  updateState(() => trapsOn(discovered()))
  render(<NetworkAgentDemoControls />)
  expect(trapsInForce(getState())).toBe(true)
  expect(getState().golive.started).toBe(false)
  expect(sendTrapsButton()).toBeDisabled()
})

// "Take some devices offline" and "Stop SNMP on a device that still answers ping" (spec §12): the first 32
// monitored devices of the first store site, in address order, stop answering ping and SNMP, so the
// Overview counts them offline; and a head office device that polls with SNMP still answers ping but
// stops answering SNMP, so its metrics stop. The Overview's counts (deviceStatusCounts) and problems are
// read after each click. Each button is off once pressed, and waits for monitoring to start.
// The whole live fleet takes a second or more to build, so the file builds it once.
let liveBuilt: NetworkAgentState | undefined
function liveFleet(): NetworkAgentState {
  if (liveBuilt === undefined) liveBuilt = live()
  return liveBuilt
}
const takeOfflineButton = () => screen.getByRole('button', { name: 'Take some devices offline' })
const stopSnmpButton = () =>
  screen.getByRole('button', { name: 'Stop SNMP on a device that still answers ping' })
const problemTexts = () => problems(getState()).map(({ text }) => text)

test('Take some devices offline takes the first 32 devices of the first store site offline, once', async () => {
  const user = userEvent.setup()
  updateState(() => liveFleet())
  render(<NetworkAgentDemoControls />)
  expect(takeOfflineButton()).toBeEnabled()
  expect(deviceStatusCounts(getState())).toMatchObject({ monitored: 10412, online: 10412, offline: 0 })

  await user.click(takeOfflineButton())

  // The same state the reducer gives, 32 of the 58 devices of the first store, the lowest addresses.
  expect(getState()).toEqual(takeDevicesOffline(liveFleet()))
  const store = ACME_SITES.find(({ kind }) => kind === 'store')!
  const siteDevices = monitoredLoads(liveFleet()).map(({ device }) => device)
    .filter(({ siteId }) => siteId === store.id)
  const first32 = [...siteDevices]
    .sort((a, b) => (ipToNumber(a.ip) ?? 0) - (ipToNumber(b.ip) ?? 0))
    .slice(0, 32).map(({ id }) => id)
  expect(siteDevices).toHaveLength(58)
  expect(getState().devices.offline).toEqual(first32)
  expect(deviceStatusCounts(getState())).toMatchObject({ monitored: 10412, online: 10380, offline: 32 })
  expect(problemTexts()).toContain('32 devices are offline: they missed 3 pings in a row.')
  expect(takeOfflineButton()).toBeDisabled()
})

test('Stop SNMP on a device that still answers ping stops one head office device, which stays online', async () => {
  const user = userEvent.setup()
  updateState(() => liveFleet())
  render(<NetworkAgentDemoControls />)
  expect(stopSnmpButton()).toBeEnabled()
  expect(problemTexts().join(' ')).not.toContain('stopped answering SNMP')

  await user.click(stopSnmpButton())

  expect(getState()).toEqual(stopSnmpOnDevices(liveFleet()))
  const [id, ...rest] = getState().devices.snmpStopped
  const stopped = buildInventory().find((device) => device.id === id)!
  expect(rest).toEqual([])
  expect(stopped.hostname).toMatch(/^NY-NYC-HQ01-/)
  // It still answers ping, so it is online, and the problem says its metrics stopped.
  expect(deviceStatusCounts(getState())).toMatchObject({ monitored: 10412, online: 10412, offline: 0 })
  expect(problemTexts()).toContain('1 device is online but stopped answering SNMP, so its metrics stopped.')
  expect(stopSnmpButton()).toBeDisabled()
})

test('Take some devices offline and Stop SNMP are off until monitoring has started, and Reset clears them', async () => {
  const user = userEvent.setup()
  updateState(() => discovered())
  const before = render(<NetworkAgentDemoControls />)
  expect(getState().golive.started).toBe(false)
  expect(takeOfflineButton()).toBeDisabled()
  expect(stopSnmpButton()).toBeDisabled()
  before.unmount()

  updateState(() => liveFleet())
  await openPanel(user)
  await user.click(takeOfflineButton())
  await user.click(stopSnmpButton())
  expect(deviceStatusCounts(getState())).toMatchObject({ online: 10380, offline: 32 })
  expect(problemTexts()).toContain('1 device is online but stopped answering SNMP, so its metrics stopped.')

  await resetFromPanel(user)

  // The demo is empty again, and so are the events.
  expect(getState().devices).toEqual(initialState().devices)
  expect(takeOfflineButton()).toBeDisabled()
  expect(stopSnmpButton()).toBeDisabled()
})

// "Put a cluster in another network" (step 8): the failover machine is in another network than the
// cluster's machines, so it can't take the cluster's flow, syslog or trap addresses over. Like "Connect a
// cluster's machine" it needs a choice: a list of the clusters that can be put there (canPutInOtherNetwork)
// in step 2's order, and a button. Both are off when none can.
const NETWORK = 'Put a cluster in another network'
const networkGroup = () => within(screen.getByRole('group', { name: NETWORK }))
const networkButton = () => networkGroup().getByRole('button', { name: NETWORK })
const networkList = () => networkGroup().getByRole('combobox', { name: 'Cluster' }) as HTMLSelectElement
const networkChoices = () =>
  within(networkList()).queryAllByRole('option').map((option) => option.textContent)

test('Put a cluster in another network offers Data center, puts it there, and is then off', async () => {
  const user = userEvent.setup()
  updateState(() => dcLive())
  render(<NetworkAgentDemoControls />)
  expect(networkChoices()).toEqual(['Data center'])
  expect(networkButton()).toBeEnabled()
  expect(getState().fleet.otherNetwork).toEqual([])

  await user.click(networkButton())

  expect(getState().fleet.otherNetwork).toEqual(['data-center'])
  expect(networkChoices()).toEqual([])
  expect(networkButton()).toBeDisabled()
  expect(networkList()).toBeDisabled()
  // The other list, "Connect a cluster's machine", is a list of its own, and still offers nothing.
  expect(clusterChoices()).toEqual([])

  // Failing the cluster's flow machine now shows Task 3d's banner: the failover machine can't take its
  // address, which is in another network, so flow sent to it isn't received.
  act(() => updateState((s) => failMachine(s, dcFlow(s)[0])))
  expect(failureBanners(getState())).toEqual([
    expect.stringContaining("can't take over its flow address 10.30.1.31, which is in another network"),
  ])
})

test('Put a cluster in another network is off when no cluster keeps flow or syslog on machines of its own', () => {
  // West and North keep neither, so there is no address the failover machine could be unable to take.
  updateState(() => withClustersLive())
  render(<NetworkAgentDemoControls />)

  expect(networkChoices()).toEqual([])
  expect(networkButton()).toBeDisabled()
  expect(networkList()).toBeDisabled()
})

test('Put a cluster in another network has no start check: where a cluster sits is true before it', async () => {
  const user = userEvent.setup()
  updateState(() => dcJoined())
  render(<NetworkAgentDemoControls />)
  expect(getState().golive.started).toBe(false)
  expect(networkChoices()).toEqual(['Data center'])
  expect(networkButton()).toBeEnabled()

  await user.click(networkButton())

  expect(getState().fleet.otherNetwork).toEqual(['data-center'])
  expect(networkButton()).toBeDisabled()
})

// Where a cluster's machines sit doesn't change in the middle of a failure, so the control is off while
// the failover machine stands in at one of the cluster's flow or syslog places, and says why. A place of
// its SNMP polling is not one of those: it stands in there with the cluster in the other network too,
// only without the trap address.
let dcBuilt: NetworkAgentState | undefined
function dcFleet(): NetworkAgentState {
  if (dcBuilt === undefined) dcBuilt = dcLive()
  return dcBuilt
}
const STANDING_IN = "Not while the failover machine stands in for one of Data center's flow or syslog machines."

test.each(['flow', 'syslog'] as const)(
  'Put a cluster in another network is off, with its reason, while a %s place of the cluster is taken over',
  (kind) => {
    const holder = clusterAddresses(dcFleet(), 'data-center')[kind][0].holder!
    updateState(() => failMachine(dcFleet(), holder))
    render(<NetworkAgentDemoControls />)
    expect(getState().recovery.takeovers).toMatchObject([{ failed: holder, role: kind }])

    expect(networkChoices()).toEqual(['Data center'])
    expect(networkButton()).toBeDisabled()
    expect(networkButton()).toHaveAccessibleDescription(STANDING_IN)
    expect(screen.getByText(STANDING_IN)).toBeInTheDocument()
  },
)

test('Put a cluster in another network stays on while the failover stands in at an SNMP polling place', async () => {
  const user = userEvent.setup()
  const [first] = dcFleet().machines.filter(({ clusters }) => clusters.includes('data-center'))
  updateState(() => failMachine(dcFleet(), first.name))
  render(<NetworkAgentDemoControls />)
  expect(getState().recovery.takeovers).toMatchObject([{ failed: first.name, role: 'snmp' }])

  expect(networkButton()).toBeEnabled()
  expect(screen.queryByText(STANDING_IN)).toBeNull()

  await user.click(networkButton())

  expect(getState().fleet.otherNetwork).toEqual(['data-center'])
})
