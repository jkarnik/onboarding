// The Demo controls audit (polish Task 1), piece ii: controls 10 to 17 of the panel, in its order. Piece i
// (NetworkAgentDemoControls.audit.test.tsx) holds the first nine and its header says how the audit works;
// this file follows it: each case presses the control's real button, with the screen the spec names beside
// it, and says what the specs say of it. The specs are §10 of the revision's design (2026-11-04), which lists
// the changes to §10 of the original deployment design (2026-10-30), and §12 of the additions' design
// (2026-11-10), with the wording of the sections they point to where a control's words are theirs (§5 for a
// credential that stops working, §6 and §8 for the secret and the access lists).
//
// Piece iii (the controls after Offer an upgrade) has its own file. States come from logic/testStates.ts and
// the reducers; nothing here copies a setup block.
import { beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../test/router'
import { setNotesOn } from '../../components/notes/notesStore'
import { getState, initialState, updateState } from './data/networkAgentStore'
import { startRoles } from './logic/containers'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from './logic/discovery'
import { joinMachine } from './logic/joining'
import { fillSampleMonitor, setTraps } from './logic/monitor'
import { advance } from './logic/simulation'
import { startSetup } from './logic/setup'
import {
  MONITORING_STARTED, connectInRegion, discovered, liveOver, nameOf, savedCluster, sampleReady, settle,
  secretLive, smallClusters, startedFleet, withClustersLive,
} from './logic/testStates'
import { labTrapSender } from './logic/traps'
import { machineUpgradeStatus } from './logic/upgrade'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import { FleetOverview } from './overview/FleetOverview'
import { NewDevicesPage } from './overview/NewDevicesPage'
import { StepExclude } from './setup/StepExclude'
import { StepInstall } from './setup/StepInstall'
import type { NetworkAgentState } from './types'

beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

// A button of the panel or of the page beside it, by the words on it.
const button = (name: string) => screen.getByRole('button', { name })

// A state that is slow to build, built once for the file when a case first asks for it. A state is a value
// and no case changes one, so cases share it.
function once<T>(make: () => T): () => T {
  let made: { value: T } | null = null
  return () => (made ??= { value: make() }).value
}
const wholeFleet = once(startedFleet)

// The lines of the page that read exactly `text`, the innermost elements only. A machine's name is kept
// whole in a span of its own (namesKept), so a line that holds one is not one text node, and the words are
// read as the screen shows them.
const linesReading = (text: string) =>
  screen.queryAllByText((_, el) =>
    el !== null && el.textContent === text && [...el.children].every((child) => child.textContent !== text))

// A machine's rows in the Overview's Machines table (a group of its own with two lines), found by its name,
// and the figure the table gives in a column of its first line: 0 name, 1 role, 2 status, 3 version, 4 load.
const machineRows = (name: string) =>
  screen.getAllByRole('rowgroup').find((group) =>
    within(group).queryAllByRole('cell')[0]?.firstElementChild?.textContent === name) as HTMLElement
const columnOf = (name: string, column: number) =>
  within(machineRows(name)).getAllByRole('cell')[column].textContent ?? ''
const loadOf = (name: string) => Number(columnOf(name, 4).replace('%', ''))

// The Overview as the app lays it out, with the panel beside it and the page its links lead to for new
// devices, which the Overview's Traps line and scheduled alert open.
function renderOverview() {
  return render(
    <TestRouter initialEntries={['/network-agent']}>
      <NetworkAgentDemoControls />
      <Routes>
        <Route path="/network-agent" element={<FleetOverview />} />
        <Route path="/network-agent/new-devices" element={<NewDevicesPage />} />
      </Routes>
    </TestRouter>,
  )
}

describe('Grow the small store clusters', () => {
  beforeAll(() => { wholeFleet() }, 120_000)
  const GROW = 'Grow the small store clusters'
  const STORES = ['stores-north', 'stores-south']
  // Stores north and Stores south, the two small clusters, on the one machine they share (nyc-netagent-02),
  // monitoring started: they load a quarter of it, so nothing alerts.
  const sharing = once(() => joinMachine(settle(startRoles(smallClusters())), { clusters: STORES }))
  // The same with West, a cluster too big to share, beside them.
  const mixed = once(() => {
    const west = savedCluster(sampleReady(), 'West', '10.64.0.0/22')
    const north = savedCluster(west, 'Stores north', '10.64.60.0/25')
    const all = savedCluster(north, 'Stores south', '10.64.60.128/25')
    return joinMachine(settle(startRoles(settle(skipDiscovery(startDiscovery(all))))), { clusters: STORES })
  })
  const SHARED_ALERT =
    'Stores north and Stores south need more than this machine takes. Set up another machine for one of them.'

  // Spec (the additions' §12): the two small store clusters share one machine, "so the click-through shows
  // sharing: ... and the alert when they outgrow it." The press is what makes them outgrow it.
  test('the two clusters outgrow the machine they share and the Overview alerts, with a way out', async () => {
    const user = userEvent.setup()
    updateState(() => sharing())
    renderOverview()
    expect(linesReading(SHARED_ALERT)).toHaveLength(0)
    expect(button(GROW)).toBeEnabled()
    const before = loadOf(nameOf(2))

    await user.click(button(GROW))

    // Four times the load fills the machine past the point where the Overview alerts.
    expect(before).toBeLessThan(40)
    expect(loadOf(nameOf(2))).toBeGreaterThanOrEqual(90)
    expect(linesReading(SHARED_ALERT)).toHaveLength(1)
    // The way out is a machine for one of the two.
    await user.click(button('Add a machine for Stores north and Stores south SNMP polling'))
    expect(screen.getByText('Run one of these commands on the new machine.')).toBeInTheDocument()
    expect(button(GROW)).toBeDisabled()
  })

  // The name says which: a cluster too big to share a machine is left as it was.
  test('grows the small clusters only, not a cluster that is too big to share', async () => {
    const user = userEvent.setup()
    updateState(() => mixed())
    renderOverview()

    await user.click(button(GROW))

    expect(getState().fleet.grownClusters).toEqual(STORES)
    expect(linesReading(SHARED_ALERT)).toHaveLength(1)
  })

  test('is off with no small cluster, before monitoring has started, and once pressed', async () => {
    const user = userEvent.setup()
    updateState(() => wholeFleet())
    const noClusters = render(<NetworkAgentDemoControls />)
    expect(button(GROW)).toBeDisabled()
    noClusters.unmount()

    // The small clusters grow as a live fleet's stores grow: before the start there is nothing to grow.
    updateState(() => smallClusters())
    expect(getState().golive.started).toBe(false)
    const notStarted = render(<NetworkAgentDemoControls />)
    expect(button(GROW)).toBeDisabled()
    notStarted.unmount()

    updateState(() => sharing())
    render(<NetworkAgentDemoControls />)
    expect(button(GROW)).toBeEnabled()
    await user.click(button(GROW))
    expect(button(GROW)).toBeDisabled()
  }, 60_000)
})

describe('Send traps', () => {
  const SEND = 'Send traps'
  // Traps answered Yes in step 2 and saved, as the answer in force after the first discovery is the saved
  // one; monitoring has started.
  const trapsOn = (s: NetworkAgentState): NetworkAgentState => applyLiveMonitor(setTraps(s, true))
  const TODAY = (n: string) => `Traps · ${n} today, each tied to its device`
  const sendersTable = () => screen.getByRole('table', { name: 'Not monitored yet' })
  const senderRows = () => within(within(sendersTable()).getAllByRole('rowgroup')[1]).getAllByRole('row')

  // Spec (the additions' §12): "Send traps: the Traps line counts them, and one from a device not monitored
  // appears in New devices."
  test("the Traps line counts them, and the press adds to what was counted", async () => {
    const user = userEvent.setup()
    updateState(() => trapsOn(liveOver()))
    renderOverview()
    expect(screen.getByText(TODAY('0'))).toBeInTheDocument()

    await user.click(button(SEND))
    expect(screen.getByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith(TODAY('1,204'))))
      .toBeInTheDocument()

    await user.click(button(SEND))
    expect(screen.getByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith(TODAY('2,408'))))
      .toBeInTheDocument()
  })

  test('devices that are not monitored are said to have sent them, and New devices lists them', async () => {
    const user = userEvent.setup()
    updateState(() => trapsOn(liveOver()))
    renderOverview()
    expect(screen.queryByText(/sent traps but aren't monitored/)).not.toBeInTheDocument()

    await user.click(button(SEND))
    const line = screen.getByText(/devices sent traps but aren't monitored/)
    const said = Number(/(\d+) devices sent traps/.exec(line.textContent ?? '')?.[1])
    await user.click(screen.getByRole('link', { name: 'Review' }))

    // Production never scans the lab, so one device of the sample is not found or monitored by it, and it is
    // among the senders; every sender is marked as one that sent traps, and the page lists as many as the
    // line counted.
    expect(senderRows()).toHaveLength(said)
    const addresses = senderRows().map((row) => within(row).getAllByRole('cell')[0].textContent)
    expect(addresses).toContain(labTrapSender())
    for (const row of senderRows()) expect(within(row).getAllByRole('cell')[1]).toHaveTextContent('Sent traps')
  })

  test('is off while traps are off, and before monitoring has started', () => {
    updateState(() => liveOver())
    const off = render(<NetworkAgentDemoControls />)
    expect(button(SEND)).toBeDisabled()
    off.unmount()

    // Traps answered Yes, but nothing receives a trap until monitoring starts.
    updateState(() => trapsOn(discovered()))
    expect(getState().golive.started).toBe(false)
    render(<NetworkAgentDemoControls />)
    expect(button(SEND)).toBeDisabled()
  })
})

describe('Make some devices refuse the failover machine', () => {
  beforeAll(() => { wholeFleet() }, 120_000)

  const REFUSE = 'Make some devices refuse the failover machine'
  // West and North live, with machines joined until the failover machine is in (the first the plan has no
  // work for): it is the 21st machine here.
  const withFailover = once(() => {
    let s = withClustersLive()
    while (s.fleet.roles.failover.length === 0) s = joinMachine(s)
    return settle(s)
  })
  const ASK = 'Add it to their access lists, or they go unpolled while it stands in.'

  // The Overview's problem about devices that don't accept the failover machine, as its sentence: the
  // problem rows are alert rows, and the sentence is the one span of the row that holds it.
  const accessProblems = () => screen.queryAllByText(/devices? (in \S+ )?(doesn't|don't) accept SNMP from the failover/)

  // Spec (the additions' §8 and §12): "Make some devices refuse the failover machine: the access-list
  // problem shows", as "12 devices in Stores don't accept SNMP from the failover machine (10.10.0.50). Add
  // it to their access lists, or they go unpolled while it stands in." in the Overview's Problems.
  test('the Overview has the access-list problem for 12 devices, which "See them" lists', async () => {
    const user = userEvent.setup()
    updateState(() => wholeFleet())
    renderOverview()
    expect(accessProblems()).toHaveLength(0)

    await user.click(button(REFUSE))

    const [problem] = accessProblems()
    expect(accessProblems()).toHaveLength(1)
    // The failover machine is the 23rd, at the address the setup gives it.
    expect(problem.textContent).toBe(`12 devices don't accept SNMP from the failover machine (10.21.0.23). ${ASK}`)

    // "See them" opens the list of the devices the problem is about: the 12, by hostname.
    const seeThem = screen.getAllByRole('button', { name: 'See them' })
      .find((each) => each.getAttribute('aria-describedby') === problem.id) as HTMLElement
    await user.click(seeThem)
    const list = document.getElementById(seeThem.getAttribute('aria-controls') ?? '') as HTMLElement
    expect(within(list).getAllByRole('listitem')).toHaveLength(12)
  })

  // The Demo picks the first cluster in force, so with clusters the problem names it, as the spec's example does.
  test('with clusters in force the problem names the first of them', async () => {
    const user = userEvent.setup()
    updateState(() => withFailover())
    renderOverview()

    await user.click(button(REFUSE))

    const [problem] = accessProblems()
    expect(problem.textContent).toBe(
      `12 devices in West don't accept SNMP from the failover machine (10.21.0.21). ${ASK}`,
    )
  }, 60_000)

  test('is off before monitoring has started, and once pressed', async () => {
    const user = userEvent.setup()
    updateState(() => smallClusters())
    expect(getState().golive.started).toBe(false)
    const notStarted = render(<NetworkAgentDemoControls />)
    expect(button(REFUSE)).toBeDisabled()
    notStarted.unmount()

    updateState(() => wholeFleet())
    render(<NetworkAgentDemoControls />)
    expect(button(REFUSE)).toBeEnabled()
    await user.click(button(REFUSE))
    expect(button(REFUSE)).toBeDisabled()
  })
})

describe('Trigger a scheduled discovery', () => {
  const TRIGGER = 'Trigger a scheduled discovery'
  const SETUP_LINE = 'Last discovery: during setup · Next: tomorrow at 02:14'
  const FOUND_LINE = 'Last discovery: today at 02:14 (scheduled) · 14 new devices · Next: tomorrow at 02:14'
  const ALERT = 'Scheduled discovery found 14 new devices in 3 ranges'

  // Spec (revision 2 §10): "Trigger a scheduled discovery stays, and now also moves the last-discovery line
  // on." The line is the Overview's Discovery section.
  test('moves the last-discovery line from setup to the scheduled discovery that just ran', async () => {
    const user = userEvent.setup()
    updateState(() => liveOver())
    renderOverview()
    expect(screen.getByText(SETUP_LINE)).toBeInTheDocument()

    await user.click(button(TRIGGER))

    expect(screen.queryByText(SETUP_LINE)).not.toBeInTheDocument()
    expect(screen.getByText(FOUND_LINE)).toBeInTheDocument()
  })

  // Spec (the original §10): "trigger a scheduled discovery that finds new devices".
  test('finds new devices: the Overview alerts, and the review page lists them', async () => {
    const user = userEvent.setup()
    updateState(() => liveOver())
    renderOverview()
    expect(screen.queryByText(ALERT)).not.toBeInTheDocument()

    await user.click(button(TRIGGER))
    expect(screen.getByText(ALERT)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Review new devices' }))

    const table = screen.getByRole('table', { name: 'New devices' })
    expect(within(within(table).getAllByRole('rowgroup')[1]).getAllByRole('row')).toHaveLength(14)
  })

  test('is off before monitoring has started, and once the discovery has happened', async () => {
    const user = userEvent.setup()
    updateState(() => discovered())
    expect(getState().golive.started).toBe(false)
    const notStarted = render(<NetworkAgentDemoControls />)
    expect(button(TRIGGER)).toBeDisabled()
    notStarted.unmount()

    updateState(() => liveOver())
    render(<NetworkAgentDemoControls />)
    expect(button(TRIGGER)).toBeEnabled()
    await user.click(button(TRIGGER))
    expect(button(TRIGGER)).toBeDisabled()
  })
})

describe('Change a credential on the devices', () => {
  const CHANGE = 'Change a credential on the devices'
  const SWITCHED =
    'NY-NYC-HQ01-SW1 stopped answering to SNMPv3 user nr-poller. ' +
    'It answers to SNMPv2c community 1, which polling now uses.'
  const NONE = "NY-NYC-HQ01-UPS1 no longer answers to any of the setup's credentials."

  // Spec (the additions' §12 and §5): "one device answers to another of its credentials, and its alert says
  // polling now uses that one; another answers to none, and its alert says it's no longer polled."
  test('one device switches to another of its credentials, and the Overview says polling now uses it', async () => {
    const user = userEvent.setup()
    updateState(() => liveOver())
    renderOverview()
    expect(screen.queryByText(SWITCHED)).not.toBeInTheDocument()

    await user.click(button(CHANGE))

    // One alert and no problem: polling carries on with the other credential, so nothing is wrong to fix.
    expect(screen.getAllByText(SWITCHED)).toHaveLength(1)
  })

  test('another answers to none: its alert says it is no longer polled and Problems list it', async () => {
    const user = userEvent.setup()
    updateState(() => liveOver())
    renderOverview()
    expect(screen.queryByText(NONE)).not.toBeInTheDocument()

    await user.click(button(CHANGE))

    // Twice: the alert, with a link to step 2's credentials that the sentence describes, and, as §5 says,
    // "also listed under Problems as a device issue", with that label.
    const [first, second] = screen.getAllByText(NONE)
    expect(screen.getAllByText(NONE)).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'Edit credentials' })).toHaveAccessibleDescription(NONE)
    const rowOf = (el: HTMLElement) => within(el.parentElement as HTMLElement)
    const firstIsAlert = rowOf(first).queryByText('Device or network issue') === null
    const [alert, problem] = firstIsAlert ? [first, second] : [second, first]
    expect(rowOf(alert).queryByText('Device or network issue')).toBeNull()
    expect(rowOf(problem).getByText('Device or network issue')).toBeInTheDocument()
  })

  // §5: "One works: polling carries on with it, step 4 shows the new one". Step 4's table has the credential
  // each device answered to; the Demo changes it on one head office device.
  test("step 4's table shows the credential the switched device now answers to", async () => {
    const user = userEvent.setup()
    updateState(() => liveOver())
    render(
      <TestRouter>
        <StepExclude onBack={() => {}} onContinue={() => {}} />
        <NetworkAgentDemoControls />
      </TestRouter>,
    )
    await user.type(screen.getByLabelText('Search devices'), 'NY-NYC-HQ01-SW1')
    const answeredBy = () => within(screen.getByText('NY-NYC-HQ01-SW1').closest('tr') as HTMLElement)
      .getAllByRole('cell')[5].textContent
    expect(answeredBy()).toBe('SNMPv3 user nr-poller')

    await user.click(button(CHANGE))

    expect(answeredBy()).toBe('SNMPv2c community 1')
  })

  test('is off before monitoring has started, and once both devices are changed', async () => {
    const user = userEvent.setup()
    updateState(() => discovered())
    expect(getState().golive.started).toBe(false)
    const notStarted = render(<NetworkAgentDemoControls />)
    expect(button(CHANGE)).toBeDisabled()
    notStarted.unmount()

    updateState(() => liveOver())
    render(<NetworkAgentDemoControls />)
    expect(button(CHANGE)).toBeEnabled()
    await user.click(button(CHANGE))
    expect(button(CHANGE)).toBeDisabled()
  })
})

