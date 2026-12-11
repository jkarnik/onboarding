import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { PING_ALWAYS_ON } from '../logic/polling'
import { setSetupMode } from '../logic/setup'
import { PollingDefaults } from './PollingDefaults'

beforeEach(() => localStorage.clear())

// A new setup is simple, which has no polling per profile, so its title says nothing of a profile.
// `TITLE_ADVANCED` is the title of an advanced setup, where a profile can say otherwise.
const TITLE = 'How every device is monitored'
const TITLE_ADVANCED = 'How every device is monitored, unless its profile says otherwise'

const makeAdvanced = () => updateState((s) => setSetupMode(s, 'advanced'))

// The panel with the notes off. The tests that are not about the notes use it, because the cards of
// the notes are long text that a query could match.
function renderPanel() {
  setNotesOn(false)
  return render(<PollingDefaults />)
}

const snmpBox = () => screen.getByRole('checkbox', { name: 'SNMP' })
const pingEvery = () => screen.getByRole('combobox', { name: 'Ping interval' })
const snmpEvery = () => screen.getByRole('combobox', { name: 'SNMP interval' })

// The words and the values of the options of a list, top to bottom.
const optionsOf = (list: HTMLElement) => within(list).getAllByRole('option') as HTMLOptionElement[]
const wordsOf = (list: HTMLElement) => optionsOf(list).map((option) => option.textContent)
const valuesOf = (list: HTMLElement) => optionsOf(list).map((option) => option.value)

test('shows Ping and SNMP on, every 1 min', () => {
  renderPanel()

  expect(screen.getByRole('heading', { level: 3, name: TITLE })).toBeInTheDocument()
  expect(snmpBox()).toBeChecked()
  expect(pingEvery()).toHaveDisplayValue('1 min')
  expect(snmpEvery()).toHaveDisplayValue('1 min')

  // SNMP can be turned off. Ping can't, and the words beside its list say why.
  expect(snmpBox()).toBeEnabled()
  expect(pingEvery()).toBeEnabled()
  expect(screen.getByText(PING_ALWAYS_ON)).toBeInTheDocument()

  // Ping goes down to every 10 s, which SNMP does not.
  expect(wordsOf(pingEvery())).toEqual(['10 s', '30 s', '1 min', '2 min', '5 min'])
  expect(valuesOf(pingEvery())).toEqual(['10', '30', '60', '120', '300'])
  expect(wordsOf(snmpEvery())).toEqual(['30 s', '1 min', '2 min', '5 min'])
  expect(valuesOf(snmpEvery())).toEqual(['30', '60', '120', '300'])
})

// Its title is an h3 under the h2 of step 5, and an h2 on the Profiles page, right under the page's h1,
// so that neither page skips a level of headings.
test('its title is at the level the page asks for', () => {
  const { unmount } = renderPanel()
  expect(screen.getByRole('heading', { name: TITLE }).tagName).toBe('H3')
  unmount()

  setNotesOn(false)
  render(<PollingDefaults level={2} />)
  expect(screen.getByRole('heading', { level: 2, name: TITLE })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument()
})

// A simple setup has no polling per profile, so the title leaves out "unless its profile says otherwise",
// which an advanced setup keeps.
test('its title says nothing of a profile in a simple setup and keeps it in an advanced one', () => {
  expect(getState().mode).toBe('simple')
  const { unmount } = renderPanel()
  expect(screen.getByRole('heading', { level: 3, name: 'How every device is monitored' })).toBeInTheDocument()
  expect(screen.queryByText(/unless its profile says otherwise/)).not.toBeInTheDocument()
  unmount()

  makeAdvanced()
  renderPanel()
  expect(screen.getByRole('heading', { level: 3, name: TITLE_ADVANCED })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: TITLE })).not.toBeInTheDocument()
})

test('changing an interval saves it', async () => {
  const user = userEvent.setup()
  const { unmount } = renderPanel()

  await user.selectOptions(pingEvery(), '30 s')
  await user.selectOptions(snmpEvery(), '5 min')

  // Each kind has its own interval, both are still on, and no profile was given an override.
  expect(getState().polling.defaults).toEqual({
    ping: { on: true, seconds: 30 }, snmp: { on: true, seconds: 300 },
  })
  expect(getState().polling.overrides).toEqual({})

  // It is saved, so a panel that mounts afresh, as after a reload, shows the same.
  unmount()
  render(<PollingDefaults />)
  expect(pingEvery()).toHaveDisplayValue('30 s')
  expect(snmpEvery()).toHaveDisplayValue('5 min')
})

