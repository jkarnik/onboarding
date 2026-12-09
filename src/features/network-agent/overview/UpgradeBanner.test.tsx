import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { startRoles } from '../logic/containers'
import { failMachine } from '../logic/failover'
import { addMachine } from '../logic/machines'
import { REPLACE_WAIT_TICKS, startReplacement } from '../logic/recovery'
import { advance } from '../logic/simulation'
import {
  fleetOf, liveOver, nameOf, running, settle, startedFleet, withFailoverMachine,
} from '../logic/testStates'
import { UPGRADE_TICKS, offerUpgrade, upgradeAll, upgradeMachine } from '../logic/upgrade'
import type { NetworkAgentState } from '../types'
import { FleetMachinesTable } from './FleetMachinesTable'
import { RecoveryPanel } from './RecoveryPanel'
import { UpgradeBanner } from './UpgradeBanner'

beforeEach(() => localStorage.clear())

// The names the machines join under: the first is the agent's own, and the Demo adds the others.
const [ONE, TWO, THREE, FOUR] = [1, 2, 3, 4].map((n) => `nyc-netagent-0${n}`)

const BANNER = 'Network Agent 2.4.1 is available'

// What the banner says while the upgrade rolls, in place of the offer.
const ROLLING = 'Upgrading to 2.4.1…'

const upgradeAllButton = () => screen.getByRole('button', { name: 'Upgrade all' })

// The banner's text: a status region, so a screen reader announces the words that change in it, and
// the element that takes the focus after a press.
const bannerText = () => screen.getByRole('status')

// The banner's own words, the first line of its text: the line under it says who stands in.
const bannerWords = () => bannerText().firstElementChild?.textContent

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

// The banner over the Machines table, as the Overview lays them out, for the changes that the table
// shows in its rows and the banner answers.
const renderWithTable = () => render(<><UpgradeBanner /><FleetMachinesTable /></>)

// The row of a machine in the table, by its name and the words of its status.
const rowOf = (name: string, status: string) =>
  screen.getByRole('row', { name: new RegExp(`^${name} .*${status}`) })

// `count` ticks of the demo, with the banner on the page.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

// The demo once monitoring has started on the presenter's three machines, with every collector
// running, and the new version on offer.
const offered = () => offerUpgrade(running())

test('shows nothing before a new version is offered', () => {
  updateState(() => running())
  const { container } = render(<UpgradeBanner />)

  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upgrade all' })).not.toBeInTheDocument()
  expect(container).toBeEmptyDOMElement()
})

test('shows nothing when the version is offered and no machine has joined to take it', () => {
  updateState(() => offerUpgrade(liveOver()))
  const { container } = render(<UpgradeBanner />)

  expect(getState().upgrade.offered).toBe(true)
  expect(getState().machines).toHaveLength(0)
  expect(container).toBeEmptyDOMElement()
})

test('names the new version and offers Upgrade all once it is offered', () => {
  updateState(() => running())
  render(<UpgradeBanner />)

  act(() => updateState(offerUpgrade))

  expect(screen.getByText(BANNER)).toBeInTheDocument()
  expect(upgradeAllButton()).toBeInTheDocument()
})

// What the banner says about who runs a machine's work while it upgrades: the failover machine of the
// presenter's whole fleet, started (startedFleet), or the machines pausing where there is none.
const STANDS_IN = 'nyc-netagent-23 stands in for each machine while it upgrades.'
const PAUSES = "Each machine's work pauses while it upgrades."

// The whole fleet, started, built on first use and shared: building it ticks through discovery and 22
// joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function up(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

// The plan's 22 machines and no failover machine, started: nobody stands in for a machine that upgrades.
const withoutFailover = (): NetworkAgentState => settle(startRoles(fleetOf(22)))

test('the upgrade banner says who stands in, the failover machine by name', () => {
  updateState(() => offerUpgrade(up()))
  render(<UpgradeBanner />)

  const text = screen.getByText(BANNER)
  const stands = screen.getByText(STANDS_IN)
  expect(stands.parentElement).toBe(text.parentElement)
  expect(follows(text, stands)).toBe(true)
  expect(upgradeAllButton()).toBeInTheDocument()
})

test('the line about who stands in is the same through the roll', () => {
  updateState(() => upgradeAll(offerUpgrade(up())))
  render(<UpgradeBanner />)

  expect(screen.getByText(ROLLING)).toBeInTheDocument()
  expect(screen.getByText(STANDS_IN)).toBeInTheDocument()
  tick(UPGRADE_TICKS)
  expect(screen.getByText(STANDS_IN)).toBeInTheDocument()
})

