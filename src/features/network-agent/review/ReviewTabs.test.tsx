import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom'
import { ReviewTabs } from './ReviewTabs'
import type { ReviewTab } from './ReviewTabs'

beforeEach(() => localStorage.clear())

const TABS: ReviewTab[] = [
  { id: 'devices', label: 'Devices' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'flow', label: 'Flow' },
]

// Three tabs, each panel with something to find it by. `flow: false` leaves the Flow tab out, as a
// demo with flow turned off does. The Devices panel holds a box, to show that what is typed in a
// panel is still there when the panel comes back.
function Sections({ prefix = 'review', flow = true }: { prefix?: string; flow?: boolean }) {
  return (
    <ReviewTabs
      idPrefix={prefix}
      label="Sections"
      tabs={TABS.map((t) => (t.id === 'flow' ? { ...t, show: flow } : t))}
      panels={{
        devices: <input aria-label="Search" />,
        profiles: <p>Profiles panel text</p>,
        flow: <p>Flow panel text</p>,
      }}
    />
  )
}

// Says where the router is and how it got there, so a test can read what a click wrote to the
// address: "REPLACE /page?tab=flow".
function Where() {
  const { pathname, search } = useLocation()
  const how = useNavigationType()
  return <p data-testid="address">{`${how} ${pathname}${search}`}</p>
}

// The sections at an address, with the address beside them.
const sectionsAt = (path: string, props: { prefix?: string; flow?: boolean } = {}) => (
  <MemoryRouter initialEntries={[path]}>
    <Sections {...props} />
    <Where />
  </MemoryRouter>
)

const tab = (name: string) => screen.getByRole('tab', { name })
const address = () => screen.getByTestId('address')

test('opens the first tab when the address names none', () => {
  render(sectionsAt('/page'))

  expect(screen.getByRole('tablist', { name: 'Sections' })).toBeInTheDocument()
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Devices', 'Profiles', 'Flow'])
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'false')
  // One panel is in view, and it is the first tab's.
  expect(screen.getByRole('tabpanel')).toBe(screen.getByRole('tabpanel', { name: 'Devices' }))
  expect(screen.getByLabelText('Search')).toBeVisible()
  expect(screen.getByText('Flow panel text')).not.toBeVisible()
  // Reading the address writes nothing to it.
  expect(address()).toHaveTextContent('POP /page')
})

test('opens the tab that ?tab= names', () => {
  render(sectionsAt('/page?tab=flow'))

  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'false')
  expect(screen.getByRole('tabpanel', { name: 'Flow' })).toHaveTextContent('Flow panel text')
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
})

test('switching tabs writes ?tab= to the address, replacing the entry', async () => {
  const user = userEvent.setup()
  render(sectionsAt('/page'))

  await user.click(tab('Profiles'))
  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'true')
  expect(address()).toHaveTextContent('REPLACE /page?tab=profiles')

  await user.click(tab('Flow'))
  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
  expect(address()).toHaveTextContent('REPLACE /page?tab=flow')

  // The first tab is written too, not left out, so the address always says which tab is open.
  await user.click(tab('Devices'))
  expect(address()).toHaveTextContent('REPLACE /page?tab=devices')
})

test('the arrow keys switch tabs and write ?tab= as well', async () => {
  const user = userEvent.setup()
  render(sectionsAt('/page'))

  tab('Devices').focus()
  await user.keyboard('{ArrowRight}')

  expect(tab('Profiles')).toHaveFocus()
  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'true')
  expect(address()).toHaveTextContent('REPLACE /page?tab=profiles')
})

test('switching tabs leaves the rest of the query as it was', async () => {
  const user = userEvent.setup()
  render(sectionsAt('/page?from=editor&tab=flow&x=1'))

  await user.click(tab('Profiles'))

  expect(address()).toHaveTextContent('REPLACE /page?from=editor&tab=profiles&x=1')
})

test.each([
  ['an unknown ?tab=', '/page?tab=sites'],
  ['an empty ?tab=', '/page?tab='],
])('%s opens the first tab', (_name, path) => {
  render(sectionsAt(path))

  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tabpanel', { name: 'Devices' })).toBeInTheDocument()
})

test('a ?tab= that names a tab that is not shown opens the first, and the tab has no panel', () => {
  render(sectionsAt('/page?tab=flow', { flow: false }))

  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Devices', 'Profiles'])
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tabpanel', { name: 'Devices' })).toBeInTheDocument()
  // Not hidden but left out: no panel for Flow is in the page at all.
  expect(document.getElementById('panel-review-flow')).toBeNull()
  expect(screen.queryByText('Flow panel text')).not.toBeInTheDocument()
})

