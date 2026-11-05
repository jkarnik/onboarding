import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { nmStore, resetNetworkManagement } from '../data/networkManagementStore'
import { SD_WAN } from '../logic/siteNaming'
import { TOPOLOGY_RUN_TICKS, advanceTopology, renameSite, runTopologyNow } from '../logic/topology'
import { SitesPage } from './SitesPage'

beforeEach(() => localStorage.clear())
// A test that gives the page a width replaces something of jsdom's. Put it back for the next test.
afterEach(() => vi.restoreAllMocks())

const FIRST_RUN = 'Sites appear after the topology job runs'
const RUNNING = 'Running… combining Network Agent, Cisco Meraki and Juniper Mist'
const SUMMARY = `123 sites · 118 named from ${SD_WAN} tags · 3 suggested · 2 showing their entity ID`
// What a site with no tags says in the Named from column.
const NO_TAGS_FROM = `No name in its ${SD_WAN} tags · showing the site entity ID`

const renderPage = () => render(<SitesPage />)

// A site's row is looked up inside the sites list.
const sitesList = () => within(screen.getByRole('table', { name: 'Sites' }))

// One tick of the job's clock. The ticker is not mounted in these tests, so they drive it by hand.
const tick = () => act(() => nmStore.update(advanceTopology))

// Starts the job and ticks it to the end, as the ticker would. Call it before rendering the page.
function finishRun() {
  nmStore.update(runTopologyNow)
  for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) nmStore.update(advanceTopology)
}

test('explains what the topology job does', () => {
  renderPage()
  expect(screen.getByRole('heading', { level: 1, name: 'Sites & topology' })).toBeInTheDocument()
  expect(
    screen.getByText(
      'A background topology job combines Juniper Mist, Cisco Meraki and the Network Agent, ' +
        'including LLDP/CDP neighbors, into one cross-vendor topology and creates sites from it.',
    ),
  ).toBeInTheDocument()
})

test('asks for the first run before showing sites', () => {
  renderPage()
  expect(screen.getByText('Last run: never')).toBeInTheDocument()
  expect(screen.getByText('Next run: in 6 hours')).toBeInTheDocument()
  expect(screen.getByText('Sources: Network Agent · Cisco Meraki · Juniper Mist')).toBeInTheDocument()
  expect(screen.getByText(FIRST_RUN)).toBeInTheDocument()

  // One Run now in the status strip and one of its own beside the message. No list, no running state.
  const buttons = screen.getAllByRole('button', { name: 'Run now' })
  expect(buttons).toHaveLength(2)
  buttons.forEach((button) => expect(button).toBeEnabled())
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByText(/\d+ sites/)).not.toBeInTheDocument()
})

test('Run now shows the running state, then the sites', async () => {
  const user = userEvent.setup()
  renderPage()

  await user.click(screen.getAllByRole('button', { name: 'Run now' })[0])
  expect(screen.getByRole('status')).toHaveTextContent(RUNNING)
  // A run is going, so neither button can start another. The first run has not finished yet.
  screen.getAllByRole('button', { name: 'Run now' }).forEach((button) => expect(button).toBeDisabled())
  expect(screen.getByText('Last run: never')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()

  // Every tick but the last leaves it running.
  for (let i = 1; i < TOPOLOGY_RUN_TICKS; i++) tick()
  expect(screen.getByRole('status')).toHaveTextContent(RUNNING)
  expect(screen.queryByRole('table')).not.toBeInTheDocument()

  tick()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByText('Last run: just now')).toBeInTheDocument()
  expect(screen.getByText('Next run: in 6 hours')).toBeInTheDocument()
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(screen.queryByText(FIRST_RUN)).not.toBeInTheDocument()
  // The message and its button are gone, so the strip has the only Run now, ready for another run.
  expect(screen.getByRole('button', { name: 'Run now' })).toBeEnabled()
})

test('lists the sites with where each name came from', () => {
  finishRun()
  renderPage()

  const table = screen.getByRole('table', { name: 'Sites' })
  const headers = within(table).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual(
    ['Site', 'Named from', 'Devices', 'Sources', 'Last updated'],
  )
  const rows = within(table).getAllByRole('row')
  expect(rows).toHaveLength(1 + 123) // the header row and every site

  // Row 1 is the first site that shows its entity ID, and it says why.
  const first = within(rows[1]).getAllByRole('cell')
  expect(first[0]).toHaveTextContent('site-str214')
  expect(first[1]).toHaveTextContent(NO_TAGS_FROM)

  // A site named by a tag says which one, and has no Suggested badge.
  const dallas = within(sitesList().getByRole('row', { name: /Dallas Store 405/ }))
  expect(dallas.getByText(`${SD_WAN} tag site_name`)).toBeInTheDocument()
  expect(dallas.queryByText('Suggested')).not.toBeInTheDocument()

  // A name suggested from the tags' parts says which parts, and is marked Suggested.
  const atlanta = within(sitesList().getByRole('row', { name: /Atlanta Store 233/ }))
  expect(atlanta.getByText(`${SD_WAN} tags city=ATL store=233`)).toBeInTheDocument()
  expect(atlanta.getByText('Suggested')).toBeInTheDocument()
})

