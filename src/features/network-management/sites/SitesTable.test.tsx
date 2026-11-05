import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { nmStore, useNetworkManagement } from '../data/networkManagementStore'
import { DEFAULT_NAMING_RULE, siteNameFromHostname } from '../logic/siteNaming'
import { TOPOLOGY_RUN_TICKS, advanceTopology, runTopologyNow, sitesView } from '../logic/topology'
import { NamingRuleEditor } from './NamingRuleEditor'
import { SitesTable } from './SitesTable'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

type User = ReturnType<typeof userEvent.setup>

const SPEC_SUMMARY = '121 sites named by the rule · 2 need a name'

// The two sites with no tags show their entity IDs for names, so a Rename button calls them by it.
// They come first, in this order.
const FIRST_ID = 'site-str214'
const SECOND_ID = 'site-str215'

// The sites the tests list: the HQ, a data center and the two sites with no tags.
const SHOWN = new Set([
  ...ACME_SITES.slice(0, 2).map((site) => site.id),
  ...ACME_SITES.filter((site) => siteNameFromHostname(DEFAULT_NAMING_RULE, site.hostnameExample) === null).map(
    (site) => site.id,
  ),
])

// The page in little: the naming editor above the list, both on the store like the page. The list
// has only the sites above, because 123 rows make every query and every render slow.
function MiniPage() {
  const rows = sitesView(useNetworkManagement()).filter((row) => SHOWN.has(row.id))
  return (
    <>
      <NamingRuleEditor />
      <SitesTable rows={rows} />
    </>
  )
}

// Runs the job to the end, as the ticker would. A run before the page renders gives it sites to list.
function finishRun() {
  nmStore.update(runTopologyNow)
  for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) nmStore.update(advanceTopology)
}

// The naming editor's preview is a table of a few sites too, so the list is asked for by its name.
const sitesList = () => within(screen.getByRole('table', { name: 'Sites' }))

// The Rename button of a site, named after the site as the list shows it.
const renameButton = (site: string) => sitesList().getByRole('button', { name: `Rename ${site}` })

// The row of a site, found by its Rename button.
const rowOf = (button: HTMLElement) => within(button.closest('tr') as HTMLElement)

const nameBox = () => screen.getByLabelText('Site name')
const saveButton = () => screen.getByRole('button', { name: 'Save' })
const cancelButton = () => screen.getByRole('button', { name: 'Cancel' })

// Opens the box of a site and swaps what is in it for `text`, which is blank for no name at all.
async function enterName(user: User, button: HTMLElement, text: string) {
  await user.click(button)
  await user.clear(nameBox())
  if (text !== '') await user.type(nameBox(), text)
}

// Opens the box of a site, types a name and saves it.
async function rename(user: User, button: HTMLElement, text: string) {
  await enterName(user, button, text)
  await user.click(saveButton())
}

test('renames a site and keeps it after another run', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await rename(user, renameButton('New York HQ'), 'Headquarters')
  const renamed = rowOf(renameButton('Headquarters'))
  expect(renamed.getByText('Headquarters')).toBeInTheDocument()
  expect(renamed.getByText('Renamed')).toHaveStyle({ color: 'var(--muted)' })
  expect(sitesList().queryByText('New York HQ')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()

  // The job runs again and builds the same sites. It does not touch the rename.
  act(finishRun)
  expect(nmStore.get().topology).toMatchObject({ status: 'done', runs: 2 })
  expect(rowOf(renameButton('Headquarters')).getByText('Renamed')).toBeInTheDocument()
  expect(sitesList().queryByText('New York HQ')).not.toBeInTheDocument()
})