test('the defaults offer no way to turn Ping off, and say why', () => {
  renderPanel()

  expect(screen.queryByRole('switch', { name: /ping/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox', { name: /ping/i })).not.toBeInTheDocument()
  expect(screen.getByText(PING_ALWAYS_ON)).toBeInTheDocument()
  expect(pingEvery()).toBeEnabled()
  expect(getState().polling.defaults.ping.on).toBe(true)
})

test('SNMP can be turned off and on, and Ping stays on and keeps its interval', async () => {
  const user = userEvent.setup()
  renderPanel()
  await user.selectOptions(pingEvery(), '30 s')

  await user.click(snmpBox())
  expect(snmpBox()).not.toBeChecked()
  expect(snmpBox()).toBeEnabled()
  expect(pingEvery()).toBeEnabled()
  expect(pingEvery()).toHaveDisplayValue('30 s')
  expect(getState().polling.defaults).toEqual({
    ping: { on: true, seconds: 30 }, snmp: { on: false, seconds: 60 },
  })

  // The same words stay beside Ping, and nothing else is said about keeping one on.
  expect(screen.getAllByText(PING_ALWAYS_ON)).toHaveLength(1)
  await user.click(snmpBox())
  expect(snmpBox()).toBeChecked()
  expect(getState().polling.defaults.snmp).toEqual({ on: true, seconds: 60 })
})

test('an interval waits, as it was, while its kind is off', async () => {
  const user = userEvent.setup()
  renderPanel()
  await user.selectOptions(snmpEvery(), '2 min')

  // Off, the list shows the interval but cannot be changed. Ping's list is not touched by it.
  await user.click(snmpBox())
  expect(snmpEvery()).toBeDisabled()
  expect(snmpEvery()).toHaveDisplayValue('2 min')
  expect(pingEvery()).toBeEnabled()

  // On again, it is every 2 min as before.
  await user.click(snmpBox())
  expect(snmpEvery()).toBeEnabled()
  expect(snmpEvery()).toHaveDisplayValue('2 min')
  expect(getState().polling.defaults.snmp).toEqual({ on: true, seconds: 120 })
})

// The offline count, under the Ping row: "A device is offline after [3 missed pings] in a row", with the time
// it comes to under it, worked out from the Ping default's interval.
const missedList = () => screen.getByRole('combobox', { name: 'Missed pings before offline' })
const hintFor = (time: string, every: string) =>
  `About ${time} with Ping every ${every}. One answered ping brings it back online.`

test('step 5 sets how many missed pings make a device offline', async () => {
  const user = userEvent.setup()
  renderPanel()
  const list = missedList()
  expect(list).toHaveDisplayValue('3 missed pings')
  expect(screen.getByText(hintFor('3 min', '1 min'))).toBeInTheDocument()
  await user.selectOptions(list, '5 missed pings')
  expect(screen.getByText(hintFor('5 min', '1 min'))).toBeInTheDocument()
})

test('the offline count runs from 1 to 10, is saved as it is made and is the setup\'s one number', async () => {
  const user = userEvent.setup()
  const { unmount } = renderPanel()
  expect(wordsOf(missedList())).toEqual([
    '1 missed ping', '2 missed pings', '3 missed pings', '4 missed pings', '5 missed pings',
    '6 missed pings', '7 missed pings', '8 missed pings', '9 missed pings', '10 missed pings',
  ])
  expect(valuesOf(missedList())).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])

  await user.selectOptions(missedList(), '1 missed ping')
  expect(getState().polling.offlineAfter).toBe(1)
  expect(getState().polling.overrides).toEqual({})

  // Saved, so a panel that mounts afresh shows it.
  unmount()
  render(<PollingDefaults />)
  expect(missedList()).toHaveDisplayValue('1 missed ping')
})

test('the line under the offline count follows the Ping interval, with the seconds left over', async () => {
  const user = userEvent.setup()
  renderPanel()

  await user.selectOptions(pingEvery(), '2 min')
  expect(screen.getByText(hintFor('6 min', '2 min'))).toBeInTheDocument()

  await user.selectOptions(pingEvery(), '10 s')
  await user.selectOptions(missedList(), '7 missed pings')
  expect(screen.getByText(hintFor('1 min 10 s', '10 s'))).toBeInTheDocument()
})

test('the offline count stays on while SNMP is off, and the row reads as one sentence', async () => {
  const user = userEvent.setup()
  renderPanel()
  await user.click(snmpBox())
  expect(missedList()).toBeEnabled()
  expect(screen.getByText('A device is offline after')).toBeInTheDocument()
  expect(screen.getByText('in a row')).toBeInTheDocument()
})

// The words beside Ping say why it has no box, so a screen reader reads them after the list's name; and
// the list is never off, since Ping is always on. The line under the offline count is tied the same way.
test('each list is tied to the words that explain it', () => {
  renderPanel()
  const wordsId = (list: HTMLElement) => list.getAttribute('aria-describedby')!
  expect(document.getElementById(wordsId(pingEvery())))
    .toHaveTextContent(PING_ALWAYS_ON)
  expect(document.getElementById(wordsId(missedList())))
    .toHaveTextContent(hintFor('3 min', '1 min'))
  expect(snmpEvery()).not.toHaveAttribute('aria-describedby')
})

// The panel inside the notes layout that numbers its pins. jsdom does no layout, and the layout counts
// a width it cannot measure as wide, so the cards are listed in its rail. The pins are found by their
// names ("Note 1") and the cards by their labels ("Note 1: Defaults and overrides").
function renderNoted() {
  return render(<NotesLayout><PollingDefaults /></NotesLayout>)
}

const pin = (n: number) => screen.getByRole('img', { name: `Note ${n}` })
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))

