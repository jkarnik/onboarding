import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { setTraps } from '../logic/monitor'
import { setDefault } from '../logic/polling'
import { TRAPS_NEED_SNMP } from '../logic/traps'
import { startSetup } from '../logic/setup'
import { filledSample } from '../logic/testStates'
import { FlowSyslogSection } from './FlowSyslogSection'

beforeEach(() => {
  localStorage.clear()
  updateState(startSetup)
})

const FLOW = 'Collect flow from your devices?'
const SYSLOG = 'Collect syslog from your devices?'
const TRAPS = 'Receive SNMP traps from your devices?'
const BAD_VOLUME = 'Enter a whole number above 0.'
const ADDRESS_LINE = "You'll get the addresses to send to as the machines connect, in step 6."

// A question's Yes or No button. Both questions have the pair, so the group is found by its question.
const answer = (question: string, name: 'Yes' | 'No') =>
  within(screen.getByRole('group', { name: question })).getByRole('button', { name })

// A volume box. What it still needs, or what is wrong with it, sits inside its label, so a box is
// found by the start of its name.
const flowBox = () => screen.getByRole('textbox', { name: /^Expected flow records per second/ })
const syslogBox = () => screen.getByRole('textbox', { name: /^Expected syslog messages per second/ })

test('asks the two questions with no flow-type question', async () => {
  const user = userEvent.setup()
  // The note beside the section names the flow types every flow machine takes, so it is switched
  // off here: it is the section itself that must not ask about them.
  setNotesOn(false)
  render(<FlowSyslogSection />)

  expect(screen.getByRole('heading', { level: 3, name: 'Also collect' })).toBeInTheDocument()
  // Each question has a Yes and a No, and both open on No.
  for (const question of [FLOW, SYSLOG]) {
    expect(answer(question, 'No')).toHaveAttribute('aria-pressed', 'true')
    expect(answer(question, 'Yes')).toHaveAttribute('aria-pressed', 'false')
  }
  // Nothing is collected, so there is no volume to ask for either.
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

  // A question about the flow types could only come with a Yes, so the absence is checked with flow
  // answered Yes: with both on No it would hold whatever the section did.
  await user.click(answer(FLOW, 'Yes'))
  expect(flowBox()).toBeInTheDocument()
  expect(screen.queryByText(/Cisco ASA/)).not.toBeInTheDocument()
  expect(screen.queryByText(/NBAR/)).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
})

test('marks the answer with an outline, bold text and a check, and leaves the other plain', async () => {
  const user = userEvent.setup()
  render(<FlowSyslogSection />)
  const PRESSED = { background: 'transparent', border: '2px solid var(--blue)', fontWeight: '700' }
  const PLAIN = { background: 'transparent', border: '1px solid var(--border)' }

  // Both questions open on No.
  for (const question of [FLOW, SYSLOG]) {
    expect(answer(question, 'No')).toHaveStyle(PRESSED)
    expect(answer(question, 'No').textContent).toBe('✓ No')
    expect(answer(question, 'Yes')).toHaveStyle(PLAIN)
    expect(answer(question, 'Yes').textContent).toBe('Yes')
  }

  // Yes moves the look over on flow only.
  await user.click(answer(FLOW, 'Yes'))

  expect(answer(FLOW, 'Yes')).toHaveStyle(PRESSED)
  expect(answer(FLOW, 'Yes').textContent).toBe('✓ Yes')
  expect(answer(FLOW, 'No')).toHaveStyle(PLAIN)
  expect(answer(FLOW, 'No').textContent).toBe('No')
  expect(answer(SYSLOG, 'No').textContent).toBe('✓ No')
})