test('with no failover machine the banner says each machine\'s work pauses', () => {
  updateState(() => offerUpgrade(withoutFailover()))
  render(<UpgradeBanner />)

  expect(screen.getByText(BANNER)).toBeInTheDocument()
  expect(screen.getByText(PAUSES)).toBeInTheDocument()
  expect(screen.queryByText(/stands in/)).not.toBeInTheDocument()
})

test('the failover machine that has stopped responding stands in for nobody', () => {
  updateState(() => failMachine(offerUpgrade(up()), nameOf(23)))
  render(<UpgradeBanner />)

  expect(screen.getByText(PAUSES)).toBeInTheDocument()
  expect(screen.queryByText(/stands in/)).not.toBeInTheDocument()
})

test('Upgrade all starts the rolling upgrade, and the banner stays to say so, with no button', async () => {
  const user = userEvent.setup()
  updateState(offered)
  render(<UpgradeBanner />)

  await user.click(upgradeAllButton())

  // The first machine is being upgraded and the other two wait, in the order they joined. The banner
  // stays for as long as they do, in the place of the offer, and nothing is left for a button to do.
  expect(getState().upgrade).toMatchObject({ current: ONE, queue: [TWO, THREE] })
  expect(bannerWords()).toBe(ROLLING)
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

// The button that is pressed takes itself off the page, and the focus with it. The banner stays, so
// the alerts below do not move up under the second click of a double-click, and its text takes the
// focus, so a keyboard user keeps their place.
test('pressing Upgrade all from the keyboard moves the focus to the banner', async () => {
  const user = userEvent.setup()
  updateState(offered)
  render(<UpgradeBanner />)
  upgradeAllButton().focus()

  await user.keyboard('{Enter}')

  expect(bannerText()).toHaveFocus()
})

// Only a press moves the focus. The banner that comes with the offer, and the one on a page that
// opens while the upgrade rolls, leave it where it is.
test('the offer does not take the focus', () => {
  updateState(() => running())
  render(<UpgradeBanner />)

  act(() => updateState(offerUpgrade))

  expect(bannerWords()).toBe(BANNER)
  expect(bannerText()).not.toHaveFocus()
  expect(document.body).toHaveFocus()
})

test('a banner that opens while the upgrade rolls does not take the focus', () => {
  updateState(() => upgradeAll(offered()))
  render(<UpgradeBanner />)

  expect(bannerWords()).toBe(ROLLING)
  expect(bannerText()).not.toHaveFocus()
  expect(document.body).toHaveFocus()
})

// One machine is handed to the roll on its own, as it is when "Upgrade all" is pressed, and the table's
// row for it says so. The machines that can be upgraded are one fewer and nothing has the focus, so the
// banner takes it.
test("a machine upgraded on its own keeps the banner too, and the focus moves to it", () => {
  updateState(offered)
  renderWithTable()

  act(() => updateState((s) => upgradeMachine(s, THREE)))

  // The third machine is being upgraded on its own. The other two are still on the old version, but
  // while one machine is upgrading the banner has nothing to offer, so it says so and has no button.
  expect(getState().upgrade).toMatchObject({ current: THREE, queue: [] })
  expect(rowOf(THREE, 'Upgrading to 2.4.1')).toBeInTheDocument()
  expect(bannerWords()).toBe(ROLLING)
  expect(bannerText()).toHaveFocus()
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upgrade all' })).not.toBeInTheDocument()
})

// The banner is on the page already, saying the same words before and after, and one machine fewer
// can be upgraded with the focus on the page's body, so the focus has to move all the same.
test('a machine handed to the roll while another is upgrading moves the focus to the banner as well', () => {
  updateState(() => upgradeMachine(offered(), THREE))
  render(<UpgradeBanner />)
  expect(bannerWords()).toBe(ROLLING)
  expect(bannerText()).not.toHaveFocus()

  act(() => updateState((s) => upgradeMachine(s, ONE)))

  expect(getState().upgrade).toMatchObject({ current: THREE, queue: [ONE] })
  expect(bannerWords()).toBe(ROLLING)
  expect(bannerText()).toHaveFocus()
})

test('stays through the last machine of the roll, and is gone once every machine is done', () => {
  updateState(() => upgradeAll(offered()))
  const { container } = render(<UpgradeBanner />)

  // The third machine is in its last tick: the roll is not over, so the banner is still there.
  tick(3 * UPGRADE_TICKS - 1)
  expect(getState().upgrade).toMatchObject({ current: THREE, done: [ONE, TWO] })
  expect(bannerWords()).toBe(ROLLING)

  tick(1)

  expect(getState().upgrade.done).toEqual([ONE, TWO, THREE])
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upgrade all' })).not.toBeInTheDocument()
  expect(container).toBeEmptyDOMElement()
})

// The focus moves off the banner only when the banner goes. When the roll ends and a machine is still on
// the old version, the banner stays, with the offer in place of "Upgrading…", and keeps the focus.
test('a roll that ends with a machine still on the old version leaves the focus on the banner', () => {
  updateState(offered)
  render(<UpgradeBanner />)
  act(() => updateState((s) => upgradeMachine(s, THREE)))
  expect(bannerText()).toHaveFocus()

  tick(UPGRADE_TICKS)

  expect(bannerWords()).toBe(BANNER)
  expect(bannerText()).toHaveFocus()
})

test('offers Upgrade all again once the roll is over and a machine is still on the old version', async () => {
  const user = userEvent.setup()
  updateState(() => upgradeMachine(upgradeMachine(offered(), ONE), TWO))
  render(<UpgradeBanner />)

  // The first two machines are upgraded on their own, one after the other. The banner is there for the
  // whole roll, saying so.
  tick(2 * UPGRADE_TICKS - 1)
  expect(bannerWords()).toBe(ROLLING)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()

  // When it is over the third machine is the only one left on 2.4.0, and the banner offers it again.
  tick(1)
  expect(getState().upgrade).toMatchObject({ current: null, queue: [], done: [ONE, TWO] })
  expect(bannerWords()).toBe(BANNER)

  await user.click(upgradeAllButton())

  expect(getState().upgrade).toMatchObject({ current: THREE, queue: [] })
  expect(bannerWords()).toBe(ROLLING)
  expect(bannerText()).toHaveFocus()
})

test('stays away for a machine that joins after the others were upgraded', () => {
  // The install command pulls the latest image, so a machine that joins after the offer is on the
  // new version already, and there is nothing for the banner to offer.
  updateState(() => upgradeAll(offered()))
  render(<UpgradeBanner />)
  tick(3 * UPGRADE_TICKS)
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()

  act(() => updateState(addMachine))

  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upgrade all' })).not.toBeInTheDocument()
})

// A machine that has stopped responding is passed over by the roll and can't be upgraded, so it is no
// reason for the banner to stay once the others are done. The fourth machine stands by as the failover
// machine here, so it takes the work of the one that failed and the failure is covered: with no
// failover machine the roll waits for such a failure to be covered, and does not end.
test('a machine that stopped responding does not keep the banner: it goes once the others are done', async () => {
  const user = userEvent.setup()
  updateState(() => advance(failMachine(offerUpgrade(withFailoverMachine(running(4))), TWO)))
  renderWithTable()

  // The other three can be upgraded, so the offer stands. Upgrade all rolls through those three.
  expect(bannerWords()).toBe(BANNER)
  await user.click(upgradeAllButton())
  expect(getState().upgrade).toMatchObject({ current: ONE, queue: [THREE, FOUR] })
  expect(bannerWords()).toBe(ROLLING)

  tick(3 * UPGRADE_TICKS)

  // Every machine that responds runs the new version. The one that failed is still Offline, and there
  // is nothing the banner can offer it until it is replaced.
  expect(getState().upgrade).toMatchObject({ current: null, queue: [], done: [ONE, THREE, FOUR] })
  expect(rowOf(TWO, 'Offline')).toBeInTheDocument()
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upgrade all' })).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

// A failure is no press, so it moves no focus, even though one machine fewer can be upgraded.
test('a machine that stops responding while the offer stands leaves the focus where it is', () => {
  updateState(() => offerUpgrade(running(4)))
  render(<><button>Elsewhere</button><UpgradeBanner /></>)
  screen.getByRole('button', { name: 'Elsewhere' }).focus()

  act(() => updateState((s) => failMachine(s, TWO)))

  // The other three can still be upgraded, so the offer stands.
  expect(bannerWords()).toBe(BANNER)
  expect(upgradeAllButton()).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus()
})

// The Overview lays the replacement's panel out above the banner. When the new machine joins it is on the
// new version already, so one machine fewer can be upgraded and the banner's count falls. That is no
// press, and the panel has just put the focus on its "Restored from…" line, so the banner leaves it there.
// Only a press takes its button off the page and leaves the focus on the body, and then the banner takes it.
test('a replacement that joins while the offer stands leaves the focus on the restored line', () => {
  updateState(() => startReplacement(advance(failMachine(offered(), TWO)), TWO))
  render(<><RecoveryPanel /><UpgradeBanner /></>)
  expect(screen.getByText(BANNER)).toBeInTheDocument()

  tick(REPLACE_WAIT_TICKS)

  expect(screen.getByText(/^Restored from your saved setup/)).toHaveFocus()
  // The other two machines are still on the old version, so the offer stands, with nothing taken from it.
  expect(screen.getByText(BANNER)).not.toHaveFocus()
  expect(upgradeAllButton()).toBeInTheDocument()
})
