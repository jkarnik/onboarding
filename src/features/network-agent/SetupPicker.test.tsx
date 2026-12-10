import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom'
import { NotesLayout } from '../../components/notes/NotesLayout'
import { getAccount, getState, updateAccount } from './data/networkAgentStore'
import { pickSetup, renameSetup, startNewSetup } from './logic/setups'
import { SetupPicker } from './SetupPicker'

beforeEach(() => localStorage.clear())

// Shows how the router got to the current page and where it is, e.g. "PUSH /network-agent/setup/install".
// POP is the first page, PUSH a link or button, REPLACE a redirect.
function Where() {
  const type = useNavigationType()
  const { pathname } = useLocation()
  return <div data-testid="where">{`${type} ${pathname}`}</div>
}

const where = () => screen.getByTestId('where').textContent

// Switching on the router's two coming behaviors keeps its warnings about them out of the test output.
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }

// The picker as a Network Agent page shows it, inside the notes layout the page has, on the Profiles
// page. The pages that place it have their own tests, so the page itself is not drawn here.
function renderPicker() {
  return render(
    <MemoryRouter initialEntries={['/network-agent/profiles']} future={ROUTER_FUTURE}>
      <NotesLayout><SetupPicker /></NotesLayout>
      <Where />
    </MemoryRouter>,
  )
}

const setupList = () => screen.getByRole('combobox', { name: 'Setup' })

// Starts the account's setups one after the other: the first is "Acme Retail – Production" and the
// second "Acme Retail – Lab". The first is picked, as it is for a customer who added the Lab and
// went back.
function startSetups(count: number) {
  updateAccount((a) => {
    let next = a
    for (let i = 0; i < count; i += 1) next = startNewSetup(next)
    return pickSetup(next, 'setup-1')
  })
}

test('nothing with one setup', () => {
  startSetups(1)
  renderPicker()

  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add a setup' })).not.toBeInTheDocument()
  // No note either: the pin and its card are there only while the picker is.
  expect(screen.queryByRole('img', { name: /^Note \d+$/ })).not.toBeInTheDocument()
  expect(screen.queryAllByLabelText(/^Note \d+: /)).toHaveLength(0)
})

// The third setup is renamed, so the list shows the name the customer gave it and not the default
// for its number, and the second is picked, so neither the first nor the last is chosen by chance.
test('lists the setups by name, the picked one chosen', () => {
  startSetups(3)
  updateAccount((a) => ({
    ...a,
    setups: a.setups.map((s) => (s.id === 'setup-3' ? renameSetup(s, 'Branch offices') : s)),
    pickedId: 'setup-2',
  }))
  renderPicker()

  expect(within(setupList()).getAllByRole('option').map((o) => o.textContent)).toEqual([
    'Acme Retail – Production', 'Acme Retail – Lab', 'Branch offices',
  ])
  expect(setupList()).toHaveDisplayValue('Acme Retail – Lab')
})

// Overview, Profiles and Flow show the picked setup, so picking is all the list does: the page stays
// where it is (the router has not moved) and shows the other setup's data.
test('choosing a setup picks it', async () => {
  const user = userEvent.setup()
  startSetups(2)
  renderPicker()
  expect(getState().name).toBe('Acme Retail – Production')

  await user.selectOptions(setupList(), 'Acme Retail – Lab')

  expect(getAccount().pickedId).toBe('setup-2')
  expect(getState().name).toBe('Acme Retail – Lab')
  expect(setupList()).toHaveDisplayValue('Acme Retail – Lab')
  expect(where()).toBe('POP /network-agent/profiles')
})

// The new setup goes at the end and is picked, and its step 1 is pushed, not replaced, so the
// browser's Back returns to the page the customer was on.
test("Add a setup opens the new setup's step 1", async () => {
  const user = userEvent.setup()
  startSetups(2)
  renderPicker()

  await user.click(screen.getByRole('button', { name: 'Add a setup' }))

  expect(getAccount().setups).toHaveLength(3)
  expect(getAccount().setups[2]).toMatchObject({
    id: 'setup-3', name: 'Acme Retail – Setup 3', status: 'setup', currentStep: 'install',
  })
  expect(getAccount().pickedId).toBe('setup-3')
  expect(setupList()).toHaveDisplayValue('Acme Retail – Setup 3')
  expect(where()).toBe('PUSH /network-agent/setup/install')
})

// The note is pinned on the picker as a whole, the list and the button together, and `inline`: the pin
// comes right after them rather than at a corner over them. The picker is drawn inside the notes
// layout, as the pages draw it, and the layout numbers the pin 1. jsdom does no layout and the layout
// counts a width it cannot measure as wide, so the card is listed in the rail and not under the
// picker, and it is still found by its label.
test('the picker carries its note', () => {
  startSetups(2)
  renderPicker()

  const controls = screen.getByRole('button', { name: 'Add a setup' }).parentElement?.parentElement
  expect(controls).toContainElement(setupList())
  expect(controls?.nextElementSibling).toBe(screen.getByRole('img', { name: 'Note 1' }))
  expect(screen.getByLabelText('Note 1: Setups')).toBeInTheDocument()
})

// A setup can be given any name, so the picker is as wide whatever the name: the list has the same
// room as the sample's names need (220px) and narrows where there is less, the row never wraps, and
// Add a setup keeps its words on one line, so the name is what gives way. The list says the whole
// name in its title, for the one it cuts (with an ellipsis, the list's own style).
test('a long name is cut in the list and stays whole in its title, and the row never wraps', () => {
  const LONG = 'Acme Retail – Production – North America East Coast and Great Lakes Region Data Centers'
  startSetups(2)
  updateAccount((a) => ({
    ...a, setups: a.setups.map((s) => (s.id === 'setup-1' ? renameSetup(s, LONG) : s)),
  }))
  renderPicker()

  expect(setupList()).toHaveAttribute('title', LONG)
  expect(setupList()).toHaveStyle({ textOverflow: 'ellipsis' })
  const room = setupList().closest('label')?.parentElement as HTMLElement
  expect(room).toHaveStyle({ flexGrow: '0', flexShrink: '1', flexBasis: '220px', minWidth: '0' })
  const controls = room.parentElement as HTMLElement
  expect(controls).toHaveStyle({ display: 'flex', flexWrap: 'nowrap', minWidth: '0' })
  const add = screen.getByRole('button', { name: 'Add a setup' }).parentElement as HTMLElement
  expect(add.parentElement).toBe(controls)
  expect(add).toHaveStyle({ flexShrink: '0', whiteSpace: 'nowrap' })
})

test("the list's title is the picked setup's name, and follows the pick", async () => {
  const user = userEvent.setup()
  startSetups(2)
  renderPicker()
  expect(setupList()).toHaveAttribute('title', 'Acme Retail – Production')

  await user.selectOptions(setupList(), 'Acme Retail – Lab')

  expect(setupList()).toHaveAttribute('title', 'Acme Retail – Lab')
})
