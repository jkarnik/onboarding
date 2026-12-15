// The Demo controls audit (polish Task 1): each Demo control of the Network Agent does what the spec
// says of it, checked against the specs' words and not against the code's own tests. The specs are §10
// of the revision's design (2026-11-04), which lists the changes to §10 of the original deployment
// design (2026-10-30) and says the rest holds, and §12 of the additions' design (2026-11-10).
//
// One describe block for each control, named for it, in the order of the panel. Each case presses the
// control's real button, with the screen the spec says it changes beside it where the spec names one.
// States are built with logic/testStates.ts and the Demo's own reducers, never by copying a setup
// block; only the Fill in cases build a step 2 by pressing the button, since the fill now depends on
// the setup and its mode.
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TestRouter } from '../../test/router'
import { setNotesOn } from '../../components/notes/notesStore'
import {
  getAccount, getState, initialState, updateAccount, updateState,
} from './data/networkAgentStore'
import { RoleMachineCards } from './golive/RoleMachineCards'
import { RoutingDiagram } from './golive/RoutingDiagram'
import { clusterPlans } from './logic/clusterPlan'
import { advanceDiscovery, skipDiscovery, startDiscovery } from './logic/discovery'
import { excludeCounts } from './logic/exclusions'
import { PREFLIGHT_CHECKS, REGION_FIRST, markCopied, setInstallRegion } from './logic/install'
import { FLOW_PER_MACHINE } from './logic/load'
import { fillSampleMonitor } from './logic/monitor'
import { saveCustomizedProfile } from './logic/profileEditor'
import { clusterRoleFill, roleOf } from './logic/roles'
import { completeStep, setSetupMode, startSetup } from './logic/setup'
import { startNewSetup } from './logic/setups'
import { TICK_MS, advance } from './logic/simulation'
import { roleNeeds, totalNeeded } from './logic/sizing'
import {
  accountOf, connectInRegion, customizedOf, discovered, filledSample, lastMachine, liveOver, nameOf,
  savedAs, settle, startedFleet,
} from './logic/testStates'
import { clusterTrapAddress, trapAddress } from './logic/trapAddresses'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import { NetworkAgentRuntime } from './NetworkAgentRuntime'
import { CapacityAlerts } from './overview/CapacityAlerts'
import { ProfilesTable } from './review/ProfilesTable'
import { StepDiscover } from './setup/StepDiscover'
import { StepExclude } from './setup/StepExclude'
import { StepInstall } from './setup/StepInstall'
import { StepMonitor } from './setup/StepMonitor'
import type { SetupMode } from './types'

beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

// A button of the panel, by the words on it.
const button = (name: string) => screen.getByRole('button', { name })

// A state that is slow to build, built once for the file when a case first asks for it. A state is a
// value and no case changes one, so cases share it.
function once<T>(make: () => T): () => T {
  let made: { value: T } | null = null
  return () => (made ??= { value: make() }).value
}
const discoveredSample = once(discovered)
const wholeFleet = once(startedFleet)
// Acme's advanced sample with its four clusters (the real fill) and discovery run to the end, the
// setup's first machine in. Monitoring has not started: this is step 6 before Start monitoring.
const advancedSample = once(() =>
  settle(skipDiscovery(startDiscovery(
    fillSampleMonitor(setSetupMode(connectInRegion(startSetup(initialState())), 'advanced')),
  ))))

// Setup at step 1 with a data region picked, which a machine needs before it joins (ruled 2026-12-09).
const atStepOne = () => setInstallRegion(startSetup(initialState()), 'US')