// A box comes before the boxes inside it, so the note on the panel is 1, the one on its title is 2, and
// the one on the Ping row, which comes after the title, is 3, and the one on the offline count's row,
// under it, is 4.
test('pins the defaults, the one-entity, the Ping always on and the offline notes', () => {
  renderNoted()

  expect(cardNames()).toEqual([
    'Note 1: Ping and SNMP: one entity',
    'Note 2: Defaults',
    'Note 3: Ping always on',
    'Note 4: Offline after missed pings',
  ])

  // The first note is round the whole panel, the Ping list and the box for SNMP included.
  const title = screen.getByRole('heading', { level: 3, name: TITLE })
  const panelBox = title.closest('section')!.parentElement!
  expect(panelBox).toContainElement(pin(1))
  expect(panelBox).toContainElement(pingEvery())
  expect(panelBox).toContainElement(snmpBox())

  // The second is round the title alone, with its pin right after the words.
  const titleBox = title.parentElement!
  expect(titleBox).toContainElement(pin(2))
  expect(titleBox).not.toContainElement(pin(1))
  expect(titleBox).not.toContainElement(pingEvery())
})

// The third is round the Ping row alone: its list and the words beside it, and not the SNMP row.
test('pins the Ping always on note on the Ping row', () => {
  renderNoted()

  // The words are in the row, and the row is in the box the note puts round it.
  const pingRow = screen.getByText(PING_ALWAYS_ON).parentElement!.parentElement!
  expect(pingRow).toContainElement(pin(3))
  expect(pingRow).toContainElement(pingEvery())
  expect(pingRow).not.toContainElement(snmpEvery())
  expect(pingRow).not.toContainElement(pin(2))
  expect(pingRow).not.toContainElement(missedList())
  expect(pingRow).not.toContainElement(pin(4))
})

// The fourth is round the offline count's row alone: its list and the line under it, and neither Ping's
// row nor SNMP's.
test('pins the offline note on the offline count row', () => {
  renderNoted()

  const offlineRow = screen.getByText(hintFor('3 min', '1 min')).parentElement!.parentElement!
  expect(offlineRow).toContainElement(pin(4))
  expect(offlineRow).toContainElement(missedList())
  expect(offlineRow).not.toContainElement(pingEvery())
  expect(offlineRow).not.toContainElement(snmpEvery())
  expect(offlineRow).not.toContainElement(pin(3))
})

// The cards of the notes, with their words, by the name the card is labelled with.
const cardWords = () =>
  Object.fromEntries(
    screen.queryAllByLabelText(/^Note \d+: /).map((card) => [card.getAttribute('aria-label'), card.textContent ?? '']),
  )

// An advanced setup keeps the notes about a profile's own interval and its override, and the title of the
// defaults' note says overrides.
test('in an advanced setup the notes keep their sentences about a profile and its override', () => {
  makeAdvanced()
  renderNoted()

  expect(cardNames()).toEqual([
    'Note 1: Ping and SNMP: one entity',
    'Note 2: Defaults and overrides',
    'Note 3: Ping always on',
    'Note 4: Offline after missed pings',
  ])
  const words = cardWords()
  expect(words['Note 2: Defaults and overrides']).toContain("A profile shows Default until it's given its own interval")
  expect(words['Note 2: Defaults and overrides']).toContain("Each device's polling comes from its profile's override")
  expect(words['Note 3: Ping always on']).toContain('SNMP can still be off by default or per profile')
  expect(words['Note 4: Offline after missed pings']).toContain('A profile that pings at its own interval goes offline')
  expect(screen.getByRole('heading', { level: 3, name: TITLE_ADVANCED })).toBeInTheDocument()
})

// A simple setup has no polling per profile, so no sentence of the defaults' notes is about one, and each
// keeps the sentences that are about the defaults.
test("in a simple setup the defaults' notes leave out a profile's interval and override and keep the rest", () => {
  expect(getState().mode).toBe('simple')
  renderNoted()

  const words = cardWords()
  expect(Object.keys(words)).toHaveLength(4)
  for (const [name, text] of Object.entries(words)) {
    expect(text, name).not.toMatch(/profile|override|own interval|per profile/i)
  }
  expect(words['Note 2: Defaults']).toContain('A change reaches the machines with no restart')
  expect(words['Note 2: Defaults']).toContain('polling twice as often doubles the SNMP load')
  expect(words['Note 3: Ping always on']).toContain("Ping can't be turned off")
  expect(words['Note 3: Ping always on']).toContain('SNMP can still be off by default, which makes devices ping only.')
  expect(words['Note 4: Offline after missed pings']).toContain('A device shows offline after this many missed pings in a row')
  expect(words['Note 4: Offline after missed pings']).toContain('One number for the whole setup.')
})
