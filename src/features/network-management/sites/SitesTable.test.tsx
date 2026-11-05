import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { nmStore, useNetworkManagement } from '../data/networkManagementStore'
import { SD_WAN } from '../logic/siteNaming'
import { TOPOLOGY_RUN_TICKS, advanceTopology, runTopologyNow, sitesView } from '../logic/topology'
import { SitesTable } from './SitesTable'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

type User = ReturnType<typeof userEvent.setup>

// The two sites with no tags show their entity IDs for names, so a Rename button calls them by it.
// They come first, in this order.
const FIRST_ID = 'site-str214'
const SECOND_ID = 'site-str215'

// The sites the tests list: the HQ and a data center, which a tag names; the Atlanta store, whose
// name is suggested from its tags' parts; and the two sites with no tags.
const SHOWN = new Set(['site-hq01', 'site-dc01', 'site-str233', FIRST_ID, SECOND_ID])
const ATLANTA = 'Atlanta Store 233'
const ATLANTA_FROM = `${SD_WAN} tags city=ATL store=233`
// What a site with no tags says in the Named from column. One constant serves the check that it is
// shown and the checks that it is gone, so a check for its absence cannot drift to another spelling.
const NO_TAGS_FROM = `No name in its ${SD_WAN} tags · showing the site entity ID`

// The page in little: the list on the store, like the page. It has only the sites above, because 123
// rows make every query and every render slow.
function MiniPage() {
  const rows = sitesView(useNetworkManagement()).filter((row) => SHOWN.has(row.id))
  return <SitesTable rows={rows} />
}

// Runs the job to the end, as the ticker would. A run before the page renders gives it sites to list.
function finishRun() {
  nmStore.update(runTopologyNow)
  for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) nmStore.update(advanceTopology)
}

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

test('says where each name came from, and marks a suggested name', () => {
  finishRun()
  render(<MiniPage />)

  const hq = rowOf(renameButton('New York HQ'))
  expect(hq.getByText(`${SD_WAN} tag site_name`)).toBeInTheDocument()
  expect(hq.queryByText('Suggested')).not.toBeInTheDocument()

  // The badge comes after the words, in the same cell.
  const badge = rowOf(renameButton(ATLANTA)).getByText('Suggested')
  expect(badge.closest('td')).toHaveTextContent(ATLANTA_FROM)
  expect(badge.style.border).toBe('1px solid var(--amber)') // jsdom can't resolve a border shorthand with var()
  expect(badge).toHaveStyle({ color: 'var(--amber)', fontSize: '11px', borderRadius: '999px' })

  // A site showing its entity ID shows it as an identifier, in a monospace face, and says why in amber.
  expect(sitesList().getByText(FIRST_ID).style.fontFamily).toContain('monospace')
  expect(sitesList().getByText('New York HQ').style.fontFamily).not.toContain('monospace')
  const why = rowOf(renameButton(FIRST_ID)).getByText(NO_TAGS_FROM)
  expect(why).toHaveStyle({ color: 'var(--amber)' })
  expect(hq.getByText(`${SD_WAN} tag site_name`)).not.toHaveStyle({ color: 'var(--amber)' })
})

// With no space, the words and the badge are one run of about 140 px that cannot break, and it holds
// the Named from column to 162 px or more. The space is a plain one: a non-breaking space would not
// let the line break there either.
test('a space comes between the words of a suggested name and its badge', () => {
  finishRun()
  render(<MiniPage />)

  const cell = rowOf(renameButton(ATLANTA)).getByText('Suggested').closest('td')
  expect(cell?.textContent).toBe(`${ATLANTA_FROM} Suggested`)
})

// A name that cannot wrap adds about 167 px to the table's narrowest width. A name of several words
// may take two lines in a narrow window, so the table can fit beside the notes rail.
test('a site name may wrap at its spaces', () => {
  finishRun()
  render(<MiniPage />)

  const cell = rowOf(renameButton('New York HQ')).getAllByRole('cell')[0]
  expect(cell).toHaveTextContent('New York HQ') // the Site cell
  expect(cell).not.toHaveStyle({ whiteSpace: 'nowrap' })
})

