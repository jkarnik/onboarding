import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { advance } from '../logic/simulation'
import { liveCompany } from '../logic/testStates'
import { UPGRADE_TICKS, failImagePull, offerUpgrade, upgradeAll } from '../logic/upgrade'
import { FleetMachinesTable } from './FleetMachinesTable'
import { ImagePullAlert } from './ImagePullAlert'
import { UpgradeBanner } from './UpgradeBanner'

// Notes off: these tests are not about them.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)

// The words of the alert for a machine, as the spec gives them.
const alertText = (name: string) =>
  `${name} can't get kTranslate 2.4.1 from your registry. Check that the image is there and that ` +
  'this machine can sign in to the registry.'

// The alert's sentence: the machine's name is in a span of its own (namesKept), so the words are matched
// by the text of the whole paragraph.
const sentence = (name: string) => (_: string, el: Element | null) =>
  el?.tagName === 'P' && el.textContent === alertText(name)

// The roll under way in the company's sample: the first machine upgrades and the other two wait.
const rolling = () => updateState(() => upgradeAll(offerUpgrade(liveCompany())))

// `count` ticks of the demo, with the alert on the page.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

// The row of a machine in the table, by its name and the words of its status.
const rowOf = (name: string, status: string) =>
  screen.getByRole('row', { name: new RegExp(`^${name} .*${status}`) })

test('with no machine that failed to get an image there is no alert', () => {
  rolling()
  const { container } = render(<ImagePullAlert />)
  expect(container).toBeEmptyDOMElement()
})

test('the alert names the machine and what to check, with Try again beside it', () => {
  rolling()
  updateState(failImagePull)
  render(<ImagePullAlert />)
  expect(screen.getByText(sentence(TWO))).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
})

test('the roll stops at that machine, and Try again lets it upgrade', async () => {
  const user = userEvent.setup()
  rolling()
  updateState(failImagePull)
  render(<><ImagePullAlert /><UpgradeBanner /><FleetMachinesTable /></>)

  tick(3 * UPGRADE_TICKS)

  // The first machine is done; the one that can't pull and the one behind it still wait, and nobody
  // upgrades. The banner stays up for the roll.
  const { upgrade } = getState()
  expect([upgrade.done, upgrade.current, upgrade.queue]).toEqual([[ONE], null, [TWO, THREE]])
  expect(screen.getByText('Upgrading to 2.4.1…')).toBeInTheDocument()
  expect(screen.getByText(sentence(TWO))).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Try again' }))

  expect(screen.queryByText(sentence(TWO))).not.toBeInTheDocument()
  expect(rowOf(TWO, 'Upgrading to 2.4.1')).toBeInTheDocument()
  tick(2 * UPGRADE_TICKS)
  expect(getState().upgrade.done).toEqual([ONE, TWO, THREE])
})