describe("A machine can't read a secret", () => {
  // An advanced setup live on its whole fleet, with its SNMPv3 credential kept in AWS Secrets Manager.
  const advancedLive = once(secretLive)
  // The same with the SNMPv3 user dc-poller added to the setup's credentials, kept in New Relic.
  const withOtherCredential = once(() => secretLive({ dcPoller: true }))
  beforeAll(() => { advancedLive(); withOtherCredential(); wholeFleet() }, 240_000)

  const CUT = "A machine can't read a secret"
  const HEADLINE = "nyc-netagent-01 can't read snmp/acme-retail-v3 from AWS Secrets Manager."

  // Spec (revision 2 §10): "offered once an advanced setup is live with a credential in a secret manager:
  // one machine loses access, its devices carry on with their other credentials, and the Overview raises the
  // alert of §6 step 2" (which names "the credential, the secret manager and the machines that can't read it").
  test('one machine loses access, and one alert names the secret, the manager and the machine', async () => {
    const user = userEvent.setup()
    updateState(() => advancedLive())
    renderOverview()
    expect(button(CUT)).toBeEnabled()
    expect(linesReading(HEADLINE)).toHaveLength(0)

    await user.click(button(CUT))

    // The one machine, in the one alert; its headline is also the fleet's problem for it.
    expect(getState().fleet.secretUnreadable).toHaveLength(1)
    expect(linesReading(HEADLINE)).toHaveLength(2)
    expect(screen.getAllByRole('link', { name: 'Edit credentials' })).toHaveLength(1)
  }, 60_000)

  // §6 step 2: "its devices carry on with their other allowed credentials in order". With the SNMPv3 user
  // dc-poller kept in New Relic too, which the devices the machine polls accept, they carry on with it.
  test('its devices carry on with their other credentials, and raise no alert of their own', async () => {
    const user = userEvent.setup()
    updateState(() => withOtherCredential())
    renderOverview()

    await user.click(button(CUT))

    expect(screen.getAllByText(/^[\d,]+ of its devices now answer to SNMPv3 user dc-poller, which polling uses\.$/))
      .toHaveLength(1)
    expect(screen.queryByText(/answer to none of their other credentials/)).not.toBeInTheDocument()
    // The cut moves the devices once, in the machine's alert: no device has an alert of its own for it.
    expect(screen.queryByText(/stopped answering to/)).not.toBeInTheDocument()
  }, 60_000)

  // §5: "None works: SNMP polling of the device stops, though ping still says whether it's online." The
  // sample's own credentials leave the machine's devices no other credential that they accept.
  test('devices with no other credential lose SNMP polling, which the alert says', async () => {
    const user = userEvent.setup()
    updateState(() => advancedLive())
    renderOverview()

    await user.click(button(CUT))

    expect(screen.getByText(
      /^[\d,]+ of its devices answer to none of their other credentials: SNMP polling has stopped for them, /,
    )).toHaveTextContent("and ping still shows whether they're online.")
  }, 60_000)

  test('is offered only in a live advanced setup that keeps a credential in a secret manager, and once', async () => {
    const user = userEvent.setup()
    // A live setup that keeps nothing in a secret manager.
    updateState(() => wholeFleet())
    const plain = render(<NetworkAgentDemoControls />)
    expect(getState().golive.started).toBe(true)
    expect(button(CUT)).toBeDisabled()
    plain.unmount()

    // Advanced, with the credential kept in the secret manager, but monitoring has not started.
    updateState(() => fillSampleMonitor(connectInRegion(startSetup({ ...initialState(), mode: 'advanced' }))))
    expect(getState().golive.started).toBe(false)
    const notStarted = render(<NetworkAgentDemoControls />)
    expect(button(CUT)).toBeDisabled()
    notStarted.unmount()

    updateState(() => advancedLive())
    render(<NetworkAgentDemoControls />)
    expect(button(CUT)).toBeEnabled()
    await user.click(button(CUT))
    expect(button(CUT)).toBeDisabled()
  }, 60_000)
})