// An entity ID has no spaces, but a browser may break a line after its hyphen, so in a narrow column
// `site-str214` would split into "site-" and "str214". The ID keeps to one line, while the names of
// several words around it may wrap.
test('an entity ID stays on one line', () => {
  finishRun()
  render(<MiniPage />)

  expect(sitesList().getByText(FIRST_ID)).toHaveStyle({ whiteSpace: 'nowrap' })
  expect(sitesList().getByText(SECOND_ID)).toHaveStyle({ whiteSpace: 'nowrap' })
})

test('renames a site and keeps it after another run', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await rename(user, renameButton('New York HQ'), 'Headquarters')
  const renamed = rowOf(renameButton('Headquarters'))
  expect(renamed.getByText('Headquarters')).toBeInTheDocument()
  expect(renamed.getByText('Renamed by you')).toBeInTheDocument()
  expect(renamed.queryByText(`${SD_WAN} tag site_name`)).not.toBeInTheDocument()
  expect(sitesList().queryByText('New York HQ')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()

  // The job runs again and builds the same sites. It does not touch the rename.
  act(finishRun)
  expect(nmStore.get().topology).toMatchObject({ status: 'done', runs: 2 })
  expect(rowOf(renameButton('Headquarters')).getByText('Renamed by you')).toBeInTheDocument()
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
  expect(named.getByText('Renamed by you')).toBeInTheDocument()
  expect(named.queryByText(FIRST_ID)).not.toBeInTheDocument()
  expect(named.queryByText(NO_TAGS_FROM)).not.toBeInTheDocument()
  expect(sitesList().queryByText(FIRST_ID)).not.toBeInTheDocument()
  expect(sitesList().getByText(SECOND_ID)).toBeInTheDocument()

  // With the other one named too, no site shows its entity ID.
  await rename(user, renameButton(SECOND_ID), 'Lab store')
  expect(sitesList().queryByText(SECOND_ID)).not.toBeInTheDocument()
  expect(sitesList().getAllByText('Renamed by you')).toHaveLength(2)
  expect(sitesList().queryByText(NO_TAGS_FROM)).not.toBeInTheDocument()
})

test('a blank save brings back the tag name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  await rename(user, renameButton('New York HQ'), 'Headquarters')

  await rename(user, renameButton('Headquarters'), '')
  const hq = rowOf(renameButton('New York HQ'))
  expect(hq.getByText('New York HQ')).toBeInTheDocument()
  expect(hq.getByText(`${SD_WAN} tag site_name`)).toBeInTheDocument()
  expect(hq.queryByText('Renamed by you')).not.toBeInTheDocument()
  expect(sitesList().queryByText('Headquarters')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
})

test('renaming a suggested site shows Renamed by you, and clearing it brings the suggestion back', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  const suggested = rowOf(renameButton(ATLANTA))
  expect(suggested.getByText(ATLANTA_FROM)).toBeInTheDocument()
  expect(suggested.getByText('Suggested')).toBeInTheDocument()

  // The rename replaces the name, where it came from and the badge.
  await rename(user, renameButton(ATLANTA), 'Atlanta flagship')
  const renamed = rowOf(renameButton('Atlanta flagship'))
  expect(renamed.getByText('Renamed by you')).toBeInTheDocument()
  expect(renamed.queryByText('Suggested')).not.toBeInTheDocument()
  expect(renamed.queryByText(ATLANTA_FROM)).not.toBeInTheDocument()
  expect(sitesList().queryByText(ATLANTA)).not.toBeInTheDocument()

  // A blank save takes the rename away, and the suggestion comes back with its badge.
  await rename(user, renameButton('Atlanta flagship'), '')
  const back = rowOf(renameButton(ATLANTA))
  expect(back.getByText(ATLANTA_FROM)).toBeInTheDocument()
  expect(back.getByText('Suggested')).toBeInTheDocument()
  expect(back.queryByText('Renamed by you')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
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
  expect(sitesList().queryByText('Renamed by you')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
})

test('cancel keeps the old name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  // A site named by its tag.
  await enterName(user, renameButton('New York HQ'), 'Headquarters')
  await user.click(cancelButton())
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()
  expect(rowOf(renameButton('New York HQ')).queryByText('Renamed by you')).not.toBeInTheDocument()
  expect(sitesList().queryByText('Headquarters')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})

  // A site that has been renamed keeps its rename.
  await rename(user, renameButton('New York HQ'), 'Headquarters')
  await enterName(user, renameButton('Headquarters'), 'Something else')
  await user.click(cancelButton())
  expect(rowOf(renameButton('Headquarters')).getByText('Renamed by you')).toBeInTheDocument()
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
    `Rename ${ATLANTA}`,
  ])
  expect(sitesList().queryByText('Renamed by you')).not.toBeInTheDocument()
})