test('lists HQ with 652 devices and its sources', () => {
  finishRun()
  renderPage()

  const hq = within(sitesList().getByRole('row', { name: /New York HQ/ }))
  expect(hq.getByText('652')).toBeInTheDocument() // 640 Network Agent and 12 Cisco Meraki
  expect(hq.getByText('Network Agent · Cisco Meraki')).toBeInTheDocument()
  expect(hq.getByText('Just now')).toBeInTheDocument()
})

test('writes device counts with a thousands separator', () => {
  finishRun()
  renderPage()

  const dataCenter = within(sitesList().getByRole('row', { name: /Dallas Data Center/ }))
  expect(dataCenter.getByText('1,420')).toBeInTheDocument()
  expect(dataCenter.getByText('Network Agent')).toBeInTheDocument()
})

test('shows the two sites with no tags by their entity ID, not "Needs a name"', () => {
  finishRun()
  renderPage()

  expect(sitesList().getByText('site-str214')).toBeInTheDocument()
  expect(sitesList().getByText('site-str215')).toBeInTheDocument()
  expect(sitesList().getAllByText(NO_TAGS_FROM)).toHaveLength(2)
  expect(sitesList().queryByText('Needs a name')).not.toBeInTheDocument()
})

test('lists the two entity-ID sites at the top, then the rest in order', () => {
  finishRun()
  renderPage()

  // Row 0 is the header. The two sites that show their entity ID are rows 1 and 2, then the HQ and
  // the data centers, as the sample list has them.
  const firstCells = sitesList()
    .getAllByRole('row')
    .slice(1, 6)
    .map((row) => within(row).getAllByRole('cell')[0].textContent)
  expect(firstCells).toEqual([
    'site-str214', 'site-str215', 'New York HQ', 'Dallas Data Center', 'Secaucus Data Center',
  ])
})

test('scrolls the list inside a box, so the status strip stays in view', () => {
  finishRun()
  renderPage()

  const box = screen.getByRole('region', { name: 'Sites list' })
  expect(box).toHaveStyle({ maxHeight: '520px', overflow: 'auto' })
  expect(within(box).getByRole('table', { name: 'Sites' })).toBeInTheDocument()
})

test('keeps the sites on screen while the job runs again', async () => {
  const user = userEvent.setup()
  finishRun()
  renderPage()

  await user.click(screen.getByRole('button', { name: 'Run now' }))
  expect(screen.getByRole('status')).toHaveTextContent(RUNNING)
  expect(screen.getByRole('button', { name: 'Run now' })).toBeDisabled()
  // The earlier run's sites stay, and so does the time of its run.
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(screen.getByText('Last run: just now')).toBeInTheDocument()

  for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) tick()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Run now' })).toBeEnabled()
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
})

test('reset while running returns to the first-run state', async () => {
  const user = userEvent.setup()
  renderPage()

  await user.click(screen.getAllByRole('button', { name: 'Run now' })[0])
  tick()
  tick()
  expect(screen.getByRole('status')).toHaveTextContent(RUNNING)

  act(() => resetNetworkManagement())
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByText('Last run: never')).toBeInTheDocument()
  expect(screen.getByText(FIRST_RUN)).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  const buttons = screen.getAllByRole('button', { name: 'Run now' })
  expect(buttons).toHaveLength(2)
  buttons.forEach((button) => expect(button).toBeEnabled())
})

test('reset after a finished run clears the sites', () => {
  finishRun()
  renderPage()
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()

  act(() => resetNetworkManagement())
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()
  expect(screen.queryByText(/\d+ sites/)).not.toBeInTheDocument()
  expect(screen.getByText('Last run: never')).toBeInTheDocument()
  expect(screen.getByText(FIRST_RUN)).toBeInTheDocument()
})

test("the summary replaces the rule's", () => {
  finishRun()
  renderPage()
  // The line sits between the status strip and the list.
  const strip = screen.getByText('Last run: just now')
  const summary = screen.getByText(SUMMARY)
  const list = screen.getByRole('region', { name: 'Sites list' })
  expect(strip.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(summary.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  // The count is part of that line, so the "123 sites" label that stood above the list is gone: the
  // summary is the only text that starts with it.
  expect(screen.queryByText('123 sites')).not.toBeInTheDocument()
  const counts = screen.getAllByText(/^123 sites/)
  expect(counts).toHaveLength(1)
  expect(counts[0]).toBe(summary)

  // The hostname naming rule is gone, with its summary, its editor and its preview.
  expect(screen.queryByText(/named by the rule/)).not.toBeInTheDocument()
  expect(screen.queryByText(/need a name/)).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Site names' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edit naming rule' })).not.toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Site name preview' })).not.toBeInTheDocument()
})