test('the check mark is for the eye: the buttons are still named Yes and No', async () => {
  const user = userEvent.setup()
  render(<FlowSyslogSection />)
  await user.click(answer(FLOW, 'Yes'))

  // aria-pressed says which is the answer, so a screen reader is not also told "check mark".
  expect(answer(FLOW, 'Yes')).toHaveAccessibleName('Yes')
  expect(answer(FLOW, 'No')).toHaveAccessibleName('No')
  expect(answer(FLOW, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(within(answer(FLOW, 'Yes')).getByText('✓')).toHaveAttribute('aria-hidden', 'true')
})

test('Yes shows the volume field, and typing saves it as typed', async () => {
  const user = userEvent.setup()
  render(<FlowSyslogSection />)

  await user.click(answer(FLOW, 'Yes'))

  expect(getState().monitor.flow).toBe(true)
  expect(flowBox()).toHaveValue('')
  // Only flow was said Yes to, so syslog has no box.
  expect(screen.queryByRole('textbox', { name: /^Expected syslog messages per second/ })).not.toBeInTheDocument()

  // Half a number is kept as it stands, so it is still on the screen while the customer types.
  await user.type(flowBox(), '12,')
  expect(getState().monitor.flowRate).toBe('12,')
  await user.type(flowBox(), '000')
  expect(flowBox()).toHaveValue('12,000')
  expect(getState().monitor.flowRate).toBe('12,000')

  // Syslog has its own box, with its own number.
  await user.click(answer(SYSLOG, 'Yes'))
  await user.type(syslogBox(), '3000')
  expect(getState().monitor).toMatchObject({ syslog: true, flowRate: '12,000', syslogRate: '3000' })
})

test('No takes the box away and keeps the number for the next Yes', async () => {
  const user = userEvent.setup()
  render(<FlowSyslogSection />)
  await user.click(answer(SYSLOG, 'Yes'))
  await user.type(syslogBox(), '3,000')

  await user.click(answer(SYSLOG, 'No'))

  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(getState().monitor).toMatchObject({ syslog: false, syslogRate: '3,000' })
  await user.click(answer(SYSLOG, 'Yes'))
  expect(syslogBox()).toHaveValue('3,000')
})

test('the boxes hold the volumes the sample fill sets, with nothing wrong with them', () => {
  updateState(filledSample)
  render(<FlowSyslogSection />)

  expect(answer(FLOW, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(answer(SYSLOG, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(flowBox()).toHaveValue('12,000')
  expect(syslogBox()).toHaveValue('3,000')
  expect(screen.queryByText(BAD_VOLUME)).not.toBeInTheDocument()
})

test('a bad volume says so under the field, in red, and the words go when it is put right', async () => {
  const user = userEvent.setup()
  render(<FlowSyslogSection />)
  await user.click(answer(FLOW, 'Yes'))

  await user.type(flowBox(), '12.5')

  // The words follow the box inside its label, so they read as under it.
  expect(flowBox().nextElementSibling).toHaveTextContent(BAD_VOLUME)
  expect(screen.getByText(BAD_VOLUME)).toHaveStyle({ color: 'var(--red)' })
  expect(flowBox().style.border).toBe('1px solid var(--red)')
  // It is saved all the same: it is Start discovery that waits for a good one.
  expect(getState().monitor.flowRate).toBe('12.5')

  await user.clear(flowBox())
  await user.type(flowBox(), '12,000')
  expect(screen.queryByText(BAD_VOLUME)).not.toBeInTheDocument()
  expect(flowBox().style.border).toBe('1px solid var(--border)')
})

test.each(['abc', '0', '-5', '1e4', '12,00'])('%s is not a volume, for flow or for syslog', async (text) => {
  const user = userEvent.setup()
  // Both boxes open with a good number, so a problem under one is not the other's.
  updateState(filledSample)
  render(<FlowSyslogSection />)
  const replaceWith = async (box: HTMLElement) => {
    await user.clear(box)
    await user.click(box)
    await user.paste(text)
  }

  await replaceWith(flowBox())
  expect(flowBox().nextElementSibling).toHaveTextContent(BAD_VOLUME)
  expect(syslogBox().nextElementSibling).toBeNull()

  await replaceWith(syslogBox())
  expect(syslogBox().nextElementSibling).toHaveTextContent(BAD_VOLUME)
  expect(screen.getAllByText(BAD_VOLUME)).toHaveLength(2)
})

// An empty box is not wrong yet. It says what is wanted, quietly, and turns red only for something
// typed that is not a volume. Whether a Yes with no number holds Start discovery back is the footer's
// to say (startDiscoveryProblem).
test('an empty box asks for the number quietly, and red comes only with something wrong', async () => {
  const user = userEvent.setup()
  render(<FlowSyslogSection />)
  await user.click(answer(FLOW, 'Yes'))

  expect(screen.getByText(BAD_VOLUME)).toHaveStyle({ color: 'var(--muted)' })
  expect(flowBox().style.border).toBe('1px solid var(--border)')

  await user.type(flowBox(), 'x')
  expect(screen.getByText(BAD_VOLUME)).toHaveStyle({ color: 'var(--red)' })

  await user.clear(flowBox())
  expect(screen.getByText(BAD_VOLUME)).toHaveStyle({ color: 'var(--muted)' })
})

test('says where the address comes from, whatever is answered', async () => {
  const user = userEvent.setup()
  render(<FlowSyslogSection />)
  expect(screen.getByText(ADDRESS_LINE)).toBeInTheDocument()

  await user.click(answer(FLOW, 'Yes'))
  await user.click(answer(SYSLOG, 'Yes'))
  expect(screen.getByText(ADDRESS_LINE)).toBeInTheDocument()
})

test('no listener card or address shows', async () => {
  const user = userEvent.setup()
  // Notes are off: the card of a note can use these words too, and it is the section that must not
  // show them.
  setNotesOn(false)
  render(<FlowSyslogSection />)

  await user.click(answer(FLOW, 'Yes'))
  await user.click(answer(SYSLOG, 'Yes'))

  expect(screen.queryByText(/10\.20\.0\.15/)).not.toBeInTheDocument()
  expect(screen.queryByText(/UDP/)).not.toBeInTheDocument()
  expect(screen.queryByText(/listener/i)).not.toBeInTheDocument()
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
})

test('pins the volumes note to the whole section, and notes off leave the section as it is', () => {
  render(<FlowSyslogSection />)

  const section = screen.getByRole('heading', { level: 3, name: 'Also collect' }).closest('section') as HTMLElement
  const pinned = section.parentElement as HTMLElement
  // The pin and the card sit in the box round the section, not inside it. With no layout the traps note's
  // pin inside the section is a Note 1 too, and the box's own pin is the last of them.
  const pins = within(pinned).getAllByRole('img', { name: 'Note 1' })
  const pin = pins[pins.length - 1]
  const card = within(pinned).getByRole('note', { name: 'Note 1: Expected flow and syslog volumes' })
  expect(section).not.toContainElement(pin)
  expect(section).not.toContainElement(card)
  expect(card).toHaveTextContent("The two numbers size the plan in step 6. There's no question about flow types.")

  act(() => setNotesOn(false))

  expect(screen.queryByRole('img', { name: 'Note 1' })).not.toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  expect(answer(FLOW, 'No')).toBeInTheDocument()
  expect(answer(SYSLOG, 'No')).toBeInTheDocument()
})

// The traps note is on the words of the traps question, inside the section: its box holds those words, the
// pin and the card, and not the Yes and No buttons, which the pin would stand on, or the other questions.
test('pins the traps note to its question, with its card under it, and notes off take it away', () => {
  render(<FlowSyslogSection />)

  const buttons = screen.getByRole('group', { name: TRAPS })
  // The card is in its own div in the note's box.
  const card = screen.getByRole('note', { name: 'Note 1: SNMP traps' })
  const pinned = card.parentElement?.parentElement as HTMLElement
  expect(pinned).toContainElement(screen.getByText(TRAPS))
  expect(pinned).not.toContainElement(buttons)
  expect(pinned).not.toContainElement(screen.getByRole('group', { name: FLOW }))
  expect(pinned).not.toContainElement(screen.getByRole('group', { name: SYSLOG }))
  expect(card).toHaveTextContent('Devices send their traps to a trap address shown in step 6')
  expect(card).toHaveTextContent('How is each trap tied to its device')

  act(() => setNotesOn(false))

  expect(screen.queryByRole('note', { name: /SNMP traps/ })).not.toBeInTheDocument()
  expect(answer(TRAPS, 'No')).toBeInTheDocument()
})

// The margin under an element, in px. None set reads as 0.
const spaceBelow = (el: HTMLElement) => parseFloat(getComputedStyle(el).marginBottom) || 0

// The note's card follows the section inside the note's box, so a margin on the section would sit
// between them and keep the card 20px off, where a card sits 8px under what it notes. The 20px under
// the whole is on a box outside the note instead, which puts it after the card.
test('the space under the section is outside the note, so the card sits close under the section', () => {
  render(<FlowSyslogSection />)

  const section = screen.getByRole('heading', { level: 3, name: 'Also collect' }).closest('section') as HTMLElement
  const noted = section.parentElement as HTMLElement
  const spaced = noted.parentElement as HTMLElement
  // The card is in the note's box with the section, which is what the 20px must not come between.
  expect(within(noted).getByRole('note', { name: 'Note 1: Expected flow and syslog volumes' })).toBeInTheDocument()
  expect(spaceBelow(spaced)).toBe(20)
  expect(spaceBelow(noted)).toBe(0)
  expect(spaceBelow(section)).toBe(0)

  // Notes off take the pin and the card away, and the space under the section stays.
  act(() => setNotesOn(false))
  expect(spaceBelow(spaced)).toBe(20)
})

test('step 2 asks about traps beside flow and syslog, with no volume', async () => {
  render(<FlowSyslogSection />)
  // Opens on No, like the other two.
  expect(answer(TRAPS, 'No')).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(answer(TRAPS, 'Yes'))
  expect(getState().monitor.traps).toBe(true)
  expect(answer(TRAPS, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(answer(TRAPS, 'No')).toHaveAttribute('aria-pressed', 'false')
  // A Yes to traps brings no box for a volume, as a Yes to flow or syslog does.
  expect(screen.queryByLabelText(/traps a second/i)).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  await userEvent.click(answer(TRAPS, 'No'))
  expect(getState().monitor.traps).toBe(false)
  expect(screen.queryByText(TRAPS_NEED_SNMP)).not.toBeInTheDocument()
})

test('with SNMP off everywhere the question is off and says why, keeping its answer', async () => {
  updateState((s) => setDefault(setTraps(s, true), 'snmp', { on: false, seconds: 60 }))
  render(<FlowSyslogSection />)
  expect(answer(TRAPS, 'Yes')).toBeDisabled()
  expect(answer(TRAPS, 'No')).toBeDisabled()
  expect(answer(TRAPS, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText(TRAPS_NEED_SNMP)).toBeInTheDocument()
  expect(screen.getByRole('group', { name: TRAPS })).toHaveAccessibleDescription(TRAPS_NEED_SNMP)
  // Its buttons do nothing while it is off, and the two other questions stay on.
  await userEvent.click(answer(TRAPS, 'No'))
  expect(getState().monitor.traps).toBe(true)
  expect(answer(FLOW, 'Yes')).toBeEnabled()
  expect(answer(SYSLOG, 'Yes')).toBeEnabled()
})

test('turning SNMP back on turns the question back on with its answer kept', () => {
  const off = setDefault(setTraps(getState(), true), 'snmp', { on: false, seconds: 60 })
  updateState(() => off)
  render(<FlowSyslogSection />)
  expect(answer(TRAPS, 'Yes')).toBeDisabled()
  act(() => updateState((s) => setDefault(s, 'snmp', { on: true, seconds: 60 })))
  expect(answer(TRAPS, 'Yes')).toBeEnabled()
  expect(answer(TRAPS, 'Yes')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByText(TRAPS_NEED_SNMP)).not.toBeInTheDocument()
})
