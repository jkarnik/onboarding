import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { nmStore, resetNetworkManagement } from '../data/networkManagementStore'
import { TOPOLOGY_RUN_TICKS, advanceTopology, runTopologyNow } from '../logic/topology'
import { SitesPage } from './SitesPage'

beforeEach(() => localStorage.clear())

const FIRST_RUN = 'Sites appear after the topology job runs'
const RUNNING = 'Running… combining Network Agent, Cisco Meraki and Juniper Mist'

const renderPage = () => render(<SitesPage />)

// The sites list only. The naming editor's preview is a table of a few sites too, so a lookup of a
// site's row or a count of "Needs a name" notes has to stay inside the list.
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
  expect(screen.getByText('123 sites')).toBeInTheDocument()
  expect(screen.queryByText(FIRST_RUN)).not.toBeInTheDocument()
  // The message and its button are gone, so the strip has the only Run now, ready for another run.
  expect(screen.getByRole('button', { name: 'Run now' })).toBeEnabled()
})

test('lists the sites under Name, Devices, Sources and Last updated', () => {
  finishRun()
  renderPage()

  const table = screen.getByRole('table', { name: 'Sites' })
  const headers = within(table).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual(['Name', 'Devices', 'Sources', 'Last updated'])
  expect(within(table).getAllByRole('row')).toHaveLength(1 + 123) // the header row and every site
})

test('lists HQ with 652 devices and its sources', () => {
  finishRun()
  renderPage()

  const hq = within(sitesList().getByRole('row', { name: /NY-NYC-HQ01/ }))
  expect(hq.getByText('652')).toBeInTheDocument() // 640 Network Agent and 12 Cisco Meraki
  expect(hq.getByText('Network Agent · Cisco Meraki')).toBeInTheDocument()
  expect(hq.getByText('Just now')).toBeInTheDocument()
})

test('writes device counts with a thousands separator', () => {
  finishRun()
  renderPage()

  const dataCenter = within(sitesList().getByRole('row', { name: /TX-DAL-DC01/ }))
  expect(dataCenter.getByText('1,420')).toBeInTheDocument()
  expect(dataCenter.getByText('Network Agent')).toBeInTheDocument()
})

test('shows the two sites that need a name', () => {
  finishRun()
  renderPage()

  const unnamed = sitesList().getAllByText('Needs a name')
  expect(unnamed).toHaveLength(2)
  unnamed.forEach((note) => expect(note).toHaveStyle({ color: 'var(--amber)' }))
  // A site the rule names shows its name, not the note.
  const hq = within(sitesList().getByRole('row', { name: /NY-NYC-HQ01/ }))
  expect(hq.queryByText('Needs a name')).not.toBeInTheDocument()
})

test('lists the two sites that need a name at the top, then the rest in order', () => {
  finishRun()
  renderPage()

  // Row 0 is the header. The two sites that need a name are rows 1 and 2, then the HQ and the data
  // centers, as the sample list has them.
  const firstCells = sitesList()
    .getAllByRole('row')
    .slice(1, 6)
    .map((row) => within(row).getAllByRole('cell')[0].textContent)
  expect(firstCells).toEqual(['Needs a name', 'Needs a name', 'NY-NYC-HQ01', 'TX-DAL-DC01', 'NJ-SEC-DC02'])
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
  expect(screen.getByText('123 sites')).toBeInTheDocument()
  expect(screen.getByText('Last run: just now')).toBeInTheDocument()

  for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) tick()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Run now' })).toBeEnabled()
  expect(screen.getByText('123 sites')).toBeInTheDocument()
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
  expect(screen.getByText('123 sites')).toBeInTheDocument()

  act(() => resetNetworkManagement())
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByText('123 sites')).not.toBeInTheDocument()
  expect(screen.getByText('Last run: never')).toBeInTheDocument()
  expect(screen.getByText(FIRST_RUN)).toBeInTheDocument()
})

test('shows the site names editor above the sites list, and not before the first run', () => {
  const firstRun = renderPage()
  expect(screen.queryByRole('heading', { name: 'Site names' })).not.toBeInTheDocument()
  firstRun.unmount()

  finishRun()
  renderPage()
  const strip = screen.getByText('Last run: just now')
  const editor = screen.getByRole('heading', { level: 2, name: 'Site names' })
  const list = screen.getByRole('region', { name: 'Sites list' })
  expect(strip.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(editor.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByText('121 sites named by the rule · 2 need a name')).toBeInTheDocument()
})

test('folds the site names editor to one row, so the status strip and the list stay together', async () => {
  const user = userEvent.setup()
  finishRun()
  renderPage()

  // One row: the heading, the summary and a button. The boxes and the preview are not on the page.
  const open = screen.getByRole('button', { name: 'Edit naming rule' })
  expect(open).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByLabelText('To part')).not.toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Site name preview' })).not.toBeInTheDocument()

  // Opening it puts the editor between the strip and the list, and Done folds it away again.
  await user.click(open)
  expect(screen.getByRole('table', { name: 'Site name preview' })).toBeInTheDocument()
  expect(screen.getByLabelText('To part')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByRole('table', { name: 'Site name preview' })).not.toBeInTheDocument()
  expect(sitesList().getAllByRole('row')).toHaveLength(1 + 123)
})

test('a new naming rule renames the sites in the list, and a rule with a problem keeps the names', async () => {
  const user = userEvent.setup()
  finishRun()
  renderPage()
  // The HQ is the fourth row: after the header and the two sites that need a name, which come first.
  const hqName = () => within(sitesList().getAllByRole('row')[3]).getAllByRole('cell')[0].textContent
  expect(hqName()).toBe('NY-NYC-HQ01')
  await user.click(screen.getByRole('button', { name: 'Edit naming rule' }))

  // Parts 1 to 2 name the HQ site NY-NYC.
  await user.clear(screen.getByLabelText('To part'))
  await user.type(screen.getByLabelText('To part'), '2')
  expect(hqName()).toBe('NY-NYC')

  // With no separator the rule can't work. It isn't saved, so the list keeps the names it had.
  await user.clear(screen.getByLabelText('Separator'))
  expect(screen.getByText('Enter a separator.')).toBeInTheDocument()
  expect(hqName()).toBe('NY-NYC')
  expect(sitesList().getAllByText('Needs a name')).toHaveLength(2)
  expect(screen.getByText('123 sites')).toBeInTheDocument()
})
