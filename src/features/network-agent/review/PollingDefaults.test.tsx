import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState } from '../data/networkAgentStore'
import { PING_ALWAYS_ON } from '../logic/polling'
import { PollingDefaults } from './PollingDefaults'

beforeEach(() => localStorage.clear())

const TITLE = 'How every device is monitored, unless its profile says otherwise'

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
// the one on the Ping row, which comes after the title, is 3.
test('pins the defaults, the one-entity and the Ping always on notes', () => {
  renderNoted()

  expect(cardNames()).toEqual([
    'Note 1: Ping and SNMP: one entity',
    'Note 2: Defaults and overrides',
    'Note 3: Ping always on',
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
})