test('an entity-ID site that gets a name leaves the top of the list and keeps the focus', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)
  const labels = () => sitesList().getAllByRole('button').map((button) => button.getAttribute('aria-label'))

  await rename(user, renameButton(FIRST_ID), 'Kiosk store')
  // It no longer shows its entity ID, so it takes its place in the list, after the sites above it.
  expect(labels()).toEqual([
    `Rename ${SECOND_ID}`, 'Rename New York HQ', 'Rename Dallas Data Center', `Rename ${ATLANTA}`,
    'Rename Kiosk store',
  ])
  expect(renameButton('Kiosk store')).toHaveFocus()

  // A blank save takes the name away, and the site goes back to the top.
  await rename(user, renameButton('Kiosk store'), '')
  expect(labels()).toEqual([
    `Rename ${FIRST_ID}`, `Rename ${SECOND_ID}`, 'Rename New York HQ', 'Rename Dallas Data Center',
    `Rename ${ATLANTA}`,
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

  // A suggested name is the name the site has, so it is in the box too.
  await user.click(renameButton(ATLANTA))
  expect(nameBox()).toHaveValue(ATLANTA)
  await user.click(cancelButton())

  // A site showing its entity ID has no name to start from: editing the ID into a name would mean
  // deleting it first. Its box opens empty and says what it is for.
  await user.click(renameButton(FIRST_ID))
  expect(nameBox()).toHaveValue('')
  expect(nameBox()).toHaveAttribute('placeholder', 'Name this site')
})

test('saving trims the name', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await rename(user, renameButton('Dallas Data Center'), '  Dallas data center  ')
  expect(Object.values(nmStore.get().renames)).toEqual(['Dallas data center'])
  expect(rowOf(renameButton('Dallas data center')).getByText('Renamed by you')).toBeInTheDocument()
})

test('saving the name a site already has is not a rename', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await user.click(renameButton('New York HQ'))
  await user.click(saveButton())
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()
  expect(nmStore.get().renames).toEqual({})
  expect(rowOf(renameButton('New York HQ')).queryByText('Renamed by you')).not.toBeInTheDocument()

  // Spaces around the same name change nothing either.
  await enterName(user, renameButton('New York HQ'), '  New York HQ ')
  await user.click(saveButton())
  expect(nmStore.get().renames).toEqual({})
  expect(rowOf(renameButton('New York HQ')).queryByText('Renamed by you')).not.toBeInTheDocument()

  // A suggested name is kept as a suggestion, not pinned as the customer's own.
  await user.click(renameButton(ATLANTA))
  await user.click(saveButton())
  expect(nmStore.get().renames).toEqual({})
  expect(rowOf(renameButton(ATLANTA)).getByText('Suggested')).toBeInTheDocument()

  // A site showing its entity ID opens with an empty box, and saving that names nothing.
  await user.click(renameButton(FIRST_ID))
  await user.click(saveButton())
  expect(nmStore.get().renames).toEqual({})
  expect(sitesList().getByText(FIRST_ID)).toBeInTheDocument()
})

test('Enter saves the name and Escape cancels', async () => {
  const user = userEvent.setup()
  finishRun()
  render(<MiniPage />)

  await enterName(user, renameButton('New York HQ'), 'Headquarters')
  await user.keyboard('{Enter}')
  expect(screen.queryByLabelText('Site name')).not.toBeInTheDocument()
  expect(rowOf(renameButton('Headquarters')).getByText('Renamed by you')).toBeInTheDocument()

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
