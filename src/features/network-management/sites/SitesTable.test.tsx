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

// What a Rename button calls a site that needs a name.
const UNNAMED = 'unnamed site'

// The sites the tests list: the HQ, a data center and the two sites that need a name.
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

// The Rename button of a site, named after the site as the list shows it: the name, or "unnamed
// site" for a site that needs one (there are two of those, so `index` picks one).
const renameButton = (site: string, index = 0) =>
  sitesList().getAllByRole('button', { name: `Rename ${site}` })[index]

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

  await rename(user, renameButton('NY-NYC-HQ01'), 'Headquarters')
  const renamed = rowOf(renameButton('Headquarters'))
  expect(renamed.getByText('Headquarters')).toBeInTheDocument()
  expect(renamed.getByText('Renamed')).toHaveStyle({ color: 'var(--muted)' })
  expect(sitesList().queryByText('NY-NYC-HQ01')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()

  // The job runs again and builds the same sites. It does not touch the rename.
  act(finishRun)
  expect(nmStore.get().topology).toMatchObject({ status: 'done', runs: 2 })
  expect(rowOf(renameButton('Headquarters')).getByText('Renamed')).toBeInTheDocument()
  expect(sitesList().queryByText('NY-NYC-HQ01')).not.toBeInTheDocument()
})

test('names a site that needed one', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  expect(sitesList().getAllByText('Needs a name')).toHaveLength(2)

  await rename(user, renameButton(UNNAMED), 'Kiosk store')
  const named = rowOf(renameButton('Kiosk store'))
  expect(named.getByText('Kiosk store')).toBeInTheDocument()
  expect(named.getByText('Renamed')).toBeInTheDocument()
  expect(named.queryByText('Needs a name')).not.toBeInTheDocument()
  expect(sitesList().getAllByText('Needs a name')).toHaveLength(1)
  // The site has a name of its own, so it no longer needs one.
  expect(screen.getByText('121 sites named by the rule · 1 needs a name · 1 renamed')).toBeInTheDocument()

  // With the other one named too, no site needs a name.
  await rename(user, renameButton(UNNAMED), 'Lab store')
  expect(sitesList().queryByText('Needs a name')).not.toBeInTheDocument()
  expect(sitesList().getAllByText('Renamed')).toHaveLength(2)
  expect(screen.getByText('121 sites named by the rule · 0 need a name · 2 renamed')).toBeInTheDocument()
})

test('a blank save brings back the rule name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  await rename(user, renameButton('NY-NYC-HQ01'), 'Headquarters')
  expect(screen.getByText('120 sites named by the rule · 2 need a name · 1 renamed')).toBeInTheDocument()

  await rename(user, renameButton('Headquarters'), '')
  const hq = rowOf(renameButton('NY-NYC-HQ01'))
  expect(hq.getByText('NY-NYC-HQ01')).toBeInTheDocument()
  expect(hq.queryByText('Renamed')).not.toBeInTheDocument()
  expect(sitesList().queryByText('Headquarters')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
})

test('a blank save on a site the customer named leaves it needing a name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  await rename(user, renameButton(UNNAMED), 'Kiosk store')

  // Spaces alone are blank too.
  await rename(user, renameButton('Kiosk store'), '   ')
  expect(sitesList().getAllByText('Needs a name')).toHaveLength(2)
  expect(sitesList().queryByText('Renamed')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
})

test('cancel keeps the old name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  // A site the rule names.
  await enterName(user, renameButton('NY-NYC-HQ01'), 'Headquarters')
  await user.click(cancelButton())
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()
  expect(rowOf(renameButton('NY-NYC-HQ01')).queryByText('Renamed')).not.toBeInTheDocument()
  expect(sitesList().queryByText('Headquarters')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})

  // A site that has been renamed keeps its rename.
  await rename(user, renameButton('NY-NYC-HQ01'), 'Headquarters')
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
  // The two sites that need a name come first.
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
    `Rename ${UNNAMED}`,
    `Rename ${UNNAMED}`,
    'Rename NY-NYC-HQ01',
    'Rename TX-DAL-DC01',
  ])
  expect(sitesList().queryByText('Renamed')).not.toBeInTheDocument()
})

