import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { getState, updateState } from '../data/networkAgentStore'
import { SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import { addScheduled, ignoreScheduled, scheduledAlert, triggerScheduledDiscovery } from '../logic/scheduled'
import { DC_IDS, eventFound, liveOver } from '../logic/testStates'
import { ScheduledAlert } from './ScheduledAlert'

beforeEach(() => localStorage.clear())

// What the alert says right after the trigger: the 14 devices of the event, in 3 ranges.
const ALERT_14 = 'Scheduled discovery found 14 new devices in 3 ranges'

const reviewLink = () => screen.getByRole('link', { name: 'Review new devices' })

// The alert at the Overview's address, with a stand-in for the review page, which has tests of its
// own: here it only shows that the link opened it.
function renderAlert() {
  return render(
    <TestRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<ScheduledAlert />} />
        <Route path="/network-agent/new-devices" element={<p>The review page</p>} />
      </Routes>
    </TestRouter>,
  )
}

test('after the trigger it says what the discovery found, with a link to review the devices', () => {
  updateState(eventFound)
  renderAlert()

  expect(scheduledAlert(getState())).toBe(ALERT_14)
  expect(screen.getByText(ALERT_14)).toBeInTheDocument()
  expect(reviewLink()).toHaveAttribute('href', '/network-agent/new-devices')
})

test('the link opens the review page', async () => {
  const user = userEvent.setup()
  updateState(eventFound)
  renderAlert()

  await user.click(reviewLink())

  expect(screen.getByText('The review page')).toBeInTheDocument()
})

test('the alert is the one the logic words, so it follows the devices that are decided about', () => {
  updateState(eventFound)
  renderAlert()

  act(() => updateState((s) => ignoreScheduled(s, DC_IDS)))

  // The 9 switches of data center 2 are out of the list, leaving the access points and the routers.
  expect(scheduledAlert(getState())).toBe('Scheduled discovery found 5 new devices in 2 ranges')
  expect(screen.getByText('Scheduled discovery found 5 new devices in 2 ranges')).toBeInTheDocument()
  expect(screen.queryByText(ALERT_14)).not.toBeInTheDocument()
  expect(reviewLink()).toBeInTheDocument()
})

test('there is no alert before the event, though monitoring has started', () => {
  updateState(() => liveOver())
  const { container } = renderAlert()

  expect(scheduledAlert(getState())).toBeNull()
  expect(container).toBeEmptyDOMElement()
})

test('the alert comes in when the scheduled discovery is triggered', () => {
  updateState(() => liveOver())
  renderAlert()
  expect(screen.queryByText(ALERT_14)).not.toBeInTheDocument()

  act(() => updateState(triggerScheduledDiscovery))

  expect(screen.getByText(ALERT_14)).toBeInTheDocument()
  expect(reviewLink()).toBeInTheDocument()
})

test('once every device is decided about, added or ignored, there is no alert and no link', () => {
  updateState(() => addScheduled(eventFound(), SCHEDULED_DEVICE_IDS))
  const { container } = renderAlert()

  expect(scheduledAlert(getState())).toBeNull()
  expect(container).toBeEmptyDOMElement()
})

test('the alert goes when the last device is decided about', () => {
  updateState(() => ignoreScheduled(eventFound(), SCHEDULED_DEVICE_IDS.slice(1)))
  const { container } = renderAlert()
  expect(screen.getByText('Scheduled discovery found 1 new device in 1 range')).toBeInTheDocument()

  act(() => updateState((s) => addScheduled(s, SCHEDULED_DEVICE_IDS)))

  expect(container).toBeEmptyDOMElement()
})