describe('Run the command again on the listed machines', () => {
  const RERUN = 'Run the command again on the listed machines'
  const WAS_BEFORE = "It was installed before the command had your secret manager's access settings."

  // An advanced setup with `before` machines in, then the fill of step 2, which keeps Acme's SNMPv3 credential
  // in AWS Secrets Manager: the store lists the machines that joined before it, since their command had no
  // access settings, and a machine joined after it ran the new command (§6 step 2: "Machines installed before
  // the change run their command again, and step 1 and the Overview list the ones that still need to").
  function filledAfter(before: number, after = 0) {
    let s = connectInRegion(startSetup({ ...initialState(), mode: 'advanced' }))
    for (let i = 1; i < before; i++) s = joinMachine(s)
    updateState(() => s)
    updateState(fillSampleMonitor)
    updateState((now) => {
      let joined = now
      for (let i = 0; i < after; i++) joined = joinMachine(joined)
      return joined
    })
  }
  // The same, live: discovery has run and monitoring has started, so the Overview is the page.
  function liveAfter(before: number) {
    filledAfter(before)
    updateState((now) => {
      const found = settle(skipDiscovery(startDiscovery(now)))
      const golive = { ...MONITORING_STARTED.golive, baseline: found.discovery.snapshot }
      return { ...found, ...MONITORING_STARTED, golive }
    })
  }
  const listing = (machines: string) =>
    `Run the install command again on ${machines}. ${WAS_BEFORE}`

  test("step 1 lists the machine that ran the old command, and the press takes it off the list", async () => {
    const user = userEvent.setup()
    filledAfter(1)
    render(
      <TestRouter>
        <StepInstall onBack={() => {}} onContinue={() => {}} />
        <NetworkAgentDemoControls />
      </TestRouter>,
    )
    expect(linesReading(listing('nyc-netagent-01'))).toHaveLength(1)
    expect(button(RERUN)).toBeEnabled()

    await user.click(button(RERUN))

    expect(linesReading(listing('nyc-netagent-01'))).toHaveLength(0)
    expect(screen.queryByText(/Run the install command again/)).not.toBeInTheDocument()
    expect(button(RERUN)).toBeDisabled()
  })

  test('the Overview lists them too, and every listed machine runs it again at once', async () => {
    const user = userEvent.setup()
    liveAfter(2)
    renderOverview()
    const both =
      "Run the install command again on 2 machines installed before it had your secret manager's access " +
      'settings: nyc-netagent-01, nyc-netagent-02.'
    expect(linesReading(both)).toHaveLength(1)

    await user.click(button(RERUN))

    expect(screen.queryByText(/Run the install command again/)).not.toBeInTheDocument()
    expect(button(RERUN)).toBeDisabled()
  })

  test('a machine that joined after the change ran the new command, and is not listed', async () => {
    filledAfter(1, 1)
    render(<StepInstall onBack={() => {}} onContinue={() => {}} />, { wrapper: TestRouter })
    expect(getState().machines).toHaveLength(2)

    // The list names the first machine alone: the second ran the command that has the settings.
    expect(linesReading(listing('nyc-netagent-01'))).toHaveLength(1)
  })

  test('is off when no machine is listed', () => {
    updateState(() => discovered())
    render(<NetworkAgentDemoControls />)
    expect(button(RERUN)).toBeDisabled()
  })
})