test('a site that gets a name drops out of the top of the list and keeps the focus', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  const labels = () => sitesList().getAllByRole('button').map((button) => button.getAttribute('aria-label'))

  await rename(user, renameButton(UNNAMED), 'Kiosk store')
  // It no longer needs a name, so it takes its place in the list, after the sites above it.
  expect(labels()).toEqual([`Rename ${UNNAMED}`, 'Rename NY-NYC-HQ01', 'Rename TX-DAL-DC01', 'Rename Kiosk store'])
  expect(renameButton('Kiosk store')).toHaveFocus()

  // A blank save takes the name away, and the site goes back to the top.
  await rename(user, renameButton('Kiosk store'), '')
  expect(labels()).toEqual([
    `Rename ${UNNAMED}`, `Rename ${UNNAMED}`, 'Rename NY-NYC-HQ01', 'Rename TX-DAL-DC01',
  ])
  expect(sitesList().getAllByRole('button', { name: `Rename ${UNNAMED}` })[0]).toHaveFocus()
})

test('the box opens with the name the site has, and Save and Cancel beside it', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()

  await user.click(renameButton('NY-NYC-HQ01'))
  const hq = within(nameBox().closest('tr') as HTMLElement)
  expect(nameBox()).toHaveValue('NY-NYC-HQ01')
  expect(hq.getByRole('button', { name: 'Save' })).toBeInTheDocument()
  expect(hq.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  // The box takes the place of the name, and the row's Rename button steps aside.
  expect(hq.queryByRole('button', { name: /^Rename/ })).not.toBeInTheDocument()
  expect(hq.queryByText('NY-NYC-HQ01')).not.toBeInTheDocument()
  await user.click(cancelButton())

  // A site that needs a name starts with an empty box.
  await user.click(renameButton(UNNAMED))
  expect(nameBox()).toHaveValue('')
})

test('saving trims the name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await rename(user, renameButton('TX-DAL-DC01'), '  Dallas data center  ')
  expect(Object.values(nmStore.get().renames)).toEqual(['Dallas data center'])
  expect(rowOf(renameButton('Dallas data center')).getByText('Renamed')).toBeInTheDocument()
})

test('saving the name a site already has is not a rename', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await user.click(renameButton('NY-NYC-HQ01'))
  await user.click(saveButton())
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
  expect(rowOf(renameButton('NY-NYC-HQ01')).queryByText('Renamed')).not.toBeInTheDocument()

  // Spaces around the same name change nothing either.
  await enterName(user, renameButton('NY-NYC-HQ01'), '  NY-NYC-HQ01 ')
  await user.click(saveButton())
  expect(nmStore.get().renames).toEqual({})
  expect(rowOf(renameButton('NY-NYC-HQ01')).queryByText('Renamed')).not.toBeInTheDocument()
})

test('Enter saves the name and Escape cancels', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await enterName(user, renameButton('NY-NYC-HQ01'), 'Headquarters')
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

  await user.click(renameButton('NY-NYC-HQ01'))
  expect(nameBox()).toHaveFocus()
  await user.click(cancelButton())
  expect(renameButton('NY-NYC-HQ01')).toHaveFocus()

  await rename(user, renameButton('NY-NYC-HQ01'), 'Headquarters')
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
  await enterName(user, renameButton(UNNAMED), 'Kiosk store')
  focus.mockClear()
  await user.click(saveButton())
  expect(renameButton('Kiosk store')).toHaveFocus()
  expect(focusOptions(renameButton('Kiosk store'))).toEqual([{ preventScroll: true }])

  // Cancel hands the focus back the same way.
  await enterName(user, renameButton('NY-NYC-HQ01'), 'Headquarters')
  focus.mockClear()
  await user.click(cancelButton())
  expect(renameButton('NY-NYC-HQ01')).toHaveFocus()
  expect(focusOptions(renameButton('NY-NYC-HQ01'))).toEqual([{ preventScroll: true }])
})