test('the summary follows a rename, and clearing it brings the suggestion back', () => {
  finishRun()
  renderPage()

  // The suggested site leaves its group for "renamed by you".
  act(() => nmStore.update((s) => renameSite(s, 'site-str233', 'Atlanta flagship')))
  expect(screen.getByText(
    `123 sites · 118 named from ${SD_WAN} tags · 2 suggested · 2 showing their entity ID` +
      ' · 1 renamed by you',
  )).toBeInTheDocument()
  expect(sitesList().getByText('Renamed by you')).toBeInTheDocument()
  expect(sitesList().queryByText(`${SD_WAN} tags city=ATL store=233`)).not.toBeInTheDocument()

  act(() => nmStore.update((s) => renameSite(s, 'site-str233', '')))
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(sitesList().getByText(`${SD_WAN} tags city=ATL store=233`)).toBeInTheDocument()
})

// The notes on the page: a pin is an image named "Note N" and a card is a note named "Note N: Title".
const pins = () => screen.queryAllByRole('img', { name: /^Note \d+$/ })

// What `getBoundingClientRect` says of an element that is `width` px wide. jsdom does no layout, so
// it says 0 for every element, and a layout that can't measure itself counts as wide.
function widthOf(width: number): DOMRect {
  return {
    width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, toJSON: () => ({}),
  }
}

test('Sites pins the naming note on the summary line', () => {
  finishRun()
  renderPage()

  // The pin is on the summary line's block and the card is in the rail beside the page.
  const summary = screen.getByText(SUMMARY)
  expect(within(summary.parentElement!).getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(
    within(screen.getByLabelText('Notes')).getByRole('note', { name: 'Note 1: Site names' }),
  ).toBeInTheDocument()
  expect(pins()).toHaveLength(1)
  expect(screen.getAllByRole('note')).toHaveLength(1)

  // Nothing in the table carries a note, so the heading stays one row and reads "Named from".
  expect(sitesList().queryByRole('img')).not.toBeInTheDocument()
  expect(sitesList().queryByRole('note')).not.toBeInTheDocument()
  expect(sitesList().getByRole('columnheader', { name: 'Named from' })).toBeInTheDocument()
})

test('in a narrow window the naming note sits between the summary and the table', () => {
  // A layout 800 px wide is narrower than the 900 px that the rail needs, so each note goes under its
  // element. The card is not in the table's sticky heading, where it would hide the rows.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(widthOf(800))
  finishRun()
  renderPage()

  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  const summary = screen.getByText(SUMMARY)
  const card = screen.getByRole('note', { name: 'Note 1: Site names' })
  const list = screen.getByRole('region', { name: 'Sites list' })
  expect(summary.parentElement).toContainElement(card)
  expect(summary.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(card.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getAllByRole('note')).toHaveLength(1)
  expect(sitesList().queryByRole('note')).not.toBeInTheDocument()
  expect(sitesList().queryByRole('img')).not.toBeInTheDocument()
})

test('the naming note comes with the list and goes with it', async () => {
  const user = userEvent.setup()
  renderPage()

  // Before the first run there is no summary line to pin the note to, so there is no note. The title
  // row has its switch all the same.
  expect(screen.getByRole('button', { name: 'Notes: On' })).toBeInTheDocument()
  expect(pins()).toHaveLength(0)
  expect(screen.queryByRole('note')).not.toBeInTheDocument()

  await user.click(screen.getAllByRole('button', { name: 'Run now' })[0])
  for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) tick()
  expect(screen.getByRole('note', { name: 'Note 1: Site names' })).toBeInTheDocument()

  act(() => resetNetworkManagement())
  expect(pins()).toHaveLength(0)
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
})

test('has the Notes switch in its title row, and off hides the note', async () => {
  const user = userEvent.setup()
  finishRun()
  renderPage()

  // The switch is in the row with the title, after it.
  const title = screen.getByRole('heading', { level: 1, name: 'Sites & topology' })
  const notesSwitch = screen.getByRole('button', { name: 'Notes: On' })
  expect(notesSwitch).toHaveAttribute('aria-pressed', 'true')
  expect(title.parentElement).toContainElement(notesSwitch)
  expect(title.compareDocumentPosition(notesSwitch) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  // Off: no pin, no card, no rail. The summary line and the list are still there.
  await user.click(notesSwitch)
  expect(screen.getByRole('button', { name: 'Notes: Off' })).toHaveAttribute('aria-pressed', 'false')
  expect(pins()).toHaveLength(0)
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Sites list' })).toBeInTheDocument()

  // On again: the note is back.
  await user.click(screen.getByRole('button', { name: 'Notes: Off' }))
  expect(screen.getByRole('note', { name: 'Note 1: Site names' })).toBeInTheDocument()
})