test('falls back to the first tab when the open tab stops being shown', () => {
  const { rerender } = render(sectionsAt('/page?tab=flow'))
  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')

  rerender(sectionsAt('/page?tab=flow', { flow: false }))

  // Flow goes and Devices opens in its place, so the row of tabs still has a stop for the Tab key.
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Devices', 'Profiles'])
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Devices')).toHaveAttribute('tabindex', '0')
  expect(screen.getByRole('tabpanel', { name: 'Devices' })).toBeInTheDocument()
  expect(document.getElementById('panel-review-flow')).toBeNull()

  // The address still says Flow, so Flow opens again when it comes back.
  rerender(sectionsAt('/page?tab=flow', { flow: true }))
  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
})

test('keeps every shown panel in the page, hiding the ones not open', async () => {
  const user = userEvent.setup()
  render(sectionsAt('/page'))
  await user.click(screen.getByLabelText('Search'))
  await user.paste('RTR1')

  await user.click(tab('Profiles'))

  // Devices is out of view, hidden rather than removed, so it keeps what was typed in it.
  const devices = document.getElementById('panel-review-devices')
  expect(devices).toHaveAttribute('hidden')
  expect(devices).toContainElement(document.querySelector('input'))
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  expect(screen.getByLabelText('Search')).not.toBeVisible()
  expect(screen.getByText('Profiles panel text')).toBeVisible()
  // Flow, which has not been opened, is in the page too, hidden.
  expect(document.getElementById('panel-review-flow')).toHaveAttribute('hidden')
  expect(document.getElementById('panel-review-profiles')).not.toHaveAttribute('hidden')

  await user.click(tab('Devices'))

  expect(screen.getByLabelText('Search')).toHaveValue('RTR1')
  expect(document.getElementById('panel-review-profiles')).toHaveAttribute('hidden')
})

test('makes each panel focusable and starts it with a heading that only a screen reader sees', () => {
  render(sectionsAt('/page'))

  for (const [id, label] of [['devices', 'Devices'], ['profiles', 'Profiles'], ['flow', 'Flow']]) {
    const panel = document.getElementById(`panel-review-${id}`) as HTMLElement
    expect(panel).toHaveAttribute('role', 'tabpanel')
    expect(panel).toHaveAttribute('tabindex', '0')
    // The heading is the panel's first child, named for its tab: an h2, between the page's h1 and
    // the h3s inside the panel. It takes no room and shows nothing.
    const heading = panel.firstElementChild as HTMLElement
    expect(heading.tagName).toBe('H2')
    expect(heading).toHaveTextContent(label)
    expect(heading).toHaveStyle({
      position: 'absolute', width: '1px', height: '1px', overflow: 'hidden',
      clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap',
    })
  }
  // The open panel is also reached by role, hidden ones are not.
  const open = screen.getByRole('tabpanel', { name: 'Devices' })
  expect(within(open).getByRole('heading', { level: 2, name: 'Devices' })).toBe(open.firstElementChild)
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
})

test('a panel is positioned, so its hidden heading stays inside it', () => {
  render(sectionsAt('/page'))

  // The heading is placed with `position: absolute`. With nothing positioned around it, it is placed
  // against the whole page, and a long panel makes the page itself scroll. The panel that holds it is
  // positioned, which keeps it inside the panel. Hidden panels too, for when they open.
  for (const id of ['devices', 'profiles', 'flow']) {
    const panel = document.getElementById(`panel-review-${id}`) as HTMLElement
    expect(panel.firstElementChild).toHaveStyle({ position: 'absolute' })
    expect(panel).toHaveStyle({ position: 'relative' })
  }
})

test('gives each tab and panel an id from the prefix, so two sets of tabs share none', () => {
  render(
    <MemoryRouter initialEntries={['/page']}>
      <Sections prefix="review" />
      <Sections prefix="devices" />
    </MemoryRouter>,
  )

  const ids = Array.from(document.querySelectorAll('[id]')).map((el) => el.id)
  expect(ids.length).toBeGreaterThan(0)
  expect(new Set(ids).size).toBe(ids.length)

  // Each set's ids start from its own prefix, and a tab and its panel point at each other.
  for (const prefix of ['review', 'devices']) {
    for (const id of ['devices', 'profiles', 'flow']) {
      const panel = document.getElementById(`panel-${prefix}-${id}`) as HTMLElement
      const button = document.getElementById(`tab-${prefix}-${id}`) as HTMLElement
      expect(panel).toBeInTheDocument()
      expect(button).toHaveAttribute('role', 'tab')
      expect(button).toHaveAttribute('aria-controls', panel.id)
      expect(panel).toHaveAttribute('aria-labelledby', button.id)
    }
  }
})