describe('Connect the agent now', () => {
  // The first machine's one line in step 1's connection panel, and the line the panel shows while it
  // waits for the agent (Copy was pressed and no machine has joined).
  const SUMMARY = 'nyc-netagent-01 · 1 vCPU / 1 GB · Docker 26.1 · Connected'
  const WAITING = 'Waiting for the agent to connect…'

  // Step 1 with the panel beside it, as the app has them.
  function renderStepOne() {
    return render(
      <TestRouter>
        <StepInstall onBack={() => {}} onContinue={() => {}} />
        <NetworkAgentDemoControls />
      </TestRouter>,
    )
  }

  // Spec: "also shows step 1's connection panel, as Copy does". Copy was never pressed here.
  test('joins the first machine and shows step 1\'s connection panel, with no Copy before it', async () => {
    const user = userEvent.setup()
    updateState(atStepOne)
    renderStepOne()
    expect(getState().install.copied).toBe(false)
    expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()
    expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
    expect(screen.queryByText(PREFLIGHT_CHECKS[0].label)).not.toBeInTheDocument()

    await user.click(button('Connect the agent now'))

    expect(getState().machines.map(({ name }) => name)).toEqual(['nyc-netagent-01'])
    expect(screen.getByText(SUMMARY)).toBeInTheDocument()
    expect(screen.getByText(PREFLIGHT_CHECKS[0].label)).toBeInTheDocument()
    expect(getState().install.copied).toBe(false)
  })

  // The same panel as Copy brings: with Copy pressed it waits for the agent, and the button ends the wait.
  test('ends the wait that Copy starts, in the same panel', async () => {
    const user = userEvent.setup()
    updateState(() => markCopied(atStepOne()))
    renderStepOne()
    expect(screen.getByRole('status')).toHaveTextContent(WAITING)
    expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()

    await user.click(button('Connect the agent now'))

    expect(screen.getByText(SUMMARY)).toBeInTheDocument()
    expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  })

  test('is off while no data region is picked, and says so; on once one is', async () => {
    const user = userEvent.setup()
    updateState(() => startSetup(initialState()))
    render(<NetworkAgentDemoControls />)
    expect(button('Connect the agent now')).toBeDisabled()
    expect(screen.getByText(REGION_FIRST)).toBeInTheDocument()

    act(() => updateState(atStepOne))
    expect(button('Connect the agent now')).toBeEnabled()
    await user.click(button('Connect the agent now'))
    expect(getState().machines).toHaveLength(1)
    // Connected, so there is nothing left to skip.
    expect(button('Connect the agent now')).toBeDisabled()
  })
})

