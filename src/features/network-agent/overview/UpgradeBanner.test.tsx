import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { addMachine } from '../logic/machines'
import { advance } from '../logic/simulation'
import { liveOver, running } from '../logic/testStates'
import { UPGRADE_TICKS, offerUpgrade, upgradeAll, upgradeMachine } from '../logic/upgrade'
import { UpgradeBanner } from './UpgradeBanner'

beforeEach(() => localStorage.clear())

// The names the machines join under: the first is the agent's own, and the Demo adds the others.
const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)

const BANNER = 'Network Agent 2.4.1 is available'

const upgradeAllButton = () => screen.getByRole('button', { name: 'Upgrade all' })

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

test('Upgrade all starts the rolling upgrade, and the banner goes as no machine is left to offer', async () => {
  const user = userEvent.setup()
  updateState(offered)
  render(<UpgradeBanner />)

  await user.click(upgradeAllButton())

  // The first machine is being upgraded and the other two wait, in the order they joined.
  expect(getState().upgrade).toMatchObject({ current: ONE, queue: [TWO, THREE] })
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upgrade all' })).not.toBeInTheDocument()
})

test('stays while any machine can still be upgraded, and Upgrade all takes only those', async () => {
  const user = userEvent.setup()
  updateState(() => upgradeMachine(offered(), THREE))
  render(<UpgradeBanner />)

  // The third machine is being upgraded on its own. The other two are still on offer.
  expect(screen.getByText(BANNER)).toBeInTheDocument()

  await user.click(upgradeAllButton())

  // They wait behind it, in the order they joined, and nothing is left to offer.
  expect(getState().upgrade).toMatchObject({ current: THREE, queue: [ONE, TWO] })
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
})

test('is gone once every machine is done', () => {
  updateState(() => upgradeAll(offered()))
  render(<UpgradeBanner />)

  tick(3 * UPGRADE_TICKS)

  expect(getState().upgrade.done).toEqual([ONE, TWO, THREE])
  expect(screen.queryByText(BANNER)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Upgrade all' })).not.toBeInTheDocument()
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