test('names a site that showed its entity ID', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  expect(sitesList().getByText(FIRST_ID)).toBeInTheDocument()
  expect(sitesList().getByText(SECOND_ID)).toBeInTheDocument()

  await rename(user, renameButton(FIRST_ID), 'Kiosk store')
  const named = rowOf(renameButton('Kiosk store'))
  expect(named.getByText('Kiosk store')).toBeInTheDocument()
  expect(named.getByText('Renamed')).toBeInTheDocument()
  expect(named.queryByText(FIRST_ID)).not.toBeInTheDocument()
  expect(sitesList().queryByText(FIRST_ID)).not.toBeInTheDocument()
  expect(sitesList().getByText(SECOND_ID)).toBeInTheDocument()
  // The site has a name of its own, so it no longer needs one.
  expect(screen.getByText('121 sites named by the rule · 1 needs a name · 1 renamed')).toBeInTheDocument()

  // With the other one named too, no site shows its entity ID.
  await rename(user, renameButton(SECOND_ID), 'Lab store')
  expect(sitesList().queryByText(SECOND_ID)).not.toBeInTheDocument()
  expect(sitesList().getAllByText('Renamed')).toHaveLength(2)
  expect(screen.getByText('121 sites named by the rule · 0 need a name · 2 renamed')).toBeInTheDocument()
})

test('a blank save brings back the tag name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  await rename(user, renameButton('New York HQ'), 'Headquarters')
  expect(screen.getByText('120 sites named by the rule · 2 need a name · 1 renamed')).toBeInTheDocument()

  await rename(user, renameButton('Headquarters'), '')
  const hq = rowOf(renameButton('New York HQ'))
  expect(hq.getByText('New York HQ')).toBeInTheDocument()
  expect(hq.queryByText('Renamed')).not.toBeInTheDocument()
  expect(sitesList().queryByText('Headquarters')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
})

test('a blank save on a site the customer named brings back its entity ID', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  await rename(user, renameButton(FIRST_ID), 'Kiosk store')

  // Spaces alone are blank too.
  await rename(user, renameButton('Kiosk store'), '   ')
  expect(sitesList().getByText(FIRST_ID)).toBeInTheDocument()
  expect(sitesList().getByText(SECOND_ID)).toBeInTheDocument()
  expect(sitesList().queryByText('Renamed')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
})

test('cancel keeps the old name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  // A site the rule names.
  await enterName(user, renameButton('New York HQ'), 'Headquarters')
  await user.click(cancelButton())
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()
  expect(rowOf(renameButton('New York HQ')).queryByText('Renamed')).not.toBeInTheDocument()
  expect(sitesList().queryByText('Headquarters')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})

  // A site that has been renamed keeps its rename.
  await rename(user, renameButton('New York HQ'), 'Headquarters')
  await enterName(user, renameButton('Headquarters'), 'Something else')
  await user.click(cancelButton())
  expect(rowOf(renameButton('Headquarters')).getByText('Renamed')).toBeInTheDocument()
  expect(sitesList().queryByText('Something else')).not.toBeInTheDocument()
  expect(Object.values(nmStore.get().renames)).toEqual(['Headquarters'])
})

test('every site has a Rename button named after it', () => {
  finishRun()
  render(<MiniPage />)

  const buttons = sitesList().getAllByRole('button')
  expect(buttons).toHaveLength(SHOWN.size)
  buttons.forEach((button) => expect(button).toHaveTextContent('Rename'))
  // The two sites that show their entity ID come first.
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
    `Rename ${FIRST_ID}`,
    `Rename ${SECOND_ID}`,
    'Rename New York HQ',
    'Rename Dallas Data Center',
  ])
  expect(sitesList().queryByText('Renamed')).not.toBeInTheDocument()
})

test('a site that gets a name drops out of the top of the list and keeps the focus', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  const labels = () => sitesList().getAllByRole('button').map((button) => button.getAttribute('aria-label'))

  await rename(user, renameButton(FIRST_ID), 'Kiosk store')
  // It no longer shows its entity ID, so it takes its place in the list, after the sites above it.
  expect(labels()).toEqual([
    `Rename ${SECOND_ID}`, 'Rename New York HQ', 'Rename Dallas Data Center', 'Rename Kiosk store',
  ])
  expect(renameButton('Kiosk store')).toHaveFocus()

  // A blank save takes the name away, and the site goes back to the top.
  await rename(user, renameButton('Kiosk store'), '')
  expect(labels()).toEqual([
    `Rename ${FIRST_ID}`, `Rename ${SECOND_ID}`, 'Rename New York HQ', 'Rename Dallas Data Center',
  ])
  expect(renameButton(FIRST_ID)).toHaveFocus()
})