describe('Offer an upgrade', () => {
  beforeAll(() => { wholeFleet() }, 120_000)

  const OFFER = 'Offer an upgrade'
  const AVAILABLE = 'Network Agent 2.4.1 is available'
  const UPGRADING = 'Upgrading to 2.4.1'
  // The failover machine of the whole fleet is the 23rd.
  const FAILOVER = nameOf(23)

  // Ticks the demo until the machine's upgrade is the one under way. The state is asked and not the page,
  // which is read once the ticks are done.
  function tickUntilUpgrading(name: string) {
    act(() => {
      for (let i = 0; i < 100 && machineUpgradeStatus(getState(), name) !== 'upgrading'; i++) {
        updateState(advance)
      }
    })
  }
  // The machines whose row says they are upgrading now.
  const upgradingNow = () =>
    getState().machines.map(({ name }) => name).filter((name) => columnOf(name, 2) === UPGRADING)

  // Spec (revision 2 §10): "Offer an upgrade: the rolling upgrade has the failover machine standing in,
  // machine by machine." The offer is the banner, which names who stands in.
  test("the Overview offers the new version, saying the failover machine stands in for each machine", async () => {
    const user = userEvent.setup()
    updateState(() => wholeFleet())
    renderOverview()
    expect(screen.queryByText(AVAILABLE)).not.toBeInTheDocument()

    await user.click(button(OFFER))

    expect(screen.getByText(AVAILABLE)).toBeInTheDocument()
    expect(screen.getByText(`${FAILOVER} stands in for each machine while it upgrades.`)).toBeInTheDocument()
    expect(button('Upgrade all')).toBeEnabled()
  })

  test('the roll goes machine by machine, and the failover machine stands in for the one upgrading', async () => {
    const user = userEvent.setup()
    updateState(() => wholeFleet())
    renderOverview()
    await user.click(button(OFFER))
    await user.click(button('Upgrade all'))
    expect(screen.getByText(`${UPGRADING}…`)).toBeInTheDocument()

    // Each machine's turn: it alone is upgrading, and the failover machine stands in for it.
    tickUntilUpgrading(nameOf(1))
    expect(upgradingNow()).toEqual([nameOf(1)])
    expect(columnOf(FAILOVER, 2)).toBe(`Standing in for ${nameOf(1)}`)

    tickUntilUpgrading(nameOf(2))
    expect(upgradingNow()).toEqual([nameOf(2)])
    expect(columnOf(FAILOVER, 2)).toBe(`Standing in for ${nameOf(2)}`)
    // The first is done, and is on the new version.
    expect(columnOf(nameOf(1), 2)).toBe('Online')
    expect(columnOf(nameOf(1), 3)).toBe('2.4.1')
    expect(columnOf(nameOf(3), 3)).toBe('2.4.0')
  })

  test('is off before monitoring has started, and once the version is offered', async () => {
    const user = userEvent.setup()
    updateState(() => discovered())
    expect(getState().golive.started).toBe(false)
    const notStarted = render(<NetworkAgentDemoControls />)
    expect(button(OFFER)).toBeDisabled()
    notStarted.unmount()

    updateState(() => wholeFleet())
    render(<NetworkAgentDemoControls />)
    expect(button(OFFER)).toBeEnabled()
    await user.click(button(OFFER))
    expect(button(OFFER)).toBeDisabled()
  })
})