describe("Fill in Acme Retail's ranges and credentials", () => {
  const FILL = "Fill in Acme Retail's ranges and credentials"
  const RANGES = '10.10.0.0/16\n10.64.0.0/16\n10.200.0.0/16'

  // Step 2 of a setup whose agent is connected, in the mode given. The mode is set before the fill, as
  // the fill reads it.
  const atStepTwo = (mode: SetupMode) =>
    setSetupMode(connectInRegion(startSetup(initialState())), mode)

  // Step 2's screen with the panel beside it, as the app has them.
  function renderStepTwo() {
    return render(
      <TestRouter>
        <StepMonitor onBack={() => {}} onContinue={() => {}} />
        <NetworkAgentDemoControls />
      </TestRouter>,
    )
  }
  const targetsBox = () => screen.getByRole('textbox', { name: /^IP ranges and individual IPs/ })
  const flowBox = () => screen.getByRole('textbox', { name: /^Expected flow records per second/ })
  const syslogBox = () => screen.getByRole('textbox', { name: /^Expected syslog messages per second/ })

  // First setup, simple: revision 2's sample as it stands (revision 2 §9, §10; the additions' §12). Its
  // Never scan (the lab) and the two expected volumes are filled; the two rules of step 4 are not.
  test('the first setup, simple: the ranges, the credentials, the Never scan list and the two volumes', async () => {
    const user = userEvent.setup()
    updateState(() => atStepTwo('simple'))
    renderStepTwo()

    await user.click(button(FILL))

    const { monitor, review } = getState()
    expect(targetsBox()).toHaveValue(RANGES)
    expect(flowBox()).toHaveValue('12,000')
    expect(syslogBox()).toHaveValue('3,000')
    expect(monitor).toMatchObject({
      targetsText: RANGES, flow: true, syslog: true, flowRate: '12,000', syslogRate: '3,000',
    })
    // Two credentials, an SNMPv2c community and an SNMPv3 user, which a simple setup keeps in New Relic.
    expect(monitor.credentials.map(({ version }) => version)).toEqual(['v2c', 'v3'])
    expect(monitor.credentials[1]).toMatchObject({ user: 'nr-poller' })
    expect(monitor.credentials[1]).not.toHaveProperty('secretName')
    // Step 2's Never scan is the lab's /24, and it shows in step 2; there is no IP exclusion, and none of
    // step 4's rules are made.
    expect(monitor.neverScanText).toBe('10.10.30.0/24')
    expect(screen.getByRole('textbox', { name: /^Never scan/ })).toHaveValue('10.10.30.0/24')
    expect(screen.queryByRole('heading', { name: /Exclude IP ranges/ })).not.toBeInTheDocument()
    expect(review.rules).toEqual([])
    // A simple setup has no clusters, and traps are on (the additions' §12).
    expect(monitor.clusters).toEqual([])
    expect(screen.queryByText('Clusters (optional)')).not.toBeInTheDocument()
    expect(monitor.traps).toBe(true)
  })

  // First setup, advanced: also the SNMPv3 credential kept in AWS Secrets Manager as snmp/acme-retail-v3
  // (revision 2 §10), and the four clusters (the additions' §12).
  test('the first setup, advanced: also the secret in AWS Secrets Manager and the four clusters', async () => {
    const user = userEvent.setup()
    updateState(() => atStepTwo('advanced'))
    renderStepTwo()

    await user.click(button(FILL))

    const { monitor, review } = getState()
    expect(monitor.targetsText).toBe(RANGES)
    expect([monitor.flowRate, monitor.syslogRate]).toEqual(['12,000', '3,000'])
    expect(monitor.neverScanText).toBe('10.10.30.0/24')
    expect(review.rules).toEqual([])
    expect(monitor.credentials[1]).toEqual({ id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' })
    expect(monitor.secretManager.kind).toBe('aws')
    expect(screen.getByText('AWS Secrets Manager · snmp/acme-retail-v3')).toBeInTheDocument()
    expect(monitor.traps).toBe(true)

    // Data center, Stores and the two small store clusters, in step 2's list and on its screen.
    expect(monitor.clusters.map(({ name }) => name))
      .toEqual(['Data center', 'Stores', 'Stores north', 'Stores south'])
    const [dataCenter, stores, north, south] = monitor.clusters
    expect(dataCenter.targetsText).toBe('10.10.0.0/20\n10.10.16.0/21')
    expect(dataCenter).toMatchObject({ credentials: 'own', flow: true, syslog: true })
    expect(dataCenter.ownCredentials).toMatchObject([{ version: 'v3', user: 'dc-poller' }])
    expect([dataCenter.flowRate, dataCenter.syslogRate]).toEqual(['4,000', '800'])
    expect(stores).toMatchObject({ credentials: 'own', flow: false, syslog: false })
    expect(stores.ownCredentials).toMatchObject([{ version: 'v2c' }])
    // The two small ones share the setup's credentials, in 10.64.60.0/24 as the spec has them.
    for (const small of [north, south]) {
      expect(small).toMatchObject({ credentials: 'setup', flow: false, syslog: false })
      expect(small.targetsText.startsWith('10.64.60.')).toBe(true)
    }
    for (const { name } of monitor.clusters) {
      expect(screen.getByText(new RegExp(`^${name} · `))).toBeInTheDocument()
    }

    // Every cluster has real devices once discovery has run over the ranges.
    const found = settle(skipDiscovery(startDiscovery(getState())))
    expect(clusterPlans(found).map(({ devices }) => devices > 0)).toEqual([true, true, true, true])
    // Traps: the setup's trap address is 10.20.0.23 UDP 162, held by an SNMP polling machine in no
    // cluster (the first machine, here). Data center, which keeps its flow and syslog on its own
    // machines, has a trap address of its own; the other clusters send to the setup's.
    expect(trapAddress(found)).toMatchObject({ address: '10.20.0.23 UDP 162', holder: nameOf(1) })
    expect(clusterTrapAddress(found, 'data-center')).not.toBeNull()
    expect(['stores', 'stores-north', 'stores-south'].map((id) => clusterTrapAddress(found, id)))
      .toEqual([null, null, null])
  })

  // A second setup: the Lab's sample in place of Production's (revision 2 §9: "Acme Retail – Lab"). It is
  // the setup the panel acts on once it is picked, and Production, which is live, stays as it was.
  test('a second setup: the Lab sample in place of Production\'s, and Production left alone', async () => {
    const user = userEvent.setup()
    updateAccount(() => startNewSetup(accountOf(liveOver())))
    const production = getAccount().setups[0]
    renderStepTwo()

    await user.click(button(FILL))

    const lab = getState()
    expect(lab.id).toBe('setup-2')
    // The lab's own range and the HQ's four core switches, the sample's credentials, no flow, no syslog,
    // nothing on Never scan, no clusters and no traps.
    expect(lab.monitor).toMatchObject({
      targetsText: '10.10.30.0/24\n10.10.24.9-10.10.24.12', flow: false, syslog: false, flowRate: '',
      syslogRate: '', clusters: [], traps: false,
    })
    expect(lab.monitor.credentials.map(({ version }) => version)).toEqual(['v2c', 'v3'])
    expect(lab.monitor.neverScanText).toBe('')
    expect(lab.review.rules).toEqual([])
    expect(targetsBox()).toHaveValue('10.10.30.0/24\n10.10.24.9-10.10.24.12')
    // It polls SNMP every 300 seconds.
    expect(lab.polling.defaults.snmp).toEqual({ on: true, seconds: 300 })
    // Discovery finds its 68 devices, and the plan is 1 SNMP machine and the failover machine.
    const found = settle(skipDiscovery(startDiscovery(lab)))
    expect(excludeCounts(found).found).toBe(68)
    expect(roleNeeds(found)).toMatchObject({ snmp: 1, flow: 0, syslog: 0, failover: 1 })
    expect(getAccount().setups[0]).toBe(production)
  })

  // Pressed again, the fill changes nothing. The panel turns the button off exactly when its reducer would
  // return the same state, so the check is that the button is off after the first press (a click on an off
  // button is skipped, so nothing is clicked) and that the fill, run again, hands the very state back. In
  // every kind of setup the fill reaches.
  test.each<[string, () => void]>([
    ['simple', () => updateState(() => atStepTwo('simple'))],
    ['advanced', () => updateState(() => atStepTwo('advanced'))],
    ['a second setup', () => updateAccount(() => startNewSetup(accountOf(liveOver())))],
  ])('a second press changes nothing: %s', async (_name, arrange) => {
    const user = userEvent.setup()
    arrange()
    renderStepTwo()
    expect(button(FILL)).toBeEnabled()

    await user.click(button(FILL))

    expect(button(FILL)).toBeDisabled()
    expect(fillSampleMonitor(getState())).toBe(getState())
  })
})

describe('Skip discovery to the end', () => {
  // Setup at step 3 with the sample in step 2, discovery started and `ticks` ticks in.
  function discoveringAt(ticks: number) {
    let s = startDiscovery(filledSample(connectInRegion(startSetup(initialState()))))
    for (let i = 0; i < ticks; i++) s = advanceDiscovery(s)
    return { ...s, currentStep: 'discover' as const }
  }
  const progress = () => screen.getByRole('progressbar', { name: 'Discovery progress' })

  function renderStepThree() {
    return render(
      <TestRouter>
        <StepDiscover onBack={() => {}} onContinue={() => {}} />
        <NetworkAgentDemoControls />
      </TestRouter>,
    )
  }

  test('ends a running discovery at once: full bar, the devices found, Continue open', async () => {
    const user = userEvent.setup()
    updateState(() => discoveringAt(10))
    renderStepThree()
    expect(progress()).not.toHaveAttribute('aria-valuenow', '100')
    expect(screen.getByRole('status')).not.toHaveTextContent('Discovery finished')
    // Step 3 waits for the discovery to finish before it lets the customer on.
    expect(button('Continue')).toBeDisabled()
    expect(screen.getByText('Discovery is still running.')).toBeInTheDocument()

    await user.click(button('Skip discovery to the end'))

    expect(getState().discovery.status).toBe('done')
    expect(progress()).toHaveAttribute('aria-valuenow', '100')
    expect(screen.getByRole('status')).toHaveTextContent(
      // The lab's 64 are never scanned, so 10,150 of the 10,214 SNMP devices answer, and the 542 that answer only ping are all found.
      'Discovery finished: 10,692 devices found · 10,150 answer SNMP · 542 answer ping only',
    )
    expect(button('Continue')).toBeEnabled()
    expect(button('Continue to Exclude devices')).toBeEnabled()
    expect(screen.queryByText('Discovery is still running.')).not.toBeInTheDocument()
  })

  test('is off before discovery has started and after it has ended', async () => {
    const user = userEvent.setup()
    updateState(() => filledSample(connectInRegion(startSetup(initialState()))))
    render(<NetworkAgentDemoControls />)
    // Step 2 is filled in and Start discovery has not been pressed.
    expect(button('Skip discovery to the end')).toBeDisabled()

    act(() => updateState(startDiscovery))
    expect(button('Skip discovery to the end')).toBeEnabled()
    await user.click(button('Skip discovery to the end'))
    expect(button('Skip discovery to the end')).toBeDisabled()
  })
})

describe("Add Acme Retail's exclusion rules", () => {
  const ADD = "Add Acme Retail's exclusion rules"
  // The sample in step 2 as the fill leaves it, discovery run to the end, on the step the customer has
  // got as far as.
  function discoveredAt(step: 'monitor' | 'discover' | 'exclude') {
    let s = settle(skipDiscovery(startDiscovery(filledByFill())))
    for (const done of ['install', 'monitor', 'discover'] as const) {
      if (s.currentStep === step) break
      s = completeStep(s, done)
    }
    return s
  }
  // The real fill, as the Fill in button gives it: the lab on Never scan and no rule of step 4.
  const filledByFill = () => fillSampleMonitor(connectInRegion(startSetup(initialState())))

  const countLine = (text: string) =>
    screen.getByText((_, element) => element?.textContent === text)

  function renderStepFour() {
    return render(
      <TestRouter>
        <StepExclude onBack={() => {}} onContinue={() => {}} />
        <NetworkAgentDemoControls />
      </TestRouter>,
    )
  }

  // Spec: "offered in step 4: it adds the printer and camera rules there, since rules by MAC vendor or
  // hostname are made only in step 4"; with the lab never scanned they leave the 9,870 of the sample.
  test('adds the printer and camera rules in step 4, and the sample still reaches 9,870 devices', async () => {
    const user = userEvent.setup()
    updateState(() => discoveredAt('exclude'))
    renderStepFour()
    expect(countLine('10,150 to monitor · 0 excluded')).toBeInTheDocument()

    await user.click(button(ADD))

    expect(getState().review.rules).toEqual([
      { id: 'rule-1', kind: 'hostname', value: 'printer' },
      { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
    ])
    expect(screen.getByText('Hostname contains printer · removes 38 devices')).toBeInTheDocument()
    expect(screen.getByText('MAC vendor Axis Communications · removes 242 devices')).toBeInTheDocument()
    expect(countLine('9,870 to monitor · 280 excluded')).toBeInTheDocument()
    // Nothing is left to add.
    expect(button(ADD)).toBeDisabled()
  })

  test('is off until step 4 can be opened, in step 2 and step 3', () => {
    updateState(() => discoveredAt('monitor'))
    const { unmount } = render(<NetworkAgentDemoControls />)
    expect(button(ADD)).toBeDisabled()
    unmount()

    updateState(() => discoveredAt('discover'))
    render(<NetworkAgentDemoControls />)
    expect(button(ADD)).toBeDisabled()
  })
})

describe("Merge a draft profile's PR", () => {
  // The state is built once, before the cases, so no case's own time goes on it.
  beforeAll(() => { discoveredSample() }, 120_000)

  const MERGE = "Merge a draft profile's PR"
  // The three models with no profile, in the order of the catalog, which is the order the control
  // merges them in. A draft is a Local profile until its pull request merges.
  const RUCKUS = 'RUCKUS ICX 8200-48PF'
  const LTE = 'Northlink LTE-200'
  const PDU = 'Voltrix PDU-24'

  function renderTable() {
    return render(
      <TestRouter>
        <ProfilesTable backTo="/network-agent/profiles" />
        <NetworkAgentDemoControls />
      </TestRouter>,
    )
  }
  // The Type cell of a profile's row (Profile, Type, Devices, Metrics).
  function typeOf(name: string): string | null {
    const table = screen.getByRole('table', { name: 'Profiles' })
    const row = within(table).getAllByRole('rowgroup').slice(1).find((group) =>
      within(group).getAllByRole('cell')[0].firstElementChild?.textContent === name)
    if (row === undefined) throw new Error(`The table has no row for ${name}`)
    return within(row).getAllByRole('cell')[1].textContent
  }

  // Spec (revision 2 §10): "an unchanged draft turns Standard; a changed one stays Local". The Ruckus
  // draft has been customized by the customer first, so it is the changed one.
  test('an unchanged draft turns Standard and a changed one stays Local, in the order of the catalog', async () => {
    const user = userEvent.setup()
    updateState(() =>
      saveCustomizedProfile(discoveredSample(), 'ruckus-icx-8200-48pf', customizedOf(112, 2)))
    renderTable()
    expect([RUCKUS, LTE, PDU].map(typeOf)).toEqual(['Local', 'Local', 'Local'])

    await user.click(button(MERGE))
    expect([RUCKUS, LTE, PDU].map(typeOf)).toEqual(['Local', 'Local', 'Local'])
    expect(getState().drafts['ruckus-icx-8200-48pf'].merged).toBe(true)

    await user.click(button(MERGE))
    expect([RUCKUS, LTE, PDU].map(typeOf)).toEqual(['Local', 'Standard', 'Local'])

    await user.click(button(MERGE))
    expect([RUCKUS, LTE, PDU].map(typeOf)).toEqual(['Local', 'Standard', 'Standard'])
    // All three have merged: nothing is left to merge.
    expect(button(MERGE)).toBeDisabled()
  })

  test('is off until a draft is in use, with its pull request open', () => {
    updateState(() => filledSample(connectInRegion(startSetup(initialState()))))
    render(<NetworkAgentDemoControls />)
    // No discovery has found a device model with no profile yet.
    expect(button(MERGE)).toBeDisabled()
  })
})

// The roles of the 23 machines of Acme's plan, in the order the machines join (revision 2 §5 rule 4 and
// §9): SNMP polling until it has enough machines (-01 to -12), then flow (-13 to -20), then syslog
// (-21 and -22), then failover (-23).
const JOIN_ORDER = [
  ...Array(12).fill('snmp'), ...Array(8).fill('flow'), ...Array(2).fill('syslog'), 'failover',
]

// Step 6's machine cards beside the panel, as the app has them, and the heading that counts them.
function renderCards() {
  return render(
    <>
      <RoleMachineCards />
      <NetworkAgentDemoControls />
    </>,
  )
}
const machinesHeading = () => screen.getByText(/^Machines · \d+ of 23 connected$/).textContent

describe('Add a machine', () => {
  // The state is built once, before the cases, so no case's own time goes on it.
  beforeAll(() => { discoveredSample() }, 120_000)

  test('the next machine joins and gets the next role, in the order of the plan', async () => {
    const user = userEvent.setup({ delay: null })
    updateState(() => discoveredSample())
    render(<NetworkAgentDemoControls />)
    // The first machine is in and polls SNMP.
    expect(roleOf(getState(), nameOf(1))?.role).toBe('snmp')

    for (let n = 2; n <= 23; n++) {
      await user.click(button('Add a machine'))

      const machine = getState().machines[n - 1]
      expect(machine).toMatchObject({ name: nameOf(n), vcpu: 1, memoryGb: 1, status: 'connected' })
      expect(roleOf(getState(), nameOf(n))?.role).toBe(JOIN_ORDER[n - 1])
    }
    // The 23 machines hold the 12, 8, 2 and 1 of the plan.
    const { roles } = getState().fleet
    expect([roles.snmp, roles.flow, roles.syslog, roles.failover].map((names) => names.length))
      .toEqual([12, 8, 2, 1])
  }, 30_000)

  // Step 6's cards count the machine as it joins, and its card is Connected.
  test('the machine shows on step 6 as connected, under its role', async () => {
    const user = userEvent.setup()
    updateState(() => discoveredSample())
    renderCards()
    expect(machinesHeading()).toBe('Machines · 1 of 23 connected')

    await user.click(button('Add a machine'))

    expect(machinesHeading()).toBe('Machines · 2 of 23 connected')
    expect(screen.getByRole('heading', { level: 4, name: 'SNMP polling · 2 of 12' })).toBeInTheDocument()
    expect(screen.getAllByText('Connected')).toHaveLength(2)
  })

  test('is off until the first machine has connected', async () => {
    const user = userEvent.setup()
    updateState(() => atStepOne())
    render(<NetworkAgentDemoControls />)
    expect(button('Add a machine')).toBeDisabled()

    await user.click(button('Connect the agent now'))
    expect(button('Add a machine')).toBeEnabled()
  })
})

describe('Add every machine the plan needs', () => {
  // The state is built once, before the cases, so no case's own time goes on it.
  beforeAll(() => { discoveredSample(); advancedSample() }, 120_000)

  const EVERY = 'Add every machine the plan needs'

  // Spec: "with 23 machines, one at a time is too slow for a demo. They join in order, quickly enough
  // to watch the cards turn Connected."
  test('the 22 machines still to come join one a tick, in order, and the cards turn Connected', async () => {
    const user = userEvent.setup()
    updateState(() => discoveredSample())
    renderCards()
    expect(screen.getAllByText('Connected')).toHaveLength(1)

    await user.click(button(EVERY))
    // Queued and none in yet; pressing again would queue the same machines, so the button waits.
    expect(machinesHeading()).toBe('Machines · 1 of 23 connected')
    expect(button(EVERY)).toBeDisabled()

    // One machine a tick, each with its role as it joins. The cards are read at the first tick, at the
    // turn from one role to the next and at the end; between those the ticks run in one batch.
    let joined = 1
    for (const checkpoint of [2, 12, 13, 21, 23]) {
      act(() => {
        while (joined < checkpoint) {
          updateState(advance)
          joined++
          expect(getState().machines.map(({ name }) => name))
            .toEqual(Array.from({ length: joined }, (_, i) => nameOf(i + 1)))
          expect(roleOf(getState(), nameOf(joined))?.role).toBe(JOIN_ORDER[joined - 1])
        }
      })
      expect(machinesHeading()).toBe(`Machines · ${checkpoint} of 23 connected`)
      expect(screen.getAllByText('Connected')).toHaveLength(checkpoint)
    }
    expect(screen.queryByText(/· Waiting ·/)).not.toBeInTheDocument()
    expect(getState().fleet.joining).toBe(0)
    expect(button(EVERY)).toBeDisabled()
  }, 30_000)

  // Spec: "quickly enough to watch the cards turn Connected". Run on the app's own clock
  // (NetworkAgentRuntime ticks `advance` every TICK_MS), with fake timers: after the press the first tick
  // brings in one machine and not the plan, and every machine of the plan is Connected 15 seconds after.
  describe('on the app\'s clock', () => {
    afterEach(() => vi.useRealTimers())

    test('every machine is Connected within 15 seconds of the press, and not at the first tick', () => {
      vi.useFakeTimers()
      updateState(() => discoveredSample())
      render(
        <>
          <NetworkAgentRuntime />
          <RoleMachineCards />
          <NetworkAgentDemoControls />
        </>,
      )
      expect(machinesHeading()).toBe('Machines · 1 of 23 connected')

      // A real click, with the timers faked: user-event would wait on them.
      fireEvent.click(button(EVERY))
      act(() => { vi.advanceTimersByTime(TICK_MS) })

      expect(machinesHeading()).toBe('Machines · 2 of 23 connected')
      expect(getState().machines.length).toBeLessThan(23)

      act(() => { vi.advanceTimersByTime(15_000 - TICK_MS) })

      expect(getState().machines).toHaveLength(23)
      expect(getState().fleet.joining).toBe(0)
      expect(machinesHeading()).toBe('Machines · 23 of 23 connected')
      expect(screen.getAllByText('Connected')).toHaveLength(23)
    }, 60_000)
  })

  // The plan of an advanced setup holds its clusters' machines too, and "every machine the plan needs"
  // brings them all: the step 6 heading ends with every machine of the plan connected.
  test('in the advanced sample it brings in the clusters\' machines too, until the plan is full', async () => {
    const user = userEvent.setup()
    updateState(() => advancedSample())
    renderCards()
    const total = totalNeeded(getState())

    await user.click(button(EVERY))
    act(() => {
      for (let i = 0; i < 100 && getState().fleet.joining > 0; i++) updateState(advance)
    })

    expect(getState().machines).toHaveLength(total)
    expect(screen.getByText(`Machines · ${total} of ${total} connected`)).toBeInTheDocument()
    expect(button(EVERY)).toBeDisabled()
  }, 120_000)

  test('is off until the plan is known, and then queues exactly what is still needed', async () => {
    const user = userEvent.setup()
    // The agent is connected but discovery has not run, so what the plan needs is not known yet.
    updateState(() => connectInRegion(startSetup(initialState())))
    const { unmount } = render(<NetworkAgentDemoControls />)
    expect(button(EVERY)).toBeDisabled()
    unmount()

    // Four machines are in by hand: 19 are still needed.
    updateState(() => discoveredSample())
    render(<NetworkAgentDemoControls />)
    for (let i = 0; i < 3; i++) await user.click(button('Add a machine'))
    await user.click(button(EVERY))
    expect(getState().fleet.joining).toBe(19)
  })
})

describe("Connect a cluster's machine", () => {
  // The state is built once, before the cases, so no case's own time goes on it.
  beforeAll(() => { advancedSample() }, 120_000)

  const CONNECT = "Connect a cluster's machine"

  const group = () => screen.getByRole('group', { name: CONNECT })
  const clusterList = () => within(group()).getByRole('combobox', { name: 'Cluster' })
  const choices = () => within(clusterList()).getAllByRole('option').map((option) => option.textContent)
  // The machines named for a cluster hold its roles, so how many of each role it has is its fill.
  const held = (id: string) => {
    const { snmp, flow, syslog } = clusterRoleFill(getState(), id)
    return [snmp.held, flow.held, syslog.held]
  }

  // Spec (the additions' §12): "Connect a cluster's machine, choosing the cluster."
  test('offers each cluster that is short of a machine, and the two small store clusters together', () => {
    updateState(() => advancedSample())
    render(<NetworkAgentDemoControls />)

    expect(choices()).toEqual([
      'Data center', 'Stores', 'Stores north', 'Stores south', 'Stores north + Stores south',
    ])
  })

  test('a machine joins named for the cluster picked, and takes its roles in the order SNMP, flow, syslog', async () => {
    const user = userEvent.setup({ delay: null })
    updateState(() => advancedSample())
    renderCards()
    // Data center's plan, as the additions' §12 has it: its flow on 3 machines of its own and its syslog on
    // 1, so the setup's own flow needs 5 (8,000 records) and its syslog 2 (2,200 messages).
    const [dataCenter] = clusterPlans(getState())
    expect([dataCenter.flowMachines, dataCenter.syslogMachines]).toEqual([3, 1])
    expect(roleNeeds(getState())).toMatchObject({ flow: 5, syslog: 2 })
    await user.selectOptions(clusterList(), 'Data center')

    const sequence: string[] = []
    const needs = clusterRoleFill(getState(), 'data-center')
    const total = needs.snmp.need + needs.flow.need + needs.syslog.need
    for (let i = 0; i < total; i++) {
      const before = held('data-center')
      await user.click(button(CONNECT))
      const after = held('data-center')
      const role = (['snmp', 'flow', 'syslog'] as const).find((_, k) => after[k] === before[k] + 1)
      sequence.push(role ?? 'none')
      expect(lastMachine(getState()).clusters).toEqual(['data-center'])
    }

    expect(sequence).toEqual([
      ...Array(needs.snmp.need).fill('snmp'), ...Array(needs.flow.need).fill('flow'),
      ...Array(needs.syslog.need).fill('syslog'),
    ])
    // Step 6's cards say the machines are Data center's, and the cluster is no longer on offer.
    expect(screen.getAllByText('For Data center')).toHaveLength(total)
    expect(choices()).not.toContain('Data center')
  }, 30_000)

  test('the two small store clusters share one machine', async () => {
    const user = userEvent.setup()
    updateState(() => advancedSample())
    renderCards()
    await user.selectOptions(clusterList(), 'Stores north + Stores south')

    await user.click(button(CONNECT))

    // One machine, named for both, and both are done: neither is offered again.
    expect(lastMachine(getState()).clusters).toEqual(['stores-north', 'stores-south'])
    expect(screen.getAllByText('For Stores north and Stores south')).toHaveLength(1)
    expect(choices()).toEqual(['Data center', 'Stores'])
  })

  test('is off, with its list, until discovery is done', () => {
    updateState(() => fillSampleMonitor(setSetupMode(connectInRegion(startSetup(initialState())), 'advanced')))
    render(<NetworkAgentDemoControls />)

    expect(button(CONNECT)).toBeDisabled()
    expect(clusterList()).toBeDisabled()
  })
})

describe('Raise flow volume', () => {
  // The state is built once, before the cases, so no case's own time goes on it.
  beforeAll(() => { wholeFleet() }, 120_000)

  const RAISE = 'Raise flow volume'
  // On the simple fill with no clusters: startedFleet is the whole Acme fleet of the sample's plan,
  // 23 machines, monitoring started. The advanced numbers are the additions' own pins.
  const FLOW_ALERT = 'Flow is at 94% of what its 8 machines take'

  function renderFlow() {
    return render(
      <TestRouter>
        <CapacityAlerts />
        <RoutingDiagram kind="flow" />
        <NetworkAgentDemoControls />
      </TestRouter>,
    )
  }
  const diagram = () => screen.getByRole('region', { name: 'How flow reaches New Relic' })

  // Spec (revision 2 §10): "Measured flow grows from 12,000 to 15,000 records a second, above what eight
  // flow machines take (~13,600). The flow capacity alert appears."
  test('flow grows from 12,000 to 15,000 records a second and the flow capacity alert appears', async () => {
    const user = userEvent.setup()
    updateState(() => wholeFleet())
    expect([getState().mode, getState().monitor.clusters]).toEqual(['simple', []])
    renderFlow()
    // 12,000 over the 8 flow machines is about 1,500 each, and nothing alerts.
    expect(within(diagram()).getByText('8 machines · ~1,500 records a second each')).toBeInTheDocument()
    expect(screen.queryByText(FLOW_ALERT)).not.toBeInTheDocument()

    await user.click(button(RAISE))

    // 15,000 over the same 8 is about 1,875 each, which is more than the 8 take: ~13,600 in all.
    expect(8 * FLOW_PER_MACHINE).toBe(13_600)
    expect(within(diagram()).getByText('8 machines · ~1,875 records a second each')).toBeInTheDocument()
    expect(screen.getByText(FLOW_ALERT)).toBeInTheDocument()
    expect(screen.getByText(/Point some of their devices at the machine you add, once it connects\.$/))
      .toBeInTheDocument()
    // It happens once.
    expect(button(RAISE)).toBeDisabled()
  })

  // Spec: "when the next machine joins it becomes a ninth flow machine, and the flow diagram shows its
  // address with some devices pointed at it." The diagram draws each machine's share: the ninth
  // machine's address takes devices off the eight, whose share of the 15,000 falls.
  test('the next machine to join becomes a ninth flow machine, and the diagram shows its address', async () => {
    const user = userEvent.setup()
    updateState(() => wholeFleet())
    renderFlow()
    await user.click(button(RAISE))

    await user.click(button('Add a machine'))

    // The 24th machine takes flow slot 8, after the eight at 10.20.0.31 to 10.20.0.38; -23 stays the
    // failover machine.
    expect(roleOf(getState(), nameOf(24))).toEqual({ role: 'flow', slot: 8 })
    expect(roleOf(getState(), nameOf(23))?.role).toBe('failover')
    expect(within(diagram()).getByText('9 machines · ~1,667 records a second each')).toBeInTheDocument()
    expect(within(diagram()).getByText('10.20.0.31 to 10.20.0.39 UDP 9995')).toBeInTheDocument()
    expect(within(diagram()).getByText(`on ${nameOf(24)}`)).toBeInTheDocument()
    expect(within(diagram()).getByRole('button', { name: 'Copy 10.20.0.39' })).toBeInTheDocument()
    // Nine machines take the 15,000, so the alert is gone.
    expect(screen.queryByText(FLOW_ALERT)).not.toBeInTheDocument()
  })

  test('is off before monitoring has started and while flow is off', () => {
    updateState(() => discoveredSample())
    const { unmount } = render(<NetworkAgentDemoControls />)
    expect(button(RAISE)).toBeDisabled()
    unmount()

    updateState(() => savedAs(wholeFleet(), { flow: false }))
    render(<NetworkAgentDemoControls />)
    expect(button(RAISE)).toBeDisabled()
  })
})