test('the box opens with the name the site has, and Save and Cancel beside it', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()

  await user.click(renameButton('New York HQ'))
  const hq = within(nameBox().closest('tr') as HTMLElement)
  expect(nameBox()).toHaveValue('New York HQ')
  expect(hq.getByRole('button', { name: 'Save' })).toBeInTheDocument()
  expect(hq.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  // The box takes the place of the name, and the row's Rename button steps aside.
  expect(hq.queryByRole('button', { name: /^Rename/ })).not.toBeInTheDocument()
  expect(hq.queryByText('New York HQ')).not.toBeInTheDocument()
  await user.click(cancelButton())

  // A site that shows its entity ID starts with that in the box, like any other name.
  await user.click(renameButton(FIRST_ID))
  expect(nameBox()).toHaveValue(FIRST_ID)
})

test('saving trims the name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await rename(user, renameButton('Dallas Data Center'), '  Dallas data center  ')
  expect(Object.values(nmStore.get().renames)).toEqual(['Dallas data center'])
  expect(rowOf(renameButton('Dallas data center')).getByText('Renamed')).toBeInTheDocument()
})

test('saving the name a site already has is not a rename', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await user.click(renameButton('New York HQ'))
  await user.click(saveButton())
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
  expect(rowOf(renameButton('New York HQ')).queryByText('Renamed')).not.toBeInTheDocument()

  // Spaces around the same name change nothing either.
  await enterName(user, renameButton('New York HQ'), '  New York HQ ')
  await user.click(saveButton())
  expect(nmStore.get().renames).toEqual({})
  expect(rowOf(renameButton('New York HQ')).queryByText('Renamed')).not.toBeInTheDocument()
})

test('Enter saves the name and Escape cancels', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await enterName(user, renameButton('New York HQ'), 'Headquarters')
  await user.keyboard('{Enter}')
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()
  expect(rowOf(renameButton('Headquarters')).getByText('Renamed')).toBeInTheDocument()

  await enterName(user, renameButton('Headquarters'), 'Something else')
  await user.keyboard('{Escape}')
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()
  expect(Object.values(nmStore.get().renames)).toEqual(['Headquarters'])
})

test('keeps the focus with the person: into the box, then back to Rename', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await user.click(renameButton('New York HQ'))
  expect(nameBox()).toHaveFocus()
  await user.click(cancelButton())
  expect(renameButton('New York HQ')).toHaveFocus()

  await rename(user, renameButton('New York HQ'), 'Headquarters')
  expect(renameButton('Headquarters')).toHaveFocus()
})

// A site that has just been named moves down the list, and the list is a box of its own that
// scrolls. A focus() that scrolls would take the list to the Rename button and away from where the
// person was. jsdom has no scrolling, so the test checks the options each focus() call is made with.
test("returning focus after a rename doesn't scroll", async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  // The options of the focus() calls made on one element since the spy was last cleared.
  const focusOptions = (element: HTMLElement) =>
    focus.mock.calls.filter((_, i) => focus.mock.contexts[i] === element).map(([options]) => options)

  // Save: the site drops down the list, and the focus goes with it.
  await enterName(user, renameButton(FIRST_ID), 'Kiosk store')
  focus.mockClear()
  await user.click(saveButton())
  expect(renameButton('Kiosk store')).toHaveFocus()
  expect(focusOptions(renameButton('Kiosk store'))).toEqual([{ preventScroll: true }])

  // Cancel hands the focus back the same way.
  await enterName(user, renameButton('New York HQ'), 'Headquarters')
  focus.mockClear()
  await user.click(cancelButton())
  expect(renameButton('New York HQ')).toHaveFocus()
  expect(focusOptions(renameButton('New York HQ'))).toEqual([{ preventScroll: true }])
})
