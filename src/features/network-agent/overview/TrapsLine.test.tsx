import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateAccount, updateState } from '../data/networkAgentStore'
import { applyLiveMonitor } from '../logic/discovery'
import { setTraps } from '../logic/monitor'
import { accountOf, labLive, liveOver } from '../logic/testStates'
import { addSender, sendTraps } from '../logic/traps'
import { FleetOverview } from './FleetOverview'
import { TrapsLine } from './TrapsLine'

// The notes add a pin and a card to the line, and these tests are about the line.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const SENT =
  "Traps · 1,204 today, each tied to its device · 3 devices sent traps but aren't monitored"

// The line at the Overview's address, with a stand-in for New devices, which has tests of its own.
function renderLine() {
  return render(
    <TestRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<TrapsLine />} />
        <Route path="/network-agent/new-devices" element={<p>The review page</p>} />
      </Routes>
    </TestRouter>,
  )
}

// Production live with traps on, in an account with the Lab, which monitors the fourth sender. Traps turned
// on after go live are in force once saved (trapsAnswerInForce), as a customer's Save changes does.
const withTraps = () => accountOf(applyLiveMonitor(setTraps(liveOver(), true)), labLive())

const review = () => screen.getByRole('link', { name: 'Review' })

test('after Send traps the line says what came in and how many senders no setup monitors, with Review', () => {
  updateAccount(withTraps)
  updateState(sendTraps)
  const { container } = renderLine()

  expect(container).toHaveTextContent(`${SENT} · Review`)
  expect(review()).toHaveAttribute('href', '/network-agent/new-devices')
})

test('Review opens New devices', async () => {
  const user = userEvent.setup()
  updateAccount(withTraps)
  updateState(sendTraps)
  renderLine()

  await user.click(review())

  expect(screen.getByText('The review page')).toBeInTheDocument()
})

test('before anything is sent the line is the traps alone, with no Review', () => {
  updateAccount(withTraps)
  const { container } = renderLine()

  expect(container).toHaveTextContent('Traps · 0 today, each tied to its device')
  expect(container).not.toHaveTextContent('aren\'t monitored')
  expect(screen.queryByRole('link', { name: 'Review' })).not.toBeInTheDocument()
})

test('it counts the senders not yet added, and the line ends with the traps once every one is', () => {
  updateAccount(withTraps)
  updateState(sendTraps)
  const { container } = renderLine()

  act(() => updateState((s) => addSender(s, '10.66.1.10')))
  expect(container).toHaveTextContent("2 devices sent traps but aren't monitored · Review")

  act(() => updateState((s) => addSender(addSender(s, '10.66.1.11'), '10.66.1.12')))
  expect(container).toHaveTextContent(/^Traps · 1,204 today, each tied to its device$/)
  expect(screen.queryByRole('link', { name: 'Review' })).not.toBeInTheDocument()
})

test('Send traps again adds another 1,204 to the count today', () => {
  updateAccount(withTraps)
  updateState(sendTraps)
  const { container } = renderLine()

  act(() => updateState(sendTraps))

  expect(getState().devices.traps.today).toBe(2408)
  expect(container).toHaveTextContent(/^Traps · 2,408 today, each tied to its device/)
})

test('there is no line with traps off', () => {
  updateAccount(() => accountOf(liveOver(), labLive()))
  updateState(sendTraps)
  const { container } = renderLine()

  expect(container).toBeEmptyDOMElement()
})

test('there is no line before monitoring has started', () => {
  const { container } = renderLine()

  expect(container).toBeEmptyDOMElement()
})

test('on the Overview it stands right under the devices line, and before the alerts', () => {
  updateAccount(withTraps)
  updateState(sendTraps)
  render(
    <TestRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<FleetOverview />} />
      </Routes>
    </TestRouter>,
  )

  const devices = screen.getByText(/online or offline comes from ping/)
  const traps = screen.getByText((_, element) =>
    element?.tagName === 'P' && element.textContent?.startsWith('Traps · 1,204 today') === true)
  // Each line has the box of its note round it (the box takes no room with the notes off), and the
  // two lines' boxes stand one after the other.
  expect(devices.parentElement?.parentElement?.nextElementSibling).toBe(traps.parentElement)
})
